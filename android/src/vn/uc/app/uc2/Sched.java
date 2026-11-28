package vn.uc.app.uc2;

/** Quyết định thuần (không API Android) cho Guard: màn gọi dậy / đúng giờ nào cần hiện, khi nào gửi vị trí, bao lâu hỏi lại. */
final class Sched {
    static final int NONE = 0, SILENT = 1, LOUD = 2;
    static final int P_NONE = 0, P_PREP = 1, P_GO = 2;
    static final long MIN = 60_000L, STALE_MS = 12 * 3600_000L;

    /** MÀN gọi dậy (luôn IM LẶNG): mo_som = được dậy sớm (SILENT: chỉ chiếm màn khi máy đang sáng),
     *  goi_day = quá giờ tối đa (LOUD ở đây nghĩa là chiếm màn kể cả khi màn tắt — KHÔNG phải chuông; chuông do ringKey quyết).
     *  Mất máy chủ thì theo khung đã lưu; quá giờ tối đa tính khi now > maxWake (đúng mốc vẫn là được dậy sớm). */
    static int wake(boolean online, String phase, long now, long minWake, long maxWake, boolean done) {
        if (online) return "goi_day".equals(phase) ? LOUD : "mo_som".equals(phase) ? SILENT : NONE;
        if (done || minWake <= 0 || now < minWake || now - minWake > STALE_MS) return NONE;
        return maxWake > 0 && now > maxWake ? LOUD : SILENT;
    }

    /** Chuông to: mặc định IM. Có máy chủ: chỉ khi wake.chuong == "to" và có chuong_id (máy chủ cũ không có trường này -> im).
     *  Mất máy chủ: chỉ khi now > maxWake và chưa chứng minh. Trả khoá của lần reo (mỗi khoá reo đúng MỘT lần) hoặc null. */
    static String ringKey(boolean online, String chuong, String chuongId, long now, long minWake, long maxWake, boolean done) {
        if (done) return null;
        if (online) return "to".equals(chuong) && chuongId != null && !chuongId.isEmpty() ? chuongId : null;
        if (minWake <= 0 || maxWake <= 0 || now < minWake || now - minWake > STALE_MS || now <= maxWake) return null;
        return "off|" + maxWake;
    }

    /** Khoảng [bắt đầu, kết thúc, loại] trong ngày (giờ thập phân); loại 0 học, 1 thi, 2 học CHƯA xác minh tuần (bỏ qua).
     *  Trả khoảng chưa kết thúc bắt đầu sớm nhất, hoặc null. */
    static float[] nextSpan(java.util.List<float[]> spans, float nowH) {
        float[] best = null;
        for (float[] s : spans) if (s[2] != 2 && s[1] > nowH && (best == null || s[0] < best[0])) best = s;
        return best;
    }

    /** Tập trung khi laptop tắt (FocusOff): khối 25 phút trọn sau `min` phút (25 tập trung + 5 nghỉ, như ví); pha theo chu kỳ 30 phút. */
    static int focusBlocks(long min) { return (int) ((min + 5) / 30); }
    static boolean focusPhase(long elapsedS) { return elapsedS % 1800 < 1500; }
    static String focusCheck(int total) { return total < 5 || total > 480 ? "Tổng thời gian từ 5 đến 480 phút." : ""; }

    /** Reo khi có khoá mới, khác khoá đã phát lần trước. */
    static boolean ringNow(String key, String lastPlayed) { return key != null && !key.equals(lastPlayed); }

    /** Một sự kiện trong punctual-state: từ mốc khoá tới giờ hẹn (máy chủ còn giữ khoá thì lâu hơn); đã thấy di chuyển thì thôi. */
    static int punctual(boolean online, boolean locked, long now, long khoa, long nhac, long start, boolean moved) {
        if (!online || moved || khoa <= 0 || start <= 0 || now < khoa) return P_NONE;
        if (now >= start && !locked) return P_NONE;
        return now >= nhac ? P_GO : P_PREP;
    }

    /** Vị trí chỉ cần quanh một cuộc hẹn có địa điểm (30 phút trước mốc khoá tới 30 phút sau giờ hẹn) hoặc khi đang khoá. */
    static boolean locNeed(long now, long khoa, long start, boolean locked) {
        return locked || (khoa > 0 && start > 0 && now >= khoa - 30 * MIN && now <= start + 30 * MIN);
    }

    static boolean dueLocation(boolean need, long now, long last, int everyS) {
        return need && now - last >= Math.max(30, everyS) * 1000L - 2000;
    }

    /** Có việc đang chạy: hỏi mỗi phút (hoặc theo nhịp gửi vị trí); rảnh: 5 phút để tiết kiệm pin. */
    static long sleepMs(boolean active, boolean locNeed, int everyS) {
        if (locNeed) return Math.max(30, Math.min(60, everyS)) * 1000L;
        return active ? 60_000 : 300_000;
    }
}
