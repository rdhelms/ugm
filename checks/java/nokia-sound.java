// The sounds of Nokia's phones: com.nokia.mid.sound of the Nokia UI API.
package com.nokia.mid.sound;

import javax.microedition.media.*;
import javax.microedition.media.control.VolumeControl;
import ugm.*;

public interface SoundListener { void soundStateChanged(Sound s, int state); }
public class Sound implements PlayerListener {
  public static final int FORMAT_TONE = 1, FORMAT_WAV = 5, SOUND_PLAYING = 0, SOUND_STOPPED = 1, SOUND_UNINITIALIZED = 3;
  private Playing player;
  private SoundListener listener;
  private int state = SOUND_UNINITIALIZED, gain = 255;
  public Sound(int hz, long ms) { init(hz, ms); }
  public Sound(byte[] b, int type) { init(b, type); }
  public static int getConcurrentSoundCount(int type) { return 1; }
  public static int[] getSupportedFormats() { return new int[] { FORMAT_TONE, FORMAT_WAV }; }
  private void use(Playing p) {
    if (player != null) player.close();
    player = p;
    player.setLevel(gain * 100 / 255);
    player.addPlayerListener(this);
    state = SOUND_STOPPED;
  }
  public void init(int hz, long ms) {
    if (ms <= 0 || hz < 0 || hz > 13288) throw new IllegalArgumentException();
    use(new Playing(Sounds.note(hz), (int) ms, hz == 0 ? 0 : 100));
  }
  public void init(byte[] b, int type) {
    if (b == null) throw new NullPointerException();
    if (type != FORMAT_TONE && type != FORMAT_WAV) throw new IllegalArgumentException();
    use(new Playing(b, type == FORMAT_TONE ? "audio/midi" : "audio/wav"));
  }
  public void play(int turns) {
    if (turns < 0) throw new IllegalArgumentException();
    try { player.stop(); player.setLoopCount(turns == 0 ? -1 : turns); player.prefetch(); player.setMediaTime(0); state = SOUND_PLAYING; player.start(); } catch (MediaException e) {}
  }
  public void resume() { try { player.start(); } catch (MediaException e) {} }
  public void stop() { try { player.stop(); } catch (MediaException e) {} }
  public void release() { player.close(); state = SOUND_UNINITIALIZED; }
  public int getState() { return state; }
  public int getGain() { return gain; }
  public void setGain(int n) { gain = Math.max(0, Math.min(255, n)); player.setLevel(gain * 100 / 255); }
  public void setSoundListener(SoundListener l) { listener = l; }
  public void playerUpdate(Player p, String event, Object data) {
    int s = event.equals(STARTED) ? SOUND_PLAYING : event.equals(STOPPED) || event.equals(END_OF_MEDIA) && p.getState() != Player.STARTED ? SOUND_STOPPED : event.equals(CLOSED) ? SOUND_UNINITIALIZED : -1;
    if (s < 0 || p != player) return;
    state = s;
    if (listener != null) listener.soundStateChanged(this, s);
  }
}
