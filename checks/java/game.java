// Pictures that move, grids of tiles, and what they touch: javax.microedition.lcdui.game of the Mobile Information Device Profile
// 2.0 (JSR 118).
package javax.microedition.lcdui.game;

import java.util.Vector;
import javax.microedition.lcdui.*;

public abstract class GameCanvas extends Canvas {
  public static final int UP_PRESSED = 1 << UP, DOWN_PRESSED = 1 << DOWN, LEFT_PRESSED = 1 << LEFT, RIGHT_PRESSED = 1 << RIGHT, FIRE_PRESSED = 1 << FIRE;
  public static final int GAME_A_PRESSED = 1 << GAME_A, GAME_B_PRESSED = 1 << GAME_B, GAME_C_PRESSED = 1 << GAME_C, GAME_D_PRESSED = 1 << GAME_D;
  private final Image kept = Image.createImage(Display.size(0), Display.size(1));
  protected GameCanvas(boolean quiet) { super(quiet); }
  protected Graphics getGraphics() { return kept.getGraphics(); }
  public int getKeyStates() { return Display.keys(this); }
  public void paint(Graphics g) { g.drawImage(kept, 0, 0, 0); }
  public void flushGraphics(int x, int y, int w, int h) { Display.flush(this, kept, x, y, w, h); }
  public void flushGraphics() { Display.flush(this, kept, 0, 0, getWidth(), getHeight()); }
}

public abstract class Layer {
  int x, y, wide, high;
  private boolean seen = true;
  Layer() {}
  public void setPosition(int a, int b) { x = a; y = b; }
  public void move(int dx, int dy) { x += dx; y += dy; }
  public final int getX() { return x; }
  public final int getY() { return y; }
  public final int getWidth() { return wide; }
  public final int getHeight() { return high; }
  public void setVisible(boolean b) { seen = b; }
  public final boolean isVisible() { return seen; }
  public abstract void paint(Graphics g);
}

public class LayerManager {
  private final Vector all = new Vector();
  private int x, y, wide = Integer.MAX_VALUE, high = Integer.MAX_VALUE;
  public LayerManager() {}
  public void append(Layer l) { if (l == null) throw new NullPointerException(); all.removeElement(l); all.addElement(l); }
  public void insert(Layer l, int at) {
    if (l == null) throw new NullPointerException();
    if (at < 0 || at > all.size() - (all.contains(l) ? 1 : 0)) throw new IndexOutOfBoundsException();
    all.removeElement(l);
    all.insertElementAt(l, at);
  }
  public Layer getLayerAt(int i) { if (i < 0 || i >= all.size()) throw new IndexOutOfBoundsException(); return (Layer) all.elementAt(i); }
  public int getSize() { return all.size(); }
  public void remove(Layer l) { all.removeElement(l); }
  public void setViewWindow(int a, int b, int w, int h) { if (w < 0 || h < 0) throw new IllegalArgumentException(); x = a; y = b; wide = w; high = h; }
  public void paint(Graphics g, int to_x, int to_y) {
    int cx = g.getClipX();
    int cy = g.getClipY();
    int cw = g.getClipWidth();
    int ch = g.getClipHeight();
    g.clipRect(to_x, to_y, wide, high);
    g.translate(to_x - x, to_y - y);
    for (int i = all.size() - 1; i >= 0; i--) { Layer l = (Layer) all.elementAt(i); if (l.isVisible()) l.paint(g); }
    g.translate(x - to_x, y - to_y);
    g.setClip(cx, cy, cw, ch);
  }
}

public class Sprite extends Layer {
  public static final int TRANS_NONE = 0, TRANS_MIRROR_ROT180 = 1, TRANS_MIRROR = 2, TRANS_ROT180 = 3, TRANS_MIRROR_ROT270 = 4, TRANS_ROT90 = 5, TRANS_ROT270 = 6, TRANS_MIRROR_ROT90 = 7;
  private Image image;
  private int fw, fh;  // the size of a frame as it is in the image
  private int across, count;  // the frames beside each other in the image, and all of them
  private int[] order;  // in which they are shown, or null: one after another
  private int at;
  private int rx, ry;  // the reference pixel, in a frame as it is in the image
  private int how;
  private int cx, cy, cw, ch;  // what touches, likewise
  public Sprite(Image i) { this(i, i.getWidth(), i.getHeight()); }
  public Sprite(Image i, int w, int h) { cut(i, w, h); whole(); fit(); }
  public Sprite(Sprite s) {
    if (s == null) throw new NullPointerException();
    image = s.image; fw = s.fw; fh = s.fh; across = s.across; count = s.count;
    if (s.order != null) { order = new int[s.order.length]; System.arraycopy(s.order, 0, order, 0, order.length); }
    at = s.at; rx = s.rx; ry = s.ry; how = s.how;
    cx = s.cx; cy = s.cy; cw = s.cw; ch = s.ch;
    x = s.x; y = s.y; wide = s.wide; high = s.high;
    setVisible(s.isVisible());
  }
  private void cut(Image i, int w, int h) {
    int iw = i.getWidth();
    int ih = i.getHeight();
    if (w < 1 || h < 1 || iw % w != 0 || ih % h != 0) throw new IllegalArgumentException();
    image = i; fw = w; fh = h; across = iw / w; count = across * (ih / h);
  }
  private void whole() { cx = 0; cy = 0; cw = fw; ch = fh; }
  private void fit() { wide = how >= 4 ? fh : fw; high = how >= 4 ? fw : fh; }
  // Where a dot of a frame stands when the frame is turned so. Bit 2 changes the places of across and down, and what follows
  // says which of the two then runs backwards.
  private static int turnedX(int a, int b, int w, int h, int how) { return how >= 4 ? (how == 5 || how == 7 ? h - 1 - b : b) : (how >= 2 ? w - 1 - a : a); }
  private static int turnedY(int a, int b, int w, int h, int how) { return how >= 4 ? (how >= 6 ? w - 1 - a : a) : (how == 1 || how == 3 ? h - 1 - b : b); }
  public void defineReferencePixel(int a, int b) { rx = a; ry = b; }
  public void setRefPixelPosition(int a, int b) { x = a - turnedX(rx, ry, fw, fh, how); y = b - turnedY(rx, ry, fw, fh, how); }
  public int getRefPixelX() { return x + turnedX(rx, ry, fw, fh, how); }
  public int getRefPixelY() { return y + turnedY(rx, ry, fw, fh, how); }
  public void setFrame(int n) { if (n < 0 || n >= getFrameSequenceLength()) throw new IndexOutOfBoundsException(); at = n; }
  public final int getFrame() { return at; }
  public int getRawFrameCount() { return count; }
  public int getFrameSequenceLength() { return order == null ? count : order.length; }
  public void nextFrame() { at = at + 1 == getFrameSequenceLength() ? 0 : at + 1; }
  public void prevFrame() { at = at == 0 ? getFrameSequenceLength() - 1 : at - 1; }
  public void setFrameSequence(int[] s) {
    if (s == null) { order = null; at = 0; return; }
    if (s.length == 0) throw new IllegalArgumentException();
    for (int i = 0; i < s.length; i++) if (s[i] < 0 || s[i] >= count) throw new ArrayIndexOutOfBoundsException(s[i]);
    order = new int[s.length];
    System.arraycopy(s, 0, order, 0, s.length);
    at = 0;
  }
  public void setImage(Image i, int w, int h) {
    int a = getRefPixelX();
    int b = getRefPixelY();
    int was = count;
    boolean other = w != fw || h != fh;
    cut(i, w, h);
    if (count < was) { at = 0; order = null; }
    if (!other) return;
    whole();
    fit();
    setRefPixelPosition(a, b);
  }
  public void defineCollisionRectangle(int a, int b, int w, int h) {
    if (w < 0 || h < 0) throw new IllegalArgumentException();
    cx = a; cy = b; cw = w; ch = h;
  }
  public void setTransform(int t) {
    if (t < 0 || t > 7) throw new IllegalArgumentException();
    int a = getRefPixelX();
    int b = getRefPixelY();
    how = t;
    fit();
    setRefPixelPosition(a, b);
  }
  private int raw() { return order == null ? at : order[at]; }
  public final void paint(Graphics g) {
    if (g == null) throw new NullPointerException();
    if (!isVisible()) return;
    int n = raw();
    g.drawRegion(image, n % across * fw, n / across * fh, fw, fh, how, x, y, Graphics.TOP | Graphics.LEFT);
  }
  // What touches, as it stands: its left, top, right and bottom.
  private int[] area() {
    int ax = turnedX(cx, cy, fw, fh, how);
    int ay = turnedY(cx, cy, fw, fh, how);
    int bx = turnedX(cx + cw - 1, cy + ch - 1, fw, fh, how);
    int by = turnedY(cx + cw - 1, cy + ch - 1, fw, fh, how);
    if (cw == 0 || ch == 0) return new int[] { x + ax, y + ay, x + ax, y + ay };
    return new int[] { x + Math.min(ax, bx), y + Math.min(ay, by), x + Math.max(ax, bx) + 1, y + Math.max(ay, by) + 1 };
  }
  private static boolean both(int[] a, int l, int t, int r, int b) {
    a[0] = Math.max(a[0], l); a[1] = Math.max(a[1], t); a[2] = Math.min(a[2], r); a[3] = Math.min(a[3], b);
    return a[0] < a[2] && a[1] < a[3];
  }
  // The dots of the frame in this area, as they stand.
  private int[] dots(int[] a) {
    int w = a[2] - a[0];
    int h = a[3] - a[1];
    int n = raw();
    int[] frame = new int[fw * fh];
    image.getRGB(frame, 0, fw, n % across * fw, n / across * fh, fw, fh);
    if (how == 0 && w == fw && h == fh) return frame;
    int[] to = new int[w * h];
    // Steps through the frame for a step across and a step down, and where it begins.
    boolean flipped = how >= 4 ? how >= 6 : how >= 2;
    boolean turned = how >= 4 ? how == 5 || how == 7 : how == 1 || how == 3;
    int column = flipped ? -1 : 1;
    int row = turned ? -fw : fw;
    int along = how >= 4 ? row : column;
    int down = how >= 4 ? column : row;
    int first = (flipped ? fw - 1 : 0) + (turned ? fh - 1 : 0) * fw;
    first += (a[0] - x) * along + (a[1] - y) * down;
    for (int j = 0, k = 0; j < h; j++) for (int i = 0; i < w; i++) to[k++] = frame[first + j * down + i * along];
    return to;
  }
  private static boolean meet(int[] a, int[] b) {
    for (int i = 0; i < a.length; i++) if (a[i] >>> 24 == 255 && b[i] >>> 24 == 255) return true;
    return false;
  }
  public final boolean collidesWith(Sprite s, boolean dots) {
    if (!s.isVisible() || !isVisible()) return false;
    int[] a = area();
    int[] b = s.area();
    if (!both(a, b[0], b[1], b[2], b[3])) return false;
    if (!dots) return true;
    if (!both(a, x, y, x + wide, y + high) || !both(a, s.x, s.y, s.x + s.wide, s.y + s.high)) return false;
    return meet(dots(a), s.dots(a));
  }
  public final boolean collidesWith(TiledLayer t, boolean dots) {
    if (!t.isVisible() || !isVisible()) return false;
    int[] a = area();
    if (!both(a, t.x, t.y, t.x + t.wide, t.y + t.high)) return false;
    if (dots && !both(a, x, y, x + wide, y + high)) return false;
    int w = t.getCellWidth();
    int h = t.getCellHeight();
    int[] all = null;
    for (int r = (a[1] - t.y) / h; r <= (a[3] - 1 - t.y) / h; r++) for (int c = (a[0] - t.x) / w; c <= (a[2] - 1 - t.x) / w; c++) {
      if (t.getCell(c, r) == 0) continue;
      if (!dots) return true;
      int[] b = new int[] { a[0], a[1], a[2], a[3] };
      int left = t.x + c * w;
      int top = t.y + r * h;
      both(b, left, top, left + w, top + h);
      if (meet(dots(b), t.dots(c, r, b[0] - left, b[1] - top, b[2] - b[0], b[3] - b[1]))) return true;
    }
    return false;
  }
  public final boolean collidesWith(Image i, int ix, int iy, boolean dots) {
    if (!isVisible()) return false;
    int[] a = area();
    if (!both(a, ix, iy, ix + i.getWidth(), iy + i.getHeight())) return false;
    if (!dots) return true;
    if (!both(a, x, y, x + wide, y + high)) return false;
    int w = a[2] - a[0];
    int h = a[3] - a[1];
    int[] b = new int[w * h];
    i.getRGB(b, 0, w, a[0] - ix, a[1] - iy, w, h);
    return meet(dots(a), b);
  }
}

public class TiledLayer extends Layer {
  private final int columns, rows;
  private final int[] cells;
  private int[] moving = new int[4];  // what each animated tile shows, from 1
  private int animated;
  private Image image;
  private int tw, th, across, count;
  public TiledLayer(int c, int r, Image i, int w, int h) {
    if (c < 1 || r < 1 || w < 1 || h < 1 || i.getWidth() % w != 0 || i.getHeight() % h != 0) throw new IllegalArgumentException();
    columns = c;
    rows = r;
    cells = new int[c * r];
    cut(i, w, h);
  }
  private void cut(Image i, int w, int h) {
    image = i; tw = w; th = h; across = i.getWidth() / w; count = across * (i.getHeight() / h);
    wide = columns * w; high = rows * h;
  }
  public int createAnimatedTile(int tile) {
    if (tile < 0 || tile > count) throw new IndexOutOfBoundsException();
    animated++;
    if (animated == moving.length) { int[] m = new int[animated * 2]; System.arraycopy(moving, 0, m, 0, animated); moving = m; }
    moving[animated] = tile;
    return -animated;
  }
  public void setAnimatedTile(int a, int tile) {
    if (tile < 0 || tile > count || a >= 0 || -a > animated) throw new IndexOutOfBoundsException();
    moving[-a] = tile;
  }
  public int getAnimatedTile(int a) { if (a >= 0 || -a > animated) throw new IndexOutOfBoundsException(); return moving[-a]; }
  private void check(int tile) { if (tile > count || -tile > animated) throw new IndexOutOfBoundsException(); }
  public void setCell(int c, int r, int tile) {
    if (c < 0 || c >= columns || r < 0 || r >= rows) throw new IndexOutOfBoundsException();
    check(tile);
    cells[r * columns + c] = tile;
  }
  public int getCell(int c, int r) {
    if (c < 0 || c >= columns || r < 0 || r >= rows) throw new IndexOutOfBoundsException();
    return cells[r * columns + c];
  }
  public void fillCells(int c, int r, int w, int h, int tile) {
    if (w < 0 || h < 0) throw new IllegalArgumentException();
    if (c < 0 || c + w > columns || r < 0 || r + h > rows) throw new IndexOutOfBoundsException();
    check(tile);
    for (int j = r; j < r + h; j++) for (int i = c; i < c + w; i++) cells[j * columns + i] = tile;
  }
  public final int getCellWidth() { return tw; }
  public final int getCellHeight() { return th; }
  public final int getColumns() { return columns; }
  public final int getRows() { return rows; }
  public void setStaticTileSet(Image i, int w, int h) {
    if (w < 1 || h < 1 || i.getWidth() % w != 0 || i.getHeight() % h != 0) throw new IllegalArgumentException();
    int was = count;
    cut(i, w, h);
    if (count >= was) return;
    for (int k = 0; k < cells.length; k++) cells[k] = 0;
    animated = 0;
  }
  int[] dots(int c, int r, int x, int y, int w, int h) {
    int[] d = new int[w * h];
    int t = cells[r * columns + c];
    if (t < 0) t = moving[-t];
    if (t > 0) image.getRGB(d, 0, w, (t - 1) % across * tw + x, (t - 1) / across * th + y, w, h);
    return d;
  }
  public final void paint(Graphics g) {
    if (g == null) throw new NullPointerException();
    if (!isVisible()) return;
    int l = g.getClipX() - x;
    int t = g.getClipY() - y;
    int r = l + g.getClipWidth();
    int b = t + g.getClipHeight();
    int c0 = l <= 0 ? 0 : l / tw;
    int r0 = t <= 0 ? 0 : t / th;
    int c1 = Math.min(columns, r <= 0 ? 0 : (r + tw - 1) / tw);
    int r1 = Math.min(rows, b <= 0 ? 0 : (b + th - 1) / th);
    for (int j = r0; j < r1; j++) {
      int k = j * columns + c0;
      int py = y + j * th;
      for (int i = c0; i < c1; i++) {
        int n = cells[k++];
        if (n < 0) n = moving[-n];
        if (n > 0) g.drawRegion(image, (n - 1) % across * tw, (n - 1) / across * th, tw, th, 0, x + i * tw, py, 0);
      }
    }
  }
}
