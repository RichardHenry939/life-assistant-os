package vn.uc.app.uc2;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/** Hàng đợi thao tác ghi (POST) khi laptop không tới được: lưu bền trong Store, gửi lần lượt khi có đường. Luật ở Queue. */
final class Outbox {
    private static final Object LOCK = new Object();

    static JSONArray list(Context c) {
        try { String s = Store.pref(c, "outbox"); return s.isEmpty() ? new JSONArray() : new JSONArray(s); } catch (Exception e) { return new JSONArray(); }
    }

    /** Trả "" nếu đã xếp hàng, hoặc lý do không xếp được. */
    static String add(Context c, String path, String json) {
        synchronized (LOCK) {
            JSONArray a = list(c);
            String why = Queue.reason(json, a.length());
            if (!why.isEmpty()) return why;
            try { a.put(new JSONObject().put("id", Long.toString(System.currentTimeMillis(), 36)).put("path", path).put("json", json).put("at", System.currentTimeMillis())); }
            catch (Exception e) { return "Không xếp hàng được."; }
            Store.put(c, "outbox", a.toString());
        }
        return "";
    }

    static void flush(Context c) {
        synchronized (LOCK) {
            JSONArray a = list(c);
            if (a.length() == 0) return;
            List<JSONObject> items = new ArrayList<>();
            for (int i = 0; i < a.length(); i++) if (a.optJSONObject(i) != null) items.add(a.optJSONObject(i));
            JSONArray done = new JSONArray();
            Object[] r = Queue.flush(items, o -> {
                JSONObject x = Guard.parse(Store.post(c, o.optString("path"), o.optString("json")));
                int code = x == null ? 0 : x.optInt("code");
                if (!Queue.keep(code)) try { done.put(new JSONObject().put("path", o.optString("path")).put("code", code).put("at", System.currentTimeMillis())); } catch (Exception ignored) { }
                return code;
            });
            @SuppressWarnings("unchecked") List<JSONObject> left = (List<JSONObject>) r[0];
            JSONArray la = new JSONArray(); for (JSONObject o : left) la.put(o);
            Store.put(c, "outbox", la.toString());
            if (done.length() > 0) Store.put(c, "outbox_last", done.toString());
        }
    }
}
