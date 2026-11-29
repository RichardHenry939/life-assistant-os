package vn.uc.app.uc2;

import java.util.Set;

final class StepRule {
    static final long MAX_DELTA = 30_000;

    static long add(String day, long raw, String lastDay, long lastRaw, long acc) {
        long base = day.equals(lastDay) ? acc : 0;
        if (lastRaw < 0 || raw < 0) return base;
        long d = raw >= lastRaw ? raw - lastRaw : raw;
        return d > MAX_DELTA ? base : base + d;
    }

    static boolean adbWifiTurnOn(int on, String ssid, Set<String> home) {
        return on == 0 && ssid != null && !ssid.isEmpty() && home.contains(ssid);
    }
}
