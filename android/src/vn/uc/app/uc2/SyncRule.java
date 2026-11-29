package vn.uc.app.uc2;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;

final class SyncRule {
    static final List<String> BANG_KHOA = Arrays.asList("bao_thuc", "gio_ngu", "ngu_som"), BANG_DU_LIEU = Arrays.asList("lich", "viec");
    static final List<String> BANG_GHI = Arrays.asList("buoc", "cai_dat");
    static final int BUOC_NGAY = 3;
    static final String GIAO_DIEN = "giao_dien";

    @SuppressWarnings("unchecked") static Map<String, Object> obj(Object o) { return o instanceof Map ? (Map<String, Object>) o : null; }
    static String idOf(Object r) { Map<String, Object> m = obj(r); return m == null ? "null" : String.valueOf(m.get("id")); }

    static String hashRows(List<?> rows) {
        List<Object> r = rows == null ? new ArrayList<>() : new ArrayList<Object>(rows);
        r.sort((a, b) -> idOf(a).compareTo(idOf(b)));
        try {
            byte[] h = MessageDigest.getInstance("SHA-256").digest(Json.canon(r).getBytes(StandardCharsets.UTF_8));
            StringBuilder s = new StringBuilder(); for (byte x : h) s.append(String.format("%02x", x & 0xff)); return s.toString();
        } catch (Exception e) { throw new IllegalStateException(e); }
    }

    static Map<String, Object> macDinhGioNgu() {
        Map<String, Object> am = new LinkedHashMap<>(), g = new LinkedHashMap<>();
        am.put("ten", "Homecoming"); am.put("nguon", "may"); am.put("bat", true);
        g.put("bat", false); g.put("gio_day", "07:00"); g.put("thu", new ArrayList<Object>(Arrays.asList(1L, 2L, 3L, 4L, 5L))); g.put("bao_thuc_bat", true); g.put("am", am); g.put("rung", true);
        return g;
    }
    static Map<String, Object> bedOf(List<?> rows) {
        if (rows != null) for (Object r : rows) if ("gio_ngu".equals(idOf(r))) { Map<String, Object> n = WakeRule.normBed(r); return WakeRule.isErr(n) ? macDinhGioNgu() : n; }
        return macDinhGioNgu();
    }
    static Map<String, Object> bedRow(Map<String, Object> g) { Map<String, Object> m = new LinkedHashMap<>(); m.put("id", "gio_ngu"); m.putAll(g); return m; }

    static final class Lock { String ben; List<Map<String, Object>> baoThuc; Map<String, Object> gioNgu; }

    private static long maxW(String d, String bedHm, List<?> L, Map<String, Object> g) { return WakeRule.ms(WakeRule.khung(d, bedHm, null, L, g).maxWake); }
    private static Lock pack(List<Map<String, Object>> L, Map<String, Object> g, String ben) { Lock o = new Lock(); o.ben = ben; o.baoThuc = L; o.gioNgu = bedRow(g); return o; }

    static Lock mergeLock(List<?> aRows, List<?> aBed, List<?> bRows, List<?> bBed, String today, String bedHm) {
        List<Map<String, Object>> A = WakeRule.normList(aRows), B = WakeRule.normList(bRows);
        Map<String, Object> gA = bedOf(aBed), gB = bedOf(bBed);
        boolean aLe = true, bLe = true;
        for (int k = 0; k < 7; k++) {
            String d = WakeRule.addDay(today, k);
            long x = maxW(d, bedHm, A, gA), y = maxW(d, bedHm, B, gB);
            if (x > y) aLe = false;
            if (y > x) bLe = false;
        }
        if (bLe) return pack(B, gB, "b");
        if (aLe) return pack(A, gA, "a");
        Set<String> ids = new HashSet<>(); for (Map<String, Object> y : B) ids.add((String) y.get("id"));
        List<Map<String, Object>> hop = new ArrayList<>(B);
        for (Map<String, Object> x : A) {
            Map<String, Object> y = null; for (Map<String, Object> z : B) if (z.get("id").equals(x.get("id"))) { y = z; break; }
            if (y == null) hop.add(x);
            else if (!Json.canon(x).equals(Json.canon(y))) {
                String xi = (String) x.get("id"), id = cut(xi, 37) + "-dt"; int k = 2;
                while (ids.contains(id)) id = cut(xi, 36) + "-d" + k++;
                ids.add(id); Map<String, Object> c = new LinkedHashMap<>(x); c.put("id", id); hop.add(c);
            }
        }
        if (hop.size() > WakeRule.ALARM_MAX) return maxW(today, bedHm, A, gA) < maxW(today, bedHm, B, gB) ? pack(A, gA, "a") : pack(B, gB, "b");
        Map<String, Object> g;
        if (Boolean.TRUE.equals(gA.get("bat")) && Boolean.TRUE.equals(gB.get("bat"))) {
            g = new LinkedHashMap<>(((String) gA.get("gio_day")).compareTo((String) gB.get("gio_day")) < 0 ? gA : gB);
            TreeSet<Long> t = new TreeSet<>(); for (Object d : (List<?>) gA.get("thu")) t.add((Long) d); for (Object d : (List<?>) gB.get("thu")) t.add((Long) d);
            g.put("thu", new ArrayList<Object>(t));
            g.put("bao_thuc_bat", Boolean.TRUE.equals(gA.get("bao_thuc_bat")) || Boolean.TRUE.equals(gB.get("bao_thuc_bat")));
            g.put("rung", Boolean.TRUE.equals(gA.get("rung")) || Boolean.TRUE.equals(gB.get("rung")));
        } else g = Boolean.TRUE.equals(gA.get("bat")) ? gA : gB;
        return pack(hop, g, "hop");
    }
    private static String cut(String s, int n) { return s.length() > n ? s.substring(0, n) : s; }

    private static Map<String, Object> get(List<?> rows, String id) { if (rows != null) for (Object r : rows) if (id.equals(idOf(r))) return obj(r); return null; }
    private static boolean on(Map<String, Object> s) { return s != null && Boolean.TRUE.equals(s.get("bat")) && s.get("ngay") instanceof String && ((String) s.get("ngay")).matches("\\d{4}-\\d{2}-\\d{2}"); }
    private static boolean hmOk(Map<String, Object> s) { return s != null && WakeRule.hm(s.get("gio")); }

    static List<Map<String, Object>> mergeNguSom(List<?> a, List<?> b) {
        Map<String, Object> ta = get(a, "trang_thai"), tb = get(b, "trang_thai"), da = get(a, "dem_ngu"), db = get(b, "dem_ngu");
        Map<String, Object> t = on(ta) && (!on(tb) || ((String) ta.get("ngay")).compareTo((String) tb.get("ngay")) > 0) ? ta : tb != null ? tb : ta;
        Map<String, Object> d = hmOk(da) && (!hmOk(db) || ((String) da.get("gio")).compareTo((String) db.get("gio")) < 0) ? da : db != null ? db : da;
        List<Map<String, Object>> o = new ArrayList<>();
        if (t != null) o.add(new LinkedHashMap<>(t));
        if (d != null) o.add(new LinkedHashMap<>(d));
        return o;
    }

    private static String sua(Map<String, Object> r) { Object s = r.get("sua_luc"); return s == null ? "" : String.valueOf(s); }
    static List<Map<String, Object>> mergeNewer(List<?> a, List<?> b) {
        TreeMap<String, Map<String, Object>> m = new TreeMap<>();
        if (b != null) for (Object r : b) m.put(idOf(r), obj(r));
        if (a != null) for (Object r : a) { Map<String, Object> o = m.get(idOf(r)), x = obj(r); if (o == null || sua(x).compareTo(sua(o)) > 0) m.put(idOf(r), x); }
        return new ArrayList<>(m.values());
    }

    static Map<String, Object> buocRow(String day, long n) { Map<String, Object> r = new LinkedHashMap<>(); r.put("id", day); r.put("buoc", n); return r; }
    private static long buocOf(Map<String, Object> r) { Object v = r == null ? null : r.get("buoc"); return v instanceof Number ? ((Number) v).longValue() : -1; }
    static List<Map<String, Object>> buocWindow(List<?> rows, String today) {
        String from = WakeRule.addDay(today, -BUOC_NGAY);
        TreeMap<String, Map<String, Object>> m = new TreeMap<>();
        if (rows != null) for (Object r : rows) { String id = idOf(r); if (id.matches("\\d{4}-\\d{2}-\\d{2}") && id.compareTo(from) >= 0 && id.compareTo(today) <= 0 && buocOf(obj(r)) >= 0) m.put(id, obj(r)); }
        return new ArrayList<>(m.values());
    }
    static List<Map<String, Object>> mergeMax(List<?> a, List<?> b) {
        TreeMap<String, Map<String, Object>> m = new TreeMap<>();
        if (b != null) for (Object r : b) m.put(idOf(r), obj(r));
        if (a != null) for (Object r : a) { Map<String, Object> o = m.get(idOf(r)), x = obj(r); if (o == null || buocOf(x) > buocOf(o)) m.put(idOf(r), x); }
        return new ArrayList<>(m.values());
    }
    static Map<String, Object> caiDatRow(Map<String, Object> giaoDien, String suaLuc) {
        Map<String, Object> r = new LinkedHashMap<>(); r.put("id", GIAO_DIEN); r.put("giao_dien", giaoDien); r.put("sua_luc", suaLuc); return r;
    }
    static List<Map<String, Object>> diff(List<Map<String, Object>> merged, List<?> other) {
        Map<String, String> o = new HashMap<>(); if (other != null) for (Object r : other) o.put(idOf(r), Json.canon(r));
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> r : merged) if (!Json.canon(r).equals(o.get(idOf(r)))) out.add(r);
        return out;
    }

    private static String str(Object o) { return o == null ? "" : o instanceof Long ? String.valueOf(o) : String.valueOf(o); }
    private static boolean truthy(Object o) { return o != null && !"".equals(o) && !Boolean.FALSE.equals(o); }
    static List<Map<String, Object>> lichFrom(Map<String, Object> cl) {
        List<Map<String, Object>> o = new ArrayList<>();
        if (cl == null) return o;
        Map<String, Object> ng = obj(cl.get("nguon")); Object at = ng == null ? null : ng.get("tkb_at");
        if (cl.get("buoi") instanceof List) for (Object x : (List<?>) cl.get("buoi")) {
            Map<String, Object> b = obj(x); if (b == null) continue;
            Map<String, Object> r = new LinkedHashMap<>();
            r.put("id", "hoc|" + str(b.get("bat_dau")) + "|" + str(b.get("mon"))); r.put("loai", "hoc"); r.put("ten", b.get("mon"));
            r.put("phong", b.get("phong") == null ? "" : b.get("phong")); r.put("bat_dau", b.get("bat_dau")); r.put("ket_thuc", b.get("ket_thuc"));
            r.put("xac_minh", !Boolean.FALSE.equals(b.get("tuan_xac_minh"))); r.put("sua_luc", at); o.add(r);
        }
        if (cl.get("thi") instanceof List) for (Object x : (List<?>) cl.get("thi")) {
            Map<String, Object> e = obj(x); if (e == null) continue;
            Map<String, Object> r = new LinkedHashMap<>();
            r.put("id", "thi|" + str(e.get("start")) + "|" + str(e.get("code"))); r.put("loai", "thi"); r.put("ten", truthy(e.get("name")) ? e.get("name") : e.get("code"));
            r.put("phong", e.get("room") == null ? "" : e.get("room")); r.put("bat_dau", e.get("start"));
            if (e.containsKey("end")) r.put("ket_thuc", e.get("end"));
            r.put("xac_minh", true); r.put("sua_luc", at); o.add(r);
        }
        return o;
    }
    static List<Map<String, Object>> viecFrom(Map<String, Object> td) {
        List<Map<String, Object>> o = new ArrayList<>();
        if (td == null || !(td.get("viec") instanceof List)) return o;
        for (Object x : (List<?>) td.get("viec")) {
            Map<String, Object> v = obj(x); if (v == null) continue;
            Map<String, Object> r = new LinkedHashMap<>();
            r.put("id", "viec|" + str(v.get("id"))); r.put("ngay", td.get("ngay")); r.put("ten", v.get("title")); r.put("han", v.get("due")); o.add(r);
        }
        return o;
    }

    static String bedHmOf(List<?> rows, String eve) {
        Map<String, Object> t = get(rows, "trang_thai"), d = get(rows, "dem_ngu");
        return WakeRule.bedFor(t, eve, d != null && WakeRule.hm(d.get("gio")) ? (String) d.get("gio") : "22:00");
    }
}
