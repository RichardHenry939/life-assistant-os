package vn.uc.app.uc2;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

final class Local {
    static final String SYNC_HASH = "/api/phone/sync/hash", SYNC_BANG = "/api/phone/sync/bang";

    static String targetDay(long now) { String d = WakeRule.dayOf(now); return WakeRule.hmOf(now).compareTo(WakeRule.MORNING_END) < 0 ? d : WakeRule.addDay(d, 1); }
    static String bedHm(Db d, String eve) { return SyncRule.bedHmOf(d.rows("ngu_som"), eve); }

    static List<WakeRule.Ev> morning(Db d, String date) {
        List<WakeRule.Ev> o = new ArrayList<>();
        for (Object r : d.rows("lich")) {
            Map<String, Object> m = SyncRule.obj(r); if (m == null) continue;
            Object s = m.get("bat_dau");
            if (!(s instanceof String) || !((String) s).startsWith(date) || ((String) s).length() < 16) continue;
            boolean xm = !Boolean.FALSE.equals(m.get("xac_minh"));
            if ("hoc".equals(m.get("loai")) && !xm) continue;
            o.add(new WakeRule.Ev(((String) s).substring(11, 16), xm && ("thi".equals(m.get("loai")) || !String.valueOf(m.get("phong") == null ? "" : m.get("phong")).isEmpty())));
        }
        return o;
    }
    static Map<String, Object> bed(Db d) { return SyncRule.bedOf(d.rows("gio_ngu")); }

    static WakeRule.Win window(Db d, String date) {
        String bh = bedHm(d, WakeRule.addDay(date, -1));
        List<WakeRule.Ev> mo = morning(d, date);
        WakeRule.Win w = WakeRule.khung(date, bh, mo, d.rows("bao_thuc"), bed(d));
        String luc = d.meta("luc"), truoc = d.meta("truoc"), tg = d.meta("truoc_gio_ngu");
        if (luc != null && truoc != null) {
            try {
                List<Object> g = new ArrayList<>(); if (tg != null) g.add(Json.parse(tg));
                w = WakeRule.giuMocCu(w, WakeRule.khung(date, bh, mo, (List<?>) Json.parse(truoc), SyncRule.bedOf(g)), luc);
            } catch (Exception ignored) { }
        }
        return w;
    }

    static JSONObject res(int code, Map<String, Object> body) {
        try { return new JSONObject().put("code", code).put("body", new JSONObject(Json.canon(body))).put("local", true); } catch (Exception e) { return new JSONObject(); }
    }
    private static Map<String, Object> m(Object... kv) { Map<String, Object> o = new LinkedHashMap<>(); for (int i = 0; i + 1 < kv.length; i += 2) o.put((String) kv[i], kv[i + 1]); return o; }

    static synchronized JSONObject set(Context c, String json, long now) {
        Db d = Db.of(c);
        Map<String, Object> body;
        try { body = SyncRule.obj(Json.parse(json)); } catch (Exception e) { return res(400, m("error", "than JSON")); }
        Object raw = body == null ? null : body.get("bao_thuc");
        if (!(raw instanceof List) || ((List<?>) raw).size() > WakeRule.ALARM_MAX) return res(400, m("error", "bao_thuc phải là danh sách tối đa " + WakeRule.ALARM_MAX + " mốc"));
        List<Object> moi = new ArrayList<>(); Set<String> ids = new HashSet<>();
        List<?> list = (List<?>) raw;
        for (int i = 0; i < list.size(); i++) {
            Map<String, Object> x = WakeRule.normAlarm(list.get(i), i);
            if (WakeRule.isErr(x)) return res(400, m("error", x.get("ma") == null ? "sai_khuon" : x.get("ma"), "ly_do", "mốc " + (i + 1) + " sai khuôn"));
            String id = (String) x.get("id");
            if (ids.contains(id) || WakeRule.GN_ID.equals(id)) return res(400, m("error", "trung_id", "ly_do", "id " + id + " trùng"));
            ids.add(id); moi.add(x);
        }
        Map<String, Object> bedCu = bed(d), bedMoi = bedCu;
        if (body.containsKey("gio_ngu")) {
            Map<String, Object> g = WakeRule.normBed(body.get("gio_ngu"));
            if (WakeRule.isErr(g)) return res(400, m("error", g.get("ma"), "ly_do", "gio_ngu sai khuôn"));
            bedMoi = g;
        }
        if (WakeRule.trongKhungDem(WakeRule.hmOf(now), bedHm(d, WakeRule.dayOf(now)))) {
            String d0 = targetDay(now);
            for (int k = 0; k < 7; k++) {
                String day = WakeRule.addDay(d0, k);
                WakeRule.Win a = window(d, day), b = WakeRule.khung(day, bedHm(d, WakeRule.addDay(day, -1)), morning(d, day), moi, bedMoi);
                if (WakeRule.ms(b.maxWake) > WakeRule.ms(a.maxWake))
                    return res(409, m("error", "trong_khung_dem_chi_som_hon", "ngay", day, "hien_tai", a.maxWake.substring(11, 16), "muon", b.maxWake.substring(11, 16),
                        "ly_do", "Trong khung đêm (tới " + WakeRule.NIGHT_END + ") chỉ được đặt sớm hơn; đặt muộn hơn sau " + WakeRule.NIGHT_END + ", áp từ đêm sau."));
            }
        }
        d.meta("truoc", Json.canon(d.rows("bao_thuc")));
        d.meta("truoc_gio_ngu", Json.canon(SyncRule.bedRow(bedCu)));
        d.meta("luc", WakeRule.iso(now));
        d.replace("bao_thuc", moi);
        List<Object> g = new ArrayList<>(); g.add(SyncRule.bedRow(bedMoi)); d.replace("gio_ngu", g);
        d.meta("khoi_tao", "1"); d.meta("can_gui", "1");
        d.meta(CHO_ALARMS, json);
        return res(200, m("ok", true, "local", true));
    }
    static final String CHO_ALARMS = "cho_gui_bao_thuc", CHO_CAI_DAT = "cai_dat_cho";
    static synchronized void alarmsSent(Context c) { Db.of(c).meta(CHO_ALARMS, ""); }

    static synchronized JSONObject setCaiDat(Context c, String json, long now) {
        try {
            Map<String, Object> body = SyncRule.obj(Json.parse(json)), g = body == null ? null : SyncRule.obj(body.get(SyncRule.GIAO_DIEN));
            if (g == null || json.length() > 8000) return null;
            Db d = Db.of(c);
            d.upsert("cai_dat", SyncRule.caiDatRow(g, WakeRule.iso(now)));
            d.meta(CHO_CAI_DAT, "1"); d.meta("can_gui", "1");
            return res(200, m("ok", true, "local", true, "giao_dien", g));
        } catch (Exception e) { return null; }
    }
    static String overlaySettings(Context c, String r) {
        try {
            Db d = Db.of(c);
            if (!"1".equals(d.meta(CHO_CAI_DAT))) return r;
            Map<String, Object> row = null;
            for (Object x : d.rows("cai_dat")) if (SyncRule.GIAO_DIEN.equals(SyncRule.idOf(x))) row = SyncRule.obj(x);
            JSONObject o = Guard.parse(r); if (row == null || o == null || o.optJSONObject("body") == null) return r;
            o.optJSONObject("body").put(SyncRule.GIAO_DIEN, new JSONObject(Json.canon(row.get(SyncRule.GIAO_DIEN))));
            return o.toString();
        } catch (Exception e) { return r; }
    }

    static synchronized void buoc(Context c, String day, long n, long now) {
        Db d = Db.of(c);
        List<Object> one = new ArrayList<>(); one.add(SyncRule.buocRow(day, n));
        List<Map<String, Object>> cu = SyncRule.buocWindow(d.rows("buoc"), WakeRule.dayOf(now)), moi = SyncRule.buocWindow(SyncRule.mergeMax(one, cu), WakeRule.dayOf(now));
        if (SyncRule.hashRows(moi).equals(SyncRule.hashRows(cu)) && cu.size() == d.rows("buoc").size()) return;
        d.replace("buoc", moi); d.meta("can_gui", "1");
    }

    static synchronized void nguSomOn(Context c, long now) {
        Db d = Db.of(c);
        String day = WakeRule.dayOf(now), eve = WakeRule.hmOf(now).compareTo(WakeRule.MORNING_END) < 0 ? WakeRule.addDay(day, -1) : day;
        List<Object> rows = new ArrayList<>();
        for (Object r : d.rows("ngu_som")) if (!"trang_thai".equals(SyncRule.idOf(r))) rows.add(r);
        rows.add(m("id", "trang_thai", "bat", true, "ngay", eve));
        d.replace("ngu_som", SyncRule.mergeNguSom(rows, d.rows("ngu_som")));
        d.meta("can_gui", "1");
    }

    static JSONObject alarmsDoc(Context c, long now) {
        try {
            Db d = Db.of(c);
            JSONObject srv = Guard.parse(Store.cached(c, Guard.ALARMS));
            JSONObject sb = srv == null ? null : srv.optJSONObject("body");
            JSONArray arr = new JSONArray();
            for (Object r : d.rows("bao_thuc")) {
                JSONObject a = new JSONObject(Json.canon(r)); JSONObject lap = a.optJSONObject("lap"); String k = lap == null ? "" : lap.optString("kieu");
                JSONArray thu = new JSONArray();
                if (k.equals("thu")) { JSONArray t = lap.optJSONArray("thu"); for (int i = 0; t != null && i < t.length(); i++) thu.put(t.optInt(i) % 7); }
                else if (k.equals("hang_ngay")) for (int i = 0; i < 7; i++) thu.put(i);
                else if (k.equals("mot_lan")) { thu.put(WakeRule.isoWd(lap.optString("ngay")) % 7); if (now > WakeRule.ms(lap.optString("ngay") + "T" + a.optString("gio") + ":00+07:00")) a.put("bat", false); }
                arr.put(a.put("thu", thu));
            }
            String toi = WakeRule.dayOf(now), ngu = WakeRule.bedtimeOf(toi, bedHm(d, toi));
            Map<String, Object> g = bed(d);
            int day = Integer.parseInt(((String) g.get("gio_day")).substring(0, 2)) * 60 + Integer.parseInt(((String) g.get("gio_day")).substring(3)), n = Integer.parseInt(ngu.substring(0, 2)) * 60 + Integer.parseInt(ngu.substring(3));
            JSONObject gn = new JSONObject(Json.canon(g)).put("ngu", ngu).put("ngu_co_dinh", "22:00").put("thoi_gian_ngu_phut", ((day - n) % 1440 + 1440) % 1440)
                .put("khoang_day", new JSONArray().put(WakeRule.GN_DAY_TU).put(WakeRule.GN_DAY_DEN));
            JSONObject b = new JSONObject().put("v", 4).put("bao_thuc", arr).put("gio_ngu", gn).put("gio_ngu_mac_dinh", d.rows("gio_ngu").isEmpty()).put("mac_dinh", false)
                .put("ban_rieng", sb != null && sb.optBoolean("ban_rieng")).put("toi_da_moc", WakeRule.ALARM_MAX).put("an_toan_ngu_gio", sb == null ? JSONObject.NULL : sb.opt("an_toan_ngu_gio"))
                .put("hen_som_toi_da", WakeRule.HEN_SOM_TOI_DA).put("local", true);
            return new JSONObject().put("code", 200).put("body", b).put("local", true);
        } catch (Exception e) { return new JSONObject(); }
    }

    static void seed(Context c) {
        Db d = Db.of(c);
        if (d.meta("khoi_tao") != null) return;
        JSONObject r = Guard.parse(Store.cached(c, Guard.ALARMS)), b = r == null ? null : r.optJSONObject("body");
        if (b == null) return;
        try {
            Map<String, Object> body = SyncRule.obj(Json.parse(b.toString()));
            d.replace("bao_thuc", WakeRule.normList((List<?>) body.get("bao_thuc")));
            Map<String, Object> g = WakeRule.normBed(body.get("gio_ngu"));
            List<Object> gl = new ArrayList<>(); if (!WakeRule.isErr(g)) gl.add(SyncRule.bedRow(g)); d.replace("gio_ngu", gl);
            d.meta("khoi_tao", "1");
        } catch (Exception ignored) { }
    }

    private static List<?> fetch(Context c, String ten) throws Exception {
        JSONObject r = Guard.parse(Store.get(c, SYNC_BANG + "?ten=" + ten));
        if (!Guard.ok(r)) throw new IllegalStateException("bang " + ten);
        return (List<?>) SyncRule.obj(Json.parse(r.optJSONObject("body").toString())).get("rows");
    }

    static void fromPhoneApi(Context c, Db d) {
        try {
            JSONObject cl = Guard.parse(Store.get(c, "/api/phone/classes")), td = Guard.parse(Store.get(c, "/api/phone/today"));
            if (Guard.ok(cl)) d.replace("lich", SyncRule.lichFrom(SyncRule.obj(Json.parse(cl.optJSONObject("body").toString()))));
            if (Guard.ok(td)) d.replace("viec", SyncRule.viecFrom(SyncRule.obj(Json.parse(td.optJSONObject("body").toString()))));
            if (Guard.ok(cl) || Guard.ok(td)) d.meta("dong_bo_luc", WakeRule.iso(System.currentTimeMillis()));
        } catch (Exception e) { android.util.Log.w("UC2S", "chep " + e); }
    }

    static synchronized String sync(Context c, long now) {
        Db d = Db.of(c);
        StringBuilder log = new StringBuilder();
        try {
            JSONObject hr = Guard.parse(Store.get(c, SYNC_HASH));
            if (!Guard.ok(hr)) {
                if (hr != null && hr.optInt("code") == 404) { fromPhoneApi(c, d); return "may_chu_chua_co_dong_bo (chep lich/viec)"; }
                return "khong_toi_may_tinh";
            }
            JSONObject h = hr.optJSONObject("body").optJSONObject("bang");
            String cho = d.meta(CHO_ALARMS);
            if (cho != null && !cho.isEmpty()) {
                JSONObject ar = Guard.parse(Store.post(c, Guard.ALARMS, cho));
                int code = ar == null ? 0 : ar.optInt("code");
                if (code != 0) d.meta(CHO_ALARMS, "");
                log.append("alarms=").append(code).append(' ');
                if (code == 200) { hr = Guard.parse(Store.get(c, SYNC_HASH)); if (Guard.ok(hr)) h = hr.optJSONObject("body").optJSONObject("bang"); }
            }
            boolean lockDiff = !d.hash("bao_thuc").equals(h.optString("bao_thuc")) || !d.hash("gio_ngu").equals(h.optString("gio_ngu"));
            if (lockDiff) {
                List<?> pb = fetch(c, "bao_thuc"), pg = fetch(c, "gio_ngu");
                if (d.meta("khoi_tao") == null) { d.replace("bao_thuc", pb); d.replace("gio_ngu", pg); d.meta("khoi_tao", "1"); log.append("bao_thuc=lay_may_tinh "); }
                else {
                    String today = WakeRule.dayOf(now);
                    SyncRule.Lock k = SyncRule.mergeLock(d.rows("bao_thuc"), d.rows("gio_ngu"), pb, pg, today, "22:00");
                    List<Object> g = new ArrayList<>(); g.add(k.gioNgu);
                    if (!"a".equals(k.ben)) { d.replace("bao_thuc", k.baoThuc); d.replace("gio_ngu", g); }
                    if (!"b".equals(k.ben)) {
                        Map<String, Object> body = new LinkedHashMap<>(); body.put("ten", "bao_thuc"); body.put("bao_thuc", k.baoThuc); body.put("gio_ngu", g);
                        JSONObject pr = Guard.parse(Store.post(c, SYNC_BANG, Json.canon(body)));
                        log.append("gui=").append(pr == null ? "loi" : pr.optInt("code")).append(' ');
                    }
                    log.append("bao_thuc=").append(k.ben).append(' ');
                }
            }
            if (!d.hash("ngu_som").equals(h.optString("ngu_som"))) {
                List<?> p = fetch(c, "ngu_som");
                List<Map<String, Object>> mg = SyncRule.mergeNguSom(d.rows("ngu_som"), p);
                d.replace("ngu_som", mg);
                if (!SyncRule.hashRows(mg).equals(SyncRule.hashRows(p))) {
                    Map<String, Object> body = new LinkedHashMap<>(); body.put("ten", "ngu_som"); body.put("rows", mg);
                    Store.post(c, SYNC_BANG, Json.canon(body));
                }
                log.append("ngu_som ");
            }
            String last = d.meta("dong_bo_luc") == null ? "" : d.meta("dong_bo_luc");
            for (String t : SyncRule.BANG_DU_LIEU) if (!d.hash(t).equals(h.optString(t))) {
                List<?> p = fetch(c, t); Set<String> pcIds = new HashSet<>(); for (Object r : p) pcIds.add(SyncRule.idOf(r));
                List<Object> keep = new ArrayList<>();
                for (Map<String, Object> r : SyncRule.mergeNewer(d.rows(t), p)) if (pcIds.contains(SyncRule.idOf(r)) || String.valueOf(r.get("sua_luc")).compareTo(last) > 0 && r.get("sua_luc") != null) keep.add(r);
                d.replace(t, keep); log.append(t).append(' ');
            }
            for (String t : SyncRule.BANG_GHI) if (h.has(t) && !d.hash(t).equals(h.optString(t))) {
                List<?> p = fetch(c, t);
                boolean isBuoc = "buoc".equals(t);
                List<Map<String, Object>> mg = isBuoc ? SyncRule.buocWindow(SyncRule.mergeMax(d.rows(t), p), WakeRule.dayOf(now)) : SyncRule.mergeNewer(d.rows(t), p);
                List<Map<String, Object>> push = SyncRule.diff(mg, p);
                if (!push.isEmpty()) {
                    Map<String, Object> body = new LinkedHashMap<>(); body.put("ten", t); body.put("rows", push);
                    JSONObject pr = Guard.parse(Store.post(c, SYNC_BANG, Json.canon(body)));
                    int code = pr == null ? 0 : pr.optInt("code");
                    log.append(t).append("_gui=").append(code).append(' ');
                    if (code == 0) { d.replace(t, mg); continue; }
                    if (!isBuoc) { d.replace(t, fetch(c, t)); d.meta(CHO_CAI_DAT, "0"); continue; }
                }
                d.replace(t, mg);
                if (!isBuoc) d.meta(CHO_CAI_DAT, "0");
                log.append(t).append(' ');
            }
            d.meta("can_gui", "0"); d.meta("dong_bo_luc", WakeRule.iso(now));
            String s = log.length() == 0 ? "khop" : log.toString().trim();
            Store.put(c, "sync_last", WakeRule.iso(now) + " " + s);
            return s;
        } catch (Exception e) { android.util.Log.w("UC2S", "sync " + e); return "loi " + e.getMessage(); }
    }
}
