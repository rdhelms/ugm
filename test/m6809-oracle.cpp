// MAME's 6809 (src/devices/cpu/m6809, BSD-3-Clause) alone, for the cases of checks/m6809-mame.ts. test/m6809.test.ts
// compiles it at test time with MAME's own sources at the check's revision, fetched then and never stored in this
// repository, and with test/mame-frame/ in place of MAME's framework. This file is UGM's own work (MIT OR Apache-2.0).
//
// Arguments: a file and the number of cycles. The file holds the memory's 64 KiB, then for each case the bytes that
// checks/m6809-mame.ts gives (caseBytes). For each cycle of a case it writes the address (the low byte first), the byte
// moved, and 1 for a read or 0 for a write.

#include "emu.h"
#define protected public // the driver sets the processor's registers and runs it cycle by cycle
#define private public
#ifdef KONAMI_052001 // the 052001 in its place, for the cases of checks/k052001-mame.ts
#include "cpu/m6809/konami.h"
#define PROCESSOR konami_cpu_device
#else
#include "cpu/m6809/m6809.h"
#define PROCESSOR mc6809_device
#endif
#undef private
#undef protected

int main(int argc, char **argv) {
  if (argc != 3) return 2;
  std::vector<u8> file;
  FILE *f = fopen(argv[1], "rb");
  if (!f) return 1;
  for (int c = fgetc(f); c != EOF; c = fgetc(f)) file.push_back(c);
  fclose(f);
  const int cycles = atoi(argv[2]);
  std::vector<u8> memory(file.begin(), file.begin() + 0x10000), out;
  std::vector<std::pair<u16, u8>> undo;
  size_t from = 0;
  std::function<int()> now = [] { return 0; }; // the cycle of the case in which the processor uses the bus
  auto idle = [&](int until) { while (out.size() < from + 4 * until) for (u8 b : {u8(0xFF), u8(0xFF), memory[0xFFFF], u8(1)}) out.push_back(b); }; // cycles in which MAME moves nothing
  auto log = [&](u16 a, u8 d, u8 read) { idle(now()); for (u8 b : {u8(a), u8(a >> 8), d, read}) out.push_back(b); };
  bus_read = [&](int, offs_t a) { log(a, memory[a], 1); return memory[a]; };
  auto poke = [&](u16 a, u8 d) { undo.push_back({a, memory[a]}); memory[a] = d; };
  bus_write = [&](int, offs_t a, u32 d) { poke(a, d); log(a, d, 0); };
  machine_config config;
  for (size_t at = 0x10000; at < file.size();) {
    auto byte = [&] { return file[at++]; };
    auto word = [&] { u16 lo = byte(); return u16(lo | byte() << 8); };
    PROCESSOR cpu(config, "cpu", nullptr, 1);
    u8 set = 0; // what the 052001's SETLINE wrote last, written after a case's cycles
#ifdef KONAMI_052001
    cpu.m_set_lines.f = [&](u8 d) { set = d; };
#endif
    cpu.device_start();
    cpu.device_reset();
    from = out.size();
    cpu.m_q.r.a = byte();
    cpu.m_q.r.b = byte();
    cpu.m_x.w = word();
    cpu.m_y.w = word();
    cpu.m_u.w = word();
    cpu.m_s.w = word();
    cpu.m_pc.w = word();
    cpu.m_dp = byte();
    cpu.m_cc = byte();
    cpu.m_lds_encountered = byte();
    if (!byte()) cpu.m_state = 0; // not from a reset: at the start of an instruction
    int length = byte();
    for (int k = 0; k < length; k++) poke(cpu.m_pc.w + k, byte());
    u8 lines[8][2]; // from that cycle on, the lines: bit 0 NMI, 1 FIRQ, 2 IRQ
    int changes = byte();
    for (int k = 0; k < changes; k++) { lines[k][0] = byte(); lines[k][1] = byte(); }
    int cycle = 0;
    now = [&] { return cycle - cpu.m_icount; }; // of the one cycle that it is given each time
    while (cycle < cycles) {
      cpu.m_icount = 1;
      cpu.execute_run();
      int ran = 1 - cpu.m_icount;
      idle(cycle + ran);
      for (int c = cycle; c < cycle + ran; c++) for (int k = 0; k < changes; k++) if (lines[k][0] == c) {
        cpu.execute_set_input(INPUT_LINE_NMI, lines[k][1] & 1);
        cpu.execute_set_input(M6809_FIRQ_LINE, lines[k][1] >> 1 & 1);
        cpu.execute_set_input(M6809_IRQ_LINE, lines[k][1] >> 2 & 1);
      }
      cycle += ran;
    }
    out.resize(from + 4 * cycles);
#ifdef KONAMI_052001
    out.push_back(set);
#endif
    for (auto u = undo.rbegin(); u != undo.rend(); ++u) memory[u->first] = u->second;
    undo.clear();
  }
  fwrite(out.data(), 1, out.size(), stdout);
}
