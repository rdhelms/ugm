// Letters: the files of fonts (OpenType, with outlines in the table glyf), and the pictures and widths of letters as Android 4.4 makes them. The programs in
// fonts are not run, nor what FreeType does in their place for letters without smooth edges or between dots (a real phone moves those to whole rows of
// dots), and letters are not put in the order of right-to-left scripts.
// Derived from Skia (BSD licence) and FreeType (FreeType licence); revisions in machines/android/about.json.
package android.graphics;

import java.util.*;
import ugm.*;

final class Letter { int l, t, w, h; byte[] mask; }
final class Run { // letters one after the other
  Font[] fonts; int[] glyphs; int[] first; float[] at; int n; float[] advances; float wide;   // `first` is the place of each one's character
  Strike[] strikes(Ink i, Mat m, int how) { Strike[] s = new Strike[n]; for (int k = 0; k < n; k++) s[k] = k > 0 && fonts[k] == fonts[k - 1] ? s[k - 1] : Strike.of(fonts[k], i, m, how); return s; }
  // The outline of letter k, worked out at one size for all, so that it is right at any.
  Lines outline(int k, Ink i, float x, float y) { float s = i.size / Strike.BIG; return Strike.of(fonts[k], i, null, 2).path(glyphs[k], 0, 0).by(new Mat().set(s, 0, x, 0, s, y)); }
  Lines outline(Ink i, float x, float y) { Lines l = new Lines(); for (int k = 0; k < n; k++) l.add(outline(k, i, x + at[k], y), new Mat()); return l; }
  // Here letters stand as far from each other as each is wide, whatever pair they are.
  void bounds(Ink i, Rect to) {
    Strike[] s = strikes(i, null, 0), wide = strikes(i, null, 1);
    float scale = wide.length == 0 ? 1 : wide[0].scale;
    long x = 0;
    float a = 0, b = 0, c = 0, d = 0;
    for (int k = 0; k < n; k++) {
      Letter g = s[k].letter(glyphs[k], 0, 0, null);
      if (g.w != 0) {
        float at = x / 65536f * scale, l = at + g.l, r = at + (g.l + g.w);
        if (a >= c || b >= d) { a = l; b = g.t; c = r; d = g.t + g.h; }
        else { a = Math.min(a, l); b = Math.min(b, g.t); c = Math.max(c, r); d = Math.max(d, g.t + g.h); }
      }
      x += wide[k].advance(glyphs[k]);
    }
    to.set(Cover.down(a), Cover.down(b), Cover.up(c), Cover.up(d));
  }
  int fits(Ink i, float most, boolean forward, float[] wide) { // how many
    int k = 0;
    long x = 0;
    if (n > 0 && most > 0) {
      Strike[] s = strikes(i, null, 1);
      long all = (long) (most / s[0].scale * 65536);
      for (; k < n; k++) { int j = forward ? k : n - 1 - k, a = s[j].advance(glyphs[j]); if (x + a > all) break; x += a; }
      if (wide != null && wide.length > 0) wide[0] = x / 65536f * s[0].scale;
    } else if (wide != null && wide.length > 0) wide[0] = 0;
    return k;
  }
}
final class Face { final Font font; final int style, family; Face(Font f, int s, int family) { font = f; style = s; this.family = family; } } // family -1: a game's own

final class Sheet { final byte[] d; Sheet(byte[] d) { this.d = d; } int u8(int a) { return d[a] & 255; } int u16(int a) { return (d[a] & 255) << 8 | d[a + 1] & 255; } int s16(int a) { return d[a] << 8 | d[a + 1] & 255; } int u32(int a) { return u16(a) << 16 | u16(a + 2); } }
final class Font {
  private final Sheet b; final String name;
  private int cmap, cmap4, cmap12, glyf, loca, hmtx, hhea, gpos, gsub, os2; final int em, count, longs, wides; final boolean whole, bold; // whole: only sizes of whole dots
  private final HashMap kerns = new HashMap();
  private int[] kernLists, joinLists;

  Font(byte[] d, String name) {
    b = new Sheet(d);
    this.name = name;
    int from = b.u32(0) == 0x74746366 ? b.u32(12) : 0, head = 0, maxp = 0, n = b.u16(from + 4);
    for (int k = 0; k < n; k++) {
      int e = from + 12 + k * 16, at = b.u32(e + 8);
      switch (b.u32(e)) {
        case 0x68656164: head = at; break;
        case 0x6d617870: maxp = at; break;
        case 0x636d6170: cmap = at; break;
        case 0x676c7966: glyf = at; break;
        case 0x6c6f6361: loca = at; break;
        case 0x686d7478: hmtx = at; break;
        case 0x68686561: hhea = at; break;
        case 0x47504f53: gpos = at; break;
        case 0x47535542: gsub = at; break;
        case 0x4f532f32: os2 = at; break;
        default:
      }
    }
    if (head == 0 || glyf == 0 || cmap == 0) throw new RuntimeException("not a font with outlines: " + name);
    em = b.u16(head + 18);
    whole = (b.u16(head + 16) & 8) != 0;
    bold = os2 != 0 ? (b.u16(os2 + 62) & 32) != 0 : (b.u16(head + 44) & 1) != 0;
    longs = b.u16(head + 50);
    count = b.u16(maxp + 4);
    wides = b.u16(hhea + 34);
    box = new int[] { b.s16(head + 36), b.s16(head + 38), b.s16(head + 40), b.s16(head + 42) };
    for (int k = 0; k < b.u16(cmap + 2); k++) {
      int kind = b.u16(cmap + 4 + k * 8), what = b.u16(cmap + 6 + k * 8), at = cmap + b.u32(cmap + 8 + k * 8), f = b.u16(at);
      if (f == 4 && (cmap4 == 0 || kind == 3 && what == 1)) cmap4 = at;
      if (f == 12) cmap12 = at;
    }
    kernLists = lists(gpos, 2, 9, 0x6b65726e, 0);
    joinLists = lists(gsub, 4, 7, 0x6c696761, 0x63636d70);
  }
  private final int[] box;

  // ----- which fonts there are

  private static final HashMap fonts = new HashMap();
  static synchronized Font file(String path) {
    Font f = (Font) fonts.get(path);
    if (f == null) { byte[] d = Machine.file("android/system/fonts/" + path); if (d == null) return null; f = new Font(d, path); fonts.put(path, f); }
    return f;
  }
  // The families of a phone, each with its files for plain, bold, slanted, and both (as its system_fonts.xml says).
  private static final String[][] FAMILIES = {
    { "Roboto-Regular", "Roboto-Bold", "Roboto-Italic", "Roboto-BoldItalic", "sans-serif", "arial", "helvetica", "tahoma", "verdana" },
    { "Roboto-Light", null, "Roboto-LightItalic", null, "sans-serif-light" },
    { "Roboto-Thin", null, "Roboto-ThinItalic", null, "sans-serif-thin" },
    { "RobotoCondensed-Regular", "RobotoCondensed-Bold", "RobotoCondensed-Italic", "RobotoCondensed-BoldItalic", "sans-serif-condensed" },
    { "DroidSerif-Regular", "DroidSerif-Bold", "DroidSerif-Italic", "DroidSerif-BoldItalic", "serif", "times", "times new roman", "palatino", "georgia", "baskerville", "goudy", "fantasy", "cursive", "itc stone serif" },
    { "DroidSansMono", null, null, null, "monospace", "courier", "courier new", "monaco" } };
  private static final String[] OTHERS = { "DroidSansHebrew-Regular", "DroidSansArmenian", "DroidSansGeorgian", "AndroidEmoji", "DroidSansFallbackFull" };
  private static Font[] others;
  private static Font other(int c) { // the first of the other fonts that has a letter
    if (others == null) { others = new Font[OTHERS.length]; for (int k = 0; k < OTHERS.length; k++) others[k] = file(OTHERS[k] + ".ttf"); }
    for (int k = 0; k < others.length; k++) if (others[k] != null && others[k].glyph(c) != 0) return others[k];
    return null;
  }
  static Face face(String family, int style) {
    String s = family == null ? "sans-serif" : family.toLowerCase();
    for (int k = 0; k < FAMILIES.length; k++) for (int j = 4; j < FAMILIES[k].length; j++) if (s.equals(FAMILIES[k][j])) return face(k, style);
    return face(0, style);
  }
  private static Face face(int k, int style) {
    String[] f = FAMILIES[k];
    int s = style & 3;
    if (f[s] == null) s = f[s & 2] != null ? s & 2 : 0;
    return new Face(file(f[s] + ".ttf"), s, k);
  }
  static Face styled(Face f, int style) { return f == null ? face(0, style) : f.family < 0 ? f : face(f.family, style); }
  private static Face usual;
  static Face faceOf(Ink i) { if (i.face != null) return (Face) i.face; if (usual == null) usual = face(0, 0); return usual; }

  // ----- letters of characters, and how far they are from each other

  static final int BLANK = 0x10000;                           // the end of a line and the tabulator, which of a phone's fonts only the one for Lao has
  int glyph(int c) {
    if (cmap12 != 0) { int lo = 0, hi = b.u32(cmap12 + 12) - 1; while (lo <= hi) { int m = lo + hi >> 1, e = cmap12 + 16 + m * 12; if (c < b.u32(e)) hi = m - 1; else if (c > b.u32(e + 4)) lo = m + 1; else return b.u32(e + 8) + c - b.u32(e); } return 0; }
    if (cmap4 == 0 || c > 0xffff) return 0;
    int n = b.u16(cmap4 + 6) / 2, ends = cmap4 + 14, lo = 0, hi = n - 1;
    while (lo < hi) { int m = lo + hi >> 1; if (b.u16(ends + m * 2) < c) lo = m + 1; else hi = m; }
    int s = ends + n * 2 + 2 + lo * 2;
    if (lo >= n || b.u16(s) > c || b.u16(ends + lo * 2) < c) return 0;
    int off = b.u16(s + n * 4);
    if (off == 0) return c + b.u16(s + n * 2) & 0xffff;
    int g = b.u16(s + n * 4 + off + (c - b.u16(s)) * 2);
    return g == 0 ? 0 : g + b.u16(s + n * 2) & 0xffff;
  }
  int wide(int g) { if (g == BLANK) return em * 640 / 2048; return b.u16(hmtx + Math.min(g, wides - 1) * 4); }
  private int[] lists(int table, int what, int far, int tag, int tag2) { // the tables of one kind that a feature of the font uses
    if (table == 0) return new int[0];
    int features = table + b.u16(table + 6), lookups = table + b.u16(table + 8);
    TreeSet all = new TreeSet();
    for (int k = 0; k < b.u16(features); k++) {
      int t = b.u32(features + 2 + k * 6);
      if (t != tag && t != tag2) continue;
      int f = features + b.u16(features + 6 + k * 6);
      for (int j = 0; j < b.u16(f + 2); j++) all.add(Integer.valueOf(b.u16(f + 4 + j * 2)));
    }
    int n = 0;
    int[] r = new int[64];
    for (Iterator i = all.iterator(); i.hasNext();) {
      int l = lookups + b.u16(lookups + 2 + ((Integer) i.next()).intValue() * 2), kind = b.u16(l);
      for (int j = 0; j < b.u16(l + 4); j++) {
        int t = l + b.u16(l + 6 + j * 2), k = kind;
        if (k == far) { k = b.u16(t + 2); t += b.u32(t + 4); }
        if (k == what && n < 64) r[n++] = t;
      }
    }
    return Arrays.copyOf(r, n);
  }
  private int covered(int t, int g) { // its number in a coverage table, or -1
    int n = b.u16(t + 2), lo = 0, hi = n - 1;
    boolean ranges = b.u16(t) == 2;
    while (lo <= hi) {
      int m = lo + hi >> 1, e = t + 4 + m * (ranges ? 6 : 2), first = b.u16(e), last = ranges ? b.u16(e + 2) : first;
      if (g < first) hi = m - 1; else if (g > last) lo = m + 1; else return ranges ? b.u16(e + 4) + g - first : m;
    }
    return -1;
  }
  private int classOf(int t, int g) {
    if (b.u16(t) == 1) { int f = b.u16(t + 2); return g >= f && g < f + b.u16(t + 4) ? b.u16(t + 6 + (g - f) * 2) : 0; }
    int lo = 0, hi = b.u16(t + 2) - 1;
    while (lo <= hi) { int m = lo + hi >> 1, e = t + 4 + m * 6; if (g < b.u16(e)) hi = m - 1; else if (g > b.u16(e + 2)) lo = m + 1; else return b.u16(e + 4); }
    return 0;
  }
  private int kern(int g, int h) { // in the font's units
    if (kernLists.length == 0) return 0;
    Integer key = Integer.valueOf(g << 16 | h), v = (Integer) kerns.get(key);
    if (v == null) { v = Integer.valueOf(pair(g, h)); kerns.put(key, v); }
    return v.intValue();
  }
  private int pair(int g, int h) {
    for (int i = 0; i < kernLists.length; i++) {
      int t = kernLists[i], c = covered(t + b.u16(t + 2), g), f1 = b.u16(t + 4), f2 = b.u16(t + 6);
      if (c < 0) continue;
      int s1 = Integer.bitCount(f1) * 2, s2 = Integer.bitCount(f2) * 2, x = Integer.bitCount(f1 & 3) * 2;
      if (b.u16(t) == 1) {
        int set = t + b.u16(t + 10 + c * 2), lo = 0, hi = b.u16(set) - 1, e = 2 + s1 + s2;
        while (lo <= hi) { int m = lo + hi >> 1, q = b.u16(set + 2 + m * e); if (h < q) hi = m - 1; else if (h > q) lo = m + 1; else return (f1 & 4) != 0 ? b.s16(set + 4 + m * e + x) : 0; }
      } else {
        int n1 = b.u16(t + 12), n2 = b.u16(t + 14), k1 = classOf(t + b.u16(t + 8), g), k2 = classOf(t + b.u16(t + 10), h);
        return k1 < n1 && k2 < n2 && (f1 & 4) != 0 ? b.s16(t + 16 + (k1 * n2 + k2) * (s1 + s2) + x) : 0;
      }
    }
    return 0;
  }
  private static void join(Run r, Font f) { // letters that one sign stands for, such as fi
    for (int i = 0; i < f.joinLists.length; i++) {
      int t = f.joinLists[i], to = 0;
      for (int k = 0; k < r.n; k++, to++) {
        int g = r.glyphs[k], n = 1, c = r.fonts[k] == f ? f.covered(t + f.b.u16(t + 2), g) : -1;
        if (c >= 0) {
          int set = t + f.b.u16(t + 6 + c * 2);
          all: for (int j = 0; j < f.b.u16(set); j++) {
            int l = set + f.b.u16(set + 2 + j * 2), m = f.b.u16(l + 2);
            if (k + m > r.n) continue;
            for (int q = 1; q < m; q++) if (r.fonts[k + q] != f || r.glyphs[k + q] != f.b.u16(l + 2 + q * 2)) continue all;
            g = f.b.u16(l);
            n = m;
            break;
          }
        }
        r.glyphs[to] = g;
        r.fonts[to] = r.fonts[k];
        r.first[to] = r.first[k];
        k += n - 1;
      }
      r.n = to;
    }
  }
  private static boolean unseen(int c) { return c >= 0x200b && c <= 0x200f || c == 0xfeff || c >= 0xfe00 && c <= 0xfe0f; }
  static Run run(Ink i, char[] c, int from, int n) {
    Run r = new Run();
    Font f = faceOf(i).font;
    r.fonts = new Font[n]; r.glyphs = new int[n]; r.first = new int[n]; r.at = new float[n]; r.advances = new float[n];
    for (int k = 0; k < n; k++) {
      int v = c[from + k], at = k;
      if (v >= 0xd800 && v < 0xdc00 && k + 1 < n) v = Character.toCodePoint((char) v, c[from + ++k]);
      if (unseen(v)) continue;
      Font o = f;
      int g = f.glyph(v);
      if (g == 0) {
        if (v >= 0x300 && v < 0x370) continue;
        Font q = other(v);
        if (q != null) { o = q; g = q.glyph(v); } else if (v == 9 || v == 10) g = BLANK;
      }
      r.fonts[r.n] = o;
      r.glyphs[r.n] = g;
      r.first[r.n++] = at;
    }
    if (f.joinLists.length > 0) join(r, f);
    Strike[] s = r.strikes(i, null, 1);
    int wide = (int) (i.size * i.across * 256);                  // in 256ths of a dot, as places between letters are
    float x = 0;
    for (int k = 0; k < r.n; k++) {
      int a = (int) (s[k].advance(r.glyphs[k]) / 65536f * s[k].scale * 256);
      if (k + 1 < r.n && r.fonts[k] == f && r.fonts[k + 1] == f) a += (int) ((long) wide * f.kern(r.glyphs[k], r.glyphs[k + 1]) / f.em);
      r.at[k] = x;
      r.advances[r.first[k]] = a / 256f;
      x += a / 256f;
    }
    r.wide = x;
    return r;
  }
  static float shift(Ink i, float wide) { return i.align == 0 ? 0 : i.align == 1 ? 0.5f * wide : wide; }
  static float[] metrics(Ink i) { // above all, above, below, below all, between
    Font f = faceOf(i).font;
    float s = i.size, e = f.em;
    int a = f.b.s16(f.hhea + 4), d = f.b.s16(f.hhea + 6), g = f.b.s16(f.hhea + 8);
    return new float[] { -f.box[3] / e * s, -a / e * s, -d / e * s, -f.box[1] / e * s, Math.max(0, g / e) * s };
  }

  // ----- outlines and pictures

  private int place(int g) { return longs != 0 ? b.u32(loca + g * 4) : b.u16(loca + g * 2) * 2; }
  // The points of a letter in 64ths of a dot, y upwards. A `fitted` one starts and ends at whole dots.
  Shape shape(int g, int sx, int sy, boolean fitted, int depth) {
    Shape s = new Shape();
    if (g == BLANK) s.two = Strike.times(wide(g), sx);
    if (g < 0 || g >= count) return s;
    boolean empty = place(g) == place(g + 1);
    int p = glyf + place(g), parts = empty ? 0 : b.s16(p), k = Math.min(g, wides - 1), lsb = g < wides ? b.s16(hmtx + g * 4 + 2) : b.s16(hmtx + wides * 4 + (g - wides) * 2);
    int one = (empty ? 0 : b.s16(p + 2)) - lsb;
    s.one = Strike.times(one, sx);
    s.two = Strike.times(one + b.u16(hmtx + k * 4), sx);
    if (empty || depth > 6) return s;
    p += 10;
    if (parts < 0) {
      for (;;) {
        int f = b.u16(p), h = b.u16(p + 2), xx = 65536, xy = 0, yx = 0, yy = 65536, x, y;
        p += 4;
        if ((f & 1) != 0) { x = b.s16(p); y = b.s16(p + 2); p += 4; } else { x = b.d[p]; y = b.d[p + 1]; p += 2; }
        if ((f & 8) != 0) { xx = yy = b.s16(p) << 2; p += 2; }
        else if ((f & 64) != 0) { xx = b.s16(p) << 2; yy = b.s16(p + 2) << 2; p += 4; }
        else if ((f & 128) != 0) { xx = b.s16(p) << 2; yx = b.s16(p + 2) << 2; xy = b.s16(p + 4) << 2; yy = b.s16(p + 6) << 2; p += 8; }
        Shape o = shape(h, sx, sy, fitted, depth + 1);
        if ((f & 0x200) != 0) { s.one = o.one; s.two = o.two; }
        if ((f & 0xc8) != 0) o.turn(xx, xy, yx, yy);
        if ((f & 2) == 0) { if ((x & 0xffff) < s.n && (y & 0xffff) < o.n) o.move(s.x[x & 0xffff] - o.x[y & 0xffff], s.y[x & 0xffff] - o.y[y & 0xffff]); }
        else if ((x | y) != 0) {
          if ((f & 0xc8) != 0 && (f & 0x800) != 0) { x = Strike.times(x, (int) Math.round(Math.hypot(xx, xy))); y = Strike.times(y, (int) Math.round(Math.hypot(yy, yx))); }
          x = Strike.times(x, sx);
          y = Strike.times(y, sy);
          if ((f & 4) != 0) { x = x + 32 & ~63; y = y + 32 & ~63; }
          o.move(x, y);
        }
        s.add(o);
        if ((f & 32) == 0) return s;
      }
    }
    s.parts = parts;
    s.ends = new int[parts];
    for (int i = 0; i < parts; i++) s.ends[i] = b.u16(p + i * 2);
    int n = s.n = parts == 0 ? 0 : s.ends[parts - 1] + 1;
    p += parts * 2;
    p += 2 + b.u16(p);
    byte[] flags = s.on = new byte[n];
    for (int i = 0; i < n;) { byte f = b.d[p++]; flags[i++] = f; if ((f & 8) != 0) for (int r = b.u8(p++); r > 0 && i < n; r--) flags[i++] = f; }
    int[] x = s.x = new int[n], y = s.y = new int[n];
    for (int i = 0, v = 0; i < n; i++) { int f = flags[i]; if ((f & 2) != 0) { int d = b.u8(p++); v += (f & 16) != 0 ? d : -d; } else if ((f & 16) == 0) { v += b.s16(p); p += 2; } x[i] = Strike.times(v, sx); }
    for (int i = 0, v = 0; i < n; i++) { int f = flags[i]; if ((f & 4) != 0) { int d = b.u8(p++); v += (f & 32) != 0 ? d : -d; } else if ((f & 32) == 0) { v += b.s16(p); p += 2; } y[i] = Strike.times(v, sy); }
    if (fitted) { int d = (s.one + 32 & ~63) - s.one; if (d != 0) { s.move(d, 0); s.one += d; s.two += d; } s.two = s.two + 32 & ~63; }
    return s;
  }

  // How much of a letter's dots is drawn so that light letters and dark ones look alike: tables for 8 kinds of brightness.
  private static final byte[][] GAMMA = new byte[8][]; private static final double G = 89 / 64.0; // 1.4 as it is kept in 8 bits
  static byte[] gamma(Ink i) {
    int c = i.color;
    if (i.shade != null) c = 0xff7f7f7f;
    double r = Math.pow((c >> 16 & 255) / 255.0, G), g = Math.pow((c >> 8 & 255) / 255.0, G), b = Math.pow((c & 255) / 255.0, G);
    int lum = (int) Math.floor(Math.pow(r * 0.2126 + g * 0.7152 + b * 0.0722, 1 / G) * 255 + 0.5);
    lum -= (255 - lum) * lum / 255;
    int k = lum >> 5;
    if (GAMMA[k] != null) return GAMMA[k];
    byte[] t = new byte[257];
    int v = k << 5 | k << 2 | k >> 1;
    double src = v / 255.0, dst = 1 - src, ls = Math.pow(src, G), ld = Math.pow(dst, G);
    for (int j = 0; j < 256; j++) {
      double a = j / 255.0;
      t[j] = Math.abs(src - dst) < 1 / 256.0 ? (byte) j : (byte) (int) Math.floor(255 * ((Math.pow(ls * a + (1 - a) * ld, 1 / G) - dst) / (src - dst)) + 0.5);
    }
    t[256] = (byte) k;
    return GAMMA[k] = t;
  }
}
final class Shape { // points in 64ths of a dot, y upwards
  int[] x = new int[0], y = x, ends = x; byte[] on = new byte[0]; int n, parts, one, two; // one and two: where the letter begins and where the next one does
  void move(int dx, int dy) { for (int k = 0; k < n; k++) { x[k] += dx; y[k] += dy; } }
  void turn(int xx, int xy, int yx, int yy) { for (int k = 0; k < n; k++) { int u = x[k], v = y[k]; x[k] = Strike.times(u, xx) + Strike.times(v, xy); y[k] = Strike.times(u, yx) + Strike.times(v, yy); } }
  void add(Shape o) {
    x = Arrays.copyOf(x, n + o.n); y = Arrays.copyOf(y, n + o.n); on = Arrays.copyOf(on, n + o.n); ends = Arrays.copyOf(ends, parts + o.parts);
    System.arraycopy(o.x, 0, x, n, o.n); System.arraycopy(o.y, 0, y, n, o.n); System.arraycopy(o.on, 0, on, n, o.n);
    for (int k = 0; k < o.parts; k++) ends[parts + k] = o.ends[k] + n;
    n += o.n;
    parts += o.parts;
  }
  int[] box() { int a = x[0], b = y[0], c = a, d = b; for (int k = 1; k < n; k++) { a = Math.min(a, x[k]); b = Math.min(b, y[k]); c = Math.max(c, x[k]); d = Math.max(d, y[k]); } return new int[] { a, b, c, d }; }

  // Bold letters of a font that has none, as FreeType makes them: every point goes outwards.
  private static final int SAFE = 29;
  private static int length(int x, int y) {
    if (x == 0) return Math.abs(y);
    if (y == 0) return Math.abs(x);
    int shift = SAFE - (31 - Integer.numberOfLeadingZeros(Math.abs(x) | Math.abs(y)));
    if (shift >= 0) { x <<= shift; y <<= shift; } else { x >>= -shift; y >>= -shift; }
    int t;
    if (y > x) { if (y > -x) { t = y; y = -x; x = t; } else { x = -x; y = -y; } } else if (y < -x) { t = -y; y = x; x = t; }
    for (int i = 1, b = 1; i < 23; b <<= 1, i++) {
      if (y > 0) { t = x + (y + b >> i); y -= x + b >> i; } else { t = x - (y + b >> i); y += x + b >> i; }
      x = t;
    }
    x = (int) (x * 0xDBD95B16L + 0x100000000L >> 32);
    return shift > 0 ? x + (1 << shift - 1) >> shift : x << -shift;
  }
  private static int over(int a, int b) { long q = (((long) Math.abs(a) << 16) + (b >> 1)) / b; return (int) (a < 0 ? -q : q); }
  private static int part(int a, int b, int c) { long v = (long) a * b; if (c < 0) { v = -v; c = -c; } if (c == 0) return v < 0 ? -0x7fffffff : 0x7fffffff; long q = (Math.abs(v) + (c >> 1)) / c; return (int) (v < 0 ? -q : q); }
  void embolden(int by) {
    by /= 2;
    if (by == 0 || n == 0) return;
    int[] q = box();
    int sx = Math.max(0, 31 - Integer.numberOfLeadingZeros(Math.abs(q[2]) | Math.abs(q[0])) - 14), sy = Math.max(0, 31 - Integer.numberOfLeadingZeros(q[3] - q[1]) - 14);
    long area = 0;
    for (int c = 0, first = 0; c < parts; first = ends[c++] + 1) for (int k = first, p = ends[c]; k <= ends[c]; p = k++) area += (long) (y[k] - y[p] >> sy) * (x[k] + x[p] >> sx);
    if (area == 0) return;
    boolean usual = area < 0;
    for (int c = 0, first = 0; c < parts; first = ends[c++] + 1) {
      int last = ends[c], fx = x[first], fy = y[first], cx = fx, cy = fy, ix = cx - x[last], iy = cy - y[last], il = length(ix, iy);
      if (il != 0) { ix = over(ix, il); iy = over(iy, il); }
      for (int k = first; k <= last; k++) {
        int nx = k < last ? x[k + 1] : fx, ny = k < last ? y[k + 1] : fy, ox = nx - cx, oy = ny - cy, ol = length(ox, oy), dx = 0, dy = 0;
        if (ol != 0) { ox = over(ox, ol); oy = over(oy, ol); }
        int d = Strike.times(ix, ox) + Strike.times(iy, oy);
        if (d > -0xf000) {
          d += 0x10000;
          dx = iy + oy;
          dy = ix + ox;
          int r = Strike.times(ox, iy) - Strike.times(oy, ix), l = Math.min(il, ol);
          if (usual) { dx = -dx; r = -r; } else dy = -dy;
          boolean free = Strike.times(by, r) <= Strike.times(d, l);
          dx = free ? part(dx, by, d) : part(dx, l, r);
          dy = free ? part(dy, by, d) : part(dy, l, r);
        }
        x[k] = cx + by + dx;
        y[k] = cy + by + dy;
        ix = ox; iy = oy; il = ol; cx = nx; cy = ny;
      }
    }
  }

  // Follows the parts: each begins at a point of its own line, or between two that pull at it.
  void walk(Walker w) {
    for (int c = 0, s = 0; c < parts; s = ends[c++] + 1) {
      int e = ends[c], from = s, to = e;
      if (e < s) continue;
      int sx = x[s], sy = y[s];
      if ((on[s] & 1) != 0) from++;
      else if ((on[e] & 1) != 0) { sx = x[e]; sy = y[e]; to--; }
      else { sx = (sx + x[e]) / 2; sy = (sy + y[e]) / 2; }
      w.move(sx, sy);
      int qx = 0, qy = 0;
      boolean waits = false;
      for (int k = from; k <= to; k++) {
        if ((on[k] & 1) != 0) { if (waits) w.quad(qx, qy, x[k], y[k]); else w.line(x[k], y[k]); waits = false; }
        else { if (waits) w.quad(qx, qy, (qx + x[k]) / 2, (qy + y[k]) / 2); qx = x[k]; qy = y[k]; waits = true; }
      }
      if (waits) w.quad(qx, qy, sx, sy); else w.line(sx, sy);
      w.close();
    }
  }
}
interface Walker { void move(int x, int y); void line(int x, int y); void quad(int cx, int cy, int x, int y); void close(); }
final class Tracer implements Walker { // as an outline, y downwards
  final Lines to = new Lines(); private float x0, y0;
  public void move(int x, int y) { to.move(x0 = x / 64f, y0 = -y / 64f); }
  public void line(int x, int y) { to.line(x / 64f, -y / 64f); }
  public void quad(int cx, int cy, int x, int y) { to.quad(cx / 64f, -cy / 64f, x / 64f, -y / 64f); }
  public void close() { to.close(); }
}
final class Grays implements Walker { // how much of each dot is covered, as FreeType's smooth rasterizer counts it, in 256ths of a dot
  private final int w, h, wide; private final int[] cover, area; private int x, y, at;
  Grays(int w, int h) { this.w = w; this.h = h; wide = w + 1; cover = new int[wide * (h + 1)]; area = new int[wide * (h + 1)]; }
  public void close() {}
  public void move(int a, int b) { x = a << 2; y = b << 2; at = (y >> 8) * wide + (x >> 8); }
  public void line(int a, int b) { go(a << 2, b << 2); }
  public void quad(int a, int b, int c, int d) { curve(x, y, a << 2, b << 2, c << 2, d << 2); }
  private void curve(int ax, int ay, int bx, int by, int cx, int cy) {
    int d = Math.max(Math.abs(ax + cx - 2 * bx), Math.abs(ay + cy - 2 * by)), level = 0;
    if (d >= 64) do { d >>= 2; level++; } while (d > 64);
    split(level, ax, ay, bx, by, cx, cy);
  }
  private void split(int level, int ax, int ay, int bx, int by, int cx, int cy) {
    if (level == 0) { go(cx, cy); return; }
    int px = (cx + bx) / 2, py = (cy + by) / 2, qx = (ax + bx) / 2, qy = (ay + by) / 2, mx = (px + qx) / 2, my = (py + qy) / 2;
    split(level - 1, ax, ay, qx, qy, mx, my);
    split(level - 1, mx, my, px, py, cx, cy);
  }
  private static int whole(int a, int b) { int q = a / b; return a % b < 0 ? q - 1 : q; }
  private void row(int r, int x1, int y1, int x2, int y2) {
    int a = x1 >> 8, b = x2 >> 8, u = x1 & 255, v = x2 & 255, base = r * wide;
    if (y1 == y2) { at = base + b; return; }
    if (a == b) { int d = y2 - y1; area[at] += (u + v) * d; cover[at] += d; return; }
    int dx = x2 - x1, p, first = 256, step = 1;
    if (dx < 0) { p = u * (y2 - y1); first = 0; step = -1; dx = -dx; } else p = (256 - u) * (y2 - y1);
    int d = whole(p, dx), mod = p - whole(p, dx) * dx;
    area[at] += (u + first) * d;
    cover[at] += d;
    a += step;
    at = base + a;
    y1 += d;
    if (a != b) {
      p = 256 * (y2 - y1 + d);
      int lift = whole(p, dx), rem = p - whole(p, dx) * dx;
      mod -= dx;
      while (a != b) {
        d = lift;
        mod += rem;
        if (mod >= 0) { mod -= dx; d++; }
        area[at] += 256 * d;
        cover[at] += d;
        y1 += d;
        a += step;
        at = base + a;
      }
    }
    d = y2 - y1;
    area[at] += (v + 256 - first) * d;
    cover[at] += d;
  }
  private void go(int tx, int ty) {
    int a = y >> 8, b = ty >> 8, u = y & 255, v = ty & 255, dx = tx - x, dy = ty - y, step = 1, first = 256;
    if (a == b) row(a, x, u, tx, v);
    else if (dx == 0) {
      int c = x >> 8, two = (x & 255) << 1;
      if (dy < 0) { first = 0; step = -1; }
      int d = first - u;
      area[at] += two * d;
      cover[at] += d;
      a += step;
      at = a * wide + c;
      d = first + first - 256;
      while (a != b) { area[at] += two * d; cover[at] += d; a += step; at = a * wide + c; }
      d = v - 256 + first;
      area[at] += two * d;
      cover[at] += d;
    } else {
      int p;
      if (dy < 0) { p = u * dx; first = 0; step = -1; dy = -dy; } else p = (256 - u) * dx;
      int d = whole(p, dy), mod = p - whole(p, dy) * dy, c = x + d;
      row(a, x, u, c, first);
      a += step;
      at = a * wide + (c >> 8);
      if (a != b) {
        p = 256 * dx;
        int lift = whole(p, dy), rem = p - whole(p, dy) * dy;
        mod -= dy;
        while (a != b) {
          d = lift;
          mod += rem;
          if (mod >= 0) { mod -= dy; d++; }
          row(a, c, 256 - first, c + d, first);
          c += d;
          a += step;
          at = a * wide + (c >> 8);
        }
      }
      row(a, c, 256 - first, tx, v);
    }
    x = tx;
    y = ty;
  }
  byte[] mask() {
    byte[] m = new byte[w * h];
    for (int r = 0; r < h; r++) for (int c = 0, k = r * wide, o = (h - 1 - r) * w, sum = 0; c < w; c++, k++, o++) {
      sum += cover[k];
      m[o] = (byte) Math.min(255, Math.abs(sum * 512 - area[k] >> 9));
    }
    return m;
  }
}
final class Blacks implements Walker { // the dots whose middle is within
  private final int w, h; private double x, y; private double[] at = new double[256]; private int n;
  Blacks(int w, int h) { this.w = w; this.h = h; }
  public void close() {}
  public void move(int a, int b) { x = a; y = b; }
  public void line(int a, int b) { go(a, b); }
  public void quad(int a, int b, int c, int d) {
    double x0 = x, y0 = y, x1 = a, y1 = b, x2 = c, y2 = d;
    for (int k = 1; k < 16; k++) { double t = k / 16.0, s = 1 - t; go(s * s * x0 + 2 * s * t * x1 + t * t * x2, s * s * y0 + 2 * s * t * y1 + t * t * y2); }
    go(x2, y2);
  }
  private void go(double a, double b) {
    if (b != y) { if (n + 4 > at.length) at = Arrays.copyOf(at, n * 2); at[n++] = x; at[n++] = y; at[n++] = a; at[n++] = b; }
    x = a;
    y = b;
  }
  byte[] mask() {
    byte[] m = new byte[w * h];
    double[] cross = new double[64];
    for (int r = 0; r < h; r++) for (int side = -1; side < 2; side += 2) { // just below the middle and just above it: an edge there counts
      double q = r * 64 + 32 + side / 1024.0;
      int c = 0;
      for (int k = 0; k < n; k += 4) {
        double y1 = at[k + 1], y2 = at[k + 3];
        if (y1 < q == y2 < q || c == 64) continue;
        double v = at[k] + (at[k + 2] - at[k]) * (q - y1) / (y2 - y1);
        int p = c++;
        for (; p > 0 && Math.abs(cross[p - 1]) > v + 1; p--) cross[p] = cross[p - 1];
        cross[p] = y2 > y1 ? v + 1 : -(v + 1);
      }
      int way = 0;
      for (int k = 0; k + 1 < c; k++) {
        way += cross[k] > 0 ? 1 : -1;
        if (way == 0) continue;
        int a = (int) Math.ceil((Math.abs(cross[k]) - 33) / 64), b = (int) Math.floor((Math.abs(cross[k + 1]) - 33) / 64);
        for (int j = Math.max(0, a); j <= b && j < w; j++) m[(h - 1 - r) * w + j] = -1;
      }
    }
    return m;
  }
}

final class Strike { // a font at one size, sized and turned by one matrix, and drawn in one way
  static final float BIG = 64;
  private static final Strike[] kept = new Strike[64]; private static int many;
  private final Font f; private final float size, across, skew, a, b, d, e, width, miter; private final int bits, style, join; private final Effect effect; private final Blur blur;
  final float scale;                                          // what its advances are still to be multiplied by
  private int sx, sy, xx = 65536, xy, yx, yy = 65536; private boolean turned, fitted, fat; private final HashMap letters = new HashMap();

  static int times(int a, int b) { long v = (long) a * b; return (int) (v < 0 ? -(-v + 0x8000 >> 16) : v + 0x8000 >> 16); }
  private static float near(float v) { return v == 1 || v == 0 ? v : (float) Math.floor(v * 1024 + 0.5f) / 1024; }
  private static boolean big(float x, float y) { return x * x + y * y > 256 * 256; }
  static boolean big(Ink i, Mat m) { float s = i.size, w = s * i.across, k = i.skew * s; return big(m.a * w, m.d * w) || big(m.a * k + m.b * s, m.d * k + m.e * s); }

  // how: 0 as it is drawn, 1 only how wide it is, 2 only its outline, at the size BIG
  static synchronized Strike of(Font f, Ink i, Mat m, int how) {
    boolean any = how == 2 || how == 1 && ((i.flags & 64) != 0 || big(i, new Mat()));
    int bits = i.flags & 0x1e1 | (i.hinting == 0 || any ? 0 : 0x1000) | (Font.faceOf(i).font.bold ? 32 : 0);
    if (any) bits = bits & ~0x100 | 0x80;
    if ((i.flags & 64) != 0) bits &= ~0x1000;
    float size = any ? BIG : i.size, a = m == null ? 1 : near(m.a), b = m == null ? 0 : near(m.b), d = m == null ? 0 : near(m.d), e = m == null ? 1 : near(m.e);
    boolean bare = how != 0;
    float width = bare || i.style == 0 ? 0 : i.width, miter = width == 0 ? 0 : i.miter;
    int style = width == 0 ? 0 : i.style, join = width == 0 ? 0 : i.join;
    Effect effect = bare ? null : i.effect;
    Blur blur = bare ? null : i.blur;
    for (int k = 0; k < many; k++) {
      Strike s = kept[k];
      if (s.f != f || s.size != size || s.bits != bits || s.a != a || s.b != b || s.d != d || s.e != e || s.across != i.across || s.skew != i.skew || s.style != style || s.width != width || s.miter != miter || s.join != join || s.effect != effect) continue;
      if (s.blur != blur && (blur == null || s.blur == null || s.blur.kind != blur.kind || s.blur.sigma != blur.sigma)) continue;
      if (k > 0) { System.arraycopy(kept, 0, kept, 1, k); kept[0] = s; }
      return s;
    }
    if (many < kept.length) many++;
    System.arraycopy(kept, 0, kept, 1, many - 1);
    return kept[0] = new Strike(f, i, size, bits, a, b, d, e, style, width, miter, join, effect, blur, any ? i.size / BIG : 1);
  }
  private Strike(Font f, Ink i, float size, int bits, float a, float b, float d, float e, int style, float width, float miter, int join, Effect effect, Blur blur, float scale) {
    this.f = f; this.size = size; this.bits = bits; this.a = a; this.b = b; this.d = d; this.e = e; this.style = style; this.width = width; this.miter = miter; this.join = join; this.effect = effect; this.blur = blur; this.scale = scale;
    across = i.across;
    skew = i.skew;
    fat = (bits & 32) != 0 && !f.bold;
    fitted = (bits & 0x1000) != 0 && skew == 0 && (b == 0 && d == 0 || a == 0 && e == 0);
    double w = size * across, k = skew * size;
    float mx = (float) (a * w), my = (float) (d * k + (double) e * size), kx = (float) (a * k + (double) b * size), ky = (float) (d * w), x = mx, y = my;
    if (kx != 0 || ky != 0 || x < 0 || y < 0) {
      x = y = (Math.max(Math.abs(x), Math.abs(kx)) + Math.max(Math.abs(ky), Math.abs(y))) * 0.5f;
      float v = 1 / x;
      turned = true;
      xx = (int) (mx * v * 65536); xy = -(int) (kx * v * 65536); yx = -(int) (ky * v * 65536); yy = (int) (my * v * 65536);
    }
    sx = units(x); sy = units(y);
  }
  private int units(float v) { int s = Math.max(64, (int) (v * 65536) >> 10); if (f.whole) s = s + 32 >> 6 << 6; return (int) ((((long) s << 16) + (f.em >> 1)) / f.em); }

  int advance(int g) { // in 65536ths of a dot
    Integer key = Integer.valueOf(~g), v = (Integer) letters.get(key);
    if (v == null) {
      int w;
      if (fitted) { Shape s = f.shape(g, sx, sy, true, 0); w = times(s.two - s.one + 32 & ~63, xx) << 10; }
      else { long q = ((long) f.wide(g) * sx + 32) / 64; w = (int) (xx * q >> 16); }
      letters.put(key, v = Integer.valueOf(w));
    }
    return v.intValue();
  }
  private Shape shape(int g) {
    Shape s = f.shape(g, sx, sy, fitted, 0);
    if (s.one != 0) s.move(-s.one, 0);
    if (turned) s.turn(xx, xy, yx, yy);
    if (fat) s.embolden(times(f.em, sy) / 34);
    return s;
  }
  Lines path(int g, int dx, int dy) { Shape s = shape(g); s.move(dx, -dy); Tracer t = new Tracer(); s.walk(t); return t.to; }
  synchronized Letter letter(int g, int dx, int dy, byte[] gamma) { // dx, dy: how many quarters of a dot it is moved
    boolean smooth = (bits & 1) != 0;
    if (gamma == null || !smooth || blur != null) gamma = null;
    Integer key = Integer.valueOf(g | dx << 16 | dy << 18 | (gamma == null ? 8 : gamma[256]) << 20);
    Letter r = (Letter) letters.get(key);
    if (r != null) return r;
    if (letters.size() > 1000) letters.clear();
    letters.put(key, r = new Letter());
    Shape s = shape(g);
    if (s.n == 0) return r;
    s.move(dx << 4, -(dy << 4));
    if (style == 0 && effect == null) {
      int[] q = s.box();
      int l = q[0] & ~63, t = q[1] & ~63;
      r.l = q[0] >> 6; r.w = (q[2] + 63 >> 6) - r.l; r.t = -(q[3] + 63 >> 6); r.h = -(q[1] >> 6) - r.t;
      if (r.w == 0 || r.h == 0) { r.w = 0; return r; }
      s.move(-l, -t);
      if (smooth) { Grays y = new Grays(r.w, r.h); s.walk(y); r.mask = y.mask(); } else { Blacks y = new Blacks(r.w, r.h); s.walk(y); r.mask = y.mask(); }
    } else {
      Mat m = new Mat().set(a, b, 0, d, e, 0), back = m.inverse();
      if (back == null) return r;
      Tracer t = new Tracer();
      s.walk(t);
      Ink i = new Ink();
      i.style = style; i.join = join; i.miter = miter; i.effect = effect;
      Lines o = Board.outline(i, t.to.by(back), width, new boolean[1]).by(m);
      RectF q = new RectF();
      o.bounds(q);
      r.l = Cover.down(q.left); r.t = Cover.down(q.top); r.w = Cover.up(q.right) - r.l; r.h = Cover.up(q.bottom) - r.t;
      if (r.w <= 0 || r.h <= 0) { r.w = 0; return r; }
      r.mask = new byte[r.w * r.h];
      if (Cover.of(o, smooth, r.l, r.t, r.l + r.w, r.t + r.h)) for (int y = Cover.t; y < Cover.b; y++) System.arraycopy(Cover.mask, (y - Cover.t) * (Cover.r - Cover.l), r.mask, (y - r.t) * r.w + Cover.l - r.l, Cover.r - Cover.l);
    }
    if (gamma != null) for (int k = 0; k < r.mask.length; k++) r.mask[k] = gamma[r.mask[k] & 255];
    if (blur != null) {
      float sigma = Math.min(128, new Mat().set(a, b, 0, d, e, 0).radius(blur.sigma));
      if (Soft.fits(sigma)) { Soft o = new Soft(r.mask, r.w, r.h, blur.kind, sigma); r.mask = o.out; r.w = o.w; r.h = o.h; r.l -= o.edge; r.t -= o.edge; }
    }
    return r;
  }
}
final class Typeface$Native {
  private static Face of(int p) { return (Face) Handles.at(p); }
  static int nativeCreate(String family, int style) { return Handles.of(Font.face(family, style)); }
  static int nativeCreateFromTypeface(int p, int style) { return Handles.of(Font.styled(p == 0 ? null : of(p), style)); }
  static void nativeUnref(int p) { Handles.end(p); }
  static int nativeGetStyle(int p) { return of(p).style; }
  static int nativeCreateFromAsset(android.content.res.AssetManager m, String path) { byte[] b = Machine.file("assets/" + path); return b == null ? 0 : made(b, path); }
  static int nativeCreateFromFile(String path) {
    try { java.io.RandomAccessFile f = new java.io.RandomAccessFile(path, "r"); byte[] b = new byte[(int) f.length()]; f.readFully(b); f.close(); return made(b, path); } catch (java.io.IOException e) { return 0; }
  }
  private static int made(byte[] b, String path) { try { return Handles.of(new Face(new Font(b, path), 0, -1)); } catch (RuntimeException e) { Machine.log(String.valueOf(e)); return 0; } }
}
