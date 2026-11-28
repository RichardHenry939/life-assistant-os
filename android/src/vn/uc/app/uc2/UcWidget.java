package vn.uc.app.uc2;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.style.ForegroundColorSpan;
import android.text.style.StyleSpan;
import android.widget.RemoteViews;

import org.json.JSONObject;

import java.util.Calendar;
import java.util.Iterator;
import java.util.TimeZone;

/** Widget 4x2: trái = đồng hồ 24 giờ (mặt + kim giờ là ảnh vẽ lại ~15 phút; kim phút/giây là AnalogClock chạy thật),
 *  phải = giờ + tình trạng máy chủ UC mới + các việc nền (dòng cuối nhường cho buổi học / thi kế tiếp hôm nay). */
public class UcWidget extends AppWidgetProvider {
    static final String REFRESH = "vn.uc.app.uc2.REFRESH";
    private static final TimeZone VN = TimeZone.getTimeZone("Asia/Ho_Chi_Minh");

    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) { schedule(c, true); refresh(c, true); }
    @Override public void onDisabled(Context c) { schedule(c, false); }

    @Override public void onReceive(Context c, Intent i) {
        if (REFRESH.equals(i.getAction())) refresh(c, !i.getBooleanExtra("noFetch", false));
        else super.onReceive(c, i);
    }

    static void update(Context c) { c.sendBroadcast(new Intent(REFRESH).setClass(c, UcWidget.class).putExtra("noFetch", true)); }

    private static PendingIntent tickIntent(Context c) {
        return PendingIntent.getBroadcast(c, 2, new Intent(REFRESH).setClass(c, UcWidget.class),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** Báo thức RTC không đánh thức máy: màn tắt thì chờ tới lúc mở máy. */
    private static void schedule(Context c, boolean on) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        if (am == null) return;
        am.cancel(tickIntent(c));
        if (on) am.setInexactRepeating(AlarmManager.RTC, System.currentTimeMillis() + AlarmManager.INTERVAL_FIFTEEN_MINUTES,
                AlarmManager.INTERVAL_FIFTEEN_MINUTES, tickIntent(c));
    }

    private void refresh(Context c, boolean fetch) {
        final PendingResult pr = goAsync();
        new Thread(() -> {
            try {
                if (fetch) { Store.get(c, "/api/health"); Store.get(c, "/api/data/scheduler"); Store.get(c, "/api/phone/classes"); Store.get(c, "/api/phone/lock"); }
                AppWidgetManager.getInstance(c).updateAppWidget(new ComponentName(c, UcWidget.class), views(c));
            } finally { pr.finish(); }
        }).start();
    }

    private static void span(SpannableStringBuilder b, String s, int color, boolean bold) {
        int st = b.length(); b.append(s);
        if (color != 0) b.setSpan(new ForegroundColorSpan(color), st, b.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        if (bold) b.setSpan(new StyleSpan(Typeface.BOLD), st, b.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
    }

    static String statusText(String s) {
        switch (s) { case "tot": return "tốt"; case "cho_thu_lai": return "chờ thử lại"; case "hong": return "HỎNG"; default: return s; }
    }

    private static String hm(String iso) {
        try {
            java.text.SimpleDateFormat in = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", java.util.Locale.US);
            in.setTimeZone(TimeZone.getTimeZone("UTC"));
            java.text.SimpleDateFormat out = new java.text.SimpleDateFormat("HH:mm", java.util.Locale.US); out.setTimeZone(VN);
            return out.format(in.parse(iso.substring(0, 19)));
        } catch (Exception e) { return ""; }
    }

    static RemoteViews views(Context c) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget);
        Calendar now = Calendar.getInstance(VN);
        String[] dows = {"Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"};
        v.setTextViewText(R.id.dow, dows[now.get(Calendar.DAY_OF_WEEK) - 1] + ", " + now.get(Calendar.DAY_OF_MONTH) + "/" + (now.get(Calendar.MONTH) + 1));
        int[] lines = {R.id.l1, R.id.l2, R.id.l3};
        for (int id : lines) v.setTextViewText(id, "");
        v.setTextViewText(R.id.next, "");
        try {
            String hj = Store.cached(c, "/api/health");
            if (hj.isEmpty()) throw new Exception("trong");
            JSONObject h = new JSONObject(hj);
            String st = h.optString("status");
            SpannableStringBuilder s = new SpannableStringBuilder();
            span(s, "Máy chủ " + statusText(st), c.getColor("tot".equals(st) ? R.color.green : "hong".equals(st) ? R.color.red : R.color.amber), true);
            span(s, " · " + h.optDouble("mem_mb", 0) + " MB", 0, false);
            v.setTextViewText(R.id.sum, s);
            JSONObject jobs = new JSONObject(Store.cached(c, "/api/data/scheduler").isEmpty() ? "{}" : Store.cached(c, "/api/data/scheduler")).optJSONObject("jobs");
            int k = 0;
            String lk = lockText(lock(c));
            if (!lk.isEmpty()) { SpannableStringBuilder b = new SpannableStringBuilder(); span(b, lk, c.getColor(R.color.amber), true); v.setTextViewText(lines[k++], b); }
            for (Iterator<String> it = jobs == null ? null : jobs.keys(); it != null && it.hasNext() && k < lines.length; k++) {
                String name = it.next(); JSONObject j = jobs.getJSONObject(name);
                SpannableStringBuilder b = new SpannableStringBuilder();
                span(b, (j.optBoolean("lastOk", true) ? "✓ " : "✗ "), c.getColor(j.optBoolean("lastOk", true) ? R.color.green : R.color.red), true);
                span(b, name.replace('_', ' ') + (j.optString("nextAt").isEmpty() ? "" : " · tới " + hm(j.optString("nextAt"))), 0, false);
                v.setTextViewText(lines[k], b);
            }
            String nx = nextToday(c, now);
            if (!nx.isEmpty()) v.setTextViewText(R.id.l3, nx);
            v.setTextViewText(R.id.next, "Cập nhật " + hm(h.optString("at")));
            v.setTextViewText(R.id.upd, "↻");
        } catch (Exception e) {
            v.setTextViewText(R.id.l1, Store.hasToken(c) ? "Chưa tải được tình trạng máy chủ." : "Mở app LifeAOS để nhập địa chỉ + mã thiết bị.");
            v.setTextViewText(R.id.sum, ""); v.setTextViewText(R.id.upd, "↻");
        }
        v.setImageViewBitmap(R.id.clock, clock(c, now));
        int fl = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        v.setOnClickPendingIntent(R.id.root, PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class), fl));
        v.setOnClickPendingIntent(R.id.upd, PendingIntent.getBroadcast(c, 1, new Intent(REFRESH).setClass(c, UcWidget.class), fl));
        return v;
    }

    static JSONObject lock(Context c) {
        try { String s = Store.cached(c, "/api/phone/lock"); return s.isEmpty() ? null : new JSONObject(s); } catch (Exception e) { return null; }
    }

    /** Mức khoá dự kiến theo lịch UC (máy chủ không xác nhận từ bộ khoá) -> một dòng; "" khi mặc định / chưa có. */
    static String lockText(JSONObject l) {
        if (l == null) return "";
        String ly = l.optString("ly_do"), muc = l.optString("muc");
        String t = ly.startsWith("toi_bac_") ? "Khoá tối bậc " + ly.substring(8)
                : "night".equals(muc) ? "Khoá đêm" : "nap".equals(muc) ? "Khoá trưa" : "focus".equals(muc) ? "Khoá tập trung" : "";
        return t.isEmpty() ? "" : t + " (theo lịch)";
    }

    private static float hhmm(String s) {
        try { String[] p = s.split(":"); return Integer.parseInt(p[0]) + Integer.parseInt(p[1]) / 60f; } catch (Exception e) { return -1; }
    }

    private static final java.util.regex.Pattern ISO_HM = java.util.regex.Pattern.compile("^(\\d{4}-\\d{2}-\\d{2})T(\\d{2}):(\\d{2})");

    /** Khoảng [giờ bắt đầu, giờ kết thúc, 1 = thi] trong hôm nay, từ bản lưu cuối /api/phone/classes (giờ GMT+7 trong chuỗi). */
    static java.util.List<float[]> todaySpans(Context c, Calendar now) {
        java.util.List<float[]> out = new java.util.ArrayList<>();
        String day = String.format(java.util.Locale.US, "%04d-%02d-%02d", now.get(Calendar.YEAR), now.get(Calendar.MONTH) + 1, now.get(Calendar.DAY_OF_MONTH));
        try {
            JSONObject j = new JSONObject(Store.cached(c, "/api/phone/classes"));
            String[][] keys = {{"buoi", "bat_dau", "ket_thuc"}, {"thi", "start", "end"}};
            for (int kind = 0; kind < 2; kind++) {
                org.json.JSONArray a = j.optJSONArray(keys[kind][0]);
                for (int i = 0; a != null && i < a.length(); i++) {
                    JSONObject o = a.getJSONObject(i);
                    java.util.regex.Matcher s = ISO_HM.matcher(o.optString(keys[kind][1])), e = ISO_HM.matcher(o.optString(keys[kind][2]));
                    if (!s.find() || !day.equals(s.group(1))) continue;
                    float h0 = Integer.parseInt(s.group(2)) + Integer.parseInt(s.group(3)) / 60f;
                    float h1 = e.find() && day.equals(e.group(1)) ? Integer.parseInt(e.group(2)) + Integer.parseInt(e.group(3)) / 60f : h0 + 1.5f;
                    // buổi học chưa xác minh tuần (tuan_xac_minh=false) = loại 2: vẽ mờ, không tính "Học kế tiếp"
                    out.add(new float[]{h0, Math.min(24f, h1), kind == 0 && o.has("tuan_xac_minh") && !o.optBoolean("tuan_xac_minh", true) ? 2 : kind});
                }
            }
        } catch (Exception ignored) { }
        return out;
    }

    private static String nextToday(Context c, Calendar now) {
        float nowH = now.get(Calendar.HOUR_OF_DAY) + now.get(Calendar.MINUTE) / 60f;
        float[] best = Sched.nextSpan(todaySpans(c, now), nowH);
        if (best == null) return "";
        int m = Math.round(best[0] * 60);
        return String.format(java.util.Locale.US, "%s %02d:%02d", best[2] == 1 ? "Thi" : "Học", m / 60, m % 60);
    }

    // ---- đồng hồ 24 giờ: cùng lớp + màu với widget desktop (khung 200x200 nhân 1.5) ----
    private static final float K = 1.5f, C = 100 * K;
    // Đi tắt: giờ ngủ cố định 22–06; khi UC mới có API giờ khoá đêm thì lấy từ máy chủ.
    private static final float SLEEP = 22f, WAKE = 6f;

    private static void sector(Canvas cv, float h0, float h1, int argb) {
        if (h0 < 0 || h1 - h0 < .02f) return;
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG); p.setColor(argb);
        float r = 94 * K;
        cv.drawArc(new RectF(C - r, C - r, C + r, C + r), h0 * 15 - 90, (h1 - h0) * 15, true, p);
    }

    private static int a(double alpha, int rgb) { return ((int) Math.round(alpha * 255) << 24) | (rgb & 0xFFFFFF); }

    static Bitmap clock(Context c, Calendar now) {
        boolean dark = (c.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        int ink = c.getColor(R.color.ink), ink2 = c.getColor(R.color.ink2);
        Bitmap bm = Bitmap.createBitmap((int) (2 * C), (int) (2 * C), Bitmap.Config.ARGB_8888);
        Canvas cv = new Canvas(bm);
        float nowH = now.get(Calendar.HOUR_OF_DAY) + now.get(Calendar.MINUTE) / 60f;
        Paint face = new Paint(Paint.ANTI_ALIAS_FLAG);
        face.setColor(dark ? a(.9, 0x1A2333) : a(.72, 0xFFFFFF)); cv.drawCircle(C, C, 96 * K, face);
        face.setStyle(Paint.Style.STROKE); face.setStrokeWidth(2.5f * K); face.setColor(ink); cv.drawCircle(C, C, 96 * K, face);
        // thứ tự lớp = luật tranh chấp: xám (đã trôi) < tím ăn < vàng ngủ
        if (nowH > WAKE) sector(cv, WAKE, Math.min(nowH, SLEEP), a(.62, 0x2F343B));
        boolean weekend = now.get(Calendar.DAY_OF_WEEK) == Calendar.SATURDAY || now.get(Calendar.DAY_OF_WEEK) == Calendar.SUNDAY;
        float[][] meals = {{6.5f, weekend ? 8f : 7.5f}, {12, 13}, {19, 20}};
        for (float[] m : meals) sector(cv, m[0], m[1], a(.6, 0x8E44AD));
        sector(cv, SLEEP, 24, a(.55, 0xF6C945)); sector(cv, 0, WAKE, a(.55, 0xF6C945));
        // khoá tối 3 bậc + ngủ trưa từ /api/phone/lock: bậc tập trung xanh lá, bậc ngủ trưa + ngủ trưa vàng (bậc 3 = đêm, đã vẽ)
        JSONObject l = lock(c);
        if (l != null) {
            JSONObject kt = l.optJSONObject("khoa_toi");
            float f0 = kt == null ? -1 : hhmm(kt.optString("tap_trung_tu")), n0 = kt == null ? -1 : hhmm(kt.optString("ngu_trua_tu"));
            if (f0 >= 0) sector(cv, f0, n0 > f0 ? n0 : SLEEP, a(.55, 0x2F7D4F));
            if (n0 >= 0 && n0 < SLEEP) sector(cv, n0, SLEEP, a(.55, 0xF6C945));
            org.json.JSONArray nt = l.optJSONArray("ngu_trua");
            for (int i = 0; nt != null && i < nt.length(); i++) {
                org.json.JSONArray p = nt.optJSONArray(i);
                if (p != null && p.length() == 2) sector(cv, hhmm(p.optString(0)), hhmm(p.optString(1)), a(.55, 0xF6C945));
            }
        }
        // học (xanh biển) đè vàng; thi (đỏ) trên cùng
        for (float[] s : todaySpans(c, now)) sector(cv, s[0], s[1], s[2] == 1 ? a(.7, 0xCF3434) : s[2] == 2 ? a(.22, 0x2D55C8) : a(.62, 0x2D55C8));
        Paint tk = new Paint(Paint.ANTI_ALIAS_FLAG);
        for (int i = 0; i < 96; i++) {
            boolean big = i % 4 == 0;
            double ang = Math.toRadians(i * 3.75 - 90);
            float r0 = (big ? 82 : 87) * K, r1 = 92 * K;
            tk.setColor(big ? ink : ink2); tk.setStrokeWidth((big ? 2.2f : 1f) * K);
            cv.drawLine(C + r0 * (float) Math.cos(ang), C + r0 * (float) Math.sin(ang), C + r1 * (float) Math.cos(ang), C + r1 * (float) Math.sin(ang), tk);
        }
        Paint num = new Paint(Paint.ANTI_ALIAS_FLAG);
        num.setColor(ink); num.setTextAlign(Paint.Align.CENTER);
        try { num.setTypeface(c.getResources().getFont(R.font.bricolage_heavy)); } catch (Exception e) { num.setTypeface(Typeface.DEFAULT_BOLD); }
        for (int h = 0; h < 24; h++) {
            num.setTextSize((h % 6 == 0 ? 14 : 11) * K);
            double ang = Math.toRadians(h * 15 - 90);
            float x = C + 71 * K * (float) Math.cos(ang), y = C + 71 * K * (float) Math.sin(ang);
            cv.drawText(String.valueOf(h), x, y - (num.descent() + num.ascent()) / 2, num);
        }
        Paint hand = new Paint(Paint.ANTI_ALIAS_FLAG);
        hand.setColor(ink); hand.setStrokeWidth(5 * K); hand.setStrokeCap(Paint.Cap.ROUND);
        double ang = Math.toRadians(nowH * 15 - 90);
        cv.drawLine(C, C, C + 52 * K * (float) Math.cos(ang), C + 52 * K * (float) Math.sin(ang), hand);
        return bm;
    }
}
