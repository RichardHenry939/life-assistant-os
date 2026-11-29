package vn.uc.app.uc2;

import android.content.Context;
import android.content.pm.PackageManager;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.Handler;
import android.os.HandlerThread;
import android.provider.Settings;

import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

final class Phone {
    static final String WIFI_ADB = "adb_wifi_enabled";

    static void adbWifi(Context c) {
        if (c.checkSelfPermission("android.permission.WRITE_SECURE_SETTINGS") != PackageManager.PERMISSION_GRANTED) return;
        String ssid = ssid(c);
        if (ssid.isEmpty()) return;
        Set<String> home = new HashSet<>();
        for (String s : Store.pref(c, "adbwifi_home").split("\n")) if (!s.isEmpty()) home.add(s);
        int on = Settings.Global.getInt(c.getContentResolver(), WIFI_ADB, 0);
        if (on == 1 && home.add(ssid)) Store.put(c, "adbwifi_home", String.join("\n", home));
        if (StepRule.adbWifiTurnOn(on, ssid, home))
            try { Settings.Global.putInt(c.getContentResolver(), WIFI_ADB, 1); android.util.Log.i("UC2P", "bat lai go loi khong day"); }
            catch (Exception e) { android.util.Log.w("UC2P", "adb wifi " + e); }
    }

    @SuppressWarnings("deprecation")
    static String ssid(Context c) {
        try {
            android.net.wifi.WifiManager w = c.getApplicationContext().getSystemService(android.net.wifi.WifiManager.class);
            String s = w == null || w.getConnectionInfo() == null ? "" : w.getConnectionInfo().getSSID();
            return s == null || s.contains("unknown ssid") ? "" : s;
        } catch (Exception e) { return ""; }
    }

    static void steps(Context c, long now) {
        if (c.checkSelfPermission("android.permission.ACTIVITY_RECOGNITION") != PackageManager.PERMISSION_GRANTED) return;
        long raw = readCounter(c);
        if (raw < 0) return;
        String day = java.time.Instant.ofEpochMilli(now).atZone(java.time.ZoneId.of("Asia/Ho_Chi_Minh")).toLocalDate().toString();
        String lastDay = Store.pref(c, "buoc_ngay");
        long acc = StepRule.add(day, raw, lastDay, lastDay.isEmpty() ? -1 : Store.prefL(c, "buoc_raw"), Store.prefL(c, "buoc_tong"));
        Store.put(c, "buoc_ngay", day); Store.putL(c, "buoc_raw", raw); Store.putL(c, "buoc_tong", acc);
        long runs = -1;
        try { runs = runs(c, now, raw, day); } catch (Exception e) { android.util.Log.w("UC2P", "luot iCTSV " + e); }
        if (now - Store.prefL(c, "buoc_gui") < 15 * 60_000L) return;
        Store.putL(c, "buoc_gui", now);
        try { Local.buoc(c, day, RunRule.raise(acc, runs), now); } catch (Exception e) { android.util.Log.w("UC2P", "buoc " + e); }
    }

    @SuppressWarnings("deprecation")
    static boolean usageOk(Context c) {
        try {
            android.app.AppOpsManager ao = c.getSystemService(android.app.AppOpsManager.class);
            int uid = android.os.Process.myUid();
            int mode = android.os.Build.VERSION.SDK_INT >= 29
                    ? ao.unsafeCheckOpNoThrow(android.app.AppOpsManager.OPSTR_GET_USAGE_STATS, uid, c.getPackageName())
                    : ao.checkOpNoThrow(android.app.AppOpsManager.OPSTR_GET_USAGE_STATS, uid, c.getPackageName());
            return RunRule.usageAllowed(mode, c.checkSelfPermission("android.permission.PACKAGE_USAGE_STATS") == PackageManager.PERMISSION_GRANTED);
        } catch (Exception e) { return false; }
    }

    static long runs(Context c, long now, long raw, String day) {
        if (!usageOk(c)) return -1;
        android.app.usage.UsageStatsManager u = c.getSystemService(android.app.usage.UsageStatsManager.class);
        if (u == null) return -1;
        long start = Store.prefL(c, "chay_bd"), c0 = start > 0 ? Store.prefL(c, "chay_c0") : -1;
        List<long[]> log = RunRule.decode(Store.pref(c, "chay_log"));
        android.app.usage.UsageEvents ev = u.queryEvents(RunRule.queryFrom(Store.prefL(c, "chay_q"), now), now);
        android.app.usage.UsageEvents.Event e = new android.app.usage.UsageEvents.Event();
        while (ev != null && ev.hasNextEvent()) {
            ev.getNextEvent(e);
            long[] st = RunRule.onEvent(start, c0, e.getEventType(), e.getPackageName(), e.getTimeStamp(), raw, log);
            if (st[0] != start) android.util.Log.i("UC2P", (st[0] > 0 ? "bat dau" : "ket thuc") + " luot iCTSV " + e.getTimeStamp());
            start = st[0]; c0 = st[1];
        }
        log = RunRule.prune(log, now);
        Store.putL(c, "chay_q", now); Store.putL(c, "chay_bd", start); Store.putL(c, "chay_c0", c0);
        Store.put(c, "chay_log", RunRule.encode(log));
        return RunRule.daySum(log, day, start, c0, raw);
    }

    private static long readCounter(Context c) {
        SensorManager sm = c.getSystemService(SensorManager.class);
        Sensor s = sm == null ? null : sm.getDefaultSensor(Sensor.TYPE_STEP_COUNTER);
        if (s == null) return -1;
        long[] v = {-1};
        CountDownLatch done = new CountDownLatch(1);
        HandlerThread t = new HandlerThread("uc2-buoc"); t.start();
        SensorEventListener l = new SensorEventListener() {
            public void onSensorChanged(SensorEvent e) { v[0] = (long) e.values[0]; done.countDown(); }
            public void onAccuracyChanged(Sensor x, int a) { }
        };
        sm.registerListener(l, s, SensorManager.SENSOR_DELAY_NORMAL, new Handler(t.getLooper()));
        try { done.await(3, TimeUnit.SECONDS); } catch (InterruptedException ignored) { }
        sm.unregisterListener(l); t.quitSafely();
        return v[0];
    }
}
