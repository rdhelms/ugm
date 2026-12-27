// Exceptions, those that instructions throw and those of the program, with `finally` and monitors.
public class Throws {
  static void say(String s) { System.out.println(s); }
  static int zero;
  static int depth;
  static int deep(int n) { depth = n; return deep(n + 1) + 1; }
  static int back(int which) {
    try {
      if (which == 0) return 10;
      if (which == 1) throw new Own(1);
      if (which == 2) return 1 / zero;
      say("fell through " + which);
    } catch (Own e) {
      say("caught " + e.getMessage());
      return 20 + e.n;
    } catch (RuntimeException e) {
      say("caught " + e);
      return 30;
    } finally {
      say("finally " + which);
      if (which == 4) return 99;
    }
    return 40;
  }
  static void rethrow(int n) throws Own {
    for (int i = 0; ; i++) {
      try {
        if (i == n) throw new Own(i);
        if (i % 2 == 0) continue;
        say("odd " + i);
      } finally { say("round " + i); }
    }
  }
  static synchronized void held(boolean fails) { if (fails) throw new IllegalStateException("while held"); say("held"); }
  static Object nothing;
  static void instruction(int which) {
    int[] a = new int[3];
    Object[] texts = new String[2];
    switch (which) {
      case 0: a[3] = 1; break;
      case 1: a[-1]++; break;
      case 2: nothing.toString(); break;
      case 3: ((int[]) nothing)[0] = 1; break;
      case 4: say("" + ((int[]) nothing).length); break;
      case 5: texts[0] = new Integer(1); break;
      case 6: say((String) (Object) new Integer(3)); break;
      case 7: a = new int[-5]; break;
      case 8: synchronized (nothing) { say("no"); } break;
      case 9: throw null;
      case 10: say("" + 5 % zero); break;
      case 11: "text".charAt(9); break;
      case 12: new java.util.Vector().elementAt(2); break;
      case 13: new java.util.Vector().elements().nextElement(); break;
      case 14: new java.util.Stack().pop(); break;
      case 15: System.arraycopy(a, 0, a, 2, 2); break;
      case 16: System.arraycopy(a, 0, texts, 0, 1); break;
      case 17: new Object().notify(); break;
      default: say("nothing wrong " + which);
    }
  }
  public static void main(String[] args) {
    for (int i = 0; i < 5; i++) say("back " + i + " " + back(i));
    try { rethrow(4); } catch (Own e) { say("out: " + e); }
    for (int i = 0; i < 20; i++) {
      try { instruction(i); } catch (RuntimeException e) { say(i + " " + e.getClass().getName()); }
    }
    for (int i = 0; i < 2; i++) try { say("" + Bad.v); } catch (Throwable t) { say(t.getClass().getName()); }
    try { held(false); held(true); } catch (IllegalStateException e) { say(e.toString()); }
    held(false);
    try { deep(0); } catch (StackOverflowError e) { say("too deep " + (depth > 100)); }
    try { long[][] all = new long[1000][]; for (int i = 0; i < 1000; i++) all[i] = new long[100000000]; } catch (OutOfMemoryError e) { say("no memory"); }
    try { throw new Error("last"); } catch (Throwable t) { say(t + " " + t.getMessage()); }
    int n = 0;
    for (int i = 0; i < 1000; i++) try { if (i % 3 == 0) throw new Own(i); n++; } catch (Own e) { n += e.n; }
    say("" + n);
    try { try { throw new Own(5); } finally { zero = 1; int v = 5 / (zero - 1); } } catch (Exception e) { say(e.toString()); }
  }
}

class Own extends Exception { final int n; Own(int n) { super("own " + n); this.n = n; } }

class Bad { static int v = 1 / Throws.zero; }
