// A driver for MAME's HuC6280 sound generator (src/devices/sound/c6280.cpp, BSD-3-Clause), which
// test/huc6280-psg.test.ts compiles at test time with MAME's own sources at the check's revision, fetched then and never
// stored in this repository, and with test/ay38910-oracle/emu.h in place of MAME's framework, to compare
// machines/huc6280/psg.ugm with it. This file is UGM's own work (MIT OR Apache-2.0).
//
// It reads commands from standard input, one per line: "w R D" writes byte D to register R (both hexadecimal), then makes
// one sample; "s N" makes N samples. Each sample writes the left and the right output to standard output, each as a
// 16-bit little-endian integer on MAME's scale (1 / 32768 of the full output).

#include "emu.h"
#define protected public // the driver calls device_start, device_reset and sound_stream_update itself
#define private public
#include "c6280.h"
#undef private
#undef protected
#include <cmath>

int main() {
  machine_config config;
  c6280_device chip(config, "psg", nullptr, 3579545);
  chip.device_start();
  chip.device_reset();
  sound_stream stream;
  std::vector<read_stream_view> inputs;
  std::vector<write_stream_view> outputs(2);
  auto sample = [&] {
    for (auto &o : outputs) o.samples_out.assign(1, 0);
    chip.sound_stream_update(stream, inputs, outputs);
    for (auto &o : outputs) {
      const long v = std::lround(o.samples_out[0] * 32768);
      std::fputc(v & 0xFF, stdout);
      std::fputc((v >> 8) & 0xFF, stdout);
    }
  };
  char line[64];
  while (std::fgets(line, sizeof line, stdin)) {
    unsigned r, d;
    if (std::sscanf(line, "w %x %x", &r, &d) == 2) {
      chip.c6280_w(r, u8(d));
      sample();
    } else if (std::sscanf(line, "s %u", &d) == 1) {
      for (unsigned i = 0; i < d; i++) sample();
    }
  }
  return 0;
}
