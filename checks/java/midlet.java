// The program of a phone, javax.microedition.midlet of the Mobile Information Device Profile 2.0 (JSR 118).
package javax.microedition.midlet;

public class MIDletStateChangeException extends Exception { public MIDletStateChangeException() {} public MIDletStateChangeException(String s) { super(s); } }
public abstract class MIDlet {
  protected MIDlet() {}
  protected abstract void startApp() throws MIDletStateChangeException;
  protected abstract void pauseApp();
  protected abstract void destroyApp(boolean must) throws MIDletStateChangeException;
  public final void notifyDestroyed() { ugm.Suite.ended(); }
  public final void notifyPaused() {}
  public final void resumeRequest() {}
  public final String getAppProperty(String name) {
    if (name == null) throw new NullPointerException();
    return (String) ugm.Machine.manifest().get(name);
  }
  public final int checkPermission(String s) { return 0; }
  public final boolean platformRequest(String url) { return false; }
  // What the suite, which starts and ends the program, may call.
  public static final Access ACCESS = new Access();
}
final class Access extends ugm.Starter {
  public void start(MIDlet m) throws MIDletStateChangeException { m.startApp(); }
  public void end(MIDlet m) throws MIDletStateChangeException { m.destroyApp(true); }
}
