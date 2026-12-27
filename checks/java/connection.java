// Connections to other computers: javax.microedition.io of the Mobile Information Device Profile 2.0 (JSR 118). The machine is
// connected to nothing, so that opening one finds none.
package javax.microedition.io;

import java.io.*;

public class ConnectionNotFoundException extends IOException { public ConnectionNotFoundException() {} public ConnectionNotFoundException(String s) { super(s); } }
public interface Connection { void close() throws IOException; }
public interface InputConnection extends Connection { InputStream openInputStream() throws IOException; DataInputStream openDataInputStream() throws IOException; }
public interface OutputConnection extends Connection { OutputStream openOutputStream() throws IOException; DataOutputStream openDataOutputStream() throws IOException; }
public interface StreamConnection extends InputConnection, OutputConnection {}
public interface StreamConnectionNotifier extends Connection { StreamConnection acceptAndOpen() throws IOException; }
public interface ContentConnection extends StreamConnection { String getType(); String getEncoding(); long getLength(); }
public interface HttpConnection extends ContentConnection {
  String HEAD = "HEAD", GET = "GET", POST = "POST";
  int HTTP_OK = 200, HTTP_CREATED = 201, HTTP_ACCEPTED = 202, HTTP_NOT_AUTHORITATIVE = 203, HTTP_NO_CONTENT = 204, HTTP_RESET = 205, HTTP_PARTIAL = 206, HTTP_MULT_CHOICE = 300, HTTP_MOVED_PERM = 301,
    HTTP_MOVED_TEMP = 302, HTTP_SEE_OTHER = 303, HTTP_NOT_MODIFIED = 304, HTTP_USE_PROXY = 305, HTTP_TEMP_REDIRECT = 307, HTTP_BAD_REQUEST = 400, HTTP_UNAUTHORIZED = 401, HTTP_PAYMENT_REQUIRED = 402,
    HTTP_FORBIDDEN = 403, HTTP_NOT_FOUND = 404, HTTP_BAD_METHOD = 405, HTTP_NOT_ACCEPTABLE = 406, HTTP_PROXY_AUTH = 407, HTTP_CLIENT_TIMEOUT = 408, HTTP_CONFLICT = 409, HTTP_GONE = 410,
    HTTP_LENGTH_REQUIRED = 411, HTTP_PRECON_FAILED = 412, HTTP_ENTITY_TOO_LARGE = 413, HTTP_REQ_TOO_LONG = 414, HTTP_UNSUPPORTED_TYPE = 415, HTTP_UNSUPPORTED_RANGE = 416, HTTP_EXPECT_FAILED = 417,
    HTTP_INTERNAL_ERROR = 500, HTTP_NOT_IMPLEMENTED = 501, HTTP_BAD_GATEWAY = 502, HTTP_UNAVAILABLE = 503, HTTP_GATEWAY_TIMEOUT = 504, HTTP_VERSION = 505;
  String getURL();
  String getProtocol();
  String getHost();
  String getFile();
  String getRef();
  String getQuery();
  int getPort();
  String getRequestMethod();
  void setRequestMethod(String s) throws IOException;
  String getRequestProperty(String s);
  void setRequestProperty(String s, String v) throws IOException;
  int getResponseCode() throws IOException;
  String getResponseMessage() throws IOException;
  long getExpiration() throws IOException;
  long getDate() throws IOException;
  long getLastModified() throws IOException;
  String getHeaderField(String s) throws IOException;
  String getHeaderField(int n) throws IOException;
  int getHeaderFieldInt(String s, int other) throws IOException;
  long getHeaderFieldDate(String s, long other) throws IOException;
  String getHeaderFieldKey(int n) throws IOException;
}
public interface HttpsConnection extends HttpConnection { SecurityInfo getSecurityInfo() throws IOException; int getPort(); }
public interface SecurityInfo { String getProtocolVersion(); String getProtocolName(); String getCipherSuite(); }
public interface SocketConnection extends StreamConnection {
  byte DELAY = 0, LINGER = 1, KEEPALIVE = 2, RCVBUF = 3, SNDBUF = 4;
  void setSocketOption(byte o, int v) throws IllegalArgumentException, IOException;
  int getSocketOption(byte o) throws IllegalArgumentException, IOException;
  String getLocalAddress() throws IOException;
  int getLocalPort() throws IOException;
  String getAddress() throws IOException;
  int getPort() throws IOException;
}
public interface SecureConnection extends SocketConnection { SecurityInfo getSecurityInfo() throws IOException; }
public interface ServerSocketConnection extends StreamConnectionNotifier { String getLocalAddress() throws IOException; int getLocalPort() throws IOException; }
public interface CommConnection extends StreamConnection { int getBaudRate(); int setBaudRate(int n); }
public interface Datagram extends DataInput, DataOutput {
  String getAddress();
  byte[] getData();
  int getLength();
  int getOffset();
  void setAddress(String s) throws IOException;
  void setAddress(Datagram d);
  void setLength(int n);
  void setData(byte[] b, int at, int n);
  void reset();
}
public interface DatagramConnection extends Connection {
  int getMaximumLength() throws IOException;
  int getNominalLength() throws IOException;
  void send(Datagram d) throws IOException;
  void receive(Datagram d) throws IOException;
  Datagram newDatagram(int n) throws IOException;
  Datagram newDatagram(int n, String s) throws IOException;
  Datagram newDatagram(byte[] b, int n) throws IOException;
  Datagram newDatagram(byte[] b, int n, String s) throws IOException;
}
public interface UDPDatagramConnection extends DatagramConnection { String getLocalAddress() throws IOException; int getLocalPort() throws IOException; }
public class Connector {
  public static final int READ = 1, WRITE = 2, READ_WRITE = 3;
  private Connector() {}
  public static Connection open(String s) throws IOException {
    if (s == null || s.indexOf(':') < 0) throw new IllegalArgumentException();
    throw new ConnectionNotFoundException(s);
  }
  public static Connection open(String s, int mode) throws IOException { return open(s); }
  public static Connection open(String s, int mode, boolean timeouts) throws IOException { return open(s); }
  public static InputStream openInputStream(String s) throws IOException { return ((InputConnection) open(s)).openInputStream(); }
  public static DataInputStream openDataInputStream(String s) throws IOException { return ((InputConnection) open(s)).openDataInputStream(); }
  public static OutputStream openOutputStream(String s) throws IOException { return ((OutputConnection) open(s)).openOutputStream(); }
  public static DataOutputStream openDataOutputStream(String s) throws IOException { return ((OutputConnection) open(s)).openDataOutputStream(); }
}
public class PushRegistry {
  private PushRegistry() {}
  public static void registerConnection(String s, String midlet, String filter) throws ClassNotFoundException, IOException { throw new ConnectionNotFoundException(s); }
  public static boolean unregisterConnection(String s) { return false; }
  public static String[] listConnections(boolean b) { return new String[0]; }
  public static String getMIDlet(String s) { return null; }
  public static String getFilter(String s) { return null; }
  public static long registerAlarm(String midlet, long time) throws ClassNotFoundException, ConnectionNotFoundException { throw new ConnectionNotFoundException(midlet); }
}
