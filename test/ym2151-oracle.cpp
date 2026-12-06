// A driver for ymfm's YM2151 (https://github.com/aaronsgiles/ymfm, BSD-3-Clause), which test/ym2151.test.ts compiles
// at test time with ymfm's own sources, fetched then and never stored in this repository, to compare
// machines/ym2151 with it. This file is UGM's own work (MIT OR Apache-2.0).
//
// It reads commands from standard input, one per line: "w A D" writes byte D to register A (address then data),
// "s N" makes N samples. For each sample it writes the left and then the right output (each 16-bit little-endian two's
// complement) and then the status byte to standard output. In each sample, the timers run before the synthesis, as in
// machines/ym2151; a sample is 64 cycles of the chip's clock.

#include "ymfm_opm.h"
#include <cstdio>

class host : public ymfm::ymfm_interface {
public:
  int32_t left[2] = {-1, -1}; // clocks to each timer's overflow, or -1
  void ymfm_set_timer(uint32_t tnum, int32_t duration) override { left[tnum] = duration; }
  void timers(int32_t clocks) {
    for (uint32_t t = 0; t < 2; t++)
      if (left[t] >= 0 && (left[t] -= clocks) <= 0) {
        left[t] = -1;
        m_engine->engine_timer_expired(t);
      }
  }
};

int main() {
  host h;
  ymfm::ym2151 chip(h);
  chip.reset();
  char line[64];
  while (fgets(line, sizeof line, stdin)) {
    unsigned a, d, n;
    if (sscanf(line, "w %x %x", &a, &d) == 2) {
      chip.write(0, a);
      chip.write(1, d);
    } else if (sscanf(line, "s %u", &n) == 1) {
      for (unsigned i = 0; i < n; i++) {
        h.timers(64);
        ymfm::ym2151::output_data out;
        chip.generate(&out);
        int16_t l = out.data[0], r = out.data[1];
        uint8_t b[5] = { uint8_t(l), uint8_t(l >> 8), uint8_t(r), uint8_t(r >> 8), chip.read(1) };
        fwrite(b, 1, 5, stdout);
      }
    }
  }
  return 0;
}
