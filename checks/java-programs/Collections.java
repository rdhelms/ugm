// java.util, java.io and dates.
import java.io.*;
import java.util.*;
public class Collections {
  static void say(Object o) { System.out.println(o); }
  public static void main(String[] args) throws Exception {
    Vector v = new Vector();
    for (int i = 0; i < 12; i++) v.addElement(new Integer(i * 7 % 12));
    v.insertElementAt("in", 3);
    v.removeElementAt(0);
    v.removeElement(new Integer(5));
    v.setElementAt("last", v.size() - 1);
    say(v + " " + v.size() + " " + v.indexOf("in") + " " + v.contains(new Integer(100)) + " " + v.firstElement() + v.lastElement() + " " + v.lastIndexOf("in", 9));
    Object[] copied = new Object[v.size()];
    v.copyInto(copied);
    String s = "";
    for (Enumeration e = v.elements(); e.hasMoreElements();) s += e.nextElement() + ";";
    say(s + copied[2]);
    v.setSize(2);
    say(v);
    v.removeAllElements();
    say(v.isEmpty() + "" + v);
    Hashtable h = new Hashtable();
    for (int i = 0; i < 500; i++) h.put("key" + i, new Integer(i));
    for (int i = 0; i < 500; i += 3) h.remove("key" + i);
    say(h.size() + " " + h.get("key1") + " " + h.get("key3") + " " + h.put("key1", "new") + " " + h.get("key1") + " " + h.containsKey("key2") + " " + h.contains(new Integer(499)));
    int sum = 0;
    for (Enumeration e = h.keys(); e.hasMoreElements();) sum += ((String) e.nextElement()).hashCode();
    say(sum + "");
    h.clear();
    h.put(new Integer(1), "one");
    say(h);
    Stack k = new Stack();
    k.push("a"); k.push("b"); k.push("c");
    say(k.peek() + " " + k.pop() + k.pop() + k.empty() + k.search("a"));
    Random r = new Random(42);
    s = "";
    for (int i = 0; i < 10; i++) s += r.nextInt() + " " + r.nextInt(100) + " " + (r.nextLong() & 0xffff) + " " + r.nextDouble() + " " + r.nextFloat() + ";";
    say(s);

    ByteArrayOutputStream out = new ByteArrayOutputStream();
    DataOutputStream data = new DataOutputStream(out);
    data.writeInt(-123456); data.writeLong(1L << 60); data.writeShort(-2); data.writeByte(200); data.writeChar('\u20ac'); data.writeBoolean(true); data.writeUTF("t\u00e9xt \u0000\u4e2d"); data.writeDouble(Math.PI); data.writeFloat(1.25f); data.writeChars("hi"); data.write(new byte[] { 1, 2, 3 }, 1, 2);
    byte[] b = out.toByteArray();
    s = b.length + ":";
    for (int i = 0; i < b.length; i++) s += " " + b[i];
    say(s);
    DataInputStream in = new DataInputStream(new ByteArrayInputStream(b));
    say(in.readInt() + " " + in.readLong() + " " + in.readShort() + " " + in.readUnsignedByte() + " " + (int) in.readChar() + " " + in.readBoolean() + " " + in.readUTF().length() + " " + in.readDouble() + " " + in.readFloat() + " " + in.available());
    say(in.skipBytes(4) + " " + in.read() + in.read() + in.read());
    try { in.readInt(); } catch (EOFException e) { say("the end"); }
    Reader read = new InputStreamReader(new ByteArrayInputStream("line one\nline tw\u00f6".getBytes("UTF-8")), "UTF-8");
    s = "";
    for (int c; (c = read.read()) >= 0;) s += c + " ";
    say(s);
    ByteArrayInputStream marked = new ByteArrayInputStream(new byte[] { 1, 2, 3, 4, 5 });
    marked.read(); marked.mark(10); marked.read(); marked.read(); marked.reset();
    say(marked.read() + " " + marked.skip(9) + " " + marked.read());
    new PrintStream(System.out).println(new char[] { 'o', 'k' });
    System.out.print('c'); System.out.print(1); System.out.print(2L); System.out.print(1.5); System.out.print(true); System.out.print((Object) null); System.out.println();

    Calendar c = Calendar.getInstance(TimeZone.getTimeZone("GMT"));
    long[] times = { 0, 951782400000L, 1078012800000L, 1230767999000L, 1766800000000L, -86400000L * 365 };
    for (int i = 0; i < times.length; i++) {
      c.setTime(new Date(times[i]));
      say(c.get(Calendar.YEAR) + "-" + (c.get(Calendar.MONTH) + 1) + "-" + c.get(Calendar.DAY_OF_MONTH) + " " + c.get(Calendar.DAY_OF_WEEK) + " " + c.get(Calendar.HOUR_OF_DAY) + ":" + c.get(Calendar.MINUTE) + ":" + c.get(Calendar.SECOND) + "." + c.get(Calendar.MILLISECOND) + " " + c.get(Calendar.AM_PM) + " " + c.get(Calendar.HOUR));
    }
    c.set(Calendar.YEAR, 2024); c.set(Calendar.MONTH, Calendar.FEBRUARY); c.set(Calendar.DAY_OF_MONTH, 29); c.set(Calendar.HOUR_OF_DAY, 12); c.set(Calendar.MINUTE, 30); c.set(Calendar.SECOND, 0); c.set(Calendar.MILLISECOND, 5);
    say(c.getTime().getTime() + " " + new Date(5).equals(new Date(5)));
  }
}
