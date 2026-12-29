// The files of the phone, in its memory, and what the machine keeps of them from one time to the next.
package ugm;

import java.io.*;
import java.util.*;

// Objects that Android's classes know by a number, as they know those of native code.
public final class Handles {
  private static Object[] all = new Object[1024];
  private static int[] next = new int[1024];
  private static int free, n = 1;
  public static synchronized int of(Object o) {
    int at = free;
    if (at != 0) free = next[at];
    else {
      if (n == all.length) { all = Arrays.copyOf(all, n * 2); next = Arrays.copyOf(next, n * 2); }
      at = n++;
    }
    all[at] = o;
    return at;
  }
  public static Object at(int i) { return all[i]; }
  public static Object at(long i) { return all[(int) i]; }
  public static void set(int i, Object o) { all[i] = o; }
  public static synchronized void end(long i) {
    int at = (int) i;
    if (at <= 0 || all[at] == null) return;
    all[at] = null;
    next[at] = free;
    free = at;
  }
}

public final class Node {
  int kind;                                  // 0 a file, 2 what takes all and gives nothing, 3 what gives chance
  public byte[] data = new byte[0];
  public int size, number;
  public long changed = Files.time();
  public TreeMap inside;     // of a directory: its files by their names
  static int numbers;
  Node(boolean directory) { if (directory) inside = new TreeMap(); number = ++numbers; }
  void room(int n) { if (n > data.length) data = Arrays.copyOf(data, Math.max(n, data.length * 2)); }
}
// A file that is open, or the end of a pipe.
public final class Open {
  public Node node; public long at; public boolean writes, reads, append;
  public int kind;  // 0 a file, 1 what is written is printed, 2 nothing is there
}
final class Keeper implements Runnable { public void run() { Files.afterAMoment(); } }
// The bytes that the machine keeps, written one after the other.
final class Kept extends OutputStream {
  int at;
  private final byte[] some = new byte[8192];
  private int n, room = 1 << 16;
  boolean has(int more) { return at + n + more <= room; }
  public void write(int v) { if (n == some.length) flush(); some[n++] = (byte) v; }
  public void write(byte[] b, int from, int size) {
    if (size > some.length - n) flush();
    if (size > some.length) { Machine.save(at, from == 0 ? b : Arrays.copyOfRange(b, from, from + size), size); at += size; }
    else { System.arraycopy(b, from, some, n, size); n += size; }
  }
  public void flush() { room = Machine.save(at, some, n); at += n; n = 0; }
}
public final class Files {
  static final Node ROOT = new Node(true);
  private static final String KEPT = "/data/data", CARD = "/mnt/sdcard";
  private static final ArrayList OPEN = new ArrayList();
  private static boolean dirty;
  static {
    for (int i = 0; i < 3; i++) { Open o = new Open(); o.kind = i == 0 ? 2 : 1; o.reads = o.writes = true; OPEN.add(o); }
    String[] names = { "/data", "/data/data", "/data/app", "/data/app-lib", "/data/dalvik-cache", "/data/local", "/data/local/tmp", "/mnt", "/mnt/sdcard", "/mnt/sdcard/Android", "/mnt/sdcard/Android/data", "/mnt/sdcard/Download", "/system", "/system/fonts", "/system/app", "/system/bin", "/system/etc", "/system/framework", "/system/usr", "/system/usr/share", "/system/usr/share/zoneinfo", "/proc", "/dev", "/cache", "/tmp" };
    for (String s : names) put(s, new Node(true));
    put("/sdcard", at(CARD));
    device("/dev/null", 2);
    device("/dev/random", 3);
    device("/dev/urandom", 3);
    restore();
  }
  static long time() { return System.currentTimeMillis(); }
  private static void put(String path, Node n) { above(path).inside.put(last(path), n); }
  public static String last(String path) { return path.substring(path.lastIndexOf('/') + 1); }
  // The file of a name, or null.
  public static synchronized Node at(String path) {
    Node n = ROOT;
    for (int i = 0; i < path.length(); ) {
      while (i < path.length() && path.charAt(i) == '/') i++;
      if (i == path.length()) break;
      int end = path.indexOf('/', i);
      if (end < 0) end = path.length();
      String s = path.substring(i, end);
      i = end;
      if (s.equals(".")) continue;
      if (n.inside == null) return null;
      if (s.equals("..")) { n = at(path.substring(0, Math.max(0, path.lastIndexOf('/', path.lastIndexOf("/..") - 1)))); if (n == null) return null; continue; }
      Node in = n;
      n = (Node) n.inside.get(s);
      if (n == null && path.startsWith("/system/")) { // what every phone has, from the class library
        byte[] b = Machine.file("android" + path);
        if (b == null) return null;
        n = new Node(false);
        n.data = b;
        n.size = b.length;
        in.inside.put(s, n);
      }
      if (n == null) return null;
    }
    return n;
  }
  private static String trimmed(String path) { while (path.length() > 1 && path.endsWith("/")) path = path.substring(0, path.length() - 1); return path; }
  public static Node above(String path) { path = trimmed(path); int at = path.lastIndexOf('/'); return at < 0 ? ROOT : at(path.substring(0, at)); }

  // These return 0 or the number of an error of Linux.
  public static synchronized int directory(String path) {
    Node n = above(path);
    if (n == null) return 2;
    if (n.inside == null) return 20;
    if (at(path) != null) return 17;
    n.inside.put(last(trimmed(path)), new Node(true));
    dirty = true;
    return 0;
  }
  public static synchronized int remove(String path) {
    Node n = at(path);
    if (n == null) return 2;
    if (n.inside != null && n.inside.size() > 0) return 39;
    above(path).inside.remove(last(trimmed(path)));
    dirty = true;
    return 0;
  }
  public static synchronized int rename(String from, String to) {
    Node n = at(from);
    Node m = above(to);
    if (n == null || m == null) return 2;
    Node old = at(to);
    if (old != null && old.inside != null && old.inside.size() > 0) return 39;
    above(from).inside.remove(last(trimmed(from)));
    m.inside.put(last(trimmed(to)), n);
    dirty = true;
    return 0;
  }
  public static final int CREATE = 0100, ONLY = 0200, EMPTY = 01000, APPEND = 02000;
  public static synchronized int open(String path, int flags) { // the number of the open file, or less than 0: an error
    Node n = at(path);
    if (n == null) {
      if ((flags & CREATE) == 0) return -2;
      Node m = above(path);
      if (m == null) return -2;
      if (m.inside == null) return -20;
      n = new Node(false);
      m.inside.put(last(path), n);
      dirty = true;
    } else if ((flags & (CREATE | ONLY)) == (CREATE | ONLY)) return -17;
    if (n.inside != null && (flags & 3) != 0) return -21;
    if ((flags & EMPTY) != 0) { n.size = 0; n.data = new byte[0]; dirty = true; }
    Open o = new Open();
    o.node = n;
    o.kind = n.kind;
    o.reads = (flags & 3) != 1;
    o.writes = (flags & 3) != 0;
    o.append = (flags & APPEND) != 0;
    return add(o);
  }
  private static void device(String path, int kind) { Node n = new Node(false); n.kind = kind; put(path, n); }
  public static synchronized int add(Open o) {
    for (int i = 3; i < OPEN.size(); i++) if (OPEN.get(i) == null) { OPEN.set(i, o); return i; }
    OPEN.add(o);
    return OPEN.size() - 1;
  }
  public static int add(byte[] b) { // a file without a name, that is read
    Open o = new Open();
    o.node = new Node(false);
    o.node.data = b;
    o.node.size = b.length;
    o.reads = true;
    return add(o);
  }
  public static synchronized Open open(int i) { return i < 0 || i >= OPEN.size() ? null : (Open) OPEN.get(i); }
  public static synchronized void close(int i) { Open o = open(i); if (i > 2) OPEN.set(i, null); if (o != null && o.writes && o.kind == 0) keep(); }
  public static synchronized int read(Open o, long at, byte[] b, int from, int n) {
    if (o.kind == 3) { long a = Machine.nanos() * 0x5DEECE66DL + 11; for (int i = 0; i < n; i++) { a ^= a << 13; a ^= a >>> 7; a ^= a << 17; b[from + i] = (byte) (a >> 24); } return n; }
    if (o.kind != 0) return 0;
    int got = (int) Math.min(n, o.node.size - at);
    if (got <= 0) return 0;
    System.arraycopy(o.node.data, (int) at, b, from, got);
    return got;
  }
  public static synchronized int write(Open o, long at, byte[] b, int from, int n) {
    if (o.kind == 1) { for (int i = 0; i < n; i++) Machine.print(b[from + i]); return n; }
    if (o.kind != 0) return n;
    o.node.room((int) at + n);
    System.arraycopy(b, from, o.node.data, (int) at, n);
    if (at + n > o.node.size) o.node.size = (int) at + n;
    o.node.changed = time();
    dirty = true;
    return n;
  }
  public static synchronized byte[] bytes(java.io.FileDescriptor f, long at, long n) { // of an open file, n of them or all that follow
    Open o = open(f.getInt$());
    if (o == null || o.kind != 0 || at > o.node.size) return new byte[0];
    return Arrays.copyOfRange(o.node.data, (int) at, (int) (at + Math.min(n < 0 ? Long.MAX_VALUE : n, o.node.size - at)));
  }
  public static synchronized void size(Node n, long size) { n.room((int) size); for (int i = (int) size; i < n.size; i++) n.data[i] = 0; n.size = (int) size; dirty = true; }
  public static synchronized byte[] bytes(String path) { Node n = at(path); return n == null || n.inside != null ? null : Arrays.copyOf(n.data, n.size); }

  // What is kept: the files of the app and of the memory card, one after the other: the name, then the bytes.
  // Those for which there is no room are left out.
  static synchronized void kept() {
    if (!dirty) return;
    dirty = false;
    try {
      Kept k = new Kept();
      DataOutputStream out = new DataOutputStream(k);
      write(out, k, KEPT, at(KEPT));
      write(out, k, CARD, at(CARD));
      out.writeUTF("");
      out.flush();
      Machine.saved(k.at);
    } catch (IOException e) {}
  }
  // Files that a program wrote are kept a moment later, so that many of them are kept at once.
  private static Thread keeper;
  private static synchronized void keep() { if (dirty && keeper == null) { keeper = new Thread(new Keeper(), "keeper"); keeper.setDaemon(true); keeper.start(); } }
  static void afterAMoment() { try { Thread.sleep(300); } catch (InterruptedException e) {} synchronized (Files.class) { keeper = null; kept(); } }
  private static void write(DataOutputStream out, Kept k, String path, Node n) throws IOException {
    for (Iterator i = n.inside.entrySet().iterator(); i.hasNext(); ) {
      Map$Entry e = (Map$Entry) i.next();
      Node m = (Node) e.getValue();
      String s = path + "/" + e.getKey();
      if (s.endsWith("/cache")) continue;
      if (!k.has(m.size + s.length() * 3 + 32)) { Machine.log("no room to keep " + s); continue; }
      out.writeUTF(s);
      out.writeInt(m.inside != null ? -1 : m.size);
      if (m.inside == null) out.write(m.data, 0, m.size); else write(out, k, s, m);
    }
  }
  private static void restore() {
    try {
      DataInputStream in = new DataInputStream(new ByteArrayInputStream(Machine.load()));
      for (String s = in.readUTF(); s.length() > 0; s = in.readUTF()) {
        int n = in.readInt();
        Node m = new Node(n < 0);
        if (n > 0) { m.data = new byte[n]; m.size = n; in.readFully(m.data); }
        put(s, m);
      }
    } catch (IOException e) {}
    dirty = false;
  }
}
