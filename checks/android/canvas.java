// What android.graphics asks of its drawing library about pictures and drawing on them. Derived from Skia, the drawing library of Android 4.4 (BSD licence),
// and from what lies between it and the class library (Apache licence; revisions of both in machines/android/about.json).
package android.graphics;

import java.util.Arrays;
import ugm.*;

final class Bits { // a picture
  static Bitmap made(Bits b, boolean mutable, byte[] patch, int[] bounds) { return new Bitmap(Handles.of(b), null, b.w, b.h, -1, mutable, true, patch, bounds); }
  int w, h, config; int[] dots; int ox, oy; boolean clear = true, gone, mip; int changes = 1; int room;   // clear: its dots can be seen through
  Bits past;     // of a layer: what is drawn on beside it
  Bits(int w, int h, int config) { this.w = w; this.h = h; this.config = config; dots = new int[w * h]; room = w * h; clear = config != 4; if (config == 4) Arrays.fill(dots, 0xff000000); }
  static Bits of(int p) { return (Bits) Handles.at(p); }
  int kind() { return config == 4 ? 1 : config == 2 ? 3 : 0; }
  int row() { return config == 4 ? (w * 2 + 3 & ~3) : config == 2 ? (w + 3 & ~3) : w * 4; }
}
final class Bitmap$Native {

  static Bitmap nativeCreate(int[] colors, int from, int row, int w, int h, int config, boolean mutable) {
    Bits b = new Bits(w, h, config == 5 ? 6 : config);
    if (colors != null) set(b, colors, from, row, 0, 0, w, h, true);
    return Bits.made(b, mutable, null, null);
  }
  static Bitmap nativeCopy(int p, int config, boolean mutable) {
    Bits a = Bits.of(p), b = new Bits(a.w, a.h, config == 5 ? 6 : config);
    Dots.put(b.dots, 0, b.w, b.w, b.h, a.dots, 0, a.w, 0, null, 0, 0, null, 0, 0, 1, 255, b.kind());
    b.clear = a.clear && b.config != 4;
    return Bits.made(b, mutable, null, null);
  }
  static void nativeDestructor(int p) { Handles.end(p); }
  static boolean nativeRecycle(int p) { Bits b = Bits.of(p); b.dots = new int[0]; b.w = b.h = 0; b.gone = true; return true; }
  static void nativeReconfigure(int p, int w, int h, int config, int bytes) { Bits b = Bits.of(p); if (w * h > b.dots.length) b.dots = new int[w * h]; b.w = w; b.h = h; b.config = config == 5 ? 6 : config; b.clear = b.config != 4; b.changes++; }
  static boolean nativeCompress(int p, int kind, int quality, java.io.OutputStream out, byte[] room) { try { Png.write(Bits.of(p), out); return true; } catch (java.io.IOException e) { return false; } }
  static void nativeErase(int p, int color) { Bits b = Bits.of(p); Dots.put(b.dots, 0, b.w, b.w, b.h, null, 0, 0, color >>> 24 == 255 ? color : Dots.cut(color, color >>> 24), null, 0, 0, null, 0, 0, 1, 255, b.kind()); b.changes++; }
  static int nativeRowBytes(int p) { return Bits.of(p).row(); }
  static int nativeConfig(int p) { return Bits.of(p).config; }
  static int nativeGetPixel(int p, int x, int y, boolean made) { Bits b = Bits.of(p); int c = b.dots[y * b.w + x]; return made ? Dots.unmade(c) : c; }
  static void nativeGetPixels(int p, int[] to, int at, int row, int x, int y, int w, int h, boolean made) { Bits b = Bits.of(p); Dots.turn(to, at, row, w, h, b.dots, y * b.w + x, b.w, made ? 1 : 2); }
  static void nativeSetPixel(int p, int x, int y, int c, boolean made) { Bits b = Bits.of(p); Dots.put(b.dots, y * b.w + x, 0, 1, 1, null, 0, 0, b.config == 4 ? c | 0xff000000 : made ? Dots.made(c) : c, null, 0, 0, null, 0, 0, 1, 255, b.kind(), b.config == 4 ? 20 : 5, x, y); b.changes++; }
  static void nativeSetPixels(int p, int[] from, int at, int row, int x, int y, int w, int h, boolean made) { set(Bits.of(p), from, at, row, x, y, w, h, made); }
  private static void set(Bits b, int[] from, int at, int row, int x, int y, int w, int h, boolean made) {
    int to = y * b.w + x;
    Dots.turn(b.dots, to, b.w, w, h, from, at, row, made && b.config != 4 ? 0 : 2);
    if (b.kind() != 0) Dots.put(b.dots, to, b.w, w, h, b.dots, to, b.w, 0, null, 0, 0, null, 0, 0, 1, 255, b.kind(), b.config == 4 ? 20 : 5, x, y);
    b.changes++;
  }
  private static int in16(int c) { return c >> 8 & 0xf800 | c >> 5 & 0x7e0 | c >> 3 & 31; }
  private static int from16(int v) { int r = v >> 11 & 31, g = v >> 5 & 63, b = v & 31; return 0xff000000 | (r << 3 | r >> 2) << 16 | (g << 2 | g >> 4) << 8 | b << 3 | b >> 2; }
  static void nativeCopyPixelsToBuffer(int p, java.nio.Buffer to) {
    Bits b = Bits.of(p);
    long at = Buffers.address(to);
    if (b.config == 6) { int[] v = new int[b.w * b.h]; Dots.turn(v, 0, b.w, b.w, b.h, b.dots, 0, b.w, 6); Machine.copy(Machine.address(v), at, v.length * 4); return; }
    int row = b.row();
    for (int y = 0; y < b.h; y++) for (int x = 0; x < b.w; x++) { int c = b.dots[y * b.w + x]; if (b.config == 4) Machine.poke(at + y * row + x * 2, 2, in16(c)); else Machine.poke(at + y * row + x, 1, c >>> 24); }
  }
  static void nativeCopyPixelsFromBuffer(int p, java.nio.Buffer from) {
    Bits b = Bits.of(p);
    long at = Buffers.address(from);
    b.changes++;
    if (b.config == 6) { int[] v = new int[b.w * b.h]; Machine.copy(at, Machine.address(v), v.length * 4); Dots.turn(b.dots, 0, b.w, b.w, b.h, v, 0, b.w, 6); return; }
    int row = b.row();
    for (int y = 0; y < b.h; y++) for (int x = 0; x < b.w; x++) b.dots[y * b.w + x] = b.config == 4 ? from16((int) Machine.peek(at + y * row + x * 2, 2)) : (int) Machine.peek(at + y * row + x, 1) << 24;
  }
  static int nativeGenerationId(int p) { return Bits.of(p).changes; }
  static Bitmap nativeCreateFromParcel(android.os.Parcel q) { Bits b = new Bits(q.readInt(), q.readInt(), q.readInt()); boolean m = q.readInt() != 0; q.readIntArray(b.dots); return Bits.made(b, m, null, null); }
  static boolean nativeWriteToParcel(int p, boolean mutable, int density, android.os.Parcel q) { Bits b = Bits.of(p); q.writeInt(b.w); q.writeInt(b.h); q.writeInt(b.config); q.writeInt(mutable ? 1 : 0); q.writeIntArray(b.dots); return true; }
  static Bitmap nativeExtractAlpha(int p, int ink, int[] off) {
    Bits a = Bits.of(p);
    Ink i = ink == 0 ? null : Ink.of(ink);
    Bits b;
    if (i == null || i.blur == null) { b = new Bits(a.w, a.h, 2); Dots.put(b.dots, 0, b.w, b.w, b.h, a.dots, 0, a.w, 0, null, 0, 0, null, 0, 0, 1, 255, 3); if (off != null) off[0] = off[1] = 0; }
    else {
      byte[] m = new byte[a.w * a.h];
      for (int k = 0; k < m.length; k++) m[k] = (byte) (a.dots[k] >>> 24);
      Soft s = new Soft(m, a.w, a.h, i.blur.kind, i.blur.sigma);
      b = new Bits(s.w, s.h, 2);
      for (int k = 0; k < b.dots.length; k++) b.dots[k] = s.out[k] << 24;
      if (off != null) off[0] = off[1] = -s.edge;
    }
    return Bits.made(b, true, null, null);
  }
  static void nativePrepareToDraw(int p) {}
  static boolean nativeHasAlpha(int p) { return Bits.of(p).clear; }
  static void nativeSetHasAlpha(int p, boolean v) { Bits b = Bits.of(p); b.clear = v && b.config != 4; }
  static boolean nativeHasMipMap(int p) { return Bits.of(p).mip; }
  static void nativeSetHasMipMap(int p, boolean v) { Bits.of(p).mip = v; }
  static boolean nativeSameAs(int p, int o) { Bits a = Bits.of(p), b = Bits.of(o); return a.w == b.w && a.h == b.h && a.config == b.config && Arrays.equals(a.dots, b.dots); }
}

final class Png { // writes one
  private static void chunk(java.io.DataOutputStream o, String name, byte[] b, int n) throws java.io.IOException {
    java.util.zip.CRC32 c = new java.util.zip.CRC32();
    byte[] k = name.getBytes();
    o.writeInt(n);
    o.write(k);
    o.write(b, 0, n);
    c.update(k);
    c.update(b, 0, n);
    o.writeInt((int) c.getValue());
  }
  static void write(Bits b, java.io.OutputStream out) throws java.io.IOException {
    java.io.DataOutputStream o = new java.io.DataOutputStream(out);
    o.writeLong(0x89504E470D0A1A0AL);
    java.nio.ByteBuffer h = java.nio.ByteBuffer.allocate(13);
    h.putInt(b.w).putInt(b.h).put((byte) 8).put((byte) 6);
    chunk(o, "IHDR", h.array(), 13);
    byte[] raw = new byte[(b.w * 4 + 1) * b.h];
    for (int y = 0, k = 0, i = 0; y < b.h; y++) { k++; for (int x = 0; x < b.w; x++) { int c = Dots.unmade(b.dots[i++]); raw[k++] = (byte) (c >> 16); raw[k++] = (byte) (c >> 8); raw[k++] = (byte) c; raw[k++] = (byte) (c >>> 24); } }
    java.util.zip.Deflater d = new java.util.zip.Deflater();
    d.setInput(raw);
    d.finish();
    byte[] z = new byte[raw.length + raw.length / 1000 * 6 + 1000];
    chunk(o, "IDAT", z, d.deflate(z));
    chunk(o, "IEND", z, 0);
    o.flush();
  }
}

final class Buffers { static long address(java.nio.Buffer b) { return java.nio.Place.of(b); } }

final class Ink { // a Paint
  int flags, color = 0xff000000, style, cap, join, align, hinting = 1;
  float width, miter = 4, size = 12, across = 1, skew;
  Shade shade; Tint tint; Way way; Effect effect; Blur blur; Object face;
  float shadow, shadowX, shadowY; int shadowColor;
  Ink() {}
  Ink(Ink o) { set(o); }
  static Ink of(int p) { return (Ink) Handles.at(p); }
  void set(Ink o) {
    flags = o.flags; color = o.color; style = o.style; cap = o.cap; join = o.join; align = o.align; hinting = o.hinting; width = o.width; miter = o.miter; size = o.size; across = o.across; skew = o.skew;
    shade = o.shade; tint = o.tint; way = o.way; effect = o.effect; blur = o.blur; face = o.face; shadow = o.shadow; shadowX = o.shadowX; shadowY = o.shadowY; shadowColor = o.shadowColor;
  }
  boolean smooth() { return (flags & 1) != 0; }
  boolean filters() { return (flags & 2) != 0; }
}
final class Paint$Native {
  private static Ink of(Paint p) { return (Ink) Handles.at(p.mNativePaint); }
  private static Ink of(int p) { return (Ink) Handles.at(p); }
  static int getFlags(Paint p) { return of(p).flags; }
  static void setFlags(Paint p, int v) { of(p).flags = v; }
  static int getHinting(Paint p) { return of(p).hinting; }
  static void setHinting(Paint p, int v) { of(p).hinting = v; }
  private static void flag(Paint p, int f, boolean on) { Ink i = of(p); i.flags = on ? i.flags | f : i.flags & ~f; }
  static void setAntiAlias(Paint p, boolean v) { flag(p, 1, v); }
  static void setDither(Paint p, boolean v) { flag(p, 4, v); }
  static void setLinearText(Paint p, boolean v) { flag(p, 0x40, v); }
  static void setSubpixelText(Paint p, boolean v) { flag(p, 0x80, v); }
  static void setUnderlineText(Paint p, boolean v) { flag(p, 8, v); }
  static void setStrikeThruText(Paint p, boolean v) { flag(p, 16, v); }
  static void setFakeBoldText(Paint p, boolean v) { flag(p, 32, v); }
  static void setFilterBitmap(Paint p, boolean v) { flag(p, 2, v); }
  static int getColor(Paint p) { return of(p).color; }
  static void setColor(Paint p, int c) { of(p).color = c; }
  static int getAlpha(Paint p) { return of(p).color >>> 24; }
  static void setAlpha(Paint p, int a) { Ink i = of(p); i.color = i.color & 0xffffff | a << 24; }
  static float getStrokeWidth(Paint p) { return of(p).width; }
  static void setStrokeWidth(Paint p, float w) { if (w >= 0) of(p).width = w; }
  static float getStrokeMiter(Paint p) { return of(p).miter; }
  static void setStrokeMiter(Paint p, float w) { if (w >= 0) of(p).miter = w; }
  static void nSetShadowLayer(Paint p, float r, float x, float y, int c) { Ink i = of(p); i.shadow = r; i.shadowX = x; i.shadowY = y; i.shadowColor = c; }
  static float getTextSize(Paint p) { return of(p).size; }
  static void setTextSize(Paint p, float s) { if (s >= 0) of(p).size = s; }
  static float getTextScaleX(Paint p) { return of(p).across; }
  static void setTextScaleX(Paint p, float s) { of(p).across = s; }
  static float getTextSkewX(Paint p) { return of(p).skew; }
  static void setTextSkewX(Paint p, float s) { of(p).skew = s; }
  static float ascent(Paint p) { return Font.metrics(of(p))[1]; }
  static float descent(Paint p) { return Font.metrics(of(p))[2]; }
  static float getFontMetrics(Paint p, Paint$FontMetrics m) {
    float[] f = Font.metrics(of(p));
    if (m != null) { m.top = f[0]; m.ascent = f[1]; m.descent = f[2]; m.bottom = f[3]; m.leading = f[4]; }
    return f[2] - f[1] + f[4];
  }
  static int getFontMetricsInt(Paint p, Paint$FontMetricsInt m) {
    float[] f = Font.metrics(of(p));
    int a = Cover.near(f[1]), d = Cover.near(f[2]), l = Cover.near(f[4]);
    if (m != null) { m.top = Cover.down(f[0]); m.ascent = a; m.descent = d; m.bottom = Cover.up(f[3]); m.leading = l; }
    return d - a + l;
  }
  private static Run run(Ink i, char[] c, int from, int n) { return Font.run(i, c, from, n); }
  static float native_measureText(Paint p, char[] c, int from, int n, int bidi) { return run(of(p), c, from, n).wide; }
  static float native_measureText(Paint p, String s, int from, int to, int bidi) { return run(of(p), s.toCharArray(), from, to - from).wide; }
  static float native_measureText(Paint p, String s, int bidi) { return run(of(p), s.toCharArray(), 0, s.length()).wide; }
  private static int fits(Ink i, char[] c, int from, int n, float most, boolean forward, float[] wide) { return run(i, c, from, n).fits(i, most, forward, wide); }
  static int native_breakText(Paint p, char[] c, int from, int n, float most, int bidi, float[] wide) { return fits(of(p), c, n < 0 ? from + n : from, Math.abs(n), most, n >= 0, wide); }
  static int native_breakText(Paint p, String s, boolean forward, float most, int bidi, float[] wide) { return fits(of(p), s.toCharArray(), 0, s.length(), most, forward, wide); }
  static int native_init() { return Handles.of(new Ink()); }
  static int native_initWithPaint(int o) { return Handles.of(new Ink(of(o))); }
  static void native_reset(int p) { of(p).set(new Ink()); }
  static void native_set(int p, int o) { of(p).set(of(o)); }
  static int native_getStyle(int p) { return of(p).style; }
  static void native_setStyle(int p, int v) { of(p).style = v; }
  static int native_getStrokeCap(int p) { return of(p).cap; }
  static void native_setStrokeCap(int p, int v) { of(p).cap = v; }
  static int native_getStrokeJoin(int p) { return of(p).join; }
  static void native_setStrokeJoin(int p, int v) { of(p).join = v; }
  static boolean native_getFillPath(int p, int from, int to) { Ink i = of(p); boolean[] hair = new boolean[1]; Lines l = Board.outline(i, Lines.of(from), i.width, hair); Lines.of(to).set(l); return !hair[0]; }
  static int native_setShader(int p, int v) { of(p).shade = Shade.of(v); return v; }
  static int native_setColorFilter(int p, int v) { of(p).tint = (Tint) Handles.at(v); return v; }
  static int native_setXfermode(int p, int v) { of(p).way = (Way) Handles.at(v); return v; }
  static int native_setPathEffect(int p, int v) { of(p).effect = Effect.of(v); return v; }
  static int native_setMaskFilter(int p, int v) { of(p).blur = (Blur) Handles.at(v); return v; }
  static int native_setTypeface(int p, int v) { of(p).face = Handles.at(v); return v; }
  static int native_setRasterizer(int p, int v) { return v; }
  static int native_getTextAlign(int p) { return of(p).align; }
  static void native_setTextAlign(int p, int v) { of(p).align = v; }
  static void native_setTextLocale(int p, String s) {}
  static int native_getTextWidths(int p, char[] c, int from, int n, int bidi, float[] to) { Run r = run(of(p), c, from, n); System.arraycopy(r.advances, 0, to, 0, n); return n; }
  static int native_getTextWidths(int p, String s, int from, int to, int bidi, float[] w) { return native_getTextWidths(p, s.toCharArray(), from, to - from, bidi, w); }
  static int native_getTextGlyphs(int p, String s, int from, int to, int f, int t, int bidi, char[] g) { Run r = run(of(p), s.toCharArray(), from, to - from); for (int k = 0; k < r.n; k++) g[k] = (char) r.glyphs[k]; return r.n; }
  static float native_getTextRunAdvances(int p, char[] c, int from, int n, int f, int m, int bidi, float[] to, int at) { Run r = run(of(p), c, from, n); if (to != null) System.arraycopy(r.advances, 0, to, at, n); return r.wide; }
  static float native_getTextRunAdvances(int p, String s, int from, int to, int f, int t, int bidi, float[] w, int at) { return native_getTextRunAdvances(p, s.toCharArray(), from, to - from, f, t - f, bidi, w, at); }
  private static int cursor(Ink i, char[] c, int from, int n, int at, int how) { // how: 0 after, 1 at or after, 2 before, 3 at or before, 4 at
    Run r = run(i, c, from, n);
    if (how == 0) { do at++; while (at < from + n && r.advances[at - from] == 0); return Math.min(at, from + n); }
    if (how == 1) { while (at < from + n && r.advances[at - from] == 0) at++; return at; }
    if (how == 2) { do at--; while (at > from && r.advances[at - from] == 0); return Math.max(at, from); }
    if (how == 3) { while (at > from && at < from + n && r.advances[at - from] == 0) at--; return at; }
    return at < from + n && r.advances[at - from] == 0 ? -1 : at;
  }
  static int native_getTextRunCursor(Paint q, int p, char[] c, int from, int n, int bidi, int at, int how) { return cursor(of(p), c, from, n, at, how); }
  static int native_getTextRunCursor(Paint q, int p, String s, int from, int to, int bidi, int at, int how) { return cursor(of(p), s.toCharArray(), from, to - from, at, how); }
  static void native_getTextPath(int p, int bidi, char[] c, int from, int n, float x, float y, int to) { Ink i = of(p); Run r = run(i, c, from, n); Lines.of(to).set(r.outline(i, x - Font.shift(i, r.wide), y)); }
  static void native_getTextPath(int p, int bidi, String s, int from, int to, float x, float y, int l) { native_getTextPath(p, bidi, s.toCharArray(), from, to - from, x, y, l); }
  static void nativeGetStringBounds(int p, String s, int from, int to, int bidi, Rect r) { run(of(p), s.toCharArray(), from, to - from).bounds(of(p), r); }
  static void nativeGetCharArrayBounds(int p, char[] c, int from, int n, int bidi, Rect r) { run(of(p), c, from, n).bounds(of(p), r); }
  static void finalizer(int p) { Handles.end(p); }
}

final class Soft { // a mask with soft edges: the middle of the dots around, across and then down
  byte[] out; int w, h, edge, cx = -1, cy;                    // edge: how far it reaches beyond the mask, cx, cy: the row and column that stretch
  static boolean fits(float sigma) { return Math.ceil(1.5f * sigma - 0.5f) > 0; }
  private Soft() {}
  Soft(byte[] m, int mw, int mh, int kind, float sigma) {
    float far = 1.5f * sigma - 0.5f;
    int r = (int) Math.ceil(far), outer = 255 - (int) Math.floor((r - far) * 255 + 0.5f);
    byte[] x = pass(m, mw, mh, r, outer);
    x = pass(x, mh, mw + r * 2, r, outer);
    w = mw + r * 2;
    h = mh + r * 2;
    edge = r;
    if (kind == 3) {
      out = new byte[mw * mh];
      for (int j = 0, k = 0; j < mh; j++) for (int i = 0; i < mw; i++, k++) out[k] = (byte) ((x[(j + r) * w + i + r] & 255) * ((m[k] & 255) + 1) >> 8);
      w = mw;
      h = mh;
      edge = 0;
      return;
    }
    out = x;
    if (kind != 0) for (int j = 0, k = 0; j < mh; j++) for (int i = 0, o = (j + r) * w + r; i < mw; i++, k++, o++) {
      int v = x[o] & 255, a = m[k] & 255;
      if (kind == 1) x[o] = (byte) (a + v - Dots.part(a, v)); else if (a != 0) x[o] = (byte) (v * (256 - a) >> 8);
    }
  }
  private static byte[] pass(byte[] from, int n, int rows, int r, int outer) { // rows become columns
    int d = r * 2, all = n + d, inner = 255 - outer;
    int a = ((outer + (outer >> 7)) << 16) / (d + 1), b = ((inner + (inner >> 7)) << 16) / (d - 1);
    if (outer == 255) { a = (1 << 24) / (d + 1); b = 0; }
    byte[] to = new byte[all * rows];
    for (int y = 0, o = 0; y < rows; y++) {
      int sum = 0;
      for (int i = 0, k = y; i < all; i++, k += rows, o++) {
        int within = sum;
        if (i >= d) within -= from[o - d] & 255;
        if (i < n) sum += from[o] & 255; else if (i < d) within -= from[o - i + n - 1] & 255;
        to[k] = (byte) (sum * a + within * b + (1 << 23) >>> 24);
        if (i >= d) sum -= from[o - d] & 255;
      }
      o -= d;
    }
    return to;
  }
  // An upright rectangle is worked out, not blurred.
  private static float step(float x) {
    if (x > 1.5f) return 0;
    if (x < -1.5f) return 1;
    float x2 = x * x, x3 = x2 * x;
    if (x > 0.5f) return 0.5625f - (x3 / 6 - 3 * x2 * 0.25f + 1.125f * x);
    if (x > -0.5f) return 0.5f - (0.75f * x - x3 / 3);
    return 0.4375f + (-x3 / 6 - 3 * x2 * 0.25f - 1.125f * x);
  }
  private static int[] side(int n, float size, float sigma) {
    int whole = (int) Math.ceil(6 * sigma), s = (int) Math.floor(size), sharp = s - ((whole & ~1) - 1);
    int[] r = new int[n];
    for (int k = 0; k < n; k++) {
      if (whole > s) { float x = 1.5f - (k + 0.5f) / (2 * sigma); r[k] = (int) (255 * (step(x) - step(x + s / (2 * sigma)))); continue; }
      int far = Math.max(0, Math.abs(k * 2 + 1 - n) - sharp >> 1);
      r[k] = far == 0 ? 255 : 255 - (int) (255 * step(((whole >> 1) - far - 0.5f) * (1 / (2 * sigma))));
    }
    return r;
  }
  private static int round(float v) { return (int) Math.floor(v + 0.5f); }
  // Where a soft rectangle is, and a small one of the same edges; null: it is too small for that.
  static Soft of(RectF r, float sigma, int[] at) {
    int pad = (int) Math.ceil(6 * sigma) / 2;
    int l = Cover.down(r.left), t = Cover.down(r.top), R = Cover.up(r.right), b = Cover.up(r.bottom);
    at[0] = round(r.left - pad); at[1] = round(r.top - pad); at[2] = round(r.right + pad); at[3] = round(r.bottom + pad);
    Soft s = new Soft();
    s.cx = at[2] - at[0] - (R - l) + 2;
    s.cy = at[3] - at[1] - (b - t) + 2;
    int dx = R - l - s.cx - 1, dy = b - t - s.cy - 1;
    if (dx < 0 || dy < 0) return null;
    float right = r.right - dx, down = r.bottom - dy;
    if (right - r.left < 2 || down - r.top < 2) return null;
    s.w = round(right + pad) - at[0];
    s.h = round(down + pad) - at[1];
    int[] x = side(s.w, right - r.left, sigma), y = side(s.h, down - r.top, sigma);
    s.out = new byte[s.w * s.h];
    for (int j = 0, k = 0; j < s.h; j++) for (int i = 0; i < s.w; i++, k++) s.out[k] = (byte) Dots.part(x[i], y[j]);
    return s;
  }
}

final class Frame { // what `save` keeps
  Mat m; Area clip; Frame before; int flags; Bits under; Ink ink; Frame(Mat m, Area c) { this.m = m; clip = c; }
}
// A canvas: what is drawn on, and how.
final class Board {
  Bits to; Mat m = new Mat(); Area clip; Frame saved; int depth = 1; Ink always; int cleared, added;
  static Board of(int p) { return (Board) Handles.at(p); }
  Board(Bits b) { to = b; clip = b == null ? new Area() : new Area(0, 0, b.w, b.h); }

  int save(int how) { Frame f = new Frame(new Mat(m), new Area(clip)); f.flags = how; f.before = saved; saved = f; return depth++; }
  void restore() {
    if (saved == null) return;
    Frame f = saved;
    saved = f.before;
    depth--;
    Bits top = to;
    if (f.under != null) to = f.under;
    if ((f.flags & 1) != 0) m = f.m;
    if ((f.flags & 2) != 0) clip = f.clip;
    if (f.under != null) { Mat now = m; Area c = clip; clip = f.clip; m = new Mat(); picture(top, top.ox, top.oy, f.ink); m = now; clip = c; }
  }
  int layer(RectF r, Ink i, int how) {
    int k = save(how | 3);
    Area c = new Area(clip.l, clip.t, clip.R, clip.b);
    if (r != null) { RectF d = new RectF(); m.map(d, r); c.join(new Area(Cover.down(d.left), Cover.down(d.top), Cover.up(d.right), Cover.up(d.bottom)), 1); }
    Bits b = new Bits(c.R - c.l, c.b - c.t, 6);
    b.ox = c.l;
    b.oy = c.t;
    saved.under = to;
    saved.ink = i == null ? new Ink() : new Ink(i);
    b.past = to;
    if ((how & 16) != 0) clip.join(c, 1);                    // CLIP_TO_LAYER
    to = b;
    return k;
  }

  // ----- dots that are covered, with the paint that `use` made ready

  private Ink ink; private Shade shade; private int color, plain, way, rule; private Tint tint; private Way odd; private boolean none, fine;
  private int edge;                      // what covers dots: 0 whole dots, 1 runs of parts of dots, 2 a small mask, 3 letters of whole dots, 4 a column of parts of dots
  private static int[] room = new int[65536];
  private void use(Ink i) { // rules: see blend in machines/android/draw.ugm
    boolean low = to != null && to.kind() == 1;
    ink = i;
    shade = i.shade;
    tint = i.tint;
    odd = i.way != null && i.way.kind != 0 ? i.way : null;
    way = i.way == null || odd != null ? 3 : i.way.way;
    if (shade instanceof Tiled) ((Tiled) shade).smooth = i.filters();
    int c = i.color, a = c >>> 24;
    boolean solid = a == 255 && tint == null && (shade == null || shade.solid());
    edge = 0;
    fine = low && (i.flags & 4) != 0;
    none = way == 2 || way == 4 && low || way == 6 && solid;
    if (solid && (way == 1 || way == 5 && low)) way = 3;
    if (way == 0) { way = 1; shade = null; tint = null; c = a = 0; }
    if (shade == null && way == 3 && odd == null) {
      if (tint != null) { c = Dots.unmade(tint.on(Dots.made(c))); a = c >>> 24; tint = null; }
      none = a == 0;
      rule = 0;
      plain = Dots.made(c);
      color = low || a == 255 ? c : Dots.cut(c, a + 1);
      return;
    }
    color = Dots.made(c);
    if (shade != null) shade.low = false;
    if (way != 3 || odd != null) { rule = 5; return; }
    boolean keeps = tint == null || tint.keeps();
    rule = keeps && a == 255 && shade.solid() ? 4 : 3;
    if (low && keeps && shade.low(fine)) { rule = 9; color = a << 24; shade.low = true; }
    if (shade instanceof Tiled && ((Tiled) shade).b.config == 4) fine = false;
  }
  // A program can make the clip larger than what it draws on.
  private boolean over(int l, int t, int r, int b) { return l < to.ox || t < to.oy || r > to.ox + to.w || b > to.oy + to.h; }
  // The part of a rectangle that is on a layer, and those beside it: what is drawn there goes onto what the layer lies on.
  private int[] parts(int l, int t, int r, int b) {
    int L = Math.min(r, Math.max(l, to.ox)), T = Math.min(b, Math.max(t, to.oy)), R = Math.max(L, Math.min(r, to.ox + to.w)), B = Math.max(T, Math.min(b, to.oy + to.h));
    return R == L || B == T ? new int[] { l, t, l, t, l, t, r, b } : new int[] { L, T, R, B, l, t, r, T, l, B, r, b, l, T, L, B, R, T, r, B };
  }
  private void hit(int l, int t, int r, int b, byte[] mask, int ml, int mt, int row, int much) {
    int L = Math.max(l, clip.l), T = Math.max(t, clip.t), R = Math.min(r, clip.R), B = Math.min(b, clip.b);
    if (L >= R || T >= B || none && to.past == null) return;
    if (over(L, T, R, B)) {
      int[] p = parts(L, T, R, B);
      Bits top = to;
      if (top.past != null) {
        int e = edge;
        to = top.past;
        use(ink);
        edge = e;
        for (int k = 4; k < p.length; k += 4) hit(p[k], p[k + 1], p[k + 2], p[k + 3], mask, ml, mt, row, much);
        to = top;
        use(ink);
        edge = e;
      }
      L = p[0]; T = p[1]; R = p[2]; B = p[3];
      if (L >= R || T >= B) return;
    }
    if (none) return;
    if (shade == null && odd == null) { put(L, T, R, B, null, mask, ml, mt, row, much); return; }
    int w = R - L, rows = Math.max(1, 65536 / w);
    if (room.length < w) room = new int[w];
    for (int y = T; y < B; y += rows) {
      int e = Math.min(B, y + rows), n = w * (e - y);
      if (shade == null) Arrays.fill(room, 0, n, color);
      else {
        if (m.inverse() == null) return;
        shade.fill(room, L, y, w, e - y, m, rule == 9 ? ink.color | 0xff000000 : ink.color);
        if (rule != 9 && shade instanceof Tiled && ((Tiled) shade).b.config != 2 && ink.color >>> 24 != 255) Dots.change(room, 0, w, w, e - y, new int[] { (ink.color >>> 24) + 1 }, 0);
        if (tint != null) tint.on(room, w, e - y);
      }
      put(L, y, R, e, room, mask, ml, mt, row, much);
    }
  }
  private void put(int l, int t, int r, int b, int[] from, byte[] mask, int ml, int mt, int row, int much) {
    int cw = clip.R - clip.l, at = (t - to.oy) * to.w + l - to.ox;
    int how = way, by = rule, c0 = color;
    boolean low = to.kind() == 1;
    if (rule == 0) {
      if (edge == 3) by = 8;
      else if (color == 0xff000000 && (edge == 1 || edge == 2)) by = 1;
      else if (edge == 2) { by = 2; if (!low) c0 = plain; }
      else if (edge != 0) by = 7;
    } else if (rule == 4 && !low) { if (edge == 2) by = 6; else if (edge == 4) { by = 5; how = 1; } }
    if (odd != null) { for (int y = 0; y < b - t; y++) for (int x = 0; x < r - l; x++) { int k = y * (r - l) + x; from[k] = odd.one(from[k], to.dots[at + y * to.w + x]); } how = 1; }
    Dots.put(to.dots, at, to.w, r - l, b - t, from, 0, r - l, c0, mask, (t - mt) * row + l - ml, row, clip.mask(), (t - clip.t) * cw + l - clip.l, cw, how, much, to.kind(), fine ? by | 16 : by, l - to.ox, t - to.oy);
    to.changes++;
  }
  private void hit(int l, int t, int r, int b, int much) { edge = much == 255 ? 0 : 1; if (much > 0) hit(l, t, r, b, null, 0, 0, 0, much); }
  private void run(int l, int y, int r, int much) { edge = 1; if (much > 0) hit(l, y, r, y + 1, null, 0, 0, 0, much); }
  private void column(int x, int t, int b, int much) { edge = 4; if (much > 0) hit(x, t, x + 1, b, null, 0, 0, 0, much); }

  // ----- rectangles

  private static int d8(float v) { return (int) (v * 65536f) + 128 >> 8; }
  private void row(int l, int t, int r, int much) { // places in 256ths of a dot
    if (l >> 8 == r - 1 >> 8) { column(l >> 8, t, t + 1, much * (r - l) >> 8); return; }
    int a = l >> 8;
    if ((l & 255) != 0) { column(a, t, t + 1, much * (256 - (l & 255)) >> 8); a++; }
    int b = r >> 8;
    if (b > a) run(a, t, b, much);
    if ((r & 255) != 0) column(b, t, t + 1, much * (r & 255) >> 8);
  }
  private void soft(int l, int t, int r, int b, boolean inside) {
    if (l >= r || t >= b) return;
    int y = t >> 8;
    if (y == b - 1 >> 8) { row(l, y, r, b - t - 1); return; }
    if ((t & 255) != 0) { row(l, y, r, 256 - (t & 255)); y++; }
    int e = b >> 8;
    if (e > y) {
      int a = l >> 8;
      if (a == r - 1 >> 8) column(a, y, e, r - l - 1);
      else {
        if ((l & 255) != 0) { column(a, y, e, 256 - (l & 255)); a++; }
        int c = r >> 8;
        if (c > a && inside) hit(a, y, c, e, 255);
        if ((r & 255) != 0) column(c, y, e, r & 255);
      }
    }
    if ((b & 255) != 0) row(l, e, r, b & 255);
  }
  private static int both(int a, int b) { return a + b - Dots.part(a, b); }
  private void innerRow(int l, int t, int r, int much) {
    if (l >> 8 == r - 1 >> 8) { column(l >> 8, t, t + 1, both(much, r - l)); return; }
    int a = l >> 8;
    if ((l & 255) != 0) { column(a, t, t + 1, both(much, l & 255)); a++; }
    int b = r >> 8;
    if (b > a) run(a, t, b, much);
    if ((r & 255) != 0) column(b, t, t + 1, both(much, ~r & 255));
  }
  private void innerEdge(int l, int t, int r, int b) { // around a hole
    int y = t >> 8;
    if (y == b - 1 >> 8) { if (b - t > 0) innerRow(l, y, r, 256 - (b - t) & 255); return; }
    if ((t & 255) != 0) { innerRow(l, y, r, t & 255); y++; }
    int e = b >> 8;
    if (e > y) { if ((l & 255) != 0) column(l >> 8, y, e, l & 255); if ((r & 255) != 0) column(r >> 8, y, e, ~r & 255); }
    if ((b & 255) != 0) innerRow(l, e, r, ~b & 255);
  }
  private void rect(RectF r, boolean smooth) { // of the screen
    if (!(r.left < r.right && r.top < r.bottom)) return;
    if (!smooth) { hit(Cover.near(r.left), Cover.near(r.top), Cover.near(r.right), Cover.near(r.bottom), 255); return; }
    for (int k = 0; k < clip.n * 4; k += 4) {
      float l = Math.max(r.left, clip.r[k]), t = Math.max(r.top, clip.r[k + 1]), R = Math.min(r.right, clip.r[k + 2]), b = Math.min(r.bottom, clip.r[k + 3]);
      if (l < R && t < b) soft(d8(l), d8(t), d8(R), d8(b), true);
    }
  }
  private void frame(RectF r, float w, float h, boolean smooth) { // a pen of that size goes around it
    float x = w / 2, y = h / 2;
    float ol = r.left - x, ot = r.top - y, or = r.right + x, ob = r.bottom + y, il = r.left + x, it = r.top + y, ir = r.right - x, ib = r.bottom - y;
    if (!smooth) {
      int a = Cover.near(ol), b = Cover.near(ot), c = Cover.near(or), d = Cover.near(ob);
      if (r.width() <= w || r.height() <= h) { hit(a, b, c, d, 255); return; }
      int e = Cover.near(il), f = Cover.near(it), g = Cover.near(ir), i = Cover.near(ib);
      hit(a, b, c, f, 255); hit(a, f, e, i, 255); hit(g, f, c, i, 255); hit(a, i, c, d, 255);
      return;
    }
    int a = (int) (Math.max(ol, clip.l - 9) * 256), b = (int) (Math.max(ot, clip.t - 9) * 256), c = (int) (Math.min(or, clip.R + 9) * 256), d = (int) (Math.min(ob, clip.b + 9) * 256);
    int e = (int) (Math.max(il, clip.l - 9) * 256), f = (int) (Math.max(it, clip.t - 9) * 256), g = (int) (Math.min(ir, clip.R + 9) * 256), i = (int) (Math.min(ib, clip.b + 9) * 256);
    if (a >= c || b >= d) return;
    if (e >= g || f >= i) { soft(a, b, c, d, true); return; }
    soft(a, b, c, d, false);
    a = a + 255 >> 8; b = b + 255 >> 8; c >>= 8; d >>= 8;
    int E = e >> 8, F = f >> 8, G = g + 255 >> 8, I = i + 255 >> 8;
    hit(a, b, c, F, 255); hit(a, F, E, I, 255); hit(G, F, c, I, 255); hit(a, I, c, d, 255);
    innerEdge(e, f, g, i);
  }
  void rect(float l, float t, float r, float b, Ink i) {
    if (i.shadow > 0) {
      if (i.blur != null) return;
      Mat was = shifted(i);
      rect(l, t, r, b, shadow(i));
      m = was;
      i = lit(i);
    }
    if (i.effect != null || i.blur != null || !m.staysRect() || i.style == 2 && i.width != 0 || i.style == 1 && i.width != 0 && (i.join != 0 || i.miter < 1.41421356f)) { Lines p = new Lines(); p.rect(l, t, r, b, true); path(p, i); return; }
    use(i);
    RectF d = new RectF();
    m.map(d, new RectF(l, t, r, b));
    if (i.style == 0 || i.style == 2) { rect(d, i.smooth()); return; }
    if (i.width == 0) { hair(d.left, d.top, d.right, d.top); hair(d.right, d.bottom, d.right, d.top); hair(d.right, d.bottom, d.left, d.bottom); hair(d.left, d.top, d.left, d.bottom); return; }
    float x = Math.abs(m.a * i.width) + Math.abs(m.b * i.width), y = Math.abs(m.d * i.width) + Math.abs(m.e * i.width);
    frame(d, x, y, i.smooth());
  }

  // ----- outlines

  // What is to be filled, or followed by the thinnest pen.
  static Lines outline(Ink i, Lines p, float width, boolean[] hair) {
    if (i.effect != null) { Effect.filled = false; Lines q = i.effect.on(p, i.style == 2 && width == 0 ? 0 : i.style, width, i.cap); if (q != null) p = q; if (Effect.filled) return p; }
    if (i.style == 0) return p;
    if (width == 0) { hair[0] = i.style == 1; return p; }
    return Pen.stroke(p, width, i.miter, i.cap, i.join, i.style == 2);
  }
  private static float fast(float x, float y) { x = Math.abs(x); y = Math.abs(y); return x > y ? x + y / 2 : y + x / 2; }
  // The shadow of what is to be drawn is the same thing, moved, soft and of another colour.
  private static Ink shadow(Ink i) {
    Ink s = new Ink(i);
    s.shadow = 0;
    s.tint = null;
    s.blur = new Blur(i.shadow, 0);
    s.color = i.shadowColor >>> 24 == 255 ? i.shadowColor & 0xffffff | i.color & 0xff000000 : i.shadowColor;
    return s;
  }
  private Mat shifted(Ink i) { Mat was = m; m = new Mat(m).pre(Mat.moved(i.shadowX, i.shadowY)); return was; }
  private static Ink lit(Ink i) { Ink s = new Ink(i); s.shadow = 0; return s; }
  void path(Lines p, Ink i) {
    if (clip.n == 0) return;
    if (i.shadow > 0) {
      if (i.blur != null) return;
      Mat was = shifted(i);
      path(p, shadow(i));
      m = was;
      i = lit(i);
    }
    use(i);
    float width = i.width;
    int whole = 255;
    if (i.style == 1 && width > 0 && i.smooth() && m.flat()) { // a pen thinner than a dot is one that covers less
      float a = fast(m.a * width, m.d * width), b = fast(m.b * width, m.e * width);
      if (a <= 1 && b <= 1) {
        float c = (a + b) / 2;
        width = 0;
        if (c != 1 && way == 3 && odd == null) { Ink t = new Ink(i); t.color = i.color & 0xffffff | (i.color >>> 24) * (int) (c * 256) >> 8 << 24; use(t); }
      }
    }
    boolean[] hair = new boolean[1];
    Lines d = outline(i, p, width, hair).by(m);
    if (hair[0]) { hairs(d); return; }
    if (i.blur != null && soft(d, i.blur, i.style == 0)) return;
    fill(d, i.smooth());
  }
  private void fill(Lines d, boolean smooth) { // of the screen
    if (!Cover.of(d, smooth, clip.l, clip.t, clip.R, clip.b)) return;
    int w = Cover.r - Cover.l;
    edge = !smooth ? 0 : Cover.small ? 2 : 1;
    hit(Cover.l, Cover.t, Cover.r, Cover.b, Cover.mask, Cover.l, Cover.t, w, 255);
  }
  private boolean soft(Lines d, Blur b, boolean filled) { // false: nothing can be made softer
    float sigma = Math.min(128, m.radius(b.sigma));
    if (filled && b.kind < 2 && d.isRect() != 0) {
      RectF r = new RectF();
      d.bounds(r);
      int[] at = new int[4];
      Soft s = Soft.of(r, sigma, at);
      if (s != null) { stretched(s, at[0], at[1], at[2], at[3]); return true; }
    }
    if (!Soft.fits(sigma)) return false;
    int far = Math.min(128, (int) Math.ceil(1.5f * sigma - 0.5f));
    if (!Cover.of(d, true, clip.l - far, clip.t - far, clip.R + far, clip.b + far)) return true;
    int l = Cover.l, t = Cover.t;
    Soft s = new Soft(Cover.mask, Cover.r - l, Cover.b - t, b.kind, sigma);
    l -= s.edge;
    t -= s.edge;
    edge = 2;
    hit(l, t, l + s.w, t + s.h, s.out, l, t, s.w, 255);
    return true;
  }
  private void stretched(Soft s, int l, int t, int r, int b) {
    int x0 = l + s.cx, x1 = r - (s.w - s.cx - 1), y0 = t + s.cy, y1 = b - (s.h - s.cy - 1), X = r - s.w, Y = b - s.h;
    edge = 2;
    hit(l, t, x0, y0, s.out, l, t, s.w, 255);
    hit(x1, t, r, y0, s.out, X, t, s.w, 255);
    hit(l, y1, x0, b, s.out, l, Y, s.w, 255);
    hit(x1, y1, r, b, s.out, X, Y, s.w, 255);
    hit(x0, y0, x1, y1, 255);
    for (int y = t; y < y0; y++) run(x0, y, x1, s.out[(y - t) * s.w + s.cx] & 255);
    for (int y = y1; y < b; y++) run(x0, y, x1, s.out[(y - Y) * s.w + s.cx] & 255);
    for (int x = l; x < x0; x++) column(x, y0, y1, s.out[s.cy * s.w + x - l] & 255);
    for (int x = x1; x < r; x++) column(x, y0, y1, s.out[s.cy * s.w + x - X] & 255);
  }
  private void hairs(Lines d) {
    float[] a = d.at;
    float x = 0, y = 0, sx = 0, sy = 0;
    for (int k = 0, j = 0; k < d.n; k++) {
      int kind = d.kinds[k];
      if (kind == 0) { x = sx = a[j]; y = sy = a[j + 1]; }
      else if (kind == 5) { if (x != sx || y != sy) hair(x, y, sx, sy); x = sx; y = sy; }
      else if (kind == 1) { hair(x, y, a[j], a[j + 1]); x = a[j]; y = a[j + 1]; }
      else {
        int n = Lines.points(kind) * 2;
        float ex = a[j + n - 2], ey = a[j + n - 1];
        hairs(kind == 2 ? new float[] { x, y, a[j], a[j + 1], ex, ey } : new float[] { x, y, a[j], a[j + 1], a[j + 2], a[j + 3], ex, ey }, kind == 2 ? level(x, y, a[j], a[j + 1], ex, ey) : 6);
        x = ex; y = ey;
      }
      j += Lines.points(kind) * 2;
    }
  }
  private static int level(float x0, float y0, float x1, float y1, float x2, float y2) {
    int a = Cover.up(Math.abs((x0 + x2) * 0.5f - x1)), b = Cover.up(Math.abs((y0 + y2) * 0.5f - y1));
    return Math.min(5, 33 - Integer.numberOfLeadingZeros(a > b ? a + (b >> 1) : b + (a >> 1)) >> 1);
  }
  private void hairs(float[] p, int level) {
    int e = p.length - 2;
    if (level == 0) { hair(p[0], p[1], p[e], p[e + 1]); return; }
    float[] r = new float[14];
    if (e == 4) Bend.half(p, r); else Bend.cutCubic(p, 0, r, 0, 0.5f);
    hairs(Arrays.copyOf(r, e + 2), level - 1);
    hairs(Arrays.copyOfRange(r, e, e * 2 + 2), level - 1);
  }
  private void hair(float x0, float y0, float x1, float y1) { // a line as thin as can be
    float[] p = { x0, y0, x1, y1 };
    int more = ink.smooth() ? 1 : 0;
    if (!within(p, clip.l - more, clip.t - more, clip.R + more, clip.b + more)) return;
    int a = (int) (p[0] * 64), b = (int) (p[1] * 64), c = (int) (p[2] * 64), d = (int) (p[3] * 64);
    if (ink.smooth()) { thin(a, b, c, d); return; }
    int dx = c - a, dy = d - b;
    if (Math.abs(dx) > Math.abs(dy)) {
      if (a > c) { int t = a; a = c; c = t; t = b; b = d; d = t; }
      int i = a + 32 >> 6, e = c + 32 >> 6;
      if (i == e) return;
      int slope = (int) (((long) dy << 16) / dx), y = (b << 10) + (slope * (32 - a & 63) >> 6);
      if (slope == 0) { hit(i, y >> 16, e, (y >> 16) + 1, 255); return; }
      for (; i < e; i++, y += slope) hit(i, y >> 16, i + 1, (y >> 16) + 1, 255);
    } else {
      if (b > d) { int t = a; a = c; c = t; t = b; b = d; d = t; }
      int i = b + 32 >> 6, e = d + 32 >> 6;
      if (i == e) return;
      int slope = (int) (((long) dx << 16) / dy), x = (a << 10) + (slope * (32 - b & 63) >> 6);
      if (slope == 0) { hit(x >> 16, i, (x >> 16) + 1, e, 255); return; }
      for (; i < e; i++, x += slope) hit(x >> 16, i, (x >> 16) + 1, i + 1, 255);
    }
  }
  private static boolean within(float[] p, float l, float t, float r, float b) { // the part of a line that is in a rectangle
    float w = Math.abs(p[2] - p[0]), h = Math.abs(p[3] - p[1]);
    if (out(Math.max(p[0], p[2]), l, w) || out(r, Math.min(p[0], p[2]), w) || out(Math.max(p[1], p[3]), t, h) || out(b, Math.min(p[1], p[3]), h)) return false;
    float[] q = { p[0], p[1], p[2], p[3] };
    int i = q[1] < q[3] ? 0 : 2, j = 2 - i;
    if (q[i + 1] < t) { p[i] = Cover.across(q, t); p[i + 1] = t; }
    if (q[j + 1] > b) { p[j] = Cover.across(q, b); p[j + 1] = b; }
    i = p[0] < p[2] ? 0 : 2;
    j = 2 - i;
    if ((p[j] <= l || p[i] >= r) && p[i] < p[j]) return false;
    if (p[i] < l) { p[i + 1] = Cover.along(q, l); p[i] = l; }
    if (p[j] > r) { p[j + 1] = Cover.along(q, r); p[j] = r; }
    return true;
  }
  private static boolean out(float a, float b, float size) { return a <= b && (a < b || size > 0); }
  private void dot(int way, int i, int at, int end, int much) { if (way == 1) run(i, at, end, much); else if (way == 2) column(at, i, end, much); else if (end > i) run(at, i, at + 1, much); }
  private void thin(int x0, int y0, int x1, int y1) { // it covers two dots of each column or row, each in part
    if (Math.abs(x1 - x0) > 511 * 64 || Math.abs(y1 - y0) > 511 * 64) {
      int hx = (x0 >> 1) + (x1 >> 1), hy = (y0 >> 1) + (y1 >> 1);
      thin(x0, y0, hx, hy);
      thin(hx, hy, x1, y1);
      return;
    }
    boolean across = Math.abs(x1 - x0) > Math.abs(y1 - y0);
    if (!across) { int t = x0; x0 = y0; y0 = t; t = x1; x1 = y1; y1 = t; }
    if (x0 > x1) { int t = x0; x0 = x1; x1 = t; t = y0; y0 = y1; y1 = t; }
    if (x0 == x1 && y0 == y1) return;
    int i = x0 >> 6, e = x1 + 63 >> 6, f = y0 << 10, slope = 0;
    if (y0 != y1) { slope = (y1 - y0 << 16) / (x1 - x0); f += slope * (32 - (x0 & 63)) + 32 >> 6; }
    int how = across ? 1 : slope == 0 ? 2 : 0;
    int first = e - i == 1 ? x1 - x0 : 64 - (x0 & 63), last = e - i == 1 ? 0 : x1 & 63;
    f += 32768;
    int a = f >> 8 & 255;
    dot(how, i, f >> 16, i + 1, a * first >> 6);
    dot(how, i, (f >> 16) - 1, i + 1, (255 - a) * first >> 6);
    f += slope;
    i++;
    int full = e - (last > 0 ? 1 : 0);
    if (slope == 0 && full > i) { dot(how, i, f >> 16, full, a); dot(how, i, (f >> 16) - 1, full, 255 - a); i = full; }
    for (; i < full; i++, f += slope) { a = f >> 8 & 255; dot(how, i, f >> 16, i + 1, a); dot(how, i, (f >> 16) - 1, i + 1, 255 - a); }
    if (last > 0) { a = f >> 8 & 255; dot(how, e - 1, f >> 16, e, a * last >> 6); dot(how, e - 1, (f >> 16) - 1, e, (255 - a) * last >> 6); }
  }

  // ----- pictures

  private Ink of(Shade s, Ink i) { Ink r = new Ink(); if (i != null) { r.set(i); r.style = 0; r.effect = null; r.shadow = 0; } r.shade = s; return r; }
  void picture(Bits b, float x, float y, Ink i) { part(b, 0, 0, b.w, b.h, new RectF(x, y, x + b.w, y + b.h), i); }
  void part(Bits b, int l, int t, int r, int d, RectF dst, Ink i) { // of a picture goes to a rectangle
    if (b.gone || clip.n == 0) return;
    if (r <= l || d <= t || !(dst.left < dst.right && dst.top < dst.bottom)) return;
    float sx = dst.width() / (r - l), sy = dst.height() / (d - t);
    Mat in = new Mat().set(sx, 0, dst.left - l * sx, 0, sy, dst.top - t * sy);
    l = Math.max(l, 0); t = Math.max(t, 0); r = Math.min(r, b.w); d = Math.min(d, b.h); // what is not in the picture is not drawn
    if (l >= r || t >= d) return;
    if (l > 0 || t > 0) in.pre(Mat.moved(l, t));
    Mat all = new Mat().to(m, in);
    float fw = r - l, fh = d - t;
    if (b.config != 2 && (i == null || i.blur == null) && all.straight() && (all.moves() || all.a >= 0 && all.e >= 0)) {
      int x = Tiled.round(all.c), y = Tiled.round(all.f);
      if (all.moves() || Tiled.round(all.x(fw, 0)) == x + r - l && Tiled.round(all.y(0, fh)) == y + d - t) { sprite(b, l, t, r - l, d - t, x, y, i); return; }
    }
    Tiled s = new Tiled(b, 0, 0);
    s.l = l; s.t = t; s.w = r - l; s.h = d - t;
    Mat was = m;
    m = all;
    rect(0, 0, fw, fh, of(s, i));
    m = was;
  }
  private void sprite(Bits b, int l, int t, int w, int h, int x, int y, Ink i) {
    int L = Math.max(x, clip.l), T = Math.max(y, clip.t), R = Math.min(x + w, clip.R), B = Math.min(y + h, clip.b);
    if (L >= R || T >= B) return;
    if (over(L, T, R, B)) {
      int[] p = parts(L, T, R, B);
      Bits top = to;
      if (top.past != null) {
        to = top.past;
        for (int k = 4; k < p.length; k += 4) sprite(b, l + p[k] - x, t + p[k + 1] - y, p[k + 2] - p[k], p[k + 3] - p[k + 1], p[k], p[k + 1], i);
        to = top;
      }
      L = p[0]; T = p[1]; R = p[2]; B = p[3];
      if (L >= R || T >= B) return;
      l += L - x; t += T - y; w = R - L; h = B - T; x = L; y = T;
    }
    int from = (t + T - y) * b.w + l + L - x;
    int a = i == null ? 255 : i.color >>> 24, how = i == null || i.way == null ? 3 : i.way.way;
    if (how == 3 && (i == null || i.tint == null && (i.way == null || i.way.kind == 0)) && (a == 255 || b.config == 6 || b.config == 4 && to.kind() == 1)) {
      boolean low = to.kind() == 1;
      int rule = b.config == 4 && low ? 9 : b.clear ? 3 : 4;
      int cw = clip.R - clip.l;
      Dots.put(to.dots, (T - to.oy) * to.w + L - to.ox, to.w, R - L, B - T, b.dots, from, b.w, rule == 9 ? a << 24 : 0, null, 0, 0, clip.mask(), (T - clip.t) * cw + L - clip.l, cw, 3, rule == 9 ? 255 : a, to.kind(), low && b.config != 4 && i != null && (i.flags & 4) != 0 ? rule | 16 : rule, L - to.ox, T - to.oy);
      to.changes++;
      return;
    }
    Tiled s = new Tiled(b, 0, 0);
    s.l = l; s.t = t; s.w = w; s.h = h;
    Mat was = m;
    m = Mat.moved(x, y);
    use(of(s, i));
    hit(x, y, x + w, y + h, 255);
    m = was;
  }
  void paint(Ink i) { use(i); hit(clip.l, clip.t, clip.R, clip.b, 255); }
  void color(int c, int how) { Ink i = new Ink(); i.color = c; if (how != 3) i.way = new Way(how, 0, 0, 0, false); paint(i); }

  // Triangles, with colours or a shader's places at their corners.
  void triangles(int kind, float[] at, int from, int n, float[] tex, int texFrom, int[] colors, int colorFrom, short[] index, int indexFrom, int indexN, Ink i) {
    int all = index == null ? n : indexN;
    float[] p = new float[n * 2];
    m.map(p, 0, at, from, n);
    Mat was = m;
    Shade had = i.shade;
    for (int k = 0; k + 2 < all; k += kind == 0 ? 3 : 1) {
      int a = kind == 2 ? 0 : k, b = k + 1, c = k + 2;
      if (index != null) { a = index[indexFrom + a]; b = index[indexFrom + b]; c = index[indexFrom + c]; }
      Lines l = new Lines();
      l.move(p[a * 2], p[a * 2 + 1]);
      l.line(p[b * 2], p[b * 2 + 1]);
      l.line(p[c * 2], p[c * 2 + 1]);
      l.close();
      Ink j = new Ink(i);
      Mat place = square(p, a, b, c, 0);
      if (tex == null) j.shade = null;
      else if (had != null) {
        Mat t = square(tex, a, b, c, texFrom).inverse();
        if (t == null) continue;
        m = new Mat().to(place, t);
      }
      if (colors != null) {
        Mat back = place.inverse();
        if (back == null) continue;
        Corners g = new Corners(back, colors[colorFrom + a], colors[colorFrom + b], colors[colorFrom + c]);
        if (tex != null && had != null) { g.under = j.shade; g.m = m; g.smooth = i.filters(); }
        j.shade = g;
        m = new Mat();
      }
      use(j);
      fill(l, false);
      m = was;
    }
  }
  private static Mat square(float[] p, int a, int b, int c, int o) {
    float x = p[o + a * 2], y = p[o + a * 2 + 1];
    return new Mat().set(p[o + b * 2] - x, p[o + c * 2] - x, x, p[o + b * 2 + 1] - y, p[o + c * 2 + 1] - y, y);
  }

  // ----- letters

  void text(char[] c, int from, int n, float x, float y, Ink i) {
    if (n <= 0 || clip.n == 0) return;
    Run r = Font.run(i, c, from, n);
    x -= Font.shift(i, r.wide);
    letters(r, x, y, null, i);
    if ((i.flags & 24) != 0) {
      float w = Math.max(i.size / 18, 1);
      Ink j = new Ink(i);
      j.style = 0;
      if ((i.flags & 8) != 0) rect(x, y + i.size / 9 - 0.5f * w, x + r.wide, y + i.size / 9 + 0.5f * w, j);
      if ((i.flags & 16) != 0) rect(x, y - i.size * 6 / 21 - 0.5f * w, x + r.wide, y - i.size * 6 / 21 + 0.5f * w, j);
    }
  }
  void letters(Run r, float x, float y, float[] places, Ink i) {
    if (i.shadow > 0) {
      if (i.blur != null) return;
      Mat was = shifted(i);
      letters(r, x, y, places, shadow(i));
      m = was;
      i = lit(i);
    }
    if (i.style == 1 && i.width == 0 || !m.flat() || Strike.big(i, m)) {
      for (int k = 0; k < r.n; k++) path(places == null ? r.outline(k, i, x + r.at[k], y) : r.outline(k, i, places[r.first[k] * 2], places[r.first[k] * 2 + 1]), i);
      return;
    }
    use(i);
    byte[] gamma = Font.gamma(i);
    edge = i.smooth() || i.blur != null ? 2 : 3;
    boolean fine = (i.flags & 128) != 0;
    int hx = fine && m.a != 0 ? 0x2000 : 0x8000, hy = fine && m.d != 0 ? 0x2000 : 0x8000; // between dots only along the line
    if (fine && m.a != 0 && m.d != 0) hx = hy = 0x2000;
    Strike[] s = r.strikes(i, m, 0);
    for (int k = 0; k < r.n; k++) {
      float px = places == null ? x + r.at[k] : places[r.first[k] * 2], py = places == null ? y : places[r.first[k] * 2 + 1];
      int fx = (int) (m.x(px, py) * 65536) + hx, fy = (int) (m.y(px, py) * 65536) + hy;
      Letter g = s[k].letter(r.glyphs[k], hx == 0x2000 ? fx >> 14 & 3 : 0, hy == 0x2000 ? fy >> 14 & 3 : 0, gamma);
      if (g.w == 0) continue;
      int gx = (fx >> 16) + g.l, gy = (fy >> 16) + g.t;
      hit(gx, gy, gx + g.w, gy + g.h, g.mask, gx, gy, g.w, 255);
    }
  }
}
final class Corners extends Shade { // three colours that go over into each other
  final Mat back; final int a, b, c; Shade under; Mat m; boolean smooth;
  Corners(Mat back, int a, int b, int c) { this.back = back; this.a = a; this.b = b; this.c = c; }
  private static int mix(int a, int b, int c, int s, float u, float v) { a = a >>> s & 255; return Math.max(0, Math.min(255, (int) (a + ((b >>> s & 255) - a) * u + ((c >>> s & 255) - a) * v))); }
  void fill(int[] to, int x, int y, int w, int h, Mat all, int ink) {
    if (under != null) { if (under instanceof Tiled) ((Tiled) under).smooth = smooth; under.fill(to, x, y, w, h, m, ink); }
    int[] o = under == null ? to : new int[w * h];
    for (int j = 0; j < h; j++) for (int i = 0; i < w; i++) {
      float u = back.x(x + i + 0.5f, y + j + 0.5f), v = back.y(x + i + 0.5f, y + j + 0.5f);
      o[j * w + i] = Dots.made(mix(a, b, c, 24, u, v) << 24 | mix(a, b, c, 16, u, v) << 16 | mix(a, b, c, 8, u, v) << 8 | mix(a, b, c, 0, u, v));
    }
    if (under != null) Dots.put(to, 0, w, w, h, o, 0, w, 0, null, 0, 0, null, 0, 0, 14, 255, 0);
  }
}

final class Canvas$Native {
  private static Board of(int p) { return (Board) Handles.at(p); }
  private static Board of(Canvas c) { return (Board) Handles.at(c.mNativeCanvas); }
  static boolean isOpaque(Canvas c) { Board b = of(c); return b.to == null || !b.to.clear; }
  static int getWidth(Canvas c) { Board b = of(c); return b.to == null ? 0 : b.to.w; }
  static int getHeight(Canvas c) { Board b = of(c); return b.to == null ? 0 : b.to.h; }
  static int save(Canvas c) { return of(c).save(3); }
  static int save(Canvas c, int how) { return of(c).save(how); }
  static void restore(Canvas c) { Board b = of(c); if (b.depth <= 1) throw new IllegalStateException("Underflow in restore"); b.restore(); }
  static int getSaveCount(Canvas c) { return of(c).depth; }
  static void restoreToCount(Canvas c, int n) { if (n < 1) throw new IllegalArgumentException("Underflow in restoreToCount"); Board b = of(c); while (b.depth > n) b.restore(); }
  static void translate(Canvas c, float x, float y) { of(c).m.pre(Mat.moved(x, y)); }
  static void scale(Canvas c, float x, float y) { of(c).m.pre(Mat.sized(x, y)); }
  static void rotate(Canvas c, float d) { of(c).m.pre(Mat.turned(d)); }
  static void skew(Canvas c, float x, float y) { of(c).m.pre(new Mat().set(1, x, 0, y, 1, 0)); }
  static boolean clipRect(Canvas c, RectF r) { return native_clipRect(c.mNativeCanvas, r.left, r.top, r.right, r.bottom, 1); }
  static boolean clipRect(Canvas c, Rect r) { return native_clipRect(c.mNativeCanvas, r.left, r.top, r.right, r.bottom, 1); }
  static boolean clipRect(Canvas c, float l, float t, float r, float b) { return native_clipRect(c.mNativeCanvas, l, t, r, b, 1); }
  static boolean clipRect(Canvas c, int l, int t, int r, int b) { return native_clipRect(c.mNativeCanvas, l, t, r, b, 1); }
  static void drawPoints(Canvas c, float[] p, int from, int n, Paint i) { Board b = of(c); for (int k = 0; k + 1 < n; k += 2) point(b, p[from + k], p[from + k + 1], Ink.of(i.mNativePaint)); }
  static void drawPoint(Canvas c, float x, float y, Paint i) { point(of(c), x, y, Ink.of(i.mNativePaint)); }
  private static void point(Board b, float x, float y, Ink i) {
    Ink j = new Ink(i);
    j.style = 0;
    j.effect = null;
    float r = i.width / 2;
    if (r == 0) { Mat m = b.m; float px = Cover.down(m.x(x, y)), py = Cover.down(m.y(x, y)); b.m = new Mat(); b.rect(px, py, px + 1, py + 1, j); b.m = m; }
    else if (i.cap == 1) { Lines l = new Lines(); l.oval(x - r, y - r, x + r, y + r, true); b.path(l, j); }
    else b.rect(x - r, y - r, x + r, y + r, j);
  }
  static void drawLines(Canvas c, float[] p, int from, int n, Paint i) { for (int k = 0; k + 3 < n; k += 4) native_drawLine(c.mNativeCanvas, p[from + k], p[from + k + 1], p[from + k + 2], p[from + k + 3], i.mNativePaint); }
  static void freeCaches() {}
  static void freeTextLayoutCaches() {}
  static int initRaster(int bitmap) { return Handles.of(new Board(bitmap == 0 ? null : Bits.of(bitmap))); }
  static void copyNativeCanvasState(int from, int to) { Board a = of(from), b = of(to); if (a != null && b != null) { b.m = new Mat(a.m); if (a.to != null && b.to != null) { b.clip = new Area(a.clip); b.clip.join(new Area(0, 0, b.to.w, b.to.h), 1); } } }
  private static Ink ink(int p) { return p == 0 ? null : Ink.of(p); }
  static int native_saveLayer(int p, RectF r, int i, int how) { return of(p).layer(r, ink(i), how); }
  static int native_saveLayer(int p, float l, float t, float r, float b, int i, int how) { return of(p).layer(new RectF(l, t, r, b), ink(i), how); }
  static int native_saveLayerAlpha(int p, RectF r, int a, int how) { Ink i = new Ink(); i.color = a << 24; return of(p).layer(r, i, how); }
  static int native_saveLayerAlpha(int p, float l, float t, float r, float b, int a, int how) { return native_saveLayerAlpha(p, new RectF(l, t, r, b), a, how); }
  static void native_concat(int p, int m) { of(p).m.pre(new Mat(Mat.of(m))); }
  static void native_setMatrix(int p, int m) { of(p).m.set(m == 0 ? new Mat() : Mat.of(m)); }
  static boolean native_clipRect(int p, float l, float t, float r, float b, int how) {
    Board c = of(p);
    if (!c.m.staysRect()) { Lines q = new Lines(); q.rect(l, t, r, b, true); return clip(c, q, how); }
    RectF d = new RectF();
    c.m.map(d, new RectF(l, t, r, b));
    return c.clip.join(new Area(Cover.near(d.left), Cover.near(d.top), Cover.near(d.right), Cover.near(d.bottom)), how);
  }
  private static boolean clip(Board c, Lines q, int how) {
    Area a = new Area();
    a.lines(q.by(c.m), c.to == null ? c.clip : new Area(c.to.ox, c.to.oy, c.to.ox + c.to.w, c.to.oy + c.to.h));
    return c.clip.join(a, how);
  }
  static boolean native_clipPath(int p, int path, int how) { return clip(of(p), Lines.of(path), how); }
  static boolean native_clipRegion(int p, int r, int how) { return of(p).clip.join(Area.of(r), how); }
  static void nativeSetDrawFilter(int p, int f) {}
  static boolean native_getClipBounds(int p, Rect r) {
    Board c = of(p);
    RectF d = new RectF();
    Mat back = c.m.inverse();
    if (c.clip.n > 0 && back != null) back.map(d, new RectF(c.clip.l, c.clip.t, c.clip.R, c.clip.b));
    r.set(Cover.near(d.left), Cover.near(d.top), Cover.near(d.right), Cover.near(d.bottom));
    return c.clip.n > 0;
  }
  static void native_getCTM(int p, int m) { Mat.of(m).set(of(p).m); }
  static boolean native_quickReject(int p, RectF r) { return native_quickReject(p, r.left, r.top, r.right, r.bottom); }
  static boolean native_quickReject(int p, int path) { RectF r = new RectF(); Lines l = Lines.of(path); l.bounds(r); return l.n == 0 || native_quickReject(p, r); }
  static boolean native_quickReject(int p, float l, float t, float r, float b) {
    Board c = of(p);
    if (c.clip.n == 0) return true;
    RectF d = new RectF();
    c.m.map(d, new RectF(l, t, r, b));
    return d.left >= c.clip.R + 1 || d.right <= c.clip.l - 1 || d.top >= c.clip.b + 1 || d.bottom <= c.clip.t - 1;
  }
  static void native_drawRGB(int p, int r, int g, int b) { of(p).color(0xff000000 | r << 16 | g << 8 | b, 3); }
  static void native_drawARGB(int p, int a, int r, int g, int b) { of(p).color(a << 24 | r << 16 | g << 8 | b, 3); }
  static void native_drawColor(int p, int c) { of(p).color(c, 3); }
  static void native_drawColor(int p, int c, int how) { of(p).color(c, how); }
  static void native_drawPaint(int p, int i) { of(p).paint(ink(i)); }
  static void native_drawLine(int p, float x0, float y0, float x1, float y1, int i) {
    Lines l = new Lines();
    l.move(x0, y0);
    l.line(x1, y1);
    Ink j = ink(i);
    if (j.style != 1) { j = new Ink(j); j.style = 1; }
    if (x0 == x1 && y0 == y1 && j.cap != 0) { point(of(p), x0, y0, j); return; }
    of(p).path(l, j);
  }
  static void native_drawRect(int p, RectF r, int i) { native_drawRect(p, r.left, r.top, r.right, r.bottom, i); }
  static void native_drawRect(int p, float l, float t, float r, float b, int i) { of(p).rect(l, t, r, b, ink(i)); }
  static void native_drawOval(int p, RectF r, int i) { Lines l = new Lines(); l.oval(r.left, r.top, r.right, r.bottom, true); of(p).path(l, ink(i)); }
  static void native_drawCircle(int p, float x, float y, float r, int i) { if (r < 0) r = 0; Lines l = new Lines(); l.oval(x - r, y - r, x + r, y + r, true); of(p).path(l, ink(i)); }
  static void native_drawArc(int p, RectF r, float a, float s, boolean middle, int i) {
    if (Math.abs(s) >= 360) { native_drawOval(p, r, i); return; }
    Lines l = new Lines();
    if (middle) l.move(r.centerX(), r.centerY());
    l.arcTo(r, a, s, !middle);
    if (middle) l.close();
    of(p).path(l, ink(i));
  }
  static void native_drawRoundRect(int p, RectF r, float x, float y, int i) { if (x <= 0 || y <= 0) { native_drawRect(p, r, i); return; } 
    float w = r.right - r.left, h = r.bottom - r.top;
    if (w < x + x || h < y + y) { float s = Math.min(w / (x + x), h / (y + y)); x *= s; y *= s; }
    Lines l = new Lines(); l.round(r.left, r.top, r.right, r.bottom, x, y, true); of(p).path(l, ink(i));
  }
  static void native_drawPath(int p, int path, int i) { of(p).path(Lines.of(path), ink(i)); }
  private static Ink filtered(Ink i) { Ink j = i == null ? new Ink() : new Ink(i); j.flags |= 2; return j; }
  static void native_drawBitmap(Canvas c, int p, int b, float x, float y, int i, int canvas, int screen, int bitmap) {
    Board o = of(p);
    if (canvas == bitmap || canvas == 0 || bitmap == 0) { o.picture(Bits.of(b), x, y, screen != 0 && screen != bitmap ? filtered(ink(i)) : ink(i)); return; }
    float s = canvas / (float) bitmap;
    Mat was = new Mat(o.m);
    o.m.pre(Mat.moved(x, y)).pre(Mat.sized(s, s));
    o.picture(Bits.of(b), 0, 0, filtered(ink(i)));
    o.m = was;
  }
  static void native_drawBitmap(Canvas c, int p, int b, Rect from, RectF to, int i, int screen, int bitmap) {
    Bits q = Bits.of(b);
    Ink j = screen != 0 && screen != bitmap ? filtered(ink(i)) : ink(i);
    if (from == null) of(p).part(q, 0, 0, q.w, q.h, to, j); else of(p).part(q, from.left, from.top, from.right, from.bottom, to, j);
  }
  static void native_drawBitmap(int p, int b, Rect from, Rect to, int i, int screen, int bitmap) { native_drawBitmap(null, p, b, from, new RectF(to), i, screen, bitmap); }
  static void native_drawBitmap(int p, int[] colors, int from, int row, float x, float y, int w, int h, boolean alpha, int i) {
    Bits b = new Bits(w, h, 6);
    Dots.turn(b.dots, 0, w, w, h, colors, from, row, 0);
    if (!alpha) Dots.put(b.dots, 0, w, w, h, null, 0, 0, 0xff000000, null, 0, 0, null, 0, 0, 16, 255, 0);
    of(p).picture(b, x, y, ink(i));
  }
  static void nativeDrawBitmapMatrix(int p, int b, int m, int i) { Board o = of(p); Mat was = new Mat(o.m); o.m.pre(new Mat(Mat.of(m))); o.picture(Bits.of(b), 0, 0, ink(i)); o.m = was; }
  static void nativeDrawBitmapMesh(int p, int b, int w, int h, float[] at, int from, int[] colors, int cFrom, int i) {
    Bits q = Bits.of(b);
    float[] tex = new float[(w + 1) * (h + 1) * 2];
    short[] index = new short[w * h * 6];
    for (int y = 0, k = 0; y <= h; y++) for (int x = 0; x <= w; x++) { tex[k++] = (float) q.w * x / w; tex[k++] = (float) q.h * y / h; }
    for (int y = 0, k = 0; y < h; y++) for (int x = 0; x < w; x++) { int a = y * (w + 1) + x, c = a + w + 1; index[k++] = (short) a; index[k++] = (short) c; index[k++] = (short) (c + 1); index[k++] = (short) a; index[k++] = (short) (c + 1); index[k++] = (short) (a + 1); }
    Ink j = i == 0 ? new Ink() : new Ink(ink(i));
    j.shade = new Tiled(q, 0, 0);
    of(p).triangles(0, at, from, tex.length / 2, tex, 0, colors, cFrom, index, 0, index.length, j);
  }
  static void nativeDrawVertices(int p, int kind, int n, float[] at, int from, float[] tex, int tFrom, int[] colors, int cFrom, short[] index, int iFrom, int iN, int i) { of(p).triangles(kind, at, from, n / 2, tex, tFrom, colors, cFrom, index, iFrom, iN, ink(i)); }
  static void native_drawText(int p, char[] c, int from, int n, float x, float y, int bidi, int i) { of(p).text(c, from, n, x, y, ink(i)); }
  static void native_drawText(int p, String s, int from, int to, float x, float y, int bidi, int i) { of(p).text(s.toCharArray(), from, to - from, x, y, ink(i)); }
  static void native_drawTextRun(int p, String s, int from, int to, int f, int t, float x, float y, int bidi, int i) { native_drawText(p, s, from, to, x, y, bidi, i); }
  static void native_drawTextRun(int p, char[] c, int from, int n, int f, int m, float x, float y, int bidi, int i) { native_drawText(p, c, from, n, x, y, bidi, i); }
  static void native_drawPosText(int p, char[] c, int from, int n, float[] at, int i) { of(p).letters(Font.run(ink(i), c, from, n), 0, 0, at, ink(i)); }
  static void native_drawPosText(int p, String s, float[] at, int i) { native_drawPosText(p, s.toCharArray(), 0, s.length(), at, i); }
  static void native_drawTextOnPath(int p, char[] c, int from, int n, int path, float across, float down, int bidi, int i) {
    Ink k = ink(i);
    Run r = Font.run(k, c, from, n);
    Measure m = new Measure(Lines.of(path), false);
    float x = across + (k.align == 1 ? (m.length - r.wide) / 2 : k.align == 2 ? m.length - r.wide : 0);
    for (int g = 0; g < r.n; g++) of(p).path(m.bent(r.outline(g, k, x + r.at[g], down)), k);
  }
  static void native_drawTextOnPath(int p, String s, int path, float x, float y, int bidi, int i) { native_drawTextOnPath(p, s.toCharArray(), 0, s.length(), path, x, y, bidi, i); }
  static void finalizer(int p) { Handles.end(p); }
}
final class DrawFilter$Native { static void nativeDestructor(int p) { Handles.end(p); } }
final class PaintFlagsDrawFilter$Native { static int nativeConstructor(int clear, int set) { return Handles.of(new int[] { clear, set }); } }
final class Rasterizer$Native { static void finalizer(int p) { Handles.end(p); } }
final class LayerRasterizer$Native { static int nativeConstructor() { return Handles.of(new Object()); } static void nativeAddLayer(int p, int i, float x, float y) {} }

final class NinePatch$Native { // a picture of which some columns and rows become wider and higher
  static boolean isNinePatchChunk(byte[] b) { return b != null && b.length >= 32 && b[0] == 1; }
  static int validateNinePatchChunk(int bitmap, byte[] b) { if (b.length < 32) throw new RuntimeException("Array too small for chunk."); return Handles.of(b.clone()); }
  static void nativeFinalize(int p) { Handles.end(p); }
  static void nativeDraw(int canvas, RectF to, int b, int p, int i, int density, int bitmap) { draw(Board.of(canvas), to, Bits.of(b), (byte[]) Handles.at(p), i == 0 ? new Ink() : new Ink(Ink.of(i)), density, bitmap, null); }
  static void nativeDraw(int canvas, Rect to, int b, int p, int i, int density, int bitmap) { nativeDraw(canvas, new RectF(to), b, p, i, density, bitmap); }
  static int nativeGetTransparentRegion(int b, int p, Rect to) { Area a = new Area(); draw(null, new RectF(to), Bits.of(b), (byte[]) Handles.at(p), new Ink(), 0, 0, a); return a.n == 0 ? 0 : Handles.of(a); }
  private static int four(byte[] b, int i) { return b[i] & 255 | (b[i + 1] & 255) << 8 | (b[i + 2] & 255) << 16 | b[i + 3] << 24; }
  private static void draw(Board o, RectF to, Bits b, byte[] c, Ink i, int density, int bitmap, Area holes) {
    if (o != null && density != bitmap && density != 0 && bitmap != 0) {
      float s = density / (float) bitmap;
      Mat was = new Mat(o.m);
      o.m.pre(Mat.moved(to.left, to.top)).pre(Mat.sized(s, s));
      i.flags |= 2;
      draw(o, new RectF(0, 0, to.width() / s, to.height() / s), b, c, i, 0, 0, null);
      o.m = was;
      return;
    }
    if (to.isEmpty() || b.w == 0 || b.h == 0 || i.way == null && i.color >>> 24 == 0) return;
    int nx = c[1], ny = c[2], xs = 32, ys = xs + nx * 4, colors = ys + ny * 4;
    int stretchX = 0, stretchY = 0;
    for (int k = 0; k < nx; k += 2) stretchX += four(c, xs + k * 4 + 4) - four(c, xs + k * 4);
    for (int k = 0; k < ny; k += 2) stretchY += four(c, ys + k * 4 + 4) - four(c, ys + k * 4);
    float[] right = new float[nx + 1];
    int[] src = new int[nx + 1];
    boolean x0 = four(c, xs) == 0, wide = x0;
    float at = to.left;
    int was = 0, left = stretchX, fixed = b.w - stretchX;
    for (int k = x0 ? 1 : 0; k <= nx; k++, wide = !wide) {
      src[k] = k == nx ? b.w : four(c, xs + k * 4);
      int n = src[k] - was;
      if (k == nx) at = to.right; else if (wide) { at += n * (to.right - at - fixed) / left; left -= n; } else { at += n; fixed -= n; }
      right[k] = at;
      was = src[k];
    }
    boolean high = four(c, ys) == 0;
    float y = to.top;
    int sy = 0, color = 0;
    left = stretchY;
    fixed = b.h - stretchY;
    for (int j = high ? 1 : 0; j <= ny && sy < b.h; j++, high = !high) {
      int ey = j == ny ? b.h : four(c, ys + j * 4), n = ey - sy;
      float e = y;
      if (j == ny) e = to.bottom; else if (high) { e += n * (to.bottom - y - fixed) / left; left -= n; } else { e += n; fixed -= n; }
      int sx = 0;
      float x = to.left;
      for (int k = x0 ? 1 : 0; k <= nx && sx < b.w; k++) {
        int hint = four(c, colors + color++ * 4);
        if (sx < src[k] && right[k] > x && e > y) {
          if (hint == 0 && i.way == null) { if (holes != null) holes.join(new Area(Cover.near(x), Cover.near(y), Cover.near(right[k]), Cover.near(e)), 2); }
          else if (o != null) {
            int one = hint != 1 ? hint : src[k] - sx == 1 && ey - sy == 1 ? Dots.unmade(b.dots[sy * b.w + sx]) : 1;
            if (one != 1) { if (one != 0 || i.way != null) { Ink q = new Ink(i); int a = i.color >>> 24; q.color = hint != 1 ? one & 0xffffff | ((one >>> 24) * (a + (a >> 7)) >> 8) << 24 : one; q.style = 0; o.rect(x, y, right[k], e, q); } }
            else o.part(b, sx, sy, src[k], ey, new RectF(x, y, right[k], e), i);
          }
        }
        sx = src[k];
        x = right[k];
      }
      sy = ey;
      y = e;
    }
  }
}

final class Camera$Native { // places in three dimensions, as they look from 8 inches of 72 dots away
  private static float[][] of(Camera c) { return (float[][]) Handles.at(c.native_instance); } // the matrix first, then those that are kept
  static void nativeConstructor(Camera c) { c.native_instance = Handles.of(new float[][] { one(), { 0, 0, -8 } }); }
  static void nativeDestructor(Camera c) { Handles.end(c.native_instance); }
  private static float[] one() { return new float[] { 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0 }; }
  private static void set(Camera c, float[][] v) { int old = c.native_instance; c.native_instance = Handles.of(v); Handles.end(old); }
  static void save(Camera c) { float[][] o = of(c), r = new float[o.length + 1][]; System.arraycopy(o, 0, r, 0, o.length); r[o.length] = (float[]) o[0].clone(); set(c, r); }
  static void restore(Camera c) { float[][] o = of(c); if (o.length <= 2) return; float[][] r = new float[o.length - 1][]; System.arraycopy(o, 0, r, 0, r.length); r[0] = o[o.length - 1]; set(c, r); }
  private static void by(Camera c, float[] b) {
    float[] a = of(c)[0], r = new float[12];
    for (int i = 0; i < 3; i++) for (int j = 0; j < 4; j++) r[i * 4 + j] = a[i * 4] * b[j] + a[i * 4 + 1] * b[4 + j] + a[i * 4 + 2] * b[8 + j] + (j == 3 ? a[i * 4 + 3] : 0);
    of(c)[0] = r;
  }
  static void translate(Camera c, float x, float y, float z) { by(c, new float[] { 1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z }); }
  private static float s(float d) { return (float) Math.sin(d * Math.PI / 180); }
  private static float k(float d) { return (float) Math.cos(d * Math.PI / 180); }
  static void rotateX(Camera c, float d) { by(c, new float[] { 1, 0, 0, 0, 0, k(d), -s(d), 0, 0, s(d), k(d), 0 }); }
  static void rotateY(Camera c, float d) { by(c, new float[] { k(d), 0, -s(d), 0, 0, 1, 0, 0, s(d), 0, k(d), 0 }); }
  static void rotateZ(Camera c, float d) { by(c, new float[] { k(d), -s(d), 0, 0, s(d), k(d), 0, 0, 0, 0, 1, 0 }); }
  static void rotate(Camera c, float x, float y, float z) { rotateX(c, x); rotateY(c, y); rotateZ(c, z); }
  static float getLocationX(Camera c) { return of(c)[1][0]; }
  static float getLocationY(Camera c) { return of(c)[1][1]; }
  static float getLocationZ(Camera c) { return of(c)[1][2]; }
  static void setLocation(Camera c, float x, float y, float z) { of(c)[1] = new float[] { x, y, z }; }
  static float dotWithNormal(Camera c, float x, float y, float z) { float[] a = of(c)[0]; return a[2] * x + a[6] * y + a[10] * z; }
  private static Mat seen(Camera c) {
    float[] a = of(c)[0], p = of(c)[1];
    float ez = -p[2] * 72, ex = p[0] * 72, ey = -p[1] * 72;            // the eye, and the dots of the picture 0 away from the plane
    Mat m = new Mat();
    m.a = a[0] * ez - ex * a[8]; m.b = -(a[1] * ez - ex * a[9]); m.c = a[3] * ez - ex * a[11];
    m.d = -(a[4] * ez) - ey * a[8]; m.e = a[5] * ez + ey * a[9]; m.f = -(a[7] * ez) - ey * a[11];
    m.g = a[8]; m.h = -a[9]; m.i = a[11] + ez;
    float k = 1 / m.i;
    m.a *= k; m.b *= k; m.c *= k; m.d *= k; m.e *= k; m.f *= k; m.g *= k; m.h *= k; m.i = 1;
    return m;
  }
  static void nativeGetMatrix(Camera c, int m) { Mat.of(m).set(seen(c)); }
  static void nativeApplyToCanvas(Camera c, int p) { Board.of(p).m.pre(seen(c)); }
}
final class Picture$Native { // a canvas whose picture is kept
  private static Board[] of(int p) { return (Board[]) Handles.at(p); }
  static int nativeConstructor(int o) { return Handles.of(new Board[] { o == 0 ? null : of(o)[0] }); }
  static int getWidth(Picture p) { Board b = of(p.ni())[0]; return b == null ? 0 : b.to.w; }
  static int getHeight(Picture p) { Board b = of(p.ni())[0]; return b == null ? 0 : b.to.h; }
  static int nativeBeginRecording(int p, int w, int h) { Board b = new Board(new Bits(w, h, 6)); of(p)[0] = b; return Handles.of(b); }
  static void nativeEndRecording(int p) {}
  static void nativeDraw(int c, int p) { Board b = of(p)[0]; if (b != null) Board.of(c).picture(b.to, 0, 0, null); }
  static void nativeDestructor(int p) { Handles.end(p); }
}

final class BitmapFactory$Options$Native { static void requestCancel(BitmapFactory$Options o) { o.mCancel = true; } }
final class BitmapFactory$Native {
  @At(82) private static native int[] read(byte[] b, int from, int n, int[] size);
  private static Bitmap decode(byte[] b, int from, int n, Rect padding, BitmapFactory$Options o) {
    if (b == null || n < 8) return null;
    int[] size = new int[3];
    String mime = null;
    boolean png = (b[from] & 255) == 0x89 && b[from + 1] == 'P', bounds = o != null && o.inJustDecodeBounds;
    int[] dots = null;
    byte[] patch = null;
    int[] around = null;
    float scale = 1;
    if (o != null) {
      o.outWidth = o.outHeight = -1;
      o.outMimeType = null;
      if (o.inScaled && o.inDensity != 0 && o.inTargetDensity != 0 && o.inDensity != o.inScreenDensity) scale = (float) o.inTargetDensity / o.inDensity;
    }
    if (png) {
      mime = "image/png";
      size[0] = big(b, from + 16); size[1] = big(b, from + 20);
      for (int k = from + 8; k + 12 <= from + n;) {
        int m = big(b, k), name = big(b, k + 4);
        if (m < 0 || k + 12 + m > from + n) break;
        if (name == 0x6e705463) patch = turned(b, k + 8, m);
        if (name == 0x6e704c62 && m >= 16) { around = new int[4]; for (int i = 0; i < 4; i++) around[i] = b[k + 8 + i * 4] & 255 | (b[k + 9 + i * 4] & 255) << 8 | (b[k + 10 + i * 4] & 255) << 16 | b[k + 11 + i * 4] << 24; }
        k += 12 + m;
      }
    } else if ((b[from] & 255) == 0xff && (b[from + 1] & 255) == 0xd8) {
      mime = "image/jpeg";
      for (int k = from + 2; k + 9 < from + n;) {
        if ((b[k] & 255) != 0xff) { k++; continue; }
        int c = b[k + 1] & 255;
        if (c == 0xff) { k++; continue; }
        if (c >= 0xc0 && c <= 0xcf && c != 0xc4 && c != 0xc8 && c != 0xcc) { size[1] = (b[k + 5] & 255) << 8 | b[k + 6] & 255; size[0] = (b[k + 7] & 255) << 8 | b[k + 8] & 255; break; }
        k += c == 1 || c >= 0xd0 && c <= 0xd8 ? 2 : 2 + ((b[k + 2] & 255) << 8 | b[k + 3] & 255);
      }
    } else if (b[from] == 'G' && b[from + 1] == 'I' && b[from + 2] == 'F') { mime = "image/gif"; dots = Gif.read(b, from, n, size); }
    else if (b[from] == 'B' && b[from + 1] == 'M') { mime = "image/bmp"; dots = Bmp.read(b, from, n, size); }
    else return null;
    if (!bounds && dots == null) { dots = read(b, from, n, size); if (dots == null) return null; }
    int w = size[0], h = size[1];
    int step = o == null || o.inSampleSize < 1 ? 1 : o.inSampleSize;
    int sw = Math.max(1, w / step), sh = Math.max(1, h / step);
    int rw = bounds ? sw : (int) (sw * scale + 0.5f), rh = bounds ? sh : (int) (sh * scale + 0.5f);
    if (scale == 1) { rw = sw; rh = sh; }
    if (o != null) { o.outWidth = rw; o.outHeight = rh; o.outMimeType = mime; }
    if (bounds) return null;
    if (step > 1) { int[] d = new int[sw * sh]; for (int y = 0; y < sh; y++) for (int x = 0; x < sw; x++) d[y * sw + x] = dots[(y * step + step / 2) * w + x * step + step / 2]; dots = d; }
    Bits a = new Bits(0, 0, 6);
    a.w = sw; a.h = sh; a.dots = dots; a.room = dots.length;
    if (o == null || o.inPremultiplied) Dots.turn(dots, 0, sw, sw, sh, dots, 0, sw, 0);
    a.clear = size[2] == 0;
    int config = o != null && o.inPreferredConfig != null ? o.inPreferredConfig.nativeInt : 6;
    boolean small = config == 4 && !a.clear;
    if (rw != sw || rh != sh || small) {
      Bits r = new Bits(rw, rh, small ? 4 : 6);
      r.clear = a.clear && !small;
      Board c = new Board(r);
      c.m = Mat.sized(rw / (float) sw, rh / (float) sh);
      Ink i = new Ink();
      i.flags = 2;
      c.picture(a, 0, 0, i);
      a = r;
    }
    if (patch != null && scale != 1) for (int k = 0, nx = patch[1], ny = patch[2]; k < 4 + nx + ny; k++) grow(patch, k < 4 ? 12 + k * 4 : 32 + (k - 4) * 4, scale);
    if (around != null && scale != 1) for (int k = 0; k < 4; k++) around[k] = (int) (around[k] * scale + 0.5f);
    if (padding != null) if (patch != null) padding.set(four(patch, 12), four(patch, 20), four(patch, 16), four(patch, 24)); else padding.set(-1, -1, -1, -1);
    if (o != null && o.inBitmap != null) {
      Bits t = Bits.of(o.inBitmap.mNativeBitmap);
      t.w = a.w; t.h = a.h; t.dots = a.dots; t.config = a.config; t.clear = a.clear; t.changes++;
      o.inBitmap.reinit(a.w, a.h, true);
      return o.inBitmap;
    }
    return Bits.made(a, o != null && o.inMutable, patch, around);
  }
  private static int big(byte[] b, int i) { return b[i] << 24 | (b[i + 1] & 255) << 16 | (b[i + 2] & 255) << 8 | b[i + 3] & 255; }
  private static int four(byte[] b, int i) { return b[i] & 255 | (b[i + 1] & 255) << 8 | (b[i + 2] & 255) << 16 | b[i + 3] << 24; }
  private static void grow(byte[] b, int i, float s) { int v = (int) (four(b, i) * s + 0.5f); b[i] = (byte) v; b[i + 1] = (byte) (v >> 8); b[i + 2] = (byte) (v >> 16); b[i + 3] = (byte) (v >> 24); }
  private static byte[] turned(byte[] b, int at, int n) { // a file's numbers have their highest byte first, the class library's their lowest
    byte[] r = Arrays.copyOfRange(b, at, at + n);
    r[0] = 1;
    for (int k = 12; k + 3 < n; k += k == 24 ? 8 : 4) { byte x = r[k]; r[k] = r[k + 3]; r[k + 3] = x; x = r[k + 1]; r[k + 1] = r[k + 2]; r[k + 2] = x; }
    return r;
  }
  private static byte[] all(java.io.InputStream in) {
    try {
      java.io.ByteArrayOutputStream o = new java.io.ByteArrayOutputStream();
      byte[] b = new byte[16384];
      for (int n; (n = in.read(b, 0, b.length)) >= 0;) o.write(b, 0, n);
      return o.toByteArray();
    } catch (java.io.IOException e) { return null; }
  }
  static Bitmap nativeDecodeStream(java.io.InputStream in, byte[] room, Rect p, BitmapFactory$Options o) {
    if (in.markSupported()) in.mark(1 << 30);
    byte[] b = all(in);
    if (o != null && o.inJustDecodeBounds && in.markSupported()) try { in.reset(); } catch (java.io.IOException e) {}
    return b == null ? null : decode(b, 0, b.length, p, o);
  }
  static Bitmap nativeDecodeFileDescriptor(java.io.FileDescriptor f, Rect p, BitmapFactory$Options o) { byte[] b = all(new java.io.FileInputStream(f)); return b == null ? null : decode(b, 0, b.length, p, o); }
  static Bitmap nativeDecodeAsset(int a, Rect p, BitmapFactory$Options o) { byte[] b = android.content.res.AssetBytes.of(a); return decode(b, 0, b.length, p, o); }
  static Bitmap nativeDecodeByteArray(byte[] b, int from, int n, BitmapFactory$Options o) { return decode(b, from, n, null, o); }
  static boolean nativeIsSeekable(java.io.FileDescriptor f) { return true; }
}
final class Gif { // the first picture of one
  static int[] read(byte[] b, int o, int n, int[] size) {
    int w = b[o + 6] & 255 | (b[o + 7] & 255) << 8, h = b[o + 8] & 255 | (b[o + 9] & 255) << 8, f = b[o + 10];
    int p = o + 13, map = p, clear = -1;
    if ((f & 128) != 0) p += 3 << (f & 7) + 1;
    int[] d = new int[w * h];
    size[0] = w; size[1] = h;
    while (p < o + n) {
      int k = b[p++] & 255;
      if (k == 0x21) { if ((b[p] & 255) == 0xf9 && (b[p + 2] & 1) != 0) clear = b[p + 5] & 255; p++; while (b[p] != 0) p += (b[p] & 255) + 1; p++; continue; }
      if (k != 0x2c) break;
      int x0 = b[p] & 255 | (b[p + 1] & 255) << 8, y0 = b[p + 2] & 255 | (b[p + 3] & 255) << 8, iw = b[p + 4] & 255 | (b[p + 5] & 255) << 8, ih = b[p + 6] & 255 | (b[p + 7] & 255) << 8, g = b[p + 8];
      p += 9;
      if ((g & 128) != 0) { map = p; p += 3 << (g & 7) + 1; }
      int root = b[p++], bits = 0, have = 0, left = 0, wide = root + 1, next = (1 << root) + 2, last = -1, count = 0, first = 0;
      int[] up = new int[4096], end = new int[4096], stack = new int[4097];
      boolean rows = (g & 64) != 0;
      int x = 0, y = 0, pass = 0;
      for (;;) {
        while (have < wide) { if (left == 0) { left = b[p++] & 255; if (left == 0) break; } bits |= (b[p++] & 255) << have; have += 8; left--; }
        if (have < wide) break;
        int c = bits & (1 << wide) - 1;
        bits >>>= wide; have -= wide;
        if (c == 1 << root) { wide = root + 1; next = (1 << root) + 2; last = -1; continue; }
        if (c == (1 << root) + 1) break;
        int m = 0, q = c;
        if (last >= 0 && c >= next) { stack[m++] = first; q = last; }
        while (q >= 1 << root) { stack[m++] = end[q]; q = up[q]; }
        stack[m++] = first = q;
        if (last >= 0 && next < 4096) { up[next] = last; end[next++] = first; if (next == 1 << wide && wide < 12) wide++; }
        last = c;
        while (m > 0) {
          int v = stack[--m];
          if (v != clear && x0 + x < w && y0 + y < h) d[(y0 + y) * w + x0 + x] = 0xff000000 | (b[map + v * 3] & 255) << 16 | (b[map + v * 3 + 1] & 255) << 8 | b[map + v * 3 + 2] & 255;
          if (++x == iw) { x = 0; if (!rows) y++; else { y += pass == 0 || pass == 1 ? 8 : pass == 2 ? 4 : 2; if (y >= ih && pass < 3) { pass++; y = pass == 1 ? 4 : pass == 2 ? 2 : 1; } } }
        }
      }
      break;
    }
    return d;
  }
}
final class Bmp {
  private static int two(byte[] b, int i) { return b[i] & 255 | (b[i + 1] & 255) << 8; }
  static int[] read(byte[] b, int o, int n, int[] size) {
    int at = o + (two(b, o + 10) | two(b, o + 12) << 16), head = two(b, o + 14), w = two(b, o + 18) | two(b, o + 20) << 16, h = two(b, o + 22) | two(b, o + 24) << 16, bits = two(b, o + 28);
    boolean down = h < 0;
    h = Math.abs(h);
    int row = (w * bits + 31 >> 5) * 4, map = o + 14 + head;
    int[] d = new int[w * h];
    for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) {
      int p = at + (down ? y : h - 1 - y) * row, v;
      if (bits >= 24) { int k = p + x * bits / 8; v = (b[k + 2] & 255) << 16 | (b[k + 1] & 255) << 8 | b[k] & 255; }
      else if (bits == 16) { int c = two(b, p + x * 2); v = (c >> 10 & 31) * 255 / 31 << 16 | (c >> 5 & 31) * 255 / 31 << 8 | (c & 31) * 255 / 31; }
      else { int c = (b[p + x * bits / 8] & 255) >> 8 - bits - x * bits % 8 & (1 << bits) - 1; v = (b[map + c * 4 + 2] & 255) << 16 | (b[map + c * 4 + 1] & 255) << 8 | b[map + c * 4] & 255; }
      d[y * w + x] = 0xff000000 | v;
    }
    size[0] = w; size[1] = h; size[2] = 1;
    return d;
  }
}

// Parts of a picture: the whole of it is read, once for each size that is asked for.
final class Parts { byte[] b; int w, h, sample; Bitmap whole; }
final class BitmapRegionDecoder$Native {
  private static BitmapRegionDecoder of(byte[] b) {
    BitmapFactory$Options o = new BitmapFactory$Options();
    o.inJustDecodeBounds = true;
    BitmapFactory.decodeByteArray(b, 0, b.length, o);
    if (o.outWidth <= 0) return null;
    Parts p = new Parts();
    p.b = b; p.w = o.outWidth; p.h = o.outHeight;
    return new BitmapRegionDecoder(Handles.of(p));
  }
  private static byte[] all(java.io.InputStream in) { try { java.io.ByteArrayOutputStream o = new java.io.ByteArrayOutputStream(); byte[] some = new byte[8192]; for (int n; (n = in.read(some)) >= 0; ) o.write(some, 0, n); return o.toByteArray(); } catch (java.io.IOException e) { return new byte[0]; } }
  static BitmapRegionDecoder nativeNewInstance(byte[] b, int at, int n, boolean share) { return of(java.util.Arrays.copyOfRange(b, at, at + n)); }
  static BitmapRegionDecoder nativeNewInstance(java.io.FileDescriptor f, boolean share) { return of(all(new java.io.FileInputStream(f))); }
  static BitmapRegionDecoder nativeNewInstance(java.io.InputStream in, byte[] room, boolean share) { return of(all(in)); }
  static BitmapRegionDecoder nativeNewInstance(int asset, boolean share) { return of(android.content.res.AssetBytes.of(asset)); }
  static int nativeGetWidth(int p) { return ((Parts) Handles.at(p)).w; }
  static int nativeGetHeight(int p) { return ((Parts) Handles.at(p)).h; }
  static void nativeClean(int p) { Handles.end(p); }
  static Bitmap nativeDecodeRegion(int p, int x, int y, int w, int h, BitmapFactory$Options o) {
    Parts s = (Parts) Handles.at(p);
    int n = o == null ? 1 : Math.max(1, Integer.highestOneBit(o.inSampleSize));
    if (s.whole == null || s.sample != n) {
      BitmapFactory$Options one = new BitmapFactory$Options();
      one.inSampleSize = n;
      if (o != null) one.inPreferredConfig = o.inPreferredConfig;
      s.whole = BitmapFactory.decodeByteArray(s.b, 0, s.b.length, one);
      s.sample = n;
    }
    if (s.whole == null) return null;
    Bitmap b = Bitmap.createBitmap(Math.max(1, w / n), Math.max(1, h / n), s.whole.getConfig());
    new Canvas(b).drawBitmap(s.whole, -(x / n), -(y / n), null);
    if (o != null) { o.outWidth = b.getWidth(); o.outHeight = b.getHeight(); }
    return b;
  }
}
