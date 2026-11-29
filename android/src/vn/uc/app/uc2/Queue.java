package vn.uc.app.uc2;

import java.util.ArrayList;
import java.util.List;
import java.util.function.Function;

final class Queue {
    static final int MAX_BODY = 1_000_000, MAX_ITEMS = 50;

    static String reason(String json, int count) {
        if (json.contains("\"mssv\"")) return "Việc này cần laptop đang bật (không lưu MSSV trên điện thoại).";
        if (java.util.regex.Pattern.compile("(?<![0-9])20[0-9]{6,7}(?![0-9])").matcher(json).find()) return "Tin có dãy số giống MSSV: chỉ gửi khi laptop bật, không lưu chờ trên điện thoại.";
        if (json.length() > MAX_BODY) return "Laptop không tới được; tệp lớn không xếp hàng được, thử lại khi laptop bật.";
        if (count >= MAX_ITEMS) return "Hàng chờ gửi đã đầy (" + MAX_ITEMS + " việc).";
        return "";
    }

    static boolean directOnly(String path) { return "/api/phone/wallet/giai-tri".equals(path); }

    static String reason(String path, String json, int count) {
        if (directOnly(path)) return "Giải trí cần máy tính (máy tính kiểm luật nới khoá). Bật máy tính rồi thử lại.";
        return reason(json, count);
    }

    static boolean keep(int code) { return code == 0; }

    static final long TTL = 24 * 3600_000L;
    static final int HET_HAN = -1;
    static boolean expired(long at, long now) { return at > 0 && now - at > TTL; }

    static final int BO_QUA_CAN_MAY_TINH = -2;

    static <T> Object[] flushSkipping(List<T> items, Function<T, String> pathOf, Function<T, Integer> send) {
        List<T> sendable = new ArrayList<>(), skipped = new ArrayList<>();
        for (T o : items) (directOnly(pathOf.apply(o)) ? skipped : sendable).add(o);
        Object[] r = flush(sendable, send);
        return new Object[]{ r[0], r[1], skipped };
    }

    static boolean needsComputer(String path) { return "/api/phone/chat".equals(path) || "/api/phone/ai/nhanh".equals(path); }

    static <T> Object[] flush(List<T> items, Function<T, Integer> send) {
        List<T> left = new ArrayList<>(); List<Integer> codes = new ArrayList<>();
        boolean stop = false;
        for (T o : items) {
            if (stop) { left.add(o); continue; }
            int code = send.apply(o);
            if (keep(code)) { left.add(o); stop = true; } else codes.add(code);
        }
        return new Object[]{ left, codes };
    }
}
