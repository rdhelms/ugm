import android.graphics.*;
import java.util.Random;

// Pictures that android.graphics draws, with numbers from java.util.Random, whose numbers Java's documentation lays down.
public class Drawings {
  static final int W = 48, H = 40, EACH = 24;
  static Random r;

  static float f(float a, float b) { return a + r.nextFloat() * (b - a); }
  static float px() { return f(1, W - 1); }
  static float py() { return f(1, H - 1); }
  static int color() {
    int c = r.nextInt(), k = r.nextInt(3);
    return k == 0 ? c | 0xff000000 : k == 1 ? c & 0xffffff | 0x80000000 : c;
  }
  static Paint paint(boolean smooth) {
    Paint p = new Paint();
    p.setAntiAlias(smooth);
    p.setColor(color());
    return p;
  }
  static RectF rect() { float x = f(-6, 40), y = f(-6, 34); return new RectF(x, y, x + f(1, 40), y + f(1, 34)); }
  static RectF inside() { float x = f(1, 30), y = f(1, 25); return new RectF(x, y, x + f(1, 46 - x), y + f(1, 38 - y)); }
  static PorterDuffXfermode mode(int i) { return new PorterDuffXfermode(PorterDuff.Mode.values()[i % PorterDuff.Mode.values().length]); }

  static Bitmap photo(Bitmap.Config c, int w, int h) {
    Bitmap b = Bitmap.createBitmap(w, h, c);
    for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) {
      int alpha = c == Bitmap.Config.RGB_565 ? 255 : 255 - (x * y * 7 & 127);
      b.setPixel(x, y, Color.argb(alpha, x * 255 / w, y * 255 / h, (x * 37 ^ y * 61) & 255));
    }
    return b;
  }

  static Path path() {
    Path p = new Path();
    p.moveTo(f(0, 48), f(0, 40));
    int n = 2 + r.nextInt(4);
    for (int i = 0; i < n; i++) {
      int k = r.nextInt(4);
      if (k == 0) p.quadTo(f(-5, 52), f(-5, 45), f(0, 48), f(0, 40));
      else if (k == 1) p.cubicTo(f(-5, 52), f(-5, 45), f(-5, 52), f(-5, 45), f(0, 48), f(0, 40));
      else p.lineTo(f(0, 48), f(0, 40));
    }
    if (r.nextBoolean()) p.close();
    return p;
  }

  static Shader shader(int k) {
    Shader.TileMode t = Shader.TileMode.values()[r.nextInt(3)], u = Shader.TileMode.values()[r.nextInt(3)];
    int n = 2 + r.nextInt(3);
    int[] c = new int[n];
    for (int i = 0; i < n; i++) c[i] = color();
    float[] at = null;
    if (r.nextBoolean()) {
      at = new float[n];
      for (int i = 0; i < n; i++) at[i] = i / (n - 1f);
      if (n > 2) at[1] = f(0.05f, 0.3f);
    }
    Shader s = k == 0 ? new LinearGradient(f(0, 48), f(0, 40), f(0, 48), f(0, 40), c, at, t)
      : k == 1 ? new RadialGradient(f(0, 48), f(0, 40), f(3, 40), c, at, t)
      : k == 2 ? new SweepGradient(f(10, 38), f(10, 30), c, at)
      : new BitmapShader(photo(Bitmap.Config.ARGB_8888, 13, 11), t, u);
    if (r.nextInt(3) == 0) {
      Matrix m = new Matrix();
      m.setRotate(f(0, 360), 20, 20);
      m.postScale(f(0.5f, 2), f(0.5f, 2));
      s.setLocalMatrix(m);
    }
    return s;
  }

  // Many colours, some half clear, on pictures of 32 and of 16 bits a dot.
  static final String[] MIXED = {
    "rect", "565rect", "mode", "shape", "565shape", "line", "path", "565path", "stroke", "grad", "565grad", "dither", "bitmap", "565bitmap",
    "filter", "clip", "layer", "beside", "565beside", "blur", "scaled",
  };

  static void mixed(String kind, int i) {
    r = new Random(kind.hashCode() * 31L + i);
    Bitmap b = Bitmap.createBitmap(W, H, kind.startsWith("565") || kind.equals("dither") ? Bitmap.Config.RGB_565 : Bitmap.Config.ARGB_8888);
    Canvas c = new Canvas(b);
    if (i % 3 != 0) c.drawColor(color());
    if (i % 4 == 3) {
      c.translate(f(-4, 4), f(-4, 4));
      c.rotate(f(-40, 40));
      c.scale(f(0.6f, 1.6f), f(0.6f, 1.6f));
    }
    String n = kind.replace("565", "");
    if (n.equals("rect")) for (int k = 0; k < 4; k++) {
      RectF q = rect();
      Paint p = paint(k % 2 == 1);
      if (k == 3) {
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(f(0, 6));
      }
      c.drawRect(q, p);
    } else if (n.equals("mode")) {
      Paint p = paint(false);
      p.setXfermode(mode(i));
      c.drawRect(3, 3, 30, 30, paint(false));
      c.drawRect(12, 10, 44, 36, p);
      p.setAntiAlias(true);
      p.setColor(color());
      c.drawCircle(24, 20, 14, p);
    } else if (n.equals("shape")) for (int k = 0; k < 3; k++) {
      Paint p = paint(k != 1);
      p.setStyle(Paint.Style.values()[r.nextInt(3)]);
      p.setStrokeWidth(f(0, 8));
      RectF q = rect();
      int what = r.nextInt(4);
      if (what == 0) c.drawOval(q, p);
      else if (what == 1) c.drawRoundRect(q, f(1, 10), f(1, 10), p);
      else if (what == 2) c.drawArc(q, f(-360, 360), f(-360, 360), r.nextBoolean(), p);
      else c.drawCircle(f(0, 48), f(0, 40), f(0, 25), p);
    } else if (n.equals("line")) for (int k = 0; k < 6; k++) {
      Paint p = paint(k % 2 == 0);
      p.setStrokeCap(Paint.Cap.values()[r.nextInt(3)]);
      p.setStrokeWidth(k < 2 ? 0 : f(0.3f, 7));
      if (k == 5) c.drawPoint(f(0, 48), f(0, 40), p);
      else c.drawLine(f(0, 48), f(0, 40), f(0, 48), f(0, 40), p);
    } else if (n.equals("path")) {
      Path p = path();
      p.setFillType(Path.FillType.values()[i % 4]);
      c.drawPath(p, paint(i % 2 == 0));
    } else if (n.equals("stroke")) {
      Paint p = paint(i % 5 != 0);
      p.setStyle(i % 6 == 5 ? Paint.Style.FILL_AND_STROKE : Paint.Style.STROKE);
      p.setStrokeWidth(f(0.5f, 9));
      p.setStrokeCap(Paint.Cap.values()[r.nextInt(3)]);
      p.setStrokeJoin(Paint.Join.values()[r.nextInt(3)]);
      p.setStrokeMiter(f(1, 8));
      if (i % 3 == 1) p.setPathEffect(i % 2 == 0 ? new DashPathEffect(new float[] { f(1, 8), f(1, 6) }, f(0, 5)) : new CornerPathEffect(f(1, 9)));
      c.drawPath(path(), p);
    } else if (n.equals("grad") || n.equals("dither")) {
      Paint p = paint(false);
      p.setShader(shader(i % 4));
      p.setDither(n.equals("dither"));
      p.setFilterBitmap(i % 8 > 3);
      if (i % 5 == 4) p.setAlpha(120);
      c.drawRect(2, 2, 46, 38, p);
    } else if (n.equals("bitmap")) {
      Paint p = i % 3 == 0 ? null : new Paint(i % 3 == 1 ? Paint.FILTER_BITMAP_FLAG : 0);
      if (p != null && i % 5 == 0) p.setAlpha(100);
      Bitmap q = photo(Bitmap.Config.values()[i % 4 == 0 ? 1 : 3], 17, 15);
      if (i % 4 == 0) c.drawBitmap(q, f(0, 20), f(0, 20), p);
      else if (i % 4 == 1) c.drawBitmap(q, new Rect(2, 1, 14, 13), rect(), p);
      else if (i % 4 == 2) c.drawBitmap(q, null, new Rect(r.nextInt(20), r.nextInt(20), 21 + r.nextInt(27), 21 + r.nextInt(19)), p);
      else {
        Matrix m = new Matrix();
        m.setRotate(f(0, 360), 8, 8);
        m.postScale(f(0.4f, 3), f(0.4f, 3));
        m.postTranslate(f(5, 20), f(5, 20));
        c.drawBitmap(q, m, p);
      }
    } else if (n.equals("filter")) {
      Paint p = new Paint();
      ColorMatrix m = new ColorMatrix();
      m.setSaturation(f(0, 2));
      p.setColorFilter(i % 3 == 0 ? new LightingColorFilter(color(), color())
        : i % 3 == 1 ? (ColorFilter) new ColorMatrixColorFilter(m) : new PorterDuffColorFilter(color(), PorterDuff.Mode.values()[i / 3 % 16]));
      c.drawBitmap(photo(Bitmap.Config.ARGB_8888, 30, 30), 5, 5, p);
      p.setColor(color());
      c.drawRect(20, 20, 46, 38, p);
    } else if (n.equals("clip")) {
      if (i % 2 == 0) c.clipRect(rect());
      else c.clipPath(path());
      if (i % 3 == 2) c.clipRect(rect(), Region.Op.values()[r.nextInt(5)]);
      c.drawColor(color());
      c.drawCircle(20, 20, 15, paint(true));
    } else if (n.equals("layer")) {
      int s = i % 2 == 0 ? c.saveLayerAlpha(new RectF(4, 4, 40, 36), r.nextInt(256), Canvas.ALL_SAVE_FLAG) : c.saveLayer(null, paint(true), Canvas.ALL_SAVE_FLAG);
      c.drawRect(rect(), paint(true));
      c.drawCircle(20, 20, 12, paint(true));
      c.restoreToCount(s);
      c.drawRect(1, 1, 5, 5, paint(false));
    } else if (n.equals("beside")) {
      // Layers without the flag that keeps drawing inside their bounds.
      if (i % 3 == 0) c.clipPath(path());
      RectF q = rect();
      q.sort();
      int s = c.saveLayerAlpha(q, i % 2 == 0 ? 255 : r.nextInt(256), i % 4 < 2 ? Canvas.HAS_ALPHA_LAYER_SAVE_FLAG : 7);
      if (i % 5 == 4) c.saveLayer(rect(), null, 5);
      c.drawRect(rect(), paint(true));
      Paint p = paint(false);
      if (i % 4 == 1) p.setShader(shader(0));
      if (i % 4 == 2) p.setXfermode(mode(r.nextInt(16)));
      c.drawCircle(24, 20, 17, p);
      c.drawBitmap(photo(Bitmap.Config.ARGB_8888, 17, 15), 5 + r.nextInt(25), r.nextInt(25), null);
      c.restoreToCount(s);
      c.drawRect(1, 1, 5, 5, paint(false));
    } else if (n.equals("blur")) {
      Paint p = paint(true);
      if (i % 2 == 0) p.setMaskFilter(new BlurMaskFilter(f(1, 9), BlurMaskFilter.Blur.values()[i / 2 % 4]));
      else p.setShadowLayer(f(1, 6), f(-3, 3), f(-3, 3), color());
      if (i % 4 < 2) c.drawRect(12, 10, 34, 28, p);
      else c.drawCircle(24, 20, 11, p);
    } else if (n.equals("scaled")) {
      Bitmap q = photo(i % 2 == 0 ? Bitmap.Config.ARGB_8888 : Bitmap.Config.RGB_565, 20 + r.nextInt(20), 20 + r.nextInt(20));
      b = Bitmap.createScaledBitmap(q, 5 + r.nextInt(50), 5 + r.nextInt(50), i % 3 != 0);
    }
    Told.tell("mixed " + kind + " " + i, b);
  }

  // One black shape on a clear picture; a name with a 0 at its end is drawn without smooth edges.
  static final String[] ALONE = {
    "oval", "oval0", "off", "off0", "round", "arc", "ring", "frame", "turned", "hair", "hair0", "line", "line0", "thin", "thin0", "poly", "poly0",
    "quad", "cubic", "far", "far0", "join", "bent", "clip",
  };

  static void alone(String kind, int i) {
    r = new Random(kind.hashCode() * 31L + i);
    Bitmap b = Bitmap.createBitmap(W, H, Bitmap.Config.ARGB_8888);
    Canvas c = new Canvas(b);
    Paint p = new Paint();
    p.setAntiAlias(!kind.endsWith("0"));
    String n = kind.replace("0", "");
    Path q = new Path();
    if (n.equals("ring") || n.equals("frame") || n.equals("hair") || n.equals("join") || n.equals("bent")) p.setStyle(Paint.Style.STROKE);
    if (n.equals("ring") || n.equals("frame") || n.equals("line") || n.equals("join") || n.equals("bent")) p.setStrokeWidth(f(0.5f, 6));
    if (n.equals("oval") || n.equals("ring") || n.equals("hair")) c.drawOval(inside(), p);
    else if (n.equals("off")) c.drawOval(rect(), p);
    else if (n.equals("round")) c.drawRoundRect(inside(), f(1, 10), f(1, 10), p);
    else if (n.equals("arc")) c.drawArc(inside(), f(-360, 360), f(-360, 360), r.nextBoolean(), p);
    else if (n.equals("frame")) c.drawRect(inside(), p);
    else if (n.equals("turned")) {
      c.rotate(f(-20, 20), 24, 20);
      c.drawRect(inside(), p);
    } else if (n.equals("line")) {
      p.setStrokeCap(Paint.Cap.values()[r.nextInt(3)]);
      c.drawLine(px(), py(), px(), py(), p);
    } else if (n.equals("thin")) c.drawLine(px(), py(), px(), py(), p);
    else if (n.equals("far")) c.drawPath(path(), p);
    else if (n.equals("clip")) {
      q.addOval(inside(), Path.Direction.CW);
      c.clipPath(q);
      c.drawRect(inside(), p);
    } else {
      if (n.equals("join")) {
        p.setStrokeJoin(Paint.Join.values()[r.nextInt(3)]);
        p.setStrokeCap(Paint.Cap.values()[r.nextInt(3)]);
      }
      q.moveTo(px(), py());
      if (n.equals("poly")) for (int j = 0; j < 4; j++) q.lineTo(px(), py());
      else if (n.equals("quad")) for (int j = 0; j < 2; j++) q.quadTo(px(), py(), px(), py());
      else if (n.equals("cubic")) for (int j = 0; j < 2; j++) q.cubicTo(px(), py(), px(), py(), px(), py());
      else if (n.equals("join")) {
        for (int j = 0; j < 3; j++) q.lineTo(px(), py());
        if (r.nextBoolean()) q.close();
      } else {
        q.quadTo(px(), py(), px(), py());
        q.cubicTo(px(), py(), px(), py(), px(), py());
      }
      c.drawPath(q, p);
    }
    Told.tell("alone " + kind + " " + i, b);
  }

  // Lines that an effect dashes, rounds, roughens or stamps; a name that begins with fill is filled as well.
  static final String[] EFFECTS = {
    "dash", "corner", "rough", "stamp", "line dash", "oval dash", "oval stamp", "fill", "fill oval", "fill corner", "fill rough", "fill sharp",
  };

  static void effect(String kind, int i) {
    r = new Random(kind.hashCode() * 31L + i);
    Bitmap b = Bitmap.createBitmap(W, H, Bitmap.Config.ARGB_8888);
    Canvas c = new Canvas(b);
    Paint p = new Paint();
    p.setAntiAlias(!kind.endsWith("sharp"));
    p.setStyle(kind.startsWith("fill") ? Paint.Style.FILL_AND_STROKE : Paint.Style.STROKE);
    p.setStrokeWidth(f(0.5f, 6));
    p.setStrokeJoin(Paint.Join.values()[r.nextInt(3)]);
    p.setStrokeCap(Paint.Cap.values()[r.nextInt(3)]);
    if (kind.endsWith("dash")) p.setPathEffect(new DashPathEffect(new float[] { f(1, 8), f(1, 6) }, f(0, 5)));
    else if (kind.endsWith("corner")) p.setPathEffect(new CornerPathEffect(f(1, 9)));
    else if (kind.endsWith("rough")) p.setPathEffect(new DiscretePathEffect(f(2, 9), f(1, 5)));
    else if (kind.endsWith("stamp")) {
      Path t = new Path();
      t.moveTo(0, -2);
      t.lineTo(3, 0);
      t.lineTo(0, 2);
      t.close();
      p.setPathEffect(new PathDashPathEffect(t, f(3, 6), f(0, 5), PathDashPathEffect.Style.values()[r.nextInt(3)]));
    }
    if (kind.startsWith("line")) c.drawLine(px(), py(), px(), py(), p);
    else if (kind.contains("oval")) c.drawOval(inside(), p);
    else c.drawPath(path(), p);
    Told.tell("effect " + kind + " " + i, b);
  }

  // Lengths of paths, places on them and parts of them.
  static void measure(int i) {
    r = new Random(i);
    PathMeasure m = new PathMeasure(path(), i % 2 == 0);
    float[] at = new float[2], way = new float[2];
    Path part = new Path();
    StringBuilder o = new StringBuilder();
    do {
      float n = m.getLength();
      m.getPosTan(f(0, n), at, way);
      m.getSegment(f(0, n / 2), f(n / 2, n), part, true);
      o.append(n).append(' ').append(m.isClosed()).append(' ').append(at[0]).append(' ').append(at[1]).append(' ').append(way[0]).append(' ').append(way[1]).append(' ');
    } while (m.nextContour());
    Told.tell("measure " + i, o.toString());
    Bitmap b = Bitmap.createBitmap(W, H, Bitmap.Config.ARGB_8888);
    Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
    p.setStyle(Paint.Style.STROKE);
    p.setStrokeWidth(2);
    new Canvas(b).drawPath(part, p);
    Told.tell("part " + i, b);
  }

  // What stays of the picture to draw on, as a program changes the clip, also to one larger than the picture.
  static void clips(int i) {
    r = new Random(i);
    Bitmap b = Bitmap.createBitmap(W, H, Bitmap.Config.ARGB_8888);
    Canvas c = new Canvas(b);
    StringBuilder o = new StringBuilder();
    for (int k = 0; k < 6; k++) {
      int x = r.nextInt(80) - 20, y = r.nextInt(70) - 20;
      Rect q = new Rect(x, y, x + 1 + r.nextInt(60), y + 1 + r.nextInt(50));
      if (k == 3 && i % 2 == 1) c.saveLayer(new RectF(q), null, Canvas.ALL_SAVE_FLAG);
      else o.append(c.clipRect(q, k == 0 && i % 3 == 0 ? Region.Op.REPLACE : Region.Op.values()[r.nextInt(6)]));
      o.append(' ').append(c.getClipBounds(q)).append(' ').append(q.flattenToString()).append(' ');
    }
    c.drawColor(0xff336699);
    if (i % 2 == 1) c.restore();
    Told.tell("clips " + i, o.toString());
    Told.tell("clipped " + i, b);
  }

  public static void main(String[] a) {
    for (String k : MIXED) for (int i = 0; i < EACH; i++) mixed(k, i);
    for (String k : ALONE) for (int i = 0; i < EACH; i++) alone(k, i);
    for (String k : EFFECTS) for (int i = 0; i < EACH; i++) effect(k, i);
    for (int i = 0; i < EACH; i++) measure(i);
    for (int i = 0; i < EACH; i++) clips(i);
    System.out.println("END");
  }
}
