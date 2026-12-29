// The time zones, from the file that a phone has. The time of this phone is that of the place where it is used, which the machine
// gets as such; so its own time zone is GMT.
package libcore.util;

public final class ZoneInfoDB {
  private static final ZoneInfoDB$TzData DATA = new ZoneInfoDB$TzDataAndroid(new String[] { "/system/usr/share/zoneinfo/tzdata" });
  public static ZoneInfoDB$TzData getInstance() { return DATA; }
}
