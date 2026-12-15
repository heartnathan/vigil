import { CheckResult, MonitorRow, WORKER_TYPES, checkDomainExpiry, checkSSLExpiry, hostOf, runCheck } from './checks/index';
import { Env, STATUS, Status, ids, now, parseJSON, sign } from './lib/util';
import { NotifyEvent, fmtDuration, notify } from './notify/index';
import { fetchSubscription } from './subs/index';

export interface StateRow {
  monitor_id: number; status: Status; fails: number; since: number; last_check: number; last_push: number;
  latency: number | null; message: string; extra: string;
}

export interface MaintRow { id: number; title: string; body: string; starts_at: number; ends_at: number; pages: string; monitors: string; repeat_s: number }

/** Is a maintenance window active at `ts`? Handles daily/weekly repeats. Returns [active, currentStart, currentEnd]. */
export function maintActive(m: MaintRow, ts: number): [boolean, number, number] {
  if (!m.repeat_s) return [ts >= m.starts_at && ts < m.ends_at, m.starts_at, m.ends_at];
  if (ts < m.starts_at) return [false, m.starts_at, m.ends_at];
  const len = m.ends_at - m.starts_at;
  const k = Math.floor((ts - m.starts_at) / m.repeat_s);
  const s = m.starts_at + k * m.repeat_s;
  return [ts >= s && ts < s + len, s, s + len];
}

export async function activeMaintenance(env: Env, ts = now()): Promise<MaintRow[]> {
  const { results } = await env.DB.prepare('SELECT * FROM maintenance WHERE starts_at <= ? AND (repeat_s > 0 OR ends_at > ?)').bind(ts, ts).all<MaintRow>();
  return results.filter((m) => maintActive(m, ts)[0]);
}

export function mutedSet(active: MaintRow[]): { all: boolean; ids: Set<number> } {
  const set = new Set<number>();
  let all = false;
  for (const m of active) {
    if (m.monitors === '-') continue;
    if (!m.monitors.trim()) all = true;
    else ids(m.monitors).forEach((i) => set.add(i));
  }
  return { all, ids: set };
}

/** Deterministic slot scheduling: no per-check "next_due" writes. */
export function isDue(id: number, intervalS: number, minute: number): boolean {
  const k = Math.max(1, Math.round(intervalS / 60));
  return minute % k === id % k;
}

/**
 * Persist a batch of results: ONE beats row for the whole batch, plus a state row
 * only for monitors whose state actually changed.
 */
export async function applyResults(
  env: Env, ctx: ExecutionContext, source: string,
  results: { m: MonitorRow; r: CheckResult }[],
): Promise<void> {
  if (!results.length) return;
  const ts = now();
  const idList = results.map((x) => x.m.id);
  const { results: states } = await env.DB.prepare(`SELECT * FROM monitor_state WHERE monitor_id IN (${idList.map(() => '?').join(',')})`).bind(...idList).all<StateRow>();
  const byId = new Map(states.map((s) => [s.monitor_id, s]));
  const muted = mutedSet(await activeMaintenance(env, ts));
  const stmts: D1PreparedStatement[] = [];
  const events: NotifyEvent[] = [];
  const beat: (number | string | null)[][] = [];

  for (const { m, r } of results) {
    const isMuted = muted.all || muted.ids.has(m.id);
    const prev = byId.get(m.id);
    const prevStatus = (prev?.status ?? STATUS.PENDING) as Status;
    let fails = prev?.fails ?? 0;
    let status: Status;
    if (r.status === STATUS.DOWN) {
      fails += 1;
      status = fails >= Math.max(1, m.retries) ? STATUS.DOWN : (prevStatus === STATUS.DOWN ? STATUS.DOWN : prevStatus === STATUS.PENDING ? STATUS.PENDING : prevStatus);
    } else if (r.status === STATUS.PENDING) {
      status = prevStatus; // unknown result: keep state
    } else {
      fails = 0;
      status = r.status;
    }
    if (isMuted) status = STATUS.MAINT;
    else if (prevStatus === STATUS.MAINT && r.status !== STATUS.DOWN) status = r.status === STATUS.PENDING ? STATUS.PENDING : r.status;

    // beat entry: [id, status, latency, msg?, ttft?] (ttft kept here, not in state, to avoid a state write per AI check)
    const entry: (number | string | null)[] = [m.id, isMuted ? STATUS.MAINT : r.status, r.latency ?? null];
    const ttft = r.extra?.ttft as number | undefined;
    if (r.extra && 'ttft' in r.extra) { const { ttft: _t, ...rest } = r.extra; r.extra = Object.keys(rest).length ? rest : undefined; }
    if ((r.status !== STATUS.UP && r.msg) || ttft !== undefined) entry.push(r.status !== STATUS.UP && r.msg ? r.msg.slice(0, 120) : null);
    if (ttft !== undefined) entry.push(ttft);
    beat.push(entry);

    const prevExtra = parseJSON<Record<string, unknown>>(prev?.extra, {});
    const extra = r.extra ? { ...prevExtra, ...r.extra } : prevExtra;
    const extraChanged = r.extra && JSON.stringify(extra) !== (prev?.extra || '{}');
    const statusChanged = status !== prevStatus;
    const failsChanged = fails !== (prev?.fails ?? 0);

    if (!prev || statusChanged || failsChanged || extraChanged) {
      stmts.push(env.DB.prepare(
        `INSERT INTO monitor_state (monitor_id, status, fails, since, last_check, latency, message, extra) VALUES (?,?,?,?,?,?,?,?)
         ON CONFLICT(monitor_id) DO UPDATE SET status=excluded.status, fails=excluded.fails, since=excluded.since,
         last_check=excluded.last_check, latency=excluded.latency, message=excluded.message, extra=excluded.extra`,
      ).bind(m.id, status, fails, statusChanged || !prev ? ts : prev.since, ts, r.latency ?? null, r.msg ?? '', JSON.stringify(extra)));
    }

    if (!prev && status === STATUS.DOWN && !isMuted && m.type !== 'sub') {
      // First ever result is a failure: record the incident quietly (no alert for a brand-new monitor).
      stmts.push(env.DB.prepare('INSERT INTO incidents (monitor_id, title, body, started_at) VALUES (?,?,?,?)').bind(m.id, m.name, r.msg || '', ts));
    }
    if (statusChanged && !isMuted && prev && prevStatus !== STATUS.MAINT) {
      const subject = { tags: m.tags, group_id: m.group_id, type: m.type, channels: m.channels };
      const dur = ts - (prev.since || ts);
      if (m.type === 'sub') {
        events.push({ kind: 'sub_change', vars: { name: m.name.split(' / ')[0], component: m.name, status: `status.${status}` }, reason: r.msg, subject });
      } else if (status === STATUS.DOWN) {
        events.push({ kind: 'down', vars: { name: m.name }, reason: r.msg, subject });
        stmts.push(env.DB.prepare('INSERT INTO incidents (monitor_id, title, body, started_at) VALUES (?,?,?,?)').bind(m.id, m.name, r.msg || '', ts));
      } else if (status === STATUS.UP && (prevStatus === STATUS.DOWN || prevStatus === STATUS.DEGRADED) ) {
        if (prevStatus === STATUS.DOWN) {
          events.push({ kind: 'up', vars: { name: m.name, d: fmtDuration(dur) }, subject });
          stmts.push(env.DB.prepare('UPDATE incidents SET resolved_at = ? WHERE monitor_id = ? AND resolved_at IS NULL AND manual = 0').bind(ts, m.id));
        }
      } else if (status === STATUS.DEGRADED && prevStatus === STATUS.UP) {
        const days = (r.extra?.cert_days ?? r.extra?.domain_days) as number | undefined;
        if (m.type === 'ssl' || m.type === 'tls') events.push({ kind: 'cert', vars: { name: m.name, n: days ?? '?' }, subject });
        else if (m.type === 'domain') events.push({ kind: 'domain', vars: { name: m.name, n: days ?? '?' }, subject });
        else events.push({ kind: 'degraded', vars: { name: m.name }, reason: r.msg, subject });
      }
    }
    // Expiry side-checks on HTTP monitors (cert_days / domain_days in extra)
    if (r.extra && !isMuted && m.type !== 'ssl' && m.type !== 'domain') {
      const cfg = parseJSON<Record<string, any>>(m.config, {});
      const subject = { tags: m.tags, group_id: m.group_id, type: m.type, channels: m.channels };
      const cd = r.extra.cert_days as number | undefined, dd = r.extra.domain_days as number | undefined;
      if (cd !== undefined && cd <= (cfg.cert_warn_days ?? 14) && cd !== prevExtra.cert_days) events.push({ kind: 'cert', vars: { name: m.name, n: cd }, subject });
      if (dd !== undefined && dd <= (cfg.domain_warn_days ?? 30) && dd !== prevExtra.domain_days) events.push({ kind: 'domain', vars: { name: m.name, n: dd }, subject });
    }
  }

  stmts.unshift(env.DB.prepare('INSERT INTO beats (ts, source, data) VALUES (?,?,?)').bind(ts, source, JSON.stringify(beat)));
  await env.DB.batch(stmts);
  if (events.length) ctx.waitUntil(Promise.allSettled(events.map((e) => notify(env, e))));
}

async function runWithSideChecks(env: Env, m: MonitorRow, minute: number): Promise<CheckResult> {
  const r = await runCheck(env, m);
  const cfg = parseJSON<Record<string, any>>(m.config, {});
  if ((m.type === 'http' || m.type === 'keyword') && (cfg.ssl_check || cfg.domain_check)) {
    // Expiry changes slowly: refresh every 12 hours in this monitor's own slot.
    if (isDue(m.id, 720 * 60, minute)) {
      const host = hostOf(m.target);
      const extra: Record<string, unknown> = {};
      if (cfg.ssl_check && m.target.startsWith('https')) {
        const s = await checkSSLExpiry(host, cfg, 15000).catch(() => null);
        if (s?.extra) Object.assign(extra, s.extra);
      }
      if (cfg.domain_check) {
        const d = await checkDomainExpiry(host, cfg, 15000).catch(() => null);
        if (d?.extra) Object.assign(extra, d.extra);
      }
      if (Object.keys(extra).length) r.extra = { ...(r.extra || {}), ...extra };
    }
  }
  return r;
}

export async function runMonitors(env: Env, ctx: ExecutionContext, list: MonitorRow[], minute: number, source = 'cron') {
  const settled = await Promise.allSettled(list.map(async (m) => ({ m, r: await runWithSideChecks(env, m, minute) })));
  const results = settled.flatMap((s) => (s.status === 'fulfilled' ? [s.value] : []));
  await applyResults(env, ctx, source, results);
}

/** Push monitors: target holds the token; state.last_push is the last accepted push. */
async function evaluatePush(env: Env, ctx: ExecutionContext, list: MonitorRow[]) {
  if (!list.length) return;
  const ts = now();
  const { results } = await env.DB.prepare(`SELECT monitor_id, last_push, status FROM monitor_state WHERE monitor_id IN (${list.map(() => '?').join(',')})`)
    .bind(...list.map((m) => m.id)).all<{ monitor_id: number; last_push: number; status: number }>();
  const map = new Map(results.map((r) => [r.monitor_id, r]));
  const out = list.map((m) => {
    const cfg = parseJSON<Record<string, any>>(m.config, {});
    const grace = cfg.grace_s ?? Math.max(60, Math.round(m.interval_s * 0.5));
    const last = map.get(m.id)?.last_push ?? 0;
    const late = ts - last > m.interval_s + grace;
    return { m, r: { status: late ? STATUS.DOWN : STATUS.UP, msg: late ? (last ? `no push for ${fmtDuration(ts - last)}` : 'no push received yet') : 'push ok' } as CheckResult };
  });
  await applyResults(env, ctx, 'push', out);
}

export async function tick(env: Env, ctx: ExecutionContext, scheduled: number): Promise<void> {
  const minute = Math.floor(scheduled / 60000);
  const max = parseInt(env.MAX_CHECKS_PER_TICK || '35', 10);
  const { results: monitors } = await env.DB.prepare("SELECT * FROM monitors WHERE enabled = 1 AND runner = 'worker' AND type != 'sub'").all<MonitorRow>();
  const due = monitors.filter((m) => isDue(m.id, m.interval_s, minute));
  const push = due.filter((m) => m.type === 'push');
  const work = due.filter((m) => m.type !== 'push' && WORKER_TYPES.includes(m.type));
  // Rotate priority so an over-full tick never starves the same monitors.
  work.sort((a, b) => ((a.id * 7919 + minute) % 1000) - ((b.id * 7919 + minute) % 1000));

  const jobs: Promise<unknown>[] = [evaluatePush(env, ctx, push)];
  const chunks: MonitorRow[][] = [];
  for (let i = 0; i < work.length; i += max) chunks.push(work.slice(i, i + max));
  if (chunks[0]) jobs.push(runMonitors(env, ctx, chunks[0], minute));
  // Extra chunks: fan out to fresh invocations through a self service binding (each gets its own limits).
  const self = (env as any).SELF as Fetcher | undefined;
  for (const c of chunks.slice(1)) {
    if (!self) break;
    const body = JSON.stringify({ ids: c.map((m) => m.id), minute });
    jobs.push(sign(env, body).then((sig) => self.fetch('https://self/__internal/run', { method: 'POST', body, headers: { 'x-sig': sig } })));
  }
  jobs.push(runSubscriptions(env, ctx, minute));
  jobs.push(checkAgentsOffline(env, ctx));
  jobs.push(maintenanceEdges(env, ctx, scheduled));
  if (minute % 60 === 2) jobs.push(rollupHour(env, minute));
  if (minute % 1440 === 7) jobs.push(rollupDay(env, minute));
  await Promise.allSettled(jobs);
}

export async function runInternal(env: Env, ctx: ExecutionContext, body: { ids: number[]; minute: number }) {
  const list = body.ids.slice(0, 50);
  const { results } = await env.DB.prepare(`SELECT * FROM monitors WHERE id IN (${list.map(() => '?').join(',')})`).bind(...list).all<MonitorRow>();
  await runMonitors(env, ctx, results, body.minute, 'cron');
}

async function runSubscriptions(env: Env, ctx: ExecutionContext, minute: number) {
  const { results } = await env.DB.prepare('SELECT * FROM subscriptions WHERE enabled = 1').all<any>();
  const due = results.filter((s) => isDue(s.id, s.interval_s, minute)).slice(0, 8);
  for (const s of due) await fetchSubscription(env, ctx, s).catch(() => {});
}

async function checkAgentsOffline(env: Env, ctx: ExecutionContext) {
  const ts = now();
  const { results } = await env.DB.prepare('SELECT id, name, channels, group_id, report_s, last_seen FROM agents WHERE online = 1 AND last_seen < ? - report_s * 2 - 60').bind(ts).all<any>();
  if (!results.length) return;
  await env.DB.batch(results.map((a) => env.DB.prepare('UPDATE agents SET online = 0 WHERE id = ?').bind(a.id)));
  ctx.waitUntil(Promise.allSettled(results.map((a) => notify(env, { kind: 'agent_offline', vars: { name: a.name }, subject: { channels: a.channels, group_id: a.group_id, type: 'agent' } }))));
}

async function maintenanceEdges(env: Env, ctx: ExecutionContext, scheduled: number) {
  const ts = Math.floor(scheduled / 1000);
  const { results } = await env.DB.prepare('SELECT * FROM maintenance WHERE starts_at <= ? AND (repeat_s > 0 OR ends_at >= ?)').bind(ts, ts - 60).all<MaintRow>();
  for (const m of results) {
    const [, s, e] = maintActive(m, ts);
    if (ts >= s && ts - s < 60) ctx.waitUntil(notify(env, { kind: 'maint_start', vars: { name: m.title }, subject: { type: 'maintenance' } }));
    if (ts >= e && ts - e < 60) ctx.waitUntil(notify(env, { kind: 'maint_end', vars: { name: m.title }, subject: { type: 'maintenance' } }));
  }
}

/** Aggregate the previous hour from batched beats, inside D1 (no Worker CPU spent parsing JSON). */
export async function rollupHour(env: Env, minute: number) {
  const hourStart = (Math.floor(minute / 60) - 1) * 3600;
  await env.DB.prepare(
    `INSERT OR REPLACE INTO uptime_hourly (monitor_id, hour, up, total, lat_sum, lat_n)
     SELECT CAST(json_extract(j.value,'$[0]') AS INTEGER) AS mid, ?1,
       SUM(CASE WHEN json_extract(j.value,'$[1]') IN (1,4) THEN 1 ELSE 0 END),
       SUM(CASE WHEN json_extract(j.value,'$[1]') IN (0,1,4) THEN 1 ELSE 0 END),
       COALESCE(SUM(json_extract(j.value,'$[2]')),0),
       SUM(CASE WHEN json_extract(j.value,'$[2]') IS NOT NULL THEN 1 ELSE 0 END)
     FROM beats b, json_each(b.data) j WHERE b.ts >= ?1 AND b.ts < ?2 GROUP BY mid`,
  ).bind(hourStart, hourStart + 3600).run();
}

export async function rollupDay(env: Env, minute: number) {
  const dayStart = (Math.floor(minute / 1440) - 1) * 86400;
  const beatsKeep = parseInt(env.BEATS_RETENTION_H || '36', 10) * 3600;
  const metricsKeep = parseInt(env.AGENT_METRICS_RETENTION_H || '48', 10) * 3600;
  const ts = now();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT OR REPLACE INTO uptime_daily (monitor_id, day, up, total, lat_avg)
       SELECT monitor_id, ?1, SUM(up), SUM(total), CASE WHEN SUM(lat_n) > 0 THEN SUM(lat_sum) / SUM(lat_n) END
       FROM uptime_hourly WHERE hour >= ?1 AND hour < ?2 GROUP BY monitor_id`,
    ).bind(dayStart, dayStart + 86400),
    env.DB.prepare('DELETE FROM uptime_hourly WHERE hour < ?').bind(ts - 8 * 86400),
    env.DB.prepare('DELETE FROM uptime_daily WHERE day < ?').bind(ts - 400 * 86400),
    env.DB.prepare('DELETE FROM beats WHERE ts < ?').bind(ts - beatsKeep),
    env.DB.prepare('DELETE FROM agent_metrics WHERE ts < ?').bind(ts - metricsKeep),
    env.DB.prepare('DELETE FROM incidents WHERE started_at < ? AND resolved_at IS NOT NULL').bind(ts - 120 * 86400),
  ]);
}
