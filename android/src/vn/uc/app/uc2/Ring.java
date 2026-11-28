package vn.uc.app.uc2;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;

/** Chuông to MỘT lần khi quá giờ dậy tối đa mà chưa chứng minh (luật chủ 28/11): phát ở luồng BÁO THỨC (vẫn kêu khi máy để im lặng)
 *  trong ONCE_MS rồi tự tắt; không lặp lại cho cùng khoá (Guard lưu khoá đã phát). App không gọi được đồng hồ báo thức gốc. */
final class Ring {
    static final long ONCE_MS = 60_000;
    private static MediaPlayer mp;
    private static final android.os.Handler H = new android.os.Handler(android.os.Looper.getMainLooper());

    static synchronized boolean on() { return mp != null; }

    static void once(Context c) { once(c, null); }

    /** tone = âm của báo thức áp hôm nay (Guard.toneToday); null -> âm báo thức mặc định; Uri.EMPTY -> báo thức đó tắt âm: không phát. */
    static synchronized void once(Context c, Uri tone) {
        if (mp != null || Uri.EMPTY.equals(tone)) return;
        Uri u = tone != null ? tone : RingtoneManager.getActualDefaultRingtoneUri(c, RingtoneManager.TYPE_ALARM);
        if (u == null) u = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
        AudioManager am = c.getSystemService(AudioManager.class);
        try { am.setStreamVolume(AudioManager.STREAM_ALARM, am.getStreamMaxVolume(AudioManager.STREAM_ALARM), 0); }
        catch (SecurityException e) { android.util.Log.w("UC2RING", "volume " + e); }   // Không làm phiền: Android cấm đổi âm lượng
        try {
            MediaPlayer m = new MediaPlayer();
            m.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
            m.setDataSource(c, u);
            m.setLooping(true);
            m.prepare();
            m.start();
            mp = m;
            H.postDelayed(Ring::stop, ONCE_MS);
        } catch (Exception e) { android.util.Log.w("UC2RING", "start " + e); }
    }

    static synchronized void stop() {
        if (mp == null) return;
        try { mp.stop(); } catch (Exception e) { /* chưa chạy */ }
        mp.release();
        mp = null;
    }
}
