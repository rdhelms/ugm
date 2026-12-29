// The rows and columns of an answer of a database.
package ugm;

import java.math.*;
import java.util.*;

public final class Rows {
  public final String name; private final int size;
  public final ArrayList rows = new ArrayList(); public int columns; private int used;
  public Rows(String name, int size) { this.name = name; this.size = size; }
  public static Rows of(int p) { return (Rows) Handles.at(p); }
  public void clear(int columns) { rows.clear(); used = 0; this.columns = columns; }
  public boolean add(Object[] row) {
    int n = 4 + 12 * row.length;
    for (int i = 0; i < row.length; i++) n += row[i] instanceof String ? ((String) row[i]).length() + 1 : row[i] instanceof byte[] ? ((byte[]) row[i]).length : 0;
    if (used + n > size) return false;
    used += n;
    rows.add(row);
    return true;
  }
  // As C's strtoll, strtod and printf("%g") do it.
  public static long whole(String s) {
    int i = 0, n = s.length(), base = 10;
    while (i < n && s.charAt(i) <= ' ') i++;
    boolean neg = i < n && s.charAt(i) == '-';
    if (i < n && (neg || s.charAt(i) == '+')) i++;
    if (i < n && s.charAt(i) == '0') { base = 8; if (i + 2 < n && (s.charAt(i + 1) | 32) == 'x' && Character.digit(s.charAt(i + 2), 16) >= 0) { base = 16; i += 2; } }
    long v = 0;
    for (int d; i < n && s.charAt(i) < 128 && (d = Character.digit(s.charAt(i), base)) >= 0; i++) {
      if (v > (Long.MAX_VALUE - d) / base) return neg ? Long.MIN_VALUE : Long.MAX_VALUE;
      v = v * base + d;
    }
    return neg ? -v : v;
  }
  public static double real(String s) {
    s = s.trim();
    int n = 0;
    boolean dot = false, digit = false;
    for (; n < s.length(); n++) {
      char c = s.charAt(n);
      if (c >= '0' && c <= '9') digit = true;
      else if (c == '.' && !dot) dot = true;
      else if ((c == '-' || c == '+') && n == 0) continue;
      else break;
    }
    if (!digit) return 0;
    if (n < s.length() && (s.charAt(n) | 32) == 'e') {
      int k = n + 1;
      if (k < s.length() && (s.charAt(k) == '-' || s.charAt(k) == '+')) k++;
      int from = k;
      while (k < s.length() && s.charAt(k) >= '0' && s.charAt(k) <= '9') k++;
      if (k > from) n = k;
    }
    return Double.parseDouble(s.substring(0, n));
  }
  public static String general(double v) {
    if (Double.isNaN(v)) return "nan";
    if (Double.isInfinite(v)) return v < 0 ? "-inf" : "inf";
    if (v == 0) return 1 / v < 0 ? "-0" : "0";
    BigDecimal d = new BigDecimal(v).round(new MathContext(6, RoundingMode.HALF_EVEN));
    int e = d.precision() - d.scale() - 1;
    String s = d.unscaledValue().abs().toString();
    while (s.length() > 1 && s.endsWith("0")) s = s.substring(0, s.length() - 1);
    StringBuilder o = new StringBuilder(v < 0 ? "-" : "");
    if (e < -4 || e >= 6) {
      o.append(s.charAt(0));
      if (s.length() > 1) o.append('.').append(s, 1, s.length());
      return o.append(e < 0 ? "e-" : "e+").append(Math.abs(e) < 10 ? "0" : "").append(Math.abs(e)).toString();
    }
    if (e < 0) { o.append("0."); for (int i = -1; i > e; i--) o.append('0'); return o.append(s).toString(); }
    for (int i = 0; i <= e || i < s.length(); i++) { if (i == e + 1) o.append('.'); o.append(i < s.length() ? s.charAt(i) : '0'); }
    return o.toString();
  }
}
