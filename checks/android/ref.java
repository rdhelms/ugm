// The references that the machine empties when nothing else holds on to what they are about (machines/java/java.ugm).
package java.lang.ref;

import ugm.Machine;

final class Reference$Native { static void register(Reference r, Object o) {} }
final class ReferenceQueue$Native {
  static Reference poll(ReferenceQueue q) {
    for (Reference r = Machine.cleared(); r != null; r = Machine.cleared()) r.enqueueInternal();
    synchronized (q) {
      Reference r = q.head;
      if (r == null) return null;
      q.head = r == r.queueNext ? null : r.queueNext;
      r.queueNext = null;
      return r;
    }
  }
}
// The machine itself knows the objects whose `finalize` is to run.
final class FinalizerReference$Native { static void add(Object o) {} }
