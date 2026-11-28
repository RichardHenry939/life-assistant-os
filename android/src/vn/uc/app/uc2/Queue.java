package vn.uc.app.uc2;

import java.util.ArrayList;
import java.util.List;
import java.util.function.Function;

/** Luật hàng đợi thao tác ghi (thuần Java, test được trên máy tính): xếp được không, gửi lại thế nào. */
final class Queue {
    static final int MAX_BODY = 1_000_000, MAX_ITEMS = 50;

    /** "" = được xếp hàng; ngược lại là lý do từ chối. */
    static String reason(String json, int count) {
        // MSSV không bao giờ lưu trên điện thoại: thao tác có MSSV phải gửi ngay.
        if (json.contains("\"mssv\"")) return "Việc này cần laptop đang bật (không lưu MSSV trên điện thoại).";
        // Tin tự do (trò chuyện) có chuỗi giống MSSV (8–9 chữ số bắt đầu bằng 20) cũng không lưu xuống máy.
        if (java.util.regex.Pattern.compile("(?<![0-9])20[0-9]{6,7}(?![0-9])").matcher(json).find()) return "Tin có dãy số giống MSSV: chỉ gửi khi laptop bật, không lưu chờ trên điện thoại.";
        // Không xếp hàng thân lớn (tải file): SharedPreferences giữ cả hàng trong bộ nhớ.
        if (json.length() > MAX_BODY) return "Laptop không tới được; tệp lớn không xếp hàng được, thử lại khi laptop bật.";
        if (count >= MAX_ITEMS) return "Hàng chờ gửi đã đầy (" + MAX_ITEMS + " việc).";
        return "";
    }

    /** Chỉ lỗi mạng (mã 0) mới giữ lại để gửi sau; máy chủ đã trả lời (kể cả 4xx/501) thì bỏ khỏi hàng. */
    static boolean keep(int code) { return code == 0; }

    /** Gửi lần lượt theo thứ tự; gặp việc đầu tiên còn lỗi mạng thì dừng, giữ nó và mọi việc sau. Trả {còn lại, mã từng việc đã gửi}. */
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
