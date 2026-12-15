import { CHANNEL_TYPES, ChannelRow, sendTo } from '../notify/index';
import { ChannelRow as AIChannel, PROTOCOLS, listModels } from '../checks/ai';
import { MonitorRow, runCheck } from '../checks/index';
import { applyResults, runMonitors } from '../engine';
import { SUB_KINDS, fetchSubscription, loadComponents, loadRepo } from '../subs/index';
import { BUILTIN_THEMES, validateTheme } from '../pages/themes';
import {
  Env, HttpError, json, maskConfig, now, parseJSON, randomToken, sealConfig, seal, sha256hex,
} from '../lib/util';
import { LANGS } from '../lib/i18n';
import officialIndex from '../../../subscriptions/index.json';

type Kind = 'str' | 'int' | 'bool' | 'json' | 'secretjson' | 'secret';
interface Resource { table: string; fields: Record<string, Kind>; order?: string; pk?: string }

const R: Record<string, Resource> = {
  monitors: { table: 'monitors', order: "sort, id", fields: { name: 'str', type: 'str', target: 'str', interval_s: 'int', timeout_ms: 'int', retries: 'int', runner: 'str', config: 'secretjson', group_id: 'int', public: 'bool', enabled: 'bool', channels: 'str', tags: 'str', sort: 'int' } },
  groups: { table: 'groups', order: 'page, sort, id', fields: { name: 'str', page: 'str', sort: 'int' } },
  ai_channels: { table: 'ai_channels', fields: { name: 'str', protocol: 'str', base_url: 'str', api_key: 'secret', headers: 'json', params: 'json' } },
  agents: { table: 'agents', order: 'sort, id', fields: { name: 'str', report_s: 'int', sample_s: 'int', thresholds: 'json', public: 'bool', group_id: 'int', channels: 'str', sort: 'int' } },
  probers: { table: 'probers', fields: { name: 'str' } },
  subscriptions: { table: 'subscriptions', fields: { name: 'str', kind: 'str', url: 'str', descriptor: 'json', interval_s: 'int', page: 'str', group_id: 'int', include: 'str', enabled: 'bool' } },
  sub_repos: { table: 'sub_repos', fields: { name: 'str', url: 'str' } },
  pages: { table: 'pages', fields: { kind: 'str', path: 'str', domain: 'str', title: 'str', description: 'str', theme: 'str', enabled: 'bool', options: 'json' } },
  maintenance: { table: 'maintenance', order: 'starts_at DESC', fields: { title: 'str', body: 'str', starts_at: 'int', ends_at: 'int', pages: 'str', monitors: 'str', repeat_s: 'int' } },
  channels: { table: 'channels', fields: { name: 'str', type: 'str', config: 'secretjson', lang: 'str', enabled: 'bool' } },
  rules: { table: 'rules', fields: { name: 'str', events: 'str', match: 'str', channels: 'str', enabled: 'bool' } },
  incidents: { table: 'incidents', order: 'started_at DESC LIMIT 200', fields: { monitor_id: 'int', title: 'str', body: 'str', severity: 'str', started_at: 'int', resolved_at: 'int', public: 'bool' } },
};

async function coerce(env: Env, res: Resource, body: Record<string, any>, prev?: Record<string, any>): Promise<Record<string, any>> {
  const out: Record<string, any> = {};
  for (const [k, kind] of Object.entries(res.fields)) {
    if (!(k in body)) continue;
    let v = body[k];
    switch (kind) {
      case 'int': v = v === '' || v === null || v === undefined ? null : parseInt(v, 10); if (Number.isNaN(v)) v = null; break;
      case 'bool': v = v === true || v === 1 || v === '1' || v === 'true' || v === 'on' ? 1 : 0; break;
      case 'json': v = typeof v === 'string' ? (v.trim() ? JSON.stringify(JSON.parse(v)) : '{}') : JSON.stringify(v ?? {}); break;
      case 'secretjson': {
        const obj = typeof v === 'string' ? (v.trim() ? JSON.parse(v) : {}) : (v ?? {});
        v = JSON.stringify(await sealConfig(env, obj, parseJSON(prev?.[k], {})));
        break;
      }
      case 'secret': v = v === '••••••' ? prev?.[k] ?? '' : await seal(env, String(v ?? '')); break;
      default: v = v === null || v === undefined ? '' : String(v);
    }
    out[k] = v;
  }
  return out;
}

function mask(res: Resource, row: Record<string, any>): Record<string, any> {
  const out = { ...row };
  delete out.token_hash;
  for (const [k, kind] of Object.entries(res.fields)) {
    if (kind === 'secretjson') out[k] = JSON.stringify(maskConfig(parseJSON(row[k], {})));
    if (kind === 'secret' && row[k]) out[k] = '••••••';
  }
  return out;
}

function validate(name: string, row: Record<string, any>) {
  const need = (c: boolean, m: string) => { if (!c) throw new HttpError(400, m); };
  if (name === 'monitors' && row.type) need(['http', 'keyword', 'tcp', 'push', 'dns', 'ssl', 'domain', 'udp', 'icmp', 'tls', 'ws', 'ai'].includes(row.type), 'unknown monitor type');
  if (name === 'monitors' && row.runner) need(/^(worker|prober|agent:\d+)$/.test(row.runner), 'runner must be worker, prober or agent:<id>');
  if (name === 'monitors' && row.interval_s != null) need(row.interval_s >= 60, 'interval must be at least 60 seconds');
  if (name === 'ai_channels' && row.protocol) need((PROTOCOLS as readonly string[]).includes(row.protocol), 'unknown protocol');
  if (name === 'channels' && row.type) need(row.type in CHANNEL_TYPES, 'unknown channel type');
  if (name === 'subscriptions' && row.kind) need(SUB_KINDS.includes(row.kind), 'unknown subscription kind');
  if (name === 'subscriptions' && row.interval_s != null) need(row.interval_s >= 120, 'subscription interval must be at least 120 seconds');
  if (name === 'pages' && row.kind) need(['monitors', 'servers', 'ai'].includes(row.kind), 'page kind must be monitors, servers or ai');
  if (name === 'pages' && row.path) need(row.path.startsWith('/') && !row.path.startsWith('/api') && !row.path.startsWith('/admin'), 'invalid page path');
  if (name === 'agents' && row.report_s != null) need(row.report_s >= 60, 'report interval must be at least 60 seconds');
}

export async function adminRouter(req: Request, env: Env, ctx: ExecutionContext, path: string[]): Promise<Response> {
  const [name, idS, action] = path;
  const method = req.method;
  const db = env.DB;

  // ---- special endpoints ----
  if (name === 'meta') {
    return json({
      langs: LANGS, channel_types: CHANNEL_TYPES, protocols: PROTOCOLS, sub_kinds: SUB_KINDS,
      monitor_types: ['http', 'keyword', 'tcp', 'push', 'dns', 'ssl', 'domain', 'udp', 'icmp', 'tls', 'ws', 'ai'],
      events: ['down', 'up', 'degraded', 'cert', 'domain', 'agent_offline', 'agent_online', 'threshold', 'sub_change', 'maint_start', 'maint_end'],
      themes: [...Object.keys(BUILTIN_THEMES), ...(await db.prepare('SELECT id FROM themes').all<{ id: string }>()).results.map((r) => r.id)],
    });
  }
  if (name === 'overview') return json(await overview(env));
  if (name === 'settings') {
    if (method === 'GET') {
      const { results } = await db.prepare('SELECT key, value FROM settings').all<{ key: string; value: string }>();
      return json(Object.fromEntries(results.map((r) => [r.key, r.value])));
    }
    const body = await req.json<Record<string, string>>();
    const allowed = ['site_name', 'base_url', 'default_lang', 'logo_url', 'footer', 'timezone'];
    await db.batch(Object.entries(body).filter(([k]) => allowed.includes(k)).map(([k, v]) =>
      db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(k, String(v))));
    return json({ ok: true });
  }
  if (name === 'subscriptions' && idS === 'preview' && method === 'POST') {
    const b = await req.json<any>();
    return json({ components: await loadComponents(b.kind, b.url, typeof b.descriptor === 'string' ? parseJSON(b.descriptor, {}) : b.descriptor || {}) });
  }
  if (name === 'sub_repos' && method === 'GET' && !idS) await ensureOfficialRepo(env);
  if (name === 'sub_repos' && idS && action === 'templates') {
    const repo = await db.prepare('SELECT * FROM sub_repos WHERE id = ?').bind(idS).first<any>();
    if (!repo) throw new HttpError(404, 'not found');
    try { return json(await loadRepo(env, repo)); } catch (e) {
      if (repo.official) return json(officialIndex); // bundled fallback
      throw e;
    }
  }
  if (name === 'themes') return themesRoute(req, env, idS);
  if (name === 'ai_channels' && idS && action === 'models') {
    const ch = await db.prepare('SELECT * FROM ai_channels WHERE id = ?').bind(idS).first<AIChannel>();
    if (!ch) throw new HttpError(404, 'not found');
    return json({ models: await listModels(env, ch) });
  }
  if (name === 'ai_channels' && idS && action === 'import' && method === 'POST') {
    const b = await req.json<{ models: string[]; interval_s?: number; stream?: boolean; group_id?: number }>();
    const ch = await db.prepare('SELECT * FROM ai_channels WHERE id = ?').bind(idS).first<AIChannel>();
    if (!ch) throw new HttpError(404, 'not found');
    const interval = Math.max(300, b.interval_s || 900);
    await db.batch(b.models.slice(0, 100).map((model) => db.prepare(
      "INSERT INTO monitors (name, type, target, interval_s, timeout_ms, config, group_id) VALUES (?, 'ai', ?, ?, 30000, ?, ?)",
    ).bind(model, model, interval, JSON.stringify({ channel_id: ch.id, model, stream: b.stream ?? true, max_tokens: 16 }), b.group_id ?? null)));
    return json({ ok: true, created: b.models.length });
  }
  if (name === 'channels' && idS && action === 'test' && method === 'POST') {
    const ch = await db.prepare('SELECT * FROM channels WHERE id = ?').bind(idS).first<ChannelRow>();
    if (!ch) throw new HttpError(404, 'not found');
    await sendTo(env, ch, { kind: 'test', vars: {} });
    return json({ ok: true });
  }
  if (name === 'monitors' && idS && action === 'run' && method === 'POST') {
    const m = await db.prepare('SELECT * FROM monitors WHERE id = ?').bind(idS).first<MonitorRow>();
    if (!m) throw new HttpError(404, 'not found');
    if (m.runner !== 'worker' || m.type === 'push') return json({ ok: false, error: 'only worker-run monitors can be checked from here' }, 400);
    const r = await runCheck(env, m);
    await applyResults(env, ctx, 'manual', [{ m, r }]);
    return json({ ok: true, result: r });
  }
  if (name === 'monitors' && idS && action === 'beats') {
    const { results } = await db.prepare(
      `SELECT b.ts, json_extract(j.value,'$[1]') AS s, json_extract(j.value,'$[2]') AS l, json_extract(j.value,'$[3]') AS msg
       FROM beats b, json_each(b.data) j WHERE b.ts > ? AND json_extract(j.value,'$[0]') = ? ORDER BY b.ts DESC LIMIT 100`,
    ).bind(now() - 6 * 3600, parseInt(idS, 10)).all();
    return json({ beats: results });
  }
  if (name === 'subscriptions' && idS && action === 'refresh' && method === 'POST') {
    const s = await db.prepare('SELECT * FROM subscriptions WHERE id = ?').bind(idS).first<any>();
    if (!s) throw new HttpError(404, 'not found');
    return json({ components: await fetchSubscription(env, ctx, s) });
  }
  if ((name === 'agents' || name === 'probers') && idS && action === 'token' && method === 'POST') {
    const token = randomToken();
    await db.prepare(`UPDATE ${name} SET token_hash = ? WHERE id = ?`).bind(await sha256hex(token), idS).run();
    return json({ token });
  }
  if (name === 'agents' && idS && action === 'metrics') {
    const hours = Math.min(48, parseInt(new URL(req.url).searchParams.get('hours') || '6', 10));
    const { results } = await db.prepare('SELECT ts, samples FROM agent_metrics WHERE agent_id = ? AND ts > ? ORDER BY ts').bind(idS, now() - hours * 3600).all<any>();
    return json({ points: results.flatMap((r) => parseJSON<any[]>(r.samples, [])) });
  }

  // ---- generic CRUD ----
  const res = R[name];
  if (!res) throw new HttpError(404, 'unknown resource');
  if (method === 'GET' && !idS) {
    let sql = `SELECT * FROM ${res.table} ORDER BY ${res.order || 'id'}`;
    const { results } = await db.prepare(sql).all<Record<string, any>>();
    if (name === 'monitors') {
      const { results: st } = await db.prepare('SELECT monitor_id, status, latency, message, since, extra FROM monitor_state').all<any>();
      const map = new Map(st.map((s) => [s.monitor_id, s]));
      return json(results.map((r) => ({ ...mask(res, r), state: map.get(r.id) || null })));
    }
    return json(results.map((r) => mask(res, r)));
  }
  if (method === 'GET' && idS) {
    const row = await db.prepare(`SELECT * FROM ${res.table} WHERE id = ?`).bind(idS).first<Record<string, any>>();
    if (!row) throw new HttpError(404, 'not found');
    return json(mask(res, row));
  }
  if (method === 'POST' && !idS) {
    const body = await req.json<Record<string, any>>();
    const row = await coerce(env, res, body);
    validate(name, row);
    let token: string | undefined;
    if (name === 'monitors' && row.type === 'push' && !row.target) row.target = randomToken(18);
    if (name === 'agents' || name === 'probers') { token = randomToken(); row.token_hash = await sha256hex(token); }
    const keys = Object.keys(row);
    if (!keys.length) throw new HttpError(400, 'empty body');
    const r = await db.prepare(`INSERT INTO ${res.table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')}) RETURNING id`).bind(...keys.map((k) => row[k])).first<{ id: number }>();
    return json({ ok: true, id: r?.id, token });
  }
  if ((method === 'PUT' || method === 'PATCH') && idS) {
    const prev = await db.prepare(`SELECT * FROM ${res.table} WHERE id = ?`).bind(idS).first<Record<string, any>>();
    if (!prev) throw new HttpError(404, 'not found');
    const row = await coerce(env, res, await req.json<Record<string, any>>(), prev);
    validate(name, row);
    const keys = Object.keys(row);
    if (!keys.length) return json({ ok: true });
    await db.prepare(`UPDATE ${res.table} SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...keys.map((k) => row[k]), idS).run();
    return json({ ok: true });
  }
  if (method === 'DELETE' && idS) {
    const stmts = [db.prepare(`DELETE FROM ${res.table} WHERE id = ?`).bind(idS)];
    if (name === 'monitors') stmts.push(db.prepare('DELETE FROM monitor_state WHERE monitor_id = ?').bind(idS));
    if (name === 'subscriptions') {
      stmts.push(db.prepare("DELETE FROM monitor_state WHERE monitor_id IN (SELECT id FROM monitors WHERE type = 'sub' AND target LIKE ?)").bind(`${idS}:%`));
      stmts.push(db.prepare("DELETE FROM monitors WHERE type = 'sub' AND target LIKE ?").bind(`${idS}:%`));
    }
    if (name === 'agents') stmts.push(db.prepare('DELETE FROM agent_metrics WHERE agent_id = ?').bind(idS));
    await db.batch(stmts);
    return json({ ok: true });
  }
  throw new HttpError(405, 'method not allowed');
}

async function ensureOfficialRepo(env: Env) {
  if (!env.OFFICIAL_REPO) return;
  await env.DB.prepare("INSERT OR IGNORE INTO sub_repos (name, url, official) VALUES ('Official', ?, 1)").bind(env.OFFICIAL_REPO).run();
}

async function themesRoute(req: Request, env: Env, idS?: string): Promise<Response> {
  const db = env.DB;
  if (req.method === 'GET') {
    const { results } = await db.prepare('SELECT id, name, version, source FROM themes').all();
    return json([...Object.entries(BUILTIN_THEMES).map(([id, t]) => ({ id, name: t.name, version: 'builtin', source: '' })), ...results]);
  }
  if (req.method === 'POST' && idS === 'install') {
    const { url, manifest } = await req.json<{ url?: string; manifest?: any }>();
    let m = manifest;
    if (url) {
      const r = await fetch(url, { headers: { accept: 'application/json' } });
      if (!r.ok) throw new HttpError(400, `HTTP ${r.status}`);
      m = await r.json();
    }
    const v = validateTheme(m);
    await db.prepare('INSERT OR REPLACE INTO themes (id, name, version, source, manifest) VALUES (?,?,?,?,?)').bind(v.id, v.name, v.version || '', url || '', JSON.stringify(v)).run();
    return json({ ok: true, id: v.id });
  }
  if (req.method === 'DELETE' && idS) {
    await db.prepare('DELETE FROM themes WHERE id = ?').bind(idS).run();
    return json({ ok: true });
  }
  throw new HttpError(405, 'method not allowed');
}

/** Rough daily free-tier budget, computed from configuration (no counters written). */
async function overview(env: Env) {
  const db = env.DB;
  const [mon, agents, probers, subs, states] = await Promise.all([
    db.prepare('SELECT type, runner, interval_s, enabled FROM monitors').all<any>(),
    db.prepare('SELECT report_s, online FROM agents').all<any>(),
    db.prepare('SELECT last_seen FROM probers').all<any>(),
    db.prepare('SELECT interval_s FROM subscriptions WHERE enabled = 1').all<any>(),
    db.prepare('SELECT status, COUNT(*) AS n FROM monitor_state GROUP BY status').all<any>(),
  ]);
  const active = mon.results.filter((m) => m.enabled);
  const workerMon = active.filter((m) => m.runner === 'worker' && m.type !== 'sub');
  const checksPerDay = workerMon.reduce((a, m) => a + 86400 / Math.max(60, m.interval_s), 0);
  const ticksWithWork = Math.min(1440, checksPerDay);
  const agentPushes = agents.results.reduce((a, x) => a + 86400 / Math.max(60, x.report_s), 0);
  const proberPushes = probers.results.filter((p) => now() - p.last_seen < 600).length * 1440;
  const subFetches = subs.results.reduce((a, s) => a + 86400 / Math.max(120, s.interval_s), 0);
  const beatRows = ticksWithWork + proberPushes + subFetches + agentPushes;
  const writes = Math.round(
    beatRows * 2 /* insert + later delete */ + agentPushes * 3 /* metrics row + agent row + delete */ +
    active.length * 24 + active.length /* rollups */ + active.length * 4 /* state changes, rough */);
  const reads = Math.round(1440 * (workerMon.length + 5) + agentPushes * 4 + beatRows * 2 + active.length * 24 * 4);
  const reqs = Math.round(1440 + agentPushes + proberPushes * 2);
  return {
    counts: { monitors: active.length, agents: agents.results.length, agents_online: agents.results.filter((a) => a.online).length, probers: probers.results.length, subscriptions: subs.results.length },
    status: Object.fromEntries(states.results.map((s) => [s.status, s.n])),
    budget: {
      d1_writes: { est: writes, limit: 100000 },
      d1_reads: { est: reads, limit: 5000000, note: 'plus public page views not served from cache' },
      worker_requests: { est: reqs, limit: 100000, note: 'plus page views and API calls' },
      checks_per_day: Math.round(checksPerDay),
    },
  };
}
