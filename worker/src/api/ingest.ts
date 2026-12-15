import { CheckResult, MonitorRow } from '../checks/index';
import { applyResults } from '../engine';
import { Env, HttpError, STATUS, Status, json, now, parseJSON, sha256hex, unsealConfig } from '../lib/util';
import { NotifyEvent, notify } from '../notify/index';

function bearer(req: Request): string {
  const h = req.headers.get('authorization') || '';
  const t = h.startsWith('Bearer ') ? h.slice(7).trim() : new URL(req.url).searchParams.get('token') || '';
  if (!t) throw new HttpError(401, 'missing token');
  return t;
}

/** Monitors assigned to an external runner; secrets decrypted only for the runner. */
async function assignments(env: Env, runner: string) {
  const { results } = await env.DB.prepare('SELECT id, name, type, target, interval_s, timeout_ms, config FROM monitors WHERE enabled = 1 AND runner = ?').bind(runner).all<any>();
  return Promise.all(results.map(async (m) => ({ ...m, config: await unsealConfig(env, parseJSON(m.config, {})) })));
}

async function ingestResults(env: Env, ctx: ExecutionContext, source: string, runner: string, items: any[]) {
  if (!Array.isArray(items) || !items.length) return;
  const idList = [...new Set(items.map((x) => Number(x.id)).filter(Number.isFinite))].slice(0, 200);
  if (!idList.length) return;
  const { results } = await env.DB.prepare(`SELECT * FROM monitors WHERE runner = ? AND id IN (${idList.map(() => '?').join(',')})`).bind(runner, ...idList).all<MonitorRow>();
  const byId = new Map(results.map((m) => [m.id, m]));
  // Keep only the latest result per monitor in this batch for state; all go in the beats row via applyResults.
  const latest = new Map<number, { m: MonitorRow; r: CheckResult }>();
  for (const it of items) {
    const m = byId.get(Number(it.id));
    if (!m) continue;
    const s = Number(it.status);
    const status = ([0, 1, 2, 4].includes(s) ? s : STATUS.DOWN) as Status;
    latest.set(m.id, { m, r: { status, latency: it.latency == null ? undefined : Math.round(Number(it.latency)), msg: it.msg ? String(it.msg).slice(0, 160) : undefined, extra: it.extra && typeof it.extra === 'object' ? it.extra : undefined } });
  }
  await applyResults(env, ctx, source, [...latest.values()]);
}

// ---------------- Go prober ----------------
export async function proberRoute(req: Request, env: Env, ctx: ExecutionContext, action: string): Promise<Response> {
  const hash = await sha256hex(bearer(req));
  const p = await env.DB.prepare('SELECT id, last_seen FROM probers WHERE token_hash = ?').bind(hash).first<{ id: number; last_seen: number }>();
  if (!p) throw new HttpError(401, 'invalid token');
  const ts = now();
  if (ts - p.last_seen > 300) await env.DB.prepare('UPDATE probers SET last_seen = ?, version = ? WHERE id = ?').bind(ts, req.headers.get('x-vigil-version') || '', p.id).run();
  if (action === 'assignments') return json({ monitors: await assignments(env, 'prober'), server_time: ts });
  if (action === 'report' && req.method === 'POST') {
    const body = await req.json<{ results: any[] }>();
    await ingestResults(env, ctx, `prober:${p.id}`, 'prober', body.results);
    return json({ ok: true });
  }
  throw new HttpError(404, 'not found');
}

// ---------------- Host agent ----------------
interface Sample { t: number; cpu: number; mem: number; mem_used?: number; mem_total?: number; swap?: number; disk: number; disk_used?: number; disk_total?: number; load1?: number; load5?: number; load15?: number; rx?: number; tx?: number; rx_total?: number; tx_total?: number; uptime?: number; procs?: number; conns?: number }

export function evaluateThresholds(samples: Sample[], th: Record<string, number>, firing: Record<string, number>) {
  const window = samples.slice(-3);
  const events: { metric: string; value: number; limit: number; ok: boolean }[] = [];
  const next: Record<string, number> = { ...firing };
  if (!window.length) return { events, next };
  const avg = (k: keyof Sample) => window.reduce((a, s) => a + (Number(s[k]) || 0), 0) / window.length;
  for (const metric of ['cpu', 'mem', 'disk', 'load'] as const) {
    const limit = Number(th[metric] || 0);
    if (!limit) continue;
    const v = Math.round(avg(metric === 'load' ? 'load1' : metric) * 10) / 10;
    // hysteresis: clear 5 points below the limit
    if (v >= limit && !firing[metric]) { next[metric] = v; events.push({ metric, value: v, limit, ok: false }); }
    else if (firing[metric] && v < limit - (metric === 'load' ? 0.5 : 5)) { delete next[metric]; events.push({ metric, value: v, limit, ok: true }); }
  }
  return { events, next };
}

export async function agentRoute(req: Request, env: Env, ctx: ExecutionContext, action: string): Promise<Response> {
  const hash = await sha256hex(bearer(req));
  const a = await env.DB.prepare('SELECT * FROM agents WHERE token_hash = ?').bind(hash).first<any>();
  if (!a) throw new HttpError(401, 'invalid token');
  const cfg = { report_s: a.report_s, sample_s: a.sample_s, thresholds: parseJSON(a.thresholds, {}) };
  if (action === 'config') return json({ ...cfg, monitors: await assignments(env, `agent:${a.id}`) });
  if (action !== 'report' || req.method !== 'POST') throw new HttpError(404, 'not found');

  const body = await req.json<{ info?: Record<string, unknown>; samples?: Sample[]; results?: any[] }>();
  const samples = (body.samples || []).slice(-120).map((s) => ({
    t: Math.round(s.t), cpu: r1(s.cpu), mem: r1(s.mem), disk: r1(s.disk), load1: r2(s.load1), load5: r2(s.load5), load15: r2(s.load15),
    rx: Math.round(s.rx || 0), tx: Math.round(s.tx || 0), mem_used: s.mem_used, mem_total: s.mem_total, disk_used: s.disk_used, disk_total: s.disk_total,
    swap: r1(s.swap), uptime: s.uptime, procs: s.procs, rx_total: s.rx_total, tx_total: s.tx_total,
  }));
  const ts = now();
  const firing = parseJSON<Record<string, number>>(a.alerts, {});
  const { events, next } = evaluateThresholds(samples, cfg.thresholds, firing);
  const latest = samples[samples.length - 1];
  const stmts: D1PreparedStatement[] = [];
  if (samples.length) stmts.push(env.DB.prepare('INSERT INTO agent_metrics (agent_id, ts, samples) VALUES (?,?,?)').bind(a.id, ts, JSON.stringify(samples)));
  stmts.push(env.DB.prepare('UPDATE agents SET last_seen = ?, online = 1, latest = ?, alerts = ?, info = ? WHERE id = ?')
    .bind(ts, latest ? JSON.stringify(latest) : a.latest, JSON.stringify(next), body.info ? JSON.stringify(body.info) : a.info, a.id));
  await env.DB.batch(stmts);

  const notes: NotifyEvent[] = [];
  const subject = { channels: a.channels, group_id: a.group_id, type: 'agent' };
  if (!a.online) notes.push({ kind: 'agent_online', vars: { name: a.name }, subject });
  for (const e of events) notes.push({ kind: e.ok ? 'threshold_ok' : 'threshold', vars: { name: a.name, metric: e.metric.toUpperCase(), value: e.value, limit: e.limit }, subject });
  if (notes.length) ctx.waitUntil(Promise.allSettled(notes.map((n) => notify(env, n))));

  if (body.results?.length) await ingestResults(env, ctx, `agent:${a.id}`, `agent:${a.id}`, body.results);
  return json({ ok: true, ...cfg, monitors: await assignments(env, `agent:${a.id}`) });
}
const r1 = (n: unknown) => (n == null ? undefined : Math.round(Number(n) * 10) / 10) as number;
const r2 = (n: unknown) => (n == null ? undefined : Math.round(Number(n) * 100) / 100) as number;

// ---------------- Push heartbeat ----------------
/**
 * GET/POST /api/push/<token>?status=up|down&msg=...&ping=123
 * Write-thrifty: an accepted push is written at most once per half interval
 * unless the state changes.
 */
export async function pushRoute(req: Request, env: Env, ctx: ExecutionContext, token: string): Promise<Response> {
  const m = await env.DB.prepare("SELECT * FROM monitors WHERE type = 'push' AND target = ? AND enabled = 1").bind(token).first<MonitorRow>();
  if (!m) throw new HttpError(404, 'unknown push token');
  const url = new URL(req.url);
  const down = (url.searchParams.get('status') || 'up').toLowerCase() === 'down';
  const ping = url.searchParams.get('ping');
  const msg = url.searchParams.get('msg') || undefined;
  const ts = now();
  const st = await env.DB.prepare('SELECT status, last_push FROM monitor_state WHERE monitor_id = ?').bind(m.id).first<{ status: number; last_push: number }>();
  const stale = !st || ts - st.last_push >= m.interval_s / 2;
  const changes = !st || (down ? st.status !== STATUS.DOWN : st.status !== STATUS.UP);
  if (stale || changes) {
    await env.DB.prepare('INSERT INTO monitor_state (monitor_id, last_push) VALUES (?, ?) ON CONFLICT(monitor_id) DO UPDATE SET last_push = excluded.last_push').bind(m.id, ts).run();
  }
  if (changes) {
    await applyResults(env, ctx, 'push', [{ m, r: { status: down ? STATUS.DOWN : STATUS.UP, latency: ping ? parseInt(ping, 10) : undefined, msg } }]);
  }
  return json({ ok: true });
}
