import { connect } from 'cloudflare:sockets';
import { Env, STATUS, Status, errMsg, parseJSON, timed } from '../lib/util';
import { checkAI } from './ai';

export interface MonitorRow {
  id: number; name: string; type: string; target: string; interval_s: number; timeout_ms: number;
  retries: number; runner: string; config: string; group_id: number | null; public: number;
  enabled: number; channels: string; tags: string; sort: number;
}

export interface CheckResult {
  status: Status;
  latency?: number;
  msg?: string;
  extra?: Record<string, unknown>;
}

/** Types the Worker itself can run. Others need the Go prober or an agent. */
const UA = 'Vigil-Monitor/0.1';

export const WORKER_TYPES = ['http', 'keyword', 'tcp', 'dns', 'ssl', 'domain', 'ai'];
export const PROBER_TYPES = ['http', 'keyword', 'tcp', 'dns', 'ssl', 'udp', 'icmp', 'tls', 'ws'];
export const AGENT_TYPES = ['http', 'keyword', 'tcp', 'icmp'];

export async function runCheck(env: Env, m: MonitorRow): Promise<CheckResult> {
  const cfg = parseJSON<Record<string, any>>(m.config, {});
  const t = Math.max(1000, Math.min(m.timeout_ms || 10000, 25000));
  try {
    switch (m.type) {
      case 'http':
      case 'keyword': return await checkHTTP(m.target, cfg, t);
      case 'tcp': return await checkTCP(m.target, t);
      case 'dns': return await checkDNS(m.target, cfg, t);
      case 'ssl': return await checkSSLExpiry(hostOf(m.target), cfg, t);
      case 'domain': return await checkDomainExpiry(hostOf(m.target), cfg, t);
      case 'ai': return await checkAI(env, m, cfg, t);
      default: return { status: STATUS.PENDING, msg: `type ${m.type} needs prober/agent runner` };
    }
  } catch (e) {
    return { status: STATUS.DOWN, msg: errMsg(e) };
  }
}

export function hostOf(target: string): string {
  try { return new URL(target.includes('://') ? target : 'https://' + target).hostname; } catch { return target; }
}

function statusMatches(code: number, spec: string | undefined): boolean {
  const s = (spec || '200-399').split(',').map((x) => x.trim()).filter(Boolean);
  return s.some((r) => {
    const [a, b] = r.split('-').map((x) => parseInt(x, 10));
    return b ? code >= a && code <= b : code === a;
  });
}

export async function checkHTTP(url: string, cfg: Record<string, any>, timeoutMs: number): Promise<CheckResult> {
  const started = Date.now();
  const headers: Record<string, string> = { 'user-agent': UA, ...(cfg.headers || {}) };
  const res = await timed(timeoutMs, (signal) => fetch(url, {
    method: cfg.method || 'GET',
    headers,
    body: ['GET', 'HEAD'].includes((cfg.method || 'GET').toUpperCase()) ? undefined : cfg.body,
    redirect: cfg.follow_redirects === false ? 'manual' : 'follow',
    signal,
    cf: { cacheTtl: 0, cacheEverything: false },
  } as RequestInit));
  const latency = Date.now() - started;
  let status: Status = statusMatches(res.status, cfg.expect_status) ? STATUS.UP : STATUS.DOWN;
  let msg = `HTTP ${res.status}`;
  if (status === STATUS.UP && cfg.keyword) {
    // Read at most 256 KB to protect CPU time.
    const text = await readLimited(res, 256 * 1024);
    const found = text.includes(cfg.keyword);
    const want = !cfg.keyword_invert;
    if (found !== want) { status = STATUS.DOWN; msg = want ? 'keyword not found' : 'keyword present'; }
  } else {
    res.body?.cancel();
  }
  if (status === STATUS.UP && cfg.degraded_ms && latency > cfg.degraded_ms) status = STATUS.DEGRADED;
  return { status, latency, msg };
}

async function readLimited(res: Response, max: number): Promise<string> {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < max) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); size += value.byteLength;
  }
  reader.cancel().catch(() => {});
  const buf = new Uint8Array(size);
  let o = 0; for (const c of chunks) { buf.set(c.subarray(0, Math.min(c.byteLength, size - o)), o); o += c.byteLength; }
  return new TextDecoder().decode(buf);
}

export async function checkTCP(target: string, timeoutMs: number): Promise<CheckResult> {
  const [host, portS] = splitHostPort(target);
  const port = parseInt(portS, 10);
  if (!host || !port) return { status: STATUS.DOWN, msg: 'target must be host:port' };
  if (port === 25) return { status: STATUS.PENDING, msg: 'port 25 is blocked on Workers; use the prober' };
  const started = Date.now();
  const socket = connect({ hostname: host, port });
  try {
    await timed(timeoutMs, async (signal) => {
      await Promise.race([socket.opened, new Promise((_, rej) => signal.addEventListener('abort', () => rej(new Error('timeout'))))]);
    });
    return { status: STATUS.UP, latency: Date.now() - started, msg: 'connected' };
  } finally {
    socket.close().catch(() => {});
  }
}

export function splitHostPort(t: string): [string, string] {
  t = t.replace(/^[a-z]+:\/\//, '');
  if (t.startsWith('[')) { const i = t.indexOf(']'); return [t.slice(1, i), t.slice(i + 2)]; }
  const i = t.lastIndexOf(':');
  return i < 0 ? [t, ''] : [t.slice(0, i), t.slice(i + 1)];
}

/** DNS over HTTPS (JSON API). cfg: record (A, AAAA, CNAME, MX, TXT, NS), expect (substring), resolver (DoH URL) */
export async function checkDNS(name: string, cfg: Record<string, any>, timeoutMs: number): Promise<CheckResult> {
  const type = (cfg.record || 'A').toUpperCase();
  const resolver = cfg.resolver || 'https://cloudflare-dns.com/dns-query';
  const started = Date.now();
  const res = await timed(timeoutMs, (signal) =>
    fetch(`${resolver}?name=${encodeURIComponent(hostOf(name))}&type=${type}`, { headers: { accept: 'application/dns-json' }, signal }));
  const body = await res.json<any>();
  const latency = Date.now() - started;
  if (body.Status !== 0) return { status: STATUS.DOWN, latency, msg: `rcode ${body.Status}` };
  const answers: string[] = (body.Answer || []).map((a: any) => String(a.data));
  if (!answers.length) return { status: STATUS.DOWN, latency, msg: 'no answer' };
  if (cfg.expect && !answers.some((a) => a.includes(cfg.expect))) return { status: STATUS.DOWN, latency, msg: `unexpected: ${answers.join(' ').slice(0, 120)}` };
  return { status: STATUS.UP, latency, msg: answers.slice(0, 3).join(' ').slice(0, 120), extra: { dns: answers.slice(0, 5) } };
}

/**
 * Certificate expiry from Certificate Transparency logs, because Workers cannot
 * read the peer certificate. Tries Cert Spotter first (small responses), then
 * crt.sh. Only currently valid certs are considered. For the exact certificate a
 * server presents, use type "tls" on the Go prober.
 * cfg: warn_days (default 14)
 */
export async function checkSSLExpiry(host: string, cfg: Record<string, any>, timeoutMs: number): Promise<CheckResult> {
  const nowMs = Date.now();
  const covers = (n: string) => n === host || (n.startsWith('*.') && host.endsWith(n.slice(1)) && host.split('.').length === n.split('.').length);
  let best = 0;
  let source = '';
  try {
    const res = await timed(Math.max(timeoutMs, 15000), (signal) =>
      fetch(`https://api.certspotter.com/v1/issuances?domain=${encodeURIComponent(host)}&match_wildcards=true&expand=dns_names`, { headers: { 'user-agent': UA }, signal }));
    if (res.ok) {
      for (const c of (await res.json<any[]>()).slice(0, 200)) {
        if (!(c.dns_names || []).some(covers)) continue;
        const na = Date.parse(c.not_after);
        if (na > nowMs && na > best) best = na;
      }
      source = 'certspotter';
    }
  } catch { /* fall through */ }
  if (!best) {
    const res = await timed(Math.max(timeoutMs, 20000), (signal) =>
      fetch(`https://crt.sh/?q=${encodeURIComponent(host)}&output=json&exclude=expired&deduplicate=Y`, { headers: { 'user-agent': UA }, signal }));
    if (!res.ok && !source) return { status: STATUS.PENDING, msg: `CT lookup failed (crt.sh HTTP ${res.status})` };
    if (res.ok) {
      for (const c of (await res.json<any[]>()).slice(0, 200)) {
        if (!String(c.name_value || '').split('\n').some(covers)) continue;
        const na = Date.parse(c.not_after + 'Z');
        if (na > best) best = na;
      }
    }
  }
  if (!best) return { status: STATUS.DOWN, msg: 'no valid certificate found in CT logs' };
  const days = Math.floor((best - nowMs) / 86400000);
  const warn = cfg.warn_days ?? 14;
  return { status: days < 0 ? STATUS.DOWN : days <= warn ? STATUS.DEGRADED : STATUS.UP, msg: `cert expires in ${days}d`, extra: { cert_days: days } };
}

const TWO_LEVEL = ['co.uk', 'org.uk', 'ac.uk', 'com.tw', 'org.tw', 'net.tw', 'idv.tw', 'co.jp', 'ne.jp', 'or.jp', 'com.au', 'net.au', 'co.kr', 'com.br', 'com.hk', 'co.nz', 'com.sg', 'co.in', 'com.mx', 'co.za'];
export function registrable(host: string): string {
  const parts = host.toLowerCase().split('.');
  const last2 = parts.slice(-2).join('.');
  return TWO_LEVEL.includes(last2) ? parts.slice(-3).join('.') : last2;
}

/** Domain expiry over RDAP. cfg: warn_days (default 30) */
export async function checkDomainExpiry(host: string, cfg: Record<string, any>, timeoutMs: number): Promise<CheckResult> {
  const domain = registrable(host);
  const res = await timed(Math.max(timeoutMs, 15000), (signal) =>
    fetch(`https://rdap.org/domain/${domain}`, { headers: { accept: 'application/rdap+json', 'user-agent': UA }, signal }));
  if (!res.ok) return { status: STATUS.PENDING, msg: `RDAP HTTP ${res.status} (TLD may lack RDAP)` };
  const body = await res.json<any>();
  const ev = (body.events || []).find((e: any) => e.eventAction === 'expiration');
  if (!ev) return { status: STATUS.PENDING, msg: 'registry does not publish expiry' };
  const days = Math.floor((Date.parse(ev.eventDate) - Date.now()) / 86400000);
  const warn = cfg.warn_days ?? 30;
  return { status: days < 0 ? STATUS.DOWN : days <= warn ? STATUS.DEGRADED : STATUS.UP, msg: `${domain} expires in ${days}d`, extra: { domain_days: days } };
}
