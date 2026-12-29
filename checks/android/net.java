// Nothing goes through the network.
package android.net;
final class TrafficStats$Native {
  static long nativeGetTotalStat(int what) { return 0L; }
  static long nativeGetIfaceStat(String name, int what) { return 0L; }
  static long nativeGetUidStat(int who, int what) { return 0L; }
}
