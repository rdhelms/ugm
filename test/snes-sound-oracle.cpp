// A driver for the whole sound unit of blargg's snes_spc 0.9.0 (SNES_SPC.cpp with its SPC700 and S-DSP, Shay Green,
// LGPL-2.1), which test/snes-sound.test.ts compiles at test time with snes_spc's own sources at the check's revision,
// fetched then and never stored in this repository, to compare the sound unit of machines/snes with it. This file is
// UGM's own work (MIT OR Apache-2.0).
//
// Its argument is the boot ROM, 64 bytes in hexadecimal digits. The unit starts as machines/snes gives it at
// power-on: RAM all 0, the S-DSP's registers all 0 but FLG (0xE0), the S-SMP's registers all 0 but CONTROL (0xB0) and
// TEST (0x0A). It reads
// commands from standard input, one per line, all numbers hexadecimal: "w P D" writes byte D to port P for the
// SPC700 at the present clock and then moves one clock on; "u P D" moves on one clock at a time until the byte that
// the SPC700 has written to port P is D; "t T" moves on to clock T (counted from power-on). At the end of the input it
// writes every sample made (left and right, each 16-bit little-endian two's complement), the 64 KiB of RAM, and the
// four bytes that the SPC700 has written to the ports.

#define private public // the driver sets the power-on state and reads the RAM
#include "SNES_SPC.h"
#undef private
#include <cstdio>
#include <cstring>
#include <vector>

static SNES_SPC spc;
static std::vector<short> out(1 << 24);
static long base = 0; // the clock at the start of snes_spc's present frame
static int now = 0;   // clocks since then

static void move(int to) {
  now = to;
  if (now >= 4096) {
    spc.end_frame(now);
    base += now;
    now = 0;
  }
}

int main(int argc, char **argv) {
  unsigned char rom[SNES_SPC::rom_size];
  for (int i = 0; i < SNES_SPC::rom_size; i++) {
    unsigned v = 0;
    if (argc > 1) sscanf(argv[1] + 2 * i, "%2x", &v);
    rom[i] = (unsigned char)v;
  }
  spc.init();
  spc.init_rom(rom);
  spc.reset();
  memset(spc.m.ram.ram, 0, 0x10000);
  memset(spc.m.smp_regs, 0, sizeof spc.m.smp_regs);
  spc.m.rom_enabled = 0; // so that reset_common shows the boot ROM again in the cleared RAM
  spc.reset_common(0);
  unsigned char regs[SPC_DSP::register_count];
  memset(regs, 0, sizeof regs);
  regs[SPC_DSP::r_flg] = 0xE0;
  spc.dsp.load(regs);
  spc.m.extra_pos = spc.m.extra_buf; // no samples of silence before the first that the S-DSP makes
  spc.set_output(out.data(), (int)out.size());
  char line[256];
  while (fgets(line, sizeof line, stdin)) {
    unsigned p, d;
    long t;
    if (sscanf(line, "w %x %x", &p, &d) == 2) {
      spc.write_port(now, p, d);
      move(now + 1);
    } else if (sscanf(line, "u %x %x", &p, &d) == 2) {
      while ((unsigned)spc.read_port(now, p) != d) move(now + 1);
    } else if (sscanf(line, "t %lx", &t) == 1) {
      while (base + now < t) move((int)(t - base < 4096 ? t - base : 4096));
    }
  }
  spc.end_frame(now);
  fwrite(out.data(), sizeof(short), spc.sample_count(), stdout);
  fwrite(spc.m.ram.ram, 1, 0x10000, stdout);
  unsigned char ports[4];
  for (int i = 0; i < 4; i++) ports[i] = (unsigned char)spc.read_port(0, i);
  fwrite(ports, 1, 4, stdout);
  return 0;
}
