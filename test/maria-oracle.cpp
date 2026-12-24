// MAME's MARIA (src/mame/atari/maria.cpp, BSD-3-Clause) alone, for the cases of checks/maria-mame.ts. test/maria.test.ts
// compiles it at test time with MAME's own sources at the check's revision, fetched then and never stored in this
// repository, and with test/mame-frame/ in place of MAME's framework. This file is UGM's own work (MIT OR Apache-2.0).
//
// Argument: a file that holds, for each case, the memory's 64 KiB and the writes to the registers, four to a line, each
// two bytes, the low byte first (bit 13 a write, bits 12 to 8 the register, bits 7 to 0 the byte). For each line from 16
// to 257 of a case it writes the colours of the 320 dots, the processor's cycles that MARIA held it, or 255 for until the
// next line, and 1 where MARIA asked for an interrupt.

#include "emu.h"
#include "screen.h"
#define protected public // the driver starts the chip and reads its picture
#define private public
#include "atari/maria.h"
#undef private
#undef protected

int main(int argc, char **argv) {
  if (argc != 2) return 2;
  FILE *f = fopen(argv[1], "rb");
  if (!f) return 1;
  constexpr int LINES = 263, FIRST = 16, END = 258;
  std::vector<u8> memory(0x10000), writes(8 * LINES), out;
  machine_config config;
  bus_read = [&](int, offs_t a) { return memory[a & 0xFFFF]; };
  while (fread(memory.data(), 1, memory.size(), f) == memory.size() && fread(writes.data(), 1, writes.size(), f) == writes.size()) {
    cpu_device cpu(config, device_type_base(), "cpu", nullptr, 1);
    screen_device screen(config, 320, LINES);
    atari_maria_device maria(config, "maria", nullptr, 1);
    maria.set_dmacpu_tag(&cpu);
    maria.set_screen_tag(&screen);
    maria.device_start();
    maria.device_reset();
    int held = 0, asked = 0;
    cpu.on_stop = [&](int cycles) { held = cycles < 0 ? 255 : cycles; };
    cpu.on_pulse = [&](int) { asked = 1; };
    for (screen.line = 0; screen.line < END; screen.line++) {
      maria.interrupt(LINES);
      for (int k = 0; k < 4; k++) {
        const u8 *w = &writes[8 * screen.line + 2 * k];
        if (w[1] & 0x20) maria.write(w[1] & 31, w[0]);
      }
      held = asked = 0;
      maria.startdma(LINES);
      if (screen.line < FIRST) continue;
      for (int x = 0; x < 320; x++) out.push_back(maria.m_bitmap.pix(screen.line, x));
      out.push_back(held);
      out.push_back(asked);
    }
  }
  fwrite(out.data(), 1, out.size(), stdout);
}
