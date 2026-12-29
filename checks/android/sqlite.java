// Databases. SQLite itself runs here, as sqlite-jdbc made it into a class of Java (its licence: machines/android/about.json); this is what stands
// between it and Android's classes, as Android's own android_database_SQLiteConnection.cpp and CursorWindow.cpp do it (Apache License 2.0).
package android.database.sqlite;

import android.database.*;
import java.util.*;
import org.ibex.nestedvm.Called;
import org.ibex.nestedvm.Runtime;
import ugm.*;

final class Lite {
  static Runtime rt;
  private static int spare;            // a word of its memory
  static synchronized int call(String name, int[] given) { return Called.call(rt, name, given); }
  static int call(String name, int a) { return call(name, new int[] { a }); }
  static int call(String name, int a, int b) { return call(name, new int[] { a, b }); }
  static void begin() { if (rt == null) { Runtime r = new org.sqlite.SQLite(); r.start(); if (r.getState() != Runtime.PAUSED) throw new SQLiteException("SQLite does not start"); rt = r; spare = r.xmalloc(4); } }
  static int given() { try { return rt.memRead(spare); } catch (org.ibex.nestedvm.Runtime$ReadFaultException e) { throw new SQLiteException(e.toString()); } }
  static int place() { return spare; }
  static int put(byte[] b) { int p = rt.xmalloc(Math.max(1, b.length)); if (b.length > 0) try { rt.copyout(b, p, b.length); } catch (org.ibex.nestedvm.Runtime$FaultException e) { throw new SQLiteException(e.toString()); } return p; }
  static byte[] get(int at, int n) { byte[] b = new byte[n]; if (n > 0) try { rt.copyin(at, b, n); } catch (org.ibex.nestedvm.Runtime$FaultException e) { throw new SQLiteException(e.toString()); } return b; }
  static byte[] utf(String s) { try { return s.getBytes("UTF-8"); } catch (java.io.UnsupportedEncodingException e) { return null; } }
  static String utf(byte[] b) { try { return new String(b, "UTF-8"); } catch (java.io.UnsupportedEncodingException e) { return null; } }
  static String text(int at) {
    if (at == 0) return null;
    try { return rt.utfstring(at); } catch (org.ibex.nestedvm.Runtime$ReadFaultException e) { throw new SQLiteException(e.toString()); }
  }
  static RuntimeException fault(int db, String more) { return fault(call("sqlite3_errcode", db), text(call("sqlite3_errmsg", db)), more); }
  static RuntimeException fault(int code, String words, String more) {
    int k = code & 255;
    if (k == 101) words = null;        // SQLITE_DONE is no message of a fault
    String s = words != null ? words + " (code " + code + ")" + (more != null ? ": " + more : "") : more;
    switch (k) {
      case 3: return new SQLiteAccessPermException(s);
      case 4: return new SQLiteAbortException(s);
      case 5: return new SQLiteDatabaseLockedException(s);
      case 6: return new SQLiteTableLockedException(s);
      case 7: return new SQLiteOutOfMemoryException(s);
      case 8: return new SQLiteReadOnlyDatabaseException(s);
      case 9: return new android.os.OperationCanceledException(s);
      case 10: return new SQLiteDiskIOException(s);
      case 11: case 26: return new SQLiteDatabaseCorruptException(s);
      case 13: return new SQLiteFullException(s);
      case 14: return new SQLiteCantOpenDatabaseException(s);
      case 18: return new SQLiteBlobTooBigException(s);
      case 19: return new SQLiteConstraintException(s);
      case 20: return new SQLiteDatatypeMismatchException(s);
      case 21: return new SQLiteMisuseException(s);
      case 25: return new SQLiteBindOrColumnIndexOutOfRangeException(s);
      case 101: return new SQLiteDoneException(s);
      default: return new SQLiteException(s);
    }
  }
}
final class SQLiteConnection$Native {
  private static final Object ONE = Lite.class;
  private static final HashMap READS = new HashMap();  // the statements that change nothing
  static int nativeOpen(String path, int flags, String label, boolean trace, boolean profile) {
    synchronized (ONE) {
      Lite.begin();
      int name = Lite.put(Lite.utf(path + "\0"));
      int e = Lite.call("sqlite3_open_v2", new int[] { name, Lite.place(), (flags & 0x10000000) != 0 ? 6 : (flags & 1) != 0 ? 1 : 2, 0 });
      Lite.rt.free(name);
      int db = Lite.given();
      if (e != 0) { RuntimeException x = Lite.fault(e, db == 0 ? "out of memory" : Lite.text(Lite.call("sqlite3_errmsg", db)), "Could not open database"); if (db != 0) Lite.call("sqlite3_close", db); throw x; }
      Lite.call("sqlite3_busy_timeout", db, 2500);
      for (int i = 0; i < SET.length; i++) { int s = prepare(db, SET[i]); Lite.call("sqlite3_step", s); Lite.call("sqlite3_finalize", s); }
      return db;
    }
  }
  private static final String[] SET = { "PRAGMA temp_store=2" };
  static void nativeClose(int db) { synchronized (ONE) { if (Lite.call("sqlite3_close", db) != 0) throw Lite.fault(db, "Count not close db."); } }
  static void nativeRegisterCustomFunction(int db, SQLiteCustomFunction f) { Machine.unanswered("SQLiteDatabase.addCustomFunction"); }
  static void nativeRegisterLocalizedCollators(int db, String locale) {}
  private static int prepare(int db, String sql) {
    int s = Lite.put(Lite.utf(sql + "\0"));
    int e = Lite.call("sqlite3_prepare_v2", new int[] { db, s, -1, Lite.place(), 0 });
    Lite.rt.free(s);
    if (e != 0) throw Lite.fault(db, ", while compiling: " + sql);
    return Lite.given();
  }
  static int nativePrepareStatement(int db, String sql) {
    synchronized (ONE) {
      int s = prepare(db, sql.replaceAll("(?i)\\b(COLLATE|REINDEX)\\s+(LOCALIZED|UNICODE)\\b", "$1 NOCASE")); // letters are not ordered by language
      String w = sql.trim();
      int n = 0;
      while (n < w.length() && Character.isLetter(w.charAt(n))) n++;
      w = w.substring(0, n).toUpperCase(Locale.US);
      if (WRITES.contains(w)) READS.remove(Integer.valueOf(s)); else READS.put(Integer.valueOf(s), w);
      return s;
    }
  }
  private static final List WRITES = Arrays.asList(new String[] { "INSERT", "UPDATE", "DELETE", "REPLACE", "CREATE", "DROP", "ALTER", "REINDEX", "ANALYZE", "VACUUM" });
  static void nativeFinalizeStatement(int db, int s) { synchronized (ONE) { READS.remove(Integer.valueOf(s)); Lite.call("sqlite3_finalize", s); } }
  static int nativeGetParameterCount(int db, int s) { return Lite.call("sqlite3_bind_parameter_count", s); }
  static boolean nativeIsReadOnly(int db, int s) { synchronized (ONE) { return READS.containsKey(Integer.valueOf(s)); } }
  static int nativeGetColumnCount(int db, int s) { return Lite.call("sqlite3_column_count", s); }
  static String nativeGetColumnName(int db, int s, int i) { synchronized (ONE) { return Lite.text(Lite.call("sqlite3_column_name", s, i)); } }
  private static void bound(int db, int e) { if (e != 0) throw Lite.fault(db, null); }
  static void nativeBindNull(int db, int s, int i) { synchronized (ONE) { bound(db, Lite.call("sqlite3_bind_null", s, i)); } }
  static void nativeBindLong(int db, int s, int i, long v) { synchronized (ONE) { bound(db, Lite.call("sqlite3_bind_int64", new int[] { s, i, (int) (v >> 32), (int) v })); } }
  static void nativeBindDouble(int db, int s, int i, double d) { long v = Double.doubleToLongBits(d); synchronized (ONE) { bound(db, Lite.call("sqlite3_bind_double", new int[] { s, i, (int) (v >> 32), (int) v })); } }
  private static void bind(int db, int s, int i, byte[] b, String how) { synchronized (ONE) { int p = Lite.put(b), e = Lite.call(how, new int[] { s, i, p, b.length, -1 }); Lite.rt.free(p); bound(db, e); } }
  static void nativeBindString(int db, int s, int i, String v) { bind(db, s, i, Lite.utf(v), "sqlite3_bind_text"); }
  static void nativeBindBlob(int db, int s, int i, byte[] v) { bind(db, s, i, v, "sqlite3_bind_blob"); }
  static void nativeResetStatementAndClearBindings(int db, int s) { synchronized (ONE) { int e = Lite.call("sqlite3_reset", s); if (e == 0) e = Lite.call("sqlite3_clear_bindings", s); if (e != 0) throw Lite.fault(db, null); } }

  private static final int ROW = 100, DONE = 101;
  private static int run(int db, int s) {
    int e = Lite.call("sqlite3_step", s);
    if (e == ROW) throw new SQLiteException("Queries can be performed using SQLiteDatabase query or rawQuery methods only.");
    if (e != DONE) throw Lite.fault(db, null);
    return Lite.call("sqlite3_changes", db);
  }
  static void nativeExecute(int db, int s) { synchronized (ONE) { run(db, s); } }
  static int nativeExecuteForChangedRowCount(int db, int s) { synchronized (ONE) { return run(db, s); } }
  static long nativeExecuteForLastInsertedRowId(int db, int s) { synchronized (ONE) { if (run(db, s) <= 0) return -1; int q = prepare(db, "SELECT last_insert_rowid()"); Lite.call("sqlite3_step", q); long v = whole(q, 0); Lite.call("sqlite3_finalize", q); return v; } }
  private static long whole(int s, int i) { return (long) Lite.call("sqlite3_column_int64", s, i) << 32 | Lite.call("sqlite3_column_int", s, i) & 0xffffffffL; }
  private static boolean one(int db, int s) {
    int e = Lite.call("sqlite3_step", s);
    if (e == DONE && "PRAGMA".equals(READS.get(Integer.valueOf(s)))) return false; // of the log that is written ahead, which this SQLite does not have yet
    if (e == DONE) throw Lite.fault(DONE, null, null);
    if (e != ROW) throw Lite.fault(db, null);
    return Lite.call("sqlite3_column_count", s) >= 1;
  }
  static long nativeExecuteForLong(int db, int s) { synchronized (ONE) { return one(db, s) ? whole(s, 0) : 0; } }
  static String nativeExecuteForString(int db, int s) { synchronized (ONE) { return one(db, s) ? text(s, 0) : null; } }
  static int nativeExecuteForBlobFileDescriptor(int db, int s) { Machine.unanswered("SQLiteStatement.simpleQueryForBlobFileDescriptor"); return -1; }
  private static String text(int s, int i) { int p = Lite.call("sqlite3_column_text", s, i); return p == 0 ? null : Lite.utf(Lite.get(p, Lite.call("sqlite3_column_bytes", s, i))); }

  static long nativeExecuteForCursorWindow(int db, int s, int window, int start, int wanted, boolean count) {
    Rows w = Rows.of(window);
    synchronized (ONE) {
      int columns = Lite.call("sqlite3_column_count", s), total = 0, added = 0, tries = 0;
      w.clear(columns);
      try {
        for (boolean full = false; !full || count;) {
          int e = Lite.call("sqlite3_step", s);
          if (e == DONE) break;
          if (e == 5 || e == 6) { // busy or locked
            if (++tries > 50) throw Lite.fault(db, "retrycount exceeded");
            try { Thread.sleep(1L); } catch (InterruptedException x) {}
            continue;
          }
          if (e != ROW) throw Lite.fault(db, null);
          tries = 0;
          total++;
          if (start >= total || full) continue;
          Object[] row = new Object[columns];
          for (int i = 0; i < columns; i++) row[i] = value(s, i);
          boolean in = w.add(row);
          if (!in && added > 0 && start + added < wanted) { w.clear(columns); start += added; added = 0; in = w.add(row); } // the row that is wanted did not fit
          if (in) added++; else full = true;
        }
      } finally { Lite.call("sqlite3_reset", s); }
      return (long) start << 32 | total;
    }
  }
  private static Object value(int s, int i) {
    switch (Lite.call("sqlite3_column_type", s, i)) {
      case 1: return Long.valueOf(whole(s, i));
      case 2: Lite.call("sqlite3_column_double", s, i); return Double.valueOf(Called.real);
      case 3: return text(s, i);
      case 4: return Lite.get(Lite.call("sqlite3_column_blob", s, i), Lite.call("sqlite3_column_bytes", s, i));
      default: return null;
    }
  }
  static int nativeGetDbLookaside(int db) { return 0; }
  static void nativeCancel(int db) {}
  static void nativeResetCancel(int db, boolean can) {}
}
final class SQLiteGlobal$Native { static int nativeReleaseMemory() { return 0; } }
final class SQLiteDebug$Native { static void nativeGetPagerStats(SQLiteDebug$PagerStats s) { s.dbStats = new ArrayList(); } }
