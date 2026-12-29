import android.content.ContentValues;
import android.database.*;
import android.database.sqlite.*;
import java.io.*;
import java.lang.reflect.*;
import java.math.*;
import java.text.*;
import java.util.*;
import java.util.regex.*;
import java.util.zip.*;
import javax.xml.parsers.SAXParserFactory;
import org.xml.sax.Attributes;
import org.xml.sax.helpers.DefaultHandler;

// What the functions of Android's Java library give: numbers, texts, dates, classes' descriptions, packed files, XML and databases.
public class Library {
  static BigInteger big(int n, Random r) {
    StringBuilder s = new StringBuilder("0");
    for (int i = 0; i < n; i++) s.append(r.nextBoolean() ? '1' : '0');
    return new BigInteger(s.toString(), 2);
  }

  static void whole(int i) {
    Random r = new Random(i);
    BigInteger x = big(r.nextInt(300) + 1, r), y = big(r.nextInt(200) + 1, r).add(BigInteger.ONE), z = big(r.nextInt(90) + 2, r).add(BigInteger.ONE);
    if (r.nextBoolean()) x = x.negate();
    if (r.nextBoolean()) y = y.negate();
    Told.tell("whole sums " + i, x.add(y) + " " + x.subtract(y) + " " + x.multiply(y) + " " + x.divide(y) + " " + x.remainder(y) + " " + x.mod(z) + " " + x.compareTo(y));
    Told.tell("whole bits " + i, x.shiftLeft(i) + " " + x.shiftRight(i) + " " + x.and(y) + " " + x.or(y) + " " + x.xor(y) + " " + x.not() + " " + x.bitLength() + " " + x.bitCount() + " " + Arrays.toString(x.toByteArray()) + " " + x.hashCode());
    Told.tell("whole forms " + i, x.toString(16) + " " + x.toString(36) + " " + x.longValue() + " " + x.doubleValue() + " " + x.floatValue());
    String inverse;
    try { inverse = x.modInverse(z).toString(); } catch (ArithmeticException e) { inverse = "none"; }
    Told.tell("whole powers " + i, x.gcd(y) + " " + x.modPow(y.abs().shiftRight(150), z) + " " + inverse + " " + x.isProbablePrime(20));
  }

  static void real(int i) {
    Random r = new Random(i);
    double x = Double.longBitsToDouble(r.nextLong()), y = (r.nextDouble() - 0.5) * Math.pow(10, r.nextInt(12) - 4), z = r.nextFloat() * 100;
    Told.tell("real texts " + i, x + " " + y + " " + (float) y + " " + (float) z + " " + Double.toHexString(y) + " " + Double.parseDouble(String.valueOf(x)) + " " + Float.parseFloat(String.valueOf((float) z)) + " " + (int) y + " " + (long) x + " " + Math.round(y));
    Told.tell("real functions " + i, Math.sqrt(z) + " " + Math.rint(y) + " " + Math.floor(y) + " " + Math.ceil(y) + " " + Math.IEEEremainder(y, z) + " " + y % z + " " + Math.ulp(y) + " " + Math.nextAfter(y, z) + " " + StrictMath.sqrt(Math.abs(y)));
    BigDecimal d = new BigDecimal(y), e = new BigDecimal(String.valueOf((float) z));
    Told.tell("real exact " + i, d + " " + d.multiply(e) + " " + d.setScale(3, RoundingMode.HALF_UP) + " " + d.divide(e.add(BigDecimal.ONE), 20, RoundingMode.HALF_EVEN) + " " + e.toPlainString() + " " + e.precision() + " " + e.stripTrailingZeros());
  }

  static final String[] PATTERNS = { "0", "0.00", "#,##0.###", "#.##", "00.0", "0.###E0", "#%", "$#,##0.00;($#,##0.00)", "000,000", "##0.#####E0", "#,###", "0.0;-0.0" };
  static final double[] NUMBERS = { 0, 1, -1, 1234.5678, 0.005, 0.015, 1e10, -0.5, 99.995, 1e-5, 2.5, -1234567.891 };

  static void formats() {
    for (String q : PATTERNS) {
      DecimalFormat f = new DecimalFormat(q, new DecimalFormatSymbols(Locale.US));
      for (double x : NUMBERS) Told.tell("number " + q + " of " + x, f.format(x));
    }
    Object[][] all = {
      { "%d %5d|%-5d|%05d", 5, 42, 42, 42 }, { "%x %X %o %c %b %%", 255, 255, 8, 'q', true }, { "%s %10s|%-10s|%.2s", "str", "right", "left", "cut" },
      { "%.2f %8.3f %.0f", 3.14159, 2.5, 2.5 }, { "%e %g %G", 12345.678, 0.00012345, 1e20 }, { "%+d %,d (%s) %h", 7, 1234567, null, "hi" }, { "%08.2f %(.1f % d", -3.14159, -2.55, 4 },
      { "%2$s %1$s %<s", "a", "b" }, { "%tY-%<tm-%<td %<tH:%<tM:%<tS", new GregorianCalendar(2012, 1, 29, 10, 20, 30) }, { "%d", "no number" }, { "%q", 1 },
    };
    for (Object[] f : all) {
      String s;
      try { s = String.format(Locale.US, (String) f[0], Arrays.copyOfRange(f, 1, f.length)); } catch (IllegalFormatException e) { s = e.toString(); }
      Told.tell("form " + f[0], s);
    }
  }

  static final String[][] FOUND = {
    { "a*b", "aaab" }, { "(\\w+)@(\\w+)\\.com", "x joe@site.com, amy@b.com" }, { "[^a-c&&[a-z]]+", "abcxyz" }, { "(?i)HeLLo", "say hello HELLO" }, { "(a|ab)(c|bcd)(d*)", "abcd" },
    { "\\bfoo\\b", "foo food foo" }, { "^\\s*(\\d{1,3})(?:,(\\d{3}))*$", " 1,234,567" }, { "(?<=\\$)\\d+", "cost $45 or 46" }, { "(.)\\1", "hello aabb" }, { "a{2,3}?", "aaaaa" },
    { "(?m)^x.*$", "x1\ny2\nx3" }, { "[\\p{Lu}\\d]+", "ABc12 \u00c4x" }, { "(?s)a.b", "a\nb" }, { "x*", "axxb" }, { "(a+)+$", "aaaaaaaaab" }, { "[", "never" }, { "(?<!a)b", "ab bb" }, { "\\Qa.b\\E+", "a.bbb" },
  };

  static void patterns() {
    for (String[] f : FOUND) {
      StringBuilder o = new StringBuilder();
      try {
        Matcher m = Pattern.compile(f[0]).matcher(f[1]);
        o.append(m.matches());
        m.reset();
        while (m.find()) for (int i = 0; i <= m.groupCount(); i++) o.append(' ').append(m.start(i)).append(' ').append(m.end(i)).append(' ').append(m.group(i));
        o.append(' ').append(f[1].replaceAll(f[0], "<$0>")).append(' ').append(Arrays.toString(f[1].split(f[0])));
      } catch (PatternSyntaxException e) { o.append("no pattern"); }
      Told.tell("pattern " + f[0].replace(' ', '_'), o.toString());
    }
  }

  static void dates() {
    TimeZone utc = TimeZone.getTimeZone("UTC");
    long b = 1232366400000L, h = 3600000L, d = 24 * h; // 19 January 2009, 12:00
    long[][] spans = { { b, b }, { b, b + h }, { b - 3 * h, b + h }, { b, b + 90 * 60000 }, { b, b + 3 * d }, { b, b + 93 * d }, { b, b + 1000 * d }, { b, b + 10 * d + h } };
    int[] flags = { 0x10, 0x10 | 0x80000, 0x12 | 0x80000, 0x12, 1, 0x11, 0x81, 0x20 | 0x10, 0x20010, 0x14, 0x18, 0x1000 | 0x11 | 0x80000, 0x4001, 2, 0x20014, 0x10010, 0x38, 0x15 };
    for (int f : flags) for (int k = 0; k < spans.length; k++)
      Told.tell("span " + Integer.toHexString(f) + " " + k, libcore.icu.DateIntervalFormat.formatDateRange(Locale.US, utc, spans[k][0], spans[k][1], f));
    for (String z : new String[] { "UTC", "America/New_York", "Europe/Berlin", "Asia/Kolkata", "Australia/Sydney" }) for (int i = 0; i < 12; i++) {
      GregorianCalendar c = new GregorianCalendar(TimeZone.getTimeZone(z), Locale.US);
      c.setTimeInMillis(1262304000000L + i * 97 * d + i * h);
      SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd HH:mm:ss EEEE MMM d h a Z D w", Locale.US);
      f.setTimeZone(c.getTimeZone());
      String s = f.format(c.getTime());
      c.add(Calendar.MONTH, 7);
      c.roll(Calendar.DAY_OF_MONTH, 20);
      Told.tell("date " + z + " " + i, s + " " + c.getTimeInMillis() + " " + c.get(Calendar.WEEK_OF_YEAR) + " " + c.getActualMaximum(Calendar.DAY_OF_MONTH) + " " + c.get(Calendar.DST_OFFSET));
    }
  }

  static class Pair<X> {}
  static class Many<A, B extends Comparable<B>> extends HashMap<A, List<? super B>> implements Comparator<A> {
    A first;
    Map<String, int[]> second;
    public int compare(A a, A b) { return 0; }
    <Q extends B> Q pick(List<Q> q, A a) throws IOException { return null; }
  }
  abstract static class Runs implements Runnable {}
  interface Bare {}
  enum Kind {
    ONE { int n() { return 1; } };
    int n() { return 0; }
  }

  static void classes() {
    Object of = new Pair<List<String>>() {};
    class Local extends Pair<Map<String, Integer>> {}
    Class<?>[] all = {
      List.class, ArrayList.class, HashMap.class, Map.Entry.class, Collection.class, TreeMap.class, LinkedHashMap.class, of.getClass(), Local.class, Many.class, Runs.class, Bare.class, Kind.class,
      Kind.ONE.getClass(), int[].class, Map.Entry[].class, android.view.View.OnClickListener.class, android.widget.ArrayAdapter.class, android.os.AsyncTask.class,
      android.view.ViewGroup.LayoutParams.class, Thread.State.class, Integer.class,
    };
    for (Class<?> k : all)
      Told.tell("class " + k.getName(), k + " " + k.getGenericSuperclass() + " " + Arrays.toString(k.getGenericInterfaces()) + " " + Arrays.toString(k.getTypeParameters()) + " " + Modifier.toString(k.getModifiers())
        + " " + k.isMemberClass() + " " + k.isAnonymousClass() + " " + k.isLocalClass() + " " + k.getSimpleName() + " " + k.getDeclaringClass() + " " + k.getEnclosingClass() + " " + k.getEnclosingMethod());
    for (Class<?> k : new Class<?>[] { Many.class, Collection.class, List.class, Map.class, android.os.AsyncTask.class }) {
      List<String> s = new ArrayList<String>();
      for (Method m : k.getDeclaredMethods()) s.add(m.toGenericString());
      for (Field f : k.getDeclaredFields()) s.add(f.toGenericString());
      Collections.sort(s);
      for (int i = 0; i < s.size(); i++) Told.tell("member " + k.getName() + " " + i, s.get(i));
    }
  }

  static void packed(String name, byte[] b, boolean each, boolean bare) throws IOException {
    ByteArrayOutputStream o = new ByteArrayOutputStream();
    DeflaterOutputStream z = new DeflaterOutputStream(o, new Deflater(6, bare));
    if (each) for (byte x : b) z.write(x);
    else z.write(b);
    z.finish();
    InputStream in = new InflaterInputStream(new ByteArrayInputStream(o.toByteArray()), new Inflater(bare));
    ByteArrayOutputStream back = new ByteArrayOutputStream();
    byte[] q = new byte[1000];
    for (int n; (n = in.read(q)) > 0;) back.write(q, 0, n);
    CRC32 c = new CRC32();
    c.update(back.toByteArray());
    Told.tell("packed " + name, back.size() + " " + c.getValue() + " " + Arrays.equals(back.toByteArray(), b) + " " + (o.size() < b.length));
  }

  static void files() throws IOException {
    Random r = new Random(1);
    byte[] any = new byte[30000], steps = new byte[50001];
    r.nextBytes(any);
    for (int i = 0; i < steps.length; i++) steps[i] = (byte) (r.nextInt(50) == 0 ? r.nextInt() : i / 100);
    packed("any", any, false, false);
    packed("steps", steps, false, true);
    packed("steps one by one", steps, true, false);
    packed("words", "the quick brown fox jumps over the lazy dog the quick brown fox".getBytes(), true, true);
    packed("nothing", new byte[0], false, false);
  }

  static class Marks extends DefaultHandler {
    final StringBuilder o = new StringBuilder();
    public void startElement(String space, String local, String name, Attributes a) {
      o.append('<').append(space).append('|').append(local).append('|').append(name);
      for (int i = 0; i < a.getLength(); i++) o.append(' ').append(a.getLocalName(i)).append('/').append(a.getURI(i)).append('=').append(a.getValue(i));
      o.append('>');
    }
    public void endElement(String space, String local, String name) { o.append("</").append(local).append('|').append(name).append('>'); }
    public void characters(char[] c, int s, int n) { o.append(c, s, n); }
    public void startPrefixMapping(String p, String to) { o.append("map ").append(p).append(' ').append(to); }
    public void processingInstruction(String a, String b) { o.append("instruction ").append(a).append(' ').append(b); }
  }

  static void marked() {
    String[] texts = {
      "<?xml version='1.0'?><!-- c --><a xmlns:q='urn:q' k='1 &amp; 2'>\n t&lt;<q:b q:z='9'/><![CDATA[<raw>]]><?go now?><c/></a>", "<a><b></a>", "<a>&#65;&#x42;&quot;</a>", "<a b='1' b='2'/>", "<a", "",
    };
    for (int i = 0; i < texts.length; i++) for (int n = 0; n < 2; n++) {
      Marks m = new Marks();
      try {
        SAXParserFactory f = SAXParserFactory.newInstance();
        f.setNamespaceAware(n == 1);
        f.newSAXParser().parse(new ByteArrayInputStream(texts[i].getBytes("UTF-8")), m);
      } catch (Exception e) { m.o.append(" fails"); }
      Told.tell("xml " + i + " " + n, m.o.toString());
    }
  }

  static String rows(Cursor c) {
    StringBuilder o = new StringBuilder(Arrays.toString(c.getColumnNames()));
    while (c.moveToNext()) for (int i = 0; i < c.getColumnCount(); i++)
      o.append(' ').append(c.getType(i)).append(' ').append(c.getType(i) == Cursor.FIELD_TYPE_BLOB ? Arrays.toString(c.getBlob(i)) : c.getString(i) + " " + c.getLong(i) + " " + c.getDouble(i));
    c.close();
    return o.toString();
  }

  static final String[] ASKED = {
    "SELECT * FROM t WHERE n > 100 ORDER BY name DESC LIMIT 5", "SELECT count(*), sum(n), avg(x), min(name), max(x), total(x) FROM t", "SELECT group_concat(name) FROM t WHERE x < 1",
    "SELECT n % 7 AS k, count(*) FROM t GROUP BY k HAVING count(*) > 2 ORDER BY 2 DESC, 1", "SELECT a.name, b.name FROM t a JOIN t b ON a._id = b._id + 3 WHERE a._id < 9", "SELECT upper(name), length(name), substr(name, 2, 2), typeof(b), quote(b) FROM t LIMIT 3",
    "SELECT round(x, 2), x / 3, n / 1000, 7 / 2, 7 / 2.0, abs(-3), 5 & 3, 1 << 5 FROM t LIMIT 4", "SELECT DISTINCT length(name) FROM t", "SELECT name FROM t WHERE name LIKE '%1_' OR name GLOB '*[34]'", "SELECT CASE WHEN n > 5 THEN 'more' ELSE NULL END, coalesce(NULL, 4), ifnull(NULL, 'x') FROM t LIMIT 3",
    "SELECT date('2012-02-29', '+1 year'), strftime('%d/%m/%Y %H', '2009-01-19 12:00'), julianday('2000-01-01')", "SELECT 1 UNION SELECT 2 UNION ALL SELECT 2 EXCEPT SELECT 1", "SELECT name FROM t WHERE _id IN (SELECT _id * 2 FROM t WHERE _id < 5)", "SELECT max(1, 2, 3), 'a' || 'b', 1 = 1.0, '1' = 1, NULL IS NULL",
    "SELEC 1", "SELECT nothing FROM t", "SELECT * FROM missing",
  };

  static void databases() {
    SQLiteDatabase d = SQLiteDatabase.create(null);
    d.execSQL("CREATE TABLE t (_id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, n INTEGER, x REAL, b BLOB)");
    d.beginTransaction();
    for (int i = 0; i < 20; i++) {
      ContentValues v = new ContentValues();
      v.put("name", "n\u00e9" + i);
      v.put("n", i * 12345678901L - 5);
      v.put("x", i / 7.0);
      v.put("b", new byte[] { (byte) i, 0, 3 });
      d.insert("t", null, v);
    }
    d.setTransactionSuccessful();
    d.endTransaction();
    for (int i = 0; i < ASKED.length; i++) {
      String s;
      try { s = rows(d.rawQuery(ASKED[i], null)); } catch (SQLException e) { s = e.toString(); }
      Told.tell("database " + i, s);
    }
    ContentValues v = new ContentValues();
    v.put("name", "changed");
    Told.tell("database changes", d.update("t", v, "_id > ?", new String[] { "15" }) + " " + d.delete("t", "n < 0", null) + " " + d.insert("t", null, v) + " " + DatabaseUtils.queryNumEntries(d, "t"));
    d.beginTransaction();
    d.delete("t", null, null);
    d.endTransaction();
    Told.tell("database undone", rows(d.query("t", new String[] { "name", "x" }, "_id BETWEEN ? AND ?", new String[] { "4", "18" }, null, null, "x DESC", "6")));
    d.close();
  }

  public static void main(String[] a) throws IOException {
    TimeZone.setDefault(TimeZone.getTimeZone("UTC"));
    for (int i = 0; i < 100; i++) whole(i);
    for (int i = 0; i < 100; i++) real(i);
    formats();
    patterns();
    dates();
    classes();
    files();
    marked();
    databases();
    System.out.println("END");
  }
}
