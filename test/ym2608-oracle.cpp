// A driver for ymfm's YM2608 (https://github.com/aaronsgiles/ymfm, BSD-3-Clause), which test/ym2608.test.ts compiles at
// test time with ymfm's own sources, fetched then and never stored in this repository (it includes ymfm_opn.cpp itself),
// to compare machines/ym2608 with it. This file is UGM's own work (MIT OR Apache-2.0).
//
// It reads commands from standard input, one per line: "w P A D" writes byte A to the address port of part P (0 or 1)
// and byte D to its data port; "a A" writes byte A to part 0's address port alone; "s N" makes N samples of the FM part,
// the rhythm sounds and the sampled sound, each 24 x the prescaler's cycles of the chip's clock. For each sample it writes
// the output on the left and then on the right (each 16-bit little-endian two's complement), then the status byte of part 1
// and that of part 0. In each sample, the timers run before the synthesis, as in machines/ym2612. "t N" makes the square
// waves for N times 8 cycles and writes for each, a byte, whether channel A gives any. The byte of
// the sounds' memories at each address is that of machines/ym2608/bench.ugm.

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
  uint8_t ymfm_external_read(ymfm::access_class, uint32_t offset) override {
    uint32_t at = offset & 0xffffff;
    return uint8_t(at * 167 + (at >> 8) * 59) ^ uint8_t(at >> 5);
  }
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
  ymfm::ym2608 chip(h);
  chip.reset();
  char line[64];
  while (fgets(line, sizeof line, stdin)) {
    unsigned p, a, d, n;
    if (sscanf(line, "w %u %x %x", &p, &a, &d) == 3) {
      chip.write(2 * p, a);
      chip.write(2 * p + 1, d);
    } else if (sscanf(line, "a %x", &a) == 1) {
      chip.write(0, a);
    } else if (sscanf(line, "s %u", &n) == 1) {
      for (unsigned i = 0; i < n; i++) {
        h.run(24 * chip.m_fm.clock_prescale());
        chip.clock_fm_and_adpcm();
        int16_t l = chip.m_last_fm.data[0], r = chip.m_last_fm.data[1];
        uint8_t high = chip.read(2);
        uint8_t b[6] = { uint8_t(l), uint8_t(l >> 8), uint8_t(r), uint8_t(r >> 8), high, chip.read(0) };
        fwrite(b, 1, 6, stdout);
      }
    } else if (sscanf(line, "t %u", &n) == 1) {
      for (unsigned i = 0; i < n; i++) {
        ymfm::ym2608::output_data out;
        chip.generate(&out);
        putchar(out.data[2] > 0);
      }
    }
  }
  return 0;
}
