// What the phone feels: which way is down, as it is held.
package android.hardware;

import android.os.*;
import java.util.*;
import ugm.*;

public final class Slant { // the phone lies in a hand that holds it a little upright, and the arrows hold it at a slant
  private static float x = 0, y = 0;
  static final ArrayList TO = new ArrayList();
  public static void set(int ways) {
    x = ((ways & 4) != 0 ? 1 : 0) - ((ways & 8) != 0 ? 1 : 0);
    y = ((ways & 2) != 0 ? 1 : 0) - ((ways & 1) != 0 ? 1 : 0);
  }
  // The pull of the earth along the phone's own sides, which do not turn with the picture.
  static void feel(float[] v) {
    float a = x * 4.9f, b = y * 4.9f;
    switch (Screen.turned) {
      case 1: v[0] = b; v[1] = -a; break;
      case 2: v[0] = -a; v[1] = -b; break;
      case 3: v[0] = -b; v[1] = a; break;
      default: v[0] = a; v[1] = b;
    }
    v[2] = (float) Math.sqrt(Math.max(0, 96.17f - a * a - b * b));
  }
}
final class Feeling implements Runnable { // tells one listener again and again
  final SystemSensorManager$BaseEventQueue to; final Handler hand; final float[] v; boolean on; long each = 20;
  Feeling(SystemSensorManager$BaseEventQueue to, float[] v) { this.to = to; this.v = v; hand = new Handler(Looper.myLooper() == null ? Looper.getMainLooper() : Looper.myLooper()); }
  void set(boolean v, int us) { hand.removeCallbacks(this); on = v; each = Math.max(10, us / 1000); if (on) hand.post(this); }
  public void run() { if (!on) return; hand.postDelayed(this, each); Slant.feel(v); to.dispatchSensorEvent(1, v, 3, System.nanoTime()); }
}
final class SystemSensorManager$Native {
  static void nativeClassInit() {}
  static int nativeGetNextSensor(Sensor s, int next) {
    if (next != 0) return 0;
    s.mName = "Accelerometer"; s.mVendor = "UGM"; s.mVersion = 1; s.mHandle = 1; s.mType = 1; s.mMaxRange = 19.6f; s.mResolution = 0.01f; s.mPower = 0.1f; s.mMinDelay = 10000;
    return 1;
  }
}
final class SystemSensorManager$BaseEventQueue$Native {
  private static Feeling of(int p) { return (Feeling) Handles.at(p); }
  static int nativeInitBaseEventQueue(SystemSensorManager$BaseEventQueue o, SystemSensorManager$BaseEventQueue q, MessageQueue m, float[] v) { return Handles.of(new Feeling(q, v)); }
  static int nativeEnableSensor(int p, int sensor, int us, int most, int flags) { of(p).set(true, us); return 0; }
  static int nativeDisableSensor(int p, int sensor) { of(p).set(false, 0); return 0; }
  static void nativeDestroySensorEventQueue(int p) { of(p).set(false, 0); Handles.end(p); }
  static int nativeFlushSensor(int p) { return 0; }
}
