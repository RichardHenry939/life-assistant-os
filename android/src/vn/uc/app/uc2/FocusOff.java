package vn.uc.app.uc2;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

final class FocusOff {
    static final String PATH = "/api/phone/wallet/focus-offline";
    private static final Object LOCK = new Object();


    static boolean active(Context c) { return Store.prefL(c, "fo_start") > 0; }

    static String start(Context c, int total, String subject) {
        synchronized (LOCK) {
            if (active(c)) return "Đang có một phiên chạy.";
            String e = Sched.focusCheck(total); if (!e.isEmpty()) return e;
            Store.putL(c, "fo_total", total); Store.put(c, "fo_subj", subject == null ? "" : subject.trim());
            Store.putL(c, "fo_start", System.currentTimeMillis());
            return "";
        }
    }

    static void stop(Context c) {
        synchronized (LOCK) { if (active(c)) finish(c, Math.min(System.currentTimeMillis(), Store.prefL(c, "fo_start") + Store.prefL(c, "fo_total") * 60_000L)); }
    }

    private static void finish(Context c, long end) {
        long start = Store.prefL(c, "fo_start");
        try {
            JSONArray q = queue(c);
            q.put(new JSONObject().put("id", "dt-" + start).put("start", start).put("end", end).put("total", Store.prefL(c, "fo_total"))
                    .put("subject", Store.pref(c, "fo_subj")).put("xac_nhan", false));
            Store.put(c, "fo_q", q.toString());
            Store.putL(c, "fo_start", 0);
        } catch (Exception e) { android.util.Log.w("UC2FO", "finish " + e); }
    }

    static JSONArray queue(Context c) { try { String s = Store.pref(c, "fo_q"); return s.isEmpty() ? new JSONArray() : new JSONArray(s); } catch (Exception e) { return new JSONArray(); } }

    static void tick(Context c) {
        synchronized (LOCK) {
            if (active(c)) { long end = Store.prefL(c, "fo_start") + Store.prefL(c, "fo_total") * 60_000L; if (System.currentTimeMillis() >= end) finish(c, end); }
            JSONArray q = queue(c), left = new JSONArray();
            if (q.length() == 0) return;
            for (int i = 0; i < q.length(); i++) {
                JSONObject o = q.optJSONObject(i); if (o == null) continue;
                JSONObject r = Guard.parse(Store.post(c, PATH, o.toString()));
                if (r == null || r.optInt("code") != 200) { left.put(o); continue; }
                JSONObject b = r.optJSONObject("body"); JSONArray tc = b == null ? null : b.optJSONArray("tu_choi");
                String why = "";
                for (int k = 0; tc != null && k < tc.length(); k++) if (o.optString("id").equals(tc.optJSONObject(k) == null ? "" : tc.optJSONObject(k).optString("id"))) why = tc.optJSONObject(k).optString("ly_do", "bị từ chối");
                Store.put(c, "fo_msg", why.isEmpty() ? "Đã gửi bù phiên tập trung lúc laptop tắt." : "Máy tính từ chối phiên lúc laptop tắt: " + why);
            }
            Store.put(c, "fo_q", left.toString());
        }
    }

    static String state(Context c) {
        try {
            JSONObject o = new JSONObject().put("cho_gui", queue(c).length()).put("tin", Store.pref(c, "fo_msg"));
            long start = Store.prefL(c, "fo_start");
            if (start <= 0) return o.put("active", false).toString();
            long total = Store.prefL(c, "fo_total"), el = Math.max(0, System.currentTimeMillis() - start), left = Math.max(0, total * 60_000L - el);
            return o.put("active", true).put("subject", Store.pref(c, "fo_subj")).put("total", total).put("left_s", left / 1000)
                    .put("blocks", Sched.focusBlocks(Math.min(el / 60_000L, total))).put("phase", Sched.focusPhase(el / 1000) ? "focus" : "break").toString();
        } catch (Exception e) { return "{\"active\":false}"; }
    }
}
