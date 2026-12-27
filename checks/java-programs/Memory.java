// More objects than there is room for at one time.
public class Memory {
  public static void main(String[] args) {
    Node kept = new Node(14);
    int all = 0;
    for (int i = 0; i < 60; i++) all += new Node(12).sum();
    System.out.println(all + " " + kept.sum());
    Link first = null;
    for (int i = 0; i < 20000; i++) first = new Link(first, i);
    String s = "";
    for (int i = 0; i < 1500; i++) { s += (char) ('a' + i % 26); byte[] b = new byte[10000]; b[i] = 1; }
    long sum = 0;
    int n = 0;
    for (Link l = first; l != null; l = l.next) { sum += l.weight[9]; n++; }
    System.out.println(s.hashCode() + " " + sum + " " + n + " " + kept.sum());
    Object[] web = new Object[1000];
    int seed = 1;
    for (int i = 0; i < 300000; i++) {
      seed = seed * 69069 + 1;
      int k = (seed >>> 8) % 1000;
      Object o = web[k];
      web[k] = i % 3 == 0 ? (Object) new int[] { i, k } : i % 3 == 1 ? (Object) new Object[] { o instanceof Object[] ? null : o, "" + i } : (Object) new Integer(i);
    }
    long h = 0;
    for (int i = 0; i < 1000; i++) {
      Object o = web[i];
      if (o instanceof int[]) h = h * 31 + ((int[]) o)[0] + ((int[]) o)[1];
      else if (o instanceof Integer) h = h * 31 + ((Integer) o).intValue();
      else if (o != null) h = h * 31 + ((String) ((Object[]) o)[1]).hashCode();
    }
    System.out.println(h + " " + (Runtime.getRuntime().totalMemory() >= Runtime.getRuntime().freeMemory()));
  }
}

class Node { Node left, right; int v; Node(int d) { v = d; if (d > 0) { left = new Node(d - 1); right = new Node(d - 1); } } int sum() { return v + (left == null ? 0 : left.sum() + right.sum()); } }

class Link { Link next; long[] weight = new long[10]; Link(Link n, int v) { next = n; weight[9] = v; } }
