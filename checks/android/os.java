// What android.os asks of the system: threads that wait for messages, parcels, and facts about the phone.
package android.os;

import java.io.FileDescriptor;
import java.util.*;
import ugm.*;

final class Waiting { boolean woken; }
final class MessageQueue$Native {
  static int nativeInit() { return Handles.of(new Waiting()); }
  static void nativeDestroy(int at) { Handles.end(at); }
  static void nativePollOnce(int at, int ms) {
    Waiting w = (Waiting) Handles.at(at);
    synchronized (w) {
      if (!w.woken && ms != 0) try { if (ms < 0) w.wait(); else w.wait(ms); } catch (InterruptedException e) {}
      w.woken = false;
    }
  }
  static void nativeWake(int at) { Waiting w = (Waiting) Handles.at(at); synchronized (w) { w.woken = true; w.notifyAll(); } }
  static boolean nativeIsIdling(int at) { return false; }
}

// Everything runs in one process, so an object of another one is that object itself.
final class Binder$Native {
  static int getCallingPid() { return 1000; }
  static int getCallingUid() { return 10000; }
  static long clearCallingIdentity() { return 0L; }
  static void restoreCallingIdentity(long v) {}
  static void setThreadStrictModePolicy(int v) {}
  static int getThreadStrictModePolicy() { return 0; }
  static void flushPendingCommands() {}
  static void joinThreadPool() {}
  static void init(Binder b) {}
  static void destroy(Binder b) {}
}
final class Quiet extends Binder implements java.lang.reflect.InvocationHandler { // a service that is not described: it answers 0, false, an empty list or null
  private IInterface all;
  public IInterface queryLocalInterface(String name) {
    if (all == null) try { all = (IInterface) java.lang.reflect.Proxy.newProxyInstance(null, new Class[] { Class.forName(name) }, this); } catch (ClassNotFoundException e) { return null; }
    return all;
  }
  public Object invoke(Object p, java.lang.reflect.Method m, Object[] given) {
    String n = m.getName();
    if (n.equals("asBinder")) return this;
    if (n.equals("hashCode")) return Integer.valueOf(System.identityHashCode(p));
    if (n.equals("equals")) return Boolean.valueOf(p == given[0]);
    Machine.unanswered(m.getDeclaringClass().getSimpleName() + "." + n);
    Class c = m.getReturnType();
    return c == Boolean.TYPE ? Boolean.FALSE : c == Integer.TYPE ? Integer.valueOf(0) : c == Long.TYPE ? Long.valueOf(0L) : c == Float.TYPE ? Float.valueOf(0f) : c.isArray() ? java.lang.reflect.Array.newInstance(c.getComponentType(), 0) : c == List.class ? new ArrayList() : null;
  }
}
public final class ServiceManager {
  private static final HashMap ALL = new HashMap();
  private static final List ABSENT = Arrays.asList(new String[] { "nfc", "bluetooth_manager", "consumer_ir", "usb", "serial", "statusbar" }); // what this phone has not
  public static IBinder getService(String name) {
    synchronized (ALL) {
      IBinder b = (IBinder) ALL.get(name);
      if (b == null && !ABSENT.contains(name)) ALL.put(name, b = new Quiet());
      return b;
    }
  }
  public static IBinder checkService(String name) { return getService(name); }
  public static void addService(String name, IBinder b) { synchronized (ALL) { ALL.put(name, b); } }
  public static void addService(String name, IBinder b, boolean isolated) { addService(name, b); }
  public static String[] listServices() { synchronized (ALL) { return (String[]) ALL.keySet().toArray(new String[ALL.size()]); } }
  public static void initServiceCache(Map m) {}
}

final class Packed { // of a Parcel
  byte[] b = new byte[64];
  int n, at;
  HashMap objects;       // by the place where they were written
  void room(int more) { if (at + more > b.length) b = Arrays.copyOf(b, Math.max(at + more, b.length * 2)); if (at + more > n) n = at + more; }
  void four(int v) { room(4); b[at] = (byte) v; b[at + 1] = (byte) (v >> 8); b[at + 2] = (byte) (v >> 16); b[at + 3] = (byte) (v >> 24); at += 4; }
  int four() { if (at + 4 > n) return 0; int v = b[at] & 255 | (b[at + 1] & 255) << 8 | (b[at + 2] & 255) << 16 | b[at + 3] << 24; at += 4; return v; }
  void object(Object o) { if (objects == null) objects = new HashMap(); objects.put(Integer.valueOf(at), o); four(o == null ? 0 : 1); }
  Object object() { Object o = objects == null ? null : objects.get(Integer.valueOf(at)); four(); return o; }
}
final class Parcel$Native {
  private static Packed of(int p) { return (Packed) Handles.at(p); }
  static int nativeCreate() { return Handles.of(new Packed()); }
  static void nativeFreeBuffer(int p) { Handles.set(p, new Packed()); }
  static void nativeDestroy(int p) { Handles.end(p); }
  static int nativeDataSize(int p) { return of(p).n; }
  static int nativeDataAvail(int p) { return of(p).n - of(p).at; }
  static int nativeDataPosition(int p) { return of(p).at; }
  static int nativeDataCapacity(int p) { return of(p).b.length; }
  static void nativeSetDataSize(int p, int n) { Packed o = of(p); if (n > o.b.length) o.b = Arrays.copyOf(o.b, n); o.n = n; if (o.at > n) o.at = n; }
  static void nativeSetDataPosition(int p, int at) { of(p).at = at; }
  static void nativeSetDataCapacity(int p, int n) { Packed o = of(p); if (n > o.b.length) o.b = Arrays.copyOf(o.b, n); }
  static boolean nativePushAllowFds(int p, boolean v) { return true; }
  static void nativeRestoreAllowFds(int p, boolean v) {}
  static void nativeWriteByteArray(int p, byte[] b, int from, int n) {
    Packed o = of(p);
    if (b == null) { o.four(-1); return; }
    o.four(n);
    int size = n + 3 & -4;
    o.room(size);
    System.arraycopy(b, from, o.b, o.at, n);
    o.at += size;
  }
  static byte[] nativeCreateByteArray(int p) {
    Packed o = of(p);
    int n = o.four();
    if (n < 0 || n > o.n - o.at) return null;
    byte[] b = new byte[n];
    System.arraycopy(o.b, o.at, b, 0, n);
    o.at += n + 3 & -4;
    return b;
  }
  static void nativeWriteInt(int p, int v) { of(p).four(v); }
  static void nativeWriteLong(int p, long v) { of(p).four((int) v); of(p).four((int) (v >> 32)); }
  static void nativeWriteFloat(int p, float v) { of(p).four(Float.floatToRawIntBits(v)); }
  static void nativeWriteDouble(int p, double v) { nativeWriteLong(p, Double.doubleToRawLongBits(v)); }
  static int nativeReadInt(int p) { return of(p).four(); }
  static long nativeReadLong(int p) { int low = of(p).four(); return low & 0xffffffffL | (long) of(p).four() << 32; }
  static float nativeReadFloat(int p) { return Float.intBitsToFloat(of(p).four()); }
  static double nativeReadDouble(int p) { return Double.longBitsToDouble(nativeReadLong(p)); }
  static void nativeWriteString(int p, String s) {
    Packed o = of(p);
    if (s == null) { o.four(-1); return; }
    int n = s.length();
    o.four(n);
    o.room(n * 2 + 5 & -4);
    for (int i = 0; i < n; i++) { char c = s.charAt(i); o.b[o.at + i * 2] = (byte) c; o.b[o.at + i * 2 + 1] = (byte) (c >> 8); }
    o.at += n * 2 + 5 & -4;
  }
  static String nativeReadString(int p) {
    Packed o = of(p);
    int n = o.four();
    if (n < 0 || n * 2 > o.n - o.at) return null;
    char[] c = new char[n];
    for (int i = 0; i < n; i++) c[i] = (char) (o.b[o.at + i * 2] & 255 | o.b[o.at + i * 2 + 1] << 8);
    o.at += n * 2 + 5 & -4;
    return new String(c);
  }
  static void nativeWriteStrongBinder(int p, IBinder b) { of(p).object(b); }
  static IBinder nativeReadStrongBinder(int p) { return (IBinder) of(p).object(); }
  static void nativeWriteFileDescriptor(int p, FileDescriptor f) { of(p).object(f); }
  static FileDescriptor nativeReadFileDescriptor(int p) { return (FileDescriptor) of(p).object(); }
  static byte[] nativeMarshall(int p) { return Arrays.copyOf(of(p).b, of(p).n); }
  static void nativeUnmarshall(int p, byte[] b, int from, int n) { Packed o = of(p); o.b = new byte[n]; System.arraycopy(b, from, o.b, 0, n); o.n = n; o.at = n; }
  static void nativeAppendFrom(int p, int from, int at, int n) {
    Packed o = of(p);
    Packed f = of(from);
    o.room(n);
    System.arraycopy(f.b, at, o.b, o.at, n);
    if (f.objects != null) for (Iterator i = f.objects.entrySet().iterator(); i.hasNext(); ) {
      Map$Entry e = (Map$Entry) i.next();
      int k = ((Integer) e.getKey()).intValue();
      if (k >= at && k < at + n) { if (o.objects == null) o.objects = new HashMap(); o.objects.put(Integer.valueOf(k - at + o.at), e.getValue()); }
    }
    o.at += n;
  }
  static boolean nativeHasFileDescriptors(int p) { return false; }
  static void nativeWriteInterfaceToken(int p, String s) { of(p).four(0); nativeWriteString(p, s); }
  static void nativeEnforceInterface(int p, String s) { of(p).four(); nativeReadString(p); }
  static FileDescriptor openFileDescriptor(String path, int mode) throws java.io.FileNotFoundException {
    int kind = mode >>> 28 & 3;  // 1 it is read, 2 written, 3 both
    int n = Files.open(path, (kind == 1 ? 0 : kind == 2 ? 1 : 2) | ((mode & 0x08000000) != 0 ? Files.CREATE : 0) | ((mode & 0x04000000) != 0 ? Files.EMPTY : 0) | ((mode & 0x02000000) != 0 ? Files.APPEND : 0));
    if (n < 0) throw new java.io.FileNotFoundException(path);
    return given(n);
  }
  private static FileDescriptor given(int n) { FileDescriptor f = new FileDescriptor(); f.setInt$(n); return f; }
  static FileDescriptor dupFileDescriptor(FileDescriptor f) { return given(Files.add(Files.open(f.getInt$()))); }
  static void closeFileDescriptor(FileDescriptor f) { Files.close(f.getInt$()); f.setInt$(-1); }
  static void clearFileDescriptor(FileDescriptor f) { f.setInt$(-1); }
}

final class Process$Native {
  private static int priority;
  static long getElapsedCpuTime() { return SystemClock.uptimeMillis(); }
  static int getUidForName(String s) { return -1; }
  static int getGidForName(String s) { return -1; }
  static void setThreadPriority(int who, int p) {}
  static void setThreadPriority(int p) { priority = p; }
  static int getThreadPriority(int who) { return 0; }
  static void setCanSelfBackground(boolean v) {}
  static void setThreadGroup(int who, int g) {}
  static void setProcessGroup(int who, int g) {}
  static int getProcessGroup(int who) { return 0; }
  static void setArgV0(String s) {}
  static void sendSignal(int who, int s) { if (s == 9) Phone.leave(0, null); }
  static void sendSignalQuiet(int who, int s) { sendSignal(who, s); }
  static long getFreeMemory() { return 128L << 20; }
  static long getTotalMemory() { return 512L << 20; }
  static void readProcLines(String path, String[] f, long[] out) {}
  static boolean readProcFile(String path, int[] f, String[] a, long[] b, float[] c) { return false; }
  static long getPss(int who) { return 20480L; }
}
final class SystemClock$Native {
  static long elapsedRealtimeNanos() { return System.nanoTime(); }
  static long uptimeMillis() { return elapsedRealtimeNanos() / 1000000L; }
  static long elapsedRealtime() { return elapsedRealtimeNanos() / 1000000L; }
  static long currentThreadTimeMillis() { return uptimeMillis(); }
  static long currentThreadTimeMicro() { return elapsedRealtimeNanos() / 1000L; }
  static long currentTimeMicro() { return System.currentTimeMillis() * 1000L; }
  static boolean setCurrentTimeMillis(long v) { return false; }
}
final class SystemProperties$Native {
  private static final String[] ALL = {
    "ro.build.id", "KRT16M", "ro.build.display.id", "KRT16M", "ro.product.name", "ugm", "ro.product.device", "ugm", "ro.product.board", "ugm", "ro.product.cpu.abi", "armeabi-v7a", "ro.product.cpu.abi2", "armeabi",
    "ro.product.manufacturer", "UGM", "ro.product.brand", "generic", "ro.product.model", "UGM phone", "ro.hardware", "ugm", "ro.build.version.sdk", "19", "ro.build.version.release", "4.4", "ro.build.version.incremental", "1",
    "ro.build.version.codename", "REL", "ro.build.type", "user", "ro.build.tags", "release-keys", "ro.build.fingerprint", "generic/ugm/ugm:4.4/KRT16M/1:user/release-keys", "ro.build.date.utc", "1383264000",
    "ro.sf.lcd_density", "240", "ro.debuggable", "0", "persist.sys.timezone", "GMT", "dalvik.vm.heapgrowthlimit", "64m", "dalvik.vm.heapsize", "128m",
  };
  private static HashMap set;
  private static synchronized String get(String name) {
    if (set == null) { set = new HashMap(); for (int i = 0; i < ALL.length; i += 2) set.put(ALL[i], ALL[i + 1]); }
    return (String) set.get(name);
  }
  static String native_get(String name) { return native_get(name, ""); }
  static String native_get(String name, String other) { String s = get(name); return s == null ? other : s; }
  static int native_get_int(String name, int other) { return (int) native_get_long(name, other); }
  static long native_get_long(String name, long other) { String s = get(name); try { return s == null ? other : Long.parseLong(s); } catch (NumberFormatException e) { return other; } }
  static boolean native_get_boolean(String name, boolean other) { String s = get(name); return s == null ? other : s.equals("1") || s.equals("true"); }
  static void native_set(String name, String v) { get(name); set.put(name, v); }
  static void native_add_change_callback() {}
}
final class FileUtils$Native {
  static int getFatVolumeId(String s) { return -1; }
  static int setPermissions(String path, int mode, int u, int g) { return 0; }
  static int setPermissions(FileDescriptor f, int mode, int u, int g) { return 0; }
}
final class SELinux$Native {
  static boolean isSELinuxEnabled() { return false; }
  static boolean isSELinuxEnforced() { return false; }
  static boolean native_restorecon(String s) { return true; }
}
final class Trace$Native {
  static long nativeGetEnabledTags() { return 0L; }
  static void nativeSetAppTracingAllowed(boolean v) {}
  static void nativeSetTracingEnabled(boolean v) {}
}
final class Debug$Native {
  static long getNativeHeapSize() { return 8L << 20; }
  static long getNativeHeapAllocatedSize() { return 4L << 20; }
  static long getNativeHeapFreeSize() { return 4L << 20; }
  static void getMemoryInfo(Debug$MemoryInfo m) {}
  static void getMemoryInfo(int who, Debug$MemoryInfo m) {}
  static long getPss() { return 20480L; }
}
