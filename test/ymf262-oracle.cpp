// A driver for ymfm's YMF262 (https://github.com/aaronsgiles/ymfm, BSD-3-Clause), which test/ymf262.test.ts compiles
// at test time with ymfm's own sources, fetched then and never stored in this repository, to compare machines/ymf262
// with it. This file is UGM's own work (MIT OR Apache-2.0).
//
// It reads commands from standard input, one per line: "w A D" writes byte D to register A (0 to 1FF, 100 and up
// through the second bank's ports), "s N" makes N samples. For each sample it writes the four outputs (each 16-bit
// little-endian two's complement) and then the status byte to standard output. In each sample, the timers run before the
// synthesis, as in machines/ymf262.

#include "ymfm_opl.h"
#include <cstdio>

class host : public ymfm::ymfm_interface {
public:
  int32_t left[2] = {-1, -1}; // clocks to each timer's overflow, or -1
  void ymfm_set_timer(uint32_t tnum, int32_t duration) override { left[tnum] = duration; }
  void ymfm_sync_mode_write(uint8_t data) override { m_engine->engine_mode_write(data); }
  void ymfm_sync_check_interrupts() override { m_engine->engine_check_interrupts(); }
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
  ymfm::ymf262 chip(h);
  chip.reset();
  char line[64];
  while (fgets(line, sizeof line, stdin)) {
    unsigned a, d, n;
    if (sscanf(line, "w %x %x", &a, &d) == 2) {
      chip.write(a >= 0x100 ? 2 : 0, a & 0xff);
      chip.write(1, d);
    } else if (sscanf(line, "s %u", &n) == 1) {
      for (unsigned i = 0; i < n; i++) {
        h.timers(288);
        ymfm::ymf262::output_data out;
        chip.generate(&out);
        uint8_t b[9];
        for (int k = 0; k < 4; k++) {
          int16_t v = out.data[k];
          b[2 * k] = uint8_t(v);
          b[2 * k + 1] = uint8_t(v >> 8);
        }
        b[8] = chip.read(0);
        fwrite(b, 1, 9, stdout);
      }
    }
  }
  return 0;
}
