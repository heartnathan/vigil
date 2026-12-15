import { Env, STATUS, Status, errMsg, parseJSON, timed, unseal } from '../lib/util';
import type { CheckResult, MonitorRow } from './index';

export interface ChannelRow { id: number; name: string; protocol: string; base_url: string; api_key: string; headers: string; params: string }

export const PROTOCOLS = ['openai-chat', 'openai-responses', 'anthropic', 'gemini'] as const;

function trimBase(u: string) { return u.replace(/\/+$/, ''); }

async function authHeaders(env: Env, ch: ChannelRow): Promise<Record<string, string>> {
  const key = await unseal(env, ch.api_key);
  const h: Record<string, string> = { 'content-type': 'application/json', ...parseJSON(ch.headers, {}) };
  if (!key) return h; // local models (Ollama, LM Studio) often need no key
  if (ch.protocol === 'anthropic') { h['x-api-key'] = key; h['anthropic-version'] ??= '2023-06-01'; }
  else if (ch.protocol === 'gemini') h['x-goog-api-key'] = key;
  else h['authorization'] = `Bearer ${key}`;
  return h;
}

function deepMerge(a: any, b: any): any {
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b || Array.isArray(b)) return b ?? a;
  const out = { ...a };
  for (const k of Object.keys(b)) out[k] = deepMerge(a[k], b[k]);
  return out;
}

export function buildRequest(ch: ChannelRow, model: string, cfg: Record<string, any>): { url: string; body: any } {
  const base = trimBase(ch.base_url);
  const prompt = cfg.prompt || 'Reply with the single word: pong';
  const maxTokens = cfg.max_tokens ?? 16;
  const stream = !!cfg.stream;
  const params = deepMerge(parseJSON(ch.params, {}), cfg.params || {});
  switch (ch.protocol) {
    case 'openai-responses':
      return { url: `${base}/responses`, body: deepMerge({ model, input: prompt, max_output_tokens: Math.max(16, maxTokens), stream }, params) };
    case 'anthropic':
      return { url: `${base}/messages`, body: deepMerge({ model, max_tokens: maxTokens, messages: [{ role: 'user', content: prompt }], stream }, params) };
    case 'gemini': {
      const m = model.startsWith('models/') ? model : `models/${model}`;
      const url = stream ? `${base}/${m}:streamGenerateContent?alt=sse` : `${base}/${m}:generateContent`;
      return { url, body: deepMerge({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { maxOutputTokens: maxTokens } }, params) };
    }
    default:
      return { url: `${base}/chat/completions`, body: deepMerge({ model, messages: [{ role: 'user', content: prompt }], max_tokens: maxTokens, stream }, params) };
  }
}

export function extractText(protocol: string, body: any): string {
  try {
    switch (protocol) {
      case 'openai-responses':
        if (typeof body.output_text === 'string') return body.output_text;
        return (body.output || []).flatMap((o: any) => (o.content || []).map((c: any) => c.text || '')).join('');
      case 'anthropic': return (body.content || []).map((c: any) => c.text || '').join('');
      case 'gemini': return (body.candidates?.[0]?.content?.parts || []).map((p: any) => p.text || '').join('');
      default: return body.choices?.[0]?.message?.content ?? body.choices?.[0]?.text ?? '';
    }
  } catch { return ''; }
}

export async function checkAI(env: Env, m: MonitorRow, cfg: Record<string, any>, timeoutMs: number): Promise<CheckResult> {
  const ch = await env.DB.prepare('SELECT * FROM ai_channels WHERE id = ?').bind(cfg.channel_id).first<ChannelRow>();
  if (!ch) return { status: STATUS.DOWN, msg: 'channel missing' };
  const model = cfg.model || m.target;
  const { url, body } = buildRequest(ch, model, cfg);
  const headers = await authHeaders(env, ch);
  const started = Date.now();
  const limit = Math.max(timeoutMs, 30000);
  return await timed(limit, async (signal) => {
    const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal });
    const headerMs = Date.now() - started;
    if (!res.ok) {
      const t = (await res.text()).slice(0, 160);
      return { status: STATUS.DOWN, latency: headerMs, msg: `HTTP ${res.status} ${t}` };
    }
    let text = '';
    let ttft: number | undefined;
    if (cfg.stream && res.body) {
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      let size = 0;
      while (size < 128 * 1024) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
          if (!line.startsWith('data:')) continue;
          const data = line.slice(5).trim();
          if (data === '[DONE]') continue;
          const ev = parseJSON<any>(data, null);
          if (!ev) continue;
          const piece = ev.choices?.[0]?.delta?.content ?? ev.delta?.text ?? (ev.type === 'response.output_text.delta' ? ev.delta : undefined)
            ?? ev.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
          if (piece && ttft === undefined) ttft = Date.now() - started;
          if (typeof piece === 'string') text += piece;
        }
      }
      reader.cancel().catch(() => {});
    } else {
      text = extractText(ch.protocol, await res.json<any>());
    }
    const latency = Date.now() - started;
    let status: Status = STATUS.UP;
    let msg = text.replace(/\s+/g, ' ').trim().slice(0, 80) || '(empty reply)';
    if (cfg.expect && !text.toLowerCase().includes(String(cfg.expect).toLowerCase())) { status = STATUS.DOWN; msg = `unexpected reply: ${msg}`; }
    else if (!text && !cfg.allow_empty) { status = STATUS.DEGRADED; }
    if (status === STATUS.UP && cfg.degraded_ms && latency > cfg.degraded_ms) status = STATUS.DEGRADED;
    return { status, latency, msg, extra: ttft !== undefined ? { ttft } : undefined };
  }).catch((e) => ({ status: STATUS.DOWN as Status, latency: Date.now() - started, msg: errMsg(e) }));
}

/** List models offered by a channel, for one-click import. */
export async function listModels(env: Env, ch: ChannelRow): Promise<string[]> {
  const base = trimBase(ch.base_url);
  const headers = await authHeaders(env, ch);
  const url = ch.protocol === 'gemini' ? `${base}/models?pageSize=200` : `${base}/models`;
  const res = await timed(20000, (signal) => fetch(url, { headers, signal }));
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const body = await res.json<any>();
  if (ch.protocol === 'gemini') {
    return (body.models || [])
      .filter((m: any) => !m.supportedGenerationMethods || m.supportedGenerationMethods.includes('generateContent'))
      .map((m: any) => String(m.name).replace(/^models\//, ''));
  }
  // OpenAI / Anthropic / most gateways: {data:[{id}]}; Ollama: {models:[{name}]}
  const arr = body.data || body.models || [];
  return arr.map((m: any) => m.id || m.name).filter(Boolean).sort();
}
