// Classes, interfaces and the order in which things are made ready.
public class Objects {
  static void say(String s) { System.out.println(s); }
  static int count(String s) { say("ready: " + s); return s.length(); }
  static int over(Visitor v, int n) { int s = 0; for (int i = 0; i < n; i++) s += v.visit(i); return s; }
  static String which(Object o) { return "object"; }
  static String which(String o) { return "text"; }
  static String which(int o) { return "int"; }
  static String which(long o) { return "long"; }
  static String which(double o) { return "double"; }
  static String which(char o) { return "char"; }

  public static void main(String[] args) throws Exception {
    say("begin " + Never.CONSTANT);
    Shape[] all = { new Circle(1.5), new Square(), new Big(), new Circle(0) };
    for (int i = 0; i < all.length; i++) {
      Shape s = all[i];
      say(s + " " + (s instanceof Round) + (s instanceof Square) + (s instanceof Big) + (s instanceof Object) + " " + s.getClass().getName());
      if (s instanceof Round) say("radius " + ((Round) s).radius());
      if (s instanceof Square) say("side " + ((Square) s).side() + " " + ((Square) s).side());
    }
    say(Shape.SIDES + " " + Square.who() + Big.who() + " " + ((Big) all[2]).side + " " + Base.made);
    say(over(new Steps(3, "w"), 10) + "");
    say(which(null == null ? (Object) "x" : null) + which("x") + which('x') + which((byte) 1) + which(1L) + which(1f) + which('a' + 1));
    Counter a = new Counter(), b = new Counter(), c = new Counter();
    say(a.equals(b) + " " + b.equals(c) + " " + a.equals("a") + " " + c.hashCode());
    say(new int[0].getClass().getName() + " " + new String[1][2].getClass().getName() + " " + "".getClass() + " " + Shape.class + " " + new long[0].getClass());
    Object made = Class.forName("Square").newInstance();
    say(made + " " + (made.getClass() == Square.class) + " " + made.getClass().isInstance(all[2]) + " " + Shape.class.isInterface() + " " + Base.class.isAssignableFrom(Big.class) + " " + Big.class.isAssignableFrom(Base.class) + " " + made.getClass().isArray());
    try { Class.forName("no.such.Thing"); } catch (ClassNotFoundException e) { say(e.toString()); }
    say(new Object().equals(null) + " " + (new Object().hashCode() == new Object().hashCode() + 0 ? "odd" : "different"));
    int[] once = { 0 };
    int k = 0;
    once[k++] += k++ + k;
    say(once[0] + " " + k);
    boolean yes = true, no = false;
    say((yes | no) + " " + (yes & no) + " " + (yes ^ yes) + " " + (!no && yes || no) + " " + (no ? 1 : yes ? 2 : 3));
  }
}

interface Shape { int SIDES = Objects.count("Shape"); double area(); String name(); }

interface Round extends Shape { double radius(); }

abstract class Base implements Shape {
  static int made = Objects.count("Base");
  int number = ++made;
  { Objects.say("part of Base " + number); }
  Base() { Objects.say("Base " + name()); }
  public String name() { return "base"; }
  public String toString() { return name() + "#" + number + " " + area(); }
}

class Circle extends Base implements Round {
  static final double PI = 3;
  static final Object KEPT = new Object();
  static { Objects.count("Circle"); }
  double r = 2;
  String own = "circle";
  Circle(double r) { super(); this.r = r; Objects.say("Circle " + own); }
  public double area() { return PI * r * r; }
  public double radius() { return r; }
  public String name() { return own; }
}

class Square extends Base {
  private int side;
  Square(int side) { this.side = side; }
  Square() { this(3); Objects.say("three"); }
  public double area() { return side * side; }
  int side() { return side; }
  static String who() { return "Square"; }
  protected Object clone() { return new Square(side); }
}

class Big extends Square {
  int side = 100;
  Big() { super(10); }
  int side() { return super.side() + side; }
  static String who() { return "Big"; }
  public String name() { return super.name() + "+"; }
}

class Never { static { Objects.say("this class is never made ready"); } static final int CONSTANT = 7; }

class Counter {
  private static int all;
  final int id = all++;
  public int hashCode() { return id / 2; }
  public boolean equals(Object o) { return o instanceof Counter && ((Counter) o).id / 2 == id / 2; }
}

interface Visitor { int visit(int v); }

class Steps implements Visitor {
  private final int times;
  private final String word;
  int calls;
  Steps(int t, String w) { times = t; word = w; }
  public int visit(int v) { calls++; return v * times + calls + word.length(); }
}
