// A driver for MAME's Neo Geo picture (src/mame/neogeo/neogeo_spr.cpp, neogeo_v.cpp, and the part of neogeo.cpp that
// gives the interrupts, BSD-3-Clause), which test/lspc2.test.ts compiles at test time with MAME's own sources at the check's
// revision, fetched then and never stored in this repository, and with test/lspc2-oracle/ in place of MAME's framework, to
// compare machines/lspc2 with it. This file is UGM's own work (MIT OR Apache-2.0).
//
// It reads commands from standard input, one per line, its numbers hexadecimal: "w A D" writes the word D to register A;
// "p A D" writes D to word A of the palettes' bank; "r A" reads register A and "q A" word A of the palettes, each written to standard output high byte first;
// "o B S F" sets the bank, the shadow and whether the fixed tiles are the cartridge's; each of these takes one tick, 2
// cycles of the 24 MHz clock. "t N" runs N ticks. "i" writes the highest interrupt level pending, a byte; "s" the picture, 224
// lines of 320 pixels of 3 bytes (red, green, blue). Its memories hold what checks/lspc2-mame.ts gives them.

#include "neogeo.h"
#include "neogeo_spr.h"

struct sprites : neosprite_optimized_device {
  using neosprite_optimized_device::neosprite_optimized_device;
  void start() { device_start(); device_reset(); }
};

static u8 byte_at(u32 at) {
  u32 x = (at ^ (at >> 9)) * 0x9E3779B1u;
  x ^= x >> 15;
  // A quarter of the lines of 8 pixels are clear, and a quarter of the tiles.
  return (((at >> 2) * 0x85EBCA6Bu) >> 30) == 0 || (((at >> 7) * 0xC2B2AE35u) >> 30) == 0 ? 0 : u8(x >> 8);
}

int main(int argc, char **argv) {
  // The lines that a sprite keeps when it is shrunk come from the check, which has them from ares's formula.
  zoomy.data.resize(65536);
  if (argc < 2) return 1;
  FILE *f = std::fopen(argv[1], "rb");
  if (!f || std::fread(zoomy.base(), 1, 65536, f) != 65536) return 1;
  std::fclose(f);
  std::vector<u8> tiles(0x180000), fixed(0x20000);
  memory_region board;
  for (u32 i = 0; i < tiles.size(); i++) tiles[i] = byte_at(i);
  for (u32 i = 0; i < fixed.size(); i++) fixed[i] = byte_at(0x200000 + i);
  board.data.resize(0x20000);
  for (u32 i = 0; i < board.data.size(); i++) board.data[i] = byte_at(0x300000 + i);

  machine_config config;
  sprites chip(config, "spritegen", nullptr, 0);
  chip.set_sprite_region(tiles.data(), u32(tiles.size()));
  chip.set_fixed_regions(fixed.data(), u32(fixed.size()), &board);
  neogeo_base_state state(&chip);
  bitmap_rgb32 bitmap;
  the_screen.draw = [&](int line) {
    if (line >= NEOGEO_VBEND && line < NEOGEO_VBSTART) state.screen_update(the_screen, bitmap, rectangle{0, 399, line, line});
  };
  state.video_start();
  chip.start();
  state.create_interrupt_timers();
  state.start_interrupt_timers();
  state.update_interrupts();

  address_space space;
  char text[64];
  auto put = [](u16 v) { std::putchar(v >> 8); std::putchar(v & 0xff); };
  while (std::fgets(text, sizeof text, stdin)) {
    unsigned a, b, c;
    // What a tick's timers do comes before what the 68000 does in it, and what it reads is there before both.
    if (std::sscanf(text, "r %x", &a) == 1) put(state.video_register_r(space, a & 3));
    if (std::sscanf(text, "q %x", &a) == 1) put(state.paletteram_r(a));
    if (text[0] == 'i') {
      int level = 3;
      while (level && !state.cpu.lines[level]) level--;
      std::putchar(level);
    } else if (text[0] == 's') {
      for (int y = NEOGEO_VBEND; y < NEOGEO_VBSTART; y++)
        for (int x = NEOGEO_HBEND; x < NEOGEO_HBSTART; x++) {
          const u32 v = bitmap.pix(y, x);
          std::putchar(v >> 16);
          std::putchar((v >> 8) & 0xff);
          std::putchar(v & 0xff);
        }
    } else if (std::sscanf(text, "t %x", &a) == 1) {
      run_until(now + 2 * int64_t(a));
    } else {
      const int64_t at = now;
      run_until(at + 2);
      now = at;
      if (std::sscanf(text, "w %x %x", &a, &b) == 2) state.video_register_w(a, u16(b));
      if (std::sscanf(text, "p %x %x", &a, &b) == 2) state.paletteram_w(a, u16(b));
      if (std::sscanf(text, "o %x %x %x", &a, &b, &c) == 3) {
        state.set_palette_bank(a);
        state.set_screen_shadow(b);
        chip.neogeo_set_fixed_layer_source(c);
      }
      now = at + 2;
    }
  }
  return 0;
}
