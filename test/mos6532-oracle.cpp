// A driver for MAME's 6532 (src/devices/machine/mos6530.cpp, BSD-3-Clause), which test/mos6532.test.ts compiles at
// test time with MAME's own sources at the check's revision, fetched then and never stored in this repository, and
// with test/mos6532-oracle/ in place of MAME's framework, to compare machines/mos6532 with it (checks/mos6532-mame.ts).
// This file is UGM's own work (MIT OR Apache-2.0).
//
// It reads commands from standard input, one per line, in hexadecimal. Each of these is one cycle of the chip's clock,
// whose time is its count of cycles before it (each command starts by firing the timers whose time has come):
//   r S A     a read at A (A6..A0) with RS = S (1 the RAM), whose byte it writes to standard output
//   w S A D   a write of D at A with RS = S
//   .         a cycle without an access
// and these take no time, coming between two cycles:
//   a D       port A's pins, where the chip does not drive them, are D from now on; likewise "b D" for port B's
//   q         writes a byte to standard output: bit 0 the IRQ pin's state (1 asserted), and port A's and port B's
//             outputs (a pin the chip does not drive reads 1) as two more bytes

#include "emu.h"
#define protected public // the driver calls the device's maps, start and reset itself
#define private public
#include "mos6530.h"
#undef private
#undef protected
#include <cstring>

int main() {
  machine_config config;
  mos6532_device riot(config, "riot", nullptr, 1000000);
  int irq = 0;
  u8 pa = 0xFF, pb = 0xFF;
  riot.m_irq_cb.f = [&](int state) { irq = state; };
  riot.m_out8_pa_cb.f = [&](u8 d) { pa = d; };
  riot.m_out8_pb_cb.f = [&](u8 d) { pb = d; };
  address_map ram(&riot), io(&riot);
  riot.ram_map(ram);
  riot.io_map(io);
  riot.device_start();
  riot.device_reset();
  char text[64];
  int64_t cycle = 0;
  auto start = [&] {
    g_now = 2 * cycle;
    for (bool fired = true; fired;) {
      fired = false;
      for (auto &t : riot.timers)
        if (t->expire >= 0 && t->expire <= g_now) { t->expire = -1; t->fire(); fired = true; }
    }
  };
  while (std::fgets(text, sizeof text, stdin)) {
    unsigned s, a, d;
    if (std::sscanf(text, "r %x %x", &s, &a) == 2) {
      start();
      std::fputc(s ? ram.read(a) : io.read(a), stdout);
      cycle++;
    } else if (std::sscanf(text, "w %x %x %x", &s, &a, &d) == 3) {
      start();
      if (s) ram.write(a, u8(d));
      else io.write(a, u8(d));
      cycle++;
    } else if (text[0] == '.') {
      start();
      cycle++;
    } else if (std::sscanf(text, "a %x", &d) == 1) {
      start();
      riot.pa_w(0, u8(d));
    } else if (std::sscanf(text, "b %x", &d) == 1) {
      start();
      riot.pb_w(0, u8(d));
    } else if (text[0] == 'q') {
      start();
      std::fputc(irq, stdout);
      std::fputc(pa, stdout);
      std::fputc(pb, stdout);
    }
  }
  return 0;
}
