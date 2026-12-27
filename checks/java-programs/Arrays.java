// Arrays of every kind, how the program goes on, and what an unusual expression is worth.
public class Arrays {
  static void say(String s) { System.out.println(s); }
  static String show(int[] a) { String s = "["; for (int i = 0; i < a.length; i++) s += (i > 0 ? "," : "") + a[i]; return s + "]"; }
  static void sort(int[] a, int from, int to) {
    if (from >= to) return;
    int p = a[from + to >> 1], i = from, j = to;
    while (i <= j) {
      while (a[i] < p) i++;
      while (a[j] > p) j--;
      if (i <= j) { int t = a[i]; a[i++] = a[j]; a[j--] = t; }
    }
    sort(a, from, j);
    sort(a, i, to);
  }
  static String dense(int v) {
    switch (v) {
      case -1: return "minus one";
      case 0: case 1: return "small";
      case 3: v += 10;
      case 4: v++; break;
      default: return "other";
    }
    return "" + v;
  }
  static String sparse(int v) {
    switch (v) {
      case Integer.MIN_VALUE: return "least";
      case -1000: return "a";
      case 5: return "b";
      case 70000: return "c";
      case Integer.MAX_VALUE: return "most";
    }
    return "none";
  }
  static long fold(long a, int b, double c, float d, byte e) { return a + b * 2 + (long) (c * 3) + (long) (d * 4) + e * 5; }
  public static void main(String[] args) {
    boolean[] z = new boolean[5]; byte[] b = new byte[5]; char[] c = new char[5]; short[] s = new short[5];
    int[] i = new int[5]; long[] l = new long[5]; float[] f = new float[5]; double[] d = new double[5]; String[] t = new String[5];
    for (int k = 0; k < 5; k++) { z[k] = k % 2 == 1; b[k] = (byte) (k * 100); c[k] = (char) ('a' + k); s[k] = (short) (k * 20000); i[k] = k * 1000000000; l[k] = k * 5000000000L; f[k] = k / 2f; d[k] = k / 3.0; t[k] = "t" + k; }
    for (int k = 0; k < 5; k++) say(z[k] + " " + b[k] + " " + c[k] + " " + s[k] + " " + i[k] + " " + l[k] + " " + f[k] + " " + d[k] + " " + t[k]);
    b[1] += 200; c[1] += 1; s[2]--; ++l[3]; f[1] *= 3; d[4] -= 1; i[0] |= 0xff; t[0] += "!";
    say(b[1] + " " + c[1] + " " + s[2] + " " + l[3] + " " + f[1] + " " + d[4] + " " + i[0] + " " + t[0] + " " + l[3]-- + " " + l[3] + " " + c[1]++ + c[1]);
    int[][] grid = new int[4][3];
    for (int y = 0; y < 4; y++) for (int x = 0; x < 3; x++) grid[y][x] = y * 10 + x;
    int[][] ragged = { { 1 }, {}, { 2, 3, 4 }, null };
    say(show(grid[3]) + show(ragged[2]) + ragged[1].length + (ragged[3] == null) + grid.length);
    long[][][] cube = new long[2][3][4];
    cube[1][2][3] = 1L << 50;
    long all = 0;
    for (int x = 0; x < 2; x++) for (int y = 0; y < 3; y++) for (int w = 0; w < 4; w++) all += cube[x][y][w] + 1;
    say(all + " " + new String[3][4][].length + " " + new String[3][4][][2].length + " " + cube[0][0].length);
    int[] many = new int[2000];
    int seed = 7;
    for (int k = 0; k < many.length; k++) many[k] = seed = seed * 1103515245 + 12345;
    sort(many, 0, many.length - 1);
    boolean sorted = true;
    for (int k = 1; k < many.length; k++) sorted &= many[k - 1] <= many[k];
    say(sorted + " " + many[0] + " " + many[1000] + " " + many[1999]);
    int[] same = (int[]) grid[2].clone();
    same[0] = -1;
    say(show(same) + show(grid[2]));
    System.arraycopy(many, 0, many, 1, 10);
    System.arraycopy(many, 100, many, 95, 20);
    say(many[0] + " " + many[1] + " " + many[2] + " " + many[95] + " " + many[114]);
    byte[] bytes = new byte[40];
    for (int k = 0; k < 40; k++) bytes[k] = (byte) k;
    for (int k = 0; k < 9; k++) { System.arraycopy(bytes, k, bytes, k * 3 + 1, 5 + k); System.arraycopy(bytes, k * 3, bytes, k, 7); }
    String joined = "";
    for (int k = 0; k < 40; k++) joined += bytes[k] + " ";
    say(joined);
    char[] letters = "The letters move".toCharArray();
    System.arraycopy(letters, 1, letters, 4, 7);
    System.arraycopy(letters, 5, letters, 0, 9);
    say(new String(letters));
    for (int v = -2; v < 6; v++) say(v + " " + dense(v));
    int[] keys = { Integer.MIN_VALUE, -1001, -1000, 0, 5, 6, 70000, 70001, Integer.MAX_VALUE };
    String found = "";
    for (int k = 0; k < keys.length; k++) found += sparse(keys[k]) + " ";
    say(found);
    outer:
    for (int x = 0; ; x++) {
      for (int y = 0; y < 5; y++) {
        if (y == 3) continue outer;
        if (x == 2) break outer;
        say(x + "," + y);
      }
    }
    int n = 0;
    do { n += 3; if (n == 9) continue; if (n > 20) break; } while (n < 100);
    say(n + " " + fold(1L << 40, -3, 2.5, 0.25f, (byte) -9));
    long[] p = { 1, 2 };
    int at = 0;
    p[at++] <<= p[at];
    p[at] = p[0]++ + --p[at];
    say(p[0] + " " + p[1] + " " + at);
    int a = 1, q = 2;
    a = q = a + q;
    a += a++ * 2 + a;
    say(a + " " + q);
  }
}
