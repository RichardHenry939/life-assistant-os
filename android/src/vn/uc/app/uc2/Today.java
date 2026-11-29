package vn.uc.app.uc2;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

final class Today {
    private static String s(Object o) { return o == null ? "" : String.valueOf(o); }
    private static String hmIn(Object iso, String date) { String x = s(iso); return x.startsWith(date) && x.length() >= 16 ? x.substring(11, 16) : null; }

    static int count(List<?> lich, List<?> viec, String date, String nowHm) { return items(lich, viec, date, nowHm).size(); }

    static List<String> items(List<?> lich, List<?> viec, String date, String nowHm) {
        List<String[]> ev = new ArrayList<>();
        if (lich != null) for (Object r : lich) {
            Map<String, Object> m = SyncRule.obj(r); if (m == null) continue;
            String st = hmIn(m.get("bat_dau"), date); if (st == null) continue;
            String en = hmIn(m.get("ket_thuc"), date);
            if ((en != null ? en : st).compareTo(nowHm) < 0) continue;
            boolean thi = "thi".equals(m.get("loai"));
            if (!thi && Boolean.FALSE.equals(m.get("xac_minh"))) continue;
            String ph = s(m.get("phong")).trim();
            ev.add(new String[] { st, st + " " + (thi ? "Thi " : "Học ") + s(m.get("ten")) + (ph.isEmpty() ? "" : " · " + ph) });
        }
        ev.sort((a, b) -> a[0].compareTo(b[0]));
        List<String> o = new ArrayList<>();
        for (String[] e : ev) o.add(e[1]);
        if (viec != null) for (Object r : viec) {
            Map<String, Object> m = SyncRule.obj(r); if (m == null || !date.equals(m.get("ngay"))) continue;
            String h = hmIn(m.get("han"), date);
            o.add("• " + s(m.get("ten")) + (h == null ? "" : " · hạn " + h));
        }
        return o;
    }

    static List<String> lines(List<?> lich, List<?> viec, String date, String nowHm, int max) {
        List<String> all = items(lich, viec, date, nowHm), o = new ArrayList<>();
        if (all.isEmpty()) { o.add("Hôm nay không còn việc."); return o; }
        if (all.size() <= max) return all;
        o.addAll(all.subList(0, max - 1));
        o.add("+" + (all.size() - max + 1) + " việc nữa");
        return o;
    }
}
