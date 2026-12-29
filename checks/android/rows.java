// The rows that a cursor holds at a time.
package android.database;

import android.database.sqlite.*;
import android.os.Parcel;
import java.util.*;
import ugm.*;

final class CursorWindow$Native {
  private static Rows of(int p) { return Rows.of(p); }
  static int nativeCreate(String name, int size) { return Handles.of(new Rows(name, size)); }
  static int nativeCreateFromParcel(Parcel p) { return Handles.of(Handles.at(p.readInt())); }
  static void nativeDispose(int p) { Handles.end(p); }
  static void nativeWriteToParcel(int w, Parcel p) { p.writeInt(w); }
  static void nativeClear(int p) { of(p).clear(0); }
  static int nativeGetNumRows(int p) { return of(p).rows.size(); }
  static boolean nativeSetNumColumns(int p, int n) { Rows r = of(p); if (r.rows.size() > 0 && r.columns != n) return false; r.columns = n; return true; }
  static boolean nativeAllocRow(int p) { Rows r = of(p); return r.add(new Object[r.columns]); }
  static void nativeFreeLastRow(int p) { Rows r = of(p); if (r.rows.size() > 0) r.rows.remove(r.rows.size() - 1); }
  private static Object at(int p, int row, int col) {
    Rows r = of(p);
    if (row < 0 || row >= r.rows.size() || col < 0 || col >= r.columns) throw new IllegalStateException("Couldn't read row " + row + ", col " + col + " from CursorWindow.  Make sure the Cursor is initialized correctly before accessing data from it.");
    return ((Object[]) r.rows.get(row))[col];
  }
  static int nativeGetType(int p, int row, int col) { Object o = at(p, row, col); return o == null ? 0 : o instanceof Long ? 1 : o instanceof Double ? 2 : o instanceof String ? 3 : 4; }
  static byte[] nativeGetBlob(int p, int row, int col) {
    Object o = at(p, row, col);
    if (o == null) return null;
    if (o instanceof byte[]) return (byte[]) ((byte[]) o).clone();
    if (o instanceof String) try { return (o + "\0").getBytes("UTF-8"); } catch (java.io.UnsupportedEncodingException e) { return null; } // with the 0 at the end of a text in C
    throw new SQLiteException((o instanceof Long ? "INTEGER" : "FLOAT") + " data in nativeGetBlob ");
  }
  static String nativeGetString(int p, int row, int col) {
    Object o = at(p, row, col);
    if (o instanceof byte[]) throw new SQLiteException("Unable to convert BLOB to string");
    return o == null ? null : o instanceof Double ? Rows.general(((Double) o).doubleValue()) : o.toString();
  }
  static long nativeGetLong(int p, int row, int col) {
    Object o = at(p, row, col);
    if (o instanceof byte[]) throw new SQLiteException("Unable to convert BLOB to long");
    return o == null ? 0L : o instanceof String ? Rows.whole((String) o) : ((Number) o).longValue();
  }
  static double nativeGetDouble(int p, int row, int col) {
    Object o = at(p, row, col);
    if (o instanceof byte[]) throw new SQLiteException("Unable to convert BLOB to double");
    return o == null ? 0 : o instanceof String ? Rows.real((String) o) : ((Number) o).doubleValue();
  }
  static void nativeCopyStringToBuffer(int p, int row, int col, CharArrayBuffer to) {
    String s = nativeGetString(p, row, col);
    int n = s == null ? 0 : s.length();
    if (to.data == null || to.data.length < n) to.data = new char[n];
    if (n > 0) s.getChars(0, n, to.data, 0);
    to.sizeCopied = n;
  }
  private static boolean put(int p, Object o, int row, int col) { Rows r = of(p); if (row < 0 || row >= r.rows.size() || col < 0 || col >= r.columns) return false; ((Object[]) r.rows.get(row))[col] = o; return true; }
  static boolean nativePutBlob(int p, byte[] v, int row, int col) { return put(p, v.clone(), row, col); }
  static boolean nativePutString(int p, String v, int row, int col) { return put(p, v, row, col); }
  static boolean nativePutLong(int p, long v, int row, int col) { return put(p, Long.valueOf(v), row, col); }
  static boolean nativePutDouble(int p, double v, int row, int col) { return put(p, Double.valueOf(v), row, col); }
  static boolean nativePutNull(int p, int row, int col) { return put(p, null, row, col); }
  static String nativeGetName(int p) { return of(p).name; }
}
