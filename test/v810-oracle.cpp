// MAME's V810 (src/devices/cpu/v810, BSD-3-Clause) alone, for the cases of checks/v810-mame.ts. test/v810.test.ts
// compiles it at test time with MAME's own sources at the check's revision, fetched then and never stored in this
// repository, and with test/mame-frame/ in place of MAME's framework. This file is UGM's own work (MIT OR Apache-2.0).
//
// Argument: a file that holds the image of checks/v810-mame.ts, then for each case the bytes that its caseBytes gives.
// It writes for each case what that check's Runner gives for it.

#include "emu.h"
#define protected public // the driver sets the processor's registers and runs it instruction by instruction
#define private public
#include "cpu/v810/v810.h"
#undef private
#undef protected

int main(int argc, char **argv) {
  if (argc != 2) return 2;
  std::vector<u8> file;
  FILE *f = fopen(argv[1], "rb");
  if (!f) return 1;
  for (int c = fgetc(f); c != EOF; c = fgetc(f)) file.push_back(c);
  fclose(f);
  size_t at = 256;
  auto word = [&] {
    at += 4;
    return u32(file[at - 4] | file[at - 3] << 8 | file[at - 2] << 16 | u32(file[at - 1]) << 24);
  };
  std::vector<u8> out;
  auto put = [&](u32 v) { for (int k = 0; k < 4; k++) out.push_back(v >> (8 * k)); };
  machine_config config;
  v810_device cpu(config, "cpu", nullptr, 1);
  cpu.device_start();
  u32 *const saved[] = {&cpu.m_reg[64], &cpu.m_reg[37], &cpu.m_reg[32], &cpu.m_reg[33], &cpu.m_reg[34], &cpu.m_reg[35], &cpu.m_reg[36]};
  while (at < file.size()) {
    const u32 code = word(), shift = word(), lines = word(), unsaid = word();
    u8 memory[256];
    for (int k = 0; k < 256; k++) memory[k] = file[(k + shift) & 255];
    cpu.m_reg[0] = 0;
    for (int k = 1; k < 32; k++) cpu.m_reg[k] = word();
    for (u32 *r : saved) *r = word();
    const u32 pc = cpu.m_reg[64];
    const bool strings = (code >> 10 & 63) == 31;
    u32 store[2] = {};
    auto byte = [&](u32 a) -> u32 { return a - pc < 4 ? u8(code >> 8 * (a - pc)) : a >= 0xfffffe00 ? u8(code >> 8 * (a & 3)) : memory[a & 255]; };
    bus_read = [&](int, offs_t a) -> u32 { return byte(a) | byte(a + 1) << 8 | byte(a + 2) << 16 | byte(a + 3) << 24; };
    bus_write = [&](int, offs_t a, u32 d) {
      const int bytes = strings || (code & 0x800) ? 4 : code & 0x400 ? 2 : 1;
      if (!strings) {
        store[0] = a;
        store[1] = d;
      }
      for (int k = 0; k < bytes; k++) memory[(a + k) & 255] = d >> (8 * k);
    };
    cpu.m_irq_state = lines;
    do {
      cpu.m_icount = 1;
      cpu.execute_run();
    } while (strings && cpu.m_reg[64] == pc);
    put(store[0]);
    put(store[1]);
    for (int k = 1; k < 32; k++) put(cpu.m_reg[k]);
    cpu.m_reg[37] &= ~unsaid;
    for (u32 *r : saved) put(*r);
    out.insert(out.end(), memory, memory + 256);
  }
  fwrite(out.data(), 1, out.size(), stdout);
}
