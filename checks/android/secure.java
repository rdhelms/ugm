// Fingerprints of data: MD5 (RFC 1321), SHA-1, SHA-256 and SHA-512 (FIPS 180-4).
package com.android.org.conscrypt;

import java.security.*;

public final class OpenSSLProvider extends Provider {
  public OpenSSLProvider() {
    super("AndroidOpenSSL", 1.0, "Android's OpenSSL-backed security provider");
    String[] all = { "MD5", "MD5", "SHA-1", "SHA1", "SHA-256", "SHA256", "SHA-512", "SHA512" };
    for (int i = 0; i < all.length; i += 2) put("MessageDigest." + all[i], "com.android.org.conscrypt.Digest$" + all[i + 1]);
    put("Alg.Alias.MessageDigest.SHA1", "SHA-1");
    put("Alg.Alias.MessageDigest.SHA", "SHA-1");
    put("Alg.Alias.MessageDigest.SHA256", "SHA-256");
    put("Alg.Alias.MessageDigest.SHA512", "SHA-512");
  }
}

public class Digest$MD5 extends Digest {
  public Digest$MD5() { super(64, 16); }
  private static final int[] BY = { 7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21 };
  private static final int[] T = new int[64];
  static { for (int i = 0; i < 64; i++) T[i] = (int) (long) (Math.abs(Math.sin(i + 1)) * 4294967296.0); }
  void start() { s = new long[] { 0x67452301L, 0xefcdab89L, 0x98badcfeL, 0x10325476L }; }
  void block() {
    int a = (int) s[0], b = (int) s[1], c = (int) s[2], d = (int) s[3];
    for (int i = 0; i < 64; i++) {
      int f = i < 16 ? b & c | ~b & d : i < 32 ? d & b | ~d & c : i < 48 ? b ^ c ^ d : c ^ (b | ~d);
      int at = 4 * (i < 16 ? i : i < 32 ? 5 * i + 1 & 15 : i < 48 ? 3 * i + 5 & 15 : 7 * i & 15);
      f += a + T[i] + (data[at] & 255 | (data[at + 1] & 255) << 8 | (data[at + 2] & 255) << 16 | data[at + 3] << 24);
      a = d;
      d = c;
      c = b;
      b += Integer.rotateLeft(f, BY[i >> 4 << 2 | i & 3]);
    }
    s[0] += a; s[1] += b; s[2] += c; s[3] += d;
  }
  boolean lowFirst() { return true; }
}
public class Digest$SHA1 extends Digest {
  public Digest$SHA1() { super(64, 20); }
  void start() { s = new long[] { 0x67452301L, 0xefcdab89L, 0x98badcfeL, 0x10325476L, 0xc3d2e1f0L }; }
  void block() {
    int[] w = new int[80];
    for (int i = 0; i < 80; i++) w[i] = i < 16 ? (int) word(i, 4) : Integer.rotateLeft(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    int a = (int) s[0], b = (int) s[1], c = (int) s[2], d = (int) s[3], e = (int) s[4];
    for (int i = 0; i < 80; i++) {
      int f = i < 20 ? (b & c | ~b & d) + 0x5a827999 : i < 40 ? (b ^ c ^ d) + 0x6ed9eba1 : i < 60 ? (b & c | b & d | c & d) + 0x8f1bbcdc : (b ^ c ^ d) + 0xca62c1d6;
      f += Integer.rotateLeft(a, 5) + e + w[i];
      e = d;
      d = c;
      c = Integer.rotateLeft(b, 30);
      b = a;
      a = f;
    }
    s[0] += a; s[1] += b; s[2] += c; s[3] += d; s[4] += e;
  }
}
public class Digest$SHA256 extends Digest {
  public Digest$SHA256() { super(64, 32); }
  static final long[] K = new long[80];  // the parts behind the point of the cube roots of the first primes, and of the square roots
  static final long[] H = new long[8];
  static {
    java.math.BigInteger one = java.math.BigInteger.ONE;
    for (int p = 2, n = 0; n < 80; p++) {
      boolean prime = true;
      for (int q = 2; q * q <= p; q++) if (p % q == 0) prime = false;
      if (!prime) continue;
      for (int root = n < 8 ? 2 : 3; root < 4; root++) {
        java.math.BigInteger of = java.math.BigInteger.valueOf(p).shiftLeft(64 * root);
        java.math.BigInteger r = java.math.BigInteger.ZERO;
        for (int bit = 68; bit >= 0; bit--) { java.math.BigInteger t = r.add(one.shiftLeft(bit)); if (t.pow(root).compareTo(of) <= 0) r = t; }
        if (root == 2) H[n] = r.longValue(); else K[n] = r.longValue();
      }
      n++;
    }
  }
  void start() { s = new long[8]; for (int i = 0; i < 8; i++) s[i] = H[i] >>> 32; }
  void block() {
    int[] w = new int[64];
    for (int i = 0; i < 64; i++) {
      if (i < 16) { w[i] = (int) word(i, 4); continue; }
      int x = w[i - 15], y = w[i - 2];
      w[i] = w[i - 16] + (Integer.rotateRight(x, 7) ^ Integer.rotateRight(x, 18) ^ x >>> 3) + w[i - 7] + (Integer.rotateRight(y, 17) ^ Integer.rotateRight(y, 19) ^ y >>> 10);
    }
    int[] v = new int[8];
    for (int i = 0; i < 8; i++) v[i] = (int) s[i];
    for (int i = 0; i < 64; i++) {
      int e = v[4], a = v[0];
      int t = v[7] + (Integer.rotateRight(e, 6) ^ Integer.rotateRight(e, 11) ^ Integer.rotateRight(e, 25)) + (e & v[5] ^ ~e & v[6]) + (int) (K[i] >>> 32) + w[i];
      int u = (Integer.rotateRight(a, 2) ^ Integer.rotateRight(a, 13) ^ Integer.rotateRight(a, 22)) + (a & v[1] ^ a & v[2] ^ v[1] & v[2]);
      for (int k = 7; k > 0; k--) v[k] = v[k - 1];
      v[4] += t;
      v[0] = t + u;
    }
    for (int i = 0; i < 8; i++) s[i] += v[i];
  }
}
public class Digest$SHA512 extends Digest {
  public Digest$SHA512() { super(128, 64); }
  void start() { s = (long[]) Digest$SHA256.H.clone(); }
  int size() { return 8; }
  void block() {
    long[] w = new long[80];
    for (int i = 0; i < 80; i++) {
      if (i < 16) { w[i] = word(i, 8); continue; }
      long x = w[i - 15], y = w[i - 2];
      w[i] = w[i - 16] + (Long.rotateRight(x, 1) ^ Long.rotateRight(x, 8) ^ x >>> 7) + w[i - 7] + (Long.rotateRight(y, 19) ^ Long.rotateRight(y, 61) ^ y >>> 6);
    }
    long[] v = (long[]) s.clone();
    for (int i = 0; i < 80; i++) {
      long e = v[4], a = v[0];
      long t = v[7] + (Long.rotateRight(e, 14) ^ Long.rotateRight(e, 18) ^ Long.rotateRight(e, 41)) + (e & v[5] ^ ~e & v[6]) + Digest$SHA256.K[i] + w[i];
      long u = (Long.rotateRight(a, 28) ^ Long.rotateRight(a, 34) ^ Long.rotateRight(a, 39)) + (a & v[1] ^ a & v[2] ^ v[1] & v[2]);
      for (int k = 7; k > 0; k--) v[k] = v[k - 1];
      v[4] += t;
      v[0] = t + u;
    }
    for (int i = 0; i < 8; i++) s[i] += v[i];
  }
}

public abstract class Digest extends MessageDigestSpi implements Cloneable {
  long[] s;
  byte[] data;
  private final int length;
  private long n;
  Digest(int block, int length) { data = new byte[block]; this.length = length; start(); }
  abstract void start();
  abstract void block();
  int size() { return 4; }           // bytes in a word
  boolean lowFirst() { return false; }
  long word(int i, int size) { long v = 0; for (int k = 0; k < size; k++) v = v << 8 | data[i * size + k] & 255; return v; }
  protected int engineGetDigestLength() { return length; }
  protected void engineUpdate(byte b) {
    data[(int) (n % data.length)] = b;
    if (++n % data.length == 0) block();
  }
  protected void engineUpdate(byte[] b, int from, int n) { for (int i = 0; i < n; i++) engineUpdate(b[from + i]); }
  protected byte[] engineDigest() {
    long bits = n * 8;
    engineUpdate((byte) 0x80);
    int end = data.length - data.length / 8;
    while (n % data.length != end) engineUpdate((byte) 0);
    for (int i = data.length / 8 - 1; i >= 0; i--) engineUpdate(i >= 8 ? (byte) 0 : (byte) (bits >> 8 * (lowFirst() ? 7 - i : i)));
    byte[] r = new byte[length];
    int size = size();
    for (int i = 0; i < length; i++) r[i] = (byte) (s[i / size] >> 8 * (lowFirst() ? i % size : size - 1 - i % size));
    engineReset();
    return r;
  }
  protected void engineReset() { n = 0; data = new byte[data.length]; start(); }
  public Object clone() throws CloneNotSupportedException {
    Digest d = (Digest) super.clone();
    d.s = (long[]) s.clone();
    d.data = (byte[]) data.clone();
    return d;
  }
}
