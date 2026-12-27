// What the instructions for numbers do, with numbers at their limits and with pseudo-random ones.
public class Numbers {
  static final int[] INTS = { 0, 1, -1, 2, -2, 3, 7, -7, 10, 31, 32, 33, 127, 128, -128, -129, 255, 256, 32767, 32768, -32768, -32769, 65535, 65536, 0x7fffffff, 0x80000000, 0x55555555, 0xaaaaaaaa, 1000000007 };
  static final long[] LONGS = { 0, 1, -1, 2, -3, 10, 63, 64, 65, 0x7fffffffL, 0x80000000L, -0x80000000L, 0xffffffffL, 0x100000000L, 1000000000000L, -999999999999L, Long.MAX_VALUE, Long.MIN_VALUE, 0x5555555555555555L };
  static final double[] DOUBLES = { 0.0, -0.0, 1.0, -1.0, 0.5, 1.5, 2.5, -2.5, 0.1, 1.0 / 3, 3.141592653589793, 1e10, 1e-10, 1e300, -1e300, 1e-300, 4.9e-324, Double.MIN_VALUE, Double.MAX_VALUE, Double.POSITIVE_INFINITY, Double.NEGATIVE_INFINITY, Double.NaN, 2147483647.0, 2147483648.0, -2147483649.0, 9.223372036854775807e18, 123456789.125 };
  static final float[] FLOATS = { 0f, -0f, 1f, -1f, 0.5f, 1.5f, 0.1f, 1f / 3, 3.1415927f, 1e10f, 1e-10f, 1e38f, 1.4e-45f, Float.MAX_VALUE, Float.POSITIVE_INFINITY, Float.NEGATIVE_INFINITY, Float.NaN, 16777216f, 16777217f, 2147483648f, 123456.79f };
  static long seed = 12345;
  static int next() { seed = seed * 0x5DEECE66DL + 11 & (1L << 48) - 1; return (int) (seed >>> 16); }
  static long sum;
  static void add(long v) { sum = (sum << 7 | sum >>> 57) ^ v * 0x9E3779B97F4A7C15L; }

  static void ints(int a, int b) {
    add(a + b); add(a - b); add(a * b); add(a & b); add(a | b); add(a ^ b); add(a << b); add(a >> b); add(a >>> b); add(-a); add(~a);
    add(a < b ? 1 : 2); add(a <= b ? 1 : 2); add(a == b ? 1 : 2); add(a != b ? 1 : 2); add(a > b ? 1 : 2); add(a >= b ? 1 : 2);
    if (b != 0) { add(a / b); add(a % b); }
    add((byte) a); add((short) a); add((char) a); add((long) a); add(Float.floatToIntBits(a)); add(Double.doubleToLongBits(a));
  }
  static void longs(long a, long b) {
    add(a + b); add(a - b); add(a * b); add(a & b); add(a | b); add(a ^ b); add(a << b); add(a >> b); add(a >>> b); add(a << (int) b); add(-a); add(~a);
    add(a < b ? 1 : 2); add(a <= b ? 1 : 2); add(a == b ? 1 : 2);
    if (b != 0) { add(a / b); add(a % b); }
    add((int) a); add(Float.floatToIntBits(a)); add(Double.doubleToLongBits(a));
  }
  static void doubles(double a, double b) {
    double[] all = { a + b, a - b, a * b, a / b, a % b, -a, (float) a };
    for (int i = 0; i < all.length; i++) add(Double.doubleToLongBits(all[i]));
    add(a < b ? 1 : 2); add(a <= b ? 1 : 2); add(a > b ? 1 : 2); add(a >= b ? 1 : 2); add(a == b ? 1 : 2); add(a != b ? 1 : 2); add(!(a < b) ? 1 : 2);
    add((int) a); add((long) a); add((char) a);
  }
  static void floats(float a, float b) {
    float[] all = { a + b, a - b, a * b, a / b, a % b, -a };
    for (int i = 0; i < all.length; i++) add(Float.floatToIntBits(all[i]));
    add(a < b ? 1 : 2); add(a <= b ? 1 : 2); add(a > b ? 1 : 2); add(a >= b ? 1 : 2); add(a == b ? 1 : 2);
    add((int) a); add((long) a); add(Double.doubleToLongBits(a));
  }

  public static void main(String[] args) {
    for (int i = 0; i < INTS.length; i++) {
      for (int j = 0; j < INTS.length; j++) ints(INTS[i], INTS[j]);
      System.out.println("int " + INTS[i] + " " + Integer.toHexString(INTS[i]) + " " + Integer.toBinaryString(INTS[i]) + " " + Integer.toOctalString(INTS[i]) + " " + (float) INTS[i] + " " + sum);
    }
    for (int i = 0; i < LONGS.length; i++) {
      for (int j = 0; j < LONGS.length; j++) longs(LONGS[i], LONGS[j]);
      System.out.println("long " + LONGS[i] + " " + Long.toString(LONGS[i], 36) + " " + (double) LONGS[i] + " " + (float) LONGS[i] + " " + sum);
    }
    for (int i = 0; i < DOUBLES.length; i++) {
      for (int j = 0; j < DOUBLES.length; j++) doubles(DOUBLES[i], DOUBLES[j]);
      System.out.println("double " + DOUBLES[i] + " " + (float) DOUBLES[i] + " " + (int) DOUBLES[i] + " " + (long) DOUBLES[i] + " " + sum);
    }
    for (int i = 0; i < FLOATS.length; i++) {
      for (int j = 0; j < FLOATS.length; j++) floats(FLOATS[i], FLOATS[j]);
      System.out.println("float " + FLOATS[i] + " " + (double) FLOATS[i] + " " + (int) FLOATS[i] + " " + sum);
    }
    for (int round = 0; round < 40; round++) {
      for (int i = 0; i < 25; i++) {
        int a = next(), b = next();
        long c = (long) next() << 32 | next() & 0xffffffffL, d = (long) next() << 32 | next() & 0xffffffffL;
        ints(a, b);
        ints(a, b >> 20);
        longs(c, d);
        longs(c, d >> 40);
        doubles(Double.longBitsToDouble(c), Double.longBitsToDouble(d));
        doubles(a / 1000.0, b / 77.0);
        floats(Float.intBitsToFloat(a), Float.intBitsToFloat(b));
        floats(a / 1000f, b / 77f);
      }
      System.out.println("random " + round + " " + sum + " " + (next() / 65536.0) + " " + (next() / 1000f) + " " + Double.longBitsToDouble((long) next() << 32 | next() & 0xffffffffL));
    }
    long texts = 0;
    for (long i = 0; i < 2048; i++) {
      for (int j = -2; j <= 2; j++) texts = texts * 31 + ("" + Double.longBitsToDouble((i << 52) + j)).hashCode();
      if (i < 256) for (int j = -2; j <= 2; j++) texts = texts * 31 + ("" + Float.intBitsToFloat((int) (i << 23) + j)).hashCode();
      if (i % 64 == 63) System.out.println("powers of two " + i + " " + texts);
    }
    double[] angles = { 0, 0.5, 1, -1, 2, 3, 3.5, 10, 100, 1000, 0.001, Math.PI, Math.PI / 2 };
    for (int i = 0; i < angles.length; i++) {
      double x = angles[i];
      // Java leaves the last digits of a sine to the machine, so these are written with fewer.
      System.out.println("angle " + x + " " + (float) Math.sin(x) + " " + (float) Math.cos(x) + " " + Math.sqrt(x) + " " + Math.floor(x) + " " + Math.ceil(x) + " " + Math.abs(x) + " " + Math.toRadians(x) + " " + (float) Math.toDegrees(x));
    }
    System.out.println(Math.max(1, 2) + " " + Math.min(-0.0, 0.0) + " " + Math.max(-0.0f, 0.0f) + " " + Math.min(Double.NaN, 1) + " " + Math.max(1L << 40, 3) + " " + Math.abs(Integer.MIN_VALUE));
    int i = 5;
    i += 3.7;
    byte b = 120;
    b += 10;
    char c = 'a';
    c++;
    short s = (short) 40000;
    s >>= 2;
    s >>>= 1;
    long l = 1;
    l <<= 40;
    l |= i++ + ++i;
    System.out.println(i + " " + b + " " + c + " " + s + " " + l + " " + (c + 1) + " " + (char) (c + 1) + " " + (5 & 3 | 8 ^ 2) + " " + (-17 >> 2) + " " + (-17 >>> 28) + " " + -17 / 5 + " " + -17 % 5);
    try { System.out.println(i / (i - i)); } catch (ArithmeticException e) { System.out.println(e.getMessage()); }
    try { System.out.println(l % (l - l)); } catch (ArithmeticException e) { System.out.println(e.getMessage()); }
  }
}
