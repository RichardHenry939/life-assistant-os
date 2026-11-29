package vn.uc.app.uc2;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;

final class Ring {
    static final long ONCE_MS = 60_000;
    private static MediaPlayer mp;
    private static android.os.Vibrator vib;
    private static final android.os.Handler H = new android.os.Handler(android.os.Looper.getMainLooper());

    static synchronized boolean on() { return mp != null || vib != null; }

    static void once(Context c) { once(c, null, true); }
    static synchronized void once(Context c, Uri tone) { once(c, tone, true); }

    static synchronized void once(Context c, Uri tone, boolean vibrate) {
        if (vibrate) try {
            android.os.Vibrator v = c.getSystemService(android.os.Vibrator.class);
            if (v != null) { vib = v; v.vibrate(android.os.VibrationEffect.createWaveform(new long[]{0, 800, 600}, 0)); }
        } catch (Exception e) { android.util.Log.w("UC2RING", "rung " + e); }
        if (mp != null || Uri.EMPTY.equals(tone)) return;
        Uri u = tone != null ? tone : RingtoneManager.getActualDefaultRingtoneUri(c, RingtoneManager.TYPE_ALARM);
        if (u == null) u = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
        AudioManager am = c.getSystemService(AudioManager.class);
        try { am.setStreamVolume(AudioManager.STREAM_ALARM, am.getStreamMaxVolume(AudioManager.STREAM_ALARM), 0); }
        catch (SecurityException e) { android.util.Log.w("UC2RING", "volume " + e); }
        try {
            MediaPlayer m = new MediaPlayer();
            m.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
            m.setDataSource(c, u);
            m.setLooping(true);
            m.prepare();
            m.start();
            mp = m;
        } catch (Exception e) { android.util.Log.w("UC2RING", "start " + e); }
    }

    static synchronized void stop() {
        if (vib != null) { try { vib.cancel(); } catch (Exception ignored) { } vib = null; }
        if (mp == null) return;
        try { mp.stop(); } catch (Exception e) {  }
        mp.release();
        mp = null;
    }
}
