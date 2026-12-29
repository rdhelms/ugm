package java.io;

import ugm.*;

final class File$Native {
  static String realpath(String s) { return s; }
  static String readlink(String s) { return s; }
  static boolean setLastModifiedImpl(String s, long t) { Node n = Files.at(s); if (n == null) return false; n.changed = t; return true; }
  static String[] listImpl(String s) { Node n = Files.at(s); return n == null || n.inside == null ? null : (String[]) n.inside.keySet().toArray(new String[n.inside.size()]); }
}
final class ObjectStreamClass$Native {
  static Object newInstance(Class c, long like) { // an object of class c, which the constructor without parameters of another class begins
    Object o = Machine.make(c);
    if (like != 0) Machine.call((int) like, new Object[] { o }, new long[1]);
    return o;
  }
  static long getConstructorId(Class c) {
    int from = Machine.fact(c, Machine.METHOD);
    for (int m = from; m < from + Machine.fact(c, Machine.METHODS); m++) if (Machine.text(m, Machine.METHOD_NAME).equals("<init>") && Machine.text(m, Machine.METHOD_TYPE).equals("()V")) return m;
    return 0L;
  }
  static String getConstructorSignature(java.lang.reflect.Constructor c) { return Machine.text((int) c.method, Machine.METHOD_TYPE); }
  static String getFieldSignature(java.lang.reflect.Field f) { return Machine.text((int) f.field, Machine.FIELD_TYPE); }
  static String getMethodSignature(java.lang.reflect.Method m) { return Machine.text((int) m.method, Machine.METHOD_TYPE); }
  static boolean hasClinit(Class c) {
    int from = Machine.fact(c, Machine.METHOD);
    for (int m = from; m < from + Machine.fact(c, Machine.METHODS); m++) if (Machine.text(m, Machine.METHOD_NAME).equals("<clinit>")) return true;
    return false;
  }
}
