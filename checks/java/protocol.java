// Sources of sounds that a program makes itself: javax.microedition.media.protocol of the Mobile Media API (JSR 135).
package javax.microedition.media.protocol;

import java.io.IOException;
import javax.microedition.media.*;

public class ContentDescriptor {
  private final String type;
  public ContentDescriptor(String s) { type = s; }
  public String getContentType() { return type; }
}
public interface SourceStream extends Controllable {
  int NOT_SEEKABLE = 0, SEEKABLE_TO_START = 1, RANDOM_ACCESSIBLE = 2;
  ContentDescriptor getContentDescriptor();
  long getContentLength();
  int getTransferSize();
  int read(byte[] b, int at, int n) throws IOException;
  long seek(long to) throws IOException;
  long tell();
  int getSeekType();
}
public abstract class DataSource implements Controllable {
  private final String where;
  public DataSource(String s) { where = s; }
  public String getLocator() { return where; }
  public abstract void connect() throws IOException;
  public abstract void disconnect();
  public abstract void start() throws IOException;
  public abstract void stop() throws IOException;
  public abstract String getContentType();
  public abstract SourceStream[] getStreams();
}
