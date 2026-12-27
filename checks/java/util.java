// The classes of java.util in the Connected Limited Device Configuration 1.1 (JSR 139) and the Mobile Information Device Profile
// 2.0 (JSR 118), which adds the timers.
package java.util;

public interface Enumeration { boolean hasMoreElements(); Object nextElement(); }
public class EmptyStackException extends RuntimeException { public EmptyStackException() {} }
public class NoSuchElementException extends RuntimeException { public NoSuchElementException() {} public NoSuchElementException(String s) { super(s); } }

public class Vector {
  protected Object[] elementData;
  protected int elementCount;
  protected int capacityIncrement;
  public Vector() { this(10, 0); }
  public Vector(int n) { this(n, 0); }
  public Vector(int n, int more) {
    if (n < 0) throw new IllegalArgumentException("Illegal Capacity: " + n);
    elementData = new Object[n];
    capacityIncrement = more;
  }
  private void room(int n) {
    if (n <= elementData.length) return;
    int size = capacityIncrement > 0 ? elementData.length + capacityIncrement : elementData.length * 2;
    Object[] o = new Object[size < n ? n : size];
    System.arraycopy(elementData, 0, o, 0, elementCount);
    elementData = o;
  }
  private void check(int i) { if (i < 0 || i >= elementCount) throw new ArrayIndexOutOfBoundsException(i < 0 ? "" + i : i + " >= " + elementCount); }
  public synchronized void copyInto(Object[] o) { System.arraycopy(elementData, 0, o, 0, elementCount); }
  public synchronized void trimToSize() {
    if (elementCount == elementData.length) return;
    Object[] o = new Object[elementCount];
    copyInto(o);
    elementData = o;
  }
  public synchronized void ensureCapacity(int n) { room(n); }
  public synchronized void setSize(int n) {
    if (n < 0) throw new ArrayIndexOutOfBoundsException(n);
    room(n);
    for (int i = n; i < elementCount; i++) elementData[i] = null;
    elementCount = n;
  }
  public int capacity() { return elementData.length; }
  public int size() { return elementCount; }
  public boolean isEmpty() { return elementCount == 0; }
  public synchronized Enumeration elements() { return new VectorElements(this); }
  public boolean contains(Object o) { return indexOf(o, 0) >= 0; }
  public int indexOf(Object o) { return indexOf(o, 0); }
  public synchronized int indexOf(Object o, int from) {
    for (int i = from; i < elementCount; i++) if (o == null ? elementData[i] == null : o.equals(elementData[i])) return i;
    return -1;
  }
  public int lastIndexOf(Object o) { return lastIndexOf(o, elementCount - 1); }
  public synchronized int lastIndexOf(Object o, int from) {
    if (from >= elementCount) throw new IndexOutOfBoundsException(from + " >= " + elementCount);
    for (int i = from; i >= 0; i--) if (o == null ? elementData[i] == null : o.equals(elementData[i])) return i;
    return -1;
  }
  public synchronized Object elementAt(int i) { check(i); return elementData[i]; }
  public synchronized Object firstElement() { if (elementCount == 0) throw new NoSuchElementException(); return elementData[0]; }
  public synchronized Object lastElement() { if (elementCount == 0) throw new NoSuchElementException(); return elementData[elementCount - 1]; }
  public synchronized void setElementAt(Object o, int i) { check(i); elementData[i] = o; }
  public synchronized void removeElementAt(int i) {
    check(i);
    System.arraycopy(elementData, i + 1, elementData, i, elementCount - i - 1);
    elementData[--elementCount] = null;
  }
  public synchronized void insertElementAt(Object o, int i) {
    if (i < 0 || i > elementCount) throw new ArrayIndexOutOfBoundsException(i + " > " + elementCount);
    room(elementCount + 1);
    System.arraycopy(elementData, i, elementData, i + 1, elementCount - i);
    elementData[i] = o;
    elementCount++;
  }
  public synchronized void addElement(Object o) { room(elementCount + 1); elementData[elementCount++] = o; }
  public synchronized boolean removeElement(Object o) {
    int i = indexOf(o, 0);
    if (i >= 0) removeElementAt(i);
    return i >= 0;
  }
  public synchronized void removeAllElements() { for (int i = 0; i < elementCount; i++) elementData[i] = null; elementCount = 0; }
  public synchronized String toString() {
    StringBuffer b = new StringBuffer("[");
    for (int i = 0; i < elementCount; i++) { if (i > 0) b.append(", "); b.append(String.valueOf(elementData[i])); }
    return b.append(']').toString();
  }
}
final class VectorElements implements Enumeration {
  private final Vector of;
  private int at;
  VectorElements(Vector v) { of = v; }
  public boolean hasMoreElements() { return at < of.size(); }
  public Object nextElement() {
    synchronized (of) { if (at < of.size()) return of.elementAt(at++); }
    throw new NoSuchElementException("Vector Enumeration");
  }
}
public class Stack extends Vector {
  public Stack() {}
  public Object push(Object o) { addElement(o); return o; }
  public synchronized Object pop() { Object o = peek(); removeElementAt(size() - 1); return o; }
  public synchronized Object peek() { if (size() == 0) throw new EmptyStackException(); return elementAt(size() - 1); }
  public boolean empty() { return size() == 0; }
  public synchronized int search(Object o) { int i = lastIndexOf(o); return i < 0 ? -1 : size() - i; }
}

final class HashtableEntry { int hash; Object key; Object value; HashtableEntry next; }
public class Hashtable {
  private HashtableEntry[] table;
  private int count;
  public Hashtable() { this(11); }
  public Hashtable(int n) {
    if (n < 0) throw new IllegalArgumentException("Illegal Capacity: " + n);
    table = new HashtableEntry[n == 0 ? 1 : n];
  }
  public int size() { return count; }
  public boolean isEmpty() { return count == 0; }
  public synchronized Enumeration keys() { return new HashtableElements(table, true); }
  public synchronized Enumeration elements() { return new HashtableElements(table, false); }
  public synchronized boolean contains(Object o) {
    if (o == null) throw new NullPointerException();
    for (int i = table.length - 1; i >= 0; i--) for (HashtableEntry e = table[i]; e != null; e = e.next) if (e.value.equals(o)) return true;
    return false;
  }
  private HashtableEntry find(Object key) {
    int h = key.hashCode();
    for (HashtableEntry e = table[(h & 0x7fffffff) % table.length]; e != null; e = e.next) if (e.hash == h && e.key.equals(key)) return e;
    return null;
  }
  public synchronized boolean containsKey(Object key) { return find(key) != null; }
  public synchronized Object get(Object key) { HashtableEntry e = find(key); return e == null ? null : e.value; }
  protected void rehash() {
    HashtableEntry[] old = table;
    table = new HashtableEntry[old.length * 2 + 1];
    for (int i = old.length - 1; i >= 0; i--) for (HashtableEntry e = old[i]; e != null;) {
      HashtableEntry next = e.next;
      int k = (e.hash & 0x7fffffff) % table.length;
      e.next = table[k];
      table[k] = e;
      e = next;
    }
  }
  public synchronized Object put(Object key, Object value) {
    if (value == null) throw new NullPointerException();
    HashtableEntry e = find(key);
    if (e != null) { Object was = e.value; e.value = value; return was; }
    if (count >= (int) ((long) table.length * 3 / 4)) rehash();
    e = new HashtableEntry();
    e.hash = key.hashCode();
    e.key = key;
    e.value = value;
    int k = (e.hash & 0x7fffffff) % table.length;
    e.next = table[k];
    table[k] = e;
    count++;
    return null;
  }
  public synchronized Object remove(Object key) {
    HashtableEntry e = find(key);
    if (e == null) return null;
    int k = (e.hash & 0x7fffffff) % table.length;
    if (table[k] == e) table[k] = e.next; else for (HashtableEntry f = table[k]; f != null; f = f.next) if (f.next == e) f.next = e.next;
    count--;
    return e.value;
  }
  public synchronized void clear() { for (int i = 0; i < table.length; i++) table[i] = null; count = 0; }
  public synchronized String toString() {
    StringBuffer b = new StringBuffer("{");
    Enumeration k = keys();
    for (int i = 0; k.hasMoreElements(); i++) { Object o = k.nextElement(); b.append(i > 0 ? ", " : "").append(o).append('=').append(get(o)); }
    return b.append('}').toString();
  }
}
final class HashtableElements implements Enumeration {
  private final HashtableEntry[] table;
  private final boolean keys;
  private int at;
  private HashtableEntry next;
  HashtableElements(HashtableEntry[] t, boolean k) { table = t; keys = k; at = t.length; }
  public boolean hasMoreElements() { while (next == null && at > 0) next = table[--at]; return next != null; }
  public Object nextElement() {
    if (!hasMoreElements()) throw new NoSuchElementException("Hashtable Enumerator");
    HashtableEntry e = next;
    next = e.next;
    return keys ? e.key : e.value;
  }
}

public class Random {
  private long seed;
  private static long made;
  public Random() { this(System.currentTimeMillis() + ++made * 181783497276652981L); }
  public Random(long s) { setSeed(s); }
  public synchronized void setSeed(long s) { seed = (s ^ 0x5DEECE66DL) & (1L << 48) - 1; }
  protected synchronized int next(int bits) {
    seed = seed * 0x5DEECE66DL + 0xBL & (1L << 48) - 1;
    return (int) (seed >>> 48 - bits);
  }
  public int nextInt() { return next(32); }
  public int nextInt(int n) {
    if (n <= 0) throw new IllegalArgumentException("bound must be positive");
    if ((n & -n) == n) return (int) ((long) n * next(31) >> 31);
    int bits;
    int v;
    do { bits = next(31); v = bits % n; } while (bits - v + (n - 1) < 0);
    return v;
  }
  public long nextLong() { return ((long) next(32) << 32) + next(32); }
  public boolean nextBoolean() { return next(1) != 0; }
  public float nextFloat() { return next(24) / (float) (1 << 24); }
  public double nextDouble() { return (((long) next(26) << 27) + next(27)) / (double) (1L << 53); }
}

public class Date {
  private long time;
  public Date() { time = System.currentTimeMillis(); }
  public Date(long t) { time = t; }
  public long getTime() { return time; }
  public void setTime(long t) { time = t; }
  public boolean equals(Object o) { return o instanceof Date && ((Date) o).time == time; }
  public int hashCode() { return (int) (time ^ time >>> 32); }
  public String toString() {
    Calendar c = Calendar.getInstance();
    c.setTime(this);
    int d = c.get(Calendar.DAY_OF_WEEK) * 3 - 3;
    int m = c.get(Calendar.MONTH) * 3;
    return "SunMonTueWedThuFriSat".substring(d, d + 3) + " " + "JanFebMarAprMayJunJulAugSepOctNovDec".substring(m, m + 3) + " " + two(c.get(Calendar.DAY_OF_MONTH)) + " " + two(c.get(Calendar.HOUR_OF_DAY)) + ":"
      + two(c.get(Calendar.MINUTE)) + ":" + two(c.get(Calendar.SECOND)) + " " + c.getTimeZone().getID() + " " + c.get(Calendar.YEAR);
  }
  private static String two(int v) { return v < 10 ? "0" + v : "" + v; }
}

// The phone's clock shows the time of the place where it is, and that place's time is all it knows: its zone is called GMT.
public abstract class TimeZone {
  public TimeZone() {}
  public abstract int getOffset(int era, int year, int month, int day, int weekday, int ms);
  public abstract int getRawOffset();
  public abstract boolean useDaylightTime();
  public String getID() { return null; }
  public static TimeZone getTimeZone(String id) {
    int ms = 0;
    if (id.startsWith("GMT") && id.length() > 4) {
      int colon = id.indexOf(':');
      try {
        String h = id.substring(4, colon < 0 ? id.length() : colon);
        int v = Integer.parseInt(h);
        ms = colon >= 0 ? v * 60 + Integer.parseInt(id.substring(colon + 1)) : h.length() > 2 ? v / 100 * 60 + v % 100 : v * 60;
        ms *= id.charAt(3) == '-' ? -60000 : 60000;
      } catch (NumberFormatException e) { ms = 0; }
    }
    return new FixedZone(ms == 0 ? "GMT" : id, ms);
  }
  public static TimeZone getDefault() { return new FixedZone("GMT", 0); }
  public static String[] getAvailableIDs() { return new String[] { "GMT", "UTC" }; }
}
final class FixedZone extends TimeZone {
  private final String id;
  private final int ms;
  FixedZone(String s, int m) { id = s; ms = m; }
  public int getOffset(int era, int year, int month, int day, int weekday, int t) { return ms; }
  public int getRawOffset() { return ms; }
  public boolean useDaylightTime() { return false; }
  public String getID() { return id; }
}

public abstract class Calendar {
  public static final int YEAR = 1, MONTH = 2, DATE = 5, DAY_OF_MONTH = 5, DAY_OF_YEAR = 6, DAY_OF_WEEK = 7, AM_PM = 9, HOUR = 10, HOUR_OF_DAY = 11, MINUTE = 12, SECOND = 13, MILLISECOND = 14;
  public static final int SUNDAY = 1, MONDAY = 2, TUESDAY = 3, WEDNESDAY = 4, THURSDAY = 5, FRIDAY = 6, SATURDAY = 7;
  public static final int JANUARY = 0, FEBRUARY = 1, MARCH = 2, APRIL = 3, MAY = 4, JUNE = 5, JULY = 6, AUGUST = 7, SEPTEMBER = 8, OCTOBER = 9, NOVEMBER = 10, DECEMBER = 11;
  public static final int AM = 0, PM = 1;
  protected Calendar() {}
  public final Date getTime() { return new Date(getTimeInMillis()); }
  public final void setTime(Date d) { setTimeInMillis(d.getTime()); }
  public static synchronized Calendar getInstance() { return getInstance(TimeZone.getDefault()); }
  public static synchronized Calendar getInstance(TimeZone z) { Calendar c = new Gregorian(z); c.setTimeInMillis(System.currentTimeMillis()); return c; }
  public abstract long getTimeInMillis();
  public abstract void setTimeInMillis(long t);
  public abstract int get(int field);
  public abstract void set(int field, int v);
  public abstract void setTimeZone(TimeZone z);
  public abstract TimeZone getTimeZone();
  public boolean before(Object o) { return o instanceof Calendar && getTimeInMillis() < ((Calendar) o).getTimeInMillis(); }
  public boolean after(Object o) { return o instanceof Calendar && getTimeInMillis() > ((Calendar) o).getTimeInMillis(); }
  public boolean equals(Object o) { return o instanceof Calendar && getTimeInMillis() == ((Calendar) o).getTimeInMillis(); }
  public int hashCode() { return (int) getTimeInMillis(); }
}
final class Gregorian extends Calendar {
  private long time;
  private TimeZone zone;
  Gregorian(TimeZone z) { zone = z; }
  public TimeZone getTimeZone() { return zone; }
  public void setTimeZone(TimeZone z) { zone = z; }
  public long getTimeInMillis() { return time; }
  public void setTimeInMillis(long t) { time = t; }
  private static long floor(long a, long b) { return a >= 0 ? a / b : -((b - 1 - a) / b); }
  // The day of a date, counted from 1 January 1970; months may be any number.
  private static long day(long year, long month, long date) {
    year += floor(month, 12);
    month -= floor(month, 12) * 12;
    long y = month < 2 ? year - 1 : year;
    long m = (month + 10) % 12; // from March on
    long era = floor(y, 400);
    long of = y - era * 400;
    return era * 146097 + of * 365 + of / 4 - of / 100 + (153 * m + 2) / 5 + date - 1 - 719468;
  }
  private int year;
  private int month;
  private int date;
  private void find() {
    long d = floor(time + zone.getRawOffset(), 86400000L) + 719468;
    long era = floor(d, 146097);
    long of = d - era * 146097;
    long y = (of - of / 1460 + of / 36524 - of / 146096) / 365;
    long n = of - (365 * y + y / 4 - y / 100);
    long m = (5 * n + 2) / 153;
    date = (int) (n - (153 * m + 2) / 5) + 1;
    month = (int) (m < 10 ? m + 2 : m - 10);
    year = (int) (y + era * 400) + (month < 2 ? 1 : 0);
  }
  public int get(int field) {
    find();
    long t = time + zone.getRawOffset();
    long d = floor(t, 86400000L);
    int ms = (int) (t - d * 86400000L);
    switch (field) {
      case YEAR: return year;
      case MONTH: return month;
      case DATE: return date;
      case DAY_OF_YEAR: return (int) (d - day(year, 0, 1)) + 1;
      case DAY_OF_WEEK: return (int) (d + 4 - floor(d + 4, 7) * 7) + 1;
      case AM_PM: return ms / 43200000;
      case HOUR: return ms / 3600000 % 12;
      case HOUR_OF_DAY: return ms / 3600000;
      case MINUTE: return ms / 60000 % 60;
      case SECOND: return ms / 1000 % 60;
      case MILLISECOND: return ms % 1000;
      default: throw new ArrayIndexOutOfBoundsException(field);
    }
  }
  public void set(int field, int v) {
    int was = get(field);
    long offset = zone.getRawOffset();
    long within = time + offset - floor(time + offset, 86400000L) * 86400000L;
    switch (field) {
      case YEAR: time = day(v, month, date) * 86400000L + within - offset; return;
      case MONTH: time = day(year, v, date) * 86400000L + within - offset; return;
      case DATE: case DAY_OF_YEAR: case DAY_OF_WEEK: time += (long) (v - was) * 86400000L; return;
      case AM_PM: time += (long) (v - was) * 43200000L; return;
      case HOUR: case HOUR_OF_DAY: time += (long) (v - was) * 3600000L; return;
      case MINUTE: time += (long) (v - was) * 60000L; return;
      case SECOND: time += (long) (v - was) * 1000L; return;
      default: time += v - was;
    }
  }
}

public abstract class TimerTask implements Runnable {
  long at;
  long every;  // 0: once
  boolean fixed;
  boolean known;
  boolean over;
  protected TimerTask() {}
  public abstract void run();
  public boolean cancel() { synchronized (this) { boolean b = known && !over; over = true; return b; } }
  public long scheduledExecutionTime() { return at; }
}
public class Timer {
  private final Vector tasks = new Vector();  // the soonest first; whoever holds its lock may change it
  private boolean over;
  public Timer() { new Thread(new TimerThread(this)).start(); }
  public Timer(boolean daemon) { this(); }
  public Timer(String name) { this(); }
  private void add(TimerTask t, long at, long every, boolean fixed) {
    if (at < 0 || every < 0) throw new IllegalArgumentException("Negative delay.");
    synchronized (tasks) {
      if (over) throw new IllegalStateException("Timer already cancelled.");
      synchronized (t) {
        if (t.known || t.over) throw new IllegalStateException("Task already scheduled or cancelled");
        t.known = true;
        t.at = at;
        t.every = every;
        t.fixed = fixed;
      }
      put(t);
      tasks.notify();
    }
  }
  private void put(TimerTask t) {
    int i = tasks.size();
    while (i > 0 && ((TimerTask) tasks.elementAt(i - 1)).at > t.at) i--;
    tasks.insertElementAt(t, i);
  }
  private static long in(long ms) { if (ms < 0) throw new IllegalArgumentException("Negative delay."); return System.currentTimeMillis() + ms; }
  private static long each(long ms) { if (ms <= 0) throw new IllegalArgumentException("Non-positive period."); return ms; }
  public void schedule(TimerTask t, long ms) { add(t, in(ms), 0, false); }
  public void schedule(TimerTask t, Date d) { add(t, d.getTime(), 0, false); }
  public void schedule(TimerTask t, long ms, long every) { add(t, in(ms), each(every), false); }
  public void schedule(TimerTask t, Date d, long every) { add(t, d.getTime(), each(every), false); }
  public void scheduleAtFixedRate(TimerTask t, long ms, long every) { add(t, in(ms), each(every), true); }
  public void scheduleAtFixedRate(TimerTask t, Date d, long every) { add(t, d.getTime(), each(every), true); }
  public void cancel() { synchronized (tasks) { over = true; tasks.removeAllElements(); tasks.notify(); } }
  void work() {
    for (;;) {
      TimerTask t = null;
      synchronized (tasks) {
        if (over) return;
        if (tasks.isEmpty()) { try { tasks.wait(); } catch (InterruptedException e) {} continue; }
        TimerTask next = (TimerTask) tasks.elementAt(0);
        long now = System.currentTimeMillis();
        if (next.at > now && !next.over) { try { tasks.wait(next.at - now); } catch (InterruptedException e) {} continue; }
        tasks.removeElementAt(0);
        if (next.over) continue;
        if (next.every == 0) next.over = true;
        t = next;
        if (t.every != 0) { // it is put back before it runs, so that it can be cancelled by itself
          long was = t.at;
          t.at = t.fixed ? was + t.every : now + t.every;
          put(t);
        }
      }
      t.run();
    }
  }
}
final class TimerThread implements Runnable {
  private final Timer of;
  TimerThread(Timer t) { of = t; }
  public void run() { of.work(); }
}
