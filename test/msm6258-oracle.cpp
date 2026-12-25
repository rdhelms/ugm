// A driver for MAME's MSM6258 (src/devices/sound/okim6258.cpp, BSD-3-Clause), which test/msm6258.test.ts compiles at test
// time with MAME's own sources at the check's revision, fetched then and never stored in this repository, and with
// test/ay38910-oracle/emu.h in place of MAME's framework, to compare machines/msm6258 with it. This file is UGM's own work
// (MIT OR Apache-2.0).
//
// It reads commands from standard input, one per line: "c D" writes byte D (hexadecimal) to the command, "d D" writes it
// to the data and makes two samples, each of which it writes to standard output as a 16-bit little-endian integer: the 10
// upper bits of the chip's 12.

#include "emu.h"
#define protected public // the driver calls device_start, device_reset and sound_stream_update itself
#define private public
#include "okim6258.h"
#undef private
#undef protected
#include <cmath>

int main() {
  machine_config config;
  okim6258_device chip(config, "adpcm", nullptr, 8000000);
  chip.set_start_div(okim6258_device::FOSC_DIV_BY_512);
  chip.set_type(okim6258_device::TYPE_4BITS);
  chip.set_outbits(okim6258_device::OUTPUT_12BITS);
  chip.device_start();
  chip.device_reset();
  sound_stream stream;
  std::vector<read_stream_view> inputs;
  std::vector<write_stream_view> outputs(1);
  char line[64];
  while (std::fgets(line, sizeof line, stdin)) {
    unsigned d;
    if (std::sscanf(line, "c %x", &d) == 1) {
      chip.ctrl_w(u8(d));
    } else if (std::sscanf(line, "d %x", &d) == 1) {
      chip.data_w(u8(d));
      for (int i = 0; i < 2; i++) {
        outputs[0].samples_out.assign(1, 0);
        chip.sound_stream_update(stream, inputs, outputs);
        const long v = std::lround(outputs[0].samples_out[0] * 32768) >> 6;
        std::fputc(v & 0xFF, stdout);
        std::fputc((v >> 8) & 0xFF, stdout);
      }
    }
  }
  return 0;
}
