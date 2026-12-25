// A driver for the vector processor of MAME's Vertigo board (src/mame/exidy/vertigo_v.cpp, BSD-3-Clause), which test/vertigo.test.ts compiles at test time with
// MAME's own sources at the check's revision, fetched then and never stored in this repository, and with test/vertigo-oracle/emu.h in place of MAME's framework, to
// compare machines/vertigo/vector.ugm with it. This file is UGM's own work (MIT OR Apache-2.0).
//
// It reads from standard input, all little-endian: the 512 steps of the program, 8 bytes each; 1000 (hexadecimal) words of the RAM and 8000 of the ROM; how many steps to run,
// and after how many the interrupt changes, 4 bytes each. After each step it writes the next step's place, before it the points that the step made (FFFF, across, up,
// colour, brightness), and at the end the registers, the scratch memory, Q, the latch and the address: words, little-endian.

#include "emu.h"
#define private public // the driver calls the processor itself and reads what it holds
#include "vertigo.h"
#undef private

void vertigo_state::machine_start() {} // MAME's are in a file that this does not need
void vertigo_state::machine_reset() {}

static void give(unsigned v) { std::fputc(v & 0xFF, stdout); std::fputc((v >> 8) & 0xFF, stdout); }

void point(int x, int y, uint32_t color, int intensity) {
  give(0xFFFF); give(x >> 14); give((0x6FF - (y >> 14)) & 0x7FF); give(color); give(intensity);
}

int main() {
  static uint64_t program[512];
  static uint16_t rom[0x8000];
  uint32_t counts[2];
  if (std::fread(program, 8, 512, stdin) != 512 || std::fread(the_shared, 2, 0x1000, stdin) != 0x1000 || std::fread(rom, 2, 0x8000, stdin) != 0x8000 || std::fread(counts, 4, 2, stdin) != 2) return 1;
  the_regions[0].bytes = rom;
  the_regions[1].bytes = program;
  static vertigo_state board(machine_config(), device_type(), "");
  board.vertigo_vproc_reset();
  for (uint32_t k = 0; k < counts[0]; k++) {
    board.vertigo_vproc(1, (k / counts[1]) & 1);
    give(board.m_vs.pc);
  }
  for (uint32_t v : board.m_bsp.ram) give(v);
  for (uint32_t v : board.m_vs.sram) give(v);
  give(board.m_bsp.q); give(board.m_vs.ramlatch); give(board.m_vs.rom_adr);
  return 0;
}
