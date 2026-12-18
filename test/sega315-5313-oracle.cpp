// A driver for MAME's Sega 315-5313 VDP (src/devices/video/315_5313.cpp, BSD-3-Clause), which
// test/sega315-5313.test.ts compiles at test time with MAME's own sources at the check's revision, fetched then and
// never stored in this repository, and with test/sega315-5313-oracle/ and test/sega315-5124-oracle/ in place of MAME's
// framework, to compare machines/sega315-5313 with it. This file is UGM's own work (MIT OR Apache-2.0).
//
// It sets the device up as MAME's Mega Drive driver (src/mame/sega/megadriv.cpp) sets up an NTSC set's, and reads
// commands from standard input, one per line: "w A D" writes the word D (hexadecimal) at word offset A of the VDP's
// 32 bytes, with both byte lanes; "r A M" reads the word at word offset A and writes its bits of the mask M to
// standard output, high byte first; "m A D" sets the word at byte address A of the 68000's memory, which transfers read, to D; "f" runs the
// lines from where the last "f" stopped (the first starts at the frame's first line) up to and including the start
// of the line at which the V interrupt becomes pending, the frame's end coming before line 0 of each frame after the
// first, as MAME's driver runs them; "s" writes the picture, its lines of its pixels (224 or 240 lines of 256 or 320
// pixels, as registers 1 and 12 give them), 3 bytes each (red, green, blue), to standard output. Each line runs as
// MAME's timers would run it: the line's start, then its drawing, then the V and H interrupts' timers. The time
// since the line's start is 0 at every read.

#include "emu.h"
#define protected public // the driver runs the device's start, reset and timers itself
#define private public
#include "315_5313.h"
#undef private
#undef protected

int main() {
  machine_config config;
  sega315_5313_device vdp(config, "vdp", nullptr, 53693175);
  m68000_base_device cpu;
  vdp.m_cpu68k = &cpu;
  palette_device lut, normal, shadow, highlight;
  vdp.sega315_5313_palette(lut);
  vdp.m_palette_lut = &lut;
  vdp.m_gfx_palette = &normal;
  vdp.m_gfx_palette_shadow = &shadow;
  vdp.m_gfx_palette_hilight = &highlight;
  vdp.set_use_cram(1);
  vdp.set_vdp_pal(false);
  vdp.set_framerate(60);
  vdp.set_total_scanlines(262);
  timer_device scanline;
  vdp.m_megadriv_scanline_timer = &scanline;
  vdp.device_start();
  vdp.device_reset();
  vdp.device_reset_old();
  vdp.set_scanline_counter(-1);
  address_space &memory = cpu.space();
  int next = 0;
  bool first = true;
  char text[64];
  while (std::fgets(text, sizeof text, stdin)) {
    unsigned a, d;
    if (std::sscanf(text, "w %x %x", &a, &d) == 2) {
      vdp.vdp_w(a, u16(d), 0xffff);
    } else if (std::sscanf(text, "r %x %x", &a, &d) == 2) {
      const u16 v = vdp.vdp_r(a, 0xffff) & d;
      std::fputc(v >> 8, stdout);
      std::fputc(v & 0xff, stdout);
    } else if (std::sscanf(text, "m %x %x", &a, &d) == 2) {
      memory.write_byte(a, u8(d >> 8));
      memory.write_byte(a + 1, u8(d));
    } else if (text[0] == 'f') {
      int line;
      do {
        if (next == 0 && !first) vdp.vdp_handle_eof();
        first = false;
        vdp.vdp_handle_scanline_callback(next);
        vdp.m_render_timer->fire();
        vdp.m_irq6_on_timer->fire();
        vdp.m_irq4_on_timer->fire();
        line = next;
        next = (next + 1) % vdp.m_total_scanlines;
      } while (line != vdp.m_irq6_scanline);
    } else if (text[0] == 's') {
      const int rows = (vdp.m_regs[1] & 0x08) ? 240 : 224;
      const int columns = (vdp.m_regs[12] & 0x01) ? 320 : 256;
      for (int y = 0; y < rows; y++)
        for (int x = 0; x < columns; x++) {
          const uint32_t c = vdp.m_render_bitmap->pix(y, x);
          std::fputc((c >> 16) & 0xFF, stdout);
          std::fputc((c >> 8) & 0xFF, stdout);
          std::fputc(c & 0xFF, stdout);
        }
    }
  }
  return 0;
}
