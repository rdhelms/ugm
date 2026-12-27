// A suite of programs for a phone: an archive whose manifest names each (MIDlet-1, MIDlet-2, ...: its name, its picture, its class).
package ugm;

import java.util.*;
import javax.microedition.lcdui.*;
import javax.microedition.midlet.*;

public abstract class Starter {
  public abstract void start(MIDlet m) throws MIDletStateChangeException;
  public abstract void end(MIDlet m) throws MIDletStateChangeException;
}

public final class Suite implements CommandListener, Runnable {
  private static MIDlet running;
  private static final Vector classes = new Vector();
  private static List list;
  private final String of;  // the class to start, or null
  private Suite(String s) { of = s; }

  static void start() throws Throwable {
    new Thread(new Events()).start();
    Vector names = new Vector();
    for (int i = 1; ; i++) {
      String s = (String) Machine.manifest().get("MIDlet-" + i);
      if (s == null) break;
      int a = s.indexOf(',');
      int b = s.lastIndexOf(',');
      if (b < 0) continue;
      names.addElement(s.substring(0, a).trim());
      classes.addElement(s.substring(b + 1).trim());
    }
    if (classes.size() == 1) { new Suite((String) classes.elementAt(0)).run(); return; }
    String title = (String) Machine.manifest().get("MIDlet-Name");
    list = new List(title == null ? "Games" : title, Choice.IMPLICIT);
    for (int i = 0; i < names.size(); i++) list.append((String) names.elementAt(i), null);
    list.setCommandListener(new Suite(null));
    Display.system().setCurrent(list);
  }
  public void commandAction(Command c, Displayable d) {
    if (list.getSelectedIndex() >= 0) new Thread(new Suite((String) classes.elementAt(list.getSelectedIndex()))).start();
  }
  public void run() {
    try {
      String name = of.replace('/', '.');
      MIDlet m = (MIDlet) Class.forName(name).newInstance();
      running = m;
      Display.owner(m);
      MIDlet.ACCESS.start(m);
    } catch (Throwable t) {
      System.err.print("Exception in thread \"main\" ");
      t.printStackTrace();
      failed(t);
    }
  }
  public static MIDlet running() { return running; }
  public static void ended() {
    if (list != null) { running = null; Display.system().setCurrent(list); return; }
    Machine.exit(0);
  }
  static void failed(Throwable t) {
    Alert a = new Alert("Error", "The program stopped: " + t, null, AlertType.ERROR);
    a.setTimeout(Alert.FOREVER);
    Display.system().setCurrent(a);
  }
}
final class Events implements Runnable {
  public void run() { Display.work(); }
}
