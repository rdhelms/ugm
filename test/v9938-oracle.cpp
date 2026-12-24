// A driver for MAME's V9938 (src/devices/video/v9938.cpp, BSD-3-Clause), which test/v9938.test.ts compiles at test time with
// MAME's own sources at the check's revision, fetched then and never stored in this repository, and with
// test/v9938-oracle/emu.h in place of MAME's framework, to compare machines/v9938 with it. This file is UGM's own work (MIT
// OR Apache-2.0).
//
// It goes on by one line, and then reads commands from standard input, one per line, numbers in hexadecimal: "w P D" writes
// byte D to port P; "r P M" reads port P and writes the byte's bits M to standard output; "l N" goes on by N lines; "s" writes the
// picture: 243 lines of 544 dots, 3 bytes each (red, green, blue); "v" writes the 128 KiB of video RAM.

#include "emu.h"
#define protected public // the driver calls the device's start, reset and line update itself
#define private public
#include "v9938.h"
#undef private
#undef protected

int main() {
  machine_config config;
  static v9938_device vdp(config, "vdp", nullptr, 21477272);
  vdp.set_vram_size(0x20000);
  vdp.device_start();
  vdp.device_reset();
  vdp.update_line(0);
  char text[64];
  while (std::fgets(text, sizeof text, stdin)) {
    unsigned p, d;
    if (std::sscanf(text, "w %x %x", &p, &d) == 2) {
      vdp.write(p, uint8_t(d));
    } else if (std::sscanf(text, "r %x %x", &p, &d) == 2) {
      std::fputc(vdp.read(p) & d, stdout);
    } else if (std::sscanf(text, "l %x", &p) == 1) {
      while (p--) vdp.update_line(0);
    } else if (text[0] == 's') {
      const int from = vdp.m_pal_ntsc ? 27 : 0;
      for (int y = from; y < from + 243; y++)
        for (int x = 0; x < 544; x++) {
          const uint32_t c = vdp.m_bitmap.pix(y * 2, x);
          std::fputc((c >> 16) & 0xFF, stdout);
          std::fputc((c >> 8) & 0xFF, stdout);
          std::fputc(c & 0xFF, stdout);
        }
    } else if (text[0] == 'v') {
      std::fwrite(vdp.m_vram_space->ram, 1, 0x20000, stdout);
    }
  }
  return 0;
}
