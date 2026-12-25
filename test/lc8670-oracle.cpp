// MAME's LC8670 (src/devices/cpu/lc8670, BSD-3-Clause) alone, for the instructions of checks/lc8670-mame.ts.
// test/lc8670.test.ts compiles it at test time with MAME's own sources at the check's revision, fetched then and never
// stored in this repository, and with test/mame-frame/ in place of MAME's framework. This file is UGM's own work (MIT OR
// Apache-2.0).
//
// Arguments: the number of instructions in a unit, and a file that holds for each round the ROM (64 KiB), the flash memory
// (128 KiB) and for each of 16 units the RAM (512 bytes), the display's memory (198) and the instructions, each PC (the
// lower byte first), ACC, PSW, B, C, TRL, TRH, SP, EXT, XBNK, FPR, the cell of the RAM that is given a byte (the lower
// byte first), that byte, and what of PSW is compared. It writes for each unit what the check's results hold.

#include "emu.h"
#define protected public // the driver sets and reads the processor's registers and runs it instruction by instruction
#define private public
#include "cpu/lc8670/lc8670.h"
#undef protected
#undef private

static void set_parity(u8 *r) { r[1] = (r[1] & 0xfe) | (__builtin_popcount(r[0]) & 1); }

int main(int argc, char **argv) {
  if (argc != 3) return 2;
  const int STEPS = atoi(argv[1]);
  std::vector<u8> file, out;
  FILE *f = fopen(argv[2], "rb");
  if (!f) return 1;
  for (int c = fgetc(f); c != EOF; c = fgetc(f)) file.push_back(c);
  fclose(f);
  machine_config config;
  lc8670_cpu_device cpu(config, "cpu", nullptr, 1);
  const u8 *program[3];
  int page = 0;
  cpu.m_bankswitch_func.f = [&](u8 d) { page = d; };
  bus_read = [&](int space, offs_t a) -> u32 {
    if (space == AS_PROGRAM) return program[page][a & 0xffff];
    if (space == AS_IO) return a == LC8670_PORT3 ? 0xff : 0;
    return a < 0x100 ? cpu.mram_r(a) : a < 0x180 ? cpu.regs_r(a - 0x100) : cpu.xram_r(a - 0x180);
  };
  bus_write = [&](int space, offs_t a, u32 d) {
    if (space != AS_DATA) return;
    if (a < 0x100) cpu.mram_w(a, d);
    else if (a < 0x180) cpu.regs_w(a - 0x100, d);
    else cpu.xram_w(a - 0x180, d);
  };
  cpu.device_start();
  for (size_t at = 0; at < file.size();) {
    program[0] = &file[at];
    program[1] = &file[at + 0x10000];
    program[2] = &file[at + 0x20000];
    at += 0x30000;
    for (int unit = 0; unit < 16; unit++) {
      cpu.device_reset();
      memcpy(cpu.m_mram, &file[at], 512);
      memcpy(cpu.m_xram, &file[at + 512], 0xc6);
      at += 512 + 0xc6;
      for (int k = 0; k < STEPS; k++, at += 16) {
        const u8 *step = &file[at];
        memset(cpu.m_sfr, 0, 0x80);
        memcpy(cpu.m_sfr, step + 2, 7);
        cpu.m_sfr[0x0d] = step[9];
        cpu.m_sfr[0x25] = step[10];
        cpu.m_sfr[0x54] = step[11];
        set_parity(cpu.m_sfr);
        cpu.m_mram[step[12] | step[13] << 8] = step[14];
        cpu.m_pc = step[0] | step[1] << 8;
        page = 0;
        const u8 opcode = program[0][cpu.m_pc];
        cpu.m_icount = 1;
        cpu.execute_run();
        set_parity(cpu.m_sfr);
        const u8 *r = cpu.m_sfr;
        const int cycles = 1 - cpu.m_icount + ((opcode & 0xfe) == 0x22); // see the check
        out.insert(out.end(), {u8(cpu.m_pc), u8(cpu.m_pc >> 8), r[0], u8(r[1] & step[15]), r[2], r[3], r[4], r[5], r[6], u8(cycles), u8(opcode == 0x21 ? page : 0)});
      }
      out.insert(out.end(), cpu.m_mram, cpu.m_mram + 512);
      out.insert(out.end(), cpu.m_xram, cpu.m_xram + 0xc6);
    }
  }
  fwrite(out.data(), 1, out.size(), stdout);
}
