package vn.uc.app.uc2;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

final class Json {
    private final String s; private int i;
    private Json(String s) { this.s = s; }

    static Object parse(String s) {
        Json p = new Json(s); p.ws(); Object v = p.val(); p.ws();
        if (p.i != s.length()) throw new IllegalArgumentException("json thừa ở " + p.i);
        return v;
    }
    private void ws() { while (i < s.length() && " \t\r\n".indexOf(s.charAt(i)) >= 0) i++; }
    private Object val() {
        char c = s.charAt(i);
        if (c == '{') { i++; Map<String, Object> m = new LinkedHashMap<>(); ws(); if (s.charAt(i) == '}') { i++; return m; }
            while (true) { ws(); String k = str(); ws(); i++; ws(); m.put(k, val()); ws(); if (s.charAt(i++) == '}') return m; } }
        if (c == '[') { i++; List<Object> l = new ArrayList<>(); ws(); if (s.charAt(i) == ']') { i++; return l; }
            while (true) { ws(); l.add(val()); ws(); if (s.charAt(i++) == ']') return l; } }
        if (c == '"') return str();
        if (s.startsWith("true", i)) { i += 4; return Boolean.TRUE; }
        if (s.startsWith("false", i)) { i += 5; return Boolean.FALSE; }
        if (s.startsWith("null", i)) { i += 4; return null; }
        int b = i; while (i < s.length() && "+-0123456789.eE".indexOf(s.charAt(i)) >= 0) i++;
        String n = s.substring(b, i);
        if (n.isEmpty()) throw new IllegalArgumentException("json sai ở " + b);
        return n.matches("-?\\d+") && n.length() < 18 ? (Object) Long.parseLong(n) : (Object) Double.parseDouble(n);
    }
    private String str() {
        StringBuilder o = new StringBuilder(); i++;
        while (true) {
            char c = s.charAt(i++);
            if (c == '"') return o.toString();
            if (c != '\\') { o.append(c); continue; }
            char e = s.charAt(i++);
            switch (e) {
                case 'b': o.append('\b'); break; case 'f': o.append('\f'); break; case 'n': o.append('\n'); break;
                case 'r': o.append('\r'); break; case 't': o.append('\t'); break;
                case 'u': o.append((char) Integer.parseInt(s.substring(i, i + 4), 16)); i += 4; break;
                default: o.append(e);
            }
        }
    }

    static String canon(Object v) { StringBuilder b = new StringBuilder(); canon(v, b); return b.toString(); }
    @SuppressWarnings("unchecked")
    private static void canon(Object v, StringBuilder b) {
        if (v == null) b.append("null");
        else if (v instanceof String) quote((String) v, b);
        else if (v instanceof Boolean) b.append(v);
        else if (v instanceof Long || v instanceof Integer) b.append(((Number) v).longValue());
        else if (v instanceof Number) { double d = ((Number) v).doubleValue(); if (d == Math.rint(d) && Math.abs(d) < 1e15) b.append((long) d); else b.append(d); }
        else if (v instanceof int[]) { int[] a = (int[]) v; b.append('['); for (int k = 0; k < a.length; k++) { if (k > 0) b.append(','); b.append(a[k]); } b.append(']'); }
        else if (v instanceof List) { b.append('['); boolean f = true; for (Object x : (List<Object>) v) { if (!f) b.append(','); f = false; canon(x, b); } b.append(']'); }
        else if (v instanceof Map) {
            b.append('{'); boolean f = true;
            for (Map.Entry<String, Object> e : new TreeMap<>((Map<String, Object>) v).entrySet()) {
                if (!f) b.append(','); f = false; quote(e.getKey(), b); b.append(':'); canon(e.getValue(), b);
            }
            b.append('}');
        } else quote(String.valueOf(v), b);
    }
    static void quote(String s, StringBuilder b) {
        b.append('"');
        for (int k = 0; k < s.length(); k++) {
            char c = s.charAt(k);
            switch (c) {
                case '"': b.append("\\\""); break; case '\\': b.append("\\\\"); break;
                case '\b': b.append("\\b"); break; case '\f': b.append("\\f"); break; case '\n': b.append("\\n"); break;
                case '\r': b.append("\\r"); break; case '\t': b.append("\\t"); break;
                default: if (c < 0x20) b.append(String.format("\\u%04x", (int) c)); else b.append(c);
            }
        }
        b.append('"');
    }
}
