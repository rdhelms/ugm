// A driver for ymfm's YM2612 (https://github.com/aaronsgiles/ymfm, BSD-3-Clause), which test/ym2612.test.ts compiles
// at test time with ymfm's own sources, fetched then and never stored in this repository (it includes ymfm_opn.cpp
// itself), to compare machines/ym2612 with it. This file is UGM's own work (MIT OR Apache-2.0).
//
// It reads commands from standard input, one per line: "w P A D" writes byte A to the address port of part P (0 or 1)
// and byte D to its data port; "s N" makes N samples. For each sample it writes the sum of the six channels' DAC values
// on the left and then on the right (each 16-bit little-endian two's complement), as ymfm's ym2612::generate sums them
// before it scales the sum to its output, and then the status byte. In each sample, the timers run before the
// synthesis, as in machines/ym2612; a sample is 144 cycles of the chip's clock.

#define protected public // the driver sums the channels as ym2612::generate does, without its final scaling
#include "ymfm_opn.cpp" // in this file, so that the templates it defines are there for the calls below
#undef protected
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
  ymfm::ym2612 chip(h);
  chip.reset();
  using fm_engine = ymfm::ym2612::fm_engine;
  char line[64];
  while (fgets(line, sizeof line, stdin)) {
    unsigned p, a, d, n;
    if (sscanf(line, "w %u %x %x", &p, &a, &d) == 3) {
      chip.write(2 * p, a);
      chip.write(2 * p + 1, d);
    } else if (sscanf(line, "s %u", &n) == 1) {
      for (unsigned i = 0; i < n; i++) {
        h.timers(144);
        // ym2612::generate, up to its final scaling
        chip.m_fm.clock(fm_engine::ALL_CHANNELS);
        ymfm::ym2612::output_data sum, temp;
        sum.clear();
        int const last_fm_channel = chip.m_dac_enable ? 5 : 6;
        for (int chan = 0; chan < last_fm_channel; chan++) {
          chip.m_fm.output(temp.clear(), 5, 256, 1 << chan);
          sum.data[0] += chip.dac_discontinuity(temp.data[0]);
          sum.data[1] += chip.dac_discontinuity(temp.data[1]);
        }
        if (chip.m_dac_enable) {
          int32_t dacval = chip.dac_discontinuity(int16_t(chip.m_dac_data << 7) >> 7);
          sum.data[0] += chip.m_fm.regs().ch_output_0(0x102) ? dacval : chip.dac_discontinuity(0);
          sum.data[1] += chip.m_fm.regs().ch_output_1(0x102) ? dacval : chip.dac_discontinuity(0);
        }
        int16_t l = sum.data[0], r = sum.data[1];
        uint8_t b[5] = { uint8_t(l), uint8_t(l >> 8), uint8_t(r), uint8_t(r >> 8), chip.read(0) };
        fwrite(b, 1, 5, stdout);
      }
    }
  }
  return 0;
}
