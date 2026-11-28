package vn.uc.app.uc2;

import android.content.Context;
import android.content.SharedPreferences;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/** Địa chỉ máy chủ UC mới (http://100.x:8420), mã thiết bị, kênh thông báo và bản dữ liệu cuối cùng (cho widget khi mất mạng). */
final class Store {
    static final String TOKEN_HEADER = "X-UC-Token";
    private static SharedPreferences p(Context c) { return c.getSharedPreferences("uc2", Context.MODE_PRIVATE); }

    static String server(Context c) { return p(c).getString("server", ""); }
    static boolean hasToken(Context c) { return !p(c).getString("token", "").isEmpty(); }
    static String topic(Context c) { return p(c).getString("ntfy", ""); }

    static boolean validServer(String s) { return s != null && s.matches("http://100\\.[0-9]{1,3}\\.[0-9]{1,3}\\.[0-9]{1,3}:[0-9]{2,5}"); }
    static boolean validToken(String t) { return t != null && t.matches("[A-Za-z0-9_-]{32,128}"); }
    static boolean validTopic(String t) { return t != null && t.matches("[A-Za-z0-9_-]{8,64}"); }

    /** Ô bỏ trống = giữ giá trị cũ; sai dạng -> trả lời lỗi, không lưu gì. */
    static String save(Context c, String server, String token, String topic) {
        SharedPreferences.Editor e = p(c).edit();
        if (server != null && !server.trim().isEmpty()) { if (!validServer(server.trim())) return "Địa chỉ phải dạng http://100.x.y.z:8420"; e.putString("server", server.trim()); }
        if (token != null && !token.trim().isEmpty()) { if (!validToken(token.trim())) return "Mã thiết bị sai dạng"; e.putString("token", token.trim()); }
        if (topic != null && !topic.trim().isEmpty()) { if (!validTopic(topic.trim())) return "Tên kênh 8–64 ký tự chữ/số/-/_"; e.putString("ntfy", topic.trim()); }
        e.apply();
        return "";
    }

    static void clear(Context c) { p(c).edit().clear().apply(); }

    static String cached(Context c, String path) { return p(c).getString("c:" + path, ""); }
    static long cachedAt(Context c) { return p(c).getLong("at", 0); }

    static String pref(Context c, String k) { return p(c).getString("x:" + k, ""); }
    static long prefL(Context c, String k) { return p(c).getLong("x:" + k, 0); }
    static void put(Context c, String k, String v) { p(c).edit().putString("x:" + k, v).apply(); }
    static void putL(Context c, String k, long v) { p(c).edit().putLong("x:" + k, v).apply(); }

    /** GET một đường đọc của máy chủ (luồng nền). Trả {"code":..,"body":..}; 200 thì lưu bản đệm. */
    static String get(Context c, String path) { return call(c, path, null); }

    /** POST JSON (vị trí, nhiệm vụ dậy). Không lưu đệm: câu trả lời chỉ đúng cho lần gửi đó. */
    static String post(Context c, String path, String json) { return call(c, path, json == null ? "{}" : json); }

    /** GET nhị phân (ảnh) tối đa `max` byte; trả {kiểu, dữ liệu} hoặc null (lỗi / không 200 / quá cỡ). Không lưu đệm ở đây. */
    static Object[] bytes(Context c, String path, int max) {
        String s = server(c), t = p(c).getString("token", "");
        if (s.isEmpty() || t.isEmpty()) return null;
        HttpURLConnection h = null;
        try {
            h = (HttpURLConnection) new URL(s + path).openConnection();
            h.setConnectTimeout(15000); h.setReadTimeout(20000);
            h.setRequestProperty(TOKEN_HEADER, t);
            if (h.getResponseCode() != 200) return null;
            InputStream in = h.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] b = new byte[8192]; int n;
            while ((n = in.read(b)) > 0) { out.write(b, 0, n); if (out.size() > max) return null; }
            return new Object[]{ h.getContentType() == null ? "image/jpeg" : h.getContentType(), out.toByteArray() };
        } catch (Exception e) {
            return null;
        } finally {
            if (h != null) h.disconnect();
        }
    }

    private static String call(Context c, String path, String json) {
        String s = server(c), t = p(c).getString("token", "");
        if (s.isEmpty() || t.isEmpty()) return "{\"code\":0,\"body\":null}";
        HttpURLConnection h = null;
        try {
            h = (HttpURLConnection) new URL(s + path).openConnection();
            h.setConnectTimeout(15000); h.setReadTimeout(20000);
            h.setRequestProperty(TOKEN_HEADER, t);
            if (json != null) {
                h.setRequestMethod("POST"); h.setDoOutput(true);
                h.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                try (java.io.OutputStream o = h.getOutputStream()) { o.write(json.getBytes("UTF-8")); }
            }
            int code = h.getResponseCode();
            String body = null;
            if (code == 200) {
                InputStream in = h.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] b = new byte[8192]; int n;
                while ((n = in.read(b)) > 0) out.write(b, 0, n);
                body = out.toString("UTF-8");
                if (json == null) p(c).edit().putString("c:" + path, body).putLong("at", System.currentTimeMillis()).apply();
            } else {
                // Thân lỗi JSON (vd {error, ly_do}) để app hiện đúng lý do máy chủ từ chối; không lưu đệm.
                InputStream in = h.getErrorStream();
                if (in != null) {
                    ByteArrayOutputStream out = new ByteArrayOutputStream(); byte[] b = new byte[4096]; int n;
                    while ((n = in.read(b)) > 0 && out.size() < 65536) out.write(b, 0, n);
                    String e = out.toString("UTF-8").trim();
                    if (e.startsWith("{")) try { new org.json.JSONObject(e); body = e; } catch (Exception ignored) { }
                }
            }
            return "{\"code\":" + code + ",\"body\":" + (body == null ? "null" : body) + "}";
        } catch (Exception e) {
            return "{\"code\":0,\"body\":null}";
        } finally {
            if (h != null) h.disconnect();
        }
    }
}
