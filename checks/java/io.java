// The classes of java.io in the Connected Limited Device Configuration 1.1 (JSR 139).
package java.io;

public abstract class InputStream {
  public InputStream() {}
  public abstract int read() throws IOException;
  public int read(byte[] b) throws IOException { return read(b, 0, b.length); }
  public int read(byte[] b, int at, int n) throws IOException {
    if (at < 0 || n < 0 || at + n > b.length || at + n < 0) throw new IndexOutOfBoundsException();
    if (n == 0) return 0;
    int c = read();
    if (c < 0) return -1;
    b[at] = (byte) c;
    int i = 1;
    try {
      for (; i < n; i++) {
        c = read();
        if (c < 0) break;
        b[at + i] = (byte) c;
      }
    } catch (IOException e) {}
    return i;
  }
  public long skip(long n) throws IOException {
    long left = n;
    while (left > 0 && read() >= 0) left--;
    return n < 0 ? 0 : n - left;
  }
  public int available() throws IOException { return 0; }
  public void close() throws IOException {}
  public synchronized void mark(int most) {}
  public synchronized void reset() throws IOException { throw new IOException("mark/reset not supported"); }
  public boolean markSupported() { return false; }
}

public class ByteArrayInputStream extends InputStream {
  protected byte[] buf;
  protected int pos;
  protected int mark;
  protected int count;
  public ByteArrayInputStream(byte[] b) { buf = b; count = b.length; }
  public ByteArrayInputStream(byte[] b, int at, int n) { buf = b; pos = at; mark = at; count = Math.min(at + n, b.length); }
  public synchronized int read() { return pos < count ? buf[pos++] & 255 : -1; }
  public synchronized int read(byte[] b, int at, int n) {
    if (at < 0 || n < 0 || at + n > b.length || at + n < 0) throw new IndexOutOfBoundsException();
    if (pos >= count) return -1;
    if (n > count - pos) n = count - pos;
    if (n <= 0) return 0;
    System.arraycopy(buf, pos, b, at, n);
    pos += n;
    return n;
  }
  public synchronized long skip(long n) {
    if (n > count - pos) n = count - pos;
    if (n < 0) return 0;
    pos += (int) n;
    return n;
  }
  public synchronized int available() { return count - pos; }
  public boolean markSupported() { return true; }
  public void mark(int most) { mark = pos; }
  public synchronized void reset() { pos = mark; }
  public void close() throws IOException {}
}

public abstract class OutputStream {
  public OutputStream() {}
  public abstract void write(int v) throws IOException;
  public void write(byte[] b) throws IOException { write(b, 0, b.length); }
  public void write(byte[] b, int at, int n) throws IOException {
    if (at < 0 || n < 0 || at + n > b.length || at + n < 0) throw new IndexOutOfBoundsException();
    for (int i = 0; i < n; i++) write(b[at + i]);
  }
  public void flush() throws IOException {}
  public void close() throws IOException {}
}

public class ByteArrayOutputStream extends OutputStream {
  protected byte[] buf;
  protected int count;
  public ByteArrayOutputStream() { this(32); }
  public ByteArrayOutputStream(int n) {
    if (n < 0) throw new IllegalArgumentException("Negative initial size: " + n);
    buf = new byte[n];
  }
  private void room(int n) {
    if (n <= buf.length) return;
    byte[] b = new byte[Math.max(buf.length * 2, n)];
    System.arraycopy(buf, 0, b, 0, count);
    buf = b;
  }
  public synchronized void write(int v) { room(count + 1); buf[count++] = (byte) v; }
  public synchronized void write(byte[] b, int at, int n) {
    if (at < 0 || n < 0 || at + n > b.length || at + n < 0) throw new IndexOutOfBoundsException();
    room(count + n);
    System.arraycopy(b, at, buf, count, n);
    count += n;
  }
  public synchronized void reset() { count = 0; }
  public synchronized byte[] toByteArray() {
    byte[] b = new byte[count];
    System.arraycopy(buf, 0, b, 0, count);
    return b;
  }
  public int size() { return count; }
  public String toString() { return new String(buf, 0, count); }
  public synchronized void close() throws IOException {}
}

public interface DataInput {
  void readFully(byte[] b) throws IOException;
  void readFully(byte[] b, int at, int n) throws IOException;
  int skipBytes(int n) throws IOException;
  boolean readBoolean() throws IOException;
  byte readByte() throws IOException;
  int readUnsignedByte() throws IOException;
  short readShort() throws IOException;
  int readUnsignedShort() throws IOException;
  char readChar() throws IOException;
  int readInt() throws IOException;
  long readLong() throws IOException;
  float readFloat() throws IOException;
  double readDouble() throws IOException;
  String readUTF() throws IOException;
}
public interface DataOutput {
  void write(int v) throws IOException;
  void write(byte[] b) throws IOException;
  void write(byte[] b, int at, int n) throws IOException;
  void writeBoolean(boolean v) throws IOException;
  void writeByte(int v) throws IOException;
  void writeShort(int v) throws IOException;
  void writeChar(int v) throws IOException;
  void writeInt(int v) throws IOException;
  void writeLong(long v) throws IOException;
  void writeFloat(float v) throws IOException;
  void writeDouble(double v) throws IOException;
  void writeChars(String s) throws IOException;
  void writeUTF(String s) throws IOException;
}

public class DataInputStream extends InputStream implements DataInput {
  protected InputStream in;
  public DataInputStream(InputStream i) { in = i; }
  public int read() throws IOException { return in.read(); }
  public final int read(byte[] b) throws IOException { return in.read(b, 0, b.length); }
  public final int read(byte[] b, int at, int n) throws IOException { return in.read(b, at, n); }
  public final void readFully(byte[] b) throws IOException { readFully(b, 0, b.length); }
  public final void readFully(byte[] b, int at, int n) throws IOException {
    if (n < 0) throw new IndexOutOfBoundsException();
    for (int i = 0; i < n;) {
      int k = in.read(b, at + i, n - i);
      if (k < 0) throw new EOFException();
      i += k;
    }
  }
  public final int skipBytes(int n) throws IOException {
    int all = 0;
    while (all < n) {
      int k = (int) in.skip(n - all);
      if (k <= 0) break;
      all += k;
    }
    return all;
  }
  private int next() throws IOException {
    int v = in.read();
    if (v < 0) throw new EOFException();
    return v;
  }
  public final boolean readBoolean() throws IOException { return next() != 0; }
  public final byte readByte() throws IOException { return (byte) next(); }
  public final int readUnsignedByte() throws IOException { return next(); }
  public final short readShort() throws IOException { int a = next(); return (short) (a << 8 | next()); }
  public final int readUnsignedShort() throws IOException { int a = next(); return a << 8 | next(); }
  public final char readChar() throws IOException { int a = next(); return (char) (a << 8 | next()); }
  public final int readInt() throws IOException {
    int a = next();
    int b = next();
    int c = next();
    return a << 24 | b << 16 | c << 8 | next();
  }
  public final long readLong() throws IOException { long a = readInt(); return a << 32 | readInt() & 0xffffffffL; }
  public final float readFloat() throws IOException { return Float.intBitsToFloat(readInt()); }
  public final double readDouble() throws IOException { return Double.longBitsToDouble(readLong()); }
  public final String readUTF() throws IOException { return readUTF(this); }
  public static final String readUTF(DataInput in) throws IOException {
    byte[] b = new byte[in.readUnsignedShort()];
    in.readFully(b);
    char[] c = new char[b.length];
    int n = 0;
    for (int i = 0; i < b.length;) {
      int v = b[i] & 255;
      int more = v < 128 ? 0 : v >> 5 == 6 ? 1 : v >> 4 == 14 ? 2 : 3;
      if (more == 3 || i + more >= b.length) throw new UTFDataFormatException();
      for (int k = 1; k <= more; k++) if ((b[i + k] & 0xc0) != 0x80) throw new UTFDataFormatException();
      c[n++] = (char) (more == 0 ? v : more == 1 ? (v & 31) << 6 | b[i + 1] & 63 : (v & 15) << 12 | (b[i + 1] & 63) << 6 | b[i + 2] & 63);
      i += more + 1;
    }
    return new String(c, 0, n);
  }
  public long skip(long n) throws IOException { return in.skip(n); }
  public int available() throws IOException { return in.available(); }
  public void close() throws IOException { in.close(); }
  public synchronized void mark(int most) { in.mark(most); }
  public synchronized void reset() throws IOException { in.reset(); }
  public boolean markSupported() { return in.markSupported(); }
}

public class DataOutputStream extends OutputStream implements DataOutput {
  protected OutputStream out;
  protected int written;
  public DataOutputStream(OutputStream o) { out = o; }
  public void write(int v) throws IOException { out.write(v); written++; }
  public void write(byte[] b, int at, int n) throws IOException { out.write(b, at, n); written += n; }
  public void flush() throws IOException { out.flush(); }
  public void close() throws IOException { flush(); out.close(); }
  public final int size() { return written; }
  public final void writeBoolean(boolean v) throws IOException { write(v ? 1 : 0); }
  public final void writeByte(int v) throws IOException { write(v); }
  public final void writeShort(int v) throws IOException { write(v >> 8); write(v); }
  public final void writeChar(int v) throws IOException { write(v >> 8); write(v); }
  public final void writeInt(int v) throws IOException { write(v >> 24); write(v >> 16); write(v >> 8); write(v); }
  public final void writeLong(long v) throws IOException { writeInt((int) (v >> 32)); writeInt((int) v); }
  public final void writeFloat(float v) throws IOException { writeInt(Float.floatToIntBits(v)); }
  public final void writeDouble(double v) throws IOException { writeLong(Double.doubleToLongBits(v)); }
  public final void writeBytes(String s) throws IOException { for (int i = 0; i < s.length(); i++) write(s.charAt(i)); }
  public final void writeChars(String s) throws IOException { for (int i = 0; i < s.length(); i++) writeChar(s.charAt(i)); }
  public final void writeUTF(String s) throws IOException {
    int size = 0;
    for (int i = 0; i < s.length(); i++) { char c = s.charAt(i); size += c > 0 && c < 128 ? 1 : c < 0x800 ? 2 : 3; }
    if (size > 65535) throw new UTFDataFormatException();
    byte[] b = new byte[size + 2];
    b[0] = (byte) (size >> 8);
    b[1] = (byte) size;
    int n = 2;
    for (int i = 0; i < s.length(); i++) {
      char c = s.charAt(i);
      if (c > 0 && c < 128) b[n++] = (byte) c;
      else if (c < 0x800) { b[n++] = (byte) (0xc0 | c >> 6); b[n++] = (byte) (0x80 | c & 63); }
      else { b[n++] = (byte) (0xe0 | c >> 12); b[n++] = (byte) (0x80 | c >> 6 & 63); b[n++] = (byte) (0x80 | c & 63); }
    }
    write(b, 0, n);
  }
}

public class PrintStream extends OutputStream {
  private OutputStream out;
  private boolean failed;
  public PrintStream(OutputStream o) { out = o; }
  public PrintStream(OutputStream o, boolean flushes) { out = o; }
  public void flush() { try { out.flush(); } catch (IOException e) { failed = true; } }
  public void close() { try { out.close(); } catch (IOException e) { failed = true; } }
  public boolean checkError() { flush(); return failed; }
  protected void setError() { failed = true; }
  public void write(int v) { try { out.write(v); } catch (IOException e) { failed = true; } }
  public void write(byte[] b, int at, int n) { try { out.write(b, at, n); } catch (IOException e) { failed = true; } }
  public void print(String s) { byte[] b = ugm.Text.write(s == null ? "null" : s, ugm.Text.UTF8); write(b, 0, b.length); }
  public void print(Object o) { print(String.valueOf(o)); }
  public void print(char[] c) { print(new String(c)); }
  public void print(boolean v) { print(String.valueOf(v)); }
  public void print(char v) { print(String.valueOf(v)); }
  public void print(int v) { print(String.valueOf(v)); }
  public void print(long v) { print(String.valueOf(v)); }
  public void print(float v) { print(String.valueOf(v)); }
  public void print(double v) { print(String.valueOf(v)); }
  public void println() { write('\n'); }
  public synchronized void println(String s) { print(s); println(); }
  public void println(Object o) { println(String.valueOf(o)); }
  public void println(char[] c) { println(new String(c)); }
  public void println(boolean v) { println(String.valueOf(v)); }
  public void println(char v) { println(String.valueOf(v)); }
  public void println(int v) { println(String.valueOf(v)); }
  public void println(long v) { println(String.valueOf(v)); }
  public void println(float v) { println(String.valueOf(v)); }
  public void println(double v) { println(String.valueOf(v)); }
}

public abstract class Reader {
  protected Object lock;
  protected Reader() { lock = this; }
  protected Reader(Object o) { lock = o; }
  public int read() throws IOException { char[] c = new char[1]; return read(c, 0, 1) < 0 ? -1 : c[0]; }
  public int read(char[] c) throws IOException { return read(c, 0, c.length); }
  public abstract int read(char[] c, int at, int n) throws IOException;
  public long skip(long n) throws IOException {
    if (n < 0) throw new IllegalArgumentException("skip value is negative");
    long left = n;
    while (left > 0 && read() >= 0) left--;
    return n - left;
  }
  public boolean ready() throws IOException { return false; }
  public boolean markSupported() { return false; }
  public void mark(int most) throws IOException { throw new IOException("mark() not supported"); }
  public void reset() throws IOException { throw new IOException("reset() not supported"); }
  public abstract void close() throws IOException;
}
public class InputStreamReader extends Reader {
  private InputStream in;
  private int how;
  public InputStreamReader(InputStream i) { super(i); in = i; how = ugm.Text.LATIN; }
  public InputStreamReader(InputStream i, String s) throws UnsupportedEncodingException { super(i); in = i; how = ugm.Text.kind(s); }
  public int read() throws IOException { return ugm.Text.next(in, how); }
  public int read(char[] c, int at, int n) throws IOException {
    if (at < 0 || n < 0 || at + n > c.length) throw new IndexOutOfBoundsException();
    int i = 0;
    for (; i < n; i++) {
      int v = read();
      if (v < 0) return i == 0 ? -1 : i;
      c[at + i] = (char) v;
    }
    return i;
  }
  public boolean ready() throws IOException { return in.available() > 0; }
  public boolean markSupported() { return in.markSupported(); }
  public void mark(int most) throws IOException { in.mark(most * 3); }
  public void reset() throws IOException { in.reset(); }
  public void close() throws IOException { in.close(); }
}
public abstract class Writer {
  protected Object lock;
  protected Writer() { lock = this; }
  protected Writer(Object o) { lock = o; }
  public void write(int c) throws IOException { write(new char[] { (char) c }, 0, 1); }
  public void write(char[] c) throws IOException { write(c, 0, c.length); }
  public abstract void write(char[] c, int at, int n) throws IOException;
  public void write(String s) throws IOException { write(s.toCharArray(), 0, s.length()); }
  public void write(String s, int at, int n) throws IOException { write(s.substring(at, at + n)); }
  public abstract void flush() throws IOException;
  public abstract void close() throws IOException;
}
public class OutputStreamWriter extends Writer {
  private OutputStream out;
  private int how;
  public OutputStreamWriter(OutputStream o) { super(o); out = o; how = ugm.Text.LATIN; }
  public OutputStreamWriter(OutputStream o, String s) throws UnsupportedEncodingException { super(o); out = o; how = ugm.Text.kind(s); }
  public void write(char[] c, int at, int n) throws IOException { out.write(ugm.Text.write(new String(c, at, n), how)); }
  public void flush() throws IOException { out.flush(); }
  public void close() throws IOException { flush(); out.close(); }
}

public class IOException extends Exception { public IOException() {} public IOException(String s) { super(s); } }
public class EOFException extends IOException { public EOFException() {} public EOFException(String s) { super(s); } }
public class InterruptedIOException extends IOException { public int bytesTransferred; public InterruptedIOException() {} public InterruptedIOException(String s) { super(s); } }
public class UnsupportedEncodingException extends IOException { public UnsupportedEncodingException() {} public UnsupportedEncodingException(String s) { super(s); } }
public class UTFDataFormatException extends IOException { public UTFDataFormatException() {} public UTFDataFormatException(String s) { super(s); } }
