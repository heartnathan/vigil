import { Env, errMsg, ids, parseJSON, unsealConfig } from '../lib/util';
import { t } from '../lib/i18n';

export type EventKind = 'down' | 'up' | 'degraded' | 'cert' | 'domain' | 'agent_offline' | 'agent_online' | 'threshold' | 'threshold_ok' | 'sub_change' | 'maint_start' | 'maint_end' | 'test';

export interface NotifyEvent {
  kind: EventKind;
  vars: Record<string, string | number>;   // name, n, metric, value, limit, component, status(key), d
  reason?: string;
  subject?: { tags?: string; group_id?: number | null; type?: string; channels?: string };
  url?: string;
}

export interface ChannelRow { id: number; name: string; type: string; config: string; lang: string; enabled: number }

export const CHANNEL_TYPES: Record<string, string[]> = {
  telegram: ['token', 'chat_id', 'api_base'],
  slack: ['webhook'],
  discord: ['webhook'],
  webhook: ['url', 'method', 'secret', 'headers'],
  ntfy: ['server', 'topic', 'token'],
  gotify: ['server', 'token'],
  bark: ['server', 'device_key'],
  pushover: ['token', 'user_key'],
  teams: ['webhook'],
  feishu: ['webhook'],
  matrix: ['homeserver', 'room_id', 'token'],
  resend: ['api_key', 'from', 'to'],
};

export function render(lang: string, ev: NotifyEvent): { title: string; text: string } {
  const vars = { ...ev.vars };
  if (typeof vars.status === 'string' && vars.status.startsWith('status.')) vars.status = t(lang, vars.status);
  const title = t(lang, `n.${ev.kind}`, vars);
  const lines = [title];
  if (ev.reason) lines.push(`${t(lang, 'n.reason')}: ${ev.reason}`);
  if (vars.d) lines.push(t(lang, 'n.duration', vars));
  if (ev.url) lines.push(ev.url);
  return { title, text: lines.join('\n') };
}

function matches(rule: { match: string }, s: NotifyEvent['subject']): boolean {
  const m = rule.match.trim();
  if (!m) return true;
  return m.split(',').some((cond) => {
    const [k, v] = cond.trim().split(':');
    if (k === 'tag') return (s?.tags || '').split(',').map((x) => x.trim()).includes(v);
    if (k === 'group') return String(s?.group_id ?? '') === v;
    if (k === 'type') return s?.type === v;
    return false;
  });
}

export async function resolveChannels(env: Env, ev: NotifyEvent): Promise<ChannelRow[]> {
  let chIds: number[] = ids(ev.subject?.channels);
  if (!chIds.length) {
    const { results } = await env.DB.prepare('SELECT * FROM rules WHERE enabled = 1').all<{ events: string; match: string; channels: string }>();
    const evName = ev.kind === 'threshold_ok' ? 'threshold' : ev.kind;
    for (const r of results) {
      const events = r.events.split(',').map((x) => x.trim());
      if ((events.includes(evName) || events.includes('*')) && matches(r, ev.subject)) chIds.push(...ids(r.channels));
    }
  }
  chIds = [...new Set(chIds)];
  if (!chIds.length) return [];
  const { results } = await env.DB.prepare(`SELECT * FROM channels WHERE enabled = 1 AND id IN (${chIds.map(() => '?').join(',')})`).bind(...chIds).all<ChannelRow>();
  return results;
}

/** Queue-less fan-out: callers should pass these promises to ctx.waitUntil. */
export async function notify(env: Env, ev: NotifyEvent): Promise<void> {
  const chans = await resolveChannels(env, ev);
  await Promise.allSettled(chans.map((c) => sendTo(env, c, ev)));
}

export async function sendTo(env: Env, ch: ChannelRow, ev: NotifyEvent): Promise<void> {
  const cfg = await unsealConfig(env, parseJSON(ch.config, {}));
  const { title, text } = render(ch.lang || env.DEFAULT_LANG || 'en', ev);
  const post = (url: string, body: unknown, headers: Record<string, string> = {}) =>
    fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  let res: Response;
  switch (ch.type) {
    case 'telegram':
      res = await post(`${cfg.api_base || 'https://api.telegram.org'}/bot${cfg.token}/sendMessage`, { chat_id: cfg.chat_id, text, disable_web_page_preview: true });
      break;
    case 'slack': res = await post(cfg.webhook, { text }); break;
    case 'discord': res = await post(cfg.webhook, { content: text.slice(0, 1900) }); break;
    case 'teams': res = await post(cfg.webhook, { type: 'message', attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', content: { type: 'AdaptiveCard', version: '1.4', body: [{ type: 'TextBlock', text, wrap: true }] } }] }); break;
    case 'feishu': res = await post(cfg.webhook, { msg_type: 'text', content: { text } }); break;
    case 'ntfy':
      res = await fetch(`${(cfg.server || 'https://ntfy.sh').replace(/\/$/, '')}/${cfg.topic}`, {
        method: 'POST', body: text, headers: { Title: encodeURIComponent(title).length === title.length ? title : 'Vigil', ...(cfg.token ? { authorization: `Bearer ${cfg.token}` } : {}) },
      });
      break;
    case 'gotify': res = await post(`${cfg.server.replace(/\/$/, '')}/message?token=${encodeURIComponent(cfg.token)}`, { title, message: text, priority: ev.kind === 'down' ? 8 : 5 }); break;
    case 'bark': res = await post(`${(cfg.server || 'https://api.day.app').replace(/\/$/, '')}/push`, { device_key: cfg.device_key, title, body: text }); break;
    case 'pushover': res = await post('https://api.pushover.net/1/messages.json', { token: cfg.token, user: cfg.user_key, title, message: text }); break;
    case 'matrix': {
      const txn = crypto.randomUUID();
      res = await fetch(`${cfg.homeserver.replace(/\/$/, '')}/_matrix/client/v3/rooms/${encodeURIComponent(cfg.room_id)}/send/m.room.message/${txn}`, {
        method: 'PUT', headers: { authorization: `Bearer ${cfg.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ msgtype: 'm.text', body: text }),
      });
      break;
    }
    case 'resend': res = await post('https://api.resend.com/emails', { from: cfg.from, to: String(cfg.to).split(',').map((s: string) => s.trim()), subject: title, text }, { authorization: `Bearer ${cfg.api_key}` }); break;
    case 'webhook':
    default: {
      const payload = JSON.stringify({ event: ev.kind, title, text, lang: ch.lang, vars: ev.vars, reason: ev.reason ?? null, ts: Date.now() });
      const headers: Record<string, string> = { 'content-type': 'application/json', ...parseJSON(cfg.headers, {}) };
      if (cfg.secret) {
        const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(cfg.secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
        const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
        headers['x-vigil-signature'] = 'sha256=' + [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
      }
      res = await fetch(cfg.url, { method: cfg.method || 'POST', headers, body: payload });
    }
  }
  if (!res.ok) throw new Error(`${ch.type} HTTP ${res.status}: ${errMsg(await res.text())}`);
}

export function fmtDuration(sec: number): string {
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
  return [d && `${d}d`, h && `${h}h`, `${m}m`].filter(Boolean).join(' ');
}
