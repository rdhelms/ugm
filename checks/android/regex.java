// Patterns of texts: a pattern becomes parts that each try to match and then ask the next one, and go back when it cannot.
package java.util.regex;

import java.util.*;
import ugm.Handles;

final class Pattern$Native {
  static long compileImpl(String pattern, int flags) { return Handles.of(new Rule(pattern, flags)); }
  static void closeImpl(long at) { Handles.end(at); }
}
final class Matcher$Native {
  static long openImpl(long pattern) { return Handles.of(new Search((Rule) Handles.at(pattern))); }
  static void closeImpl(long at) { Handles.end(at); }
  private static Search of(long at) { return (Search) Handles.at(at); }
  static boolean findImpl(long at, String s, int from, int[] out) { Search m = of(at); m.at = from; m.found = false; return m.find(from, out); }
  static boolean findNextImpl(long at, String s, int[] out) {
    Search m = of(at);
    return m.find(!m.found ? m.from : m.end == m.start ? m.end + 1 : m.end, out);
  }
  static int groupCountImpl(long at) { return of(at).rule.groups - 1; }
  static boolean hitEndImpl(long at) { return of(at).hitEnd; }
  static boolean requireEndImpl(long at) { return of(at).needEnd; }
  static boolean lookingAtImpl(long at, String s, int[] out) { Search m = of(at); return m.at(m.from, false, out); }
  static boolean matchesImpl(long at, String s, int[] out) { Search m = of(at); return m.at(m.from, true, out); }
  static void setInputImpl(long at, String s, int from, int to) { of(at).input(s, from, to); }
  static void useAnchoringBoundsImpl(long at, boolean v) { of(at).anchoring = v; }
  static void useTransparentBoundsImpl(long at, boolean v) { of(at).transparent = v; }
}

// The letters of the text that was searched last: a long one is often searched piece by piece.
final class Letters {
  private static Letters last = new Letters("");
  private final String text; private final char[] all;
  private Letters(String s) { text = s; all = s.toCharArray(); }
  static char[] of(String s) { Letters l = last; if (l.text != s) last = l = new Letters(s); return l.all; }
}
final class Search {
  final Rule rule;
  char[] s = new char[0];
  int from, to, at, start, end;
  boolean found, hitEnd, needEnd, anchoring = true, transparent, whole;
  int[] group;
  int[] count;   // for each repeated part: how often it matched
  int[] began;   // and where it last began
  Search(Rule r) { rule = r; group = new int[r.groups * 2]; count = new int[r.loops + 1]; began = new int[r.loops + 1]; }
  void input(String text, int a, int b) { s = Letters.of(text); from = a; to = b; found = false; }
  int low() { return anchoring ? from : 0; }
  int high() { return anchoring ? to : s.length; }
  int seenLow() { return transparent ? 0 : from; }
  int seenHigh() { return transparent ? s.length : to; }
  boolean at(int i, boolean all, int[] out) {
    hitEnd = needEnd = false;
    whole = all;
    return attempt(i, out);
  }
  private boolean attempt(int i, int[] out) {
    for (int k = 0; k < group.length; k++) group[k] = -1;
    if (!rule.first.match(this, i)) return false;
    start = i;
    end = group[1];
    group[0] = i;
    found = true;
    System.arraycopy(group, 0, out, 0, group.length);
    return true;
  }
  boolean find(int i, int[] out) {
    hitEnd = needEnd = false;
    whole = false;
    char only = rule.begins;
    for (; i <= to; i++) {
      if (rule.hasBegin) { while (i < to && s[i] != only) i++; if (i >= to) { hitEnd = true; break; } }
      if (attempt(i, out)) return true;
    }
    found = false;
    start = end = to + 1;
    found = true;
    return false;
  }
}

abstract class Part {
  Part next;
  abstract boolean match(Search m, int i);
}
final class Last extends Part { // the end of the pattern
  boolean match(Search m, int i) { if (m.whole && i != m.to) return false; m.group[1] = i; return true; }
}
final class Stop extends Part { // the end of a part that is tried by itself
  boolean match(Search m, int i) { m.at = i; return true; }
}
abstract class One extends Part { // one character
  abstract boolean is(int c);
  boolean match(Search m, int i) {
    if (i >= m.to) { m.hitEnd = true; return false; }
    int c = m.s[i];
    if (c >= 0xd800 && c < 0xdc00 && i + 1 < m.to && m.s[i + 1] >= 0xdc00 && m.s[i + 1] < 0xe000) c = 0x10000 + (c - 0xd800 << 10) + m.s[++i] - 0xdc00;
    return is(c) && next.match(m, i + 1);
  }
}
final class Char extends One { final int c; Char(int c) { this.c = c; } boolean is(int d) { return c == d; } }
final class Folded extends One {
  final int c; final boolean all;
  Folded(int c, boolean all) { this.c = low(c, all); this.all = all; }
  static int low(int c, boolean all) { return c < 128 ? c >= 'A' && c <= 'Z' ? c + 32 : c : all ? Character.toLowerCase(Character.toUpperCase(c)) : c; }
  boolean is(int d) { return c == low(d, all); }
}
final class Any extends One {
  final int kind;  // 0: every character, 1: not the end of a line, 2: not \n
  Any(int k) { kind = k; }
  boolean is(int c) { return kind == 0 || c != '\n' && (kind == 2 || c != '\r' && c != 0x85 && c != 0x2028 && c != 0x2029); }
}
final class Set extends One {
  int[] range = new int[8];
  int n;
  boolean not, fold, all;
  ArrayList kinds;       // Kind and Set, of which any may hold
  Set both;              // which must hold also
  long low, high;        // characters below 128 that `range` holds
  void add(int a, int b) {
    for (int c = a; c <= b && c < 128; c++) if (c < 64) low |= 1L << c; else high |= 1L << c - 64;
    if (b < 128) return;
    if (n + 2 > range.length) range = Arrays.copyOf(range, n * 2);
    range[n++] = a;
    range[n++] = b;
  }
  void add(One k) { if (kinds == null) kinds = new ArrayList(); kinds.add(k); }
  private boolean has(int c) {
    if (c < 128 && ((c < 64 ? low >>> c : high >>> c - 64) & 1L) != 0) return true;
    for (int i = 0; i < n; i += 2) if (c >= range[i] && c <= range[i + 1]) return true;
    if (kinds != null) for (int i = 0; i < kinds.size(); i++) if (((One) kinds.get(i)).is(c)) return true;
    return false;
  }
  boolean is(int c) {
    boolean r = has(c);
    if (!r && fold) r = c < 128 ? c >= 'a' && c <= 'z' && has(c - 32) || c >= 'A' && c <= 'Z' && has(c + 32) : all && (has(Character.toLowerCase(c)) || has(Character.toUpperCase(c)));
    return (r && (both == null || both.is(c))) != not;
  }
}
final class Kind extends One {
  final String name; final boolean not; final int k;
  private static final String[] NAMES = { "d", "s", "w", "Lower", "Upper", "ASCII", "Alpha", "Digit", "Alnum", "Punct", "Graph", "Print", "Blank", "Cntrl", "XDigit", "Space",
    "javaLowerCase", "javaUpperCase", "javaWhitespace", "javaMirrored", "L", "Lu", "Ll", "Lt", "Lm", "Lo", "M", "Mn", "Mc", "Me", "N", "Nd", "Nl", "No", "P", "Pd", "Ps", "Pe", "Pc", "Po", "Pi", "Pf", "S", "Sm", "Sc", "Sk", "So", "Z", "Zs", "Zl", "Zp", "C", "Cc", "Cf", "Co", "Cs", "Cn",
    "InBasicLatin", "InGreek", "InCyrillic", "InHiragana", "InKatakana", "Alphabetic", "Letter", "javaLetter", "javaDigit", "javaLetterOrDigit", "javaJavaIdentifierStart", "javaJavaIdentifierPart" };
  Kind(String name, boolean not) {
    this.name = name;
    this.not = not;
    int at = -1;
    for (int i = 0; i < NAMES.length; i++) if (NAMES[i].equals(name)) at = i;
    if (at < 0 && name.startsWith("Is")) for (int i = 0; i < NAMES.length; i++) if (NAMES[i].equals(name.substring(2))) at = i;
    k = at;
  }
  boolean known() { return k >= 0; }
  boolean is(int c) { return has(c) != not; }
  private boolean has(int c) {
    int t;
    switch (k) {
      case 0: case 7: return c >= '0' && c <= '9' || k == 0 && c >= 128 && Character.isDigit(c);
      case 1: case 15: return c == ' ' || c >= 9 && c <= 13;
      case 2: return c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || c == '_' || c >= 128 && Character.isLetterOrDigit(c);
      case 3: return c >= 'a' && c <= 'z';
      case 4: return c >= 'A' && c <= 'Z';
      case 5: return c < 128;
      case 6: return c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z';
      case 8: return c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9';
      case 9: return c > 32 && c < 48 || c > 57 && c < 65 || c > 90 && c < 97 || c > 122 && c < 127;
      case 10: return c > 32 && c < 127;
      case 11: return c >= 32 && c < 127;
      case 12: return c == ' ' || c == '\t';
      case 13: return c < 32 || c == 127;
      case 14: return Character.digit(c, 16) >= 0 && c < 128;
      case 16: return Character.isLowerCase(c);
      case 17: return Character.isUpperCase(c);
      case 18: return Character.isWhitespace(c);
      case 19: return Character.isMirrored(c);
      case 57: return c < 128;
      case 58: return c >= 0x370 && c < 0x400;
      case 59: return c >= 0x400 && c < 0x500;
      case 60: return c >= 0x3040 && c < 0x30a0;
      case 61: return c >= 0x30a0 && c < 0x3100;
      case 62: case 63: case 64: return Character.isLetter(c);
      case 65: return Character.isDigit(c);
      case 66: return Character.isLetterOrDigit(c);
      case 67: return Character.isJavaIdentifierStart(c);
      case 68: return Character.isJavaIdentifierPart(c);
      default:
        t = Character.getType(c);
        char a = name.charAt(name.startsWith("Is") ? 2 : 0);
        String of = "CnLuLlLtLmLoMnMeMcNdNlNoZsZlZpCcCf??CoCsPdPsPePcPoSmScSkSoPiPf";
        if (of.charAt(t * 2) != a) return false;
        int size = name.startsWith("Is") ? name.length() - 2 : name.length();
        return size == 1 || of.charAt(t * 2 + 1) == name.charAt(name.length() - 1);
    }
  }
}
final class Open extends Part {
  final int g;
  Open(int g) { this.g = g; }
  boolean match(Search m, int i) { int old = m.group[g * 2]; m.group[g * 2] = i; if (next.match(m, i)) return true; m.group[g * 2] = old; return false; }
}
final class Close extends Part {
  final int g; int[] starts;
  Close(int g) { this.g = g; }
  boolean match(Search m, int i) { int old = m.group[g * 2 + 1]; m.group[g * 2 + 1] = i; if (next.match(m, i)) return true; m.group[g * 2 + 1] = old; return false; }
}
final class Pass extends Part { boolean match(Search m, int i) { return next.match(m, i); } }
final class Either extends Part {
  final ArrayList all = new ArrayList();
  boolean match(Search m, int i) { for (int k = 0; k < all.size(); k++) if (((Part) all.get(k)).match(m, i)) return true; return false; }
}
final class Many extends Part { // one character, repeated
  final One what; final int least, most, kind;  // kind: 0 as many as can be, 1 as few, 2 as many and never fewer
  Many(One w, int a, int b, int k) { what = w; least = a; most = b; kind = k; what.next = new Stop(); }
  boolean match(Search m, int i) {
    int n = 0;
    int j = i;
    while (n < (kind == 1 ? least : most)) { if (!what.match(m, j)) break; j = m.at; n++; }
    if (n < least) return false;
    if (kind == 2) return next.match(m, j);
    if (kind == 1) for (;;) { if (next.match(m, j)) return true; if (n >= most || !what.match(m, j)) return false; j = m.at; n++; }
    for (;;) {
      if (next.match(m, j)) return true;
      if (n-- <= least) return false;
      j--;
      if (j > i && m.s[j] >= 0xdc00 && m.s[j] < 0xe000 && m.s[j - 1] >= 0xd800 && m.s[j - 1] < 0xdc00) j--;
    }
  }
}
final class Loop extends Part { // a part of any kind, repeated; it comes back here
  Part body; final int id, least, most; final boolean few;
  Loop(int id, int a, int b, boolean few) { this.id = id; least = a; most = b; this.few = few; }
  boolean match(Search m, int i) { // from before: the first time
    int n = m.count[id];
    int b = m.began[id];
    m.count[id] = 0;
    m.began[id] = -1;
    boolean r = again(m, i);
    m.count[id] = n;
    m.began[id] = b;
    return r;
  }
  boolean again(Search m, int i) {
    int n = m.count[id];
    int b = m.began[id];
    if (n < least) return go(m, i, n, b);
    if (few) return out(m, i, n, b) || n < most && b != i && go(m, i, n, b);
    return n < most && b != i && go(m, i, n, b) || out(m, i, n, b);
  }
  private boolean go(Search m, int i, int n, int b) {
    m.count[id] = n + 1;
    m.began[id] = i;
    if (body.match(m, i)) return true;
    m.count[id] = n;
    m.began[id] = b;
    return false;
  }
  private boolean out(Search m, int i, int n, int b) { if (next.match(m, i)) return true; m.count[id] = n; m.began[id] = b; return false; }
}
final class Back extends Part { final Loop loop; Back(Loop l) { loop = l; } boolean match(Search m, int i) { return loop.again(m, i); } }
final class Alone extends Part { // looks ahead (0) or behind (1), or matches once and never goes back into it (2)
  Part body; final int kind; final boolean not;
  Alone(Part b, int k, boolean n) { body = b; kind = k; not = n; }
  boolean match(Search m, int i) {
    boolean whole = m.whole;
    int to = m.to;
    m.whole = false;
    boolean r = false;
    int end = i;
    if (kind == 1) {
      m.to = i;
      for (int j = i; j >= m.seenLow() && !r; j--) r = body.match(m, j) && m.at == i;
    } else {
      if (kind == 0) m.to = m.seenHigh();
      r = body.match(m, i);
      end = m.at;
    }
    m.whole = whole;
    m.to = to;
    return r != not && next.match(m, kind == 2 ? end : i);
  }
}
final class Same extends Part { // the text that a group matched
  final int g; final boolean fold, all;
  Same(int g, boolean f, boolean a) { this.g = g; fold = f; all = a; }
  boolean match(Search m, int i) {
    int a = m.group[g * 2];
    int b = m.group[g * 2 + 1];
    if (a < 0 || b < a) return false;
    if (i + b - a > m.to) { m.hitEnd = true; return false; }
    for (int k = 0; k < b - a; k++) if (m.s[a + k] != m.s[i + k] && !(fold && Folded.low(m.s[a + k], all) == Folded.low(m.s[i + k], all))) return false;
    return next.match(m, i + b - a);
  }
}
final class Edge extends Part { // places: ^ $ \A \z \Z \b \B \G
  final char k; final boolean lines, unix;
  Edge(char k, boolean lines, boolean unix) { this.k = k; this.lines = lines; this.unix = unix; }
  private boolean end(char c) { return c == '\n' || !unix && (c == '\r' || c == 0x85 || c == 0x2028 || c == 0x2029); }
  private static boolean word(Search m, int i) { return i >= m.seenLow() && i < m.seenHigh() && (Character.isLetterOrDigit(m.s[i]) || m.s[i] == '_'); }
  private boolean here(Search m, int i) {
    switch (k) {
      case '^': return i == m.low() || lines && i > 0 && i < m.high() && end(m.s[i - 1]) && !(m.s[i - 1] == '\r' && m.s[i] == '\n');
      case 'A': return i == m.low();
      case 'z': if (i == m.high()) m.hitEnd = m.needEnd = true; return i == m.high();
      case '$': case 'Z':
        int n = m.high();
        if (i == n) { m.hitEnd = m.needEnd = true; return true; }
        if (!end(m.s[i])) return false;
        if (i > 0 && !unix && m.s[i - 1] == '\r' && m.s[i] == '\n') return false;
        return lines && k == '$' || i == n - 1 || !unix && i == n - 2 && m.s[i] == '\r' && m.s[i + 1] == '\n';
      case 'b': case 'B': if (i == m.to) m.hitEnd = true; return (word(m, i - 1) != word(m, i)) == (k == 'b');
      default: return i == (m.found ? m.end : m.from);
    }
  }
  boolean match(Search m, int i) { return here(m, i) && next.match(m, i); }
}

final class Rule {
  final String p; Part first; int groups = 1, loops; boolean hasBegin; char begins;
  private int at, flags;
  private Part tail;  // the last part of the row that was read last
  Rule(String pattern, int flags) {
    p = pattern;
    this.flags = flags;
    first = either();
    if (at < p.length()) throw bad("Unmatched closing ')'");
    tail.next = new Last();
    Part f = first;
    while (f instanceof Pass) f = f.next;
    if (f instanceof Char && ((Char) f).c < 0x10000) { hasBegin = true; begins = (char) ((Char) f).c; }
  }
  private boolean on(int f) { return (flags & f) != 0; }
  private PatternSyntaxException bad(String s) { return new PatternSyntaxException(s, p, at); }
  private boolean more() { return at < p.length(); }
  private char peek() { return at < p.length() ? p.charAt(at) : 0; }
  private boolean take(char c) { if (more() && p.charAt(at) == c) { at++; return true; } return false; }
  private int read() { if (!more()) throw bad("Unexpected end of the pattern"); int c = p.codePointAt(at); at += c >= 0x10000 ? 2 : 1; return c; }

  private Part either() { // parts with | between them, up to a ) or the end
    Part r = row();
    if (peek() != '|' || !more() || on(Pattern.LITERAL)) return r;
    Either e = new Either();
    Pass end = new Pass();
    e.all.add(r);
    tail.next = end;
    while (take('|')) { e.all.add(row()); tail.next = end; }
    tail = end;
    return e;
  }
  private Part row() {
    Part head = new Pass();
    Part last = head;
    while (more()) {
      char c = p.charAt(at);
      if (!on(Pattern.LITERAL)) {
        if (c == '|' || c == ')') break;
        if (on(Pattern.COMMENTS)) {
          if (c == ' ' || c >= 9 && c <= 13) { at++; continue; }
          if (c == '#') { while (more() && p.charAt(at) != '\n') at++; continue; }
        }
        if (c == '\\' && at + 1 < p.length() && p.charAt(at + 1) == 'Q') {
          at += 2;
          while (more() && !p.startsWith("\\E", at)) {
            Part c = one(read());
            if (p.startsWith("\\E", at)) { at += 2; c = repeated(c, c); last.next = c; last = tail; break; }
            last = last.next = c;
          }
          continue;
        }
        if (c == '\\' && at + 1 < p.length() && p.charAt(at + 1) == 'E') { at += 2; continue; }
      }
      int saved = groups;
      Part a = on(Pattern.LITERAL) ? one(read()) : atom();
      if (a == null) continue;
      Part end = tail;
      if (!on(Pattern.LITERAL)) a = repeated(a, end);
      last.next = a;
      last = tail;
    }
    tail = last;
    return head;
  }
  private One one(int c) {
    One r = on(Pattern.CASE_INSENSITIVE) ? new Folded(c, on(Pattern.UNICODE_CASE)) : new Char(c);
    tail = r;
    return r;
  }
  private Part repeated(Part a, Part end) {
    for (;;) {
      if (on(Pattern.COMMENTS)) while (more() && (peek() == ' ' || peek() >= 9 && peek() <= 13)) at++;
      int least, most;
      if (take('*')) { least = 0; most = 0x7fffffff; } else if (take('+')) { least = 1; most = 0x7fffffff; } else if (take('?')) { least = 0; most = 1; } else if (peek() == '{') {
        at++;
        least = number();
        most = least;
        if (take(',')) most = peek() == '}' ? 0x7fffffff : number();
        if (!take('}') || most < least) throw bad("Malformed repetition");
      } else { tail = end; return a; }
      int kind = take('?') ? 1 : take('+') ? 2 : 0;
      if (a instanceof One && a == end) { a = end = new Many((One) a, least, most, kind); continue; }
      Loop l = new Loop(loops++, least, most, kind == 1);
      l.body = a;
      end.next = new Back(l);
      if (kind == 2) { l.next = new Stop(); a = end = new Alone(l, 2, false); } else a = end = l;
    }
  }
  private int number() {
    if (!(peek() >= '0' && peek() <= '9')) throw bad("Malformed repetition");
    int n = 0;
    while (peek() >= '0' && peek() <= '9') n = n * 10 + p.charAt(at++) - '0';
    return n;
  }
  private Part ends(Part x) { tail = x; return x; }
  private Part atom() {
    int c = read();
    boolean unix = on(Pattern.UNIX_LINES);
    switch (c) {
      case '.': return ends(new Any(on(Pattern.DOTALL) ? 0 : unix ? 2 : 1));
      case '^': return ends(new Edge('^', on(Pattern.MULTILINE), unix));
      case '$': return ends(new Edge('$', on(Pattern.MULTILINE), unix));
      case '[': return ends(set());
      case '(': return group();
      case '*': case '+': case '?': throw bad("Dangling meta character '" + (char) c + "'");
      case '\\': return escaped();
      default: return one(c);
    }
  }
  private Part group() {
    int before = flags;
    if (!take('?')) {
      int g = groups++;
      Open o = new Open(g);
      o.next = either();
      Close e = new Close(g);
      tail.next = e;
      closed(before);
      return ended(o, e);
    }
    if (take(':')) { Part r = either(); closed(before); return r; }
    if (take('>')) return alone(2, false, before);
    if (take('=')) return alone(0, false, before);
    if (take('!')) return alone(0, true, before);
    if (take('<')) { if (take('=')) return alone(1, false, before); if (take('!')) return alone(1, true, before); throw bad("Unknown group"); }
    if (take('#')) { while (more() && peek() != ')') at++; closed(before); return null; }
    boolean on = true;
    for (;;) {
      int c = read();
      int f = 0;
      if (c == '-') { on = false; continue; }
      if (c == ')') return null;  // for the rest of this group
      if (c == ':') { Part r = either(); closed(before); return r; }
      if (c == 'i') f = Pattern.CASE_INSENSITIVE; else if (c == 'd') f = Pattern.UNIX_LINES; else if (c == 'm') f = Pattern.MULTILINE; else if (c == 's') f = Pattern.DOTALL; else if (c == 'u') f = Pattern.UNICODE_CASE; else if (c == 'x') f = Pattern.COMMENTS; else throw bad("Unknown flag");
      flags = on ? flags | f : flags & ~f;
    }
  }
  private Part ended(Part r, Part end) { tail = end; return r; }
  private void closed(int before) { if (!take(')')) throw bad("Missing closing ')'"); flags = before; }
  private Part alone(int kind, boolean not, int before) {
    Part b = either();
    tail.next = new Stop();
    closed(before);
    return ends(new Alone(b, kind, not));
  }
  private Part escaped() {
    int c = read();
    if ("AzZbBG".indexOf(c) >= 0) return ends(new Edge((char) c, false, on(Pattern.UNIX_LINES)));
    if (c >= '1' && c <= '9') {
      int g = c - '0';
      while (peek() >= '0' && peek() <= '9' && g * 10 + peek() - '0' < groups) g = g * 10 + p.charAt(at++) - '0';
      if (g >= groups) throw bad("Unknown group");
      return ends(new Same(g, on(Pattern.CASE_INSENSITIVE), on(Pattern.UNICODE_CASE)));
    }
    Kind k = kind(c);
    if (k != null) return ends(k);
    return one(character(c));
  }
  private Kind kind(int c) {
    if ("dsw".indexOf(c) >= 0) return new Kind("" + (char) c, false);
    if ("DSW".indexOf(c) >= 0) return new Kind("" + (char) (c + 32), true);
    if (c != 'p' && c != 'P') return null;
    String name;
    if (take('{')) {
      int end = p.indexOf('}', at);
      if (end < 0) throw bad("Unclosed name of a kind of characters");
      name = p.substring(at, end);
      at = end + 1;
    } else name = "" + (char) read();
    Kind k = new Kind(name, c == 'P');
    if (!k.known()) throw bad("Unknown kind of characters: " + name);
    return k;
  }
  private int character(int c) {
    switch (c) {
      case 't': return 9;
      case 'n': return 10;
      case 'r': return 13;
      case 'f': return 12;
      case 'a': return 7;
      case 'e': return 27;
      case 'c': return read() ^ 64;
      case '0': { int v = 0; for (int i = 0; i < 3 && peek() >= '0' && peek() <= '7' && v * 8 + peek() - '0' < 256; i++) v = v * 8 + p.charAt(at++) - '0'; return v; }
      case 'x': return hex(2);
      case 'u': return hex(4);
      default:
        if (c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z') throw bad("Unknown escape");
        return c;
    }
  }
  private int hex(int n) {
    int v = 0;
    for (int i = 0; i < n; i++) { int d = more() ? Character.digit(p.charAt(at++), 16) : -1; if (d < 0) throw bad("Malformed number"); v = v * 16 + d; }
    return v;
  }
  private Set set() {
    Set r = new Set();
    r.fold = on(Pattern.CASE_INSENSITIVE);
    r.all = on(Pattern.UNICODE_CASE);
    if (take('^')) r.not = true;
    boolean first = true;
    for (;; first = false) {
      if (!more()) throw bad("Missing closing bracket");
      if (!first && take(']')) return r;
      if (take('[')) { r.add(set()); continue; }
      if (p.startsWith("&&", at)) {
        at += 2;
        Set o = new Set();
        if (take('[')) { o = set(); if (peek() != ']' && !p.startsWith("&&", at)) { at--; throw bad("Not supported here"); } } else { int s = at; o = rest(); }
        Set last = r;
        while (last.both != null) last = last.both;
        last.both = o;
        continue;
      }
      int c = read();
      if (on(Pattern.COMMENTS) && (c == ' ' || c >= 9 && c <= 13)) continue;
      if (c == '\\') {
        if (take('Q')) { while (more() && !p.startsWith("\\E", at)) { int d = read(); r.add(d, d); } if (more()) at += 2; continue; }
        int d = read();
        Kind k = kind(d);
        if (k != null) { r.add(k); continue; }
        c = character(d);
      }
      int end = c;
      if (peek() == '-' && at + 1 < p.length() && p.charAt(at + 1) != ']' && p.charAt(at + 1) != '[') {
        at++;
        end = read();
        if (end == '\\') { int d = read(); if (kind(d) != null) throw bad("Illegal range"); end = character(d); }
        if (end < c) throw bad("Illegal range");
      }
      r.add(c, end);
    }
  }
  private Set rest() { // what stands behind && without brackets of its own
    Set r = new Set();
    while (more() && peek() != ']' && !p.startsWith("&&", at)) {
      int c = read();
      if (c == '\\') { int d = read(); Kind k = kind(d); if (k != null) { r.add(k); continue; } c = character(d); }
      int end = c;
      if (peek() == '-' && at + 1 < p.length() && p.charAt(at + 1) != ']') { at++; end = read(); }
      r.add(c, end);
    }
    return r;
  }
}
