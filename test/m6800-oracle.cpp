// MAME's 6800 (src/devices/cpu/m6800, BSD-3-Clause) alone, for the cases of checks/m6800-mame.ts. test/m6800.test.ts
// compiles it at test time with MAME's own sources at the check's revision, fetched then and never stored in this
// repository, and with test/mame-frame/ in place of MAME's framework. This file is UGM's own work (MIT OR Apache-2.0).
//
// Argument: a file that holds the memory's 64 KiB, and then each case as checks/m6800-mame.ts gives it (caseBytes). For
// each case it writes the 53 bytes of its result: A, B, X, S and PC (the low byte first), the condition codes, the cycles, the number of
// writes, and each write's address (the low byte first) and byte.

#include "emu.h"
#define protected public // the driver sets the processor's registers and runs it by the instruction
#define private public
#include "cpu/m6800/m6800.h"
#undef private
#undef protected

int main(int argc, char **argv) {
  if (argc != 2) return 2;
  std::vector<u8> file;
  FILE *f = fopen(argv[1], "rb");
  if (!f) return 1;
  for (int c = fgetc(f); c != EOF; c = fgetc(f)) file.push_back(c);
  fclose(f);
  std::vector<u8> memory(file.begin(), file.begin() + 0x10000), out, writes;
  std::vector<std::pair<u16, u8>> undo;
  bus_read = [&](int, offs_t a) { return memory[a & 0xFFFF]; };
  auto poke = [&](u16 a, u8 d) { undo.push_back({a, memory[a]}); memory[a] = d; };
  bus_write = [&](int, offs_t a, u32 d) { poke(a, d); for (u8 b : {u8(a), u8(a >> 8), u8(d)}) writes.push_back(b); };
  machine_config config;
  for (size_t at = 0x10000; at < file.size();) {
    auto byte = [&] { return file[at++]; };
    auto word = [&] { u16 lo = byte(); return u16(lo | byte() << 8); };
    m6800_cpu_device cpu(config, "cpu", nullptr, 1);
    cpu.device_start();
    cpu.device_reset();
    cpu.m_d.b.h = byte();
    cpu.m_d.b.l = byte();
    cpu.m_x.d = word();
    cpu.m_s.d = word();
    cpu.m_pc.d = word();
    cpu.m_cc = byte();
    int lines = byte();
    for (int k = 0; k < 3; k++) poke(cpu.m_pc.w.l + k, byte());
    writes.clear();
    cpu.execute_set_input(INPUT_LINE_NMI, lines & 1);
    cpu.execute_set_input(M6800_IRQ_LINE, lines >> 1);
    cpu.m_icount = 1000;
    cpu.execute_one();
    cpu.check_irq_lines();
    const size_t from = out.size();
    for (u8 b : {cpu.m_d.b.h, cpu.m_d.b.l, cpu.m_x.b.l, cpu.m_x.b.h, cpu.m_s.b.l, cpu.m_s.b.h, cpu.m_pc.b.l, cpu.m_pc.b.h, u8(cpu.m_cc | 0xC0),
      u8(1000 - cpu.m_icount), u8(writes.size() / 3)}) out.push_back(b);
    out.insert(out.end(), writes.begin(), writes.end());
    out.resize(from + 53);
    for (auto u = undo.rbegin(); u != undo.rend(); ++u) memory[u->first] = u->second;
    undo.clear();
  }
  fwrite(out.data(), 1, out.size(), stdout);
}
