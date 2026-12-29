// What android.graphics asks of its drawing library about places and outlines: matrices, paths, their outlines when they are drawn with a pen, and how
// much of each dot they cover. Derived from Skia, the drawing library of Android 4.4 (BSD licence, revision in machines/android/about.json).
package android.graphics;

import java.util.Arrays;
import ugm.*;

// A matrix: x' = (a x + b y + c) / (g x + h y + i), y' = (d x + e y + f) / (the same).
final class Mat {
  float a = 1, b, c, d, e = 1, f, g, h, i = 1;
  Mat() {}
  Mat(Mat o) { set(o); }
  Mat set(Mat o) { a = o.a; b = o.b; c = o.c; d = o.d; e = o.e; f = o.f; g = o.g; h = o.h; i = o.i; return this; }
  Mat set(float a, float b, float c, float d, float e, float f) { this.a = a; this.b = b; this.c = c; this.d = d; this.e = e; this.f = f; g = 0; h = 0; i = 1; return this; }
  static Mat of(int p) { return (Mat) Handles.at(p); }
  boolean flat() { return g == 0 && h == 0 && i == 1; }
  boolean straight() { return b == 0 && d == 0 && flat(); }          // it only moves and sizes
  boolean moves() { return a == 1 && e == 1 && straight(); }
  boolean staysRect() { return flat() && (b == 0 && d == 0 && a != 0 && e != 0 || a == 0 && e == 0 && b != 0 && d != 0); }
  Mat to(Mat x, Mat y) { // x times y
    if (x.flat() && y.flat()) {
      if (x.straight() && y.straight()) return set(x.a * y.a, 0, x.a * y.c + x.c, 0, x.e * y.e, x.e * y.f + x.f);
      return set(two(x.a, y.a, x.b, y.d), two(x.a, y.b, x.b, y.e), two(x.a, y.c, x.b, y.f) + x.c, two(x.d, y.a, x.e, y.d), two(x.d, y.b, x.e, y.e), two(x.d, y.c, x.e, y.f) + x.f);
    }
    float p = x.a * y.a + x.b * y.d + x.c * y.g, q = x.a * y.b + x.b * y.e + x.c * y.h, r = x.a * y.c + x.b * y.f + x.c * y.i;
    float s = x.d * y.a + x.e * y.d + x.f * y.g, t = x.d * y.b + x.e * y.e + x.f * y.h, u = x.d * y.c + x.e * y.f + x.f * y.i;
    float v = x.g * y.a + x.h * y.d + x.i * y.g, w = x.g * y.b + x.h * y.e + x.i * y.h, z = x.g * y.c + x.h * y.f + x.i * y.i;
    float k = Math.abs(z) > 1 ? 0.5f : 1;
    a = p * k; b = q * k; c = r * k; d = s * k; e = t * k; f = u * k; g = v * k; h = w * k; i = z * k;
    return this;
  }
  private static float two(float a, float b, float c, float d) { return (float) ((double) a * b + (double) c * d); }
  Mat pre(Mat o) {
    if (o.moves() && flat()) { c += straight() ? a * o.c : a * o.c + b * o.f; f += straight() ? e * o.f : d * o.c + e * o.f; return this; }
    return to(new Mat(this), o);
  }
  Mat post(Mat o) { return to(o, new Mat(this)); }
  static Mat moved(float x, float y) { return new Mat().set(1, 0, x, 0, 1, y); }
  static Mat sized(float x, float y) { return new Mat().set(x, 0, 0, 0, y, 0); }
  static Mat turned(float s, float c) { return new Mat().set(c, -s, 0, s, c, 0); }
  static float near(double v) { float f = (float) v; return Math.abs(f) <= 1f / 4096 ? 0 : f; }
  static Mat turned(float degrees) { double r = degrees * ((float) Math.PI / 180); return turned(near(Math.sin((float) r)), near(Math.cos((float) r))); }
  Mat around(float x, float y) { return new Mat().to(moved(x, y), new Mat().to(this, moved(-x, -y))); }
  Mat inverse() {
    if (straight()) { if (a == 0 || e == 0) return null; float x = 1 / a, y = 1 / e; return new Mat().set(x, 0, -(c * x), 0, y, -(f * y)); }
    double t = (double) a * ((double) e * i - (double) f * h) + (double) b * ((double) f * g - (double) d * i) + (double) c * ((double) d * h - (double) e * g);
    if (Math.abs(t) <= 1.0 / 4096 / 4096 / 4096) return null;
    double k = 1 / t;
    Mat r = new Mat();
    if (flat()) {
      return r.set((float) (e * k), (float) (-b * k), (float) (((double) b * f - (double) e * c) * k), (float) (-d * k), (float) (a * k), (float) (((double) d * c - (double) a * f) * k));
    }
    r.a = (float) (((double) e * i - (double) f * h) * k); r.b = (float) (((double) c * h - (double) b * i) * k); r.c = (float) (((double) b * f - (double) c * e) * k);
    r.d = (float) (((double) f * g - (double) d * i) * k); r.e = (float) (((double) a * i - (double) c * g) * k); r.f = (float) (((double) c * d - (double) a * f) * k);
    r.g = (float) (((double) d * h - (double) e * g) * k); r.h = (float) (((double) b * g - (double) a * h) * k); r.i = (float) (((double) a * e - (double) b * d) * k);
    return r;
  }
  float x(float x, float y) { if (flat()) return b == 0 ? a * x + c : a * x + (b * y + c); float w = g * x + h * y + i; return (a * x + b * y + c) * (w == 0 ? 0 : 1 / w); }
  float y(float x, float y) { if (flat()) return d == 0 ? e * y + f : d * x + (e * y + f); float w = g * x + h * y + i; return (d * x + e * y + f) * (w == 0 ? 0 : 1 / w); }
  void map(float[] to, int at, float[] from, int src, int n) {
    for (int k = 0; k < n; k++, at += 2, src += 2) { float x = from[src]; float y = from[src + 1]; to[at] = x(x, y); to[at + 1] = y(x, y); }
  }
  boolean map(RectF to, RectF r) {
    float x0 = x(r.left, r.top), y0 = y(r.left, r.top), x1 = x(r.right, r.bottom), y1 = y(r.right, r.bottom);
    boolean stays = staysRect();
    if (!stays) {
      float x2 = x(r.right, r.top), y2 = y(r.right, r.top), x3 = x(r.left, r.bottom), y3 = y(r.left, r.bottom);
      to.set(Math.min(Math.min(x0, x1), Math.min(x2, x3)), Math.min(Math.min(y0, y1), Math.min(y2, y3)), Math.max(Math.max(x0, x1), Math.max(x2, x3)), Math.max(Math.max(y0, y1), Math.max(y2, y3)));
      return false;
    }
    to.set(Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1));
    return true;
  }
  float radius(float r) { return (float) Math.sqrt(length(a * r, d * r) * length(b * r, e * r)); }
  static float length(float x, float y) { return (float) Math.sqrt(x * x + y * y); }
  boolean same(Mat o) { return a == o.a && b == o.b && c == o.c && d == o.d && e == o.e && f == o.f && g == o.g && h == o.h && i == o.i; }
}
final class Matrix$Native {
  private static Mat of(int p) { return (Mat) Handles.at(p); }
  static int native_create(int o) { return Handles.of(o == 0 ? new Mat() : new Mat(of(o))); }
  static boolean native_isIdentity(int p) { return of(p).same(new Mat()); }
  static boolean native_rectStaysRect(int p) { return of(p).staysRect(); }
  static void native_reset(int p) { of(p).set(new Mat()); }
  static void native_set(int p, int o) { of(p).set(of(o)); }
  static void native_setTranslate(int p, float x, float y) { of(p).set(Mat.moved(x, y)); }
  static void native_setScale(int p, float x, float y, float u, float v) { of(p).set(x, 0, u - x * u, 0, y, v - y * v); }
  static void native_setScale(int p, float x, float y) { of(p).set(Mat.sized(x, y)); }
  static void native_setRotate(int p, float d, float x, float y) { of(p).set(turn(Mat.turned(d), x, y)); }
  static void native_setRotate(int p, float d) { of(p).set(Mat.turned(d)); }
  private static Mat turn(Mat m, float x, float y) { float s = m.d; float o = 1 - m.a; return m.set(m.a, -s, s * y + o * x, s, m.a, -s * x + o * y); }
  static void native_setSinCos(int p, float s, float c, float x, float y) { of(p).set(turn(Mat.turned(s, c), x, y)); }
  static void native_setSinCos(int p, float s, float c) { of(p).set(Mat.turned(s, c)); }
  static void native_setSkew(int p, float x, float y, float u, float v) { of(p).set(1, x, -x * v, y, 1, -y * u); }
  static void native_setSkew(int p, float x, float y) { of(p).set(1, x, 0, y, 1, 0); }
  static boolean native_setConcat(int p, int a, int b) { of(p).to(new Mat(of(a)), new Mat(of(b))); return true; }
  private static Mat made(int kind, float x, float y, float u, float v) {
    Mat m = new Mat();
    int p = Handles.of(m);
    if (kind == 0) native_setScale(p, x, y, u, v); else if (kind == 1) native_setRotate(p, x, u, v); else native_setSkew(p, x, y, u, v);
    Handles.end(p);
    return m;
  }
  static boolean native_preTranslate(int p, float x, float y) { of(p).pre(Mat.moved(x, y)); return true; }
  static boolean native_preScale(int p, float x, float y, float u, float v) { of(p).pre(made(0, x, y, u, v)); return true; }
  static boolean native_preScale(int p, float x, float y) { of(p).pre(Mat.sized(x, y)); return true; }
  static boolean native_preRotate(int p, float d, float u, float v) { of(p).pre(made(1, d, 0, u, v)); return true; }
  static boolean native_preRotate(int p, float d) { of(p).pre(Mat.turned(d)); return true; }
  static boolean native_preSkew(int p, float x, float y, float u, float v) { of(p).pre(made(2, x, y, u, v)); return true; }
  static boolean native_preSkew(int p, float x, float y) { of(p).pre(made(2, x, y, 0, 0)); return true; }
  static boolean native_preConcat(int p, int o) { of(p).pre(new Mat(of(o))); return true; }
  static boolean native_postTranslate(int p, float x, float y) { of(p).post(Mat.moved(x, y)); return true; }
  static boolean native_postScale(int p, float x, float y, float u, float v) { of(p).post(made(0, x, y, u, v)); return true; }
  static boolean native_postScale(int p, float x, float y) { of(p).post(Mat.sized(x, y)); return true; }
  static boolean native_postRotate(int p, float d, float u, float v) { of(p).post(made(1, d, 0, u, v)); return true; }
  static boolean native_postRotate(int p, float d) { of(p).post(Mat.turned(d)); return true; }
  static boolean native_postSkew(int p, float x, float y, float u, float v) { of(p).post(made(2, x, y, u, v)); return true; }
  static boolean native_postSkew(int p, float x, float y) { of(p).post(made(2, x, y, 0, 0)); return true; }
  static boolean native_postConcat(int p, int o) { of(p).post(new Mat(of(o))); return true; }
  static boolean native_setRectToRect(int p, RectF from, RectF to, int how) {
    if (from.isEmpty()) { of(p).set(new Mat()); return false; }
    if (to.isEmpty()) { of(p).set(0, 0, 0, 0, 0, 0); return true; }
    float sx = to.width() / from.width();
    float sy = to.height() / from.height();
    boolean wide = false;
    if (how != 0) if (sx > sy) { wide = true; sx = sy; } else sy = sx;
    float x = to.left - from.left * sx;
    float y = to.top - from.top * sy;
    if (how == 2 || how == 3) {
      float left = wide ? to.width() - from.width() * sy : to.height() - from.height() * sy;
      if (how == 2) left /= 2;
      if (wide) x += left; else y += left;
    }
    of(p).set(sx, 0, x, 0, sy, y);
    return true;
  }
  static boolean native_setPolyToPoly(int p, float[] from, int fi, float[] to, int ti, int n) { // the equations of n points, solved
    if (n == 0) { of(p).set(new Mat()); return true; }
    if (n == 1) { of(p).set(Mat.moved(to[ti] - from[fi], to[ti + 1] - from[fi + 1])); return true; }
    Mat a = square(from, fi, n);
    Mat b = square(to, ti, n);
    if (a == null || b == null) return false;
    a = a.inverse();
    if (a == null) return false;
    of(p).to(b, a);
    return true;
  }
  private static Mat square(float[] v, int k, int n) { // from the square between 0, 0 and 1, 1 to n points
    float x0 = v[k], y0 = v[k + 1], x1 = v[k + 2], y1 = v[k + 3];
    if (n == 2) return new Mat().set(y1 - y0, x1 - x0, x0, x0 - x1, y1 - y0, y0);
    float x2 = v[k + 4], y2 = v[k + 5];
    if (n == 3) return new Mat().set(x2 - x0, x1 - x0, x0, y2 - y0, y1 - y0, y0);
    double x3 = v[k + 6], y3 = v[k + 7];
    double dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3;
    double t = dx1 * dy2 - dx2 * dy1;
    if (t == 0) return null;
    Mat m = new Mat();
    double g = (sx * dy2 - dx2 * sy) / t, h = (dx1 * sy - sx * dy1) / t;
    m.a = (float) (x1 - x0 + g * x1); m.b = (float) (x3 - x0 + h * x3); m.c = x0;
    m.d = (float) (y1 - y0 + g * y1); m.e = (float) (y3 - y0 + h * y3); m.f = y0;
    m.g = (float) g; m.h = (float) h;
    return m;
  }
  static boolean native_invert(int p, int to) { Mat m = of(p).inverse(); if (m != null && to != 0) of(to).set(m); return m != null; }
  static void native_mapPoints(int p, float[] to, int at, float[] from, int src, int n, boolean points) {
    Mat m = of(p);
    if (points) { m.map(to, at, from, src, n); return; }
    for (int k = 0; k < n; k++, at += 2, src += 2) {
      float x = from[src], y = from[src + 1];
      to[at] = m.x(x, y) - m.x(0, 0);
      to[at + 1] = m.y(x, y) - m.y(0, 0);
      if (m.flat()) { to[at] = m.a * x + m.b * y; to[at + 1] = m.d * x + m.e * y; }
    }
  }
  static boolean native_mapRect(int p, RectF to, RectF from) { return of(p).map(to, from); }
  static float native_mapRadius(int p, float r) { return of(p).radius(r); }
  static void native_getValues(int p, float[] v) { Mat m = of(p); v[0] = m.a; v[1] = m.b; v[2] = m.c; v[3] = m.d; v[4] = m.e; v[5] = m.f; v[6] = m.g; v[7] = m.h; v[8] = m.i; }
  static void native_setValues(int p, float[] v) { Mat m = of(p); m.a = v[0]; m.b = v[1]; m.c = v[2]; m.d = v[3]; m.e = v[4]; m.f = v[5]; m.g = v[6]; m.h = v[7]; m.i = v[8]; }
  static boolean native_equals(int p, int o) { return of(p).same(of(o)); }
  static void finalizer(int p) { Handles.end(p); }
}

// An outline: parts, each a kind and its points. Kinds: 0 begin, 1 line, 2 curve with one point beside it, 4 with two, 5 close.
final class Lines {
  byte[] kinds = new byte[8]; int n;
  float[] at = new float[32]; int m;
  int rule;                                 // 0 what is wound around, 1 even and odd; 2 more: what is outside
  float x0, y0; boolean open;               // where the part began; whether it goes on
  Lines() {}
  Lines(Lines o) { set(o); }
  static Lines of(int p) { return (Lines) Handles.at(p); }
  void set(Lines o) { kinds = (byte[]) o.kinds.clone(); n = o.n; at = (float[]) o.at.clone(); m = o.m; rule = o.rule; x0 = o.x0; y0 = o.y0; open = o.open; }
  void clear() { n = 0; m = 0; x0 = 0; y0 = 0; open = false; }
  private void add(int kind, int points) {
    if (n == kinds.length) kinds = Arrays.copyOf(kinds, n * 2);
    if (m + points * 2 > at.length) at = Arrays.copyOf(at, at.length * 2 + points * 2);
    kinds[n++] = (byte) kind;
  }
  private void put(float x, float y) { at[m++] = x; at[m++] = y; }
  float lastX() { return m == 0 ? 0 : at[m - 2]; }
  float lastY() { return m == 0 ? 0 : at[m - 1]; }
  void setLast(float x, float y) { if (m == 0) move(x, y); else { at[m - 2] = x; at[m - 1] = y; } }
  void move(float x, float y) { if (n > 0 && kinds[n - 1] == 0) { at[m - 2] = x; at[m - 1] = y; } else { add(0, 1); put(x, y); } x0 = x; y0 = y; open = true; }
  private void begin() { if (!open) move(x0, y0); }
  void line(float x, float y) { begin(); add(1, 1); put(x, y); }
  void quad(float x1, float y1, float x, float y) { begin(); add(2, 2); put(x1, y1); put(x, y); }
  void cubic(float x1, float y1, float x2, float y2, float x, float y) { begin(); add(4, 3); put(x1, y1); put(x2, y2); put(x, y); }
  void close() { if (n > 0 && kinds[n - 1] != 5) add(5, 0); open = false; }
  static int points(int kind) { return kind == 0 || kind == 1 ? 1 : kind == 2 ? 2 : kind == 4 ? 3 : 0; }

  void rect(float l, float t, float r, float b, boolean clockwise) {
    move(l, t);
    if (clockwise) { line(r, t); line(r, b); line(l, b); } else { line(l, b); line(r, b); line(r, t); }
    close();
  }
  private static final float TAN8 = 0.414213562f, ROOT = 0.707106781f, ARC = (1.41421356f - 1) * 4 / 3;
  void oval(float L, float T, float R, float B, boolean clockwise) {
    float cx = (L + R) * 0.5f, cy = (T + B) * 0.5f, rx = (R - L) * 0.5f, ry = (B - T) * 0.5f;
    float sx = rx * TAN8, sy = ry * TAN8, mx = rx * ROOT, my = ry * ROOT;
    move(R, cy);
    if (!clockwise) {
      quad(R, cy - sy, cx + mx, cy - my); quad(cx + sx, T, cx, T); quad(cx - sx, T, cx - mx, cy - my); quad(L, cy - sy, L, cy);
      quad(L, cy + sy, cx - mx, cy + my); quad(cx - sx, B, cx, B); quad(cx + sx, B, cx + mx, cy + my); quad(R, cy + sy, R, cy);
    } else {
      quad(R, cy + sy, cx + mx, cy + my); quad(cx + sx, B, cx, B); quad(cx - sx, B, cx - mx, cy + my); quad(L, cy + sy, L, cy);
      quad(L, cy - sy, cx - mx, cy - my); quad(cx - sx, T, cx, T); quad(cx + sx, T, cx + mx, cy - my); quad(R, cy - sy, R, cy);
    }
    close();
  }
  void round(float l, float t, float r, float b, float rx, float ry, boolean clockwise) {
    float w = r - l, h = b - t, hw = w * 0.5f, hh = h * 0.5f;
    if (hw <= 0 || hh <= 0) return;
    if (rx <= 0 || ry <= 0) { rect(l, t, r, b, clockwise); return; }
    boolean noAcross = rx >= hw, noDown = ry >= hh;
    if (noAcross && noDown) { oval(l, t, r, b, clockwise); return; }
    if (noAcross) rx = hw; else if (noDown) ry = hh;
    corners(l, t, r, b, new float[] { rx, ry, rx, ry, rx, ry, rx, ry }, clockwise);
  }
  void corners(float l, float t, float r, float b, float[] k, boolean clockwise) { // each corner its own: left above, right above, right below, left below
    float[] c = (float[]) k.clone();
    float s = 1;
    s = fit(s, r - l, c[0], c[2]); s = fit(s, b - t, c[3], c[5]); s = fit(s, r - l, c[4], c[6]); s = fit(s, b - t, c[7], c[1]);
    for (int i = 0; i < 8; i++) c[i] *= s;
    move(r - c[2], t);
    if (clockwise) {
      if (c[2] > 0) cubic(r - c[2] + c[2] * ARC, t, r, t + c[3] - c[3] * ARC, r, t + c[3]);
      line(r, b - c[5]);
      if (c[4] > 0) cubic(r, b - c[5] + c[5] * ARC, r - c[4] + c[4] * ARC, b, r - c[4], b);
      line(l + c[6], b);
      if (c[6] > 0) cubic(l + c[6] - c[6] * ARC, b, l, b - c[7] + c[7] * ARC, l, b - c[7]);
      line(l, t + c[1]);
      if (c[0] > 0) cubic(l, t + c[1] - c[1] * ARC, l + c[0] - c[0] * ARC, t, l + c[0], t);
      line(r - c[2], t);
    } else {
      line(l + c[0], t);
      if (c[0] > 0) cubic(l + c[0] - c[0] * ARC, t, l, t + c[1] - c[1] * ARC, l, t + c[1]);
      line(l, b - c[7]);
      if (c[6] > 0) cubic(l, b - c[7] + c[7] * ARC, l + c[6] - c[6] * ARC, b, l + c[6], b);
      line(r - c[4], b);
      if (c[4] > 0) cubic(r - c[4] + c[4] * ARC, b, r, b - c[5] + c[5] * ARC, r, b - c[5]);
      line(r, t + c[3]);
      if (c[2] > 0) cubic(r, t + c[3] - c[3] * ARC, r - c[2] + c[2] * ARC, t, r - c[2], t);
    }
    close();
  }
  private static float fit(float s, float side, float a, float b) { return a + b > side ? Math.min(s, side / (a + b)) : s; }

  private static final float QROOT = 0.7072f;
  private static final float[] CIRCLE = { 1, 0, 1, TAN8, QROOT, QROOT, TAN8, 1, 0, 1, -TAN8, 1, -QROOT, QROOT, -1, TAN8, -1, 0, -1, -TAN8, -QROOT, -QROOT, -TAN8, -1, 0, -1, TAN8, -1, QROOT, -QROOT, 1, -TAN8, 1, 0 };
  // The curves of an arc between two directions, moved by a matrix; the first point first.
  static float[] arc(float ux, float uy, float vx, float vy, boolean clockwise, Mat user) {
    float x = ux * vx + uy * vy, y = ux * vy - uy * vx;
    float ax = Math.abs(x), ay = Math.abs(y);
    float[] p = new float[40];
    int count;
    if (ay <= 1f / 4096 && x > 0 && (y >= 0 && clockwise || y <= 0 && !clockwise)) { p[0] = 1; count = 1; } else {
      if (!clockwise) y = -y;
      int oct = 0;
      boolean same = true;
      if (y == 0) oct = 4; else if (x == 0) oct = y > 0 ? 2 : 6; else {
        if (y < 0) oct += 4;
        if (x < 0 != y < 0) { oct += 2; same = false; }
        if (ax < ay == same) oct += 1;
      }
      int whole = oct << 1;
      System.arraycopy(CIRCLE, 0, p, 0, (whole + 1) * 2);
      if (oct < 8 && cut(whole * 2, x, y, p)) whole += 2;
      count = whole + 1;
    }
    Mat m = Mat.turned(uy, ux);
    if (!clockwise) m.pre(Mat.sized(1, -1));
    if (user != null) m.post(user);
    float[] r = new float[count * 2];
    m.map(r, 0, p, 0, count);
    return r;
  }
  private static boolean cut(int k, float x, float y, float[] p) { // the part of a curve of the circle that ends at x, y
    float x0 = CIRCLE[k], y0 = CIRCLE[k + 1], x1 = CIRCLE[k + 2], y1 = CIRCLE[k + 3], x2 = CIRCLE[k + 4], y2 = CIRCLE[k + 5];
    float t = part(x0, y0, x1, y1, x2, y2, x, y);
    if (t > 0) { p[k + 2] = x0 + (x1 - x0) * t; p[k + 3] = y0 + (y1 - y0) * t; p[k + 4] = x; p[k + 5] = y; return true; }
    float[] b = Math.abs(x) < Math.abs(y) ? new float[] { x0, x1, x2, x } : new float[] { y0, y1, y2, y };
    if (b[0] < b[2] && b[3] > b[1] || b[0] > b[2] && b[3] < b[1]) { p[k + 2] = x1; p[k + 3] = y1; p[k + 4] = x; p[k + 5] = y; return true; }
    return false;
  }
  private static float part(float x0, float y0, float x1, float y1, float x2, float y2, float x, float y) {
    float[] t = new float[2];
    int n = Math.abs(x) < Math.abs(y) ? Bend.roots(x0 - x1 * 2 + x2, 2 * (x1 - x0), x0 - x, t) : Bend.roots(y0 - y1 * 2 + y2, 2 * (y1 - y0), y0 - y, t);
    return n > 0 ? t[0] : 0;
  }
  private static float[] arcOf(RectF o, float start, float sweep) {
    float cx = (o.left + o.right) * 0.5f, cy = (o.top + o.bottom) * 0.5f;
    if (sweep == 0 && (start == 0 || start == 360)) return new float[] { o.right, cy };
    if (o.width() == 0 && o.height() == 0) return new float[] { o.right, o.top };
    float r0 = start * ((float) Math.PI / 180), r1 = (start + sweep) * ((float) Math.PI / 180);
    float ux = Mat.near(Math.cos(r0)), uy = Mat.near(Math.sin(r0)), vx = Mat.near(Math.cos(r1)), vy = Mat.near(Math.sin(r1));
    float w = Math.abs(sweep);
    if (ux == vx && uy == vy && w < 360 && w > 359) {
      float d = sweep < 0 ? -1f / 512 : 1f / 512;
      do { r1 -= d; vx = Mat.near(Math.cos(r1)); vy = Mat.near(Math.sin(r1)); } while (ux == vx && uy == vy);
    }
    return arc(ux, uy, vx, vy, sweep > 0, new Mat().set(o.width() * 0.5f, 0, cx, 0, o.height() * 0.5f, cy));
  }
  void arcTo(RectF o, float start, float sweep, boolean fresh) {
    if (o.width() < 0 || o.height() < 0) return;
    float[] p = arcOf(o, start, sweep);
    if (n == 0) fresh = true;
    if (fresh) move(p[0], p[1]); else line(p[0], p[1]);
    for (int k = 2; k < p.length; k += 4) quad(p[k], p[k + 1], p[k + 2], p[k + 3]);
  }
  void addArc(RectF o, float start, float sweep) {
    if (o.isEmpty() || sweep == 0) return;
    if (sweep >= 360 || sweep <= -360) { oval(o.left, o.top, o.right, o.bottom, sweep > 0); return; }
    arcTo(o, start, sweep, true);
  }

  void add(Lines o, Mat by) {
    if (o == this) o = new Lines(o);
    float[] p = o.at;
    if (by != null) { p = new float[o.m]; by.map(p, 0, o.at, 0, o.m / 2); }
    for (int k = 0, j = 0; k < o.n; k++) {
      switch (o.kinds[k]) {
        case 0: move(p[j], p[j + 1]); break;
        case 1: line(p[j], p[j + 1]); break;
        case 2: quad(p[j], p[j + 1], p[j + 2], p[j + 3]); break;
        case 4: cubic(p[j], p[j + 1], p[j + 2], p[j + 3], p[j + 4], p[j + 5]); break;
        default: close();
      }
      j += points(o.kinds[k]) * 2;
    }
  }
  void backTo(Lines o) { // the last part of another, from its end to its beginning, goes on here
    int j = o.m;
    for (int k = o.n - 1; k >= 0; k--) {
      int kind = o.kinds[k];
      if (kind == 0) return;
      j -= points(kind) * 2;
      float[] p = o.at;
      if (kind == 1) line(p[j - 2], p[j - 1]);
      else if (kind == 2) quad(p[j], p[j + 1], p[j - 2], p[j - 1]);
      else if (kind == 4) cubic(p[j + 2], p[j + 3], p[j], p[j + 1], p[j - 2], p[j - 1]);
    }
  }
  Lines by(Mat x) {
    Lines r = new Lines(this);
    x.map(r.at, 0, at, 0, m / 2);
    r.x0 = x.x(x0, y0); r.y0 = x.y(x0, y0);
    return r;
  }
  void bounds(RectF r) {
    if (m == 0) { r.set(0, 0, 0, 0); return; }
    float a = at[0], b = at[1], c = a, d = b;
    for (int k = 2; k < m; k += 2) { a = Math.min(a, at[k]); c = Math.max(c, at[k]); b = Math.min(b, at[k + 1]); d = Math.max(d, at[k + 1]); }
    r.set(a, b, c, d);
  }
  // Whether it is one rectangle whose sides are upright: 1 clockwise, -1 the other way, 0 no.
  int isRect() {
    if (n < 5 || kinds[0] != 0) return 0;
    int last = kinds[n - 1] == 5 ? n - 1 : n;
    if (last < 4 || last > 5 || kinds[n - 1] != 5 && last != 5) return 0;
    for (int k = 1; k < last; k++) if (kinds[k] != 1) return 0;
    float[] p = at;
    if (last == 5 && (p[8] != p[0] || p[9] != p[1])) return 0;
    boolean across = p[1] == p[3] && p[2] == p[4] && p[5] == p[7] && p[6] == p[0];
    boolean down = p[0] == p[2] && p[3] == p[5] && p[4] == p[6] && p[7] == p[1];
    if (!across && !down) return 0;
    float w = p[4] - p[0], h = p[5] - p[1];
    return (w > 0 == h > 0) == across ? 1 : -1;
  }
}

// Numbers of curves.
final class Bend {
  static float unit(float a, float b) { // a / b if it is between 0 and 1, both left out
    if (a < 0) { a = -a; b = -b; }
    if (b == 0 || a == 0 || a >= b) return 0;
    float r = a / b;
    return r != r || r == 0 ? 0 : r;
  }
  static int roots(float a, float b, float c, float[] r) {
    if (a == 0) { r[0] = unit(-c, b); return r[0] != 0 ? 1 : 0; }
    float k = b * b - 4 * a * c;
    if (k < 0 || k != k) return 0;
    k = (float) Math.sqrt(k);
    float q = b < 0 ? -(b - k) / 2 : -(b + k) / 2;
    int n = 0;
    float t = unit(q, a);
    if (t != 0) r[n++] = t;
    t = unit(c, q);
    if (t != 0) r[n++] = t;
    if (n == 2) { if (r[0] > r[1]) { t = r[0]; r[0] = r[1]; r[1] = t; } else if (r[0] == r[1]) n--; }
    return n;
  }
  static float mix(float a, float b, float t) { return a + (b - a) * t; }
  static void cutQuad(float[] p, int i, float[] r, int o, float t) {
    float x0 = p[i], y0 = p[i + 1], x1 = p[i + 2], y1 = p[i + 3], x2 = p[i + 4], y2 = p[i + 5];
    float ax = mix(x0, x1, t), ay = mix(y0, y1, t), bx = mix(x1, x2, t), by = mix(y1, y2, t);
    r[o] = x0; r[o + 1] = y0; r[o + 2] = ax; r[o + 3] = ay; r[o + 4] = mix(ax, bx, t); r[o + 5] = mix(ay, by, t); r[o + 6] = bx; r[o + 7] = by; r[o + 8] = x2; r[o + 9] = y2;
  }
  static void half(float[] p, float[] r) {
    for (int k = 0; k < 2; k++) {
      float a = (p[k] + p[k + 2]) * 0.5f, b = (p[k + 2] + p[k + 4]) * 0.5f;
      r[k] = p[k]; r[k + 2] = a; r[k + 4] = (a + b) * 0.5f; r[k + 6] = b; r[k + 8] = p[k + 4];
    }
  }
  static void cutCubic(float[] p, int i, float[] r, int o, float t) {
    float x0 = p[i], y0 = p[i + 1], x1 = p[i + 2], y1 = p[i + 3], x2 = p[i + 4], y2 = p[i + 5], x3 = p[i + 6], y3 = p[i + 7];
    float ax = mix(x0, x1, t), ay = mix(y0, y1, t), bx = mix(x1, x2, t), by = mix(y1, y2, t), cx = mix(x2, x3, t), cy = mix(y2, y3, t);
    float dx = mix(ax, bx, t), dy = mix(ay, by, t), ex = mix(bx, cx, t), ey = mix(by, cy, t);
    r[o] = x0; r[o + 1] = y0; r[o + 2] = ax; r[o + 3] = ay; r[o + 4] = dx; r[o + 5] = dy; r[o + 6] = mix(dx, ex, t); r[o + 7] = mix(dy, ey, t);
    r[o + 8] = ex; r[o + 9] = ey; r[o + 10] = cx; r[o + 11] = cy; r[o + 12] = x3; r[o + 13] = y3;
  }
  // Where a cubic curve bends most, among 0 to 1, both left out.
  static int bends(float[] p, int k, float[] t) {
    float[] c = new float[4], d = new float[4];
    slopes(p, k, c);
    slopes(p, k + 1, d);
    for (int i = 0; i < 4; i++) c[i] += d[i];
    float[] r = new float[3];
    int n = cubicRoots(c, r);
    int m = 0;
    for (int i = 0; i < n; i++) if (r[i] > 0 && r[i] < 1) t[m++] = r[i];
    return m;
  }
  private static void slopes(float[] s, int k, float[] r) {
    float a = s[k + 2] - s[k], b = s[k + 4] - 2 * s[k + 2] + s[k], c = s[k + 6] + 3 * (s[k + 2] - s[k + 4]) - s[k];
    r[0] = c * c; r[1] = 3 * b * c; r[2] = 2 * b * b + c * a; r[3] = a * b;
  }
  private static int cubicRoots(float[] k, float[] r) {
    if (Math.abs(k[0]) <= 1f / 4096) return roots(k[1], k[2], k[3], r);
    float v = 1 / k[0], a = k[1] * v, b = k[2] * v, c = k[3] * v;
    float q = (a * a - b * 3) / 9, R = (2 * a * a * a - 9 * a * b + 27 * c) / 54;
    float q3 = q * q * q, d = R * R - q3, a3 = a / 3;
    if (d < 0) {
      float w = (float) Math.acos(R / Math.sqrt(q3)), s = -2 * (float) Math.sqrt(q);
      int n = 0;
      for (int i = 0; i < 3; i++) {
        float t = pin(s * (float) Math.cos((w + (i == 0 ? 0 : i == 1 ? 2 : -2) * (float) Math.PI) / 3) - a3);
        int j = n;
        while (j > 0 && r[j - 1] > t) j--;
        if (j > 0 && r[j - 1] == t || j < n && r[j] == t) continue;
        for (int x = n; x > j; x--) r[x] = r[x - 1];
        r[j] = t;
        n++;
      }
      return n;
    }
    float A = (float) Math.cbrt(Math.abs(R) + (float) Math.sqrt(d));
    if (R > 0) A = -A;
    if (A != 0) A += q / A;
    r[0] = pin(A - a3);
    return 1;
  }
  private static float pin(float t) { return t < 0 ? 0 : t > 1 ? 1 : t; }
}

// The outline of what a pen of some width draws along another one.
final class Pen {
  private final float radius, sharp; private final int cap, join;
  private float n0x, n0y, u0x, u0y, nx, ny, ux, uy;   // the first normal, for the radius and for 1, and the last one
  private float fx, fy, px, py, ox, oy;               // the first point, the last one, and the first of the outer side
  private int count = -1; private boolean wasLine;
  private Lines inner = new Lines(), outer = new Lines(), more = new Lines();
  private Pen(float radius, float miter, int cap, int join) {
    this.radius = radius;
    if (join == 0 && miter <= 1) join = 2;
    sharp = join == 0 ? 1 / miter : 0;
    this.cap = cap;
    this.join = join;
  }
  static Lines stroke(Lines p, float width, float miter, int cap, int join, boolean fill) {
    float radius = width * 0.5f;
    if (radius <= 0) return new Lines();
    int way = p.isRect();
    Lines r;
    if (way != 0) r = rect(p, width, miter, join, fill, way); else {
      Pen s = new Pen(radius, miter, cap, join);
      s.follow(p);
      r = s.outer;
    }
    if (fill && way == 0) r.add(left(p) ? back(p) : p, null);
    r.rule = p.rule & 2;
    return r;
  }
  private static Lines rect(Lines p, float width, float miter, int join, boolean fill, int way) {
    RectF r = new RectF();
    p.bounds(r);
    float k = width * 0.5f;
    Lines o = new Lines();
    if (join == 0 && miter < 1.41421356f) join = 2;
    boolean cw = way > 0;
    float l = r.left - k, t = r.top - k, R = r.right + k, b = r.bottom + k;
    if (join == 0) o.rect(l, t, R, b, cw);
    else if (join == 1) o.round(l, t, R, b, k, k, cw);
    else {
      float[] q = { r.left, t, r.right, t, R, r.top, R, r.bottom, r.right, b, r.left, b, l, r.bottom, l, r.top };
      for (int i = 0; i < 8; i++) { int j = cw ? i : 7 - i; if (i == 0) o.move(q[j * 2], q[j * 2 + 1]); else o.line(q[j * 2], q[j * 2 + 1]); }
      o.close();
    }
    if (width < Math.min(r.width(), r.height()) && !fill) o.rect(r.left + k, r.top + k, r.right - k, r.bottom - k, !cw);
    return o;
  }
  // Does an outline go round against the clock? What its lowest part does decides.
  private static boolean left(Lines p) {
    float[] a = p.at;
    RectF q = new RectF();
    p.bounds(q);
    float low = q.top, most = 0;
    for (int k = 0, j = 0; k < p.n;) {
      int n = 0, o = j;
      do n += Lines.points(p.kinds[k]); while (++k < p.n && p.kinds[k] != 0);
      j += n * 2;
      if (n < 3) continue;
      int i = 0;
      for (int c = 1; c < n; c++) if (a[o + c * 2 + 1] > a[o + i * 2 + 1]) i = c;
      float y = a[o + i * 2 + 1], cross = 0;
      if (y < low) continue;
      int from = i, to = i;
      if (a[o + (i + 1) % n * 2 + 1] == y) for (int c = i + 1; c < n && a[o + c * 2 + 1] == y; c++) { float x = a[o + c * 2]; if (x < a[o + from * 2]) from = c; else if (x > a[o + to * 2]) to = c; }
      if (from != to) cross = from - to;
      else {
        int u = other(a, o, i, n, n - 1), v = other(a, o, i, n, 1);
        if (u == i) continue;
        float ux = a[o + u * 2], uy = a[o + u * 2 + 1], x = a[o + i * 2], vx = a[o + v * 2], vy = a[o + v * 2 + 1];
        cross = (x - ux) * (vy - uy) - (y - uy) * (vx - ux);
        if (cross == 0) cross = (float) (((double) x - ux) * ((double) vy - uy) - ((double) y - uy) * ((double) vx - ux));
        if (cross == 0 && uy == y && vy == y) cross = x - vx;
      }
      if (cross != 0) { low = y; most = cross; }
    }
    return most < 0;
  }
  private static int other(float[] a, int o, int i, int n, int step) {
    int k = i;
    do k = (k + step) % n; while (k != i && a[o + k * 2] == a[o + i * 2] && a[o + k * 2 + 1] == a[o + i * 2 + 1]);
    return k;
  }
  private static Lines back(Lines p) { // the other way round
    Lines r = new Lines();
    float[] a = p.at;
    int j = 0;
    for (int k = 0; k < p.n; k++) j += Lines.points(p.kinds[k]) * 2;
    boolean move = true, close = false;
    for (int k = p.n - 1; k >= 0; k--) {
      int kind = p.kinds[k];
      if (move) { j -= 2; r.move(a[j], a[j + 1]); move = false; }
      j -= Lines.points(kind) * 2;
      if (kind == 0) { if (close) r.close(); close = false; move = true; j += 2; }
      else if (kind == 1) r.line(a[j], a[j + 1]);
      else if (kind == 2) r.quad(a[j + 2], a[j + 3], a[j], a[j + 1]);
      else if (kind == 4) r.cubic(a[j + 4], a[j + 5], a[j + 2], a[j + 3], a[j], a[j + 1]);
      else close = true;
    }
    return r;
  }
  private void follow(Lines p) {
    float[] a = p.at;
    boolean line = false;
    int j = 0;
    float sx = 0, sy = 0;
    boolean begun = false;
    for (int k = 0; k < p.n; k++) {
      switch (p.kinds[k]) {
        case 0: sx = a[j]; sy = a[j + 1]; move(sx, sy); begun = true; break;
        case 1: line(a[j], a[j + 1]); line = true; break;
        case 2: quad(a[j], a[j + 1], a[j + 2], a[j + 3]); line = false; break;
        case 4: cubic(a[j], a[j + 1], a[j + 2], a[j + 3], a[j + 4], a[j + 5]); line = false; break;
        default:
          if (px != sx || py != sy) { line(sx, sy); line = true; }
          finish(true, line);
      }
      j += Lines.points(p.kinds[k]) * 2;
    }
    finish(false, line);
    outer.add(more, null);
  }
  private static boolean same(float ax, float ay, float bx, float by) { return !norm(bx - ax, by - ay); }
  private static float vx, vy; // the answer of `norm`: the direction, one long
  private static boolean norm(float x, float y) {
    float l = x * x + y * y;
    if (!(l > (1f / 4096) * (1f / 4096))) return false;
    l = l <= Float.MAX_VALUE ? 1 / (float) Math.sqrt(l) : (float) (1 / Math.sqrt((double) x * x + (double) y * y));
    vx = x * l;
    vy = y * l;
    return true;
  }
  private void move(float x, float y) { if (count > 0) finish(false, false); count = 0; fx = px = x; fy = py = y; }
  private void before(float x, float y, boolean line) { // the corner before a part whose direction is towards x, y
    norm(x - px, y - py);
    float bx = vy, by = -vx;
    float ax = bx * radius, ay = by * radius;
    if (count == 0) {
      n0x = ax; n0y = ay; u0x = bx; u0y = by;
      ox = px + ax; oy = py + ay;
      outer.move(ox, oy);
      inner.move(px - ax, py - ay);
    } else corner(ux, uy, px, py, bx, by, wasLine, line);
    wasLine = line;
    nx = ax; ny = ay; ux = bx; uy = by;
  }
  private void line(float x, float y) {
    if (same(px, py, x, y)) return;
    before(x, y, true);
    outer.line(x + nx, y + ny);
    inner.line(x - nx, y - ny);
    px = x; py = y;
    count++;
  }
  private void quad(float x1, float y1, float x2, float y2) {
    boolean a = same(px, py, x1, y1), b = same(x1, y1, x2, y2);
    if (a || b) { if (a != b) line(x2, y2); return; }
    before(x1, y1, false);
    float[] p = { px, py, x1, y1, x2, y2 };
    float ax = x1 - px, ay = y1 - py, bx = px - x1 - x1 + x2, by = py - y1 - y1 + y2;
    float t = Bend.unit(-(ax * bx + ay * by), bx * bx + by * by);
    if (t != 0) {
      float[] c = new float[10];
      Bend.cutQuad(p, 0, c, 0, t);
      norm(x2 - x1, y2 - y1);
      float wx = vy, wy = -vx;
      if (ux * wx + uy * wy <= -0.999f) {
        float mx = wx * radius, my = wy * radius;
        outer.line(c[4] + nx, c[5] + ny); outer.line(c[4] + mx, c[5] + my); outer.line(c[8] + mx, c[9] + my);
        inner.line(c[4] - nx, c[5] - ny); inner.line(c[4] - mx, c[5] - my); inner.line(c[8] - mx, c[9] - my);
        more.oval(c[4] - radius, c[5] - radius, c[4] + radius, c[5] + radius, true);
        nx = mx; ny = my; ux = wx; uy = wy;
      } else { quads(c, 0, 5); quads(c, 4, 5); }
    } else quads(p, 0, 5);
    px = x2; py = y2;
    count++;
  }
  // A curve beside another one: the normal at its beginning is nx, ny; afterwards it is that at its end.
  private void quads(float[] p, int k, int left) {
    if (!norm(p[k + 4] - p[k + 2], p[k + 5] - p[k + 3])) { outer.line(p[k + 4] + nx, p[k + 5] + ny); inner.line(p[k + 4] - nx, p[k + 5] - ny); return; }
    float bx = vy, by = -vx;
    float dot = ux * bx + uy * by;
    if (--left >= 0 && dot <= 1.41421356f / 2 + 0.1f) {
      float[] c = new float[10];
      Bend.cutQuad(p, k, c, 0, 0.5f);
      quads(c, 0, left);
      quads(c, 4, left);
      return;
    }
    float mx = bx * radius, my = by * radius;
    norm(p[k + 4] - p[k], p[k + 5] - p[k + 1]);
    float l = radius / (float) Math.sqrt((1 + dot) / 2);
    float hx = vy * l, hy = -vx * l;
    outer.quad(p[k + 2] + hx, p[k + 3] + hy, p[k + 4] + mx, p[k + 5] + my);
    inner.quad(p[k + 2] - hx, p[k + 3] - hy, p[k + 4] - mx, p[k + 5] - my);
    nx = mx; ny = my; ux = bx; uy = by;
  }
  private void cubic(float x1, float y1, float x2, float y2, float x3, float y3) {
    boolean a = same(px, py, x1, y1), b = same(x1, y1, x2, y2), c = same(x2, y2, x3, y3);
    if ((a ? 1 : 0) + (b ? 1 : 0) + (c ? 1 : 0) >= 2) { line(x3, y3); return; }
    before(a ? x2 : x1, a ? y2 : y1, false);
    float[] p = { px, py, x1, y1, x2, y2, x3, y3 };
    float[] t = new float[3];
    int n = Bend.bends(p, 0, t);
    float was = 0;
    for (int i = 0; i < n; i++) {
      float[] r = new float[14];
      Bend.cutCubic(p, 0, r, 0, (t[i] - was) / (1 - was));
      cubics(r, 0, 7);
      System.arraycopy(r, 6, p, 0, 8);
      was = t[i];
    }
    cubics(p, 0, 7);
    px = x3; py = y3;
    count++;
  }
  private void straight(float x, float y) { outer.line(x + nx, y + ny); inner.line(x - nx, y - ny); }
  private void cubics(float[] p, int k, int left) {
    float x0 = p[k], y0 = p[k + 1], x1 = p[k + 2], y1 = p[k + 3], x2 = p[k + 4], y2 = p[k + 5], x3 = p[k + 6], y3 = p[k + 7];
    boolean ab = same(x0, y0, x1, y1), cd = same(x2, y2, x3, y3);
    if (ab && cd) { straight(x3, y3); return; }
    if (ab) ab = same(x0, y0, x2, y2);
    float cx = x3 - x2, cy = y3 - y2;
    if (cd) { cx = x3 - x1; cy = y3 - y1; cd = same(x1, y1, x3, y3); }
    if (ab || cd) { straight(x3, y3); return; }
    norm(cx, cy);
    float dx = vy, dy = -vx;
    boolean bc = !norm(x2 - x1, y2 - y1);
    float bx = vy, by = -vx;
    if (--left < 0) { straight(x3, y3); nx = dx * radius; ny = dy * radius; ux = dx; uy = dy; return; }
    float flat = 1.41421356f / 2 + 0.1f;
    if (bc || ux * bx + uy * by <= flat || bx * dx + by * dy <= flat) {
      float[] r = new float[14];
      Bend.cutCubic(p, k, r, 0, 0.5f);
      cubics(r, 0, left);
      cubics(r, 6, left);
    } else {
      float d1 = radius / (float) Math.sqrt((1 + (ux * bx + uy * by)) / 2), d2 = radius / (float) Math.sqrt((1 + (dx * bx + dy * by)) / 2);
      norm(ux + bx, uy + by);
      float ex = vx * d1, ey = vy * d1;
      norm(dx + bx, dy + by);
      float gx = vx * d2, gy = vy * d2;
      float mx = dx * radius, my = dy * radius;
      outer.cubic(x1 + ex, y1 + ey, x2 + gx, y2 + gy, x3 + mx, y3 + my);
      inner.cubic(x1 - ex, y1 - ey, x2 - gx, y2 - gy, x3 - mx, y3 - my);
    }
    nx = dx * radius; ny = dy * radius; ux = dx; uy = dy;
  }
  private void finish(boolean closed, boolean line) {
    if (count > 0) {
      float x = inner.lastX(), y = inner.lastY();
      if (closed) {
        corner(ux, uy, px, py, u0x, u0y, wasLine, line);
        outer.close();
        x = inner.lastX(); y = inner.lastY();
        outer.move(x, y);
        outer.backTo(inner);
        outer.close();
      } else {
        end(px, py, nx, ny, x, y, line);
        outer.backTo(inner);
        end(fx, fy, -n0x, -n0y, ox, oy, wasLine);
        outer.close();
      }
    }
    inner.clear();
    count = -1;
  }
  private void end(float x, float y, float nx, float ny, float tx, float ty, boolean line) {
    if (cap == 0) { outer.line(tx, ty); return; }
    float qx = -ny, qy = nx;                                              // the normal, turned with the clock
    if (cap == 1) {
      float k = (1.41421356f - 1) * 4 / 3, sx = nx * k, sy = ny * k;
      outer.cubic(x + nx - sy, y + ny + sx, x + qx + sx, y + qy + sy, x + qx, y + qy);
      outer.cubic(x + qx - sx, y + qy - sy, x - nx - sy, y - ny + sx, tx, ty);
    } else if (line) {
      outer.setLast(x + nx + qx, y + ny + qy);
      outer.line(x - nx + qx, y - ny + qy);
    } else {
      outer.line(x + nx + qx, y + ny + qy);
      outer.line(x - nx + qx, y - ny + qy);
      outer.line(tx, ty);
    }
  }
  private void corner(float bx, float by, float x, float y, float ax, float ay, boolean wasLine, boolean isLine) {
    float dot = bx * ax + by * ay;
    boolean nearLine = dot >= 0 && Math.abs(1 - dot) <= 1f / 4096, nearBack = dot < 0 && Math.abs(1 + dot) <= 1f / 4096;
    if (join != 2 && nearLine) return;
    boolean cw = bx * ay - by * ax > 0;
    Lines out = cw ? outer : inner, in = cw ? inner : outer;
    if (!(join == 0 && nearBack) && !cw) { bx = -bx; by = -by; ax = -ax; ay = -ay; }
    if (join == 0 && nearBack) { out = outer; in = inner; isLine = false; }
    if (join == 1) {
      float[] p = Lines.arc(bx, by, ax, ay, cw, new Mat().set(radius, 0, x, 0, radius, y));
      if (p.length <= 2) return;
      for (int i = 2; i < p.length; i += 4) out.quad(p[i], p[i + 1], p[i + 2], p[i + 3]);
    } else if (join == 0) {
      if (!nearBack) {
        float half = (float) Math.sqrt((1 + dot) * 0.5f);
        if (dot == 0 && sharp <= 0.707106781f || half >= sharp) {
          float mx = (bx + ax) * radius, my = (by + ay) * radius;
          if (!(dot == 0 && sharp <= 0.707106781f)) {
            if (dot < 0) { mx = ay - by; my = bx - ax; if (!cw) { mx = -mx; my = -my; } } else { mx = bx + ax; my = by + ay; }
            norm(mx, my);
            mx = vx * (radius / half);
            my = vy * (radius / half);
          }
          if (wasLine) out.setLast(x + mx, y + my); else out.line(x + mx, y + my);
        } else isLine = false;
      }
      if (!isLine) out.line(x + ax * radius, y + ay * radius);
    } else out.line(x + ax * radius, y + ay * radius);
    in.line(x, y);
    in.line(x - ax * radius, y - ay * radius);
  }
}

// How much of each dot an outline covers.
final class Cover {
  static int[] edges = new int[5 * 64], work = new int[2 * 64]; static int n;
  static byte[] mask = new byte[4096];
  static boolean small;                                       // the whole outline is, so that it is drawn as a mask
  static int l, t, r, b;                                      // the dots that the last `mask` is about
  private static int shift; private static int lo, hi;        // the rows of places that matter
  private static float left, top, right, low; private static boolean chop; // what the outline is cut to, where it goes further

  @At(145) static native void cover(int[] edges, int n, int[] work, byte[] mask, int left, int top, int wide, int high, int smooth, int rule);
  static int down(float v) { return (int) Math.floor(v); }
  static int up(float v) { return (int) Math.ceil(v); }
  static int near(float v) { return (int) Math.floor(v + 0.5f); }

  // Works out which dots within cl, ct, cr, cb are covered; false: none. A `soft` edge of what it is within: never as a mask.
  static boolean of(Lines p, boolean smooth, int cl, int ct, int cr, int cb) { return of(p, smooth, cl, ct, cr, cb, false); }
  static boolean of(Lines p, boolean smooth, int cl, int ct, int cr, int cb, boolean soft) {
    RectF q = new RectF();
    p.bounds(q);
    if (q.left != q.left || q.right != q.right || q.top != q.top || q.bottom != q.bottom) return false;
    boolean outside = (p.rule & 2) != 0;
    if (outside) { l = cl; t = ct; r = cr; b = cb; } else {
      l = Math.max(cl, smooth ? down(q.left) : near(q.left));
      t = Math.max(ct, smooth ? down(q.top) : near(q.top));
      r = Math.min(cr, smooth ? up(q.right) : near(q.right));
      b = Math.min(cb, smooth ? up(q.bottom) : near(q.bottom));
    }
    small = smooth && !soft && !outside && up(q.right) - down(q.left) <= 32 && (up(q.right) - down(q.left) + 3 & ~3) * (up(q.bottom) - down(q.top)) <= 1024;
    if (l >= r || t >= b) return false;
    shift = smooth ? 2 : 0;
    lo = t << shift; hi = b << shift;
    n = 0;
    chop = (smooth ? down(q.left) : near(q.left)) < cl || (smooth ? down(q.top) : near(q.top)) < ct || (smooth ? up(q.right) : near(q.right)) > cr || (smooth ? up(q.bottom) : near(q.bottom)) > cb;
    left = cl; top = ct; right = cr; low = cb;
    follow(p);
    int size = (r - l) * (b - t);
    if (mask.length < size) mask = new byte[size + 4096];
    if (work.length < n * 2 + 4) work = new int[n * 2 + 64];
    sort();
    cover(edges, n, work, mask, l, t, r - l, b - t, smooth ? small ? 2 : 1 : 0, p.rule);
    return true;
  }
  private static void follow(Lines p) {
    float[] a = p.at;
    float x = 0, y = 0, sx = 0, sy = 0;
    for (int k = 0, j = 0; k < p.n; k++) {
      int kind = p.kinds[k];
      if (kind == 0 || kind == 5) { if (x != sx || y != sy) line(x, y, sx, sy); x = sx; y = sy; if (kind == 0) { x = sx = a[j]; y = sy = a[j + 1]; } }
      else if (kind == 1) { line(x, y, a[j], a[j + 1]); x = a[j]; y = a[j + 1]; }
      else if (kind == 2) { curve(new float[] { x, y, a[j], a[j + 1], a[j + 2], a[j + 3] }); x = a[j + 2]; y = a[j + 3]; }
      else { curve(new float[] { x, y, a[j], a[j + 1], a[j + 2], a[j + 3], a[j + 4], a[j + 5] }); x = a[j + 4]; y = a[j + 5]; }
      j += Lines.points(kind) * 2;
    }
    if (x != sx || y != sy) line(x, y, sx, sy);
  }
  static float across(float[] p, float y) { // where the line p is at that y
    float d = p[3] - p[1];
    if (Math.abs(d) <= 1f / 4096) return (p[0] + p[2]) * 0.5f;
    double a = p[0], b = p[2], r = a + ((double) y - p[1]) * (b - a) / ((double) p[3] - p[1]);
    return (float) Math.max(Math.min(a, b), Math.min(Math.max(a, b), r));
  }
  static float along(float[] p, float x) {
    float d = p[2] - p[0];
    if (Math.abs(d) <= 1f / 4096) return (p[1] + p[3]) * 0.5f;
    return (float) (p[1] + ((double) x - p[0]) * ((double) p[3] - p[1]) / ((double) p[2] - p[0]));
  }
  private static void line(float x0, float y0, float x1, float y1) {
    if (!chop) { edge(x0, y0, x1, y1); return; }
    if (Math.max(y0, y1) <= top || Math.min(y0, y1) >= low) return;
    float[] p = { x0, y0, x1, y1 }, q = { x0, y0, x1, y1 };
    int i = y0 < y1 ? 0 : 2, j = 2 - i;
    if (p[i + 1] < top) { q[i] = across(p, top); q[i + 1] = top; }
    if (p[j + 1] > low) { q[j] = across(p, low); q[j + 1] = low; }
    i = x0 < x1 ? 0 : 2;
    j = 2 - i;
    if (q[j] <= left) { edge(left, q[1], left, q[3]); return; }
    if (q[i] >= right) { edge(right, q[1], right, q[3]); return; }
    boolean back = i == 2;
    float u = q[i], v = q[i + 1], w = q[j], z = q[j + 1];
    if (u < left) { float at = along(q, left); go(left, v, left, at, back); u = left; v = at; }
    if (w > right) { float at = along(q, right); go(right, at, right, z, back); w = right; z = at; }
    go(u, v, w, z, back);
  }
  private static void go(float x0, float y0, float x1, float y1, boolean back) { if (back) edge(x1, y1, x0, y0); else edge(x0, y0, x1, y1); }
  private static void edge(float x0, float y0, float x1, float y1) {
    int s = 64 << shift;
    fixed((int) (x0 * s), (int) (y0 * s), (int) (x1 * s), (int) (y1 * s));
  }
  // Cuts a curve where it turns in x (k = 0) or in y (k = 1); how many cuts.
  private static int turns(float[] p, int o, int k, float[] r) {
    if (wide == 6) {
      float a = p[o + k], b = p[o + 2 + k], c = p[o + 4 + k], d = a - b, e = b - c;
      if (d < 0) e = -e;
      if (d == 0 || e < 0) {
        float t = Bend.unit(a - b, a - b - b + c);
        if (t != 0) { Bend.cutQuad(p, o, r, 0, t); r[2 + k] = r[6 + k] = r[4 + k]; return 1; }
        b = Math.abs(a - b) < Math.abs(b - c) ? a : c;
      }
      System.arraycopy(p, o, r, 0, 6);
      r[2 + k] = b;
      return 0;
    }
    float a = p[o + k], b = p[o + 2 + k], c = p[o + 4 + k], d = p[o + 6 + k];
    float[] t = new float[2];
    int n = Bend.roots(d - a + 3 * (b - c), 2 * (a - b - b + c), b - a, t);
    System.arraycopy(p, o, r, 0, 8);
    if (n == 0) return 0;
    Bend.cutCubic(p, o, r, 0, t[0]);
    if (n == 2) {
      float u = Bend.unit(t[1] - t[0], 1 - t[0]);
      if (u != 0) Bend.cutCubic(r, 6, r, 6, u); else { r[14] = r[16] = r[18] = r[12]; r[15] = r[17] = r[19] = r[13]; }
      r[10 + k] = r[14 + k] = r[12 + k];
    }
    r[4 + k] = r[8 + k] = r[6 + k];
    return n;
  }
  private static int wide;                                    // numbers of a curve: 6 or 8
  private static void curve(float[] p) {
    wide = p.length;
    if (chop) {
      float a = Math.min(Math.min(p[1], p[3]), Math.min(p[5], p[wide - 1])), b = Math.max(Math.max(p[1], p[3]), Math.max(p[5], p[wide - 1]));
      if (a >= low || b <= top) return;
    }
    float[] r = new float[20];
    int n = turns(p, 0, 1, r);
    for (int i = 0; i <= n; i++) {
      if (!chop) { bend(r, i * (wide - 2)); continue; }
      float[] q = new float[20];
      int m = turns(r, i * (wide - 2), 0, q);
      for (int j = 0; j <= m; j++) part(Arrays.copyOfRange(q, j * (wide - 2), j * (wide - 2) + wide));
    }
  }
  private static void bend(float[] p, int o) { if (wide == 6) one(p[o], p[o + 1], p[o + 2], p[o + 3], p[o + 4], p[o + 5]); else one(p, o); }
  private static void turn(float[] p) { for (int i = 0, j = wide - 2; i < j; i += 2, j -= 2) { float t = p[i]; p[i] = p[j]; p[j] = t; t = p[i + 1]; p[i + 1] = p[j + 1]; p[j + 1] = t; } }
  private static float meets(float[] p, int k, float at) { // how far along a curve that only rises, 0: not found
    if (wide == 6) { float[] r = new float[2]; return Bend.roots(p[k] - p[2 + k] - p[2 + k] + p[4 + k], 2 * (p[2 + k] - p[k]), p[k] - at, r) > 0 ? r[0] : 0; }
    float d = p[k] - at, a = p[6 + k] + 3 * (p[2 + k] - p[4 + k]) - p[k], b = 3 * (p[4 + k] - p[2 + k] - p[2 + k] + p[k]), c = 3 * (p[2 + k] - p[k]), lo = 0, hi = 1, t = 0;
    for (int i = 0; i < 24; i++) {
      t = (lo + hi) * 0.5f;
      float v = ((a * t + b) * t + c) * t + d;
      if (v < 0) { lo = t; v = -v; } else hi = t;
      if (v < 1f / 4096) break;
    }
    return t;
  }
  private static float[] cut(float[] p, float t) { float[] r = new float[14]; if (wide == 6) Bend.cutQuad(p, 0, r, 0, t); else Bend.cutCubic(p, 0, r, 0, t); return r; }
  private static void part(float[] p) { // of a curve that turns nowhere: what is within, and the sides for the rest
    int e = wide - 2;
    boolean back = p[1] > p[e + 1];
    if (back) turn(p);
    if (p[e + 1] <= top || p[1] >= low) return;
    for (int k = 1; k >= 0; k--) {
      float from = k == 1 ? top : left, to = k == 1 ? low : right;
      if (k == 0) {
        if (p[0] > p[e]) { turn(p); back = !back; }
        if (p[e] <= left) { go(left, p[1], left, p[e + 1], back); return; }
        if (p[0] >= right) { go(right, p[1], right, p[e + 1], back); return; }
      }
      if (p[k] < from) {
        float t = meets(p, k, from);
        if (t != 0) {
          float[] r = cut(p, t);
          if (k == 0) go(left, r[1], left, r[e + 1], back);
          r[e + k] = from;
          for (int i = e + 2; i < e * 2; i += 2) r[i + k] = Math.max(r[i + k], from);
          System.arraycopy(r, e, p, 0, e);
        } else if (k == 0) { go(left, p[1], left, p[e + 1], back); return; }
        else for (int i = k; i < wide; i += 2) p[i] = Math.max(p[i], from);
      }
      if (p[e + k] > to) {
        float t = meets(p, k, to);
        if (t != 0) {
          float[] r = cut(p, t);
          r[e + k] = to;
          for (int i = k == 0 || wide == 6 ? 2 : 4; i < e; i += 2) r[i + k] = Math.min(r[i + k], to);
          if (k == 0) go(right, r[e + 1], right, r[e * 2 + 1], back);
          System.arraycopy(r, 0, p, 0, wide);
        } else if (k == 0) { go(right, p[1], right, p[e + 1], back); return; }
        else for (int i = k; i < wide; i += 2) p[i] = Math.min(p[i], to);
      }
    }
    if (back) turn(p);
    bend(p, 0);
  }
  // An edge from places in 64ths.
  private static boolean fixed(int x0, int y0, int x1, int y1) {
    int way = 1;
    if (y0 > y1) { int x = x0; x0 = x1; x1 = x; x = y0; y0 = y1; y1 = x; way = -1; }
    return edge(x0, y0, x1, y1, way);
  }
  private static boolean edge(int x0, int y0, int x1, int y1, int way) {
    int top = y0 + 32 >> 6, bottom = y1 + 32 >> 6;
    if (top == bottom) return false;
    if (top >= hi || bottom <= lo) return true;
    int slope = x1 - x0 == (short) (x1 - x0) ? (x1 - x0 << 16) / (y1 - y0) : (int) (((long) (x1 - x0) << 16) / (y1 - y0));
    int x = x0 + (int) ((long) slope * ((top << 6) + 32 - y0 >> 0) >> 16) << 10;
    if (top < lo) { x += slope * (lo - top); top = lo; }
    if (edges.length < n * 5 + 5) edges = Arrays.copyOf(edges, edges.length * 2);
    int k = n++ * 5;
    edges[k] = top; edges[k + 1] = bottom; edges[k + 2] = x; edges[k + 3] = slope; edges[k + 4] = way;
    return true;
  }
  private static int steps(int dx, int dy) {
    dx = Math.abs(dx);
    dy = Math.abs(dy);
    int d = dx > dy ? dx + (dy >> 1) : dy + (dx >> 1);
    return 32 - Integer.numberOfLeadingZeros(d + 16 >> 5) >> 1;
  }
  private static void one(float fx0, float fy0, float fx1, float fy1, float fx2, float fy2) {
    int s = 64 << shift;
    int x0 = (int) (fx0 * s), y0 = (int) (fy0 * s), x1 = (int) (fx1 * s), y1 = (int) (fy1 * s), x2 = (int) (fx2 * s), y2 = (int) (fy2 * s);
    int way = 1;
    if (y0 > y2) { int x = x0; x0 = x2; x2 = x; x = y0; y0 = y2; y2 = x; way = -1; }
    if (y0 + 32 >> 6 == y2 + 32 >> 6) return;
    int k = Math.min(6, Math.max(1, steps((x1 << 1) - x0 - x2 >> 2, (y1 << 1) - y0 - y2 >> 2)));
    int a = x0 - x1 - x1 + x2 << 9, c = x1 - x0 << 10;
    int dx = c + (a >> k), ddx = a >> k - 1;
    a = y0 - y1 - y1 + y2 << 9;
    c = y1 - y0 << 10;
    int dy = c + (a >> k), ddy = a >> k - 1;
    int x = x0 << 10, y = y0 << 10;
    for (int i = (1 << k) - 1; i >= 0; i--) {
      int u = i > 0 ? x + (dx >> k - 1) : x2 << 10, v = i > 0 ? y + (dy >> k - 1) : y2 << 10;
      dx += ddx;
      dy += ddy;
      edge(x >> 10, y >> 10, u >> 10, v >> 10, way);
      x = u;
      y = v;
    }
  }
  private static int bow(int a, int b, int c, int d) {
    int x = ((a << 3) - ((b << 4) - b) + 6 * c + d) * 19 >> 9, y = (a + 6 * b - ((c << 4) - c) + (d << 3)) * 19 >> 9;
    return Math.max(Math.abs(x), Math.abs(y));
  }
  private static void one(float[] p, int o) {
    int s = 64 << shift;
    int x0 = (int) (p[o] * s), y0 = (int) (p[o + 1] * s), x1 = (int) (p[o + 2] * s), y1 = (int) (p[o + 3] * s), x2 = (int) (p[o + 4] * s), y2 = (int) (p[o + 5] * s), x3 = (int) (p[o + 6] * s), y3 = (int) (p[o + 7] * s);
    int way = 1;
    if (y0 > y3) { int x = x0; x0 = x3; x3 = x; x = x1; x1 = x2; x2 = x; x = y0; y0 = y3; y3 = x; x = y1; y1 = y2; y2 = x; way = -1; }
    if (y0 + 32 >> 6 == y3 + 32 >> 6) return;
    int k = Math.min(6, steps(bow(x0, x1, x2, x3), bow(y0, y1, y2, y3)) + 1);
    int up = 6, down = k + up - 10;
    if (down < 0) { down = 0; up = 10 - k; }
    int B = 3 * (x1 - x0) << up, C = 3 * (x0 - x1 - x1 + x2) << up, D = x3 + 3 * (x1 - x2) - x0 << up;
    int dx = B + (C >> k) + (D >> 2 * k), ddx = 2 * C + (3 * D >> k - 1), dddx = 3 * D >> k - 1;
    B = 3 * (y1 - y0) << up; C = 3 * (y0 - y1 - y1 + y2) << up; D = y3 + 3 * (y1 - y2) - y0 << up;
    int dy = B + (C >> k) + (D >> 2 * k), ddy = 2 * C + (3 * D >> k - 1), dddy = 3 * D >> k - 1;
    int x = x0 << 10, y = y0 << 10;
    for (int i = (1 << k) - 1; i >= 0; i--) {
      int u = i > 0 ? x + (dx >> down) : x3 << 10, v = i > 0 ? y + (dy >> down) : y3 << 10;
      dx += ddx >> k; ddx += dddx;
      dy += ddy >> k; ddy += dddy;
      if (v < y) v = y;
      edge(x >> 10, y >> 10, u >> 10, v >> 10, way);
      x = u;
      y = v;
    }
  }
  private static void sort() { // by their first rows
    int[] e = edges;
    boolean in = true;
    for (int k = 1; k < n && in; k++) in = e[k * 5] >= e[k * 5 - 5];
    if (in) return;
    long[] key = new long[n];
    for (int k = 0; k < n; k++) key[k] = (long) e[k * 5] << 32 | k;
    Arrays.sort(key);
    int[] r = new int[e.length];
    for (int k = 0; k < n; k++) System.arraycopy(e, (int) key[k] * 5, r, k * 5, 5);
    edges = r;
  }
}
