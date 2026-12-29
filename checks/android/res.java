// The resources of the app and of Android itself: the tables and XML files that aapt makes (frameworks/base's ResourceTypes.h says how
// they are laid out), and which of several values is that for this phone (ResourceTypes.cpp).
package android.content.res;

import android.os.ParcelFileDescriptor;
import android.util.TypedValue;
import java.util.*;
import java.nio.charset.StandardCharsets;
import ugm.*;

// Texts of a file, each once (a string pool).
final class Pool {
  final Bin b; final int at, count, styles, texts, spans; final boolean utf8;
  private String[] made;
  Pool(Bin b, int at) {
    this.b = b;
    this.at = at;
    count = b.four(at + 8);
    styles = b.four(at + 12);
    utf8 = (b.four(at + 16) & 256) != 0;
    texts = at + b.four(at + 20);
    spans = at + b.four(at + 24);
  }
  String get(int i) {
    if (i < 0 || i >= count) return null;
    if (made == null) made = new String[count];
    if (made[i] != null) return made[i];
    int p = texts + b.four(at + b.two(at + 2) + i * 4);
    String s;
    if (utf8) {
      p += (b.one(p) & 128) != 0 ? 2 : 1;
      int n = b.one(p++);
      if ((n & 128) != 0) n = (n & 127) << 8 | b.one(p++);
      s = new String(b.data, p, n, StandardCharsets.UTF_8);
    } else {
      int n = b.two(p);
      p += 2;
      if ((n & 0x8000) != 0) { n = (n & 0x7fff) << 16 | b.two(p); p += 2; }
      char[] c = new char[n];
      Machine.copy(b.base + p, Machine.address(c), n * 2);
      s = new String(c);
    }
    return made[i] = s;
  }
  int[] style(int i) {
    if (i >= styles) return null;
    int p = spans + b.four(at + b.two(at + 2) + (count + i) * 4);
    int n = 0;
    while (b.four(p + n * 4) != -1) n++;
    int[] r = new int[n];
    for (int k = 0; k < n; k++) r[k] = b.four(p + k * 4);
    return n == 0 ? null : r;
  }
  int find(String s) { for (int i = 0; i < count; i++) if (s.equals(get(i))) return i; return -1; }
}
final class Bin { // bytes, read as numbers whose lowest byte is first
  final byte[] data; final long base;
  Bin(byte[] d) { data = d; base = Machine.address(d); }
  int one(int at) { return data[at] & 255; }
  int two(int at) { return (int) Machine.peek(base + at, 2); }
  int four(int at) { return (int) Machine.peek(base + at, 4); }
}
final class StringBlock$Native {
  static int nativeCreate(byte[] b, int from, int n) { return Handles.of(new Pool(new Bin(from == 0 ? b : Arrays.copyOfRange(b, from, from + n)), 0)); }
  static int nativeGetSize(int p) { return ((Pool) Handles.at(p)).count; }
  static String nativeGetString(int p, int i) { return ((Pool) Handles.at(p)).get(i); }
  static int[] nativeGetStyle(int p, int i) { return ((Pool) Handles.at(p)).style(i); }
  static void nativeDestroy(int p) { Handles.end(p); }
}

final class Tree { // an XML file
  final Bin b; final Pool pool; final int number, map, mapped, start;
  Tree(byte[] d) {
    b = new Bin(d);
    int at = b.two(2);
    pool = new Pool(b, at);
    number = Handles.of(pool);
    at += b.four(at + 4);
    if (at < d.length && b.two(at) == 0x180) { map = at + 8; mapped = (b.four(at + 4) - 8) / 4; at += b.four(at + 4); } else { map = 0; mapped = 0; }
    start = at;
  }
}
final class Reading { // where one reads in it
  final Tree t; final Bin b;
  int at = -1, next, kind, first, size, count;
  Reading(Tree t) { this.t = t; b = t.b; next = t.start; }
  int next() {
    if (kind == 1) return 1;
    for (;;) {
      if (next + 8 > b.data.length) return kind = 1;
      at = next;
      next += b.four(at + 4);
      switch (b.two(at)) {
        case 0x102: {
          int e = at + b.two(at + 2);
          first = e + b.two(e + 8);
          size = b.two(e + 10);
          count = b.two(e + 12);
          return kind = 2;
        }
        case 0x103: count = 0; return kind = 3;
        case 0x104: count = 0; return kind = 4;
        default: count = 0;
      }
    }
  }
  int head() { return at + b.two(at + 2); }
  int nameResource(int i) { int n = b.four(first + i * size + 4); return n >= 0 && n < t.mapped ? b.four(t.map + n * 4) : 0; }
  int type(int i) { return b.one(first + i * size + 15); }
  int data(int i) { return b.four(first + i * size + 16); }
  int special(int which) { return kind != 2 ? -1 : b.two(head() + 14 + which * 2) - 1; }  // 0 id, 1 class, 2 style
}
final class XmlBlock$Native {
  private static Reading of(int p) { return (Reading) Handles.at(p); }
  static int nativeCreate(byte[] b, int from, int n) { return Handles.of(new Tree(from == 0 ? b : Arrays.copyOfRange(b, from, from + n))); }
  static int nativeGetStringBlock(int t) { return ((Tree) Handles.at(t)).number; }
  static int nativeCreateParseState(int t) { return Handles.of(new Reading((Tree) Handles.at(t))); }
  static int nativeNext(int p) { return of(p).next(); }
  static int nativeGetNamespace(int p) { Reading r = of(p); return r.kind == 2 || r.kind == 3 ? r.b.four(r.head()) : -1; }
  static int nativeGetName(int p) { Reading r = of(p); return r.kind == 2 || r.kind == 3 ? r.b.four(r.head() + 4) : -1; }
  static int nativeGetText(int p) { Reading r = of(p); return r.kind == 4 ? r.b.four(r.head()) : -1; }
  static int nativeGetLineNumber(int p) { Reading r = of(p); return r.at < 0 ? -1 : r.b.four(r.at + 8); }
  static int nativeGetAttributeCount(int p) { return of(p).count; }
  static int nativeGetAttributeNamespace(int p, int i) { Reading r = of(p); return r.b.four(r.first + i * r.size); }
  static int nativeGetAttributeName(int p, int i) { Reading r = of(p); return r.b.four(r.first + i * r.size + 4); }
  static int nativeGetAttributeResource(int p, int i) { return of(p).nameResource(i); }
  static int nativeGetAttributeDataType(int p, int i) { return of(p).type(i); }
  static int nativeGetAttributeData(int p, int i) { return of(p).data(i); }
  static int nativeGetAttributeStringValue(int p, int i) { Reading r = of(p); return r.b.four(r.first + i * r.size + 8); }
  static int nativeGetIdAttribute(int p) { int i = of(p).special(0); return i < 0 ? -1 : nativeGetAttributeStringValue(p, i); }
  static int nativeGetClassAttribute(int p) { int i = of(p).special(1); return i < 0 ? -1 : nativeGetAttributeStringValue(p, i); }
  static int nativeGetStyleAttribute(int p) { Reading r = of(p); int i = r.special(2); return i >= 0 && (r.type(i) == 1 || r.type(i) == 2) ? r.data(i) : 0; }
  static int nativeGetAttributeIndex(int p, String space, String name) {
    Reading r = of(p);
    for (int i = 0; i < r.count; i++) {
      if (!name.equals(r.t.pool.get(r.b.four(r.first + i * r.size + 4)))) continue;
      String s = r.t.pool.get(r.b.four(r.first + i * r.size));
      if (space == null ? s == null : space.equals(s)) return i;
    }
    return -1;
  }
  static void nativeDestroyParseState(int p) { Handles.end(p); }
  static void nativeDestroy(int t) {}
}

// One of a table's packages.
final class Pack {
  final Bin b; final Table table; final int id; final String name; final Pool types, keys;
  final int[][] kinds = new int[256][];   // for each type: where its values are, a place for each configuration
  final int[] specs = new int[256];
  Pack(Table t, int at) {
    table = t;
    b = t.b;
    id = b.four(at + 8);
    StringBuilder s = new StringBuilder();
    for (int i = 0; i < 128 && b.two(at + 12 + i * 2) != 0; i++) s.append((char) b.two(at + 12 + i * 2));
    name = s.toString();
    types = new Pool(b, at + b.four(at + 268));
    keys = new Pool(b, at + b.four(at + 276));
    int end = at + b.four(at + 4);
    int[] n = new int[256];
    for (int pass = 0; pass < 2; pass++) {
      for (int p = at + b.two(at + 2); p < end; p += b.four(p + 4)) {
        int kind = b.two(p);
        if (kind == 0x202) specs[b.one(p + 8)] = p;
        if (kind != 0x201) continue;
        int k = b.one(p + 8);
        if (pass == 1) kinds[k][--n[k]] = p; else n[k]++;
      }
      if (pass == 0) for (int k = 0; k < 256; k++) if (n[k] > 0) kinds[k] = new int[n[k]];
    }
    // They were put in from the last to the first.
    for (int k = 0; k < 256; k++) if (kinds[k] != null) for (int i = 0, j = kinds[k].length - 1; i < j; i++, j--) { int x = kinds[k][i]; kinds[k][i] = kinds[k][j]; kinds[k][j] = x; }
  }
}
final class Table {
  final Bin b; final Pool texts; final int number; final ArrayList packs = new ArrayList();
  Table(byte[] d) {
    b = new Bin(d);
    int at = b.two(2);
    texts = new Pool(b, at);
    number = Handles.of(texts);
    for (at += b.four(at + 4); at < d.length; at += b.four(at + 4)) if (b.two(at) == 0x200) packs.add(new Pack(this, at));
  }
  private static HashMap all = new HashMap();
  static synchronized Table of(String name) {
    Table t = (Table) all.get(name);
    if (t == null) { byte[] d = Machine.file(name); if (d == null) return null; t = new Table(d); all.put(name, t); }
    return t;
  }
}

final class Bag { int[] names, types, data, blocks; int n, flags; }

final class Config { // of the phone, or of a value
  int mcc, mnc, orientation, touch, density, keyboard, navigation, input, wide, high, sdk, minor, layout, mode, small, wideDp, highDp;
  char l1, l2, c1, c2;
  void read(Bin b, int p) {
    int size = b.four(p);
    mcc = b.two(p + 4); mnc = b.two(p + 6);
    l1 = (char) b.one(p + 8); l2 = (char) b.one(p + 9); c1 = (char) b.one(p + 10); c2 = (char) b.one(p + 11);
    orientation = b.one(p + 12); touch = b.one(p + 13); density = b.two(p + 14);
    keyboard = b.one(p + 16); navigation = b.one(p + 17); input = b.one(p + 18);
    wide = b.two(p + 20); high = b.two(p + 22);
    sdk = b.two(p + 24); minor = b.two(p + 26);
    if (size >= 32) { layout = b.one(p + 28); mode = b.one(p + 29); small = b.two(p + 30); } else layout = mode = small = 0;
    if (size >= 36) { wideDp = b.two(p + 32); highDp = b.two(p + 34); } else wideDp = highDp = 0;
  }
  private static boolean differs(int mine, int phone, int mask) { return (mine & mask) != 0 && (mine & mask) != (phone & mask); }
  boolean matches(Config s) {
    if (mcc != 0 && mcc != s.mcc || mnc != 0 && mnc != s.mnc) return false;
    if (l1 != 0 && (l1 != s.l1 || l2 != s.l2) || c1 != 0 && (c1 != s.c1 || c2 != s.c2)) return false;
    if (differs(layout, s.layout, 0xc0) || (layout & 15) > (s.layout & 15) || differs(layout, s.layout, 0x30)) return false;
    if (differs(mode, s.mode, 15) || differs(mode, s.mode, 0x30)) return false;
    if (small > s.small || wideDp > s.wideDp || highDp > s.highDp) return false;
    if (orientation != 0 && orientation != s.orientation || touch != 0 && touch != s.touch) return false;
    int hidden = input & 3, phone = s.input & 3;
    if (hidden != 0 && hidden != phone && !(hidden == 1 && phone == 3)) return false;
    if (differs(input, s.input, 12) || keyboard != 0 && keyboard != s.keyboard || navigation != 0 && navigation != s.navigation) return false;
    if (wide > s.wide || high > s.high) return false;
    return sdk <= s.sdk && (minor == 0 || minor == s.minor);
  }
  // Whether this one is nearer to what the phone asks for than another; both match.
  boolean better(Config o, Config s) {
    if (mcc != o.mcc && s.mcc != 0) return mcc != 0;
    if (mnc != o.mnc && s.mnc != 0) return mnc != 0;
    if (l1 != o.l1 && s.l1 != 0) return l1 != 0;
    if (c1 != o.c1 && s.c1 != 0) return c1 != 0;
    if (((layout ^ o.layout) & 0xc0) != 0 && (s.layout & 0xc0) != 0) return (layout & 0xc0) > (o.layout & 0xc0);
    if (small != o.small) return small > o.small;
    if (wideDp != 0 || highDp != 0 || o.wideDp != 0 || o.highDp != 0) {
      int mine = 0, other = 0;
      if (s.wideDp != 0) { mine += s.wideDp - wideDp; other += s.wideDp - o.wideDp; }
      if (s.highDp != 0) { mine += s.highDp - highDp; other += s.highDp - o.highDp; }
      if (mine != other) return mine < other;
    }
    if (((layout ^ o.layout) & 15) != 0 && (s.layout & 15) != 0) {
      int mine = layout & 15, other = o.layout & 15;
      if ((s.layout & 15) >= 2) { if (mine == 0) mine = 2; if (other == 0) other = 2; }
      if (mine == other) return (layout & 15) != 0;
      return mine > other;
    }
    if (((layout ^ o.layout) & 0x30) != 0 && (s.layout & 0x30) != 0) return (layout & 0x30) != 0;
    if (orientation != o.orientation && s.orientation != 0) return orientation != 0;
    if (((mode ^ o.mode) & 15) != 0 && (s.mode & 15) != 0) return (mode & 15) != 0;
    if (((mode ^ o.mode) & 0x30) != 0 && (s.mode & 0x30) != 0) return (mode & 0x30) != 0;
    if (density != o.density) {
      int h = density == 0 ? 160 : density;
      int l = o.density == 0 ? 160 : o.density;
      if (h == 0xffff) return true;
      if (l == 0xffff) return false;
      boolean mine = true;
      if (l > h) { int t = h; h = l; l = t; mine = false; }
      int want = s.density == 0 ? 160 : s.density;
      if (want >= h) return mine;
      if (l >= want) return !mine;
      return (2 * l - want) * h > want * want ? !mine : mine;
    }
    if (touch != o.touch && s.touch != 0) return touch != 0;
    if ((input & 3) != (o.input & 3) && (s.input & 3) != 0) { if ((input & 3) == 0) return false; if ((o.input & 3) == 0) return true; return (input & 3) == (s.input & 3) || (o.input & 3) != (s.input & 3) && false; }
    if ((input & 12) != (o.input & 12) && (s.input & 12) != 0) return (input & 12) != 0;
    if (keyboard != o.keyboard && s.keyboard != 0) return keyboard != 0;
    if (navigation != o.navigation && s.navigation != 0) return navigation != 0;
    if (wide != o.wide || high != o.high) {
      int mine = 0, other = 0;
      if (s.wide != 0) { mine += s.wide - wide; other += s.wide - o.wide; }
      if (s.high != 0) { mine += s.high - high; other += s.high - o.high; }
      if (mine != other) return mine < other;
    }
    if (sdk != o.sdk && s.sdk != 0) return sdk > o.sdk;
    if (minor != o.minor && s.minor != 0) return minor != 0;
    return false;
  }
}

// What an AssetManager knows. A value that was found is in the fields below.
final class Store {
  final ArrayList tables = new ArrayList();
  final ArrayList paths = new ArrayList();
  final Pack[] packs = new Pack[256];
  final int[] blockOf = new int[256];
  Config now = new Config();
  private final HashMap bags = new HashMap();
  private int[] foundKey = new int[1024], foundAt = new int[1024], foundConfig = new int[1024];

  Store() { now.sdk = 19; add("/system/framework/framework-res.apk"); }
  int add(String path) {
    int have = paths.indexOf(path);
    if (have >= 0) return have + 1;
    Table t = Table.of(paths.size() == 0 ? "android/resources.arsc" : "resources.arsc");
    if (paths.size() > 0 && !path.endsWith(".apk")) return 0;
    paths.add(path);
    if (t == null) t = Table.of("android/resources.arsc");  // an app without a table of its own
    tables.add(t);
    for (int i = 0; i < t.packs.size(); i++) { Pack p = (Pack) t.packs.get(i); if (packs[p.id] == null) { packs[p.id] = p; blockOf[p.id] = tables.size() - 1; } }
    forget();
    return paths.size();
  }
  void forget() { bags.clear(); for (int i = 0; i < 1024; i++) foundKey[i] = 0; }
  byte[] file(int cookie, String name) {
    if (cookie == 0) { byte[] b = Machine.file(name); return b != null ? b : Machine.file("android/" + name); }
    return Machine.file(cookie == 1 ? "android/" + name : name);
  }

  int type, data, reference, flags, density;
  private final Config one = new Config(), other = new Config();
  // Where the entry of a resource is, that for the phone's configuration or for one of another density; 0: there is none.
  int entry(int id, int wanted) {
    Pack p = packs[id >>> 24];
    if (p == null) return 0;
    int kind = id >> 16 & 255;
    int n = id & 0xffff;
    int slot = (id ^ id >>> 16) * 31 >>> 3 & 1023;
    if (wanted == 0 && foundKey[slot] == id) { density = foundConfig[slot]; flags |= spec(p, kind, n); return foundAt[slot]; }
    int[] places = p.kinds[kind];
    if (places == null) return 0;
    Bin b = p.b;
    int was = now.density;
    if (wanted != 0) now.density = wanted;
    int best = 0;
    for (int i = 0; i < places.length; i++) {
      int at = places[i];
      if (n >= b.four(at + 12)) continue;
      int off = b.four(at + b.two(at + 2) + n * 4);
      if (off == -1) continue;
      one.read(b, at + 20);
      if (!one.matches(now) || best != 0 && !one.better(other, now)) continue;
      best = at + b.four(at + 16) + off;
      other.read(b, at + 20);
    }
    now.density = was;
    if (best == 0) return 0;
    density = other.density;
    flags |= spec(p, kind, n);
    if (wanted == 0) { foundKey[slot] = id; foundAt[slot] = best; foundConfig[slot] = density; }
    return best;
  }
  private int spec(Pack p, int kind, int n) { int s = p.specs[kind]; return s == 0 || n >= p.b.four(s + 12) ? 0 : p.b.four(s + 16 + n * 4); }
  // The value of a resource: its block (that of the texts that it may name), or -1 none, or -2 it is a bag.
  int get(int id, int wanted) {
    int at = entry(id, wanted);
    if (at == 0) return -1;
    Pack p = packs[id >>> 24];
    if ((p.b.two(at + 2) & 1) != 0) return -2;
    int v = at + p.b.two(at);
    type = p.b.one(v + 3);
    data = p.b.four(v + 4);
    return blockOf[id >>> 24];
  }
  int resolve(int block) {
    for (int i = 0; i < 20 && block >= 0 && type == 1 && data != 0; i++) {
      reference = data;
      int next = get(data, 0);
      if (next == -1) return -1;
      if (next < 0) return block;
      block = next;
    }
    return block;
  }
  Bag bag(int id) {
    Integer key = Integer.valueOf(id);
    Bag r = (Bag) bags.get(key);
    if (r != null) return r;
    int before = flags;
    flags = 0;
    int at = entry(id, 0);
    if (at == 0) { flags = before; return null; }
    int own = flags;
    flags = before;
    Bin b = packs[id >>> 24].b;
    if ((b.two(at + 2) & 1) == 0) return null;
    int parent = b.four(at + 8);
    int n = b.four(at + 12);
    Bag up = parent == 0 || parent == id ? null : bag(parent);
    r = new Bag();
    int room = n + (up == null ? 0 : up.n);
    r.names = new int[room]; r.types = new int[room]; r.data = new int[room]; r.blocks = new int[room];
    r.flags = own | (up == null ? 0 : up.flags);
    if (up != null) { System.arraycopy(up.names, 0, r.names, 0, up.n); System.arraycopy(up.types, 0, r.types, 0, up.n); System.arraycopy(up.data, 0, r.data, 0, up.n); System.arraycopy(up.blocks, 0, r.blocks, 0, up.n); r.n = up.n; }
    int block = blockOf[id >>> 24];
    int p = at + b.two(at);
    int i = 0;
    for (int k = 0; k < n; k++) {
      int name = b.four(p);
      while (i < r.n && r.names[i] < name) i++;
      if (i == r.n || r.names[i] != name) {
        int more = r.n - i;
        if (more > 0) { System.arraycopy(r.names, i, r.names, i + 1, more); System.arraycopy(r.types, i, r.types, i + 1, more); System.arraycopy(r.data, i, r.data, i + 1, more); System.arraycopy(r.blocks, i, r.blocks, i + 1, more); }
        r.n++;
        r.names[i] = name;
      }
      r.types[i] = b.one(p + 7);
      r.data[i] = b.four(p + 8);
      r.blocks[i++] = block;            // names of an array's values are all 0 in some files, so the next one belongs after it
      p += 4 + b.two(p + 4);
    }
    bags.put(key, r);
    return r;
  }
  String name(int id, int part) { // 0 whole, 1 package, 2 type, 3 entry
    Pack p = packs[id >>> 24];
    if (p == null) return null;
    int at = entry(id, 0);
    if (at == 0) { // for another configuration than this one
      int[] all = p.kinds[id >> 16 & 255];
      if (all != null) for (int i = 0; i < all.length && at == 0; i++) if ((id & 0xffff) < p.b.four(all[i] + 12)) { int off = p.b.four(all[i] + p.b.two(all[i] + 2) + (id & 0xffff) * 4); if (off != -1) at = all[i] + p.b.four(all[i] + 16) + off; }
      if (at == 0) return null;
    }
    String type = p.types.get((id >> 16 & 255) - 1);
    String key = p.keys.get(p.b.four(at + 4));
    return part == 0 ? p.name + ":" + type + "/" + key : part == 1 ? p.name : part == 2 ? type : key;
  }
  int find(String name, String type, String pack) {
    if (name.startsWith("@")) name = name.substring(1);
    int colon = name.indexOf(':');
    if (colon >= 0) { pack = name.substring(0, colon); name = name.substring(colon + 1); }
    int slash = name.indexOf('/');
    if (slash >= 0) { type = name.substring(0, slash); name = name.substring(slash + 1); }
    for (int i = 0; i < 256; i++) {
      Pack p = packs[i];
      if (p == null || pack != null && !p.name.equals(pack)) continue;
      int kind = type == null ? -1 : p.types.find(type) + 1;
      int key = p.keys.find(name);
      if (kind == 0 || key < 0) continue;
      for (int k = kind < 0 ? 1 : kind; k < (kind < 0 ? 256 : kind + 1); k++) {
        int[] all = p.kinds[k];
        if (all != null) for (int j = 0; j < all.length; j++) {
          int at = all[j];
          int offs = at + p.b.two(at + 2);
          int from = at + p.b.four(at + 16);
          int n = p.b.four(at + 12);
          for (int e = 0; e < n; e++) { int off = p.b.four(offs + e * 4); if (off != -1 && p.b.four(from + off + 4) == key) return p.id << 24 | k << 16 | e; }
        }
      }
    }
    return 0;
  }
}

final class Theme { // the values of attributes, by their number
  final Store s;
  int[] names = new int[256], types = new int[256], data = new int[256], blocks = new int[256], flags = new int[256];
  int n;
  Theme(Store s) { this.s = s; }
  private int slot(int name) {
    int m = names.length - 1;
    int i = name * 0x9e3779b1 >>> 7 & m;
    while (names[i] != 0 && names[i] != name) i = i + 1 & m;
    return i;
  }
  private void set(int name, int type, int v, int block, int f) {
    if (n * 2 > names.length) {
      int[] a = names, b = types, c = data, d = blocks, e = flags;
      int size = a.length * 2;
      names = new int[size]; types = new int[size]; data = new int[size]; blocks = new int[size]; flags = new int[size];
      n = 0;
      for (int i = 0; i < a.length; i++) if (a[i] != 0) set(a[i], b[i], c[i], d[i], e[i]);
    }
    int i = slot(name);
    if (names[i] == 0) n++;
    names[i] = name; types[i] = type; data[i] = v; blocks[i] = block; flags[i] = f;
  }
  void apply(int style, boolean force) {
    Bag b = s.bag(style);
    if (b == null) return;
    for (int i = 0; i < b.n; i++) {
      if (!force) { int k = slot(b.names[i]); if (names[k] != 0 && types[k] != 0) continue; }
      set(b.names[i], b.types[i], b.data[i], b.blocks[i], b.flags);
    }
  }
  void copy(Theme o) { names = (int[]) o.names.clone(); types = (int[]) o.types.clone(); data = (int[]) o.data.clone(); blocks = (int[]) o.blocks.clone(); flags = (int[]) o.flags.clone(); n = o.n; }
  // The value of an attribute, in the fields of the store: its block, or -1.
  int get(int name) {
    for (int i = 0; i < 20; i++) {
      int k = slot(name);
      if (names[k] == 0 || types[k] == 0) return -1;
      s.flags |= flags[k];
      if (types[k] == 2) { name = data[k]; continue; }
      s.type = types[k];
      s.data = data[k];
      return blocks[k];
    }
    return -1;
  }
}

final class Asset { byte[] b; int at; }
public final class AssetBytes { public static byte[] of(int p) { Asset a = (Asset) Handles.at(p); return a.at == 0 ? a.b : Arrays.copyOfRange(a.b, a.at, a.b.length); } }
final class AssetManager$Native {
  private static Store of(AssetManager m) { return (Store) Handles.at(m.mObject); }
  static void init(AssetManager m) { m.mObject = Handles.of(new Store()); }
  static void destroy(AssetManager m) {}
  static int addAssetPathNative(AssetManager m, String path) { return of(m).add(path); }
  static boolean isUpToDate(AssetManager m) { return true; }
  static void setLocale(AssetManager m, String s) {
    Store t = of(m);
    Config c = t.now;
    c.l1 = c.l2 = c.c1 = c.c2 = 0;
    if (s != null && s.length() >= 2) { c.l1 = s.charAt(0); c.l2 = s.charAt(1); }
    if (s != null && s.length() >= 5) { c.c1 = s.charAt(3); c.c2 = s.charAt(4); }
    t.forget();
  }
  static String[] getLocales(AssetManager m) { return new String[] { "en_US", "" }; }
  static void setConfiguration(AssetManager m, int mcc, int mnc, String locale, int orientation, int touch, int density, int keyboard, int hidden, int navigation, int wide, int high, int small, int wideDp, int highDp, int layout, int mode, int version) {
    Config c = of(m).now;
    c.mcc = mcc; c.mnc = mnc; c.orientation = orientation; c.touch = touch; c.density = density; c.keyboard = keyboard; c.input = hidden; c.navigation = navigation;
    c.wide = wide; c.high = high; c.small = small; c.wideDp = wideDp; c.highDp = highDp; c.layout = layout; c.mode = mode; c.sdk = version;
    setLocale(m, locale);
  }
  static int getResourceIdentifier(AssetManager m, String name, String type, String pack) { return of(m).find(name, type, pack); }
  static String getResourceName(AssetManager m, int id) { return of(m).name(id, 0); }
  static String getResourcePackageName(AssetManager m, int id) { return of(m).name(id, 1); }
  static String getResourceTypeName(AssetManager m, int id) { return of(m).name(id, 2); }
  static String getResourceEntryName(AssetManager m, int id) { return of(m).name(id, 3); }

  static String[] list(AssetManager m, String dir) {
    String from = "assets/" + (dir.length() == 0 || dir.endsWith("/") ? dir : dir + "/");
    TreeSet r = new TreeSet();
    for (int i = 0; ; i++) {
      String s = Machine.fileName(i);
      if (s == null) break;
      if (!s.startsWith(from) || s.length() == from.length()) continue;
      int end = s.indexOf('/', from.length());
      r.add(s.substring(from.length(), end < 0 ? s.length() : end));
    }
    return (String[]) r.toArray(new String[r.size()]);
  }
  private static int opened(byte[] b, String name) throws java.io.FileNotFoundException {
    if (b == null) throw new java.io.FileNotFoundException(name);
    Asset a = new Asset();
    a.b = b;
    return Handles.of(a);
  }
  private static String clean(String s) { while (s.startsWith("/")) s = s.substring(1); while (s.startsWith("./")) s = s.substring(2); for (int at = s.indexOf("//"); at >= 0; at = s.indexOf("//")) s = s.substring(0, at) + s.substring(at + 1); return s; }
  static int openAsset(AssetManager m, String name, int how) throws java.io.FileNotFoundException { return opened(Machine.file("assets/" + clean(name)), name); }
  static int openNonAssetNative(AssetManager m, int cookie, String name, int how) throws java.io.FileNotFoundException { return opened(of(m).file(cookie, name), name); }
  private static ParcelFileDescriptor described(byte[] b, String name, long[] out) throws java.io.FileNotFoundException {
    if (b == null) throw new java.io.FileNotFoundException(name);
    out[0] = 0L;
    out[1] = b.length;
    java.io.FileDescriptor f = new java.io.FileDescriptor();
    f.setInt$(Files.add(b));
    return new ParcelFileDescriptor(f);
  }
  static ParcelFileDescriptor openAssetFd(AssetManager m, String name, long[] out) throws java.io.FileNotFoundException { return described(Machine.file("assets/" + clean(name)), name, out); }
  static ParcelFileDescriptor openNonAssetFdNative(AssetManager m, int cookie, String name, long[] out) throws java.io.FileNotFoundException { return described(of(m).file(cookie, name), name, out); }
  static int openXmlAssetNative(AssetManager m, int cookie, String name) throws java.io.FileNotFoundException {
    byte[] b = of(m).file(cookie, name);
    if (b == null) throw new java.io.FileNotFoundException(name);
    return Handles.of(new Tree(b));
  }
  static void destroyAsset(AssetManager m, int a) { Handles.end(a); }
  static int readAssetChar(AssetManager m, int a) { Asset o = (Asset) Handles.at(a); return o.at < o.b.length ? o.b[o.at++] & 255 : -1; }
  static int readAsset(AssetManager m, int a, byte[] to, int from, int n) {
    Asset o = (Asset) Handles.at(a);
    if (n == 0) return 0;
    n = Math.min(n, o.b.length - o.at);
    if (n <= 0) return -1;
    System.arraycopy(o.b, o.at, to, from, n);
    o.at += n;
    return n;
  }
  static long seekAsset(AssetManager m, int a, long to, int how) {
    Asset o = (Asset) Handles.at(a);
    long at = (how < 0 ? 0 : how > 0 ? o.b.length : o.at) + to;
    return o.at = (int) Math.max(0L, Math.min(at, o.b.length));
  }
  static long getAssetLength(AssetManager m, int a) { return ((Asset) Handles.at(a)).b.length; }
  static long getAssetRemainingLength(AssetManager m, int a) { Asset o = (Asset) Handles.at(a); return o.b.length - o.at; }

  private static int given(Store s, int block, TypedValue v) {
    v.type = s.type;
    v.data = s.data;
    v.assetCookie = block + 1;
    v.string = null;
    v.resourceId = s.reference;
    v.density = s.density;
    v.changingConfigurations = s.flags;
    return block;
  }
  static int loadResourceValue(AssetManager m, int id, short density, TypedValue v, boolean resolve) {
    Store s = of(m);
    synchronized (s) {
      s.flags = 0;
      int block = s.get(id, density);
      if (block < 0) return block;
      s.reference = id;
      if (resolve) block = s.resolve(block);
      return block < 0 ? block : given(s, block, v);
    }
  }
  static int loadResourceBagValue(AssetManager m, int id, int entry, TypedValue v, boolean resolve) {
    Store s = of(m);
    synchronized (s) {
      Bag b = s.bag(id);
      if (b == null) return -1;
      for (int i = 0; i < b.n; i++) {
        if (b.names[i] != entry) continue;
        s.flags = b.flags;
        s.type = b.types[i];
        s.data = b.data[i];
        s.reference = id;
        int block = b.blocks[i];
        if (resolve) block = s.resolve(block);
        return block < 0 ? block : given(s, block, v);
      }
      return -1;
    }
  }
  static int getStringBlockCount(AssetManager m) { return of(m).tables.size(); }
  static int getNativeStringBlock(AssetManager m, int i) { return ((Table) of(m).tables.get(i)).number; }
  static String getCookieName(AssetManager m, int cookie) { return (String) of(m).paths.get(cookie - 1); }
  static int getGlobalAssetCount() { return 0; }
  static int getGlobalAssetManagerCount() { return 1; }

  static int newTheme(AssetManager m) { return Handles.of(new Theme(of(m))); }
  static void deleteTheme(AssetManager m, int t) { Handles.end(t); }
  static void applyThemeStyle(int t, int style, boolean force) { Theme h = (Theme) Handles.at(t); synchronized (h.s) { h.apply(style, force); } }
  static void copyTheme(int to, int from) { ((Theme) Handles.at(to)).copy((Theme) Handles.at(from)); }
  static int loadThemeAttributeValue(int t, int id, TypedValue v, boolean resolve) {
    Theme h = (Theme) Handles.at(t);
    h.s.flags = 0;
    h.s.reference = 0;
    h.s.density = 0;
    int block = h.get(id);
    if (block >= 0 && resolve) block = h.s.resolve(block);
    return block < 0 ? block : given(h.s, block, v);
  }

  // The values of attributes for a view: from its XML, else from its style, else from the style that is usual, else from the theme.
  static boolean applyStyle(int t, int usualAttribute, int usual, int xml, int[] attributes, int[] out, int[] have) {
    Theme h = (Theme) Handles.at(t);
    Store s = h.s;
    synchronized (s) {
      Reading r = xml == 0 ? null : (Reading) Handles.at(xml);
      if (usualAttribute != 0) { int block = h.get(usualAttribute); if (block >= 0 && s.type == 1) usual = s.data; }
      int style = 0;
      if (r != null) {
        int i = r.special(2);
        if (i >= 0) {
          s.type = r.type(i);
          s.data = r.data(i);
          if (s.type == 2 && h.get(s.data) < 0) s.type = 0;
          if (s.type == 1) style = s.data;
        }
      }
      Bag own = style == 0 ? null : s.bag(style);
      Bag other = usual == 0 ? null : s.bag(usual);
      int x = 0, a = 0, b = 0, n = 0;
      int xn = r == null ? 0 : r.count;
      int an = own == null ? 0 : own.n;
      int bn = other == null ? 0 : other.n;
      int xname = xn > 0 ? r.nameResource(0) : -1;
      for (int i = 0, to = 0; i < attributes.length; i++, to += 6) {
        int name = attributes[i];
        int block = -1;
        s.type = s.data = s.flags = s.reference = s.density = 0;
        while (x < xn && (xname == 0 || xname < name)) { x++; xname = x < xn ? r.nameResource(x) : -1; }
        if (x < xn && xname == name) { s.type = r.type(x); s.data = r.data(x); block = -9; }
        while (a < an && own.names[a] < name) a++;
        if (s.type == 0 && a < an && own.names[a] == name) { s.type = own.types[a]; s.data = own.data[a]; block = own.blocks[a]; s.flags = own.flags; }
        while (b < bn && other.names[b] < name) b++;
        if (s.type == 0 && b < bn && other.names[b] == name) { s.type = other.types[b]; s.data = other.data[b]; block = other.blocks[b]; s.flags = other.flags; }
        if (s.type != 0) {
          int next = block == -9 ? 0 : block;
          boolean moves = s.type == 2 || s.type == 1 && s.data != 0;
          if (s.type == 2) { next = h.get(s.data); if (next < 0) moves = false; }
          if (moves) { next = s.resolve(next); if (next >= 0) block = next; }
        } else {
          int next = h.get(name);
          if (next >= 0) { next = s.resolve(next); if (next >= 0) block = next; }
        }
        if (s.type == 1 && s.data == 0) { s.type = 0; block = -9; }
        out[to] = s.type;
        out[to + 1] = s.data;
        out[to + 2] = block == -9 ? -1 : block + 1;
        out[to + 3] = s.reference;
        out[to + 4] = s.flags;
        out[to + 5] = s.density;
        if (s.type != 0 && have != null) have[++n] = i;
      }
      if (have != null) have[0] = n;
      return true;
    }
  }
  static boolean retrieveAttributes(AssetManager m, int xml, int[] attributes, int[] out, int[] have) {
    Store s = of(m);
    synchronized (s) {
      Reading r = (Reading) Handles.at(xml);
      int n = 0;
      int x = 0;
      for (int i = 0, to = 0; i < attributes.length; i++, to += 6) {
        s.type = s.data = s.flags = s.reference = s.density = 0;
        int block = -1;
        while (x < r.count && r.nameResource(x) < attributes[i]) x++;
        if (x < r.count && r.nameResource(x) == attributes[i]) {
          s.type = r.type(x);
          s.data = r.data(x);
          block = -9;
          if (s.type == 1 && s.data != 0) { int next = s.resolve(0); if (next >= 0) block = next; }
        }
        if (s.type == 1 && s.data == 0) s.type = 0;
        out[to] = s.type;
        out[to + 1] = s.data;
        out[to + 2] = block == -9 ? -1 : block + 1;
        out[to + 3] = s.reference;
        out[to + 4] = s.flags;
        out[to + 5] = s.density;
        if (s.type != 0 && have != null) have[++n] = i;
      }
      if (have != null) have[0] = n;
      return true;
    }
  }
  static int getArraySize(AssetManager m, int id) { Bag b = of(m).bag(id); return b == null ? 0 : b.n; }
  static int retrieveArray(AssetManager m, int id, int[] out) {
    Store s = of(m);
    synchronized (s) {
      Bag b = s.bag(id);
      if (b == null) return 0;
      int n = Math.min(b.n, out.length / 6);
      for (int i = 0, to = 0; i < n; i++, to += 6) {
        s.type = b.types[i];
        s.data = b.data[i];
        s.flags = b.flags;
        s.reference = s.density = 0;
        int block = s.resolve(b.blocks[i]);
        if (s.type == 1 && s.data == 0) s.type = 0;
        out[to] = s.type;
        out[to + 1] = s.data;
        out[to + 2] = block + 1;
        out[to + 3] = s.reference;
        out[to + 4] = s.flags;
        out[to + 5] = s.density;
      }
      return n;
    }
  }
  static String[] getArrayStringResource(AssetManager m, int id) {
    Store s = of(m);
    synchronized (s) {
      Bag b = s.bag(id);
      if (b == null) return null;
      String[] r = new String[b.n];
      for (int i = 0; i < b.n; i++) {
        s.type = b.types[i];
        s.data = b.data[i];
        int block = s.resolve(b.blocks[i]);
        if (s.type == 3 && block >= 0) r[i] = ((Table) s.tables.get(block)).texts.get(s.data);
      }
      return r;
    }
  }
  static int[] getArrayStringInfo(AssetManager m, int id) {
    Store s = of(m);
    synchronized (s) {
      Bag b = s.bag(id);
      if (b == null) return null;
      int[] r = new int[b.n * 2];
      for (int i = 0; i < b.n; i++) {
        s.type = b.types[i];
        s.data = b.data[i];
        int block = s.resolve(b.blocks[i]);
        r[i * 2] = s.type == 3 ? block : -1;
        r[i * 2 + 1] = s.type == 3 ? s.data : -1;
      }
      return r;
    }
  }
  static int[] getArrayIntResource(AssetManager m, int id) {
    Store s = of(m);
    synchronized (s) {
      Bag b = s.bag(id);
      if (b == null) return null;
      int[] r = new int[b.n];
      for (int i = 0; i < b.n; i++) {
        s.type = b.types[i];
        s.data = b.data[i];
        s.resolve(b.blocks[i]);
        if (s.type >= 0x10 && s.type <= 0x1f) r[i] = s.data;
      }
      return r;
    }
  }
}
