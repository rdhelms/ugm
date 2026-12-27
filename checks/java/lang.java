// The classes of java.lang and java.lang.ref in the Connected Limited Device Configuration 1.1 (JSR 139), which phones have, and
// a few of their methods that later kinds of Java add and that games for phones were found to use. Written for UGM's Java
// machine, which has the methods marked @At itself (machines/java): the number is the one that the description knows.
package java.lang;

import java.io.*;
import java.util.*;

public class Object {
  public Object() {}
  @At(1) public final native Class getClass();
  @At(2) public native int hashCode();
  public boolean equals(Object o) { return this == o; }
  public String toString() { return getClass().getName() + "@" + Integer.toHexString(hashCode()); }
  @At(3) protected native Object clone();
  @At(4) public final native void notify();
  @At(5) public final native void notifyAll();
  @At(6) public final native void wait(long ms) throws InterruptedException;
  public final void wait(long ms, int ns) throws InterruptedException { wait(ns > 0 ? ms + 1 : ms); }
  public final void wait() throws InterruptedException { wait(0L); }
}

public final class Class {
  private int number;  // the machine's, which makes these objects
  private Class() {}
  @At(7) private static native Class find(String name);  // null: there is none
  @At(8) public native String getName();
  @At(9) private native Object make() throws InstantiationException;  // and then runs its constructor
  @At(10) public native boolean isInstance(Object o);
  @At(11) public native boolean isAssignableFrom(Class c);
  @At(12) private native int kind();  // 1 an interface, 2 an array, 4 abstract, 8 it has a constructor without parameters
  public static Class forName(String name) throws ClassNotFoundException {
    Class c = find(name);
    if (c == null) throw new ClassNotFoundException(name);
    return c;
  }
  public Object newInstance() throws InstantiationException, IllegalAccessException {
    if ((kind() & 15) != 8) throw new InstantiationException(getName());
    return make();
  }
  public boolean isInterface() { return (kind() & 1) != 0; }
  public boolean isArray() { return (kind() & 2) != 0; }
  public boolean desiredAssertionStatus() { return false; }
  public InputStream getResourceAsStream(String name) {
    if (name.startsWith("/")) name = name.substring(1);
    else {
      String own = getName().replace('.', '/');
      name = own.substring(0, own.lastIndexOf('/') + 1) + name;
    }
    byte[] b = ugm.Machine.file(ugm.Machine.straight(name));
    return b == null ? null : new ByteArrayInputStream(b);
  }
  public String toString() { return (isInterface() ? "interface " : "class ") + getName(); }
}

public interface Runnable { void run(); }
public interface Comparable { int compareTo(Object o); }
public interface CharSequence { int length(); char charAt(int i); CharSequence subSequence(int from, int to); String toString(); }

public final class String implements Comparable, CharSequence {
  private char[] value;  // the machine knows these four by their places
  private int offset;
  private int count;
  private int hash;
  public String() { value = new char[0]; }
  public String(String s) { value = s.value; offset = s.offset; count = s.count; }
  public String(char[] c) { this(c, 0, c.length); }
  public String(char[] c, int at, int n) {
    if (at < 0 || n < 0 || at > c.length - n) throw new StringIndexOutOfBoundsException(at < 0 ? at : n < 0 ? n : at + n);
    value = new char[n];
    System.arraycopy(c, at, value, 0, n);
    count = n;
  }
  public String(byte[] b) { this(b, 0, b.length); }
  public String(byte[] b, int at, int n) { this(ugm.Text.read(b, at, n, ugm.Text.LATIN)); }
  public String(byte[] b, String how) throws UnsupportedEncodingException { this(b, 0, b.length, how); }
  public String(byte[] b, int at, int n, String how) throws UnsupportedEncodingException { this(ugm.Text.read(b, at, n, ugm.Text.kind(how))); }
  public String(StringBuffer b) { this(b.toString()); }
  String(int at, int n, char[] c) { value = c; offset = at; count = n; }
  public int length() { return count; }
  @At(13) public native char charAt(int i);
  @At(14) public native boolean equals(Object o);
  @At(15) public native int hashCode();
  @At(16) public native int compareTo(String s);
  @At(17) public native int indexOf(int c, int from);
  @At(18) public native int lastIndexOf(int c, int from);
  @At(19) public native int indexOf(String s, int from);
  @At(20) public native boolean regionMatches(boolean anyCase, int at, String s, int from, int n);
  @At(21) public native String intern();
  public int compareTo(Object o) { return compareTo((String) o); }
  public int indexOf(int c) { return indexOf(c, 0); }
  public int indexOf(String s) { return indexOf(s, 0); }
  public int lastIndexOf(int c) { return lastIndexOf(c, count - 1); }
  public int lastIndexOf(String s) { return lastIndexOf(s, count); }
  public int lastIndexOf(String s, int from) {
    for (int i = Math.min(from, count - s.count); i >= 0; i--) if (regionMatches(false, i, s, 0, s.count)) return i;
    return -1;
  }
  public boolean equalsIgnoreCase(String s) { return s != null && s.count == count && regionMatches(true, 0, s, 0, count); }
  public boolean startsWith(String s, int at) { return regionMatches(false, at, s, 0, s.count); }
  public boolean startsWith(String s) { return startsWith(s, 0); }
  public boolean endsWith(String s) { return startsWith(s, count - s.count); }
  public boolean contains(CharSequence s) { return indexOf(s.toString(), 0) >= 0; }
  public boolean isEmpty() { return count == 0; }
  public String substring(int from) { return substring(from, count); }
  public String substring(int from, int to) {
    if (from < 0) throw new StringIndexOutOfBoundsException(from);
    if (to > count) throw new StringIndexOutOfBoundsException(to);
    if (from > to) throw new StringIndexOutOfBoundsException(to - from);
    return from == 0 && to == count ? this : new String(offset + from, to - from, value);
  }
  public CharSequence subSequence(int from, int to) { return substring(from, to); }
  public String concat(String s) {
    if (s.count == 0) return this;
    char[] c = new char[count + s.count];
    getChars(0, count, c, 0);
    s.getChars(0, s.count, c, count);
    return new String(0, c.length, c);
  }
  public void getChars(int from, int to, char[] c, int at) {
    if (from < 0 || to > count || from > to) throw new StringIndexOutOfBoundsException(from < 0 ? from : to);
    System.arraycopy(value, offset + from, c, at, to - from);
  }
  public char[] toCharArray() {
    char[] c = new char[count];
    getChars(0, count, c, 0);
    return c;
  }
  public byte[] getBytes() { return ugm.Text.write(this, ugm.Text.LATIN); }
  public byte[] getBytes(String how) throws UnsupportedEncodingException { return ugm.Text.write(this, ugm.Text.kind(how)); }
  public String replace(char a, char b) {
    if (a == b || indexOf(a, 0) < 0) return this;
    char[] c = toCharArray();
    for (int i = 0; i < c.length; i++) if (c[i] == a) c[i] = b;
    return new String(0, c.length, c);
  }
  public String toLowerCase() {
    char[] c = toCharArray();
    for (int i = 0; i < c.length; i++) c[i] = Character.toLowerCase(c[i]);
    return new String(0, c.length, c);
  }
  public String toUpperCase() {
    StringBuffer b = new StringBuffer(count);
    for (int i = 0; i < count; i++) if (charAt(i) == '\u00df') b.append("SS"); else b.append(Character.toUpperCase(charAt(i)));
    return b.toString();
  }
  public String trim() {
    int from = 0;
    int to = count;
    while (from < to && charAt(from) <= ' ') from++;
    while (from < to && charAt(to - 1) <= ' ') to--;
    return substring(from, to);
  }
  public String toString() { return this; }
  public static String valueOf(Object o) { return o == null ? "null" : o.toString(); }
  public static String valueOf(char[] c) { return new String(c); }
  public static String valueOf(char[] c, int at, int n) { return new String(c, at, n); }
  public static String valueOf(boolean b) { return b ? "true" : "false"; }
  public static String valueOf(char c) { return new String(0, 1, new char[] { c }); }
  public static String valueOf(int v) { return Integer.toString(v); }
  public static String valueOf(long v) { return Long.toString(v); }
  public static String valueOf(float v) { return Float.toString(v); }
  public static String valueOf(double v) { return Double.toString(v); }
}

public final class StringBuffer implements CharSequence {
  private char[] value;
  private int count;
  public StringBuffer() { value = new char[16]; }
  public StringBuffer(int n) { value = new char[n]; }
  public StringBuffer(String s) { value = new char[s.length() + 16]; append(s); }
  public synchronized int length() { return count; }
  public synchronized int capacity() { return value.length; }
  public synchronized void ensureCapacity(int n) { if (n > value.length) room(n); }
  private void room(int n) {
    int size = value.length * 2 + 2;
    char[] c = new char[size < n ? n : size];
    System.arraycopy(value, 0, c, 0, count);
    value = c;
  }
  public synchronized void setLength(int n) {
    if (n < 0) throw new StringIndexOutOfBoundsException(n);
    if (n > value.length) room(n);
    for (int i = count; i < n; i++) value[i] = 0;
    count = n;
  }
  public synchronized char charAt(int i) {
    if (i < 0 || i >= count) throw new StringIndexOutOfBoundsException(i);
    return value[i];
  }
  public synchronized void getChars(int from, int to, char[] c, int at) {
    if (from < 0 || to > count || from > to) throw new StringIndexOutOfBoundsException(from < 0 ? from : to);
    System.arraycopy(value, from, c, at, to - from);
  }
  public synchronized void setCharAt(int i, char c) {
    if (i < 0 || i >= count) throw new StringIndexOutOfBoundsException(i);
    value[i] = c;
  }
  public StringBuffer append(Object o) { return append(String.valueOf(o)); }
  public synchronized StringBuffer append(String s) {
    if (s == null) s = "null";
    int n = s.length();
    if (count + n > value.length) room(count + n);
    s.getChars(0, n, value, count);
    count += n;
    return this;
  }
  public synchronized StringBuffer append(char[] c, int at, int n) {
    if (count + n > value.length) room(count + n);
    System.arraycopy(c, at, value, count, n);
    count += n;
    return this;
  }
  public StringBuffer append(char[] c) { return append(c, 0, c.length); }
  public synchronized StringBuffer append(char c) {
    if (count == value.length) room(count + 1);
    value[count++] = c;
    return this;
  }
  public StringBuffer append(boolean v) { return append(v ? "true" : "false"); }
  public StringBuffer append(int v) { return append(Integer.toString(v)); }
  public StringBuffer append(long v) { return append(Long.toString(v)); }
  public StringBuffer append(float v) { return append(Float.toString(v)); }
  public StringBuffer append(double v) { return append(Double.toString(v)); }
  public synchronized StringBuffer delete(int from, int to) {
    if (to > count) to = count;
    if (from < 0 || from > to) throw new StringIndexOutOfBoundsException(from);
    System.arraycopy(value, to, value, from, count - to);
    count -= to - from;
    return this;
  }
  public synchronized StringBuffer deleteCharAt(int i) {
    if (i < 0 || i >= count) throw new StringIndexOutOfBoundsException(i);
    return delete(i, i + 1);
  }
  public synchronized StringBuffer insert(int at, String s) {
    if (s == null) s = "null";
    if (at < 0 || at > count) throw new StringIndexOutOfBoundsException(at);
    int n = s.length();
    if (count + n > value.length) room(count + n);
    System.arraycopy(value, at, value, at + n, count - at);
    s.getChars(0, n, value, at);
    count += n;
    return this;
  }
  public StringBuffer insert(int at, Object o) { return insert(at, String.valueOf(o)); }
  public StringBuffer insert(int at, char[] c) { return insert(at, new String(c)); }
  public StringBuffer insert(int at, boolean v) { return insert(at, String.valueOf(v)); }
  public StringBuffer insert(int at, char v) { return insert(at, String.valueOf(v)); }
  public StringBuffer insert(int at, int v) { return insert(at, String.valueOf(v)); }
  public StringBuffer insert(int at, long v) { return insert(at, String.valueOf(v)); }
  public StringBuffer insert(int at, float v) { return insert(at, String.valueOf(v)); }
  public StringBuffer insert(int at, double v) { return insert(at, String.valueOf(v)); }
  public synchronized StringBuffer reverse() {
    for (int i = 0, j = count - 1; i < j; i++, j--) {
      char c = value[i];
      value[i] = value[j];
      value[j] = c;
    }
    return this;
  }
  public synchronized String substring(int from, int to) { return toString().substring(from, to); }
  public synchronized String substring(int from) { return toString().substring(from); }
  public synchronized int indexOf(String s) { return toString().indexOf(s); }
  public CharSequence subSequence(int from, int to) { return substring(from, to); }
  public synchronized String toString() { return new String(value, 0, count); }
}

public final class Boolean {
  public static final Boolean TRUE = new Boolean(true);
  public static final Boolean FALSE = new Boolean(false);
  private final boolean value;
  public Boolean(boolean v) { value = v; }
  public static Boolean valueOf(boolean v) { return v ? TRUE : FALSE; }
  public boolean booleanValue() { return value; }
  public String toString() { return value ? "true" : "false"; }
  public int hashCode() { return value ? 1231 : 1237; }
  public boolean equals(Object o) { return o instanceof Boolean && ((Boolean) o).value == value; }
}

public abstract class Number {
  public Number() {}
  public abstract int intValue();
  public abstract long longValue();
  public abstract float floatValue();
  public abstract double doubleValue();
  public byte byteValue() { return (byte) intValue(); }
  public short shortValue() { return (short) intValue(); }
}

public final class Byte {
  public static final byte MIN_VALUE = -128;
  public static final byte MAX_VALUE = 127;
  private final byte value;
  public Byte(byte v) { value = v; }
  public static byte parseByte(String s) throws NumberFormatException { return parseByte(s, 10); }
  public static byte parseByte(String s, int radix) throws NumberFormatException {
    int v = Integer.parseInt(s, radix);
    if (v != (byte) v) throw new NumberFormatException();
    return (byte) v;
  }
  public byte byteValue() { return value; }
  public String toString() { return Integer.toString(value); }
  public int hashCode() { return value; }
  public boolean equals(Object o) { return o instanceof Byte && ((Byte) o).value == value; }
}

public final class Short {
  public static final short MIN_VALUE = -32768;
  public static final short MAX_VALUE = 32767;
  private final short value;
  public Short(short v) { value = v; }
  public static short parseShort(String s) throws NumberFormatException { return parseShort(s, 10); }
  public static short parseShort(String s, int radix) throws NumberFormatException {
    int v = Integer.parseInt(s, radix);
    if (v != (short) v) throw new NumberFormatException();
    return (short) v;
  }
  public short shortValue() { return value; }
  public String toString() { return Integer.toString(value); }
  public int hashCode() { return value; }
  public boolean equals(Object o) { return o instanceof Short && ((Short) o).value == value; }
}

public final class Character implements Comparable {
  public static final int MIN_RADIX = 2;
  public static final int MAX_RADIX = 36;
  public static final char MIN_VALUE = 0;
  public static final char MAX_VALUE = '\uffff';
  private final char value;
  public Character(char v) { value = v; }
  public static Character valueOf(char v) { return new Character(v); }
  public static String toString(char v) { return String.valueOf(v); }
  public char charValue() { return value; }
  public String toString() { return String.valueOf(value); }
  public int hashCode() { return value; }
  public boolean equals(Object o) { return o instanceof Character && ((Character) o).value == value; }
  public int compareTo(Object o) { return value - ((Character) o).value; }
  public static boolean isDigit(char c) { return c >= '0' && c <= '9'; }
  public static boolean isLetter(char c) { return isLowerCase(c) || isUpperCase(c); }
  public static boolean isLetterOrDigit(char c) { return isDigit(c) || isLetter(c); }
  public static boolean isWhitespace(char c) { return c == ' ' || c >= 9 && c <= 13 || c >= 28 && c <= 31; }
  public static boolean isSpaceChar(char c) { return c == ' ' || c == '\u00a0'; }
  // Of Latin, Greek and Cyrillic letters.
  public static boolean isLowerCase(char c) {
    return c >= 'a' && c <= 'z' || c >= '\u00df' && c <= '\u00ff' && c != '\u00f7' || c == '\u00aa' || c == '\u00b5' || c == '\u00ba' || c == '\u0138' || c == '\u0149' || c > 255 && toUpperCase(c) != c;
  }
  public static boolean isUpperCase(char c) { return toLowerCase(c) != c; }
  private static boolean even(char c) { // of the letters from U+0100 on, those whose small one comes next
    return c >= '\u0100' && c <= '\u0137' && c != '\u0130' && c != '\u0131' || c >= '\u014a' && c <= '\u0177' || c >= '\u0460' && c <= '\u0481' || c >= '\u048a' && c <= '\u04bf' || c >= '\u04d0' && c <= '\u052f' || c >= '\u1e00' && c <= '\u1e95' || c >= '\u1ea0' && c <= '\u1eff';
  }
  private static boolean odd(char c) { return c >= '\u0139' && c <= '\u0148' || c >= '\u0179' && c <= '\u017e' || c >= '\u04c1' && c <= '\u04ce'; }
  public static char toLowerCase(char c) {
    if (c < 128) return c >= 'A' && c <= 'Z' ? (char) (c + 32) : c;
    if (c >= '\u00c0' && c <= '\u00de') return c == '\u00d7' ? c : (char) (c + 32);
    if (c < 256) return c;
    if (even(c)) return (char) (c | 1);
    if (odd(c)) return (char) (c + (c & 1));
    if (c >= '\u0391' && c <= '\u03ab' && c != '\u03a2' || c >= '\u0410' && c <= '\u042f') return (char) (c + 32);
    if (c >= '\u0400' && c <= '\u040f') return (char) (c + 80);
    switch (c) {
      case '\u0130': return 'i';
      case '\u0178': return '\u00ff';
      case '\u0386': return '\u03ac';
      case '\u0388': case '\u0389': case '\u038a': return (char) (c + 37);
      case '\u038c': return '\u03cc';
      case '\u038e': case '\u038f': return (char) (c + 63);
      case '\u04c0': return '\u04cf';
      default: return c;
    }
  }
  public static char toUpperCase(char c) {
    if (c < 128) return c >= 'a' && c <= 'z' ? (char) (c - 32) : c;
    if (c >= '\u00e0' && c <= '\u00fe') return c == '\u00f7' ? c : (char) (c - 32);
    if (c < 256) return c == '\u00ff' ? '\u0178' : c == '\u00b5' ? '\u039c' : c;
    if (even(c)) return (char) (c & 0xfffe);
    if (odd(c)) return (char) (c - 1 | 1);
    if (c >= '\u03b1' && c <= '\u03cb' && c != '\u03c2' || c >= '\u0430' && c <= '\u044f') return (char) (c - 32);
    if (c >= '\u0450' && c <= '\u045f') return (char) (c - 80);
    switch (c) {
      case '\u0131': return 'I';
      case '\u017f': return 'S';
      case '\u03ac': return '\u0386';
      case '\u03ad': case '\u03ae': case '\u03af': return (char) (c - 37);
      case '\u03c2': return '\u03a3';
      case '\u03cc': return '\u038c';
      case '\u03cd': case '\u03ce': return (char) (c - 63);
      case '\u04cf': return '\u04c0';
      default: return c;
    }
  }
  public static int digit(char c, int radix) {
    int v = c >= '0' && c <= '9' ? c - '0' : c >= 'a' && c <= 'z' ? c - 'a' + 10 : c >= 'A' && c <= 'Z' ? c - 'A' + 10 : 99;
    return v < radix && radix >= MIN_RADIX && radix <= MAX_RADIX ? v : -1;
  }
  public static char forDigit(int v, int radix) {
    if (v < 0 || v >= radix || radix < MIN_RADIX || radix > MAX_RADIX) return 0;
    return (char) (v < 10 ? '0' + v : 'a' - 10 + v);
  }
}

public final class Integer extends Number implements Comparable {
  public static final int MIN_VALUE = 0x80000000;
  public static final int MAX_VALUE = 0x7fffffff;
  private final int value;
  public Integer(int v) { value = v; }
  public Integer(String s) { value = parseInt(s, 10); }
  public static String toString(int v) { return Long.toString(v, 10); }
  public static String toString(int v, int radix) { return Long.toString(v, radix); }
  public static String toHexString(int v) { return Long.bits(v & 0xffffffffL, 4); }
  public static String toOctalString(int v) { return Long.bits(v & 0xffffffffL, 3); }
  public static String toBinaryString(int v) { return Long.bits(v & 0xffffffffL, 1); }
  public static int parseInt(String s) throws NumberFormatException { return parseInt(s, 10); }
  public static int parseInt(String s, int radix) throws NumberFormatException {
    long v = Long.parseLong(s, radix);
    if (v != (int) v) throw new NumberFormatException(Long.wrong(s, radix));
    return (int) v;
  }
  public static Integer valueOf(String s) throws NumberFormatException { return new Integer(parseInt(s, 10)); }
  public static Integer valueOf(String s, int radix) throws NumberFormatException { return new Integer(parseInt(s, radix)); }
  public static Integer valueOf(int v) { return new Integer(v); }
  public int intValue() { return value; }
  public long longValue() { return value; }
  public float floatValue() { return value; }
  public double doubleValue() { return value; }
  public String toString() { return toString(value); }
  public int hashCode() { return value; }
  public boolean equals(Object o) { return o instanceof Integer && ((Integer) o).value == value; }
  public int compareTo(Object o) { int v = ((Integer) o).value; return value < v ? -1 : value == v ? 0 : 1; }
}

public final class Long extends Number implements Comparable {
  public static final long MIN_VALUE = 0x8000000000000000L;
  public static final long MAX_VALUE = 0x7fffffffffffffffL;
  private final long value;
  public Long(long v) { value = v; }
  @At(22) private static native int digits(long v, int radix, char[] to);  // written at the end of `to`: how many
  static String bits(long v, int each) {
    char[] c = new char[64];
    int at = 64;
    do { c[--at] = Character.forDigit((int) v & (1 << each) - 1, 16); v >>>= each; } while (v != 0);
    return new String(at, 64 - at, c);
  }
  public static String toString(long v) { return toString(v, 10); }
  public static String toString(long v, int radix) {
    if (radix < 2 || radix > 36) radix = 10;
    char[] c = new char[radix < 10 ? 65 : v == (int) v ? 12 : 20];
    int n = digits(v, radix, c);
    return new String(c.length - n, n, c);
  }
  public static String toHexString(long v) { return bits(v, 4); }
  static String wrong(String s, int radix) {
    return s == null ? "null" : "For input string: \"" + s + "\"" + (radix == 10 ? "" : " under radix " + radix);
  }
  public static long parseLong(String s) throws NumberFormatException { return parseLong(s, 10); }
  public static long parseLong(String s, int radix) throws NumberFormatException {
    int n = s == null ? 0 : s.length();
    boolean minus = n > 1 && s.charAt(0) == '-';
    int i = minus || n > 1 && s.charAt(0) == '+' ? 1 : 0;
    if (i >= n) throw new NumberFormatException(wrong(s, 10));
    long v = 0; // the number below 0, of which there are more
    long most = minus ? MIN_VALUE : -MAX_VALUE;
    long before = most / radix;
    for (; i < n; i++) {
      int d = Character.digit(s.charAt(i), radix);
      if (d < 0 || v < before) throw new NumberFormatException(wrong(s, radix));
      v *= radix;
      if (v < most + d) throw new NumberFormatException(wrong(s, radix));
      v -= d;
    }
    return minus ? v : -v;
  }
  public int intValue() { return (int) value; }
  public long longValue() { return value; }
  public float floatValue() { return value; }
  public double doubleValue() { return value; }
  public String toString() { return toString(value, 10); }
  public int hashCode() { return (int) (value ^ value >>> 32); }
  public boolean equals(Object o) { return o instanceof Long && ((Long) o).value == value; }
  public int compareTo(Object o) { long v = ((Long) o).value; return value < v ? -1 : value == v ? 0 : 1; }
}

public final class Float extends Number {
  public static final float POSITIVE_INFINITY = 1.0f / 0.0f;
  public static final float NEGATIVE_INFINITY = -1.0f / 0.0f;
  public static final float NaN = 0.0f / 0.0f;
  public static final float MAX_VALUE = 3.4028234663852886e38f;
  public static final float MIN_VALUE = 1.401298464324817e-45f;
  private final float value;
  public Float(float v) { value = v; }
  public Float(double v) { value = (float) v; }
  public static String toString(float v) { return Double.text(v, true); }
  public static float parseFloat(String s) throws NumberFormatException { return (float) Double.parseDouble(s); }
  public static Float valueOf(String s) throws NumberFormatException { return new Float(parseFloat(s)); }
  public static boolean isNaN(float v) { return v != v; }
  public static boolean isInfinite(float v) { return v == POSITIVE_INFINITY || v == NEGATIVE_INFINITY; }
  @At(23) public static native int floatToIntBits(float v);
  @At(24) public static native float intBitsToFloat(int v);
  public boolean isNaN() { return isNaN(value); }
  public boolean isInfinite() { return isInfinite(value); }
  public int intValue() { return (int) value; }
  public long longValue() { return (long) value; }
  public float floatValue() { return value; }
  public double doubleValue() { return value; }
  public String toString() { return toString(value); }
  public int hashCode() { return floatToIntBits(value); }
  public boolean equals(Object o) { return o instanceof Float && floatToIntBits(((Float) o).value) == floatToIntBits(value); }
}

public final class Double extends Number {
  public static final double POSITIVE_INFINITY = 1.0 / 0.0;
  public static final double NEGATIVE_INFINITY = -1.0 / 0.0;
  public static final double NaN = 0.0 / 0.0;
  public static final double MAX_VALUE = 1.7976931348623157e308;
  public static final double MIN_VALUE = 4.9e-324;
  private final double value;
  public Double(double v) { value = v; }
  @At(25) private static native int digits(double v, boolean single, char[] to);  // the fewest digits that tell v, with 1000 x the power of ten
  @At(26) private static native double whole(long v, int tens, boolean more);  // v * 10^tens, v with more digits behind it or not
  static String text(double v, boolean single) {
    if (v != v) return "NaN";
    if (v == POSITIVE_INFINITY) return "Infinity";
    if (v == NEGATIVE_INFINITY) return "-Infinity";
    StringBuffer b = new StringBuffer(26);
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
  public static String toString(double v) { return text(v, false); }
  public static double parseDouble(String text) throws NumberFormatException {
    String s = text.trim();
    int n = s.length();
    int i = 0;
    boolean minus = false;
    if (n > 0 && (s.charAt(0) == '-' || s.charAt(0) == '+')) minus = s.charAt(i++) == '-';
    if (s.substring(i).equals("NaN")) return NaN;
    if (s.substring(i).equals("Infinity")) return minus ? NEGATIVE_INFINITY : POSITIVE_INFINITY;
    long v = 0;
    int tens = 0;
    int seen = 0;
    boolean point = false;
    boolean more = false;
    for (; i < n; i++) {
      char c = s.charAt(i);
      if (c == '.' && !point) { point = true; continue; }
      if (c < '0' || c > '9') break;
      seen++;
      if (v < 100000000000000000L) { v = v * 10 + c - '0'; if (point) tens--; } else { if (c != '0') more = true; if (!point) tens++; }
    }
    if (seen == 0) throw new NumberFormatException(n == 0 ? "empty String" : "For input string: \"" + text + "\"");
    if (i < n && (s.charAt(i) == 'e' || s.charAt(i) == 'E')) {
      i++;
      boolean less = i < n && s.charAt(i) == '-';
      if (i < n && (less || s.charAt(i) == '+')) i++;
      int e = 0;
      int from = i;
      while (i < n && Character.isDigit(s.charAt(i))) { if (e < 100000) e = e * 10 + s.charAt(i) - '0'; i++; }
      if (i == from) throw new NumberFormatException("For input string: \"" + text + "\"");
      tens += less ? -e : e;
    }
    if (i < n && "fFdD".indexOf(s.charAt(i)) >= 0) i++;
    if (i < n) throw new NumberFormatException("For input string: \"" + text + "\"");
    double d = v == 0 ? 0 : tens > 400 ? POSITIVE_INFINITY : tens < -400 ? 0 : whole(v, tens, more);
    return minus ? -d : d;
  }
  public static Double valueOf(String s) throws NumberFormatException { return new Double(parseDouble(s)); }
  public static boolean isNaN(double v) { return v != v; }
  public static boolean isInfinite(double v) { return v == POSITIVE_INFINITY || v == NEGATIVE_INFINITY; }
  @At(27) public static native long doubleToLongBits(double v);
  @At(28) public static native double longBitsToDouble(long v);
  public boolean isNaN() { return isNaN(value); }
  public boolean isInfinite() { return isInfinite(value); }
  public int intValue() { return (int) value; }
  public long longValue() { return (long) value; }
  public float floatValue() { return (float) value; }
  public double doubleValue() { return value; }
  public String toString() { return text(value, false); }
  public int hashCode() { long v = doubleToLongBits(value); return (int) (v ^ v >>> 32); }
  public boolean equals(Object o) { return o instanceof Double && doubleToLongBits(((Double) o).value) == doubleToLongBits(value); }
}

public final class Math {
  private Math() {}
  public static final double E = 2.718281828459045;
  public static final double PI = 3.141592653589793;
  public static int abs(int v) { return v < 0 ? -v : v; }
  public static long abs(long v) { return v < 0 ? -v : v; }
  public static float abs(float v) { return v <= 0 ? 0.0f - v : v; }
  public static double abs(double v) { return v <= 0 ? 0.0 - v : v; }
  public static int max(int a, int b) { return a >= b ? a : b; }
  public static long max(long a, long b) { return a >= b ? a : b; }
  public static float max(float a, float b) { return a != a ? a : a == 0 && b == 0 ? a + b : a >= b ? a : b; }
  public static double max(double a, double b) { return a != a ? a : a == 0 && b == 0 ? a + b : a >= b ? a : b; }
  public static int min(int a, int b) { return a <= b ? a : b; }
  public static long min(long a, long b) { return a <= b ? a : b; }
  public static float min(float a, float b) { return a != a ? a : a == 0 && b == 0 ? -(-a - b) : a <= b ? a : b; }
  public static double min(double a, double b) { return a != a ? a : a == 0 && b == 0 ? -(-a - b) : a <= b ? a : b; }
  public static double toRadians(double v) { return v * 0.017453292519943295; }
  public static double toDegrees(double v) { return v * 57.29577951308232; }
  @At(29) public static native double sin(double v);
  @At(30) public static native double cos(double v);
  @At(31) public static native double tan(double v);
  @At(32) public static native double sqrt(double v);
  @At(33) public static native double ceil(double v);
  @At(34) public static native double floor(double v);
  // Not in the configuration for phones:
  @At(35) public static native double atan2(double y, double x);
  @At(36) public static native double pow(double a, double b);
  @At(37) public static native double exp(double v);
  @At(38) public static native double log(double v);
  @At(39) public static native double asin(double v);
  @At(40) public static native double acos(double v);
  public static double atan(double v) { return atan2(v, 1.0); }
  public static int round(float v) { return (int) floor((double) v + 0.5); }
  public static long round(double v) { return v == 0.49999999999999994 ? 0L : Math.abs(v) < 4503599627370496.0 ? (long) floor(v + 0.5) : (long) v; }
  public static double random() { return ugm.Machine.RANDOM.nextDouble(); }
}

public final class System {
  private System() {}
  public static final PrintStream out = new PrintStream(new ugm.Printed());
  public static final PrintStream err = out;
  @At(41) public static native long currentTimeMillis();
  public static long nanoTime() { return currentTimeMillis() * 1000000L; }
  @At(42) public static native void arraycopy(Object from, int at, Object to, int in, int n);
  @At(43) public static native int identityHashCode(Object o);
  @At(44) public static native void gc();
  public static void exit(int why) { Runtime.getRuntime().exit(why); }
  public static String getProperty(String name) {
    if (name.length() == 0) throw new IllegalArgumentException();
    return ugm.Machine.property(name);
  }
}

public class Runtime {
  private static final Runtime ONE = new Runtime();
  private Runtime() {}
  public static Runtime getRuntime() { return ONE; }
  public void exit(int why) { ugm.Machine.exit(why); }
  @At(45) public native long freeMemory();
  @At(46) public native long totalMemory();
  public long maxMemory() { return totalMemory(); }
  public int availableProcessors() { return 1; }
  public void gc() { System.gc(); }
}

public class Thread implements Runnable {
  public static final int MIN_PRIORITY = 1;
  public static final int NORM_PRIORITY = 5;
  public static final int MAX_PRIORITY = 10;
  private int number;  // the machine's, and 1 more; 0: it does not run
  private Runnable target;
  private String name;
  private int priority = NORM_PRIORITY;
  private boolean started;
  private static int made;
  public Thread() { this(null, null); }
  public Thread(String s) { this(null, s); }
  public Thread(Runnable r) { this(r, null); }
  public Thread(Runnable r, String s) {
    target = r;
    synchronized (Thread.class) { name = s != null ? s : "Thread-" + made++; }
  }
  @At(47) public static native Thread currentThread();
  @At(48) private native boolean begin();  // its method `begun` runs in a thread of its own, if there is one left
  @At(49) public static native void sleep(long ms) throws InterruptedException;
  @At(50) public static native void yield();
  @At(51) public native void interrupt();
  @At(52) public native boolean isInterrupted();
  @At(53) public static native boolean interrupted();
  public synchronized void start() {
    if (started) throw new IllegalThreadStateException();
    started = true;
    if (!begin()) throw new OutOfMemoryError("too many threads");
  }
  private void begun() {
    try { run(); } catch (Throwable t) {
      System.err.print("Exception in thread \"" + name + "\" ");
      t.printStackTrace();
    }
    synchronized (this) { number = 0; notifyAll(); }
  }
  public void run() { if (target != null) target.run(); }
  public final boolean isAlive() { return number != 0; }
  public final void join() throws InterruptedException { join(0L); }
  public final synchronized void join(long ms) throws InterruptedException {
    long until = System.currentTimeMillis() + ms;
    while (isAlive()) {
      long left = ms == 0 ? 0 : until - System.currentTimeMillis();
      if (ms != 0 && left <= 0) return;
      wait(left);
    }
  }
  public final void setPriority(int p) {
    if (p < MIN_PRIORITY || p > MAX_PRIORITY) throw new IllegalArgumentException();
    priority = p;
  }
  public final int getPriority() { return priority; }
  public final String getName() { return name; }
  public final void setName(String s) { name = s; }
  public final void setDaemon(boolean v) {}
  public final boolean isDaemon() { return false; }
  public static int activeCount() { return ugm.Machine.threads(); }
  public String toString() { return "Thread[" + name + "," + priority + "]"; }
}

public class Throwable {
  private String message;
  private Throwable cause;
  public Throwable() {}
  public Throwable(String s) { message = s; }
  public Throwable(String s, Throwable t) { message = s; cause = t; }
  public Throwable(Throwable t) { cause = t; if (t != null) message = t.toString(); }
  public String getMessage() { return message; }
  public Throwable getCause() { return cause; }
  public Throwable initCause(Throwable t) { cause = t; return this; }
  public String toString() { String s = getMessage(); return s == null ? getClass().getName() : getClass().getName() + ": " + s; }
  public void printStackTrace() { System.err.println(this); }
}
public class Exception extends Throwable {
  public Exception() {}
  public Exception(String s) { super(s); }
  public Exception(String s, Throwable t) { super(s, t); }
  public Exception(Throwable t) { super(t); }
}
public class RuntimeException extends Exception {
  public RuntimeException() {}
  public RuntimeException(String s) { super(s); }
  public RuntimeException(String s, Throwable t) { super(s, t); }
  public RuntimeException(Throwable t) { super(t); }
}
public class Error extends Throwable { public Error() {} public Error(String s) { super(s); } }
public class ArithmeticException extends RuntimeException { public ArithmeticException() {} public ArithmeticException(String s) { super(s); } }
public class ArrayStoreException extends RuntimeException { public ArrayStoreException() {} public ArrayStoreException(String s) { super(s); } }
public class ClassCastException extends RuntimeException { public ClassCastException() {} public ClassCastException(String s) { super(s); } }
public class IllegalArgumentException extends RuntimeException { public IllegalArgumentException() {} public IllegalArgumentException(String s) { super(s); } }
public class IllegalThreadStateException extends IllegalArgumentException { public IllegalThreadStateException() {} public IllegalThreadStateException(String s) { super(s); } }
public class NumberFormatException extends IllegalArgumentException { public NumberFormatException() {} public NumberFormatException(String s) { super(s); } }
public class IllegalMonitorStateException extends RuntimeException { public IllegalMonitorStateException() {} public IllegalMonitorStateException(String s) { super(s); } }
public class IllegalStateException extends RuntimeException { public IllegalStateException() {} public IllegalStateException(String s) { super(s); } }
public class IndexOutOfBoundsException extends RuntimeException { public IndexOutOfBoundsException() {} public IndexOutOfBoundsException(String s) { super(s); } }
public class ArrayIndexOutOfBoundsException extends IndexOutOfBoundsException {
  public ArrayIndexOutOfBoundsException() {}
  public ArrayIndexOutOfBoundsException(int i) { super("Array index out of range: " + i); }
  public ArrayIndexOutOfBoundsException(String s) { super(s); }
}
public class StringIndexOutOfBoundsException extends IndexOutOfBoundsException {
  public StringIndexOutOfBoundsException() {}
  public StringIndexOutOfBoundsException(int i) { super("String index out of range: " + i); }
  public StringIndexOutOfBoundsException(String s) { super(s); }
}
public class NegativeArraySizeException extends RuntimeException { public NegativeArraySizeException() {} public NegativeArraySizeException(String s) { super(s); } }
public class NullPointerException extends RuntimeException { public NullPointerException() {} public NullPointerException(String s) { super(s); } }
public class SecurityException extends RuntimeException { public SecurityException() {} public SecurityException(String s) { super(s); } }
public class UnsupportedOperationException extends RuntimeException { public UnsupportedOperationException() {} public UnsupportedOperationException(String s) { super(s); } }
public class ClassNotFoundException extends Exception { public ClassNotFoundException() {} public ClassNotFoundException(String s) { super(s); } }
public class CloneNotSupportedException extends Exception { public CloneNotSupportedException() {} public CloneNotSupportedException(String s) { super(s); } }
public class IllegalAccessException extends Exception { public IllegalAccessException() {} public IllegalAccessException(String s) { super(s); } }
public class InstantiationException extends Exception { public InstantiationException() {} public InstantiationException(String s) { super(s); } }
public class InterruptedException extends Exception { public InterruptedException() {} public InterruptedException(String s) { super(s); } }
public class LinkageError extends Error { public LinkageError() {} public LinkageError(String s) { super(s); } }
public class NoClassDefFoundError extends LinkageError { public NoClassDefFoundError() {} public NoClassDefFoundError(String s) { super(s); } }
public class ExceptionInInitializerError extends LinkageError { public ExceptionInInitializerError() {} public ExceptionInInitializerError(String s) { super(s); } }
public class IncompatibleClassChangeError extends LinkageError { public IncompatibleClassChangeError() {} public IncompatibleClassChangeError(String s) { super(s); } }
public class AbstractMethodError extends IncompatibleClassChangeError { public AbstractMethodError() {} public AbstractMethodError(String s) { super(s); } }
public class NoSuchFieldError extends IncompatibleClassChangeError { public NoSuchFieldError() {} public NoSuchFieldError(String s) { super(s); } }
public class NoSuchMethodError extends IncompatibleClassChangeError { public NoSuchMethodError() {} public NoSuchMethodError(String s) { super(s); } }
public class VirtualMachineError extends Error { public VirtualMachineError() {} public VirtualMachineError(String s) { super(s); } }
public class OutOfMemoryError extends VirtualMachineError { public OutOfMemoryError() {} public OutOfMemoryError(String s) { super(s); } }
public class StackOverflowError extends VirtualMachineError { public StackOverflowError() {} public StackOverflowError(String s) { super(s); } }
