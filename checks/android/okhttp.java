// Pages of the network are asked for as on a phone that has no network: no host is found.
package com.android.okhttp;

import java.io.*;
import java.net.*;

public class HttpHandler extends URLStreamHandler {
  protected URLConnection openConnection(URL u) throws IOException { return new Unreached(u); }
  protected URLConnection openConnection(URL u, Proxy p) throws IOException { return new Unreached(u); }
  protected int getDefaultPort() { return 80; }
}
public final class HttpsHandler extends HttpHandler {
  protected URLConnection openConnection(URL u) throws IOException { return new UnreachedSecure(u); }
  protected URLConnection openConnection(URL u, Proxy p) throws IOException { return new UnreachedSecure(u); }
  protected int getDefaultPort() { return 443; }
}
final class Unreached extends HttpURLConnection {
  Unreached(URL u) { super(u); }
  static IOException none(URL u) { return new UnknownHostException("Unable to resolve host \"" + u.getHost() + "\": No address associated with hostname"); }
  public void connect() throws IOException { throw none(url); }
  public void disconnect() {}
  public boolean usingProxy() { return false; }
  public int getResponseCode() throws IOException { throw none(url); }
  public InputStream getInputStream() throws IOException { throw none(url); }
  public OutputStream getOutputStream() throws IOException { throw none(url); }
}
final class UnreachedSecure extends javax.net.ssl.HttpsURLConnection {
  UnreachedSecure(URL u) { super(u); }
  public void connect() throws IOException { throw Unreached.none(url); }
  public void disconnect() {}
  public boolean usingProxy() { return false; }
  public int getResponseCode() throws IOException { throw Unreached.none(url); }
  public InputStream getInputStream() throws IOException { throw Unreached.none(url); }
  public OutputStream getOutputStream() throws IOException { throw Unreached.none(url); }
  public String getCipherSuite() { return null; }
  public java.security.cert.Certificate[] getLocalCertificates() { return null; }
  public java.security.cert.Certificate[] getServerCertificates() { return null; }
}
