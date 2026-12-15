// vigil-prober: native probes (HTTP, TCP, UDP, ICMP, DNS, TLS, WebSocket) for Vigil.
// It pulls its assignments from the Worker, runs each monitor on its own
// interval, and pushes results back in ONE batch per minute, so a busy prober
// costs the Worker one request and one D1 row per minute.
package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"sync"
	"syscall"
	"time"
)

var version = "0.1.0"

type Monitor struct {
	ID        int            `json:"id"`
	Name      string         `json:"name"`
	Type      string         `json:"type"`
	Target    string         `json:"target"`
	IntervalS int            `json:"interval_s"`
	TimeoutMs int            `json:"timeout_ms"`
	Config    map[string]any `json:"config"`
}

type Result struct {
	ID      int            `json:"id"`
	Status  int            `json:"status"` // 0 down, 1 up, 4 degraded
	Latency *int64         `json:"latency,omitempty"`
	Msg     string         `json:"msg,omitempty"`
	Extra   map[string]any `json:"extra,omitempty"`
	TS      int64          `json:"ts"`
}

type Prober struct {
	server, token string
	client        *http.Client
	mu            sync.Mutex
	monitors      map[int]Monitor
	lastRun       map[int]time.Time
	pending       []Result
	sem           chan struct{}
}

func env(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}

func main() {
	if len(os.Args) > 1 && (os.Args[1] == "-v" || os.Args[1] == "--version") {
		fmt.Println("vigil-prober", version)
		return
	}
	p := &Prober{
		server:   strings.TrimRight(env("VIGIL_SERVER", ""), "/"),
		token:    env("VIGIL_TOKEN", ""),
		client:   &http.Client{Timeout: 30 * time.Second},
		monitors: map[int]Monitor{},
		lastRun:  map[int]time.Time{},
		sem:      make(chan struct{}, 32),
	}
	if p.server == "" || p.token == "" {
		log.Fatal("VIGIL_SERVER and VIGIL_TOKEN are required")
	}
	if len(os.Args) > 1 && os.Args[1] == "once" {
		// Debug: run every assignment once and print results.
		if err := p.refresh(); err != nil {
			log.Fatal(err)
		}
		for _, m := range p.monitors {
			r := Run(m)
			b, _ := json.Marshal(r)
			fmt.Printf("%-24s %s\n", m.Name, b)
		}
		return
	}
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	log.Printf("vigil-prober %s → %s", version, p.server)
	if err := p.refresh(); err != nil {
		log.Printf("assignments: %v", err)
	}
	sched := time.NewTicker(5 * time.Second)
	flush := time.NewTicker(60 * time.Second)
	reload := time.NewTicker(time.Duration(atoi(env("VIGIL_RELOAD_S", "120"), 120)) * time.Second)
	defer sched.Stop()
	defer flush.Stop()
	defer reload.Stop()
	for {
		select {
		case <-ctx.Done():
			p.flush()
			return
		case <-sched.C:
			p.schedule()
		case <-flush.C:
			p.flush()
		case <-reload.C:
			if err := p.refresh(); err != nil {
				log.Printf("assignments: %v", err)
			}
		}
	}
}

func atoi(s string, def int) int {
	var n int
	if _, err := fmt.Sscanf(s, "%d", &n); err != nil {
		return def
	}
	return n
}

func (p *Prober) req(method, path string, body any) (*http.Response, error) {
	var rd *bytes.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		rd = bytes.NewReader(b)
	} else {
		rd = bytes.NewReader(nil)
	}
	r, _ := http.NewRequest(method, p.server+path, rd)
	r.Header.Set("authorization", "Bearer "+p.token)
	r.Header.Set("content-type", "application/json")
	r.Header.Set("x-vigil-version", version)
	return p.client.Do(r)
}

func (p *Prober) refresh() error {
	res, err := p.req("GET", "/api/prober/assignments", nil)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return fmt.Errorf("HTTP %d", res.StatusCode)
	}
	var body struct {
		Monitors []Monitor `json:"monitors"`
	}
	if err := json.NewDecoder(res.Body).Decode(&body); err != nil {
		return err
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	next := map[int]Monitor{}
	for _, m := range body.Monitors {
		next[m.ID] = m
	}
	p.monitors = next
	log.Printf("%d monitors assigned", len(next))
	return nil
}

func (p *Prober) schedule() {
	p.mu.Lock()
	now := time.Now()
	var due []Monitor
	for id, m := range p.monitors {
		iv := time.Duration(max(m.IntervalS, 20)) * time.Second
		if now.Sub(p.lastRun[id]) >= iv {
			p.lastRun[id] = now
			due = append(due, m)
		}
	}
	p.mu.Unlock()
	for _, m := range due {
		m := m
		go func() {
			p.sem <- struct{}{}
			defer func() { <-p.sem }()
			r := Run(m)
			p.mu.Lock()
			p.pending = append(p.pending, r)
			p.mu.Unlock()
		}()
	}
}

func (p *Prober) flush() {
	p.mu.Lock()
	batch := p.pending
	p.pending = nil
	p.mu.Unlock()
	if len(batch) == 0 {
		return
	}
	res, err := p.req("POST", "/api/prober/report", map[string]any{"results": batch})
	if err == nil {
		res.Body.Close()
	}
	if err != nil || res.StatusCode >= 500 {
		// keep results for the next flush (bounded)
		p.mu.Lock()
		if len(p.pending) < 2000 {
			p.pending = append(batch, p.pending...)
		}
		p.mu.Unlock()
		log.Printf("report failed: %v", err)
	}
}
