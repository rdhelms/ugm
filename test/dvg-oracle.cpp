// A driver for MAME's Digital Vector Generator (src/devices/video/avgdvg.cpp, BSD-3-Clause), which test/dvg.test.ts compiles at test time with MAME's own sources at the check's revision, fetched then and never stored in this
// repository, and with test/dvg-oracle/emu.h in place of MAME's framework, to compare machines/dvg/dvg.ugm with it. This file is UGM's own work (MIT OR Apache-2.0).
//
// It reads from standard input: the PROM, 256 bytes; the memory, 2000 (hexadecimal); and how many turns to run, 4 bytes, little-endian. In a turn the generator is started, if it is halted, and runs as many states as MAME runs at
// once. After each it writes, as words, little-endian: the points of the turn (across, up, brightness); FFFF; how many cycles the turn had, and after how many it halted, or FFFF; and then what the generator holds.

#include "emu.h"
#define private public // the driver runs the generator itself and reads what it holds
#define protected public
#include "avgdvg.h"
#undef private
#undef protected

static void give(unsigned v) { std::fputc(v & 0xFF, stdout); std::fputc((v >> 8) & 0xFF, stdout); }

int main() {
  uint32_t turns;
  if (std::fread(the_prom, 1, 0x100, stdin) != 0x100 || std::fread(the_memory, 1, 0x2000, stdin) != 0x2000 || std::fread(&turns, 4, 1, stdin) != 1) return 1;
  static dvg_device dvg(machine_config(), "", nullptr, 0);
  dvg.device_start();
  dvg.reset_w();
  while (turns-- > 0) {
    if (dvg.m_sync_halt) dvg.go_w();
    dvg.m_vg_halt_timer->set = false;
    dvg.run_state_machine(0);
    for (int i = 0; i < dvg.m_nvect; i++) { give(dvg.m_vectbuf[i].x >> 16); give(512 - (dvg.m_vectbuf[i].y >> 16)); give(dvg.m_vectbuf[i].intensity >> 4); }
    dvg.m_nvect = 0;
    give(0xFFFF);
    give(dvg.m_vg_run_timer->due / 8);
    give(dvg.m_vg_halt_timer->set ? dvg.m_vg_halt_timer->due / 8 : 0xFFFF);
    if (dvg.m_vg_halt_timer->set) dvg.vg_set_halt(1);
    for (unsigned v : {unsigned(dvg.m_pc & 0xFFF), unsigned(dvg.m_sp & 3), unsigned(dvg.m_dvx), unsigned(dvg.m_dvy), unsigned(dvg.m_state_latch & 15), unsigned(dvg.m_scale), unsigned(dvg.m_intensity), unsigned(dvg.m_op),
                       unsigned(dvg.m_xpos), unsigned(dvg.m_ypos), unsigned(dvg.m_stack[0] & 0xFFF), unsigned(dvg.m_stack[1] & 0xFFF), unsigned(dvg.m_stack[2] & 0xFFF), unsigned(dvg.m_stack[3] & 0xFFF)}) give(v);
  }
  return 0;
}
