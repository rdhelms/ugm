// What the class library asks of UGM's Java machine (machines/java), and what it does itself for the machine: how texts become bytes,
// the exceptions that instructions throw, and how a program starts.
package ugm;

import java.io.*;
import java.util.*;

public final class Machine {
  private Machine() {}
  public static final Random RANDOM = new Random();
  @At(60) public static native byte[] file(String name);  // of the program's archive or the library's; null: there is none
  @At(61) public static native int event(long ms);  // the next thing that the person did, waiting so long for it: 0 nothing
  @At(62) public static native void show(int[] dots, int wide, int x, int y, int w, int h);
  @At(63) public static native void exit(int why);
  @At(64) public static native int threads();
  @At(65) static native String name(int number, int kind);  // of a class (0), of what a class, method or field is called (1)
  @At(66) private static native int saved(int at, byte[] b, int from, int n, boolean writes);  // how many bytes can be kept
  @At(67) public static native int setting(int which);  // 0 and 1: the size of the screen; 2: whether it is touched
  @At(68) static native void print(int v);

  // A path without "." and "..".
  public static String straight(String s) {
    if (s.indexOf("./") < 0 && s.indexOf("//") < 0) return s;
    Vector parts = new Vector();
    for (int at = 0; at <= s.length();) {
      int to = s.indexOf('/', at);
      if (to < 0) to = s.length();
      String part = s.substring(at, to);
      if (part.equals("..")) { if (parts.size() > 0) parts.removeElementAt(parts.size() - 1); } else if (part.length() > 0 && !part.equals(".")) parts.addElement(part);
      at = to + 1;
    }
    StringBuffer b = new StringBuffer();
    for (int i = 0; i < parts.size(); i++) b.append(i > 0 ? "/" : "").append(parts.elementAt(i));
    return b.toString();
  }

  // What the program's manifest says, by its names.
  private static Hashtable manifest;
  public static synchronized Hashtable manifest() {
    if (manifest != null) return manifest;
    manifest = new Hashtable();
    byte[] b = file("META-INF/MANIFEST.MF");
    if (b == null) return manifest;
    String s = new String(Text.read(b, 0, b.length, Text.UTF8)).replace('\r', '\n') + "\n";
    String line = "";
    for (int at = 0; at < s.length();) {
      int to = s.indexOf('\n', at);
      if (to > at && s.charAt(at) == ' ') line += s.substring(at + 1, to);
      else if (to > at) { enter(line); line = s.substring(at, to); }
      at = to + 1;
    }
    enter(line);
    return manifest;
  }
  private static void enter(String line) {
    int colon = line.indexOf(':');
    if (colon > 0) manifest.put(line.substring(0, colon).trim(), line.substring(colon + 1).trim());
  }

  private static final Hashtable PROPERTIES = new Hashtable();
  static {
    String[] all = {
      "microedition.platform", "UGM", "microedition.configuration", "CLDC-1.1", "microedition.profiles", "MIDP-2.0", "microedition.encoding", "ISO-8859-1",
      "microedition.locale", "en-US", "microedition.media.version", "1.1", "supports.mixing", "true", "supports.audio.capture", "false", "supports.video.capture", "false",
      "microedition.hostname", "localhost", "file.separator", "/", "line.separator", "\n", "java.version", "1.3" };
    for (int i = 0; i < all.length; i += 2) PROPERTIES.put(all[i], all[i + 1]);
  }
  public static String property(String name) { return (String) PROPERTIES.get(name); }

  // The first bytes that are kept from one time to the next are the number of those that follow them.
  public static byte[] load() {
    byte[] four = new byte[4];
    int room = saved(0, four, 0, 4, false);
    int n = (four[0] & 255) << 24 | (four[1] & 255) << 16 | (four[2] & 255) << 8 | four[3] & 255;
    if (n < 0 || n > room - 4) n = 0;
    byte[] b = new byte[n];
    saved(4, b, 0, n, false);
    return b;
  }
  public static int room() { return saved(0, new byte[0], 0, 0, false) - 4; }
  public static void save(byte[] b, int n) {
    saved(0, new byte[] { (byte) (n >> 24), (byte) (n >> 16), (byte) (n >> 8), (byte) n }, 0, 4, true);
    saved(4, b, 0, n, true);
  }

  // The machine starts here. The program is a suite of MIDlets, or a class with a method that begins as programs for other
  // computers do, which its manifest names (Main-Class) or which is called Main.
  private static void start() { new Thread(new First(), "main").start(); }
  static void begun(Thread t) { t.begun(); }
  static void run() {
    try {
      if (manifest().get("MIDlet-1") != null || manifest.get("Main-Class") == null && file("Main.class") == null) Suite.start();
      else {
        String s = (String) manifest.get("Main-Class");
        begin(Class.forName(s == null ? "Main" : s));
      }
    } catch (Throwable t) {
      System.err.print("Exception in thread \"main\" ");
      t.printStackTrace();
      if (manifest.get("MIDlet-1") != null) Suite.failed(t);
    }
  }
  @At(69) private static native void begin(Class c);  // calls its method main
}

final class First implements Runnable { public void run() { Machine.run(); } }

// What a program prints.
public final class Printed extends OutputStream {
  public void write(int v) { Machine.print(v); }
}

// The exceptions that instructions of the machine throw, which calls this in the place of the instruction.
final class Faults {
  static final OutOfMemoryError FULL = new OutOfMemoryError();
  static final StackOverflowError DEEP = new StackOverflowError();
  static void raise(int kind, int value) throws Throwable {
    switch (kind) {
      case 1: throw new NullPointerException();
      case 2: throw new ArrayIndexOutOfBoundsException(value);
      case 3: throw new ArithmeticException("/ by zero");
      case 4: throw new ClassCastException(Machine.name(value, 0));
      case 5: throw new NegativeArraySizeException(Integer.toString(value));
      case 6: throw new ArrayStoreException(Machine.name(value, 0));
      case 7: throw FULL;
      case 8: throw DEEP;
      case 9: throw new IllegalMonitorStateException();
      case 10: throw new NoClassDefFoundError(Machine.name(value, 1));
      case 11: throw new NoSuchMethodError(Machine.name(value, 1));
      case 12: throw new NoSuchFieldError(Machine.name(value, 1));
      case 13: throw new AbstractMethodError(Machine.name(value, 1));
      case 14: throw new InstantiationException(Machine.name(value, 0));
      case 15: throw new InterruptedException();
      case 16: throw new StringIndexOutOfBoundsException(value);
      case 17: throw new IncompatibleClassChangeError(Machine.name(value, 0));
      case 18: throw new CloneNotSupportedException(Machine.name(value, 0));
      case 19: throw new IndexOutOfBoundsException();
      case 20: throw new ExceptionInInitializerError(Machine.name(value, 0));
      case 21: throw new NoSuchMethodError("native");
      default: throw new VirtualMachineError("" + kind);
    }
  }
}

// How characters are written as bytes.
public final class Text {
  private Text() {}
  public static final int LATIN = 1, ASCII = 2, UTF8 = 3, UTF16 = 4, UTF16BE = 5, UTF16LE = 6, CYRILLIC = 7;
  // Windows-1251, 128 to 191.
  private static final String CP1251 = "\u0402\u0403\u201a\u0453\u201e\u2026\u2020\u2021\u20ac\u2030\u0409\u2039\u040a\u040c\u040b\u040f\u0452\u2018\u2019\u201c\u201d\u2022\u2013\u2014\ufffd\u2122\u0459\u203a\u045a\u045c\u045b\u045f"
    + "\u00a0\u040e\u045e\u0408\u00a4\u0490\u00a6\u00a7\u0401\u00a9\u0404\u00ab\u00ac\u00ad\u00ae\u0407\u00b0\u00b1\u0406\u0456\u0491\u00b5\u00b6\u00b7\u0451\u2116\u0454\u00bb\u0458\u0405\u0455\u0457";
  public static int kind(String name) throws UnsupportedEncodingException {
    String s = name.toUpperCase().replace('_', '-');
    if (s.equals("UTF-8") || s.equals("UTF8")) return UTF8;
    if (s.equals("ISO-8859-1") || s.equals("ISO8859-1") || s.equals("ISO88591") || s.equals("LATIN1") || s.equals("WINDOWS-1252") || s.equals("CP1252")) return LATIN;
    if (s.equals("US-ASCII") || s.equals("ASCII")) return ASCII;
    if (s.equals("UTF-16") || s.equals("UNICODE") || s.equals("ISO-10646-UCS-2")) return UTF16;
    if (s.equals("UTF-16BE") || s.equals("UCS-2BE")) return UTF16BE;
    if (s.equals("UTF-16LE")) return UTF16LE;
    if (s.equals("WINDOWS-1251") || s.equals("CP1251")) return CYRILLIC;
    throw new UnsupportedEncodingException(name);
  }
  private static char wide(int c, int kind) {
    if (c < 128 || kind == LATIN) return (char) c;
    return kind == ASCII ? '\ufffd' : c < 192 ? CP1251.charAt(c - 128) : (char) (c - 192 + 0x410);
  }
  public static char[] read(byte[] b, int at, int n, int kind) {
    if (at < 0 || n < 0 || at > b.length - n) throw new StringIndexOutOfBoundsException(at < 0 ? at : n < 0 ? n : at + n);
    int size = 0;
    if (kind >= UTF16) {
      if (kind == CYRILLIC) {
        char[] c = new char[n];
        for (int i = 0; i < n; i++) c[i] = wide(b[at + i] & 255, kind);
        return c;
      }
      boolean low = kind == UTF16LE;
      if (kind == UTF16 && n >= 2 && ((b[at] & 255) << 8 | b[at + 1] & 255) == 0xfffe) { low = true; at += 2; n -= 2; }
      else if (kind == UTF16 && n >= 2 && ((b[at] & 255) << 8 | b[at + 1] & 255) == 0xfeff) { at += 2; n -= 2; }
      char[] c = new char[n / 2];
      for (int i = 0; i < c.length; i++) c[i] = (char) ((b[at + i * 2 + (low ? 1 : 0)] & 255) << 8 | b[at + i * 2 + (low ? 0 : 1)] & 255);
      return c;
    }
    char[] c = new char[n];
    if (kind != UTF8) {
      for (int i = 0; i < n; i++) c[i] = wide(b[at + i] & 255, kind);
      return c;
    }
    int end = at + n;
    while (at < end) {
      int v = b[at++] & 255;
      if (v < 128) { c[size++] = (char) v; continue; }
      int more = v >= 0xc2 && v < 0xe0 ? 1 : v >> 4 == 14 ? 2 : v >= 0xf0 && v < 0xf5 ? 3 : 0;
      int all = more == 1 ? v & 31 : more == 2 ? v & 15 : v & 7;
      int k = 0;
      while (k < more && at < end && (b[at] & 0xc0) == 0x80) {
        int w = b[at] & 63;
        if (k == 0 && (v == 0xe0 && w < 32 || v == 0xed && w >= 32 || v == 0xf0 && w < 16 || v == 0xf4 && w >= 16)) break;
        all = all << 6 | w;
        at++;
        k++;
      }
      if (k < more || more == 0) c[size++] = '\ufffd';
      else if (more == 3) { c[size++] = (char) (0xd800 + (all - 0x10000 >> 10)); c[size++] = (char) (0xdc00 + (all & 1023)); }
      else c[size++] = (char) all;
    }
    if (size == n) return c;
    char[] d = new char[size];
    System.arraycopy(c, 0, d, 0, size);
    return d;
  }
  public static byte[] write(String s, int kind) {
    int n = s.length();
    if (kind == UTF16 || kind == UTF16BE || kind == UTF16LE) {
      int from = kind == UTF16 ? 2 : 0;
      byte[] b = new byte[n * 2 + from];
      if (from == 2) { b[0] = (byte) 0xfe; b[1] = (byte) 0xff; }
      for (int i = 0; i < n; i++) {
        char c = s.charAt(i);
        b[from + i * 2] = (byte) (kind == UTF16LE ? c : c >> 8);
        b[from + i * 2 + 1] = (byte) (kind == UTF16LE ? c >> 8 : c);
      }
      return b;
    }
    byte[] b = new byte[n];
    int i = 0;
    for (; i < n; i++) {
      char c = s.charAt(i);
      if (kind == UTF8 && c >= 128) break;
      int v = c;
      if (kind == ASCII && c > 127 || kind == LATIN && c > 255) v = '?';
      if (kind == CYRILLIC && c > 127) v = c >= 0x410 && c < 0x450 ? c - 0x410 + 192 : CP1251.indexOf(c) >= 0 ? CP1251.indexOf(c) + 128 : '?';
      b[i] = (byte) v;
    }
    if (i == n) return b;
    byte[] d = new byte[i + (n - i) * 3];
    System.arraycopy(b, 0, d, 0, i);
    int at = i;
    for (; i < n; i++) {
      int c = s.charAt(i);
      if (c < 128) { d[at++] = (byte) c; continue; }
      if (c < 0x800) { d[at++] = (byte) (0xc0 | c >> 6); d[at++] = (byte) (0x80 | c & 63); continue; }
      if (c >= 0xd800 && c < 0xe000) {
        int next = c < 0xdc00 && i + 1 < n ? s.charAt(i + 1) : 0;
        if (next < 0xdc00 || next >= 0xe000) { d[at++] = '?'; continue; }
        i++;
        c = 0x10000 + (c - 0xd800 << 10) + next - 0xdc00;
        d[at++] = (byte) (0xf0 | c >> 18);
        d[at++] = (byte) (0x80 | c >> 12 & 63);
      } else d[at++] = (byte) (0xe0 | c >> 12);
      d[at++] = (byte) (0x80 | c >> 6 & 63);
      d[at++] = (byte) (0x80 | c & 63);
    }
    b = new byte[at];
    System.arraycopy(d, 0, b, 0, at);
    return b;
  }
  // The next character of a stream, or -1 at its end.
  public static int next(InputStream in, int kind) throws IOException {
    int v = in.read();
    if (v < 0) return -1;
    if (kind == UTF16 || kind == UTF16BE || kind == UTF16LE) {
      int w = in.read();
      if (w < 0) return 0xfffd;
      v = kind == UTF16LE ? w << 8 | v : v << 8 | w;
      return kind == UTF16 && v == 0xfeff ? next(in, kind) : v;
    }
    if (kind != UTF8 || v < 128) return wide(v, kind == UTF8 ? LATIN : kind);
    int more = v >> 5 == 6 ? 1 : v >> 4 == 14 ? 2 : 0;
    if (more == 0) return 0xfffd;
    int all = more == 1 ? v & 31 : v & 15;
    for (int k = 0; k < more; k++) { int w = in.read(); if (w < 0) return 0xfffd; all = all << 6 | w & 63; }
    return all;
  }
}
