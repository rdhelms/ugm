// A driver for MAME's 051649 (src/devices/sound/k051649.cpp, BSD-3-Clause), which test/k051649.test.ts compiles at test
// time with MAME's own sources at the check's revision, fetched then and never stored in this repository, and with
// test/ay38910-oracle/emu.h in place of MAME's framework, to compare machines/k051649 with it. This file is UGM's own work
// (MIT OR Apache-2.0).
//
// It reads commands from standard input, one per line: "w A D" makes one sample, then writes byte D to address A; "r A" reads
// address A, writes the byte to standard output, then makes one sample (A and D hexadecimal; the addresses as MAME's scc_map
// gives them); "s N" makes N samples. Each sample writes the output to standard output as a 16-bit little-endian integer on
// MAME's scale (1 / 1024 of the full output).

#include "emu.h"
#include <algorithm>
#define protected public // the driver calls device_start, device_reset and sound_stream_update itself
#define private public
#include "k051649.h"
#undef private
#undef protected

int main() {
  machine_config config;
  k051649_device chip(config, "scc", nullptr, 3579545);
  chip.device_start();
  chip.device_reset();
  sound_stream stream;
  address_space nothing;
  std::vector<read_stream_view> inputs;
  std::vector<write_stream_view> outputs(1);
  auto sample = [&] {
    outputs[0].samples_out.assign(1, 0);
    chip.sound_stream_update(stream, inputs, outputs);
    const long v = std::lround(outputs[0].samples_out[0] * 1024);
    std::fputc(v & 0xFF, stdout);
    std::fputc((v >> 8) & 0xFF, stdout);
  };
  char line[64];
  while (std::fgets(line, sizeof line, stdin)) {
    unsigned a, d;
    if (std::sscanf(line, "w %x %x", &a, &d) == 2) {
      sample();
      const unsigned low = a & 0x0F;
      if (a < 0x80) chip.k051649_waveform_w(a, u8(d));
      else if (a >= 0xE0) chip.k051649_test_w(u8(d));
      else if (a < 0xA0 && low < 10) chip.k051649_frequency_w(low, u8(d));
      else if (a < 0xA0 && low < 15) chip.k051649_volume_w(low - 10, u8(d));
      else if (a < 0xA0) chip.k051649_keyonoff_w(u8(d));
    } else if (std::sscanf(line, "r %x", &a) == 1) {
      std::fputc(a < 0x80 ? chip.k051649_waveform_r(a) : a >= 0xE0 ? chip.k051649_test_r(nothing) : 0xFF, stdout);
      sample();
    } else if (std::sscanf(line, "s %u", &d) == 1) {
      for (unsigned i = 0; i < d; i++) sample();
    }
  }
  return 0;
}
