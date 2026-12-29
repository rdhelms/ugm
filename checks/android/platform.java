// What a program that NestedVM made into a class asks of the Java that it runs on. No other program has the files.
package org.ibex.nestedvm.util;

import java.io.*;
import java.net.*;
import java.util.*;

final class Held extends Seekable$Lock {
  private final Seekable s; private final long at, n; private final boolean shared; private boolean over;
  Held(Seekable s, long at, long n, boolean shared) { this.s = s; this.at = at; this.n = n; this.shared = shared; }
  public Seekable seekable() { return s; }
  public boolean isShared() { return shared; }
  public boolean isValid() { return !over; }
  public void release() { over = true; }
  public long position() { return at; }
  public long size() { return n; }
}
public class Platform {
  public static String getProperty(String s) { return System.getProperty(s); }
  public static boolean atomicCreateFile(File f) throws IOException { return f.createNewFile(); }
  public static Seekable$Lock lockFile(Seekable s, RandomAccessFile f, long at, long n, boolean shared) { return new Held(s, at, n, shared); }
  public static void socketHalfClose(Socket s, boolean out) throws IOException { if (out) s.shutdownOutput(); else s.shutdownInput(); }
  public static void socketSetKeepAlive(Socket s, boolean on) throws SocketException { s.setKeepAlive(on); }
  public static InetAddress inetAddressFromBytes(byte[] b) throws UnknownHostException { return InetAddress.getByAddress(b); }
  public static String timeZoneGetDisplayName(TimeZone z, boolean summer, boolean full, Locale l) { return z.getDisplayName(summer, full ? 1 : 0, l); }
  public static String timeZoneGetDisplayName(TimeZone z, boolean summer, boolean full) { return timeZoneGetDisplayName(z, summer, full, Locale.US); }
  public static void setFileLength(RandomAccessFile f, int n) throws IOException { f.setLength(n); }
  public static File[] listRoots() { return new File[] { new File("/") }; }
  public static File getRoot(File f) { return new File("/"); }
}
