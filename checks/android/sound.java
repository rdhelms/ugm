// The phone's sound: sixteen voices, and what reads the files that games keep sound in.
package ugm;

import java.util.*;

public final class Voice {
  @At(150) private static native void begin(int slot, short[] b, int moments, boolean two, int rate, int from, int turns, boolean ring);
  @At(151) private static native void loud(int slot, int left, int right, int rate);
  @At(152) private static native int fact(int slot, int what, int v);
  @At(153) private static native void end(int slot);
  private static final Voice[] ALL = new Voice[16];
  private static long numbers;
  public final int slot; private final int stream; private final long number; private final boolean ring; private float left, right; public final int weight;
  private Voice(int slot, int stream, boolean ring, float left, float right, int weight) { this.slot = slot; this.stream = stream; this.ring = ring; this.left = left; this.right = right; this.weight = weight; number = ++numbers; }
  // A voice for samples; one of a program's own effects makes room if all are taken.
  public static Voice begin(short[] b, int moments, int ears, int rate, int from, int turns, boolean ring, int stream, float left, float right, int weight) {
    synchronized (ALL) {
      int at = -1;
      for (int i = 0; i < 16 && at < 0; i++) if (ALL[i] == null || !ALL[i].lives()) at = i;
      if (at < 0) for (int i = 0; i < 16; i++) if (!ALL[i].ring && ALL[i].weight <= weight && (at < 0 || ALL[i].weight < ALL[at].weight || ALL[i].weight == ALL[at].weight && ALL[i].number < ALL[at].number)) at = i;
      if (at < 0) return null;
      Voice v = ALL[at] = new Voice(at, stream, ring, left, right, weight);
      end(at);
      v.loud(left, right, 0);
      begin(at, b, moments, ears == 2, rate, from, turns, ring);
      return v;
    }
  }
  private boolean mine() { return ALL[slot] == this; }
  public boolean lives() { return mine() && fact(slot, 0, 0) == 1; }
  public void loud(float l, float r, int rate) {
    left = Math.max(0, Math.min(1, l)); right = Math.max(0, Math.min(1, r));
    float s = Loudness.of(stream);
    if (mine()) loud(slot, (int) (left * s * 32768), (int) (right * s * 32768), rate);
  }
  public static void louder() { synchronized (ALL) { for (int i = 0; i < 16; i++) if (ALL[i] != null) ALL[i].loud(ALL[i].left, ALL[i].right, 0); } Song.louder(); }
  public int done() { return mine() ? fact(slot, 1, 0) : 0; }
  public void go(boolean on) { if (mine()) fact(slot, 3, on ? 1 : 0); }
  public void given(int moments) { if (mine()) fact(slot, 4, moments); }
  public int place() { return fact(slot, 2, 0); }
  public void place(int at) { if (mine()) fact(slot, 5, at); }
  public void turns(int n) { if (mine()) fact(slot, 6, n); }
  public static boolean any(int stream) { synchronized (ALL) { for (int i = 0; i < 16; i++) if (ALL[i] != null && (ALL[i].stream == stream || stream < 0) && ALL[i].lives()) return true; } return false; }
  public void end() { synchronized (ALL) { if (mine()) { end(slot); ALL[slot] = null; } } }
}

// A file of sound, read from its beginning to its end.
public abstract class Tune {
  @At(154) static native int begin(byte[] b, int at, int n);
  @At(155) static native int next(short[] to);
  @At(156) static native int frame(byte[] b, int at, int n, int voice, boolean fresh, short[] to, int[] more);
  final byte[] b;
  public int ears = 2, rate = 44100; public long moments;       // how long it is
  Tune(byte[] b) { this.b = b; }
  public abstract int read(short[] to);                          // the next moments, at most 4096 of them; less than 0: it is over
  public abstract void go(long moment);                          // reading goes on from there, or close before
  int two(int p) { return b[p] & 255 | (b[p + 1] & 255) << 8; }
  int four(int p) { return p + 4 > b.length ? 0 : two(p) | two(p + 2) << 16; }
  public static Tune of(byte[] b) { // null: it is of a kind that the phone does not know
    if (b.length < 16) return null;
    try {
      if (b[0] == 'M' && b[1] == 'T' && b[2] == 'h' && b[3] == 'd') { int[] t = Score.read(b); return t == null ? null : new Midi(b, t); }
      if (b[0] == 'R' && b[1] == 'I' && b[2] == 'F') { Wave w = new Wave(b); return w.kind == 0 ? null : w; }
      if (b[0] == 'O' && b[1] == 'g' && b[2] == 'g') { Ogg o = new Ogg(b); return o.ears == 0 ? null : o; }
      if (b[0] == 'I' && b[1] == 'D' && b[2] == '3' || (b[0] & 255) == 255 && (b[1] & 0xe0) == 0xe0) { Layer3 l = new Layer3(b); return l.count == 0 ? null : l; }
    } catch (ArrayIndexOutOfBoundsException e) {}
    return null;
  }
  public short[] all() { // every moment of it
    short[] r = new short[(int) Math.max(8192, (moments + 4096) * ears)], some = new short[8192];
    int at = 0;
    for (int n; (n = read(some)) >= 0; at += n * ears) { if (at + n * ears > r.length) r = Arrays.copyOf(r, r.length * 2); System.arraycopy(some, 0, r, at, n * ears); }
    return Arrays.copyOf(r, at);
  }
}
final class Wave extends Tune {
  int kind, from, size, bits, block, at;
  private static final int[] STEPS = new int[89], WAY = { -1, -1, -1, -1, 2, 4, 6, 8 };
  static { String s = "7 8 9 10 11 12 13 14 16 17 19 21 23 25 28 31 34 37 41 45 50 55 60 66 73 80 88 97 107 118 130 143 157 173 190 209 230 253 279 307 337 371 408 449 494 544 598 658 724 796 876 963 1060 1166 1282 1411 1552 1707 1878 2066 2272 2499 2749 3024 3327 3660 4026 4428 4871 5358 5894 6484 7132 7845 8630 9493 10442 11487 12635 13899 15289 16818 18500 20350 22385 24623 27086 29794 32767"; String[] a = s.split(" "); for (int i = 0; i < 89; i++) STEPS[i] = Integer.parseInt(a[i]); }
  Wave(byte[] b) {
    super(b);
    for (int p = 12; p + 8 <= b.length;) {
      int name = four(p), n = four(p + 4);
      if (name == 0x20746d66) { kind = two(p + 8); ears = two(p + 10); rate = four(p + 12); block = two(p + 20); bits = two(p + 22); if (kind == 0xfffe) kind = two(p + 32); }
      if (name == 0x61746164) { from = p + 8; size = Math.min(n < 0 ? b.length : n, b.length - from); break; }
      p += 8 + n + (n & 1);
    }
    if (from == 0 || ears < 1 || ears > 2 || !(kind == 1 && (bits == 8 || bits == 16) || kind == 17 && bits == 4 || kind == 6 || kind == 7)) { kind = 0; return; }
    if (kind == 17) moments = (long) (size / block) * ((block - 4 * ears) * 2 / ears + 1); else { block = ears * bits / 8; moments = size / block; }
  }
  public void go(long moment) { at = kind == 17 ? (int) (moment / ((block - 4 * ears) * 2 / ears + 1)) * block : (int) moment * block; }
  public int read(short[] to) {
    if (at >= size || size - at < block) return -1;
    if (kind == 17) return packed(to);
    int n = Math.min(4096, (size - at) / block);
    for (int i = 0; i < n * ears; i++) {
      int p = from + at + (bits == 16 ? i * 2 : i), v;
      if (bits == 16) v = two(p);
      else if (kind == 1) v = ((b[p] & 255) - 128) << 8;
      else if (kind == 7) { int u = ~b[p] & 255, m = ((u & 15) * 8 + 132 << (u >> 4 & 7)) - 132; v = (u & 128) != 0 ? -m : m; }
      else { int u = (b[p] ^ 0x55) & 255, e = u >> 4 & 7, m = e == 0 ? (u & 15) * 16 + 8 : (u & 15) * 16 + 264 << e - 1; v = (u & 128) != 0 ? m : -m; }
      to[i] = (short) v;
    }
    at += n * block;
    return n;
  }
  private int packed(short[] to) { // a block of IMA ADPCM
    int p = from + at, n = (block - 4 * ears) * 2 / ears + 1;
    if (n * ears > to.length) n = to.length / ears;
    for (int e = 0; e < ears; e++) {
      int v = (short) two(p + e * 4), step = Math.max(0, Math.min(88, b[p + e * 4 + 2] & 255));
      to[e] = (short) v;
      for (int i = 1; i < n; i++) {
        int k = i - 1, q = p + 4 * ears + (k / 8 * ears + e) * 4 + (k % 8) / 2, c = b[q] >> (k & 1) * 4 & 15, s = STEPS[step], d = s >> 3;
        if ((c & 4) != 0) d += s;
        if ((c & 2) != 0) d += s >> 1;
        if ((c & 1) != 0) d += s >> 2;
        v = Math.max(-32768, Math.min(32767, (c & 8) != 0 ? v - d : v + d));
        step = Math.max(0, Math.min(88, step + WAY[c & 7]));
        to[i * ears + e] = (short) v;
      }
    }
    at += block;
    return n;
  }
}
final class Ogg extends Tune { // the machine reads one such file at a time: another that goes on is read again from its beginning
  private static Ogg now;
  private int pieces; private long at;
  Ogg(byte[] b) {
    super(b);
    synchronized (Tune.class) { int v = begin(b, 0, b.length); now = this; ears = v & 255; rate = v >>> 8; }
    for (int p = b.length - 27; p >= 0; p--) if (b[p] == 'O' && b[p + 1] == 'g' && b[p + 2] == 'g' && b[p + 3] == 'S') { moments = four(p + 6) & 0xffffffffL; break; }
  }
  public int read(short[] to) {
    synchronized (Tune.class) {
      if (now != this) { begin(b, 0, b.length); now = this; for (int i = 0; i < pieces; i++) next(to); }
      pieces++;
      int n = next(to);
      if (n > 0 && moments > 0 && at + n > moments) n = (int) Math.max(0, moments - at);
      if (n > 0) at += n;
      return n;
    }
  }
  public void go(long moment) {
    synchronized (Tune.class) {
      if (moment < at || now != this) { begin(b, 0, b.length); now = this; pieces = 0; at = 0; }
      short[] some = new short[8192];
      while (at < moment) { int n = next(some); if (n < 0) break; pieces++; at += n; }
    }
  }
}
final class Layer3 extends Tune { // MP3
  private static int voices;
  private final int voice = voices++ & 7; private int[] places = new int[256]; int count; private int at; private boolean fresh = true;
  private static final int[] RATES = { 11025, 12000, 8000 }, BITS1 = { 0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320 }, BITS2 = { 0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160 };
  private int each = 1152;
  Layer3(byte[] b) {
    super(b);
    int p = b[0] == 'I' ? 10 + ((b[6] & 127) << 21 | (b[7] & 127) << 14 | (b[8] & 127) << 7 | b[9] & 127) : 0;
    while (p + 4 < b.length) {
      int n = size(p);
      if (n == 0) { p++; continue; }
      if (p + n + 4 < b.length && size(p + n) == 0 && count == 0) { p++; continue; }
      if (count == places.length) places = Arrays.copyOf(places, count * 2);
      places[count++] = p;
      p += n;
    }
    moments = (long) count * each;
  }
  private int size(int p) { // of the frame there, or 0
    if ((b[p] & 255) != 255 || (b[p + 1] & 0xe6) != 0xe2) return 0;
    int v = b[p + 1] >> 3 & 3, k = b[p + 2] >> 4 & 15, r = b[p + 2] >> 2 & 3;
    if (v == 1 || k == 0 || k == 15 || r == 3) return 0;
    int hz = RATES[r] << (v == 3 ? 2 : v == 2 ? 1 : 0);
    rate = hz;
    each = v == 3 ? 1152 : 576;
    return (v == 3 ? 144000 * BITS1[k] : 72000 * BITS2[k]) / hz + (b[p + 2] >> 1 & 1);
  }
  private final int[] more = new int[2];
  public int read(short[] to) {
    if (at >= count) return -1;
    int p = places[at], end = at + 1 < count ? places[at + 1] : b.length;
    at++;
    int n = frame(b, p, Math.min(end - p + 4, b.length - p), voice, fresh, to, more);
    fresh = false;
    return n;
  }
  public void go(long moment) { at = (int) Math.min(count, moment / each); fresh = true; }
}

// What is heard while it is still read: a thread keeps the voice of each half a second ahead.
public final class Music extends Playing {
  static final int ROOM = 32768;
  private final Tune t; private final short[] ring; private Voice v; private int given; private long base; private boolean over, on; private float left = 1, right = 1;
  private final int stream;
  public Music(Tune t, int stream) { this.t = t; this.stream = stream; ring = new short[ROOM * t.ears]; }
  public synchronized void go() {
    if (on) return;
    if (v == null && over) { t.go(0); base = 0; given = 0; over = false; }
    if (v == null || !v.lives()) { v = null; fill(new short[8192]); v = Voice.begin(ring, given, t.ears, t.rate, 0, 0, true, stream, left, right, 1000); if (v == null) return; }
    else v.go(true);
    on = true;
    Heard.with(this);
  }
  public synchronized void pause() { if (on) { on = false; if (v != null) v.go(false); } }
  public synchronized boolean on() { return on; }
  public synchronized void end() { pause(); if (v != null) v.end(); v = null; Heard.without(this); }
  public synchronized void loud(float l, float r) { left = l; right = r; if (v != null) v.loud(l, r, 0); }
  public synchronized long place() { long p = base + (v == null ? 0 : v.done()); return t.moments == 0 ? p : p >= t.moments && !again ? t.moments : p % Math.max(1, t.moments); }
  public synchronized void place(long moment) {
    boolean was = on;
    pause();
    if (v != null) v.end();
    v = null; given = 0; over = false; base = Math.max(0, Math.min(moment, t.moments));
    t.go(base);
    if (was) go();
  }
  private void fill(short[] some) {
    int done = v == null ? 0 : v.done();
    while (!over && given - done < ROOM - 4096) {
      int n = t.read(some);
      if (n < 0) { if (again && given + base > 0) { t.go(0); continue; } over = true; break; }
      int at = given % ROOM, first = Math.min(n, ROOM - at);
      System.arraycopy(some, 0, ring, at * t.ears, first * t.ears);
      System.arraycopy(some, first * t.ears, ring, 0, (n - first) * t.ears);
      given += n;
    }
    if (v != null) v.given(given);
  }
  synchronized boolean step(short[] some) { // true: it is over
    if (!on || v == null) return false;
    fill(some);
    if (!over || v.done() < given) return false;
    on = false;
    v.end();
    v = null;
    return true;
  }
  void ended() { if (end != null) end.run(); }
}
// A sound that plays from its beginning, or another place, to its end, once or again and again.
public abstract class Playing extends Heard {
  public boolean again; public Runnable end;
  public static Playing of(Tune t, int stream) { return t instanceof Midi ? (Playing) new Song((Midi) t, stream) : new Music(t, stream); }
  public abstract void go();
  public abstract void pause();
  public abstract void end();
  public abstract void loud(float l, float r);
  public abstract long place();                                  // moments
  public abstract void place(long moment);
}
final class Midi extends Tune { // its moments are milliseconds, and the machine's own module plays it
  final int[] tune;
  Midi(byte[] b, int[] t) { super(b); tune = t; rate = 1000; moments = t[t.length - 2]; }
  public int read(short[] to) { return -1; }
  public void go(long moment) {}
}
final class Song extends Playing {
  @At(157) private static native int tune(int k, int what, Object v, int w);
  @At(157) private static native int tune(int k, int what, int v, int w);
  private static final Song[] ALL = new Song[4];
  private final Midi t; private final int stream; private int k = -1; private long at; private boolean on; private float left = 1, right = 1;
  Song(Midi t, int stream) { this.t = t; this.stream = stream; }
  public synchronized void go() {
    if (on) return;
    synchronized (ALL) { for (int i = 0; i < 4 && k < 0; i++) if (ALL[i] == null) { ALL[i] = this; k = i; } }
    if (k < 0) return;
    if (at >= t.moments) at = 0;
    loud(left, right);
    tune(k, 0, t.tune, (int) at);
    on = true;
    Heard.with(this);
  }
  public synchronized void pause() { if (!on) return; at = place(); on = false; tune(k, 2, 0, 0); }
  public synchronized void end() { pause(); synchronized (ALL) { if (k >= 0) { tune(k, 0, null, 0); ALL[k] = null; k = -1; } } Heard.without(this); }
  public synchronized void loud(float l, float r) {
    left = Math.max(0, Math.min(1, l)); right = Math.max(0, Math.min(1, r));
    float s = Loudness.of(stream) * 65536;
    if (k >= 0) tune(k, 1, (int) (left * s), (int) (right * s));
  }
  public synchronized long place() { if (!on) return at; int ms = tune(k, 3, 0, 0); return ms < 0 ? t.moments : Math.min(ms, t.moments); }
  public synchronized void place(long moment) { boolean was = on; pause(); at = Math.max(0, Math.min(moment, t.moments)); if (was) go(); }
  static void louder() { synchronized (ALL) { for (int i = 0; i < 4; i++) if (ALL[i] != null) ALL[i].loud(ALL[i].left, ALL[i].right); } }
  synchronized boolean step(short[] some) {
    if (!on || tune(k, 3, 0, 0) >= 0) return false;
    at = 0;
    on = false;
    if (again) { go(); return false; }
    at = t.moments;
    return true;
  }
  void ended() { if (end != null) end.run(); }
}

// The one thread that keeps what is heard ahead of the ear.
abstract class Heard {
  private static final ArrayList ALL = new ArrayList();
  private static boolean runs;
  abstract boolean step(short[] some);                           // true: it has ended by itself
  abstract void ended();
  static void with(Heard h) { synchronized (ALL) { if (!ALL.contains(h)) ALL.add(h); if (!runs) { runs = true; new Reads().start(); } ALL.notifyAll(); } }
  static void without(Heard h) { synchronized (ALL) { ALL.remove(h); } }
  static void read() {
    short[] some = new short[8192];
    while (true) {
      Object[] now;
      synchronized (ALL) {
        try { if (ALL.size() == 0) ALL.wait(); else ALL.wait(40); } catch (InterruptedException e) {}
        now = ALL.toArray();
      }
      for (int i = 0; i < now.length; i++) if (((Heard) now[i]).step(some)) { without((Heard) now[i]); ((Heard) now[i]).ended(); }
    }
  }
}
final class Reads extends Thread {
  Reads() { super("Sound"); setDaemon(true); setPriority(10); }
  public void run() { Heard.read(); }
}

// Samples that the program itself makes, a few at a time, as it goes.
public final class Made extends Heard {
  private final short[] ring; private final int ears, room, stream; private int rate, given; private Voice v; private boolean on, ending; private float left = 1, right = 1;
  public int marker, every; private int told, before; public Runnable atMarker, atEvery;
  public Made(int room, int ears, int rate, int stream) { this.room = room; this.ears = ears; this.rate = rate; this.stream = stream; ring = new short[room * ears]; }
  public synchronized int done() { return v == null ? before : before + v.done(); }
  public synchronized void go() {
    if (v == null) v = Voice.begin(ring, 0, ears, rate, 0, 0, true, stream, left, right, 1000); else v.go(true);
    if (v == null) return;
    v.given(given);
    on = true; ending = false;
    Heard.with(this);
    notifyAll();
  }
  public synchronized void pause() { on = false; if (v != null) v.go(false); notifyAll(); }
  public synchronized void end() { Heard.without(this); }
  public synchronized void stop() { ending = true; notifyAll(); }  // what was given is still heard
  public synchronized void flush() { if (v != null) v.end(); v = null; given = 0; before = 0; told = 0; on = false; notifyAll(); }
  public synchronized void loud(float l, float r) { left = l; right = r; if (v != null) v.loud(l, r, 0); }
  public synchronized void rate(int r) { rate = r; if (v != null) v.loud(left, right, r); }
  // Takes n moments; waits for room while it is heard. The answer: how many it took.
  public synchronized int write(short[] b, int at, int n) {
    int took = 0;
    while (took < n) {
      int free = room - (given - (v == null ? 0 : v.done())), k = Math.min(free, n - took), p = given % room, first = Math.min(k, room - p);
      if (k <= 0) { if (!on || ending) break; try { wait(4); } catch (InterruptedException e) { break; } continue; }
      System.arraycopy(b, at + took * ears, ring, p * ears, first * ears);
      System.arraycopy(b, at + (took + first) * ears, ring, 0, (k - first) * ears);
      given += k;
      took += k;
      if (v != null) v.given(given);
    }
    return took;
  }
  synchronized boolean step(short[] some) {
    int now = done();
    if (marker > 0 && told < marker && now >= marker && atMarker != null) atMarker.run();
    if (every > 0 && now / every != told / every && atEvery != null) atEvery.run();
    told = now;
    return ending && (v == null || v.done() >= given);
  }
  void ended() { flush(); }
}

// The tones of a telephone, as Android's own ToneGenerator describes them (ToneGenerator.cpp): "milliseconds+frequency+frequency", x how many times more
// and @ from which piece; after / how many times more the whole of it, 0 for ever.
public final class Tones {
  private static final String ALL = "0+1336+941/0@0|0+1209+697/0@0|0+1336+697/0@0|0+1477+697/0@0|0+1209+770/0@0|0+1336+770/0@0|0+1477+770/0@0|0+1209+852/0@0|0+1336+852/0@0|0+1477+852/0@0|0+1209+941/0@0|0+147" +
    "7+941/0@0|0+1633+697/0@0|0+1633+770/0@0|0+1633+852/0@0|0+1633+941/0@0|0+425/0@0|500+425 500/0@0|200+425 200/0@0|200+425|200+425 200/2@0|330+950+1400+1800 1000/0@0|200+425" +
    " 600 200+425 3000/0@0|1000+425 4000/0@0|40+400+1200|100+1200 100/1@0|400+300+400+500|200+400+1200|40+400+1200 200 40+400+1200|250+440 250+620/0@0|250+440 250+620/7@0|250+" +
    "480+620 250/7@0|100+350+440 100/2@0|100+480 100/3@0|0+425/0@0|2000+440+480 4000/0@0|250+440 250+620/0@0|250+440 250+620|250+480+620 250/0@0|250+480+620 250/7@0|500+480+62" +
    "0 500/0@0|100+350+440 100/2@0|500+660+1000|300+440|100+480 100/3@0|32+2091 64+2556x19@0 32+2091 48+2556 4000|32+2091 64+2556x7@0 32+2091 400 32+2091 64+2556x7@4 32+2091 4" +
    "000|32+2091 64+2556x3@0 16+2091 200 32+2091 64+2556x3@4 16+2091 200||32+2091 64+2556x4@0 20+2091||||25+3700 25+4000x39@0 4000/0@0|25+2600 25+2900x39@0 4000/0@0|25+1300 25" +
    "+1450x39@0 4000/0@0|25+3700 25+4000x15@0 400/0@0|25+2600 25+2900x15@0 400/0@0|25+1300 25+1450x15@0 400/0@0|25+3700 25+4000x7@0 200 25+3700 25+4000x7@3 200 25+3700 25+4000" +
    "x15@6 4000/0@0|25+2600 25+2900x7@0 200 25+2600 25+2900x7@3 200 25+2600 25+2900x15@6 4000/0@0|25+1300 25+1450x7@0 200 25+1300 25+1450x7@3 200 25+1300 25+1450x15@6 4000/0@0" +
    "|25+3700 25+4000x19@0 1000 25+3700 25+4000x19@3 3000/0@0|25+2600 25+2900x19@0 1000 25+2600 25+2900x19@3 3000/0@0|25+1300 25+1450x19@0 1000 25+1300 25+1450x19@3 3000/0@0|2" +
    "5+3700 25+4000x9@0 500 25+3700 25+4000x19@3 500 25+3700 25+4000x9@6 3000/0@0|25+2600 25+2900x9@0 500 25+2600 25+2900x19@3 500 25+2600 25+2900x9@6 3000/0@0|25+1300 25+1450" +
    "x9@0 500 25+1300 25+1450x19@3 500 25+1300 25+1450x9@6 3000/0@0|25+3700 25+4000x9@0 500 25+3700 25+4000x9@3 500 25+3700 25+4000x9@6 500 25+3700 25+4000x9@9 2500/0@0|25+260" +
    "0 25+2900x9@0 500 25+2600 25+2900x9@3 500 25+2600 25+2900x9@6 500 25+2600 25+2900x9@9 2500/0@0|25+1300 25+1450x9@0 500 25+1300 25+1450x9@3 500 25+1300 25+1450x9@6 500 25+" +
    "1300 25+1450x9@9 2500/0@0|25+3700 25+4000x19@0 2000/0@0|25+2600 25+2900x19@0 2000/0@0|25+1300 25+1450x19@0 2000/0@0|25+3700 25+4000x7@0 200 25+3700 25+4000x7@3 2000/0@0|2" +
    "5+2600 25+2900x7@0 200 25+2600 25+2900x7@3 2000/0@0|25+1300 25+1450x7@0 200 25+1300 25+1450x7@3 2000/0@0|25+3700 25+4000x7@0 200 25+3700 25+4000x7@3 200 25+3700 25+4000x1" +
    "5@6 1000/0@0|25+2600 25+2900x7@0 200 25+2600 25+2900x7@3 200 25+2600 25+2900x15@6 1000/0@0|25+1300 25+1450x7@0 200 25+1300 25+1450x7@3 200 25+1300 25+1450x15@6 1000/0@0|2" +
    "5+3700 25+4000x7@0 200 25+3700 25+4000x15@3 200 25+3700 25+4000x7@6 1000/0@0|25+2600 25+2900x7@0 200 25+2600 25+2900x15@3 200 25+2600 25+2900x7@6 1000/0@0|25+1300 25+1450" +
    "x7@0 200 25+1300 25+1450x15@3 200 25+1300 25+1450x7@6 1000/0@0|25+3700 25+4000x7@0 200 25+3700 25+4000x7@3 200 25+3700 25+4000x7@6 200 25+3700 25+4000x7@9 800/0@0|25+2600" +
    " 25+2900x7@0 200 25+2600 25+2900x7@3 200 25+2600 25+2900x7@6 200 25+2600 25+2900x7@9 800/0@0|25+1300 25+1450x7@0 200 25+1300 25+1450x7@3 200 25+1300 25+1450x7@6 200 25+13" +
    "00 25+1450x7@9 800/0@0|62+1109 62+784 62+740 62+622 62+1109|62+1245 62+659x2@0 62+1245|400+1150+770|120+941+1477|375+587 125+1175|62+587 62+784 62+831 62+784 62+1109 62+7" +
    "84 62+831 62+784|125+941 10x2@0 4990/0@0|125+1319 125/2@0|125+1047 125+370|125+1480 125+1397 125+784|500+425 500|400+1150+770|";
  static final int RATE = 22050;
  public static Voice begin(int tone, int ms, int stream, float loud) {
    String[] all = ALL.split("\\|");
    if (tone < 0 || tone >= all.length || all[tone].length() == 0) return null;
    String[] two = all[tone].split("/"), parts = two[0].split(" ");
    int turns = 0, again = 0;
    if (two.length > 1) { String[] t = two[1].split("@"); turns = Integer.parseInt(t[0]); again = Integer.parseInt(t[1]); if (turns == 0) turns = -1; }
    int[] left = new int[parts.length];
    for (int i = 0; i < left.length; i++) { int x = parts[i].indexOf('x'); if (x > 0) left[i] = Integer.parseInt(parts[i].substring(x + 1, parts[i].indexOf('@'))); }
    short[] b = new short[RATE];
    int n = 0, most = ms < 0 ? RATE * 10 : (int) ((long) ms * RATE / 1000), from = 0, passes = 1 + (turns > 0 ? turns : 0);
    boolean ever = false;
    for (int pass = 0; pass < passes && n < most; pass++) for (int i = pass == 0 ? 0 : again; i < parts.length && n < most; i++) {
      if (i == again && turns < 0 && from == 0) from = n;
      String p = parts[i];
      int x = p.indexOf('x');
      String[] f = (x < 0 ? p : p.substring(0, x)).split("\\+");
      int len = Integer.parseInt(f[0]) * RATE / 1000;
      if (len == 0) { len = ms < 0 ? RATE : most - n; ever = ms < 0; from = n; }
      len = Math.min(len, most - n);
      if (n + len > b.length) b = Arrays.copyOf(b, Math.max(b.length * 2, n + len));
      for (int k = 1; k < f.length; k++) {
        double w = Integer.parseInt(f[k]) * 2 * Math.PI / RATE, a = 32000.0 / (f.length - 1), c = 2 * Math.cos(w), y1 = 0, y2 = -Math.sin(w);
        for (int j = 0; j < len; j++) { double y = c * y1 - y2; y2 = y1; y1 = y; b[n + j] += (short) (y2 * a * Math.min(1, Math.min(j, ever ? 99 : len - j) / 99.0)); }
      }
      n += len;
      if (x > 0 && left[i] > 0) { left[i]--; i = Integer.parseInt(p.substring(p.indexOf('@') + 1)) - 1; }
    }
    if (turns < 0 && ms >= 0 && n < most) { int turn = n - from; b = Arrays.copyOf(b, most); for (; n < most; n++) b[n] = b[n - turn]; }
    return Voice.begin(b, n, 1, RATE, 0, ever || turns < 0 && ms < 0 ? -1 : 0, false, stream, loud, loud, 500);
  }
}
