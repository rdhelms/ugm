// The phone's screen: layers of dots, one above the other, each drawn by a window or by a program's own thread.
package ugm;

import android.graphics.*;
import java.util.*;

public final class Layer {
  public Bits dots;                       // null as long as nothing was drawn
  public int x, y, wide, high, config = 6, level; public long number; public boolean seen, solid;
  public int locks;                       // how many draw on it now
  public float alpha = 1; public int dim; // how dark what is under it is made, 0 to 255
  private long slot;                      // the picture of the screen that its last dots were for
  static long numbers;
  public Layer() { number = ++numbers; }
  public Bits canvas() { // the dots to draw on: they are still what was drawn last
    if (dots == null || dots.w != wide || dots.h != high || dots.config != config) dots = new Bits(Math.max(1, wide), Math.max(1, high), config);
    return dots;
  }
  // Shows what was drawn. One who draws faster than the screen shows pictures has to wait, as on a phone, where he waits for a free buffer.
  public void post() {
    seen = true;
    Screen.compose();
    long now = System.nanoTime(), at = now / Screen.EACH;
    if (at <= slot) {
      long ms = ((slot + 1) * Screen.EACH - now + 999999L) / 1000000L;
      if (ms > 0) try { Thread.sleep(ms); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
      at = slot + 1;
    }
    slot = at;
  }
}
public final class Screen {
  @At(67) private static native int fact(int what);
  @At(147) private static native void show(int[] dots, int at, int row, int wide, int high);
  static final long EACH = 16666667L;
  public static final int SHORT = fact(0), LONG = fact(1), DENSITY = fact(2);
  public static int wide = SHORT, high = LONG, turned;        // turned: 0 upright, 1 on its left side, 2, 3
  public static boolean bar = true;                           // the bar at the top is seen
  public static int barHigh() { return (25 * DENSITY + 80) / 160; }
  private static final ArrayList LAYERS = new ArrayList();
  private static int[] all = new int[LONG * LONG];
  private static Bits whole = new Bits(1, 1, 6);
  public static void turn(int how) { synchronized (LAYERS) { turned = how; wide = (how & 1) == 0 ? SHORT : LONG; high = (how & 1) == 0 ? LONG : SHORT; } }
  public static void add(Layer l) {
    synchronized (LAYERS) {
      LAYERS.remove(l);
      int i = LAYERS.size();
      while (i > 0) { Layer o = (Layer) LAYERS.get(i - 1); if (o.level < l.level || o.level == l.level && o.number < l.number) break; i--; }
      LAYERS.add(i, l);
    }
  }
  public static void remove(Layer l) { synchronized (LAYERS) { if (LAYERS.remove(l)) compose(); } }

  public static void compose() {
    synchronized (LAYERS) {
      int from = -1, n = LAYERS.size();
      for (int i = n - 1; i >= 0 && from < 0; i--) { Layer l = (Layer) LAYERS.get(i); if (seen(l) && l.solid && l.alpha == 1 && l.x <= 0 && l.y <= 0 && l.x + l.wide >= wide && l.y + l.high >= high) from = i; }
      if (from >= 0) {
        Layer l = (Layer) LAYERS.get(from);
        boolean only = true;
        for (int i = from + 1; i < n; i++) if (seen((Layer) LAYERS.get(i))) only = false;
        if (only && l.dots.w == l.wide && l.dots.h == l.high) { show(l.dots.dots, -l.y * l.dots.w - l.x, l.dots.w, wide, high); return; }
      } else Arrays.fill(all, 0, wide * high, 0xff000000);
      for (int i = Math.max(from, 0); i < n; i++) {
        Layer l = (Layer) LAYERS.get(i);
        if (!seen(l)) continue;
        if (l.dim > 0) Dots.put(all, 0, wide, wide, high, null, 0, 0, l.dim << 24, null, 0, 0, null, 0, 0, 3, 255, 4);
        int x = Math.max(0, l.x), y = Math.max(0, l.y), r = Math.min(wide, l.x + l.dots.w), b = Math.min(high, l.y + l.dots.h);
        if (r > x && b > y) Dots.put(all, y * wide + x, wide, r - x, b - y, l.dots.dots, (y - l.y) * l.dots.w + x - l.x, l.dots.w, 0, null, 0, 0, null, 0, 0, l.solid ? 1 : 3, (int) (l.alpha * 255 + 0.5f), 4);
      }
      show(all, 0, wide, wide, high);
    }
  }
  private static boolean seen(Layer l) { return l.seen && l.dots != null; }
  public static void show(Bitmap b) { int[] d = new int[wide * high]; b.getPixels(d, 0, wide, 0, 0, wide, high); show(d, 0, wide, wide, high); }
}
