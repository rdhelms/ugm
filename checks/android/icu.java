// What Android asks of ICU, for the one language of this phone: English as it is written in the United States, from the data of the
// Unicode Common Locale Data Repository.
package libcore.icu;

import java.math.*;
import java.text.*;
import java.util.*;

final class ICU$Native {
  static String getBestDateTimePatternNative(String skeleton, String locale) {
    // The parts that are asked for, in the order that English has them.
    String day = part(skeleton, "E", "c");
    String month = part(skeleton, "M", "L");
    String date = part(skeleton, "d", "d");
    String year = part(skeleton, "y", "Y");
    String hour = part(skeleton, "hH", "kK");
    if (skeleton.indexOf('j') >= 0) hour = "h";
    String minute = part(skeleton, "m", "m");
    String second = part(skeleton, "s", "s");
    StringBuilder b = new StringBuilder();
    if (month.length() > 2) {
      if (day.length() > 0) b.append(day).append(", ");
      b.append(month);
      if (date.length() > 0) b.append(' ').append(date);
      if (year.length() > 0) b.append(date.length() > 0 ? ", " : " ").append(year);
    } else {
      if (day.length() > 0) b.append(day);
      if (month.length() > 0) b.append(b.length() > 0 ? ", " : "").append(month);
      if (date.length() > 0) b.append(month.length() > 0 ? "/" : b.length() > 0 ? " " : "").append(date);
      if (year.length() > 0) b.append(month.length() > 0 ? "/" : "").append(year);
    }
    if (hour.length() > 0) {
      if (b.length() > 0) b.append(", ");
      b.append(hour);
      if (minute.length() > 0) b.append(":mm");
      if (second.length() > 0) b.append(":ss");
      if (hour.charAt(0) == 'h' || hour.charAt(0) == 'K') b.append(" a");
    } else if (minute.length() > 0) b.append(second.length() > 0 ? "mm:ss" : minute);
    return b.toString();
  }
  private static String part(String s, String a, String b) {
    StringBuilder r = new StringBuilder();
    for (int i = 0; i < s.length(); i++) if (a.indexOf(s.charAt(i)) >= 0 || b.indexOf(s.charAt(i)) >= 0) r.append(s.charAt(i));
    return r.toString();
  }
  static String getCldrVersion() { return "23.0"; }
  static String getIcuVersion() { return "51.1"; }
  static String getUnicodeVersion() { return "6.2"; }
  static String toLowerCase(String s, String locale) { char[] c = s.toCharArray(); for (int i = 0; i < c.length; i++) c[i] = Character.toLowerCase(c[i]); return new String(c); }
  static String toUpperCase(String s, String locale) { char[] c = s.toCharArray(); for (int i = 0; i < c.length; i++) c[i] = Character.toUpperCase(c[i]); return new String(c); }
  private static String[] one() { return new String[] { "en", "en_US" }; }
  static String[] getAvailableBreakIteratorLocalesNative() { return one(); }
  static String[] getAvailableCalendarLocalesNative() { return one(); }
  static String[] getAvailableCollatorLocalesNative() { return one(); }
  static String[] getAvailableDateFormatLocalesNative() { return one(); }
  static String[] getAvailableLocalesNative() { return one(); }
  static String[] getAvailableNumberFormatLocalesNative() { return one(); }
  private static final String CURRENCIES = "AUD A$ Australian Dollar 2;CAD CA$ Canadian Dollar 2;CHF CHF Swiss Franc 2;CNY CN\u00a5 Chinese Yuan 2;EUR \u20ac Euro 2;GBP \u00a3 British Pound Sterling 2;JPY \u00a5 Japanese Yen 0;USD $ US Dollar 2;XXX \u00a4 Unknown Currency 2;";
  private static String currency(String code, int what) {
    int at = (";" + CURRENCIES).indexOf(";" + code + " ");
    if (at < 0) return null;
    String s = CURRENCIES.substring(at, CURRENCIES.indexOf(';', at));
    int space = s.indexOf(' ', 4);
    return what == 0 ? s.substring(4, space) : what == 1 ? s.substring(space + 1, s.length() - 2) : s.substring(s.length() - 1);
  }
  static String[] getAvailableCurrencyCodes() { return new String[] { "AUD", "CAD", "CHF", "CNY", "EUR", "GBP", "JPY", "USD" }; }
  static String getCurrencyCode(String country) { return country.equals("US") ? "USD" : country.equals("GB") ? "GBP" : country.equals("JP") ? "JPY" : country.equals("CA") ? "CAD" : country.equals("AU") ? "AUD" : country.equals("CN") ? "CNY" : country.equals("CH") ? "CHF" : " DE FR IT ES NL BE AT FI IE PT GR ".indexOf(" " + country + " ") >= 0 ? "EUR" : null; }
  static String getCurrencyDisplayName(String locale, String code) { String s = currency(code, 1); return s == null ? code : s; }
  static int getCurrencyFractionDigits(String code) { String s = currency(code, 2); return s == null ? 2 : Integer.parseInt(s); }
  static String getCurrencySymbol(String locale, String code) { String s = currency(code, 0); return s == null ? code : s; }
  private static final String LANGUAGES = "de German;en English;es Spanish;fr French;it Italian;ja Japanese;ko Korean;nl Dutch;pl Polish;pt Portuguese;ru Russian;zh Chinese;";
  private static final String COUNTRIES = "AT Austria;AU Australia;BR Brazil;CA Canada;CH Switzerland;CN China;DE Germany;ES Spain;FR France;GB United Kingdom;IT Italy;JP Japan;KR South Korea;NL Netherlands;PL Poland;RU Russia;TW Taiwan;US United States;";
  private static String named(String all, String code) {
    int at = (";" + all).indexOf(";" + code + " ");
    return code.length() != 2 || at < 0 ? code : all.substring(at + 3, all.indexOf(';', at));
  }
  static String getDisplayCountryNative(String country, String locale) { int at = country.indexOf('_'); return named(COUNTRIES, at < 0 ? country : country.substring(at + 1)); }
  static String getDisplayLanguageNative(String language, String locale) { int at = language.indexOf('_'); return named(LANGUAGES, at < 0 ? language : language.substring(0, at)); }
  static String getDisplayVariantNative(String variant, String locale) { return variant; }
  static String getISO3CountryNative(String locale) { return locale.endsWith("US") ? "USA" : ""; }
  static String getISO3LanguageNative(String locale) { return locale.startsWith("en") ? "eng" : ""; }
  static String addLikelySubtags(String locale) { return locale; }
  static String getScript(String locale) { return "Latn"; }
  static String[] getISOLanguagesNative() { return codes(LANGUAGES); }
  static String[] getISOCountriesNative() { return codes(COUNTRIES); }
  private static String[] codes(String all) {
    ArrayList r = new ArrayList();
    for (int at = 0; at < all.length(); at = all.indexOf(';', at) + 1) r.add(all.substring(at, at + 2));
    return (String[]) r.toArray(new String[r.size()]);
  }
  static boolean initLocaleDataNative(String locale, LocaleData d) {
    d.firstDayOfWeek = Integer.valueOf(1);
    d.minimalDaysInFirstWeek = Integer.valueOf(1);
    d.amPm = new String[] { "AM", "PM" };
    d.eras = new String[] { "BC", "AD" };
    d.longMonthNames = new String[] { "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December" };
    d.shortMonthNames = new String[] { "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec" };
    d.tinyMonthNames = new String[] { "J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D" };
    d.longStandAloneMonthNames = d.longMonthNames;
    d.shortStandAloneMonthNames = d.shortMonthNames;
    d.tinyStandAloneMonthNames = d.tinyMonthNames;
    d.longWeekdayNames = new String[] { "", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday" };
    d.shortWeekdayNames = new String[] { "", "Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat" };
    d.tinyWeekdayNames = new String[] { "", "S", "M", "T", "W", "T", "F", "S" };
    d.longStandAloneWeekdayNames = d.longWeekdayNames;
    d.shortStandAloneWeekdayNames = d.shortWeekdayNames;
    d.tinyStandAloneWeekdayNames = d.tinyWeekdayNames;
    d.yesterday = "Yesterday";
    d.today = "Today";
    d.tomorrow = "Tomorrow";
    d.fullTimeFormat = "h:mm:ss a zzzz";
    d.longTimeFormat = "h:mm:ss a z";
    d.mediumTimeFormat = "h:mm:ss a";
    d.shortTimeFormat = "h:mm a";
    d.fullDateFormat = "EEEE, MMMM d, y";
    d.longDateFormat = "MMMM d, y";
    d.mediumDateFormat = "MMM d, y";
    d.shortDateFormat = "M/d/yy";
    d.zeroDigit = '0';
    d.decimalSeparator = '.';
    d.groupingSeparator = ',';
    d.patternSeparator = ';';
    d.percent = '%';
    d.perMill = '\u2030';
    d.monetarySeparator = '.';
    d.minusSign = '-';
    d.exponentSeparator = "E";
    d.infinity = "\u221e";
    d.NaN = "NaN";
    d.currencySymbol = "$";
    d.internationalCurrencySymbol = "USD";
    d.numberPattern = "#,##0.###";
    d.integerPattern = "#,##0";
    d.currencyPattern = "\u00a4#,##0.00;(\u00a4#,##0.00)";
    d.percentPattern = "#,##0%";
    return true;
  }
}

final class NativeConverter$Native {
  static java.nio.charset.Charset charsetForName(String s) { return ugm.Coding.named(s); }
  static String[] getAvailableCharsetNames() { return ugm.Coding.names(); }
}
final class NativePluralRules$Native {
  static long forLocaleImpl(String s) { return 1L; }
  static int quantityForIntImpl(long rules, int v) { return v == 1 ? 1 : 5; }
}
final class TimeZoneNames$Native {
  static void fillZoneStrings(String locale, String[][] all) { for (String[] z : all) for (int i = 1; i < z.length; i++) if (z[i] == null) z[i] = z[0]; }
}

// Texts in the order of a dictionary: first by their letters, then by their marks, then small ones before capitals.
final class NativeCollation$Native {
  static long openCollator(String locale) { return 1L; }
  static long openCollatorFromRules(String rules, int a, int b) { return 1L; }
  static long safeClone(long c) { return c; }
  static int getAttribute(long c, int what) { return 2; }
  static void setAttribute(long c, int what, int v) {}
  static String getRules(long c) { return ""; }
  static int compare(long c, String a, String b) {
    int n = Math.min(a.length(), b.length());
    for (int i = 0; i < n; i++) {
      int x = weight(a.charAt(i));
      int y = weight(b.charAt(i));
      if (x != y) return x < y ? -1 : 1;
    }
    if (a.length() != b.length()) return a.length() < b.length() ? -1 : 1;
    for (int i = 0; i < n; i++) if (a.charAt(i) != b.charAt(i)) return Character.isLowerCase(a.charAt(i)) ? -1 : 1;
    return 0;
  }
  private static int weight(char c) { return Character.isLetter(c) ? 0x20000 + Character.toLowerCase(c) : Character.isDigit(c) ? 0x10000 + c : c; }
  static byte[] getSortKey(long c, String s) {
    byte[] b = new byte[s.length() * 3];
    for (int i = 0; i < s.length(); i++) { int w = weight(s.charAt(i)); b[i * 3] = (byte) (w >> 16); b[i * 3 + 1] = (byte) (w >> 8); b[i * 3 + 2] = (byte) w; }
    return b;
  }
}

// Where a text can be parted: characters, words, lines and sentences (Unicode Standard Annexes 14 and 29, for texts of letters,
// spaces and signs).
public final class NativeBreakIterator implements Cloneable {
  private static final int CHARACTER = 0, WORD = 1, LINE = 2, SENTENCE = 3;
  private final int kind;
  private String text = "";
  private CharacterIterator given = new StringCharacterIterator("");
  private int at;
  private NativeBreakIterator(int k) { kind = k; }
  public static NativeBreakIterator getCharacterInstance(Locale l) { return new NativeBreakIterator(CHARACTER); }
  public static NativeBreakIterator getWordInstance(Locale l) { return new NativeBreakIterator(WORD); }
  public static NativeBreakIterator getLineInstance(Locale l) { return new NativeBreakIterator(LINE); }
  public static NativeBreakIterator getSentenceInstance(Locale l) { return new NativeBreakIterator(SENTENCE); }
  public Object clone() { try { return super.clone(); } catch (CloneNotSupportedException e) { throw new AssertionError(e); } }
  public int current() { return at; }
  public int first() { return at = 0; }
  public int last() { return at = text.length(); }
  public int next() { return following(at); }
  public int next(int n) {
    int r = at;
    for (; n > 0 && r >= 0; n--) r = next();
    for (; n < 0 && r >= 0; n++) r = previous();
    return r;
  }
  public int previous() { return preceding(at); }
  public int following(int from) {
    for (int i = from + 1; i <= text.length(); i++) if (parts(i)) return at = i;
    return -1;
  }
  public int preceding(int from) {
    for (int i = from - 1; i >= 0; i--) if (parts(i)) return at = i;
    return -1;
  }
  public boolean isBoundary(int i) { return parts(i); }
  public CharacterIterator getText() { return given; }
  public boolean hasText() { return text != null; }
  public void setText(CharacterIterator t) {
    StringBuilder b = new StringBuilder();
    for (char c = t.first(); c != CharacterIterator.DONE; c = t.next()) b.append(c);
    t.first();
    text = b.toString();
    given = t;
    at = 0;
  }
  public void setText(String s) { setText(new StringCharacterIterator(s)); }
  private static boolean mark(char c) { int t = Character.getType(c); return t >= 6 && t <= 8 || c >= 0xdc00 && c < 0xe000 || c == 0x200d; }
  private static boolean word(char c) { return Character.isLetterOrDigit(c) || c == '_'; }
  private static boolean wide(char c) { return c >= 0x2e80 && c < 0xa000 || c >= 0xac00 && c < 0xd7a4 || c >= 0xff00 && c < 0xfff0; }
  private boolean parts(int i) {
    if (i == 0 || i == text.length()) return true;
    char a = text.charAt(i - 1);
    char b = text.charAt(i);
    if (a == '\r' && b == '\n' || mark(b)) return false;
    if (kind == CHARACTER) return true;
    char before = i > 1 ? text.charAt(i - 2) : ' ';
    char after = i + 1 < text.length() ? text.charAt(i + 1) : ' ';
    if (kind == WORD) {
      if (wide(a) || wide(b)) return true;
      if (word(a) && word(b)) return false;
      if ((b == '\'' || b == '.' || b == '\u2019') && Character.isLetter(a) && Character.isLetter(after)) return false;
      if ((a == '\'' || a == '.' || a == '\u2019') && Character.isLetter(before) && Character.isLetter(b)) return false;
      if ((b == ',' || b == '.') && Character.isDigit(a) && Character.isDigit(after) || (a == ',' || a == '.') && Character.isDigit(before) && Character.isDigit(b)) return false;
      return true;
    }
    if (a == '\n' || a == '\r' || a == '\u2028' || a == '\u2029') return true;
    if (kind == LINE) {
      if (b == ' ' || b == '\n' || b == '\r' || b == '\u00a0' || a == '\u00a0') return false;
      if (a == ' ' || a == '\t') return true;
      if (a == '-' || a == '\u2010' || a == '\u2013') return !Character.isDigit(b) && b != a && Character.isLetterOrDigit(b);
      if (wide(a) && "\u3001\u3002\uff0c\uff0e\uff01\uff1f\uff09\u300d\u300f\u3011".indexOf(b) < 0 && "\uff08\u300c\u300e\u3010".indexOf(a) < 0 || wide(b) && Character.isLetterOrDigit(a) && Character.isLetter(b)) return true;
      return a == '/' && Character.isLetter(b) || a == '\u2014' || b == '\u2014';
    }
    if (a != ' ') return false;
    int j = i - 1;
    while (j > 0 && text.charAt(j) == ' ') j--;
    return "?!".indexOf(text.charAt(j)) >= 0 || text.charAt(j) == '.' && !Character.isLowerCase(b);
  }
}

// Numbers as texts by a pattern (java.text.DecimalFormat).
public final class NativeDecimalFormat implements Cloneable {
  private char zero, decimal, grouping, minus, percent, perMill, money;
  private String infinity, nan, currency, currencyCode, exponent;
  private int mostWhole, leastWhole = 1, mostParts, leastParts, group, multiplier = 1, exponentDigits;
  private boolean grouped, pointAlways, scientific, signed, isMoney, integerOnly, big;
  private String before = "", behind = "", minusBefore, minusBehind;
  private RoundingMode rounding = RoundingMode.HALF_EVEN;
  private String pattern;

  public NativeDecimalFormat(String p, DecimalFormatSymbols s) { setDecimalFormatSymbols(s); applyPattern(p); }
  public NativeDecimalFormat(String p, LocaleData d) { setDecimalFormatSymbols(d); applyPattern(p); }
  public synchronized void close() {}
  public Object clone() { try { return super.clone(); } catch (CloneNotSupportedException e) { throw new AssertionError(e); } }
  public boolean equals(Object o) { return o instanceof NativeDecimalFormat && ((NativeDecimalFormat) o).toPattern().equals(toPattern()) && ((NativeDecimalFormat) o).multiplier == multiplier; }
  public void setDecimalFormatSymbols(DecimalFormatSymbols s) {
    zero = s.getZeroDigit(); decimal = s.getDecimalSeparator(); grouping = s.getGroupingSeparator(); minus = s.getMinusSign(); percent = s.getPercent(); perMill = s.getPerMill(); money = s.getMonetaryDecimalSeparator();
    infinity = s.getInfinity(); nan = s.getNaN(); currency = s.getCurrencySymbol(); currencyCode = s.getInternationalCurrencySymbol(); exponent = s.getExponentSeparator();
  }
  public void setDecimalFormatSymbols(LocaleData d) {
    zero = d.zeroDigit; decimal = d.decimalSeparator; grouping = d.groupingSeparator; minus = d.minusSign; percent = d.percent; perMill = d.perMill; money = d.monetarySeparator;
    infinity = d.infinity; nan = d.NaN; currency = d.currencySymbol; currencyCode = d.internationalCurrencySymbol; exponent = d.exponentSeparator;
  }
  public void applyLocalizedPattern(String p) { applyPattern(p); }
  public void applyPattern(String p) {
    if (p == null) throw new NullPointerException("pattern == null");
    pattern = p;
    multiplier = 1;
    isMoney = signed = false;
    minusBefore = minusBehind = null;
    int at = half(p, 0, true);
    if (at < p.length() && p.charAt(at) == ';') half(p, at + 1, false);
  }
  private String fixed;  // what stands before or behind the number
  private int fixes(String p, int at) {
    StringBuilder b = new StringBuilder();
    boolean quoted = false;
    for (; at < p.length(); at++) {
      char c = p.charAt(at);
      if (c == '\'') {
        if (at + 1 < p.length() && p.charAt(at + 1) == '\'') { b.append('\''); at++; } else quoted = !quoted;
        continue;
      }
      if (!quoted) {
        if ("#0123456789,.;@".indexOf(c) >= 0) break;
        if (c == '%') { multiplier = 100; b.append(percent); continue; }
        if (c == '\u2030') { multiplier = 1000; b.append(perMill); continue; }
        if (c == '\u00a4') { isMoney = true; if (at + 1 < p.length() && p.charAt(at + 1) == '\u00a4') { at++; b.append(currencyCode); } else b.append('\u00a4'); continue; }
        if (c == '-') { b.append(minus); continue; }
      }
      b.append(c);
    }
    if (quoted) throw new IllegalArgumentException("Malformed pattern: " + p);
    fixed = b.toString();
    return at;
  }
  private int half(String p, int at, boolean first) {
    at = fixes(p, at);
    if (first) before = fixed; else minusBefore = fixed;
    int whole = 0, zeros = 0, sinceComma = -1, parts = 0, partZeros = 0, digits = 0;
    boolean point = false;
    for (; at < p.length(); at++) {
      char c = p.charAt(at);
      if (c == '#' || c >= '0' && c <= '9') {
        digits++;
        if (point) { parts++; if (c != '#') partZeros++; } else { whole++; if (c != '#') zeros++; if (sinceComma >= 0) sinceComma++; }
      } else if (c == ',' && !point) sinceComma = 0;
      else if (c == '.' && !point) point = true;
      else break;
    }
    int e = 0;
    if (at < p.length() && p.charAt(at) == 'E') { at++; if (at < p.length() && p.charAt(at) == '+') { at++; if (first) signed = true; } while (at < p.length() && p.charAt(at) == '0') { at++; e++; } if (e == 0) throw new IllegalArgumentException("Malformed exponent"); }
    if (first) {
      if (zeros == 0 && partZeros == 0 && whole > 0 && point) zeros = 1;
      leastWhole = zeros;
      mostWhole = e > 0 ? whole : 0x7fffffff;
      mostParts = parts;
      leastParts = partZeros;
      grouped = sinceComma > 0;
      group = grouped ? sinceComma : 0;
      pointAlways = point && parts == 0;
      scientific = e > 0;
      exponentDigits = e;
    }
    at = fixes(p, at);
    if (first) behind = fixed; else minusBehind = fixed;
    return at;
  }
  private String filled(String s) { return s.replace("\u00a4", currency); }

  public char[] formatBigDecimal(BigDecimal v, FieldPosition f) { return text(v, v.signum() < 0, f); }
  public char[] formatBigInteger(BigInteger v, FieldPosition f) { return text(new BigDecimal(v), v.signum() < 0, f); }
  public char[] formatLong(long v, FieldPosition f) { return text(BigDecimal.valueOf(v), v < 0, f); }
  public char[] formatDouble(double v, FieldPosition f) {
    if (v != v) return nan.toCharArray();
    boolean less = v < 0 || v == 0 && 1 / v < 0;
    if (Double.isInfinite(v)) return ((less ? negative(true) : filled(before)) + infinity + (less ? negative(false) : filled(behind))).toCharArray();
    return text(new BigDecimal(Double.toString(v)), less, f);
  }
  private String negative(boolean front) {
    if (minusBefore == null) return front ? minus + filled(before) : filled(behind);
    return filled(front ? minusBefore : minusBehind);
  }
  private char[] text(BigDecimal v, boolean less, FieldPosition f) {
    v = v.abs();
    if (multiplier != 1) v = v.multiply(BigDecimal.valueOf(multiplier));
    StringBuilder b = new StringBuilder();
    b.append(less ? negative(true) : filled(before));
    int from = b.length();
    int tens = 0;
    if (scientific) {
      if (v.signum() != 0) {
        int size = v.precision() - v.scale();
        int whole = Math.max(1, leastWhole);
        tens = mostWhole > leastWhole && mostWhole > 1 ? floor(size - 1, mostWhole) * mostWhole : size - whole;
        v = v.movePointLeft(tens);
      }
    }
    int parts = scientific && mostWhole > leastWhole && mostWhole > 1 ? Math.max(0, leastWhole + mostParts - Math.max(1, v.precision() - v.scale())) : mostParts;
    if (v.scale() > parts) v = v.setScale(parts, less && rounding == RoundingMode.CEILING ? RoundingMode.DOWN : less && rounding == RoundingMode.FLOOR ? RoundingMode.UP : rounding);
    if (scientific && mostWhole <= Math.max(1, leastWhole) && v.precision() - v.scale() > Math.max(1, leastWhole) && v.signum() != 0) { v = v.movePointLeft(1).setScale(parts); tens++; }
    String s = v.toPlainString();
    int dot = s.indexOf('.');
    String whole = dot < 0 ? s : s.substring(0, dot);
    String rest = dot < 0 ? "" : s.substring(dot + 1);
    int n = rest.length();
    while (n > leastParts && rest.charAt(n - 1) == '0') n--;
    rest = rest.substring(0, n);
    while (rest.length() < leastParts) rest += "0";
    if (whole.equals("0")) whole = "";
    while (whole.length() < leastWhole) whole = "0" + whole;
    if (!scientific && whole.length() > mostWhole) whole = whole.substring(whole.length() - mostWhole);
    if (whole.length() == 0 && rest.length() == 0) whole = "0";
    for (int i = 0; i < whole.length(); i++) {
      b.append((char) (whole.charAt(i) - '0' + zero));
      int left = whole.length() - 1 - i;
      if (grouped && group > 0 && !scientific && left > 0 && left % group == 0) b.append(grouping);
    }
    if (f != null && f.getField() == NumberFormat.INTEGER_FIELD) { f.setBeginIndex(from); f.setEndIndex(b.length()); }
    if (rest.length() > 0 || pointAlways) b.append(isMoney ? money : decimal);
    int start = b.length();
    for (int i = 0; i < rest.length(); i++) b.append((char) (rest.charAt(i) - '0' + zero));
    if (f != null && f.getField() == NumberFormat.FRACTION_FIELD) { f.setBeginIndex(start); f.setEndIndex(b.length()); }
    if (scientific) {
      b.append(exponent);
      if (tens < 0) b.append(minus); else if (signed) b.append('+');
      String e = Integer.toString(Math.abs(tens));
      for (int i = e.length(); i < exponentDigits; i++) b.append(zero);
      for (int i = 0; i < e.length(); i++) b.append((char) (e.charAt(i) - '0' + zero));
    }
    b.append(less ? negative(false) : filled(behind));
    return b.toString().toCharArray();
  }
  private static int floor(int a, int b) { return a >= 0 ? a / b : -((b - 1 - a) / b); }
  public AttributedCharacterIterator formatToCharacterIterator(Object v) {
    if (v == null) throw new NullPointerException("object == null");
    Number n = (Number) v;
    char[] c = v instanceof BigDecimal ? formatBigDecimal((BigDecimal) v, null) : v instanceof Double || v instanceof Float ? formatDouble(n.doubleValue(), null) : formatLong(n.longValue(), null);
    return new AttributedString(new String(c)).getIterator();
  }
  public String toLocalizedPattern() { return toPattern(); }
  public String toPattern() {
    StringBuilder b = new StringBuilder();
    b.append(before);
    int whole = scientific ? Math.max(mostWhole, leastWhole) : Math.max(leastWhole, grouped ? group + 1 : 1);
    for (int i = whole; i > 0; i--) {
      b.append(i <= leastWhole ? '0' : '#');
      if (grouped && i > 1 && (i - 1) % group == 0) b.append(',');
    }
    if (mostParts > 0 || pointAlways) b.append('.');
    for (int i = 0; i < mostParts && i < 340; i++) b.append(i < leastParts ? '0' : '#');
    if (scientific) { b.append(signed ? "E+" : "E"); for (int i = 0; i < exponentDigits; i++) b.append('0'); }
    b.append(behind);
    if (minusBefore != null) b.append(';').append(minusBefore).append(b.substring(before.length(), b.length() - behind.length() - minusBefore.length() - 1)).append(minusBehind);
    return b.toString();
  }
  public Number parse(String s, ParsePosition at) {
    int i = at.getIndex();
    boolean less = false;
    String plus = filled(before);
    String front = negative(true);
    if (s.startsWith(front, i) && front.length() > plus.length() || !s.startsWith(plus, i)) {
      if (!s.startsWith(front, i)) { at.setErrorIndex(i); return null; }
      less = true;
      i += front.length();
    } else i += plus.length();
    if (s.startsWith(infinity, i)) { at.setIndex(i + infinity.length()); return Double.valueOf(less ? -1.0 / 0.0 : 1.0 / 0.0); }
    if (s.startsWith(nan, i)) { at.setIndex(i + nan.length()); return Double.valueOf(0.0 / 0.0); }
    StringBuilder b = new StringBuilder();
    boolean point = false;
    int digits = 0;
    for (; i < s.length(); i++) {
      char c = s.charAt(i);
      int d = Character.digit(c, 10);
      if (d >= 0) { b.append((char) ('0' + d)); digits++; } else if (c == (isMoney ? money : decimal) && !point && !integerOnly) { point = true; b.append('.'); } else if (c == grouping && grouped && !point && digits > 0 && i + 1 < s.length() && Character.isDigit(s.charAt(i + 1))) continue;
      else if (digits > 0 && s.startsWith(exponent, i) && i + exponent.length() < s.length() && (Character.isDigit(s.charAt(i + exponent.length())) || s.charAt(i + exponent.length()) == minus && i + exponent.length() + 1 < s.length() && Character.isDigit(s.charAt(i + exponent.length() + 1)))) {
        b.append('E');
        i += exponent.length();
        if (s.charAt(i) == minus) { b.append('-'); i++; }
        while (i < s.length() && Character.isDigit(s.charAt(i))) b.append((char) ('0' + Character.digit(s.charAt(i++), 10)));
        break;
      } else break;
    }
    if (digits == 0) { at.setErrorIndex(at.getIndex()); return null; }
    String last = less ? negative(false) : filled(behind);
    if (!s.startsWith(last, i)) { at.setErrorIndex(i); return null; }
    at.setIndex(i + last.length());
    BigDecimal v = new BigDecimal(b.charAt(b.length() - 1) == '.' ? b + "0" : b.charAt(0) == '.' ? "0" + b : b.toString());
    if (multiplier != 1) v = v.divide(BigDecimal.valueOf(multiplier), Math.max(20, v.scale() + 3), RoundingMode.HALF_EVEN);
    if (less) v = v.negate();
    if (big) return v;
    if (less && v.signum() == 0) return Double.valueOf(-0.0);
    BigDecimal t = v.signum() == 0 ? BigDecimal.ZERO : v.stripTrailingZeros();
    if (t.scale() <= 0 && t.toBigInteger().bitLength() < 64) return Long.valueOf(t.longValue());
    return Double.valueOf(v.doubleValue());
  }
  public int getMaximumFractionDigits() { return mostParts; }
  public int getMaximumIntegerDigits() { return mostWhole; }
  public int getMinimumFractionDigits() { return leastParts; }
  public int getMinimumIntegerDigits() { return leastWhole; }
  public int getGroupingSize() { return group; }
  public int getMultiplier() { return multiplier; }
  public String getNegativePrefix() { return negative(true); }
  public String getNegativeSuffix() { return negative(false); }
  public String getPositivePrefix() { return filled(before); }
  public String getPositiveSuffix() { return filled(behind); }
  public boolean isDecimalSeparatorAlwaysShown() { return pointAlways; }
  public boolean isParseBigDecimal() { return big; }
  public boolean isParseIntegerOnly() { return integerOnly; }
  public boolean isGroupingUsed() { return grouped; }
  public void setDecimalSeparatorAlwaysShown(boolean v) { pointAlways = v; }
  public void setCurrency(Currency c) { currencyCode = c.getCurrencyCode(); currency = c.getSymbol(); }
  public void setGroupingSize(int v) { group = v; }
  public void setGroupingUsed(boolean v) { grouped = v; if (v && group == 0) group = 3; }
  public void setMaximumFractionDigits(int v) { mostParts = v; if (leastParts > v) leastParts = v; }
  public void setMaximumIntegerDigits(int v) { mostWhole = v; if (leastWhole > v) leastWhole = v; }
  public void setMinimumFractionDigits(int v) { leastParts = v; if (mostParts < v) mostParts = v; }
  public void setMinimumIntegerDigits(int v) { leastWhole = v; if (mostWhole < v) mostWhole = v; }
  public void setMultiplier(int v) { multiplier = v; }
  public void setNegativePrefix(String s) { if (minusBehind == null) minusBehind = behind; minusBefore = s; }
  public void setNegativeSuffix(String s) { if (minusBefore == null) minusBefore = minus + before; minusBehind = s; }
  public void setPositivePrefix(String s) { before = s; }
  public void setPositiveSuffix(String s) { behind = s; }
  public void setParseBigDecimal(boolean v) { big = v; }
  public void setParseIntegerOnly(boolean v) { integerOnly = v; }
  public void setRoundingMode(RoundingMode m, double increment) { rounding = m; }
}

// A time from one moment to another, in words: what both have in common is said once.
final class DateIntervalFormat$Native {
  static long createDateIntervalFormat(String skeleton, String locale, String zone) {
    SimpleDateFormat f = new SimpleDateFormat(ICU.getBestDateTimePattern(skeleton, locale), Locale.US);
    f.setTimeZone(TimeZone.getTimeZone(zone));
    return ugm.Handles.of(f);
  }
  static void destroyDateIntervalFormat(long p) { ugm.Handles.end((int) p); }
  static String formatDateInterval(long p, long from, long to) {
    SimpleDateFormat f = (SimpleDateFormat) ugm.Handles.at((int) p);
    String pattern = f.toPattern(), a = f.format(new Date(from)), b = f.format(new Date(to));
    if (a.equals(b)) return a;
    boolean hours = pattern.indexOf('h') >= 0 || pattern.indexOf('H') >= 0, dates = pattern.indexOf('d') >= 0;
    if (hours && !dates && pattern.indexOf('H') >= 0) return (a.length() < 5 ? "0" : "") + a + "\u2013" + (b.length() < 5 ? "0" : "") + b;
    if (hours || pattern.indexOf("MMM") < 0) return a + " \u2013 " + b;
    int year = pattern.indexOf('y');
    String of = new SimpleDateFormat("yyyy", Locale.US).format(new Date(from)), and = new SimpleDateFormat("yyyy", Locale.US).format(new Date(to));
    if (year < 0 && !of.equals(and)) { String s = dates ? ", " : " "; return a + s + of + " \u2013 " + b + s + and; }
    if (year >= 0) {
      String end = a.substring(a.lastIndexOf(' '));                    // the year and the space before it
      if (!b.endsWith(end)) return a + " \u2013 " + b;
      a = a.substring(0, a.length() - end.length());
      if (a.endsWith(",")) a = a.substring(0, a.length() - 1);
    }
    if (!dates) return a + "\u2013" + b;
    int month = a.indexOf(' ') + 1;
    return pattern.indexOf('E') < 0 && b.startsWith(a.substring(0, month)) ? a + "\u2013" + b.substring(month) : a + " \u2013 " + b;
  }
}
