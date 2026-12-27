// What Nokia's phones have beside the common profile: com.nokia.mid.ui of the Nokia UI API.
package com.nokia.mid.ui;

import javax.microedition.lcdui.*;

public abstract class FullCanvas extends Canvas {
  public static final int KEY_SOFTKEY1 = -6, KEY_SOFTKEY2 = -7, KEY_SEND = -10, KEY_END = -11, KEY_SOFTKEY3 = -5, KEY_UP_ARROW = -1, KEY_DOWN_ARROW = -2, KEY_LEFT_ARROW = -3, KEY_RIGHT_ARROW = -4;
  protected FullCanvas() { setFullScreenMode(true); }
  public void addCommand(Command c) { throw new IllegalStateException(); }
  public void setCommandListener(CommandListener l) { throw new IllegalStateException(); }
}
public interface DirectGraphics {
  int FLIP_HORIZONTAL = 8192, FLIP_VERTICAL = 16384, ROTATE_90 = 90, ROTATE_180 = 180, ROTATE_270 = 270;
  int TYPE_BYTE_1_GRAY = 1, TYPE_BYTE_1_GRAY_VERTICAL = -1, TYPE_BYTE_2_GRAY = 2, TYPE_BYTE_4_GRAY = 4, TYPE_BYTE_8_GRAY = 8, TYPE_BYTE_332_RGB = 332, TYPE_USHORT_4444_ARGB = 4444,
    TYPE_USHORT_444_RGB = 444, TYPE_USHORT_555_RGB = 555, TYPE_USHORT_1555_ARGB = 1555, TYPE_USHORT_565_RGB = 565, TYPE_INT_888_RGB = 888, TYPE_INT_8888_ARGB = 8888;
  void drawImage(Image i, int x, int y, int anchor, int how);
  void drawPixels(byte[] p, byte[] mask, int at, int scan, int x, int y, int w, int h, int how, int format);
  void drawPixels(int[] p, boolean alpha, int at, int scan, int x, int y, int w, int h, int how, int format);
  void drawPixels(short[] p, boolean alpha, int at, int scan, int x, int y, int w, int h, int how, int format);
  void drawPolygon(int[] x, int xa, int[] y, int ya, int n, int argb);
  void drawTriangle(int x1, int y1, int x2, int y2, int x3, int y3, int argb);
  void fillPolygon(int[] x, int xa, int[] y, int ya, int n, int argb);
  void fillTriangle(int x1, int y1, int x2, int y2, int x3, int y3, int argb);
  int getAlphaComponent();
  int getNativePixelFormat();
  void getPixels(byte[] p, byte[] mask, int at, int scan, int x, int y, int w, int h, int format);
  void getPixels(int[] p, int at, int scan, int x, int y, int w, int h, int format);
  void getPixels(short[] p, int at, int scan, int x, int y, int w, int h, int format);
  void setARGBColor(int argb);
}
final class Drawing implements DirectGraphics {
  private final Graphics g;
  private int alpha = 255;
  Drawing(Graphics a) { g = a; }
  // Nokia's turns run against the clock, before a flip; which of the ways of drawRegion each is.
  private static final int[] WAYS = { 0, 6, 3, 5, 2, 7, 1, 4, 1, 4, 2, 7, 3, 5, 0, 6 };
  private static int way(int how) {
    int turn = how & 8191;
    if (how >>> 13 > 3 || turn % 90 != 0 || turn > 270) throw new IllegalArgumentException();
    return WAYS[(how >>> 13) * 4 + turn / 90];
  }
  public void drawImage(Image i, int x, int y, int anchor, int how) {
    if (i == null) throw new NullPointerException();
    g.drawRegion(i, 0, 0, i.getWidth(), i.getHeight(), way(how), x, y, anchor);
  }
  private void show(int[] d, int x, int y, int w, int h, int how) { g.drawRegion(Image.createRGBImage(d, w, h, true), 0, 0, w, h, way(how), x, y, 0); }
  private static boolean check(Object p, int at, int scan, int w, int h) {
    if (p == null) throw new NullPointerException();
    if (w < 0 || h < 0) throw new IllegalArgumentException();
    if (at < 0) throw new ArrayIndexOutOfBoundsException();
    return w > 0 && h > 0;
  }
  // How many bits a dot has in these formats of bytes.
  private static int bits(int format) {
    if (format == TYPE_BYTE_1_GRAY || format == TYPE_BYTE_2_GRAY || format == TYPE_BYTE_4_GRAY || format == TYPE_BYTE_8_GRAY) return format;
    if (format == TYPE_BYTE_332_RGB) return 8;
    throw new IllegalArgumentException();
  }
  public void drawPixels(byte[] p, byte[] mask, int at, int scan, int x, int y, int w, int h, int how, int format) {
    if (!check(p, at, scan, w, h)) return;
    int[] d = new int[w * h];
    int bits = format == TYPE_BYTE_1_GRAY_VERTICAL ? 1 : bits(format);
    for (int j = 0, k = 0; j < h; j++) for (int i = 0; i < w; i++, k++) {
      int n = at + j * scan + i;
      int place, shift;
      if (format == TYPE_BYTE_1_GRAY_VERTICAL) { place = (at / scan + j >> 3) * scan + at % scan + i; shift = at / scan + j & 7; }
      else { place = n * bits >> 3; shift = 8 - bits - (n * bits & 7); }
      int v = (p[place] & 255) >> shift & (1 << bits) - 1;
      int c = format == TYPE_BYTE_332_RGB ? (v >> 5) * 0x49 >> 1 << 16 | (v >> 2 & 7) * 0x49 >> 1 << 8 | (v & 3) * 0x55 : (bits == 1 ? 1 - v : v) * 255 / ((1 << bits) - 1) * 0x10101;
      d[k] = mask != null && ((mask[place] & 255) >> shift & (1 << bits) - 1) == 0 ? c : c | 0xff000000;
    }
    show(d, x, y, w, h, how);
  }
  public void drawPixels(int[] p, boolean alpha, int at, int scan, int x, int y, int w, int h, int how, int format) {
    if (!check(p, at, scan, w, h)) return;
    if (format != TYPE_INT_888_RGB && format != TYPE_INT_8888_ARGB) throw new IllegalArgumentException();
    int[] d = new int[w * h];
    int full = format == TYPE_INT_888_RGB || !alpha ? 0xff000000 : 0;
    for (int j = 0, k = 0; j < h; j++) for (int i = 0; i < w; i++) d[k++] = p[at + j * scan + i] | full;
    show(d, x, y, w, h, how);
  }
  public void drawPixels(short[] p, boolean alpha, int at, int scan, int x, int y, int w, int h, int how, int format) {
    if (!check(p, at, scan, w, h)) return;
    int[] d = new int[w * h];
    for (int j = 0, k = 0; j < h; j++) for (int i = 0; i < w; i++) {
      int v = p[at + j * scan + i];
      int c;
      switch (format) {
        case TYPE_USHORT_4444_ARGB: c = ((v & 0xf000) << 12 | (v & 0xf00) << 8 | (v & 0xf0) << 4 | v & 15) * 17; if (!alpha) c |= 0xff000000; break;
        case TYPE_USHORT_444_RGB: c = 0xff000000 | ((v & 0xf00) << 8 | (v & 0xf0) << 4 | v & 15) * 17; break;
        case TYPE_USHORT_565_RGB: c = 0xff000000 | five(v >> 11) << 16 | (v >> 3 & 252 | v >> 9 & 3) << 8 | five(v); break;
        case TYPE_USHORT_555_RGB: c = 0xff000000 | five(v >> 10) << 16 | five(v >> 5) << 8 | five(v); break;
        case TYPE_USHORT_1555_ARGB: c = (v < 0 || !alpha ? 0xff000000 : 0) | five(v >> 10) << 16 | five(v >> 5) << 8 | five(v); break;
        default: throw new IllegalArgumentException();
      }
      d[k++] = c;
    }
    show(d, x, y, w, h, how);
  }
  private static int five(int v) { v &= 31; return v << 3 | v >> 2; }
  public void drawPolygon(int[] x, int xa, int[] y, int ya, int n, int argb) {
    setARGBColor(argb);
    for (int i = 0; i < n; i++) { int k = i + 1 == n ? 0 : i + 1; g.drawLine(x[xa + i], y[ya + i], x[xa + k], y[ya + k]); }
  }
  public void drawTriangle(int x1, int y1, int x2, int y2, int x3, int y3, int argb) { drawPolygon(new int[] { x1, x2, x3 }, 0, new int[] { y1, y2, y3 }, 0, 3, argb); }
  // Each line of dots between the edges, from one that is crossed to the next.
  public void fillPolygon(int[] x, int xa, int[] y, int ya, int n, int argb) {
    setARGBColor(argb);
    if (n < 3) return;
    int top = y[ya];
    int bottom = top;
    for (int i = 1; i < n; i++) { top = Math.min(top, y[ya + i]); bottom = Math.max(bottom, y[ya + i]); }
    int[] cross = new int[n];
    for (int row = Math.max(top, g.getClipY()); row <= Math.min(bottom, g.getClipY() + g.getClipHeight()); row++) {
      int m = 0;
      for (int i = 0; i < n; i++) {
        int k = i + 1 == n ? 0 : i + 1;
        int a = y[ya + i];
        int b = y[ya + k];
        if (a == b || row < Math.min(a, b) || row >= Math.max(a, b)) continue;
        int at = x[xa + i] + (x[xa + k] - x[xa + i]) * (row - a) / (b - a);
        int j = m++;
        while (j > 0 && cross[j - 1] > at) { cross[j] = cross[j - 1]; j--; }
        cross[j] = at;
      }
      for (int i = 0; i + 1 < m; i += 2) g.fillRect(cross[i], row, cross[i + 1] - cross[i] + 1, 1);
    }
  }
  public void fillTriangle(int x1, int y1, int x2, int y2, int x3, int y3, int argb) { setARGBColor(argb); g.fillTriangle(x1, y1, x2, y2, x3, y3); }
  public int getAlphaComponent() { return alpha; }
  public int getNativePixelFormat() { return TYPE_USHORT_565_RGB; }
  public void setARGBColor(int argb) { alpha = argb >>> 24; g.withAlpha(argb); }
  public void getPixels(byte[] p, byte[] mask, int at, int scan, int x, int y, int w, int h, int format) {
    if (!check(p, at, scan, w, h)) return;
    int[] d = new int[w * h];
    g.take(d, x, y, w, h);
    int bits = format == TYPE_BYTE_1_GRAY_VERTICAL ? 1 : bits(format);
    for (int j = 0, k = 0; j < h; j++) for (int i = 0; i < w; i++, k++) {
      int n = at + j * scan + i;
      int place, shift;
      if (format == TYPE_BYTE_1_GRAY_VERTICAL) { place = (at / scan + j >> 3) * scan + at % scan + i; shift = at / scan + j & 7; }
      else { place = n * bits >> 3; shift = 8 - bits - (n * bits & 7); }
      int r = d[k] >> 16 & 255;
      int b = d[k] & 255;
      int e = d[k] >> 8 & 255;
      int v = r * 77 + e * 150 + b * 29 >> 16 - bits;
      if (bits == 1) v = 1 - v;
      if (format == TYPE_BYTE_332_RGB) v = r & 0xe0 | e >> 3 & 0x1c | b >> 6;
      int all = (1 << bits) - 1 << shift;
      p[place] = (byte) (p[place] & ~all | v << shift);
      if (mask != null) mask[place] = (byte) (d[k] < 0 ? mask[place] | all : mask[place] & ~all);
    }
  }
  public void getPixels(int[] p, int at, int scan, int x, int y, int w, int h, int format) {
    if (!check(p, at, scan, w, h)) return;
    if (format != TYPE_INT_888_RGB && format != TYPE_INT_8888_ARGB) throw new IllegalArgumentException();
    int[] d = new int[w * h];
    g.take(d, x, y, w, h);
    for (int j = 0, k = 0; j < h; j++) for (int i = 0; i < w; i++) p[at + j * scan + i] = format == TYPE_INT_888_RGB ? d[k++] & 0xffffff : d[k++];
  }
  public void getPixels(short[] p, int at, int scan, int x, int y, int w, int h, int format) {
    if (!check(p, at, scan, w, h)) return;
    int[] d = new int[w * h];
    g.take(d, x, y, w, h);
    for (int j = 0, k = 0; j < h; j++) for (int i = 0; i < w; i++) {
      int v = d[k++];
      int c;
      switch (format) {
        case TYPE_USHORT_4444_ARGB: c = v >> 16 & 0xf000 | v >> 12 & 0xf00 | v >> 8 & 0xf0 | v >> 4 & 15; break;
        case TYPE_USHORT_444_RGB: c = v >> 12 & 0xf00 | v >> 8 & 0xf0 | v >> 4 & 15; break;
        case TYPE_USHORT_565_RGB: c = v >> 8 & 0xf800 | v >> 5 & 0x7e0 | v >> 3 & 31; break;
        case TYPE_USHORT_555_RGB: c = v >> 9 & 0x7c00 | v >> 6 & 0x3e0 | v >> 3 & 31; break;
        case TYPE_USHORT_1555_ARGB: c = v >> 16 & 0x8000 | v >> 9 & 0x7c00 | v >> 6 & 0x3e0 | v >> 3 & 31; break;
        default: throw new IllegalArgumentException();
      }
      p[at + j * scan + i] = (short) c;
    }
  }
}
public class DirectUtils {
  private DirectUtils() {}
  public static DirectGraphics getDirectGraphics(Graphics g) { return new Drawing(g); }
  public static Image createImage(byte[] b, int at, int n) { Image i = Image.createImage(b, at, n); Image m = createImage(i.getWidth(), i.getHeight(), 0); m.getGraphics().drawImage(i, 0, 0, 0); return m; }
  public static Image createImage(int w, int h, int argb) { return Image.createFilled(w, h, argb); }
  public static Font getFont(int what) {
    return what == 1 ? Font.getFont(0, 0, Font.SIZE_SMALL) : what == 3 ? Font.getFont(0, 0, Font.SIZE_LARGE) : what == 4 ? Font.getFont(0, Font.STYLE_BOLD, 0) : Font.getDefaultFont();
  }
}
public class DeviceControl {
  private DeviceControl() {}
  public static void setLights(int n, int level) { if (n != 0 || level < 0 || level > 100) throw new IllegalArgumentException(); }
  public static void flashLights(long ms) {}
  public static void startVibra(int hz, long ms) {}
  public static void stopVibra() {}
  public static int getUserInactivityTime() { return 0; }
  public static void resetUserInactivityTime() {}
}
