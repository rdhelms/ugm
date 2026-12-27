// Sounds and what plays them: javax.microedition.media of the Mobile Information Device Profile 2.0 (JSR 118) and of the Mobile
// Media API (JSR 135). The work is done in sounds.java.
package javax.microedition.media;

import java.io.*;
import ugm.*;

public class MediaException extends Exception { public MediaException() {} public MediaException(String s) { super(s); } }
public interface Control {}
public interface Controllable { Control[] getControls(); Control getControl(String s); }
public interface TimeBase { long getTime(); }
final class SystemTime implements TimeBase { public long getTime() { return System.currentTimeMillis() * 1000; } }
public interface PlayerListener {
  String STARTED = "started", STOPPED = "stopped", END_OF_MEDIA = "endOfMedia", DURATION_UPDATED = "durationUpdated", DEVICE_UNAVAILABLE = "deviceUnavailable", DEVICE_AVAILABLE = "deviceAvailable",
    VOLUME_CHANGED = "volumeChanged", ERROR = "error", CLOSED = "closed", SIZE_CHANGED = "sizeChanged", STOPPED_AT_TIME = "stoppedAtTime", RECORD_STARTED = "recordStarted", RECORD_STOPPED = "recordStopped",
    RECORD_ERROR = "recordError", BUFFERING_STARTED = "bufferingStarted", BUFFERING_STOPPED = "bufferingStopped";
  void playerUpdate(Player p, String event, Object data);
}
public interface Player extends Controllable {
  int UNREALIZED = 100, REALIZED = 200, PREFETCHED = 300, STARTED = 400, CLOSED = 0;
  long TIME_UNKNOWN = -1;
  void realize() throws MediaException;
  void prefetch() throws MediaException;
  void start() throws MediaException;
  void stop() throws MediaException;
  void deallocate();
  void close();
  void setTimeBase(TimeBase t) throws MediaException;
  TimeBase getTimeBase();
  long setMediaTime(long t) throws MediaException;
  long getMediaTime();
  int getState();
  long getDuration();
  String getContentType();
  void setLoopCount(int n);
  void addPlayerListener(PlayerListener l);
  void removePlayerListener(PlayerListener l);
}
public final class Manager {
  public static final String TONE_DEVICE_LOCATOR = "device://tone", MIDI_DEVICE_LOCATOR = "device://midi";
  private static final TimeBase TIME = new SystemTime();
  private Manager() {}
  public static String[] getSupportedContentTypes(String protocol) { return new String[] { "audio/midi", "audio/x-wav", "audio/x-tone-seq", "audio/sp-midi", "audio/wav" }; }
  public static String[] getSupportedProtocols(String type) { return new String[] { "device", "resource" }; }
  public static TimeBase getSystemTimeBase() { return TIME; }
  public static Player createPlayer(String where) throws IOException, MediaException {
    if (where == null) throw new IllegalArgumentException();
    if (where.equals(TONE_DEVICE_LOCATOR)) return new Playing(null, "audio/x-tone-seq");
    if (where.equals(MIDI_DEVICE_LOCATOR)) return new Playing(null, "audio/midi");
    if (where.startsWith("resource:")) {
      byte[] b = Machine.file(Machine.straight(where.substring(where.charAt(9) == '/' ? 10 : 9)));
      if (b == null) throw new IOException("no file " + where);
      return new Playing(b, "");
    }
    throw new MediaException("cannot play " + where);
  }
  public static Player createPlayer(InputStream in, String type) throws IOException, MediaException {
    if (in == null) throw new IllegalArgumentException();
    return new Playing(Bytes.all(in), type == null ? "" : type.toLowerCase());
  }
  public static Player createPlayer(javax.microedition.media.protocol.DataSource s) throws IOException, MediaException { throw new MediaException("no such source"); }
  public static void playTone(int note, int ms, int volume) throws MediaException {
    if (note < 0 || note > 127 || ms <= 0) throw new IllegalArgumentException();
    Sounds.tone(note, ms, Math.max(0, Math.min(100, volume)));
  }
}
