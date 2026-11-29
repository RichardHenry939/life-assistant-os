
export interface BudgetConfig {
  perPeriod: Readonly<Record<string, number>>;
  defaultPerPeriod: number;
  perMinute: Readonly<Record<string, number>>;
  defaultPerMinute: number;
  softRatio: number;
  deferFrom: number;
  priority: Readonly<Record<string, number>>;
  unknownPriority: number;
  fallback: Readonly<Record<string, string>>;
}

export const GEMINI_BUDGET: BudgetConfig = {
  perPeriod: { 'gemini-3.5-flash': 250, 'gemini-3.5-flash-lite': 1000 },
  defaultPerPeriod: 200,
  perMinute: { 'gemini-3.5-flash': 10, 'gemini-3.5-flash-lite': 15 },
  defaultPerMinute: 5,
  softRatio: 0.8,
  deferFrom: 3,
  priority: { chat: 1, phong_hop: 1, agent: 2, lecture: 3, health: 4 },
  unknownPriority: 3,
  fallback: { 'gemini-3.5-flash': 'gemini-3.5-flash-lite', 'gemini-3.5-flash-lite': 'gemini-3.5-flash' },
};

export const SEARCH_BUDGET: BudgetConfig = {
  perPeriod: { brave: 1000 },
  defaultPerPeriod: 500,
  perMinute: { brave: 20 },
  defaultPerMinute: 10,
  softRatio: 0.9,
  deferFrom: 3,
  priority: { chat: 1, phong_hop: 1, agent: 2 },
  unknownPriority: 3,
  fallback: {},
};

export interface ModelUsage {
  requests: number;
  errors: number;
  promptTokens: number;
  outputTokens: number;
  deferred: number;
  recent: number[];
  coolUntil: number;
  exhausted: boolean;
}

export interface Usage {
  period: string;
  models: Record<string, ModelUsage>;
}

const MINUTE = 60000;
const blank = (): ModelUsage => ({ requests: 0, errors: 0, promptTokens: 0, outputTokens: 0, deferred: 0, recent: [], coolUntil: 0, exhausted: false });

export function freshUsage(period: string): Usage {
  return { period, models: {} };
}

export function normalize(u: unknown, period: string): Usage {
  if (!u || typeof u !== 'object' || (u as Usage).period !== period) return freshUsage(period);
  const out = freshUsage(period);
  const ms = (u as Usage).models;
  if (ms && typeof ms === 'object') {
    for (const [k, v] of Object.entries(ms)) {
      const b = blank();
      if (v && typeof v === 'object') {
        for (const f of ['requests', 'errors', 'promptTokens', 'outputTokens', 'deferred', 'coolUntil'] as const) {
          const x = (v as unknown as Record<string, unknown>)[f];
          if (typeof x === 'number' && Number.isFinite(x) && x >= 0) b[f] = x;
        }
        b.exhausted = (v as ModelUsage).exhausted === true;
        if (Array.isArray((v as ModelUsage).recent)) b.recent = (v as ModelUsage).recent.filter((x) => typeof x === 'number' && Number.isFinite(x));
      }
      out.models[k] = b;
    }
  }
  return out;
}

const get = (u: Usage, m: string): ModelUsage => u.models[m] ?? blank();
const lim = (t: Readonly<Record<string, number>>, m: string, d: number) => t[m] ?? d;
export const priorityOf = (cfg: BudgetConfig, caller: string): number => cfg.priority[caller] ?? cfg.unknownPriority;

export type Verdict =
  | { ok: true; model: string; fallbackFrom: string | null }
  | { ok: false; reason: string; retryAfterMs: number | null };

function blocked(u: Usage, cfg: BudgetConfig, m: string, prio: number, nowMs: number): { reason: string; retry: number | null } | null {
  const x = get(u, m);
  if (x.exhausted) return { reason: `${m} hết quota kỳ ${u.period}`, retry: null };
  if (x.coolUntil > nowMs) return { reason: `${m} đang nghỉ (nhà cung cấp báo quá tần suất)`, retry: x.coolUntil - nowMs };
  const cap = lim(cfg.perPeriod, m, cfg.defaultPerPeriod);
  if (x.requests >= cap) return { reason: `${m} đã dùng hết ${cap} request kỳ ${u.period}`, retry: null };
  if (prio >= cfg.deferFrom && x.requests >= Math.floor(cap * cfg.softRatio)) {
    return { reason: `${m} đã dùng ${x.requests}/${cap}: hoãn việc ưu tiên thấp để dành cho chat`, retry: null };
  }
  const win = x.recent.filter((t) => t > nowMs - MINUTE && t <= nowMs);
  const pm = lim(cfg.perMinute, m, cfg.defaultPerMinute);
  if (win.length >= pm) return { reason: `${m} đã ${pm} request trong 1 phút`, retry: Math.max(1, Math.min(...win) + MINUTE - nowMs) };
  return null;
}

export function decide(u: Usage, cfg: BudgetConfig, model: string, caller: string, nowMs: number): Verdict {
  const prio = priorityOf(cfg, caller);
  const reasons: string[] = [];
  let retry: number | null = null;
  const cands = [model, ...(cfg.fallback[model] && cfg.fallback[model] !== model ? [cfg.fallback[model]!] : [])];
  for (const m of cands) {
    const b = blocked(u, cfg, m, prio, nowMs);
    if (!b) return { ok: true, model: m, fallbackFrom: m === model ? null : model };
    reasons.push(b.reason);
    if (b.retry !== null) retry = retry === null ? b.retry : Math.min(retry, b.retry);
  }
  return { ok: false, reason: reasons.join('; '), retryAfterMs: retry };
}

const clone = (u: Usage): Usage => ({ period: u.period, models: Object.fromEntries(Object.entries(u.models).map(([k, v]) => [k, { ...v, recent: [...v.recent] }])) });

export function record(u: Usage, model: string, nowMs: number, r: { ok: boolean; promptTokens?: number; outputTokens?: number }): Usage {
  const n = clone(u);
  const x = n.models[model] ?? blank();
  x.requests += 1;
  if (!r.ok) x.errors += 1;
  x.promptTokens += Math.max(0, r.promptTokens ?? 0);
  x.outputTokens += Math.max(0, r.outputTokens ?? 0);
  x.recent = [...x.recent.filter((t) => t > nowMs - MINUTE), nowMs];
  n.models[model] = x;
  return n;
}

export function recordDeferred(u: Usage, model: string): Usage {
  const n = clone(u);
  const x = n.models[model] ?? blank();
  x.deferred += 1;
  n.models[model] = x;
  return n;
}

export function rateLimited(u: Usage, model: string, nowMs: number, kind: 'period' | 'minute', retryMs = MINUTE): Usage {
  const n = clone(u);
  const x = n.models[model] ?? blank();
  if (kind === 'period') x.exhausted = true;
  else x.coolUntil = Math.max(x.coolUntil, nowMs + Math.max(1000, retryMs));
  n.models[model] = x;
  return n;
}

export interface ModelSummary { model: string; requests: number; limit: number; usedPct: number; perMinute: number; errors: number; deferred: number; state: 'san_sang' | 'nghi' | 'het_quota' }

export function summary(u: Usage, cfg: BudgetConfig, nowMs: number, models: readonly string[] = []): ModelSummary[] {
  const names = [...new Set([...models, ...Object.keys(u.models)])];
  return names.map((m) => {
    const x = get(u, m);
    const limit = lim(cfg.perPeriod, m, cfg.defaultPerPeriod);
    const state = x.exhausted || x.requests >= limit ? 'het_quota' : x.coolUntil > nowMs ? 'nghi' : 'san_sang';
    return { model: m, requests: x.requests, limit, usedPct: Math.round((1000 * x.requests) / Math.max(1, limit)) / 10,
      perMinute: lim(cfg.perMinute, m, cfg.defaultPerMinute), errors: x.errors, deferred: x.deferred, state };
  });
}
