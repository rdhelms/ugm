// The sounds of a phone. UGM's machine plays two kinds of thing: samples (16-bit numbers, so many a second), and tunes, which are
// messages of the kind that MIDI has, each after its time in milliseconds. This makes them of the files and tones that programs have.
package ugm;

import java.io.*;
import java.util.*;
import javax.microedition.media.*;
import javax.microedition.media.control.*;

public final class Bytes {
  private Bytes() {}
  public static byte[] all(InputStream in) throws IOException {
    int n = in.available();
    byte[] b = new byte[n > 0 ? n : 1024];
    int size = 0;
    for (;;) {
      int k = in.read(b, size, b.length - size);
      if (k < 0) break;
      size += k;
      if (size < b.length) continue;
      int next = in.read();
      if (next < 0) break;
      byte[] c = new byte[b.length * 2 + 1];
      System.arraycopy(b, 0, c, 0, size);
      b = c;
      b[size++] = (byte) next;
    }
    if (size == b.length) return b;
    byte[] c = new byte[size];
    System.arraycopy(b, 0, c, 0, size);
    return c;
  }
}

public final class Sounds implements Runnable {
  static final int SLOTS = 8;
  // Begins to play in one of eight places: a tune (int[]: a time in milliseconds, then a message with its first byte in bits 23..16,
  // and so on until the message 0xff0000), or samples (short[]) at so many a second. turns: how often, or -1 for ever.
  @At(70) static native void start(int slot, Object sound, int rate, int from_ms, int turns);
  @At(71) static native int at(int slot, int what);  // 0: how far it is, in milliseconds, or -1 when it is over; 1: how many turns are over
  @At(72) static native void loud(int slot, int level);  // 0 to 100
  @At(73) static native void stop(int slot);
  @At(74) static native void message(int slot, int message);  // plays it now

  private static final Object[] in = new Object[SLOTS];
  private static final int[] turn = new int[SLOTS];
  private static final int[] age = new int[SLOTS];
  private static final Vector news = new Vector();
  private static int made;
  private static boolean watching;

  static int begin(Playing p, Object sound, int rate, int from, int turns, int level) {
    synchronized (news) {
      int k = -1;
      for (int i = 0; i < SLOTS && k < 0; i++) if (in[i] == null) k = i;
      if (k < 0) for (int i = 0; i < SLOTS; i++) if (at(i, 0) < 0) k = i;
      if (k < 0) { k = 0; for (int i = 1; i < SLOTS; i++) if (age[i] < age[k]) k = i; }
      if (in[k] instanceof Playing) ((Playing) in[k]).slot = -1;
      in[k] = p == null ? sound : (Object) p;
      turn[k] = 0;
      age[k] = made++;
      loud(k, level);
      start(k, sound, rate, from, turns);
      if (!watching) { watching = true; new Thread(new Sounds()).start(); }
      news.notifyAll();
      return k;
    }
  }
  static void end(int slot) { synchronized (news) { stop(slot); in[slot] = null; } }
  static void tell(Playing p, String event, Object data) {
    if (p.listeners.isEmpty()) return;
    synchronized (news) { news.addElement(new Object[] { p, event, data }); news.notifyAll(); }
  }
  // Tells the listeners what happens, one thing after another.
  public void run() {
    for (;;) {
      Object[] a = null;
      synchronized (news) {
        boolean any = false;
        for (int i = 0; i < SLOTS; i++) {
          if (in[i] == null) continue;
          any = true;
          int n = at(i, 1);
          boolean over = at(i, 0) < 0;
          Playing p = in[i] instanceof Playing ? (Playing) in[i] : null;
          while (turn[i] < n) { turn[i]++; if (p != null) tell(p, PlayerListener.END_OF_MEDIA, new Long(p.length * 1000L)); }
          if (over) { in[i] = null; if (p != null) p.over(); }
        }
        if (news.isEmpty()) { try { if (any) news.wait(20); else news.wait(); } catch (InterruptedException e) {} }
        if (!news.isEmpty()) { a = (Object[]) news.elementAt(0); news.removeElementAt(0); }
      }
      if (a == null) continue;
      Vector v = ((Playing) a[0]).listeners;
      for (int i = 0; i < v.size(); i++) {
        try { ((PlayerListener) v.elementAt(i)).playerUpdate((Player) a[0], (String) a[1], a[2]); } catch (Throwable t) { t.printStackTrace(); }
      }
    }
  }

  public static void tone(int note, int ms, int volume) {
    begin(null, new int[] { 0, 0xc05000, 0, 0x900000 | note << 8 | volume * 127 / 100, ms, 0x800000 | note << 8, ms + 60, 0xff0000 }, 0, 0, 1, 100);
  }
  public static void beep(int hz, int ms, int volume) { tone(note(hz), ms, volume); }
  public static int note(int hz) { // the nearest
    int n = 0;
    double f = 8.1757989156437;
    while (n < 127 && f * 1.0293022366434921 < hz) { f *= 1.0594630943592953; n++; }
    return n;
  }

  // ----- files -----
  private static int four(byte[] b, int at) { return at + 4 <= b.length ? (b[at] & 255) << 24 | (b[at + 1] & 255) << 16 | (b[at + 2] & 255) << 8 | b[at + 3] & 255 : -1; }
  private static int low2(byte[] b, int at) { return b[at] & 255 | b[at + 1] << 8; }
  private static int low4(byte[] b, int at) { return low2(b, at) & 0xffff | low2(b, at + 2) << 16; }
  // What a file holds, or null when it is of a kind that is not played.
  static boolean read(Playing p, byte[] b) {
    int first = four(b, 0);
    if (first == 0x4d546864) { p.sound = midi(b); }
    else if (first == 0x52494646) { p.sound = wave(b, p); }
    else if (b.length > 2 && b[0] == ToneControl.VERSION) p.sound = tones(b);
    else if (b.length > 4 && b[0] == 2 && (b[1] & 0xfe) == 0x4a) p.sound = ringing(b);
    if (p.sound instanceof int[]) { int[] t = (int[]) p.sound; p.length = t[t.length - 2]; }
    if (p.sound instanceof short[]) p.length = (int) (((short[]) p.sound).length * 1000L / p.rate);
    return p.sound != null;
  }
  private static int[] fitted(int[] a, int n) { int[] b = new int[n]; System.arraycopy(a, 0, b, 0, n); return b; }
  private static int[] put(int[] a, int n, int ms, int message) {
    if (n + 2 > a.length) { int[] b = new int[a.length * 2]; System.arraycopy(a, 0, b, 0, n); a = b; }
    a[n] = ms;
    a[n + 1] = message;
    return a;
  }

  // A MIDI file: its tracks are read together, always the one whose next event comes first.
  private static int at;
  private static int number(byte[] b) { int v = 0; for (;;) { int c = b[at++]; v = v << 7 | c & 127; if (c >= 0) return v; } }
  private static synchronized int[] midi(byte[] b) {
    int tracks = low2(new byte[] { b[11], b[10] }, 0);
    int division = low2(new byte[] { b[13], b[12] }, 0);
    int[] place = new int[tracks];
    int[] end = new int[tracks];
    int[] time = new int[tracks];
    int[] status = new int[tracks];
    int n = 0;
    at = 8 + four(b, 4);
    while (n < tracks && at + 8 <= b.length) {
      int size = four(b, at + 4);
      boolean track = four(b, at) == 0x4d54726b;
      at += 8;
      if (size < 0 || size > b.length - at) size = b.length - at;
      int next = at + size;
      if (track && size > 0) { end[n] = next; time[n] = number(b); place[n++] = at; }
      at = next;
    }
    int[] all = new int[1024];
    int used = 0;
    long micros = 0;  // times the division, up to tick
    int tick = 0;
    int tempo = 500000;
    long per = division;
    if (division < 0) { per = -(division >> 8) * (division & 255); tempo = 1000000; }
    if (per <= 0) return null;
    try {
      for (;;) {
        int t = -1;
        for (int i = 0; i < n; i++) if (time[i] >= 0 && (t < 0 || time[i] < time[t])) t = i;
        if (t < 0) break;
        micros += (long) (time[t] - tick) * tempo;
        tick = time[t];
        at = place[t];
        int s = b[at] & 255;
        if (s >= 128) at++; else s = status[t];
        if (s >= 0xf0) {
          int kind = s == 0xff ? b[at++] : 0;
          int size = number(b);
          if (kind == 0x51 && size == 3 && division >= 0) tempo = (b[at] & 255) << 16 | (b[at + 1] & 255) << 8 | b[at + 2] & 255;
          at += size;
          if (kind == 0x2f) { time[t] = -1; continue; }
        } else {
          status[t] = s;
          int message = s << 16 | (b[at++] & 127) << 8;
          if (s >> 4 != 12 && s >> 4 != 13) message |= b[at++] & 127;
          all = put(all, used, (int) (micros / per / 1000), message);
          used += 2;
        }
        if (at >= end[t]) { time[t] = -1; continue; }
        time[t] += number(b);
        place[t] = at;
      }
    } catch (ArrayIndexOutOfBoundsException e) {} // a file that ends too soon is played as far as it goes
    all = put(all, used, (int) (micros / per / 1000), 0xff0000);
    return fitted(all, used + 2);
  }

  // Samples.
  private static final int[] STEP = {
    7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494,
    544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487,
    12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767 };
  private static final int[] NEXT = { -1, -1, -1, -1, 2, 4, 6, 8 };
  private static short[] wave(byte[] b, Playing p) {
    int kind = 0, sides = 1, block = 0, bits = 8;
    for (int at = 12; at + 8 <= b.length;) {
      int name = four(b, at);
      int size = low4(b, at + 4);
      at += 8;
      if (size < 0 || size > b.length - at) size = b.length - at;
      if (name == 0x666d7420 && size >= 16) {
        kind = low2(b, at);
        sides = low2(b, at + 2);
        p.rate = low4(b, at + 4);
        block = low2(b, at + 12) & 0xffff;
        bits = low2(b, at + 14);
      } else if (name == 0x64617461) {
        if (sides < 1 || sides > 2 || p.rate < 1) return null;
        if (kind == 17) return packed(b, at, size, sides, block);
        if (kind != 1 && kind != 6 && kind != 7) return null;
        int wide = kind == 1 ? bits / 8 : 1;
        if (wide < 1 || wide > 4) return null;
        short[] s = new short[size / (wide * sides)];
        for (int i = 0; i < s.length; i++) {
          int v = 0;
          for (int k = 0; k < sides; k++) {
            int c = b[at + wide - 1];
            if (kind == 1) v += wide == 1 ? (c & 255) - 128 << 8 : c << 8 | b[at + wide - 2] & 255;
            else v += kind == 6 ? alaw(c) : ulaw(c);
            at += wide;
          }
          s[i] = (short) (v / sides);
        }
        return s;
      }
      at += size + (size & 1);
    }
    return null;
  }
  // ITU-T G.711.
  private static int ulaw(int c) { c = ~c; int v = ((c & 15) << 3) + 132 << (c >> 4 & 7); return (c & 128) != 0 ? 132 - v : v - 132; }
  private static int alaw(int c) {
    c ^= 0x55;
    int e = c >> 4 & 7;
    int v = ((c & 15) << 4) + 8;
    if (e > 0) v = v + 256 << e - 1;
    return (c & 128) != 0 ? v : -v;
  }
  // Four bits a sample, each a change of the one before (IMA ADPCM), in blocks.
  private static short[] packed(byte[] b, int from, int size, int sides, int block) {
    if (block < 4 * sides) return null;
    int each = (block - 4 * sides) * 2 / sides + 1;
    int blocks = (size + block - 1) / block;
    int[] sum = new int[blocks * each];
    int most = 0;
    for (int k = 0; k < blocks; k++) {
      int start = from + k * block;
      int n = Math.min(block, from + size - start);
      if (n < 4 * sides) break;
      for (int side = 0; side < sides; side++) {
        int v = low2(b, start + side * 4);
        int step = Math.max(0, Math.min(88, b[start + side * 4 + 2]));
        int to = k * each;
        sum[to++] += v;
        for (int i = 4 * sides + side * 4; i < n; i++) {
          if (sides == 2 && (i & 3) == 0 && (i >> 2 & 1) != side) { i += 3; continue; }
          for (int h = 0; h < 2; h++) {
            int c = b[start + i] >> h * 4 & 15;
            int w = STEP[step];
            int d = w >> 3;
            if ((c & 4) != 0) d += w;
            if ((c & 2) != 0) d += w >> 1;
            if ((c & 1) != 0) d += w >> 2;
            v = Math.max(-32768, Math.min(32767, (c & 8) != 0 ? v - d : v + d));
            step = Math.max(0, Math.min(88, step + NEXT[c & 7]));
            sum[to++] += v;
          }
        }
        most = Math.max(most, to);
      }
    }
    short[] s = new short[most];
    for (int i = 0; i < most; i++) s[i] = (short) (sum[i] / sides);
    return s;
  }

  // The tones of ToneControl: pairs of a note and how long, with blocks that are played by their number.
  static int[] tones(byte[] b) {
    if (b.length < 4 || (b.length & 1) != 0 || b[0] != ToneControl.VERSION || b[1] != 1) throw new IllegalArgumentException("tone sequence");
    int from = 2;
    int tempo = 120;
    int resolution = 64;
    if (b[from] == ToneControl.TEMPO) { tempo = b[from + 1] * 4; from += 2; if (tempo < 20) throw new IllegalArgumentException("tempo"); }
    if (from < b.length && b[from] == ToneControl.RESOLUTION) { resolution = b[from + 1]; from += 2; if (resolution < 1) throw new IllegalArgumentException("resolution"); }
    int[] blocks = new int[128];
    while (from < b.length && b[from] == ToneControl.BLOCK_START) {
      int number = b[from + 1];
      if (number < 0) throw new IllegalArgumentException("block");
      blocks[number] = from + 2;
      while (from < b.length && b[from] != ToneControl.BLOCK_END) from += 2;
      if (from >= b.length || b[from + 1] != number) throw new IllegalArgumentException("block");
      from += 2;
    }
    if (from >= b.length) throw new IllegalArgumentException("no tones");
    Tones t = new Tones();
    t.wrote(0, 0xc05000);
    t.play(b, from, blocks, 240000.0 / tempo / resolution, 0);
    return t.done();
  }

  // The ringing tones of Nokia's Smart Messaging: fields of so many bits, one after another.
  private static int bit;
  private static int bits(byte[] b, int n) {
    int v = 0;
    while (n-- > 0) { v = v << 1 | (bit >> 3 < b.length ? b[bit >> 3] >> 7 - (bit & 7) & 1 : 0); bit++; }
    return v;
  }
  private static final int[] BEATS = { 25, 28, 31, 35, 40, 45, 50, 56, 63, 70, 80, 90, 100, 112, 125, 140, 160, 180, 200, 225, 250, 285, 320, 355, 400, 450, 500, 565, 635, 715, 800, 900 };
  private static synchronized int[] ringing(byte[] b) {
    bit = 15;
    if (bits(b, 7) != 0x1d || bits(b, 3) != 1) return null;
    bit += bits(b, 4) * 8;
    int patterns = bits(b, 8);
    int[] where = new int[4];
    int[] count = new int[4];
    Tones t = new Tones();
    t.wrote(0, 0xc05000);
    int octave = 60, style = 0, beats = 63;
    for (int p = 0; p < patterns; p++) {
      if (bits(b, 3) != 0) break;
      int id = bits(b, 2);
      int turns = bits(b, 4);
      int n = bits(b, 8);
      int back = -1;
      if (n == 0) { back = bit; bit = where[id]; n = count[id]; } else { where[id] = bit; count[id] = n; }
      int start = bit;
      for (int again = 0; again <= (turns == 15 ? 0 : turns); again++) {
        bit = start;
        for (int i = 0; i < n; i++) {
          switch (bits(b, 3)) {
            case 1: {
              int note = bits(b, 4);
              double ms = 240000.0 / beats / (1 << bits(b, 3));
              int dots = bits(b, 2);
              ms = dots == 1 ? ms * 1.5 : dots == 2 ? ms * 1.75 : dots == 3 ? ms * 2 / 3 : ms;
              t.note(note == 0 ? -1 : octave + note - 1, ms, style == 1 ? ms : style == 2 ? ms / 2 : ms * 0.9);
              break;
            }
            case 2: octave = 60 + bits(b, 2) * 12; break;
            case 3: style = bits(b, 2); break;
            case 4: beats = BEATS[bits(b, 5)]; break;
            case 5: t.level = bits(b, 4) * 127 / 15; break;
            default: return t.done();
          }
        }
      }
      if (back >= 0) bit = back;
    }
    return t.done();
  }
}
// A tune of one voice that grows.
final class Tones {
  private int[] all = new int[256];
  private int n;
  private double ms;
  int level = 100;
  void wrote(int time, int message) {
    if (n + 2 > all.length) { int[] b = new int[all.length * 2]; System.arraycopy(all, 0, b, 0, n); all = b; }
    all[n++] = time;
    all[n++] = message;
  }
  void note(int note, double long_ms, double sounds) {
    if (note >= 0) { wrote((int) ms, 0x900000 | note << 8 | level); wrote((int) (ms + sounds), 0x800000 | note << 8); }
    ms += long_ms;
  }
  void play(byte[] b, int from, int[] blocks, double unit, int depth) {
    if (depth > 20) throw new IllegalArgumentException("blocks in blocks");
    int again = 1;
    for (int i = from; i + 1 < b.length; i += 2) {
      int v = b[i + 1];
      switch (b[i]) {
        case ToneControl.BLOCK_END: return;
        case ToneControl.PLAY_BLOCK: if (v < 0 || blocks[v] == 0) throw new IllegalArgumentException("block"); play(b, blocks[v], blocks, unit, depth + 1); break;
        case ToneControl.SET_VOLUME: if (v < 0 || v > 100) throw new IllegalArgumentException("volume"); level = v * 127 / 100; break;
        case ToneControl.REPEAT: if (v < 2) throw new IllegalArgumentException("repeat"); again = v; break;
        default:
          if (b[i] < ToneControl.SILENCE || v < 1) throw new IllegalArgumentException("note");
          for (; again > 0; again--) note(b[i], v * unit, v * unit);
          again = 1;
      }
    }
  }
  int[] done() {
    wrote((int) ms, 0xff0000);
    int[] b = new int[n];
    System.arraycopy(all, 0, b, 0, n);
    return b;
  }
}

// A player of one sound.
public final class Playing implements Player, VolumeControl, ToneControl, MIDIControl, StopTimeControl {
  private int state = UNREALIZED;
  private final String type;
  final Vector listeners = new Vector();
  Object sound;
  int rate, length;  // samples a second, and milliseconds, or -1: not known
  int slot = -1;
  private int from, turns = 1, level = 100;
  private boolean muted;
  public Playing(byte[] b, String t) {
    type = t;
    length = -1;
    if (b != null) Sounds.read(this, b);
  }
  public Playing(int note, int ms, int volume) {
    type = "audio/x-tone-seq";
    sound = new int[] { 0, 0xc05000, 0, 0x900000 | note << 8 | volume * 127 / 100, ms, 0x800000 | note << 8, ms, 0xff0000 };
    length = ms;
  }
  private void open() { if (state == CLOSED) throw new IllegalStateException("closed"); }
  public synchronized void realize() throws MediaException { open(); if (state < REALIZED) state = REALIZED; }
  public synchronized void prefetch() throws MediaException { open(); if (state < PREFETCHED) state = PREFETCHED; }
  public synchronized void start() throws MediaException {
    open();
    if (state == STARTED) return;
    state = STARTED;
    if (from >= length && length >= 0) from = 0;
    Sounds.tell(this, PlayerListener.STARTED, new Long(from * 1000L));
    if (sound == null) { state = PREFETCHED; Sounds.tell(this, PlayerListener.END_OF_MEDIA, new Long(0)); return; }
    slot = Sounds.begin(this, sound, rate, from, turns, muted ? 0 : level);
  }
  public synchronized void stop() throws MediaException {
    open();
    if (state != STARTED) return;
    from = place();
    if (slot >= 0) Sounds.end(slot);
    slot = -1;
    state = PREFETCHED;
    Sounds.tell(this, PlayerListener.STOPPED, new Long(from * 1000L));
  }
  void over() { slot = -1; from = length; if (state == STARTED) state = PREFETCHED; }
  private int place() { int a = slot < 0 ? -1 : Sounds.at(slot, 0); return a < 0 ? from : a; }
  public synchronized void deallocate() {
    open();
    if (state == STARTED) try { stop(); } catch (MediaException e) {}
    if (state > REALIZED) state = REALIZED;
  }
  public synchronized void close() {
    if (state == CLOSED) return;
    if (slot >= 0) Sounds.end(slot);
    slot = -1;
    state = CLOSED;
    Sounds.tell(this, PlayerListener.CLOSED, null);
    sound = null;
  }
  public int getState() { return state; }
  public void setLoopCount(int n) {
    open();
    if (state == STARTED) throw new IllegalStateException("started");
    if (n == 0 || n < -1) throw new IllegalArgumentException();
    turns = n;
  }
  public synchronized long setMediaTime(long us) throws MediaException {
    if (state == CLOSED || state == UNREALIZED) throw new IllegalStateException();
    from = (int) (us / 1000);
    if (from < 0) from = 0;
    if (length >= 0 && from > length) from = length;
    if (state == STARTED && slot >= 0) { Sounds.end(slot); slot = Sounds.begin(this, sound, rate, from, turns, muted ? 0 : level); }
    return from * 1000L;
  }
  public long getMediaTime() { open(); return place() * 1000L; }
  public long getDuration() { open(); return length < 0 ? TIME_UNKNOWN : length * 1000L; }
  public String getContentType() { if (state == CLOSED || state == UNREALIZED) throw new IllegalStateException(); return type; }
  public void addPlayerListener(PlayerListener l) { open(); if (l != null) listeners.addElement(l); }
  public void removePlayerListener(PlayerListener l) { open(); listeners.removeElement(l); }
  public TimeBase getTimeBase() { return Manager.getSystemTimeBase(); }
  public void setTimeBase(TimeBase t) throws MediaException { if (t != null && t != Manager.getSystemTimeBase()) throw new MediaException(); }
  public Control getControl(String s) {
    if (state == CLOSED || state == UNREALIZED) throw new IllegalStateException();
    if (s == null) throw new IllegalArgumentException();
    if (s.startsWith("javax.microedition.media.control.")) s = s.substring(33);
    if (s.equals("VolumeControl") || s.equals("StopTimeControl")) return this;
    if (s.equals("ToneControl")) return type.equals("audio/x-tone-seq") ? this : null;
    if (s.equals("MIDIControl")) return type.equals("audio/midi") ? this : null;
    return null;
  }
  public Control[] getControls() { if (state == CLOSED || state == UNREALIZED) throw new IllegalStateException(); return new Control[] { this }; }
  // VolumeControl
  public int setLevel(int n) {
    level = Math.max(0, Math.min(100, n));
    if (slot >= 0) Sounds.loud(slot, muted ? 0 : level);
    Sounds.tell(this, PlayerListener.VOLUME_CHANGED, this);
    return level;
  }
  public int getLevel() { return level; }
  public void setMute(boolean b) { muted = b; if (slot >= 0) Sounds.loud(slot, b ? 0 : level); }
  public boolean isMuted() { return muted; }
  // ToneControl
  public void setSequence(byte[] b) {
    if (state >= PREFETCHED) throw new IllegalStateException();
    if (b == null) throw new IllegalArgumentException();
    int[] t = Sounds.tones(b);
    sound = t;
    length = t[t.length - 2];
  }
  // StopTimeControl
  public void setStopTime(long t) {}
  public long getStopTime() { return RESET; }
  // MIDIControl
  public boolean isBankQuerySupported() { return false; }
  public int[] getProgram(int c) throws MediaException { throw new MediaException(); }
  public int getChannelVolume(int c) { return -1; }
  public void setProgram(int c, int bank, int program) { shortMidiEvent(0xc0 | c, program, 0); }
  public void setChannelVolume(int c, int v) { shortMidiEvent(0xb0 | c, 7, v); }
  public int[] getBankList(boolean b) throws MediaException { throw new MediaException(); }
  public int[] getProgramList(int b) throws MediaException { throw new MediaException(); }
  public String getProgramName(int b, int p) throws MediaException { throw new MediaException(); }
  public String getKeyName(int b, int p, int k) throws MediaException { throw new MediaException(); }
  public void shortMidiEvent(int a, int b, int c) {
    if (a < 0x80 || a > 0xff || b < 0 || b > 127 || c < 0 || c > 127) throw new IllegalArgumentException();
    if (a >= 0xf0) return;
    if (live < 0) live = Sounds.begin(null, new int[] { 0x7fffffff, 0xff0000 }, 0, 0, 1, 100);
    Sounds.message(live, a << 16 | b << 8 | c);
  }
  private static int live = -1;
  public int longMidiEvent(byte[] b, int at, int n) { return n; }
}
