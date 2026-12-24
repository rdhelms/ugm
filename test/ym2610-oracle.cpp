// A driver for ymfm's YM2610 (https://github.com/aaronsgiles/ymfm, BSD-3-Clause), which test/ym2610.test.ts compiles
// at test time with ymfm's own sources, fetched then and never stored in this repository, to compare machines/ym2610
// with it. This file is UGM's own work (MIT OR Apache-2.0).
//
// It reads commands from standard input, one per line: "w P A D" writes byte A to the address port of part P (0 or 1)
// and byte D to its data port; "s N" makes N samples of the FM and ADPCM parts, each 144 cycles of the chip's clock. For
// each sample it writes the output on the left and then on the right (each 16-bit little-endian two's complement), then
// the status byte and the byte of the ends' flags. In each sample, the timers run before the synthesis, as in
// machines/ym2612. The byte of the sampled sound's memory at each address is that of machines/ym2610/bench.ugm.

#include "ymfm_opn.h"
#include <cstdio>

class host : public ymfm::ymfm_interface {
public:
  int32_t left[2] = {-1, -1}; // clocks to each timer's overflow, or -1
  int32_t busy = 0;           // clocks that the chip stays busy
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
  ymfm::ym2610 chip(h);
  chip.set_fidelity(ymfm::OPN_FIDELITY_MIN); // one output for each FM sample
  chip.reset();
  char line[64];
  while (fgets(line, sizeof line, stdin)) {
    unsigned p, a, d, n;
    if (sscanf(line, "w %u %x %x", &p, &a, &d) == 3) {
      chip.write(2 * p, a);
      chip.write(2 * p + 1, d);
    } else if (sscanf(line, "s %u", &n) == 1) {
      for (unsigned i = 0; i < n; i++) {
        h.run(144);
        ymfm::ym2610::output_data out;
        chip.generate(&out);
        int16_t l = out.data[0], r = out.data[1];
        uint8_t b[6] = { uint8_t(l), uint8_t(l >> 8), uint8_t(r), uint8_t(r >> 8), chip.read(0), chip.read(2) };
        fwrite(b, 1, 6, stdout);
      }
    }
  }
  return 0;
}
