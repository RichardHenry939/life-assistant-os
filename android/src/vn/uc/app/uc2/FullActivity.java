package vn.uc.app.uc2;

import android.Manifest;
import android.app.Activity;
import android.app.KeyguardManager;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.TextureView;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.LinearLayout;

import org.json.JSONObject;


/** Màn chiếm toàn màn hình, hiện cả trên màn khoá: "wake" = gọi dậy (nhiệm vụ + nhảy 1 phút), "punctual" = đi ngay.
 *  Giao diện ở assets/full.html, cùng kiểu với app.html. */
public class FullActivity extends Activity {
    private static volatile String visible = "";
    private String mode = "wake";
    private WebView view;
    private TextureView tv;
    private Cam cam;
    private final Motion motion = new Motion();
    private final Handler ui = new Handler(Looper.getMainLooper());
    private Bitmap small;
    private boolean sampling, wantFront, camOn, wantJump;
    private int lastSent = -1;

    static boolean showing(String m) { return m.equals(visible); }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        mode = "punctual".equals(getIntent().getStringExtra("mode")) ? "punctual" : "wake";
        if (Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(true); setTurnScreenOn(true); }
        else getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setBackgroundColor(getColor(R.color.paper));
        tv = new TextureView(this);
        tv.setVisibility(View.GONE);
        box.addView(tv, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 0));
        view = new WebView(this);
        WebSettings s = view.getSettings();
        s.setJavaScriptEnabled(true);
        s.setAllowFileAccess(false);
        s.setDomStorageEnabled(false);
        view.addJavascriptInterface(new Bridge(), "UC");
        view.loadUrl("file:///android_asset/full.html");
        box.addView(view, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1));
        box.setOnApplyWindowInsetsListener((v, ins) -> {
            android.graphics.Insets bars = ins.getInsets(android.view.WindowInsets.Type.systemBars());
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return ins;
        });
        setContentView(box);
        cam = new Cam(tv);
    }

    @Override protected void onNewIntent(android.content.Intent i) {
        super.onNewIntent(i);
        // Gọi dậy đè đúng giờ, không ngược lại: đang làm nhiệm vụ dậy thì không bị cắt ngang.
        if ("wake".equals(i.getStringExtra("mode")) && mode.equals("punctual")) { setIntent(i); recreate(); }
    }

    // Hộp xin quyền / tắt màn làm Activity pause: nhả camera, rồi mở lại đúng trạng thái khi quay về (chuỗi nhảy tự đếm lại nếu gián đoạn > 1 giây).
    @Override protected void onResume() {
        super.onResume(); visible = mode; view.evaluateJavascript("window.onShow && onShow()", null);
        if (camOn) startCamera(wantFront);
        if (wantJump && !motion.done()) { sampling = true; ui.removeCallbacks(sampler); ui.post(sampler); }
    }
    @Override protected void onPause() { super.onPause(); visible = ""; sampling = false; cam.close(); }
    @Override protected void onDestroy() { stopCamera(); view.destroy(); super.onDestroy(); }

    /** Gọi dậy không thoát bằng nút Quay lại; đúng giờ thì Quay lại = "Tôi đi ngay". */
    @Override public void onBackPressed() { if (mode.equals("punctual")) later(); }

    private void later() { Store.putL(this, "p_dismiss", System.currentTimeMillis()); Guard.cancel(this, Guard.NID_TIME); finish(); }

    private void js(String s) { ui.post(() -> view.evaluateJavascript(s, null)); }

    private void startCamera(boolean front) {
        wantFront = front; camOn = true;
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.CAMERA}, 9);
            return;
        }
        int h = (int) (getResources().getDisplayMetrics().heightPixels * 0.42);
        tv.setLayoutParams(new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, h, 0));
        tv.setVisibility(View.VISIBLE);
        cam.open(this, front);
    }

    private void stopCamera() {
        sampling = false; camOn = false; wantJump = false;
        cam.close();
        tv.setVisibility(View.GONE);
    }

    @Override public void onRequestPermissionsResult(int code, String[] perms, int[] res) {
        boolean ok = res.length > 0 && res[0] == PackageManager.PERMISSION_GRANTED;
        // Đã cấp: onResume ngay sau đây mở camera. Từ chối: thôi mở để không hỏi lặp mãi.
        if (code == 9 && !ok) { camOn = false; wantJump = false; js("window.onCamDenied && onCamDenied()"); }
    }

    /** ~7 khung/giây ảnh 32x24 xám từ bản xem trước; đủ để thấy người nhảy, quá nhỏ để nhận ra mặt. */
    private final Runnable sampler = new Runnable() {
        @Override public void run() {
            if (!sampling) return;
            if (tv.isAvailable()) {
                if (small == null) small = Bitmap.createBitmap(32, 24, Bitmap.Config.ARGB_8888);
                tv.getBitmap(small);
                int[] px = new int[32 * 24];
                small.getPixels(px, 0, 32, 0, 0, 32, 24);
                for (int i = 0; i < px.length; i++) {
                    int c = px[i];
                    px[i] = (((c >> 16) & 255) * 299 + ((c >> 8) & 255) * 587 + (c & 255) * 114) / 1000;
                }
                int sec = motion.add(SystemClock.elapsedRealtime(), px);
                if (sec != lastSent || motion.done()) {
                    lastSent = sec;
                    js("window.onJump && onJump(" + sec + "," + Motion.NEED_S + "," + motion.movingNow() + ")");
                }
                if (motion.done()) { sampling = false; return; }
            }
            ui.postDelayed(this, 140);
        }
    };

    final class Bridge {
        @JavascriptInterface public String mode() { return mode; }
        @JavascriptInterface public String wake() { return Store.cached(FullActivity.this, Guard.WAKE); }
        /** Sự kiện đúng giờ đang dẫn (Guard chọn) + mức: 1 = laptop khoá trước, chuẩn bị; 2 = đi ngay. */
        @JavascriptInterface public String punctual() {
            JSONObject e = Guard.parse(Store.pref(FullActivity.this, "p_lead"));
            try { return (e == null ? new JSONObject() : e).put("muc", Store.prefL(FullActivity.this, "p_state")).toString(); } catch (Exception x) { return "{}"; }
        }
        @JavascriptInterface public boolean loud() { return Ring.on(); }
        @JavascriptInterface public boolean locked() { return getSystemService(KeyguardManager.class).isKeyguardLocked(); }

        /** Chỉ các đường nhiệm vụ dậy; kết quả trả window.onPost(path, {code, body}). */
        @JavascriptInterface public void post(String path, String body) {
            if (path == null || !path.matches("/api/phone/wake/(task|verify|jump)")) return;
            new Thread(() -> {
                String r = Store.post(FullActivity.this, path, body);
                js("window.onPost && onPost(" + JSONObject.quote(path) + "," + JSONObject.quote(r) + ")");
            }).start();
        }

        @JavascriptInterface public void camera(boolean on, boolean front) { ui.post(() -> { if (on) startCamera(front); else stopCamera(); }); }
        @JavascriptInterface public int maxGap() { return motion.maxGap(); }

        /** Chụp khung xem trước hiện tại (camera sau) rồi gắn nhãn trên máy; kết quả window.onLabels(json). */
        @JavascriptInterface public void label() {
            ui.post(() -> {
                Bitmap b = tv.isAvailable() ? tv.getBitmap() : null;
                if (b == null) { js("window.onLabels && onLabels(" + JSONObject.quote("{\"error\":\"camera_chua_mo\"}") + ")"); return; }
                // Thu nhỏ còn cạnh dài ~640: mô hình ML Kit tự co ảnh về 224, ảnh to chỉ tốn RAM.
                int w = b.getWidth(), h = b.getHeight(), m = Math.max(w, h);
                Bitmap in = m > 640 ? Bitmap.createScaledBitmap(b, w * 640 / m, h * 640 / m, true) : b;
                if (in != b) b.recycle();
                Labeler.run(in, r -> { in.recycle(); js("window.onLabels && onLabels(" + JSONObject.quote(r) + ")"); });
            });
        }

        @JavascriptInterface public void jump(boolean on) {
            ui.post(() -> {
                ui.removeCallbacks(sampler);
                motion.reset(); lastSent = -1;
                sampling = on; wantJump = on;
                if (on) ui.post(sampler);
            });
        }

        /** Đã chứng minh dậy. pendingJump khác rỗng = máy chủ không tới được: tắt chuông tại máy, gửi kết quả nhảy sau
         *  (khoá đêm trên laptop vẫn giữ tới khi máy chủ nhận đủ nhiệm vụ + nhảy). */
        @JavascriptInterface public void finishWake(String pendingJump) {
            JSONObject p = Guard.parse(Store.cached(FullActivity.this, Guard.WAKE));
            JSONObject w = p == null ? null : p.optJSONObject("window");
            Store.put(FullActivity.this, "wake_done", w == null ? "" : w.optString("min_wake", ""));
            if (pendingJump != null && !pendingJump.isEmpty()) Store.put(FullActivity.this, "jump_pending", pendingJump);
            Ring.stop();
            Guard.cancel(FullActivity.this, Guard.NID_WAKE);
            Guard.kick();
            ui.post(FullActivity.this::finish);
        }

        @JavascriptInterface public void later() { ui.post(FullActivity.this::later); }
        @JavascriptInterface public void refresh() { Guard.start(FullActivity.this); }
    }
}
