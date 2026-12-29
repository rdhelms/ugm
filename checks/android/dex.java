// What a program's .dex files say beside its code: annotations, and in them the types with their parameters (Signature), what a method throws, and
// which class is inside which (the Dalvik executable format, documented by the Android Open Source Project).
package ugm;

import java.lang.annotation.Annotation;
import java.lang.reflect.*;
import java.util.*;
import libcore.reflect.*;

public final class Dex {
  private int file, at;                       // where the file begins, and where it is read
  private Dex(int file, int at) { this.file = file; this.at = at; }
  private int one() { int v = Machine.dex(at) & 255; at++; return v; }
  private int leb() { int v = 0; for (int i = 0; ; i += 7) { int b = one(); v |= (b & 127) << i; if (b < 128) return v; } }
  private int head(int i) { return file + Machine.dex(file + i); }
  private String text(int i) {
    Dex d = new Dex(file, file + Machine.dex(head(60) + i * 4));
    char[] c = new char[d.leb()];
    for (int k = 0; k < c.length; k++) { int b = d.one(); c[k] = (char) (b < 128 ? b : (b & 32) == 0 ? (b & 31) << 6 | d.one() & 63 : (b & 15) << 12 | (d.one() & 63) << 6 | d.one() & 63); }
    return new String(c);
  }
  private String type(int i) { return text(Machine.dex(head(68) + i * 4)); }
  private static Class named(String s) { Class c = Machine.type(s, 0); return c; }

  // Where the annotations of a class, field, method or method's parameters are; null: there are none.
  private static Dex of(Class c, int list, int member) {
    int file = Machine.fact(c, Machine.DEX);
    if (file == 0) return null;
    int def = Machine.fact(c, Machine.DEX_CLASS), dir = Machine.dex(def + 20);
    if (dir == 0) return null;
    dir += file;
    if (list == 0) { int at = Machine.dex(dir); return at == 0 ? null : new Dex(file, file + at); }
    Dex d = new Dex(file, file + Machine.dex(def + 24));
    int still = d.leb(), fields = d.leb(), direct = d.leb(), virtual = d.leb(), id = 0;
    int first = list == 1 ? still : direct, i = member, skip = list == 1 ? 0 : still + fields;
    for (int k = 0; k < skip; k++) { d.leb(); d.leb(); }
    if (i >= first) { for (int k = 0; k < first; k++) { d.leb(); d.leb(); if (list != 1) d.leb(); } i -= first; }
    for (int k = 0; k <= i; k++) { id += d.leb(); d.leb(); if (list != 1) d.leb(); }
    int from = dir + 16;
    for (int k = 1; k < list; k++) from += 8 * Machine.dex(dir + k * 4);
    for (int k = 0, n = Machine.dex(dir + list * 4); k < n; k++) if (Machine.dex(from + k * 8) == id) return new Dex(file, file + Machine.dex(from + k * 8 + 4));
    return null;
  }
  public static Dex ofClass(Class c) { return of(c, 0, 0); }
  public static Dex ofField(int f) { Class c = Machine.classOf(f, false); return of(c, 1, f - Machine.fact(c, Machine.FIELD)); }
  public static Dex ofMethod(int m) { Class c = Machine.classOf(m, true); return of(c, 2, m - Machine.fact(c, Machine.METHOD)); }

  public static Annotation[] notes(Class about, Dex d) { return notes(about, d, 0); }
  private static Annotation[] notes(Class about, Dex d, int from) {
    if (d == null) return new Annotation[0];
    int set = d.at + from, n = Machine.dex(set);
    ArrayList r = new ArrayList();
    for (int i = 0; i < n; i++) {
      d.at = d.file + Machine.dex(set + 4 + i * 4);
      if (d.one() != 1) continue;             // only those that a running program may see
      Annotation a = d.annotation();
      if (a != null) r.add(a);
    }
    return (Annotation[]) r.toArray(new Annotation[r.size()]);
  }
  public static Annotation[][] parameterNotes(int m, int n) {
    Class c = Machine.classOf(m, true);
    Dex d = of(c, 3, m - Machine.fact(c, Machine.METHOD));
    Annotation[][] r = new Annotation[n][];
    int had = d == null ? 0 : Machine.dex(d.at);
    for (int i = 0; i < n; i++) { int k = i - (n - had), at = k < 0 ? 0 : Machine.dex(d.at + 4 + k * 4); r[i] = at == 0 ? new Annotation[0] : notes(c, new Dex(d.file, d.file + at)); }
    return r;
  }
  private Annotation annotation() {
    String name = type(leb());
    Class c = named(name);
    int n = leb();
    AnnotationMember[] all = new AnnotationMember[n];
    for (int i = 0; i < n; i++) {
      String member = text(leb());
      Method m = null;
      if (c != null) try { m = c.getDeclaredMethod(member, new Class[0]); } catch (NoSuchMethodException e) {}
      Object v = value(m == null ? null : m.getReturnType());
      all[i] = m == null ? new AnnotationMember(member, v) : new AnnotationMember(member, v, m.getReturnType(), m);
    }
    return c == null || !c.isAnnotation() ? null : AnnotationFactory.createAnnotation(c, all);
  }
  private Object value(Class as) {
    int b = one(), n = (b >> 5) + 1, kind = b & 31;
    if (kind == 0x1c) {
      int size = leb();
      Class e = as == null || !as.isArray() ? null : as.getComponentType();
      Object[] v = new Object[size];
      for (int i = 0; i < size; i++) v[i] = value(e);
      if (e == null) return v;
      Object r = Array.newInstance(e, size);
      for (int i = 0; i < size; i++) Array.set(r, i, v[i]);
      return r;
    }
    if (kind == 0x1d) return annotation();
    if (kind == 0x1e) return null;
    if (kind == 0x1f) return Boolean.valueOf(n == 2);
    long v = 0;
    for (int i = 0; i < n; i++) v |= (long) one() << i * 8;
    long signed = v << 64 - n * 8 >> 64 - n * 8;
    switch (kind) {
      case 0: return Byte.valueOf((byte) signed);
      case 2: return Short.valueOf((short) signed);
      case 3: return Character.valueOf((char) v);
      case 4: return Integer.valueOf((int) signed);
      case 6: return Long.valueOf(signed);
      case 0x10: return Float.valueOf(Float.intBitsToFloat((int) (v << 32 - n * 8)));
      case 0x11: return Double.valueOf(Double.longBitsToDouble(v << 64 - n * 8));
      case 0x17: return text((int) v);
      case 0x18: return named(type((int) v));
      case 0x1a: return methodAt((int) v);
      case 0x1b: { // a constant of an enum: a field of its class
        int f = head(84) + (int) v * 8;
        Class c = named(type(Machine.dex(f) & 65535));
        return c == null ? null : Enum.valueOf(c, text(Machine.dex(f + 4)));
      }
      default: return null;
    }
  }
  private Object methodAt(int i) {
    int m = head(92) + i * 8, p = head(76) + (Machine.dex(m) >>> 16) * 12, list = Machine.dex(p + 8);
    Class c = named(type(Machine.dex(m) & 65535));
    Class[] types = new Class[list == 0 ? 0 : Machine.dex(file + list)];
    for (int k = 0; k < types.length; k++) types[k] = named(type(Machine.dex(file + list + 4 + k * 2) & 65535));
    String name = text(Machine.dex(m + 4));
    try { if (name.equals("<init>")) return c.getDeclaredConstructor(types); return c.getDeclaredMethod(name, types); } catch (Exception e) { return null; }
  }
  // What the annotation of that name, one for the system itself, says as `value`, or as another member; null: there is none.
  private static Object said(Dex d, String name, String member, Class as) {
    if (d == null) return null;
    int set = d.at, n = Machine.dex(set);
    for (int i = 0; i < n; i++) {
      d.at = d.file + Machine.dex(set + 4 + i * 4);
      if (d.one() != 2 || !d.type(d.leb()).equals(name)) continue;
      for (int k = d.leb(); k > 0; k--) { boolean it = d.text(d.leb()).equals(member); Object v = d.value(it ? as : null); if (it) return v; }
    }
    return null;
  }
  static String signature(Dex d) {
    String[] s = (String[]) said(d, "Ldalvik/annotation/Signature;", "value", String[].class);
    if (s == null) return null;
    StringBuilder b = new StringBuilder();
    for (int i = 0; i < s.length; i++) b.append(s[i]);
    return b.toString();
  }
  static Class[] thrown(Dex d) { Class[] c = (Class[]) said(d, "Ldalvik/annotation/Throws;", "value", Class[].class); return c == null ? new Class[0] : c; }
  static Class[] inside(Dex d) { Class[] r = (Class[]) said(d, "Ldalvik/annotation/MemberClasses;", "value", Class[].class); return r == null ? new Class[0] : r; }
  // Of a class that stands in another: its flags, or -1; its name there, null where it has none; the class or the method that it is in.
  static int innerFlags(Dex d) { Integer f = (Integer) said(d, "Ldalvik/annotation/InnerClass;", "accessFlags", Integer.TYPE); return f == null ? -1 : f.intValue(); }
  static String innerName(Dex d) { return (String) said(d, "Ldalvik/annotation/InnerClass;", "name", String.class); }
  static Class outer(Dex d) { return (Class) said(d, "Ldalvik/annotation/EnclosingClass;", "value", Class.class); }
  static Object around(Dex d) { return said(d, "Ldalvik/annotation/EnclosingMethod;", "value", null); }
  // The value that a member of an annotation has when none is written.
  public static Object usual(int m) {
    Class c = Machine.classOf(m, true);
    Dex d = ofClass(c);
    if (d == null) return null;
    String name = Machine.text(m, Machine.METHOD_NAME);
    int set = d.at, n = Machine.dex(set);
    for (int i = 0; i < n; i++) {
      d.at = d.file + Machine.dex(set + 4 + i * 4);
      if (d.one() != 2 || !d.type(d.leb()).equals("Ldalvik/annotation/AnnotationDefault;")) continue;
      d.leb(); d.leb(); d.one(); d.leb();     // its only member is an annotation with the values
      for (int k = d.leb(); k > 0; k--) { boolean it = d.text(d.leb()).equals(name); Class as = null; if (it) { String t = Machine.text(m, Machine.METHOD_TYPE); as = Machine.type(t, t.indexOf(')') + 1); } Object v = d.value(as); if (it) return v; }
    }
    return null;
  }
}

// The same of the library's classes, which are class files (The Java Virtual Machine Specification, chapter 4).
final class Compiled {
  private static final HashMap ALL = new HashMap();
  private byte[] b; private int[] at; private int p;
  String signature, innerName; int innerFlags = -1; Class outer; Object around; final ArrayList inside = new ArrayList();
  private final HashMap signatures = new HashMap(), thrown = new HashMap();
  static synchronized Compiled of(Class c) { Compiled r = (Compiled) ALL.get(c); if (r == null) ALL.put(c, r = new Compiled(c)); return r; }
  private int two() { p += 2; return two(p - 2); }
  private int two(int i) { return (b[i] & 255) << 8 | b[i + 1] & 255; }
  private String text(int k) { if (k == 0) return null; int i = at[k]; try { return new String(b, i + 3, two(i + 1), "UTF-8"); } catch (java.io.UnsupportedEncodingException e) { return null; } }
  private String name(int k) { return k == 0 ? null : text(two(at[k] + 1)); }
  private static Class named(String s) { return Machine.find(s.replace('/', '.'), false); }
  private Compiled(Class c) {
    if (c.isPrimitive() || c.isArray()) return;
    String me = c.getName().replace('.', '/');
    b = Machine.file(me + ".class");
    if (b == null) return;
    p = 8;
    at = new int[two()];
    for (int k = 1; k < at.length; k++) {
      at[k] = p;
      switch (b[p]) {
        case 1: p += 3 + two(p + 1); break;
        case 5: case 6: p += 9; k++; break;
        case 7: case 8: p += 3; break;
        default: p += 5;
      }
    }
    p += 6;
    int faces = two();
    p += faces * 2;
    for (int kind = 0; kind < 2; kind++) for (int n = two(); n > 0; n--) {
      p += 2;
      String key = text(two()) + " " + text(two());
      for (int i = two(); i > 0; i--) {
        String what = text(two());
        p += 2;
        int size = two();
        if (what.equals("Signature")) signatures.put(key, text(two(p)));
        else if (what.equals("Exceptions")) { Class[] e = new Class[two(p)]; for (int j = 0; j < e.length; j++) e[j] = named(name(two(p + 2 + j * 2))); thrown.put(key, e); }
        else if (what.equals("Code")) size |= two(p - 4) << 16;
        p += size;
      }
    }
    for (int i = two(); i > 0; i--) {
      String what = text(two());
      p += 2;
      int size = two();
      if (what.equals("Signature")) signature = text(two(p));
      else if (what.equals("EnclosingMethod")) {
        Class o = named(name(two(p)));
        int k = two(p + 2);
        if (k == 0) outer = o;
        else { String type = text(two(at[k] + 3)); Class[] t = Machine.parameters(type); String n = text(two(at[k] + 1)); try { around = n.equals("<init>") ? (Object) o.getDeclaredConstructor(t) : o.getDeclaredMethod(n, t); } catch (Exception e) {} }
      } else if (what.equals("InnerClasses")) for (int j = 0, q = p + 2; j < two(p); j++, q += 8) {
        String inner = name(two(q)), o = name(two(q + 2));
        if (inner.equals(me)) { innerFlags = two(q + 6); innerName = text(two(q + 4)); if (o != null) outer = named(o); }
        else if (me.equals(o) && two(q + 4) != 0) inside.add(named(inner));
      }
      p += size;
    }
    b = null;
    at = null;
  }
  String signature(String member) { return (String) signatures.get(member); }
  Class[] thrown(String member) { Class[] r = (Class[]) thrown.get(member); return r == null ? new Class[0] : (Class[]) r.clone(); }
}
// What either kind of file says.
public final class Told {
  private static boolean own(Class c) { return Machine.fact(c, Machine.DEX) != 0; }
  private static String member(int m, boolean method) { return Machine.text(m, method ? Machine.METHOD_NAME : Machine.FIELD_NAME) + " " + Machine.text(m, method ? Machine.METHOD_TYPE : Machine.FIELD_TYPE); }
  public static String signature(Class c) { return own(c) ? Dex.signature(Dex.ofClass(c)) : Compiled.of(c).signature; }
  public static String fieldSignature(int f) { Class c = Machine.classOf(f, false); return own(c) ? Dex.signature(Dex.ofField(f)) : Compiled.of(c).signature(member(f, false)); }
  public static String methodSignature(int m) { Class c = Machine.classOf(m, true); return own(c) ? Dex.signature(Dex.ofMethod(m)) : Compiled.of(c).signature(member(m, true)); }
  public static Class[] thrown(int m) { Class c = Machine.classOf(m, true); return own(c) ? Dex.thrown(Dex.ofMethod(m)) : Compiled.of(c).thrown(member(m, true)); }
  public static Class[] inside(Class c) { ArrayList a; return own(c) ? Dex.inside(Dex.ofClass(c)) : (Class[]) (a = Compiled.of(c).inside).toArray(new Class[a.size()]); }
  public static int innerFlags(Class c) { return own(c) ? Dex.innerFlags(Dex.ofClass(c)) : Compiled.of(c).innerFlags; }
  public static String innerName(Class c) { return own(c) ? Dex.innerName(Dex.ofClass(c)) : Compiled.of(c).innerName; }
  public static Class outer(Class c) { return own(c) ? Dex.outer(Dex.ofClass(c)) : Compiled.of(c).outer; }
  public static Object around(Class c) { return own(c) ? Dex.around(Dex.ofClass(c)) : Compiled.of(c).around; }
}
