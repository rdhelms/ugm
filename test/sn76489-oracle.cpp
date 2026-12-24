// A driver for MAME's SN76496 family (src/devices/sound/sn76496.cpp, BSD-3-Clause), which test/sn76489.test.ts
// compiles at test time with MAME's own sources at the check's revision, fetched then and never stored in this
// repository, and with test/sn76489-oracle/emu.h in place of MAME's framework, to compare machines/sn76489 with it.
// This file is UGM's own work (MIT OR Apache-2.0).
//
// Its argument names the variant: "sn76489", "sn76489a" or "segapsg". It reads commands from standard input, one per line:
// "w D" writes byte D (hexadecimal), "s N" runs N steps (16 clock cycles each). For each step it writes the output
// after the step (16-bit little-endian two's complement) to standard output.

#include "emu.h"
#define protected public // the driver calls device_start and sound_stream_update itself
#include "sn76496.h"
#undef protected
#include <cstring>
#include <memory>

int main(int argc, char **argv) {
  machine_config config;
  std::unique_ptr<sn76496_base_device> chip;
  if (argc > 1 && std::strcmp(argv[1], "segapsg") == 0) chip.reset(new segapsg_device(config, "psg", nullptr, 3579545));
  else if (argc > 1 && std::strcmp(argv[1], "sn76489") == 0) chip.reset(new sn76489_device(config, "psg", nullptr, 4000000));
  else chip.reset(new sn76489a_device(config, "psg", nullptr, 3579545));
  chip->device_start();
  sound_stream stream;
  std::vector<read_stream_view> inputs;
  std::vector<write_stream_view> outputs(1);
  char line[64];
  while (std::fgets(line, sizeof line, stdin)) {
    unsigned d, n;
    if (std::sscanf(line, "w %x", &d) == 1) {
      chip->write(u8(d));
    } else if (std::sscanf(line, "s %u", &n) == 1) {
      for (unsigned i = 0; i < n; i++) {
        // a step is 8 of the stream's samples (the stream runs at half the clock; the chip steps every 8th sample)
        outputs[0].samples_out.assign(8, 0);
        chip->sound_stream_update(stream, inputs, outputs);
        int16_t v = int16_t(outputs[0].samples_out[7]);
        std::fputc(v & 0xFF, stdout);
        std::fputc((v >> 8) & 0xFF, stdout);
      }
    }
  }
  return 0;
}
