// A driver for MAME's Sega 315-5124 VDP (src/devices/video/315_5124.cpp, BSD-3-Clause), which
// test/sega315-5124.test.ts compiles at test time with MAME's own sources at the check's revision, fetched then and
// never stored in this repository, and with test/sega315-5124-oracle/ in place of MAME's framework, to compare
// machines/sega315-5124 with it. This file is UGM's own work (MIT OR Apache-2.0).
//
// With the argument "5313" it drives MAME's sega315_5313_mode4_device instead, the mode 4 of the 315-5313 (made as
// MAME's 315_5313.cpp makes it, with that file's line timing, line_315_5313_mode4, below).
//
// It reads commands from standard input, one per line: "w P D" writes byte D (hexadecimal) to port P (0 data,
// 1 control); "r P" reads port P and writes the byte to standard output; "x P" reads port P and writes nothing; "f"
// runs the lines of the frame up to and including the picture's last line, from where the last "f" stopped (the
// first starts at the picture's first line); "s" writes the picture, 192 lines of 256 pixels, 3 bytes each (red,
// green, blue), to standard output. Each line runs as MAME's timers would run it: the line's processing at its
// position 2, then the drawing at position 63, then the end of the line, where pending status flags take effect.

#include "emu.h"
#define protected public // the driver runs the device's start, reset and timers itself
#define private public
#include "315_5124.h"
#undef private
#undef protected

// MAME's 315_5313.cpp (BSD-3-Clause, copyright-holders: David Haywood): the line timing of its mode 4.
static constexpr u8 line_315_5313_mode4[8] = { 26, 26, 27, 28, 25, 28, 26, 37 };

template <typename V> int run(V &vdp, palette_device &palette);

int main(int argc, char **argv) {
  machine_config config;
  palette_device palette;
  if (argc > 1 && std::strcmp(argv[1], "5313") == 0) {
    sega315_5313_mode4_device vdp(config, SEGA315_5124, "vdp", nullptr, 10738635, sega315_5124_device::SEGA315_5124_CRAM_SIZE, 0x00, 0x1f, 0, 0, line_315_5313_mode4);
    vdp.sega315_5313_palette(palette);
    return run(vdp, palette);
  }
  sega315_5124_device vdp(config, "vdp", nullptr, 10738635);
  vdp.sega315_5124_palette(palette);
  return run(vdp, palette);
}

template <typename V> int run(V &vdp, palette_device &palette) {
  vdp.m_palette_lut = &palette;
  vdp.device_start();
  vdp.device_reset();
  const int active = 3 + 13 + 27; // vertical sync, top blanking and top border of the 192-line NTSC frame
  int line = active;
  char text[64];
  while (std::fgets(text, sizeof text, stdin)) {
    unsigned p, d;
    if (std::sscanf(text, "w %x %x", &p, &d) == 2) {
      if (p == 0) vdp.data_write(u8(d));
      else vdp.control_write(u8(d));
    } else if (std::sscanf(text, "r %x", &p) == 1) {
      std::fputc(p == 0 ? vdp.data_read() : vdp.control_read(), stdout);
    } else if (std::sscanf(text, "x %x", &p) == 1) {
      if (p == 0) vdp.data_read();
      else vdp.control_read();
    } else if (text[0] == 'f') {
      do {
        screen_device &screen = vdp.screen();
        screen.line = line;
        screen.pos = 2;
        vdp.process_line_timer(0);
        vdp.m_hint_timer->fire();
        vdp.m_vint_timer->fire();
        screen.pos = 63;
        vdp.m_lborder_timer->fire();
        vdp.m_draw_timer->fire();
        vdp.m_rborder_timer->fire();
        vdp.m_nmi_timer->fire();
        screen.pos = sega315_5124_device::WIDTH - 1;
        vdp.eol_flag_check(0);
        line = (line + 1) % 262;
      } while (line != active + 192);
    } else if (text[0] == 's') {
      for (int y = 0; y < 192; y++)
        for (int x = 0; x < 256; x++) {
          uint32_t c = vdp.m_tmpbitmap.pix(active + y, sega315_5124_device::LBORDER_START + sega315_5124_device::LBORDER_WIDTH + x);
          std::fputc((c >> 16) & 0xFF, stdout);
          std::fputc((c >> 8) & 0xFF, stdout);
          std::fputc(c & 0xFF, stdout);
        }
    }
  }
  return 0;
}
