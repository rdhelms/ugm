// What a program keeps from one time to the next: javax.microedition.rms of the Mobile Information Device Profile 2.0 (JSR 118).
package javax.microedition.rms;

import java.io.*;
import java.util.*;
import ugm.Machine;

public class RecordStoreException extends Exception { public RecordStoreException() {} public RecordStoreException(String s) { super(s); } }
public class InvalidRecordIDException extends RecordStoreException { public InvalidRecordIDException() {} public InvalidRecordIDException(String s) { super(s); } }
public class RecordStoreFullException extends RecordStoreException { public RecordStoreFullException() {} public RecordStoreFullException(String s) { super(s); } }
public class RecordStoreNotFoundException extends RecordStoreException { public RecordStoreNotFoundException() {} public RecordStoreNotFoundException(String s) { super(s); } }
public class RecordStoreNotOpenException extends RecordStoreException { public RecordStoreNotOpenException() {} public RecordStoreNotOpenException(String s) { super(s); } }
public interface RecordComparator { int EQUIVALENT = 0, FOLLOWS = 1, PRECEDES = -1; int compare(byte[] a, byte[] b); }
public interface RecordFilter { boolean matches(byte[] b); }
public interface RecordListener { void recordAdded(RecordStore s, int id); void recordChanged(RecordStore s, int id); void recordDeleted(RecordStore s, int id); }
public interface RecordEnumeration {
  void destroy();
  boolean hasNextElement();
  boolean hasPreviousElement();
  boolean isKeptUpdated();
  void keepUpdated(boolean b);
  byte[] nextRecord() throws InvalidRecordIDException, RecordStoreNotOpenException, RecordStoreException;
  int nextRecordId() throws InvalidRecordIDException;
  int numRecords();
  byte[] previousRecord() throws InvalidRecordIDException, RecordStoreNotOpenException, RecordStoreException;
  int previousRecordId() throws InvalidRecordIDException;
  void rebuild();
  void reset();
}

public class RecordStore {
  public static final int AUTHMODE_PRIVATE = 0, AUTHMODE_ANY = 1;
  // Every store, by its name. What is kept: for each its name, its version, when it changed, the number of the next record, how many
  // records it has, and each of them: its number, its length and its bytes.
  private static Hashtable all;
  private static int used;
  private final String name;
  private int version, next = 1, open;
  private long changed = System.currentTimeMillis();
  private final Vector ids = new Vector(), records = new Vector(), listeners = new Vector();
  private RecordStore(String s) { name = s; }
  private static Hashtable all() {
    if (all != null) return all;
    all = new Hashtable();
    byte[] b = Machine.load();
    used = b.length;
    if (b.length == 0) return all;
    DataInputStream in = new DataInputStream(new ByteArrayInputStream(b));
    try {
      while (in.available() > 0) {
        RecordStore s = new RecordStore(in.readUTF());
        s.version = in.readInt();
        s.changed = in.readLong();
        s.next = in.readInt();
        for (int n = in.readInt(); n > 0; n--) {
          s.ids.addElement(new Integer(in.readInt()));
          byte[] r = new byte[in.readInt()];
          in.readFully(r);
          s.records.addElement(r);
        }
        all.put(s.name, s);
      }
    } catch (IOException e) {}
    return all;
  }
  static void keep() {
    synchronized (RecordStore.class) {
      ByteArrayOutputStream b = new ByteArrayOutputStream(used + 256);
      DataOutputStream o = new DataOutputStream(b);
      try {
        for (Enumeration e = all().elements(); e.hasMoreElements();) {
          RecordStore s = (RecordStore) e.nextElement();
          o.writeUTF(s.name);
          o.writeInt(s.version);
          o.writeLong(s.changed);
          o.writeInt(s.next);
          o.writeInt(s.ids.size());
          for (int i = 0; i < s.ids.size(); i++) {
            byte[] r = (byte[]) s.records.elementAt(i);
            o.writeInt(((Integer) s.ids.elementAt(i)).intValue());
            o.writeInt(r.length);
            o.write(r);
          }
        }
      } catch (IOException e) {}
      Machine.save(b.toByteArray(), b.size());
    }
  }
  private void change(int more) {
    used += more;
    version++;
    changed = System.currentTimeMillis();
    Keeper.soon();
  }
  private static void room(int more) throws RecordStoreFullException { if (used + more > Machine.room()) throw new RecordStoreFullException(); }
  public static RecordStore openRecordStore(String s, boolean make) throws RecordStoreException, RecordStoreFullException, RecordStoreNotFoundException {
    if (s.length() == 0 || s.length() > 32) throw new IllegalArgumentException();
    synchronized (RecordStore.class) {
      RecordStore r = (RecordStore) all().get(s);
      if (r == null) {
        if (!make) throw new RecordStoreNotFoundException(s);
        room(s.length() * 3 + 22);
        used += s.length() * 3 + 22;
        r = new RecordStore(s);
        all.put(s, r);
        Keeper.soon();
      }
      r.open++;
      return r;
    }
  }
  public static RecordStore openRecordStore(String s, boolean make, int mode, boolean writes) throws RecordStoreException, RecordStoreFullException, RecordStoreNotFoundException { return openRecordStore(s, make); }
  public static RecordStore openRecordStore(String s, String vendor, String suite) throws RecordStoreException, RecordStoreNotFoundException { return openRecordStore(s, false); }
  public static void deleteRecordStore(String s) throws RecordStoreException, RecordStoreNotFoundException {
    synchronized (RecordStore.class) {
      RecordStore r = (RecordStore) all().get(s);
      if (r == null) throw new RecordStoreNotFoundException(s);
      if (r.open > 0) throw new RecordStoreException("open");
      all.remove(s);
      used -= s.length() * 3 + 22 + r.size();
      Keeper.soon();
    }
  }
  public static String[] listRecordStores() {
    synchronized (RecordStore.class) {
      if (all().isEmpty()) return null;
      String[] a = new String[all.size()];
      int n = 0;
      for (Enumeration e = all.keys(); e.hasMoreElements();) a[n++] = (String) e.nextElement();
      return a;
    }
  }
  private void check() throws RecordStoreNotOpenException { if (open == 0) throw new RecordStoreNotOpenException(); }
  private int find(int id) throws InvalidRecordIDException {
    for (int i = 0; i < ids.size(); i++) if (((Integer) ids.elementAt(i)).intValue() == id) return i;
    throw new InvalidRecordIDException(Integer.toString(id));
  }
  private int size() { int n = 0; for (int i = 0; i < records.size(); i++) n += 8 + ((byte[]) records.elementAt(i)).length; return n; }
  private static byte[] part(byte[] b, int at, int n) {
    byte[] c = new byte[n];
    if (n > 0) System.arraycopy(b, at, c, 0, n);
    return c;
  }
  public synchronized void closeRecordStore() throws RecordStoreNotOpenException, RecordStoreException { check(); if (--open == 0) listeners.removeAllElements(); }
  public void setMode(int mode, boolean writes) throws RecordStoreException {}
  public String getName() throws RecordStoreNotOpenException { check(); return name; }
  public int getVersion() throws RecordStoreNotOpenException { check(); return version; }
  public int getNumRecords() throws RecordStoreNotOpenException { check(); return ids.size(); }
  public int getSize() throws RecordStoreNotOpenException { check(); return size() + 32; }
  public int getSizeAvailable() throws RecordStoreNotOpenException { check(); return Math.max(0, Machine.room() - used); }
  public long getLastModified() throws RecordStoreNotOpenException { check(); return changed; }
  public int getNextRecordID() throws RecordStoreNotOpenException, RecordStoreException { check(); return next; }
  public void addRecordListener(RecordListener l) { if (!listeners.contains(l)) listeners.addElement(l); }
  public void removeRecordListener(RecordListener l) { listeners.removeElement(l); }
  private void tell(int what, int id) {
    for (int i = 0; i < listeners.size(); i++) {
      RecordListener l = (RecordListener) listeners.elementAt(i);
      if (what == 0) l.recordAdded(this, id); else if (what == 1) l.recordChanged(this, id); else l.recordDeleted(this, id);
    }
  }
  public int addRecord(byte[] b, int at, int n) throws RecordStoreNotOpenException, RecordStoreException, RecordStoreFullException {
    int id;
    synchronized (this) {
      check();
      byte[] r = part(b, at, n);
      room(n + 8);
      id = next++;
      ids.addElement(new Integer(id));
      records.addElement(r);
      change(n + 8);
    }
    tell(0, id);
    return id;
  }
  public void deleteRecord(int id) throws RecordStoreNotOpenException, InvalidRecordIDException, RecordStoreException {
    synchronized (this) {
      check();
      int i = find(id);
      int n = ((byte[]) records.elementAt(i)).length;
      ids.removeElementAt(i);
      records.removeElementAt(i);
      change(-8 - n);
    }
    tell(2, id);
  }
  public void setRecord(int id, byte[] b, int at, int n) throws RecordStoreNotOpenException, InvalidRecordIDException, RecordStoreException, RecordStoreFullException {
    synchronized (this) {
      check();
      int i = find(id);
      int more = n - ((byte[]) records.elementAt(i)).length;
      room(more);
      records.setElementAt(part(b, at, n), i);
      change(more);
    }
    tell(1, id);
  }
  public synchronized int getRecordSize(int id) throws RecordStoreNotOpenException, InvalidRecordIDException, RecordStoreException { check(); return ((byte[]) records.elementAt(find(id))).length; }
  public synchronized int getRecord(int id, byte[] to, int at) throws RecordStoreNotOpenException, InvalidRecordIDException, RecordStoreException {
    check();
    byte[] r = (byte[]) records.elementAt(find(id));
    System.arraycopy(r, 0, to, at, r.length);
    return r.length;
  }
  public synchronized byte[] getRecord(int id) throws RecordStoreNotOpenException, InvalidRecordIDException, RecordStoreException {
    check();
    byte[] r = (byte[]) records.elementAt(find(id));
    return r.length == 0 ? null : part(r, 0, r.length);
  }
  public RecordEnumeration enumerateRecords(RecordFilter f, RecordComparator c, boolean updated) throws RecordStoreNotOpenException { check(); return new Records(this, f, c, updated); }
  synchronized int[] chosen(RecordFilter f, RecordComparator c) {
    int[] a = new int[ids.size()];
    byte[][] b = new byte[a.length][];
    int n = 0;
    for (int i = 0; i < a.length; i++) {
      byte[] r = (byte[]) records.elementAt(i);
      if (f != null && !f.matches(part(r, 0, r.length))) continue;
      int k = n++;
      if (c != null) while (k > 0 && c.compare(b[k - 1], r) == RecordComparator.FOLLOWS) { a[k] = a[k - 1]; b[k] = b[k - 1]; k--; }
      a[k] = ((Integer) ids.elementAt(i)).intValue();
      b[k] = r;
    }
    int[] d = new int[n];
    System.arraycopy(a, 0, d, 0, n);
    return d;
  }
}
// Writes what is kept, a moment after the last of several changes.
final class Keeper implements Runnable {
  private static final Object LOCK = new Object();
  private static int changes, written;
  private static boolean runs;
  static void soon() { synchronized (LOCK) { changes++; if (!runs) { runs = true; new Thread(new Keeper()).start(); } LOCK.notify(); } }
  public void run() {
    for (;;) {
      int seen;
      synchronized (LOCK) {
        try {
          while (changes == written) LOCK.wait();
          do { seen = changes; LOCK.wait(50); } while (seen != changes);
        } catch (InterruptedException e) { seen = changes; }
        written = seen;
      }
      RecordStore.keep();
    }
  }
}
final class Records implements RecordEnumeration, RecordListener {
  private RecordStore of;
  private final RecordFilter filter;
  private final RecordComparator order;
  private int[] ids;
  private int at = -1;  // the last one given, or -1: none yet
  private boolean updated;
  Records(RecordStore s, RecordFilter f, RecordComparator c, boolean u) { of = s; filter = f; order = c; rebuild(); keepUpdated(u); }
  private void open() { if (of == null) throw new IllegalStateException(); }
  public void destroy() { open(); keepUpdated(false); of = null; }
  public boolean hasNextElement() { open(); return at + 1 < ids.length; }
  public boolean hasPreviousElement() { open(); return ids.length > 0 && at != 0; }
  public boolean isKeptUpdated() { return updated; }
  public void keepUpdated(boolean b) {
    open();
    if (b == updated) return;
    updated = b;
    if (b) { of.addRecordListener(this); rebuild(); } else of.removeRecordListener(this);
  }
  public int nextRecordId() throws InvalidRecordIDException { open(); if (at + 1 >= ids.length) throw new InvalidRecordIDException(); return ids[++at]; }
  public int previousRecordId() throws InvalidRecordIDException {
    open();
    if (!hasPreviousElement()) throw new InvalidRecordIDException();
    at = at < 0 ? ids.length - 1 : at - 1;
    return ids[at];
  }
  public byte[] nextRecord() throws InvalidRecordIDException, RecordStoreNotOpenException, RecordStoreException { return of.getRecord(nextRecordId()); }
  public byte[] previousRecord() throws InvalidRecordIDException, RecordStoreNotOpenException, RecordStoreException { return of.getRecord(previousRecordId()); }
  public int numRecords() { open(); return ids.length; }
  public void rebuild() { open(); ids = of.chosen(filter, order); at = -1; }
  public void reset() { open(); at = -1; }
  public void recordAdded(RecordStore s, int id) { rebuild(); }
  public void recordChanged(RecordStore s, int id) { rebuild(); }
  public void recordDeleted(RecordStore s, int id) { rebuild(); }
}
