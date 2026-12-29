package android.util;

import ugm.Machine;

final class Log$Native {
  static boolean isLoggable(String tag, int level) { return level >= Log.INFO; }
  static int println_native(int buffer, int level, String tag, String s) { Machine.log("??VDIWEF".charAt(level) + "/" + tag + ": " + s); return s.length(); }
}
final class EventLog$Native {
  static int writeEvent(int tag, int v) { return 4; }
  static int writeEvent(int tag, long v) { return 8; }
  static int writeEvent(int tag, String s) { return 4; }
  static int writeEvent(int tag, Object[] all) { return 4; }
  static void readEvents(int[] tags, java.util.Collection to) {}
}
final class FloatMath$Native {
  static float floor(float v) { return (float) Math.floor(v); }
  static float ceil(float v) { return (float) Math.ceil(v); }
  static float sin(float v) { return (float) Math.sin(v); }
  static float cos(float v) { return (float) Math.cos(v); }
  static float sqrt(float v) { return (float) Math.sqrt(v); }
  static float exp(float v) { return (float) Math.exp(v); }
  static float pow(float a, float b) { return (float) Math.pow(a, b); }
  static float hypot(float a, float b) { return (float) Math.sqrt((double) a * a + (double) b * b); }
}
