// The phone's services, which a program reaches through Android's own classes: they answer in the program's process.
package ugm;

import android.app.*;
import android.content.*;
import android.content.pm.*;
import android.content.res.*;
import android.graphics.*;
import android.hardware.display.*;
import android.hardware.input.*;
import android.os.*;
import android.util.*;
import android.view.*;
import java.io.File;
import java.util.*;

public final class Phone { // starts it all
  static final String APK = "/data/app/game.apk";
  static final int USER = 10000;
  private static boolean on;
  public static void leave(int why, String words) { // the program ends itself, or a fault ends it; a touch starts it again
    if (on) try { Home.show(words); } catch (Throwable t) { t.printStackTrace(); }
    Machine.exit(why);
    for (;;) Thread.yield();
  }
  static void start() throws Throwable {
    on = true;
    Thread.setDefaultUncaughtExceptionHandler(new Faulty());
    Files.open(APK, 0101);
    new Hands().start();
    ServiceManager.addService("activity", new Activities());
    ServiceManager.addService("package", new Packages());
    ServiceManager.addService("window", new Windows());
    ServiceManager.addService("display", new Displays());
    ServiceManager.addService("input", new Inputs());
    ServiceManager.addService("power", new Power());
    ServiceManager.addService("notification", new Notes());
    ServiceManager.addService("alarm", new Alarms());
    ServiceManager.addService("vibrator", new Shakes());
    ServiceManager.addService("audio", new Loudness());
    ServiceManager.addService("input_method", new Typing());
    ServiceManager.addService("accessibility", new Accessible());
    ServiceManager.addService("user", new Users());
    ServiceManager.addService("connectivity", new Network());
    ServiceManager.addService("clipboard", new Clips());
    ServiceManager.addService("mount", new Cards());
    ServiceManager.addService("servicediscovery", new Nearby());
    ActivityThread.main(new String[0]);
  }
  static Configuration configuration() {
    Configuration c = new Configuration();
    c.setToDefaults();
    int w = Screen.wide * 160 / Screen.DENSITY, h = (Screen.high - Screen.barHigh()) * 160 / Screen.DENSITY;
    c.fontScale = 1;
    c.setLocale(Locale.US);
    c.touchscreen = 3; c.keyboard = 2; c.keyboardHidden = 1; c.hardKeyboardHidden = 1; c.navigation = 2; c.navigationHidden = 1;
    c.orientation = Screen.wide < Screen.high ? 1 : 2;
    c.screenLayout = 0x40 | (Screen.SHORT == 480 ? 0x20 : 0x10) | 2;
    c.uiMode = 0x11;
    c.densityDpi = Screen.DENSITY;
    c.screenWidthDp = c.compatScreenWidthDp = w; c.screenHeightDp = c.compatScreenHeightDp = h;
    c.smallestScreenWidthDp = c.compatSmallestScreenWidthDp = Screen.SHORT * 160 / Screen.DENSITY;
    c.mcc = 310; c.mnc = 260;
    return c;
  }
  static DisplayMetrics metrics() { DisplayMetrics m = new DisplayMetrics(); m.setToDefaults(); m.widthPixels = Screen.SHORT; m.heightPixels = Screen.LONG; m.densityDpi = Screen.DENSITY; m.density = m.scaledDensity = Screen.DENSITY / 160f; m.xdpi = m.ydpi = Screen.DENSITY; return m; }
}

// ----- the program, as its manifest tells of it

final class Packages extends IPackageManager$Rest {
  static PackageParser$Package game;
  private static final PackageUserState STATE = new PackageUserState();
  static synchronized PackageParser$Package game() {
    if (game != null) return game;
    PackageParser p = new PackageParser(Phone.APK);
    game = p.parsePackage(new File(Phone.APK), Phone.APK, Phone.metrics(), 0);
    if (game == null) Phone.leave(1, p.getParseError() == -12 ? "It asks for a newer Android." : "This app cannot be read."); // -12: INSTALL_FAILED_OLDER_SDK
    ApplicationInfo a = game.applicationInfo;
    a.sourceDir = a.publicSourceDir = game.mScanPath = Phone.APK;
    a.dataDir = "/data/data/" + a.packageName;
    a.nativeLibraryDir = "/data/app-lib/" + a.packageName;
    a.uid = Phone.USER;
    a.enabled = true;
    a.flags |= 0x800000;
    if (Files.at(a.dataDir) == null) { Files.directory(a.dataDir); }
    if (Files.at(a.nativeLibraryDir) == null) Files.directory(a.nativeLibraryDir);
    return game;
  }
  static boolean mine(String name) { return game().packageName.equals(name); }
  static ApplicationInfo application(int flags) { return PackageParser.generateApplicationInfo(game(), flags, STATE, 0); }
  private static final String[] CLOSED = { "android.permission.CALL_PHONE" };
  public PackageInfo getPackageInfo(String name, int flags, int user) {
    if (!mine(name)) return null;
    HashSet granted = new HashSet(game.requestedPermissions);
    PackageInfo p = PackageParser.generatePackageInfo(game, null, flags, 0L, 0L, granted, STATE, 0);
    if ((flags & 64) != 0 && p.signatures == null) p.signatures = new Signature[] { new Signature(new byte[] { 0x30, 0 }) };
    return p;
  }
  public ApplicationInfo getApplicationInfo(String name, int flags, int user) {
    if (mine(name)) return application(flags);
    if (name.equals("android")) { ApplicationInfo a = new ApplicationInfo(); a.packageName = name; a.uid = 1000; a.flags = 1; return a; }
    return null;
  }
  public int getPackageUid(String name, int user) { return mine(name) ? Phone.USER : -1; }
  public String[] getPackagesForUid(int uid) { return uid == Phone.USER ? new String[] { game().packageName } : null; }
  public String getNameForUid(int uid) { return uid == Phone.USER ? game().packageName : null; }
  public String[] currentToCanonicalPackageNames(String[] n) { return n; }
  public String[] canonicalToCurrentPackageNames(String[] n) { return n; }
  static boolean named(PackageParser$Component c, ComponentName n) { return n.getPackageName().equals(game().packageName) && c.className.equals(n.getClassName()); }
  static PackageParser$Activity activity(ArrayList all, ComponentName n) { for (int i = 0; i < all.size(); i++) if (named((PackageParser$Component) all.get(i), n)) return (PackageParser$Activity) all.get(i); return null; }
  public ActivityInfo getActivityInfo(ComponentName n, int flags, int user) { PackageParser$Activity a = activity(game().activities, n); return a == null ? null : PackageParser.generateActivityInfo(a, flags, STATE, 0); }
  public ActivityInfo getReceiverInfo(ComponentName n, int flags, int user) { PackageParser$Activity a = activity(game().receivers, n); return a == null ? null : PackageParser.generateActivityInfo(a, flags, STATE, 0); }
  public ServiceInfo getServiceInfo(ComponentName n, int flags, int user) { for (int i = 0; i < game().services.size(); i++) { PackageParser$Service s = (PackageParser$Service) game.services.get(i); if (named(s, n)) return PackageParser.generateServiceInfo(s, flags, STATE, 0); } return null; }
  public ProviderInfo getProviderInfo(ComponentName n, int flags, int user) { for (int i = 0; i < game().providers.size(); i++) { PackageParser$Provider s = (PackageParser$Provider) game.providers.get(i); if (named(s, n)) return PackageParser.generateProviderInfo(s, flags, STATE, 0); } return null; }
  static List providers() { return providers(0); }
  static List providers(int flags) { ArrayList r = new ArrayList(); for (int i = 0; i < game().providers.size(); i++) { ProviderInfo p = PackageParser.generateProviderInfo((PackageParser$Provider) game.providers.get(i), 0x808 | flags, STATE, 0); if (p != null && p.enabled) r.add(p); } return r; }
  private static boolean fits(PackageParser$Component c, Intent i, String type) {
    ComponentName n = i.getComponent();
    if (n != null) return named(c, n);
    if (i.getPackage() != null && !mine(i.getPackage())) return false;
    return filter(c, i, type) != null;
  }
  private static IntentFilter filter(PackageParser$Component c, Intent i, String type) {
    for (int k = 0; k < c.intents.size(); k++) { IntentFilter f = (IntentFilter) c.intents.get(k); if (f.match(i.getAction(), type, i.getScheme(), i.getData(), i.getCategories(), "ugm") >= 0) return f; }
    return null;
  }
  static List found(Intent i, String type, int flags, int kind) { // kind: 0 activities, 1 receivers, 2 services
    ArrayList r = new ArrayList(), all = kind == 0 ? game().activities : kind == 1 ? game().receivers : game().services;
    for (int k = 0; k < all.size(); k++) {
      PackageParser$Component c = (PackageParser$Component) all.get(k);
      if (!fits(c, i, type)) continue;
      ResolveInfo o = new ResolveInfo();
      if (kind == 2) { o.serviceInfo = PackageParser.generateServiceInfo((PackageParser$Service) c, flags, STATE, 0); if (o.serviceInfo == null || !o.serviceInfo.enabled) continue; }
      else { o.activityInfo = PackageParser.generateActivityInfo((PackageParser$Activity) c, flags, STATE, 0); if (o.activityInfo == null || !o.activityInfo.enabled) continue; }
      o.filter = filter(c, i, type);
      ComponentInfo q = kind == 2 ? (ComponentInfo) o.serviceInfo : (ComponentInfo) o.activityInfo;
      o.labelRes = q.labelRes; o.nonLocalizedLabel = q.nonLocalizedLabel; o.icon = q.icon;
      r.add(o);
    }
    return r;
  }
  static ResolveInfo first(List l) { return l.size() == 0 ? null : (ResolveInfo) l.get(0); }
  public ResolveInfo resolveIntent(Intent i, String type, int flags, int user) { return first(found(i, type, flags, 0)); }
  public List queryIntentActivities(Intent i, String type, int flags, int user) { return found(i, type, flags, 0); }
  public List queryIntentReceivers(Intent i, String type, int flags, int user) { return found(i, type, flags, 1); }
  public ResolveInfo resolveService(Intent i, String type, int flags, int user) { return first(found(i, type, flags, 2)); }
  public List queryIntentServices(Intent i, String type, int flags, int user) { return found(i, type, flags, 2); }
  public ParceledListSlice getInstalledPackages(int flags, int user) { ArrayList l = new ArrayList(); l.add(getPackageInfo(game().packageName, flags, 0)); return new ParceledListSlice(l); }
  public ParceledListSlice getInstalledApplications(int flags, int user) { ArrayList l = new ArrayList(); l.add(application(flags)); return new ParceledListSlice(l); }
  public ProviderInfo resolveContentProvider(String name, int flags, int user) { List l = providers(flags); for (int i = 0; i < l.size(); i++) if (((ProviderInfo) l.get(i)).authority.equals(name)) return (ProviderInfo) l.get(i); return null; }
  static int allowed(String permission) { return game().requestedPermissions.contains(permission) ? 0 : -1; }
  public int checkPermission(String p, String name) { return mine(name) ? allowed(p) : -1; }
  public int checkUidPermission(String p, int uid) { return allowed(p); }
  public boolean hasSystemFeature(String f) { return f.equals("android.hardware.touchscreen") || f.equals("android.hardware.faketouch") || f.equals("android.hardware.sensor.accelerometer") || f.equals("android.hardware.screen.portrait") || f.equals("android.hardware.screen.landscape"); }
  public String getInstallerPackageName(String name) { return null; }
  public int getComponentEnabledSetting(ComponentName n, int user) { return 0; }
  public int getApplicationEnabledSetting(String name, int user) { return 0; }
  public void setComponentEnabledSetting(ComponentName n, int state, int flags, int user) {}
}

// ----- the activities: which is seen, and the order in which each is told so

final class Record { // of an activity
  final Binder token = new Binder(); final ActivityInfo info; final Intent intent; Record caller; String who; int code; // whom it answers, and with what number
  int answer; Intent data; ArrayList answers; boolean finishing, stopped, paused, seen; int wanted;
  Record(ActivityInfo i, Intent n) { info = i; intent = n; wanted = i.screenOrientation; }
}
final class Job { // of a service
  final Binder token = new Binder(); final ServiceInfo info; boolean started; int number; final ArrayList bound = new ArrayList();
  Job(ServiceInfo i) { info = i; }
}
final class Bound { IServiceConnection to; Intent intent; IBinder answer; boolean asked; }
final class Listens { IIntentReceiver to; IntentFilter when; }
final class Sends extends IIntentSender$Stub { // what PendingIntent holds
  final int kind; final Intent[] all;
  Sends(int kind, Intent[] all) { this.kind = kind; this.all = all; }
  public int send(int code, Intent more, String type, IIntentReceiver done, String permission) {
    Intent i = new Intent(all[all.length - 1]);
    if (more != null) i.fillIn(more, 0);
    Activities a = Activities.ONE;
    if (kind == 2) { i.addFlags(0x10000000); a.startActivity(null, null, i, null, null, null, -1, 0, null, null, null); }
    else if (kind == 1) a.broadcast(i);
    else if (kind == 4) a.startService(null, i, null, 0);
    if (done != null) try { done.performReceive(i, code, null, null, false, false, 0); } catch (RemoteException e) {}
    return 0;
  }
}
final class Activities extends ActivityManagerNative$Rest {
  static Activities ONE;
  IApplicationThread app;
  private final ArrayList stack = new ArrayList(), jobs = new ArrayList(), listeners = new ArrayList();
  private final HashMap published = new HashMap();
  private Record next;          // starts as soon as the one that is seen has paused
  private boolean home;         // no activity is left
  Activities() { ONE = this; }
  private Record top() { for (int i = stack.size() - 1; i >= 0; i--) if (!((Record) stack.get(i)).finishing) return (Record) stack.get(i); return null; }
  private Record of(IBinder token) { for (int i = stack.size() - 1; i >= 0; i--) if (((Record) stack.get(i)).token == token) return (Record) stack.get(i); return null; }

  public synchronized void attachApplication(IApplicationThread t) throws RemoteException {
    app = t;
    ApplicationInfo a = Packages.application(0);
    HashMap services = new HashMap();
    String[] names = { "package", "window", "alarm" };
    for (int i = 0; i < names.length; i++) services.put(names[i], ServiceManager.getService(names[i]));
    Bundle settings = new Bundle();
    t.bindApplication(a.processName, a, Packages.providers(), null, null, null, false, null, null, null, 0, false, false, false, Phone.configuration(), CompatibilityInfo.DEFAULT_COMPATIBILITY_INFO, services, settings);
    launch();
  }
  synchronized void launch() { // as if its icon on the home screen were touched
    Intent i = new Intent("android.intent.action.MAIN");
    i.addCategory("android.intent.category.LAUNCHER");
    ResolveInfo r = Packages.first(Packages.found(i, null, 0, 0));
    if (r == null) { i = new Intent("android.intent.action.MAIN"); r = Packages.first(Packages.found(i, null, 0, 0)); }
    if (r == null) throw new RuntimeException("The program has no activity to start with.");
    i.setClassName(r.activityInfo.packageName, r.activityInfo.name);
    i.addFlags(0x10200000);
    home = false;
    start(new Record(r.activityInfo, i));
  }
  boolean atHome() { return home; }
  private void start(Record r) {
    Record was = top();
    stack.add(r);
    if (was != null && !was.paused) { next = r; pause(was); } else go(r);
  }
  private void pause(Record r) { r.paused = true; try { app.schedulePauseActivity(r.token, r.finishing, !r.finishing, 0); } catch (RemoteException e) {} }
  private void go(Record r) {
    try {
      Windows.ONE.orient(r);
      if (!r.seen) {
        r.seen = true;
        app.scheduleLaunchActivity(r.intent, r.token, System.identityHashCode(r), r.info, Phone.configuration(), CompatibilityInfo.DEFAULT_COMPATIBILITY_INFO, 2, null, null, null, false, true, null, null, false);
      } else {
        if (r.answers != null) { app.scheduleSendResult(r.token, r.answers); r.answers = null; }
        if (r.stopped) { r.stopped = false; app.scheduleWindowVisibility(r.token, true); }
        app.scheduleResumeActivity(r.token, 2, false);
      }
      r.paused = false;
      Windows.ONE.focus();
    } catch (RemoteException e) {}
  }
  public synchronized void activityPaused(IBinder token) {
    Record r = next;
    next = null;
    if (r == null) r = top();
    if (r != null) { if (r.paused || !r.seen) go(r); } else ended();
  }
  private void ended() { // the home screen is seen again
    destroyed();
    home = true;
    Home.show(null);
  }
  private void destroyed() { for (int i = 0; i < stack.size(); i++) { Record r = (Record) stack.get(i); if (r.finishing && r != next) { stack.remove(i--); if (r.seen) try { app.scheduleDestroyActivity(r.token, true, 0); } catch (RemoteException e) {} } } }
  public void activityResumed(IBinder token) {}
  public synchronized void activityIdle(IBinder token, Configuration c, boolean stop) {
    Record t = top();
    for (int i = 0; i < stack.size(); i++) {
      Record r = (Record) stack.get(i);
      if (r == t || r.finishing || r.stopped || !r.paused || !r.seen) continue;
      if (t != null && !hides(t)) continue;
      r.stopped = true;
      try { app.scheduleStopActivity(r.token, false, 0); } catch (RemoteException e) {}
    }
    destroyed();
  }
  static boolean hides(Record r) { // nothing of what is under it is seen
    try {
      TypedArray a = Resources.getSystem().newTheme().obtainStyledAttributes(r.info.getThemeResource(), WINDOW);
      boolean clear = a.getBoolean(0, false) || a.getBoolean(1, false);
      a.recycle();
      return !clear;
    } catch (RuntimeException e) { return true; }
  }
  private static final int[] WINDOW = { android.R$attr.windowIsTranslucent, android.R$attr.windowIsFloating };
  public void activityStopped(IBinder token, Bundle state, Bitmap picture, CharSequence what) {}
  public void activitySlept(IBinder token) {}
  public void activityDestroyed(IBinder token) {}

  public int startActivity(IApplicationThread t, String name, Intent i, String type, IBinder to, String who, int code, int flags, String profile, ParcelFileDescriptor f, Bundle options) { return begin(i, type, to, who, code); }
  // What the programs that every phone comes with do for others: a browser, a mail program, a gallery, a dialler. Here the person is as if they had left them at once.
  private static final String COMMON = " android.intent.action.VIEW android.intent.action.SEND android.intent.action.SENDTO android.intent.action.PICK android.intent.action.GET_CONTENT android.intent.action.DIAL android.intent.action.WEB_SEARCH android.intent.action.RINGTONE_PICKER android.intent.action.CHOOSER android.media.action.IMAGE_CAPTURE ";
  private synchronized int begin(Intent i, String type, IBinder to, String who, int code) {
    Record from = to == null ? null : of(to);
    ResolveInfo o = Packages.first(Packages.found(i, type, 0, 0));
    if (o == null) {
      Machine.log("The program asks for another one: " + i);
      if (i.getComponent() != null || i.getPackage() != null && Packages.mine(i.getPackage())) return -2;
      if (from != null && code >= 0) answer(from, who, code, 0, null);
      return i.getAction() != null && COMMON.contains(" " + i.getAction() + " ") || String.valueOf(i.getAction()).startsWith("android.settings.") ? 0 : -1;
    }
    ActivityInfo info = o.activityInfo;
    i = new Intent(i);
    i.setClassName(info.packageName, info.name);
    int flags = i.getFlags();
    Record top = top();
    boolean one = info.launchMode >= 2;
    if ((one || (flags & 0x04000000) != 0) && code < 0) { // what is above it goes
      for (int k = stack.size() - 1; k >= 0; k--) {
        Record r = (Record) stack.get(k);
        if (r.finishing || !r.info.name.equals(info.name)) continue;
        if (!one && info.launchMode == 0 && (flags & 0x20000000) == 0) k--;
        for (int j = stack.size() - 1; j > k; j--) { Record q = (Record) stack.get(j); if (q != top || q.info.name.equals(info.name)) q.finishing = true; }
        if (k >= 0 && stack.get(k) == r) {
          give(r, i);
          if (top != r && top != null) { top.finishing = true; if (!top.paused) pause(top); }
          return 3;
        }
        break;
      }
    }
    if (top != null && top.info.name.equals(info.name) && code < 0 && !top.finishing && (info.launchMode == 1 || (flags & 0x20000000) != 0)) { give(top, i); return 3; }
    Record r = new Record(info, i);
    if (code >= 0) { r.caller = from; r.who = who; r.code = code; } else r.code = -1;
    if ((flags & 0x8000) != 0) for (int k = 0; k < stack.size(); k++) if (stack.get(k) != top) ((Record) stack.get(k)).finishing = true;
    Record was = top();
    stack.add(r);
    if ((flags & 0x8000) != 0 && was != null) was.finishing = true;
    if (was != null && !was.paused) { next = r; pause(was); } else if (next == null) go(r);
    return 0;
  }
  private void give(Record r, Intent i) { ArrayList l = new ArrayList(); l.add(i); try { app.scheduleNewIntent(l, r.token); } catch (RemoteException e) {} }
  public int startActivities(IApplicationThread t, String name, Intent[] all, String[] types, IBinder to, Bundle options, int user) { int r = 0; for (int i = 0; i < all.length; i++) r = begin(all[i], types == null ? null : types[i], to, null, -1); return r; }
  private void answer(Record to, String who, int code, int result, Intent data) {
    ResultInfo a = new ResultInfo(who, code, result, data);
    if (to.answers == null) to.answers = new ArrayList();
    to.answers.add(a);
    if (!to.paused && to == top()) { try { app.scheduleSendResult(to.token, to.answers); } catch (RemoteException e) {} to.answers = null; }
  }
  public synchronized boolean finishActivity(IBinder token, int result, Intent data) {
    Record r = of(token);
    if (r == null || r.finishing) return r != null;
    boolean seen = r == top();
    r.finishing = true;
    if (r.caller != null && r.code >= 0 && !r.caller.finishing) answer(r.caller, r.who, r.code, result, data);
    if (seen && !r.paused) pause(r); else if (!seen || r.paused) destroyed();
    return true;
  }
  public synchronized boolean finishActivityAffinity(IBinder token) { Record r = of(token); for (int i = 0; i < stack.size(); i++) if (stack.get(i) != r) ((Record) stack.get(i)).finishing = true; return finishActivity(token, 0, null); }
  public void finishSubActivity(IBinder token, String who, int code) { for (int i = stack.size() - 1; i >= 0; i--) { Record r = (Record) stack.get(i); if (r.caller != null && r.caller.token == token && r.code == code) finishActivity(r.token, 0, null); } }
  public synchronized boolean moveActivityTaskToBack(IBinder token, boolean always) { home = true; Home.show(null); return true; }
  synchronized void back() { home = false; Windows.ONE.focus(); Screen.compose(); if (top() == null) launch(); }
  public boolean willActivityBeVisible(IBinder token) { Record r = of(token); return r != null && !r.finishing; }
  public int getTaskForActivity(IBinder token, boolean root) { return stack.size() > 0 && (!root || ((Record) stack.get(0)).token == token) ? 1 : -1; }
  public String getCallingPackage(IBinder token) { Record r = of(token); return r != null && r.caller != null ? r.caller.info.packageName : null; }
  public ComponentName getCallingActivity(IBinder token) { Record r = of(token); return r != null && r.caller != null ? new ComponentName(r.caller.info.packageName, r.caller.info.name) : null; }
  public ComponentName getActivityClassForToken(IBinder token) { Record r = of(token); return r == null ? null : new ComponentName(r.info.packageName, r.info.name); }
  public String getPackageForToken(IBinder token) { return Packages.game().packageName; }
  public synchronized void setRequestedOrientation(IBinder token, int how) { Record r = of(token); if (r == null || r.wanted == how) return; r.wanted = how; if (r == top()) Windows.ONE.orient(r); }
  public int getRequestedOrientation(IBinder token) { Record r = of(token); return r == null ? -1 : r.wanted; }
  synchronized void changed(Configuration c) { // the phone was turned: an activity that does not see to that itself starts anew
    try {
      app.scheduleConfigurationChanged(c);
      Record r = top();
      if (r == null || !r.seen) return;
      int own = r.info.configChanges;
      int all = Packages.game().applicationInfo.targetSdkVersion < 13 ? 0x80 : 0x480;
      if ((own & all) == all) app.scheduleActivityConfigurationChanged(r.token); else app.scheduleRelaunchActivity(r.token, null, null, all, false, c);
    } catch (RemoteException e) {}
  }
  public Configuration getConfiguration() { return Phone.configuration(); }
  public void overridePendingTransition(IBinder token, String name, int in, int out) {}
  public boolean convertFromTranslucent(IBinder token) { return false; }
  public boolean convertToTranslucent(IBinder token) { return false; }
  public void setImmersive(IBinder token, boolean v) {}
  public void reportActivityFullyDrawn(IBinder token) {}
  public List getTasks(int most, int flags, IThumbnailReceiver to) {
    ArrayList l = new ArrayList();
    Record r = top();
    if (r == null) return l;
    ActivityManager$RunningTaskInfo t = new ActivityManager$RunningTaskInfo();
    t.id = 1; t.numActivities = t.numRunning = stack.size();
    t.topActivity = new ComponentName(r.info.packageName, r.info.name);
    Record b = (Record) stack.get(0);
    t.baseActivity = new ComponentName(b.info.packageName, b.info.name);
    l.add(t);
    return l;
  }
  public List getRunningAppProcesses() {
    ArrayList l = new ArrayList();
    ActivityManager$RunningAppProcessInfo p = new ActivityManager$RunningAppProcessInfo(Packages.game().packageName, 1000, new String[] { Packages.game().packageName });
    p.uid = Phone.USER;
    p.importance = 100;
    l.add(p);
    return l;
  }
  public synchronized List getServices(int most, int flags) {
    ArrayList l = new ArrayList();
    for (int k = 0; k < jobs.size() && k < most; k++) {
      Job j = (Job) jobs.get(k);
      ActivityManager$RunningServiceInfo s = new ActivityManager$RunningServiceInfo();
      s.service = named(j); s.process = Packages.game().packageName; s.pid = 1000; s.uid = Phone.USER; s.started = j.started; s.clientCount = j.bound.size();
      l.add(s);
    }
    return l;
  }
  public void getMemoryInfo(ActivityManager$MemoryInfo m) { m.availMem = 200L << 20; m.totalMem = 512L << 20; m.threshold = 48L << 20; m.lowMemory = false; }
  public ConfigurationInfo getDeviceConfigurationInfo() { ConfigurationInfo c = new ConfigurationInfo(); c.reqTouchScreen = 3; c.reqKeyboardType = 2; c.reqNavigation = 2; c.reqGlEsVersion = 0x10001; return c; }
  public boolean isUserAMonkey() { return false; }

  // ----- what goes to all who listen

  public Intent registerReceiver(IApplicationThread t, String name, IIntentReceiver to, IntentFilter when, String permission, int user) {
    Intent i = new Intent("android.intent.action.BATTERY_CHANGED");
    i.putExtra("level", 100); i.putExtra("scale", 100); i.putExtra("status", 5); i.putExtra("plugged", 1); i.putExtra("health", 2); i.putExtra("present", true); i.putExtra("voltage", 4200); i.putExtra("temperature", 250);
    boolean battery = when.hasAction(i.getAction());
    if (to != null) synchronized (listeners) { Listens l = new Listens(); l.to = to; l.when = when; listeners.add(l); }
    if (battery && to != null) try { app.scheduleRegisteredReceiver(to, i, 0, null, null, false, true, 0, 2); } catch (RemoteException e) {}
    return battery ? i : null;
  }
  public void unregisterReceiver(IIntentReceiver to) { synchronized (listeners) { for (int i = listeners.size() - 1; i >= 0; i--) if (((Listens) listeners.get(i)).to == to) listeners.remove(i); } }
  void broadcast(Intent i) {
    try {
      synchronized (listeners) {
        if (i.getComponent() == null) for (int k = 0; k < listeners.size(); k++) { Listens l = (Listens) listeners.get(k); if (l.when.match(i.getAction(), i.getType(), i.getScheme(), i.getData(), i.getCategories(), "ugm") >= 0) app.scheduleRegisteredReceiver(l.to, i, -1, null, null, false, false, 0, 2); }
      }
      List r = Packages.found(i, i.getType(), 0, 1);
      for (int k = 0; k < r.size(); k++) { Intent j = new Intent(i); ActivityInfo a = ((ResolveInfo) r.get(k)).activityInfo; j.setClassName(a.packageName, a.name); app.scheduleReceiver(j, a, CompatibilityInfo.DEFAULT_COMPATIBILITY_INFO, -1, null, null, false, 0, 2); }
    } catch (RemoteException e) {}
  }
  public int broadcastIntent(IApplicationThread t, Intent i, String type, IIntentReceiver done, int code, String data, Bundle more, String permission, int op, boolean ordered, boolean sticky, int user) {
    broadcast(i);
    if (done != null) try { app.scheduleRegisteredReceiver(done, i, code, data, more, false, false, 0, 2); } catch (RemoteException e) {}
    return 0;
  }
  public void finishReceiver(IBinder who, int code, String data, Bundle more, boolean abort) {}
  public IIntentSender getIntentSender(int kind, String name, IBinder token, String who, int code, Intent[] all, String[] types, int flags, Bundle options, int user) { return new Sends(kind, all); }
  public void cancelIntentSender(IIntentSender s) {}
  public String getPackageForIntentSender(IIntentSender s) { return Packages.game().packageName; }

  // ----- services

  private Job job(Intent i, boolean make) {
    ResolveInfo o = Packages.first(Packages.found(i, i.getType(), 0, 2));
    if (o == null) return null;
    for (int k = 0; k < jobs.size(); k++) { Job j = (Job) jobs.get(k); if (j.info.name.equals(o.serviceInfo.name)) return j; }
    if (!make) return null;
    Job j = new Job(o.serviceInfo);
    jobs.add(j);
    try { app.scheduleCreateService(j.token, j.info, CompatibilityInfo.DEFAULT_COMPATIBILITY_INFO, 2); } catch (RemoteException e) {}
    return j;
  }
  private static ComponentName named(Job j) { return new ComponentName(j.info.packageName, j.info.name); }
  public synchronized ComponentName startService(IApplicationThread t, Intent i, String type, int user) {
    Job j = job(i, true);
    if (j == null) return null;
    j.started = true;
    try { app.scheduleServiceArgs(j.token, false, ++j.number, 0, i); } catch (RemoteException e) {}
    return named(j);
  }
  private void perhapsEnd(Job j) { if (!j.started && j.bound.size() == 0 && jobs.remove(j)) try { app.scheduleStopService(j.token); } catch (RemoteException e) {} }
  public synchronized int stopService(IApplicationThread t, Intent i, String type, int user) { Job j = job(i, false); if (j == null) return 0; j.started = false; perhapsEnd(j); return 1; }
  public synchronized boolean stopServiceToken(ComponentName n, IBinder token, int number) { for (int k = 0; k < jobs.size(); k++) { Job j = (Job) jobs.get(k); if (j.token == token && (number < 0 || number == j.number)) { j.started = false; perhapsEnd(j); return true; } } return false; }
  public synchronized int bindService(IApplicationThread t, IBinder token, Intent i, String type, IServiceConnection to, int flags, int user) {
    Job j = job(i, true);
    if (j == null) return 0;
    Bound b = new Bound();
    b.to = to; b.intent = i;
    for (int k = 0; k < j.bound.size(); k++) { Bound o = (Bound) j.bound.get(k); if (o.answer != null) b.answer = o.answer; }
    boolean first = j.bound.size() == 0;
    j.bound.add(b);
    try { if (b.answer != null) to.connected(named(j), b.answer); else if (first) app.scheduleBindService(j.token, i, false, 2); } catch (RemoteException e) {}
    return 1;
  }
  public synchronized void publishService(IBinder token, Intent i, IBinder answer) {
    for (int k = 0; k < jobs.size(); k++) {
      Job j = (Job) jobs.get(k);
      if (j.token == token) for (int m = 0; m < j.bound.size(); m++) { Bound b = (Bound) j.bound.get(m); if (b.answer == null && answer != null) { b.answer = answer; try { b.to.connected(named(j), answer); } catch (RemoteException e) {} } }
    }
  }
  public synchronized boolean unbindService(IServiceConnection to) {
    for (int k = 0; k < jobs.size(); k++) {
      Job j = (Job) jobs.get(k);
      for (int m = 0; m < j.bound.size(); m++) {
        Bound b = (Bound) j.bound.get(m);
        if (b.to.asBinder() != to.asBinder()) continue;
        j.bound.remove(m);
        if (j.bound.size() == 0) try { app.scheduleUnbindService(j.token, b.intent); } catch (RemoteException e) {}
        perhapsEnd(j);
        return true;
      }
    }
    return false;
  }
  public void unbindFinished(IBinder token, Intent i, boolean again) {}
  public void serviceDoneExecuting(IBinder token, int kind, int number, int result) {}
  public void setServiceForeground(ComponentName n, IBinder token, int id, Notification note, boolean remove) {}

  // ----- content

  public IActivityManager$ContentProviderHolder getContentProvider(IApplicationThread t, String name, int user, boolean stable) {
    IActivityManager$ContentProviderHolder h = (IActivityManager$ContentProviderHolder) published.get(name);
    if (h != null || !name.equals("settings")) return h;
    ProviderInfo p = new ProviderInfo();
    p.authority = p.name = name; p.packageName = "com.android.providers.settings"; p.applicationInfo = new ApplicationInfo(); p.applicationInfo.packageName = p.packageName; p.exported = true;
    h = new IActivityManager$ContentProviderHolder(p);
    h.provider = new Settled();
    h.connection = new Binder();
    published.put(name, h);
    return h;
  }
  public void publishContentProviders(IApplicationThread t, List l) { for (int i = 0; i < l.size(); i++) { IActivityManager$ContentProviderHolder h = (IActivityManager$ContentProviderHolder) l.get(i); String[] n = h.info.authority.split(";"); for (int k = 0; k < n.length; k++) published.put(n[k], h); } }
  public void removeContentProvider(IBinder c, boolean stable) {}
  public boolean refContentProvider(IBinder c, int stable, int not) { return true; }

  // ----- the end

  public void handleApplicationCrash(IBinder who, ApplicationErrorReport$CrashInfo c) { Machine.log("The program ended by a fault: " + c.exceptionClassName + ": " + c.exceptionMessage + "\n" + c.stackTrace); }
  public boolean handleApplicationWtf(IBinder who, String tag, ApplicationErrorReport$CrashInfo c) { return false; }
  public void handleApplicationStrictModeViolation(IBinder who, int mask, StrictMode$ViolationInfo v) {}
  public int checkPermission(String p, int pid, int uid) { return Packages.allowed(p); }
  public int handleIncomingUser(int pid, int uid, int user, boolean all, boolean full, String name, String who) { return 0; }
}
final class Settled extends ContentProviderNative$Rest { // the phone's settings
  private static final HashMap VALUES = new HashMap();
  static {
    String[] all = { "screen_brightness", "128", "screen_off_timeout", "60000", "accelerometer_rotation", "1", "haptic_feedback_enabled", "1", "sound_effects_enabled", "0", "font_scale", "1.0", "time_12_24", "24",
      "android_id", "9774d56d682e549c", "window_animation_scale", "1.0", "transition_animation_scale", "1.0", "animator_duration_scale", "1.0", "airplane_mode_on", "0", "show_password", "1" };
    for (int i = 0; i < all.length; i += 2) VALUES.put(all[i], all[i + 1]);
  }
  public Bundle call(String who, String how, String name, Bundle more) {
    if (how.startsWith("PUT")) { VALUES.put(name, more.getString("value")); return null; }
    return Bundle.forPair("value", (String) VALUES.get(name));
  }
  public String getProviderName() { return "settings"; }
  public android.net.Uri insert(String who, android.net.Uri u, ContentValues v) { return u; }
  // The sounds of the phone itself (ringtone, notification_sound, alarm_alert): one bell, of UGM's own, that is struck twice.
  private static byte[] bell;
  public AssetFileDescriptor openTypedAssetFile(String who, android.net.Uri u, String type, Bundle more, ICancellationSignal end) throws java.io.FileNotFoundException {
    if (bell == null) {
      int n = 22050;
      byte[] b = new byte[44 + n * 2];
      int[] head = { 0x46464952, b.length - 8, 0x45564157, 0x20746d66, 16, 0x10001, 22050, 44100, 0x100002, 0x61746164, n * 2 };
      for (int i = 0; i < 44; i++) b[i] = (byte) (head[i >> 2] >> (i & 3) * 8);
      for (int i = 0; i < n; i++) {
        double v = 0;
        for (int k = 0; k < 2; k++) { double t = i / 22050.0 - k * 0.15; if (t >= 0) v += Math.exp(-t * 9) * (Math.sin(t * 6283 * (k == 0 ? 1.319 : 1.76)) + Math.sin(t * 6283 * 3.52) / 3); }
        int s = (int) (v * 11000);
        b[44 + i * 2] = (byte) s;
        b[45 + i * 2] = (byte) (s >> 8);
      }
      bell = b;
    }
    java.io.FileDescriptor f = new java.io.FileDescriptor();
    f.setInt$(ugm.Files.add(bell));
    return new AssetFileDescriptor(new ParcelFileDescriptor(f), 0, bell.length);
  }
}

// ----- smaller services

final class Displays extends IDisplayManager$Rest {
  public DisplayInfo getDisplayInfo(int id) {
    if (id != 0) return null;
    DisplayInfo d = new DisplayInfo();
    d.type = 1; d.name = "Screen"; d.appWidth = d.logicalWidth = Screen.wide; d.appHeight = d.logicalHeight = Screen.high;
    d.smallestNominalAppWidth = d.smallestNominalAppHeight = Screen.SHORT; d.largestNominalAppWidth = d.largestNominalAppHeight = Screen.LONG;
    d.rotation = Screen.turned; d.refreshRate = 60; d.logicalDensityDpi = Screen.DENSITY; d.physicalXDpi = d.physicalYDpi = Screen.DENSITY;
    return d;
  }
  public int[] getDisplayIds() { return new int[1]; }
  static IDisplayManagerCallback to;
  public void registerCallback(IDisplayManagerCallback c) { to = c; }
}
final class Inputs extends IInputManager$Rest {
  public InputDevice getInputDevice(int id) { return id == 1 || id == -1 ? Keyboard.device(id) : id == 2 ? Keyboard.screen() : null; }
  public int[] getInputDeviceIds() { return new int[] { -1, 1, 2 }; }
  public boolean hasKeys(int device, int mask, int[] keys, boolean[] r) { for (int i = 0; i < keys.length; i++) r[i] = keys[i] >= 7 && keys[i] <= 82 || keys[i] == 4; return true; }
  public void registerInputDevicesChangedListener(IInputDevicesChangedListener l) {}
}
final class Power extends IPowerManager$Rest {
  public void acquireWakeLock(IBinder b, int flags, String tag, String name, WorkSource s) {}
  public void releaseWakeLock(IBinder b, int flags) {}
  public boolean isWakeLockLevelSupported(int level) { return true; }
  public void userActivity(long t, int event, int flags) {}
  public boolean isScreenOn() { return true; }
}
final class Notes extends INotificationManager$Rest {
  public void cancelAllNotifications(String name, int user) {}
  public void enqueueNotificationWithTag(String name, String base, String tag, int id, Notification n, int[] out, int user) { if (out != null && out.length > 0) out[0] = id; }
  public void cancelNotificationWithTag(String name, String tag, int id, int user) {}
  public boolean areNotificationsEnabledForPackage(String name, int uid) { return true; }
  private static ITransientNotification seen; private static Handler hand;
  public synchronized void enqueueToast(String name, ITransientNotification t, int how) {
    if (hand == null) hand = new Handler(Looper.getMainLooper());
    if (seen != null) hide(seen);
    seen = t;
    try { t.show(); } catch (RemoteException e) {}
    hand.postDelayed(new Hides(this, t), how == 1 ? 3500 : 2000);
  }
  synchronized void hide(ITransientNotification t) { if (seen == null || seen.asBinder() != t.asBinder()) return; seen = null; try { t.hide(); } catch (RemoteException e) {} }
  public void cancelToast(String name, ITransientNotification t) { hide(t); }
}
final class Hides implements Runnable { private final Notes n; private final ITransientNotification t; Hides(Notes n, ITransientNotification t) { this.n = n; this.t = t; } public void run() { n.hide(t); } }
final class Alarm implements Runnable {
  final PendingIntent what; final long each; private final Handler hand;
  Alarm(PendingIntent p, long each, Handler h) { what = p; this.each = each; hand = h; }
  public void run() { if (!Alarms.ALL.contains(this)) return; if (each > 0) hand.postDelayed(this, each); else Alarms.ALL.remove(this); try { what.send(); } catch (PendingIntent$CanceledException e) {} }
}
final class Alarms extends IAlarmManager$Rest {
  static final ArrayList ALL = new ArrayList();
  public void set(int kind, long at, long window, long each, PendingIntent p, WorkSource s) {
    remove(p);
    Handler h = new Handler(Looper.getMainLooper());
    Alarm a = new Alarm(p, each, h);
    ALL.add(a);
    h.postDelayed(a, Math.max(0, at - (kind < 2 ? System.currentTimeMillis() : SystemClock.elapsedRealtime())));
  }
  public void remove(PendingIntent p) { for (int i = ALL.size() - 1; i >= 0; i--) if (((Alarm) ALL.get(i)).what.equals(p)) ALL.remove(i); }
}
final class Shakes extends IVibratorService$Rest {
  public boolean hasVibrator() { return false; }
  public void vibrate(int uid, String name, long ms, IBinder b) {}
  public void vibratePattern(int uid, String name, long[] p, int again, IBinder b) {}
  public void cancelVibrate(IBinder b) {}
}
final class Loudness extends android.media.IAudioService$Rest {
  static final int[] LOUD = { 4, 7, 5, 11, 6, 5, 7, 7, 11, 11 }, MOST = { 5, 7, 7, 15, 7, 7, 15, 7, 15, 15 };
  static float of(int stream) { if (stream < 0 || stream > 9) stream = 3; int v = LOUD[stream]; return v == 0 ? 0 : (float) Math.exp(-0.115129f * 0.5f * (100 - v * 100 / MOST[stream])); }
  private void set(int stream, int v) { stream = stream < 0 || stream > 9 ? 3 : stream; LOUD[stream] = Math.max(0, Math.min(MOST[stream], v)); Voice.louder(); }
  public void setStreamVolume(int stream, int v, int flags, String name) { set(stream, v); }
  public void adjustStreamVolume(int stream, int way, int flags, String name) { set(stream, LOUD[stream < 0 || stream > 9 ? 3 : stream] + way); }
  public void adjustVolume(int way, int flags, String name) { set(3, LOUD[3] + way); }
  public void adjustSuggestedStreamVolume(int way, int stream, int flags, String name) { set(3, LOUD[3] + way); }
  public void adjustLocalOrRemoteStreamVolume(int stream, int way, String name) { set(stream, LOUD[stream] + way); }
  public int getStreamVolume(int stream) { return LOUD[stream < 0 || stream > 9 ? 3 : stream]; }
  public int getStreamMaxVolume(int stream) { return MOST[stream < 0 || stream > 9 ? 3 : stream]; }
  public int getLastAudibleStreamVolume(int stream) { return getStreamVolume(stream); }
  public int getMasterVolume() { return 100; }
  public int getMasterMaxVolume() { return 100; }
  public int getRingerMode() { return 2; }
  public void playSoundEffect(int kind) {}
  public void playSoundEffectVolume(int kind, float v) {}
  public int requestAudioFocus(int stream, int how, IBinder b, android.media.IAudioFocusDispatcher d, String id, String name) { return 1; }
  public int abandonAudioFocus(android.media.IAudioFocusDispatcher d, String id) { return 1; }
}
final class Typing extends com.android.internal.view.IInputMethodManager$Rest {
  private static final ArrayList NONE = new ArrayList();
  public List getInputMethodList() { return NONE; }
  public List getEnabledInputMethodList() { return NONE; }
  public void addClient(com.android.internal.view.IInputMethodClient c, com.android.internal.view.IInputContext x, int uid, int pid) { try { c.setActive(true); } catch (RemoteException e) {} }
  public com.android.internal.view.InputBindResult startInput(com.android.internal.view.IInputMethodClient c, com.android.internal.view.IInputContext x, android.view.inputmethod.EditorInfo i, int flags) { return null; }
  public com.android.internal.view.InputBindResult windowGainedFocus(com.android.internal.view.IInputMethodClient c, IBinder w, int a, int b, int d, android.view.inputmethod.EditorInfo i, com.android.internal.view.IInputContext x) { return null; }
  public void finishInput(com.android.internal.view.IInputMethodClient c) {}
  public boolean showSoftInput(com.android.internal.view.IInputMethodClient c, int flags, ResultReceiver r) { return false; }
  public boolean hideSoftInput(com.android.internal.view.IInputMethodClient c, int flags, ResultReceiver r) { return false; }
}
final class Accessible extends android.view.accessibility.IAccessibilityManager$Rest {
  public int addClient(android.view.accessibility.IAccessibilityManagerClient c, int user) { return 0; }
  public int addAccessibilityInteractionConnection(IWindow w, android.view.accessibility.IAccessibilityInteractionConnection c, int user) { return 1; }
  public void removeAccessibilityInteractionConnection(IWindow w) {}
}
final class Faulty implements Thread$UncaughtExceptionHandler {
  public void uncaughtException(Thread t, Throwable e) { Machine.log("FATAL EXCEPTION: " + t.getName()); e.printStackTrace(); Phone.leave(1, "has stopped."); }
}
final class Nearby extends android.net.nsd.INsdManager$Stub { // looks for others in the network, and finds none
  public Messenger getMessenger() { return new Messenger(new Handler(Looper.getMainLooper())); }
  public void setEnabled(boolean v) {}
}
final class Cards extends android.os.storage.IMountService$Rest { // the memory card
  public String getVolumeState(String path) { return "mounted"; }
  public android.os.storage.StorageVolume[] getVolumeList() { return new android.os.storage.StorageVolume[] { new android.os.storage.StorageVolume(new File("/sdcard"), 17040650, true, false, false, 0, false, 0L, null) }; }
  public void registerListener(android.os.storage.IMountServiceListener l) {}
  public void unregisterListener(android.os.storage.IMountServiceListener l) {}
  public boolean isExternalStorageEmulated() { return false; }
  public int mkdirs(String name, String path) { return Files.directory(path) == 0 ? 0 : -1; }
}
final class Users extends IUserManager$Rest {
  public UserInfo getUserInfo(int id) { return new UserInfo(0, "Owner", 1); }
  public Bundle getUserRestrictions(int id) { return new Bundle(); }
}
final class Network extends android.net.IConnectivityManager$Rest { // there is none
  public android.net.NetworkInfo getActiveNetworkInfo() { return null; }
  public android.net.ProxyProperties getProxy() { return null; }
}
final class Clips extends IClipboard$Rest {
  private ClipData now;
  public void setPrimaryClip(ClipData c, String name) { now = c; }
  public ClipData getPrimaryClip(String name) { return now; }
  public ClipDescription getPrimaryClipDescription(String name) { return now == null ? null : now.getDescription(); }
  public boolean hasPrimaryClip(String name) { return now != null; }
  public boolean hasClipboardText(String name) { return now != null; }
}
