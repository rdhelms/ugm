// Files and what else of Linux the class library asks for. There is no network.
package libcore.io;

import java.io.*;
import java.net.*;
import java.nio.*;
import libcore.util.*;
import ugm.Files;
import ugm.Machine;
import ugm.Node;
import ugm.Open;

final class OsConstants$Native {
  static void initConstants() { // as Linux has them for the ARM processors of phones
    OsConstants.AF_INET = 2; OsConstants.AF_INET6 = 10; OsConstants.AF_UNIX = 1; OsConstants.AI_ADDRCONFIG = 32; OsConstants.AI_ALL = 16;
    OsConstants.AI_CANONNAME = 2; OsConstants.AI_NUMERICHOST = 4; OsConstants.AI_NUMERICSERV = 1024; OsConstants.AI_PASSIVE = 1; OsConstants.AI_V4MAPPED = 8;
    OsConstants.E2BIG = 7; OsConstants.EACCES = 13; OsConstants.EADDRINUSE = 98; OsConstants.EADDRNOTAVAIL = 99; OsConstants.EAFNOSUPPORT = 97;
    OsConstants.EAGAIN = 11; OsConstants.EAI_AGAIN = -3; OsConstants.EAI_BADFLAGS = -1; OsConstants.EAI_FAIL = -4; OsConstants.EAI_FAMILY = -6;
    OsConstants.EAI_MEMORY = -10; OsConstants.EAI_NODATA = -5; OsConstants.EAI_NONAME = -2; OsConstants.EAI_OVERFLOW = -12; OsConstants.EAI_SERVICE = -8;
    OsConstants.EAI_SOCKTYPE = -7; OsConstants.EAI_SYSTEM = -11; OsConstants.EALREADY = 114; OsConstants.EBADF = 9; OsConstants.EBADMSG = 74;
    OsConstants.EBUSY = 16; OsConstants.ECANCELED = 125; OsConstants.ECHILD = 10; OsConstants.ECONNABORTED = 103; OsConstants.ECONNREFUSED = 111;
    OsConstants.ECONNRESET = 104; OsConstants.EDEADLK = 35; OsConstants.EDESTADDRREQ = 89; OsConstants.EDOM = 33; OsConstants.EDQUOT = 122;
    OsConstants.EEXIST = 17; OsConstants.EFAULT = 14; OsConstants.EFBIG = 27; OsConstants.EHOSTUNREACH = 113; OsConstants.EIDRM = 43; OsConstants.EILSEQ = 84;
    OsConstants.EINPROGRESS = 115; OsConstants.EINTR = 4; OsConstants.EINVAL = 22; OsConstants.EIO = 5; OsConstants.EISCONN = 106; OsConstants.EISDIR = 21;
    OsConstants.ELOOP = 40; OsConstants.EMFILE = 24; OsConstants.EMLINK = 31; OsConstants.EMSGSIZE = 90; OsConstants.EMULTIHOP = 72;
    OsConstants.ENAMETOOLONG = 36; OsConstants.ENETDOWN = 100; OsConstants.ENETRESET = 102; OsConstants.ENETUNREACH = 101; OsConstants.ENFILE = 23;
    OsConstants.ENOBUFS = 105; OsConstants.ENODATA = 61; OsConstants.ENODEV = 19; OsConstants.ENOENT = 2; OsConstants.ENOEXEC = 8; OsConstants.ENOLCK = 37;
    OsConstants.ENOLINK = 67; OsConstants.ENOMEM = 12; OsConstants.ENOMSG = 42; OsConstants.ENOPROTOOPT = 92; OsConstants.ENOSPC = 28; OsConstants.ENOSR = 63;
    OsConstants.ENOSTR = 60; OsConstants.ENOSYS = 38; OsConstants.ENOTCONN = 107; OsConstants.ENOTDIR = 20; OsConstants.ENOTEMPTY = 39;
    OsConstants.ENOTSOCK = 88; OsConstants.ENOTSUP = 95; OsConstants.ENOTTY = 25; OsConstants.ENXIO = 6; OsConstants.EOPNOTSUPP = 95;
    OsConstants.EOVERFLOW = 75; OsConstants.EPERM = 1; OsConstants.EPIPE = 32; OsConstants.EPROTO = 71; OsConstants.EPROTONOSUPPORT = 93;
    OsConstants.EPROTOTYPE = 91; OsConstants.ERANGE = 34; OsConstants.EROFS = 30; OsConstants.ESPIPE = 29; OsConstants.ESRCH = 3; OsConstants.ESTALE = 116;
    OsConstants.ETIME = 62; OsConstants.ETIMEDOUT = 110; OsConstants.ETXTBSY = 26; OsConstants.EXDEV = 18; OsConstants.EXIT_FAILURE = 1;
    OsConstants.FD_CLOEXEC = 1; OsConstants.FIONREAD = 21531; OsConstants.F_GETFD = 1; OsConstants.F_GETFL = 3; OsConstants.F_GETLK = 5;
    OsConstants.F_GETLK64 = 5; OsConstants.F_GETOWN = 9; OsConstants.F_SETFD = 2; OsConstants.F_SETFL = 4; OsConstants.F_SETLK = 6; OsConstants.F_SETLK64 = 6;
    OsConstants.F_SETLKW = 7; OsConstants.F_SETLKW64 = 7; OsConstants.F_SETOWN = 8; OsConstants.F_UNLCK = 2; OsConstants.F_WRLCK = 1;
    OsConstants.IFF_ALLMULTI = 512; OsConstants.IFF_AUTOMEDIA = 16384; OsConstants.IFF_BROADCAST = 2; OsConstants.IFF_DEBUG = 4;
    OsConstants.IFF_DYNAMIC = 32768; OsConstants.IFF_LOOPBACK = 8; OsConstants.IFF_MASTER = 1024; OsConstants.IFF_MULTICAST = 4096;
    OsConstants.IFF_NOARP = 128; OsConstants.IFF_NOTRAILERS = 32; OsConstants.IFF_POINTOPOINT = 16; OsConstants.IFF_PORTSEL = 8192;
    OsConstants.IFF_PROMISC = 256; OsConstants.IFF_RUNNING = 64; OsConstants.IFF_SLAVE = 2048; OsConstants.IFF_UP = 1; OsConstants.IPPROTO_ICMP = 1;
    OsConstants.IPPROTO_ICMPV6 = 58; OsConstants.IPPROTO_IPV6 = 41; OsConstants.IPPROTO_RAW = 255; OsConstants.IPPROTO_TCP = 6; OsConstants.IPPROTO_UDP = 17;
    OsConstants.IPV6_CHECKSUM = 7; OsConstants.IPV6_MULTICAST_HOPS = 18; OsConstants.IPV6_MULTICAST_IF = 17; OsConstants.IPV6_MULTICAST_LOOP = 19;
    OsConstants.IPV6_RECVDSTOPTS = 58; OsConstants.IPV6_RECVHOPLIMIT = 51; OsConstants.IPV6_RECVHOPOPTS = 53; OsConstants.IPV6_RECVPKTINFO = 49;
    OsConstants.IPV6_RECVRTHDR = 56; OsConstants.IPV6_RECVTCLASS = 66; OsConstants.IPV6_TCLASS = 67; OsConstants.IPV6_UNICAST_HOPS = 16;
    OsConstants.IPV6_V6ONLY = 26; OsConstants.IP_MULTICAST_IF = 32; OsConstants.IP_MULTICAST_LOOP = 34; OsConstants.IP_MULTICAST_TTL = 33;
    OsConstants.IP_TOS = 1; OsConstants.IP_TTL = 2; OsConstants.MAP_FIXED = 16; OsConstants.MAP_PRIVATE = 2; OsConstants.MAP_SHARED = 1;
    OsConstants.MCAST_JOIN_GROUP = 42; OsConstants.MCAST_LEAVE_GROUP = 45; OsConstants.MCL_CURRENT = 1; OsConstants.MCL_FUTURE = 2;
    OsConstants.MSG_CTRUNC = 8; OsConstants.MSG_DONTROUTE = 4; OsConstants.MSG_EOR = 128; OsConstants.MSG_OOB = 1; OsConstants.MSG_PEEK = 2;
    OsConstants.MSG_TRUNC = 32; OsConstants.MSG_WAITALL = 256; OsConstants.MS_ASYNC = 1; OsConstants.MS_INVALIDATE = 2; OsConstants.MS_SYNC = 4;
    OsConstants.NI_DGRAM = 16; OsConstants.NI_NAMEREQD = 8; OsConstants.NI_NOFQDN = 4; OsConstants.NI_NUMERICHOST = 1; OsConstants.NI_NUMERICSERV = 2;
    OsConstants.O_ACCMODE = 3; OsConstants.O_APPEND = 1024; OsConstants.O_CREAT = 64; OsConstants.O_EXCL = 128; OsConstants.O_NOCTTY = 256;
    OsConstants.O_NOFOLLOW = 32768; OsConstants.O_NONBLOCK = 2048; OsConstants.O_RDWR = 2; OsConstants.O_SYNC = 1052672; OsConstants.O_TRUNC = 512;
    OsConstants.O_WRONLY = 1; OsConstants.POLLERR = 8; OsConstants.POLLHUP = 16; OsConstants.POLLIN = 1; OsConstants.POLLNVAL = 32; OsConstants.POLLOUT = 4;
    OsConstants.POLLPRI = 2; OsConstants.POLLRDBAND = 128; OsConstants.POLLRDNORM = 64; OsConstants.POLLWRBAND = 512; OsConstants.POLLWRNORM = 256;
    OsConstants.PROT_EXEC = 4; OsConstants.PROT_READ = 1; OsConstants.PROT_WRITE = 2; OsConstants.R_OK = 4; OsConstants.SEEK_CUR = 1;
    OsConstants.SEEK_END = 2; OsConstants.SHUT_RDWR = 2; OsConstants.SHUT_WR = 1; OsConstants.SIGABRT = 6; OsConstants.SIGALRM = 14; OsConstants.SIGBUS = 7;
    OsConstants.SIGCHLD = 17; OsConstants.SIGCONT = 18; OsConstants.SIGFPE = 8; OsConstants.SIGHUP = 1; OsConstants.SIGILL = 4; OsConstants.SIGINT = 2;
    OsConstants.SIGIO = 29; OsConstants.SIGKILL = 9; OsConstants.SIGPIPE = 13; OsConstants.SIGPROF = 27; OsConstants.SIGPWR = 30; OsConstants.SIGQUIT = 3;
    OsConstants.SIGRTMAX = 64; OsConstants.SIGRTMIN = 34; OsConstants.SIGSEGV = 11; OsConstants.SIGSTKFLT = 16; OsConstants.SIGSTOP = 19;
    OsConstants.SIGSYS = 31; OsConstants.SIGTERM = 15; OsConstants.SIGTRAP = 5; OsConstants.SIGTSTP = 20; OsConstants.SIGTTIN = 21; OsConstants.SIGTTOU = 22;
    OsConstants.SIGURG = 23; OsConstants.SIGUSR1 = 10; OsConstants.SIGUSR2 = 12; OsConstants.SIGVTALRM = 26; OsConstants.SIGWINCH = 28;
    OsConstants.SIGXCPU = 24; OsConstants.SIGXFSZ = 25; OsConstants.SIOCGIFADDR = 35093; OsConstants.SIOCGIFBRDADDR = 35097;
    OsConstants.SIOCGIFDSTADDR = 35095; OsConstants.SIOCGIFNETMASK = 35099; OsConstants.SOCK_DGRAM = 2; OsConstants.SOCK_RAW = 3;
    OsConstants.SOCK_SEQPACKET = 5; OsConstants.SOCK_STREAM = 1; OsConstants.SOL_SOCKET = 1; OsConstants.SO_BINDTODEVICE = 25; OsConstants.SO_BROADCAST = 6;
    OsConstants.SO_DEBUG = 1; OsConstants.SO_DONTROUTE = 5; OsConstants.SO_ERROR = 4; OsConstants.SO_KEEPALIVE = 9; OsConstants.SO_LINGER = 13;
    OsConstants.SO_OOBINLINE = 10; OsConstants.SO_PASSCRED = 16; OsConstants.SO_PEERCRED = 17; OsConstants.SO_RCVBUF = 8; OsConstants.SO_RCVLOWAT = 18;
    OsConstants.SO_RCVTIMEO = 20; OsConstants.SO_REUSEADDR = 2; OsConstants.SO_SNDBUF = 7; OsConstants.SO_SNDLOWAT = 19; OsConstants.SO_SNDTIMEO = 21;
    OsConstants.SO_TYPE = 3; OsConstants.STDERR_FILENO = 2; OsConstants.STDOUT_FILENO = 1; OsConstants.S_IFBLK = 24576; OsConstants.S_IFCHR = 8192;
    OsConstants.S_IFDIR = 16384; OsConstants.S_IFIFO = 4096; OsConstants.S_IFLNK = 40960; OsConstants.S_IFMT = 61440; OsConstants.S_IFREG = 32768;
    OsConstants.S_IFSOCK = 49152; OsConstants.S_IRGRP = 32; OsConstants.S_IROTH = 4; OsConstants.S_IRUSR = 256; OsConstants.S_IRWXG = 56;
    OsConstants.S_IRWXO = 7; OsConstants.S_IRWXU = 448; OsConstants.S_ISGID = 1024; OsConstants.S_ISUID = 2048; OsConstants.S_ISVTX = 512;
    OsConstants.S_IWGRP = 16; OsConstants.S_IWOTH = 2; OsConstants.S_IWUSR = 128; OsConstants.S_IXGRP = 8; OsConstants.S_IXOTH = 1; OsConstants.S_IXUSR = 64;
    OsConstants.TCP_NODELAY = 1; OsConstants.WCONTINUED = 8; OsConstants.WEXITED = 4; OsConstants.WNOHANG = 1; OsConstants.WNOWAIT = 16777216;
    OsConstants.WSTOPPED = 2; OsConstants.WUNTRACED = 2; OsConstants.W_OK = 2; OsConstants.X_OK = 1; OsConstants._SC_2_CHAR_TERM = 95;
    OsConstants._SC_2_C_BIND = 47; OsConstants._SC_2_C_DEV = 48; OsConstants._SC_2_C_VERSION = 96; OsConstants._SC_2_FORT_DEV = 49;
    OsConstants._SC_2_FORT_RUN = 50; OsConstants._SC_2_LOCALEDEF = 52; OsConstants._SC_2_SW_DEV = 51; OsConstants._SC_2_UPE = 97;
    OsConstants._SC_2_VERSION = 46; OsConstants._SC_AIO_LISTIO_MAX = 23; OsConstants._SC_AIO_MAX = 24; OsConstants._SC_AIO_PRIO_DELTA_MAX = 25;
    OsConstants._SC_ASYNCHRONOUS_IO = 12; OsConstants._SC_ATEXIT_MAX = 87; OsConstants._SC_AVPHYS_PAGES = 86; OsConstants._SC_BC_BASE_MAX = 36;
    OsConstants._SC_BC_DIM_MAX = 37; OsConstants._SC_BC_SCALE_MAX = 38; OsConstants._SC_BC_STRING_MAX = 39; OsConstants._SC_CHILD_MAX = 1;
    OsConstants._SC_CLK_TCK = 2; OsConstants._SC_COLL_WEIGHTS_MAX = 40; OsConstants._SC_DELAYTIMER_MAX = 26; OsConstants._SC_EXPR_NEST_MAX = 42;
    OsConstants._SC_FSYNC = 15; OsConstants._SC_GETGR_R_SIZE_MAX = 69; OsConstants._SC_GETPW_R_SIZE_MAX = 70; OsConstants._SC_IOV_MAX = 60;
    OsConstants._SC_JOB_CONTROL = 7; OsConstants._SC_LINE_MAX = 43; OsConstants._SC_LOGIN_NAME_MAX = 71; OsConstants._SC_MAPPED_FILES = 16;
    OsConstants._SC_MEMLOCK = 17; OsConstants._SC_MEMLOCK_RANGE = 18; OsConstants._SC_MEMORY_PROTECTION = 19; OsConstants._SC_MESSAGE_PASSING = 20;
    OsConstants._SC_MQ_OPEN_MAX = 27; OsConstants._SC_MQ_PRIO_MAX = 28; OsConstants._SC_NGROUPS_MAX = 3; OsConstants._SC_NPROCESSORS_CONF = 83;
    OsConstants._SC_NPROCESSORS_ONLN = 84; OsConstants._SC_OPEN_MAX = 4; OsConstants._SC_PAGESIZE = 30; OsConstants._SC_PAGE_SIZE = 30;
    OsConstants._SC_PASS_MAX = 88; OsConstants._SC_PHYS_PAGES = 85; OsConstants._SC_PRIORITIZED_IO = 13; OsConstants._SC_PRIORITY_SCHEDULING = 10;
    OsConstants._SC_REALTIME_SIGNALS = 9; OsConstants._SC_RE_DUP_MAX = 44; OsConstants._SC_RTSIG_MAX = 31; OsConstants._SC_SAVED_IDS = 8;
    OsConstants._SC_SEMAPHORES = 21; OsConstants._SC_SEM_NSEMS_MAX = 32; OsConstants._SC_SEM_VALUE_MAX = 33; OsConstants._SC_SHARED_MEMORY_OBJECTS = 22;
    OsConstants._SC_SIGQUEUE_MAX = 34; OsConstants._SC_STREAM_MAX = 5; OsConstants._SC_SYNCHRONIZED_IO = 14; OsConstants._SC_THREADS = 67;
    OsConstants._SC_THREAD_ATTR_STACKADDR = 77; OsConstants._SC_THREAD_ATTR_STACKSIZE = 78; OsConstants._SC_THREAD_DESTRUCTOR_ITERATIONS = 73;
    OsConstants._SC_THREAD_KEYS_MAX = 74; OsConstants._SC_THREAD_PRIORITY_SCHEDULING = 79; OsConstants._SC_THREAD_PRIO_INHERIT = 80;
    OsConstants._SC_THREAD_PRIO_PROTECT = 81; OsConstants._SC_THREAD_SAFE_FUNCTIONS = 68; OsConstants._SC_THREAD_STACK_MIN = 75;
    OsConstants._SC_THREAD_THREADS_MAX = 76; OsConstants._SC_TIMERS = 11; OsConstants._SC_TIMER_MAX = 35; OsConstants._SC_TTY_NAME_MAX = 72;
    OsConstants._SC_TZNAME_MAX = 6; OsConstants._SC_VERSION = 29; OsConstants._SC_XBS5_ILP32_OFF32 = 125; OsConstants._SC_XBS5_ILP32_OFFBIG = 126;
    OsConstants._SC_XBS5_LP64_OFF64 = 127; OsConstants._SC_XBS5_LPBIG_OFFBIG = 128; OsConstants._SC_XOPEN_CRYPT = 92; OsConstants._SC_XOPEN_ENH_I18N = 93;
    OsConstants._SC_XOPEN_LEGACY = 129; OsConstants._SC_XOPEN_REALTIME = 130; OsConstants._SC_XOPEN_REALTIME_THREADS = 131; OsConstants._SC_XOPEN_SHM = 94;
    OsConstants._SC_XOPEN_UNIX = 91; OsConstants._SC_XOPEN_VERSION = 89; OsConstants._SC_XOPEN_XCU_VERSION = 90;
  }
}
final class AsynchronousCloseMonitor$Native { static void signalBlockedThreads(FileDescriptor f) {} }

final class Posix$Native {
  private static ErrnoException not(String what, int error) { return new ErrnoException(what, error); }
  private static void ok(String what, int error) throws ErrnoException { if (error != 0) throw not(what, error); }
  private static Open of(String what, FileDescriptor f) throws ErrnoException {
    Open o = Files.open(f.getInt$());
    if (o == null) throw not(what, 9);
    return o;
  }
  private static FileDescriptor given(int n) { FileDescriptor f = new FileDescriptor(); f.setInt$(n); return f; }
  static FileDescriptor open(Posix p, String path, int flags, int mode) throws ErrnoException {
    int n = Files.open(path, flags);
    if (n < 0) throw not("open", -n);
    return given(n);
  }
  static void close(Posix p, FileDescriptor f) throws ErrnoException { int n = f.getInt$(); f.setInt$(-1); if (Files.open(n) == null) throw not("close", 9); Files.close(n); }
  static FileDescriptor dup(Posix p, FileDescriptor f) throws ErrnoException { return given(Files.add(of("dup", f))); }
  static boolean access(Posix p, String path, int mode) throws ErrnoException { if (Files.at(path) == null) throw not("access", 2); return true; }
  static void chmod(Posix p, String path, int mode) throws ErrnoException { if (Files.at(path) == null) throw not("chmod", 2); }
  static void fchmod(Posix p, FileDescriptor f, int mode) {}
  static void chown(Posix p, String path, int u, int g) {}
  static void lchown(Posix p, String path, int u, int g) {}
  static void fchown(Posix p, FileDescriptor f, int u, int g) {}
  static void mkdir(Posix p, String path, int mode) throws ErrnoException { ok("mkdir", Files.directory(path)); }
  static void remove(Posix p, String path) throws ErrnoException { ok("remove", Files.remove(path)); }
  static void rename(Posix p, String a, String b) throws ErrnoException { ok("rename", Files.rename(a, b)); }
  static void symlink(Posix p, String a, String b) throws ErrnoException { throw not("symlink", 1); }
  private static StructStat of(Node n) {
    long t = n.changed / 1000L;
    return new StructStat(1L, n.number, n.inside != null ? 040771 : 0100660, 1L, 10000, 10000, 0L, n.inside != null ? 4096L : n.size, t, t, t, 4096L, (n.size + 511L) / 512L);
  }
  static StructStat stat(Posix p, String path) throws ErrnoException { Node n = Files.at(path); if (n == null) throw not("stat", 2); return of(n); }
  static StructStat lstat(Posix p, String path) throws ErrnoException { return stat(p, path); }
  static StructStat fstat(Posix p, FileDescriptor f) throws ErrnoException {
    Open o = of("fstat", f);
    return o.node == null ? new StructStat(1L, 1L, 020660, 1L, 0, 0, 0L, 0L, 0L, 0L, 0L, 4096L, 0L) : of(o.node);
  }
  static StructStatVfs statvfs(Posix p, String path) { return new StructStatVfs(4096L, 4096L, 65536L, 60000L, 60000L, 65536L, 60000L, 60000L, 1L, 0L, 255L); }
  static StructStatVfs fstatvfs(Posix p, FileDescriptor f) { return statvfs(p, null); }
  static void fsync(Posix p, FileDescriptor f) { Files.kept(); }
  static void fdatasync(Posix p, FileDescriptor f) { Files.kept(); }
  static void ftruncate(Posix p, FileDescriptor f, long n) throws ErrnoException { Files.size(of("ftruncate", f).node, n); }
  static long lseek(Posix p, FileDescriptor f, long at, int from) throws ErrnoException {
    Open o = of("lseek", f);
    if (o.kind != 0) throw not("lseek", 29);
    long to = at + (from == 0 ? 0L : from == 1 ? o.at : o.node.size);
    if (to < 0) throw not("lseek", 22);
    return o.at = to;
  }
  private static int moved(Open o, long at, Object b, int from, int n, boolean writes) {
    if (b instanceof byte[]) return writes ? Files.write(o, at, (byte[]) b, from, n) : Files.read(o, at, (byte[]) b, from, n);
    byte[] c = new byte[n];
    long to = ((Buffer) b).effectiveDirectAddress + from;
    if (writes) { Memory.peekByteArray(to, c, 0, n); return Files.write(o, at, c, 0, n); }
    n = Files.read(o, at, c, 0, n);
    Memory.pokeByteArray(to, c, 0, n);
    return n;
  }
  static int preadBytes(Posix p, FileDescriptor f, Object b, int from, int n, long at) throws ErrnoException { return moved(of("pread", f), at, b, from, n, false); }
  static int pwriteBytes(Posix p, FileDescriptor f, Object b, int from, int n, long at) throws ErrnoException { return moved(of("pwrite", f), at, b, from, n, true); }
  static int readBytes(Posix p, FileDescriptor f, Object b, int from, int n) throws ErrnoException {
    Open o = of("read", f);
    if (!o.reads) throw not("read", 9);
    if (o.node != null && o.node.inside != null) throw not("read", 21);
    n = moved(o, o.at, b, from, n, false);
    o.at += n;
    return n;
  }
  static int writeBytes(Posix p, FileDescriptor f, Object b, int from, int n) throws ErrnoException {
    Open o = of("write", f);
    if (!o.writes) throw not("write", 9);
    if (o.append) o.at = o.node.size;
    n = moved(o, o.at, b, from, n, true);
    o.at += n;
    return n;
  }
  static int readv(Posix p, FileDescriptor f, Object[] b, int[] from, int[] n) throws ErrnoException { int all = 0; for (int i = 0; i < b.length; i++) all += readBytes(p, f, b[i], from[i], n[i]); return all; }
  static int writev(Posix p, FileDescriptor f, Object[] b, int[] from, int[] n) throws ErrnoException { int all = 0; for (int i = 0; i < b.length; i++) all += writeBytes(p, f, b[i], from[i], n[i]); return all; }
  static long sendfile(Posix p, FileDescriptor out, FileDescriptor in, MutableLong at, long n) throws ErrnoException {
    Open o = of("sendfile", in);
    byte[] b = new byte[(int) Math.min(n, o.node.size - at.value)];
    Files.read(o, at.value, b, 0, b.length);
    at.value += b.length;
    return writeBytes(p, out, b, 0, b.length);
  }
  static int fcntlVoid(Posix p, FileDescriptor f, int what) { return 0; }
  static int fcntlLong(Posix p, FileDescriptor f, int what, long v) { return 0; }
  static int fcntlFlock(Posix p, FileDescriptor f, int what, StructFlock l) { return 0; }
  static int ioctlInt(Posix p, FileDescriptor f, int what, MutableInt v) throws ErrnoException { Open o = of("ioctl", f); v.value = o.node == null ? 0 : (int) (o.node.size - o.at); return 0; }
  static boolean isatty(Posix p, FileDescriptor f) { return false; }
  // A file in memory: its bytes as they are now. What is written there does not reach the file.
  static long mmap(Posix p, long at, long n, int may, int flags, FileDescriptor f, long from) throws ErrnoException {
    byte[] b = new byte[(int) n];
    ugm.Handles.of(b);
    Files.read(of("mmap", f), from, b, 0, b.length);
    return Machine.address(b);
  }
  static void munmap(Posix p, long at, long n) {}
  static void msync(Posix p, long at, long n, int flags) {}
  static void mlock(Posix p, long at, long n) {}
  static void munlock(Posix p, long at, long n) {}

  private static final String[] ENV = { "PATH=/sbin:/vendor/bin:/system/sbin:/system/bin:/system/xbin", "ANDROID_ROOT=/system", "ANDROID_DATA=/data", "EXTERNAL_STORAGE=/sdcard", "ANDROID_STORAGE=/storage" };
  static String[] environ(Posix p) { return (String[]) ENV.clone(); }
  static String getenv(Posix p, String name) { for (String s : ENV) if (s.startsWith(name + "=")) return s.substring(name.length() + 1); return null; }
  static void setenv(Posix p, String name, String v, boolean over) {}
  static void unsetenv(Posix p, String name) {}
  static int getpid(Posix p) { return 1000; }
  static int getppid(Posix p) { return 1; }
  static int gettid(Posix p) { return 1000; }
  static int getuid(Posix p) { return 10000; }
  static int geteuid(Posix p) { return 10000; }
  static int getgid(Posix p) { return 10000; }
  static int getegid(Posix p) { return 10000; }
  static int umaskImpl(Posix p, int v) { return 077; }
  static void kill(Posix p, int who, int how) { if (who == 1000) ugm.Phone.leave(0, null); }
  static long sysconf(Posix p, int what) { return what == OsConstants._SC_PAGESIZE || what == OsConstants._SC_PAGE_SIZE ? 4096L : what == OsConstants._SC_CLK_TCK ? 100L : 1L; }
  static StructUtsname uname(Posix p) { return new StructUtsname("Linux", "localhost", "3.4.0", "#1", "armv7l"); }
  static String strerror(Posix p, int e) {
    switch (e) {
      case 1: return "Operation not permitted";
      case 2: return "No such file or directory";
      case 9: return "Bad file number";
      case 13: return "Permission denied";
      case 17: return "File exists";
      case 20: return "Not a directory";
      case 21: return "Is a directory";
      case 22: return "Invalid argument";
      case 29: return "Illegal seek";
      case 39: return "Directory not empty";
      case 101: return "Network is unreachable";
      default: return "Error " + e;
    }
  }
  static String strsignal(Posix p, int s) { return "Signal " + s; }
  static String gai_strerror(Posix p, int e) { return "No address associated with hostname"; }

  static FileDescriptor socket(Posix p, int domain, int type, int protocol) throws ErrnoException { throw not("socket", 101); }
  static InetAddress[] getaddrinfo(Posix p, String name, StructAddrinfo a) throws GaiException { throw new GaiException("getaddrinfo", OsConstants.EAI_NODATA); }
  static InetAddress inet_pton(Posix p, int family, String s) {
    String[] parts = s.split("[.]");
    if (family != OsConstants.AF_INET || parts.length != 4) return null;
    byte[] b = new byte[4];
    try { for (int i = 0; i < 4; i++) b[i] = (byte) Integer.parseInt(parts[i]); return InetAddress.getByAddress(b); } catch (Exception e) { return null; }
  }
  static String getnameinfo(Posix p, InetAddress a, int flags) { byte[] b = a.getAddress(); return (b[0] & 255) + "." + (b[1] & 255) + "." + (b[2] & 255) + "." + (b[3] & 255); }
}

// Memory by its address, and arrays of bytes that hold numbers. `swap` is for the order that this machine does not have.
final class Memory$Native {
  private static byte[] turned(byte[] b, int from, int n, int size) {
    byte[] r = new byte[n];
    for (int i = 0; i < n; i++) r[i] = b[from + (i / size * size) + size - 1 - i % size];
    return r;
  }
  private static int size(Object a) { return a instanceof byte[] ? 1 : a instanceof char[] || a instanceof short[] ? 2 : a instanceof int[] || a instanceof float[] ? 4 : 8; }
  static void unsafeBulkGet(Object to, int at, int n, byte[] from, int start, int size, boolean swap) {
    if (swap) { from = turned(from, start, n, size); start = 0; }
    Machine.copy(Machine.address(from) + start, Machine.address(to) + at * size, n);
  }
  static void unsafeBulkPut(byte[] to, int at, int n, Object from, int start, int size, boolean swap) {
    Machine.copy(Machine.address(from) + start * size, Machine.address(to) + at, n);
    if (swap) System.arraycopy(turned(to, at, n, size), 0, to, at, n);
  }
  private static long place(Object o, int at) {
    if (!(o instanceof Buffer)) return Machine.address(o) + at;
    Buffer b = (Buffer) o;
    return b.isDirect() ? b.effectiveDirectAddress + at : Machine.address(b.array()) + b.arrayOffset() + at;
  }
  static void memmove(Object to, int at, Object from, int start, long n) { Machine.copy(place(from, start), place(to, at), (int) n); }
  static byte peekByte(long at) { return (byte) Machine.peek(at, 1); }
  static short peekShort(long at, boolean swap) { short v = (short) Machine.peek(at, 2); return swap ? Short.reverseBytes(v) : v; }
  static int peekInt(long at, boolean swap) { int v = (int) Machine.peek(at, 4); return swap ? Integer.reverseBytes(v) : v; }
  static long peekLong(long at, boolean swap) { long v = Machine.peek(at, 8); return swap ? Long.reverseBytes(v) : v; }
  static void pokeByte(long at, byte v) { Machine.poke(at, 1, v); }
  static void pokeShort(long at, short v, boolean swap) { Machine.poke(at, 2, swap ? Short.reverseBytes(v) : v); }
  static void pokeInt(long at, int v, boolean swap) { Machine.poke(at, 4, swap ? Integer.reverseBytes(v) : v); }
  static void pokeLong(long at, long v, boolean swap) { Machine.poke(at, 8, swap ? Long.reverseBytes(v) : v); }
  private static void out(long at, Object to, int from, int n, boolean swap) {
    int size = size(to);
    if (from < 0 || n < 0 || from + n > java.lang.reflect.Array.getLength(to)) throw new ArrayIndexOutOfBoundsException();
    if (!swap) { Machine.copy(at, Machine.address(to) + from * size, n * size); return; }
    byte[] b = new byte[n * size];
    Machine.copy(at, Machine.address(b), b.length);
    Machine.copy(Machine.address(turned(b, 0, b.length, size)), Machine.address(to) + from * size, b.length);
  }
  private static void in(long at, Object a, int from, int n, boolean swap) {
    int size = size(a);
    if (from < 0 || n < 0 || from + n > java.lang.reflect.Array.getLength(a)) throw new ArrayIndexOutOfBoundsException();
    Machine.copy(Machine.address(a) + from * size, at, n * size);
    if (!swap) return;
    byte[] b = new byte[n * size];
    Machine.copy(at, Machine.address(b), b.length);
    Machine.copy(Machine.address(turned(b, 0, b.length, size)), at, b.length);
  }
  static void peekByteArray(long at, byte[] a, int from, int n) { out(at, a, from, n, false); }
  static void pokeByteArray(long at, byte[] a, int from, int n) { in(at, a, from, n, false); }
  static void peekCharArray(long at, char[] a, int from, int n, boolean swap) { out(at, a, from, n, swap); }
  static void pokeCharArray(long at, char[] a, int from, int n, boolean swap) { in(at, a, from, n, swap); }
  static void peekShortArray(long at, short[] a, int from, int n, boolean swap) { out(at, a, from, n, swap); }
  static void pokeShortArray(long at, short[] a, int from, int n, boolean swap) { in(at, a, from, n, swap); }
  static void peekIntArray(long at, int[] a, int from, int n, boolean swap) { out(at, a, from, n, swap); }
  static void pokeIntArray(long at, int[] a, int from, int n, boolean swap) { in(at, a, from, n, swap); }
  static void peekLongArray(long at, long[] a, int from, int n, boolean swap) { out(at, a, from, n, swap); }
  static void pokeLongArray(long at, long[] a, int from, int n, boolean swap) { in(at, a, from, n, swap); }
  static void peekFloatArray(long at, float[] a, int from, int n, boolean swap) { out(at, a, from, n, swap); }
  static void pokeFloatArray(long at, float[] a, int from, int n, boolean swap) { in(at, a, from, n, swap); }
  static void peekDoubleArray(long at, double[] a, int from, int n, boolean swap) { out(at, a, from, n, swap); }
  static void pokeDoubleArray(long at, double[] a, int from, int n, boolean swap) { in(at, a, from, n, swap); }
}
