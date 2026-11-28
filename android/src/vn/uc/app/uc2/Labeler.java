package vn.uc.app.uc2;

import android.graphics.Bitmap;

import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.label.ImageLabel;
import com.google.mlkit.vision.label.ImageLabeler;
import com.google.mlkit.vision.label.ImageLabeling;
import com.google.mlkit.vision.label.defaults.ImageLabelerOptions;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.List;

/** Gắn nhãn ảnh TRÊN MÁY bằng ML Kit (mô hình đóng gói sẵn trong APK, không cần mạng / Google Play services).
 *  Chỉ trả tên nhãn + độ tin cậy; ảnh không rời máy. Máy chủ (wake.mjs) mới là bên quyết định đúng / sai. */
final class Labeler {
    interface Done { void on(String json); }

    // Ngưỡng thấp hơn ngưỡng máy chủ (0.6) để còn hiện "đang thấy gì" cho người dùng chỉnh góc chụp.
    static final float MIN_CONF = 0.5f;
    static final int MAX_LABELS = 10;
    private static ImageLabeler client;

    private static synchronized ImageLabeler client() {
        if (client == null) client = ImageLabeling.getClient(new ImageLabelerOptions.Builder().setConfidenceThreshold(MIN_CONF).build());
        return client;
    }

    static void run(Bitmap b, Done d) {
        try {
            client().process(InputImage.fromBitmap(b, 0))
                .addOnSuccessListener(list -> d.on(json(list)))
                .addOnFailureListener(e -> d.on(err(String.valueOf(e.getMessage()))));
        } catch (Exception e) { d.on(err(String.valueOf(e))); }
    }

    /** Khuôn đúng như wake.mjs kiểm: {labels:[{label, conf}]} (nhãn tiếng Anh của ML Kit, xếp theo độ tin cậy giảm dần). */
    private static String json(List<ImageLabel> list) {
        JSONArray a = new JSONArray();
        try {
            java.util.ArrayList<ImageLabel> s = new java.util.ArrayList<>(list);
            s.sort((x, y) -> Float.compare(y.getConfidence(), x.getConfidence()));
            for (ImageLabel l : s) {
                if (a.length() >= MAX_LABELS) break;
                a.put(new JSONObject().put("label", l.getText()).put("conf", Math.round(l.getConfidence() * 1000) / 1000.0));
            }
            return new JSONObject().put("labels", a).toString();
        } catch (Exception e) { return err(String.valueOf(e)); }
    }

    private static String err(String m) {
        try { return new JSONObject().put("error", m).toString(); } catch (Exception e) { return "{\"error\":\"?\"}"; }
    }
}
