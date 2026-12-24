// MAME's STIC (src/mame/mattel/stic.cpp, BSD-3-Clause) alone, for the cases of checks/stic-mame.ts. test/stic.test.ts
// compiles it at test time with MAME's own sources at the check's revision, fetched then and never stored in this
// repository, and with test/mame-frame/ in place of MAME's framework. This file is UGM's own work (MIT OR Apache-2.0).
//
// Argument: a file that holds, for each case, the bytes that checks/stic-mame.ts gives (caseBytes). For each case it
// writes the picture, 189 by 240 dots of a byte each, and then the objects' eight collision registers, the low byte first.

#include "emu.h"
#include "screen.h"
#define protected public // the driver gives the chip its memories and reads its picture
#define private public
#include "mattel/stic.h"
#undef private
#undef protected

int main(int argc, char **argv) {
  if (argc != 2) return 2;
  FILE *f = fopen(argv[1], "rb");
  if (!f) return 1;
  std::vector<u8> bytes(2 * 0x33 + 2 + 2 * 240 + 0xA00), out;
  machine_config config;
  while (fread(bytes.data(), 1, bytes.size(), f) == bytes.size()) {
    auto word = [&](int at) { return u16(bytes[at] | bytes[at + 1] << 8); };
    screen_device screen(config, stic_device::SCREEN_WIDTH, stic_device::SCREEN_HEIGHT);
    stic_device chip(config, "stic", nullptr, 1);
    chip.set_screen(&screen);
    const u8 *more = &bytes[2 * 0x33];
    chip.m_grom.m_bytes = &bytes[2 * 0x33 + 2 + 2 * 240];
    chip.device_start();
    chip.device_reset();
    for (int r = 0; r < 0x33; r++) if (r != 0x20 && r != 0x21) chip.write(r, word(2 * r));
    if (more[0]) chip.read(0x21); else chip.write(0x21, 0);
    if (more[1]) chip.write(0x20, 0);
    for (int k = 0; k < 240; k++) chip.write_to_btb(k / 20, k % 20, word(2 * 0x33 + 2 + 2 * k));
    for (int k = 0; k < 0x200; k++) chip.gram_write(k, chip.m_grom[0x800 + k]);
    chip.screenrefresh();
    for (u16 dot : chip.m_bitmap.dots) out.push_back((dot - 1) / 2 & 15);
    for (int n = 0; n < 8; n++) {
      const u16 v = chip.read(0x18 + n);
      out.push_back(u8(v));
      out.push_back(v >> 8);
    }
  }
  fwrite(out.data(), 1, out.size(), stdout);
}
