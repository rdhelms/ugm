// Texts, and numbers read from them and written.
public class Texts {
  static void say(Object o) { System.out.println(o); }
  static void say(boolean v) { System.out.println(v); }
  static void read(String s) {
    String r = s + ":";
    try { r += " " + Integer.parseInt(s); } catch (NumberFormatException e) { r += " no int"; }
    try { r += " " + Long.parseLong(s); } catch (NumberFormatException e) { r += " no long"; }
    try { r += " " + Double.parseDouble(s); } catch (NumberFormatException e) { r += " no double"; }
    try { r += " " + Float.parseFloat(s); } catch (NumberFormatException e) { r += " no float"; }
    say(r);
  }
  static int where(String s, int i) { try { return s.charAt(i); } catch (StringIndexOutOfBoundsException e) { return -1; } }

  public static void main(String[] args) {
    String s = "The quick brown fox, the lazy dog";
    say(s.length() + " " + s.hashCode() + " " + "".hashCode() + " " + "Aa".hashCode() + " " + "BB".hashCode());
    say(s.indexOf('q') + " " + s.indexOf("the") + " " + s.indexOf("he", 2) + " " + s.lastIndexOf('o') + " " + s.lastIndexOf('o', 10) + " " + s.indexOf("cat") + " " + s.indexOf("") + " " + s.indexOf('z', -5) + " " + s.indexOf('T', 100));
    say(s.substring(4, 9) + "|" + s.substring(30) + "|" + s.substring(33) + "|" + s.substring(5, 5) + "|");
    say(s.toUpperCase() + s.toLowerCase());
    say(s.replace('o', '0') + " " + s.replace('#', '0').equals(s));
    say(s.startsWith("The") + " " + s.startsWith("quick", 4) + " " + s.endsWith("dog") + " " + s.endsWith("cat") + " " + s.startsWith(""));
    say(" \t both ends \n ".trim() + "|" + "   ".trim() + "|");
    say("apple".compareTo("banana") + " " + "b".compareTo("a") + " " + "app".compareTo("apple") + " " + "same".compareTo("same"));
    say("Hello".equals("hello") + " " + "Hello".equalsIgnoreCase("hELLO") + " " + "Hello".equals(null) + " " + s.regionMatches(true, 0, "THE", 0, 3) + " " + s.regionMatches(false, 0, "THE", 0, 3));
    say("a".concat("b") + " " + new String(new char[] { 'x', 'y', 'z' }, 1, 2) + " " + String.valueOf(new char[] { 'o', 'k' }) + " " + String.valueOf(3.0f) + " " + String.valueOf(true) + " " + String.valueOf((Object) null) + " " + String.valueOf('c'));
    char[] c = "characters".toCharArray();
    "XYZ".getChars(0, 3, c, 2);
    say(new String(c) + c.length);
    say(("con" + "stant") == "constant");
    say((s.substring(0, 3) == "The") + " " + (s.substring(0, 3).intern() == "The"));
    say(where("abc", 1) + " " + where("abc", 3) + " " + where("abc", -1));
    try { s.substring(10, 5); } catch (StringIndexOutOfBoundsException e) { say("out of bounds"); }
    try { s.substring(-1); } catch (StringIndexOutOfBoundsException e) { say("out of bounds"); }
    byte[] b = "caf\u00e9 \u20ac \u0416".getBytes();
    String hex = "";
    try { b = "caf\u00e9 \u20ac \u0416".getBytes("UTF-8"); hex = new String(b, "UTF-8").equals("caf\u00e9 \u20ac \u0416") + ""; } catch (java.io.UnsupportedEncodingException e) { say(e); }
    for (int i = 0; i < b.length; i++) hex += " " + Integer.toHexString(b[i] & 255);
    say(hex);

    StringBuffer t = new StringBuffer();
    t.append(1).append(' ').append(2L).append(" ").append(1.5).append(true).append(2.5f).append((Object) null).append(new char[] { 'a', 'b' }).append("abcdef".toCharArray(), 2, 3);
    say(t.toString() + " " + t.length());
    say(t.insert(0, "start ").insert(6, 77).insert(3, 'X').toString());
    say(t.reverse().toString());
    t.setLength(5);
    t.setCharAt(1, '_');
    say(t.toString() + t.length() + t.charAt(2));
    t.append("0123456789").delete(2, 6).deleteCharAt(0);
    say(t);
    t.setLength(0);
    for (int i = 0; i < 1000; i++) t.append(i % 10);
    say(t.length() + " " + t.toString().hashCode());

    String[] all = { "0", "42", "-42", "+7", "", "-", "2147483647", "2147483648", "-2147483648", "9223372036854775807", "9223372036854775808", "1.5", "-0.0", ".5", "5.", "1e10", "1E-5", "1e400", "1e-400", "0x10", " 3 ", "3.4028235e38", "1.17549435E-38f", "123456789012345678901234567890", "0.1", "0.30000000000000004", "4.9e-324", "2.2250738585072014E-308", "NaN", "Infinity", "abc", "1_000" };
    for (int i = 0; i < all.length; i++) read(all[i]);
    say(Integer.parseInt("-ff", 16) + " " + Integer.parseInt("777", 8) + " " + Integer.parseInt("zz", 36) + " " + Integer.toString(-255, 16) + " " + Integer.toString(255, 2) + " " + Long.toString(Long.MIN_VALUE) + " " + Long.parseLong("-1000000000000"));
    say(Integer.valueOf("12").intValue() + new Integer(5).hashCode() + " " + new Integer(5).equals(new Integer(5)) + " " + new Long(1L << 33).hashCode() + " " + new Double(1.5).hashCode() + " " + new Float(1.5f).hashCode() + " " + new Boolean(true) + " " + new Character('x') + " " + new Byte((byte) -3) + " " + new Short((short) 300));
    say(Character.isDigit('5') + " " + Character.isDigit('x') + " " + Character.isUpperCase('A') + " " + Character.isLowerCase('A') + " " + Character.toUpperCase('q') + " " + Character.toLowerCase('Q') + " " + Character.digit('f', 16) + " " + Character.digit('g', 16));
    double[] d = { 1, 10, 100, 1234567, 12345678, 0.001, 0.0001, 1e7, 9999999, 1e-3, 123.456, 1e21, 1e22, 1e23, 5e-324, 0.1 + 0.2, 100.0 / 3, 2e-3, 1.0E15, 1.7976931348623157e308 };
    for (int i = 0; i < d.length; i++) say(d[i] + " " + (float) d[i] + " " + -d[i]);
  }
}
