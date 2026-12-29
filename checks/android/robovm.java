// What the published java.lang asks of its own machine.
package org.robovm.rt;

public final class VM {
  public static String bootClassPath() { return "/system/framework/core.jar"; }
  public static String classPath() { return "."; }
  public static String resourcesPath() { return "/system"; }
  public static String[] staticLibs() { return new String[0]; }
  public static String vmVersion() { return "1.6.0"; }
  public static final Class[] getStackClasses(int from, int n) {
    int[] all = ugm.Machine.trace();
    Class[] c = new Class[Math.max(0, Math.min(n, all.length - from - 2))];
    for (int i = 0; i < c.length; i++) c[i] = ugm.Machine.classOf(all[from + i + 2], true);
    return c;
  }
  @At(111) public static final native long getArrayValuesAddress(Object o);
}
