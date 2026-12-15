// A driver for MAME's ATA hard disk (src/devices/machine/atahle.cpp and atastorage.cpp, ide_hdd_device_base,
// BSD-3-Clause), which test/ata-mame.test.ts compiles at test time with MAME's own sources at the check's revision,
// fetched then and never stored in this repository, and with test/ata-oracle/emu.h and the headers beside it in place
// of MAME's framework, to compare machines/ata with it. This file is UGM's own work (MIT OR Apache-2.0).
//
// The drive is device 0 of its cable (CSEL 0) with no device 1, on an image of C x H x S sectors of 512 bytes, all 0
// at first, given as the program's arguments in decimal (default 615 4 17). It is started and reset, and its timers
// fired until none is pending. It then reads commands from standard input, one per line, numbers in hexadecimal:
// "f L" fills sector L with the pattern byte k = (L * 31 + k * 7 + (k >> 3)) & 0xFF; "w C A D" writes D to register A
// of the command block (C = 0) or the control block (C = 1); "r C A" reads register A and writes a line "r V", the
// value in hexadecimal (a status without its index bit, IDX, which MAME's drive pulses as time passes); "i" reads 256
// words from the data register and writes a line "i" followed by words 1, 3, 6, 60 and 61 of them (the
// drive's geometry and capacity); "q" writes a line "q V", V 1 while the drive's interrupt request (INTRQ) is
// asserted, else 0. After each write the drive's timers are fired until none is pending, so that what
// the write starts is done.

#include "emu.h"
#define protected public // the driver calls the drive's register members itself
#define private public
#include "atastorage.h"
#undef private
#undef protected
#include <cstdlib>

const device_type_impl ORACLE_DRIVE;

class oracle_drive : public ide_hdd_device_base {
public:
  oracle_drive(const machine_config &config) : ide_hdd_device_base(config, ORACLE_DRIVE, "drive", nullptr, 0) {}
  int intrq = 0;
  void set_irq_out(int state) override { intrq = state == ASSERT_LINE; }
  void set_dmarq_out(int) override {}
  void set_dasp_out(int) override {}
  void set_pdiag_out(int) override {}
};

// Fires the timer due first; false when no timer is pending.
static bool fire_next() {
  device_scheduler &s = scheduler_instance();
  emu_timer *next = nullptr;
  for (emu_timer *t : s.timers)
    if (t->on && !t->when.is_never() && (!next || t->when.as < next->when.as)) next = t;
  if (!next) return false;
  s.now = next->when;
  next->when = next->period.is_never() ? attotime::never : next->when + next->period;
  next->fn(next->param_value);
  return true;
}

static void settle() {
  for (int k = 0; k < 100000 && fire_next(); k++) {}
}

int main(int argc, char **argv) {
  harddisk_image_device image;
  image.geometry = {argc > 3 ? unsigned(std::atoi(argv[1])) : 615u, argc > 3 ? unsigned(std::atoi(argv[2])) : 4u,
    argc > 3 ? unsigned(std::atoi(argv[3])) : 17u, 512};
  image.sectors.assign(size_t(image.geometry.cylinders) * image.geometry.heads * image.geometry.sectors * 512, 0);
  machine_config config;
  oracle_drive drive(config);
  drive.m_image.target = &image;
  drive.device_start();
  drive.device_reset();
  settle();
  auto is_status = [](unsigned c, unsigned a) { return (c == 0 && a == 7) || (c == 1 && a == 6); };
  char line[64];
  while (std::fgets(line, sizeof line, stdin)) {
    unsigned c, a, d;
    if (std::sscanf(line, "f %x", &a) == 1) {
      for (unsigned k = 0; k < 512; k++) image.sectors[size_t(a) * 512 + k] = u8(a * 31 + k * 7 + (k >> 3));
    } else if (std::sscanf(line, "w %x %x %x", &c, &a, &d) == 3) {
      if (c == 0) drive.command_w(a, u16(d));
      else drive.control_w(a, u16(d));
      settle();
    } else if (std::sscanf(line, "r %x %x", &c, &a) == 2) {
      unsigned v = c == 0 ? drive.command_r(a) : drive.control_r(a);
      if (is_status(c, a)) v &= ~0x02u;
      std::printf("r %x\n", v);
      settle();
    } else if (line[0] == 'q') {
      std::printf("q %d\n", drive.intrq);
    } else if (line[0] == 'i') {
      uint16_t w[256];
      for (int k = 0; k < 256; k++) { w[k] = drive.command_r(0); settle(); }
      std::printf("i %x %x %x", w[1], w[3], w[6]);
      std::printf(" %x %x", w[60], w[61]);
      std::printf("\n");
    }
  }
  return 0;
}
