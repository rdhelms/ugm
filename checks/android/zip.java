package java.util.zip;

import java.util.Arrays;
import ugm.Handles;

final class CRC32$Native {
  private static final int[] TABLE = new int[256];
  static { for (int i = 0; i < 256; i++) { int c = i; for (int k = 0; k < 8; k++) c = (c & 1) != 0 ? c >>> 1 ^ 0xedb88320 : c >>> 1; TABLE[i] = c; } }
  static long updateImpl(CRC32 o, byte[] b, int from, int n, long v) {
    int c = ~(int) v;
    for (int i = from; i < from + n; i++) c = TABLE[(c ^ b[i]) & 255] ^ c >>> 8;
    return ~c & 0xffffffffL;
  }
  static long updateByteImpl(CRC32 o, byte b, long v) { return updateImpl(o, new byte[] { b }, 0, 1, v); }
}
final class Adler32$Native {
  static long updateImpl(Adler32 o, byte[] b, int from, int n, long v) {
    int x = (int) v & 0xffff;
    int y = (int) (v >> 16) & 0xffff;
    for (int i = from; i < from + n; i++) { x = (x + (b[i] & 255)) % 65521; y = (y + x) % 65521; }
    return (long) y << 16 | x;
  }
  static long updateByteImpl(Adler32 o, int b, long v) { return updateImpl(o, new byte[] { (byte) b }, 0, 1, v); }
}

final class Inflater$Native {
  static long createStream(Inflater f, boolean bare) { return Handles.of(new Unpacking(bare)); }
  static void endImpl(Inflater f, long at) { Handles.end(at); }
  private static Unpacking of(long at) { return (Unpacking) Handles.at(at); }
  static int getAdlerImpl(Inflater f, long at) { return (int) of(at).check; }
  static long getTotalInImpl(Inflater f, long at) { return of(at).taken; }
  static long getTotalOutImpl(Inflater f, long at) { return of(at).given; }
  static void resetImpl(Inflater f, long at) { Unpacking u = of(at); u.start(u.bare); }
  static void setDictionaryImpl(Inflater f, byte[] b, int from, int n, long at) { of(at).dictionary(b, from, n); }
  static void setInputImpl(Inflater f, byte[] b, int from, int n, long at) { of(at).input(b, from, n); }
  static int setFileInputImpl(Inflater f, java.io.FileDescriptor d, long place, int n, long at) {
    byte[] b = new byte[n];
    n = Math.max(0, ugm.Files.read(ugm.Files.open(d.getInt$()), place, b, 0, n));
    of(at).input(b, 0, n);
    return n;
  }
  static int inflateImpl(Inflater f, byte[] b, int from, int n, long at) throws DataFormatException {
    Unpacking u = of(at);
    long before = u.taken;
    int r = u.unpack(b, from, n);
    f.inRead += (int) (u.taken - before);
    if (u.wants) f.needsDictionary = true;
    if (u.state == Unpacking.DONE) f.finished = true;
    return r;
  }
}

// What is packed with "deflate" (RFC 1951, and its cover, RFC 1950), as it comes: when the bytes end within something, that is read
// again when there are more.
final class Unpacking {
  static final int COVER = 0, BLOCK = 1, STORED = 2, CODES = 3, CHECK = 4, DONE = 5;
  boolean bare, wants, last;
  int state, left, copy, back;
  long check, taken, given;
  private long supplied;
  private byte[] in;
  private int at, end;
  private int bits, have;      // read from `in` and not used yet
  private final byte[] window = new byte[32768];
  private int[] lengths, distances;
  Unpacking(boolean b) { start(b); }
  void start(boolean b) { bare = b; state = b ? BLOCK : COVER; bits = have = left = copy = 0; at = end = 0; in = new byte[0]; check = 1L; taken = given = supplied = 0L; wants = last = false; }
  void input(byte[] b, int from, int n) {
    int left = end - at - (int) (supplied - taken);      // bytes before that count as taken already, and are not used yet
    byte[] c = new byte[left + n];
    System.arraycopy(in, at, c, 0, left);
    System.arraycopy(b, from, c, left, n);
    in = c;
    end = c.length;
    at = 0;
    supplied = taken + n;
  }
  void dictionary(byte[] b, int from, int n) { for (int i = 0; i < n; i++) window[(int) (given + i) & 32767] = b[from + i]; base = n; check = 1L; wants = false; }
  private int base;
  private boolean need(int n) {
    while (have < n) { if (at == end) return false; bits |= (in[at++] & 255) << have; have += 8; }
    return true;
  }
  private int take(int n) { int v = bits & (1 << n) - 1; bits >>>= n; have -= n; return v; }
  // The number of a code, or -1: the bytes end within it. `t` has the lengths' counts (1 to 15) and then the symbols.
  private int code(int[] t) {
    int code = 0, first = 0, index = 0;
    for (int n = 1; n < 16; n++) {
      if (!need(n)) return -1;
      code |= bits >>> n - 1 & 1;
      int c = t[n];
      if (code - c < first) { take(n); return t[16 + index + code - first]; }
      index += c;
      first = first + c << 1;
      code <<= 1;
    }
    return -2;
  }
  private static int[] table(int[] sizes, int from, int n) {
    int[] t = new int[16 + n];
    for (int i = 0; i < n; i++) t[sizes[from + i]]++;
    t[0] = 0;
    int[] place = new int[16];
    for (int i = 1; i < 15; i++) place[i + 1] = place[i] + t[i];
    for (int i = 0; i < n; i++) if (sizes[from + i] != 0) t[16 + place[sizes[from + i]]++] = i;
    return t;
  }
  private static final int[] ORDER = { 16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15 };
  private int savedAt, savedBits, savedHave;
  private void mark() { savedAt = at; savedBits = bits; savedHave = have; }
  private boolean again() { at = savedAt; bits = savedBits; have = savedHave; return false; }
  private boolean header() throws DataFormatException {
    mark();
    if (!need(3)) return again();
    last = take(1) == 1;
    int kind = take(2);
    if (kind == 3) throw new DataFormatException("invalid block type");
    if (kind == 0) {
      take(have & 7);
      if (!need(16)) return again();
      int n = take(16);
      if (!need(16)) return again();
      if ((take(16) ^ 0xffff) != n) throw new DataFormatException("invalid stored block lengths");
      left = n;
      state = STORED;
      return true;
    }
    int[] sizes = new int[320];
    int a = 288, b = 30;
    if (kind == 1) for (int i = 0; i < 318; i++) sizes[i] = i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : i < 288 ? 8 : 5;
    else {
      if (!need(14)) return again();
      a = take(5) + 257;
      b = take(5) + 1;
      int c = take(4) + 4;
      int[] first = new int[19];
      for (int i = 0; i < c; i++) { if (!need(3)) return again(); first[ORDER[i]] = take(3); }
      int[] t = table(first, 0, 19);
      for (int i = 0; i < a + b; ) {
        int s = code(t);
        if (s == -1) return again();
        if (s < 0) throw new DataFormatException("invalid code lengths set");
        if (s < 16) { sizes[i++] = s; continue; }
        if (!need(s == 16 ? 2 : s == 17 ? 3 : 7)) return again();
        int n = s == 16 ? 3 + take(2) : s == 17 ? 3 + take(3) : 11 + take(7);
        int v = s == 16 && i > 0 ? sizes[i - 1] : 0;
        if (i + n > a + b) throw new DataFormatException("invalid bit length repeat");
        while (n-- > 0) sizes[i++] = v;
      }
    }
    lengths = table(sizes, 0, a);
    distances = table(sizes, a, b);
    state = CODES;
    return true;
  }
  int unpack(byte[] out, int from, int n) throws DataFormatException {
    int k = from, summed = from;
    int to = from + n;
    loop:
    while (state != DONE) {
      switch (state) {
        case COVER:
          if (!need(16)) break loop;
          int a = take(8);
          int b = take(8);
          if ((a & 15) != 8 || (a << 8 | b) % 31 != 0) throw new DataFormatException("incorrect header check");
          state = BLOCK;
          if ((b & 32) != 0) state = 6;
          break;
        case 6:
          if (wants) break loop;
          if (!need(16)) break loop;
          int c = take(8) << 8;
          c |= take(8);
          mark();
          if (!need(16)) break loop;
          check = ((long) c << 16 | take(8) << 8 | take(8)) & 0xffffffffL;
          wants = true;
          state = BLOCK;
          break loop;
        case BLOCK:
          if (!header()) break loop;
          break;
        case STORED:
          if (left == 0) { state = last ? CHECK : BLOCK; break; }
          if (k == to) break loop;
          if (!need(8)) break loop;
          give(out, k++, (byte) take(8));
          left--;
          break;
        case CODES:
          if (copy > 0) {
            if (k == to) break loop;
            for (; copy > 0 && k < to; copy--) give(out, k++, window[(int) (given - back) & 32767]);
            break;
          }
          if (k == to) break loop;
          mark();
          int s = code(lengths);
          if (s == -1) { again(); break loop; }
          if (s < 0) throw new DataFormatException("invalid literal/length code");
          if (s < 256) { give(out, k++, (byte) s); break; }
          if (s == 256) { state = last ? CHECK : BLOCK; break; }
          s -= 257;
          int more = s < 8 || s == 28 ? 0 : (s >> 2) - 1;
          int size = s == 28 ? 258 : s < 8 ? 3 + s : 3 + ((4 + (s & 3)) << more);
          if (!need(more)) { again(); break loop; }
          size += take(more);
          int d = code(distances);
          if (d == -1) { again(); break loop; }
          if (d < 0 || d > 29) throw new DataFormatException("invalid distance code");
          int e = d < 4 ? 0 : (d >> 1) - 1;
          if (!need(e)) { again(); break loop; }
          back = (d < 4 ? 1 + d : 1 + ((2 + (d & 1)) << e)) + take(e);
          if (back > given + base) throw new DataFormatException("invalid distance too far back");
          copy = size;
          break;
        default: // CHECK
          if (!bare) {
            take(have & 7);
            mark();
            if (!need(16)) { again(); break loop; }
            int high = take(8) << 8 | take(8);
            if (!need(16)) { again(); break loop; }
            int sum = high << 16 | take(8) << 8 | take(8);
            check = Adler32$Native.updateImpl(null, out, summed, k - summed, check);
            summed = k;
            if (sum != (int) check) throw new DataFormatException("incorrect data check");
          }
          state = DONE;
      }
    }
    if (!bare && k > summed) check = Adler32$Native.updateImpl(null, out, summed, k - summed, check);
    if (state == DONE) { at -= have >> 3; have = bits = 0; }
    taken = supplied - (state == DONE || k == to ? end - at : 0);
    return k - from;
  }
  private void give(byte[] out, int k, byte v) { out[k] = v; window[(int) given & 32767] = v; given++; }
}

final class Deflater$Native {
  static long createStream(Deflater d, int level, int strategy, boolean bare) { Packing s = new Packing(); s.bare = bare; return Handles.of(s); }
  static void endImpl(Deflater d, long at) { Handles.end(at); }
  private static Packing of(long at) { return (Packing) Handles.at(at); }
  static int getAdlerImpl(Deflater d, long at) { return (int) of(at).check; }
  static long getTotalInImpl(Deflater d, long at) { return of(at).taken; }
  static long getTotalOutImpl(Deflater d, long at) { return of(at).given; }
  static void resetImpl(Deflater d, long at) { Packing s = of(at); boolean b = s.bare; Packing n = new Packing(); n.bare = b; Handles.set((int) at, n); }
  static void setDictionaryImpl(Deflater d, byte[] b, int from, int n, long at) {}
  static void setLevelsImpl(Deflater d, int level, int strategy, long at) {}
  static void setInputImpl(Deflater d, byte[] b, int from, int n, long at) { Packing s = of(at); s.in = b; s.from = from; s.n = n; }
  static int deflateImpl(Deflater d, byte[] b, int from, int n, long at, int flush) {
    Packing s = of(at);
    int before = s.n;
    int r = s.pack(b, from, n, flush);
    d.inRead += before - s.n;
    if (s.done && s.outAt == s.outN) d.finished = true;
    return r;
  }
}
final class Packing { // what is packed: repeats are found, and written with the codes that every reader knows (fixed Huffman codes)
  boolean bare, begun, done;
  byte[] in = new byte[0];
  int from, n;
  long check = 1L, taken, given;
  private byte[] out = new byte[1024];
  int outAt, outN;
  private byte[] hold = new byte[4096];        // up to 32768 bytes that are written already, and those that are not
  private int start, filled, bits, have;
  private void put(int v, int n) { bits |= v << have; have += n; while (have >= 8) { byteOut(bits); bits >>>= 8; have -= 8; } }
  private void byteOut(int v) { if (outN == out.length) out = Arrays.copyOf(out, outN * 2); out[outN++] = (byte) v; }
  private void symbol(int s) {
    if (s < 144) put(Integer.reverse(0x30 + s) >>> 24, 8);
    else if (s < 256) put(Integer.reverse(0x190 + s - 144) >>> 23, 9);
    else if (s < 280) put(Integer.reverse(s - 256) >>> 25, 7);
    else put(Integer.reverse(0xc0 + s - 280) >>> 24, 8);
  }
  private void repeat(int size, int back) {
    int l = size - 3, e = l < 8 || size == 258 ? 0 : 29 - Integer.numberOfLeadingZeros(l);
    symbol(size == 258 ? 285 : l < 8 ? 257 + l : 261 + e * 4 + (l >> e & 3));
    if (e > 0) put(l & (1 << e) - 1, e);
    int d = back - 1;
    e = d < 4 ? 0 : 30 - Integer.numberOfLeadingZeros(d);
    put(Integer.reverse(d < 4 ? d : 2 + e * 2 + (d >> e & 1)) >>> 27, 5);
    if (e > 0) put(d & (1 << e) - 1, e);
  }
  private void block(boolean last) {
    put(last ? 3 : 2, 3);
    byte[] h = hold;
    int[] first = new int[8192], before = new int[filled];
    for (int i = 0; i < filled; ) {
      int size = 1, back = 0;
      if (i + 3 <= filled) {
        int key = ((h[i] & 255) * 506832829 + (h[i + 1] & 255) * 40503 + (h[i + 2] & 255) * 2654435) >>> 19;
        if (i >= start) for (int p = first[key] - 1, tries = 0; p >= 0 && i - p <= 32768 && tries < 32; p = before[p] - 1, tries++) {
          int m = 0, most = Math.min(258, filled - i);
          while (m < most && h[p + m] == h[i + m]) m++;
          if (m >= 3 && m > size) { size = m; back = i - p; if (m == most) break; }
        }
        before[i] = first[key];
        first[key] = i + 1;
      }
      if (i >= start) { if (back == 0) symbol(h[i] & 255); else repeat(size, back); }
      i += i < start ? 1 : size;
    }
    symbol(256);
    if (last && have > 0) put(0, 8 - have);
    int keep = Math.min(32768, filled);
    System.arraycopy(h, filled - keep, h, 0, keep);
    start = filled = keep;
  }
  int pack(byte[] b, int to, int room, int flush) {
    int k = 0;
    while (k < room) {
      if (outAt < outN) {
        int m = Math.min(outN - outAt, room - k);
        System.arraycopy(out, outAt, b, to + k, m);
        outAt += m;
        k += m;
        continue;
      }
      if (done) break;
      int m = Math.min(n, 65536 - filled);
      if (filled + m > hold.length) hold = Arrays.copyOf(hold, Math.min(65536, Math.max(hold.length * 2, filled + m)));
      System.arraycopy(in, from, hold, filled, m);
      check = Adler32$Native.updateImpl(null, in, from, m, check);
      from += m; n -= m; taken += m; filled += m;
      boolean end = flush == 4 && n == 0;
      if (filled < 65536 && !end && (flush == 0 || filled == start)) break;
      outAt = outN = 0;
      if (!begun && !bare) { byteOut(0x78); byteOut(0x9c); }
      begun = true;
      block(end);
      if (!end && n == 0 && flush != 0) { put(0, 3); if (have > 0) put(0, 8 - have); byteOut(0); byteOut(0); byteOut(255); byteOut(255); }
      if (end) { done = true; if (!bare) for (int i = 24; i >= 0; i -= 8) byteOut((int) (check >> i)); }
    }
    given += k;
    return k;
  }
}
