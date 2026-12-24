// A driver for MAME's AY-3-8910 (src/devices/sound/ay8910.cpp, BSD-3-Clause), which test/ay38910.test.ts compiles at
// test time with MAME's own sources at the check's revision, fetched then and never stored in this repository, and
// with test/ay38910-oracle/emu.h in place of MAME's framework, to compare machines/ay38910 with it. This file is UGM's
// own work (MIT OR Apache-2.0).
//
// The chip is MAME's ay8910_device (built with UGM_YM2149 defined, its ym2149_device, pin 26
// high; with UGM_AY8914 defined, its ay8914_device, whose own read and write take the register's number), with three outputs and
// AY8910_DISCRETE_OUTPUT, so that each output sample is the
// fraction of the supply that ay8910.cpp's resistor model gives the output into its load. It reads commands from
// standard input, one per line: "a D" writes byte D (hexadecimal) to the address latch, "w D" writes it to the
// register addressed, "r" reads the register addressed, "s N" runs N steps (8 clock cycles each, one sample of the
// stream). A read writes the byte read to standard output. Each step writes, for channels A, B and C in turn, the
// output's volume on the scale of machines/ay38910: round(10922 * (v - v0) / (v15 - v0)), where v is the sample and
// v0 and v15 are the samples of fixed levels 0 and 15, as a 16-bit little-endian integer.
//
// With the argument `joined`, the chip is one whose three outputs are connected to one load (AY8910_SINGLE_OUTPUT), and
// each step writes one volume, round(32766 * (v - v0) / (v15 - v0)), where v0 and v15 are the samples with all three
// channels at fixed level 0 and at fixed level 15.

#include "emu.h"
#define protected public // the driver calls device_start, device_reset and sound_stream_update itself
#define private public   // and reads the output tables
#include "ay8910.h"
#undef private
#undef protected
#include <cmath>
#include <cstring>

int main(int argc, char **argv) {
  const bool joined = argc > 1 && std::strcmp(argv[1], "joined") == 0;
  machine_config config;
#if defined(UGM_YM2149)
  ym2149_device chip(config, "psg", nullptr, 1789773);
#elif defined(UGM_AY8914)
  ay8914_device chip(config, "psg", nullptr, 1789773);
#else
  ay8910_device chip(config, "psg", nullptr, 1789773);
#endif
  chip.set_flags(joined ? AY8910_DISCRETE_OUTPUT | AY8910_SINGLE_OUTPUT : AY8910_DISCRETE_OUTPUT);
  chip.device_start();
  chip.device_reset();
  sound_stream stream;
  std::vector<read_stream_view> inputs;
  std::vector<write_stream_view> outputs(joined ? 1 : 3);
  char line[64];
#ifdef UGM_AY8914
  unsigned at = 16; // the register addressed; 16 or more: none
#endif
  while (std::fgets(line, sizeof line, stdin)) {
    unsigned d, n;
    if (std::sscanf(line, "a %x", &d) == 1) {
      chip.address_w(u8(d));
#ifdef UGM_AY8914
      at = d;
#endif
#ifdef UGM_AY8914
    } else if (at < 16 && std::sscanf(line, "w %x", &d) == 1) {
      chip.write(at, u8(d));
    } else if (at < 16 && line[0] == 'r') {
      std::fputc(chip.read(at), stdout);
#endif
    } else if (std::sscanf(line, "w %x", &d) == 1) {
      chip.data_w(u8(d));
    } else if (line[0] == 'r') {
      std::fputc(chip.data_r(), stdout);
    } else if (std::sscanf(line, "s %u", &n) == 1) {
      for (unsigned i = 0; i < n; i++) {
        for (auto &o : outputs) o.samples_out.assign(1, 0);
        chip.sound_stream_update(stream, inputs, outputs);
        for (int ch = 0; ch < int(outputs.size()); ch++) {
          const double v0 = joined ? chip.m_vol3d_table[0] : chip.m_vol_table[ch][0];
          const double v15 = joined ? chip.m_vol3d_table[15 << 10 | 15 << 5 | 15] : chip.m_vol_table[ch][15];
          const long v = std::lround((joined ? 32766.0 : 10922.0) * (double(outputs[ch].samples_out[0]) - v0) / (v15 - v0));
          std::fputc(v & 0xFF, stdout);
          std::fputc((v >> 8) & 0xFF, stdout);
        }
      }
    }
  }
  return 0;
}
