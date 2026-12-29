// What android.graphics asks of its drawing library about regions and paint: colours, gradients, ways to join colours, and what changes an outline.
// Derived from Skia, the drawing library of Android 4.4 (BSD licence, revision in machines/android/about.json).
package android.graphics;

import java.util.*;
import ugm.*;

// Dots that need not be a rectangle: rectangles in rows from above to below, those of a row from left to right, never touching each other in it.
final class Area {
  int[] r = new int[4]; int n;
  int l, t, R, b;                        // the rectangle around all
  private byte[] mask;
  Area() {}
  Area(int l, int t, int r, int b) { rect(l, t, r, b); }
  Area(Area o) { set(o); }
  static Area of(int p) { return (Area) Handles.at(p); }
  void set(Area o) { r = o.r; n = o.n; l = o.l; t = o.t; R = o.R; b = o.b; mask = o.mask; }
  boolean rect(int l, int t, int r, int b) {
    mask = null;
    if (l >= r || t >= b) { this.r = new int[4]; n = 0; this.l = this.t = R = this.b = 0; return false; }
    this.r = new int[] { l, t, r, b };
    n = 1;
    this.l = l; this.t = t; R = r; this.b = b;
    return true;
  }
  boolean isRect() { return n == 1; }
  private void add(int a, int c, int d, int e) {
    if (r.length < n * 4 + 4) r = Arrays.copyOf(r, r.length * 2);
    int k = n++ * 4;
    r[k] = a; r[k + 1] = c; r[k + 2] = d; r[k + 3] = e;
  }
  private void end() {
    mask = null;
    if (n == 0) { l = t = R = b = 0; return; }
    l = Integer.MAX_VALUE; R = Integer.MIN_VALUE;
    t = r[1];
    b = r[n * 4 - 1];
    for (int k = 0; k < n; k++) { l = Math.min(l, r[k * 4]); R = Math.max(R, r[k * 4 + 2]); }
  }
  // 0 this without the other, 1 what is in both, 2 in either, 3 in one of them, 4 the other without this, 5 the other
  boolean join(Area o, int how) {
    if (how == 5) { set(o); return n != 0; }
    if (how == 1 && n == 1 && o.n == 1) return rect(Math.max(l, o.l), Math.max(t, o.t), Math.min(R, o.R), Math.min(b, o.b));
    int[] y = new int[(n + o.n) * 2];
    int m = 0;
    for (int k = 0; k < n; k++) { y[m++] = r[k * 4 + 1]; y[m++] = r[k * 4 + 3]; }
    for (int k = 0; k < o.n; k++) { y[m++] = o.r[k * 4 + 1]; y[m++] = o.r[k * 4 + 3]; }
    Arrays.sort(y);
    Area z = new Area();
    int row = 0;                       // where the row before begins
    int[] x = new int[(n + o.n) * 2 + 2];
    for (int k = 1; k < m; k++) {
      int from = y[k - 1], to = y[k];
      if (from == to) continue;
      int xn = 0;
      xn = sides(this, from, x, xn);
      xn = sides(o, from, x, xn);
      Arrays.sort(x, 0, xn);
      int start = z.n;
      int open = 0;
      boolean in = false;
      for (int i = 0; i < xn; i++) {
        if (i + 1 < xn && x[i + 1] == x[i]) continue;
        boolean p = has(x[i], from), q = o.has(x[i], from);
        boolean now = how == 0 ? p && !q : how == 1 ? p && q : how == 2 ? p || q : how == 3 ? p != q : q && !p;
        if (now && !in) open = x[i];
        if (!now && in) z.add(open, from, x[i], to);
        in = now;
      }
      row = z.same(row, start) ? row : start;
    }
    z.end();
    set(z);
    return n != 0;
  }
  private boolean same(int a, int b) { // the row at b goes on with that at a: it becomes higher
    int c = n - b;
    if (c == 0 || b - a != c || r[a * 4 + 3] != r[b * 4 + 1]) return false;
    for (int i = 0; i < c; i++) if (r[(a + i) * 4] != r[(b + i) * 4] || r[(a + i) * 4 + 2] != r[(b + i) * 4 + 2]) return false;
    for (int i = 0; i < c; i++) r[(a + i) * 4 + 3] = r[b * 4 + 3];
    n = b;
    return true;
  }
  private static int sides(Area a, int y, int[] x, int n) {
    for (int k = 0; k < a.n; k++) if (a.r[k * 4 + 1] <= y && y < a.r[k * 4 + 3]) { x[n++] = a.r[k * 4]; x[n++] = a.r[k * 4 + 2]; }
    return n;
  }
  boolean has(int x, int y) { for (int k = 0; k < n * 4; k += 4) if (r[k] <= x && x < r[k + 2] && r[k + 1] <= y && y < r[k + 3]) return true; return false; }
  boolean lines(Lines p, Area in) { // the dots whose middles an outline surrounds
    if (!Cover.of(p, false, in.l, in.t, in.R, in.b)) { rect(0, 0, 0, 0); return false; }
    Area z = new Area();
    int w = Cover.r - Cover.l, h = Cover.b - Cover.t;
    byte[] m = Cover.mask;
    int row = 0;
    for (int y = 0; y < h; y++) {
      int start = z.n;
      int open = -1;
      for (int x = 0; x <= w; x++) {
        boolean on = x < w && m[y * w + x] != 0;
        if (on && open < 0) open = x;
        if (!on && open >= 0) { z.add(Cover.l + open, Cover.t + y, Cover.l + x, Cover.t + y + 1); open = -1; }
      }
      row = z.same(row, start) ? row : start;
    }
    z.end();
    if (!in.isRect()) z.join(in, 1);
    set(z);
    return n != 0;
  }
  byte[] mask() { // which dots of the rectangle around it are in it; null: all
    if (n <= 1) return null;
    if (mask != null) return mask;
    int w = R - l;
    byte[] m = new byte[w * (b - t)];
    for (int k = 0; k < n * 4; k += 4) for (int y = r[k + 1]; y < r[k + 3]; y++) Arrays.fill(m, (y - t) * w + r[k] - l, (y - t) * w + r[k + 2] - l, (byte) 255);
    return mask = m;
  }
  boolean same(Area o) { if (n != o.n) return false; for (int k = 0; k < n * 4; k++) if (r[k] != o.r[k]) return false; return true; }
  void move(int x, int y) {
    r = (int[]) r.clone();
    for (int k = 0; k < n * 4; k += 2) { r[k] += x; r[k + 1] += y; }
    if (n > 0) { l += x; R += x; t += y; b += y; }
  }
}
final class Region$Native {
  private static Area of(int p) { return (Area) Handles.at(p); }
  private static Area of(Region r) { return (Area) Handles.at(r.ni()); }
  static boolean isEmpty(Region r) { return of(r).n == 0; }
  static boolean isRect(Region r) { return of(r).n == 1; }
  static boolean isComplex(Region r) { return of(r).n > 1; }
  static boolean contains(Region r, int x, int y) { return of(r).has(x, y); }
  static boolean quickContains(Region r, int l, int t, int R, int b) { Area a = of(r); return a.n == 1 && l < R && t < b && a.l <= l && a.t <= t && a.R >= R && a.b >= b; }
  static boolean quickReject(Region r, int l, int t, int R, int b) { Area a = of(r); return a.n == 0 || l >= R || t >= b || a.l >= R || a.R <= l || a.t >= b || a.b <= t; }
  static boolean quickReject(Region r, Region o) { Area a = of(o); return quickReject(r, a.l, a.t, a.R, a.b); }
  static void translate(Region r, int x, int y, Region to) { Area a = new Area(of(r)); a.move(x, y); of(to == null ? r : to).set(a); }
  static void scale(Region r, float s, Region to) {
    Area a = new Area(), o = of(r);
    for (int k = 0; k < o.n * 4; k += 4) a.join(new Area((int) (o.r[k] * s + 0.5f), (int) (o.r[k + 1] * s + 0.5f), (int) (o.r[k + 2] * s + 0.5f), (int) (o.r[k + 3] * s + 0.5f)), 2);
    of(to == null ? r : to).set(a);
  }
  static boolean nativeEquals(int p, int o) { return of(p).same(of(o)); }
  static int nativeConstructor() { return Handles.of(new Area()); }
  static void nativeDestructor(int p) { Handles.end(p); }
  static void nativeSetRegion(int p, int o) { of(p).set(of(o)); }
  static boolean nativeSetRect(int p, int l, int t, int r, int b) { return of(p).rect(l, t, r, b); }
  static boolean nativeSetPath(int p, int path, int clip) { return of(p).lines(Lines.of(path), of(clip)); }
  static boolean nativeGetBounds(int p, Rect r) { Area a = of(p); r.set(a.l, a.t, a.R, a.b); return a.n != 0; }
  static boolean nativeGetBoundaryPath(int p, int path) { Lines o = Lines.of(path); Area a = of(p); o.clear(); for (int k = 0; k < a.n * 4; k += 4) o.rect(a.r[k], a.r[k + 1], a.r[k + 2], a.r[k + 3], true); return a.n != 0; }
  static boolean nativeOp(int p, int l, int t, int r, int b, int how) { return of(p).join(new Area(l, t, r, b), how); }
  static boolean nativeOp(int p, Rect r, int o, int how) { Area a = new Area(r.left, r.top, r.right, r.bottom); a.join(of(o), how); of(p).set(a); return a.n != 0; }
  static boolean nativeOp(int p, int x, int y, int how) { Area a = new Area(of(x)); a.join(of(y), how); of(p).set(a); return a.n != 0; }
  static int nativeCreateFromParcel(android.os.Parcel q) { Area a = new Area(); for (int n = q.readInt(); n > 0; n--) a.join(new Area(q.readInt(), q.readInt(), q.readInt(), q.readInt()), 2); return Handles.of(a); }
  static boolean nativeWriteToParcel(int p, android.os.Parcel q) { Area a = of(p); q.writeInt(a.n); for (int k = 0; k < a.n * 4; k++) q.writeInt(a.r[k]); return true; }
  static String nativeToString(int p) {
    Area a = of(p);
    StringBuilder s = new StringBuilder("SkRegion(");
    for (int k = 0; k < a.n * 4; k += 4) s.append('(').append(a.r[k]).append(',').append(a.r[k + 1]).append(',').append(a.r[k + 2]).append(',').append(a.r[k + 3]).append(')');
    return s.append(')').toString();
  }
}
final class Walk { Area a; int k; }
final class RegionIterator$Native {
  static int nativeConstructor(int p) { Walk w = new Walk(); w.a = new Area(Area.of(p)); return Handles.of(w); }
  static void nativeDestructor(int p) { Handles.end(p); }
  static boolean nativeNext(int p, Rect r) { Walk w = (Walk) Handles.at(p); if (w.k == w.a.n) return false; int k = w.k++ * 4; r.set(w.a.r[k], w.a.r[k + 1], w.a.r[k + 2], w.a.r[k + 3]); return true; }
}

// The loops over dots (machines/android/draw.ugm).
final class Dots {
  @At(140) static native void put(int[] to, int at, int row, int wide, int high, int[] from, int src, int srcRow, int color, byte[] mask, int maskAt, int maskRow, byte[] clip, int clipAt, int clipRow, int way, int share, int kind, int rule, int x, int y);
  static void put(int[] to, int at, int row, int wide, int high, int[] from, int src, int srcRow, int color, byte[] mask, int maskAt, int maskRow, byte[] clip, int clipAt, int clipRow, int way, int share, int kind) { put(to, at, row, wide, high, from, src, srcRow, color, mask, maskAt, maskRow, clip, clipAt, clipRow, way, share, kind, 5, 0, 0); }
  @At(141) static native void sample(int[] to, int at, int n, int[] from, int src, int srcRow, int fromWide, int fromHigh, int x, int y, int xx, int yx, int across, int down, int how, int ink, int xl, int xxl, int yl, int yxl);
  @At(142) static native void change(int[] dots, int at, int row, int wide, int high, int[] table, int what);
  @At(143) static native void turn(int[] to, int at, int row, int wide, int high, int[] from, int src, int srcRow, int how);
  @At(144) static native void blend(int[] to, int at, int wide, int[] table, int how, int u, int across, int v, int down, int x, int y);
  @At(146) static native void masks(byte[] to, int at, int row, int wide, int high, byte[] from, int src, int srcRow, int what);
  static int part(int a, int b) { int v = a * b + 128; return v + (v >> 8) >> 8; }
  static int made(int c) { int a = c >>> 24; return a == 255 ? c : a << 24 | part(c >> 16 & 255, a) << 16 | part(c >> 8 & 255, a) << 8 | part(c & 255, a); }
  static int cut(int c, int by) { return c & 0xff000000 | (c >> 16 & 255) * by >> 8 << 16 | (c >> 8 & 255) * by >> 8 << 8 | (c & 255) * by >> 8; }
  static int unmade(int c) { int a = c >>> 24; return a == 255 ? c : a == 0 ? 0 : a << 24 | whole(c >> 16 & 255, a) << 16 | whole(c >> 8 & 255, a) << 8 | whole(c & 255, a); }
  private static int whole(int c, int a) { return (int) ((c * ((0xFF000000L + (a >> 1)) / a) + 0x800000 & 0xFFFFFFFFL) >> 24); }
  static int fixed(float v) { return (int) (v * 65536f); }
}

// Where colours come from. `fill` gives those of a rectangle; `m` leads from the screen's dots to the shade's own places.
abstract class Shade {
  Mat own; int[] shares;               // how it lies in the program's places
  static Shade of(int p) { return p == 0 ? null : (Shade) Handles.at(p); }
  abstract void fill(int[] to, int x, int y, int w, int h, Mat m, int ink);   // m leads from the shade's places to the screen
  boolean solid() { return false; }                  // nothing can be seen through it
  boolean low;
  boolean low(boolean fine) { return false; }          // it gives dots of 16 bits to a picture of these
  Mat within(Mat m) { return own == null ? m : new Mat().to(m, own); }
  Mat back(Mat m) { m = within(m).inverse(); return m == null ? new Mat() : m; }
}
final class Tiled extends Shade {
  final Bits b; final int across, down; boolean smooth;
  int l, t, w, h;
  Tiled(Bits b, int across, int down) { this.b = b; this.across = across; this.down = down; w = b.w; h = b.h; }
  boolean solid() { return !b.clear && b.config != 2; }
  boolean low(boolean fine) { return b.config == 4 || solid() && !fine; }
  void fill(int[] to, int x, int y, int wide, int high, Mat m, int ink) {
    int color = b.config == 2 ? Dots.made(ink) : 0;
    if (w <= 0 || h <= 0 || color == 0 && b.config == 2) { Arrays.fill(to, 0, wide * high, 0); return; }
    m = new Mat(back(m));
    boolean unit = (across | down) != 0;
    if (unit && !m.moves()) { float p = 1f / w, q = 1f / h; m.a *= p; m.b *= p; m.c *= p; m.d *= q; m.e *= q; m.f *= q; }
    if (m.straight()) {
      Mat o = m.inverse();
      if (o != null && (o.moves() || (unit ? near(o.a) && near(o.e) : round(o.x(w, 0)) - round(o.c) == w && round(o.y(0, h)) - round(o.f) == h))) m = Mat.moved(-round(o.c), -round(o.f));
    }
    boolean f = smooth && !m.moves(), turned = !m.straight(), flat = m.flat();
    int how = (f ? 1 : 0) + (unit && !m.moves() ? 2 : 0) + (b.config == 4 ? low ? 8 : 4 : 0), src = t * b.w + l;
    int halfX = !f ? 0 : unit ? 65536 / w >> 1 : 32768, halfY = !f ? 0 : unit ? 65536 / h >> 1 : 32768;
    int most = (turned ? 128 : 254) >> (f ? 1 : 0);
    if (f && how > 3 && low && !turned && across == down && across < 2) most = 65536;
    for (int j = 0; j < high; j++) for (int i = 0; i < wide; i += most) {
      int n = Math.min(most, wide - i), at = j * wide + i;
      float px = x + i + 0.5f, py = y + j + 0.5f;
      float u = m.x(px, py), v = m.y(px, py);
      if (!flat) {
        int p = Dots.fixed(u), q = Dots.fixed(v);
        for (int k = 0; k < n; k += 16) {
          int c = Math.min(16, n - k);
          px += c;
          int r = Dots.fixed(m.x(px, py)), s = Dots.fixed(m.y(px, py));
          Dots.sample(to, at + k, c, b.dots, src, b.w, w, h, p - halfX, q - halfY, c == 16 ? r - p >> 4 : (r - p) / c, c == 16 ? s - q >> 4 : (s - q) / c, across, down, how, color, 0, 0, 0, 0);
          p = r;
          q = s;
        }
      } else if (m.moves()) Dots.sample(to, at, n, b.dots, src, b.w, w, h, Dots.fixed(u) & -65536, Dots.fixed(v), 65536, 0, across, down, how, color, 0, 0, 0, 0);
      else if (f && turned) Dots.sample(to, at, n, b.dots, src, b.w, w, h, Dots.fixed(u) - halfX, Dots.fixed(v) - halfY, Dots.fixed(m.a), Dots.fixed(m.d), across, down, how, color, 0, 0, 0, 0);
      else {
        long p = (long) (u * 4294967296f) - ((long) (!f ? 0 : unit ? 65536 / w : 65536) << 15), q = (long) (v * 4294967296f), r = (long) (m.a * 4294967296f), s = (long) (m.d * 4294967296f);
        if (most == 65536 || !unit && !turned && within((int) (p >> 16), (int) (r >> 16), n)) { p = p >> 16 << 16; r = r >> 16 << 16; }
        Dots.sample(to, at, n, b.dots, src, b.w, w, h, (int) (p >> 16), (int) (q >> 16) - halfY, (int) (r >> 16), (int) (s >> 16), across, down, how, color, (int) p & 65535, (int) r & 65535, (int) q & 65535, (int) s & 65535);
      }
    }
  }
  private boolean within(int p, int by, int n) { return by > 256 && p >> 16 >= 0 && p >> 16 < w && p + by * (n - 1) >> 16 >= 0 && p + by * (n - 1) >> 16 < w - 1; }
  private static boolean near(float v) { return Math.abs(v - 1) <= 1f / 32768; }
  static int round(float v) { return (int) Math.floor(v + 0.5f); }
}
final class Fade extends Shade {
  final int kind, tiles; final int[] colors; final float[] places; final Mat unit;   // from the shade's places to those of a gradient from 0 to 1
  private int[] table, table16; private int tableShare = -1;
  boolean solid() { for (int c : colors) if (c >>> 24 != 255) return false; return true; }
  boolean low(boolean fine) { return solid(); }
  Fade(int kind, int[] colors, float[] places, int tiles, Mat unit) { this.kind = kind; this.colors = (int[]) colors.clone(); this.places = places == null ? null : (float[]) places.clone(); this.tiles = tiles; this.unit = unit; }
  private int[] ends() { // which of 256 steps each colour stands at
    int n = colors.length, first = places != null && places[0] != 0 ? 1 : 0, last = places != null && places[n - 1] != 1 ? 1 : 0;
    int[] r = new int[(n + first + last) * 2];
    for (int k = 0; k < n + first + last; k++) {
      int i = Math.max(0, Math.min(n - 1, k - first));
      int p = k == 0 ? 0 : k == n + first || n + first + last == 2 ? 65536 : places == null ? 65536 / (n - 1) * i : Math.max(0, Math.min(65536, Dots.fixed(places[i])));
      r[k * 2] = p - (p >> 16) >> 8;
      r[k * 2 + 1] = colors[i];
    }
    return r;
  }
  private void make(int share) {
    tableShare = share;
    table = new int[1024];
    int[] e = ends();
    for (int k = 2, from = 0; k < e.length; k += 2) if (e[k] > from) from = fade(from, e[k], e[k - 1], e[k + 1], share);
  }
  private void lower() {
    int[] e = ends();
    table16 = new int[1024];
    for (int i = 2, from = 0; i < e.length; i += 2) {
      int to = e[i];
      if (to <= from) continue;
      int c = e[i - 1], d = e[i + 1], m = to - from;
      int dr = ((d >> 16 & 255) - (c >> 16 & 255) << 16) / m, dg = ((d >> 8 & 255) - (c >> 8 & 255) << 16) / m, db = ((d & 255) - (c & 255) << 16) / m;
      int r = ((c >> 16 & 255) << 16) + 32768, g = ((c >> 8 & 255) << 16) + 32768, b = ((c & 255) << 16) + 32768;
      for (int k = from; k <= to; k++, r += dr, g += dg, b += db) {
        table16[k] = table16[768 + k] = 0xff000000 | r >> 16 << 16 | g >> 16 << 8 | b >> 16;
        table16[256 + k] = table16[512 + k] = 0xff000000 | other(r >> 16, 5) << 16 | other(g >> 16, 6) << 8 | other(b >> 16, 5);
      }
      from = to;
    }
  }
  private static int other(int v, int bits) { return v * 2 - (v >> 8 - bits << 8 - bits | v >> bits); }
  private int fade(int from, int to, int c, int d, int share) {
    int n = to - from;
    if (n <= 0) return from;
    int a0 = Dots.part(c >>> 24, share), a1 = Dots.part(d >>> 24, share);
    int da = (a1 - a0 << 16) / n, dr = ((d >> 16 & 255) - (c >> 16 & 255) << 16) / n, dg = ((d >> 8 & 255) - (c >> 8 & 255) << 16) / n, db = ((d & 255) - (c & 255) << 16) / n;
    int a = (a0 << 16) + 0x2000, r = ((c >> 16 & 255) << 16) + 0x2000, g = ((c >> 8 & 255) << 16) + 0x2000, b = ((c & 255) << 16) + 0x2000;
    for (int k = from; k <= to; k++) {
      for (int j = 0; j < 4; j++) {
        int e = j == 0 ? 0 : j == 1 ? 0x8000 : j == 2 ? 0xC000 : 0x4000;
        int q = Math.min(255, a + e >> 16);
        table[j * 256 + k] = Dots.made((a0 == 255 && a1 == 255 ? 255 : q) << 24 | (r + e >> 16) << 16 | (g + e >> 16) << 8 | b + e >> 16);
      }
      a += da; r += dr; g += dg; b += db;
    }
    return to;
  }
  void fill(int[] to, int x, int y, int w, int h, Mat m, int ink) {
    int share = ink >>> 24;
    if (share != tableShare) make(share);
    int[] table = this.table;
    if (low) { if (table16 == null) lower(); table = table16; }
    m = new Mat().to(unit, back(m));
    boolean flat = m.flat();
    for (int j = 0; j < h; j++, y++) {
      float o = flat || kind == 2 ? 0.5f : 0, u = m.x(x + o, y + o), v = m.y(x + o, y + o);
      if (flat && kind == 0) { boolean same = Math.abs(Dots.fixed(m.a)) < 16; Dots.blend(to, j * w, w, table, same && !low ? 5 : tiles, Dots.fixed(u), same ? 0 : Dots.fixed(m.a), tiles, 0, x, y); continue; }
      if (flat && kind == 1 && tiles == 0) { Dots.blend(to, j * w, w, table, 3, Dots.fixed(u) >> 1, Dots.fixed(m.a) >> 1, Dots.fixed(v) >> 1, Dots.fixed(m.d) >> 1, x, y); continue; }
      for (int i = 0; i < w; i++) {
        int t;
        if (kind == 2) { float q = (float) Math.atan2(v, u); if (q < 0) q += 2 * (float) Math.PI; t = (int) (q * 40.584510488433314f) << 8; }
        else {
          t = Dots.fixed(kind == 0 ? u : (float) Math.sqrt(u * u + v * v));
          if (flat && kind == 1 && tiles == 1) { long p = Dots.fixed(u) + i * Dots.fixed(m.a), q = Dots.fixed(v) + i * Dots.fixed(m.d); t = (int) Math.sqrt((double) ((p * p >> 16) + (q * q >> 16) << 16)); }
          t = tiles == 0 ? Math.max(0, Math.min(65535, t)) : tiles == 1 || (t & 65536) == 0 ? t & 65535 : ~t & 65535;
        }
        to[j * w + i] = table[(x + i & 1 | (y & 1) << 1) * 256 + (t >> 8)];
        if (flat) { if (kind != 1 || tiles != 1) { u += m.a; v += m.d; } } else { u = m.x(x + i + 1 + o, y + o); v = m.y(x + i + 1 + o, y + o); }
      }
    }
  }
}
final class Two extends Shade {
  final Shade a, b; final int way;
  Two(Shade a, Shade b, int way) { this.a = a; this.b = b; this.way = way; }
  void fill(int[] to, int x, int y, int w, int h, Mat m, int ink) {
    m = within(m);
    a.fill(to, x, y, w, h, m, ink | 0xff000000);
    int[] o = new int[w * h];
    b.fill(o, x, y, w, h, m, ink | 0xff000000);
    Dots.put(to, 0, w, w, h, o, 0, w, 0, null, 0, 0, null, 0, 0, way, 255, 0);
    if (ink >>> 24 != 255) Dots.change(to, 0, w, w, h, new int[] { (ink >>> 24) + 1 }, 0);
  }
}
final class Shader$Native {
  static void nativeDestructor(int p, int q) { Handles.end(p); }
  static void nativeSetLocalMatrix(int p, int q, int m) { if (p != 0) Shade.of(p).own = m == 0 ? null : new Mat(Mat.of(m)); }
}
final class BitmapShader$Native {
  static int nativeCreate(int b, int x, int y) { return Handles.of(new Tiled(Bits.of(b), x, y)); }
  static int nativePostCreate(int p, int b, int x, int y) { return 0; }
}
final class ComposeShader$Native {
  static int nativeCreate1(int a, int b, int way) { return Handles.of(new Two(Shade.of(a), Shade.of(b), ((Way) Handles.at(way)).way)); }
  static int nativeCreate2(int a, int b, int way) { return Handles.of(new Two(Shade.of(a), Shade.of(b), way)); }
  static int nativePostCreate1(int p, int a, int b, int way) { return 0; }
  static int nativePostCreate2(int p, int a, int b, int way) { return 0; }
}
final class LinearGradient$Native {
  static int nativeCreate1(LinearGradient o, float x0, float y0, float x1, float y1, int[] c, float[] at, int tiles) {
    float dx = x1 - x0, dy = y1 - y0, l = Mat.length(dx, dy), k = l == 0 ? 0 : 1 / l;
    dx *= k; dy *= k;                                            // turned so that it goes to the right, then moved and made one long
    Mat m = Mat.turned(-dy, dx).around(x0, y0);
    m.post(Mat.moved(-x0, -y0)).post(Mat.sized(k, k));
    return Handles.of(new Fade(0, c, at, tiles, m));
  }
  static int nativeCreate2(LinearGradient o, float x0, float y0, float x1, float y1, int a, int b, int tiles) { return nativeCreate1(o, x0, y0, x1, y1, new int[] { a, b }, null, tiles); }
  static int nativePostCreate1(LinearGradient o, int p, float x0, float y0, float x1, float y1, int[] c, float[] at, int tiles) { return 0; }
  static int nativePostCreate2(LinearGradient o, int p, float x0, float y0, float x1, float y1, int a, int b, int tiles) { return 0; }
}
final class RadialGradient$Native {
  static int nativeCreate1(float x, float y, float r, int[] c, float[] at, int tiles) { return Handles.of(new Fade(1, c, at, tiles, new Mat().set(1 / r, 0, -x / r, 0, 1 / r, -y / r))); }
  static int nativeCreate2(float x, float y, float r, int a, int b, int tiles) { return nativeCreate1(x, y, r, new int[] { a, b }, null, tiles); }
  static int nativePostCreate1(int p, float x, float y, float r, int[] c, float[] at, int tiles) { return 0; }
  static int nativePostCreate2(int p, float x, float y, float r, int a, int b, int tiles) { return 0; }
}
final class SweepGradient$Native {
  static int nativeCreate1(float x, float y, int[] c, float[] at) { return Handles.of(new Fade(2, c, at, 0, Mat.moved(-x, -y))); }
  static int nativeCreate2(float x, float y, int a, int b) { return nativeCreate1(x, y, new int[] { a, b }, null); }
  static int nativePostCreate1(int p, float x, float y, int[] c, float[] at) { return 0; }
  static int nativePostCreate2(int p, float x, float y, int a, int b) { return 0; }
}

final class Way { // to join a colour with what is there; kind 0 by a rule of Porter and Duff, 1 only near a colour or away from it, 2 exclusive or with a colour
  final int way, kind, color, near; final boolean at;
  Way(int way, int kind, int color, int near, boolean at) { this.way = way; this.kind = kind; this.color = color; this.near = near; this.at = at; }
  int one(int s, int d) {
    if (kind == 2) return s ^ d ^ color | 0xff000000;
    int far = Math.max(Math.abs((d >> 16 & 255) - (color >> 16 & 255)), Math.max(Math.abs((d >> 8 & 255) - (color >> 8 & 255)), Math.abs((d & 255) - (color & 255))));
    return at == far <= near ? s : d;
  }
}
final class Xfermode$Native { static void finalizer(int p) { Handles.end(p); } }
final class PorterDuffXfermode$Native { static int nativeCreateXfermode(int way) { return way == 3 ? 0 : Handles.of(new Way(way, 0, 0, 0, false)); } }
final class AvoidXfermode$Native { static int nativeCreate(int c, int near, int how) { return Handles.of(new Way(1, 1, c, near, how == 1)); } }
final class PixelXorXfermode$Native { static int nativeCreate(int c) { return Handles.of(new Way(1, 2, c, 0, false)); } }

final class Tint { // what a colour filter does: 1 a matrix, 2 times and plus, 3 a colour is joined to all
  int kind; int[] table; int color, way; boolean keeps() { return kind == 2 || kind == 3 && way == 1 && color >>> 24 == 255 || kind == 1 && table[15] == 0 && table[16] == 0 && table[17] == 0 && table[18] == 65536 && table[19] == 32768; } // it changes nothing about how opaque dots are
  void on(int[] dots, int w, int h) {
    if (kind == 3) {
      int[] o = new int[w * h];
      if (way == 3) { Dots.put(dots, 0, w, w, h, null, 0, 0, color, null, 0, 0, null, 0, 0, 3, 255, 0, 0, 0, 0); return; }
      Arrays.fill(o, color);
      Dots.put(dots, 0, w, w, h, o, 0, w, 0, null, 0, 0, null, 0, 0, way, 255, 0);
    } else Dots.change(dots, 0, w, w, h, table, kind);
  }
  int on(int c) { int[] d = { c }; on(d, 1, 1); return d[0]; }
}
final class ColorFilter$Native { static void finalizer(int p, int q) { Handles.end(p); } }
final class ColorMatrixColorFilter$Native {
  static int nativeColorMatrixFilter(float[] v) { Tint t = new Tint(); t.kind = 1; t.table = new int[20]; for (int k = 0; k < 20; k++) t.table[k] = (int) (v[k] * 65536f) + (k % 5 == 4 ? 32768 : 0); return Handles.of(t); }
  static int nColorMatrixFilter(int p, float[] v) { return 0; }
}
final class LightingColorFilter$Native {
  static int native_CreateLightingFilter(int mul, int add) { Tint t = new Tint(); t.kind = 2; t.table = new int[] { mul, add }; return Handles.of(t); }
  static int nCreateLightingFilter(int p, int mul, int add) { return 0; }
}
final class PorterDuffColorFilter$Native {
  static int native_CreatePorterDuffFilter(int c, int way) { int a = c >>> 24;
    if (way == 0) { c = 0; way = 1; } else if (way == 3) way = a == 0 ? 2 : a == 255 ? 1 : 3;
    if (way == 2 || a == 0 && (way == 4 || way == 8 || way == 9 || way == 11 || way == 12) || a == 255 && way == 6) return 0;
    Tint t = new Tint(); t.kind = 3; t.color = Dots.made(c); t.way = way; return Handles.of(t); }
  static int nCreatePorterDuffFilter(int p, int c, int way) { return 0; }
}

abstract class Effect { // makes another outline of one; it is drawn as the paint says, or, if it says `filled`, filled
  static boolean filled;
  static Effect of(int p) { return p == 0 ? null : (Effect) Handles.at(p); }
  abstract Lines on(Lines p, int style, float wide, int cap);  // null: nothing is changed
}
final class Dash extends Effect {
  final float[] parts; private float all, first; private int start;
  Dash(float[] p, float at) {
    parts = (float[]) p.clone();
    for (int k = 0; k < parts.length; k++) all += parts[k];
    if (!(all > 0) || at != at) { first = -1; return; }
    if (at < 0) { at = -at; if (at > all) at %= all; at = all - at; if (at == all) at = 0; } else if (at >= all) at %= all;
    first = parts[0];
    for (int k = 0; k < parts.length; k++) if (at > parts[k]) at -= parts[k]; else { start = k; first = parts[k] - at; break; }
  }
  Lines on(Lines p, int style, float wide, int cap) {
    if (style == 0 || first < 0) return null;
    float[] a = p.at;
    float x = 0, y = 0, l = 0, nx = 0, ny = 0;
    boolean one = cap == 0 && !(style == 1 && wide == 0) && p.n == 2 && p.kinds[0] == 0 && p.kinds[1] == 1;
    if (one) {
      l = Mat.length(a[2] - a[0], a[3] - a[1]);
      if (l == 0) one = false;
      else { x = (a[2] - a[0]) * (1 / l); y = (a[3] - a[1]) * (1 / l); nx = y * (wide * 0.5f); ny = -x * (wide * 0.5f); filled = true; }
    }
    Lines r = new Lines();
    Measure m = new Measure(p, false);
    float count = 0;
    do {
      boolean skip = m.closed, added = false;
      int k = start;
      count += m.length * (parts.length >> 1) / all;
      if (count > 1000000) return null;
      double d = 0, step = first;
      while (d < m.length) {
        added = false;
        if ((k & 1) == 0 && step > 0 && !skip) {
          added = true;
          float u = (float) d, v = (float) (d + step);
          if (one) {
            if (v > l) v = l;
            float x0 = a[0] + x * u, x1 = a[0] + x * v, y0 = a[1] + y * u, y1 = a[1] + y * v;
            r.move(x0 + nx, y0 + ny); r.line(x1 + nx, y1 + ny); r.line(x1 - nx, y1 - ny); r.line(x0 - nx, y0 - ny);
          } else m.segment(u, v, r, true);
        }
        d += step;
        skip = false;
        if (++k == parts.length) k = 0;
        step = parts[k];
      }
      if (m.closed && (start & 1) == 0 && first > 0) m.segment(0, first, r, !added);
    } while (m.next());
    return r;
  }
}
final class Corner extends Effect { // a corner between two lines becomes a curve
  final float radius;
  Corner(float r) { radius = r; }
  private float dx, dy;                                       // from where a line begins to where its corner has gone over into it
  private boolean step(float ax, float ay, float bx, float by) {
    float l = Mat.length(bx - ax, by - ay);
    boolean more = l > radius * 2;
    float k = more ? radius / l : 0.5f;
    dx = (bx - ax) * k; dy = (by - ay) * k;
    return more;
  }
  Lines on(Lines p, int style, float wide, int cap) {
    if (radius == 0) return null;
    Lines r = new Lines();
    float[] a = p.at;
    int was = -1;
    boolean begun = true;
    float x = 0, y = 0, mx = 0, my = 0, fx = 0, fy = 0, cx = 0, cy = 0;
    for (int k = 0, j = 0; k < p.n; k++) {
      int kind = p.kinds[k], n = Lines.points(kind) * 2;
      if (kind == 0) {
        if (was == 1) r.line(cx, cy);
        x = mx = a[j]; y = my = a[j + 1];
        begun = true;
        for (int i = k + 1; i < p.n && p.kinds[i] != 0; i++) if (p.kinds[i] == 5) { begun = false; break; }
        if (begun) r.move(x, y);
      } else {
        boolean end = kind == 5;
        if (kind == 1 || end && (x != mx || y != my)) {
          float u = end ? mx : a[j], v = end ? my : a[j + 1];
          boolean more = step(x, y, u, v);
          if (!begun) { r.move(mx + dx, my + dy); begun = true; } else r.quad(x, y, x + dx, y + dy);
          if (more) r.line(u - dx, v - dy);
          x = cx = u; y = cy = v;
          if (was == 0) { fx = dx; fy = dy; }
        } else if (!end) {
          if (!begun) { r.move(x, y); begun = true; }
          if (kind == 2) r.quad(a[j], a[j + 1], a[j + 2], a[j + 3]); else r.cubic(a[j], a[j + 1], a[j + 2], a[j + 3], a[j + 4], a[j + 5]);
          x = cx = a[j + n - 2]; y = cy = a[j + n - 1];
          fx = fy = 0;
          if (was == 0) { fx = dx; fy = dy; }
        }
        if (end) { if (fx != 0 || fy != 0) r.quad(cx, cy, cx + fx, cy + fy); r.close(); }
      }
      was = kind;
      j += n;
    }
    return r;
  }
}
final class Rough extends Effect {
  final float step, off;
  Rough(float step, float off) { this.step = step; this.off = off; }
  private int seed;
  private float chance() { seed = seed * 1664525 + 1013904223; return (seed >> 15) / 65536f; }
  Lines on(Lines p, int style, float wide, int cap) {
    Lines r = new Lines();
    Measure m = new Measure(p, style == 0);
    seed = Cover.near(m.length);
    seed ^= seed << 16 | seed >>> 16;
    float[] at = new float[2], way = new float[2];
    do {
      float l = m.length;
      if (step * (style == 0 ? 3 : 2) > l) { m.segment(0, l, r, true); continue; }
      int n = Cover.near(l / step);
      float d = l / n, u = 0;
      if (m.closed) { n--; u += d / 2; }
      for (int k = 0; k <= n; k++) {
        if (k > 0) u += d;
        if (!m.at(u, at, way)) continue;
        float q = chance() * off / Mat.length(way[0], way[1]);
        float x = at[0] + way[1] * q, y = at[1] - way[0] * q;
        if (k == 0) r.move(x, y); else r.line(x, y);
      }
      if (m.closed) r.close();
    } while (m.next());
    return r;
  }
}
final class Stamps extends Effect {
  final Lines shape; final float step, how; private float first;
  Stamps(Lines s, float step, float phase, int how) {
    shape = s; this.step = step; this.how = how;
    if (phase < 0) { phase = -phase; if (phase > step) phase %= step; } else { if (phase > step) phase %= step; phase = step - phase; }
    first = phase >= step ? 0 : phase;
  }
  Lines on(Lines p, int style, float wide, int cap) {
    if (!(step > 0) || shape.n == 0) return null;
    filled = true;
    Lines r = new Lines();
    Measure m = new Measure(p, false);
    float[] at = new float[2], way = new float[2];
    do for (float d = first; d < m.length; d += step) {
      if (how == 2) { bent(m, d, r); continue; }
      if (!m.at(d, at, way)) continue;
      r.add(shape, how == 0 ? Mat.moved(at[0], at[1]) : new Mat().set(way[0], -way[1], at[0], way[1], way[0], at[1]));
    } while (m.next());
    return r;
  }
  private void bent(Measure m, float d, Lines r) { // the stamp itself follows the outline
    float[] a = shape.at, at = new float[2], way = new float[2], q = new float[6];
    float x = 0, y = 0;
    for (int k = 0, j = 0; k < shape.n; k++) {
      int kind = shape.kinds[k], n = Lines.points(kind);
      if (kind == 5) { r.close(); continue; }
      System.arraycopy(a, j, q, 0, n * 2);
      if (kind == 1) { q[2] = q[0]; q[3] = q[1]; q[0] = (x + q[0]) * 0.5f; q[1] = (y + q[1]) * 0.5f; kind = 2; }
      x = a[j + n * 2 - 2]; y = a[j + n * 2 - 1];
      for (int i = 0; i < (kind == 0 ? 2 : kind == 2 ? 4 : 6); i += 2) if (m.at(d + q[i], at, way)) { float v = q[i + 1]; q[i] = -way[1] * v + at[0]; q[i + 1] = way[0] * v + at[1]; }
      if (kind == 0) r.move(q[0], q[1]); else if (kind == 2) r.quad(q[0], q[1], q[2], q[3]); else r.cubic(q[0], q[1], q[2], q[3], q[4], q[5]);
      j += n * 2;
    }
  }
}
final class Both extends Effect { // one after the other, or side by side
  final Effect a, b; final boolean sum;
  Both(Effect a, Effect b, boolean sum) { this.a = a; this.b = b; this.sum = sum; }
  Lines on(Lines p, int style, float wide, int cap) {
    if (!sum) { Lines q = b.on(p, style, wide, cap); return a.on(q == null ? p : q, filled ? 0 : style, wide, cap); }
    Lines q = a.on(p, style, wide, cap), r = b.on(p, style, wide, cap), t = new Lines();
    if (q != null) t.add(q, null);
    if (r != null) t.add(r, null);
    return q == null && r == null ? null : t;
  }
}
final class PathEffect$Native { static void nativeDestructor(int p) { Handles.end(p); } }
final class DashPathEffect$Native { static int nativeCreate(float[] p, float phase) { return Handles.of(new Dash(p, phase)); } }
final class CornerPathEffect$Native { static int nativeCreate(float r) { return Handles.of(new Corner(r)); } }
final class DiscretePathEffect$Native { static int nativeCreate(float step, float off) { return Handles.of(new Rough(step, off)); } }
final class PathDashPathEffect$Native { static int nativeCreate(int p, float step, float phase, int how) { return Handles.of(new Stamps(new Lines(Lines.of(p)), step, phase, how)); } }
final class ComposePathEffect$Native { static int nativeCreate(int a, int b) { return Handles.of(new Both(Effect.of(a), Effect.of(b), false)); } }
final class SumPathEffect$Native { static int nativeCreate(int a, int b) { return Handles.of(new Both(Effect.of(a), Effect.of(b), true)); } }

final class Blur { final float sigma; final int kind; Blur(float r, int k) { sigma = 0.57735f * r + 0.5f; kind = k; } } // 0 normal, 1 solid, 2 outer, 3 inner
final class MaskFilter$Native { static void nativeDestructor(int p) { Handles.end(p); } }
final class BlurMaskFilter$Native { static int nativeConstructor(float r, int kind) { return Handles.of(new Blur(r, kind)); } }
final class EmbossMaskFilter$Native { static int nativeConstructor(float[] way, float ambient, float shine, float r) { return Handles.of(new Blur(r, 1)); } }

// Along an outline: a line or a curve of it is one or more parts, each as long as the line between its ends.
final class Measure {
  private final Lines p; private final boolean force; private int k, j;
  private float[] far = new float[16], at = new float[32]; private int[] of = new int[16], t = new int[16], kinds = new int[16]; private int n, m;
  float length; boolean closed;                               // far: how far a part's end is, of: where its points are, t: how much of the curve that is
  Measure(Lines p, boolean force) { this.p = p == null ? new Lines() : new Lines(p); this.force = force; next(); }
  private void part(int kind, float d, int until) {
    float was = length;
    length += d;
    if (!(length > was)) return;
    if (n == far.length) { far = Arrays.copyOf(far, n * 2); of = Arrays.copyOf(of, n * 2); t = Arrays.copyOf(t, n * 2); kinds = Arrays.copyOf(kinds, n * 2); }
    far[n] = length; of[n] = m - 2; t[n] = until; kinds[n++] = kind;
  }
  private static float most(float x, float y) { return Math.max(Math.abs(x), Math.abs(y)); }
  private void curve(float[] c, int from, int to) {
    int e = c.length - 2;
    boolean bent;
    if (e == 4) bent = most(c[2] * 0.5f - (c[0] + c[4]) * 0.5f * 0.5f, c[3] * 0.5f - (c[1] + c[5]) * 0.5f * 0.5f) > 0.5f;
    else bent = most(Bend.mix(c[0], c[6], 1f / 3) - c[2], Bend.mix(c[1], c[7], 1f / 3) - c[3]) > 0.5f || most(Bend.mix(c[0], c[6], 2f / 3) - c[4], Bend.mix(c[1], c[7], 2f / 3) - c[5]) > 0.5f;
    if (to - from >> 10 == 0 || !bent) { part(e == 4 ? 2 : 4, Mat.length(c[e] - c[0], c[e + 1] - c[1]), to); return; }
    float[] r = new float[14];
    if (e == 4) Bend.half(c, r); else Bend.cutCubic(c, 0, r, 0, 0.5f);
    int half = from + to >> 1;
    curve(Arrays.copyOf(r, e + 2), from, half);
    curve(Arrays.copyOfRange(r, e, e * 2 + 2), half, to);
  }
  private void point(float x, float y) { if (m + 8 > at.length) at = Arrays.copyOf(at, m * 2); at[m++] = x; at[m++] = y; }
  boolean next() {
    n = m = 0;
    closed = force;
    length = 0;
    float[] a = p.at;
    float x = 0, y = 0, sx = 0, sy = 0;
    boolean begun = false, any = false;
    for (; k < p.n; k++) {
      int kind = p.kinds[k], c = Lines.points(kind) * 2;
      if (kind == 0) { if (any) break; m = 0; x = sx = a[j]; y = sy = a[j + 1]; point(x, y); begun = true; j += 2; continue; }
      if (kind == 5) { if (any) { closed = true; line(x, y, sx, sy); x = sx; y = sy; } continue; }
      any = true;
      float was = length;
      if (kind == 1) line(x, y, a[j], a[j + 1]);
      else {
        curve(kind == 2 ? new float[] { x, y, a[j], a[j + 1], a[j + 2], a[j + 3] } : new float[] { x, y, a[j], a[j + 1], a[j + 2], a[j + 3], a[j + 4], a[j + 5] }, 0, 32767);
        if (length > was) for (int i = 0; i < c; i += 2) point(a[j + i], a[j + i + 1]);
      }
      x = a[j + c - 2]; y = a[j + c - 1];
      j += c;
    }
    if (force && any) line(x, y, sx, sy);
    return length > 0;
  }
  private void line(float x, float y, float u, float v) { float was = length; part(1, Mat.length(u - x, v - y), 32767); if (length > was) point(u, v); }
  private float share;                                        // of the curve of the part that `find` found
  private int find(float d) {
    int lo = 0, hi = n - 1;
    while (lo < hi) { int k = lo + hi >> 1; if (far[k] < d) lo = k + 1; else hi = k; }
    float from = 0, start = 0;
    if (lo > 0) { start = far[lo - 1]; if (of[lo - 1] == of[lo]) from = t[lo - 1] * 3.05185e-5f; }
    share = from + (t[lo] * 3.05185e-5f - from) * (d - start) / (far[lo] - start);
    return lo;
  }
  private void place(int k, float t, float[] to, float[] way) {
    int o = of[k];
    float[] a = at;
    for (int i = 0; i < 2; i++, o++) {
      float p = a[o], q = a[o + 2], v, w;
      if (kinds[k] == 1) { v = p + (q - p) * t; w = q - p; }
      else {
        float r = a[o + 4];
        if (kinds[k] == 2) { float A = r - 2 * q + p; v = (A * t + 2 * (q - p)) * t + p; w = 2 * (A * t + (q - p)); }
        else {
          float s = a[o + 6], A = s + 3 * (q - r) - p;
          v = t == 0 ? p : ((A * t + 3 * (r - q - q + p)) * t + 3 * (q - p)) * t + p;
          w = (A * t + 2 * (r - 2 * q + p)) * t + (q - p);
        }
      }
      if (to != null) to[i] = v;
      if (way != null) way[i] = w;
    }
    if (way != null) {
      float l = way[0] * way[0] + way[1] * way[1];
      if (l <= 1f / 4096 * (1f / 4096)) { if (kinds[k] == 1) way[0] = way[1] = 0; return; }
      l = 1 / (float) Math.sqrt(l);
      way[0] *= l; way[1] *= l;
    }
  }
  boolean at(float d, float[] to, float[] way) {
    if (n == 0) return false;
    int k = find(Math.max(0, Math.min(length, d)));
    place(k, share, to, way);
    return true;
  }
  // An outline that lies along this one instead of along a straight line.
  Lines bent(Lines l) {
    Lines r = new Lines();
    float[] q = new float[6], to = new float[2], way = new float[2];
    float px = 0, py = 0;
    for (int i = 0, o = 0; i < l.n; i++) {
      int kind = l.kinds[i], c = Lines.points(kind) * 2;
      if (kind == 5) { r.close(); continue; }
      System.arraycopy(l.at, o, q, 0, c);
      o += c;
      float x = q[c - 2], y = q[c - 1];
      if (kind == 1) { q[2] = x; q[3] = y; q[0] = (px + x) * 0.5f; q[1] = (py + y) * 0.5f; kind = 2; c = 4; } // also a line can become bent
      px = x;
      py = y;
      for (int k = 0; k < c; k += 2) {
        float u = q[k], v = q[k + 1];
        if (!at(u, to, way)) { to[0] = u; to[1] = v; way[0] = way[1] = 0; }
        q[k] = to[0] - way[1] * v;
        q[k + 1] = to[1] + way[0] * v;
      }
      if (kind == 0) r.move(q[0], q[1]); else if (kind == 2) r.quad(q[0], q[1], q[2], q[3]); else r.cubic(q[0], q[1], q[2], q[3], q[4], q[5]);
    }
    return r;
  }
  private void go(int k, float from, float to, Lines r) {
    if (from == to) return;
    int o = of[k], e = kinds[k] == 1 ? 2 : kinds[k] == 2 ? 4 : 6;
    float[] c = Arrays.copyOfRange(at, o, o + e + 2), q = new float[14];
    if (e == 2) { if (to == 1) r.line(c[2], c[3]); else r.line(c[0] + (c[2] - c[0]) * to, c[1] + (c[3] - c[1]) * to); return; }
    if (from != 0) { cut(c, q, from); c = Arrays.copyOfRange(q, e, e * 2 + 2); if (to != 1) to = (to - from) / (1 - from); }
    if (to != 1) { cut(c, q, to); c = q; }
    if (e == 4) r.quad(c[2], c[3], c[4], c[5]); else r.cubic(c[2], c[3], c[4], c[5], c[6], c[7]);
  }
  private static void cut(float[] c, float[] r, float t) { if (c.length == 6) Bend.cutQuad(c, 0, r, 0, t); else Bend.cutCubic(c, 0, r, 0, t); }
  boolean segment(float from, float to, Lines r, boolean move) {
    if (from < 0) from = 0;
    if (to > length) to = length;
    if (from >= to || n == 0) return false;
    int a = find(from);
    float s = share;
    int b = find(to);
    float e = share;
    if (move) { float[] q = new float[2]; place(a, s, q, null); r.move(q[0], q[1]); }
    if (of[a] == of[b]) { go(a, s, e, r); return true; }
    do {
      go(a, s, 1, r);
      int o = of[a];
      do a++; while (of[a] == o);
      s = 0;
    } while (of[a] < of[b]);
    go(a, 0, e, r);
    return true;
  }
}
final class PathMeasure$Native {
  private static Measure[] of(int p) { return (Measure[]) Handles.at(p); }
  static int native_create(int p, boolean force) { return Handles.of(new Measure[] { new Measure(p == 0 ? null : Lines.of(p), force) }); }
  static void native_setPath(int m, int p, boolean force) { of(m)[0] = new Measure(p == 0 ? null : Lines.of(p), force); }
  static float native_getLength(int m) { return of(m)[0].length; }
  static boolean native_getPosTan(int m, float d, float[] at, float[] way) { return of(m)[0].at(d, at, way); }
  static boolean native_getMatrix(int m, float d, int to, int what) {
    float[] at = new float[2], way = new float[2];
    if (!of(m)[0].at(d, at, way)) return false;
    Mat r = Mat.of(to).set(new Mat());
    if ((what & 2) != 0) r.set(Mat.turned(way[1], way[0]));
    if ((what & 1) != 0) r.post(Mat.moved(at[0], at[1]));
    return true;
  }
  static boolean native_getSegment(int m, float from, float to, int p, boolean move) { return of(m)[0].segment(from, to, Lines.of(p), move); }
  static boolean native_isClosed(int m) { return of(m)[0].closed; }
  static boolean native_nextContour(int m) { return of(m)[0].next(); }
  static void native_destroy(int m) { Handles.end(m); }
}

final class Path$Native {
  private static Lines of(int p) { return (Lines) Handles.at(p); }
  static int init1() { return Handles.of(new Lines()); }
  static int init2(int o) { return Handles.of(o == 0 ? new Lines() : new Lines(of(o))); }
  static void native_reset(int p) { of(p).clear(); of(p).rule = 0; }
  static void native_rewind(int p) { of(p).clear(); of(p).rule = 0; }
  static void native_set(int p, int o) { of(p).set(of(o)); }
  static int native_getFillType(int p) { return of(p).rule; }
  static void native_setFillType(int p, int r) { of(p).rule = r; }
  static boolean native_isEmpty(int p) { return of(p).n == 0; }
  static boolean native_isRect(int p, RectF r) { Lines l = of(p); if (l.isRect() == 0) return false; if (r != null) l.bounds(r); return true; }
  static void native_computeBounds(int p, RectF r) { of(p).bounds(r); }
  static void native_incReserve(int p, int n) {}
  static void native_moveTo(int p, float x, float y) { of(p).move(x, y); }
  static void native_rMoveTo(int p, float x, float y) { Lines l = of(p); l.move(l.lastX() + x, l.lastY() + y); }
  static void native_lineTo(int p, float x, float y) { of(p).line(x, y); }
  static void native_rLineTo(int p, float x, float y) { Lines l = of(p); l.line(l.lastX() + x, l.lastY() + y); }
  static void native_quadTo(int p, float a, float b, float c, float d) { of(p).quad(a, b, c, d); }
  static void native_rQuadTo(int p, float a, float b, float c, float d) { Lines l = of(p); float x = l.lastX(), y = l.lastY(); l.quad(x + a, y + b, x + c, y + d); }
  static void native_cubicTo(int p, float a, float b, float c, float d, float e, float f) { of(p).cubic(a, b, c, d, e, f); }
  static void native_rCubicTo(int p, float a, float b, float c, float d, float e, float f) { Lines l = of(p); float x = l.lastX(), y = l.lastY(); l.cubic(x + a, y + b, x + c, y + d, x + e, y + f); }
  static void native_arcTo(int p, RectF r, float a, float s, boolean move) { of(p).arcTo(r, a, s, move); }
  static void native_close(int p) { of(p).close(); }
  static void native_addRect(int p, RectF r, int way) { of(p).rect(r.left, r.top, r.right, r.bottom, way == 0); }
  static void native_addRect(int p, float l, float t, float r, float b, int way) { of(p).rect(l, t, r, b, way == 0); }
  static void native_addOval(int p, RectF r, int way) { of(p).oval(r.left, r.top, r.right, r.bottom, way == 0); }
  static void native_addCircle(int p, float x, float y, float r, int way) { if (r > 0) of(p).oval(x - r, y - r, x + r, y + r, way == 0); }
  static void native_addArc(int p, RectF r, float a, float s) { of(p).addArc(r, a, s); }
  static void native_addRoundRect(int p, RectF r, float x, float y, int way) { of(p).round(r.left, r.top, r.right, r.bottom, x, y, way == 0); }
  static void native_addRoundRect(int p, RectF r, float[] k, int way) { of(p).corners(r.left, r.top, r.right, r.bottom, k, way == 0); }
  static void native_addPath(int p, int o, float x, float y) { of(p).add(of(o), Mat.moved(x, y)); }
  static void native_addPath(int p, int o) { of(p).add(of(o), null); }
  static void native_addPath(int p, int o, int m) { of(p).add(of(o), Mat.of(m)); }
  static void native_offset(int p, float x, float y, int to) { native_transform(p, Mat.moved(x, y), to); }
  static void native_offset(int p, float x, float y) { native_transform(p, Mat.moved(x, y), 0); }
  static void native_setLastPoint(int p, float x, float y) { of(p).setLast(x, y); }
  private static void native_transform(int p, Mat m, int to) { of(to == 0 ? p : to).set(of(p).by(m)); }
  static void native_transform(int p, int m, int to) { native_transform(p, Mat.of(m), to); }
  static void native_transform(int p, int m) { native_transform(p, Mat.of(m), 0); }
  static boolean native_op(int a, int b, int how, int to) { // by dots, not by lines
    RectF r = new RectF(), q = new RectF();
    of(a).bounds(r);
    of(b).bounds(q);
    r.union(q);
    Area in = new Area((int) Math.floor(r.left), (int) Math.floor(r.top), (int) Math.ceil(r.right), (int) Math.ceil(r.bottom)), x = new Area(), y = new Area();
    x.lines(of(a), in);
    y.lines(of(b), in);
    x.join(y, how);
    Lines l = new Lines();
    for (int k = 0; k < x.n * 4; k += 4) l.rect(x.r[k], x.r[k + 1], x.r[k + 2], x.r[k + 3], true);
    of(to).set(l);
    return true;
  }
  static void finalizer(int p) { Handles.end(p); }
}
final class Color$Native {
  static void nativeRGBToHSV(int r, int g, int b, float[] hsv) {
    int lo = Math.min(r, Math.min(g, b)), hi = Math.max(r, Math.max(g, b)), d = hi - lo;
    hsv[2] = hi / 255f;
    if (d == 0) { hsv[0] = hsv[1] = 0; return; }
    hsv[1] = (float) d / hi;
    float h = r == hi ? (float) (g - b) / d : g == hi ? 2 + (float) (b - r) / d : 4 + (float) (r - g) / d;
    h *= 60;
    hsv[0] = h < 0 ? h + 360 : h;
  }
  static int nativeHSVToColor(int a, float[] hsv) {
    float s = Math.max(0, Math.min(1, hsv[1])), v = Math.max(0, Math.min(1, hsv[2]));
    int w = Math.round(v * 255);
    if (Math.abs(s) <= 1f / 4096) return a << 24 | w << 16 | w << 8 | w;
    float h = hsv[0] < 0 || hsv[0] >= 360 ? 0 : hsv[0] / 60;
    int k = (int) h;
    float f = h - k;
    int p = Math.round((1 - s) * v * 255), q = Math.round((1 - s * f) * v * 255), t = Math.round((1 - s * (1 - f)) * v * 255);
    int c = k == 0 ? w << 16 | t << 8 | p : k == 1 ? q << 16 | w << 8 | p : k == 2 ? p << 16 | w << 8 | t : k == 3 ? p << 16 | q << 8 | w : k == 4 ? t << 16 | p << 8 | w : w << 16 | p << 8 | q;
    return a << 24 | c;
  }
}
final class Keys { // of android.graphics.Interpolator
  int values, n; int[] times; float[][] at, bend; float repeat; boolean mirror;
}
final class Interpolator$Native {
  static int nativeConstructor(int values, int n) { Keys k = new Keys(); int p = Handles.of(k); nativeReset(p, values, n); return p; }
  static void nativeDestructor(int p) { Handles.end(p); }
  static void nativeReset(int p, int values, int n) { Keys k = (Keys) Handles.at(p); k.values = values; k.n = n; k.times = new int[n]; k.at = new float[n][]; k.bend = new float[n][]; k.repeat = 1; k.mirror = false; }
  static void nativeSetKeyFrame(int p, int i, int ms, float[] v, float[] b) { Keys k = (Keys) Handles.at(p); k.times[i] = ms; k.at[i] = (float[]) v.clone(); k.bend[i] = b == null ? null : (float[]) b.clone(); }
  static void nativeSetRepeatMirror(int p, float r, boolean m) { Keys k = (Keys) Handles.at(p); k.repeat = r; k.mirror = m; }
  static int nativeTimeToValues(int p, int ms, float[] v) { // 0 between, 1 before the first, 2 after the last
    Keys k = (Keys) Handles.at(p);
    int first = k.times[0], all = k.times[k.n - 1] - first;
    int result = ms < first ? 1 : 0;
    if (all > 0 && ms > first) {
      float turn = (float) (ms - first) / all;
      if (turn >= k.repeat) { result = 2; ms = k.times[k.n - 1]; } else { int w = (int) turn; ms = first + (ms - first) % all; if (k.mirror && (w & 1) == 1) ms = k.times[k.n - 1] - (ms - first); }
    }
    int i = 0;
    while (i < k.n && k.times[i] < ms) i++;
    if (i == 0 || i == k.n) { if (v != null) System.arraycopy(k.at[i == 0 ? 0 : k.n - 1], 0, v, 0, k.values); return result; }
    float t = (float) (ms - k.times[i - 1]) / (k.times[i] - k.times[i - 1]);
    float[] b = k.bend[i - 1];
    if (b != null) { // a curve from 0, 0 to 1, 1 with two points beside it
      float lo = 0, hi = 1;
      for (int c = 0; c < 20; c++) { float m = (lo + hi) / 2, s = 1 - m; if (3 * s * s * m * b[0] + 3 * s * m * m * b[2] + m * m * m < t) lo = m; else hi = m; }
      float s = 1 - lo;
      t = 3 * s * s * lo * b[1] + 3 * s * lo * lo * b[3] + lo * lo * lo;
    }
    if (v != null) for (int c = 0; c < k.values; c++) v[c] = k.at[i - 1][c] + (k.at[i][c] - k.at[i - 1][c]) * t;
    return result;
  }
}
