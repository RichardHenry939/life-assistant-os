package vn.uc.app.uc2;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.net.Uri;
import android.os.Build;
import android.os.IBinder;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/** Nghe kênh ntfy RIÊNG của UC mới (khác kênh app cũ để không trùng tin) rồi hiện thông báo của app.
 *  Đi tắt: không có FCM (build không Gradle) -> giữ 1 kết nối mở như app ntfy; phải tắt tối ưu pin mới chắc nhận khi máy ngủ. */
public class NotifyService extends Service {
    // Kênh IM (28/11, luật chuông): Android không cho đổi âm của kênh đã tạo -> id mới không âm thanh; kênh cũ có âm bị xoá.
    static final String CH_ALERT = "uc2_alert_im", CH_INFO = "uc2_info_im", CH_SVC = "uc2_service";
    private static final String REVANCED = "app.revanced.android.youtube";
    private volatile boolean run;

    static SharedPreferences p(Context c) { return c.getSharedPreferences("uc2_ntfy", Context.MODE_PRIVATE); }

    static void start(Context c) {
        if (Store.topic(c).isEmpty() && !Store.hasToken(c)) return;
        try { c.startForegroundService(new Intent(c, NotifyService.class)); } catch (Exception e) { android.util.Log.w("UC2NTF", "start " + e); }
    }

    static void channels(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        nm.deleteNotificationChannel("uc2_alert"); nm.deleteNotificationChannel("uc2_info");
        NotificationChannel al = new NotificationChannel(CH_ALERT, "LifeAOS: nhắc gấp", NotificationManager.IMPORTANCE_HIGH);
        al.setSound(null, null); nm.createNotificationChannel(al);
        NotificationChannel in = new NotificationChannel(CH_INFO, "LifeAOS: nhắc thường", NotificationManager.IMPORTANCE_DEFAULT);
        in.setSound(null, null); nm.createNotificationChannel(in);
        NotificationChannel s = new NotificationChannel(CH_SVC, "LifeAOS: đang nghe thông báo", NotificationManager.IMPORTANCE_MIN);
        s.setShowBadge(false); nm.createNotificationChannel(s);
        Guard.channels(c);
    }

    @Override public int onStartCommand(Intent i, int flags, int id) {
        channels(this);
        Notification n = new Notification.Builder(this, CH_SVC).setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle("LifeAOS đang chạy nền").setOngoing(true)
                .setContentIntent(PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE)).build();
        if (Build.VERSION.SDK_INT >= 34) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        else startForeground(1, n);
        if (Store.topic(this).isEmpty() && !Store.hasToken(this)) { stopSelf(); return START_NOT_STICKY; }
        // Guard (gọi dậy, đúng giờ, vị trí) cần mã thiết bị; nghe ntfy cần kênh — mỗi thứ chạy khi đủ điều kiện của nó.
        if (Store.hasToken(this)) Guard.start(this);
        if (!run && !Store.topic(this).isEmpty()) { run = true; new Thread(this::loop, "uc2-ntfy").start(); }
        return START_STICKY;
    }

    @Override public void onDestroy() { run = false; Guard.stop(); Ring.stop(); super.onDestroy(); }
    @Override public IBinder onBind(Intent i) { return null; }

    private void loop() {
        long wait = 5000;
        while (run) {
            String t = Store.topic(this);
            if (t.isEmpty()) { run = false; if (!Store.hasToken(this)) stopSelf(); return; }
            String since = p(this).getString("last", "");
            HttpURLConnection h = null;
            try {
                h = (HttpURLConnection) new URL("https://ntfy.sh/" + t + "/json?since=" + (since.isEmpty() ? "2m" : since)).openConnection();
                h.setConnectTimeout(20000); h.setReadTimeout(120000);   // ntfy gửi keepalive ~45 s
                BufferedReader r = new BufferedReader(new InputStreamReader(h.getInputStream(), "UTF-8"));
                wait = 5000; String line;
                while (run && (line = r.readLine()) != null) {
                    JSONObject m = new JSONObject(line);
                    if (!"message".equals(m.optString("event"))) continue;
                    String mid = m.optString("id");
                    if (mid.equals(p(this).getString("last", ""))) continue;
                    p(this).edit().putString("last", mid).apply();
                    show(this, m);
                }
            } catch (Exception e) {
                android.util.Log.w("UC2NTF", "loop " + e.getClass().getSimpleName());
            } finally { if (h != null) h.disconnect(); }
            try { Thread.sleep(wait); } catch (InterruptedException e) { return; }
            wait = Math.min(wait * 2, 60000);
        }
    }

    /** Link YouTube mở bằng ReVanced (web YouTube trên điện thoại bị chặn DNS), còn lại để Android chọn app. */
    static Intent view(Context c, String url) {
        Uri u = Uri.parse(url); String h = u.getHost() == null ? "" : u.getHost();
        Intent i = new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        if (h.equals("youtu.be") || h.equals("youtube.com") || h.endsWith(".youtube.com")) {
            try { c.getPackageManager().getPackageInfo(REVANCED, 0); i.setPackage(REVANCED); } catch (Exception e) { /* chưa cài */ }
        }
        return i;
    }

    static void show(Context c, JSONObject m) {
        int nid = (m.optString("id").hashCode() & 0x7fffffff) | 1;
        int pr = m.optInt("priority", 3);
        String click = m.optString("click", "");
        Intent open = click.startsWith("http") ? view(c, click) : new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        String title = m.optString("title", ""), text = m.optString("message", "");
        Notification.Builder b = new Notification.Builder(c, pr >= 4 ? CH_ALERT : CH_INFO).setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle(title.isEmpty() ? "LifeAOS" : title).setContentText(text)
                .setStyle(new Notification.BigTextStyle().bigText(text)).setAutoCancel(true).setWhen(m.optLong("time", 0) * 1000).setShowWhen(true)
                .setContentIntent(PendingIntent.getActivity(c, nid, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        JSONArray acts = m.optJSONArray("actions");
        for (int k = 0; acts != null && k < Math.min(3, acts.length()); k++) {
            JSONObject a = acts.optJSONObject(k); if (a == null) continue;
            String kind = a.optString("action"), label = a.optString("label"), url = a.optString("url");
            PendingIntent pi;
            if ("view".equals(kind)) pi = PendingIntent.getActivity(c, nid + k + 1, view(c, url), PendingIntent.FLAG_IMMUTABLE);
            else if ("http".equals(kind)) pi = PendingIntent.getBroadcast(c, nid + k + 1, new Intent(c, Act.class)
                    .putExtra("url", url).putExtra("method", a.optString("method", "POST")).putExtra("body", a.optString("body", ""))
                    .putExtra("nid", nid).putExtra("clear", a.optBoolean("clear", false)), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
            else continue;
            b.addAction(new Notification.Action.Builder(null, label, pi).build());
        }
        c.getSystemService(NotificationManager.class).notify(nid, b.build());
    }

    /** Nút "http" kiểu ntfy: chỉ gửi về ntfy.sh (kênh lệnh), máy chủ vẫn đòi xác nhận phía laptop. */
    public static class Act extends BroadcastReceiver {
        @Override public void onReceive(Context c, Intent i) {
            PendingResult pr = goAsync();
            new Thread(() -> {
                HttpURLConnection h = null;
                try {
                    String u = i.getStringExtra("url");
                    if (u == null || !u.startsWith("https://ntfy.sh/")) return;
                    h = (HttpURLConnection) new URL(u).openConnection();
                    h.setRequestMethod(i.getStringExtra("method")); h.setDoOutput(true); h.setConnectTimeout(15000); h.setReadTimeout(15000);
                    try (OutputStream o = h.getOutputStream()) { o.write(String.valueOf(i.getStringExtra("body")).getBytes("UTF-8")); }
                    android.util.Log.w("UC2NTF", "act " + h.getResponseCode());
                    if (i.getBooleanExtra("clear", false)) c.getSystemService(NotificationManager.class).cancel(i.getIntExtra("nid", 0));
                } catch (Exception e) { android.util.Log.w("UC2NTF", "act " + e.getClass().getSimpleName()); }
                finally { if (h != null) h.disconnect(); pr.finish(); }
            }).start();
        }
    }

    public static class Boot extends BroadcastReceiver {
        @Override public void onReceive(Context c, Intent i) {
            for (int k = 1; k <= 4; k++) Store.putL(c, "al" + k, 0);   // khởi động lại máy xoá hết báo thức đã đặt
            start(c); UcWidget.update(c);
        }
    }
}
