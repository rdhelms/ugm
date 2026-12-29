package java.nio;
final class ByteOrder$Native { static boolean isLittleEndian() { return true; } }
public final class Place { // where the next thing of a buffer lies in memory
  public static long of(Buffer b) { Object a = NIOAccess.getBaseArray(b); return a == null ? NIOAccess.getBasePointer(b) : ugm.Machine.address(a) + NIOAccess.getBaseArrayOffset(b); }
}
