// MAME's 6800, 6803 and HD63701 (src/devices/cpu/m6800, BSD-3-Clause) alone, for the cases of checks/m6800-mame.ts.
// test/m6800.test.ts compiles them at test time with MAME's own sources at the check's revision, fetched then and never stored
// in this repository, and with test/mame-frame/ in place of MAME's framework. This file is UGM's own work (MIT OR
// Apache-2.0).
//
// Arguments: a file and the number of cycles. The file holds the memory's 64 KiB, for each of the three
// processors 256 bytes that say which opcodes are defined (DEFINED), then for each case the bytes that
// checks/m6800-mame.ts gives (caseBytes). For each case it writes the length of what follows (two bytes, the low one
// first), and then what that check's Runner gives: each start of an instruction and each write, in turn.

#include "emu.h"
#define protected public // the driver sets the processor's registers and runs it instruction by instruction
#define private public
#include "cpu/m6800/m6800.h"

// MAME's tables of the 6803 and the HD63701 (its m6801.cpp), which test/m6800.test.ts takes out of that file.
#include "cpu/m6800/m6803-tables.h"
#undef private
#undef protected

// The one other difference of its HD63701: the interrupt of an undefined opcode, as MAME's hd6301_cpu_device has it.
class hd63701 : public m6800_cpu_device {
public:
  hd63701(const machine_config &config) : m6800_cpu_device(config, M6800, "cpu", nullptr, 1, hd63701_insn, cycles_63701, address_map_constructor()) {}
  virtual void take_trap() override { enter_interrupt("TRAP", 0xffee); }
};

int main(int argc, char **argv) {
  if (argc != 3) return 2;
  std::vector<u8> file;
  FILE *f = fopen(argv[1], "rb");
  if (!f) return 1;
  for (int c = fgetc(f); c != EOF; c = fgetc(f)) file.push_back(c);
  fclose(f);
  const int cycles = atoi(argv[2]);
  std::vector<u8> memory(file.begin(), file.begin() + 0x10000), out, events;
  const u8 *defined = nullptr;
  std::vector<std::pair<u16, u8>> undo;
  size_t whole = 0; // how much of `events` is of instructions before the last that has started
  int cycle = 0, given = 0, inner = 0, kind = 0;
  bool over = false;
  int codes = -1; // where RTI reads the condition codes
  m6800_cpu_device *cpu = nullptr;
  auto poke = [&](u16 a, u8 d) { undo.push_back({a, memory[a]}); memory[a] = d; };
  bus_read = [&](int, offs_t a) {
    a &= 0xffff;
    if (cpu && a == cpu->m_pc.w.l && cpu->m_ppc.w.l == cpu->m_pc.w.l && !over) {
      cpu->m_cc |= 0xc0; // Motorola's data sheet has these two bits 1; MAME lets TAP and RTI change them
      codes = memory[a] == 0x3b ? (cpu->m_s.w.l + 1) & 0xffff : -1;
      // An instruction's first byte. MAME runs the one after a TAP or CLI inside of that, whose cycles, 2 or on the HD6301 1, it counts last.
      int at = cycle + given - cpu->m_icount + (kind == 2 ? 1 : 2) * inner++;
      if (at >= cycles) over = true;
      else {
        for (int b : {0, at, int(cpu->m_pc.b.l), int(cpu->m_pc.b.h), int(cpu->m_d.b.h), int(cpu->m_d.b.l), int(cpu->m_x.b.l), int(cpu->m_x.b.h), int(cpu->m_s.b.l), int(cpu->m_s.b.h), int(cpu->m_cc)}) events.push_back(b);
        whole = events.size();
        if (!defined[memory[a]]) over = true;
      }
    }
    else if (int(a) == codes) return codes = -1, u32(memory[a] | 0xc0);
    return u32(memory[a]);
  };
  bus_write = [&](int, offs_t a, u32 d) {
    a &= 0xffff;
    poke(a, d);
    if (!over) for (int b : {1, int(a & 0xff), int(a >> 8), int(d & 0xff)}) events.push_back(b);
  };
  machine_config config;
  for (size_t at = 0x10300; at < file.size();) {
    auto byte = [&] { return file[at++]; };
    auto word = [&] { u16 lo = byte(); return u16(lo | byte() << 8); };
    std::unique_ptr<m6800_cpu_device> made;
    kind = byte();
    defined = &file[0x10000 + 256 * kind];
    if (kind == 2) made.reset(new hd63701(config));
    else if (kind == 1) made.reset(new m6800_cpu_device(config, M6800, "cpu", nullptr, 1, m6803_insn, cycles_6803, address_map_constructor()));
    else made.reset(new m6800_cpu_device(config, "cpu", nullptr, 1));
    made->m_ea.d = 0; // as MAME clears a device before it makes it
    made->device_start();
    made->device_reset();
    made->m_d.b.h = byte();
    made->m_d.b.l = byte();
    made->m_x.w.l = word();
    made->m_s.w.l = word();
    u16 pc = word();
    made->m_cc = byte() | 0xc0;
    if (byte()) pc = memory[0xFFFE] << 8 | memory[0xFFFF], made->m_cc = 0xd0, cycle = 2; // from a reset
    else cycle = 0;
    int length = byte();
    for (int k = 0; k < length; k++) poke(pc + k, byte());
    made->m_pc.d = pc;
    made->m_ppc.d = pc ^ 1;
    u8 lines[8][2]; // from that cycle on, the lines: bit 0 NMI, 1 IRQ
    int changes = byte(), next = 0;
    for (int k = 0; k < changes; k++) { lines[k][0] = byte(); lines[k][1] = byte(); }
    events.clear();
    whole = 0;
    over = false;
    cpu = made.get();
    while (cycle < cycles) {
      for (; next < changes && lines[next][0] < cycle; next++) {
        cpu->execute_set_input(INPUT_LINE_NMI, lines[next][1] & 1);
        cpu->execute_set_input(M6800_IRQ_LINE, lines[next][1] >> 1 & 1);
      }
      cpu->m_icount = given = cpu->m_wai_state ? 1 : 0; // one instruction, or one cycle of waiting
      inner = 0;
      cpu->execute_run();
      cycle += given - cpu->m_icount;
    }
    cpu = nullptr;
    out.push_back(whole & 0xff);
    out.push_back(whole >> 8);
    out.insert(out.end(), events.begin(), events.begin() + whole);
    for (auto u = undo.rbegin(); u != undo.rend(); ++u) memory[u->first] = u->second;
    undo.clear();
  }
  fwrite(out.data(), 1, out.size(), stdout);
}
