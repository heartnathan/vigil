package main

import (
	"bufio"
	"context"
	"crypto/sha1"
	"crypto/tls"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os/exec"
	"runtime"
	"strconv"
	"strings"
	"time"
)

func cfgStr(c map[string]any, k, def string) string {
	if v, ok := c[k]; ok && v != nil {
		return fmt.Sprint(v)
	}
	return def
}
func cfgNum(c map[string]any, k string, def float64) float64 {
	if v, ok := c[k].(float64); ok {
		return v
	}
	return def
}
func cfgBool(c map[string]any, k string) bool { v, _ := c[k].(bool); return v }

func ms(d time.Duration) *int64 { v := d.Milliseconds(); return &v }

// Run executes one check. Never panics.
func Run(m Monitor) (r Result) {
	r = Result{ID: m.ID, TS: time.Now().Unix()}
	defer func() {
		if e := recover(); e != nil {
			r.Status, r.Msg = 0, fmt.Sprint("panic: ", e)
		}
	}()
	if m.Config == nil {
		m.Config = map[string]any{}
	}
	to := time.Duration(m.TimeoutMs) * time.Millisecond
	if to <= 0 || to > 60*time.Second {
		to = 10 * time.Second
	}
	var err error
	switch m.Type {
	case "http", "keyword":
		err = probeHTTP(m, to, &r)
	case "tcp":
		err = probeTCP(m.Target, to, &r)
	case "udp":
		err = probeUDP(m, to, &r)
	case "icmp":
		err = probeICMP(m.Target, to, &r)
	case "dns":
		err = probeDNS(m, to, &r)
	case "tls", "ssl":
		err = probeTLS(m, to, &r)
	case "ws":
		err = probeWS(m, to, &r)
	default:
		err = fmt.Errorf("unsupported type %q", m.Type)
	}
	if err != nil {
		r.Status = 0
		r.Msg = trim(err.Error(), 160)
	} else if r.Status == 0 && r.Msg == "" {
		r.Status = 1
	}
	if r.Status == 1 && r.Latency != nil {
		if d := cfgNum(m.Config, "degraded_ms", 0); d > 0 && float64(*r.Latency) > d {
			r.Status = 4
		}
	}
	return r
}

func trim(s string, n int) string {
	if len(s) > n {
		return s[:n]
	}
	return s
}

func statusOK(code int, spec string) bool {
	if spec == "" {
		spec = "200-399"
	}
	for _, part := range strings.Split(spec, ",") {
		part = strings.TrimSpace(part)
		if a, b, ok := strings.Cut(part, "-"); ok {
			x, _ := strconv.Atoi(a)
			y, _ := strconv.Atoi(b)
			if code >= x && code <= y {
				return true
			}
		} else if n, _ := strconv.Atoi(part); n == code {
			return true
		}
	}
	return false
}

func probeHTTP(m Monitor, to time.Duration, r *Result) error {
	method := strings.ToUpper(cfgStr(m.Config, "method", "GET"))
	var body io.Reader
	if b := cfgStr(m.Config, "body", ""); b != "" && method != "GET" && method != "HEAD" {
		body = strings.NewReader(b)
	}
	req, err := http.NewRequest(method, m.Target, body)
	if err != nil {
		return err
	}
	req.Header.Set("user-agent", "Vigil-Prober/"+version)
	if h, ok := m.Config["headers"].(map[string]any); ok {
		for k, v := range h {
			req.Header.Set(k, fmt.Sprint(v))
		}
	}
	tr := &http.Transport{TLSClientConfig: &tls.Config{InsecureSkipVerify: cfgBool(m.Config, "ignore_tls")}, DisableKeepAlives: true}
	cl := &http.Client{Timeout: to, Transport: tr}
	if v, ok := m.Config["follow_redirects"].(bool); ok && !v {
		cl.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	}
	start := time.Now()
	res, err := cl.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	r.Latency = ms(time.Since(start))
	r.Msg = fmt.Sprintf("HTTP %d", res.StatusCode)
	if !statusOK(res.StatusCode, cfgStr(m.Config, "expect_status", "")) {
		r.Status = 0
		return nil
	}
	if kw := cfgStr(m.Config, "keyword", ""); kw != "" {
		b, _ := io.ReadAll(io.LimitReader(res.Body, 1<<20))
		found := strings.Contains(string(b), kw)
		if found == cfgBool(m.Config, "keyword_invert") {
			r.Status, r.Msg = 0, "keyword check failed"
			return nil
		}
	}
	if res.TLS != nil && len(res.TLS.PeerCertificates) > 0 {
		days := int(time.Until(res.TLS.PeerCertificates[0].NotAfter).Hours() / 24)
		r.Extra = map[string]any{"cert_days": days}
	}
	r.Status = 1
	return nil
}

func probeTCP(target string, to time.Duration, r *Result) error {
	start := time.Now()
	c, err := net.DialTimeout("tcp", strings.TrimPrefix(target, "tcp://"), to)
	if err != nil {
		return err
	}
	c.Close()
	r.Latency, r.Status, r.Msg = ms(time.Since(start)), 1, "connected"
	return nil
}

// UDP: send a payload; with expect_response=true a reply is required,
// otherwise "no ICMP port-unreachable within the timeout" counts as up.
func probeUDP(m Monitor, to time.Duration, r *Result) error {
	c, err := net.DialTimeout("udp", strings.TrimPrefix(m.Target, "udp://"), to)
	if err != nil {
		return err
	}
	defer c.Close()
	payload := []byte(cfgStr(m.Config, "payload", "ping"))
	if hx := cfgStr(m.Config, "payload_hex", ""); hx != "" {
		if payload, err = hex.DecodeString(hx); err != nil {
			return err
		}
	}
	start := time.Now()
	_ = c.SetDeadline(time.Now().Add(to))
	if _, err := c.Write(payload); err != nil {
		return err
	}
	buf := make([]byte, 2048)
	n, err := c.Read(buf)
	if err != nil {
		if ne, ok := err.(net.Error); ok && ne.Timeout() && !cfgBool(m.Config, "expect_response") {
			r.Status, r.Msg = 1, "no reply (open|filtered)"
			return nil
		}
		return err
	}
	r.Latency = ms(time.Since(start))
	if exp := cfgStr(m.Config, "expect", ""); exp != "" && !strings.Contains(string(buf[:n]), exp) {
		r.Status, r.Msg = 0, "unexpected reply"
		return nil
	}
	r.Status, r.Msg = 1, fmt.Sprintf("%d bytes", n)
	return nil
}

// ICMP: raw socket when permitted (CAP_NET_RAW / root), otherwise the system ping.
func probeICMP(host string, to time.Duration, r *Result) error {
	host = strings.TrimPrefix(host, "icmp://")
	if d, err := rawPing(host, to); err == nil {
		r.Latency, r.Status, r.Msg = ms(d), 1, "echo reply"
		return nil
	} else if !strings.Contains(err.Error(), "permitted") && !strings.Contains(err.Error(), "denied") && !strings.Contains(err.Error(), "protocol") {
		return err
	}
	args := []string{"-c", "1", "-W", strconv.Itoa(int(to.Seconds()) + 1), host}
	if runtime.GOOS == "windows" {
		args = []string{"-n", "1", "-w", strconv.Itoa(int(to.Milliseconds())), host}
	} else if runtime.GOOS == "darwin" {
		args = []string{"-c", "1", "-t", strconv.Itoa(int(to.Seconds()) + 1), host}
	}
	ctx, cancel := context.WithTimeout(context.Background(), to+2*time.Second)
	defer cancel()
	start := time.Now()
	out, err := exec.CommandContext(ctx, "ping", args...).CombinedOutput()
	if err != nil {
		msg := strings.TrimSpace(string(out))
		if msg == "" {
			msg = err.Error()
		}
		return fmt.Errorf("ping failed: %s", trim(msg, 120))
	}
	r.Latency = ms(time.Since(start))
	if i := strings.Index(string(out), "time="); i >= 0 {
		f := strings.Fields(string(out)[i+5:])
		if len(f) > 0 {
			if v, err := strconv.ParseFloat(strings.TrimSuffix(f[0], "ms"), 64); err == nil {
				x := int64(v)
				r.Latency = &x
			}
		}
	}
	r.Status, r.Msg = 1, "echo reply"
	return nil
}

func rawPing(host string, to time.Duration) (time.Duration, error) {
	ip, err := net.ResolveIPAddr("ip4", host)
	if err != nil {
		return 0, err
	}
	c, err := net.DialIP("ip4:icmp", nil, ip)
	if err != nil {
		return 0, err
	}
	defer c.Close()
	id := uint16(time.Now().UnixNano() & 0xffff)
	pkt := []byte{8, 0, 0, 0, byte(id >> 8), byte(id), 0, 1, 'v', 'i', 'g', 'i', 'l'}
	cs := checksum(pkt)
	pkt[2], pkt[3] = byte(cs>>8), byte(cs)
	start := time.Now()
	_ = c.SetDeadline(time.Now().Add(to))
	if _, err := c.Write(pkt); err != nil {
		return 0, err
	}
	buf := make([]byte, 1500)
	for {
		n, err := c.Read(buf)
		if err != nil {
			return 0, err
		}
		b := buf[:n]
		if len(b) > 20 && b[0]>>4 == 4 {
			b = b[int(b[0]&0x0f)*4:]
		}
		if len(b) >= 8 && b[0] == 0 && uint16(b[4])<<8|uint16(b[5]) == id {
			return time.Since(start), nil
		}
	}
}

func checksum(b []byte) uint16 {
	var s uint32
	for i := 0; i+1 < len(b); i += 2 {
		s += uint32(b[i])<<8 | uint32(b[i+1])
	}
	if len(b)%2 == 1 {
		s += uint32(b[len(b)-1]) << 8
	}
	for s>>16 != 0 {
		s = s&0xffff + s>>16
	}
	return ^uint16(s)
}

func probeDNS(m Monitor, to time.Duration, r *Result) error {
	res := net.DefaultResolver
	if srv := cfgStr(m.Config, "server", ""); srv != "" {
		if !strings.Contains(srv, ":") {
			srv += ":53"
		}
		res = &net.Resolver{PreferGo: true, Dial: func(ctx context.Context, network, _ string) (net.Conn, error) {
			d := net.Dialer{Timeout: to}
			return d.DialContext(ctx, network, srv)
		}}
	}
	ctx, cancel := context.WithTimeout(context.Background(), to)
	defer cancel()
	name := m.Target
	if u, err := url.Parse(name); err == nil && u.Host != "" {
		name = u.Hostname()
	}
	start := time.Now()
	var answers []string
	var err error
	switch strings.ToUpper(cfgStr(m.Config, "record", "A")) {
	case "A", "AAAA":
		var ips []net.IP
		netw := "ip4"
		if strings.ToUpper(cfgStr(m.Config, "record", "A")) == "AAAA" {
			netw = "ip6"
		}
		ips, err = res.LookupIP(ctx, netw, name)
		for _, ip := range ips {
			answers = append(answers, ip.String())
		}
	case "CNAME":
		var c string
		c, err = res.LookupCNAME(ctx, name)
		answers = []string{c}
	case "MX":
		var mx []*net.MX
		mx, err = res.LookupMX(ctx, name)
		for _, x := range mx {
			answers = append(answers, x.Host)
		}
	case "TXT":
		answers, err = res.LookupTXT(ctx, name)
	case "NS":
		var ns []*net.NS
		ns, err = res.LookupNS(ctx, name)
		for _, x := range ns {
			answers = append(answers, x.Host)
		}
	default:
		return fmt.Errorf("unsupported record type")
	}
	if err != nil {
		return err
	}
	r.Latency = ms(time.Since(start))
	if len(answers) == 0 {
		return fmt.Errorf("no answer")
	}
	joined := strings.Join(answers, " ")
	if exp := cfgStr(m.Config, "expect", ""); exp != "" && !strings.Contains(joined, exp) {
		r.Status, r.Msg = 0, trim("unexpected: "+joined, 120)
		return nil
	}
	r.Status, r.Msg = 1, trim(joined, 120)
	return nil
}

// TLS: handshake and read the certificate the server actually presents.
func probeTLS(m Monitor, to time.Duration, r *Result) error {
	addr := strings.TrimPrefix(strings.TrimPrefix(m.Target, "https://"), "tls://")
	addr = strings.SplitN(addr, "/", 2)[0]
	host := addr
	if h, _, err := net.SplitHostPort(addr); err == nil {
		host = h
	} else {
		addr = net.JoinHostPort(addr, "443")
	}
	start := time.Now()
	c, err := tls.DialWithDialer(&net.Dialer{Timeout: to}, "tcp", addr, &tls.Config{ServerName: cfgStr(m.Config, "sni", host), InsecureSkipVerify: cfgBool(m.Config, "ignore_verify")})
	if err != nil {
		return err
	}
	defer c.Close()
	r.Latency = ms(time.Since(start))
	certs := c.ConnectionState().PeerCertificates
	if len(certs) == 0 {
		return fmt.Errorf("no certificate")
	}
	days := int(time.Until(certs[0].NotAfter).Hours() / 24)
	r.Extra = map[string]any{"cert_days": days, "issuer": certs[0].Issuer.CommonName}
	warn := int(cfgNum(m.Config, "warn_days", 14))
	switch {
	case days < 0:
		r.Status = 0
	case days <= warn:
		r.Status = 4
	default:
		r.Status = 1
	}
	r.Msg = fmt.Sprintf("cert expires in %dd (%s)", days, certs[0].Issuer.CommonName)
	return nil
}

// WebSocket: perform the opening handshake and verify Sec-WebSocket-Accept.
func probeWS(m Monitor, to time.Duration, r *Result) error {
	u, err := url.Parse(m.Target)
	if err != nil {
		return err
	}
	host := u.Host
	if u.Port() == "" {
		if u.Scheme == "wss" {
			host += ":443"
		} else {
			host += ":80"
		}
	}
	start := time.Now()
	var conn net.Conn
	d := &net.Dialer{Timeout: to}
	if u.Scheme == "wss" {
		conn, err = tls.DialWithDialer(d, "tcp", host, &tls.Config{ServerName: u.Hostname()})
	} else {
		conn, err = d.Dial("tcp", host)
	}
	if err != nil {
		return err
	}
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(to))
	keyRaw := make([]byte, 16)
	for i := range keyRaw {
		keyRaw[i] = byte(time.Now().UnixNano() >> (i % 8))
	}
	key := base64.StdEncoding.EncodeToString(keyRaw)
	path := u.RequestURI()
	req := "GET " + path + " HTTP/1.1\r\nHost: " + u.Host + "\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: " + key +
		"\r\nSec-WebSocket-Version: 13\r\nUser-Agent: Vigil-Prober/" + version + "\r\n"
	if o := cfgStr(m.Config, "origin", ""); o != "" {
		req += "Origin: " + o + "\r\n"
	}
	if _, err := conn.Write([]byte(req + "\r\n")); err != nil {
		return err
	}
	res, err := http.ReadResponse(bufio.NewReader(conn), nil)
	if err != nil {
		return err
	}
	r.Latency = ms(time.Since(start))
	if res.StatusCode != 101 {
		r.Status, r.Msg = 0, fmt.Sprintf("HTTP %d (expected 101)", res.StatusCode)
		return nil
	}
	h := sha1.Sum([]byte(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"))
	if res.Header.Get("Sec-WebSocket-Accept") != base64.StdEncoding.EncodeToString(h[:]) {
		r.Status, r.Msg = 0, "bad Sec-WebSocket-Accept"
		return nil
	}
	r.Status, r.Msg = 1, "101 Switching Protocols"
	return nil
}
