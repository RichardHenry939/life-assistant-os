package vn.uc.app.uc2;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

final class RunRule {
    static final String PKG = "com.bk.ctsv";
    static final int FGS_START = 19, FGS_STOP = 20;
    static final long KEEP_MS = 3 * 24 * 3_600_000L;
    static final long FIRST_BACK_MS = 10 * 60_000L;

    static long runSteps(long c0, long cNow) {
        if (c0 < 0 || cNow < c0) return -1;
        long d = cNow - c0;
        return d > StepRule.MAX_DELTA ? -1 : d;
    }

    static boolean usageAllowed(int mode, boolean permGranted) { return mode == 0 || (mode == 3 && permGranted); }

    static long[] onEvent(long start, long c0, int type, String pkg, long ts, long cNow, List<long[]> log) {
        if (!PKG.equals(pkg)) return new long[] { start, c0 };
        if (type == FGS_START && start <= 0) return new long[] { ts, cNow };
        if (type == FGS_STOP && start > 0) { log.add(new long[] { start, ts, runSteps(c0, cNow) }); return new long[] { 0, -1 }; }
        return new long[] { start, c0 };
    }

    static long daySum(List<long[]> log, String day, long activeStart, long activeC0, long cNow) {
        long sum = 0;
        Set<Long> seen = new HashSet<>();
        for (long[] r : log) if (WakeRule.dayOf(r[0]).equals(day) && seen.add(r[0])) sum += Math.max(0, r[2]);
        if (activeStart > 0 && WakeRule.dayOf(activeStart).equals(day) && !seen.contains(activeStart)) sum += Math.max(0, runSteps(activeC0, cNow));
        return sum;
    }

    static String encode(List<long[]> log) {
        StringBuilder b = new StringBuilder();
        for (long[] r : log) { if (b.length() > 0) b.append(';'); b.append(r[0]).append(',').append(r[1]).append(',').append(r[2]); }
        return b.toString();
    }

    static List<long[]> decode(String s) {
        List<long[]> o = new ArrayList<>();
        if (s == null || s.isEmpty()) return o;
        for (String p : s.split(";")) {
            String[] f = p.split(",");
            if (f.length != 3) continue;
            try { o.add(new long[] { Long.parseLong(f[0]), Long.parseLong(f[1]), Long.parseLong(f[2]) }); } catch (NumberFormatException ignored) { }
        }
        return o;
    }

    static List<long[]> prune(List<long[]> log, long now) {
        List<long[]> o = new ArrayList<>();
        for (long[] r : log) if (r[0] >= now - KEEP_MS) o.add(r);
        return o;
    }

    static long queryFrom(long lastQuery, long now) {
        if (lastQuery <= 0 || lastQuery > now) return now - FIRST_BACK_MS;
        return Math.max(lastQuery, now - KEEP_MS);
    }

    static long raise(long sensor, long runs) { return Math.max(sensor, runs); }
}
