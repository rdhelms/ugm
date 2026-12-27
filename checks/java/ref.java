// The classes of java.lang.ref in the Connected Limited Device Configuration 1.1 (JSR 139).
package java.lang.ref;

public abstract class Reference {
  // An object that the machine's collector of unused memory follows as any other: a reference holds on to it.
  Object to;
  Reference(Object o) { to = o; }
  public Object get() { return to; }
  public void clear() { to = null; }
}
public class WeakReference extends Reference { public WeakReference(Object o) { super(o); } }
public class SoftReference extends Reference { public SoftReference(Object o) { super(o); } }
