package vn.uc.app.uc2;

/** Đếm giây chuyển động liên tục trước camera từ ảnh xám nhỏ; chạy trên máy, ảnh không rời điện thoại.
 *  Trừ độ sáng trung bình từng khung để đèn nhấp nháy / máy tự chỉnh phơi sáng không tính là chuyển động. */
final class Motion {
    static final int NEED_S = 60;
    static final double MIN_STD = 6, MIN_MEAN = 15;
    // Lỗi 28/11 (chủ: người đứng yên trước camera cũng được đếm): luật cũ lấy TRUNG BÌNH chênh lệch toàn khung >= 10,
    // nhiễu cảm biến + tự chỉnh phơi sáng ở phòng tối đủ vượt. Luật mới đếm DIỆN TÍCH điểm ảnh đổi mạnh:
    static final int PIX = 28;        // một điểm ảnh 32x24 (đã trừ độ sáng TB) đổi > 28/255 mới là "động"; nhiễu + nén thường < 15
    static final double AREA = 0.15;  // >= 15% khung động mới là khung chuyển động: thân người nhảy phủ phần lớn khung; thở / quay đầu / chớp mắt < 10%
    static final double SHARE = 0.6;  // >= 60% khung trong một giây là khung chuyển động thì giây đó tính
    // Giới hạn: máy cầm tay rung mạnh cũng làm cả khung đổi -> có thể bị tính; cần đặt máy cố định (màn gọi dậy đã dặn). Đo lại ngưỡng trên máy thật.
    private int[] prev;
    private double prevMean;
    private long secStart = -1;
    private int frames, moving, run, still, gapMax;
    private boolean lastSecMoving;

    /** t = ms tăng dần, g = độ xám 0..255. Trả số giây liên tục hiện có. */
    int add(long t, int[] g) {
        double mean = 0;
        for (int v : g) mean += v;
        mean /= g.length;
        double var = 0;
        for (int v : g) var += (v - mean) * (v - mean);
        double std = Math.sqrt(var / g.length);
        boolean mv = false;
        // Ống kính bị che / phòng tối: ảnh phẳng, khác biệt chỉ là nhiễu -> không tính.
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

    /** Một giây đứng yên được tha; hai giây liền (hoặc camera ngừng gửi khung) thì đếm lại từ 0. */
    private void closeSecond() {
        boolean ok = frames > 0 && moving >= Math.max(1, (int) Math.ceil(frames * SHARE));
        frames = 0;
        moving = 0;
        lastSecMoving = ok;
        if (ok) { run++; still = 0; }
        else if (++still >= 2) { run = 0; still = 0; gapMax = 0; }
        else if (run > 0) gapMax = Math.max(gapMax, still);
    }

    int seconds() { return run; }
    boolean done() { return run >= NEED_S; }
    boolean movingNow() { return lastSecMoving; }
    /** Quãng đứng yên dài nhất (giây) trong chuỗi hiện tại, gửi máy chủ ở trường maxGapSec. */
    int maxGap() { return gapMax; }
    void reset() { prev = null; secStart = -1; frames = moving = run = still = gapMax = 0; lastSecMoving = false; }
}
