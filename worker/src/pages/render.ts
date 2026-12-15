import { LANGS, translator } from '../lib/i18n';
import { esc } from '../lib/util';
import { PubMonitor, overall } from './data';
import { Theme, themeCSS } from './themes';

export interface PageRow { id: number; kind: string; path: string; domain: string; title: string; description: string; theme: string; enabled: number; options: string }
export interface Ctx { lang: string; theme: Theme; page: PageRow; nav: { kind: string; href: string }[]; site: Record<string, string>; opts: Record<string, any> }

const CSS = `*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font);line-height:1.5;-webkit-font-smoothing:antialiased}
a{color:var(--accent);text-decoration:none}.wrap{max-width:980px;margin:0 auto;padding:24px 18px 64px}
header.top{display:flex;align-items:center;gap:14px;justify-content:space-between;flex-wrap:wrap;margin-bottom:22px}
.brand{display:flex;align-items:center;gap:10px;font-weight:700;font-size:20px;color:var(--fg)}.brand img{height:30px}
nav.tabs{display:flex;gap:4px;background:var(--card);border:1px solid var(--border);border-radius:999px;padding:4px}
nav.tabs a{padding:6px 14px;border-radius:999px;color:var(--muted);font-size:14px}nav.tabs a.on{background:var(--fg);color:var(--bg)}
select.lang{background:var(--card);color:var(--fg);border:1px solid var(--border);border-radius:8px;padding:5px 8px;font:inherit;font-size:13px}
.hero{border-radius:var(--radius);padding:22px 24px;margin-bottom:22px;color:#fff;display:flex;align-items:center;gap:14px;font-size:20px;font-weight:650}
.hero small{display:block;font-size:13px;font-weight:400;opacity:.85}
.hero.ok{background:var(--up)}.hero.partial,.hero.degraded{background:var(--degraded)}.hero.major{background:var(--down)}.hero.maint{background:var(--maint)}.hero.empty{background:var(--pending)}
.card{background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:6px 18px;margin-bottom:18px}
.card h2{font-size:13px;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin:14px 0 4px}
.row{padding:14px 0;border-top:1px solid var(--border)}.row:first-of-type{border-top:0}
.rh{display:flex;align-items:center;gap:10px;justify-content:space-between;flex-wrap:wrap}
.nm{font-weight:600;display:flex;align-items:center;gap:8px}.nm small{font-weight:400;color:var(--muted);font-size:12px}
.dot{width:10px;height:10px;border-radius:50%;flex:none}.s0{background:var(--down)}.s1{background:var(--up)}.s2{background:var(--pending)}.s3{background:var(--maint)}.s4{background:var(--degraded)}
.meta{color:var(--muted);font-size:13px;display:flex;gap:14px;flex-wrap:wrap}.meta b{color:var(--fg);font-weight:600}
.bars{display:flex;gap:2px;height:30px;margin-top:10px}.bars i{flex:1;border-radius:3px;background:var(--border);position:relative}
.bars i.g{background:var(--up)}.bars i.y{background:var(--degraded)}.bars i.r{background:var(--down)}
.bars i:hover::after{content:attr(data-t);position:absolute;bottom:36px;left:50%;transform:translateX(-50%);white-space:nowrap;background:var(--fg);color:var(--bg);font-size:12px;padding:4px 8px;border-radius:6px;z-index:5}
.axis{display:flex;justify-content:space-between;color:var(--muted);font-size:12px;margin-top:4px}
.msg{color:var(--down);font-size:13px;margin-top:4px}
.inc{padding:12px 0;border-top:1px solid var(--border)}.inc:first-of-type{border-top:0}.inc .when{color:var(--muted);font-size:13px}
.maint{border-left:4px solid var(--maint)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:14px}
.srv{background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px}
.srv h3{margin:0 0 2px;font-size:16px;display:flex;align-items:center;gap:8px}.srv .sub{color:var(--muted);font-size:12px;margin-bottom:10px}
.gauge{margin:7px 0}.gauge .l{display:flex;justify-content:space-between;font-size:13px}.gauge .t{height:6px;background:var(--border);border-radius:9px;overflow:hidden}
.gauge .f{height:100%;background:var(--accent)}.gauge .f.w{background:var(--degraded)}.gauge .f.c{background:var(--down)}
.srv label{font-size:12px;color:var(--muted);display:flex;gap:6px;align-items:center;margin-top:10px;cursor:pointer}
#cmp{display:none}#cmp.on{display:block}.chart{margin:10px 0 18px}.chart h4{margin:0 0 6px;font-size:13px;color:var(--muted)}
.legend{display:flex;gap:12px;flex-wrap:wrap;font-size:12px}.legend span{display:flex;align-items:center;gap:5px}.legend i{width:10px;height:3px;border-radius:2px}
table.ai{width:100%;border-collapse:collapse;font-size:14px}table.ai th{text-align:start;color:var(--muted);font-weight:500;font-size:12px;padding:8px 6px}
table.ai td{padding:10px 6px;border-top:1px solid var(--border)}.mini{display:flex;gap:1px;height:16px;width:120px}.mini i{flex:1;background:var(--border);border-radius:1px}
.mini i.g{background:var(--up)}.mini i.y{background:var(--degraded)}.mini i.r{background:var(--down)}
footer{color:var(--muted);font-size:12px;text-align:center;margin-top:30px}
.center{min-height:70vh;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:6px}
.center .big{font-size:56px}
@media(max-width:640px){.hide-sm{display:none}.mini{width:70px}}`;

function bars(days: (number | null)[], t: ReturnType<typeof translator>, n: number, cls = 'bars', lats?: (number | null)[]): string {
  const d = days.slice(-n), l = lats?.slice(-n);
  return `<div class="${cls}">${d.map((v, i) => {
    const c = v == null ? '' : v >= 0.999 ? 'g' : v >= 0.95 ? 'y' : 'r';
    const ago = n - 1 - i;
    const label = `${ago === 0 ? t('today') : t('days_ago', { n: ago })}: ${v == null ? t('no_data') : (v * 100).toFixed(2) + '%'}${l?.[i] ? ` · ${l[i]} ms` : ''}`;
    return `<i class="${c}" data-t="${esc(label)}"></i>`;
  }).join('')}</div>`;
}

const pct = (v: number | null) => (v == null ? '—' : `${(Math.floor(v * 10000) / 100).toFixed(2)}%`);

function shell(c: Ctx, body: string, extraHead = ''): string {
  const t = translator(c.lang);
  const dir = LANGS[c.lang]?.dir || 'ltr';
  const site = c.site.site_name || 'Vigil';
  const logo = c.opts.logo || c.site.logo_url;
  const langs = Object.entries(LANGS).map(([k, v]) => `<option value="${k}"${k === c.lang ? ' selected' : ''}>${v.name}</option>`).join('');
  const nav = c.nav.length > 1 ? `<nav class="tabs">${c.nav.map((n) => `<a href="${esc(n.href)}" class="${n.kind === c.page.kind && n.href === (c.page.domain ? '/' : c.page.path) ? 'on' : ''}">${esc(t('nav.' + n.kind))}</a>`).join('')}</nav>` : '';
  return `<!doctype html><html lang="${c.lang}" dir="${dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(c.page.title)} · ${esc(site)}</title><meta name="description" content="${esc(c.page.description || c.page.title)}">
<link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><circle cx='16' cy='16' r='12' fill='%2316a34a'/></svg>">
<style>${themeCSS(c.theme)}${CSS}</style>${extraHead}</head><body><div class="wrap">
<header class="top"><a class="brand" href="${c.page.domain ? '/' : esc(c.page.path)}">${logo ? `<img src="${esc(logo)}" alt="">` : ''}<span>${esc(c.page.title || site)}</span></a>
<div style="display:flex;gap:10px;align-items:center">${nav}<select class="lang" aria-label="${esc(t('language'))}" onchange="document.cookie='lang='+this.value+';path=/;max-age=31536000;samesite=lax';location.reload()">${langs}</select></div></header>
<main id="main">${body}</main>
<footer>${c.site.footer ? esc(c.site.footer) + ' · ' : ''}${esc(t('powered'))}</footer></div>
<script>setInterval(function(){if(document.hidden)return;fetch(location.href,{headers:{'x-partial':'1'}}).then(function(r){return r.ok?r.text():null}).then(function(h){if(h){var m=document.getElementById('main');if(m&&!document.querySelector('#cmp.on'))m.innerHTML=h}}).catch(function(){})},60000)</script>
</body></html>`;
}

function fmtTime(ts: number, lang: string, tz?: string): string {
  try { return new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short', timeZone: tz || 'UTC' }).format(new Date(ts * 1000)); }
  catch { return new Date(ts * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC'; }
}

function maintBlock(c: Ctx, maint: any[]): string {
  const t = translator(c.lang);
  if (!maint.length) return '';
  return maint.map((m) => `<div class="card maint"><div class="inc"><div class="nm">🛠 ${esc(m.title)}</div>
<div class="when">${esc(m.active ? t('maint_title') : t('maint_upcoming'))} · ${esc(fmtTime(m.start, c.lang, c.site.timezone))} → ${esc(fmtTime(m.end, c.lang, c.site.timezone))}</div>
${m.body ? `<div>${esc(m.body)}</div>` : ''}</div></div>`).join('');
}

function heroBlock(c: Ctx, items: { status: any }[], ts: number): string {
  const t = translator(c.lang);
  const o = overall(items);
  return `<div class="hero ${o}"><span style="font-size:26px">${o === 'ok' ? '✓' : o === 'maint' ? '🛠' : o === 'empty' ? '·' : '!'}</span><div>${esc(t('overall.' + o))}<small>${esc(t('updated', { t: fmtTime(ts, c.lang, c.site.timezone) }))}</small></div></div>`;
}

function groupBy<T extends { group: string | null }>(items: T[]): [string | null, T[]][] {
  const m = new Map<string | null, T[]>();
  for (const i of items) { if (!m.has(i.group)) m.set(i.group, []); m.get(i.group)!.push(i); }
  return [...m.entries()];
}

export function monitorsPage(c: Ctx, data: { items: PubMonitor[]; ts: number }, incidents: any[], maint: any[], partial = false): string {
  const t = translator(c.lang);
  const n = c.theme.bars || (c.opts.bars ? Math.max(30, Math.min(90, c.opts.bars)) : 90);
  const body = heroBlock(c, data.items, data.ts) + maintBlock(c, maint) + groupBy(data.items).map(([g, items]) => `<section class="card">${g ? `<h2>${esc(g)}</h2>` : ''}${items.map((m) => `
<div class="row"><div class="rh"><div class="nm"><span class="dot s${m.status}"></span>${esc(m.name)}${m.via ? ` <small>${esc(t('via', { name: m.via }))}</small>` : ''}</div>
<div class="meta"><span>${esc(t('status.' + m.status))}</span>${m.latency != null ? `<span class="hide-sm">${esc(t('latency'))} <b>${m.latency} ms</b></span>` : ''}
${m.cert_days != null ? `<span class="hide-sm">${esc(t('cert'))} <b>${esc(t('days', { n: m.cert_days }))}</b></span>` : ''}${m.domain_days != null ? `<span class="hide-sm">${esc(t('domain'))} <b>${esc(t('days', { n: m.domain_days }))}</b></span>` : ''}
<span>${esc(t('uptime'))} <b>${pct(m.uptime90 ?? m.uptime24)}</b></span></div></div>
${bars(m.days, t, n, 'bars', m.lat_days)}<div class="axis"><span>${esc(t('days_ago', { n: n }))}</span><span>${esc(t('today'))}</span></div>
${m.msg && m.status !== 1 ? `<div class="msg">${esc(m.msg)}</div>` : ''}</div>`).join('')}</section>`).join('')
    + incidentsBlock(c, incidents);
  return partial ? body : shell(c, body);
}

function incidentsBlock(c: Ctx, incidents: any[]): string {
  const t = translator(c.lang);
  return `<section class="card"><h2>${esc(t('incidents'))}</h2>${incidents.length ? incidents.map((i) => `<div class="inc"><div class="nm"><span class="dot ${i.resolved_at ? 's1' : 's0'}"></span>${esc(i.title)}</div>
<div class="when">${esc(fmtTime(i.started_at, c.lang, c.site.timezone))} · ${esc(i.resolved_at ? t('resolved') : t('ongoing'))}</div>${i.body ? `<div class="meta">${esc(i.body)}</div>` : ''}</div>`).join('')
    : `<div class="inc when">${esc(t('no_incidents', { n: 14 }))}</div>`}</section>`;
}

export function aiPage(c: Ctx, data: { items: PubMonitor[]; ts: number }, maint: any[], partial = false): string {
  const t = translator(c.lang);
  const body = heroBlock(c, data.items, data.ts) + maintBlock(c, maint) + groupBy(data.items).map(([g, items]) => `<section class="card">${g ? `<h2>${esc(g)}</h2>` : `<h2>${esc(t('models'))}</h2>`}
<table class="ai"><thead><tr><th>${esc(t('models'))}</th><th>${esc(t('a.status'))}</th><th class="hide-sm">${esc(t('latency'))}</th><th class="hide-sm">${esc(t('ttft'))}</th><th>${esc(t('uptime'))}</th><th class="hide-sm">${esc(t('history', { n: 30 }))}</th></tr></thead><tbody>
${items.map((m) => `<tr><td><div class="nm"><span class="dot s${m.status}"></span>${esc(m.name)}</div>${m.via ? `<div class="meta">${esc(t('via', { name: m.via }))}</div>` : ''}${m.msg && m.status !== 1 ? `<div class="msg">${esc(m.msg)}</div>` : ''}</td>
<td>${esc(t('status.' + m.status))}</td><td class="hide-sm">${m.latency != null ? `${(m.latency / 1000).toFixed(2)} s` : '—'}</td><td class="hide-sm">${m.ttft != null ? `${m.ttft} ms` : '—'}</td>
<td>${pct(m.uptime30 ?? m.uptime24)}</td><td class="hide-sm">${bars(m.days, t, 30, 'mini')}</td></tr>`).join('')}</tbody></table></section>`).join('');
  return partial ? body : shell(c, body);
}

const fmtBytes = (n?: number) => { if (!n) return '—'; const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; while (n >= 1024 && i < 4) { n /= 1024; i++; } return `${n.toFixed(i ? 1 : 0)} ${u[i]}`; };
const fmtUp = (s?: number) => { if (!s) return '—'; const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600); return d ? `${d}d ${h}h` : `${h}h ${Math.floor((s % 3600) / 60)}m`; };

function gauge(label: string, v: number | undefined, sub = ''): string {
  const p = Math.max(0, Math.min(100, v ?? 0));
  return `<div class="gauge"><div class="l"><span>${esc(label)}</span><span>${v == null ? '—' : p.toFixed(1) + '%'}${sub ? ` <small style="color:var(--muted)">${esc(sub)}</small>` : ''}</span></div><div class="t"><div class="f ${p >= 90 ? 'c' : p >= 75 ? 'w' : ''}" style="width:${p}%"></div></div></div>`;
}

export function serversPage(c: Ctx, servers: any[], maint: any[], partial = false): string {
  const t = translator(c.lang);
  const online = servers.filter((s) => s.online).length;
  const items = servers.map((s) => ({ status: s.online ? 1 : 0 }));
  const hero = heroBlock(c, items as any, Math.floor(Date.now() / 1000)).replace('</small>', ` · ${online}/${servers.length} ${esc(t('online'))}</small>`);
  const cards = servers.map((s) => {
    const l = s.latest || {};
    return `<div class="srv"><h3><span class="dot ${s.online ? 's1' : 's0'}"></span>${esc(s.name)}</h3>
<div class="sub">${esc([s.info.os, s.info.arch, s.info.cores ? `${s.info.cores} cores` : '', s.group].filter(Boolean).join(' · '))}</div>
${gauge(t('cpu'), l.cpu)}${gauge(t('mem'), l.mem, l.mem_total ? fmtBytes(l.mem_total) : '')}${gauge(t('disk'), l.disk, l.disk_total ? fmtBytes(l.disk_total) : '')}
<div class="meta" style="margin-top:8px"><span>${esc(t('load'))} <b>${l.load1 ?? '—'}</b></span><span>↓ <b>${fmtBytes(l.rx)}/s</b></span><span>↑ <b>${fmtBytes(l.tx)}/s</b></span><span>${esc(t('host_uptime'))} <b>${fmtUp(l.uptime)}</b></span></div>
<label><input type="checkbox" class="cmpk" value="${s.id}" data-n="${esc(s.name)}"> ${esc(t('compare'))}</label></div>`;
  }).join('');
  const body = hero + maintBlock(c, maint) + `<div class="grid">${cards}</div>
<section id="cmp" class="card" style="margin-top:18px;padding:14px 18px"><h2>${esc(t('compare'))}</h2><div class="legend" id="lg"></div>
<div class="chart"><h4>${esc(t('cpu'))} %</h4><svg id="c1" viewBox="0 0 600 120" width="100%" height="120"></svg></div>
<div class="chart"><h4>${esc(t('mem'))} %</h4><svg id="c2" viewBox="0 0 600 120" width="100%" height="120"></svg></div>
<div class="chart"><h4>${esc(t('disk'))} %</h4><svg id="c3" viewBox="0 0 600 120" width="100%" height="120"></svg></div>
<div class="chart"><h4>${esc(t('net'))} ↓ (KB/s)</h4><svg id="c4" viewBox="0 0 600 120" width="100%" height="120"></svg></div></section>
<p class="meta" style="margin-top:8px">${esc(t('select_compare'))}</p>`;
  const script = `<script>(function(){var C=['#2563eb','#dc2626','#16a34a','#d97706','#7c3aed','#0891b2'];
function line(svg,series,idx,max){var h='';series.forEach(function(s,k){var p=s.p;if(!p.length)return;var t0=p[0][0],t1=p[p.length-1][0]||t0+1;
var m=max||Math.max.apply(null,series.map(function(x){return Math.max.apply(null,x.p.map(function(q){return q[idx]||0}))}).concat([1]));
h+='<polyline fill="none" stroke-width="1.6" stroke="'+C[k%6]+'" points="'+p.map(function(q){return ((q[0]-t0)/(t1-t0||1)*600).toFixed(1)+','+(118-(q[idx]||0)/m*114).toFixed(1)}).join(' ')+'"/>'});svg.innerHTML=h}
function run(){var ks=[].slice.call(document.querySelectorAll('.cmpk:checked'));var box=document.getElementById('cmp');if(!ks.length){box.classList.remove('on');return}box.classList.add('on');
Promise.all(ks.map(function(k){return fetch('/api/public/servers/'+k.value+'/metrics?hours=6').then(function(r){return r.json()}).then(function(d){return{n:k.dataset.n,p:d.points.map(function(q){return [q[0],q[1],q[2],q[3],q[4],(q[5]||0)/1024]})}})})).then(function(S){
document.getElementById('lg').innerHTML=S.map(function(s,i){return '<span><i style="background:'+C[i%6]+'"></i>'+s.n.replace(/[<>&]/g,'')+'</span>'}).join('');
line(document.getElementById('c1'),S,1,100);line(document.getElementById('c2'),S,2,100);line(document.getElementById('c3'),S,3,100);line(document.getElementById('c4'),S,5)})}
document.addEventListener('change',function(e){if(e.target.classList&&e.target.classList.contains('cmpk'))run()})})()</script>`;
  return partial ? body : shell(c, body, '').replace('</body>', script + '</body>');
}

export function maintenancePage(c: Ctx, m: { title: string; body: string; end: number }): string {
  const t = translator(c.lang);
  return shell(c, `<div class="center"><div class="big">🛠</div><h1>${esc(m.title || t('maint_title'))}</h1><p>${esc(m.body || t('page_maint'))}</p><p class="meta">${esc(t('maint_until', { t: fmtTime(m.end, c.lang, c.site.timezone) }))}</p></div>`);
}
