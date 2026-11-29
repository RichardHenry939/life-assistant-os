package vn.uc.app.uc2;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import org.json.JSONObject;

public class MainActivity extends Activity {
    private WebView view;
    static final String GET_RE = "/api/(health|lecture|data/(health|weather|scheduler|cloud-sync)|phone/(today|classes|focus|fitness|wake|punctual|lock|ngoai-khoa"
            + "|ngu-som|wake/alarms|settings|calendar|study-plan|wallet|suggest|study|certs|scholarships|admin|inbox|lecture/list|attend))(\\?[A-Za-z0-9_=&%.\\-]{0,200})?";
    static final String IMG_RE = "/api/phone/(anh/[a-z-]{1,20}|ngoai-khoa/anh/[0-9]{1,12})";
    static final String POST_RE = "/api/phone/(wallet/focus-offline|wake/alarms|settings|ngu-som|chat|ai/nhanh|lecture/(start|stop)|wallet/(giai-tri|focus|ngay-tap-trung)|camp-rest|inbox/upload|drl/cham-lai|summer|translate|nlm/add|suggest/run)";
    private android.webkit.ValueCallback<android.net.Uri[]> pick;
    private String tonePick;

    private class Dialogs extends android.webkit.WebChromeClient {
        private boolean box(String msg, android.webkit.JsResult r, boolean ask) {
            android.app.AlertDialog.Builder b = new android.app.AlertDialog.Builder(MainActivity.this).setTitle("LifeAOS").setMessage(msg)
                    .setPositiveButton("OK", (d, w) -> r.confirm()).setOnCancelListener(d -> r.cancel());
            if (ask) b.setNegativeButton("Huỷ", (d, w) -> r.cancel());
            b.show(); return true;
        }
        @Override public boolean onJsAlert(WebView w, String url, String msg, android.webkit.JsResult r) { return box(msg, r, false); }
        @Override public boolean onJsConfirm(WebView w, String url, String msg, android.webkit.JsResult r) { return box(msg, r, true); }
        @Override public boolean onShowFileChooser(WebView w, android.webkit.ValueCallback<android.net.Uri[]> cb, FileChooserParams p) {
            if (pick != null) pick.onReceiveValue(null);
            pick = cb;
            try { startActivityForResult(p.createIntent(), 11); } catch (Exception e) { pick = null; return false; }
            return true;
        }
    }

    @Override protected void onActivityResult(int req, int res, Intent data) {
        if (req == 11 && pick != null) { pick.onReceiveValue(android.webkit.WebChromeClient.FileChooserParams.parseResult(res, data)); pick = null; return; }
        if ((req == 13 || req == 14) && tonePick != null) {
            String id = tonePick; tonePick = null; android.net.Uri u = null;
            if (res == RESULT_OK && data != null) u = req == 13 ? data.getParcelableExtra(android.media.RingtoneManager.EXTRA_RINGTONE_PICKED_URI) : data.getData();
            String ten = "";
            if (u != null) {
                if (req == 14) try { getContentResolver().takePersistableUriPermission(u, Intent.FLAG_GRANT_READ_URI_PERMISSION); } catch (Exception e) { android.util.Log.w("UC2", "quyen am " + e); }
                try { android.media.Ringtone r = android.media.RingtoneManager.getRingtone(this, u); ten = r == null ? "" : r.getTitle(this); } catch (Exception e) { ten = ""; }
                if (ten.isEmpty()) ten = u.getLastPathSegment() == null ? "tệp âm" : u.getLastPathSegment();
                Store.put(this, "am:" + id, u.toString()); Store.put(this, "amten:" + id, ten);
            }
            try { String js = "window.onTone && onTone(" + JSONObject.quote(id) + "," + JSONObject.quote(new JSONObject().put("ok", u != null).put("ten", ten).put("nguon", req == 13 ? "may" : "tep").toString()) + ")"; view.evaluateJavascript(js, null); } catch (Exception ignored) { }
            return;
        }
        if (req == 12) { if (res == RESULT_OK && data != null && data.getData() != null) { android.net.Uri u = data.getData(); new Thread(() -> upload(u)).start(); } return; }
        super.onActivityResult(req, res, data);
    }

    private class Links extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest r) {
            if (!r.isForMainFrame() || "file".equals(r.getUrl().getScheme())) return false;
            openLink(r.getUrl().toString()); return true;
        }
    }

    private void openLink(String url) {
        if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) return;
        try { startActivity(NotifyService.view(this, url)); } catch (android.content.ActivityNotFoundException e) { android.util.Log.w("UC2", "no app"); }
    }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        requestWindowFeature(android.view.Window.FEATURE_NO_TITLE);
        if (android.os.Build.VERSION.SDK_INT >= 33 && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED)
            requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS}, 7);
        else askBattery();
        NotifyService.start(this);

        view = new WebView(this);
        WebSettings s = view.getSettings();
        s.setJavaScriptEnabled(true);
        s.setAllowFileAccess(false);
        s.setDomStorageEnabled(true);
        view.addJavascriptInterface(new Bridge(), "UC");
        view.setWebViewClient(new Links());
        view.setWebChromeClient(new Dialogs());
        String tab = tabExtra(getIntent());
        view.loadUrl("file:///android_asset/app.html" + (tab.isEmpty() ? "" : "#tab=" + tab));
        FrameLayout box = new FrameLayout(this);
        box.setBackgroundColor(getColor(R.color.paper));
        box.addView(view);
        box.setOnApplyWindowInsetsListener((v, ins) -> {
            android.graphics.Insets bars = ins.getInsets(android.view.WindowInsets.Type.systemBars());
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return ins;
        });
        setContentView(box);
    }

    @Override public void onRequestPermissionsResult(int code, String[] perms, int[] res) {
        if (code == 7) askBattery();
        view.evaluateJavascript("window.onPerms && onPerms()", null);
    }

    static String tabExtra(android.content.Intent i) {
        String t = i == null ? null : i.getStringExtra("tab");
        return t != null && t.matches("[a-z]{2,8}") ? t : "";
    }

    @Override protected void onNewIntent(android.content.Intent i) {
        super.onNewIntent(i);
        String t = tabExtra(i);
        if (!t.isEmpty() && view != null) view.evaluateJavascript("window.show && show('" + t + "')", null);
    }

    @Override protected void onResume() { super.onResume(); if (view != null) view.evaluateJavascript("window.onPerms && onPerms()", null); }

    static final int UP_MAX = 25 * 1024 * 1024, UP_CHUNK = 512 * 1024;

    private void upMsg(String json) {
        String js = "window.onUpload && onUpload(" + JSONObject.quote(json) + ")";
        runOnUiThread(() -> view.evaluateJavascript(js, null));
    }

    private void upload(android.net.Uri u) {
        String name = "tep"; long size = -1;
        try (android.database.Cursor c = getContentResolver().query(u, null, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                int n = c.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME), s = c.getColumnIndex(android.provider.OpenableColumns.SIZE);
                if (n >= 0) name = c.getString(n); if (s >= 0 && !c.isNull(s)) size = c.getLong(s);
            }
        } catch (Exception e) { android.util.Log.w("UC2", "ten tep " + e); }
        try {
            if (size <= 0 || size > UP_MAX) { upMsg(new JSONObject().put("xong", false).put("loi", "Tệp phải từ 1 byte tới 25 MB.").toString()); return; }
            int tong = (int) ((size + UP_CHUNK - 1) / UP_CHUNK);
            String id = Long.toString(System.currentTimeMillis(), 36) + Integer.toString(new java.util.Random().nextInt(1 << 30), 36);
            try (java.io.InputStream in = getContentResolver().openInputStream(u)) {
                byte[] buf = new byte[UP_CHUNK];
                for (int i = 0; i < tong; i++) {
                    int got = 0, n;
                    while (got < UP_CHUNK && (n = in.read(buf, got, UP_CHUNK - got)) > 0) got += n;
                    if (got <= 0) throw new java.io.IOException("het tep som");
                    String b64 = android.util.Base64.encodeToString(buf, 0, got, android.util.Base64.NO_WRAP);
                    String body = new JSONObject().put("id", id).put("thu_tu", i).put("tong", tong).put("ten", name).put("kich_thuoc", size).put("data", b64).toString();
                    JSONObject r = Guard.parse(Store.post(this, "/api/phone/inbox/upload", body));
                    int code = r == null ? 0 : r.optInt("code");
                    if (code != 200 && code != 202) {
                        upMsg(new JSONObject().put("xong", false).put("ten", name).put("code", code)
                                .put("loi", code == 0 ? "Không tới được laptop: gửi lại khi laptop bật." : code == 501 ? "Máy tính chưa hỗ trợ." : "Máy chủ từ chối (mã " + code + ").").toString());
                        return;
                    }
                    upMsg(new JSONObject().put("xong", code == 200).put("ten", name).put("da", i + 1).put("tong", tong).toString());
                }
            }
        } catch (Exception e) {
            try { upMsg(new JSONObject().put("xong", false).put("ten", name).put("loi", "Không đọc được tệp.").toString()); } catch (Exception ignored) { }
        }
    }

    private boolean has(String p) { return checkSelfPermission(p) == android.content.pm.PackageManager.PERMISSION_GRANTED; }

    private String perms() {
        try {
            android.app.NotificationManager nm = getSystemService(android.app.NotificationManager.class);
            android.app.AlarmManager am = getSystemService(android.app.AlarmManager.class);
            String M = android.Manifest.permission.ACCESS_FINE_LOCATION;
            return new JSONObject()
                    .put("notif", android.os.Build.VERSION.SDK_INT < 33 || has(android.Manifest.permission.POST_NOTIFICATIONS))
                    .put("camera", has(android.Manifest.permission.CAMERA))
                    .put("loc", has(M))
                    .put("loc_bg", android.os.Build.VERSION.SDK_INT < 29 || has(android.Manifest.permission.ACCESS_BACKGROUND_LOCATION))
                    .put("fsi", android.os.Build.VERSION.SDK_INT < 34 || nm.canUseFullScreenIntent())
                    .put("exact", android.os.Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms())
                    .put("battery", getSystemService(android.os.PowerManager.class).isIgnoringBatteryOptimizations(getPackageName()))
                    .put("activity", android.os.Build.VERSION.SDK_INT < 29 || has(android.Manifest.permission.ACTIVITY_RECOGNITION))
                    .put("usage", Phone.usageOk(this)).toString();
        } catch (Exception e) { return "{}"; }
    }

    private void settings(String action, boolean pkg) {
        try { startActivity(pkg ? new Intent(action, android.net.Uri.parse("package:" + getPackageName())) : new Intent(action)); }
        catch (Exception e) { startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, android.net.Uri.parse("package:" + getPackageName()))); }
    }

    private void ask(String k) {
        int v = android.os.Build.VERSION.SDK_INT;
        switch (k) {
            case "notif": if (v >= 33) requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS}, 8); break;
            case "camera": requestPermissions(new String[]{android.Manifest.permission.CAMERA}, 8); break;
            case "loc": requestPermissions(new String[]{android.Manifest.permission.ACCESS_FINE_LOCATION, android.Manifest.permission.ACCESS_COARSE_LOCATION}, 8); break;
            case "loc_bg": if (!has(android.Manifest.permission.ACCESS_FINE_LOCATION)) ask("loc");
                else if (v >= 29) requestPermissions(new String[]{android.Manifest.permission.ACCESS_BACKGROUND_LOCATION}, 8); break;
            case "fsi": if (v >= 34) settings(android.provider.Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, true); break;
            case "exact": if (v >= 31) settings(android.provider.Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, true); break;
            case "battery": settings(android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, true); break;
            case "activity": if (v >= 29) requestPermissions(new String[]{android.Manifest.permission.ACTIVITY_RECOGNITION}, 8); break;
            case "usage": settings(android.provider.Settings.ACTION_USAGE_ACCESS_SETTINGS, false); break;
            default: break;
        }
    }

    private void askBattery() {
        android.os.PowerManager pm = getSystemService(android.os.PowerManager.class);
        if ((Store.topic(this).isEmpty() && !Store.hasToken(this)) || pm.isIgnoringBatteryOptimizations(getPackageName())) return;
        try { startActivity(new Intent(android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, android.net.Uri.parse("package:" + getPackageName()))); }
        catch (Exception e) { android.util.Log.w("UC2", "battery " + e); }
    }

    @Override public void onBackPressed() { view.evaluateJavascript("window.back && back()", v -> { if (!"true".equals(v)) finish(); }); }

    final class Bridge {
        @JavascriptInterface public String config() {
            try {
                return new JSONObject().put("server", Store.server(MainActivity.this)).put("hasToken", Store.hasToken(MainActivity.this))
                        .put("topic", Store.topic(MainActivity.this)).put("cachedAt", Store.cachedAt(MainActivity.this)).toString();
            } catch (Exception e) { return "{}"; }
        }
        @JavascriptInterface public String save(String server, String token, String topic) {
            String err = Store.save(MainActivity.this, server, token, topic);
            if (err.isEmpty()) { NotifyService.start(MainActivity.this); UcWidget.update(MainActivity.this); }
            return err;
        }
        @JavascriptInterface public void clear() { Store.clear(MainActivity.this); Ring.stop(); stopService(new Intent(MainActivity.this, NotifyService.class)); }
        @JavascriptInterface public String perms() { return MainActivity.this.perms(); }
        @JavascriptInterface public void ask(String k) { runOnUiThread(() -> MainActivity.this.ask(String.valueOf(k))); }
        @JavascriptInterface public void openFull(String mode) {
            runOnUiThread(() -> startActivity(new Intent(MainActivity.this, FullActivity.class).putExtra("mode", "punctual".equals(mode) ? "punctual" : "wake")));
        }
        @JavascriptInterface public String cached(String path) { return Store.cached(MainActivity.this, path); }
        @JavascriptInterface public String version() {
            try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception e) { return ""; }
        }
        @JavascriptInterface public String pasteClip() {
            try {
                android.content.ClipboardManager cm = getSystemService(android.content.ClipboardManager.class);
                android.content.ClipData cd = cm == null ? null : cm.getPrimaryClip();
                CharSequence cs = cd == null || cd.getItemCount() == 0 ? null : cd.getItemAt(0).coerceToText(MainActivity.this);
                String t = cs == null ? "" : cs.toString();
                java.util.regex.Matcher ms = java.util.regex.Pattern.compile("http://100\\.[0-9]{1,3}\\.[0-9]{1,3}\\.[0-9]{1,3}:[0-9]{2,5}").matcher(t);
                String server = ms.find() ? ms.group() : "";
                java.util.regex.Matcher mt = java.util.regex.Pattern.compile("(?<![A-Za-z0-9_/.:-])[A-Za-z0-9_-]{32,128}(?![A-Za-z0-9_-])").matcher(t.replace(server, " "));
                String token = mt.find() ? mt.group() : "";
                if (server.isEmpty() && token.isEmpty())
                    return new JSONObject().put("ok", false).put("msg", t.isEmpty() ? "Clipboard trống (hoặc Android chặn đọc: mở app rồi bấm lại)." : "Clipboard không có địa chỉ máy chủ hay mã thiết bị.").toString();
                String err = Store.save(MainActivity.this, server, token, "");
                if (!err.isEmpty()) return new JSONObject().put("ok", false).put("msg", err).toString();
                NotifyService.start(MainActivity.this); UcWidget.update(MainActivity.this);
                String what = (!server.isEmpty() ? "địa chỉ " + server : "") + (!server.isEmpty() && !token.isEmpty() ? " và " : "") + (!token.isEmpty() ? "mã thiết bị" : "");
                return new JSONObject().put("ok", true).put("msg", "Đã lưu " + what + ".").toString();
            } catch (Exception e) { return "{\"ok\":false,\"msg\":\"Không đọc được clipboard.\"}"; }
        }
        @JavascriptInterface public void open(String url) { runOnUiThread(() -> openLink(url)); }

        @JavascriptInterface public void post(String path, String json) {
            if (path == null || !path.matches(POST_RE) || json == null) return;
            new Thread(() -> {
                String out;
                try {
                    long now = System.currentTimeMillis();
                    JSONObject lr = path.equals(Guard.ALARMS) ? Local.set(MainActivity.this, json, now) : null;
                    boolean ns = path.equals("/api/phone/ngu-som"), nsOn = ns && new JSONObject(json).optBoolean("bat", false);
                    if (nsOn) { Local.nguSomOn(MainActivity.this, now); lr = Local.res(200, new java.util.LinkedHashMap<>(java.util.Collections.singletonMap("ok", (Object) true))); }
                    if (path.equals("/api/phone/settings")) lr = Local.setCaiDat(MainActivity.this, json, now);
                    if (lr != null && lr.optInt("code") != 200) { deliver(path, lr.toString()); return; }
                    if (lr != null) {
                        Guard.kick();
                        JSONObject r = Guard.parse(Store.post(MainActivity.this, path, json));
                        if (r != null && r.optInt("code") != 0) { if (path.equals(Guard.ALARMS)) Local.alarmsSent(MainActivity.this); deliver(path, r.toString()); return; }
                        deliver(path, lr.put("msg", "Đã lưu trên điện thoại; tự đồng bộ với máy tính khi có đường.").toString());
                        return;
                    }
                    if (ns) {
                        JSONObject r = Guard.parse(Store.post(MainActivity.this, path, json));
                        deliver(path, r != null && r.optInt("code") != 0 ? r.toString() : new JSONObject().put("code", 0).put("queued", false).put("can_may_tinh", true)
                            .put("msg", "Tắt Ngủ sớm cần máy tính (máy tính kiểm luật nới khoá). Bật máy tính rồi thử lại.").toString());
                        return;
                    }
                    if (Queue.directOnly(path)) {
                        JSONObject r = Guard.parse(Store.post(MainActivity.this, path, json));
                        deliver(path, r != null && r.optInt("code") != 0 ? r.toString() : new JSONObject().put("code", 0).put("queued", false).put("can_may_tinh", true)
                            .put("msg", Queue.reason(path, json, 0)).toString());
                        return;
                    }
                    if (path.matches("/api/phone/(chat|ai/nhanh)")) {
                        JSONObject r = Guard.parse(Store.post(MainActivity.this, path, json));
                        deliver(path, r != null && r.optInt("code") != 0 ? r.toString() : new JSONObject().put("code", 0).put("queued", false).put("can_may_tinh", true)
                            .put("msg", "Cần máy tính: chatbot và phòng chat chỉ chạy trên máy tính. Bật máy tính (và Tailscale) rồi gửi lại.").toString());
                        return;
                    }
                    JSONObject r = Outbox.list(MainActivity.this).length() > 0 ? null : Guard.parse(Store.post(MainActivity.this, path, json));
                    if (r != null && r.optInt("code") != 0) out = r.toString();
                    else {
                        String why = Outbox.add(MainActivity.this, path, json);
                        out = new JSONObject().put("code", 0).put("queued", why.isEmpty()).put("msg", why.isEmpty() ? "Đang chờ gửi: laptop chưa tới được, sẽ tự gửi khi có đường." : why).toString();
                        if (why.isEmpty()) Guard.kick();
                    }
                } catch (Exception e) { out = "{\"code\":0,\"queued\":false,\"msg\":\"Lỗi app\"}"; }
                deliver(path, out);
            }).start();
        }
        private void deliver(String path, String out) {
            String js = "window.onPost && onPost(" + JSONObject.quote(path) + "," + JSONObject.quote(out) + ")";
            runOnUiThread(() -> view.evaluateJavascript(js, null));
        }
        @JavascriptInterface public String outbox() {
            try {
                org.json.JSONArray a = Outbox.list(MainActivity.this), v = new org.json.JSONArray();
                for (int i = 0; i < a.length(); i++) { JSONObject o = a.optJSONObject(i); if (o != null) v.put(new JSONObject().put("path", o.optString("path")).put("at", o.optLong("at")).put("can_may_tinh", Queue.needsComputer(o.optString("path")))); }
                return new JSONObject().put("cho", a.length()).put("viec", v).put("gan_nhat", Store.pref(MainActivity.this, "outbox_last")).toString();
            }
            catch (Exception e) { return "{}"; }
        }
        @JavascriptInterface public void image(String path) {
            if (path == null || !path.matches(IMG_RE)) return;
            new Thread(() -> {
                java.io.File dir = new java.io.File(getCacheDir(), "anh"); dir.mkdirs();
                java.io.File f = new java.io.File(dir, path.substring("/api/phone/".length()).replace('/', '_')), ft = new java.io.File(dir, f.getName() + ".type");
                Object[] r = Store.bytes(MainActivity.this, path, 3_000_000);
                String url = "";
                try {
                    if (r != null) {
                        try (java.io.FileOutputStream o = new java.io.FileOutputStream(f)) { o.write((byte[]) r[1]); }
                        try (java.io.FileOutputStream o = new java.io.FileOutputStream(ft)) { o.write(((String) r[0]).getBytes("UTF-8")); }
                    }
                    if (f.exists() && ft.exists()) {
                        byte[] b = java.nio.file.Files.readAllBytes(f.toPath());
                        String type = new String(java.nio.file.Files.readAllBytes(ft.toPath()), "UTF-8").split(";")[0].trim();
                        if (type.startsWith("image/")) url = "data:" + type + ";base64," + android.util.Base64.encodeToString(b, android.util.Base64.NO_WRAP);
                    }
                } catch (Exception e) { android.util.Log.w("UC2", "anh " + e); }
                String js = "window.onImage && onImage(" + JSONObject.quote(path) + "," + JSONObject.quote(url) + ")";
                runOnUiThread(() -> view.evaluateJavascript(js, null));
            }).start();
        }
        @JavascriptInterface public String prefGet(String k) { return k == null || !k.matches("[a-z_]{1,32}") ? "" : Store.pref(MainActivity.this, "ui:" + k); }
        @JavascriptInterface public void prefSet(String k, String v) { if (k != null && k.matches("[a-z_]{1,32}") && v != null && v.length() <= 4000) Store.put(MainActivity.this, "ui:" + k, v); }
        @JavascriptInterface public void pickTone(String id, boolean file) {
            if (id == null || !id.matches("[A-Za-z0-9_-]{1,40}")) return;
            runOnUiThread(() -> {
                tonePick = id;
                Intent i = file ? new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("audio/*")
                        : new Intent(android.media.RingtoneManager.ACTION_RINGTONE_PICKER).putExtra(android.media.RingtoneManager.EXTRA_RINGTONE_TYPE, android.media.RingtoneManager.TYPE_ALARM)
                            .putExtra(android.media.RingtoneManager.EXTRA_RINGTONE_SHOW_SILENT, false);
                try { startActivityForResult(i, file ? 14 : 13); } catch (Exception e) { tonePick = null; android.util.Log.w("UC2", "chon am " + e); }
            });
        }
        @JavascriptInterface public String toneName(String id) { return id == null ? "" : Store.pref(MainActivity.this, "amten:" + id); }
        @JavascriptInterface public String initTones(String idsCsv, String name) {
            try {
                android.net.Uri u = name == null ? null : Guard.findTone(MainActivity.this, name);
                if (u != null && idsCsv != null) for (String id : idsCsv.split(","))
                    if (id.matches("[A-Za-z0-9_-]{1,40}") && Store.pref(MainActivity.this, "am:" + id).isEmpty()) { Store.put(MainActivity.this, "am:" + id, u.toString()); Store.put(MainActivity.this, "amten:" + id, name); }
                return new JSONObject().put("found", u != null).put("ten", name).toString();
            } catch (Exception e) { return "{\"found\":false}"; }
        }
        @JavascriptInterface public boolean hasTone(String name) { return name != null && Guard.findTone(MainActivity.this, name) != null; }
        @JavascriptInterface public String focusOffState() { return FocusOff.state(MainActivity.this); }
        @JavascriptInterface public String focusOffStart(int total, String subject) { String e = FocusOff.start(MainActivity.this, total, subject); Guard.kick(); return e; }
        @JavascriptInterface public void focusOffStop() { FocusOff.stop(MainActivity.this); Guard.kick(); }
        @JavascriptInterface public void pickUpload() {
            runOnUiThread(() -> {
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                try { startActivityForResult(i, 12); } catch (Exception e) { android.util.Log.w("UC2", "chon tep " + e); }
            });
        }
        @JavascriptInterface public void flush() { new Thread(() -> Outbox.flush(MainActivity.this)).start(); }

        @JavascriptInterface public void get(String path) {
            if (path == null || !path.matches(GET_RE)) return;
            new Thread(() -> {
                String r = Store.get(MainActivity.this, path);
                if (path.equals(Guard.ALARMS)) { JSONObject x = Guard.parse(r); if (x == null || x.optInt("code") != 200) r = Local.alarmsDoc(MainActivity.this, System.currentTimeMillis()).toString(); }
                if (path.equals("/api/phone/settings")) r = Local.overlaySettings(MainActivity.this, r);
                if (path.equals("/api/health") || path.equals("/api/phone/classes") || path.equals("/api/phone/lock")) UcWidget.update(MainActivity.this);
                String js = "window.onApi && onApi(" + JSONObject.quote(path) + "," + JSONObject.quote(r) + ")";
                runOnUiThread(() -> view.evaluateJavascript(js, null));
            }).start();
        }
    }
}
