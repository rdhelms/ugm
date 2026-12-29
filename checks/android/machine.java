// What UGM's machine for Android does itself for the class library (machines/java, machines/android), and what the machine asks of the
// library: how a thread begins, and the exceptions that instructions throw.
package ugm;

import java.io.*;
import java.lang.reflect.*;
import java.util.*;

public final class Machine {
  private Machine() {}
  @At(48) public static native boolean begin(Thread t);  // `begun` runs in a thread of its own, if there is one left
  @At(60) public static native byte[] file(String name);  // of the program's archive or the library's; null: there is none
  @At(130) public static native String fileName(int i);  // of the program's archive; null: there are no more
  public static void log(String s) { for (int i = 0; i < s.length(); i++) print(s.charAt(i)); print('\n'); }
  public static void unanswered(String what) { if (ASKED.add(what)) log("not described: " + what); }
  private static final HashSet ASKED = new HashSet();
  @At(61) public static native int event(long ms);
  @At(63) public static native void exit(int why);
  @At(66) private static native int saved(int at, byte[] b, int from, int n, boolean writes);  // how many bytes can be kept
  @At(68) public static native void print(int v);

  // Classes and their members by number (machines/java/reflect.ugm).
  @At(100) public static native Class find(String name, boolean start);  // null: there is none
  public static final int FLAGS = 0, IS_ARRAY = 1, INTERFACES = 2, OWN = 3, FIELD = 4, FIELDS = 5, METHOD = 6, METHODS = 7, STATE = 8, DEX = 9, DEX_CLASS = 10;
  @At(101) public static native int fact(Class c, int what);
  public static final int UP = 0, ELEMENT = 1, INTERFACE = 2;
  @At(102) public static native Class other(Class c, int what, int i);
  public static final int FIELD_FLAGS = 0, METHOD_FLAGS = 1, PLACE = 2;
  @At(103) public static native int memberFact(int m, int what);
  public static final int FIELD_NAME = 0, FIELD_TYPE = 1, METHOD_NAME = 2, METHOD_TYPE = 3;
  @At(104) public static native String text(int m, int what);
  @At(105) public static native Class classOf(int m, boolean method);
  // The result is an object, or the bits of a number.
  @At(106) public static native Object call(int m, Object[] refs, long[] values);
  @At(106) public static native long bits(int m, Object[] refs, long[] values);
  @At(107) public static native Object get(Object o, int field);
  @At(107) public static native long getBits(Object o, int field);
  @At(108) public static native void put(Object o, int field, Object v);
  @At(108) public static native void putBits(Object o, int field, long v);
  @At(109) public static native Object make(Class c);  // without its constructor
  @At(110) public static native Object array(Class c, int n);
  @At(112) public static native int[] trace();  // the methods that run, the innermost first
  @At(121) static native java.lang.ref.Reference cleared();
  @At(124) public static native Class named(String name);  // also a type of numbers

  @At(131) private static native void define(Class c, byte[] file);
  public static Class define(String name, byte[] file) { define(named(name), file); return find(name, false); }
  @At(132) public static native int dex(int at);  // what a .dex file says there
  @At(125) public static native long nanos();
  // Memory by its address, in bytes: that of the first element of an array, and a number of up to 8 bytes.
  @At(111) public static native long address(Object array);
  @At(126) public static native long peek(long at, int size);
  @At(127) public static native void poke(long at, int size, long v);
  @At(128) public static native void copy(long from, long to, int n);
  @At(129) static native Object unused();  // the next object whose `finalize` is to run

  public static Class type(String s, int at) { // of a descriptor that begins at `at`
    switch (s.charAt(at)) {
      case 'Z': return Boolean.TYPE;
      case 'B': return Byte.TYPE;
      case 'C': return Character.TYPE;
      case 'S': return Short.TYPE;
      case 'I': return Integer.TYPE;
      case 'J': return Long.TYPE;
      case 'F': return Float.TYPE;
      case 'D': return Double.TYPE;
      case 'V': return named("void");
      default:
    }
    String name = s.substring(at, end(s, at));
    if (name.charAt(0) == 'L') name = name.substring(1, name.length() - 1);
    Class c = find(name, false);
    if (c == null) throw new NoClassDefFoundError(name);
    return c;
  }
  public static int end(String s, int at) {
    while (s.charAt(at) == '[') at++;
    return s.charAt(at) == 'L' ? s.indexOf(';', at) + 1 : at + 1;
  }
  public static Class[] parameters(String s) {
    int n = 0;
    for (int at = 1; s.charAt(at) != ')'; at = end(s, at)) n++;
    Class[] all = new Class[n];
    n = 0;
    for (int at = 1; s.charAt(at) != ')'; at = end(s, at)) all[n++] = type(s, at);
    return all;
  }

  // Calls method m of object o, whose arguments are objects where its parameters are numbers.
  public static Object invoke(int m, Class[] types, Object o, Object[] args) throws InvocationTargetException {
    boolean still = (memberFact(m, METHOD_FLAGS) & Modifier.STATIC) != 0;
    Object[] refs = new Object[types.length * 2 + 1];
    long[] values = new long[types.length * 2 + 1];
    int at = 0;
    if (!still) refs[at++] = o;
    for (int i = 0; i < types.length; i++) {
      Class t = types[i];
      if (!t.isPrimitive()) refs[at++] = args[i];
      else {
        values[at++] = bits(t, args[i]);
        if (t == Long.TYPE || t == Double.TYPE) at++;
      }
    }
    String type = text(m, METHOD_TYPE);
    char r = type.charAt(type.indexOf(')') + 1);
    try {
      if (r == 'L' || r == '[' || r == 'V') { Object v = call(m, refs, values); return r == 'V' ? null : v; }
      return boxed(r, bits(m, refs, values));
    } catch (Throwable t) { throw new InvocationTargetException(t); }
  }
  public static long bits(Class t, Object v) {
    if (v == null) throw new NullPointerException();
    if (t == Boolean.TYPE) return ((Boolean) v).booleanValue() ? 1L : 0L;
    if (t == Character.TYPE) return ((Character) v).charValue();
    if (v instanceof Character) v = Integer.valueOf(((Character) v).charValue());
    Number n = (Number) v;
    if (t == Float.TYPE) return Float.floatToRawIntBits(n.floatValue()) & 0xffffffffL;
    if (t == Double.TYPE) return Double.doubleToRawLongBits(n.doubleValue());
    return t == Long.TYPE ? n.longValue() : n.intValue() & 0xffffffffL;
  }
  public static Object boxed(char t, long v) {
    switch (t) {
      case 'Z': return Boolean.valueOf(v != 0);
      case 'B': return Byte.valueOf((byte) v);
      case 'C': return Character.valueOf((char) v);
      case 'S': return Short.valueOf((short) v);
      case 'I': return Integer.valueOf((int) v);
      case 'J': return Long.valueOf(v);
      case 'F': return Float.valueOf(Float.intBitsToFloat((int) v));
      default: return Double.valueOf(Double.longBitsToDouble(v));
    }
  }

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
  public static int save(int at, byte[] b, int n) { return saved(4 + at, b, 0, n, true) - 4; } // and how many there is room for
  public static void saved(int n) { saved(0, new byte[] { (byte) (n >> 24), (byte) (n >> 16), (byte) (n >> 8), (byte) n }, 0, 4, true); }

  // The class loader of the program.
  private static ClassLoader loader;
  public static synchronized ClassLoader loader() {
    if (loader == null) loader = new Loader();
    return loader;
  }

  // The machine starts here.
  private static void start() {
    Thread t = Thread.currentThread();
    begin(First.main(t));
  }
  static void begun(Thread t) {
    if (t instanceof First) ((First) t).own();
    try {
      try { t.run(); } catch (Throwable e) {
        Thread$UncaughtExceptionHandler h = t.getUncaughtExceptionHandler();
        try { if (h != null) h.uncaughtException(t, e); } catch (Throwable own) { e.printStackTrace(); throw own; }
      }
    } catch (Throwable e) { e.printStackTrace(); }
    ThreadGroup g = t.group;
    if (g != null) g.removeThread(t);
    synchronized (t.lock) { t.threadPtr = 0L; t.lock.notifyAll(); }
  }
  static void run() throws Throwable {
    new Ends().start();
    if (file("AndroidManifest.xml") != null) { Phone.start(); return; }
    byte[] m = file("META-INF/MANIFEST.MF");
    if (m == null || new String(m).indexOf("Main-Class: ") < 0) { Home.show("This is no app for Android."); return; }
    String main = property(new String(m), "Main-Class: ");
    find(main, true).getMethod("main", new Class[] { String[].class }).invoke(null, new Object[] { new String[0] });
  }
  private static String property(String s, String name) {
    int at = s.indexOf(name) + name.length();
    int to = s.indexOf('\n', at);
    return s.substring(at, to < 0 ? s.length() : to).trim();
  }
}

// The first thread, which Android calls main.
final class First extends Thread {
  First(ThreadGroup g) { super(1L, "main", g, false); }
  static First main(Thread t) { return new First(ThreadGroup.mMain); }
  void own() {}
  public void run() {
    try { Machine.run(); } catch (InvocationTargetException t) { throw t.getCause(); }
  }
}

// Runs `finalize` of the objects that nothing refers to any more, and gives references to their queues.
final class Ends extends Thread {
  Ends() { super("FinalizerDaemon"); setDaemon(true); }
  public void run() {
    for (;;) {
      for (java.lang.ref.Reference r = Machine.cleared(); r != null; r = Machine.cleared()) r.enqueueInternal();
      for (Object o = Machine.unused(); o != null; o = Machine.unused()) try { o.finalize(); } catch (Throwable t) {}
      try { sleep(5L); } catch (InterruptedException e) {}
    }
  }
}

// The program's classes, and then the library's.
final class Loader extends ClassLoader {
  Loader() { super(BootClassLoader.getInstance()); }
  protected Class loadClass(String name, boolean resolve) throws ClassNotFoundException {
    Class c = Machine.find(name, false);
    if (c == null) throw new ClassNotFoundException("Didn't find class \"" + name + "\" on path: DexPathList");
    return c;
  }
  protected Package getPackage(String name) { Package p = super.getPackage(name); return p != null || name == null ? p : definePackage(name, "Unknown", "0.0", "Unknown", "Unknown", "0.0", "Unknown", null); }
  public String findLibrary(String name) { return null; }
  public InputStream getResourceAsStream(String name) {
    byte[] b = Machine.file(name);
    return b == null ? null : new ByteArrayInputStream(b);
  }
}

// The exceptions that instructions of the machine throw, which calls this in the place of the instruction.
final class Faults {
  static final OutOfMemoryError FULL = new OutOfMemoryError("Out of memory");
  private static boolean again;
  static final StackOverflowError DEEP = new StackOverflowError();
  static void raise(int kind, int value, int other, Object about) throws Throwable {
    switch (kind) {
      case 1: throw new NullPointerException();
      case 2: throw new ArrayIndexOutOfBoundsException(about == null ? "index=" + value : "length=" + Array.getLength(about) + "; index=" + value);
      case 3: throw new ArithmeticException("divide by zero");
      case 4: throw new ClassCastException(name(value) + " cannot be cast to " + name(other));
      case 5: throw new NegativeArraySizeException(Integer.toString(value));
      case 6: throw new ArrayStoreException(name(value) + " cannot be stored in an array of type " + name(other));
      case 7: if (!again) { again = true; FULL.fillInStackTrace(); again = false; } throw FULL;   // where it happened, if there is room to say so
      case 8: throw DEEP;
      case 9: throw new IllegalMonitorStateException("object not locked by thread");
      case 10: throw new NoClassDefFoundError(symbol(value));
      case 11: throw new NoSuchMethodError(symbol(value));
      case 12: throw new NoSuchFieldError(symbol(value));
      case 13: throw new AbstractMethodError("abstract method not implemented: " + symbol(value));
      case 14: throw new InstantiationError(name(value));
      case 15: throw new InterruptedException();
      case 16: throw new StringIndexOutOfBoundsException("length=" + ((String) about).length() + "; index=" + value);
      case 17: throw new IncompatibleClassChangeError(name(value));
      case 18: throw new CloneNotSupportedException(name(value));
      case 19: throw new IndexOutOfBoundsException();
      case 20: if (about instanceof Error) throw (Error) about; throw new ExceptionInInitializerError((Throwable) about);
      case 21: throw new UnsatisfiedLinkError(Machine.classOf(value, true).getName() + "." + Machine.text(value, Machine.METHOD_NAME) + ":" + Machine.text(value, Machine.METHOD_TYPE));
      default: throw new InternalError("" + kind);
    }
  }
  @At(65) private static native String name(int number, int kind);
  private static String name(int c) { return name(c, 0); }
  private static String symbol(int s) { return name(s, 1); }
}

// How texts become bytes: the character sets that every Android has.
public final class Coding extends java.nio.charset.Charset {
  public static final int UTF8 = 0, LATIN = 1, ASCII = 2, UTF16 = 3, UTF16BE = 4, UTF16LE = 5, WINDOWS = 6, UTF32 = 7, UTF32BE = 8, UTF32LE = 9;
  private static final String[] NAMES = { "UTF-8", "ISO-8859-1", "US-ASCII", "UTF-16", "UTF-16BE", "UTF-16LE", "windows-1252", "UTF-32", "UTF-32BE", "UTF-32LE" };
  // What windows-1252 has where ISO-8859-1 has signs that are not seen, from 128 on.
  static final String BETWEEN = "\u20ac\u0081\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u008d\u017d\u008f\u0090\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u009d\u017e\u0178";
  private static final String[] OTHERS = { "utf8,cp65001", "latin1,iso8859_1,iso8859-1,iso88591,iso-8859_1,iso_8859-1,l1,cp819,ibm819,csisolatin1", "ascii,us,iso646-us,ansi_x3.4-1968,cp367,ascii7,646", "utf16,unicode,utf_16", "utf_16be,x-utf-16be,unicodebigunmarked", "utf_16le,x-utf-16le,unicodelittleunmarked", "cp1252,ibm-5348", "utf32,utf_32", "utf_32be,x-utf-32be", "utf_32le,x-utf-32le" };
  final int kind;
  private Coding(int k) { super(NAMES[k], OTHERS[k].split(",")); kind = k; }
  public static java.nio.charset.Charset named(String s) {
    String t = s.toLowerCase(Locale.US);
    for (int i = 0; i < NAMES.length; i++) if (NAMES[i].equalsIgnoreCase(t) || ("," + OTHERS[i] + ",").indexOf("," + t + ",") >= 0) return new Coding(i);
    return null;
  }
  public static String[] names() { return (String[]) NAMES.clone(); }
  public boolean contains(java.nio.charset.Charset c) { return kind != LATIN && kind != ASCII && kind != WINDOWS || c.name().equals("US-ASCII") || c == this; }
  public java.nio.charset.CharsetEncoder newEncoder() { return new Encoder(this); }
  public java.nio.charset.CharsetDecoder newDecoder() { return new Decoder(this); }
}
final class Encoder extends java.nio.charset.CharsetEncoder {
  private final int kind;
  private boolean marked;
  Encoder(Coding c) { super(c, c.kind < 2 || c.kind == Coding.WINDOWS ? 1.1f : c.kind >= Coding.UTF32 ? 4.0f : 2.0f, c.kind == 0 ? 3.0f : c.kind == 3 ? 4.0f : c.kind == Coding.UTF32 ? 8.0f : c.kind > Coding.UTF32 ? 4.0f : c.kind == Coding.WINDOWS ? 1.0f : c.kind > 3 ? 2.0f : 1.0f, c.kind == Coding.UTF32 || c.kind == Coding.UTF32BE ? new byte[] { 0, 0, (byte) 0xff, (byte) 0xfd } : c.kind == Coding.UTF32LE ? new byte[] { (byte) 0xfd, (byte) 0xff, 0, 0 } : c.kind == 3 || c.kind == 4 ? new byte[] { (byte) 0xff, (byte) 0xfd } : c.kind == 5 ? new byte[] { (byte) 0xfd, (byte) 0xff } : new byte[] { (byte) '?' }); kind = c.kind; }
  public boolean isLegalReplacement(byte[] b) { return true; }
  protected void implReset() { marked = false; }
  protected java.nio.charset.CoderResult encodeLoop(java.nio.CharBuffer in, java.nio.ByteBuffer out) {
    while (in.hasRemaining()) {
      int at = in.position();
      int c = in.get();
      int n = 1;
      if (c >= 0xd800 && c < 0xe000) {
        if (c >= 0xdc00) { in.position(at); return java.nio.charset.CoderResult.malformedForLength(1); }
        if (!in.hasRemaining()) { in.position(at); return java.nio.charset.CoderResult.UNDERFLOW; }
        int d = in.get();
        if (d < 0xdc00 || d >= 0xe000) { in.position(at); return java.nio.charset.CoderResult.malformedForLength(1); }
        c = 0x10000 + (c - 0xd800 << 10) + d - 0xdc00;
        n = 2;
      }
      if (kind == Coding.UTF8) {
        int size = c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
        if (out.remaining() < size) { in.position(at); return java.nio.charset.CoderResult.OVERFLOW; }
        if (size == 1) out.put((byte) c);
        else {
          out.put((byte) (0xf00 >> size & 0xff | c >> 6 * (size - 1)));
          for (int i = size - 2; i >= 0; i--) out.put((byte) (0x80 | c >> 6 * i & 63));
        }
      } else if (kind <= Coding.ASCII || kind == Coding.WINDOWS) {
        if (kind == Coding.WINDOWS) { int k = c < 128 ? -1 : Coding.BETWEEN.indexOf((char) c); if (k >= 0 && c < 0x10000) c = 128 + k; else if (c >= 128 && c < 160) c = 256; }
        if (c > (kind == Coding.ASCII ? 127 : 255)) { in.position(at); return java.nio.charset.CoderResult.unmappableForLength(n); }
        if (!out.hasRemaining()) { in.position(at); return java.nio.charset.CoderResult.OVERFLOW; }
        out.put((byte) c);
      } else if (kind >= Coding.UTF32) {
        boolean mark = kind == Coding.UTF32 && !marked;
        if (out.remaining() < (mark ? 8 : 4)) { in.position(at); return java.nio.charset.CoderResult.OVERFLOW; }
        if (mark) { put(out, 0); put(out, 0xfeff); marked = true; }
        if (kind == Coding.UTF32LE) { put(out, c); put(out, c >> 16); } else { put(out, c >> 16); put(out, c); }
      } else {
        boolean mark = kind == Coding.UTF16 && !marked;
        if (out.remaining() < n * 2 + (mark ? 2 : 0)) { in.position(at); return java.nio.charset.CoderResult.OVERFLOW; }
        if (mark) { put(out, 0xfeff); marked = true; }
        if (n == 1) put(out, c); else { put(out, 0xd800 + (c - 0x10000 >> 10)); put(out, 0xdc00 + (c & 1023)); }
      }
    }
    return java.nio.charset.CoderResult.UNDERFLOW;
  }
  private void put(java.nio.ByteBuffer out, int c) {
    boolean low = kind == Coding.UTF16LE || kind == Coding.UTF32LE;
    out.put((byte) (low ? c : c >> 8));
    out.put((byte) (low ? c >> 8 : c));
  }
}
final class Decoder extends java.nio.charset.CharsetDecoder {
  private final int kind;
  private int order;  // of UTF-16 and UTF-32: 0 not known yet, 1 the high byte first, 2 the low one
  Decoder(Coding c) { super(c, c.kind == Coding.WINDOWS ? 1.0f : c.kind >= Coding.UTF32 ? 0.25f : c.kind > 2 ? 0.5f : 1.0f, 1.0f); kind = c.kind; implReset(); }
  protected void implReset() { order = kind == Coding.UTF16 || kind == Coding.UTF32 ? 0 : kind == Coding.UTF16LE || kind == Coding.UTF32LE ? 2 : 1; }
  protected java.nio.charset.CoderResult decodeLoop(java.nio.ByteBuffer in, java.nio.CharBuffer out) {
    while (in.hasRemaining()) {
      int at = in.position();
      int v = in.get() & 255;
      if (kind == Coding.LATIN || kind == Coding.WINDOWS || v < 128 && kind <= Coding.ASCII) {
        if (!out.hasRemaining()) { in.position(at); return java.nio.charset.CoderResult.OVERFLOW; }
        out.put(kind == Coding.WINDOWS && v >= 128 && v < 160 ? Coding.BETWEEN.charAt(v - 128) : (char) v);
        continue;
      }
      if (kind == Coding.ASCII) { in.position(at); return java.nio.charset.CoderResult.malformedForLength(1); }
      if (kind >= Coding.UTF32) {
        if (in.remaining() < 3) { in.position(at); return java.nio.charset.CoderResult.UNDERFLOW; }
        int w = in.get() & 255, x = in.get() & 255, y = in.get() & 255;
        int high = v << 24 | w << 16 | x << 8 | y, low = y << 24 | x << 16 | w << 8 | v;
        if (order == 0) { order = low == 0xfeff ? 2 : 1; if (low == 0xfeff || high == 0xfeff) continue; }
        int c = order == 2 ? low : high;
        if (c < 0 || c >= 0x110000 || c >= 0xd800 && c < 0xe000) { in.position(at); return java.nio.charset.CoderResult.malformedForLength(4); }
        if (out.remaining() < (c >= 0x10000 ? 2 : 1)) { in.position(at); return java.nio.charset.CoderResult.OVERFLOW; }
        if (c < 0x10000) out.put((char) c);
        else { out.put((char) (0xd800 + (c - 0x10000 >> 10))); out.put((char) (0xdc00 + (c & 1023))); }
        continue;
      }
      if (kind >= Coding.UTF16) {
        if (!in.hasRemaining()) { in.position(at); return java.nio.charset.CoderResult.UNDERFLOW; }
        int w = in.get() & 255;
        if (order == 0) {
          order = v == 0xff && w == 0xfe ? 2 : 1;
          if (v == 0xff && w == 0xfe || v == 0xfe && w == 0xff) continue;
        }
        if (!out.hasRemaining()) { in.position(at); return java.nio.charset.CoderResult.OVERFLOW; }
        out.put((char) (order == 2 ? w << 8 | v : v << 8 | w));
        continue;
      }
      int more = v >= 0xc2 && v < 0xe0 ? 1 : v >> 4 == 14 ? 2 : v >= 0xf0 && v < 0xf5 ? 3 : 0;
      if (more == 0) { in.position(at); return java.nio.charset.CoderResult.malformedForLength(1); }
      int all = v & (more == 1 ? 31 : more == 2 ? 15 : 7);
      for (int k = 0; k < more; k++) {
        if (!in.hasRemaining()) { in.position(at); return java.nio.charset.CoderResult.UNDERFLOW; }
        int w = in.get() & 255;
        if ((w & 0xc0) != 0x80 || k == 0 && (v == 0xe0 && w < 0xa0 || v == 0xed && w >= 0xa0 || v == 0xf0 && w < 0x90 || v == 0xf4 && w >= 0x90)) { in.position(at); return java.nio.charset.CoderResult.malformedForLength(k + 1); }
        all = all << 6 | w & 63;
      }
      if (out.remaining() < (more == 3 ? 2 : 1)) { in.position(at); return java.nio.charset.CoderResult.OVERFLOW; }
      if (more < 3) out.put((char) all);
      else { out.put((char) (0xd800 + (all - 0x10000 >> 10))); out.put((char) (0xdc00 + (all & 1023))); }
    }
    return java.nio.charset.CoderResult.UNDERFLOW;
  }
}
