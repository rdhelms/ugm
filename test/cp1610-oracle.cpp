// MAME's CP1610 (src/devices/cpu/cp1610, BSD-3-Clause) alone, for the cases of checks/cp1610-mame.ts. test/cp1610.test.ts
// compiles it at test time with MAME's own sources at the check's revision, fetched then and never stored in this
// repository, and with test/mame-frame/ in place of MAME's framework. This file is UGM's own work (MIT OR Apache-2.0).
//
// Argument: a file that holds the memory's 65,536 words, then for each case the bytes that checks/cp1610-mame.ts gives
// (caseBytes). It writes for each case what that check's Runner gives for it.

#include "emu.h"
#define protected public // the driver sets the processor's registers and runs it instruction by instruction
#define private public
#include "cpu/cp1610/cp1610.h"
#undef private
#undef protected

int main(int argc, char **argv) {
  if (argc != 2) return 2;
  std::vector<u8> file;
  FILE *f = fopen(argv[1], "rb");
  if (!f) return 1;
  for (int c = fgetc(f); c != EOF; c = fgetc(f)) file.push_back(c);
  fclose(f);
  size_t at = 0;
  auto byte = [&] { return file[at++]; };
  auto word = [&] { u16 lo = byte(); return u16(lo | byte() << 8); };
  std::vector<u16> memory;
  while (memory.size() < 0x10000) memory.push_back(word());
  std::vector<u8> out;
  std::vector<std::pair<u16, u16>> undo;
  auto put = [&](u16 v) { out.push_back(u8(v)); out.push_back(v >> 8); };
  auto log = [&](u16 a, u16 d, u8 read) { put(a); put(d); out.push_back(read); };
  auto poke = [&](u16 a, u16 d) { undo.push_back({a, memory[a]}); memory[a] = d; };
  bus_read = [&](int, offs_t a) { log(a, memory[a], 1); return memory[a]; };
  bus_write = [&](int, offs_t a, u32 d) { poke(a, d); log(a, d, 0); };
  machine_config config;
  while (at < file.size()) {
    cp1610_cpu_device cpu(config, "cpu", nullptr, 1);
    cpu.device_start();
    for (u16 &r : cpu.m_r) r = word();
    cpu.m_flags = byte();
    cpu.m_intr_enabled = byte();
    const u8 branch = byte();
    const u16 vector = word();
    cpu.m_read_bext.f = [=](offs_t) { return branch; };
    cpu.m_read_iab.f = [=](offs_t) { return vector; };
    const u8 lines = byte();
    if (lines & 1) cpu.execute_set_input(CP1610_INT_INTR, ASSERT_LINE);
    if (lines & 2) cpu.execute_set_input(CP1610_INT_INTRM, ASSERT_LINE);
    const u8 timed = byte();
    for (int k = byte(), n = 0; n < k; n++) poke(cpu.m_r[7] + n, word());
    const size_t from = out.size();
    cpu.m_icount = 1;
    cpu.execute_run();
    out.resize(from + 6 * 5);
    out.push_back(timed ? 1 - cpu.m_icount : 0);
    for (u16 r : cpu.m_r) put(r);
    out.push_back(cpu.m_flags);
    out.push_back(cpu.m_intr_enabled);
    for (auto u = undo.rbegin(); u != undo.rend(); ++u) memory[u->first] = u->second;
    undo.clear();
  }
  fwrite(out.data(), 1, out.size(), stdout);
}
