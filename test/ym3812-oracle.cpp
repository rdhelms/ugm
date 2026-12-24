// A driver for ymfm's YM3812 (https://github.com/aaronsgiles/ymfm, BSD-3-Clause), which test/ym3812.test.ts compiles
// at test time with ymfm's own sources, fetched then and never stored in this repository, to compare
// machines/ym3812 with it. This file is UGM's own work (MIT OR Apache-2.0). With CHIP defined, it drives that chip of
// ymfm's instead (test/y8950-oracle.cpp); the byte of its sampled sound's memory at each address is that of
// machines/y8950's y8950_bench.
//
// It reads commands from standard input, one per line: "w A D" writes byte D to register A (address then data),
// "s N" makes N samples. For each sample it writes the sample (16-bit little-endian two's complement) and then the
// status byte to standard output. In each sample, the timers run before the synthesis, as in machines/ym3812.

#include "ymfm_opl.h"
#include <cstdio>
#include <cstring>

#ifndef CHIP
#define CHIP ym3812
#endif

class host : public ymfm::ymfm_interface {
public:
  int32_t left[2] = {-1, -1}; // clocks to each timer's overflow, or -1
  void ymfm_set_timer(uint32_t tnum, int32_t duration) override { left[tnum] = duration; }
  void ymfm_sync_mode_write(uint8_t data) override { m_engine->engine_mode_write(data); }
  void ymfm_sync_check_interrupts() override { m_engine->engine_check_interrupts(); }
  uint8_t ymfm_external_read(ymfm::access_class, uint32_t offset) override {
    uint32_t at = offset & 0x1fffff;
    return uint8_t(at * 167 + (at >> 8) * 59) ^ uint8_t(at >> 5);
  }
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
  ymfm::CHIP chip(h);
  chip.reset();
  char line[64];
  while (fgets(line, sizeof line, stdin)) {
    unsigned a, d, n;
    if (sscanf(line, "w %x %x", &a, &d) == 2) {
      chip.write(0, a);
      chip.write(1, d);
    } else if (sscanf(line, "s %u", &n) == 1) {
      for (unsigned i = 0; i < n; i++) {
        h.timers(72);
        ymfm::CHIP::output_data out;
        chip.generate(&out);
        int16_t v = out.data[0];
        uint8_t b[3] = { uint8_t(v), uint8_t(v >> 8), chip.read(0) };
        fwrite(b, 1, 3, stdout);
      }
    }
  }
  return 0;
}
