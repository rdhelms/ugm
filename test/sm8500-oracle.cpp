// MAME's SM8500 (src/devices/cpu/sm8500, BSD-3-Clause) alone, for the cases of checks/sm8500-mame.ts. test/sm8500.test.ts
// compiles it at test time with MAME's own sources at the check's revision, fetched then and never stored in this
// repository, and with test/mame-frame/ in place of MAME's framework. This file is UGM's own work (MIT OR Apache-2.0).
//
// Argument: a file that holds the images of checks/sm8500-mame.ts (the memory outside, the registers), then for each
// case the bytes that its caseBytes gives. It writes for each case what that check's Runner gives for it.

#include "emu.h"
#include <algorithm>
#include <map>
#define protected public // the driver sets the processor's registers and runs it instruction by instruction
#define private public
#include "cpu/sm8500/sm8500.h"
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
  std::vector<u8> image(0x10000), registers(264), memory, out;
  for (u8 &b : image) b = byte();
  for (u8 &b : registers) b = byte();
  memory = image;
  machine_config config;
  sm8500_cpu_device cpu(config, "cpu", nullptr, 1);
  std::map<u16, u8> touched;
  // The processor's registers from 10 on, which this device keeps in the memory outside.
  const u8 own[10] = {0x10, 0x11, 0x12, 0x13, 0x19, 0x1a, 0x1c, 0x1d, 0x1e, 0x1f};
  auto inside = [&](u16 a) { return a < 0x10 || std::find(own, own + 10, a) != own + 10; };
  bus_read = [&](int, offs_t a) -> u32 { return memory[a & 0xffff]; };
  bus_write = [&](int, offs_t a, u32 d) {
    memory[a & 0xffff] = d;
    if (!inside(a & 0xffff)) touched[a & 0xffff] = d;
  };
  cpu.device_start();
  while (at < file.size()) {
    const u8 steps = byte(), shift = byte();
    u16 pc = byte();
    pc |= byte() << 8;
    const u8 request = byte(), halted = byte();
    touched.clear();
    for (int k = 0; k < 264; k++) cpu.m_register_ram[k] = registers[(k + shift) % 264];
    for (u8 a : own) cpu.mem_writebyte(a, byte());
    cpu.m_PC = pc;
    cpu.m_halted = halted;
    cpu.m_IFLAGS = request < 15 ? 1 << request : 0;
    cpu.m_CheckInterrupts = request < 15;
    const u8 length = byte();
    for (int k = 0; k < length; k++) memory[pc + k] = byte();
    int clocks = 0;
    for (int k = 0; k < steps && (request < 15 || !cpu.m_halted); k++) {
      cpu.m_icount = 1;
      cpu.execute_run();
      clocks += 1 - cpu.m_icount;
    }
    const size_t end = out.size() + 13 + 264 + 3 * 12;
    out.insert(out.end(), {u8(clocks), u8(cpu.m_PC), u8(cpu.m_PC >> 8)});
    for (u8 a : own) out.push_back(memory[a]);
    out.insert(out.end(), cpu.m_register_ram, cpu.m_register_ram + 264);
    for (auto [a, d] : touched) out.insert(out.end(), {u8(a), u8(a >> 8), d});
    out.resize(end);
    for (auto [a, d] : touched) memory[a] = image[a];
    for (int k = 0; k < length; k++) memory[pc + k] = image[pc + k];
  }
  fwrite(out.data(), 1, out.size(), stdout);
}
