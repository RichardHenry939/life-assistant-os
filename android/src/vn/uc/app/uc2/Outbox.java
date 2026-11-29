package vn.uc.app.uc2;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

final class Outbox {
    private static final Object LOCK = new Object();

    static JSONArray list(Context c) {
        try { String s = Store.pref(c, "outbox"); return s.isEmpty() ? new JSONArray() : new JSONArray(s); } catch (Exception e) { return new JSONArray(); }
    }

    static String add(Context c, String path, String json) {
        synchronized (LOCK) {
            JSONArray a = list(c);
            String why = Queue.reason(path, json, a.length());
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
            StringBuilder sb = new StringBuilder("cho " + a.length() + ":");
            for (int i = 0; i < a.length(); i++) { JSONObject o = a.optJSONObject(i); if (o != null) sb.append(' ').append(o.optString("path")).append('@').append(o.optLong("at")); }
            android.util.Log.i("UC2Q", sb.toString());
            List<JSONObject> items = new ArrayList<>();
            JSONArray done = new JSONArray();
            long now = System.currentTimeMillis();
            for (int i = 0; i < a.length(); i++) {
                JSONObject o = a.optJSONObject(i);
                if (o == null) continue;
                if (Queue.expired(o.optLong("at"), now)) {
                    android.util.Log.i("UC2Q", "het han " + o.optString("path"));
                    try { done.put(new JSONObject().put("path", o.optString("path")).put("code", Queue.HET_HAN).put("at", now)); } catch (Exception ignored) { }
                } else items.add(o);
            }
            Object[] r = Queue.flushSkipping(items, o -> o.optString("path"), o -> {
                JSONObject x = Guard.parse(Store.post(c, o.optString("path"), o.optString("json")));
                int code = x == null ? 0 : x.optInt("code");
                android.util.Log.i("UC2Q", "gui " + o.optString("path") + " -> " + code);
                if (!Queue.keep(code)) try { done.put(new JSONObject().put("path", o.optString("path")).put("code", code).put("at", System.currentTimeMillis())); } catch (Exception ignored) { }
                return code;
            });
            @SuppressWarnings("unchecked") List<JSONObject> skipped = (List<JSONObject>) r[2];
            if (!skipped.isEmpty()) {
                JSONArray kept; try { String s = Store.pref(c, "outbox_bo_qua"); kept = s.isEmpty() ? new JSONArray() : new JSONArray(s); } catch (Exception e) { kept = new JSONArray(); }
                for (JSONObject o : skipped) {
                    android.util.Log.i("UC2Q", "bo qua: can may tinh " + o.optString("path") + "@" + o.optLong("at"));
                    try {
                        done.put(new JSONObject().put("path", o.optString("path")).put("code", Queue.BO_QUA_CAN_MAY_TINH).put("ly_do", "bỏ qua: cần máy tính").put("at", now));
                        kept.put(new JSONObject(o.toString()).put("bo_qua_at", now).put("ly_do", "bỏ qua: cần máy tính"));
                    } catch (Exception ignored) { }
                }
                JSONArray tail = new JSONArray(); for (int i = Math.max(0, kept.length() - 20); i < kept.length(); i++) tail.put(kept.opt(i));
                Store.put(c, "outbox_bo_qua", tail.toString());
            }
            @SuppressWarnings("unchecked") List<JSONObject> left = (List<JSONObject>) r[0];
            JSONArray la = new JSONArray(); for (JSONObject o : left) la.put(o);
            Store.put(c, "outbox", la.toString());
            if (done.length() > 0) Store.put(c, "outbox_last", done.toString());
        }
    }
}
