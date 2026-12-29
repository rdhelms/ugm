// Whole numbers of any size.
package java.math;

import java.util.*;
import ugm.*;

final class Whole { // sign and size, the size in words from the lowest on, with none that is 0 at its end
  private static final long LOW = 0xffffffffL;
  static final int[] NONE = new int[0];
  int[] m = NONE; boolean neg;
  static Whole of(long p) { return (Whole) Handles.at(p); }
  void set(int[] v, boolean n) { m = cut(v); neg = n && m.length > 0; }
  static int[] cut(int[] v) { int n = v.length; while (n > 0 && v[n - 1] == 0) n--; return n == v.length ? v : Arrays.copyOf(v, n); }
  static int[] of(long v, boolean any) { return cut(new int[] { (int) v, (int) (v >>> 32) }); }
  static int order(int[] a, int[] b) {
    if (a.length != b.length) return a.length < b.length ? -1 : 1;
    for (int i = a.length - 1; i >= 0; i--) if (a[i] != b[i]) return (a[i] & LOW) < (b[i] & LOW) ? -1 : 1;
    return 0;
  }
  static int[] plus(int[] a, int[] b) {
    if (a.length < b.length) { int[] t = a; a = b; b = t; }
    int[] r = new int[a.length + 1];
    long c = 0;
    for (int i = 0; i < a.length; i++) { c += (a[i] & LOW) + (i < b.length ? b[i] & LOW : 0); r[i] = (int) c; c >>>= 32; }
    r[a.length] = (int) c;
    return cut(r);
  }
  static int[] less(int[] a, int[] b) { // b is not the larger one
    int[] r = new int[a.length];
    long c = 0;
    for (int i = 0; i < a.length; i++) { c += (a[i] & LOW) - (i < b.length ? b[i] & LOW : 0); r[i] = (int) c; c >>= 32; }
    return cut(r);
  }
  static int[] times(int[] a, int[] b) {
    int[] r = new int[a.length + b.length];
    for (int i = 0; i < a.length; i++) {
      long x = a[i] & LOW, c = 0;
      for (int j = 0; j < b.length; j++) { c += x * (b[j] & LOW) + (r[i + j] & LOW); r[i + j] = (int) c; c >>>= 32; }
      r[i + b.length] = (int) c;
    }
    return cut(r);
  }
  static int bits(int[] a) { return a.length == 0 ? 0 : a.length * 32 - Integer.numberOfLeadingZeros(a[a.length - 1]); }
  static boolean bit(int[] a, int i) { return i >= 0 && i >> 5 < a.length && (a[i >> 5] >>> (i & 31) & 1) != 0; }
  static int[] shift(int[] a, int n) { // to the higher places, or for n below 0 to the lower ones
    if (a.length == 0) return NONE;
    int words = n >> 5, more = n & 31;
    int[] r = new int[Math.max(0, a.length + words + 1)];
    for (int i = 0; i < r.length; i++) {
      int k = i - words;
      r[i] = (k >= 0 && k < a.length ? a[k] << more : 0) | (more != 0 && k > 0 && k <= a.length ? a[k - 1] >>> 32 - more : 0);
    }
    return cut(r);
  }
  static int by(int[] a, int d) { // divides `a` itself, and gives what is left
    long left = 0, by = d & LOW;
    for (int i = a.length - 1; i >= 0; i--) {
      long v = left << 32 | a[i] & LOW;
      if (v >= 0) { a[i] = (int) (v / by); left = v % by; }
      else { long q = (v >>> 1) / by << 1, r = v - q * by; while (r < 0 || r >= by) { r -= by; q++; } a[i] = (int) q; left = r; }
    }
    return (int) left;
  }
  static int[][] divided(int[] a, int[] b) { // the result, and what is left (Knuth's algorithm D)
    if (b.length == 0) throw new ArithmeticException("BigInteger divide by zero");
    if (order(a, b) < 0) return new int[][] { NONE, a };
    if (b.length == 1) { int[] q = (int[]) a.clone(); int r = by(q, b[0]); return new int[][] { cut(q), r == 0 ? NONE : new int[] { r } }; }
    int up = Integer.numberOfLeadingZeros(b[b.length - 1]), n = b.length;
    int[] v = shift(b, up), u = Arrays.copyOf(shift(a, up), a.length + 1), q = new int[a.length - n + 1];
    long top = v[n - 1] & LOW, next = v[n - 2] & LOW;
    for (int j = q.length - 1; j >= 0; j--) {
      long have = (u[j + n] & LOW) << 32 | u[j + n - 1] & LOW, t, r;
      if ((u[j + n] & LOW) >= top) { t = LOW; r = have - t * top; }
      else if (have >= 0) { t = have / top; r = have % top; }
      else { t = (have >>> 1) / top << 1; r = have - t * top; while (r < 0 || r >= top) { r -= top; t++; } }
      while (r >= 0 && r <= LOW && unsigned(t * next) > unsigned(r << 32 | u[j + n - 2] & LOW)) { t--; r += top; }
      long c = 0, borrow = 0;
      for (int i = 0; i < n; i++) {
        c += t * (v[i] & LOW);
        borrow += (u[i + j] & LOW) - (c & LOW);
        u[i + j] = (int) borrow; borrow >>= 32; c >>>= 32;
      }
      borrow += (u[j + n] & LOW) - c;
      u[j + n] = (int) borrow;
      if (borrow < 0) {
        t--; c = 0;
        for (int i = 0; i < n; i++) { c += (u[i + j] & LOW) + (v[i] & LOW); u[i + j] = (int) c; c >>>= 32; }
        u[j + n] += (int) c;
      }
      q[j] = (int) t;
    }
    return new int[][] { cut(q), shift(cut(Arrays.copyOf(u, n)), -up) };
  }
  private static long unsigned(long v) { return v + Long.MIN_VALUE; }
  static int[] rest(int[] a, int[] m) { return divided(a, m)[1]; }
  static int[] power(int[] a, int[] p, int[] m) { // with m null: not divided
    int[] r = m == null ? new int[] { 1 } : rest(new int[] { 1 }, m);
    if (m != null) a = rest(a, m);
    for (int i = bits(p) - 1; i >= 0; i--) {
      r = times(r, r); if (m != null) r = rest(r, m);
      if (bit(p, i)) { r = times(r, a); if (m != null) r = rest(r, m); }
    }
    return r;
  }
  static void sum(Whole to, Whole a, int[] b, boolean minus) {
    if (a.neg == minus) { to.set(plus(a.m, b), minus); return; }
    int o = order(a.m, b);
    if (o >= 0) to.set(less(a.m, b), a.neg); else to.set(less(b, a.m), minus);
  }
  static int[] chance(int bits, Random r) { int[] v = new int[bits + 31 >> 5]; for (int i = 0; i < v.length; i++) v[i] = r.nextInt(); if ((bits & 31) != 0) v[v.length - 1] &= (1 << (bits & 31)) - 1; return v; }
  static boolean prime(int[] n, int tries) { // Miller and Rabin's test
    if (n.length == 0 || n.length == 1 && n[0] == 1) return false;
    for (int d = 2; d < 200; d++) { if (n.length == 1 && n[0] == d) return true; if (by((int[]) n.clone(), d) == 0) return false; }
    int[] one = { 1 }, less = less(n, one);
    int twos = 0;
    while (!bit(less, twos)) twos++;
    int[] odd = shift(less, -twos);
    Random r = new Random();
    for (int k = 0; k < Math.max(tries, 20); k++) {
      int[] a = rest(cut(chance(bits(n), r)), n);
      if (a.length == 0 || order(a, one) == 0) continue;
      int[] x = power(a, odd, n);
      boolean may = order(x, one) == 0 || order(x, less) == 0;
      for (int i = 1; i < twos && !may; i++) { x = rest(times(x, x), n); may = order(x, less) == 0; }
      if (!may) return false;
    }
    return true;
  }
}
final class NativeBN$Native {
  private static Whole of(long p) { return Whole.of(p); }
  static long BN_new() { return Handles.of(new Whole()); }
  static void BN_free(long p) { Handles.end(p); }
  static int BN_cmp(long a, long b) { Whole x = of(a), y = of(b); return x.neg != y.neg ? x.neg ? -1 : 1 : x.neg ? -Whole.order(x.m, y.m) : Whole.order(x.m, y.m); }
  static void BN_copy(long to, long from) { Whole t = of(to), f = of(from); t.m = f.m; t.neg = f.neg; }
  static void putLongInt(long a, long v) { of(a).set(Whole.of(v < 0 ? -v : v, true), v < 0); }
  static void putULongInt(long a, long v, boolean neg) { of(a).set(Whole.of(v, true), neg); }
  private static int read(long a, String s, int base) {
    int at = s.startsWith("-") ? 1 : 0;
    int[] v = new int[(s.length() * 4 >> 5) + 1];
    for (int i = at; i < s.length(); i++) {
      long c = Character.digit(s.charAt(i), base);
      for (int k = 0; k < v.length; k++) { c += (v[k] & 0xffffffffL) * base; v[k] = (int) c; c >>>= 32; }
    }
    of(a).set(v, at == 1);
    return s.length();
  }
  static int BN_dec2bn(long a, String s) { return read(a, s, 10); }
  static int BN_hex2bn(long a, String s) { return read(a, s, 16); }
  static void BN_bin2bn(byte[] b, int n, boolean neg, long to) {
    int[] v = new int[n + 3 >> 2];
    for (int i = 0; i < n; i++) v[i >> 2] |= (b[n - 1 - i] & 255) << (i & 3) * 8;
    of(to).set(v, neg);
  }
  static void litEndInts2bn(int[] v, int n, boolean neg, long to) { of(to).set(Arrays.copyOf(v, n), neg); }
  static void twosComp2bn(byte[] b, int n, long to) {
    if (n == 0 || b[0] >= 0) { BN_bin2bn(b, n, false, to); return; }
    byte[] c = new byte[n];
    int more = 1;
    for (int i = n - 1; i >= 0; i--) { more += ~b[i] & 255; c[i] = (byte) more; more >>= 8; }
    if (more == 0) { BN_bin2bn(c, n, true, to); return; }
    byte[] d = new byte[n + 1];
    d[0] = 1;
    BN_bin2bn(d, n + 1, true, to);
  }
  static long longInt(long a) { Whole w = of(a); long v = (w.m.length > 0 ? w.m[0] & 0xffffffffL : 0) | (w.m.length > 1 ? (long) w.m[1] << 32 : 0); return w.neg ? -v : v; }
  static String BN_bn2dec(long a) {
    Whole w = of(a);
    if (w.m.length == 0) return "0";
    int[] v = (int[]) w.m.clone();
    char[] c = new char[v.length * 10 + 1];
    int at = c.length, n = v.length;
    while (n > 0) {
      int nine = Whole.by(v, 1000000000);
      while (n > 0 && v[n - 1] == 0) n--;
      if (n < v.length) v = Arrays.copyOf(v, n);
      for (int i = 0; i < 9 && (n > 0 || nine > 0); i++) { c[--at] = (char) (48 + nine % 10); nine /= 10; }
    }
    if (w.neg) c[--at] = '-';
    return new String(c, at, c.length - at);
  }
  static String BN_bn2hex(long a) {
    Whole w = of(a);
    if (w.m.length == 0) return "0";
    StringBuilder s = new StringBuilder(w.neg ? "-" : "");
    for (int i = (Whole.bits(w.m) + 7 >> 3) * 2 - 1; i >= 0; i--) s.append("0123456789ABCDEF".charAt(w.m[i >> 3] >>> (i & 7) * 4 & 15));
    return s.toString();
  }
  static byte[] BN_bn2bin(long a) { int[] m = of(a).m; byte[] b = new byte[Whole.bits(m) + 7 >> 3]; for (int i = 0; i < b.length; i++) b[b.length - 1 - i] = (byte) (m[i >> 2] >> (i & 3) * 8); return b; }
  static int[] bn2litEndInts(long a) { return (int[]) of(a).m.clone(); }
  static int sign(long a) { Whole w = of(a); return w.m.length == 0 ? 0 : w.neg ? -1 : 1; }
  static void BN_set_negative(long a, int n) { Whole w = of(a); w.neg = n != 0 && w.m.length > 0; }
  static int bitLength(long a) {
    Whole w = of(a);
    int n = Whole.bits(w.m);
    if (!w.neg) return n;
    for (int i = 0; i < n - 1; i++) if (Whole.bit(w.m, i)) return n;
    return n - 1;                      // a power of two needs one place less below 0
  }
  static boolean BN_is_bit_set(long a, int i) { return Whole.bit(of(a).m, i); }
  static void BN_shift(long to, long a, int n) { Whole w = of(a); of(to).set(Whole.shift(w.m, n), w.neg); }
  static void BN_add_word(long a, int v) { Whole w = of(a); Whole.sum(w, w, Whole.of(v & 0xffffffffL, true), false); }
  static void BN_mul_word(long a, int v) { Whole w = of(a); w.set(Whole.times(w.m, Whole.of(v & 0xffffffffL, true)), w.neg); }
  static int BN_mod_word(long a, int v) { return Whole.by((int[]) of(a).m.clone(), v); }
  static void BN_add(long to, long a, long b) { Whole y = of(b); Whole.sum(of(to), of(a), y.m, y.neg); }
  static void BN_sub(long to, long a, long b) { Whole y = of(b); Whole.sum(of(to), of(a), y.m, !y.neg); }
  static void BN_gcd(long to, long a, long b) { int[] x = of(a).m, y = of(b).m; while (y.length > 0) { int[] r = Whole.rest(x, y); x = y; y = r; } of(to).set(x, false); }
  static void BN_mul(long to, long a, long b) { Whole x = of(a), y = of(b); of(to).set(Whole.times(x.m, y.m), x.neg != y.neg); }
  static void BN_exp(long to, long a, long p) { Whole x = of(a), y = of(p); of(to).set(Whole.power(x.m, y.m, null), x.neg && Whole.bit(y.m, 0)); }
  static void BN_div(long to, long left, long a, long b) {
    Whole x = of(a), y = of(b);
    boolean xn = x.neg, yn = y.neg;
    int[][] r = Whole.divided(x.m, y.m);
    if (to != 0) of(to).set(r[0], xn != yn);
    if (left != 0) of(left).set(r[1], xn);
  }
  private static int[] in(Whole a, int[] m) { int[] r = Whole.rest(a.m, m); return a.neg && r.length > 0 ? Whole.less(m, r) : r; }
  static void BN_nnmod(long to, long a, long m) { of(to).set(in(of(a), of(m).m), false); }
  static void BN_mod_exp(long to, long a, long p, long m) { int[] by = of(m).m; of(to).set(Whole.power(in(of(a), by), of(p).m, by), false); }
  static void BN_mod_inverse(long to, long a, long m) { // Euclid's algorithm, with the number of times that a is in each remainder
    int[] by = of(m).m, r = by, s = in(of(a), by);
    Whole t = new Whole(), u = new Whole();
    u.set(new int[] { 1 }, false);
    while (s.length > 0) {
      int[][] d = Whole.divided(r, s);
      Whole v = new Whole();
      Whole.sum(v, t, Whole.times(d[0], u.m), !u.neg);
      t = u; u = v; r = s; s = d[1];
    }
    if (r.length != 1 || r[0] != 1) throw new ArithmeticException("BigInteger not invertible");
    of(to).set(in(t, by), false);
  }
  static void BN_generate_prime_ex(long to, int bits, boolean safe, long add, long rem, long tell) {
    Random r = new Random();
    for (;;) {
      int[] v = Whole.chance(bits, r);
      v[0] |= 1;
      if (bits == 2) v[0] = 2 | v[0] & 1;
      else { v[bits - 1 >> 5] |= 1 << (bits - 1 & 31); v[bits - 2 >> 5] |= 1 << (bits - 2 & 31); }
      v = Whole.cut(v);
      if (Whole.prime(v, 20) && (!safe || Whole.prime(Whole.shift(v, -1), 20))) { of(to).set(v, false); return; }
    }
  }
  static boolean BN_is_prime_ex(long a, int tries, long tell) { return !of(a).neg && Whole.prime(of(a).m, tries); }
}
