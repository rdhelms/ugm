// SameBoy (https://github.com/LIJI32/SameBoy, Expat licence), built headless, for the runs of checks/homebrew.ts.
// test/homebrew.test.ts fetches its sources at the check's revision (never stored here), compiles them with this file,
// and runs it.
//
// Arguments: dmg or cgb, UGM's own boot program of the CGB (machines/dmg/dmg.ugm), the cartridge, and a file with the
// buttons of each frame (a byte each, as dmg's `buttons`).
//
// Its memories start at 0, as UGM's do. The CGB (CPU CGB C) runs the boot program. The DMG (CPU DMG B) runs none:
// this file puts it in the state in which the DMG's boot program ends (Pan Docs, "Power Up Sequence"; the logo's tiles
// come from the cartridge's header), as machines/dmg/dmg.ugm does. It writes each picture that the LCD shows in the time
// of the frames: 160 x 144 pixels of three bytes, red, green and blue.

#define GB_INTERNAL
#include "Core/gb.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

enum { WIDTH = 160, HEIGHT = 144, FRAME = 70224, INPUT_LATER = 30000 };
static uint32_t pixels[WIDTH * HEIGHT], shown[WIDTH * HEIGHT];
static bool started;

static uint32_t encode(GB_gameboy_t *gb, uint8_t r, uint8_t g, uint8_t b) { return r << 16 | g << 8 | b; }

static void vblank(GB_gameboy_t *gb, GB_vblank_type_t type) {
  if (type == GB_VBLANK_TYPE_NORMAL_FRAME) memcpy(shown, pixels, sizeof shown);
  else if (type != GB_VBLANK_TYPE_REPEAT) return;
  if (!started) return;
  for (int k = 0; k < WIDTH * HEIGHT; k++) for (int shift = 16; shift >= 0; shift -= 8) putchar(shown[k] >> shift);
}

static void quiet(GB_gameboy_t *gb, const char *text, GB_log_attributes_t attributes) {}

static size_t contents(const char *path, uint8_t *to, size_t size) {
  FILE *file = fopen(path, "rb");
  if (!file) { fprintf(stderr, "cannot read %s\n", path); exit(1); }
  size_t n = fread(to, 1, size, file);
  fclose(file);
  return n;
}

// The DMG as its boot program leaves it, at the dot of the frame at which it does.
static void start_dmg(GB_gameboy_t *gb) {
  enum { LINE_DOTS_LATER = -56 }; // from the start of line 0 to the program's first fetch, with the loop below
  GB_write_memory(gb, 0xFF47, 0xFC);
  GB_write_memory(gb, 0xFF48, 0xFF);
  GB_write_memory(gb, 0xFF49, 0xFF);
  for (int k = 0, at = 0x10; k < 96; k++, at += 4) {
    uint8_t nibble = k & 1 ? gb->rom[0x104 + k / 2] & 15 : gb->rom[0x104 + k / 2] >> 4, row = 0;
    for (int i = 0; i < 4; i++) if (nibble >> i & 1) row |= 3 << 2 * i;
    gb->vram[at] = gb->vram[at + 2] = row;
  }
  for (int k = 0; k < 12; k++) { gb->vram[0x1904 + k] = 1 + k; gb->vram[0x1924 + k] = 13 + k; }
  gb->vram[0x1910] = 0x19;
  // The boot ROM here holds a program that turns the LCD on, and a loop (JR -126 back into empty memory) that lets
  // frames pass; the loop is left at the dot of the next frame at which the cartridge starts.
  GB_write_memory(gb, 0xFF40, 0);
  gb->pc = 0;
  while (!(gb->io_registers[GB_IO_LCDC] & 0x80)) GB_run(gb);
  for (uint64_t t = 0; t < 4ull * FRAME;) t += GB_run(gb);
  while (gb->current_line != 153) GB_run(gb);
  while (gb->current_line == 153) GB_run(gb);
  gb->pc = 0;
  bool last = false;
  for (uint64_t t = 0; t < 2ull * (FRAME + LINE_DOTS_LATER);) {
    if (t > 2ull * 69900 && gb->pc < 0xFC && !last) { gb->pc = 0x10; last = true; }
    t += GB_run(gb);
  }
  gb->af = 0x01B0; gb->bc = 0x0013; gb->de = 0x00D8; gb->hl = 0x014D; gb->sp = 0xFFFE; gb->pc = 0x0100;
  gb->boot_rom_finished = true;
  gb->div_counter = 0xABCC;
  gb->io_registers[GB_IO_IF] |= 1;
}

int main(int argc, char **argv) {
  static GB_gameboy_t gb;
  static uint8_t boot[2304], buttons[1 << 16];
  bool cgb = !strcmp(argv[1], "cgb");
  size_t frames = contents(argv[4], buttons, sizeof buttons);
  GB_random_set_enabled(false);
  GB_init(&gb, cgb ? GB_MODEL_CGB_C : GB_MODEL_DMG_B);
  GB_set_emulate_joypad_bouncing(&gb, false);
  GB_set_log_callback(&gb, quiet);
  GB_set_rgb_encode_callback(&gb, encode);
  GB_set_color_correction_mode(&gb, GB_COLOR_CORRECTION_DISABLED);
  static const GB_palette_t shades = {{{0, 0, 0}, {0x55, 0x55, 0x55}, {0xAA, 0xAA, 0xAA}, {0xFF, 0xFF, 0xFF}, {0xFF, 0xFF, 0xFF}}};
  GB_set_palette(&gb, &shades);
  GB_set_pixels_output(&gb, pixels);
  GB_set_vblank_callback(&gb, vblank);
  GB_set_rtc_mode(&gb, GB_RTC_MODE_ACCURATE);
  if (cgb) contents(argv[2], boot, 256);
  else { static const uint8_t on[4] = {0x3E, 0x91, 0xE0, 0x40}; memcpy(boot, on, 4); boot[0xFC] = 0x18; boot[0xFD] = 0x82; }
  GB_load_boot_rom_from_buffer(&gb, boot, cgb ? sizeof boot : 256);
  if (GB_load_rom(&gb, argv[3])) return 1;
  memset(gb.ram, 0, gb.ram_size);
  memset(gb.hram, 0, sizeof gb.hram);
  memset(gb.vram, 0, gb.vram_size);
  memset(gb.oam, 0, sizeof gb.oam);
  if (gb.mbc_ram) memset(gb.mbc_ram, 0, gb.mbc_ram_size);
  if (!cgb) start_dmg(&gb);
  started = true;
  // dmg's buttons, from bit 0: right, left, up, down, A, B, Select, Start
  static const GB_key_t KEYS[8] = {GB_KEY_RIGHT, GB_KEY_LEFT, GB_KEY_UP, GB_KEY_DOWN, GB_KEY_A, GB_KEY_B, GB_KEY_SELECT, GB_KEY_START};
  uint64_t t = 0; // in half dots
  for (size_t frame = 0; frame < frames; frame++) {
    for (int k = 0; k < 8; k++) GB_set_key_state(&gb, KEYS[k], buttons[frame] >> k & 1);
    while (t < 2ull * (FRAME * (frame + 1) + INPUT_LATER)) t += GB_run(&gb);
  }
  return 0;
}
