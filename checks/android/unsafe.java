// The words of objects, by their distance from the first one.
package sun.misc;

import ugm.Machine;

final class Unsafe$Native {
  static long objectFieldOffset0(java.lang.reflect.Field f) { return Machine.memberFact((int) f.field, Machine.PLACE); }
  static int arrayBaseOffset0(Class c) { return 2; }
  static int arrayIndexScale0(Class c) { return c == long[].class || c == double[].class ? 2 : 1; }
  @At(114) static native boolean compareAndSwapInt(Unsafe u, Object o, long at, int was, int now);
  @At(115) static native boolean compareAndSwapLong(Unsafe u, Object o, long at, long was, long now);
  @At(114) static native boolean compareAndSwapObject(Unsafe u, Object o, long at, Object was, Object now);
  @At(116) static native int getIntVolatile(Unsafe u, Object o, long at);
  @At(119) static native void putIntVolatile(Unsafe u, Object o, long at, int v);
  @At(118) static native long getLongVolatile(Unsafe u, Object o, long at);
  @At(120) static native void putLongVolatile(Unsafe u, Object o, long at, long v);
  @At(117) static native Object getObjectVolatile(Unsafe u, Object o, long at);
  @At(119) static native void putObjectVolatile(Unsafe u, Object o, long at, Object v);
  @At(116) static native int getInt(Unsafe u, Object o, long at);
  @At(119) static native void putInt(Unsafe u, Object o, long at, int v);
  @At(119) static native void putOrderedInt(Unsafe u, Object o, long at, int v);
  @At(118) static native long getLong(Unsafe u, Object o, long at);
  @At(120) static native void putLong(Unsafe u, Object o, long at, long v);
  @At(120) static native void putOrderedLong(Unsafe u, Object o, long at, long v);
  @At(117) static native Object getObject(Unsafe u, Object o, long at);
  @At(119) static native void putObject(Unsafe u, Object o, long at, Object v);
  @At(119) static native void putOrderedObject(Unsafe u, Object o, long at, Object v);
  static Object allocateInstance(Unsafe u, Class c) { return Machine.make(c); }
}
