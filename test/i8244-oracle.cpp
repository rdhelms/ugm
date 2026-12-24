// MAME's 8244 and 8245 (src/devices/video/i8244, BSD-3-Clause) alone, for the cases of checks/i8244-mame.ts.
// test/i8244.test.ts compiles it at test time with MAME's own sources at the check's revision, fetched then and never
// stored in this repository, and with test/mame-frame/ in place of MAME's framework. This file is UGM's own work (MIT OR
// Apache-2.0).
//
// Argument: a file that holds, for each case, the bytes that checks/i8244-mame.ts gives (caseBytes). It writes for each
// case what that check's run gives for it.

#include <algorithm>

#include "emu.h"
#include "screen.h"
#define protected public // the driver moves the chip's beam and reads its sound
#define private public
#include "video/i8244.h"
#undef private
#undef protected

int main(int argc, char **argv) {
  if (argc != 2) return 2;
  std::vector<u8> file, out;
  FILE *f = fopen(argv[1], "rb");
  if (!f) return 1;
  for (int c = fgetc(f); c != EOF; c = fgetc(f)) file.push_back(c);
  fclose(f);
  size_t at = 0;
  auto byte = [&] { return file[at++]; };
  auto word = [&] { int lo = byte(); return lo | byte() << 8; };
  constexpr int WIDE = 366, HIGH = 243;
  machine_config config;
  while (at < file.size()) {
    const bool pal = byte();
    std::unique_ptr<i8244_device> made;
    if (pal) made.reset(new i8245_device(config, "chip", nullptr, 1));
    else made.reset(new i8244_device(config, "chip", nullptr, 1));
    i8244_device &chip = *made;
    screen_device screen(config, WIDE, HIGH);
    bitmap_ind16 picture;
    screen.register_screen_bitmap(picture);
    chip.set_screen(&screen);
    chip.m_charset.m_bytes = &file[at];
    at += 512;
    chip.set_screen_size(WIDE, HIGH);
    chip.device_start();
    int irq = 0, drawn = 0;
    chip.m_irq_func.f = [&](int v) { irq = v; };
    auto draw = [&](bool own) { // up to the beam, with its own half dot or without
      const int to = std::min(screen.dot + own, WIDE) - 1;
      if (screen.line < HIGH && drawn <= to) chip.screen_update(screen, picture, rectangle{drawn, to, screen.line, screen.line});
      drawn = std::max(drawn, to + 1);
    };
    int left = word();
    std::vector<u8> seen;
    for (screen.line = 0; screen.line < chip.m_vtotal; screen.line++) {
      drawn = 0;
      for (screen.dot = 0; screen.dot < chip.m_htotal; screen.dot++) {
        if (left && file[at] + 256 * file[at + 1] == screen.line && file[at + 2] + 256 * file[at + 3] == screen.dot) {
          at += 4;
          const u8 address = byte(), data = byte(), write = byte();
          left--;
          draw(write);
          if (write) chip.write(address, data);
          else {
            const u8 pins = irq | chip.vblank() << 1 | chip.hblank() << 2;
            seen.insert(seen.end(), {chip.read(address), pins});
          }
        }
        if (screen.line == chip.m_vblank_start && screen.dot == chip.m_hblank_start - 1) chip.vblank_start(0);
        if (screen.dot == chip.m_hblank_start) chip.hblank_start(0);
        if (screen.dot == 400) {
          sound_stream stream;
          std::vector<write_stream_view> to(1);
          to[0].taken.resize(16);
          chip.sound_stream_update(stream, {}, to);
          seen.push_back(std::count_if(to[0].taken.begin(), to[0].taken.end(), [](float v) { return v != 0; }));
        }
      }
      draw(false);
    }
    for (u16 dot : picture.dots) out.push_back(dot);
    out.insert(out.end(), seen.begin(), seen.end());
  }
  fwrite(out.data(), 1, out.size(), stdout);
}
