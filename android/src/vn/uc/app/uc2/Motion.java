package vn.uc.app.uc2;

final class Motion {
    static final int NEED_S = 60;
    static final double MIN_STD = 6, MIN_MEAN = 15;
    static final int PIX = 28;
    static final double AREA = 0.15;
    static final double SHARE = 0.6;
    private int[] prev;
    private double prevMean;
    private long secStart = -1;
    private int frames, moving, run, still, gapMax;
    private boolean lastSecMoving;

    int add(long t, int[] g) {
        double mean = 0;
        for (int v : g) mean += v;
        mean /= g.length;
        double var = 0;
        for (int v : g) var += (v - mean) * (v - mean);
        double std = Math.sqrt(var / g.length);
        boolean mv = false;
        if (prev != null && prev.length == g.length && std >= MIN_STD && mean >= MIN_MEAN) {
            int hot = 0;
            for (int i = 0; i < g.length; i++) if (Math.abs((g[i] - mean) - (prev[i] - prevMean)) > PIX) hot++;
            mv = hot >= g.length * AREA;
        }
        prev = g.clone();
        prevMean = mean;
        if (secStart < 0) secStart = t;
        while (t - secStart >= 1000) { closeSecond(); secStart += 1000; }
        frames++;
        if (mv) moving++;
        return run;
    }

    static final int PAUSE_RESET_S = 10;
    private void closeSecond() {
        boolean ok = frames > 0 && moving >= Math.max(1, (int) Math.ceil(frames * SHARE));
        frames = 0;
        moving = 0;
        lastSecMoving = ok;
        if (ok) { run++; still = 0; }
        else if (++still >= PAUSE_RESET_S) { run = 0; still = 0; gapMax = 0; }
        else if (run > 0) gapMax = Math.max(gapMax, still);
    }

    String save(long wallMs) { return run + "," + gapMax + "," + still + "," + wallMs; }

    boolean load(String s, long wallMs) {
        reset();
        try {
            String[] p = s.split(",");
            int r = Integer.parseInt(p[0]), g = Integer.parseInt(p[1]), st = Integer.parseInt(p[2]);
            long away = Math.max(0, wallMs - Long.parseLong(p[3])) / 1000;
            if (r <= 0 || st + away >= PAUSE_RESET_S) return false;
            run = r; still = (int) (st + away); gapMax = Math.max(g, still);
            return true;
        } catch (Exception e) { return false; }
    }

    int seconds() { return run; }
    boolean done() { return run >= NEED_S; }
    boolean movingNow() { return lastSecMoving; }
    int maxGap() { return gapMax; }
    void reset() { prev = null; secStart = -1; frames = moving = run = still = gapMax = 0; lastSecMoving = false; }
}
