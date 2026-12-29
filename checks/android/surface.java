// What windows and programs draw on.
package android.view;

import android.graphics.*;
import android.os.*;
import ugm.*;

final class Surface$Native {
  private static Layer of(int p) { return (Layer) Handles.at(p); }
  static int nativeCreateFromSurfaceTexture(SurfaceTexture t) { return 0; }
  static int nativeCreateFromSurfaceControl(int p) { return Handles.of(of(p)); }
  static int nativeLockCanvas(int p, Canvas c, Rect dirty) {
    Layer l = of(p);
    if (l == null) throw new IllegalArgumentException();
    Bits b = l.canvas();
    c.safeCanvasSwap(Handles.of(new Board(b)), false);
    if (dirty != null) { if (!dirty.intersect(0, 0, b.w, b.h)) dirty.set(0, 0, 0, 0); c.clipRect(dirty); }
    l.locks++;                                               // the number stands for one use of it more
    return p;
  }
  static void nativeUnlockCanvasAndPost(int p, Canvas c) { c.safeCanvasSwap(Canvas$Native.initRaster(0), false); Layer l = of(p); if (l != null) l.post(); }
  static void nativeRelease(int p) { Layer l = of(p); if (l != null && l.locks > 0) l.locks--; else Handles.end(p); }
  static boolean nativeIsValid(int p) { return of(p) != null; }
  static boolean nativeIsConsumerRunningBehind(int p) { return false; }
  static int nativeReadFromParcel(int old, Parcel p) { return Handles.of(Handles.at(p.readInt())); }
  static void nativeWriteToParcel(int s, Parcel p) { p.writeInt(s); }
}
final class SurfaceControl$Native {
  private static Layer of(int p) { return (Layer) Handles.at(p); }
  static int nativeCreate(SurfaceSession s, String name, int w, int h, int format, int flags) { Layer l = new Layer(); l.wide = w; l.high = h; l.config = format == 4 ? 4 : 6; return Handles.of(l); }
  static void nativeRelease(int p) { Handles.end(p); }
  static void nativeDestroy(int p) { Layer l = of(p); if (l != null) Screen.remove(l); Handles.end(p); }
  static void nativeOpenTransaction() {}
  static void nativeCloseTransaction() {}
  static void nativeSetAnimationTransaction() {}
  static void nativeSetLayer(int p, int v) { of(p).level = v; }
  static void nativeSetPosition(int p, float x, float y) { of(p).x = (int) x; of(p).y = (int) y; }
  static void nativeSetSize(int p, int w, int h) { of(p).wide = w; of(p).high = h; }
  static void nativeSetAlpha(int p, float v) { of(p).alpha = v; }
  static void nativeSetTransparentRegionHint(int p, Region r) {}
  static void nativeSetMatrix(int p, float a, float b, float c, float d) {}
  static void nativeSetFlags(int p, int v, int mask) {}
  static void nativeSetWindowCrop(int p, int l, int t, int r, int b) {}
  static void nativeSetLayerStack(int p, int v) {}
}
final class SurfaceSession$Native {
  static int nativeCreate() { return Handles.of(new Object()); }
  static void nativeDestroy(int p) { Handles.end(p); }
  static void nativeKill(int p) {}
}
