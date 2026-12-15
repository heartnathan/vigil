import { Env, HttpError, now, sign, verify } from '../lib/util';

const COOKIE = 'vigil_s';
const TTL = 7 * 86400;

function timingSafeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a), eb = new TextEncoder().encode(b);
  let diff = ea.length ^ eb.length;
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return diff === 0;
}

/** Login throttling through the Cache API: free, no KV/D1 writes. */
async function failures(ip: string): Promise<{ n: number; key: Request }> {
  const key = new Request(`https://vigil.internal/login-fail/${encodeURIComponent(ip)}`);
  const hit = await caches.default.match(key);
  return { n: hit ? parseInt(await hit.text(), 10) || 0 : 0, key };
}

export async function login(req: Request, env: Env): Promise<Response> {
  if (!env.ADMIN_PASSWORD) throw new HttpError(500, 'ADMIN_PASSWORD is not configured');
  const ip = req.headers.get('cf-connecting-ip') || 'unknown';
  const f = await failures(ip);
  if (f.n >= 10) throw new HttpError(429, 'Too many attempts. Try again in 15 minutes.');
  const { password } = await req.json<{ password?: string }>();
  if (!password || !timingSafeEqual(password, env.ADMIN_PASSWORD)) {
    await caches.default.put(f.key, new Response(String(f.n + 1), { headers: { 'cache-control': 'max-age=900' } }));
    throw new HttpError(401, 'wrong_password');
  }
  const exp = now() + TTL;
  const payload = `admin.${exp}`;
  const token = `${payload}.${await sign(env, payload)}`;
  return new Response(JSON.stringify({ ok: true }), {
    headers: {
      'content-type': 'application/json',
      'set-cookie': `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${TTL}`,
    },
  });
}

export function logout(): Response {
  return new Response(JSON.stringify({ ok: true }), {
    headers: { 'content-type': 'application/json', 'set-cookie': `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0` },
  });
}

export async function requireAdmin(req: Request, env: Env): Promise<void> {
  const c = req.headers.get('cookie')?.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`))?.[1];
  if (!c) throw new HttpError(401, 'unauthorized');
  const i = c.lastIndexOf('.');
  const payload = c.slice(0, i), sig = c.slice(i + 1);
  const exp = parseInt(payload.split('.')[1] || '0', 10);
  if (!exp || exp < now() || !(await verify(env, payload, sig))) throw new HttpError(401, 'unauthorized');
  // CSRF: SameSite=Strict cookie + a custom header that cross-site forms cannot set.
  if (req.method !== 'GET' && req.headers.get('x-vigil') !== '1') throw new HttpError(403, 'missing x-vigil header');
}
