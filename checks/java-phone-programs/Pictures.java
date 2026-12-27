// What rectangles, pictures and parts of pictures, turned and not, put where: each line has a hash of the picture that some
// pseudo-random calls draw. Left out is what the programs that play phone games do in different ways: the dots at the edges of lines
// that slant and of curves, how clear dots mix with what is under them, dots given beyond the edge, and at which place a turned part's middle, right or bottom is.
import javax.microedition.lcdui.*;
import javax.microedition.midlet.MIDlet;

public class Pictures extends MIDlet {
  static final int WIDE = 48, HIGH = 40;
  static Image image;
  static Graphics g;
  static long seed = 20;
  static int next(int n) { seed = seed * 0x5DEECE66DL + 11 & (1L << 48) - 1; return (int) ((seed >>> 20 & 0x7fffffff) % n); }

  static void begin() { image = Image.createImage(WIDE, HIGH); g = image.getGraphics(); }
  static void sum(String name) {
    int[] all = new int[WIDE * HIGH];
    image.getRGB(all, 0, WIDE, 0, 0, WIDE, HIGH);
    int s = 0;
    for (int i = 0; i < all.length; i++) s = s * 31 + (all[i] & 0xffffff);
    System.out.println(name + " " + Integer.toHexString(s));
  }
  static Image picture(int w, int h, boolean holes) {
    int[] c = new int[w * h];
    for (int i = 0; i < c.length; i++) c[i] = holes && next(4) == 0 ? 0 : 0xff000000 | next(0x1000000);
    return Image.createRGBImage(c, w, h, holes);
  }

  static void boxes(int k) {
    for (int i = 0; i < 12; i++) {
      g.setColor(next(256), next(256), next(256));
      int x = next(60) - 10, y = next(50) - 8, w = next(30), h = next(25);
      if (i % 3 == 0) g.drawRect(x, y, w, h); else if (i % 3 == 1) g.fillRect(x, y, w, h); else g.drawLine(x, y, i % 2 == 0 ? x : x + w, i % 2 == 0 ? y + h : y);
    }
    sum("boxes " + k);
  }
  static void clips(int k) {
    for (int i = 0; i < 6; i++) {
      g.translate(next(9) - 4, next(9) - 4);
      g.setClip(next(40) - 4, next(30) - 4, next(30) + 1, next(24) + 1);
      if (i % 2 == 1) g.clipRect(next(40) - 4, next(30) - 4, next(30) + 1, next(24) + 1);
      g.setColor(next(0x1000000));
      g.fillRect(-60, -60, 200, 200);
      g.setColor(next(0x1000000));
      g.drawRect(next(20), next(20), 9, 7);
    }
    sum("clips " + k + " at " + g.getTranslateX() + "," + g.getTranslateY());
  }
  static final int[] SIDES = { Graphics.LEFT, Graphics.HCENTER, Graphics.RIGHT }, ENDS = { Graphics.TOP, Graphics.VCENTER, Graphics.BOTTOM };
  static void stamps(int k) {
    Image i = picture(next(12) * 2 + 2, next(8) * 2 + 2, k % 2 == 0);
    for (int j = 0; j < 5; j++) g.drawImage(i, next(60) - 6, next(50) - 5, SIDES[next(3)] | ENDS[next(3)]);
    sum("pictures " + k);
  }
  static void turns(int k) {
    Image i = picture(14, 9, k % 2 == 0);
    for (int j = 0; j < 4; j++) {
      int x = next(14), y = next(9);
      g.drawRegion(i, x, y, next(14 - x) + 1, next(9 - y) + 1, j == 0 ? k % 8 : next(8), next(44) - 3, next(36) - 3, Graphics.LEFT | Graphics.TOP);
    }
    sum("parts " + k);
  }
  static void dots(int k) {
    int[] c = new int[200];
    for (int i = 0; i < 200; i++) c[i] = next(0x1000000);
    g.drawRGB(c, next(20), 12, next(37), next(26), 11, 14, false);
    g.copyArea(next(10), next(10), next(20) + 1, next(16) + 1, next(30), next(24), Graphics.LEFT | Graphics.TOP);
    Image part = Image.createImage(image, next(8), next(8), 17, 13, k % 8);
    g.drawImage(part, next(40), next(30), 0);
    sum("dots " + k + " " + part.getWidth() + "x" + part.getHeight());
  }

  protected void startApp() {
    for (int k = 0; k < 40; k++) { begin(); boxes(k); }
    for (int k = 0; k < 40; k++) { begin(); clips(k); }
    for (int k = 0; k < 40; k++) { begin(); stamps(k); }
    for (int k = 0; k < 40; k++) { begin(); turns(k); }
    for (int k = 0; k < 40; k++) { begin(); dots(k); }
    System.out.println("END");
  }
  protected void pauseApp() {}
  protected void destroyApp(boolean all) {}
}
