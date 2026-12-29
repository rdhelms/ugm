// A driver for MAME's sh4fpu.cpp (src/devices/cpu/sh/sh4fpu.cpp, MIT), which test/sh4-fpu.test.ts compiles at test time
// with MAME's own source at the check's revision, fetched then and never stored in this repository, to compare
// machines/sh4 with it. What that source uses of MAME's framework is in test/sh4-fpu-oracle/emu.h. This file is UGM's
// own work (MIT OR Apache-2.0).
//
// It reads a line for each operation from standard input: the unit (0 FIPR, 1 FSRRA, 2 FSCA), the rounding mode, FPSCR.DN
// and eight operands in hexadecimal digits; and writes the result in hexadecimal digits.

#include "emu.h"
#include "sh4fpu.h"
#include <cstdio>

int main() {
  unsigned unit, rz, dn, a[8];
  while (std::scanf("%u %u %u %x %x %x %x %x %x %x %x", &unit, &rz, &dn, a, a + 1, a + 2, a + 3, a + 4, a + 5, a + 6, a + 7) == 11) {
    u32 cause;
    std::printf("%x\n", unit == 0 ? sh4fpu::fipr(a, a + 4, rz, dn, cause) : unit == 1 ? sh4fpu::fsrra(a[0], rz, dn, cause)
      : sh4fpu::fsca_round(sh4fpu::fsca(a[0]), rz));
  }
}
