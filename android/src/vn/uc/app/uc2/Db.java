package vn.uc.app.uc2;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

import java.util.ArrayList;
import java.util.List;

final class Db extends SQLiteOpenHelper {
    static final String[] BANG = { "bao_thuc", "gio_ngu", "lich", "viec", "ngu_som", "buoc", "cai_dat" };
    private static Db one;
    static synchronized Db of(Context c) { if (one == null) one = new Db(c.getApplicationContext()); return one; }
    private Db(Context c) { super(c, "uc2.sqlite", null, 2); }

    @Override public void onCreate(SQLiteDatabase d) {
        for (String b : BANG) d.execSQL("CREATE TABLE IF NOT EXISTS " + b + " (id TEXT PRIMARY KEY, json TEXT NOT NULL, sua_luc TEXT)");
        d.execSQL("CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)");
    }
    @Override public void onUpgrade(SQLiteDatabase d, int a, int b) { onCreate(d); }

    private static String bang(String b) { for (String x : BANG) if (x.equals(b)) return x; throw new IllegalArgumentException("bang " + b); }

    synchronized List<Object> rows(String b) {
        List<Object> o = new ArrayList<>();
        try (Cursor k = getReadableDatabase().query(bang(b), new String[] { "json" }, null, null, null, null, "id")) {
            while (k.moveToNext()) try { o.add(Json.parse(k.getString(0))); } catch (Exception ignored) { }
        }
        return o;
    }
    synchronized void replace(String b, List<?> rows) {
        SQLiteDatabase d = getWritableDatabase();
        d.beginTransaction();
        try {
            d.delete(bang(b), null, null);
            for (Object r : rows) {
                ContentValues v = new ContentValues();
                java.util.Map<String, Object> m = SyncRule.obj(r);
                v.put("id", SyncRule.idOf(r)); v.put("json", Json.canon(r));
                v.put("sua_luc", m != null && m.get("sua_luc") != null ? String.valueOf(m.get("sua_luc")) : null);
                d.insertWithOnConflict(b, null, v, SQLiteDatabase.CONFLICT_REPLACE);
            }
            d.setTransactionSuccessful();
        } finally { d.endTransaction(); }
    }
    synchronized void upsert(String b, Object row) {
        ContentValues v = new ContentValues();
        java.util.Map<String, Object> m = SyncRule.obj(row);
        v.put("id", SyncRule.idOf(row)); v.put("json", Json.canon(row));
        v.put("sua_luc", m != null && m.get("sua_luc") != null ? String.valueOf(m.get("sua_luc")) : null);
        getWritableDatabase().insertWithOnConflict(bang(b), null, v, SQLiteDatabase.CONFLICT_REPLACE);
    }
    String hash(String b) { return SyncRule.hashRows(rows(b)); }

    synchronized String meta(String k) {
        try (Cursor c = getReadableDatabase().query("meta", new String[] { "v" }, "k=?", new String[] { k }, null, null, null)) { return c.moveToFirst() ? c.getString(0) : null; }
    }
    synchronized void meta(String k, String v) {
        ContentValues x = new ContentValues(); x.put("k", k); x.put("v", v);
        getWritableDatabase().insertWithOnConflict("meta", null, x, SQLiteDatabase.CONFLICT_REPLACE);
    }
}
