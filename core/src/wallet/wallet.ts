import { DAY_MIN, TZ_OFFSET_MIN, type Day, addDays, dayOfInstant, hmToMin, weekday } from '../time/clock.ts';
import { type QuietConfig, DEFAULT_QUIET, isNight, nightStart } from '../time/quiet.ts';
import { instantOf } from '../time/instant.ts';

export const FOCUS_MIN = 25;
export const BREAK_MIN = 5;
export const BLOCK_REWARD = 5;
export const DEADLINE_REWARD = 15;
export const FUN_MAX = 20;
export const TOTAL_MIN = 5;
export const TOTAL_MAX = 480;
export const HOLD_GRACE_MIN = 5;
export const PHONE_MIN_S = 60;
export const TEXT_MAX = 120;

export type Iso = string;
export type PauseSpan = [Iso, Iso];

export interface FocusActive {
  type: 'focus';
  id: string;
  start: Iso;
  total: number;
  subject: string;
  paused_at: Iso | null;
  paused_s: number;
  paused_by?: 'user' | 'uc' | 'fun';
  forced?: string;
  pauses?: PauseSpan[];
  credited?: number;
  day?: boolean | Day;
  auto?: string;
}

export interface FunActive {
  type: 'fun';
  id: string;
  start: Iso;
  cap: number;
}

export type Active = FocusActive | FunActive;

export type LedgerKind = 'focus' | 'deadline' | 'fun' | 'revoke';

export interface LedgerRow {
  id: string;
  at: Iso;
  kind: LedgerKind;
  min: number;
  ref: string;
  note: string;
  revoked?: boolean;
}

export interface SessionRow {
  id: string;
  start: Iso;
  end: Iso;
  total: number;
  subject: string;
  focus_min: number;
  blocks: number;
  pauses?: PauseSpan[];
  cut?: string;
  day?: boolean | Day;
  phone?: boolean;
  xac_nhan?: boolean;
}

export interface WalletState {
  active: Active | null;
  held: FocusActive | null;
  ledger: LedgerRow[];
  sessions: SessionRow[];
  phone_seen?: Record<string, Iso>;
}

export type Signal = [boolean, Iso | null];

export interface WalletCtx {
  now: Date;
  newId: () => string;
  signals?: Signal[];
  quiet?: QuietConfig;
}

export class WalletError extends Error {
  override name = 'WalletError';
}

export const MSG = {
  total: `Tổng thời gian từ ${TOTAL_MIN} đến ${TOTAL_MAX} phút.`,
  busy: 'Đang có một phiên chạy.',
  noFocus: 'Không có phiên tập trung nào.',
  noCancel: 'Đã vào phiên tập trung thì không huỷ được. Phiên tự kết thúc khi hết giờ.',
  empty: 'Ví đang hết phút. Tập trung đủ khối hoặc hoàn tất hạn để có thêm.',
  noFun: 'Không có phiên giải trí nào.',
  gate: (miss: number) => `Lần giải trí trước dùng nhiều: tích luỹ thêm ${miss} phút (tập trung đủ khối) mới mở lần mới.`,
} as const;

export function empty(): WalletState {
  return { active: null, held: null, ledger: [], sessions: [] };
}

function ms(x: Iso): number {
  const t = instantOf(x);
  if (Number.isNaN(t)) throw new WalletError(`thời điểm không hợp lệ: ${x}`);
  return t;
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

export function iso(t: number): Iso {
  const d = new Date(t + TZ_OFFSET_MIN * 60000);
  const frac = d.getUTCMilliseconds() ? `.${pad(d.getUTCMilliseconds(), 3)}000` : '';
  return (
    `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}${frac}+07:00`
  );
}

function dayStartMs(d: Day): number {
  return instantOf(`${d}T00:00:00Z`) - TZ_OFFSET_MIN * 60000;
}

const dayOf = (t: number): Day => dayOfInstant(new Date(t));

function oldDay(t: number): number {
  return t === dayStartMs(dayOf(t)) ? t - 1000 : t;
}

function nextMidnight(t: number): number {
  return dayStartMs(addDays(dayOf(t), 1));
}

function pyInt(x: unknown): number | null {
  if (typeof x === 'number' && Number.isFinite(x)) return Math.trunc(x);
  if (typeof x === 'string' && /^\s*[+-]?\d+\s*$/.test(x)) return Number.parseInt(x, 10);
  return null;
}

const cut120 = (s: string) => Array.from(s).slice(0, TEXT_MAX).join('');

export type Phase = ['focus' | 'break', number];

export function plan(totalMin: number): Phase[] {
  const out: Phase[] = [];
  let left = totalMin;
  let focus = true;
  while (left > 0) {
    const m = Math.min(left, focus ? FOCUS_MIN : BREAK_MIN);
    out.push([focus ? 'focus' : 'break', m]);
    left -= m;
    focus = !focus;
  }
  return out;
}

export interface Progress {
  elapsed_s: number;
  focus_s: number;
  index: number;
  phase: 'focus' | 'break' | 'done';
  phase_min: number;
  left_s: number;
  blocks_done: number;
  blocks_total: number;
  focus_count: number;
  done: boolean;
  paused: boolean;
}

function walk(totalMin: number, elapsed: number): Omit<Progress, 'elapsed_s' | 'paused'> {
  const ph = plan(totalMin);
  let t = 0;
  let focusS = 0;
  let blocksDone = 0;
  let blocksTotal = 0;
  let focusCount = 0;
  let index = ph.length;
  let phase: Progress['phase'] = 'done';
  let phaseMin = 0;
  let left = 0;
  for (const [i, [kind, m]] of ph.entries()) {
    const len = m * 60;
    if (kind === 'focus') {
      focusCount++;
      focusS += Math.min(len, Math.max(0, elapsed - t));
      if (m === FOCUS_MIN) {
        blocksTotal++;
        if (elapsed >= t + len) blocksDone++;
      }
    }
    if (phase === 'done' && index === ph.length && elapsed < t + len) {
      index = i;
      phase = kind;
      phaseMin = m;
      left = t + len - elapsed;
    }
    t += len;
  }
  return {
    focus_s: focusS,
    index,
    phase,
    phase_min: phaseMin,
    left_s: left,
    blocks_done: blocksDone,
    blocks_total: blocksTotal,
    focus_count: focusCount,
    done: phase === 'done',
  };
}

function effectiveEnd(a: FocusActive, t: number): number {
  if (a.paused_at) {
    const p = ms(a.paused_at);
    if (p <= t) return p;
  }
  return t;
}

function progressAt(a: FocusActive, t: number): Progress {
  const elapsed = Math.max(0, (effectiveEnd(a, t) - ms(a.start)) / 1000 - (a.paused_s || 0));
  return { elapsed_s: elapsed, ...walk(a.total, elapsed), paused: Boolean(a.paused_at) };
}

export function progress(st: WalletState, ctx: WalletCtx): Progress | null {
  const a = st.active;
  if (!a || a.type !== 'focus') return null;
  return progressAt(a, ctx.now.getTime());
}

function emit(ctx: WalletCtx, s: Signal): void {
  ctx.signals?.push(s);
}

function runUntil(a: FocusActive): number {
  return ms(a.start) + a.total * 60000 + (a.paused_s || 0) * 1000;
}

function holdUntil(a: FocusActive, now: number): number {
  const pausedFor = a.paused_at ? Math.max(0, now - ms(a.paused_at)) : 0;
  return runUntil(a) + pausedFor + HOLD_GRACE_MIN * 60000;
}

function add(st: WalletState, ctx: WalletCtx, at: number, kind: LedgerKind, min: number, ref: string, note: string): LedgerRow {
  const row: LedgerRow = { id: ctx.newId(), at: iso(at), kind, min, ref, note };
  st.ledger.push(row);
  return row;
}

export function balance(st: WalletState): number {
  return st.ledger.reduce((s, r) => s + r.min, 0);
}

export function startFocus(st: WalletState, totalMin: number, subject: string | null, ctx: WalletCtx): FocusActive {
  const total = typeof totalMin === 'number' && Number.isFinite(totalMin) ? Math.trunc(totalMin) : null;
  if (total === null || total < TOTAL_MIN || total > TOTAL_MAX) throw new WalletError(MSG.total);
  if (st.active) throw new WalletError(MSG.busy);
  const now = ctx.now.getTime();
  const a: FocusActive = {
    type: 'focus',
    id: ctx.newId(),
    start: iso(now),
    total,
    subject: cut120(subject ?? ''),
    paused_at: null,
    paused_s: 0,
  };
  st.active = a;
  emit(ctx, [true, iso(runUntil(a))]);
  return a;
}

export function pause(st: WalletState, ctx: WalletCtx, forced: string | null = null, by: 'user' | 'uc' = 'user'): null {
  const a = st.active;
  if (!a || a.type !== 'focus') return null;
  const who = forced ? 'uc' : by;
  const now = ctx.now.getTime();
  if (a.paused_at) {
    if (who !== 'uc') return null;
    a.paused_by = 'uc';
    if (forced) a.forced = forced;
    emit(ctx, [false, null]);
    return null;
  }
  a.paused_at = iso(now);
  a.paused_by = who;
  if (forced) a.forced = forced;
  emit(ctx, who === 'user' ? [true, iso(holdUntil(a, now))] : [false, null]);
  return null;
}

export function resume(st: WalletState, ctx: WalletCtx): null {
  const a = st.active;
  if (!a || a.type !== 'focus' || !a.paused_at) return null;
  const now = ctx.now.getTime();
  a.paused_s = (a.paused_s || 0) + (now - ms(a.paused_at)) / 1000;
  a.pauses = [...(a.pauses ?? []), [a.paused_at, iso(now)]];
  a.paused_at = null;
  delete a.paused_by;
  delete a.forced;
  delete a.auto;
  const p = progressAt(a, now);
  emit(ctx, p.phase === 'break' ? [false, null] : [true, iso(runUntil(a))]);
  return null;
}

export interface EndResult {
  blocks: number;
  reward: number;
}

function finalize(st: WalletState, a: FocusActive, end: number, ctx: WalletCtx, cut: string | null): EndResult {
  const pauses: PauseSpan[] = [...(a.pauses ?? [])];
  if (a.paused_at && ms(a.paused_at) < end) pauses.push([a.paused_at, iso(end)]);
  const p = progressAt(a, end);
  const blocks = p.blocks_done;
  const reward = Math.max(0, (blocks - (a.credited ?? 0)) * BLOCK_REWARD);
  const s: SessionRow = {
    id: a.id,
    start: a.start,
    end: iso(end),
    total: a.total,
    subject: a.subject,
    focus_min: Math.floor(p.focus_s / 60),
    blocks,
    pauses,
  };
  if (cut) s.cut = cut;
  if (a.day) s.day = a.day;
  st.sessions.push(s);
  if (reward > 0) {
    const note = [`${blocks} khối ${FOCUS_MIN} phút`, a.subject, cut ?? ''].filter(Boolean).join(' · ');
    add(st, ctx, cut ? oldDay(end) : ctx.now.getTime(), 'focus', reward, a.id, note);
  }
  return { blocks, reward };
}

export function endFocus(st: WalletState, ctx: WalletCtx, at: Iso | null = null, cut = 'hết ngày'): EndResult {
  const a = st.active;
  if (!a || a.type !== 'focus') throw new WalletError(MSG.noFocus);
  const now = ctx.now.getTime();
  let end = now;
  if (at === null) {
    if (!progressAt(a, now).done) throw new WalletError(MSG.noCancel);
  } else {
    end = ms(at);
  }
  const r = finalize(st, a, end, ctx, at === null ? null : cut);
  st.active = null;
  emit(ctx, [false, null]);
  return r;
}

export function endHeld(st: WalletState, ctx: WalletCtx, at: Iso | null = null, cut = 'hết ngày'): EndResult | null {
  const h = st.held;
  if (!h) return null;
  const r = finalize(st, h, at === null ? ctx.now.getTime() : ms(at), ctx, cut);
  st.held = null;
  emit(ctx, [false, null]);
  return r;
}

export function creditBlocks(st: WalletState, ctx: WalletCtx): number {
  const a = st.active;
  if (!a || a.type !== 'focus') return 0;
  const p = progressAt(a, ctx.now.getTime());
  const fresh = p.blocks_done - (a.credited ?? 0);
  if (fresh <= 0) return 0;
  const note = [`khối ${FOCUS_MIN} phút thứ ${p.blocks_done}`, a.subject].filter(Boolean).join(' · ');
  add(st, ctx, ctx.now.getTime(), 'focus', fresh * BLOCK_REWARD, a.id, note);
  a.credited = p.blocks_done;
  return fresh;
}

export function funGate(st: WalletState, ctx: WalletCtx): [boolean, number] {
  const today = dayOfInstant(ctx.now);
  let last = -1;
  st.ledger.forEach((r, i) => {
    if (r.kind === 'fun' && dayOf(ms(r.at)) === today) last = i;
  });
  if (last < 0) return [true, 0];
  const lastRow = st.ledger[last];
  if (!lastRow) return [true, 0];
  const need = Math.ceil(-lastRow.min / 2);
  const got = st.ledger
    .slice(last + 1)
    .filter((r) => r.kind === 'focus' || r.kind === 'deadline')
    .reduce((s, r) => s + r.min, 0);
  const miss = need - got;
  return miss > 0 ? [false, miss] : [true, 0];
}

export function startFun(st: WalletState, ctx: WalletCtx): FunActive {
  if (st.active?.type === 'fun') throw new WalletError(MSG.busy);
  const bal = balance(st);
  if (bal <= 0) throw new WalletError(MSG.empty);
  const [ok, miss] = funGate(st, ctx);
  if (!ok) throw new WalletError(MSG.gate(miss));
  const now = ctx.now.getTime();
  const a = st.active;
  if (a) {
    if (!a.paused_at) {
      a.paused_at = iso(now);
      a.paused_by = 'fun';
    }
    st.held = a;
    emit(ctx, [false, null]);
  }
  const f: FunActive = { type: 'fun', id: ctx.newId(), start: iso(now), cap: Math.min(FUN_MAX, bal) };
  st.active = f;
  return f;
}

export interface FunResult {
  spent: number;
  resumed: boolean;
}

export function endFun(st: WalletState, ctx: WalletCtx, bookAt: number | null = null): FunResult {
  const f = st.active;
  if (!f || f.type !== 'fun') throw new WalletError(MSG.noFun);
  const now = ctx.now.getTime();
  const spent = Math.min(f.cap, Math.max(0, Math.ceil((now - ms(f.start)) / 60000)));
  if (spent > 0) add(st, ctx, bookAt ?? now, 'fun', -spent, f.id, 'giải trí');
  st.active = null;
  const h = st.held;
  if (!h) return { spent, resumed: false };
  st.held = null;
  st.active = h;
  if (h.paused_by === 'fun') resume(st, ctx);
  else if (h.paused_by === 'user') emit(ctx, [true, iso(holdUntil(h, now))]);
  return { spent, resumed: true };
}

export function creditDeadline(st: WalletState, dlId: string | null, name: string | null, ctx: WalletCtx): LedgerRow | null {
  if (!dlId) return null;
  if (st.ledger.some((r) => r.kind === 'deadline' && r.ref === dlId && !r.revoked)) return null;
  return add(st, ctx, ctx.now.getTime(), 'deadline', DEADLINE_REWARD, dlId, cut120(name ?? ''));
}

export function revokeDeadline(st: WalletState, dlId: string | null, ctx: WalletCtx): LedgerRow[] {
  const out: LedgerRow[] = [];
  for (const r of [...st.ledger]) {
    if (r.kind !== 'deadline' || r.ref !== dlId || r.revoked) continue;
    r.revoked = true;
    out.push(add(st, ctx, ctx.now.getTime(), 'revoke', -r.min, dlId, `bỏ hoàn tất: ${r.note}`));
  }
  return out;
}

export function dayCut(st: WalletState, ctx: WalletCtx): EndResult | FunResult | null {
  const now = ctx.now.getTime();
  if (!st.active && st.held) {
    const h = st.held;
    st.active = h;
    st.held = null;
    if (h.paused_by === 'user') emit(ctx, [true, iso(holdUntil(h, now))]);
  }
  const today = dayOf(now);
  const stale = (x: { start: Iso }) => {
    const d = dayOf(ms(x.start));
    return d < today;
  };
  if (st.held && stale(st.held)) endHeld(st, ctx, iso(nextMidnight(ms(st.held.start))), 'hết ngày');
  const a = st.active;
  if (!a || !stale(a)) return null;
  const mid = nextMidnight(ms(a.start));
  if (a.type === 'fun') return endFun(st, { ...ctx, now: new Date(Math.min(now, mid)) }, oldDay(Math.min(now, mid)));
  return endFocus(st, ctx, iso(mid), 'hết ngày');
}


export function byUser(a: Active | null | undefined): boolean {
  return Boolean(a && a.type === 'focus' && a.paused_at && a.paused_by === 'user');
}

export function holdSignal(st: WalletState, ctx: WalletCtx): void {
  const a = st.active;
  if (!a || a.type !== 'focus') return;
  emit(ctx, [true, iso(holdUntil(a, ctx.now.getTime()))]);
}

export function leftS(st: WalletState, ctx: WalletCtx): number {
  const a = st.active;
  const p = progress(st, ctx);
  if (!a || a.type !== 'focus' || !p) return 0;
  return Math.max(0, a.total * 60 - p.elapsed_s);
}

export function settle(st: WalletState, ctx: WalletCtx): void {
  dayCut(st, ctx);
  const a = st.active;
  if (!a) return;
  if (a.type === 'fun') {
    if (ctx.now.getTime() - ms(a.start) >= a.cap * 60000) endFun(st, ctx);
    return;
  }
  creditBlocks(st, ctx);
  if (progress(st, ctx)?.done) endFocus(st, ctx);
}

export function spansToday(st: WalletState, ctx: WalletCtx): [Iso, Iso][] {
  const now = ctx.now.getTime();
  const d0 = dayStartMs(dayOf(now));
  const d1 = Math.min(now, d0 + DAY_MIN * 60000);
  const out: [Iso, Iso][] = [];
  const push = (start: number, end: number, pauses: PauseSpan[]) => {
    let cur = start;
    const segs: [number, number][] = [];
    for (const [ps, pe] of pauses) {
      const a = ms(ps);
      const b = ms(pe);
      if (a > cur) segs.push([cur, Math.min(a, end)]);
      cur = Math.max(cur, b);
    }
    segs.push([cur, end]);
    for (const [a, b] of segs) {
      const s = Math.max(a, d0);
      const e = Math.min(b, d1);
      if (s < e) out.push([iso(s), iso(e)]);
    }
  };
  for (const s of st.sessions) push(ms(s.start), ms(s.end), s.pauses ?? []);
  for (const a of [st.active, st.held]) {
    if (!a || a.type !== 'focus') continue;
    push(ms(a.start), effectiveEnd(a, now), a.pauses ?? []);
  }
  return out;
}

export interface StatRow {
  sessions: number;
  focus_min: number;
  blocks: number;
  earned: number;
  spent: number;
}

export function stats(st: WalletState, ctx: WalletCtx): { ngay: StatRow; tuan: StatRow; thang: StatRow } {
  const today = dayOfInstant(ctx.now);
  const from = (d: Day): StatRow => {
    const t0 = dayStartMs(d);
    const row: StatRow = { sessions: 0, focus_min: 0, blocks: 0, earned: 0, spent: 0 };
    for (const s of st.sessions) {
      if (ms(s.start) < t0) continue;
      row.sessions++;
      row.focus_min += s.focus_min;
      row.blocks += s.blocks;
    }
    for (const r of st.ledger) {
      if (ms(r.at) < t0) continue;
      if (r.kind === 'focus' || r.kind === 'deadline') row.earned += r.min;
      else if (r.kind === 'fun') row.spent -= r.min;
    }
    return row;
  };
  return { ngay: from(today), tuan: from(addDays(today, -weekday(today))), thang: from(`${today.slice(0, 8)}01`) };
}

export interface PhoneRow {
  id?: unknown;
  start?: unknown;
  end?: unknown;
  total?: unknown;
  subject?: unknown;
}

export function mergePhone(st: WalletState, rows: readonly PhoneRow[], ctx: WalletCtx): { ids: string[]; nhan: number } {
  const seen = (st.phone_seen ??= {});
  const cfg = ctx.quiet ?? DEFAULT_QUIET;
  const now = ctx.now.getTime();
  const ids: string[] = [];
  let nhan = 0;
  for (const r of rows) {
    const start = pyInt(r.start);
    const end = pyInt(r.end);
    const raw = pyInt(r.total);
    if (r.id === undefined || r.id === null || start === null || end === null || raw === null) continue;
    const rid = String(r.id);
    ids.push(rid);
    if (rid in seen) continue;
    let total = Math.min(TOTAL_MAX, Math.max(TOTAL_MIN, raw));
    let a = start;
    let b = Math.min(end, start + total * 60000);
    if (isNight(new Date(a), cfg)) continue;
    const d = dayOf(a);
    b = Math.min(b, dayStartMs(d) + hmToMin(nightStart(d, cfg)) * 60000);
    const busy: [number, number][] = st.sessions.map((s) => [ms(s.start), ms(s.end)]);
    for (const x of [st.active, st.held]) if (x?.type === 'focus') busy.push([ms(x.start), now]);
    for (const [s, e] of busy) {
      if (s <= a && a < e) a = e;
      else if (a < s && s < b) b = s;
    }
    if (b - a < PHONE_MIN_S * 1000) continue;
    total -= Math.ceil((a - start) / 60000);
    seen[rid] = iso(now);
    const p = walk(total, (b - a) / 1000);
    const sid = `p${rid}`;
    st.sessions.push({
      id: sid,
      start: iso(a),
      end: iso(b),
      total,
      subject: typeof r.subject === 'string' ? r.subject : '',
      focus_min: Math.floor(p.focus_s / 60),
      blocks: p.blocks_done,
      pauses: [],
      phone: true,
      xac_nhan: false,
    });
    if (p.blocks_done > 0) {
      add(st, ctx, now, 'focus', p.blocks_done * BLOCK_REWARD, sid, `${p.blocks_done} khối ${FOCUS_MIN} phút · điện thoại, CHƯA XÁC NHẬN`);
    }
    nhan++;
  }
  return { ids, nhan };
}
