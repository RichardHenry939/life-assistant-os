package vn.uc.app.uc2;

/** Chạy bằng android\test\run.ps1 (JDK trên máy tính, không cần Android). */
public class LogicTest {
    static int fails = 0, passes = 0;
    static void check(boolean ok, String name) { if (ok) passes++; else { fails++; System.out.println("HONG: " + name); } }

    static int[] frame(int seed, int shift) {
        int[] g = new int[32 * 24];
        for (int y = 0; y < 24; y++) for (int x = 0; x < 32; x++) {
            int xx = (x + shift) % 32;
            g[y * 32 + x] = 60 + ((xx / 4 + y / 4 + seed) % 2) * 120;
        }
        return g;
    }
    static int[] flat(int v) { int[] g = new int[32 * 24]; java.util.Arrays.fill(g, v); return g; }
    static int[] brighter(int[] g, int d) { int[] o = g.clone(); for (int i = 0; i < o.length; i++) o[i] = Math.min(255, o[i] + d); return o; }

    /** 8 khung/giây; moving(s) quyết định giây s có đổi cảnh không. */
    static Motion feed(int seconds, java.util.function.IntPredicate moving) {
        Motion m = new Motion();
        long t = 0; int shift = 0;
        for (int s = 0; s < seconds; s++) for (int k = 0; k < 8; k++, t += 125) {
            if (moving.test(s)) shift += 4;
            m.add(t, frame(0, shift));
        }
        m.add(t, frame(0, shift + (moving.test(seconds - 1) ? 4 : 0)));
        return m;
    }

    public static void main(String[] a) {
        check(feed(61, s -> true).done(), "nhay lien 61 giay -> xong");
        check(!feed(50, s -> true).done(), "nhay 50 giay -> chua xong");
        check(feed(70, s -> s != 20).done(), "dung yen 1 giay duoc tha");
        Motion m2 = feed(70, s -> s != 20 && s != 21);
        check(!m2.done() && m2.seconds() < 60, "dung yen 2 giay -> dem lai");
        check(feed(0 + 40, s -> false).seconds() == 0, "dung yen -> 0 giay");

        Motion flick = new Motion(); long t = 0; int[] base = frame(0, 0);
        for (int i = 0; i < 8 * 65; i++, t += 125) flick.add(t, i % 2 == 0 ? base : brighter(base, 60));
        check(flick.seconds() == 0, "den nhap nhay (chi doi do sang) khong tinh");

        Motion dark = new Motion(); t = 0;
        for (int i = 0; i < 8 * 65; i++, t += 125) dark.add(t, flat(i % 2 == 0 ? 5 : 9));
        check(dark.seconds() == 0, "che ong kinh / toi khong tinh");

        Motion gap = new Motion(); t = 0; int sh = 0;
        for (int i = 0; i < 8 * 30; i++, t += 125) gap.add(t, frame(0, sh += 4));
        t += 5000;
        gap.add(t, frame(0, sh += 4));
        check(gap.seconds() == 0, "camera ngung gui khung 5 giay -> dem lai");

        Motion g1 = feed(70, s -> s != 20);
        check(g1.maxGap() == 1, "maxGap ghi 1 giay dung yen duoc tha");
        check(feed(70, s -> true).maxGap() == 0, "maxGap 0 khi nhay lien");

        long H = 3600_000L, M = 60_000L, mn = 100 * H, mx = mn + 2 * H;
        check(Sched.wake(true, "goi_day", 0, 0, 0, true) == Sched.LOUD, "online goi_day -> man chiem (khong phai chuong)");
        check(Sched.wake(true, "mo_som", 0, 0, 0, false) == Sched.SILENT, "online mo_som -> im lang");
        check(Sched.wake(true, "xong", mx + 1, mn, mx, false) == Sched.NONE && Sched.wake(true, "ngu", 0, mn, mx, false) == Sched.NONE, "online xong/ngu -> khong hien");
        check(Sched.wake(false, "", mn - 1, mn, mx, false) == Sched.NONE, "offline truoc gio toi thieu -> khong");
        check(Sched.wake(false, "", mn + 1, mn, mx, false) == Sched.SILENT, "offline trong khung -> im lang");
        check(Sched.wake(false, "", mx + 1, mn, mx, false) == Sched.LOUD, "offline qua gio toi da -> man chiem");
        check(Sched.wake(false, "", mx + 1, mn, mx, true) == Sched.NONE, "offline da chung minh -> khong");
        check(Sched.wake(false, "", mn + 13 * H, mn, mx, false) == Sched.NONE, "khung luu cu hon 12 gio -> bo");

        long st = 200 * H, nh = st - 25 * M, kh = nh - 15 * M;
        check(Sched.punctual(true, false, kh - 1, kh, nh, st, false) == Sched.P_NONE, "truoc moc khoa -> khong");
        check(Sched.punctual(true, true, kh + 1, kh, nh, st, false) == Sched.P_PREP, "sau moc khoa truoc moc nhac -> chuan bi");
        check(Sched.punctual(true, true, nh + 1, kh, nh, st, false) == Sched.P_GO, "sau moc nhac -> di ngay");
        check(Sched.punctual(true, true, nh + 1, kh, nh, st, true) == Sched.P_NONE, "da thay di chuyen -> thoi");
        check(Sched.punctual(true, false, st + 1, kh, nh, st, false) == Sched.P_NONE && Sched.punctual(true, true, st + 1, kh, nh, st, false) == Sched.P_GO, "qua gio hen: chi hien khi may chu con giu khoa");
        check(Sched.punctual(false, true, nh + 1, kh, nh, st, false) == Sched.P_NONE, "mat may chu -> khong tu hien");
        check(!Sched.locNeed(kh - 31 * M, kh, st, false) && Sched.locNeed(kh - 29 * M, kh, st, false) && Sched.locNeed(st + 29 * M, kh, st, false) && !Sched.locNeed(st + 31 * M, kh, st, false), "chi gui vi tri quanh cuoc hen");
        check(Sched.locNeed(0, 0, 0, true) && !Sched.locNeed(5 * H, 0, 0, false), "dang khoa -> gui vi tri; khong hen -> khong");
        check(Sched.dueLocation(true, 60_000, 0, 60) && !Sched.dueLocation(true, 30_000, 0, 60) && !Sched.dueLocation(false, 1 << 30, 0, 60), "nhip gui vi tri");
        check(Sched.dueLocation(true, 29_000, 0, 5) == true && Sched.dueLocation(true, 20_000, 0, 5) == false, "nhip vi tri toi thieu 30 giay");
        check(Sched.sleepMs(false, false, 0) == 300_000 && Sched.sleepMs(true, false, 0) == 60_000 && Sched.sleepMs(true, true, 30) == 30_000, "nhip hoi may chu");

        // lỗi camera 28/11: chỉ có người đứng yên trước camera không được đếm
        {
            java.util.Random rnd = new java.util.Random(7); int[] sc = frame(0, 0);
            Motion still = new Motion(); long tt = 0;
            for (int i = 0; i < 8 * 70; i++, tt += 125) { int[] f = sc.clone(); for (int k = 0; k < f.length; k++) f[k] = Math.max(0, Math.min(255, f[k] + rnd.nextInt(37) - 18)); still.add(tt, f); }
            check(still.seconds() == 0, "nguoi dung yen + nhieu cam bien -> khong dem");
            Motion head = new Motion(); tt = 0;
            for (int i = 0; i < 8 * 70; i++, tt += 125) { int[] f = sc.clone(); if (i % 2 == 0) for (int y = 2; y < 6; y++) for (int x = 12; x < 20; x++) f[y * 32 + x] = 255 - f[y * 32 + x]; head.add(tt, f); }
            check(head.seconds() == 0, "chi cu dong nho (dau, ~4% khung) -> khong dem");
            Motion half = feed(45, s -> s < 30);
            check(!half.done() && half.seconds() == 0, "nhay 30 giay roi dung 15 giay -> dem lai, khong dat");
        }
        {   // buổi học chưa xác minh tuần (loại 2) không dùng cho "Học kế tiếp"
            java.util.List<float[]> sp = new java.util.ArrayList<>();
            sp.add(new float[]{9f, 11f, 2}); sp.add(new float[]{13f, 15f, 0}); sp.add(new float[]{8f, 8.5f, 0});
            float[] nx = Sched.nextSpan(sp, 8.75f);
            check(nx != null && nx[0] == 13f, "buoi chua xac minh tuan bi bo qua khi chon buoi ke tiep");
            java.util.List<float[]> only = new java.util.ArrayList<>(); only.add(new float[]{9f, 11f, 2});
            check(Sched.nextSpan(only, 8f) == null, "chi co buoi chua xac minh -> khong co buoi ke tiep");
        }
        {   // luật lặp báo thức (thu: 1=T2 … 7=CN)
            AlarmRule.Item cuoiTuan = new AlarmRule.Item("a1", "08:00", true, "thu", new int[]{6, 7}, null);
            AlarmRule.Item ngayHoc = new AlarmRule.Item("a2", "07:00", true, "thu", new int[]{1, 2, 3, 4, 5}, null);
            AlarmRule.Item hen = new AlarmRule.Item("a3", "06:00", true, "hen_som", null, null);
            java.util.List<AlarmRule.Item> mac = java.util.Arrays.asList(cuoiTuan, ngayHoc, hen);
            check(AlarmRule.applies(cuoiTuan, "2026-11-28", 6, false) && !AlarmRule.applies(cuoiTuan, "2026-11-30", 1, false), "thu: T7 ap, T2 khong");
            check(AlarmRule.pick(mac, "2026-11-30", 1, false) == ngayHoc, "T2 khong hen som -> 07:00");
            check(AlarmRule.pick(mac, "2026-11-30", 1, true) == hen, "T2 co hen truoc 7h -> 06:00 (som nhat)");
            check(AlarmRule.pick(mac, "2026-11-29", 7, false) == cuoiTuan, "CN -> 08:00");
            AlarmRule.Item hen2 = new AlarmRule.Item("a4", "06:45", true, "hen_som", null, null);
            check(!AlarmRule.applies(hen2, "2026-11-30", 1, true) && !AlarmRule.henSomOk("06:31") && AlarmRule.henSomOk("06:30"), "hen_som qua 06:30 -> khong ap");
            check(!AlarmRule.applies(hen, "2026-11-30", 1, false), "hen_som ngay khong co hen (hoac chi co buoi chua xac minh) -> khong ap");
            AlarmRule.Item once = new AlarmRule.Item("a5", "05:30", true, "mot_lan", null, "2026-11-29");
            check(AlarmRule.applies(once, "2026-11-29", 7, false) && !AlarmRule.applies(once, "2026-11-30", 1, false), "mot_lan chi ap dung ngay");
            check(!AlarmRule.motLanExpired(once, "2026-11-29", "05:29") && AlarmRule.motLanExpired(once, "2026-11-29", "05:30") && AlarmRule.motLanExpired(once, "2026-11-30", "00:00"), "mot_lan qua gio thi het");
            check(AlarmRule.applies(new AlarmRule.Item("a6", "06:10", true, "hang_ngay", null, null), "2026-11-30", 1, false), "hang_ngay ap moi ngay");
            check(!AlarmRule.applies(new AlarmRule.Item("a7", "06:10", false, "hang_ngay", null, null), "2026-11-30", 1, false), "bao thuc tat -> khong ap");
        }
        {   // tập trung khi laptop tắt (FocusOff)
            check(Sched.focusBlocks(24) == 0 && Sched.focusBlocks(25) == 1 && Sched.focusBlocks(55) == 2, "khoi 25 phut tron");
            check(Sched.focusPhase(0) && Sched.focusPhase(1499) && !Sched.focusPhase(1500) && Sched.focusPhase(1800), "pha 25 tap trung + 5 nghi");
            check(!Sched.focusCheck(4).isEmpty() && Sched.focusCheck(50).isEmpty() && !Sched.focusCheck(481).isEmpty(), "tong 5..480 phut");
        }
        {   // lỗi 2.0.1: reo to lặp mỗi phút / tắt rồi reo lại ngay -> mỗi chuong_id chỉ reo 1 lần dù Guard chạy nhiều lượt
            String played = ""; int rings = 0;
            for (int minute = 0; minute < 30; minute++) {
                String key = Sched.ringKey(true, "to", "2026-11-28|qua_max", mx + minute * 60_000L, mn, mx, false);
                if (Sched.ringNow(key, played)) { played = key; rings++; }
            }
            check(rings == 1, "30 luot Guard cung chuong_id -> reo dung 1 lan");
            check(Sched.ringKey(true, "to", "2026-11-28|qua_max", mx + 31 * 60_000L, mn, mx, true) == null, "chung minh xong -> khong reo lai");
            check(Sched.ringNow("2026-11-29|qua_max", played), "ngay moi (chuong_id moi) -> reo lai duoc");
        }
        // hàng đợi thao tác ghi (Queue)
        check(Queue.reason("{\"bat\":true}", 0).isEmpty(), "hang doi: than nho xep duoc");
        check(!Queue.reason("{\"mssv\":\"x\"}", 0).isEmpty(), "hang doi: co mssv khong xep");
        check(!Queue.reason("{}", Queue.MAX_ITEMS).isEmpty(), "hang doi: day thi tu choi");
        check(!Queue.reason("{\"b\":\"" + "a".repeat(Queue.MAX_BODY) + "\"}", 0).isEmpty(), "hang doi: than lon khong xep");
        check(!Queue.reason("{\"text\":\"ma 20221234 nhe\"}", 0).isEmpty() && Queue.reason("{\"text\":\"ngay 2026-11-30\"}", 0).isEmpty(), "hang doi: chuoi giong MSSV khong xep");
        check(Queue.keep(0) && !Queue.keep(200) && !Queue.keep(501) && !Queue.keep(404) && !Queue.keep(401), "hang doi: chi giu loi mang");
        {
            java.util.List<String> q = java.util.Arrays.asList("a", "b", "c");
            java.util.Map<String, Integer> codes = new java.util.HashMap<>(); codes.put("a", 200); codes.put("b", 0); codes.put("c", 200);
            java.util.List<String> sent = new java.util.ArrayList<>();
            Object[] r = Queue.flush(q, s -> { sent.add(s); return codes.get(s); });
            check(r[0].equals(java.util.Arrays.asList("b", "c")) && sent.equals(java.util.Arrays.asList("a", "b")), "hang doi: loi mang dung lai, giu thu tu");
            codes.put("b", 501);
            Object[] r2 = Queue.flush(q, s -> codes.get(s));
            check(((java.util.List<?>) r2[0]).isEmpty() && r2[1].equals(java.util.Arrays.asList(200, 501, 200)), "hang doi: 501 bo khoi hang, khong gui lai");
        }
        // luật chuông (chủ 28/11): im mặc định, to MỘT lần theo chuong_id; mất máy chủ: > maxWake, một lần mỗi khung
        check(Sched.wake(false, "", mx, mn, mx, false) == Sched.SILENT, "offline dung moc max -> van im (chua qua)");
        check(Sched.ringKey(true, null, null, mx + 1, mn, mx, false) == null, "may chu cu khong co truong chuong -> im");
        check(Sched.ringKey(true, "im_lang", null, mx + 1, mn, mx, false) == null, "chuong im_lang -> im");
        check("2026-11-28|qua_max".equals(Sched.ringKey(true, "to", "2026-11-28|qua_max", mx + 1, mn, mx, false)), "chuong to -> khoa = chuong_id");
        check(Sched.ringKey(true, "to", "", mx + 1, mn, mx, false) == null, "chuong to thieu id -> im");
        check(Sched.ringKey(true, "to", "x", mx + 1, mn, mx, true) == null, "da chung minh -> im");
        check(Sched.ringNow("k1", "") && !Sched.ringNow("k1", "k1") && Sched.ringNow("k2", "k1") && !Sched.ringNow(null, ""), "reo mot lan moi khoa");
        check(Sched.ringKey(false, null, null, mx, mn, mx, false) == null, "offline dung moc max -> khong reo");
        String ko = Sched.ringKey(false, null, null, mx + 1, mn, mx, false);
        check(ko != null && ko.equals(Sched.ringKey(false, null, null, mx + 30 * 60_000L, mn, mx, false)), "offline qua max -> cung mot khoa ca khung (mot lan)");
        check(Sched.ringKey(false, null, null, mn + 1, mn, mx, false) == null, "offline trong khung -> im");
        System.out.println("dat " + passes + ", hong " + fails);
        if (fails > 0) System.exit(1);
    }
}
