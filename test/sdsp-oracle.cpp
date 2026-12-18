// A driver for the accurate S-DSP of blargg's snes_spc 0.9.0 (SPC_DSP.cpp, Shay Green, LGPL-2.1), which
// test/sdsp.test.ts compiles at test time with snes_spc's own sources at the check's revision, fetched then and never
// stored in this repository, to compare machines/sdsp with it. This file is UGM's own work (MIT OR Apache-2.0).
//
// The S-DSP starts with its registers as machines/sdsp gives them at power-on (all 0 but FLG, 0xE0) and its RAM all 0.
// It reads commands from standard input, one per line: "m A B" writes the bytes B (hexadecimal digits, two a byte) to
// RAM from address A (hexadecimal) on, as the processor would, between clocks; "w R D" writes byte D to register R
// (both hexadecimal) and then runs one clock; "c N" runs N clocks. After each clock that makes a sample it writes the
// sample's left and right values (each 16-bit little-endian two's complement) and then the 128 registers. At the end of
// the input it writes the 64 KiB of RAM.

#include "SPC_DSP.h"
#include <cstdio>
#include <cstring>

static unsigned char ram[0x10000];
static SPC_DSP dsp;
static SPC_DSP::sample_t out[16];

static void clock() {
  dsp.set_output(out, 16);
  dsp.run(1);
  if (dsp.sample_count() == 0) return;
  unsigned char b[4 + SPC_DSP::register_count];
  b[0] = (unsigned char)out[0];
  b[1] = (unsigned char)(out[0] >> 8);
  b[2] = (unsigned char)out[1];
  b[3] = (unsigned char)(out[1] >> 8);
  for (int r = 0; r < SPC_DSP::register_count; r++) b[4 + r] = (unsigned char)dsp.read(r);
  fwrite(b, 1, sizeof b, stdout);
}

int main() {
  dsp.init(ram);
  unsigned char regs[SPC_DSP::register_count];
  memset(regs, 0, sizeof regs);
  regs[SPC_DSP::r_flg] = 0xE0;
  dsp.load(regs);
  static char line[1 << 16];
  while (fgets(line, sizeof line, stdin)) {
    unsigned a, d, n;
    char bytes[sizeof line];
    if (sscanf(line, "m %x %s", &a, bytes) == 2) {
      for (size_t i = 0; bytes[2 * i] && bytes[2 * i + 1]; i++) {
        unsigned v;
        sscanf(bytes + 2 * i, "%2x", &v);
        ram[(a + i) & 0xFFFF] = (unsigned char)v;
      }
    } else if (sscanf(line, "w %x %x", &a, &d) == 2) {
      dsp.write(a, d);
      clock();
    } else if (sscanf(line, "c %u", &n) == 1) {
      for (unsigned i = 0; i < n; i++) clock();
    }
  }
  fwrite(ram, 1, sizeof ram, stdout);
  return 0;
}
