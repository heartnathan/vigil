import { activeMaintenance, maintActive, MaintRow } from '../engine';
import { Env, STATUS, Status, ids, now, parseJSON } from '../lib/util';

/**
 * Two-layer cache for public reads:
 *  1. in-isolate memory (works everywhere, including workers.dev)
 *  2. Cache API (per data centre; free, no limits; no-op on workers.dev)
 * Each layer has its own TTL per data slice, so 90-day history is read from D1
 * about once an hour, while live status refreshes every minute.
 */
const mem = new Map<string, { exp: number; val: unknown }>();
/** Admin writes clear this isolate's memory layer; other data centres catch up within the TTL. */
export function clearMemCache() { mem.clear(); }
let skipEdge = 0;
export function bypassEdgeCacheFor(seconds: number) { skipEdge = Date.now() + seconds * 1000; }
export async function cached<T>(key: string, ttl: number, fn: () => Promise<T>): Promise<T> {
  const t = Date.now();
  const hit = mem.get(key);
  if (hit && hit.exp > t) return hit.val as T;
  const req = new Request(`https://vigil.cache/${encodeURIComponent(key)}`);
  try {
    const c = Date.now() < skipEdge ? undefined : await caches.default.match(req);
    if (c) { const val = (await c.json()) as T; mem.set(key, { exp: t + ttl * 500, val }); return val; }
  } catch { /* no cache API */ }
  const val = await fn();
  mem.set(key, { exp: t + ttl * 1000, val });
  if (mem.size > 200) mem.delete(mem.keys().next().value!);
  try { await caches.default.put(req, new Response(JSON.stringify(val), { headers: { 'cache-control': `max-age=${ttl}` } })); } catch { /* ignore */ }
  return val;
}

export interface PubMonitor {
  id: number; name: string; type: string; group: string | null; status: Status; since: number; latency: number | null;
  msg: string; via: string | null; ttft?: number | null; cert_days?: number; domain_days?: number;
  uptime24: number | null; uptime30: number | null; uptime90: number | null; days: (number | null)[]; lat_days: (number | null)[];
}

const DAYS = 90;

/** Which monitors belong on a page kind. */
function onPage(kind: string, m: { type: string; config: string }): boolean {
  if (m.type === 'ai') return kind === 'ai';
  if (m.type === 'sub') return (parseJSON<any>(m.config, {}).page || 'monitors') === kind;
  return kind === 'monitors';
}

async function history(env: Env, idList: number[]) {
  return cached(`hist:${idList.join(',')}`, 3600, async () => {
    if (!idList.length) return {} as Record<number, [number, number, number, number | null][]>;
    const from = (Math.floor(now() / 86400) - DAYS) * 86400;
    const { results } = await env.DB.prepare(`SELECT monitor_id, day, up, total, lat_avg FROM uptime_daily WHERE day >= ? AND monitor_id IN (${idList.map(() => '?').join(',')})`)
      .bind(from, ...idList).all<{ monitor_id: number; day: number; up: number; total: number; lat_avg: number | null }>();
    const out: Record<number, [number, number, number, number | null][]> = {};
    for (const r of results) (out[r.monitor_id] ||= []).push([r.day, r.up, r.total, r.lat_avg]);
    return out;
  });
}

async function today(env: Env) {
  return cached('today', 600, async () => {
    const from = Math.floor(now() / 86400) * 86400;
    const { results } = await env.DB.prepare('SELECT monitor_id, SUM(up) up, SUM(total) total, SUM(lat_sum) ls, SUM(lat_n) ln FROM uptime_hourly WHERE hour >= ? GROUP BY monitor_id').bind(from).all<any>();
    const last24 = await env.DB.prepare('SELECT monitor_id, SUM(up) up, SUM(total) total FROM uptime_hourly WHERE hour >= ? GROUP BY monitor_id').bind(now() - 86400).all<any>();
    return {
      day: Object.fromEntries(results.map((r) => [r.monitor_id, [r.up, r.total, r.ln ? Math.round(r.ls / r.ln) : null]])),
      h24: Object.fromEntries(last24.results.map((r) => [r.monitor_id, [r.up, r.total]])),
    } as { day: Record<number, [number, number, number | null]>; h24: Record<number, [number, number]> };
  });
}

/** Current hour, straight from batched beats (aggregated inside D1). */
async function live(env: Env) {
  return cached('live', 60, async () => {
    const from = Math.floor(now() / 3600) * 3600;
    const [cur, states, groups, mons] = await Promise.all([
      env.DB.prepare(
        `SELECT CAST(json_extract(j.value,'$[0]') AS INTEGER) mid,
          SUM(CASE WHEN json_extract(j.value,'$[1]') IN (1,4) THEN 1 ELSE 0 END) up,
          SUM(CASE WHEN json_extract(j.value,'$[1]') IN (0,1,4) THEN 1 ELSE 0 END) total,
          AVG(json_extract(j.value,'$[2]')) lat, AVG(json_extract(j.value,'$[4]')) ttft, MAX(b.ts) last
         FROM beats b, json_each(b.data) j WHERE b.ts >= ? GROUP BY mid`).bind(from).all<any>(),
      env.DB.prepare('SELECT * FROM monitor_state').all<any>(),
      env.DB.prepare('SELECT * FROM groups ORDER BY sort, id').all<any>(),
      env.DB.prepare('SELECT id, name, type, target, config, group_id, sort, runner FROM monitors WHERE enabled = 1 AND public = 1 ORDER BY sort, id').all<any>(),
    ]);
    const subs = await env.DB.prepare('SELECT id, name FROM subscriptions').all<any>();
    return { cur: cur.results, states: states.results, groups: groups.results, mons: mons.results, subs: subs.results, ts: now() };
  });
}

export async function monitorsData(env: Env, kind: 'monitors' | 'ai', groupFilter: number[] = []) {
  const L = await live(env);
  const mons = L.mons.filter((m: any) => onPage(kind, m) && (!groupFilter.length || groupFilter.includes(m.group_id)));
  const idList = mons.map((m: any) => m.id);
  const [H, T] = await Promise.all([history(env, idList), today(env)]);
  const st = new Map(L.states.map((s: any) => [s.monitor_id, s]));
  const cur = new Map(L.cur.map((c: any) => [c.mid, c]));
  const grp = new Map(L.groups.map((g: any) => [g.id, g.name]));
  const subName = new Map(L.subs.map((s: any) => [s.id, s.name]));
  const dayNow = Math.floor(now() / 86400) * 86400;

  const items: PubMonitor[] = mons.map((m: any) => {
    const s: any = st.get(m.id) || {};
    const c: any = cur.get(m.id);
    const extra = parseJSON<any>(s.extra, {});
    const days: (number | null)[] = new Array(DAYS).fill(null);
    const latDays: (number | null)[] = new Array(DAYS).fill(null);
    let up30 = 0, tot30 = 0, up90 = 0, tot90 = 0;
    for (const [day, up, total, lat] of H[m.id] || []) {
      const idx = DAYS - 1 - Math.round((dayNow - day) / 86400);
      if (idx < 0 || idx >= DAYS) continue;
      days[idx] = total ? up / total : null; latDays[idx] = lat;
      up90 += up; tot90 += total;
      if (idx >= DAYS - 30) { up30 += up; tot30 += total; }
    }
    const td = T.day[m.id];
    const tUp = (td?.[0] || 0) + (c?.up || 0), tTot = (td?.[1] || 0) + (c?.total || 0);
    if (tTot) { days[DAYS - 1] = tUp / tTot; latDays[DAYS - 1] = c?.lat ? Math.round(c.lat) : td?.[2] ?? null; up30 += tUp; tot30 += tTot; up90 += tUp; tot90 += tTot; }
    const h = T.h24[m.id];
    const u24 = (h?.[0] || 0) + (c?.up || 0), t24 = (h?.[1] || 0) + (c?.total || 0);
    const cfg = m.type === 'sub' ? parseJSON<any>(m.config, {}) : null;
    return {
      id: m.id, name: m.name, type: m.type, group: m.group_id ? (grp.get(m.group_id) as string) ?? null : null,
      status: (s.status ?? STATUS.PENDING) as Status, since: s.since || 0,
      latency: c?.lat != null ? Math.round(c.lat) : s.latency ?? null, ttft: c?.ttft != null ? Math.round(c.ttft) : null,
      msg: s.status === STATUS.UP ? '' : (s.message || ''), via: cfg ? ((subName.get(cfg.sub_id) as string) ?? null) : null,
      cert_days: extra.cert_days, domain_days: extra.domain_days,
      uptime24: t24 ? u24 / t24 : null, uptime30: tot30 ? up30 / tot30 : null, uptime90: tot90 ? up90 / tot90 : null,
      days, lat_days: latDays,
    };
  });
  return { items, ts: L.ts };
}

export function overall(items: { status: Status }[]): string {
  if (!items.length) return 'empty';
  const down = items.filter((i) => i.status === STATUS.DOWN).length;
  if (down && down >= Math.ceil(items.length / 2)) return 'major';
  if (down) return 'partial';
  if (items.some((i) => i.status === STATUS.DEGRADED)) return 'degraded';
  if (items.every((i) => i.status === STATUS.MAINT)) return 'maint';
  return 'ok';
}

export async function incidentsData(env: Env, days = 14) {
  return cached(`inc:${days}`, 120, async () => {
    const { results } = await env.DB.prepare(
      'SELECT i.id, i.title, i.body, i.severity, i.started_at, i.resolved_at, i.monitor_id FROM incidents i LEFT JOIN monitors m ON m.id = i.monitor_id WHERE i.public = 1 AND (m.public IS NULL OR m.public = 1) AND i.started_at > ? ORDER BY i.started_at DESC LIMIT 50',
    ).bind(now() - days * 86400).all<any>();
    return results;
  });
}

export async function maintenanceData(env: Env) {
  return cached('maint', 60, async () => {
    const ts = now();
    const { results } = await env.DB.prepare('SELECT * FROM maintenance WHERE (repeat_s > 0 OR ends_at > ?) AND starts_at < ?').bind(ts, ts + 7 * 86400).all<MaintRow>();
    return results.map((m) => {
      const [active, s, e] = maintActive(m, ts);
      let start = s, end = e;
      if (!active && m.repeat_s && ts >= e) { start = s + m.repeat_s; end = e + m.repeat_s; }
      return { id: m.id, title: m.title, body: m.body, active, start, end, pages: ids(m.pages) };
    }).filter((m) => m.active || m.start > ts && m.start < ts + 7 * 86400);
  });
}

export async function pageInMaintenance(env: Env, pageId: number) {
  const list = await maintenanceData(env);
  return list.find((m) => m.active && m.pages.includes(pageId)) || null;
}

export async function serversData(env: Env, groupFilter: number[] = []) {
  return cached(`servers:${groupFilter.join(',')}`, 30, async () => {
    const { results } = await env.DB.prepare('SELECT id, name, info, latest, online, last_seen, alerts, group_id, report_s FROM agents WHERE public = 1 ORDER BY sort, id').all<any>();
    const g = await env.DB.prepare("SELECT id, name FROM groups WHERE page = 'servers'").all<any>();
    const gm = new Map(g.results.map((x: any) => [x.id, x.name]));
    return results.filter((a) => !groupFilter.length || groupFilter.includes(a.group_id)).map((a) => ({
      id: a.id, name: a.name, group: gm.get(a.group_id) ?? null, online: !!a.online, last_seen: a.last_seen,
      info: publicInfo(parseJSON(a.info, {})), latest: parseJSON(a.latest, {}), alerts: Object.keys(parseJSON(a.alerts, {})),
    }));
  });
}

function publicInfo(i: any) {
  // Never publish hostnames/IPs: only hardware/OS facts.
  return { os: i.os, os_version: i.os_version, arch: i.arch, cpu: i.cpu, cores: i.cores, mem_total: i.mem_total, disk_total: i.disk_total, virt: i.virt, country: i.country, agent: i.agent };
}

export async function agentMetrics(env: Env, id: number, hours: number) {
  hours = Math.max(1, Math.min(48, hours));
  return cached(`am:${id}:${hours}`, 60, async () => {
    const a = await env.DB.prepare('SELECT public FROM agents WHERE id = ?').bind(id).first<any>();
    if (!a?.public) return { points: [] };
    const { results } = await env.DB.prepare('SELECT samples FROM agent_metrics WHERE agent_id = ? AND ts > ? ORDER BY ts').bind(id, now() - hours * 3600).all<any>();
    let pts = results.flatMap((r) => parseJSON<any[]>(r.samples, [])).map((s) => [s.t, s.cpu, s.mem, s.disk, s.load1 ?? null, s.rx ?? 0, s.tx ?? 0]);
    // Downsample to <= 360 points to keep payload and client CPU small.
    if (pts.length > 360) { const step = pts.length / 360; pts = Array.from({ length: 360 }, (_, i) => pts[Math.floor(i * step)]); }
    return { points: pts };
  });
}

export { activeMaintenance };
