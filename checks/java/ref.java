// The classes of java.lang.ref in the Connected Limited Device Configuration 1.1 (JSR 139).
package java.lang.ref;

public abstract class Reference {
  Object to;  // the machine takes it away when nothing else holds on to it
  Reference(Object o) { to = o; }
  public Object get() { return to; }
  public void clear() { to = null; }
}
public class WeakReference extends Reference { public WeakReference(Object o) { super(o); } }
public class SoftReference extends Reference { public SoftReference(Object o) { super(o); } }
