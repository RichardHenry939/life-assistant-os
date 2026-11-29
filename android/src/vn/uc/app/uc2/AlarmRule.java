package vn.uc.app.uc2;

import java.util.List;

final class AlarmRule {
    static final String HEN_SOM_MAX = "06:30";

    static final class Item {
        final String id, gio, kieu, ngay; final int[] thu; final boolean bat;
        Item(String id, String gio, boolean bat, String kieu, int[] thu, String ngay) { this.id = id; this.gio = gio; this.bat = bat; this.kieu = kieu; this.thu = thu == null ? new int[0] : thu; this.ngay = ngay; }
    }

    static boolean applies(Item a, String date, int dow, boolean henSom) {
        if (!a.bat) return false;
        switch (a.kieu == null ? "" : a.kieu) {
            case "hang_ngay": return true;
            case "thu": for (int d : a.thu) if (d == dow) return true; return false;
            case "mot_lan": return date.equals(a.ngay);
            case "hen_som": return henSom && henSomOk(a.gio);
            default: return false;
        }
    }

    static boolean henSomOk(String gio) { return gio != null && gio.matches("\\d\\d:\\d\\d") && gio.compareTo(HEN_SOM_MAX) <= 0; }

    static boolean motLanExpired(Item a, String nowDate, String nowHm) {
        if (!"mot_lan".equals(a.kieu) || a.ngay == null) return false;
        int c = nowDate.compareTo(a.ngay);
        return c > 0 || (c == 0 && nowHm.compareTo(a.gio) >= 0);
    }

    static Item pick(List<Item> list, String date, int dow, boolean henSom) {
        Item best = null;
        for (Item a : list) if (applies(a, date, dow, henSom) && (best == null || a.gio.compareTo(best.gio) < 0)) best = a;
        return best;
    }
}
