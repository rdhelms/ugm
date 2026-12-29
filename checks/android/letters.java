// What Unicode says of characters, for the scripts that come with a letter and its capital in pairs (Latin, Greek, Cyrillic), for
// digits and signs, and for the great blocks of others as a whole.
package java.lang;

final class Letters {
  static boolean even(int c) { // of the letters from U+0100 on, those whose small one comes next
    return c >= 0x100 && c <= 0x137 && c != 0x130 && c != 0x131 || c >= 0x14a && c <= 0x177 || c >= 0x460 && c <= 0x481 || c >= 0x48a && c <= 0x4bf || c >= 0x4d0 && c <= 0x52f || c >= 0x1e00 && c <= 0x1e95 || c >= 0x1ea0 && c <= 0x1eff;
  }
  static boolean odd(int c) { return c >= 0x139 && c <= 0x148 || c >= 0x179 && c <= 0x17e || c >= 0x4c1 && c <= 0x4ce; }
  static int lower(int c) {
    if (c < 128) return c >= 'A' && c <= 'Z' ? c + 32 : c;
    if (c < 256) return c >= 0xc0 && c <= 0xde && c != 0xd7 ? c + 32 : c;
    if (even(c)) return c | 1;
    if (odd(c)) return c + (c & 1);
    if (c >= 0x391 && c <= 0x3ab && c != 0x3a2 || c >= 0x410 && c <= 0x42f) return c + 32;
    if (c >= 0x400 && c <= 0x40f) return c + 80;
    if (c >= 0x531 && c <= 0x556) return c + 48;
    if (c >= 0xff21 && c <= 0xff3a) return c + 32;
    switch (c) {
      case 0x130: return 'i';
      case 0x178: return 0xff;
      case 0x386: return 0x3ac;
      case 0x388: case 0x389: case 0x38a: return c + 37;
      case 0x38c: return 0x3cc;
      case 0x38e: case 0x38f: return c + 63;
      case 0x4c0: return 0x4cf;
      default: return c;
    }
  }
  static int upper(int c) {
    if (c < 128) return c >= 'a' && c <= 'z' ? c - 32 : c;
    if (c < 256) return c >= 0xe0 && c <= 0xfe && c != 0xf7 ? c - 32 : c == 0xff ? 0x178 : c == 0xb5 ? 0x39c : c;
    if (even(c)) return c & 0xfffe;
    if (odd(c)) return c - 1 | 1;
    if (c >= 0x3b1 && c <= 0x3cb && c != 0x3c2 || c >= 0x430 && c <= 0x44f) return c - 32;
    if (c >= 0x450 && c <= 0x45f) return c - 80;
    if (c >= 0x561 && c <= 0x586) return c - 48;
    if (c >= 0xff41 && c <= 0xff5a) return c - 32;
    switch (c) {
      case 0x131: return 'I';
      case 0x17f: return 'S';
      case 0x3ac: return 0x386;
      case 0x3ad: case 0x3ae: case 0x3af: return c - 37;
      case 0x3c2: return 0x3a3;
      case 0x3cc: return 0x38c;
      case 0x3cd: case 0x3ce: return c - 63;
      case 0x4cf: return 0x4c0;
      default: return c;
    }
  }
  // The kinds of U+0000 to U+00FF, as Character's constants number them, from 'A' for 0.
  private static final String KINDS = "PPPPPPPPPPPPPPPPPPPPPPPPPPPPPPPPMYYYaYYYVWYZYUYYJJJJJJJJJJYYZZZYYBBBBBBBBBBBBBBBBBBBBBBBBBBVYWbXbCCCCCCCCCCCCCCCCCCCCCCCCCCVZWZP"
    + "PPPPPPPPPPPPPPPPPPPPPPPPPPPPPPPPMYaaaacYbcFdZQcbcZLLbCYYbLFeLLLYBBBBBBBBBBBBBBBBBBBBBBBZBBBBBBBCCCCCCCCCCCCCCCCCCCCCCCCZCCCCCCCC";
  static int type(int c) {
    if (c < 256) {
      char k = KINDS.charAt(c);
      return k >= 'a' ? k - 'a' + 26 : k - 'A';
    }
    if (lower(c) != c) return Character.UPPERCASE_LETTER;
    if (upper(c) != c || c < 0x250 || c >= 0x370 && c < 0x530) return Character.LOWERCASE_LETTER;
    if (c < 0x370 && c >= 0x300) return Character.NON_SPACING_MARK;
    if (c >= 0x2000 && c <= 0x200b) return Character.SPACE_SEPARATOR;
    if (c == 0x2028) return Character.LINE_SEPARATOR;
    if (c == 0x2029) return Character.PARAGRAPH_SEPARATOR;
    if (c >= 0x200c && c <= 0x200f || c >= 0x202a && c <= 0x202e || c == 0xfeff) return Character.FORMAT;
    if (c >= 0x2010 && c <= 0x2015) return Character.DASH_PUNCTUATION;
    if (c == 0x2018 || c == 0x201c) return 29;
    if (c == 0x2019 || c == 0x201d) return 30;
    if (c >= 0x2016 && c < 0x2070 || c >= 0x3001 && c < 0x3004) return Character.OTHER_PUNCTUATION;
    if (c == 0x3000) return Character.SPACE_SEPARATOR;
    if (c >= 0x20a0 && c < 0x20d0) return Character.CURRENCY_SYMBOL;
    if (c >= 0x2190 && c < 0x2200 || c >= 0x2300 && c < 0x2c00 || c >= 0x1f000 && c < 0x1fb00) return Character.OTHER_SYMBOL;
    if (c >= 0x2200 && c < 0x2300) return Character.MATH_SYMBOL;
    if (c >= 0xd800 && c < 0xe000) return Character.SURROGATE;
    if (c >= 0xe000 && c < 0xf900) return Character.PRIVATE_USE;
    if (c >= 0xff10 && c <= 0xff19 || c >= 0x660 && c <= 0x669) return Character.DECIMAL_DIGIT_NUMBER;
    return c > 0x2ffff ? Character.UNASSIGNED : Character.OTHER_LETTER;
  }
}

final class Character$Native {
  static int forNameImpl(String s) { return -1; }
  static int ofImpl(int c) { return -1; }
  static int digitImpl(int c, int radix) {
    int v = c >= '0' && c <= '9' ? c - '0' : c >= 'a' && c <= 'z' ? c - 'a' + 10 : c >= 'A' && c <= 'Z' ? c - 'A' + 10 : c >= 0xff10 && c <= 0xff19 ? c - 0xff10 : c >= 0x660 && c <= 0x669 ? c - 0x660 : 99;
    return v < radix ? v : -1;
  }
  static String getNameImpl(int c) { return null; }
  static int getNumericValueImpl(int c) { return digitImpl(c, 36); }
  static int getTypeImpl(int c) { return Letters.type(c); }
  static byte getDirectionalityImpl(int c) {
    if (c >= 0x590 && c < 0x600 || c >= 0xfb1d && c < 0xfb50) return Character.DIRECTIONALITY_RIGHT_TO_LEFT;
    if (c >= 0x600 && c < 0x7c0 || c >= 0xfb50 && c < 0xfe00 || c >= 0xfe70 && c < 0xff00) return Character.DIRECTIONALITY_RIGHT_TO_LEFT_ARABIC;
    if (c >= '0' && c <= '9') return Character.DIRECTIONALITY_EUROPEAN_NUMBER;
    int t = Letters.type(c);
    return t < 6 ? Character.DIRECTIONALITY_LEFT_TO_RIGHT : t == 12 ? Character.DIRECTIONALITY_WHITESPACE : Character.DIRECTIONALITY_OTHER_NEUTRALS;
  }
  static boolean isMirroredImpl(int c) { return "()<>[]{}\u00ab\u00bb".indexOf(c) >= 0; }
  static boolean isAlphabetic(int c) { return isLetterImpl(c); }
  static boolean isDefinedImpl(int c) { return Letters.type(c) != 0; }
  static boolean isDigitImpl(int c) { return Letters.type(c) == Character.DECIMAL_DIGIT_NUMBER; }
  static boolean isIdeographic(int c) { return c >= 0x3400 && c < 0xa000 || c >= 0xf900 && c < 0xfb00 || c >= 0x20000 && c < 0x30000; }
  static boolean isIdentifierIgnorableImpl(int c) { return c < 9 || c > 13 && c < 28 || c >= 127 && c < 160 || Letters.type(c) == Character.FORMAT; }
  static boolean isLetterImpl(int c) { int t = Letters.type(c); return t > 0 && t < 6; }
  static boolean isLetterOrDigitImpl(int c) { return isLetterImpl(c) || isDigitImpl(c); }
  static boolean isLowerCaseImpl(int c) { return Letters.type(c) == Character.LOWERCASE_LETTER; }
  static boolean isSpaceCharImpl(int c) { int t = Letters.type(c); return t >= 12 && t <= 14; }
  static boolean isTitleCaseImpl(int c) { return false; }
  static boolean isUnicodeIdentifierPartImpl(int c) { return isLetterOrDigitImpl(c) || c == '_' || isIdentifierIgnorableImpl(c); }
  static boolean isUnicodeIdentifierStartImpl(int c) { return isLetterImpl(c); }
  static boolean isUpperCaseImpl(int c) { return Letters.type(c) == Character.UPPERCASE_LETTER; }
  static boolean isWhitespaceImpl(int c) { return c >= 28 && c <= 32 || c >= 9 && c <= 13 || c > 160 && isSpaceCharImpl(c) && c != 0x2007 && c != 0x202f; }
  static int toLowerCaseImpl(int c) { return Letters.lower(c); }
  static int toTitleCaseImpl(int c) { return Letters.upper(c); }
  static int toUpperCaseImpl(int c) { return Letters.upper(c); }
}
