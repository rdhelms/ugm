package android.text;

final class AndroidCharacter$Native {
  static void getDirectionalities(char[] from, byte[] to, int n) { for (int i = 0; i < n; i++) to[i] = Character.getDirectionality(from[i]); }
  static int getEastAsianWidth(char c) { return wide(c) ? 5 : c < 127 && c >= 32 ? 4 : 0; }
  private static boolean wide(char c) { return c >= 0x1100 && c < 0x1160 || c >= 0x2e80 && c < 0xa4d0 && c != 0x303f || c >= 0xac00 && c < 0xd7a4 || c >= 0xf900 && c < 0xfb00 || c >= 0xfe30 && c < 0xfe70 || c >= 0xff00 && c < 0xff61; }
  static void getEastAsianWidths(char[] from, int at, int n, byte[] to) { for (int i = 0; i < n; i++) to[i] = (byte) getEastAsianWidth(from[at + i]); }
  static char getMirror(char c) { int at = "()<>[]{}\u00ab\u00bb".indexOf(c); return at < 0 ? c : "()<>[]{}\u00ab\u00bb".charAt(at ^ 1); }
  static boolean mirror(char[] c, int from, int n) {
    boolean any = false;
    for (int i = from; i < from + n; i++) { char m = getMirror(c[i]); if (m != c[i]) { c[i] = m; any = true; } }
    return any;
  }
}
// The levels of a line's characters: 0 for those written from the left to the right, 1 for the others. Numbers and signs among
// letters go the way of the line (a part of the Unicode Bidirectional Algorithm).
final class AndroidBidi$Native {
  static int runBidi(int way, char[] c, byte[] levels, int n, boolean have) {
    int line = way == 0 || way == 1 ? way : -1;  // or that of the first letter, and if there is none: -2 to the right, -1 to the left
    for (int i = 0; i < n && line < 0; i++) { int d = Character.getDirectionality(c[i]); line = d == 0 ? 0 : d == 1 || d == 2 ? 1 : -1; }
    if (line < 0) line = way == -1 ? 1 : 0;
    for (int i = 0; i < n; i++) { int d = Character.getDirectionality(c[i]); levels[i] = (byte) (d == 1 || d == 2 ? 1 : line == 0 ? 0 : d == 0 || d == 3 ? 2 : 1); }
    return line;
  }
}
