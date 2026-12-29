// The windows on the phone's screen: where each lies, which one gets the keys and which the pen. The rules are those of Android's window manager
// and of its policy for phones (Apache License 2.0, revision in machines/android/about.json), for a phone whose keys are not on the screen.
package ugm;

import android.content.*;
import android.content.res.*;
import android.graphics.*;
import android.os.*;
import android.view.*;
import java.util.*;

final class Win {
  final IWindow client; final Layer layer = new Layer(); final WindowManager$LayoutParams a = new WindowManager$LayoutParams();
  Win under;                     // the window that this one is part of
  Channel channel; boolean seen, told; int askedWide, askedHigh; long number; static long numbers;
  final Rect frame = new Rect(), content = new Rect(), full = new Rect(), sent = new Rect(), sentContent = new Rect();
  Win(IWindow c) { client = c; number = ++numbers; }
  boolean has(int flag) { return (a.flags & flag) != 0; }
  boolean app() { return a.type >= 1 && a.type <= 99; }
}
final class Windows extends IWindowManager$Rest {
  static Windows ONE;
  private final ArrayList all = new ArrayList();   // the lowest first
  private Win focus, touched; private boolean ends; private long down;
  Windows() { ONE = this; }
  public IWindowSession openSession(com.android.internal.view.IInputMethodClient c, com.android.internal.view.IInputContext x) { return new Session(); }
  public float getAnimationScale(int which) { return 1; }
  public float[] getAnimationScales() { return new float[] { 1, 1, 1 }; }
  public boolean hasNavigationBar() { return false; }
  public int getRotation() { return Screen.turned; }
  public int watchRotation(IRotationWatcher w) { return Screen.turned; }
  public void removeRotationWatcher(IRotationWatcher w) {}
  public void getInitialDisplaySize(int d, Point p) { p.set(Screen.SHORT, Screen.LONG); }
  public void getBaseDisplaySize(int d, Point p) { p.set(Screen.SHORT, Screen.LONG); }
  public int getInitialDisplayDensity(int d) { return Screen.DENSITY; }
  public int getBaseDisplayDensity(int d) { return Screen.DENSITY; }
  public void setInTouchMode(boolean v) { touch = v; }
  public boolean inputMethodClientHasFocus(com.android.internal.view.IInputMethodClient c) { return true; }
  public void disableKeyguard(IBinder b, String tag) {}
  public void reenableKeyguard(IBinder b) {}
  public int getPreferredOptionsPanelGravity() { return 0x51; }
  public void statusBarVisibilityChanged(int v) {}
  boolean touch = true;

  synchronized Win of(IWindow c) { for (int i = 0; i < all.size(); i++) if (((Win) all.get(i)).client.asBinder() == c.asBinder()) return (Win) all.get(i); return null; }
  private Win of(IBinder token) { for (int i = 0; i < all.size(); i++) if (((Win) all.get(i)).client.asBinder() == token) return (Win) all.get(i); return null; }

  synchronized int add(IWindow c, WindowManager$LayoutParams p, Rect insets, InputChannel ch) {
    if (of(c) != null) return -5;
    Win w = new Win(c);
    w.a.copyFrom(p);
    if (p.type >= 1000 && p.type <= 1999) { w.under = of(p.token); if (w.under == null) return -2; while (w.under.under != null) w.under = w.under.under; }
    else if (w.app() && p.token == null) return -3;
    Layer l = w.layer;
    if (w.under != null) l.level = w.under.layer.level + (p.type == 1001 ? -2 : p.type == 1004 ? -1 : p.type == 1002 ? 2 : 1);
    else l.level = (w.app() ? 1 : p.type == 2005 ? 3 : 4) * 100000 + (int) (w.number % 9000) * 10;
    int i = all.size();
    while (i > 0 && ((Win) all.get(i - 1)).layer.level > l.level) i--;
    all.add(i, w);
    if (ch != null) w.channel = Channel.open(ch);
    place(w);
    insets.set(w.content.left - w.frame.left, w.content.top - w.frame.top, w.frame.right - w.content.right, w.frame.bottom - w.content.bottom);
    if (w.askedWide == 0 && w.a.width < 0) insets.set(0, 0, 0, 0);
    if (w.app()) insets.set(0, w.has(1024) ? 0 : w.has(65536) ? Screen.barHigh() : 0, 0, 0);
    return (touch ? 1 : 0) | 2;
  }
  synchronized void remove(IWindow c) {
    Win w = of(c);
    if (w == null) return;
    all.remove(w);
    Screen.remove(w.layer);
    if (touched == w) touched = null;
    bar();
    focus();
  }
  // Where a window lies: what it may fill, and within it what nothing of the phone's covers.
  private void place(Win w) {
    WindowManager$LayoutParams a = w.a;
    int bar = Screen.bar ? Screen.barHigh() : 0;
    Rect in = new Rect(0, 0, Screen.wide, Screen.high), content = new Rect(in);
    int ui = a.systemUiVisibility | a.subtreeSystemUiVisibility;
    if (w.under != null) { if (!w.has(256)) in.set(w.under.frame); content.set(w.under.content); }
    else if (w.has(256) && w.has(65536)) { if (!w.has(1024) && (ui & 4) == 0) content.top = bar; if ((ui & 256) != 0 && (ui & 1024) != 0 && !w.has(1024)) content.top = Screen.barHigh(); }
    else if (w.has(256) || (ui & 1024) != 0) {}
    else { in.top = bar; content.top = bar; }
    w.full.set(in);
    if (w.has(512)) { in.set(-10000, -10000, 10000, 10000); content.set(in); if (w.under != null) in.set(w.under.frame); }
    int width = a.width == -1 ? in.width() : w.has(16384) && a.width >= 0 ? a.width : w.askedWide, height = a.height == -1 ? in.height() : w.has(16384) && a.height >= 0 ? a.height : w.askedHigh;
    Gravity.apply(a.gravity, width, height, in, (int) (a.x + a.horizontalMargin * in.width()), (int) (a.y + a.verticalMargin * in.height()), w.frame);
    if (!w.has(512)) Gravity.applyDisplay(a.gravity, w.full, w.frame);
    w.content.set(Math.max(content.left, w.frame.left), Math.max(content.top, w.frame.top), Math.min(content.right, w.frame.right), Math.min(content.bottom, w.frame.bottom));
    Layer l = w.layer;
    l.x = w.frame.left; l.y = w.frame.top; l.wide = w.frame.width(); l.high = w.frame.height();
    l.alpha = a.alpha; l.dim = w.has(2) ? (int) (a.dimAmount * 255 + 0.5f) : 0;
    l.config = a.format == 4 ? 4 : 6; l.solid = !PixelFormat.formatHasAlpha(a.format);
  }
  synchronized int relayout(IWindow c, WindowManager$LayoutParams p, int wide, int high, int seen, Rect frame, Rect over, Rect content, Rect visible, Configuration conf, Surface s) {
    Win w = of(c);
    if (w == null) return 0;
    boolean other = p != null && p.format != w.a.format;               // other kinds of dots need another surface
    if (p != null) w.a.copyFrom(p);
    w.askedWide = wide; w.askedHigh = high;
    boolean was = w.seen;
    w.seen = seen == 0;
    bar();
    place(w);
    int result = touch ? 1 : 0;
    if (w.seen) {
      if (!was || other) { w.layer.seen = false; w.layer.dots = null; result |= was ? 4 : 6; }
      if (!was || other || !s.isValid()) s.setNativeObjectLocked(Handles.of(w.layer));
      Screen.add(w.layer);
    } else if (was || s.isValid()) { s.release(); Screen.remove(w.layer); w.layer.dots = null; w.layer.seen = false; }
    frame.set(w.frame);
    over.set(0, 0, 0, 0);
    insets(w, content);
    visible.set(content);
    conf.setTo(Phone.configuration());
    w.sent.set(w.frame);
    w.sentContent.set(w.content);
    focus();
    if (w.seen && !w.told) { w.told = true; tell(w); }                 // once its first picture is begun, a window is told how the phone is set, and lays itself out again
    return result;
  }
  private static void insets(Win w, Rect r) { r.set(w.content.left - w.frame.left, w.content.top - w.frame.top, w.frame.right - w.content.right, w.frame.bottom - w.content.bottom); }
  private void bar() { // whether the bar at the top is seen: as the highest window that fills the screen wants it
    boolean v = true;
    for (int i = all.size() - 1; i >= 0; i--) {
      Win w = (Win) all.get(i);
      if (!w.app() || !w.seen || w.a.width != -1 || w.a.height != -1 || w.has(2)) continue;
      v = !w.has(1024) && ((w.a.systemUiVisibility | w.a.subtreeSystemUiVisibility) & 4) == 0;
      break;
    }
    if (v == Screen.bar) { Bar.draw(v); return; }
    Screen.bar = v;
    Bar.draw(v);
    again();
  }
  private void again() { // the windows whose place is another now are told so
    for (int i = 0; i < all.size(); i++) {
      Win w = (Win) all.get(i);
      place(w);
      if (!w.seen || w.frame.equals(w.sent) && w.content.equals(w.sentContent)) continue;
      w.sent.set(w.frame); w.sentContent.set(w.content);
      tell(w);
    }
  }
  private void tell(Win w) {
    Rect c = new Rect();
    insets(w, c);
    try { w.client.resized(new Rect(w.frame), new Rect(), c, new Rect(c), true, Phone.configuration()); } catch (RemoteException e) {}
  }
  synchronized void focus() {
    Win to = null;
    if (!Activities.ONE.atHome()) for (int i = all.size() - 1; i >= 0 && to == null; i--) { Win w = (Win) all.get(i); if (w.seen && !w.has(8)) to = w; }
    if (to == focus) return;
    Win was = focus;
    focus = to;
    try { if (was != null && all.contains(was)) was.client.windowFocusChanged(false, touch); if (to != null) to.client.windowFocusChanged(true, touch); } catch (RemoteException e) {}
  }
  private static int wanted(int how) { return how == 0 || how == 6 || how == 11 ? 1 : how == 8 ? 3 : how == 9 ? 2 : 0; }
  void orient(Record r) {
    int to = wanted(r.wanted);
    if (r.wanted == 3) return;
    if (to == Screen.turned) return;
    synchronized (this) { Screen.turn(to); }
    try { if (Displays.to != null) Displays.to.onDisplayEvent(0, 2); } catch (RemoteException e) {}
    Activities.ONE.changed(Phone.configuration());
    synchronized (this) { Bar.draw(Screen.bar); again(); }
  }

  // ----- the keys and the pen

  synchronized void key(KeyEvent e) { if (focus != null && focus.channel != null) focus.channel.send(e); }
  private static MotionEvent event(int action, long down, long now, float x, float y, Win w) {
    MotionEvent$PointerProperties p = new MotionEvent$PointerProperties();
    p.id = 0; p.toolType = 1;
    MotionEvent$PointerCoords c = new MotionEvent$PointerCoords();
    c.x = x; c.y = y; c.pressure = action == 1 ? 0 : 1; c.size = 0.1f;
    MotionEvent e = MotionEvent.obtain(down, now, action, 1, new MotionEvent$PointerProperties[] { p }, new MotionEvent$PointerCoords[] { c }, 0, 0, 1, 1, 2, 0, 0x1002, 0);
    e.offsetLocation(-w.frame.left, -w.frame.top);
    return e;
  }
  synchronized void pen(int action, float x, float y) {
    long now = SystemClock.uptimeMillis();
    if (action == 0) {
      down = now;
      touched = null;
      if (!touch) { touch = true; }
      for (int i = all.size() - 1; i >= 0 && touched == null; i--) {
        Win w = (Win) all.get(i);
        if (!w.seen || w.channel == null || w.has(16)) continue;
        boolean in = w.frame.contains((int) x, (int) y);
        if (in || (w.a.flags & 40) == 0) touched = w;
        else if (w.has(262144)) w.channel.send(event(4, down, now, x, y, w));
      }
    }
    if (touched != null) touched.channel.send(event(action, down, now, x, y, touched));
    if (action == 1) touched = null;
  }
}
final class Session extends IWindowSession$Rest {
  public int addToDisplay(IWindow w, int seq, WindowManager$LayoutParams a, int seen, int display, Rect insets, InputChannel c) { return Windows.ONE.add(w, a, insets, c); }
  public int addToDisplayWithoutInputChannel(IWindow w, int seq, WindowManager$LayoutParams a, int seen, int display, Rect insets) { return Windows.ONE.add(w, a, insets, null); }
  public void remove(IWindow w) { Windows.ONE.remove(w); }
  public int relayout(IWindow w, int seq, WindowManager$LayoutParams a, int wide, int high, int seen, int flags, Rect frame, Rect over, Rect content, Rect visible, Configuration conf, Surface s) { return Windows.ONE.relayout(w, a, wide, high, seen, frame, over, content, visible, conf, s); }
  public void performDeferredDestroy(IWindow w) {}
  public boolean outOfMemory(IWindow w) { return false; }
  public void setTransparentRegion(IWindow w, Region r) {}
  public void setInsets(IWindow w, int how, Rect content, Rect visible, Region touch) {}
  public void getDisplayFrame(IWindow w, Rect r) { Win o = Windows.ONE.of(w); if (o == null) r.set(0, 0, Screen.wide, Screen.high); else r.set(o.has(256) ? new Rect(0, 0, Screen.wide, Screen.high) : o.full); }
  public void finishDrawing(IWindow w) {}
  public void setInTouchMode(boolean v) { Windows.ONE.touch = v; }
  public boolean getInTouchMode() { return Windows.ONE.touch; }
  public boolean performHapticFeedback(IWindow w, int what, boolean always) { return false; }
  public void setWallpaperPosition(IBinder w, float x, float y, float sx, float sy) {}
  public void wallpaperOffsetsComplete(IBinder w) {}
  public void onRectangleOnScreenRequested(IBinder w, Rect r, boolean now) {}
}

final class Bar { // at the top of the screen: the time
  private static final Layer L = new Layer();
  private static String was = "";
  static void draw(boolean seen) {
    if (!seen) { L.seen = false; Screen.remove(L); was = ""; return; }
    Calendar c = Calendar.getInstance();
    int h = c.get(11), m = c.get(12);
    String s = h + (m < 10 ? ":0" : ":") + m;
    if (L.seen && s.equals(was) && L.wide == Screen.wide) return;
    was = s;
    L.wide = Screen.wide; L.high = Screen.barHigh(); L.level = 900000; L.solid = true; L.config = 6;
    Canvas k = new Canvas();
    k.setBitmap(Bits.made(L.canvas(), true, null, null));
    k.drawColor(0xff000000);
    Paint p = new Paint(1);
    p.setColor(0xff33b5e5); p.setTextSize(L.high * 0.66f); p.setTextAlign(Paint$Align.RIGHT);
    k.drawText(s, L.wide - L.high / 4, L.high * 0.76f, p);
    L.seen = true;
    Screen.add(L);
    Screen.compose();
  }
}
final class Home { // what is seen when the program was left: its icon, to start it again
  private static final Layer L = new Layer();
  static void show(String more) {
    L.wide = Screen.wide; L.high = Screen.high; L.level = 800000; L.solid = true;
    Canvas c = new Canvas();
    c.setBitmap(Bits.made(L.canvas(), true, null, null));
    c.drawColor(0xff101418);
    android.app.Application a = android.app.ActivityThread.currentApplication();
    Paint p = new Paint(1);
    p.setColor(-1); p.setTextAlign(Paint$Align.CENTER); p.setTextSize(Screen.DENSITY / 8f);
    if (a != null) {
      android.content.pm.ApplicationInfo i = a.getApplicationInfo();
      android.graphics.drawable.Drawable d = i.loadIcon(a.getPackageManager());
      int s = Screen.DENSITY * 48 / 160;
      d.setBounds(L.wide / 2 - s / 2, L.high / 2 - s, L.wide / 2 + s / 2, L.high / 2);
      d.draw(c);
      c.drawText(i.loadLabel(a.getPackageManager()).toString(), L.wide / 2, L.high / 2 + p.getTextSize() * 1.5f, p);
    }
    if (more != null) c.drawText(more, L.wide / 2, L.high / 2 + p.getTextSize() * 3.5f, p);
    L.seen = true;
    Screen.add(L);
    Screen.compose();
    if (Windows.ONE != null) Windows.ONE.focus();
  }
  static void hide() { L.seen = false; Screen.remove(L); }
}

final class Hands extends Thread { // takes what is done to the phone's keys and screen
  private int held, times, meta; private long since;
  public void run() {
    setPriority(MAX_PRIORITY);
    long wait = 1000000L;
    for (;;) {
      int e = Machine.event(wait);
      int v = e & 0xfffffff;
      try {
        if (Activities.ONE.atHome()) { if (e >>> 28 == 2 || e >>> 28 == 5) { Home.hide(); Activities.ONE.back(); } continue; }
        switch (e >>> 28) {
          case 1: held = v; times = 0; since = SystemClock.uptimeMillis(); shift(v, true); key(0, v, 0); wait = 500; break;
          case 2: if (held == v) { held = 0; wait = 1000000L; } shift(v, false); key(1, v, 0); break;
          case 3: Windows.ONE.pen(0, v >> 14, v & 16383); break;
          case 4: Windows.ONE.pen(2, v >> 14, v & 16383); break;
          case 5: Windows.ONE.pen(1, v >> 14, v & 16383); break;
          case 6: android.hardware.Slant.set(v); break;
          default: if (held != 0) { key(0, held, ++times); wait = 50; } Bar.draw(Screen.bar);
        }
      } catch (RuntimeException x) { x.printStackTrace(); }
    }
  }
  private void shift(int k, boolean is) {
    int m = k == 59 ? 0x41 : k == 60 ? 0x81 : k == 57 ? 0x12 : k == 58 ? 0x22 : k == 113 ? 0x3000 : k == 114 ? 0x5000 : 0;
    meta = is ? meta | m : meta & ~m;
  }
  private void key(int action, int k, int again) {
    long now = SystemClock.uptimeMillis();
    if (action == 1) since = now;
    int source = k >= 19 && k <= 23 ? 0x301 : 0x101;
    Windows.ONE.key(new KeyEvent(since, now, action, k, again, meta, 1, 0, 8, source));
  }
}

