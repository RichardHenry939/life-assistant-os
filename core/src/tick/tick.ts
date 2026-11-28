// Luật phiên tập trung theo màu, chạy mỗi phút; trạng thái `WalletState` sửa tại chỗ, màu là tham số, thông báo đẩy vào `ctx.notices`.
// Vàng → kết thúc phiên, giải trí cũng kết thúc (KHÁC bản cũ); đỏ / tím → UC tạm dừng, gỡ chặn, hết màu tự tiếp; xanh biển, trắng → chạy tiếp.
// Đi tắt: ngày tập trung trong vòng phút không có ví dụ: lõi nhận móc `hooks.enforce` và trả 'idle' khi không có phiên.
import {
  type FocusActive,
  type Signal,
  type WalletCtx,
  type WalletState,
  byUser,
  endFocus,
  endFun,
  endHeld,
  holdSignal,
  iso,
  leftS,
  pause,
  progress,
  resume,
  settle,
} from '../wallet/wallet.ts';
import { type Color } from '../colors/colors.ts';

/** Phiên tập trung kèm hai cờ của bộ luật màu. */
export type TickActive = FocusActive & {
  /** Pha đã báo gần nhất, dạng 'focus0', 'break1', ... */
  phase_seen?: string;
  /** Người dùng đang tự dừng lúc UC dừng đè (đỏ): hết đỏ thì trả về "bạn tự dừng". */
  user_held?: boolean;
};

/** Thông báo cho vỏ gửi: [tiêu đề, nội dung]. */
export type Notice = [string, string];

export interface TickCtx extends WalletCtx {
  notices?: Notice[];
}

export interface TickHooks {
  /** Chạy sau khi chốt phiên hết giờ (bản cũ: `focus_day.enforce`). */
  enforce?: (st: WalletState, ctx: TickCtx) => void;
}

export type TickAction = 'end' | 'held_end' | 'pause' | 'fun_end' | 'resume' | 'hold';
/** null = không làm gì; 'idle' = không có phiên (nơi gọi chuyển sang ngày tập trung); còn lại = [việc đã làm, lý do]. */
export type TickRet = null | 'idle' | [TickAction, string];

const MSG = {
  breakStart: (m: number): Notice => ['UC · Đã bắt đầu nghỉ', `Nghỉ ${m} phút, đã gỡ chặn. Hết nghỉ UC tự chặn lại.`],
  focusStart: (m: number): Notice => ['UC · Đã bắt đầu tập trung', `Khối ${m} phút, đã chặn lại.`],
  heldEnd: (why: string, blocks: number): Notice => [
    'UC · đã kết thúc tập trung',
    `Đang là ${why}. Phiên tập trung đang giữ đã chốt (${blocks} khối).`,
  ],
  end: (why: string, blocks: number, reward: number): Notice => [
    'UC · đã kết thúc tập trung',
    `Đang là ${why}. Phiên tập trung kết thúc (${blocks} khối, +${reward} phút ví). Đi ngủ thôi.`,
  ],
  funEnd: (why: string, spent: number): Notice => [
    'UC · đã dừng giải trí',
    `Đang là ${why}. Phiên giải trí kết thúc, ví chỉ trừ ${spent} phút đã dùng. Đi tập thôi.`,
  ],
  funEndSleep: (why: string, spent: number): Notice => [
    'UC · đã dừng giải trí',
    `Đang là ${why}. Phiên giải trí kết thúc, ví chỉ trừ ${spent} phút đã dùng. Đi ngủ thôi.`,
  ],
  pause: (why: string): Notice => [
    'UC · đã tạm dừng tập trung',
    `Đang là ${why}. Phiên tập trung tạm dừng, đã gỡ chặn. Hết giờ này UC tự tiếp tục.`,
  ],
  hold: (): Notice => ['UC · hết khung thể dục', 'Phiên vẫn đang do bạn tự dừng, đã chặn lại.'],
  resume: (was: string): Notice => [
    'UC · tập trung tiếp tục',
    `${was === 'purple' ? 'Hết giờ ăn / đi bộ' : 'Hết khung thể dục'}. Phiên tập trung tự chạy lại, đã chặn lại.`,
  ],
} as const;

const notify = (ctx: TickCtx, n: Notice) => ctx.notices?.push(n);
const emit = (ctx: TickCtx, s: Signal) => ctx.signals?.push(s);
/** Bỏ phần lẻ giây (bản cũ: `isoformat(timespec='seconds')`). */
const isoS = (t: number) => iso(Math.floor(t / 1000) * 1000);

// ---------- đổi pha ----------

export interface PhaseResult {
  /** Thông báo cần gửi (null = không báo). */
  notice: Notice | null;
  /** Trạng thái vừa đổi (bản cũ lưu tệp ví ở đây). */
  changed: boolean;
}

/**
 * Đổi pha trong phiên tập trung: vào quãng nghỉ → gỡ chặn + báo; vào khối tập trung → chặn tới hết phiên + báo
 * (trừ khối đầu của phiên mới bắt đầu: đã có thông báo bắt đầu riêng). Ghi pha đã thấy vào `phase_seen`.
 */
export function phaseSync(st: WalletState, ctx: TickCtx): PhaseResult {
  const a = st.active as TickActive | null;
  const p = progress(st, ctx);
  if (!a || !p || (p.phase !== 'focus' && p.phase !== 'break')) return { notice: null, changed: false };
  const key = `${p.phase}${p.index}`;
  const prev = a.phase_seen;
  a.phase_seen = key;
  if (prev === key) return { notice: null, changed: false };
  if (p.phase === 'break') {
    emit(ctx, [false, null]);
    return { notice: MSG.breakStart(p.phase_min), changed: true };
  }
  emit(ctx, [true, isoS(ctx.now.getTime() + leftS(st, ctx) * 1000)]);
  if (prev === undefined && p.index === 0) return { notice: null, changed: true };
  return { notice: MSG.focusStart(p.phase_min), changed: true };
}

// ---------- vòng phút ----------

/** Phiên tập trung đang ở `active` (null nếu không có / đang giải trí). */
function focusOf(st: WalletState): TickActive | null {
  const a = st.active;
  return a && a.type === 'focus' ? a : null;
}

/** Đỏ đè lên lúc người dùng tự dừng: nhớ lại (bản cũ `_mark_user`). */
function markUser(a: TickActive): void {
  if (byUser(a)) a.user_held = true;
}

/** Một lượt của vòng phút. `color`, `why` là kết quả `colorNow` lúc `ctx.now`. */
export function tick(st: WalletState, color: Color, why: string, ctx: TickCtx, hooks: TickHooks = {}): TickRet {
  settle(st, ctx);
  hooks.enforce?.(st, ctx);
  const cur = st.active;
  if (!cur) return 'idle';
  if (byUser(cur)) holdSignal(st, ctx);
  if (cur.type === 'focus' && !cur.paused_at) {
    const { notice } = phaseSync(st, ctx);
    if (notice) notify(ctx, notice);
  }

  if (color === 'yellow') {
    const a = st.active;
    if (a?.type === 'fun') {
      // Vào giờ ngủ thì giải trí KẾT THÚC (chỉ trừ phút đã dùng, như đỏ); phiên đang giữ chốt trước,
      // để `endFun` không trả nó về rồi chạy tiếp trong giờ ngủ.
      const r = endHeld(st, ctx, null, 'giờ ngủ');
      if (r) notify(ctx, MSG.heldEnd(why, r.blocks));
      const { spent } = endFun(st, ctx);
      notify(ctx, MSG.funEndSleep(why, spent));
      return ['fun_end', why];
    }
    if (!a) return null;
    const r = endFocus(st, ctx, iso(ctx.now.getTime()), 'giờ ngủ');
    notify(ctx, MSG.end(why, r.blocks, r.reward));
    return ['end', why];
  }

  if (color === 'red' || color === 'purple') {
    if (color === 'red' && st.active?.type === 'fun') {
      const { spent } = endFun(st, ctx);
      const back = focusOf(st); // phiên đang giữ vừa về (endFun đổi st.active)
      if (back) {
        markUser(back);
        pause(st, ctx, why, 'uc');
        back.auto = color;
      }
      notify(ctx, MSG.funEnd(why, spent));
      return ['fun_end', why];
    }
    const a = st.active as TickActive | null;
    if (!a || a.type !== 'focus' || a.auto === color) return null;
    if (a.paused_at && byUser(a) && color === 'purple') return null;
    markUser(a);
    pause(st, ctx, why, 'uc');
    a.auto = color;
    notify(ctx, MSG.pause(why));
    return ['pause', why];
  }

  // Hết tím / đỏ: tự tiếp tục phiên UC đã tự dừng.
  const a = st.active as TickActive | null;
  if (a?.type === 'focus' && a.paused_at && (a.auto === 'red' || a.auto === 'purple') && !byUser(a)) {
    const was = a.auto;
    if (a.user_held) {
      delete a.user_held;
      delete a.auto;
      delete a.forced;
      a.paused_by = 'user';
      holdSignal(st, ctx);
      notify(ctx, MSG.hold());
      return ['hold', was];
    }
    resume(st, ctx);
    notify(ctx, MSG.resume(was));
    return ['resume', was];
  }
  if (a?.type === 'focus' && a.paused_at && !byUser(a)) emit(ctx, [false, null]); // UC dừng kiểu cũ: giữ gỡ chặn
  return null;
}
