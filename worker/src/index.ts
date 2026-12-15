import { adminRouter } from './api/admin';
import { login, logout, requireAdmin } from './api/auth';
import { agentRoute, proberRoute, pushRoute } from './api/ingest';
import { runInternal, tick } from './engine';
import { DICTS, pickLang, normLang } from './lib/i18n';
import { Env, HttpError, STATUS, esc, html, json, parseJSON, verify } from './lib/util';
import { ADMIN_HTML } from './pages/admin';
import { agentMetrics, bypassEdgeCacheFor, cached, clearMemCache, incidentsData, maintenanceData, monitorsData, overall, pageInMaintenance, serversData } from './pages/data';
import { Ctx, PageRow, aiPage, maintenancePage, monitorsPage, serversPage } from './pages/render';
import { BUILTIN_THEMES, Theme } from './pages/themes';
import { installScript } from './pages/install';

const CORS = { 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=30' };

async function site(env: Env): Promise<Record<string, string>> {
  return cached('settings', 120, async () => {
    const { results } = await env.DB.prepare('SELECT key, value FROM settings').all<{ key: string; value: string }>();
    return Object.fromEntries(results.map((r) => [r.key, r.value]));
  });
}
async function pages(env: Env): Promise<PageRow[]> {
  return cached('pages', 120, async () => (await env.DB.prepare('SELECT * FROM pages WHERE enabled = 1 ORDER BY id').all<PageRow>()).results);
}
async function theme(env: Env, id: string): Promise<Theme> {
  if (BUILTIN_THEMES[id]) return BUILTIN_THEMES[id];
  return cached(`theme:${id}`, 300, async () => {
    const r = await env.DB.prepare('SELECT manifest FROM themes WHERE id = ?').bind(id).first<{ manifest: string }>();
    return r ? parseJSON<Theme>(r.manifest, BUILTIN_THEMES.default) : BUILTIN_THEMES.default;
  });
}

async function servePage(req: Request, env: Env, url: URL): Promise<Response | null> {
  const all = await pages(env);
  const host = url.hostname.toLowerCase();
  const bound = all.filter((p) => p.domain && p.domain.toLowerCase() === host);
  let page: PageRow | undefined;
  let nav: { kind: string; href: string }[];
  if (bound.length) {
    // A custom domain shows only the page(s) bound to it.
    page = url.pathname === '/' ? bound[0] : bound.find((p) => p.path === url.pathname);
    nav = bound.map((p, i) => ({ kind: p.kind, href: i === 0 ? '/' : p.path }));
  } else {
    const unbound = all.filter((p) => !p.domain);
    page = unbound.find((p) => p.path === url.pathname.replace(/\/+$/, '') || (p.path === '/' && url.pathname === '/'));
    nav = unbound.filter((p) => ['/', '/servers', '/ai'].includes(p.path) || p.kind).map((p) => ({ kind: p.kind, href: p.path }));
    // Keep one tab per kind in the navigation (first page of each kind)
    const seen = new Set<string>(); nav = nav.filter((n) => (seen.has(n.kind) ? false : (seen.add(n.kind), true)));
  }
  if (!page) return null;
  const s = await site(env);
  const lang = pickLang(req, s.default_lang || env.DEFAULT_LANG || 'en');
  const opts = parseJSON<Record<string, any>>(page.options, {});
  const c: Ctx = { lang, theme: await theme(env, page.theme), page, nav, site: s, opts };
  const partial = req.headers.get('x-partial') === '1';
  const m = await pageInMaintenance(env, page.id);
  if (m) return html(maintenancePage(c, m), 200, { 'cache-control': 'no-store' });
  const maint = (await maintenanceData(env)).filter((x) => !x.pages.length || x.pages.includes(page!.id) || x.active);
  const groups: number[] = Array.isArray(opts.groups) ? opts.groups : [];
  let body: string;
  if (page.kind === 'servers') body = serversPage(c, await serversData(env, groups), maint, partial);
  else if (page.kind === 'ai') body = aiPage(c, await monitorsData(env, 'ai', groups), maint, partial);
  else body = monitorsPage(c, await monitorsData(env, 'monitors', groups), opts.hide_incidents ? [] : await incidentsData(env), maint, partial);
  return html(body, 200, { 'cache-control': 'no-store', 'content-language': lang, vary: 'cookie, accept-language' });
}

function badge(label: string, value: string, color: string): Response {
  const w1 = 6 * label.length + 12, w2 = 6 * value.length + 12;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w1 + w2}" height="20" role="img" aria-label="${esc(label)}: ${esc(value)}"><rect width="${w1}" height="20" fill="#555"/><rect x="${w1}" width="${w2}" height="20" fill="${color}"/><g fill="#fff" font-family="Verdana,sans-serif" font-size="11"><text x="6" y="14">${esc(label)}</text><text x="${w1 + 6}" y="14">${esc(value)}</text></g></svg>`;
  return new Response(svg, { headers: { 'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=120' } });
}

async function route(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(req.url);
  const p = url.pathname;
  const parts = p.split('/').filter(Boolean);

  if (req.method === 'OPTIONS') return new Response(null, { headers: { ...CORS, 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST' } });

  if (parts[0] === 'api') {
    switch (parts[1]) {
      case 'push': return pushRoute(req, env, ctx, parts[2] || '');
      case 'agent': return agentRoute(req, env, ctx, parts[2] || '');
      case 'prober': return proberRoute(req, env, ctx, parts[2] || '');
      case 'i18n': {
        const lang = normLang(parts[2]);
        return json({ lang, dict: { ...DICTS.en, ...DICTS[lang] } }, 200, { 'cache-control': 'public, max-age=3600' });
      }
      case 'public': {
        const what = (parts[2] || '').replace(/\.json$/, '');
        if (what === 'monitors' || what === 'ai') {
          const d = await monitorsData(env, what);
          return json({ overall: overall(d.items), updated: d.ts, items: d.items.map(({ days, lat_days, ...rest }) => rest) }, 200, CORS);
        }
        if (what === 'servers' && parts[3] && parts[4] === 'metrics') return json(await agentMetrics(env, parseInt(parts[3], 10), parseInt(url.searchParams.get('hours') || '6', 10)), 200, CORS);
        if (what === 'servers') return json({ items: await serversData(env) }, 200, CORS);
        if (what === 'incidents') return json({ items: await incidentsData(env, 30) }, 200, CORS);
        if (what === 'maintenance') return json({ items: await maintenanceData(env) }, 200, CORS);
        throw new HttpError(404, 'not found');
      }
      case 'badge': {
        const id = parseInt(parts[2] || '', 10);
        const d = await monitorsData(env, 'monitors');
        const a = await monitorsData(env, 'ai');
        const m = [...d.items, ...a.items].find((x) => x.id === id);
        if (!m) return badge('status', 'unknown', '#9ca3af');
        const color = { 0: '#dc2626', 1: '#16a34a', 2: '#9ca3af', 3: '#2563eb', 4: '#d97706' }[m.status];
        if (url.searchParams.get('type') === 'uptime') return badge('uptime', m.uptime30 == null ? 'n/a' : `${(m.uptime30 * 100).toFixed(2)}%`, color);
        return badge(m.name.slice(0, 30), ['down', 'up', 'pending', 'maintenance', 'degraded'][m.status], color);
      }
      case 'admin': {
        if (parts[2] === 'login' && req.method === 'POST') return login(req, env);
        if (parts[2] === 'logout') return logout();
        await requireAdmin(req, env);
        if (req.method !== 'GET') { clearMemCache(); bypassEdgeCacheFor(130); }
        return adminRouter(req, env, ctx, parts.slice(2));
      }
    }
    throw new HttpError(404, 'not found');
  }

  if (p === '/__internal/run' && req.method === 'POST') {
    const body = await req.text();
    if (!(await verify(env, body, req.headers.get('x-sig') || ''))) throw new HttpError(403, 'bad signature');
    ctx.waitUntil(runInternal(env, ctx, JSON.parse(body)));
    return json({ ok: true });
  }
  if (p === '/admin' || p.startsWith('/admin/')) {
    return html(ADMIN_HTML, 200, { 'cache-control': 'no-store', 'x-frame-options': 'DENY', 'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; img-src * data:; connect-src 'self'" });
  }
  if (p === '/install/agent.sh' || p === '/install/prober.sh') {
    return new Response(installScript(p.includes('agent') ? 'agent' : 'prober', `${url.protocol}//${url.host}`), { headers: { 'content-type': 'text/x-shellscript; charset=utf-8' } });
  }
  if (p === '/robots.txt') return new Response('User-agent: *\nDisallow: /admin\nDisallow: /api/\n');
  if (p === '/healthz') return json({ ok: true, status: STATUS.UP });

  const page = await servePage(req, env, url);
  if (page) return page;
  return html('<!doctype html><meta charset="utf-8"><title>404</title><p style="font-family:sans-serif;text-align:center;margin-top:20vh">404</p>', 404);
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    try {
      return await route(req, env, ctx);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      if (e instanceof SyntaxError) return json({ error: 'invalid JSON: ' + e.message }, 400);
      console.error(e);
      return json({ error: e instanceof Error ? e.message : 'internal error' }, 500);
    }
  },
  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(tick(env, ctx, event.scheduledTime));
  },
};
