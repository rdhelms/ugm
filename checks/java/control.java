// What a player lets a program set: javax.microedition.media.control of the Mobile Media API (JSR 135).
package javax.microedition.media.control;

import java.io.*;
import javax.microedition.media.*;

public interface VolumeControl extends Control { void setMute(boolean b); boolean isMuted(); int setLevel(int n); int getLevel(); }
public interface ToneControl extends Control {
  byte VERSION = -2, TEMPO = -3, RESOLUTION = -4, BLOCK_START = -5, BLOCK_END = -6, PLAY_BLOCK = -7, SET_VOLUME = -8, REPEAT = -9, C4 = 60, SILENCE = -1;
  void setSequence(byte[] b);
}
public interface StopTimeControl extends Control { long RESET = Long.MAX_VALUE; void setStopTime(long t); long getStopTime(); }
public interface MIDIControl extends Control {
  int NOTE_ON = 0x90, CONTROL_CHANGE = 0xb0;
  boolean isBankQuerySupported();
  int[] getProgram(int c) throws MediaException;
  int getChannelVolume(int c);
  void setProgram(int c, int bank, int program);
  void setChannelVolume(int c, int v);
  int[] getBankList(boolean b) throws MediaException;
  int[] getProgramList(int b) throws MediaException;
  String getProgramName(int b, int p) throws MediaException;
  String getKeyName(int b, int p, int k) throws MediaException;
  void shortMidiEvent(int a, int b, int c);
  int longMidiEvent(byte[] b, int at, int n);
}
public interface RateControl extends Control { int setRate(int n); int getRate(); int getMaxRate(); int getMinRate(); }
public interface TempoControl extends RateControl { int setTempo(int n); int getTempo(); }
public interface PitchControl extends Control { int setPitch(int n); int getPitch(); int getMaxPitch(); int getMinPitch(); }
public interface MetaDataControl extends Control {
  String AUTHOR_KEY = "author", COPYRIGHT_KEY = "copyright", DATE_KEY = "date", TITLE_KEY = "title";
  String[] getKeys();
  String getKeyValue(String s);
}
public interface FramePositioningControl extends Control { int seek(int n); int skip(int n); long mapFrameToTime(int n); int mapTimeToFrame(long t); }
public interface GUIControl extends Control { int USE_GUI_PRIMITIVE = 0; Object initDisplayMode(int mode, Object o); }
public interface VideoControl extends GUIControl {
  int USE_DIRECT_VIDEO = 1;
  void setDisplayLocation(int x, int y);
  int getDisplayX();
  int getDisplayY();
  void setVisible(boolean b);
  void setDisplaySize(int w, int h) throws MediaException;
  void setDisplayFullScreen(boolean b) throws MediaException;
  int getSourceWidth();
  int getSourceHeight();
  int getDisplayWidth();
  int getDisplayHeight();
  byte[] getSnapshot(String s) throws MediaException;
}
public interface RecordControl extends Control {
  void setRecordStream(OutputStream o);
  void setRecordLocation(String s) throws IOException, MediaException;
  String getContentType();
  void startRecord();
  void stopRecord();
  void commit() throws IOException;
  int setRecordSizeLimit(int n) throws MediaException;
  void reset() throws IOException;
}
