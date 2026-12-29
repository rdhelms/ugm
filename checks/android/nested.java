// Calls a function of a program that NestedVM made into a class, also one that gives a floating number. Of a whole number in two words the first comes back.
package org.ibex.nestedvm;

public final class Called {
  public static double real;
  // The words that are given are for the registers and the stack as the function's callers in C give them.
  public static int call(Runtime rt, String name, int[] given) {
    int at = rt.lookupSymbol(name), by = rt.lookupSymbol("_call_helper");
    if (at == -1 || by == -1) throw new RuntimeException("There is no function " + name);
    Runtime$CPUState was = new Runtime$CPUState();
    rt.getCPUState(was);
    Runtime$CPUState c = was.dup();
    c.r[29] &= ~15; c.r[31] = 0xdeadbeef; c.r[4] = at;
    for (int i = 0; i < given.length; i++) c.r[i < 3 ? 5 + i : 13 + i] = given[i];
    c.pc = by;
    int state = rt.state;
    rt.state = Runtime.RUNNING;
    rt.setCPUState(c);
    try { rt.__execute(); } finally { rt.getCPUState(c); rt.setCPUState(was); }
    if (rt.state != Runtime.PAUSED) throw new RuntimeException("The function " + name + " ended the program");
    rt.state = state;
    real = Double.longBitsToDouble((long) c.f[1] << 32 | c.f[0] & 0xffffffffL);
    return c.r[3];
  }
}
