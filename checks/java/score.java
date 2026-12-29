// A tune: messages of the kind that MIDI has, each after its time in milliseconds, until the message 0xff0000.
package ugm;

public final class Score {
  private Score() {}
  private static int[] fitted(int[] a, int n) { int[] b = new int[n]; System.arraycopy(a, 0, b, 0, n); return b; }
  private static int[] put(int[] a, int n, int ms, int message) {
    if (n + 2 > a.length) { int[] b = new int[a.length * 2]; System.arraycopy(a, 0, b, 0, n); a = b; }
    a[n] = ms;
    a[n + 1] = message;
    return a;
  }

  private static int four(byte[] b, int at) { return at + 4 <= b.length ? (b[at] & 255) << 24 | (b[at + 1] & 255) << 16 | (b[at + 2] & 255) << 8 | b[at + 3] & 255 : -1; }
  private static int two(byte[] b, int at) { return (b[at] << 8 | b[at + 1] & 255); }

  // A MIDI file: its tracks are read together, always the one whose next event comes first.
  private static int at;
  private static int number(byte[] b) { int v = 0; for (;;) { int c = b[at++]; v = v << 7 | c & 127; if (c >= 0) return v; } }
  public static synchronized int[] read(byte[] b) {
    int tracks = two(b, 10);
    int division = two(b, 12);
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
}
