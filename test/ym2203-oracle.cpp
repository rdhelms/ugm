// A driver for ymfm's YM2203 (https://github.com/aaronsgiles/ymfm, BSD-3-Clause), which test/ym2203.test.ts compiles
// at test time with ymfm's own sources, fetched then and never stored in this repository (it includes ymfm_opn.cpp
// itself), to compare machines/ym2203 with it. This file is UGM's own work (MIT OR Apache-2.0).
//
// It reads commands from standard input, one per line: "w A D" writes byte A to the address port and byte D to the data
// port; "a A" writes byte A to the address port alone; "s N" makes N samples of the FM part, each 12 x the prescaler's
// cycles of the chip's clock. For each sample it writes the FM output (16-bit little-endian two's complement) and then the
// status byte. In each sample, the timers run before the synthesis, as in machines/ym2612. "t N" makes the
// square waves for N times 4 cycles and writes for each, a byte, whether channel A gives any.

#define protected public // the driver makes one FM sample at a time, whatever the prescaler is
#include "ymfm_opn.cpp" // in this file, so that the templates it defines are there for the calls below
#undef protected
#include <cstdio>

class host : public ymfm::ymfm_interface {
public:
  int32_t left[2] = {-1, -1}; // cycles to each timer's overflow, or -1
  int32_t busy = 0;           // cycles that the chip stays busy
  void ymfm_set_timer(uint32_t tnum, int32_t duration) override { left[tnum] = duration; }
  void ymfm_set_busy_end(uint32_t clocks) override { busy = clocks; }
  bool ymfm_is_busy() override { return busy > 0; }
  void run(int32_t clocks) {
    busy -= clocks;
    for (uint32_t t = 0; t < 2; t++)
      if (left[t] >= 0 && (left[t] -= clocks) <= 0) {
        left[t] = -1;
        m_engine->engine_timer_expired(t);
      }
  }
};

int main() {
  host h;
  ymfm::ym2203 chip(h);
  chip.reset();
  char line[64];
  while (fgets(line, sizeof line, stdin)) {
    unsigned a, d, n;
    if (sscanf(line, "w %x %x", &a, &d) == 2) {
      chip.write(0, a);
      chip.write(1, d);
    } else if (sscanf(line, "a %x", &a) == 1) {
      chip.write(0, a);
    } else if (sscanf(line, "s %u", &n) == 1) {
      for (unsigned i = 0; i < n; i++) {
        h.run(12 * chip.m_fm.clock_prescale());
        chip.clock_fm();
        int16_t v = chip.m_last_fm.data[0];
        uint8_t b[3] = { uint8_t(v), uint8_t(v >> 8), chip.read(0) };
        fwrite(b, 1, 3, stdout);
      }
    } else if (sscanf(line, "t %u", &n) == 1) {
      for (unsigned i = 0; i < n; i++) {
        ymfm::ym2203::output_data out;
        chip.generate(&out);
        putchar(out.data[1] > 0);
      }
    }
  }
  return 0;
}
