import { HttpError } from '../lib/util';

export interface Theme {
  id: string; name: string; version?: string; author?: string;
  vars: Record<string, string>;       // light (or only) palette
  dark_vars?: Record<string, string>; // applied with prefers-color-scheme: dark
  css?: string;                       // extra CSS, max 24 KB
  bars?: number;                      // history bar count (30..90)
}

const base = {
  '--font': 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans TC", "Noto Sans JP", "Noto Sans KR", Vazirmatn, sans-serif',
  '--radius': '14px', '--up': '#16a34a', '--down': '#dc2626', '--degraded': '#d97706', '--maint': '#2563eb', '--pending': '#9ca3af',
};

export const BUILTIN_THEMES: Record<string, Theme> = {
  default: {
    id: 'default', name: 'Default',
    vars: { ...base, '--bg': '#f6f7f9', '--fg': '#0f172a', '--muted': '#64748b', '--card': '#ffffff', '--border': '#e5e7eb', '--accent': '#0f766e' },
    dark_vars: { '--bg': '#0b0f14', '--fg': '#e5e7eb', '--muted': '#94a3b8', '--card': '#111821', '--border': '#1f2a37', '--accent': '#2dd4bf' },
  },
  midnight: {
    id: 'midnight', name: 'Midnight',
    vars: { ...base, '--bg': '#070b1a', '--fg': '#e2e8f0', '--muted': '#8b9bb4', '--card': '#0e1530', '--border': '#1c2647', '--accent': '#818cf8', '--up': '#22c55e' },
  },
  paper: {
    id: 'paper', name: 'Paper',
    vars: { ...base, '--font': 'Georgia, "Noto Serif TC", "Noto Serif JP", serif', '--radius': '4px', '--bg': '#fbf8f1', '--fg': '#1c1917', '--muted': '#78716c', '--card': '#fffdf8', '--border': '#e7e0d1', '--accent': '#9a3412' },
  },
};

const VAR_RE = /^--[a-z0-9-]{1,40}$/;
const VAL_RE = /^[^;{}<>]{1,300}$/;

export function validateTheme(m: any): Theme {
  if (!m || typeof m !== 'object') throw new HttpError(400, 'theme manifest must be a JSON object');
  if (typeof m.id !== 'string' || !/^[a-z0-9][a-z0-9._-]{1,48}$/.test(m.id)) throw new HttpError(400, 'theme id must be lowercase letters, digits, . _ -');
  if (m.id in BUILTIN_THEMES) throw new HttpError(400, 'theme id clashes with a built-in theme');
  const clean = (o: any) => Object.fromEntries(Object.entries(o || {}).filter(([k, v]) => VAR_RE.test(k) && typeof v === 'string' && VAL_RE.test(v as string))) as Record<string, string>;
  const css = typeof m.css === 'string' ? m.css : '';
  if (css.length > 24 * 1024) throw new HttpError(400, 'theme css is larger than 24 KB');
  if (/<\/?\s*(style|script)/i.test(css) || /expression\s*\(|javascript:/i.test(css)) throw new HttpError(400, 'theme css contains forbidden content');
  return {
    id: m.id, name: String(m.name || m.id).slice(0, 60), version: String(m.version || '').slice(0, 20), author: String(m.author || '').slice(0, 60),
    vars: clean(m.vars), dark_vars: m.dark_vars ? clean(m.dark_vars) : undefined, css,
    bars: Math.max(30, Math.min(90, parseInt(m.bars, 10) || 90)),
  };
}

export function themeCSS(t: Theme): string {
  const merged = { ...BUILTIN_THEMES.default.vars, ...t.vars };
  const vars = (o: Record<string, string>) => Object.entries(o).map(([k, v]) => `${k}:${v}`).join(';');
  let css = `:root{${vars(merged)}}`;
  if (t.dark_vars) css += `@media (prefers-color-scheme: dark){:root{${vars(t.dark_vars)}}}`;
  return css + (t.css || '');
}
