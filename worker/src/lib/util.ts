export interface Env {
  DB: D1Database;
  ADMIN_PASSWORD?: string;
  SECRET_KEY?: string;
  MAX_CHECKS_PER_TICK?: string;
  BEATS_RETENTION_H?: string;
  AGENT_METRICS_RETENTION_H?: string;
  DEFAULT_LANG?: string;
  OFFICIAL_REPO?: string;
}

export const STATUS = { DOWN: 0, UP: 1, PENDING: 2, MAINT: 3, DEGRADED: 4 } as const;
export type Status = 0 | 1 | 2 | 3 | 4;

export const now = () => Math.floor(Date.now() / 1000);

export function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  });
}

export function html(body: string, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(body, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'same-origin',
      ...headers,
    },
  });
}

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

export function parseJSON<T = any>(s: string | null | undefined, fallback: T): T {
  if (!s) return fallback;
  try { return JSON.parse(s) as T; } catch { return fallback; }
}

export function ids(s: string | null | undefined): number[] {
  return String(s ?? '').split(',').map((x) => parseInt(x.trim(), 10)).filter((n) => Number.isFinite(n));
}

const enc = new TextEncoder();
const dec = new TextDecoder();

export function b64url(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function unb64url(s: string): Uint8Array {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function sha256hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', enc.encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function randomToken(bytes = 24): string {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

function secret(env: Env): string {
  if (!env.SECRET_KEY || env.SECRET_KEY.length < 16) throw new HttpError(500, 'SECRET_KEY is not configured (min 16 chars)');
  return env.SECRET_KEY;
}

const keyCache = new Map<string, CryptoKey>();
async function hmacKey(env: Env): Promise<CryptoKey> {
  const k = 'h:' + secret(env);
  let key = keyCache.get(k);
  if (!key) {
    key = await crypto.subtle.importKey('raw', enc.encode(secret(env)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
    keyCache.set(k, key);
  }
  return key;
}
async function aesKey(env: Env): Promise<CryptoKey> {
  const k = 'a:' + secret(env);
  let key = keyCache.get(k);
  if (!key) {
    const raw = await crypto.subtle.digest('SHA-256', enc.encode('vigil-aes:' + secret(env)));
    key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
    keyCache.set(k, key);
  }
  return key;
}

export async function sign(env: Env, payload: string): Promise<string> {
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(env), enc.encode(payload));
  return b64url(sig);
}
export async function verify(env: Env, payload: string, sig: string): Promise<boolean> {
  try {
    return await crypto.subtle.verify('HMAC', await hmacKey(env), unb64url(sig), enc.encode(payload));
  } catch { return false; }
}

/** Encrypt a secret value for storage. Empty stays empty; already encrypted is kept. */
export async function seal(env: Env, value: string): Promise<string> {
  if (!value || value.startsWith('enc:')) return value;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(env), enc.encode(value));
  return 'enc:' + b64url(iv) + '.' + b64url(ct);
}
export async function unseal(env: Env, value: string): Promise<string> {
  if (!value || !value.startsWith('enc:')) return value || '';
  const [iv, ct] = value.slice(4).split('.');
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64url(iv) }, await aesKey(env), unb64url(ct));
  return dec.decode(pt);
}

/** Fields in config objects that must be encrypted at rest and masked in the admin API. */
export const SECRET_FIELDS = ['token', 'api_key', 'apiKey', 'password', 'secret', 'webhook', 'url_secret', 'user_key', 'auth', 'bearer', 'headers_secret'];

export async function sealConfig(env: Env, cfg: Record<string, any>, previous?: Record<string, any>): Promise<Record<string, any>> {
  const out: Record<string, any> = { ...cfg };
  for (const k of Object.keys(out)) {
    if (!SECRET_FIELDS.includes(k) || typeof out[k] !== 'string') continue;
    if (out[k] === '••••••' && previous?.[k]) out[k] = previous[k];
    else out[k] = await seal(env, out[k]);
  }
  return out;
}
export async function unsealConfig(env: Env, cfg: Record<string, any>): Promise<Record<string, any>> {
  const out: Record<string, any> = { ...cfg };
  for (const k of Object.keys(out)) if (typeof out[k] === 'string' && out[k].startsWith('enc:')) out[k] = await unseal(env, out[k]);
  return out;
}
export function maskConfig(cfg: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = { ...cfg };
  for (const k of Object.keys(out)) if (typeof out[k] === 'string' && out[k].startsWith('enc:')) out[k] = '••••••';
  return out;
}

export async function timed<T>(ms: number, p: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(new Error('timeout')), ms);
  try { return await p(ctrl.signal); } finally { clearTimeout(t); }
}

export function errMsg(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  return m.slice(0, 200);
}
