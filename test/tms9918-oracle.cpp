// A driver for MAME's TMS9918A (src/devices/video/tms9928a.cpp, BSD-3-Clause), which test/tms9918.test.ts compiles
// at test time with MAME's own sources at the check's revision, fetched then and never stored in this repository,
// and with test/tms9918-oracle/emu.h in place of MAME's framework, to compare machines/tms9918 (SEGA = 0) with it.
// This file is UGM's own work (MIT OR Apache-2.0).
//
// It reads commands from standard input, one per line: "w P D" writes byte D (hexadecimal) to port P (0 data,
// 1 control); "r P" reads port P and writes the byte to standard output; "x P"
// reads port P and writes nothing; "f" draws the lines of the frame up to and
// including the picture's last line, from where the last "f" stopped (the first starts at the picture's first
// line); "s" writes the picture, 192 lines of 256 pixels, 3 bytes each (red, green, blue), to standard output.

#include "emu.h"
#define protected public // the driver calls the device's start, reset and line update itself
#define private public
#include "tms9928a.h"
#undef private
#undef protected
#include <cstring>

int main() {
  machine_config config;
  tms9918a_device vdp(config, "vdp", nullptr, 10738635);
  vdp.device_start();
  vdp.device_reset();
  const int top = tms9928a_device::VERT_DISPLAY_START_NTSC;
  int line = top; // the next line to draw, as the screen counts them
  char text[64];
  while (std::fgets(text, sizeof text, stdin)) {
    unsigned p, d;
    if (std::sscanf(text, "w %x %x", &p, &d) == 2) {
      vdp.write(p, u8(d));
    } else if (std::sscanf(text, "r %x", &p) == 1) {
      std::fputc(vdp.read(p), stdout);
    } else if (std::sscanf(text, "x %x", &p) == 1) {
      vdp.read(p);
    } else if (text[0] == 'f') {
      do {
        vdp.screen().line = line;
        vdp.update_line(0);
        line = (line + 1) % 262;
      } while (line != top + 192);
    } else if (text[0] == 's') {
      for (int y = 0; y < 192; y++)
        for (int x = 0; x < 256; x++) {
          uint32_t c = vdp.m_tmpbmp.pix(top + y, tms9928a_device::HORZ_DISPLAY_START + x);
          std::fputc((c >> 16) & 0xFF, stdout);
          std::fputc((c >> 8) & 0xFF, stdout);
          std::fputc(c & 0xFF, stdout);
        }
    }
  }
  return 0;
}
