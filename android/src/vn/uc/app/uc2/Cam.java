package vn.uc.app.uc2;

import android.content.Context;
import android.graphics.SurfaceTexture;
import android.hardware.camera2.CameraCaptureSession;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraDevice;
import android.hardware.camera2.CameraManager;
import android.hardware.camera2.CaptureRequest;
import android.hardware.camera2.params.StreamConfigurationMap;
import android.os.Handler;
import android.os.HandlerThread;
import android.util.Size;
import android.view.Surface;
import android.view.TextureView;

import java.util.Collections;

/** Xem trước camera lên TextureView (Camera2 gốc, không AndroidX). Ảnh chụp / khung đo chuyển động lấy bằng
 *  TextureView.getBitmap nên chỉ cần một luồng ra. */
final class Cam {
    private final TextureView tv;
    private CameraDevice dev;
    private CameraCaptureSession ses;
    private HandlerThread th;
    private volatile boolean closed = true;

    Cam(TextureView tv) { this.tv = tv; }

    void open(Context c, boolean front) {
        close();
        closed = false;
        th = new HandlerThread("uc2-cam");
        th.start();
        Handler h = new Handler(th.getLooper());
        if (tv.isAvailable()) start(c, front, h);
        else tv.setSurfaceTextureListener(new TextureView.SurfaceTextureListener() {
            @Override public void onSurfaceTextureAvailable(SurfaceTexture s, int w, int hh) { start(c, front, h); }
            @Override public void onSurfaceTextureSizeChanged(SurfaceTexture s, int w, int hh) { }
            @Override public boolean onSurfaceTextureDestroyed(SurfaceTexture s) { close(); return true; }
            @Override public void onSurfaceTextureUpdated(SurfaceTexture s) { }
        });
    }

    @SuppressWarnings({"MissingPermission", "deprecation"})
    private void start(Context c, boolean front, Handler h) {
        if (closed) return;
        try {
            CameraManager m = c.getSystemService(CameraManager.class);
            String id = pick(m, front);
            if (id == null) return;
            Size s = size(m, id);
            SurfaceTexture st = tv.getSurfaceTexture();
            st.setDefaultBufferSize(s.getWidth(), s.getHeight());
            Surface sf = new Surface(st);
            m.openCamera(id, new CameraDevice.StateCallback() {
                @Override public void onOpened(CameraDevice d) {
                    // close() có thể đã chạy trước khi máy ảnh mở xong -> đóng ngay, không giữ camera.
                    if (closed) { d.close(); return; }
                    dev = d;
                    try {
                        CaptureRequest.Builder b = d.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW);
                        b.addTarget(sf);
                        d.createCaptureSession(Collections.singletonList(sf), new CameraCaptureSession.StateCallback() {
                            @Override public void onConfigured(CameraCaptureSession x) {
                                if (closed) { x.close(); return; }
                                ses = x;
                                try { x.setRepeatingRequest(b.build(), null, h); } catch (Exception e) { android.util.Log.w("UC2CAM", "repeat " + e); }
                            }
                            @Override public void onConfigureFailed(CameraCaptureSession x) { android.util.Log.w("UC2CAM", "config"); }
                        }, h);
                    } catch (Exception e) { android.util.Log.w("UC2CAM", "session " + e); }
                }
                @Override public void onDisconnected(CameraDevice d) { d.close(); dev = null; }
                @Override public void onError(CameraDevice d, int e) { d.close(); dev = null; }
            }, h);
        } catch (Exception e) { android.util.Log.w("UC2CAM", "open " + e); }
    }

    private static String pick(CameraManager m, boolean front) throws Exception {
        String first = null;
        for (String id : m.getCameraIdList()) {
            Integer f = m.getCameraCharacteristics(id).get(CameraCharacteristics.LENS_FACING);
            if (first == null) first = id;
            if (f != null && f == (front ? CameraCharacteristics.LENS_FACING_FRONT : CameraCharacteristics.LENS_FACING_BACK)) return id;
        }
        return first;
    }

    private static Size size(CameraManager m, String id) throws Exception {
        StreamConfigurationMap map = m.getCameraCharacteristics(id).get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);
        Size best = new Size(640, 480);
        long bestD = Long.MAX_VALUE;
        for (Size s : map.getOutputSizes(SurfaceTexture.class)) {
            long d = Math.abs((long) s.getWidth() * s.getHeight() - 640L * 480);
            if (s.getWidth() <= 1280 && d < bestD) { best = s; bestD = d; }
        }
        return best;
    }

    void close() {
        closed = true;
        try { if (ses != null) ses.close(); } catch (Exception e) { /* đã đóng */ }
        try { if (dev != null) dev.close(); } catch (Exception e) { /* đã đóng */ }
        ses = null; dev = null;
        if (th != null) { th.quitSafely(); th = null; }
    }
}
