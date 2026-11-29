package vn.uc.app.uc2;

import android.Manifest;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Looper;
import android.os.PowerManager;

import org.json.JSONObject;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

final class Guard {
    static final String CH_WAKE = "uc2_wake", CH_TIME = "uc2_punctual";
    static final int NID_WAKE = 41, NID_TIME = 42;
    static final String WAKE = "/api/phone/wake", PUNCTUAL = "/api/phone/punctual";
    private static final Object LOCK = new Object();
    private static volatile boolean run;
    private static Thread th;

    private static boolean screenRx;

    static synchronized void start(Context c) {
        if (th != null && th.isAlive()) { kick(); return; }
        Context a = c.getApplicationContext();
        run = true;
        if (!screenRx) {
            android.content.IntentFilter f = new android.content.IntentFilter(Intent.ACTION_USER_PRESENT);
            f.addAction(Intent.ACTION_SCREEN_ON);
            BroadcastReceiver r = new BroadcastReceiver() { @Override public void onReceive(Context x, Intent i) { kick(); } };
            if (Build.VERSION.SDK_INT >= 33) a.registerReceiver(r, f, Context.RECEIVER_NOT_EXPORTED); else a.registerReceiver(r, f);
            screenRx = true;
        }
        th = new Thread(() -> loop(a), "uc2-guard");
        th.start();
    }

    static void stop() { run = false; kick(); }
    static void kick() { synchronized (LOCK) { LOCK.notifyAll(); } }

    static void channels(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        NotificationChannel w = new NotificationChannel(CH_WAKE, "LifeAOS: gọi dậy", NotificationManager.IMPORTANCE_HIGH);
        w.setSound(null, null); w.enableVibration(false); w.setBypassDnd(true);
        nm.createNotificationChannel(w);
        NotificationChannel t = new NotificationChannel(CH_TIME, "LifeAOS: đúng giờ", NotificationManager.IMPORTANCE_HIGH);
        t.setSound(null, null);
        nm.createNotificationChannel(t);
    }

    private static void loop(Context c) {
        PowerManager.WakeLock wl = c.getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "uc2:guard");
        while (run) {
            long sleep = 300_000;
            wl.acquire(90_000);
            try { sleep = tick(c); } catch (Exception e) { android.util.Log.w("UC2G", "tick " + e); }
            finally { if (wl.isHeld()) wl.release(); }
            synchronized (LOCK) { try { if (run) LOCK.wait(sleep); } catch (InterruptedException e) { return; } }
        }
    }

    static long iso(JSONObject o, String k) {
        String s = o == null ? "" : o.optString(k, "");
        if (s.isEmpty()) return 0;
        try { return OffsetDateTime.parse(s).toInstant().toEpochMilli(); } catch (Exception e) { return 0; }
    }

    static JSONObject parse(String s) { try { return new JSONObject(s); } catch (Exception e) { return null; } }

    static boolean ok(JSONObject r) { return r != null && r.optInt("code") == 200 && r.optJSONObject("body") != null; }

    static long tick(Context c) {
        if (!Store.hasToken(c)) { Ring.stop(); return 300_000; }
        long now = System.currentTimeMillis();
        Outbox.flush(c);
        try { Phone.adbWifi(c); Phone.steps(c, now); } catch (Exception e) { android.util.Log.w("UC2P", "phone " + e); }
        FocusOff.tick(c);
        String pend = Store.pref(c, "jump_pending");
        if (!pend.isEmpty()) {
            JSONObject r = parse(Store.post(c, WAKE + "/jump", pend));
            if (r != null && r.optInt("code") != 0) Store.put(c, "jump_pending", "");
        }

        JSONObject wr = parse(Store.get(c, WAKE));
        boolean online = ok(wr);
        if (online) Store.get(c, ALARMS);
        Local.seed(c);
        if (online && (now - Store.prefL(c, "sync_at") > 5 * 60_000L || "1".equals(Db.of(c).meta("can_gui")))) { Local.sync(c, now); Store.putL(c, "sync_at", now); }
        JSONObject ws = online ? wr.optJSONObject("body") : parse(Store.cached(c, WAKE));
        JSONObject win = ws == null ? null : ws.optJSONObject("window");
        long minW = iso(win, "min_wake"), maxW = iso(win, "max_wake");
        boolean done = ws != null && ws.optJSONObject("proof") != null && ws.optJSONObject("proof").optBoolean("done");
        String minS = win == null ? "" : win.optString("min_wake", "");
        try {
            WakeRule.Win lw = Local.window(Db.of(c), Local.targetDay(now));
            long lmin = WakeRule.ms(lw.minWake), lmax = WakeRule.ms(lw.maxWake);
            boolean same = win != null && win.optString("max_wake", "").startsWith(lw.maxWake.substring(0, 10));
            if (!online || !same || lmax < maxW) {
                online = false;
                if (!same) { minW = lmin; minS = lw.minWake; maxW = lmax; } else maxW = Math.min(maxW, lmax);
                Store.put(c, "wake_local", lw.maxWake + "|" + (lw.baoThuc == null ? "" : lw.baoThuc));
            }
        } catch (Exception e) { android.util.Log.w("UC2G", "local " + e); }
        done = done || (!minS.isEmpty() && minS.equals(Store.pref(c, "wake_done")));
        alarm(c, maxW, 2, true);
        int scr = Sched.wake(online, ws == null ? "" : ws.optString("phase"), now, minW, maxW, done);
        String key = Sched.ringKey(online, ws == null ? null : ws.optString("chuong", null), ws == null ? null : ws.optString("chuong_id", null), now, minW, maxW, done);
        if (Sched.ringOn(key, Ring.on())) { Store.put(c, "ring_done", key); boolean m = bedMuted(c, ws); Ring.once(c, m ? android.net.Uri.EMPTY : toneToday(c), !m && rungToday(ws)); }
        if (done || scr == Sched.NONE) Ring.stop();
        if (scr == Sched.LOUD) full(c, "wake");
        else {
            if (scr == Sched.SILENT && c.getSystemService(PowerManager.class).isInteractive()) full(c, "wake");
            else if (scr == Sched.SILENT) quiet(c);
            else cancel(c, NID_WAKE);
        }

        JSONObject pr = parse(Store.get(c, PUNCTUAL));
        boolean pOnline = ok(pr);
        int pScr = Sched.P_NONE;
        boolean need = false;
        if (pOnline) {
            JSONObject st = pr.optJSONObject("body");
            boolean locked = st.optBoolean("locked");
            JSONObject moved = st.optJSONObject("moved");
            org.json.JSONArray arr = plans(st);
            for (int k = 0; arr != null && k < arr.length(); k++) {
                JSONObject e = arr.optJSONObject(k);
                if (e == null) continue;
                long khoa = iso(e, "khoa_luc"), nhac = iso(e, "nhac_luc"), start = iso(e, "start");
                boolean mv = moved != null && moved.has(e.optString("id") + "|" + e.optString("start"));
                int s = Sched.punctual(true, locked, now, khoa, nhac, start, mv);
                if (s > pScr) { pScr = s; Store.put(c, "p_lead", e.toString()); }
                need |= Sched.locNeed(now, khoa, start, locked);
                if (khoa > now && khoa - now < 12 * 3600_000L) { alarm(c, khoa, 4, false); alarm(c, nhac, 3, false); }
            }
            Store.putL(c, "p_state", pScr);
        }
        if (pScr != Sched.P_NONE && now - Store.prefL(c, "p_dismiss") > 90_000) full(c, "punctual");
        else if (pScr == Sched.P_NONE) cancel(c, NID_TIME);

        int every = pScr != Sched.P_NONE ? 30 : 60;
        if (Sched.dueLocation(need, now, Store.prefL(c, "loc_at"), every) && canLocate(c)) {
            sendLocation(c, fix(c));
            Store.putL(c, "loc_at", now);
        }
        return Sched.sleepMs(scr != Sched.NONE || pScr != Sched.P_NONE, need, every);
    }

    static final String ALARMS = "/api/phone/wake/alarms";

    static boolean bedMuted(Context c, JSONObject ws) {
        JSONObject b = ws == null ? null : ws.optJSONObject("bao_thuc_hom_nay");
        if (b == null && ws != null && ws.optJSONObject("window") != null) b = ws.optJSONObject("window").optJSONObject("bao_thuc");
        if (b == null || !"gio_ngu".equals(b.optString("nguon"))) return false;
        if (b.has("bao_thuc_bat")) return !b.optBoolean("bao_thuc_bat", true);
        JSONObject a = parse(Store.cached(c, ALARMS));
        JSONObject g = a == null ? null : a.optJSONObject("gio_ngu");
        return g != null && !g.optBoolean("bao_thuc_bat", true);
    }

    static boolean rungToday(JSONObject ws) {
        JSONObject b = ws == null ? null : ws.optJSONObject("bao_thuc_hom_nay");
        if (b == null && ws != null && ws.optJSONObject("window") != null) b = ws.optJSONObject("window").optJSONObject("bao_thuc");
        return b == null || b.optBoolean("rung", true);
    }

    static android.net.Uri toneToday(Context c) {
        try {
            WakeRule.Tone t = WakeRule.toneOf(Local.window(Db.of(c), Local.targetDay(System.currentTimeMillis())));
            if (t != null) {
                if (t.tat) return android.net.Uri.EMPTY;
                String u = Store.pref(c, "am:" + t.id);
                if (!u.isEmpty()) return android.net.Uri.parse(u);
                return findTone(c, t.ten);
            }
        } catch (Exception e) { android.util.Log.w("UC2G", "am db " + e); }
        try {
            JSONObject w = parse(Store.cached(c, WAKE));
            JSONObject bt = w == null ? null : w.optJSONObject("bao_thuc_hom_nay");
            JSONObject wb = w != null && w.optJSONObject("window") != null ? w.optJSONObject("window").optJSONObject("bao_thuc") : null;
            if (bt == null) bt = wb;
            String sid = bt == null ? "" : "gio_ngu".equals(bt.optString("nguon")) ? "gio_ngu" : bt.optString("id", "");
            if (!sid.isEmpty()) {
                JSONObject am = bt == null ? null : bt.optJSONObject("am");
                if (am != null && (!am.optBoolean("bat", true) || "tat".equals(am.optString("nguon")))) return android.net.Uri.EMPTY;
                String u = Store.pref(c, "am:" + sid);
                if (!u.isEmpty()) return android.net.Uri.parse(u);
                return findTone(c, "Homecoming");
            }
            JSONObject a = parse(Store.cached(c, ALARMS));
            org.json.JSONArray arr = a == null ? null : a.optJSONArray("bao_thuc");
            if (arr == null) return null;
            java.util.Calendar now = java.util.Calendar.getInstance(java.util.TimeZone.getTimeZone("Asia/Ho_Chi_Minh"));
            String date = String.format(java.util.Locale.US, "%04d-%02d-%02d", now.get(java.util.Calendar.YEAR), now.get(java.util.Calendar.MONTH) + 1, now.get(java.util.Calendar.DAY_OF_MONTH));
            int dow = (now.get(java.util.Calendar.DAY_OF_WEEK) + 5) % 7 + 1;
            java.util.List<AlarmRule.Item> items = new java.util.ArrayList<>();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i); if (o == null) continue;
                JSONObject lap = o.optJSONObject("lap"); org.json.JSONArray th = lap == null ? null : lap.optJSONArray("thu");
                int[] t = new int[th == null ? 0 : th.length()]; for (int k = 0; k < t.length; k++) t[k] = th.optInt(k);
                items.add(new AlarmRule.Item(o.optString("id"), o.optString("gio"), o.optBoolean("bat", true), lap == null ? "" : lap.optString("kieu"), t, lap == null ? null : lap.optString("ngay", null)));
            }
            AlarmRule.Item p = AlarmRule.pick(items, date, dow, henSomToday(c, date));
            if (p == null) return null;
            JSONObject am = null;
            for (int i = 0; i < arr.length(); i++) if (p.id.equals(arr.optJSONObject(i).optString("id"))) am = arr.optJSONObject(i).optJSONObject("am");
            if (am != null && (!am.optBoolean("bat", true) || "tat".equals(am.optString("nguon")))) return android.net.Uri.EMPTY;
            String u = Store.pref(c, "am:" + p.id);
            if (!u.isEmpty()) return android.net.Uri.parse(u);
            return findTone(c, am == null ? "Homecoming" : am.optString("ten", "Homecoming"));
        } catch (Exception e) { android.util.Log.w("UC2G", "am " + e); return null; }
    }

    static boolean henSomToday(Context c, String date) {
        JSONObject cl = parse(Store.cached(c, "/api/phone/classes"));
        org.json.JSONArray b = cl == null ? null : cl.optJSONArray("buoi");
        for (int i = 0; b != null && i < b.length(); i++) {
            JSONObject o = b.optJSONObject(i); if (o == null || (o.has("tuan_xac_minh") && !o.optBoolean("tuan_xac_minh", true))) continue;
            String s = o.optString("bat_dau");
            if (s.startsWith(date) && s.length() >= 16 && s.substring(11, 16).compareTo("07:00") < 0) return true;
        }
        return false;
    }

    static android.net.Uri findTone(Context c, String name) {
        try {
            android.media.RingtoneManager rm = new android.media.RingtoneManager(c);
            rm.setType(android.media.RingtoneManager.TYPE_ALARM);
            android.database.Cursor cur = rm.getCursor();
            while (cur != null && cur.moveToNext())
                if (name.trim().replaceAll("\\s+", " ").equalsIgnoreCase(String.valueOf(cur.getString(android.media.RingtoneManager.TITLE_COLUMN_INDEX)).trim().replaceAll("\\s+", " "))) return rm.getRingtoneUri(cur.getPosition());
        } catch (Exception e) { android.util.Log.w("UC2G", "tim am " + e); }
        return null;
    }

    static org.json.JSONArray plans(JSONObject st) {
        org.json.JSONArray a = st.optJSONArray("plans");
        if (a != null) return a;
        JSONObject m = st.optJSONObject("plans");
        if (m == null) return null;
        a = new org.json.JSONArray();
        for (java.util.Iterator<String> it = m.keys(); it.hasNext(); ) a.put(m.opt(it.next()));
        return a;
    }

    static void sendLocation(Context c, Location x) {
        try {
            org.json.JSONArray q = new org.json.JSONArray(Store.pref(c, "loc_queue").isEmpty() ? "[]" : Store.pref(c, "loc_queue"));
            if (x != null) {
                JSONObject pt = new JSONObject().put("lat", x.getLatitude()).put("lng", x.getLongitude())
                        .put("acc", x.hasAccuracy() && x.getAccuracy() > 0 ? x.getAccuracy() : 999)
                        .put("at", x.getTime()).put("src", x.getProvider());
                if (x.hasSpeed()) pt.put("speed", x.getSpeed());
                q.put(pt);
            }
            if (q.length() == 0) return;
            while (q.length() > 100) q.remove(0);
            String body = q.length() == 1 ? q.getJSONObject(0).toString() : new JSONObject().put("points", q).toString();
            JSONObject r = parse(Store.post(c, "/api/phone/location", body));
            int code = r == null ? 0 : r.optInt("code");
            Store.put(c, "loc_queue", code == 0 || code >= 500 ? q.toString() : "");
        } catch (Exception e) { android.util.Log.w("UC2G", "loc " + e); }
    }

    static void quiet(Context c) {
        channels(c);
        PendingIntent pi = fullPi(c, "wake");
        c.getSystemService(NotificationManager.class).notify(NID_WAKE, new Notification.Builder(c, CH_WAKE).setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle("Đã tới giờ được dậy").setContentText("Làm nhiệm vụ + nhảy 1 phút để mở khoá đêm.")
                .setCategory(Notification.CATEGORY_ALARM).setContentIntent(pi).setOngoing(true).build());
    }

    static boolean canLocate(Context c) {
        return c.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                || c.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    @SuppressWarnings({"MissingPermission", "deprecation"})
    static Location fix(Context c) {
        LocationManager lm = c.getSystemService(LocationManager.class);
        String prov = lm.isProviderEnabled(LocationManager.GPS_PROVIDER) ? LocationManager.GPS_PROVIDER
                : lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER) ? LocationManager.NETWORK_PROVIDER : null;
        if (prov == null) return null;
        AtomicReference<Location> got = new AtomicReference<>();
        CountDownLatch done = new CountDownLatch(1);
        try {
            if (Build.VERSION.SDK_INT >= 30) {
                lm.getCurrentLocation(prov, null, c.getMainExecutor(), x -> { got.set(x); done.countDown(); });
            } else {
                lm.requestSingleUpdate(prov, new LocationListener() {
                    @Override public void onLocationChanged(Location x) { got.set(x); done.countDown(); }
                    @Override public void onStatusChanged(String s, int i, android.os.Bundle b) { }
                    @Override public void onProviderEnabled(String s) { }
                    @Override public void onProviderDisabled(String s) { done.countDown(); }
                }, Looper.getMainLooper());
            }
            done.await(30, TimeUnit.SECONDS);
        } catch (Exception e) { android.util.Log.w("UC2G", "fix " + e); }
        return got.get();
    }

    static void alarm(Context c, long at, int req, boolean clock) {
        if (at <= System.currentTimeMillis() || Store.prefL(c, "al" + req) == at) return;
        AlarmManager am = c.getSystemService(AlarmManager.class);
        PendingIntent pi = PendingIntent.getBroadcast(c, req, new Intent(c, Rx.class),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        try {
            if (Build.VERSION.SDK_INT >= 31 && !am.canScheduleExactAlarms()) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
            else if (clock) am.setAlarmClock(new AlarmManager.AlarmClockInfo(at, fullPi(c, "wake")), pi);
            else am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
            Store.putL(c, "al" + req, at);
        } catch (SecurityException e) { android.util.Log.w("UC2G", "alarm " + e); }
    }

    static PendingIntent fullPi(Context c, String mode) {
        Intent i = new Intent(c, FullActivity.class).putExtra("mode", mode).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(c, mode.hashCode(), i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    static void full(Context c, String mode) {
        boolean wake = mode.equals("wake");
        int nid = wake ? NID_WAKE : NID_TIME;
        if (FullActivity.showing(mode)) return;
        channels(c);
        PendingIntent pi = fullPi(c, mode);
        Notification n = new Notification.Builder(c, wake ? CH_WAKE : CH_TIME).setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle(wake ? "Dậy thôi" : "Đi ngay")
                .setContentText(wake ? "Làm nhiệm vụ + nhảy 1 phút để tắt." : "Tới giờ rời đi cho kịp hẹn.")
                .setCategory(wake ? Notification.CATEGORY_ALARM : Notification.CATEGORY_REMINDER)
                .setFullScreenIntent(pi, true).setContentIntent(pi).setOngoing(true).build();
        c.getSystemService(NotificationManager.class).notify(nid, n);
        try { c.startActivity(new Intent(c, FullActivity.class).putExtra("mode", mode).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); }
        catch (Exception e) {  }
    }

    static void cancel(Context c, int nid) { c.getSystemService(NotificationManager.class).cancel(nid); }

    public static class Rx extends BroadcastReceiver {
        @Override public void onReceive(Context c, Intent i) {
            NotifyService.start(c);
            start(c);
            kick();
        }
    }
}
