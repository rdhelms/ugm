import android.graphics.*;
import android.text.*;
import java.util.Random;

// Letters: how wide they are, where lines break, and the pictures that Canvas.drawText draws.
public class Letters {
  static final String[] TEXTS = {
    "Hello", "AVATAR To, Wa.", "0123456789", "The quick brown fox jumps over the lazy dog", "Gr\u00f6\u00dfe \u00fcber \u00c4nderung", "fi ffl office",
    "Score: 1,250 (best 9%)", "\u0420\u0443\u0441\u0441\u043a\u0438\u0439", "\u2665 \u2660 \u2192 x\u00b2", "a\tb  c",
  };
  static final String[] FACES = {
    "sans", "sans-bold", "serif", "monospace", "sans-italic", "sans-bold-italic", "light", "condensed", "serif-bold", "thin", "monospace-bold", "serif-italic",
  };
  static final Typeface[] FACE = {
    Typeface.DEFAULT, Typeface.DEFAULT_BOLD, Typeface.SERIF, Typeface.MONOSPACE, Typeface.create(Typeface.DEFAULT, Typeface.ITALIC),
    Typeface.create(Typeface.DEFAULT, Typeface.BOLD_ITALIC), Typeface.create("sans-serif-light", 0), Typeface.create("sans-serif-condensed", 0),
    Typeface.create(Typeface.SERIF, Typeface.BOLD), Typeface.create("sans-serif-thin", 0), Typeface.create(Typeface.MONOSPACE, Typeface.BOLD),
    Typeface.create(Typeface.SERIF, Typeface.ITALIC),
  };
  static final float[] SIZES = { 12, 14, 18, 24, 27.5f, 33, 48 };

  static void sizes(int f, float size, boolean smooth) {
    String of = FACES[f] + " " + size + (smooth ? "" : " sharp");
    Paint p = new Paint(smooth ? Paint.ANTI_ALIAS_FLAG : 0);
    p.setTypeface(FACE[f]);
    p.setTextSize(size);
    Paint.FontMetrics m = p.getFontMetrics();
    Told.tell("height " + of, m.top + " " + m.ascent + " " + m.descent + " " + m.bottom + " " + m.leading + " " + p.getFontMetricsInt() + " " + p.getFontSpacing());
    StringBuilder widths = new StringBuilder(), bounds = new StringBuilder(), breaks = new StringBuilder();
    Rect q = new Rect();
    float[] each = new float[60];
    for (String t : TEXTS) {
      widths.append(' ').append(p.measureText(t));
      int n = p.getTextWidths(t, each);
      for (int i = 0; i < n; i++) widths.append(' ').append(each[i]);
      p.getTextBounds(t, 0, t.length(), q);
      bounds.append(' ').append(q.toShortString());
      breaks.append(' ').append(p.breakText(t, true, 80, each)).append(' ').append(each[0]);
    }
    Told.tell("width " + of, widths.toString());
    Told.tell("bounds " + of, bounds.toString());
    Told.tell("break " + of, breaks.toString());
  }

  static void drawn(int f, int z) {
    boolean smooth = z != 3;
    Paint p = new Paint(smooth ? Paint.ANTI_ALIAS_FLAG : 0);
    p.setTypeface(FACE[f]);
    p.setTextSize(SIZES[z]);
    p.setColor(z == 4 ? 0x80ff4000 : z == 2 ? -1 : 0xff000000);
    Bitmap b = Bitmap.createBitmap(90, 36, z == 5 ? Bitmap.Config.RGB_565 : Bitmap.Config.ARGB_8888);
    Canvas c = new Canvas(b);
    c.drawColor(z == 2 ? 0xff203040 : -1);
    c.drawText(TEXTS[(f + z) % TEXTS.length], z == 1 ? 3.5f : 2, 27, p);
    Told.tell("drawn " + FACES[f] + " " + SIZES[z] + (smooth ? "" : " sharp"), b);
  }

  static final String[] WAYS = { "fake bold", "slanted", "wide", "underlined", "struck out", "outline", "shadow", "turned", "centred", "right and scaled", "outline and filled", "subpixel" };

  static void way(int f, int w) {
    Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
    p.setTextSize(20);
    p.setTypeface(FACE[f]);
    Bitmap b = Bitmap.createBitmap(90, 60, Bitmap.Config.ARGB_8888);
    Canvas c = new Canvas(b);
    c.drawColor(-1);
    if (w == 0) p.setFakeBoldText(true);
    else if (w == 1) p.setTextSkewX(-0.25f);
    else if (w == 2) p.setTextScaleX(1.5f);
    else if (w == 3) p.setUnderlineText(true);
    else if (w == 4) p.setStrikeThruText(true);
    else if (w == 5) p.setStyle(Paint.Style.STROKE);
    else if (w == 6) p.setShadowLayer(3, 2, 2, 0xff0000ff);
    else if (w == 7) c.rotate(20);
    else if (w == 8) {
      p.setTextAlign(Paint.Align.CENTER);
      c.translate(40, 0);
    } else if (w == 9) {
      p.setTextAlign(Paint.Align.RIGHT);
      c.scale(0.7f, 1.3f);
      c.translate(80, 0);
    } else if (w == 10) {
      p.setStyle(Paint.Style.FILL_AND_STROKE);
      p.setStrokeWidth(2);
    } else p.setSubpixelText(true);
    c.drawText("Hey gj", 5, 30, p);
    Told.tell("way " + WAYS[w] + " " + FACES[f], b);
  }

  static final String LONG = "The quick brown fox jumps over the lazy dog. Pack my box with five dozen liquor jugs!\nHow vexingly quick-daft zebras jump; "
    + "the five boxing wizards jump quickly/again and again.\n\nSphinx of black quartz, judge my vow";

  static void lines(int i) {
    Random r = new Random(i);
    TextPaint p = new TextPaint(Paint.ANTI_ALIAS_FLAG);
    p.setTextSize(SIZES[i % 5]);
    p.setTypeface(FACE[i % 4]);
    int w = 60 + r.nextInt(300);
    Layout.Alignment g = Layout.Alignment.values()[i % 3];
    StaticLayout l = i % 4 == 3 ? new StaticLayout(LONG, 0, LONG.length(), p, w, g, 1.2f, 3, true, TextUtils.TruncateAt.END, w / 2) : new StaticLayout(LONG, p, w, g, 1, 0, i % 2 == 0);
    StringBuilder o = new StringBuilder().append(l.getHeight());
    for (int k = 0; k < l.getLineCount(); k++)
      o.append(' ').append(l.getLineStart(k)).append(' ').append(l.getLineTop(k)).append(' ').append(l.getLineBaseline(k)).append(' ').append(l.getLineWidth(k)).append(' ').append(l.getLineLeft(k));
    Told.tell("lines " + i, o + " " + Layout.getDesiredWidth(LONG, p) + " " + TextUtils.ellipsize(LONG, p, w, TextUtils.TruncateAt.END));
  }

  public static void main(String[] a) {
    for (int f = 0; f < FACES.length; f++) for (int z = 0; z < SIZES.length; z++) sizes(f, SIZES[z], z % 2 == 0);
    for (int f = 0; f < FACES.length; f++) for (int z = 0; z < 6; z++) drawn(f, z);
    for (int w = 0; w < WAYS.length; w++) for (int f = 0; f < 3; f++) way(f, w);
    for (int i = 0; i < 36; i++) lines(i);
    System.out.println("END");
  }
}
