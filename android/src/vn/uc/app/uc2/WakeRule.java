package vn.uc.app.uc2;

import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeSet;

final class WakeRule {
    static final String MORNING_END = "12:00", NIGHT_END = "06:00", EARLY_SHIFT = "06:45", HEN_SOM_TRUOC = "07:00", HEN_SOM_TOI_DA = "06:30";
    static final String GN_ID = "gio_ngu", GN_DAY_TU = "05:00", GN_DAY_DEN = "08:00", EARLY_HM = "21:00";
    static final int MIN_SLEEP_H = 5, ALARM_MAX = 10;
    static final ZoneOffset VN = ZoneOffset.ofHours(7);
    private static final DateTimeFormatter ISO = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss'+07:00'");
    private static final List<String> LAP = Arrays.asList("thu", "mot_lan", "hang_ngay", "hen_som"), AM_NGUON = Arrays.asList("may", "tep", "tat");

    static boolean hm(Object o) { return o instanceof String && ((String) o).matches("([01]\\d|2[0-3]):[0-5]\\d"); }
    static OffsetDateTime at(String day, String hm) { return OffsetDateTime.parse(day + "T" + hm + ":00+07:00"); }
    static String iso(OffsetDateTime t) { return t.withOffsetSameInstant(VN).format(ISO); }
    static String iso(long ms) { return iso(Instant.ofEpochMilli(ms).atOffset(VN)); }
    static long ms(String iso) { return OffsetDateTime.parse(iso).toInstant().toEpochMilli(); }
    static String addDay(String day, int n) { return LocalDate.parse(day).plusDays(n).toString(); }
    static String dayOf(long ms) { return iso(ms).substring(0, 10); }
    static String hmOf(long ms) { return iso(ms).substring(11, 16); }
    static int isoWd(String day) { return LocalDate.parse(day).getDayOfWeek().getValue(); }
    private static Map<String, Object> err(String ma) { Map<String, Object> m = new LinkedHashMap<>(); m.put("loi", true); m.put("ma", ma); return m; }
    static boolean isErr(Map<String, Object> m) { return m == null || m.containsKey("loi"); }
    private static String trim(Object o, int max) {
        String s = o == null ? "" : String.valueOf(o); int a = 0, b = s.length();
        while (a < b && (Character.isWhitespace(s.charAt(a)) || Character.isSpaceChar(s.charAt(a)) || s.charAt(a) == '﻿')) a++;
        while (b > a && (Character.isWhitespace(s.charAt(b - 1)) || Character.isSpaceChar(s.charAt(b - 1)) || s.charAt(b - 1) == '﻿')) b--;
        s = s.substring(a, b); return s.length() > max ? s.substring(0, max) : s;
    }
    private static List<Object> days(Object t, int lo, int hi) {
        if (!(t instanceof List) || ((List<?>) t).isEmpty()) return null;
        TreeSet<Long> set = new TreeSet<>();
        for (Object d : (List<?>) t) { if (!(d instanceof Long) || (Long) d < lo || (Long) d > hi) return null; set.add((Long) d); }
        return new ArrayList<>(set);
    }
    @SuppressWarnings("unchecked") private static Map<String, Object> obj(Object o) { return o instanceof Map ? (Map<String, Object>) o : null; }

    private static Map<String, Object> am(Map<String, Object> a, String[] e) {
        Map<String, Object> m = obj(a.get("am")); if (m == null) m = new LinkedHashMap<>();
        Object ng = m.get("nguon"), b = m.get("bat");
        if (m.containsKey("nguon") && !AM_NGUON.contains(ng)) { e[0] = "nguon"; return null; }
        if (m.containsKey("bat") && !(b instanceof Boolean)) { e[0] = "bat"; return null; }
        String nguon = ng == null ? "may" : (String) ng, ten = trim(m.get("ten") == null ? "Homecoming" : m.get("ten"), 80);
        Map<String, Object> o = new LinkedHashMap<>();
        o.put("ten", ten.isEmpty() ? "Homecoming" : ten); o.put("nguon", nguon); o.put("bat", "tat".equals(nguon) ? false : b == null ? true : b);
        return o;
    }

    static Map<String, Object> normAlarm(Object raw, int i) {
        Map<String, Object> a = obj(raw);
        if (a == null) return err(null);
        Object g = a.get("gio");
        if (!hm(g) || ((String) g).compareTo(MORNING_END) >= 0) return err(null);
        if (!(a.get("bat") instanceof Boolean)) return err(null);
        Map<String, Object> lap = new LinkedHashMap<>();
        Object lapRaw = a.get("lap");
        if (!a.containsKey("lap") && a.get("thu") instanceof List) {
            List<Object> t = days(a.get("thu"), 0, 6);
            if (t == null) return err(null);
            TreeSet<Long> s = new TreeSet<>(); for (Object d : t) s.add((Long) d == 0 ? 7L : (Long) d);
            lap.put("kieu", "thu"); lap.put("thu", new ArrayList<Object>(s));
        } else {
            Map<String, Object> l = obj(lapRaw);
            Object k0 = l == null ? null : l.get("kieu");
            String k = "hen_truoc_7h".equals(k0) ? "hen_som" : k0 instanceof String ? (String) k0 : null;
            if (!LAP.contains(k)) return err(null);
            if (k.equals("thu")) { List<Object> t = days(l.get("thu"), 1, 7); if (t == null) return err(null); lap.put("kieu", "thu"); lap.put("thu", t); }
            else if (k.equals("mot_lan")) { Object n = l.get("ngay"); if (!(n instanceof String) || !((String) n).matches("\\d{4}-\\d{2}-\\d{2}")) return err(null); lap.put("kieu", k); lap.put("ngay", n); }
            else lap.put("kieu", k);
            if (k.equals("hen_som") && ((String) g).compareTo(HEN_SOM_TOI_DA) > 0) return err("hen_som_qua_0630");
        }
        String id = a.containsKey("id") ? String.valueOf(a.get("id")) : "bt-" + (i + 1);
        if (!id.matches("[A-Za-z0-9_-]{1,40}")) return err(null);
        String[] e = new String[1];
        Map<String, Object> am = am(a, e);
        if (am == null) return err(null);
        if (a.containsKey("rung") && !(a.get("rung") instanceof Boolean)) return err(null);
        Map<String, Object> o = new LinkedHashMap<>();
        o.put("id", id); o.put("gio", g); o.put("ten", trim(a.get("ten"), 60)); o.put("bat", a.get("bat"));
        o.put("rung", a.get("rung") == null ? true : a.get("rung")); o.put("lap", lap); o.put("am", am);
        return o;
    }

    static Map<String, Object> normBed(Object raw) {
        Map<String, Object> g = obj(raw);
        if (g == null) return err("sai_khuon");
        Object d = g.get("gio_day");
        if (!hm(d) || ((String) d).compareTo(GN_DAY_TU) < 0 || ((String) d).compareTo(GN_DAY_DEN) > 0) return err("gio_day_ngoai_khung");
        if (!(g.get("bat") instanceof Boolean)) return err("sai_khuon");
        List<Object> t = days(g.get("thu"), 1, 7);
        if (t == null) return err("sai_khuon");
        if (g.containsKey("rung") && !(g.get("rung") instanceof Boolean)) return err("sai_khuon");
        if (g.containsKey("bao_thuc_bat") && !(g.get("bao_thuc_bat") instanceof Boolean)) return err("sai_khuon");
        Map<String, Object> am = am(g, new String[1]);
        if (am == null) return err("sai_khuon");
        Map<String, Object> o = new LinkedHashMap<>();
        o.put("bat", g.get("bat")); o.put("gio_day", d); o.put("thu", t);
        o.put("bao_thuc_bat", g.get("bao_thuc_bat") == null ? true : g.get("bao_thuc_bat")); o.put("rung", g.get("rung") == null ? true : g.get("rung")); o.put("am", am);
        return o;
    }

    static List<Map<String, Object>> normList(List<?> list) {
        List<Map<String, Object>> o = new ArrayList<>();
        if (list != null) for (int i = 0; i < list.size(); i++) { Map<String, Object> x = normAlarm(list.get(i), i); if (!isErr(x)) o.add(x); }
        return o;
    }

    @SuppressWarnings("unchecked")
    private static boolean applies(Map<String, Object> a, String date, boolean henSom) {
        if (!Boolean.TRUE.equals(a.get("bat"))) return false;
        Map<String, Object> l = (Map<String, Object>) a.get("lap"); String k = (String) l.get("kieu");
        switch (k) {
            case "hang_ngay": return true;
            case "thu": return ((List<Object>) l.get("thu")).contains((long) isoWd(date));
            case "mot_lan": return date.equals(l.get("ngay"));
            case "hen_som": return henSom;
            default: return false;
        }
    }
    static Map<String, Object> pick(String date, List<?> alarms, boolean henSom) {
        Map<String, Object> best = null;
        for (Map<String, Object> a : normList(alarms)) if (applies(a, date, henSom) && (best == null || ((String) a.get("gio")).compareTo((String) best.get("gio")) < 0)) best = a;
        return best;
    }

    static final class Ev { final String start; final boolean xacMinh; Ev(String s, boolean x) { start = s; xacMinh = x; } }
    static boolean henSomOf(List<Ev> morning) {
        if (morning != null) for (Ev e : morning) if (e.xacMinh && hm(e.start) && e.start.compareTo(HEN_SOM_TRUOC) < 0) return true;
        return false;
    }

    static final class Win { String date, bedtime, minWake, maxWake, lyDo, baoThuc, gio; Map<String, Object> alarm; }

    static String bedtimeOf(String eve, String setting) {
        boolean temp = at(eve, "21:30").toInstant().toEpochMilli() < ms("2026-11-27T05:00:00+07:00");
        String s = temp ? "21:30" : "22:00";
        return s.compareTo(setting) < 0 ? s : setting;
    }

    static Win wakeWindow(String date, String bedHm, List<Ev> morning, String alarm) {
        String eve = addDay(date, -1), bed = bedtimeOf(eve, bedHm == null ? "22:00" : bedHm);
        Ev first = null;
        if (morning != null) for (Ev e : morning) if (hm(e.start) && e.start.compareTo(MORNING_END) < 0 && (first == null || e.start.compareTo(first.start) < 0)) first = e;
        int wd = isoWd(date); boolean weekend = wd >= 6;
        int maxH; String why;
        if (first != null && first.start.compareTo(EARLY_SHIFT) <= 0) { maxH = 6; why = "ca_sang_645"; }
        else if (first != null) { maxH = weekend ? 8 : 7; why = "co_lich_sang"; }
        else if (weekend) { maxH = 8; why = "cuoi_tuan_khong_lich_sang"; }
        else { maxH = 7; why = "ngay_thuong_khong_hoc_sang"; }
        OffsetDateTime bedAt = at(eve, bed), minAt = at(date, String.format("%02d:00", MIN_SLEEP_H)), maxAt = at(date, String.format("%02d:00", maxH));
        if (why.equals("co_lich_sang")) { OffsetDateTime t = at(date, first.start).minusHours(1); if (t.isBefore(maxAt)) maxAt = t; }
        Win w = new Win();
        if (hm(alarm)) {
            OffsetDateTime a = at(date, alarm);
            if (a.isAfter(bedAt)) { w.gio = alarm; maxAt = a; if (a.isBefore(minAt)) minAt = a; }
        }
        w.date = date; w.bedtime = iso(bedAt); w.minWake = iso(minAt); w.maxWake = iso(maxAt); w.lyDo = why; w.baoThuc = w.gio;
        return w;
    }

    static Map<String, Object> bedAsAlarm(Map<String, Object> g) {
        if (g == null || !Boolean.TRUE.equals(g.get("bat"))) return null;
        Map<String, Object> a = new LinkedHashMap<>(), lap = new LinkedHashMap<>();
        lap.put("kieu", "thu"); lap.put("thu", g.get("thu"));
        a.put("id", GN_ID); a.put("gio", g.get("gio_day")); a.put("ten", "Giờ ngủ"); a.put("bat", true);
        if (g.get("rung") != null) a.put("rung", g.get("rung"));
        if (g.get("am") != null) a.put("am", g.get("am"));
        a.put("lap", lap);
        return a;
    }

    static Win khung(String date, String bedHm, List<Ev> morning, List<?> alarms, Map<String, Object> bed) {
        List<Object> all = new ArrayList<>(); Map<String, Object> b = bedAsAlarm(bed); if (b != null) all.add(b);
        if (alarms != null) all.addAll(alarms);
        Map<String, Object> a = pick(date, all, henSomOf(morning));
        Win w = wakeWindow(date, bedHm, morning, a == null ? null : (String) a.get("gio"));
        if (w.gio != null && a != null) { w.baoThuc = (String) a.get("id"); w.alarm = a; }
        return w;
    }

    static final class Tone { final String id, ten; final boolean tat; Tone(String id, String ten, boolean tat) { this.id = id; this.ten = ten; this.tat = tat; } }
    static Tone toneOf(Win w) {
        Map<String, Object> a = w == null ? null : w.alarm;
        if (a == null || !(a.get("id") instanceof String) || ((String) a.get("id")).isEmpty()) return null;
        Map<String, Object> am = obj(a.get("am"));
        boolean tat = am != null && (Boolean.FALSE.equals(am.get("bat")) || "tat".equals(am.get("nguon")));
        Object ten = am == null ? null : am.get("ten");
        return new Tone((String) a.get("id"), ten instanceof String && !((String) ten).isEmpty() ? (String) ten : "Homecoming", tat);
    }

    static Win giuMocCu(Win w, Win old, String luc) {
        if (old == null || luc == null || ms(w.bedtime) > ms(luc)) return w;
        return ms(old.maxWake) < ms(w.maxWake) ? old : w;
    }
    static int muonHon(List<String> a, List<String> b) { for (int k = 0; k < a.size(); k++) if (ms(b.get(k)) > ms(a.get(k))) return k; return -1; }
    static boolean trongKhungDem(String hm, String bedHm) { return hm.compareTo(NIGHT_END) < 0 || hm.compareTo(bedHm) >= 0; }
    static String bedFor(Map<String, Object> st, String eve, String base) {
        boolean valid = st != null && Boolean.TRUE.equals(st.get("bat")) && st.get("ngay") instanceof String && ((String) st.get("ngay")).matches("\\d{4}-\\d{2}-\\d{2}");
        return valid && eve.equals(st.get("ngay")) ? (EARLY_HM.compareTo(base) < 0 ? EARLY_HM : base) : base;
    }
}
