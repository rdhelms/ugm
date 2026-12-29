// What Android's classes for sound ask of the phone itself. Films are not shown: a file of one is refused, as one of an unknown kind is.
package android.media;

import java.io.*;
import java.util.*;
import ugm.*;

final class Sample { int id; byte[] file; short[] b; int moments, ears, rate; boolean gone; }
final class Stream { int id, priority, sound; Voice v; boolean paused, auto; float left, right; }
final class Pool extends Thread {
  final Object ref; final int kind; final Stream[] streams; final HashMap samples = new HashMap(); private final ArrayList waits = new ArrayList(); private int ids, streamIds; private boolean over;
  Pool(Object ref, int most, int kind) { super("SoundPool"); this.ref = ref; this.kind = kind; streams = new Stream[Math.max(1, Math.min(32, most))]; setDaemon(true); start(); }
  synchronized int load(byte[] file) { Sample s = new Sample(); s.id = ++ids; s.file = file; samples.put(Integer.valueOf(s.id), s); waits.add(s); notifyAll(); return s.id; }
  synchronized void release() { over = true; notifyAll(); for (int i = 0; i < streams.length; i++) if (streams[i] != null && streams[i].v != null) streams[i].v.end(); samples.clear(); }
  public void run() {
    while (true) {
      Sample s;
      synchronized (this) {
        while (waits.size() == 0 && !over) try { wait(); } catch (InterruptedException e) {}
        if (over) return;
        s = (Sample) waits.remove(0);
      }
      Tune t = Tune.of(s.file);
      s.file = null;
      if (t != null) { short[] b = t.all(); s.ears = t.ears; s.rate = t.rate; s.moments = Math.min(b.length, 524288) / t.ears; s.b = b; } // at most 1 MB, as in Android
      SoundPool$SoundPoolImpl.postEventFromNative(ref, 1, s.id, t == null ? -1 : 0, null);
    }
  }
  synchronized int play(int id, float left, float right, int priority, int loop, float rate) {
    Sample s = (Sample) samples.get(Integer.valueOf(id));
    if (s == null || s.b == null || s.moments == 0) return 0;
    int at = -1;
    for (int i = 0; i < streams.length && at < 0; i++) if (streams[i] == null || streams[i].v == null || !streams[i].paused && !streams[i].v.lives()) at = i;
    if (at < 0) for (int i = 0; i < streams.length; i++) if (streams[i].priority <= priority && (at < 0 || streams[i].priority < streams[at].priority || streams[i].priority == streams[at].priority && streams[i].id < streams[at].id)) at = i;
    if (at < 0) return 0;
    if (streams[at] != null && streams[at].v != null) streams[at].v.end();
    Stream n = streams[at] = new Stream();
    n.id = ++streamIds; n.priority = priority; n.sound = id; n.left = left; n.right = right;
    n.v = Voice.begin(s.b, s.moments, s.ears, (int) (s.rate * rate), 0, loop, false, kind, left, right, Math.min(priority, 900));
    return n.v == null ? 0 : n.id;
  }
  Stream of(int id) { for (int i = 0; i < streams.length; i++) if (streams[i] != null && streams[i].id == id && streams[i].v != null) return streams[i]; return null; }
}
final class SoundPool$SoundPoolImpl$Native {
  private static Pool of(SoundPool$SoundPoolImpl p) { return (Pool) Handles.at(p.mNativeContext); }
  static int native_setup(SoundPool$SoundPoolImpl p, Object ref, int most, int kind, int quality) { p.mNativeContext = Handles.of(new Pool(ref, most, kind)); return 0; }
  static void release(SoundPool$SoundPoolImpl p) { if (p.mNativeContext != 0) { of(p).release(); Handles.end(p.mNativeContext); p.mNativeContext = 0; } }
  static int _load(SoundPool$SoundPoolImpl p, String url, int priority) { return 0; }
  static int _load(SoundPool$SoundPoolImpl p, FileDescriptor f, long at, long n, int priority) { return p.mNativeContext == 0 ? 0 : of(p).load(Files.bytes(f, at, n)); }
  static boolean unload(SoundPool$SoundPoolImpl p, int id) { if (p.mNativeContext == 0) return false; Pool o = of(p); synchronized (o) { for (int i = 0; i < o.streams.length; i++) if (o.streams[i] != null && o.streams[i].sound == id && o.streams[i].v != null) o.streams[i].v.end(); return o.samples.remove(Integer.valueOf(id)) != null; } }
  static int play(SoundPool$SoundPoolImpl p, int id, float left, float right, int priority, int loop, float rate) { return p.mNativeContext == 0 ? 0 : of(p).play(id, left, right, priority, loop, rate); }
  private static void on(Stream s, boolean on) { if (s != null) { s.paused = !on; s.auto = false; s.v.go(on); } }
  private static Stream one(SoundPool$SoundPoolImpl p, int id) { return p.mNativeContext == 0 ? null : of(p).of(id); }
  static void pause(SoundPool$SoundPoolImpl p, int id) { on(one(p, id), false); }
  static void resume(SoundPool$SoundPoolImpl p, int id) { on(one(p, id), true); }
  static void autoPause(SoundPool$SoundPoolImpl p) { if (p.mNativeContext == 0) return; Stream[] a = of(p).streams; for (int i = 0; i < a.length; i++) if (a[i] != null && a[i].v != null && !a[i].paused && a[i].v.lives()) { on(a[i], false); a[i].auto = true; } }
  static void autoResume(SoundPool$SoundPoolImpl p) { if (p.mNativeContext == 0) return; Stream[] a = of(p).streams; for (int i = 0; i < a.length; i++) if (a[i] != null && a[i].auto) on(a[i], true); }
  static void stop(SoundPool$SoundPoolImpl p, int id) { Stream s = one(p, id); if (s != null) { s.v.end(); s.v = null; } }
  static void setVolume(SoundPool$SoundPoolImpl p, int id, float left, float right) { Stream s = one(p, id); if (s != null) { s.left = left; s.right = right; s.v.loud(left, right, 0); } }
  static void setPriority(SoundPool$SoundPoolImpl p, int id, int v) { Stream s = one(p, id); if (s != null) s.priority = v; }
  static void setLoop(SoundPool$SoundPoolImpl p, int id, int v) { Stream s = one(p, id); if (s != null) s.v.turns(v); }
  static void setRate(SoundPool$SoundPoolImpl p, int id, float v) { Stream s = one(p, id); if (s != null) { Sample a = (Sample) of(p).samples.get(Integer.valueOf(s.sound)); if (a != null) s.v.loud(s.left, s.right, (int) (a.rate * v)); } }
}

final class Player implements Runnable {
  static final int IDLE = 0, GIVEN = 1, READY = 2, PLAYS = 3, PAUSED = 4, STOPPED = 5, DONE = 6, WRONG = 7;
  final Object ref; int state, stream = 3, session = ++sessions; byte[] file; Tune t; Playing m; boolean again; float left = 1, right = 1; MediaPlayer next; static int sessions;
  Player(Object ref) { this.ref = ref; }
  void say(int what, int a, int b) { MediaPlayer.postEventFromNative(ref, what, a, b, null); }
  public void run() { // it came to its end
    if (state != PLAYS) return;
    state = DONE;
    if (next != null) { say(200, 2, 0); try { next.start(); } catch (IllegalStateException e) {} }
    say(2, 0, 0);
  }
  void reset() { if (m != null) m.end(); m = null; t = null; file = null; state = IDLE; again = false; left = right = 1; }
  boolean ready() { return state >= READY && state <= PAUSED || state == DONE; }
  void wrong() { state = WRONG; say(100, -38, 0); }
  int ms() { return t == null ? 0 : (int) (t.moments * 1000 / t.rate); }
}
final class MediaPlayer$Native {
  private static Player of(MediaPlayer p) { Player o = p.mNativeContext == 0 ? null : (Player) Handles.at(p.mNativeContext); if (o == null) throw new IllegalStateException(); return o; }
  static void native_init() {}
  static void native_setup(MediaPlayer p, Object ref) { p.mNativeContext = Handles.of(new Player(ref)); }
  static void native_finalize(MediaPlayer p) { _release(p); }
  static void _release(MediaPlayer p) { if (p.mNativeContext != 0) { of(p).reset(); Handles.end(p.mNativeContext); p.mNativeContext = 0; } }
  static void _reset(MediaPlayer p) { of(p).reset(); }
  static void _setVideoSurface(MediaPlayer p, android.view.Surface s) {}
  static void _setDataSource(MediaPlayer p, String path, String[] keys, String[] values) throws IOException { throw new IOException("setDataSource failed.: status=0x80000000"); } // the phone has no network
  static void _setDataSource(MediaPlayer p, FileDescriptor f, long at, long n) throws IOException { Player o = of(p); if (o.state != Player.IDLE) throw new IllegalStateException(); o.file = Files.bytes(f, at, n); o.state = Player.GIVEN; }
  private static boolean prepared(Player o) {
    if (o.state != Player.GIVEN && o.state != Player.STOPPED) throw new IllegalStateException();
    if (o.t == null) o.t = Tune.of(o.file);
    if (o.t == null) { o.state = Player.WRONG; return false; }
    if (o.m == null) { o.m = Playing.of(o.t, o.stream); o.m.end = o; o.m.again = o.again; o.m.loud(o.left, o.right); }
    o.state = Player.READY;
    return true;
  }
  static void prepare(MediaPlayer p) throws IOException { Player o = of(p); if (!prepared(o)) throw new IOException("Prepare failed.: status=0x1"); o.say(1, 0, 0); }
  static void prepareAsync(MediaPlayer p) { Player o = of(p); if (prepared(o)) o.say(1, 0, 0); else o.say(100, 1, -2147483648); }
  static void _start(MediaPlayer p) { Player o = of(p); if (!o.ready()) { o.wrong(); return; } o.state = Player.PLAYS; o.m.go(); }
  static void _pause(MediaPlayer p) { Player o = of(p); if (o.state == Player.PLAYS) { o.m.pause(); o.state = Player.PAUSED; } else if (o.state != Player.PAUSED && o.state != Player.DONE) o.wrong(); }
  static void _stop(MediaPlayer p) { Player o = of(p); if (!o.ready() && o.state != Player.STOPPED) { o.wrong(); return; } o.m.end(); o.m.place(0); o.state = Player.STOPPED; }
  static int getVideoWidth(MediaPlayer p) { return 0; }
  static int getVideoHeight(MediaPlayer p) { return 0; }
  static boolean isPlaying(MediaPlayer p) { return of(p).state == Player.PLAYS; }
  static void seekTo(MediaPlayer p, int ms) { Player o = of(p); if (!o.ready()) { o.wrong(); return; } o.m.place((long) Math.max(0, ms) * o.t.rate / 1000); if (o.state == Player.DONE) o.state = Player.PAUSED; o.say(4, 0, 0); }
  static int getCurrentPosition(MediaPlayer p) { Player o = of(p); return o.m == null ? 0 : (int) (o.m.place() * 1000 / o.t.rate); }
  static int getDuration(MediaPlayer p) { Player o = of(p); if (!o.ready() && o.state != Player.STOPPED) { o.wrong(); return -1; } return o.ms(); }
  static void setNextMediaPlayer(MediaPlayer p, MediaPlayer n) { of(p).next = n; }
  static void setAudioStreamType(MediaPlayer p, int kind) { of(p).stream = kind; }
  static void setLooping(MediaPlayer p, boolean v) { Player o = of(p); o.again = v; if (o.m != null) o.m.again = v; }
  static boolean isLooping(MediaPlayer p) { return of(p).again; }
  static void setVolume(MediaPlayer p, float l, float r) { Player o = of(p); o.left = l; o.right = r; if (o.m != null) o.m.loud(l, r); }
  static void setAudioSessionId(MediaPlayer p, int v) { of(p).session = v; }
  static int getAudioSessionId(MediaPlayer p) { return of(p).session; }
  static void attachAuxEffect(MediaPlayer p, int v) {}
  static void setAuxEffectSendLevel(MediaPlayer p, float v) {}
  static int native_invoke(MediaPlayer p, android.os.Parcel a, android.os.Parcel b) { if (b != null) { b.writeInt(0); b.setDataPosition(0); } return 0; }
  static boolean native_getMetadata(MediaPlayer p, boolean a, boolean b, android.os.Parcel c) { return false; }
  static int native_setMetadataFilter(MediaPlayer p, android.os.Parcel a) { return 0; }
  static int native_setRetransmitEndpoint(MediaPlayer p, String a, int b) { return -38; }
  static void updateProxyConfig(MediaPlayer p, android.net.ProxyProperties a) {}
}
final class MediaMetadataRetriever$Native {
  static void native_init() {}
  static void native_setup(MediaMetadataRetriever r) {}
  static void native_finalize(MediaMetadataRetriever r) { release(r); }
  static void release(MediaMetadataRetriever r) { if (r.mNativeContext != 0) Handles.end(r.mNativeContext); r.mNativeContext = 0; }
  static void setDataSource(MediaMetadataRetriever r, FileDescriptor f, long at, long n) { release(r); Tune t = Tune.of(Files.bytes(f, at, n)); if (t == null) throw new RuntimeException("setDataSource failed: status = 0x80000000"); r.mNativeContext = Handles.of(t); }
  static String extractMetadata(MediaMetadataRetriever r, int what) { Tune t = r.mNativeContext == 0 ? null : (Tune) Handles.at(r.mNativeContext); return t == null ? null : what == 9 ? String.valueOf(t.moments * 1000 / t.rate) : what == 16 ? "yes" : null; }
  static byte[] getEmbeddedPicture(MediaMetadataRetriever r, int kind) { return null; }
  static android.graphics.Bitmap _getFrameAtTime(MediaMetadataRetriever r, long at, int how) { return null; }
}

final class Track implements Runnable {
  Made m; Voice v; short[] all; int ears, size, frames, rate, stream, position, from, to, turns, marker, every; float left = 1, right = 1; Object ref; boolean fixed;
  int what; Track other; // as a Runnable: what to tell the program
  public void run() { AudioTrack.postEventFromNative(other.ref, what, 0, 0, null); }
  Runnable tells(int what) { Track r = new Track(); r.other = this; r.what = what; return r; }
}
final class AudioTrack$Native {
  private static Track of(AudioTrack a) { Track t = a.mNativeTrackInJavaObj == 0 ? null : (Track) Handles.at(a.mNativeTrackInJavaObj); if (t == null) throw new IllegalStateException("Unable to retrieve AudioTrack pointer"); return t; }
  static int native_setup(AudioTrack a, Object ref, int stream, int rate, int mask, int format, int bytes, int mode, int[] session) {
    Track t = new Track();
    t.ref = ref; t.stream = stream; t.rate = rate; t.ears = Integer.bitCount(mask); t.size = format == 3 ? 1 : 2; t.fixed = mode == 0;
    if (t.ears < 1 || t.ears > 2) return -17;
    t.frames = bytes / (t.ears * t.size);
    if (t.fixed) t.all = new short[t.frames * t.ears]; else { t.m = new Made(Math.max(t.frames, 1), t.ears, rate, stream); t.m.atMarker = t.tells(3); t.m.atEvery = t.tells(4); }
    if (session != null && session[0] == 0) session[0] = ++Player.sessions;
    a.mNativeTrackInJavaObj = Handles.of(t);
    return 0;
  }
  static void native_finalize(AudioTrack a) { native_release(a); }
  static void native_release(AudioTrack a) { if (a.mNativeTrackInJavaObj != 0) { Track t = of(a); if (t.v != null) t.v.end(); if (t.m != null) { t.m.flush(); t.m.end(); } Handles.end(a.mNativeTrackInJavaObj); a.mNativeTrackInJavaObj = 0; } }
  static void native_start(AudioTrack a) {
    Track t = of(a);
    if (!t.fixed) { t.m.go(); return; }
    if (t.v != null && t.v.lives()) { t.v.go(true); return; }
    t.v = Voice.begin(t.all, t.turns != 0 ? t.to : t.frames, t.ears, t.rate, t.turns != 0 ? t.from : 0, t.turns, false, t.stream, t.left, t.right, 800);
    if (t.v != null && t.position != (t.turns != 0 ? t.from : 0)) t.v.place(t.position);
  }
  static void native_stop(AudioTrack a) { Track t = of(a); if (t.fixed) { if (t.v != null) t.v.end(); t.v = null; t.position = 0; } else t.m.stop(); }
  static void native_pause(AudioTrack a) { Track t = of(a); if (t.fixed) { if (t.v != null) t.v.go(false); } else t.m.pause(); }
  static void native_flush(AudioTrack a) { Track t = of(a); if (!t.fixed) t.m.flush(); }
  private static int put(Track t, short[] s, int at, int n) { // samples; the answer too
    if (!t.fixed) return t.m.write(s, at, n / t.ears) * t.ears;
    n = Math.min(n, t.all.length);
    System.arraycopy(s, at, t.all, 0, n);
    return n;
  }
  static int native_write_short(AudioTrack a, short[] b, int at, int n, int format) { return put(of(a), b, at, n); }
  static int native_write_byte(AudioTrack a, byte[] b, int at, int n, int format) {
    Track t = of(a);
    short[] s = new short[n / t.size];
    for (int i = 0; i < s.length; i++) s[i] = (short) (t.size == 1 ? (b[at + i] & 255) - 128 << 8 : b[at + i * 2] & 255 | b[at + i * 2 + 1] << 8);
    return put(t, s, 0, s.length) * t.size;
  }
  static int native_reload_static(AudioTrack a) { Track t = of(a); if (t.v != null) t.v.end(); t.v = null; t.position = 0; return 0; }
  static int native_get_native_frame_count(AudioTrack a) { return of(a).frames; }
  static void native_setVolume(AudioTrack a, float l, float r) { Track t = of(a); t.left = l; t.right = r; if (t.m != null) t.m.loud(l, r); if (t.v != null) t.v.loud(l, r, 0); }
  static int native_set_playback_rate(AudioTrack a, int v) { Track t = of(a); t.rate = v; if (t.m != null) t.m.rate(v); if (t.v != null) t.v.loud(t.left, t.right, v); return 0; }
  static int native_get_playback_rate(AudioTrack a) { return of(a).rate; }
  static int native_set_marker_pos(AudioTrack a, int v) { Track t = of(a); t.marker = v; if (t.m != null) t.m.marker = v; return 0; }
  static int native_get_marker_pos(AudioTrack a) { return of(a).marker; }
  static int native_set_pos_update_period(AudioTrack a, int v) { Track t = of(a); t.every = v; if (t.m != null) t.m.every = v; return 0; }
  static int native_get_pos_update_period(AudioTrack a) { return of(a).every; }
  static int native_set_position(AudioTrack a, int v) { Track t = of(a); t.position = v; if (t.v != null) t.v.place(v); return 0; }
  static int native_get_position(AudioTrack a) { Track t = of(a); return t.fixed ? (t.v == null ? t.position : t.v.done()) : t.m.done(); }
  static int native_get_latency(AudioTrack a) { Track t = of(a); return (int) (t.frames * 1000L / t.rate); }
  static int native_get_timestamp(AudioTrack a, long[] to) { to[0] = native_get_position(a); to[1] = System.nanoTime(); return 0; }
  static int native_set_loop(AudioTrack a, int from, int to, int turns) { Track t = of(a); t.from = from; t.to = to; t.turns = turns; t.position = turns != 0 ? from : 0; return 0; }
  static int native_get_output_sample_rate(int stream) { return 44100; }
  static int native_get_min_buff_size(int rate, int ears, int format) { return (int) (4096L * rate / 44100 + 1) * ears * (format == 3 ? 1 : 2); }
  static int native_attachAuxEffect(AudioTrack a, int v) { return 0; }
  static void native_setAuxEffectSendLevel(AudioTrack a, float v) {}
}

final class ToneGenerator$Native {
  static void native_setup(ToneGenerator g, int stream, int loud) { g.mNativeContext = Handles.of(new Object[] { null, Integer.valueOf(stream), Float.valueOf((float) Math.max(0, Math.min(100, loud)) / 100) }); }
  static void native_finalize(ToneGenerator g) { release(g); }
  static void release(ToneGenerator g) { stopTone(g); if (g.mNativeContext != 0) Handles.end(g.mNativeContext); g.mNativeContext = 0; }
  static boolean startTone(ToneGenerator g, int tone, int ms) { if (g.mNativeContext == 0) return false; stopTone(g); Object[] o = (Object[]) Handles.at(g.mNativeContext); o[0] = Tones.begin(tone, ms, ((Integer) o[1]).intValue(), ((Float) o[2]).floatValue()); return o[0] != null; }
  static void stopTone(ToneGenerator g) { if (g.mNativeContext == 0) return; Object[] o = (Object[]) Handles.at(g.mNativeContext); if (o[0] != null) ((Voice) o[0]).end(); o[0] = null; }
  static int getAudioSessionId(ToneGenerator g) { return 0; }
}
final class AudioSystem$Native {
  static int muteMicrophone(boolean v) { return 0; }
  static boolean isMicrophoneMuted() { return true; }
  static boolean isStreamActive(int stream, int ms) { return Voice.any(stream); }
  static boolean isStreamActiveRemotely(int stream, int ms) { return false; }
  static boolean isSourceActive(int source) { return false; }
  static int setParameters(String s) { return 0; }
  static String getParameters(String s) { return ""; }
  static int getPrimaryOutputSamplingRate() { return 44100; }
  static int getPrimaryOutputFrameCount() { return 1024; }
  static int getOutputLatency(int stream) { return 50; }
  static int getDevicesForStream(int stream) { return 2; }
  static int checkAudioFlinger() { return 0; }
}
