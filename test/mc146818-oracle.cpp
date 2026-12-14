// A driver for MAME's MC146818 (src/devices/machine/mc146818.cpp, BSD-3-Clause), which test/mc146818-mame.test.ts
// compiles at test time with MAME's own sources at the check's revision, fetched then and never stored in this
// repository, and with test/mc146818-oracle/emu.h in place of MAME's framework, to compare machines/mc146818 with it.
// This file is UGM's own work (MIT OR Apache-2.0).
//
// The chip is MAME's mc146818_device with a 32.768 kHz clock, its 64 bytes 0 but register D, whose VRT bit is set
// (the battery is good). It reads commands from standard input, one per line, numbers in hexadecimal: "a D" writes D
// to the address; "w D" writes D to the byte addressed; "r" reads it; "i" reads the IRQ line; "c N" lets N cycles of
// the crystal pass. The commands of one moment run in their order, after every event of the chip due at or before
// that moment. It writes a line for each read, "r D", and for each reading of the IRQ line, "i 0" or "i 1".

#include "emu.h"
#define protected public // the driver calls device_start and device_reset itself, and sets the bytes at power-on
#define private public
#include "mc146818.h"
#undef private
#undef protected

int main() {
  machine_config config;
  mc146818_device chip(config, "rtc", nullptr, 32768);
  int irq = 0;
  chip.m_write_irq.line = &irq;
  chip.device_start();
  chip.m_data[0x0d] = 0x80;
  chip.device_reset();
  const attoseconds cycle = attotime::from_hz(32768).as;
  char line[64];
  while (std::fgets(line, sizeof line, stdin)) {
    unsigned d;
    if (std::sscanf(line, "a %x", &d) == 1) {
      chip.address_w(u8(d));
    } else if (std::sscanf(line, "w %x", &d) == 1) {
      chip.data_w(u8(d));
    } else if (line[0] == 'r') {
      std::printf("r %02x\n", chip.data_r());
    } else if (line[0] == 'i') {
      std::printf("i %d\n", irq);
    } else if (std::sscanf(line, "c %x", &d) == 1) {
      the_timeline().run_until(the_timeline().now + cycle * attoseconds(d));
    }
  }
  return 0;
}
