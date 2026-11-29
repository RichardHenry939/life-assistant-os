package vn.uc.app.uc2;

final class Sched {
    static final int NONE = 0, SILENT = 1, LOUD = 2;
    static final int P_NONE = 0, P_PREP = 1, P_GO = 2;
    static final long MIN = 60_000L, STALE_MS = 12 * 3600_000L;

    static int wake(boolean online, String phase, long now, long minWake, long maxWake, boolean done) {
        if (online) return "goi_day".equals(phase) ? LOUD : "mo_som".equals(phase) ? SILENT : NONE;
        if (done || minWake <= 0 || now < minWake || now - minWake > STALE_MS) return NONE;
        return maxWake > 0 && now > maxWake ? LOUD : SILENT;
    }

    static String ringKey(boolean online, String chuong, String chuongId, long now, long minWake, long maxWake, boolean done) {
        if (done) return null;
        if (online) return "to".equals(chuong) && chuongId != null && !chuongId.isEmpty() ? chuongId : null;
        if (minWake <= 0 || maxWake <= 0 || now < minWake || now - minWake > STALE_MS || now <= maxWake) return null;
        return "off|" + maxWake;
    }

    static float[] nextSpan(java.util.List<float[]> spans, float nowH) {
        float[] best = null;
        for (float[] s : spans) if (s[2] != 2 && s[1] > nowH && (best == null || s[0] < best[0])) best = s;
        return best;
    }

    static int focusBlocks(long min) { return (int) ((min + 5) / 30); }
    static boolean focusPhase(long elapsedS) { return elapsedS % 1800 < 1500; }
    static String focusCheck(int total) { return total < 5 || total > 480 ? "Tổng thời gian từ 5 đến 480 phút." : ""; }

    static boolean ringOn(String key, boolean ringing) { return key != null && !ringing; }

    static boolean ringNow(String key, String lastPlayed) { return key != null && !key.equals(lastPlayed); }

    static int punctual(boolean online, boolean locked, long now, long khoa, long nhac, long start, boolean moved) {
        if (!online || moved || khoa <= 0 || start <= 0 || now < khoa) return P_NONE;
        if (now >= start && !locked) return P_NONE;
        return now >= nhac ? P_GO : P_PREP;
    }

    static boolean locNeed(long now, long khoa, long start, boolean locked) {
        return locked || (khoa > 0 && start > 0 && now >= khoa - 30 * MIN && now <= start + 30 * MIN);
    }

    static boolean dueLocation(boolean need, long now, long last, int everyS) {
        return need && now - last >= Math.max(30, everyS) * 1000L - 2000;
    }

    static long sleepMs(boolean active, boolean locNeed, int everyS) {
        if (locNeed) return Math.max(30, Math.min(60, everyS)) * 1000L;
        return active ? 60_000 : 300_000;
    }
}
