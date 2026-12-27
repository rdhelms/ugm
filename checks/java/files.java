// Files of a phone's memory cards: javax.microedition.io.file (JSR 75). There are none.
package javax.microedition.io.file;

import java.io.*;
import java.util.*;
import javax.microedition.io.*;

public class ConnectionClosedException extends RuntimeException { public ConnectionClosedException() {} public ConnectionClosedException(String s) { super(s); } }
public class IllegalModeException extends RuntimeException { public IllegalModeException() {} public IllegalModeException(String s) { super(s); } }
public interface FileSystemListener { int ROOT_ADDED = 0, ROOT_REMOVED = 1; void rootChanged(int state, String s); }
public class FileSystemRegistry {
  private FileSystemRegistry() {}
  public static boolean addFileSystemListener(FileSystemListener l) { return true; }
  public static boolean removeFileSystemListener(FileSystemListener l) { return true; }
  public static Enumeration listRoots() { return new Vector().elements(); }
}
public interface FileConnection extends StreamConnection {
  boolean isOpen();
  OutputStream openOutputStream(long at) throws IOException;
  long totalSize();
  long availableSize();
  long usedSize();
  long directorySize(boolean b) throws IOException;
  long fileSize() throws IOException;
  boolean canRead();
  boolean canWrite();
  boolean isHidden();
  void setReadable(boolean b) throws IOException;
  void setWritable(boolean b) throws IOException;
  void setHidden(boolean b) throws IOException;
  Enumeration list() throws IOException;
  Enumeration list(String filter, boolean hidden) throws IOException;
  void create() throws IOException;
  void mkdir() throws IOException;
  boolean exists();
  boolean isDirectory();
  void delete() throws IOException;
  void rename(String s) throws IOException;
  void truncate(long at) throws IOException;
  void setFileConnection(String s) throws IOException;
  String getName();
  String getPath();
  String getURL();
  long lastModified();
}
