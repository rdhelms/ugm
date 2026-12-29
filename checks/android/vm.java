package dalvik.system;
final class VMRuntime$Native {
  static float getTargetHeapUtilization(VMRuntime r) { return 0.75f; }
  static void clearGrowthLimit(VMRuntime r) {}
}
final class VMDebug$Native { // no one looks into the phone while it runs
  static long lastDebuggerActivity() { return -1L; }
  static boolean isDebuggingEnabled() { return false; }
  static boolean isDebuggerConnected() { return false; }
  static String[] getVmFeatureList() { return new String[0]; }
  static int getMethodTracingMode() { return 0; }
  static long threadCpuTimeNanos() { return ugm.Machine.nanos(); }
  static void startAllocCounting() {}
  static void stopAllocCounting() {}
  static int getAllocCount(int what) { return 0; }
  static void resetAllocCount(int what) {}
  static int getLoadedClassCount() { return 0; }
}
