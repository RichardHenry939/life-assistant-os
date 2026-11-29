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
                if (fetch && Store.hasToken(c)) { Local.sync(c, System.currentTimeMillis()); Store.get(c, "/api/phone/lock"); }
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
            Db d = Db.of(c);
            long t = System.currentTimeMillis();
            String day = WakeRule.dayOf(t), hmNow = WakeRule.hmOf(t);
            java.util.List<?> lich = d.rows("lich"), viec = d.rows("viec");
            int n = Today.count(lich, viec, day, hmNow);
            SpannableStringBuilder s = new SpannableStringBuilder();
            span(s, "Việc hôm nay" + (n > 0 ? " (" + n + ")" : ""), c.getColor(R.color.ink), true);
            String lk = lockText(lock(c));
            if (!lk.isEmpty()) span(s, " · " + lk, c.getColor(R.color.amber), true);
            v.setTextViewText(R.id.sum, s);
            java.util.List<String> ls = Today.lines(lich, viec, day, hmNow, lines.length);
            for (int k = 0; k < ls.size() && k < lines.length; k++) v.setTextViewText(lines[k], ls.get(k));
            String sy = d.meta("dong_bo_luc");
            v.setTextViewText(R.id.next, sy == null ? (Store.hasToken(c) ? "Chưa đồng bộ với máy tính" : "Mở app LifeAOS để nối máy tính") : "Đồng bộ " + sy.substring(11, 16) + (sy.startsWith(day) ? "" : " " + sy.substring(8, 10) + "/" + sy.substring(5, 7)));
            v.setTextViewText(R.id.upd, "↻");
        } catch (Exception e) {
            v.setTextViewText(R.id.l1, "Chưa đọc được dữ liệu trên máy.");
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

    static java.util.List<float[]> todaySpans(Context c, Calendar now) {
        java.util.List<float[]> out = new java.util.ArrayList<>();
        String day = String.format(java.util.Locale.US, "%04d-%02d-%02d", now.get(Calendar.YEAR), now.get(Calendar.MONTH) + 1, now.get(Calendar.DAY_OF_MONTH));
        try {
            for (Object r : Db.of(c).rows("lich")) {
                java.util.Map<String, Object> o = SyncRule.obj(r); if (o == null) continue;
                java.util.regex.Matcher s = ISO_HM.matcher(String.valueOf(o.get("bat_dau"))), e = ISO_HM.matcher(String.valueOf(o.get("ket_thuc")));
                if (!s.find() || !day.equals(s.group(1))) continue;
                float h0 = Integer.parseInt(s.group(2)) + Integer.parseInt(s.group(3)) / 60f;
                float h1 = e.find() && day.equals(e.group(1)) ? Integer.parseInt(e.group(2)) + Integer.parseInt(e.group(3)) / 60f : h0 + 1.5f;
                boolean thi = "thi".equals(o.get("loai"));
                out.add(new float[]{h0, Math.min(24f, h1), thi ? 1 : Boolean.FALSE.equals(o.get("xac_minh")) ? 2 : 0});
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

    private static final float K = 1.5f, C = 100 * K;
    private static final float WAKE = 6f;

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
        float SLEEP = 22f;
        try { SLEEP = hhmm(WakeRule.bedtimeOf(WakeRule.dayOf(System.currentTimeMillis()), Local.bedHm(Db.of(c), WakeRule.dayOf(System.currentTimeMillis())))); } catch (Exception ignored) { }
        if (SLEEP < 18) SLEEP = 22f;
        Paint face = new Paint(Paint.ANTI_ALIAS_FLAG);
        face.setColor(dark ? a(.9, 0x1A2333) : a(.72, 0xFFFFFF)); cv.drawCircle(C, C, 96 * K, face);
        face.setStyle(Paint.Style.STROKE); face.setStrokeWidth(2.5f * K); face.setColor(ink); cv.drawCircle(C, C, 96 * K, face);
        if (nowH > WAKE) sector(cv, WAKE, Math.min(nowH, SLEEP), a(.62, 0x2F343B));
        boolean weekend = now.get(Calendar.DAY_OF_WEEK) == Calendar.SATURDAY || now.get(Calendar.DAY_OF_WEEK) == Calendar.SUNDAY;
        float[][] meals = {{6.5f, weekend ? 8f : 7.5f}, {12, 13}, {19, 20}};
        for (float[] m : meals) sector(cv, m[0], m[1], a(.6, 0x8E44AD));
        sector(cv, SLEEP, 24, a(.55, 0xF6C945)); sector(cv, 0, WAKE, a(.55, 0xF6C945));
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
