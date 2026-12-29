package java.nio.charset;

final class Charsets$Native {
  static byte[] toAsciiBytes(char[] c, int at, int n) { return narrow(c, at, n, 127); }
  static byte[] toIsoLatin1Bytes(char[] c, int at, int n) { return narrow(c, at, n, 255); }
  private static byte[] narrow(char[] c, int at, int n, int most) {
    byte[] b = new byte[n];
    for (int i = 0; i < n; i++) b[i] = (byte) (c[at + i] > most ? '?' : c[at + i]);
    return b;
  }
  static byte[] toUtf8Bytes(char[] c, int at, int n) {
    int size = 0;
    for (int i = 0; i < n; i++) { int v = c[at + i]; size += v < 0x80 ? 1 : v < 0x800 ? 2 : 3; }
    byte[] b = new byte[size];
    int to = 0;
    for (int i = 0; i < n; i++) {
      int v = c[at + i];
      if (v < 0x80) { b[to++] = (byte) v; continue; }
      if (v < 0x800) { b[to++] = (byte) (0xc0 | v >> 6); b[to++] = (byte) (0x80 | v & 63); continue; }
      if (v >= 0xd800 && v < 0xe000) {
        int w = v < 0xdc00 && i + 1 < n ? c[at + i + 1] : 0;
        if (w < 0xdc00 || w >= 0xe000) { b[to++] = '?'; continue; }
        i++;
        v = 0x10000 + (v - 0xd800 << 10) + w - 0xdc00;
        b[to++] = (byte) (0xf0 | v >> 18);
        b[to++] = (byte) (0x80 | v >> 12 & 63);
      } else b[to++] = (byte) (0xe0 | v >> 12);
      b[to++] = (byte) (0x80 | v >> 6 & 63);
      b[to++] = (byte) (0x80 | v & 63);
    }
    if (to == size) return b;
    byte[] r = new byte[to];
    System.arraycopy(b, 0, r, 0, to);
    return r;
  }
  static void asciiBytesToChars(byte[] b, int at, int n, char[] c) { for (int i = 0; i < n; i++) c[i] = b[at + i] < 0 ? '\ufffd' : (char) b[at + i]; }
  static void isoLatin1BytesToChars(byte[] b, int at, int n, char[] c) { for (int i = 0; i < n; i++) c[i] = (char) (b[at + i] & 255); }
}
