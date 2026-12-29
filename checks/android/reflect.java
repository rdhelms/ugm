// What java.lang.reflect asks of the machine (machines/java/reflect.ugm): a member's number is its identity.
package java.lang.reflect;

import java.lang.annotation.Annotation;
import java.io.*;
import java.util.*;
import ugm.Dex;
import ugm.Told;
import ugm.Machine;

final class AccessibleObject$Native { static int getAccessFlags(Class c) { return Machine.fact(c, Machine.FLAGS) | Modifier.PUBLIC; } }  // Dalvik asks only whether the member is public
final class Array$Native {
  static Object createObjectArray(Class c, int n) { return Machine.array(c, n); }
  static Object createMultiArray(Class c, int[] sizes) { return make(c, sizes, 0); }
  private static Object make(Class c, int[] sizes, int at) {
    Class e = c;
    for (int i = at + 1; i < sizes.length; i++) e = Array.newInstance(e, 0).getClass();
    Object a = Array.newInstance(e, sizes[at]);
    if (at + 1 < sizes.length) for (int i = 0; i < sizes[at]; i++) ((Object[]) a)[i] = make(c, sizes, at + 1);
    return a;
  }
}
final class Field$Native {
  static String getSignatureAttribute(long f) { return Told.fieldSignature((int) f); }
  static Annotation[] getDeclaredAnnotations(long f) { return Dex.notes(getDeclaringClass(f), Dex.ofField((int) f)); }
  static Class getDeclaringClass(long f) { return Machine.classOf((int) f, false); }
  static int getModifiers(long f) { return Machine.memberFact((int) f, Machine.FIELD_FLAGS); }
  static String getName(long f) { return Machine.text((int) f, Machine.FIELD_NAME); }
  static Class getType(long f) { return Machine.type(Machine.text((int) f, Machine.FIELD_TYPE), 0); }
  static boolean getZ(Object o, long f) { return Machine.getBits(o, (int) f) != 0; }
  static byte getB(Object o, long f) { return (byte) Machine.getBits(o, (int) f); }
  static char getC(Object o, long f) { return (char) Machine.getBits(o, (int) f); }
  static short getS(Object o, long f) { return (short) Machine.getBits(o, (int) f); }
  static int getI(Object o, long f) { return (int) Machine.getBits(o, (int) f); }
  static long getJ(Object o, long f) { return Machine.getBits(o, (int) f); }
  static float getF(Object o, long f) { return Float.intBitsToFloat((int) Machine.getBits(o, (int) f)); }
  static double getD(Object o, long f) { return Double.longBitsToDouble(Machine.getBits(o, (int) f)); }
  static Object getL(Object o, long f) { return Machine.get(o, (int) f); }
  static void setZ(Object o, long f, boolean v) { Machine.putBits(o, (int) f, v ? 1L : 0L); }
  static void setB(Object o, long f, byte v) { Machine.putBits(o, (int) f, v & 0xffffffffL); }
  static void setC(Object o, long f, char v) { Machine.putBits(o, (int) f, v); }
  static void setS(Object o, long f, short v) { Machine.putBits(o, (int) f, v & 0xffffffffL); }
  static void setI(Object o, long f, int v) { Machine.putBits(o, (int) f, v & 0xffffffffL); }
  static void setJ(Object o, long f, long v) { Machine.putBits(o, (int) f, v); }
  static void setF(Object o, long f, float v) { Machine.putBits(o, (int) f, Float.floatToRawIntBits(v) & 0xffffffffL); }
  static void setD(Object o, long f, double v) { Machine.putBits(o, (int) f, Double.doubleToRawLongBits(v)); }
  static void setL(Object o, long f, Object v) { Machine.put(o, (int) f, v); }
}
final class Method$Native {
  static String getSignatureAttribute(long m) { return Told.methodSignature((int) m); }
  static Annotation[] getDeclaredAnnotations(long m) { return Dex.notes(getDeclaringClass(m), Dex.ofMethod((int) m)); }
  static Annotation[][] getParameterAnnotations(long m) { return Dex.parameterNotes((int) m, getParameterTypes(m).length); }
  static Object getDefaultValue(long m) { return Dex.usual((int) m); }
  static Class getDeclaringClass(long m) { return Machine.classOf((int) m, true); }
  static Class[] getExceptionTypes(long m) { return Told.thrown((int) m); }
  static int getModifiers(long m) { return Machine.memberFact((int) m, Machine.METHOD_FLAGS); }
  static String getName(long m) { return Machine.text((int) m, Machine.METHOD_NAME); }
  static Class[] getParameterTypes(long m) { return Machine.parameters(Machine.text((int) m, Machine.METHOD_TYPE)); }
  static Class getReturnType(long m) { String s = Machine.text((int) m, Machine.METHOD_TYPE); return Machine.type(s, s.indexOf(')') + 1); }
  static Object internalInvoke(long m, Class[] types, Object o, Object[] args) throws InvocationTargetException { return Machine.invoke((int) m, types, o, args); }
}
final class Constructor$Native {
  static Object internalNewInstance(long m, Class[] types, Object[] args) throws InvocationTargetException {
    Object o = Machine.make(Machine.classOf((int) m, true));
    Machine.invoke((int) m, types, o, args);
    return o;
  }
}
final class Proxy$Native {
  static Class generateProxy(String name, Class[] faces, ClassLoader l) { return Proxies.made(name, faces); }
}
// The class of a proxy, written as a class file: each of its methods says to the handler which one it is.
final class Proxies {
  private static final HashMap METHODS = new HashMap();
  static Object call(Object p, int i, Object[] args) throws Throwable { return ((Proxy) p).h.invoke((Proxy) p, ((Method[]) METHODS.get(p.getClass()))[i], args); }
  private static int constants;
  private static DataOutputStream pool;
  private static HashMap known;
  private static int text(String s) throws IOException { Integer k = (Integer) known.get(s); if (k != null) return k.intValue(); pool.writeByte(1); pool.writeUTF(s); known.put(s, Integer.valueOf(constants)); return constants++; }
  private static int one(int tag, String s) throws IOException { String key = tag + " " + s; Integer k = (Integer) known.get(key); if (k != null) return k.intValue(); int a = text(s); pool.writeByte(tag); pool.writeShort(a); known.put(key, Integer.valueOf(constants)); return constants++; }
  private static int member(String c, String name, String type) throws IOException {
    String key = c + "." + name + type;
    Integer k = (Integer) known.get(key);
    if (k != null) return k.intValue();
    int a = one(7, c), n = text(name), t = text(type);
    pool.writeByte(12); pool.writeShort(n); pool.writeShort(t);
    int both = constants++;
    pool.writeByte(10); pool.writeShort(a); pool.writeShort(both);
    known.put(key, Integer.valueOf(constants));
    return constants++;
  }
  private static String type(Class c) { return c == Void.TYPE ? "V" : c == Boolean.TYPE ? "Z" : c == Byte.TYPE ? "B" : c == Character.TYPE ? "C" : c == Short.TYPE ? "S" : c == Integer.TYPE ? "I" : c == Long.TYPE ? "J" : c == Float.TYPE ? "F" : c == Double.TYPE ? "D" : c.isArray() ? c.getName().replace('.', '/') : "L" + c.getName().replace('.', '/') + ";"; }
  private static String box(char k) { return k == 'Z' ? "java/lang/Boolean" : k == 'B' ? "java/lang/Byte" : k == 'C' ? "java/lang/Character" : k == 'S' ? "java/lang/Short" : k == 'I' ? "java/lang/Integer" : k == 'J' ? "java/lang/Long" : k == 'F' ? "java/lang/Float" : "java/lang/Double"; }
  static synchronized Class made(String name, Class[] faces) {
    try {
      ArrayList all = new ArrayList();
      HashSet had = new HashSet();
      add(all, had, Object.class.getMethod("hashCode", new Class[0]));
      add(all, had, Object.class.getMethod("equals", new Class[] { Object.class }));
      add(all, had, Object.class.getMethod("toString", new Class[0]));
      for (int i = 0; i < faces.length; i++) { Method[] m = faces[i].getMethods(); for (int j = 0; j < m.length; j++) if (Modifier.isAbstract(m[j].getModifiers())) add(all, had, m[j]); }
      ByteArrayOutputStream b = new ByteArrayOutputStream(), rest = new ByteArrayOutputStream(), file = new ByteArrayOutputStream();
      pool = new DataOutputStream(b); known = new HashMap(); constants = 1;
      DataOutputStream o = new DataOutputStream(rest);
      String self = name.replace('.', '/');
      o.writeShort(0x11); o.writeShort(one(7, self)); o.writeShort(one(7, "java/lang/reflect/Proxy"));
      o.writeShort(faces.length);
      for (int i = 0; i < faces.length; i++) o.writeShort(one(7, faces[i].getName().replace('.', '/')));
      o.writeShort(0);
      o.writeShort(all.size() + 1);
      ByteArrayOutputStream code = new ByteArrayOutputStream();
      DataOutputStream c = new DataOutputStream(code);
      c.writeByte(42); c.writeByte(43); c.writeByte(183); c.writeShort(member("java/lang/reflect/Proxy", "<init>", "(Ljava/lang/reflect/InvocationHandler;)V")); c.writeByte(177);
      method(o, "<init>", "(Ljava/lang/reflect/InvocationHandler;)V", code, 2);
      for (int i = 0; i < all.size(); i++) {
        Method m = (Method) all.get(i);
        Class[] p = m.getParameterTypes();
        String t = "(";
        int at = 1;
        code.reset();
        c.writeByte(42); c.writeByte(17); c.writeShort(i);
        if (p.length == 0) c.writeByte(1); else { c.writeByte(17); c.writeShort(p.length); c.writeByte(189); c.writeShort(one(7, "java/lang/Object")); }
        for (int j = 0; j < p.length; j++) {
          String k = type(p[j]);
          t += k;
          c.writeByte(89); c.writeByte(17); c.writeShort(j);
          c.writeByte(k.equals("J") ? 22 : k.equals("F") ? 23 : k.equals("D") ? 24 : p[j].isPrimitive() ? 21 : 25); c.writeByte(at);
          at += k.equals("J") || k.equals("D") ? 2 : 1;
          if (p[j].isPrimitive()) { String w = box(k.charAt(0)); c.writeByte(184); c.writeShort(member(w, "valueOf", "(" + k + ")L" + w + ";")); }
          c.writeByte(83);
        }
        Class r = m.getReturnType();
        String k = type(r);
        c.writeByte(184); c.writeShort(member("java/lang/reflect/Proxies", "call", "(Ljava/lang/Object;I[Ljava/lang/Object;)Ljava/lang/Object;"));
        if (r == Void.TYPE) { c.writeByte(87); c.writeByte(177); }
        else if (r.isPrimitive()) {
          String w = box(k.charAt(0));
          c.writeByte(192); c.writeShort(one(7, w)); c.writeByte(182); c.writeShort(member(w, r.getName() + "Value", "()" + k));
          c.writeByte(k.equals("J") ? 173 : k.equals("F") ? 174 : k.equals("D") ? 175 : 172);
        } else { c.writeByte(192); c.writeShort(one(7, r.isArray() ? k : k.substring(1, k.length() - 1))); c.writeByte(176); }
        method(o, m.getName(), t + ")" + k, code, at);
      }
      o.writeShort(0);
      DataOutputStream f = new DataOutputStream(file);
      f.writeInt(0xCAFEBABE); f.writeInt(49); f.writeShort(constants); f.write(b.toByteArray()); f.write(rest.toByteArray());
      Class made = Machine.define(name, file.toByteArray());
      METHODS.put(made, all.toArray(new Method[0]));
      return made;
    } catch (Exception e) { throw new InternalError(e.toString()); }
  }
  private static void add(ArrayList all, HashSet had, Method m) { String k = m.getName(); Class[] p = m.getParameterTypes(); for (int i = 0; i < p.length; i++) k += " " + type(p[i]); if (had.add(k)) { m.setAccessible(true); all.add(m); } }
  private static void method(DataOutputStream o, String name, String type, ByteArrayOutputStream code, int locals) throws IOException {
    o.writeShort(1); o.writeShort(text(name)); o.writeShort(text(type)); o.writeShort(1);
    o.writeShort(text("Code")); o.writeInt(12 + code.size()); o.writeShort(10); o.writeShort(locals); o.writeInt(code.size()); o.write(code.toByteArray()); o.writeShort(0); o.writeShort(0);
  }
}
