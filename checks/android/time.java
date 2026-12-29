package android.text.format;

import java.util.*;

final class Time$Native {
  private static Calendar of(Time t, boolean noSaving) {
    Calendar c = new GregorianCalendar(TimeZone.getTimeZone("GMT"));
    c.clear();
    c.set(t.year, t.month, t.monthDay, t.allDay ? 0 : t.hour, t.allDay ? 0 : t.minute, t.allDay ? 0 : t.second);
    return c;
  }
  private static void to(Time t, Calendar c) {
    t.year = c.get(Calendar.YEAR); t.month = c.get(Calendar.MONTH); t.monthDay = c.get(Calendar.DAY_OF_MONTH);
    t.hour = c.get(Calendar.HOUR_OF_DAY); t.minute = c.get(Calendar.MINUTE); t.second = c.get(Calendar.SECOND);
    t.weekDay = c.get(Calendar.DAY_OF_WEEK) - 1; t.yearDay = c.get(Calendar.DAY_OF_YEAR) - 1; t.isDst = 0; t.gmtoff = 0L;
  }
  static long normalize(Time t, boolean noSaving) { Calendar c = of(t, noSaving); long v = c.getTimeInMillis(); to(t, c); return v; }
  static long toMillis(Time t, boolean noSaving) { return of(t, noSaving).getTimeInMillis(); }
  static void set(Time t, long ms) { Calendar c = new GregorianCalendar(TimeZone.getTimeZone("GMT")); c.setTimeInMillis(ms); to(t, c); t.allDay = false; }
  static void setToNow(Time t) { set(t, System.currentTimeMillis()); }
  static void switchTimezone(Time t, String zone) { t.timezone = zone; }
  static int nativeCompare(Time a, Time b) { long x = toMillis(a, false), y = toMillis(b, false); return x < y ? -1 : x > y ? 1 : 0; }
  private static String two(int v) { return v < 10 ? "0" + v : Integer.toString(v); }
  static String format2445(Time t) { return t.year + two(t.month + 1) + two(t.monthDay) + (t.allDay ? "" : "T" + two(t.hour) + two(t.minute) + two(t.second)); }
  static String toString(Time t) { return format2445(t) + t.timezone + "(" + t.weekDay + "," + t.yearDay + "," + t.gmtoff + "," + t.isDst + "," + toMillis(t, false) / 1000L + ")"; }
  static String format1(Time t, String f) { // strftime of the language C
    StringBuilder b = new StringBuilder();
    String[] days = new java.text.DateFormatSymbols().getWeekdays();
    String[] months = new java.text.DateFormatSymbols().getMonths();
    for (int i = 0; i < f.length(); i++) {
      char c = f.charAt(i);
      if (c != '%' || i + 1 == f.length()) { b.append(c); continue; }
      c = f.charAt(++i);
      int h = t.hour % 12 == 0 ? 12 : t.hour % 12;
      switch (c) {
        case 'Y': b.append(t.year); break;
        case 'y': b.append(two(t.year % 100)); break;
        case 'm': b.append(two(t.month + 1)); break;
        case 'd': b.append(two(t.monthDay)); break;
        case 'e': b.append(t.monthDay < 10 ? " " : "").append(t.monthDay); break;
        case 'H': b.append(two(t.hour)); break;
        case 'k': b.append(t.hour < 10 ? " " : "").append(t.hour); break;
        case 'I': b.append(two(h)); break;
        case 'l': b.append(h < 10 ? " " : "").append(h); break;
        case 'M': b.append(two(t.minute)); break;
        case 'S': b.append(two(t.second)); break;
        case 'p': b.append(t.hour < 12 ? "AM" : "PM"); break;
        case 'P': b.append(t.hour < 12 ? "am" : "pm"); break;
        case 'A': b.append(days[t.weekDay + 1]); break;
        case 'a': b.append(days[t.weekDay + 1].substring(0, 3)); break;
        case 'B': b.append(months[t.month]); break;
        case 'b': case 'h': b.append(months[t.month].substring(0, 3)); break;
        case 'j': b.append(t.yearDay + 1); break;
        case 'T': b.append(two(t.hour)).append(':').append(two(t.minute)).append(':').append(two(t.second)); break;
        case 'R': b.append(two(t.hour)).append(':').append(two(t.minute)); break;
        case 'D': b.append(two(t.month + 1)).append('/').append(two(t.monthDay)).append('/').append(two(t.year % 100)); break;
        case 'F': b.append(t.year).append('-').append(two(t.month + 1)).append('-').append(two(t.monthDay)); break;
        case 'z': b.append("+0000"); break;
        case 'Z': b.append(t.timezone); break;
        case 'n': b.append('\n'); break;
        case 't': b.append('\t'); break;
        default: b.append(c);
      }
    }
    return b.toString();
  }
}
