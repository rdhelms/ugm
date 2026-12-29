// What android.view asks of the phone: events and their numbers, the beat of the screen, keys and their letters. How fast a finger moves is
// worked out as in Android's libinput (Apache License 2.0, revision in machines/android/about.json).
package android.view;

import android.graphics.*;
import android.os.*;
import java.lang.ref.WeakReference;
import java.util.*;
import ugm.*;

final class Move { // of the pen: where every pointer was, at one time or some
  int device, source, action, flags, edges, meta, buttons, n; float ox, oy, px = 1, py = 1; long down;
  int[] ids, tools; int times; long[] at = new long[4];
  float[] places = new float[40];      // by time and pointer: x, y, pressure, size, the four lengths, how it is turned, and the wheel
  static final int EACH = 12;
  static Move of(int p) { return (Move) Handles.at(p); }
  int place(int time, int pointer) { return ((time == -1 ? times - 1 : time) * n + pointer) * EACH; }
  void add(long when, MotionEvent$PointerCoords[] c) {
    if (times == at.length) at = Arrays.copyOf(at, times * 2);
    at[times] = when;
    int p = times++ * n * EACH;
    if (p + n * EACH > places.length) places = Arrays.copyOf(places, Math.max(p + n * EACH, places.length * 2));
    for (int i = 0; i < n; i++, p += EACH) {
      MotionEvent$PointerCoords q = c[i];
      for (int a = 0; a < 11; a++) places[p + a] = q.getAxisValue(a);
      places[p] -= ox; places[p + 1] -= oy;
    }
  }
  float raw(int axis, int pointer, int time) { return axis < 0 || axis >= EACH ? 0 : places[place(time, pointer) + axis]; }
  float value(int axis, int pointer, int time) { float v = raw(axis, pointer, time); return axis == 0 ? v + ox : axis == 1 ? v + oy : v; }
}
final class MotionEvent$Native {
  private static Move of(int p) { return (Move) Handles.at(p); }
  static int nativeInitialize(int p, int device, int source, int action, int flags, int edges, int meta, int buttons, float ox, float oy, float px, float py, long down, long when, int n, MotionEvent$PointerProperties[] ids, MotionEvent$PointerCoords[] c) {
    Move m = p == 0 ? new Move() : of(p);
    m.device = device; m.source = source; m.action = action; m.flags = flags; m.edges = edges; m.meta = meta; m.buttons = buttons;
    m.ox = ox; m.oy = oy; m.px = px; m.py = py; m.down = down; m.n = n; m.times = 0;
    m.ids = new int[n]; m.tools = new int[n];
    for (int i = 0; i < n; i++) { m.ids[i] = ids[i].id; m.tools[i] = ids[i].toolType; }
    m.add(when, c);
    return p == 0 ? Handles.of(m) : p;
  }
  static int nativeCopy(int p, int from, boolean all) {
    Move m = p == 0 ? new Move() : of(p), o = of(from);
    m.device = o.device; m.source = o.source; m.action = o.action; m.flags = o.flags; m.edges = o.edges; m.meta = o.meta; m.buttons = o.buttons;
    m.ox = o.ox; m.oy = o.oy; m.px = o.px; m.py = o.py; m.down = o.down; m.n = o.n; m.ids = (int[]) o.ids.clone(); m.tools = (int[]) o.tools.clone();
    int first = all ? 0 : o.times - 1;
    m.times = o.times - first;
    m.at = Arrays.copyOfRange(o.at, first, o.times + 1);
    m.places = Arrays.copyOfRange(o.places, first * o.n * Move.EACH, o.times * o.n * Move.EACH);
    return p == 0 ? Handles.of(m) : p;
  }
  static void nativeDispose(int p) { Handles.end(p); }
  static void nativeAddBatch(int p, long when, MotionEvent$PointerCoords[] c, int meta) { of(p).add(when, c); of(p).meta |= meta; }
  static int nativeGetDeviceId(int p) { return of(p).device; }
  static int nativeGetSource(int p) { return of(p).source; }
  static int nativeSetSource(int p, int v) { of(p).source = v; return 0; }
  static int nativeGetAction(int p) { return of(p).action; }
  static void nativeSetAction(int p, int v) { of(p).action = v; }
  static boolean nativeIsTouchEvent(int p) { Move m = of(p); int a = m.action & 255; return (m.source & 2) != 0 && (a <= 6 && a != 4 || a == 4); }
  static int nativeGetFlags(int p) { return of(p).flags; }
  static void nativeSetFlags(int p, int v) { of(p).flags = v; }
  static int nativeGetEdgeFlags(int p) { return of(p).edges; }
  static void nativeSetEdgeFlags(int p, int v) { of(p).edges = v; }
  static int nativeGetMetaState(int p) { return of(p).meta; }
  static int nativeGetButtonState(int p) { return of(p).buttons; }
  static void nativeOffsetLocation(int p, float x, float y) { of(p).ox += x; of(p).oy += y; }
  static float nativeGetXOffset(int p) { return of(p).ox; }
  static float nativeGetYOffset(int p) { return of(p).oy; }
  static float nativeGetXPrecision(int p) { return of(p).px; }
  static float nativeGetYPrecision(int p) { return of(p).py; }
  static long nativeGetDownTimeNanos(int p) { return of(p).down; }
  static void nativeSetDownTimeNanos(int p, long v) { of(p).down = v; }
  static int nativeGetPointerCount(int p) { return of(p).n; }
  private static void check(int p, int i) { if (i < 0 || i >= of(p).n) throw new IllegalArgumentException("pointerIndex out of range"); }
  static int nativeGetPointerId(int p, int i) { check(p, i); return of(p).ids[i]; }
  static int nativeGetToolType(int p, int i) { check(p, i); return of(p).tools[i]; }
  static int nativeFindPointerIndex(int p, int id) { Move m = of(p); for (int i = 0; i < m.n; i++) if (m.ids[i] == id) return i; return -1; }
  static int nativeGetHistorySize(int p) { return of(p).times - 1; }
  private static int time(int p, int t) { if (t != -2147483648 && (t < 0 || t >= of(p).times - 1)) throw new IllegalArgumentException("historyPos out of range"); return t < 0 ? -1 : t; }
  static long nativeGetEventTimeNanos(int p, int t) { Move m = of(p); t = time(p, t); return m.at[t < 0 ? m.times - 1 : t]; }
  static float nativeGetRawAxisValue(int p, int axis, int i, int t) { check(p, i); return of(p).raw(axis, i, time(p, t)); }
  static float nativeGetAxisValue(int p, int axis, int i, int t) { check(p, i); return of(p).value(axis, i, time(p, t)); }
  static void nativeGetPointerCoords(int p, int i, int t, MotionEvent$PointerCoords c) { check(p, i); c.clear(); for (int a = 0; a < 11; a++) { float v = of(p).value(a, i, time(p, t)); if (v != 0) c.setAxisValue(a, v); } }
  static void nativeGetPointerProperties(int p, int i, MotionEvent$PointerProperties to) { check(p, i); to.id = of(p).ids[i]; to.toolType = of(p).tools[i]; }
  static void nativeScale(int p, float by) {
    Move m = of(p);
    m.ox *= by; m.oy *= by; m.px *= by; m.py *= by;
    for (int i = 0; i < m.times * m.n; i++) for (int a = 0; a < 8; a++) if (a != 2 && a != 3) m.places[i * Move.EACH + a] *= by;
  }
  static void nativeTransform(int p, Matrix x) {
    Move m = of(p);
    float[] q = new float[2];
    float ox = m.ox, oy = m.oy, rx = m.raw(0, 0, -1), ry = m.raw(1, 0, -1);
    q[0] = rx + ox; q[1] = ry + oy;
    x.mapPoints(q);
    m.ox = q[0] - rx; m.oy = q[1] - ry;     // what is raw stays so for the first pointer
    for (int i = 0; i < m.times * m.n * Move.EACH; i += Move.EACH) { q[0] = m.places[i] + ox; q[1] = m.places[i + 1] + oy; x.mapPoints(q); m.places[i] = q[0] - m.ox; m.places[i + 1] = q[1] - m.oy; }
  }
}
// The stage at which Android shows a key to the input method (the keys on the screen). This phone has none, so every event goes to the next stage.
final class ViewRootImpl$ImeInputStage extends ViewRootImpl$AsyncInputStage {
  public ViewRootImpl$ImeInputStage(ViewRootImpl r, ViewRootImpl$InputStage next, String name) { super(r, next, name); }
  protected int onProcess(ViewRootImpl$QueuedInputEvent e) { return 0; }
}
final class KeyEvent$Native {
  static boolean native_isSystemKey(KeyEvent e, int k) { return k == 82 || k == 1 || k == 2 || k == 3 || k == 4 || k == 5 || k == 6 || k == 24 || k == 25 || k == 164 || k == 26 || k == 79 || k == 85 || k >= 86 && k <= 91 || k == 126 || k == 127 || k == 130 || k == 27 || k == 80 || k == 84; }
  static boolean native_hasDefaultAction(KeyEvent e, int k) { return native_isSystemKey(e, k); }
}

// How fast the pointers move: the parabola through the last tenth of a second that fits best.
final class Speed {
  final int[] ids = new int[32]; int n;              // the pointers that are down
  final long[] at = new long[20]; final float[][] x = new float[20][], y = new float[20][];
  int last, count; final float[] vx = new float[32], vy = new float[32]; int known;
  void clear() { count = 0; known = 0; n = 0; }
  void add(long when, float[] px, float[] py, int[] id) {
    if (count > 0 && when >= at[last] + 40000000L) count = 0;
    last = (last + 1) % 20;
    if (count < 20) count++;
    at[last] = when;
    float[] a = new float[32], b = new float[32];
    Arrays.fill(a, Float.NaN);
    for (int i = 0; i < id.length; i++) if (id[i] >= 0) { a[id[i]] = px[i]; b[id[i]] = py[i]; }
    x[last] = a; y[last] = b;
  }
  boolean fit(int id, VelocityTracker$Estimator e) {
    float[] t = new float[20], u = new float[20], v = new float[20];
    int m = 0;
    for (int k = last; m < count; k = (k + 19) % 20, m++) {
      if (Float.isNaN(x[k][id])) break;
      long age = at[last] - at[k];
      if (age > 100000000L) break;
      t[m] = -age * 0.000000001f; u[m] = x[k][id]; v[m] = y[k][id];
    }
    e.xCoeff[0] = e.xCoeff[1] = e.xCoeff[2] = e.yCoeff[0] = e.yCoeff[1] = e.yCoeff[2] = 0; e.degree = 0; e.confidence = 0;
    if (m == 0) return false;
    int d = Math.min(2, m - 1);
    if (d >= 1) {
      float[] c = new float[1];
      if (solve(t, u, m, d + 1, e.xCoeff, c)) { float s = c[0]; if (solve(t, v, m, d + 1, e.yCoeff, c)) { e.degree = d; e.confidence = s * c[0]; return true; } }
    }
    e.xCoeff[0] = u[0]; e.yCoeff[0] = v[0]; e.confidence = 1;
    return true;
  }
  private static float dot(float[] a, float[] b, int n) { float s = 0; for (int i = 0; i < n; i++) s += a[i] * b[i]; return s; }
  private static boolean solve(float[] t, float[] y, int m, int n, float[] b, float[] sure) { // by Gram and Schmidt's way
    float[][] a = new float[n][m], q = new float[n][m], r = new float[n][n];
    for (int h = 0; h < m; h++) { a[0][h] = 1; for (int i = 1; i < n; i++) a[i][h] = a[i - 1][h] * t[h]; }
    for (int j = 0; j < n; j++) {
      for (int h = 0; h < m; h++) q[j][h] = a[j][h];
      for (int i = 0; i < j; i++) { float d = dot(q[j], q[i], m); for (int h = 0; h < m; h++) q[j][h] -= d * q[i][h]; }
      float norm = (float) Math.sqrt(dot(q[j], q[j], m));
      if (norm < 0.000001f) return false;
      float k = 1 / norm;
      for (int h = 0; h < m; h++) q[j][h] *= k;
      for (int i = 0; i < n; i++) r[j][i] = i < j ? 0 : dot(q[j], a[i], m);
    }
    for (int i = n; i-- != 0;) { b[i] = dot(q[i], y, m); for (int j = n - 1; j > i; j--) b[i] -= r[i][j] * b[j]; b[i] /= r[i][i]; }
    float mean = 0, err = 0, tot = 0;
    for (int h = 0; h < m; h++) mean += y[h];
    mean /= m;
    for (int h = 0; h < m; h++) {
      float e = y[h] - b[0], term = 1;
      for (int i = 1; i < n; i++) { term *= t[h]; e -= term * b[i]; }
      err += e * e;
      float v = y[h] - mean;
      tot += v * v;
    }
    sure[0] = tot > 0.000001f ? 1 - err / tot : 1;
    return true;
  }
}
final class VelocityTracker$Native {
  private static Speed of(int p) { return (Speed) Handles.at(p); }
  static int nativeInitialize(String how) { return Handles.of(new Speed()); }
  static void nativeDispose(int p) { Handles.end(p); }
  static void nativeClear(int p) { of(p).clear(); }
  static void nativeAddMovement(int p, MotionEvent e) {
    Speed s = of(p);
    Move m = Move.of(e.mNativePtr);
    int a = m.action & 255;
    if (a == 0 || a == 9) s.clear();
    else if (a == 5) { int id = m.ids[m.action >> 8 & 255]; for (int k = 0; k < 20; k++) if (s.x[k] != null) s.x[k][id] = Float.NaN; }
    else if (a != 2 && a != 7) return;                       // where it was let go says nothing about its speed
    for (int t = 0; t < m.times; t++) {
      float[] x = new float[m.n], y = new float[m.n];
      for (int i = 0; i < m.n; i++) { x[i] = m.value(0, i, t); y[i] = m.value(1, i, t); }
      s.add(m.at[t], x, y, m.ids);
    }
  }
  static void nativeComputeCurrentVelocity(int p, int units, float most) {
    Speed s = of(p);
    s.known = 0;
    if (s.count == 0) return;
    VelocityTracker$Estimator e = new VelocityTracker$Estimator();
    for (int id = 0; id < 32; id++) {
      if (Float.isNaN(s.x[s.last][id]) || !s.fit(id, e) || e.degree < 1) continue;
      s.vx[id] = Math.max(-most, Math.min(most, e.xCoeff[1] * units / 1000));
      s.vy[id] = Math.max(-most, Math.min(most, e.yCoeff[1] * units / 1000));
      s.known |= 1 << id;
    }
  }
  private static int id(Speed s, int id) { return id == -1 ? (s.known == 0 ? 0 : Integer.numberOfTrailingZeros(s.known)) : id & 31; }
  static float nativeGetXVelocity(int p, int id) { Speed s = of(p); id = id(s, id); return (s.known >> id & 1) != 0 ? s.vx[id] : 0; }
  static float nativeGetYVelocity(int p, int id) { Speed s = of(p); id = id(s, id); return (s.known >> id & 1) != 0 ? s.vy[id] : 0; }
  static boolean nativeGetEstimator(int p, int id, VelocityTracker$Estimator e) { Speed s = of(p); return s.count > 0 && s.fit(id == -1 ? 0 : id, e); }
}

// The letters of the keys. The meta state: 1 shift, 2 alt, 0x100000 caps lock.
final class KeyCharacterMap$Native {
  private static final String PLAIN = "0123456789", SHIFTED = ")!@#$%^&*(", ALT = ")!@#$%^&*(";
  private static char of(int k, int meta) {
    boolean up = (meta & 0xc1) != 0;
    if ((meta & 0x7000) != 0) return 0;                      // with Ctrl
    if (k >= 29 && k <= 54) return (char) ((up != ((meta & 0x100000) != 0) ? 'A' : 'a') + k - 29);
    if (k >= 7 && k <= 16) return (up ? SHIFTED : PLAIN).charAt(k - 7);
    switch (k) {
      case 17: return '*';
      case 18: return '#';
      case 55: return up ? '<' : ',';
      case 56: return up ? '>' : '.';
      case 61: return '\t';
      case 62: return ' ';
      case 66: case 160: return '\n';
      case 68: return up ? '~' : '`';
      case 69: return up ? '_' : '-';
      case 70: return up ? '+' : '=';
      case 71: return up ? '{' : '[';
      case 72: return up ? '}' : ']';
      case 73: return up ? '|' : '\\';
      case 74: return up ? ':' : ';';
      case 75: return up ? '"' : '\'';
      case 76: return up ? '?' : '/';
      case 77: return '@';
      case 81: return '+';
      default: return 0;
    }
  }
  static char nativeGetCharacter(int p, int k, int meta) { return of(k, meta); }
  static boolean nativeGetFallbackAction(int p, int k, int meta, KeyCharacterMap$FallbackAction to) { return false; }
  static char nativeGetNumber(int p, int k) { char c = of(k, 0); return k >= 7 && k <= 18 ? c : k == 62 ? '0' : k >= 29 && k <= 54 ? "22233344455566677778889999".charAt(k - 29) : c < 32 ? 0 : c; }
  static char nativeGetMatch(int p, int k, char[] c, int meta) { for (int i = 0; i < c.length; i++) if (c[i] == of(k, 0) || c[i] == of(k, 1)) return c[i]; return 0; }
  static char nativeGetDisplayLabel(int p, int k) { return Character.toUpperCase(of(k, 0)); }
  static int nativeGetKeyboardType(int p) { return 4; }
  static KeyEvent[] nativeGetEvents(int p, char[] c) {
    KeyEvent[] r = new KeyEvent[c.length * 2];
    long t = SystemClock.uptimeMillis();
    for (int i = 0; i < c.length; i++) {
      int k = 0, meta = 0;
      for (int m = 0; m < 2 && k == 0; m++) for (int j = 7; j < 160; j++) if (c[i] != 0 && of(j, m) == c[i]) { k = j; meta = m; break; }
      if (k == 0) return null;
      r[i * 2] = new KeyEvent(t, t, 0, k, 0, meta, -1, 0);
      r[i * 2 + 1] = new KeyEvent(t, t, 1, k, 0, meta, -1, 0);
    }
    return r;
  }
  static void nativeDispose(int p) {}
  static void nativeWriteToParcel(int p, Parcel q) {}
  static int nativeReadFromParcel(Parcel q) { return 1; }
}
public final class Keyboard {
  public static final int ID = 1;
  public static InputDevice device(int id) { return new InputDevice(id, 1, 0, id < 0 ? "Virtual" : "UGM keyboard and screen", 0, 0, id < 0 ? "-1" : "ugm", false, 0x1101 | 0x201, 2, new KeyCharacterMap(id), false, false); }
  public static InputDevice screen() {
    InputDevice d = new InputDevice(2, 1, 0, "UGM touch screen", 0, 0, "ugm-touch", false, 0x1002, 0, new KeyCharacterMap(1), false, false);
    d.addMotionRange(0, 0x1002, 0, Screen.wide - 1, 0, 0, 0);
    d.addMotionRange(1, 0x1002, 0, Screen.high - 1, 0, 0, 0);
    d.addMotionRange(2, 0x1002, 0, 1, 0, 0, 0);
    return d;
  }
}

// Events go to a window through its channel: they wait there until the thread of the window takes them.
public final class Channel {
  InputEventReceiver to; Handler thread;
  private final ArrayList waiting = new ArrayList(); private MotionEvent batch; private boolean asked;
  static Channel of(InputChannel c) { return (Channel) Handles.at(c.mPtr); }
  public static Channel open(InputChannel c) { Channel n = new Channel(); c.mPtr = Handles.of(n); return n; }
  public synchronized void send(InputEvent e) {
    waiting.add(e);
    if (thread != null) wake();
  }
  void wake() { if (asked) return; asked = true; Message m = Message.obtain(thread, new Taking(this)); m.setAsynchronous(true); thread.sendMessageAtFrontOfQueue(m); }
  void take() { // moves wait for the next picture, and are told as one
    for (;;) {
      InputEvent e;
      synchronized (this) {
        asked = false;
        if (waiting.size() == 0 || to == null) return;
        e = (InputEvent) waiting.remove(0);
        if (e instanceof MotionEvent && ((MotionEvent) e).getAction() == 2) {
          if (batch == null) { batch = (MotionEvent) e; } else { batch.addBatch((MotionEvent) e); continue; }
          e = null;
        }
      }
      if (e == null) { to.dispatchBatchedInputEventPending(); continue; }
      consume();
      if (to != null) to.dispatchInputEvent(++number, e);
    }
  }
  private static int number;
  void consume() { MotionEvent e = batch; batch = null; if (e != null && to != null) to.dispatchInputEvent(++number, e); }
}
final class Taking implements Runnable { private final Channel c; Taking(Channel c) { this.c = c; } public void run() { c.take(); } }
final class InputChannel$Native {
  static InputChannel[] nativeOpenInputChannelPair(String name) { InputChannel a = new InputChannel(), b = new InputChannel(); Channel.open(a); b.mPtr = a.mPtr; return new InputChannel[] { a, b }; }
  static void nativeDispose(InputChannel c, boolean finalized) { c.mPtr = 0; }
  static void nativeTransferTo(InputChannel c, InputChannel o) { o.mPtr = c.mPtr; c.mPtr = 0; }
  static void nativeDup(InputChannel c, InputChannel o) { o.mPtr = c.mPtr; }
  static String nativeGetName(InputChannel c) { return "channel"; }
}
final class InputEventReceiver$Native {
  static int nativeInit(WeakReference r, InputChannel c, MessageQueue q) {
    Channel n = Channel.of(c);
    synchronized (n) { n.to = (InputEventReceiver) r.get(); n.thread = new Handler(Looper.myLooper()); n.wake(); }
    return Handles.of(n);
  }
  static void nativeDispose(int p) { Channel n = (Channel) Handles.at(p); synchronized (n) { n.to = null; } Handles.end(p); }
  static void nativeFinishInputEvent(int p, int seq, boolean handled) {}
  static void nativeConsumeBatchedInputEvents(int p, long time) { Channel n = (Channel) Handles.at(p); if (n != null) n.consume(); }
}

// The beat of the screen: 60 pictures a second.
final class Beat implements Runnable {
  static final long EACH = 16666667L;
  private final DisplayEventReceiver to; private final Handler thread; private boolean asked; private long at; boolean ended;
  Beat(DisplayEventReceiver to) { this.to = to; thread = new Handler(Looper.myLooper()); }
  void ask() {
    if (asked) return;
    asked = true;
    long now = System.nanoTime();
    at = Math.max((now / EACH + 1) * EACH, at + EACH);
    Message m = Message.obtain(thread, this);
    m.setAsynchronous(true);
    thread.sendMessageAtTime(m, (at + 999999L) / 1000000L);
  }
  public void run() { asked = false; if (!ended) to.dispatchVsync(at, 0, (int) (at / EACH)); }
}
final class DisplayEventReceiver$Native {
  static int nativeInit(DisplayEventReceiver r, MessageQueue q) { return Handles.of(new Beat(r)); }
  static void nativeDispose(int p) { ((Beat) Handles.at(p)).ended = true; Handles.end(p); }
  static void nativeScheduleVsync(int p) { ((Beat) Handles.at(p)).ask(); }
}
