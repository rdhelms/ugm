// A driver for MAME's SAA5050 (src/devices/video/saa5050.cpp, BSD-3-Clause), which test/saa5050.test.ts compiles at test
// time with MAME's own sources at the check's revision, fetched then and never stored in this repository, and with
// test/saa5050-oracle/emu.h in place of MAME's framework, to compare machines/saa5050 with it. This file is UGM's own work
// (MIT OR Apache-2.0).
//
// It reads from standard input the 960 bytes of the characters 32 to 127, then the codes of a page of 25 rows of 40. Its
// argument is the number of fields. It writes to standard output, for each field, the colours of the 480 dots of each of the
// 250 lines that the field shows. MAME's device counts both halves of each line in one frame, so each field runs a
// whole frame of 500 and writes the lines of its own half.

#include "emu.h"
#include <cstdlib>
#include <new>
#define protected public // the driver calls device_start and device_reset itself
#include "saa5050.h"
#undef protected

uint8_t the_rom[0x500];
alignas(saa5050_device) static unsigned char room[sizeof(saa5050_device)]; // zero, as MAME's devices start

int main(int, char **argv) {
  uint8_t page[1000];
  if (std::fread(the_rom + 0x140, 1, 960, stdin) != 960 || std::fread(page, 1, 1000, stdin) != 1000) return 1;
  machine_config config;
  saa5050_device &chip = *new (room) saa5050_device(config, "chip", nullptr, 0);
  chip.device_start();
  chip.device_reset();
  const int fields = std::atoi(argv[1]);
  for (int f = 0; f < fields; f++) {
    chip.dew_w(1);
    chip.dew_w(0);
    for (int y = 0; y < 500; y++) {
      chip.lose_w(1);
      chip.lose_w(0);
      for (int x = 0; x < 40; x++) {
        chip.write(page[y / 20 * 40 + x]);
        chip.f1_w(1);
        chip.f1_w(0);
        for (int k = 0; k < 12; k++) {
          chip.tr6_w(1);
          chip.tr6_w(0);
          if ((y & 1) == (f & 1)) std::fputc(chip.get_rgb(), stdout);
        }
      }
    }
  }
  return 0;
}
