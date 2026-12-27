// Drawing on a phone's screen, its keys, and pages of text, choices and fields: javax.microedition.lcdui of the Mobile
// Information Device Profile 2.0 (JSR 118). How a page looks is the phone's to choose, and here UGM's own.
package javax.microedition.lcdui;

import java.io.*;
import java.util.*;
import javax.microedition.midlet.MIDlet;

public final class Font {
  public static final int STYLE_PLAIN = 0, STYLE_BOLD = 1, STYLE_ITALIC = 2, STYLE_UNDERLINED = 4;
  public static final int SIZE_SMALL = 8, SIZE_MEDIUM = 0, SIZE_LARGE = 16;
  public static final int FACE_SYSTEM = 0, FACE_MONOSPACE = 32, FACE_PROPORTIONAL = 64;
  public static final int FONT_STATIC_TEXT = 0, FONT_INPUT_TEXT = 1;
  private static final Font[] all = new Font[24];
  final int number;  // of its letters: 0 small, 1 medium, 2 large, and 3 more: bold
  private final int face, style, size;
  private final int high, base;
  private Font(int f, int s, int z) {
    face = f; style = s; size = z;
    number = (z == SIZE_SMALL ? 0 : z == SIZE_LARGE ? 2 : 1) + ((s & STYLE_BOLD) != 0 ? 3 : 0);
    high = measure(number, 0);
    base = measure(number, 1);
  }
  @At(80) private static native int measure(int font, int what);  // 0 its height, 1 how far down its letters stand
  @At(81) private static native int width(int font, String s, int from, int n);
  public static Font getFont(int face, int style, int size) {
    if (face != 0 && face != 32 && face != 64 || style < 0 || style > 7 || size != 0 && size != 8 && size != 16) throw new IllegalArgumentException();
    int k = style * 3 + (size == SIZE_SMALL ? 0 : size == SIZE_LARGE ? 2 : 1);
    synchronized (all) {
      Font f = all[k];
      if (f == null || f.face != face) all[k] = f = new Font(face, style, size);
      return f;
    }
  }
  public static Font getFont(int what) { return getDefaultFont(); }
  public static Font getDefaultFont() { return getFont(0, 0, 0); }
  public int getStyle() { return style; }
  public int getSize() { return size; }
  public int getFace() { return face; }
  public boolean isPlain() { return style == 0; }
  public boolean isBold() { return (style & 1) != 0; }
  public boolean isItalic() { return (style & 2) != 0; }
  public boolean isUnderlined() { return (style & 4) != 0; }
  public int getHeight() { return high; }
  public int getBaselinePosition() { return base; }
  public int charWidth(char c) { return width(number, String.valueOf(c), 0, 1); }
  public int charsWidth(char[] c, int at, int n) { return width(number, new String(c, at, n), 0, n); }
  public int stringWidth(String s) { return width(number, s, 0, s.length()); }
  public int substringWidth(String s, int at, int n) {
    if (at < 0 || n < 0 || at + n > s.length()) throw new StringIndexOutOfBoundsException(at);
    return width(number, s, at, n);
  }
}

public class Image {
  final int[] dots;  // each: how opaque it is in bits 31..24, then red, green and blue
  final int wide, high;
  final boolean mutable;
  boolean solid;  // every dot is opaque
  Image(int[] d, int w, int h, boolean m, boolean s) { dots = d; wide = w; high = h; mutable = m; solid = s; }
  @At(82) private static native int[] read(byte[] b, int at, int n, int[] size);  // a PNG or JPEG picture; size: its width, its height, and whether it is solid
  public static Image createImage(int w, int h) {
    if (w <= 0 || h <= 0) throw new IllegalArgumentException();
    int[] d = new int[w * h];
    Graphics.whiten(d);
    return new Image(d, w, h, true, true);
  }
  public static Image createFilled(int w, int h, int argb) { // for com.nokia.mid.ui
    Image i = createImage(w, h);
    for (int k = 0; k < i.dots.length; k++) i.dots[k] = argb;
    i.solid = argb >>> 24 == 255;
    return i;
  }
  public static Image createImage(Image i) { return i.mutable ? createImage(i, 0, 0, i.wide, i.high, 0) : i; }
  public static Image createImage(Image i, int x, int y, int w, int h, int how) {
    if (x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > i.wide || y + h > i.high || how < 0 || how > 7) throw new IllegalArgumentException();
    boolean turned = how >= 4;
    int[] d = new int[w * h];
    Graphics g = new Graphics(d, turned ? h : w, turned ? w : h);
    g.region(i.dots, i.wide, x, y, w, h, how, 0, 0, true);
    return new Image(d, turned ? h : w, turned ? w : h, false, i.solid);
  }
  public static Image createImage(byte[] b, int at, int n) {
    if (at < 0 || n < 0 || at + n > b.length) throw new ArrayIndexOutOfBoundsException(at);
    int[] size = new int[3];
    int[] d = read(b, at, n, size);
    if (d == null) throw new IllegalArgumentException("no picture of a known kind");
    return new Image(d, size[0], size[1], false, size[2] == 1);
  }
  public static Image createImage(InputStream in) throws IOException {
    if (in == null) throw new NullPointerException();
    byte[] b = ugm.Bytes.all(in);
    try { return createImage(b, 0, b.length); } catch (IllegalArgumentException e) { throw new IOException(e.getMessage()); }
  }
  public static Image createImage(String name) throws IOException {
    if (name == null) throw new NullPointerException();
    byte[] b = ugm.Machine.file(ugm.Machine.straight(name.startsWith("/") ? name.substring(1) : name));
    if (b == null) throw new IOException("no file " + name);
    try { return createImage(b, 0, b.length); } catch (IllegalArgumentException e) { throw new IOException(e.getMessage()); }
  }
  public static Image createRGBImage(int[] rgb, int w, int h, boolean alpha) {
    if (w <= 0 || h <= 0) throw new IllegalArgumentException();
    if (rgb.length < w * h) throw new ArrayIndexOutOfBoundsException();
    int[] d = new int[w * h];
    System.arraycopy(rgb, 0, d, 0, d.length);
    if (!alpha) for (int i = 0; i < d.length; i++) d[i] |= 0xff000000;
    return new Image(d, w, h, false, !alpha);
  }
  public Graphics getGraphics() {
    if (!mutable) throw new IllegalStateException();
    return new Graphics(dots, wide, high);
  }
  public int getWidth() { return wide; }
  public int getHeight() { return high; }
  public boolean isMutable() { return mutable; }
  public void getRGB(int[] to, int at, int scan, int x, int y, int w, int h) {
    if (x < 0 || y < 0 || x + w > wide || y + h > high || Math.abs(scan) < w) throw new IllegalArgumentException();
    if (w <= 0) return;
    for (int j = 0; j < h; j++) System.arraycopy(dots, (y + j) * wide + x, to, at + j * scan, w);
  }
}

public class Graphics {
  public static final int HCENTER = 1, VCENTER = 2, LEFT = 4, RIGHT = 8, TOP = 16, BOTTOM = 32, BASELINE = 64;
  public static final int SOLID = 0, DOTTED = 1;
  // The machine draws, and knows these by their places.
  private int[] dots;
  private int wide, high;
  private int tx, ty;
  private int left, top, right, bottom;  // what may be drawn on, not moved by tx and ty
  private int colour;  // with 255 in bits 31..24, or less by Nokia's setARGBColor
  private int stroke;
  private int font;
  private Font written;
  Graphics(int[] d, int w, int h) {
    dots = d; wide = w; high = h;
    fresh();
  }
  void fresh() {
    tx = 0; ty = 0;
    left = 0; top = 0; right = wide; bottom = high;
    colour = 0xff000000;
    stroke = SOLID;
    setFont(null);
  }
  @At(83) static native void whiten(int[] d);
  @At(84) native void region(int[] from, int scan, int x, int y, int w, int h, int how, int to_x, int to_y, boolean copies);  // copies: as they are, however opaque
  @At(85) private native void fill(int x, int y, int w, int h);
  @At(86) private native void line(int x1, int y1, int x2, int y2);
  @At(87) private native void arc(int x, int y, int w, int h, int from, int by, boolean filled);
  @At(88) private native void round(int x, int y, int w, int h, int aw, int ah, boolean filled);
  @At(89) private native void triangle(int x1, int y1, int x2, int y2, int x3, int y3);
  @At(90) private native int letters(String s, int at, int n, int x, int y, int style);
  @At(91) private native void rgb(int[] from, int at, int scan, int x, int y, int w, int h, boolean alpha);
  @At(92) private native void copy(int x, int y, int w, int h, int to_x, int to_y);

  public void translate(int x, int y) { tx += x; ty += y; }
  public int getTranslateX() { return tx; }
  public int getTranslateY() { return ty; }
  public int getColor() { return colour & 0xffffff; }
  public int getRedComponent() { return colour >> 16 & 255; }
  public int getGreenComponent() { return colour >> 8 & 255; }
  public int getBlueComponent() { return colour & 255; }
  public int getGrayScale() { return (getRedComponent() * 76 + getGreenComponent() * 150 + getBlueComponent() * 29) >> 8; }
  public void setColor(int r, int g, int b) {
    if ((r | g | b) < 0 || r > 255 || g > 255 || b > 255) throw new IllegalArgumentException();
    colour = 0xff000000 | r << 16 | g << 8 | b;
  }
  public void setColor(int c) { colour = 0xff000000 | c; }
  public void setGrayScale(int v) { setColor(v, v, v); }
  public final void withAlpha(int c) { colour = c; } // for com.nokia.mid.ui
  public final void take(int[] to, int x, int y, int w, int h) { // likewise
    x += tx;
    y += ty;
    if (x < 0 || y < 0 || x + w > wide || y + h > high) throw new IllegalArgumentException();
    for (int j = 0; j < h; j++) System.arraycopy(dots, (y + j) * wide + x, to, j * w, w);
  }
  public int getDisplayColor(int c) { return c & 0xffffff; }
  public Font getFont() { return written; }
  public void setFont(Font f) { written = f == null ? Font.getDefaultFont() : f; font = written.number; }
  public void setStrokeStyle(int s) { if (s != SOLID && s != DOTTED) throw new IllegalArgumentException(); stroke = s; }
  public int getStrokeStyle() { return stroke; }
  public int getClipX() { return left - tx; }
  public int getClipY() { return top - ty; }
  public int getClipWidth() { return right - left; }
  public int getClipHeight() { return bottom - top; }
  public void setClip(int x, int y, int w, int h) { left = 0; top = 0; right = wide; bottom = high; clipRect(x, y, w, h); }
  public void clipRect(int x, int y, int w, int h) {
    x += tx;
    y += ty;
    int r = w <= 0 ? x : x + w < x ? 0x7fffffff : x + w;
    int b = h <= 0 ? y : y + h < y ? 0x7fffffff : y + h;
    if (x > left) left = Math.min(x, wide);
    if (y > top) top = Math.min(y, high);
    if (r < right) right = r;
    if (b < bottom) bottom = b;
    if (right < left) right = left;
    if (bottom < top) bottom = top;
  }
  public void drawLine(int x1, int y1, int x2, int y2) { line(x1, y1, x2, y2); }
  public void fillRect(int x, int y, int w, int h) { fill(x, y, w, h); }
  public void drawRect(int x, int y, int w, int h) {
    if (w < 0 || h < 0) return;
    line(x, y, x + w, y);
    if (h == 0) return;
    line(x, y + h, x + w, y + h);
    if (h > 1) { line(x, y + 1, x, y + h - 1); if (w > 0) line(x + w, y + 1, x + w, y + h - 1); }
  }
  public void drawRoundRect(int x, int y, int w, int h, int aw, int ah) { round(x, y, w, h, aw, ah, false); }
  public void fillRoundRect(int x, int y, int w, int h, int aw, int ah) { round(x, y, w, h, aw, ah, true); }
  public void drawArc(int x, int y, int w, int h, int from, int by) { arc(x, y, w, h, from, by, false); }
  public void fillArc(int x, int y, int w, int h, int from, int by) { arc(x, y, w, h, from, by, true); }
  public void fillTriangle(int x1, int y1, int x2, int y2, int x3, int y3) { triangle(x1, y1, x2, y2, x3, y3); }
  // Where something so large begins that is put at x or y by its anchor.
  private static int across(int x, int w, int anchor) { return (anchor & RIGHT) != 0 ? x - w : (anchor & HCENTER) != 0 ? x - w / 2 : x; }
  private static int down(int y, int h, int anchor) { return (anchor & BOTTOM) != 0 ? y - h : (anchor & VCENTER) != 0 ? y - h / 2 : y; }
  public void drawString(String s, int x, int y, int anchor) { text(s, 0, s.length(), x, y, anchor); }
  public void drawSubstring(String s, int at, int n, int x, int y, int anchor) {
    if (at < 0 || n < 0 || at + n > s.length()) throw new StringIndexOutOfBoundsException(at);
    text(s, at, n, x, y, anchor);
  }
  public void drawChar(char c, int x, int y, int anchor) { text(String.valueOf(c), 0, 1, x, y, anchor); }
  public void drawChars(char[] c, int at, int n, int x, int y, int anchor) { text(new String(c, at, n), 0, n, x, y, anchor); }
  private void text(String s, int at, int n, int x, int y, int anchor) {
    if ((anchor & VCENTER) != 0) throw new IllegalArgumentException();
    if ((anchor & (RIGHT | HCENTER)) != 0) x = across(x, written.substringWidth(s, at, n), anchor);
    y = (anchor & BASELINE) != 0 ? y - written.getBaselinePosition() : down(y, written.getHeight(), anchor);
    int end = letters(s, at, n, x, y, written.getStyle());
    if (written.isUnderlined()) fill(x, y + written.getBaselinePosition() + 1, end - x, 1);
  }
  public void drawImage(Image i, int x, int y, int anchor) {
    if ((anchor & BASELINE) != 0) throw new IllegalArgumentException();
    region(i.dots, i.wide, 0, 0, i.wide, i.high, 0, across(x, i.wide, anchor), down(y, i.high, anchor), i.solid);
  }
  public void drawRegion(Image i, int x, int y, int w, int h, int how, int to_x, int to_y, int anchor) {
    if (how < 0 || how > 7 || (anchor & BASELINE) != 0 || x < 0 || y < 0 || x + w > i.wide || y + h > i.high || i.dots == dots) throw new IllegalArgumentException();
    if (w <= 0 || h <= 0) return;
    region(i.dots, i.wide, x, y, w, h, how, across(to_x, how >= 4 ? h : w, anchor), down(to_y, how >= 4 ? w : h, anchor), i.solid);
  }
  public void drawRGB(int[] rgb, int at, int scan, int x, int y, int w, int h, boolean alpha) {
    if (w <= 0 || h <= 0) return;
    int last = at + (h - 1) * scan;
    if (Math.min(at, last) < 0 || Math.max(at, last) + w > rgb.length) throw new ArrayIndexOutOfBoundsException();
    rgb(rgb, at, scan, x, y, w, h, alpha);
  }
  public void copyArea(int x, int y, int w, int h, int to_x, int to_y, int anchor) {
    if (w <= 0 || h <= 0) return;
    int ax = x + tx;
    int ay = y + ty;
    if (ax < 0 || ay < 0 || ax + w > wide || ay + h > high) throw new IllegalArgumentException();
    copy(x, y, w, h, across(to_x, w, anchor), down(to_y, h, anchor));
  }
}

// ----- the display --------------------------------------------------------------------------------------------------

public class Display {
  public static final int LIST_ELEMENT = 1, CHOICE_GROUP_ELEMENT = 2, ALERT = 3;
  public static final int COLOR_BACKGROUND = 0, COLOR_FOREGROUND = 1, COLOR_HIGHLIGHTED_BACKGROUND = 2, COLOR_HIGHLIGHTED_FOREGROUND = 3, COLOR_BORDER = 4, COLOR_HIGHLIGHTED_BORDER = 5;
  static final int WIDE = ugm.Machine.setting(0), HIGH = ugm.Machine.setting(1);
  static final Font BAR_FONT = Font.getFont(0, Font.STYLE_BOLD, Font.SIZE_SMALL);
  static final int BAR = BAR_FONT.getHeight() + 2;
  private static final Display ONE = new Display();
  static final int[] dots = new int[WIDE * HIGH];
  private static final Vector calls = new Vector();
  private static Displayable current;
  private static Displayable after;  // what comes when an Alert is over
  private static boolean asked;  // the current one is to be painted
  private static int ax, ay, bx, by;  // where
  private static Command[] menu;  // those shown to choose from, or null
  private static int chosen;
  private static Thread worker;
  static Graphics graphics = new Graphics(dots, WIDE, HIGH);
  private static final Object PAINTS = new Object();
  private Display() {}
  public static Display getDisplay(MIDlet m) { if (m == null) throw new NullPointerException(); return ONE; }
  public static Display system() { return ONE; }
  public static void owner(MIDlet m) {}
  public Displayable getCurrent() { return current; }
  public boolean isColor() { return true; }
  public int numColors() { return 1 << 24; }
  public int numAlphaLevels() { return 256; }
  public int getColor(int what) {
    int[] all = { 0xffffff, 0x101820, 0x2060c0, 0xffffff, 0x90a0b0, 0x2060c0 };
    if (what < 0 || what > 5) throw new IllegalArgumentException();
    return all[what];
  }
  public int getBorderStyle(boolean b) { return Graphics.SOLID; }
  public int getBestImageWidth(int what) { return 16; }
  public int getBestImageHeight(int what) { return 16; }
  public boolean vibrate(int ms) { if (ms < 0) throw new IllegalArgumentException(); return false; }
  public boolean flashBacklight(int ms) { if (ms < 0) throw new IllegalArgumentException(); return false; }

  // What happens on the screen happens in this order, one after another: the ones that wait are Runnables, Displayables that come
  // next, and changes of size.
  public void setCurrent(Displayable d) {
    if (d == null) return;
    if (d instanceof Alert) { setCurrent((Alert) d, current instanceof Alert ? after : current); return; }
    change(d, null);
  }
  public void setCurrent(Alert a, Displayable next) {
    if (a == null) throw new NullPointerException();
    if (next instanceof Alert) throw new IllegalArgumentException();
    change(a, next);
  }
  public void setCurrentItem(Item i) { if (i.of == null) throw new IllegalStateException(); setCurrent(i.of); i.of.focus(i); }
  private static void change(Displayable d, Displayable next) { synchronized (calls) { calls.addElement(new Change(d, next)); calls.notifyAll(); } }
  public void callSerially(Runnable r) { if (r == null) throw new NullPointerException(); synchronized (calls) { calls.addElement(r); } }
  static void enter(Displayable d, Displayable next) {
    Displayable was = current;
    if (was == d && !(d instanceof Alert)) { repaint(d, 0, 0, WIDE, HIGH); return; }
    menu = null;
    if (was != null) was.hidden();
    synchronized (KEYS) { down = 0; pressed = 0; }
    synchronized (calls) { current = d; after = next; }
    graphics = new Graphics(dots, WIDE, HIGH);
    d.shown();
    repaint(d, 0, 0, WIDE, HIGH);
  }
  static void over(Alert a) { if (current == a && after != null) change(after, null); }
  static boolean isShown(Displayable d) { return current == d && menu == null; }

  // ----- painting -----
  static void repaint(Displayable d, int x, int y, int w, int h) {
    synchronized (calls) {
      if (current != d || w <= 0 || h <= 0) return;
      if (!asked) { ax = x; ay = y; bx = x + w; by = y + h; asked = true; return; }
      ax = Math.min(ax, x);
      ay = Math.min(ay, y);
      bx = Math.max(bx, x + w);
      by = Math.max(by, y + h);
    }
  }
  static void serviceRepaints(Displayable d) { if (current == d) paint(); }
  private static void paint() {
    synchronized (PAINTS) {
      Displayable d;
      int x0, y0, x1, y1;
      synchronized (calls) {
        if (!asked) return;
        asked = false;
        d = current;
        x0 = Math.max(ax, 0);
        y0 = Math.max(ay, 0);
        x1 = Math.min(bx, WIDE);
        y1 = Math.min(by, HIGH);
      }
      if (x0 >= x1 || y0 >= y1) return;
      if (menu != null) { showMenu(); return; }
      Graphics g = graphics;
      d.show(g, x0, y0, x1 - x0, y1 - y0);
      ugm.Machine.show(dots, WIDE, x0, y0, x1 - x0, y1 - y0);
    }
  }
  // For javax.microedition.lcdui.game: the size of the screen, a picture shown at once, and the keys that are held or were pressed
  // since this was last asked for.
  public static int size(int which) { return which == 0 ? WIDE : HIGH; }
  public static void flush(Displayable d, Image i, int x, int y, int w, int h) {
    if (current != d || menu != null || w <= 0 || h <= 0) return;
    synchronized (PAINTS) {
      int top = d.top();
      graphics.fresh();
      graphics.clipRect(0, top, WIDE, d.getHeight());
      graphics.clipRect(x, y + top, w, h);
      graphics.region(i.dots, i.wide, 0, 0, i.wide, d.getHeight(), 0, 0, top, true);
      ugm.Machine.show(dots, WIDE, x, y + top, w, h);
    }
  }
  static final Object KEYS = new Object();
  static int down, pressed;
  public static int keys(Displayable d) {
    if (current != d) return 0;
    synchronized (KEYS) { int v = down | pressed; pressed = 0; return v; }
  }
  // The names of the commands, along the bottom.
  static void showBar(Graphics g, String l, String r) {
    int y = HIGH - BAR;
    g.setColor(0x203040);
    g.fillRect(0, y, WIDE, BAR);
    g.setColor(0xffffff);
    g.setFont(BAR_FONT);
    if (l != null) g.drawString(l, 3, y + 1, Graphics.LEFT | Graphics.TOP);
    if (r != null) g.drawString(r, WIDE - 3, y + 1, Graphics.RIGHT | Graphics.TOP);
  }
  private static void showMenu() {
    Graphics g = graphics;
    g.fresh();
    Font f = Font.getDefaultFont();
    int line = f.getHeight() + 4;
    int rows = Math.min(menu.length, (HIGH - BAR - 8) / line);
    int first = Math.max(0, chosen - rows + 1);
    int y = HIGH - BAR - rows * line;
    int w = WIDE * 3 / 4;
    g.setColor(0xffffff);
    g.fillRect(0, y - 1, w, rows * line + 1);
    g.setColor(0x203040);
    g.drawRect(0, y - 1, w, rows * line);
    g.setFont(f);
    for (int i = 0; i < rows; i++) {
      boolean on = first + i == chosen;
      if (on) { g.setColor(0x2060c0); g.fillRect(1, y + i * line, w - 1, line); }
      g.setColor(on ? 0xffffff : 0x101820);
      g.drawString(menu[first + i].getLabel(), 5, y + i * line + 2, 0);
    }
    showBar(g, "Select", "Back");
    ugm.Machine.show(dots, WIDE, 0, 0, WIDE, HIGH);
  }

  // ----- what the person does -----
  public static void work() {
    worker = Thread.currentThread();
    for (;;) {
      Runnable r = null;
      synchronized (calls) { if (!calls.isEmpty()) { r = (Runnable) calls.elementAt(0); } }
      try {
        // A repaint that was asked for before a call is made before it.
        if (asked) paint();
        if (r != null) { calls.removeElement(r); r.run(); }
        int e = ugm.Machine.event(r != null || asked || !calls.isEmpty() ? 0 : 20);
        if (e != 0) happened(e);
        else if (current != null) current.idle();
      } catch (Throwable t) {
        System.err.print("Exception in thread \"events\" ");
        t.printStackTrace();
      }
    }
  }
  // An event: bits 31..28 what, 27..14 and 13..0 its numbers, or 27..0 its number.
  private static final int DOWN = 1, AGAIN = 2, UP = 3, TYPED = 4, PRESSED = 5, MOVED = 6, RELEASED = 7;
  private static int held;  // by the pen: 1 a command's name, 2 the page
  private static void happened(int e) {
    int what = e >>> 28;
    int code = e << 4 >> 4;
    int x = e >> 14 & 0x3fff;
    int y = e & 0x3fff;
    Displayable d = current;
    if (d == null) return;
    if (what >= PRESSED) {
      if (what == PRESSED) held = y >= HIGH - BAR && (menu != null || d.showsBar()) ? 1 : 2;
      if (held == 1) { if (what == PRESSED) soft(x < WIDE / 2 ? LEFT_SOFT : RIGHT_SOFT); return; }
      if (menu != null) {
        if (what != PRESSED) return;
        int line = Font.getDefaultFont().getHeight() + 4;
        int rows = Math.min(menu.length, (HIGH - BAR - 8) / line);
        int i = (y - (HIGH - BAR - rows * line)) / line;
        if (y >= HIGH - BAR - rows * line && i < rows && x < WIDE * 3 / 4) { chosen = Math.max(0, chosen - rows + 1) + i; pick(); } else leaveMenu();
        return;
      }
      y -= d.top();
      if (what == PRESSED) d.pressed(x, y); else if (what == MOVED) d.moved(x, y); else d.released(x, y);
      return;
    }
    if (menu != null) {
      if (what == UP || what == TYPED) return;
      if (code == -1) chosen = chosen == 0 ? menu.length - 1 : chosen - 1;
      else if (code == -2) chosen = chosen == menu.length - 1 ? 0 : chosen + 1;
      else if (code == -5 || code == LEFT_SOFT) { pick(); return; }
      else if (code == RIGHT_SOFT) { leaveMenu(); return; }
      repaint(d, 0, 0, WIDE, HIGH);
      return;
    }
    if (what == TYPED) { written = d.typed((char) code) && code >> 16 == 1; return; }
    if (what == DOWN && written) { written = false; return; }
    if ((code == LEFT_SOFT || code == RIGHT_SOFT) && d.hasCommands()) { if (what == DOWN) soft(code); return; }
    if (what == DOWN) d.down(code); else if (what == AGAIN) d.again(code); else d.up(code);
  }
  static final int LEFT_SOFT = -6, RIGHT_SOFT = -7;
  private static boolean written; // a key of the computer wrote a character, and the phone's key at its place is to do nothing
  private static void soft(int code) {
    if (menu != null) { if (code == LEFT_SOFT) pick(); else leaveMenu(); return; }
    Command[] all = current.left();
    if (code == RIGHT_SOFT) { Command c = current.right(); if (c != null) current.act(c); }
    else if (all.length == 1) current.act(all[0]);
    else if (all.length > 1) { menu = all; chosen = 0; repaint(current, 0, 0, WIDE, HIGH); }
  }
  private static void leaveMenu() { menu = null; repaint(current, 0, 0, WIDE, HIGH); }
  private static void pick() { Command c = menu[chosen]; leaveMenu(); current.act(c); }
}
final class Change implements Runnable {
  private final Displayable to, next;
  Change(Displayable d, Displayable n) { to = d; next = n; }
  public void run() { Display.enter(to, next); }
}

public class Command {
  public static final int SCREEN = 1, BACK = 2, CANCEL = 3, OK = 4, HELP = 5, STOP = 6, EXIT = 7, ITEM = 8;
  private final String label, longLabel;
  private final int type, priority;
  Item of;  // the item that it belongs to, or null
  public Command(String s, int t, int p) { this(s, null, t, p); }
  public Command(String s, String l, int t, int p) {
    if (s == null) throw new NullPointerException();
    if (t < SCREEN || t > ITEM) throw new IllegalArgumentException();
    label = s; longLabel = l; type = t; priority = p;
  }
  public String getLabel() { return label; }
  public String getLongLabel() { return longLabel; }
  public int getCommandType() { return type; }
  public int getPriority() { return priority; }
  boolean leaves() { return type == BACK || type == CANCEL || type == STOP || type == EXIT; }
}
public interface CommandListener { void commandAction(Command c, Displayable d); }
public interface ItemCommandListener { void commandAction(Command c, Item i); }
public interface ItemStateListener { void itemStateChanged(Item i); }

public abstract class Displayable {
  private String title;
  private Ticker ticker;
  final Vector commands = new Vector();
  CommandListener listener;
  Displayable() {}
  public String getTitle() { return title; }
  public void setTitle(String s) { title = s; again(); }
  public Ticker getTicker() { return ticker; }
  public void setTicker(Ticker t) { ticker = t; again(); }
  public boolean isShown() { return Display.isShown(this); }
  public int getWidth() { return Display.WIDE; }
  public int getHeight() { return Display.HIGH - top() - (showsBar() ? Display.BAR : 0); }
  public void addCommand(Command c) {
    if (c == null) throw new NullPointerException();
    if (commands.contains(c)) return;
    commands.addElement(c);
    again();
  }
  public void removeCommand(Command c) { if (commands.removeElement(c)) again(); }
  public void setCommandListener(CommandListener l) { listener = l; }
  protected void sizeChanged(int w, int h) {}
  void again() { Display.repaint(this, 0, 0, Display.WIDE, Display.HIGH); }
  boolean showsBar() { return true; }
  boolean hasCommands() { return showsBar() || !commands.isEmpty(); }
  int top() { return (title != null ? Display.BAR : 0) + (ticker != null ? Display.BAR : 0); }
  // Which command each key under the screen gives: the right one leaves, and the left one does the rest, by the names in a list when
  // there are several.
  Vector offered() { return commands; }
  Command right() {
    Command best = null;
    Vector v = offered();
    for (int i = 0; i < v.size(); i++) { Command c = (Command) v.elementAt(i); if (c.leaves() && (best == null || c.getPriority() < best.getPriority())) best = c; }
    return best;
  }
  Command[] left() {
    Vector v = offered();
    Command skip = right();
    Command[] all = new Command[v.size() - (skip == null ? 0 : 1)];
    int n = 0;
    for (int i = 0; i < v.size(); i++) {
      Command c = (Command) v.elementAt(i);
      if (c == skip) continue;
      int k = n++;
      while (k > 0 && all[k - 1].getPriority() > c.getPriority()) { all[k] = all[k - 1]; k--; }
      all[k] = c;
    }
    return all;
  }
  void act(Command c) {
    if (c.of != null && c.of.listener != null) c.of.listener.commandAction(c, c.of);
    else if (listener != null) listener.commandAction(c, this);
  }
  void shown() {}
  void hidden() {}
  void idle() {}
  void down(int code) {}
  void again(int code) {}
  void up(int code) {}
  boolean typed(char c) { return false; }
  void pressed(int x, int y) {}
  void moved(int x, int y) {}
  void released(int x, int y) {}
  void focus(Item i) {}
  abstract void show(Graphics g, int x, int y, int w, int h);
  void showFrame(Graphics g) { // the title and the names of the commands
    g.fresh();
    g.setFont(Display.BAR_FONT);
    int y = 0;
    if (title != null) {
      g.setColor(0x203040);
      g.fillRect(0, 0, Display.WIDE, Display.BAR);
      g.setColor(0xffffff);
      g.drawString(title, 3, 1, 0);
      y = Display.BAR;
    }
    if (ticker != null) {
      g.setColor(0xe0e8f0);
      g.fillRect(0, y, Display.WIDE, Display.BAR);
      g.setColor(0x101820);
      g.drawString(ticker.getString(), 3, y + 1, 0);
    }
    if (showsBar()) {
      Command[] l = left();
      Command r = right();
      Display.showBar(g, l.length == 0 ? null : l.length == 1 ? l[0].getLabel() : "Options", r == null ? null : r.getLabel());
    }
  }
}
public class Ticker {
  private String text;
  public Ticker(String s) { setString(s); }
  public String getString() { return text; }
  public void setString(String s) { if (s == null) throw new NullPointerException(); text = s; }
}

public abstract class Canvas extends Displayable {
  public static final int UP = 1, LEFT = 2, RIGHT = 5, DOWN = 6, FIRE = 8, GAME_A = 9, GAME_B = 10, GAME_C = 11, GAME_D = 12;
  public static final int KEY_NUM0 = 48, KEY_NUM1 = 49, KEY_NUM2 = 50, KEY_NUM3 = 51, KEY_NUM4 = 52, KEY_NUM5 = 53, KEY_NUM6 = 54, KEY_NUM7 = 55, KEY_NUM8 = 56, KEY_NUM9 = 57, KEY_STAR = 42, KEY_POUND = 35;
  private boolean full;
  private final boolean quiet;  // the keys of games are not told, only their states
  protected Canvas() { quiet = false; }
  protected Canvas(boolean b) { quiet = b; }  // for javax.microedition.lcdui.game
  public boolean isDoubleBuffered() { return true; }
  public boolean hasPointerEvents() { return ugm.Machine.setting(2) != 0; }
  public boolean hasPointerMotionEvents() { return hasPointerEvents(); }
  public boolean hasRepeatEvents() { return true; }
  public int getKeyCode(int action) {
    switch (action) {
      case UP: return -1;
      case DOWN: return -2;
      case LEFT: return -3;
      case RIGHT: return -4;
      case FIRE: return -5;
      case GAME_A: return KEY_NUM1;
      case GAME_B: return KEY_NUM3;
      case GAME_C: return KEY_NUM7;
      case GAME_D: return KEY_NUM9;
      default: throw new IllegalArgumentException();
    }
  }
  public int getGameAction(int code) {
    switch (code) {
      case -1: case KEY_NUM2: return UP;
      case -2: case KEY_NUM8: return DOWN;
      case -3: case KEY_NUM4: return LEFT;
      case -4: case KEY_NUM6: return RIGHT;
      case -5: case KEY_NUM5: return FIRE;
      case KEY_NUM1: return GAME_A;
      case KEY_NUM3: return GAME_B;
      case KEY_NUM7: return GAME_C;
      case KEY_NUM9: return GAME_D;
      case 0: throw new IllegalArgumentException();
      default: return 0;
    }
  }
  public String getKeyName(int code) {
    switch (code) {
      case -1: return "UP";
      case -2: return "DOWN";
      case -3: return "LEFT";
      case -4: return "RIGHT";
      case -5: return "SELECT";
      case -6: return "SOFT1";
      case -7: return "SOFT2";
      case -8: return "CLEAR";
      default: if (code <= 0) throw new IllegalArgumentException(); return String.valueOf((char) code);
    }
  }
  protected void keyPressed(int code) {}
  protected void keyRepeated(int code) {}
  protected void keyReleased(int code) {}
  protected void pointerPressed(int x, int y) {}
  protected void pointerDragged(int x, int y) {}
  protected void pointerReleased(int x, int y) {}
  protected void showNotify() {}
  protected void hideNotify() {}
  protected abstract void paint(Graphics g);
  public void setFullScreenMode(boolean b) {
    if (full == b) return;
    full = b;
    sizeChanged(getWidth(), getHeight());
    again();
  }
  public final void repaint() { Display.repaint(this, 0, 0, Display.WIDE, Display.HIGH); }
  public final void repaint(int x, int y, int w, int h) { Display.repaint(this, x, y + top(), w, h); }
  public final void serviceRepaints() { Display.serviceRepaints(this); }
  boolean showsBar() { return !full; }
  int top() { return full ? 0 : super.top(); }
  void shown() { showNotify(); }
  void hidden() { hideNotify(); }
  void down(int code) { key(code, 1); }
  void again(int code) { key(code, 2); }
  void up(int code) { key(code, 3); }
  void key(int code, int what) {
    int action = code == 0 ? 0 : getGameAction(code);
    if (action != 0 && what != 2) synchronized (Display.KEYS) {
      if (what == 1) { Display.down |= 1 << action; Display.pressed |= 1 << action; } else Display.down &= ~(1 << action);
    }
    if (quiet && action != 0) return;
    if (what == 1) keyPressed(code); else if (what == 2) keyRepeated(code); else keyReleased(code);
  }
  void pressed(int x, int y) { if (hasPointerEvents()) pointerPressed(x, y); }
  void moved(int x, int y) { if (hasPointerEvents()) pointerDragged(x, y); }
  void released(int x, int y) { if (hasPointerEvents()) pointerReleased(x, y); }
  void show(Graphics g, int x, int y, int w, int h) {
    int top = top();
    if (!full && (y < top || y + h > top + getHeight())) showFrame(g);
    g.fresh();
    g.clipRect(0, top, Display.WIDE, getHeight());
    g.translate(0, top);
    g.clipRect(x, y - top, w, h);
    paint(g);
  }
}

// ----- pages --------------------------------------------------------------------------------------------------------

public interface Choice {
  int EXCLUSIVE = 1, MULTIPLE = 2, IMPLICIT = 3, POPUP = 4, TEXT_WRAP_DEFAULT = 0, TEXT_WRAP_ON = 1, TEXT_WRAP_OFF = 2;
  int append(String s, Image i);
  void delete(int n);
  void deleteAll();
  int getFitPolicy();
  Font getFont(int n);
  Image getImage(int n);
  int getSelectedFlags(boolean[] b);
  int getSelectedIndex();
  String getString(int n);
  void insert(int n, String s, Image i);
  boolean isSelected(int n);
  void set(int n, String s, Image i);
  void setFitPolicy(int p);
  void setFont(int n, Font f);
  void setSelectedFlags(boolean[] b);
  void setSelectedIndex(int n, boolean b);
  int size();
}

public abstract class Screen extends Displayable {
  static final int INK = 0x101820, LIGHT = 0x2060c0;
  private int scrolled;
  private int from = -1, at;  // where the pen touched, and how far it was scrolled then
  Screen() {}
  abstract int tall();  // of the whole page
  abstract void page(Graphics g, int w);  // from its top at 0
  void look(int y, int h) { // scrolls so that this is seen
    int all = getHeight();
    if (y + h > scrolled + all) scrolled = y + h - all;
    if (y < scrolled) scrolled = y;
    again();
  }
  boolean scroll(int by) {
    int was = scrolled;
    scrolled = Math.max(0, Math.min(scrolled + by, tall() - getHeight()));
    if (scrolled != was) again();
    return scrolled != was;
  }
  int seen() { return scrolled; }
  void show(Graphics g, int x, int y, int w, int h) {
    showFrame(g);
    g.fresh();
    int top = top();
    int high = getHeight();
    int all = tall();
    if (scrolled > Math.max(0, all - high)) scrolled = Math.max(0, all - high);
    g.setColor(0xffffff);
    g.fillRect(0, top, Display.WIDE, high);
    if (all > high) {
      g.setColor(0xc0ccd8);
      g.fillRect(Display.WIDE - 3, top, 3, high);
      g.setColor(LIGHT);
      g.fillRect(Display.WIDE - 3, top + scrolled * high / all, 3, Math.max(4, high * high / all));
    }
    g.clipRect(0, top, Display.WIDE - 4, high);
    g.translate(0, top - scrolled);
    page(g, Display.WIDE - 4);
  }
  void touched(int x, int y) {}
  void pressed(int x, int y) { from = y; at = scrolled; }
  void moved(int x, int y) { if (from >= 0 && Math.abs(y - from) > 6) scroll(at + from - y - scrolled); }
  void released(int x, int y) { if (from >= 0 && Math.abs(y - from) <= 6) touched(x, y + scrolled); from = -1; }
}

// What a List and a ChoiceGroup share: names to choose from.
final class Options {
  final int type;
  final Vector names = new Vector(), images = new Vector(), fonts = new Vector();
  boolean[] on = new boolean[8];
  int fit;
  int at;  // the one that the keys are on
  Options(int t, String[] s, Image[] m) {
    type = t;
    if (s == null) throw new NullPointerException();
    if (m != null && m.length != s.length) throw new IllegalArgumentException();
    for (int i = 0; i < s.length; i++) insert(i, s[i], m == null ? null : m[i]);
  }
  int size() { return names.size(); }
  void check(int n) { if (n < 0 || n >= size()) throw new IndexOutOfBoundsException(); }
  void insert(int n, String s, Image i) {
    if (s == null) throw new NullPointerException();
    if (n < 0 || n > size()) throw new IndexOutOfBoundsException();
    names.insertElementAt(s, n);
    images.insertElementAt(i, n);
    fonts.insertElementAt(Font.getDefaultFont(), n);
    if (size() > on.length) { boolean[] b = new boolean[on.length * 2]; System.arraycopy(on, 0, b, 0, on.length); on = b; }
    System.arraycopy(on, n, on, n + 1, size() - n - 1);
    on[n] = false;
    if (n <= at && size() > 1 && at < size() - 1) at++;
    if (type != Choice.MULTIPLE && selected() < 0) on[0] = true;
  }
  void delete(int n) {
    check(n);
    names.removeElementAt(n);
    images.removeElementAt(n);
    fonts.removeElementAt(n);
    boolean was = on[n];
    System.arraycopy(on, n + 1, on, n, on.length - n - 1);
    if (was && type != Choice.MULTIPLE && size() > 0) on[Math.min(n, size() - 1)] = true;
    if (at > n || at >= size()) at = Math.max(0, at - 1);
  }
  void deleteAll() { while (size() > 0) delete(size() - 1); at = 0; }
  int selected() {
    if (type == Choice.MULTIPLE) return -1;
    if (type == Choice.IMPLICIT) return size() == 0 ? -1 : at;
    for (int i = 0; i < size(); i++) if (on[i]) return i;
    return -1;
  }
  boolean is(int n) { check(n); return type == Choice.IMPLICIT ? n == at : on[n]; }
  void select(int n, boolean b) {
    check(n);
    if (type == Choice.MULTIPLE) { on[n] = b; return; }
    if (!b) return;
    for (int i = 0; i < size(); i++) on[i] = i == n;
    if (type != Choice.POPUP) at = n;
  }
  int flags(boolean[] b) {
    if (b.length < size()) throw new IllegalArgumentException();
    int n = 0;
    for (int i = 0; i < b.length; i++) { b[i] = i < size() && is(i); if (b[i]) n++; }
    return n;
  }
  void setFlags(boolean[] b) {
    if (b.length < size()) throw new IllegalArgumentException();
    if (type == Choice.MULTIPLE) { for (int i = 0; i < size(); i++) on[i] = b[i]; return; }
    for (int i = 0; i < size(); i++) if (b[i]) { select(i, true); return; }
    if (size() > 0) select(0, true);
  }
  String name(int n) { check(n); return (String) names.elementAt(n); }
  Image image(int n) { check(n); return (Image) images.elementAt(n); }
  Font font(int n) { check(n); return (Font) fonts.elementAt(n); }
  int left() { return type == Choice.IMPLICIT ? 4 : 18; }
  int tall(int n, int w) { return Math.max(lines(n, w).size() * font(n).getHeight(), image(n) == null ? 0 : image(n).getHeight()) + 4; }
  Vector lines(int n, int w) { return Lines.of(name(n), font(n), w - left() - 4 - (image(n) == null ? 0 : image(n).getWidth() + 4)); }
  int tall(int w) { int h = 0; for (int i = 0; i < size(); i++) h += tall(i, w); return h; }
  int above(int n, int w) { int h = 0; for (int i = 0; i < n; i++) h += tall(i, w); return h; }
  int under(int y, int w) { for (int i = 0; i < size(); i++) { y -= tall(i, w); if (y < 0) return i; } return -1; }
  void show(Graphics g, int y, int w, boolean active) {
    for (int i = 0; i < size(); i++) {
      int h = tall(i, w);
      boolean lit = active && i == at;
      if (lit) { g.setColor(Screen.LIGHT); g.fillRect(0, y, w, h); }
      g.setColor(lit ? 0xffffff : Screen.INK);
      if (type == Choice.MULTIPLE) { g.drawRect(4, y + h / 2 - 5, 9, 9); if (on[i]) { g.drawLine(6, y + h / 2, 8, y + h / 2 + 2); g.drawLine(8, y + h / 2 + 2, 12, y + h / 2 - 4); } }
      else if (type != Choice.IMPLICIT) { g.drawArc(4, y + h / 2 - 5, 9, 9, 0, 360); if (on[i]) g.fillArc(6, y + h / 2 - 3, 6, 6, 0, 360); }
      int x = left();
      Image m = image(i);
      if (m != null) { g.drawImage(m, x, y + h / 2, Graphics.LEFT | Graphics.VCENTER); x += m.getWidth() + 4; }
      Vector v = lines(i, w);
      g.setFont(font(i));
      for (int k = 0; k < v.size(); k++) g.drawString((String) v.elementAt(k), x, y + 2 + k * font(i).getHeight(), 0);
      y += h;
    }
  }
}

// A text, broken into lines no wider than w where it has spaces.
final class Lines {
  static Vector of(String s, Font f, int w) {
    Vector v = new Vector();
    if (s == null) return v;
    int from = 0;
    while (from <= s.length()) {
      int to = s.indexOf('\n', from);
      if (to < 0) to = s.length();
      int a = from;
      while (true) {
        int n = 0;
        int space = -1;
        while (a + n < to && f.substringWidth(s, a, n + 1) <= w) { if (s.charAt(a + n) == ' ') space = n; n++; }
        if (a + n >= to) { v.addElement(s.substring(a, to)); break; }
        if (n == 0) n = 1;
        if (space > 0 && s.charAt(a + n) != ' ') n = space;
        v.addElement(s.substring(a, a + n));
        a += n;
        while (a < to && s.charAt(a) == ' ') a++;
      }
      from = to + 1;
    }
    return v;
  }
}

public class List extends Screen implements Choice {
  public static final Command SELECT_COMMAND = new Command("Select", Command.SCREEN, 0);
  private final Options o;
  private Command select = SELECT_COMMAND;
  public List(String s, int t) { this(s, t, new String[0], null); }
  public List(String s, int t, String[] names, Image[] images) {
    if (t < EXCLUSIVE || t > IMPLICIT) throw new IllegalArgumentException();
    setTitle(s);
    o = new Options(t, names, images);
  }
  private void changed() { again(); }
  public int size() { return o.size(); }
  public String getString(int n) { return o.name(n); }
  public Image getImage(int n) { return o.image(n); }
  public int append(String s, Image i) { o.insert(o.size(), s, i); changed(); return o.size() - 1; }
  public void insert(int n, String s, Image i) { o.insert(n, s, i); changed(); }
  public void delete(int n) { o.delete(n); changed(); }
  public void deleteAll() { o.deleteAll(); changed(); }
  public void set(int n, String s, Image i) { o.check(n); if (s == null) throw new NullPointerException(); o.names.setElementAt(s, n); o.images.setElementAt(i, n); changed(); }
  public boolean isSelected(int n) { return o.is(n); }
  public int getSelectedIndex() { return o.selected(); }
  public int getSelectedFlags(boolean[] b) { return o.flags(b); }
  public void setSelectedIndex(int n, boolean b) { o.select(n, b); if (b) look(o.above(n, Display.WIDE - 4), o.tall(n, Display.WIDE - 4)); changed(); }
  public void setSelectedFlags(boolean[] b) { o.setFlags(b); changed(); }
  public void setFitPolicy(int p) { if (p < 0 || p > 2) throw new IllegalArgumentException(); o.fit = p; }
  public int getFitPolicy() { return o.fit; }
  public void setFont(int n, Font f) { o.check(n); o.fonts.setElementAt(f == null ? Font.getDefaultFont() : f, n); changed(); }
  public Font getFont(int n) { return o.font(n); }
  public void setSelectCommand(Command c) { select = c; if (c != null && c != SELECT_COMMAND) addCommand(c); again(); }
  public void removeCommand(Command c) { if (c == select) select = null; super.removeCommand(c); }
  Vector offered() {
    if (o.type != IMPLICIT || select == null || commands.contains(select) || size() == 0) return commands;
    Vector v = new Vector();
    v.addElement(select);
    for (int i = 0; i < commands.size(); i++) v.addElement(commands.elementAt(i));
    return v;
  }
  int tall() { return o.tall(Display.WIDE - 4); }
  void page(Graphics g, int w) { o.show(g, 0, w, true); }
  private void go(int n) { o.at = n; look(o.above(n, Display.WIDE - 4), o.tall(n, Display.WIDE - 4)); }
  void down(int code) {
    if (size() == 0) return;
    if (code == -1 || code == Canvas.KEY_NUM2) go(o.at == 0 ? size() - 1 : o.at - 1);
    else if (code == -2 || code == Canvas.KEY_NUM8) go(o.at == size() - 1 ? 0 : o.at + 1);
    else if (code == -5 || code == Canvas.KEY_NUM5) choose();
  }
  void again(int code) { if (code != -5 && code != Canvas.KEY_NUM5) down(code); }
  private void choose() {
    if (o.type == IMPLICIT) { if (select != null) act(select); } else { o.select(o.at, o.type != MULTIPLE || !o.on[o.at]); again(); }
  }
  void touched(int x, int y) { int n = o.under(y, Display.WIDE - 4); if (n >= 0) { go(n); choose(); } }
}

public class Alert extends Screen {
  public static final int FOREVER = -2;
  public static final Command DISMISS_COMMAND = new Command("OK", Command.OK, 0);
  private String text;
  private Image image;
  private AlertType type;
  private Gauge gauge;
  private int ms = 3000;
  private long until;
  public Alert(String s) { this(s, null, null, null); }
  public Alert(String s, String t, Image i, AlertType a) { setTitle(s); text = t; image = i; type = a; }
  public int getDefaultTimeout() { return 3000; }
  public int getTimeout() { return lasts() ? FOREVER : ms; }
  public void setTimeout(int t) { if (t != FOREVER && t <= 0) throw new IllegalArgumentException(); ms = t; }
  public AlertType getType() { return type; }
  public void setType(AlertType t) { type = t; }
  public String getString() { return text; }
  public void setString(String s) { text = s; again(); }
  public Image getImage() { return image; }
  public void setImage(Image i) { image = i; again(); }
  public Gauge getIndicator() { return gauge; }
  public void setIndicator(Gauge g) { gauge = g; again(); }
  private boolean lasts() { return ms == FOREVER || commands.size() > 1 || tall() > getHeight(); }
  Vector offered() {
    if (!commands.isEmpty()) return commands;
    Vector v = new Vector();
    v.addElement(DISMISS_COMMAND);
    return v;
  }
  public void addCommand(Command c) { if (c != DISMISS_COMMAND) super.addCommand(c); }
  void act(Command c) { if (listener != null) listener.commandAction(c, this); else Display.over(this); }
  public void setCommandListener(CommandListener l) { listener = l; }
  void shown() { until = System.currentTimeMillis() + ms; }
  void idle() { if (until != 0 && !lasts() && System.currentTimeMillis() >= until) { until = 0; act((Command) offered().elementAt(0)); } }
  private int above() { return image == null ? 4 : image.getHeight() + 8; }
  int tall() { return above() + Lines.of(text, Font.getDefaultFont(), Display.WIDE - 12).size() * Font.getDefaultFont().getHeight() + 4 + (gauge == null ? 0 : gauge.tall(Display.WIDE - 4)); }
  void page(Graphics g, int w) {
    if (image != null) g.drawImage(image, w / 2, 4, Graphics.TOP | Graphics.HCENTER);
    g.setColor(INK);
    Vector v = Lines.of(text, Font.getDefaultFont(), Display.WIDE - 12);
    int y = above();
    for (int i = 0; i < v.size(); i++) { g.drawString((String) v.elementAt(i), 4, y, 0); y += Font.getDefaultFont().getHeight(); }
    if (gauge != null) gauge.show(g, y, w, false);
  }
  void down(int code) {
    if (code == -1) scroll(-20); else if (code == -2) scroll(20); else if (code == -5) act((Command) offered().elementAt(0));
  }
  void again(int code) { if (code != -5) down(code); }
}
public class AlertType {
  public static final AlertType INFO = new AlertType(880), WARNING = new AlertType(660), ERROR = new AlertType(330), ALARM = new AlertType(990), CONFIRMATION = new AlertType(1320);
  private final int hz;
  protected AlertType() { this(880); }
  private AlertType(int f) { hz = f; }
  public boolean playSound(Display d) { if (d == null) throw new NullPointerException(); ugm.Sounds.beep(hz, 150, 80); return true; }
}

public class TextBox extends Screen {
  private final TextField field;
  public TextBox(String title, String text, int most, int kind) { setTitle(title); field = new TextField(null, text, most, kind); field.of = this; }
  public String getString() { return field.getString(); }
  public void setString(String s) { field.setString(s); }
  public int getChars(char[] c) { return field.getChars(c); }
  public void setChars(char[] c, int at, int n) { field.setChars(c, at, n); }
  public void insert(String s, int at) { field.insert(s, at); }
  public void insert(char[] c, int from, int n, int at) { field.insert(c, from, n, at); }
  public void delete(int at, int n) { field.delete(at, n); }
  public int getMaxSize() { return field.getMaxSize(); }
  public int setMaxSize(int n) { return field.setMaxSize(n); }
  public int size() { return field.size(); }
  public int getCaretPosition() { return field.getCaretPosition(); }
  public void setConstraints(int c) { field.setConstraints(c); }
  public int getConstraints() { return field.getConstraints(); }
  public void setInitialInputMode(String s) {}
  int tall() { return Math.max(getHeight(), field.tall(Display.WIDE - 4)); }
  void page(Graphics g, int w) { field.show(g, 0, w, true); }
  void down(int code) { field.key(code); }
  void again(int code) { field.key(code); }
  boolean typed(char c) { return field.typed(c); }
  void idle() { field.settle(); }
}

public class Form extends Screen {
  private final Vector items = new Vector();
  private ItemStateListener states;
  private Item on;  // the one that the keys are on
  public Form(String s) { this(s, null); }
  public Form(String s, Item[] all) { setTitle(s); if (all != null) for (int i = 0; i < all.length; i++) append(all[i]); }
  public int append(Item i) { insert(items.size(), i); return items.size() - 1; }
  public int append(String s) { if (s == null) throw new NullPointerException(); return append(new StringItem(null, s)); }
  public int append(Image i) { return append(new ImageItem(null, i, 0, null)); }
  public void insert(int n, Item i) {
    if (i.of != null) throw new IllegalStateException();
    if (n < 0 || n > items.size()) throw new IndexOutOfBoundsException();
    items.insertElementAt(i, n);
    i.of = this;
    if (on == null && i.takes()) on = i;
    again();
  }
  public void delete(int n) {
    Item i = get(n);
    items.removeElementAt(n);
    i.of = null;
    if (on == i) { on = null; for (int k = 0; k < items.size() && on == null; k++) if (get(k).takes()) on = get(k); }
    again();
  }
  public void deleteAll() { while (items.size() > 0) delete(items.size() - 1); }
  public void set(int n, Item i) { if (i.of != null) throw new IllegalStateException(); delete(n); insert(n, i); }
  public Item get(int n) { if (n < 0 || n >= items.size()) throw new IndexOutOfBoundsException(); return (Item) items.elementAt(n); }
  public int size() { return items.size(); }
  public void setItemStateListener(ItemStateListener l) { states = l; }
  void changed(Item i) { if (states != null) states.itemStateChanged(i); }
  private int above(Item i) { int y = 0; for (int k = 0; k < items.size() && get(k) != i; k++) y += get(k).tall(Display.WIDE - 4); return y; }
  int tall() { return above(null); }
  void page(Graphics g, int w) {
    int y = 0;
    for (int i = 0; i < items.size(); i++) {
      int h = get(i).tall(w);
      if (y + h > seen() && y < seen() + getHeight()) get(i).show(g, y, w, get(i) == on);
      y += h;
    }
  }
  void focus(Item i) { if (on != null && on != i) on.leave(); on = i; look(above(i), i.tall(Display.WIDE - 4)); }
  Vector offered() {
    if (on == null || on.commands.isEmpty()) return commands;
    Vector v = new Vector();
    for (int i = 0; i < on.commands.size(); i++) v.addElement(on.commands.elementAt(i));
    for (int i = 0; i < commands.size(); i++) v.addElement(commands.elementAt(i));
    return v;
  }
  void down(int code) {
    if (on != null && on.key(code)) { look(above(on) + on.lit(), on.litTall(Display.WIDE - 4)); return; }
    if (code != -1 && code != -2) return;
    int k = on == null ? (code == -2 ? -1 : items.size()) : items.indexOf(on);
    int step = code == -1 ? -1 : 1;
    // The next one that takes keys, unless what lies between has still to be seen.
    for (int i = k + step; i >= 0 && i < items.size(); i += step) if (get(i).takes()) {
      int y = above(get(i));
      if (step > 0 ? y > seen() + getHeight() + 20 : y + get(i).tall(Display.WIDE - 4) < seen() - 20) break;
      get(i).entered(step);
      focus(get(i));
      return;
    }
    scroll(step * 20);
  }
  void again(int code) { if (code != -5) down(code); }
  boolean typed(char c) { return on != null && on.typed(c); }
  void idle() { if (on != null) on.settle(); }
  void touched(int x, int y) {
    int top = 0;
    for (int i = 0; i < items.size(); i++) {
      int h = get(i).tall(Display.WIDE - 4);
      if (y >= top && y < top + h) { if (get(i).takes()) { if (on != get(i)) focus(get(i)); get(i).touched(x, y - top); again(); } return; }
      top += h;
    }
  }
}

public abstract class Item {
  public static final int LAYOUT_DEFAULT = 0, LAYOUT_LEFT = 1, LAYOUT_RIGHT = 2, LAYOUT_CENTER = 3, LAYOUT_TOP = 16, LAYOUT_BOTTOM = 32, LAYOUT_VCENTER = 48, LAYOUT_NEWLINE_BEFORE = 256, LAYOUT_NEWLINE_AFTER = 512,
    LAYOUT_SHRINK = 1024, LAYOUT_EXPAND = 2048, LAYOUT_VSHRINK = 4096, LAYOUT_VEXPAND = 8192, LAYOUT_2 = 16384;
  public static final int PLAIN = 0, HYPERLINK = 1, BUTTON = 2;
  private String label;
  private int layout;
  Displayable of;
  final Vector commands = new Vector();
  Command first;  // its default command
  ItemCommandListener listener;
  Item(String s) { label = s; }
  public String getLabel() { return label; }
  public void setLabel(String s) { label = s; changed(); }
  public int getLayout() { return layout; }
  public void setLayout(int l) { layout = l; changed(); }
  public void addCommand(Command c) {
    if (c == null) throw new NullPointerException();
    if (commands.contains(c)) return;
    Command own = new Command(c.getLabel(), c.getLongLabel(), c.getCommandType(), c.getPriority());
    c.of = this;
    commands.addElement(c);
    changed();
  }
  public void removeCommand(Command c) { if (commands.removeElement(c)) { c.of = null; if (first == c) first = null; changed(); } }
  public void setItemCommandListener(ItemCommandListener l) { listener = l; }
  public void setDefaultCommand(Command c) { first = c; if (c != null) addCommand(c); }
  public int getPreferredWidth() { return Display.WIDE - 4; }
  public int getPreferredHeight() { return tall(Display.WIDE - 4); }
  public int getMinimumWidth() { return 16; }
  public int getMinimumHeight() { return 8; }
  public void setPreferredSize(int w, int h) { if (w < -1 || h < -1) throw new IllegalArgumentException(); }
  public void notifyStateChanged() { if (!(of instanceof Form)) throw new IllegalStateException(); ((Form) of).changed(this); }
  void changed() { if (of != null) of.again(); }
  void altered() { if (of instanceof Form) ((Form) of).changed(this); changed(); }
  static final Font BOLD = Font.getFont(0, Font.STYLE_BOLD, Font.SIZE_MEDIUM);
  int labelTall(int w) { return label == null || label.length() == 0 ? 0 : Lines.of(label, BOLD, w - 8).size() * BOLD.getHeight(); }
  int showLabel(Graphics g, int y, int w) {
    if (label == null || label.length() == 0) return y;
    g.setColor(Screen.INK);
    g.setFont(BOLD);
    Vector v = Lines.of(label, BOLD, w - 8);
    for (int i = 0; i < v.size(); i++) g.drawString((String) v.elementAt(i), 4, y + i * BOLD.getHeight(), 0);
    return y + v.size() * BOLD.getHeight();
  }
  int place(int size, int w) { int a = layout & 3; return a == LAYOUT_RIGHT ? w - 4 - size : a == LAYOUT_CENTER ? (w - size) / 2 : 4; }
  boolean takes() { return !commands.isEmpty(); }
  boolean key(int code) { if (code == -5 && first != null) { of.act(first); return true; } return false; }
  boolean typed(char c) { return false; }
  void settle() {}
  void leave() {}
  void entered(int from) {}
  void touched(int x, int y) { key(-5); }
  int lit() { return 0; }  // the part of it that the keys are on
  int litTall(int w) { return tall(w); }
  abstract int tall(int w);
  abstract void show(Graphics g, int y, int w, boolean active);
}
public class StringItem extends Item {
  private String text;
  private Font font;
  private final int look;
  public StringItem(String l, String s) { this(l, s, PLAIN); }
  public StringItem(String l, String s, int how) { super(l); if (how < 0 || how > 2) throw new IllegalArgumentException(); text = s; look = how; }
  public String getText() { return text; }
  public void setText(String s) { text = s; changed(); }
  public int getAppearanceMode() { return look; }
  public Font getFont() { return font == null ? Font.getDefaultFont() : font; }
  public void setFont(Font f) { font = f; changed(); }
  int tall(int w) { return labelTall(w) + Lines.of(text, getFont(), w - 8).size() * getFont().getHeight() + 2; }
  void show(Graphics g, int y, int w, boolean active) {
    int end = y + tall(w);
    y = showLabel(g, y, w);
    if (active) { g.setColor(Screen.LIGHT); g.fillRect(0, y, w, end - y); }
    g.setColor(active ? 0xffffff : takes() || look != PLAIN ? Screen.LIGHT : Screen.INK);
    g.setFont(getFont());
    Vector v = Lines.of(text, getFont(), w - 8);
    for (int i = 0; i < v.size(); i++) { String s = (String) v.elementAt(i); g.drawString(s, place(getFont().stringWidth(s), w), y + i * getFont().getHeight() + 1, 0); }
  }
}
public class ImageItem extends Item {
  public static final int LAYOUT_DEFAULT = 0, LAYOUT_LEFT = 1, LAYOUT_RIGHT = 2, LAYOUT_CENTER = 3, LAYOUT_NEWLINE_BEFORE = 256, LAYOUT_NEWLINE_AFTER = 512;
  private Image image;
  private String alt;
  private final int look;
  public ImageItem(String l, Image i, int layout, String s) { this(l, i, layout, s, PLAIN); }
  public ImageItem(String l, Image i, int layout, String s, int how) { super(l); setLayout(layout); image = i; alt = s; look = how; }
  public Image getImage() { return image; }
  public void setImage(Image i) { image = i; changed(); }
  public String getAltText() { return alt; }
  public void setAltText(String s) { alt = s; }
  public int getAppearanceMode() { return look; }
  int tall(int w) { return labelTall(w) + (image == null ? 0 : image.getHeight() + 4); }
  void show(Graphics g, int y, int w, boolean active) {
    y = showLabel(g, y, w);
    if (image == null) return;
    int x = place(image.getWidth(), w);
    g.drawImage(image, x, y + 2, 0);
    if (active) { g.setColor(Screen.LIGHT); g.drawRect(x - 1, y + 1, image.getWidth() + 1, image.getHeight() + 1); }
  }
}
public class Spacer extends Item {
  private int high;
  public Spacer(int w, int h) { super(null); setMinimumSize(w, h); }
  public void setMinimumSize(int w, int h) { if (w < 0 || h < 0) throw new IllegalArgumentException(); high = h; changed(); }
  public void addCommand(Command c) { throw new IllegalStateException(); }
  int tall(int w) { return high; }
  void show(Graphics g, int y, int w, boolean active) {}
}
public class Gauge extends Item {
  public static final int INDEFINITE = -1, CONTINUOUS_IDLE = 0, INCREMENTAL_IDLE = 1, CONTINUOUS_RUNNING = 2, INCREMENTAL_UPDATING = 3;
  private final boolean set;
  private int most, value;
  public Gauge(String l, boolean interactive, int m, int v) { super(l); set = interactive; setMaxValue(m); setValue(v); }
  public boolean isInteractive() { return set; }
  public int getMaxValue() { return most; }
  public void setMaxValue(int m) { if (m <= 0 && (set || m != INDEFINITE)) throw new IllegalArgumentException(); most = m; if (m > 0 && value > m) value = m; changed(); }
  public int getValue() { return value; }
  public void setValue(int v) { value = most == INDEFINITE ? v : Math.max(0, Math.min(v, most)); changed(); }
  boolean takes() { return set || super.takes(); }
  int tall(int w) { return labelTall(w) + 16; }
  void show(Graphics g, int y, int w, boolean active) {
    y = showLabel(g, y, w);
    g.setColor(active ? Screen.LIGHT : Screen.INK);
    g.drawRect(4, y + 3, w - 9, 9);
    g.setColor(Screen.LIGHT);
    g.fillRect(6, y + 5, most <= 0 ? (w - 12) / 2 : (w - 12) * value / most, 6);
  }
  private boolean by(int n) { int was = value; setValue(value + n * Math.max(1, most / 20)); if (value != was) altered(); return true; }
  boolean key(int code) { return set && (code == -3 || code == -4) ? by(code == -3 ? -1 : 1) : super.key(code); }
  void touched(int x, int y) { if (!set) { super.touched(x, y); return; } int was = value; setValue((x - 6) * (most + 1) / (Display.WIDE - 16)); if (value != was) altered(); }
}
public class ChoiceGroup extends Item implements Choice {
  private final Options o;
  private boolean open;  // of a POPUP: its choices are shown
  public ChoiceGroup(String l, int t) { this(l, t, new String[0], null); }
  public ChoiceGroup(String l, int t, String[] names, Image[] images) {
    super(l);
    if (t != EXCLUSIVE && t != MULTIPLE && t != POPUP) throw new IllegalArgumentException();
    o = new Options(t, names, images);
  }
  public int size() { return o.size(); }
  public String getString(int n) { return o.name(n); }
  public Image getImage(int n) { return o.image(n); }
  public int append(String s, Image i) { o.insert(o.size(), s, i); changed(); return o.size() - 1; }
  public void insert(int n, String s, Image i) { o.insert(n, s, i); changed(); }
  public void delete(int n) { o.delete(n); changed(); }
  public void deleteAll() { o.deleteAll(); changed(); }
  public void set(int n, String s, Image i) { o.check(n); if (s == null) throw new NullPointerException(); o.names.setElementAt(s, n); o.images.setElementAt(i, n); changed(); }
  public boolean isSelected(int n) { return o.is(n); }
  public int getSelectedIndex() { return o.selected(); }
  public int getSelectedFlags(boolean[] b) { return o.flags(b); }
  public void setSelectedIndex(int n, boolean b) { o.select(n, b); changed(); }
  public void setSelectedFlags(boolean[] b) { o.setFlags(b); changed(); }
  public void setFitPolicy(int p) { if (p < 0 || p > 2) throw new IllegalArgumentException(); o.fit = p; }
  public int getFitPolicy() { return o.fit; }
  public void setFont(int n, Font f) { o.check(n); o.fonts.setElementAt(f == null ? Font.getDefaultFont() : f, n); changed(); }
  public Font getFont(int n) { return o.font(n); }
  boolean takes() { return size() > 0 || super.takes(); }
  private boolean closed() { return o.type == POPUP && !open; }
  int tall(int w) { return labelTall(w) + (closed() ? Font.getDefaultFont().getHeight() + 6 : o.tall(w)) + 2; }
  int lit() { return closed() ? 0 : labelTall(Display.WIDE - 4) + o.above(o.at, Display.WIDE - 4); }
  int litTall(int w) { return closed() || size() == 0 ? tall(w) : o.tall(o.at, w); }
  void show(Graphics g, int y, int w, boolean active) {
    y = showLabel(g, y, w);
    if (!closed()) { o.show(g, y, w, active); return; }
    int h = Font.getDefaultFont().getHeight() + 4;
    if (active) { g.setColor(Screen.LIGHT); g.fillRect(4, y, w - 8, h); }
    g.setColor(active ? 0xffffff : Screen.INK);
    g.drawRect(4, y, w - 9, h);
    g.setFont(Font.getDefaultFont());
    if (o.selected() >= 0) g.drawString(o.name(o.selected()), 8, y + 2, 0);
    g.fillTriangle(w - 18, y + h / 2 - 2, w - 10, y + h / 2 - 2, w - 14, y + h / 2 + 3);
  }
  void leave() { open = false; }
  void entered(int from) { if (o.type != POPUP) o.at = from > 0 ? 0 : size() - 1; }
  private void pick() {
    if (closed()) { open = true; o.at = Math.max(0, o.selected()); changed(); return; }
    boolean now = o.type != MULTIPLE || !o.on[o.at];
    boolean same = o.on[o.at] == now;
    o.select(o.at, now);
    open = false;
    if (same) changed(); else altered();
  }
  boolean key(int code) {
    if (code == -5 && size() > 0) { pick(); return true; }
    if (closed()) return super.key(code);
    if (code == -1 && o.at > 0) { o.at--; changed(); return true; }
    if (code == -2 && o.at < size() - 1) { o.at++; changed(); return true; }
    return o.type == POPUP && (code == -1 || code == -2) || super.key(code);
  }
  void touched(int x, int y) {
    if (!closed()) { int n = o.under(y - labelTall(Display.WIDE - 4), Display.WIDE - 4); if (n < 0) return; o.at = n; }
    pick();
  }
}
public class DateField extends Item {
  public static final int DATE = 1, TIME = 2, DATE_TIME = 3;
  private int mode;
  private Date date;
  private int part;
  public DateField(String l, int m) { this(l, m, null); }
  public DateField(String l, int m, TimeZone z) { super(l); setInputMode(m); }
  public int getInputMode() { return mode; }
  public void setInputMode(int m) { if (m < DATE || m > DATE_TIME) throw new IllegalArgumentException(); mode = m; part = 0; changed(); }
  public Date getDate() { return date; }
  public void setDate(Date d) { date = d == null ? null : new Date(d.getTime()); changed(); }
  boolean takes() { return true; }
  private static final int[] FIELDS = { Calendar.YEAR, Calendar.MONTH, Calendar.DAY_OF_MONTH, Calendar.HOUR_OF_DAY, Calendar.MINUTE };
  private int least() { return mode == TIME ? 3 : 0; }
  private int count() { return mode == TIME ? 2 : mode == DATE ? 3 : 5; }
  int tall(int w) { return labelTall(w) + Font.getDefaultFont().getHeight() + 6; }
  void show(Graphics g, int y, int w, boolean active) {
    y = showLabel(g, y, w) + 1;
    Font f = Font.getDefaultFont();
    g.setFont(f);
    int x = 6;
    Calendar c = Calendar.getInstance();
    if (date != null) c.setTime(date);
    for (int i = 0; i < count(); i++) {
      int k = least() + i;
      int v = c.get(FIELDS[k]) + (k == 1 ? 1 : 0);
      String s = date == null ? "--" : v < 10 ? "0" + v : "" + v;
      if (i > 0) { g.setColor(Screen.INK); String t = k == 3 ? "  " : k == 4 ? ":" : "-"; g.drawString(t, x, y + 2, 0); x += f.stringWidth(t); }
      if (active && i == part) { g.setColor(Screen.LIGHT); g.fillRect(x - 1, y, f.stringWidth(s) + 2, f.getHeight() + 4); }
      g.setColor(active && i == part ? 0xffffff : Screen.INK);
      g.drawString(s, x, y + 2, 0);
      x += f.stringWidth(s);
    }
  }
  private boolean step(int by) {
    if (date == null) { date = new Date(mode == TIME ? 0 : System.currentTimeMillis()); altered(); return true; }
    Calendar c = Calendar.getInstance();
    c.setTime(date);
    c.set(FIELDS[least() + part], c.get(FIELDS[least() + part]) + by);
    date = c.getTime();
    altered();
    return true;
  }
  boolean key(int code) {
    if (code == -3 && part > 0) { part--; changed(); return true; }
    if (code == -4 && part < count() - 1) { part++; changed(); return true; }
    if (code == -5 || code == Canvas.KEY_POUND) return step(1);
    if (code == Canvas.KEY_STAR) return step(-1);
    return super.key(code);
  }
}
public abstract class CustomItem extends Item {
  protected static final int TRAVERSE_HORIZONTAL = 1, TRAVERSE_VERTICAL = 2, KEY_PRESS = 4, KEY_RELEASE = 8, KEY_REPEAT = 16, POINTER_PRESS = 32, POINTER_RELEASE = 64, POINTER_DRAG = 128, NONE = 0;
  protected CustomItem(String l) { super(l); }
  protected abstract int getMinContentWidth();
  protected abstract int getMinContentHeight();
  protected abstract int getPrefContentWidth(int h);
  protected abstract int getPrefContentHeight(int w);
  protected abstract void paint(Graphics g, int w, int h);
  protected int getInteractionModes() { return KEY_PRESS | TRAVERSE_VERTICAL; }
  public int getGameAction(int code) { return code == -1 ? Canvas.UP : code == -2 ? Canvas.DOWN : code == -3 ? Canvas.LEFT : code == -4 ? Canvas.RIGHT : code == -5 ? Canvas.FIRE : 0; }
  protected final void invalidate() { changed(); }
  protected final void repaint() { changed(); }
  protected final void repaint(int x, int y, int w, int h) { changed(); }
  protected void sizeChanged(int w, int h) {}
  protected boolean traverse(int d, int w, int h, int[] r) { return false; }
  protected void traverseOut() {}
  protected void keyPressed(int c) {}
  protected void keyReleased(int c) {}
  protected void keyRepeated(int c) {}
  protected void pointerPressed(int x, int y) {}
  protected void pointerReleased(int x, int y) {}
  protected void pointerDragged(int x, int y) {}
  protected void showNotify() {}
  protected void hideNotify() {}
  boolean takes() { return true; }
  private int content(int w) { return Math.max(getMinContentHeight(), getPrefContentHeight(w - 8)); }
  private boolean in;
  int tall(int w) { return labelTall(w) + content(w) + 4; }
  void leave() { if (in) { in = false; traverseOut(); } }
  boolean key(int code) {
    int d = getGameAction(code);
    if (d == Canvas.UP || d == Canvas.DOWN || d == Canvas.LEFT || d == Canvas.RIGHT) {
      int w = Display.WIDE - 12;
      in = traverse(d, w, of.getHeight(), new int[] { 0, 0, w, content(w + 8) });
      if (in) { changed(); return true; }
    }
    if (code == -5 && first != null) return super.key(code);
    keyPressed(code);
    keyReleased(code);
    return code != -1 && code != -2;
  }
  void touched(int x, int y) { y -= labelTall(Display.WIDE - 4) + 2; pointerPressed(x - 4, y); pointerReleased(x - 4, y); }
  void show(Graphics g, int y, int w, boolean active) {
    y = showLabel(g, y, w) + 2;
    int h = content(w);
    int tx = g.getTranslateX();
    int ty = g.getTranslateY();
    int cx = g.getClipX();
    int cy = g.getClipY();
    int cw = g.getClipWidth();
    int ch = g.getClipHeight();
    if (active) { g.setColor(Screen.LIGHT); g.drawRect(2, y - 2, w - 5, h + 3); }
    g.clipRect(4, y, w - 8, h);
    g.translate(4, y);
    g.setColor(0);
    paint(g, w - 8, h);
    g.translate(tx - g.getTranslateX(), ty - g.getTranslateY());
    g.setClip(cx, cy, cw, ch);
  }
}
public class TextField extends Item {
  public static final int ANY = 0, EMAILADDR = 1, NUMERIC = 2, PHONENUMBER = 3, URL = 4, DECIMAL = 5, CONSTRAINT_MASK = 0xffff, PASSWORD = 0x10000, UNEDITABLE = 0x20000, SENSITIVE = 0x40000, NON_PREDICTIVE = 0x80000,
    INITIAL_CAPS_WORD = 0x100000, INITIAL_CAPS_SENTENCE = 0x200000;
  private final StringBuffer text = new StringBuffer();
  private int most, kind, caret;
  public TextField(String l, String s, int m, int k) {
    super(l);
    if (m <= 0) throw new IllegalArgumentException();
    most = m;
    setConstraints(k);
    setString(s);
  }
  public String getString() { return text.toString(); }
  public void setString(String s) {
    if (s == null) s = "";
    if (s.length() > most) throw new IllegalArgumentException();
    text.setLength(0);
    text.append(s);
    caret = s.length();
    key = -1;
    changed();
  }
  public int getChars(char[] c) { text.getChars(0, text.length(), c, 0); return text.length(); }
  public void setChars(char[] c, int at, int n) { setString(c == null ? "" : new String(c, at, n)); }
  public void insert(String s, int at) {
    if (text.length() + s.length() > most) throw new IllegalArgumentException();
    at = Math.max(0, Math.min(at, text.length()));
    text.insert(at, s);
    if (caret >= at) caret += s.length();
    changed();
  }
  public void insert(char[] c, int from, int n, int at) { insert(new String(c, from, n), at); }
  public void delete(int at, int n) { if (at < 0 || n < 0 || at + n > text.length()) throw new StringIndexOutOfBoundsException(at); text.delete(at, at + n); caret = Math.min(caret, text.length()); changed(); }
  public int getMaxSize() { return most; }
  public int setMaxSize(int n) { if (n <= 0) throw new IllegalArgumentException(); most = n; if (text.length() > n) { text.setLength(n); caret = Math.min(caret, n); } return n; }
  public int size() { return text.length(); }
  public int getCaretPosition() { return caret; }
  public void setConstraints(int k) { if ((k & CONSTRAINT_MASK) > DECIMAL) throw new IllegalArgumentException(); kind = k; changed(); }
  public int getConstraints() { return kind; }
  public void setInitialInputMode(String s) {}
  boolean takes() { return true; }
  private String seen() {
    if ((kind & PASSWORD) == 0) return text.toString();
    StringBuffer b = new StringBuffer();
    for (int i = 0; i < text.length(); i++) b.append('*');
    return b.toString();
  }
  int tall(int w) { return labelTall(w) + Math.max(1, Lines.of(seen(), Font.getDefaultFont(), w - 14).size()) * Font.getDefaultFont().getHeight() + 8; }
  void show(Graphics g, int y, int w, boolean active) {
    int end = y + tall(w);
    y = showLabel(g, y, w);
    Font f = Font.getDefaultFont();
    g.setColor(active ? Screen.LIGHT : 0x90a0b0);
    g.drawRect(3, y + 1, w - 7, end - y - 4);
    g.setColor(Screen.INK);
    g.setFont(f);
    String s = seen();
    Vector v = Lines.of(s, f, w - 14);
    int at = 0;
    for (int i = 0; i < v.size(); i++) {
      String l = (String) v.elementAt(i);
      g.drawString(l, 7, y + 3, 0);
      if (active && caret >= at && (caret <= at + l.length() || i == v.size() - 1)) { int x = 7 + f.stringWidth(l.substring(0, Math.min(l.length(), caret - at))); g.fillRect(x, y + 3, 1, f.getHeight()); caret = Math.min(caret, s.length()); at = 1 << 30; }
      at += l.length();
      while (at < s.length() && at < 1 << 29 && (s.charAt(at) == ' ' || s.charAt(at) == '\n')) { at++; if (s.charAt(at - 1) == '\n') break; }
      y += f.getHeight();
    }
  }
  // Writing with the keys of a phone: each press of the same key puts its next letter in the place of the last.
  private static final String[] LETTERS = { " 0", ".,?!1'-()@/:_", "abc2ABC", "def3DEF", "ghi4GHI", "jkl5JKL", "mno6MNO", "pqrs7PQRS", "tuv8TUV", "wxyz9WXYZ" };
  private int key = -1, turn;
  private long since;
  void settle() { if (key >= 0 && System.currentTimeMillis() - since > 900) { key = -1; changed(); } }
  private boolean allows(char c) {
    int k = kind & CONSTRAINT_MASK;
    if (k == NUMERIC || k == DECIMAL) return c >= '0' && c <= '9' || c == '-' && caret == 0 || c == '.' && k == DECIMAL && text.toString().indexOf('.') < 0;
    return k != PHONENUMBER || c >= '0' && c <= '9' || "+*#".indexOf(c) >= 0;
  }
  boolean typed(char c) {
    if ((kind & UNEDITABLE) != 0) return false;
    key = -1;
    if (c == 8) { erase(); return true; }
    if (c >= ' ' && c != 127 && text.length() < most && allows(c)) { text.insert(caret++, c); altered(); }
    return true;
  }
  private void erase() { if (caret > 0) { text.deleteCharAt(--caret); altered(); } }
  boolean key(int code) {
    if ((kind & UNEDITABLE) != 0) return super.key(code);
    if (code == -3 && caret > 0) { caret--; key = -1; changed(); return true; }
    if (code == -4 && caret < text.length()) { caret++; key = -1; changed(); return true; }
    if (code == -8) { key = -1; erase(); return true; }
    boolean digits = (kind & CONSTRAINT_MASK) == NUMERIC || (kind & CONSTRAINT_MASK) == DECIMAL || (kind & CONSTRAINT_MASK) == PHONENUMBER;
    if (code == Canvas.KEY_POUND || code == Canvas.KEY_STAR) {
      if (!digits) { typed(code == Canvas.KEY_POUND ? ' ' : '*'); return true; }
      typed((kind & CONSTRAINT_MASK) == DECIMAL ? '.' : (kind & CONSTRAINT_MASK) == NUMERIC ? '-' : (char) code);
      return true;
    }
    if (code < Canvas.KEY_NUM0 || code > Canvas.KEY_NUM9) return super.key(code);
    if (digits) { typed((char) code); return true; }
    String l = LETTERS[code - Canvas.KEY_NUM0];
    settle();
    if (key == code && caret > 0) { turn = (turn + 1) % l.length(); text.setCharAt(caret - 1, l.charAt(turn)); } else {
      if (text.length() >= most) return true;
      turn = 0;
      text.insert(caret++, l.charAt(0));
    }
    key = code;
    since = System.currentTimeMillis();
    altered();
    return true;
  }
}
