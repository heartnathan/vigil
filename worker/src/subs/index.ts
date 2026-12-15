import { CheckResult, MonitorRow } from '../checks/index';
import { Env, STATUS, Status, errMsg, parseJSON, sha256hex, timed } from '../lib/util';
import { applyResults } from '../engine';

export interface SubRow {
  id: number; name: string; kind: string; url: string; descriptor: string; interval_s: number; page: string;
  group_id: number | null; include: string; enabled: number; last_hash: string; last_error: string;
}

export interface Component { key: string; name: string; status: Status; latency?: number; msg?: string }

export const SUB_KINDS = ['uptime-kuma', 'vigil', 'statuspage', 'json'];

async function getJSON(url: string): Promise<any> {
  const res = await timed(15000, (signal) => fetch(url, { headers: { accept: 'application/json', 'user-agent': 'Vigil-Subscriber/0.1' }, signal }));
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}`);
  const len = Number(res.headers.get('content-length') || 0);
  if (len > 2_000_000) throw new Error('response too large');
  return res.json();
}

/** Tiny path resolver: "data.items", "$.a.b[0].c" */
export function pick(obj: any, path: string | undefined): any {
  if (!path || path === '$') return obj;
  return path.replace(/^\$\.?/, '').split(/\.|\[(\d+)\]/).filter(Boolean).reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

const WORD_STATUS: Record<string, Status> = {
  up: 1, ok: 1, operational: 1, online: 1, healthy: 1, true: 1, '1': 1, green: 1, normal: 1, available: 1,
  down: 0, major_outage: 0, outage: 0, offline: 0, error: 0, false: 0, '0': 0, red: 0, unavailable: 0, critical: 0,
  degraded: 4, degraded_performance: 4, partial_outage: 4, warning: 4, yellow: 4, slow: 4,
  maintenance: 3, under_maintenance: 3, '3': 3, pending: 2, unknown: 2, '2': 2,
};

export function mapStatus(v: unknown, custom?: Record<string, number>): Status {
  const k = String(v).toLowerCase();
  if (custom && k in custom) return custom[k] as Status;
  return (WORD_STATUS[k] ?? STATUS.PENDING) as Status;
}

export async function loadComponents(kind: string, url: string, descriptor: Record<string, any>): Promise<Component[]> {
  switch (kind) {
    case 'uptime-kuma': {
      // url: https://host/status/<slug>
      const u = new URL(url);
      const slug = u.pathname.split('/').filter(Boolean).pop()!;
      const base = `${u.protocol}//${u.host}`;
      const [page, hb] = await Promise.all([getJSON(`${base}/api/status-page/${slug}`), getJSON(`${base}/api/status-page/heartbeat/${slug}`)]);
      const out: Component[] = [];
      for (const g of page.publicGroupList || []) for (const m of g.monitorList || []) {
        const beats = hb.heartbeatList?.[m.id] || [];
        const last = beats[beats.length - 1];
        out.push({ key: String(m.id), name: m.name, status: last ? mapStatus(String(last.status)) : STATUS.PENDING, latency: last?.ping ?? undefined, msg: last?.msg || undefined });
      }
      return out;
    }
    case 'statuspage': {
      const base = url.replace(/\/+$/, '').replace(/\/api\/v2\/.*$/, '');
      const body = await getJSON(`${base}/api/v2/summary.json`);
      return (body.components || []).filter((c: any) => !c.group).slice(0, 600).map((c: any) => ({ key: c.id, name: c.name, status: mapStatus(c.status) }));
    }
    case 'vigil': {
      // Another Vigil instance: https://status.example.com (monitors) or .../ai
      const u = new URL(url);
      const which = u.pathname.replace(/\/+$/, '').endsWith('/ai') ? 'ai' : 'monitors';
      const body = await getJSON(`${u.protocol}//${u.host}/api/public/${which}.json`);
      return (body.items || []).map((m: any) => ({ key: String(m.id), name: m.name, status: m.status as Status, latency: m.latency ?? undefined }));
    }
    case 'json':
    default: {
      const body = await getJSON(descriptor.url || url);
      const items = pick(body, descriptor.items);
      const list: any[] = Array.isArray(items) ? items : items && typeof items === 'object' ? Object.entries(items).map(([k, v]) => ({ __key: k, ...(v as any) })) : [];
      return list.slice(0, 200).map((it, i) => ({
        key: String(pick(it, descriptor.key || 'id') ?? it.__key ?? i),
        name: String(pick(it, descriptor.name || 'name') ?? it.__key ?? `#${i + 1}`),
        status: mapStatus(pick(it, descriptor.status || 'status'), descriptor.status_map),
        latency: descriptor.latency ? Number(pick(it, descriptor.latency)) || undefined : undefined,
        msg: descriptor.message ? String(pick(it, descriptor.message) ?? '') : undefined,
      }));
    }
  }
}

export async function fetchSubscription(env: Env, ctx: ExecutionContext, s: SubRow): Promise<Component[]> {
  let comps: Component[];
  try {
    comps = await loadComponents(s.kind, s.url, parseJSON(s.descriptor, {}));
  } catch (e) {
    const msg = errMsg(e);
    if (msg !== s.last_error) await env.DB.prepare('UPDATE subscriptions SET last_error = ? WHERE id = ?').bind(msg, s.id).run();
    return [];
  }
  const include = s.include.split(',').map((x) => x.trim()).filter(Boolean);
  if (include.length) comps = comps.filter((c) => include.includes(c.name) || include.includes(c.key));

  // Make sure each component has a virtual monitor (written only the first time it appears).
  const { results: existing } = await env.DB.prepare("SELECT * FROM monitors WHERE type = 'sub' AND target LIKE ?").bind(`${s.id}:%`).all<MonitorRow>();
  const byTarget = new Map(existing.map((m) => [m.target, m]));
  const missing = comps.filter((c) => !byTarget.has(`${s.id}:${c.key}`));
  if (missing.length) {
    await env.DB.batch(missing.map((c, i) => env.DB.prepare(
      "INSERT INTO monitors (name, type, target, interval_s, runner, config, group_id, sort) VALUES (?, 'sub', ?, ?, 'sub', ?, ?, ?)",
    ).bind(`${s.name} / ${c.name}`, `${s.id}:${c.key}`, s.interval_s, JSON.stringify({ sub_id: s.id, page: s.page }), s.group_id, 1000 + i)));
    const { results } = await env.DB.prepare("SELECT * FROM monitors WHERE type = 'sub' AND target LIKE ?").bind(`${s.id}:%`).all<MonitorRow>();
    results.forEach((m) => byTarget.set(m.target, m));
  }

  const hash = await sha256hex(JSON.stringify(comps.map((c) => [c.key, c.status])));
  if (hash !== s.last_hash || s.last_error) {
    await env.DB.prepare("UPDATE subscriptions SET last_hash = ?, last_error = '', last_fetch = unixepoch() WHERE id = ?").bind(hash, s.id).run();
  }
  const results: { m: MonitorRow; r: CheckResult }[] = [];
  for (const c of comps) {
    const m = byTarget.get(`${s.id}:${c.key}`);
    if (m && m.enabled) results.push({ m, r: { status: c.status, latency: c.latency, msg: c.msg } });
  }
  await applyResults(env, ctx, `sub:${s.id}`, results);
  return comps;
}

/** Subscription repositories: index.json lists templates. */
export interface RepoIndex { name: string; version?: number; templates: { id: string; name: string; kind: string; description?: string; url?: string; url_hint?: string; descriptor?: any; page?: string; include?: string; tags?: string[] }[] }

export async function loadRepo(env: Env, repo: { id: number; url: string; cache: string; fetched_at: number }): Promise<RepoIndex> {
  const fresh = Date.now() / 1000 - repo.fetched_at < 6 * 3600;
  if (fresh && repo.cache) return parseJSON(repo.cache, { name: '', templates: [] });
  const body = (await getJSON(repo.url)) as RepoIndex;
  if (!Array.isArray(body.templates)) throw new Error('not a Vigil subscription repository (missing templates[])');
  // Resolve template files listed by path
  const base = repo.url.replace(/[^/]+$/, '');
  for (const t of body.templates as any[]) {
    if (typeof t === 'object' && t.file && !t.kind) Object.assign(t, await getJSON(new URL(t.file, base).toString()).catch(() => ({})));
  }
  await env.DB.prepare('UPDATE sub_repos SET cache = ?, fetched_at = unixepoch() WHERE id = ?').bind(JSON.stringify(body).slice(0, 200_000), repo.id).run();
  return body;
}
