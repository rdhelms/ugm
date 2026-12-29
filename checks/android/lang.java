// What java.lang asks of the machine: the methods that Android has in native code, and a few whose own code only made up for that.
package java.lang;

import java.io.*;
import java.lang.reflect.*;
import java.util.*;
import ugm.*;

final class Object$Native {
  @At(1) static native Class getClass(Object o);
  @At(2) static native int hashCode(Object o);
  @At(4) static native void notify(Object o);
  @At(5) static native void notifyAll(Object o);
  @At(6) private static native void waits(Object o, long ms);
  static void wait(Object o, long ms, int ns) throws InterruptedException { waits(o, ns > 0 ? ms + 1 : ms); }
  @At(123) static native Object internalClone(Object o, Cloneable same);
}

final class Class$Native {
  static Class classForName(String name, boolean start, ClassLoader loader) throws ClassNotFoundException {
    Class c = name.indexOf('/') >= 0 ? null : Machine.find(name, start);
    if (c == null) throw new ClassNotFoundException(name);
    return c;
  }
  static ClassLoader getClassLoader(Class c) {
    Class e = c;
    while (Machine.fact(e, Machine.IS_ARRAY) == 1) e = Machine.other(e, Machine.ELEMENT, 0);
    return Machine.fact(e, Machine.OWN) == 1 ? Machine.loader() : BootClassLoader.getInstance();
  }
  static String getSignatureAttribute(Class c) { return Told.signature(c); }
  static Class getComponentType(Class c) { return Machine.other(c, Machine.ELEMENT, 0); }
  static java.lang.annotation.Annotation[] getDeclaredAnnotations0(Class c) { return Dex.notes(c, Dex.ofClass(c)); }
  static Class[] getDeclaredClasses0(Class c, boolean open) { return Told.inside(c); }
  private static int[] members(Class c, boolean methods, int kind, boolean open) { // kind: 1 constructors, 0 others
    int from = Machine.fact(c, methods ? Machine.METHOD : Machine.FIELD);
    int size = c.isPrimitive() || c.isArray() ? 0 : Machine.fact(c, methods ? Machine.METHODS : Machine.FIELDS);
    int[] all = new int[size];
    int n = 0;
    for (int i = from; i < from + size; i++) {
      if (open && (Machine.memberFact(i, methods ? Machine.METHOD_FLAGS : Machine.FIELD_FLAGS) & Modifier.PUBLIC) == 0) continue;
      if (methods) {
        String s = Machine.text(i, Machine.METHOD_NAME);
        if (s.equals("<clinit>") || s.equals("<init>") != (kind == 1)) continue;
      }
      all[n++] = i;
    }
    int[] found = new int[n];
    System.arraycopy(all, 0, found, 0, n);
    return found;
  }
  static Constructor[] getDeclaredConstructors0(Class c, boolean open) {
    int[] all = members(c, true, 1, open);
    Constructor[] r = new Constructor[all.length];
    for (int i = 0; i < all.length; i++) r[i] = new Constructor((long) all[i]);
    return r;
  }
  static Field[] getDeclaredFields0(Class c, boolean open) {
    int[] all = members(c, false, 0, open);
    Field[] r = new Field[all.length];
    for (int i = 0; i < all.length; i++) r[i] = new Field((long) all[i]);
    return r;
  }
  static Method[] getDeclaredMethods0(Class c, boolean open) {
    int[] all = members(c, true, 0, open);
    Method[] r = new Method[all.length];
    for (int i = 0; i < all.length; i++) r[i] = new Method((long) all[i]);
    return r;
  }
  static Class getDeclaringClass(Class c) { return c.isArray() ? null : Told.outer(c); }
  static Class getEnclosingClass(Class c) {
    Class o = getDeclaringClass(c);
    if (o != null || c.isArray()) return o;
    Object m = Told.around(c);
    return m == null ? null : m instanceof Method ? ((Method) m).getDeclaringClass() : ((Constructor) m).getDeclaringClass();
  }
  static Constructor getEnclosingConstructor(Class c) { Object m = Told.around(c); return m instanceof Constructor ? (Constructor) m : null; }
  static Method getEnclosingMethod(Class c) { Object m = Told.around(c); return m instanceof Method ? (Method) m : null; }
  static Class[] getInterfaces(Class c) {
    if (c.isArray()) return new Class[] { Cloneable.class, Serializable.class };
    Class[] all = new Class[c.isPrimitive() ? 0 : Machine.fact(c, Machine.INTERFACES)];
    for (int i = 0; i < all.length; i++) all[i] = Machine.other(c, Machine.INTERFACE, i);
    return all;
  }
  static int getModifiers(Class c, boolean ignored) {
    if (c.isPrimitive()) return Modifier.PUBLIC | Modifier.FINAL | Modifier.ABSTRACT;
    if (!c.isArray()) { int f = ignored ? -1 : Told.innerFlags(c); if (f >= 0) return f; }
    if (!c.isArray()) return Machine.fact(c, Machine.FLAGS) & 0x761f;
    Class e = c;
    while (e.isArray()) e = e.getComponentType();
    return getModifiers(e, false) & 15 | Modifier.FINAL | Modifier.ABSTRACT;
  }
  @At(8) private static native String whole(Class c);
  static String getName0(Class c) { String s = whole(c); if (!isPrimitive(c)) return s; char k = s.charAt(0); return k == 'b' ? (s.equals("byte") ? "B" : "Z") : k == 'l' ? "J" : String.valueOf((char) (k - 32)); }
  static String getInnerClassName(Class c) {
    if (Told.innerFlags(c) < 0) return c.getName();
    String s = Told.innerName(c);
    return s == null ? "" : s;
  }
  static Class getSuperclass(Class c) { return c.isPrimitive() ? null : Machine.other(c, Machine.UP, 0); }
  static boolean isAnonymousClass(Class c) { return Told.innerFlags(c) >= 0 && Told.innerName(c) == null; }
  @At(11) static native boolean isAssignableFrom(Class c, Class d);
  @At(10) static native boolean isInstance(Class c, Object o);
  static boolean isInterface(Class c) { return (Machine.fact(c, Machine.FLAGS) & 512) != 0; }
  static boolean isPrimitive(Class c) { return Machine.fact(c, Machine.STATE) < 2; }
  static boolean desiredAssertionStatus(Class c) { return false; }
}
final class ClassCache$Native { static org.robovm.rt.ReflectionAccess loadReflectionAccess() { return AccessibleObject.REFLECTION_ACCESS; } }
final class VMClassLoader$Native {
  static Class findLoadedClass(ClassLoader l, String name) { return null; }
  static Class findClassInClasspathForLoader(ClassLoader l, String name) throws ClassNotFoundException { return Class.forName(name, false, l); }
}
final class ClassLoader$Native {
  private static ClassLoader createSystemClassLoader() { return Machine.loader(); }
  static ClassLoader getSystemClassLoader() { return Machine.loader(); }
}

final class String$Native {
  @At(13) static native char charAt(String s, int i);
  @At(16) private static native int compared(String s, String o);
  @At(14) static native boolean equals(String s, Object o);
  @At(15) static native int hashCode(String s);
  @At(17) static native int fastIndexOf(String s, int c, int from);
  @At(21) static native String intern(String s);
  @At(19) static native int indexOf(String s, String o, int from);
  static int compareTo(String s, String o) { return compared(s, o); }
  private static int unused() { return 0; }
}
final class CaseMapper$Native {
  static String toLowerCase(Locale l, String s, char[] value, int offset, int count) {
    int i = 0;
    while (i < count && Letters.lower(value[offset + i]) == value[offset + i]) i++;
    if (i == count) return s;
    char[] c = new char[count];
    for (i = 0; i < count; i++) c[i] = (char) Letters.lower(value[offset + i]);
    return new String(0, count, c);
  }
  static String toUpperCase(Locale l, String s, char[] value, int offset, int count) {
    int i = 0;
    while (i < count && Letters.upper(value[offset + i]) == value[offset + i] && value[offset + i] != '\u00df') i++;
    if (i == count) return s;
    StringBuilder b = new StringBuilder(count + 4);
    for (i = 0; i < count; i++) if (value[offset + i] == '\u00df') b.append("SS"); else b.append((char) Letters.upper(value[offset + i]));
    return b.toString();
  }
}

final class Float$Native {
  @At(23) static native int floatToIntBits(float v);
  @At(24) static native int floatToRawIntBits(float v);
  @At(24) static native float intBitsToFloat(int v);
}
final class Double$Native {
  @At(27) static native long doubleToLongBits(double v);
  @At(28) static native long doubleToRawLongBits(double v);
  @At(28) static native double longBitsToDouble(long v);
}
final class RealToString$Native {
  @At(25) private static native int digits(double v, boolean single, char[] to);  // the fewest digits that tell v, with 1000 x the power of ten
  // Of a power of two Android takes the numbers below it to lie as far away as those above it, though they lie at half of that: so it
  // tells 2^-44 by digits that are read as the number below it.
  private static void even(RealToString r, int e) { // of 2^52 * 2^e
    java.math.BigInteger one = java.math.BigInteger.ONE, ten = java.math.BigInteger.TEN;
    java.math.BigInteger rest = one.shiftLeft(53 + Math.max(e, 0)), unit = one.shiftLeft(1 + Math.max(-e, 0)), half = one.shiftLeft(Math.max(e, 0));
    int k = (int) Math.ceil((e + 51) * (Math.log(2.0) / Math.log(10.0)) - 1e-10);
    if (k > 0) unit = unit.multiply(ten.pow(k)); else { rest = rest.multiply(ten.pow(-k)); half = half.multiply(ten.pow(-k)); }
    if (rest.add(half).compareTo(unit) < 0) { k--; rest = rest.multiply(ten); half = half.multiply(ten); }
    r.firstK = k;
    r.digitCount = 0;
    for (;;) {
      java.math.BigInteger[] by = rest.divideAndRemainder(unit);
      int digit = by[0].intValue();
      rest = by[1];
      boolean low = rest.compareTo(half) <= 0, high = rest.add(half).compareTo(unit) >= 0;
      if (low || high) { r.digits[r.digitCount++] = low && !high || low == high && rest.shiftLeft(1).compareTo(unit) < 0 ? digit : digit + 1; return; }
      r.digits[r.digitCount++] = digit;
      rest = rest.multiply(ten);
      half = half.multiply(ten);
    }
  }
  static void bigIntDigitGenerator(RealToString r, long f, int e, boolean denormalized, int p) { // of f * 2^e
    if (p == 52 && f == 1L << 52) { even(r, e); return; }
    double v = f;
    for (; e > 60; e -= 60) v *= (double) (1L << 60);
    for (; e < -60; e += 60) v /= (double) (1L << 60);
    v = e > 0 ? v * (double) (1L << e) : v / (double) (1L << -e);
    char[] c = new char[20];
    int all = digits(v, p < 52, c);
    r.digitCount = all & 31;
    r.firstK = (all >> 5) - 401;
    for (int i = 0; i < r.digitCount; i++) r.digits[i] = c[i] - '0';
  }
}
final class Real {
  @At(25) private static native int digits(double v, boolean single, char[] to);  // the fewest digits that tell v, with 1000 x the power of ten
  @At(26) static native double whole(long v, int tens, boolean more);  // v * 10^tens, v with more digits behind it or not
  static String text(double v, boolean single) {
    if (v != v) return "NaN";
    if (v == 1.0 / 0.0) return "Infinity";
    if (v == -1.0 / 0.0) return "-Infinity";
    StringBuilder b = new StringBuilder(26);
    if (v < 0 || v == 0 && 1 / v < 0) { b.append('-'); v = -v; }
    if (v == 0) return b.append("0.0").toString();
    char[] c = new char[20];
    int all = digits(v, single, c);
    int n = all & 31;
    int point = (all >> 5) - 400; // the number is 0.ddd * 10^point
    if (v >= 1e-3 && v < 1e7) {
      if (point <= 0) {
        b.append("0.");
        for (int i = point; i < 0; i++) b.append('0');
        return b.append(c, 0, n).toString();
      }
      for (int i = 0; i < point; i++) b.append(i < n ? c[i] : '0');
      b.append('.');
      return (n > point ? b.append(c, point, n - point) : b.append('0')).toString();
    }
    b.append(c[0]).append('.');
    if (n > 1) b.append(c, 1, n - 1); else b.append('0');
    return b.append('E').append(point - 1).toString();
  }
}
final class StringToReal$Native {
  static double parseDblImpl(String s, int e) {
    long v = 0;
    boolean more = false;
    for (int i = 0; i < s.length(); i++) {
      if (s.charAt(i) < '0' || s.charAt(i) > '9') throw new NumberFormatException("Invalid double: \"" + s + "\"");
      if (v < 100000000000000000L) v = v * 10 + s.charAt(i) - '0';
      else { if (s.charAt(i) != '0') more = true; e++; }
    }
    return v == 0 ? 0 : e > 400 ? 1.0 / 0.0 : e < -400 ? 0 : Real.whole(v, e, more);
  }
  static float parseFltImpl(String s, int e) {
    double d = parseDblImpl(s, e);
    float f = (float) d;
    // Rounded twice, it could be one off where the first rounding went to the middle between two of them.
    if ((Double.doubleToRawLongBits(d) & 0x1fffffffL) != 0x10000000L) return f;
    java.math.BigDecimal exact = new java.math.BigDecimal(s + "E" + e);
    int side = exact.compareTo(new java.math.BigDecimal(d));
    if (side == 0) return f;
    float other = Float.intBitsToFloat(Float.floatToRawIntBits(f) + (f > d ? -1 : 1));
    return side > 0 == f > other ? f : other;
  }
}

final class Math$Native {
  @At(29) static native double sin(double v);
  @At(30) static native double cos(double v);
  @At(31) static native double tan(double v);
  @At(32) static native double sqrt(double v);
  @At(33) static native double ceil(double v);
  @At(34) static native double floor(double v);
  @At(35) static native double atan2(double y, double x);
  @At(36) static native double pow(double a, double b);
  @At(37) static native double exp(double v);
  @At(38) static native double log(double v);
  @At(39) static native double asin(double v);
  @At(40) static native double acos(double v);
  static double atan(double v) { return Math.atan2(v, 1.0); }
  static double cbrt(double v) { return Numbers.cbrt(v); }
  static double cosh(double v) { return Numbers.cosh(v); }
  static double sinh(double v) { return Numbers.sinh(v); }
  static double tanh(double v) { return Numbers.tanh(v); }
  static double expm1(double v) { return Numbers.expm1(v); }
  static double log1p(double v) { return Numbers.log1p(v); }
  static double log10(double v) { return Numbers.log10(v); }
  static double hypot(double a, double b) { return Numbers.hypot(a, b); }
  static double rint(double v) { return Numbers.rint(v); }
  static double IEEEremainder(double a, double b) { return a - b * Numbers.rint(a / b); }
  static double nextafter(double a, double b) { return Numbers.next(a, b); }
}
final class StrictMath$Native {
  @At(29) static native double sin(double v);
  @At(30) static native double cos(double v);
  @At(31) static native double tan(double v);
  @At(32) static native double sqrt(double v);
  @At(33) static native double ceil(double v);
  @At(34) static native double floor(double v);
  @At(35) static native double atan2(double y, double x);
  @At(36) static native double pow(double a, double b);
  @At(37) static native double exp(double v);
  @At(38) static native double log(double v);
  @At(39) static native double asin(double v);
  @At(40) static native double acos(double v);
  static double atan(double v) { return Math.atan2(v, 1.0); }
  static double cbrt(double v) { return Numbers.cbrt(v); }
  static double cosh(double v) { return Numbers.cosh(v); }
  static double sinh(double v) { return Numbers.sinh(v); }
  static double tanh(double v) { return Numbers.tanh(v); }
  static double expm1(double v) { return Numbers.expm1(v); }
  static double log1p(double v) { return Numbers.log1p(v); }
  static double log10(double v) { return Numbers.log10(v); }
  static double hypot(double a, double b) { return Numbers.hypot(a, b); }
  static double rint(double v) { return Numbers.rint(v); }
  static double IEEEremainder(double a, double b) { return a - b * Numbers.rint(a / b); }
  static double nextafter(double a, double b) { return Numbers.next(a, b); }
}
// Those that the machine does not have, by the others: the last digit can differ from a real phone's.
final class Numbers {
  static double cbrt(double v) {
    if (v == 0 || v != v || v == 1.0 / 0.0 || v == -1.0 / 0.0) return v;
    double r = Math.pow(Math.abs(v), 1.0 / 3.0);
    r -= (r * r * r - Math.abs(v)) / (3 * r * r);
    return v < 0 ? -r : r;
  }
  static double cosh(double v) { return (Math.exp(v) + Math.exp(-v)) / 2; }
  static double sinh(double v) { return Math.abs(v) < 0.5 ? (expm1(v) - expm1(-v)) / 2 : (Math.exp(v) - Math.exp(-v)) / 2; }
  static double tanh(double v) { return v > 22 ? 1 : v < -22 ? -1 : v == 0 ? v : 1 - 2 / (Math.exp(2 * v) + 1); }
  static double expm1(double v) {
    if (Math.abs(v) >= 0.3) return Math.exp(v) - 1;
    double t = v;
    double all = v;
    for (int i = 2; i < 16; i++) { t = t * v / i; all += t; }
    return all;
  }
  static double log1p(double v) {
    double u = 1 + v;
    return u == 1 ? v : u == 1.0 / 0.0 ? u : Math.log(u) * v / (u - 1);
  }
  static double log10(double v) {
    double r = Math.log(v) / 2.302585092994046;
    double whole = rint(r);
    return Math.abs(r - whole) < 1e-9 && whole >= 0 && whole < 23 && Math.pow(10, whole) == v ? whole : r;
  }
  static double hypot(double a, double b) {
    a = Math.abs(a);
    b = Math.abs(b);
    if (a == 1.0 / 0.0 || b == 1.0 / 0.0) return 1.0 / 0.0;
    double most = Math.max(a, b);
    if (most > 1e-150 && most < 1e150 || most == 0) return Math.sqrt(a * a + b * b);
    a /= most;
    b /= most;
    return most * Math.sqrt(a * a + b * b);
  }
  static double rint(double v) {
    if (v != v || Math.abs(v) >= 4503599627370496.0 || v == 0) return v;
    double r = v > 0 ? v + 4503599627370496.0 - 4503599627370496.0 : v - 4503599627370496.0 + 4503599627370496.0;
    return r == 0 && v < 0 ? -0.0 : r;
  }
  static double next(double a, double b) {
    if (a != a || b != b) return a + b;
    if (a == b) return b;
    if (a == 0) return b > 0 ? 4.9e-324 : -4.9e-324;
    return Double.longBitsToDouble(Double.doubleToRawLongBits(a) + (b > a == a > 0 ? 1L : -1L));
  }
}

final class System$Native {
  @At(41) static native long currentTimeMillis();
  private static final long START = Machine.nanos();
  static long nanoTime() { return Machine.nanos() - START + 60000000000L; }  // the phone was started a minute before the program
  @At(42) static native void arraycopy(Object from, int at, Object to, int in, int n);
  @At(42) static native void arraycopy(Object[] from, int at, Object[] to, int in, int n);
  @At(42) static native void arraycopy(int[] from, int at, int[] to, int in, int n);
  @At(42) static native void arraycopy(byte[] from, int at, byte[] to, int in, int n);
  @At(42) static native void arraycopy(short[] from, int at, short[] to, int in, int n);
  @At(42) static native void arraycopy(long[] from, int at, long[] to, int in, int n);
  @At(42) static native void arraycopy(char[] from, int at, char[] to, int in, int n);
  @At(42) static native void arraycopy(boolean[] from, int at, boolean[] to, int in, int n);
  @At(42) static native void arraycopy(double[] from, int at, double[] to, int in, int n);
  @At(42) static native void arraycopy(float[] from, int at, float[] to, int in, int n);
  @At(43) static native int identityHashCode(Object o);
  static String[] specialProperties() { return new String[0]; }
  static String[] robovmSpecialProperties() { return new String[0]; }
  static void initSystemProperties() {
    Properties p = new Properties();
    String[] all = {
      "file.separator", "/", "java.boot.class.path", "", "java.class.path", ".", "java.class.version", "50.0", "java.compiler", "", "java.ext.dirs", "",
      "java.home", "/system", "java.io.tmpdir", "/sdcard", "java.library.path", "/vendor/lib:/system/lib", "java.net.preferIPv6Addresses", "false", "java.specification.name", "Dalvik Core Library", "java.specification.vendor", "The Android Project",
      "java.specification.version", "0.9", "java.vendor", "The Android Project", "java.vendor.url", "http://www.android.com/", "java.version", "0", "java.vm.name", "Dalvik", "java.vm.specification.name", "Dalvik Virtual Machine Specification",
      "java.vm.specification.vendor", "The Android Project", "java.vm.specification.version", "0.9", "java.vm.vendor", "The Android Project", "java.vm.version", "2.1.0", "java.runtime.name", "Android Runtime", "java.runtime.version", "0.9",
      "java.vm.vendor.url", "http://www.android.com/", "line.separator", "\n", "path.separator", ":", "os.arch", "armv7l", "os.name", "Linux", "os.version", "3.4.0", "user.dir", "/", "user.home", "", "user.language", "en", "user.name", "u0_a1", "user.region", "US" };
    for (int i = 0; i < all.length; i += 2) p.put(all[i], all[i + 1]);
    System.systemProperties = p;
  }
  static void log(char kind, String s, Throwable t) { Machine.log(s); }
  static String mapLibraryName0(String s) { return "lib" + s + ".so"; }
  static void setFieldImpl(String field, String type, Object v) {
    Class c = System.class;
    for (int f = Machine.fact(c, Machine.FIELD), i = 0; i < Machine.fact(c, Machine.FIELDS); i++) if (Machine.text(f + i, Machine.FIELD_NAME).equals(field)) Machine.put(null, f + i, v);
  }
}
final class Runtime$Native {
  @At(122) static native void gc(Runtime r);
  static void nativeExit(int why) { Phone.leave(why, null); }
  static void nativeLoad(String name, ClassLoader l) { throw new UnsatisfiedLinkError(name); }
  // Android's own libraries, which its own classes ask for: UGM's classes answer in their place.
  private static final String OWN = " soundpool media_jni exif jnigraphics rs_jni gabi++ videoeditor_jni drmframework_jni audioeffect_jni ";
  static void loadLibrary(Runtime r, String name, ClassLoader l) { if (OWN.indexOf(" " + name + " ") >= 0) return; throw new UnsatisfiedLinkError("Couldn't load " + name + ": this phone runs no native code"); }
  @At(45) static native long freeMemory(Runtime r);
  @At(46) static native long totalMemory(Runtime r);
  @At(46) static native long maxMemory(Runtime r);
}

final class Thread$Native {
  static void hookThreadCreated(Thread t) {}
  @At(47) static native Thread currentThread();
  static StackTraceElement[] internalGetStackTrace(Thread t) { return t == Thread.currentThread() ? new Throwable().getStackTrace() : new StackTraceElement[0]; }
  static int internalGetState(Thread t) { return t.threadPtr != 0L ? 1 : t.started ? 0 : 5; }
  @At(51) static native void internalInterrupt(Thread t);
  @At(53) static native boolean internalInterrupted();
  @At(52) static native boolean internalIsInterrupted(Thread t);
  static void internalSetName(Thread t, String s) {}
  static void internalSetPriority(Thread t, int p) {}
  @At(49) private static native void sleeps(long ms);
  static void internalSleep(long ms, int ns) throws InterruptedException { sleeps(ns > 0 ? ms + 1 : ms); }
  static void internalStart(Thread t) {
    t.threadPtr = 1L;
    if (!Machine.begin(t)) { t.threadPtr = 0L; throw new OutOfMemoryError("thread creation failed"); }
  }
  @At(50) static native void internalYield();
  @At(113) static native boolean internalHoldsLock(Object o);
}

public class Throwable implements Serializable {
  private static final long serialVersionUID = -3042686055658047285L;
  private String detailMessage;
  private Throwable cause = this;
  private List suppressedExceptions = Collections.EMPTY_LIST;
  private transient int[] methods;
  private StackTraceElement[] stackTrace;
  public Throwable() { fillInStackTrace(); }
  public Throwable(String s) { detailMessage = s; fillInStackTrace(); }
  public Throwable(String s, Throwable t) { detailMessage = s; cause = t; fillInStackTrace(); }
  public Throwable(Throwable t) { detailMessage = t == null ? null : t.toString(); cause = t; fillInStackTrace(); }
  protected Throwable(String s, Throwable t, boolean suppression, boolean writable) {
    detailMessage = s;
    cause = t;
    if (!suppression) suppressedExceptions = null;
    if (writable) fillInStackTrace(); else stackTrace = new StackTraceElement[0];
  }
  public Throwable fillInStackTrace() { methods = Machine.trace(); stackTrace = null; return this; }
  public String getMessage() { return detailMessage; }
  public String getLocalizedMessage() { return getMessage(); }
  private StackTraceElement[] elements() {
    if (stackTrace != null) return stackTrace;
    if (methods == null) return new StackTraceElement[0];
    int from = 0;
    while (from < methods.length && Machine.classOf(methods[from], true).isAssignableFrom(getClass())) from++; // its constructors
    while (from < methods.length && Machine.classOf(methods[from], true).getName().equals("ugm.Faults")) from++;
    StackTraceElement[] all = new StackTraceElement[methods.length - from];
    for (int i = 0; i < all.length; i++) {
      int m = methods[from + i];
      all[i] = new StackTraceElement(Machine.classOf(m, true).getName(), Machine.text(m, Machine.METHOD_NAME), null, -1);
    }
    methods = null;
    return stackTrace = all;
  }
  public StackTraceElement[] getStackTrace() { return (StackTraceElement[]) elements().clone(); }
  public void setStackTrace(StackTraceElement[] all) { stackTrace = (StackTraceElement[]) all.clone(); for (int i = 0; i < all.length; i++) if (all[i] == null) throw new NullPointerException("trace[" + i + "] == null"); }
  public void printStackTrace() { printStackTrace(System.err); }
  public void printStackTrace(PrintStream out) { try { print(out, "", null); } catch (IOException e) { throw new AssertionError(); } }
  public void printStackTrace(PrintWriter out) { try { print(out, "", null); } catch (IOException e) { throw new AssertionError(); } }
  private void print(Appendable out, String indent, StackTraceElement[] parent) throws IOException {
    out.append(toString()).append("\n");
    StackTraceElement[] all = elements();
    int same = 0;
    if (parent != null) while (same < all.length && same < parent.length && all[all.length - 1 - same].equals(parent[parent.length - 1 - same])) same++;
    for (int i = 0; i < all.length - same; i++) out.append(indent).append("\tat ").append(all[i].toString()).append("\n");
    if (same > 0) out.append(indent).append("\t... ").append(Integer.toString(same)).append(" more\n");
    if (suppressedExceptions != null) for (int i = 0; i < suppressedExceptions.size(); i++) {
      out.append(indent).append("\tSuppressed: ");
      ((Throwable) suppressedExceptions.get(i)).print(out, indent + "\t", all);
    }
    Throwable c = getCause();
    if (c != null) { out.append(indent).append("Caused by: "); c.print(out, indent, all); }
  }
  public String toString() { String s = getLocalizedMessage(); String n = getClass().getName(); return s == null ? n : n + ": " + s; }
  public Throwable initCause(Throwable t) {
    if (cause != this) throw new IllegalStateException("Cause already initialized");
    if (t == this) throw new IllegalArgumentException("throwable == this");
    cause = t;
    return this;
  }
  public Throwable getCause() { return cause == this ? null : cause; }
  public final void addSuppressed(Throwable t) {
    if (t == this) throw new IllegalArgumentException("throwable == this");
    if (t == null) throw new NullPointerException("throwable == null");
    if (suppressedExceptions == null) return;
    if (suppressedExceptions.isEmpty()) suppressedExceptions = new ArrayList(1);
    suppressedExceptions.add(t);
  }
  public final Throwable[] getSuppressed() { return suppressedExceptions == null ? new Throwable[0] : (Throwable[]) suppressedExceptions.toArray(new Throwable[suppressedExceptions.size()]); }
}
