// MAME's MCS-51 (src/devices/cpu/mcs51, BSD-3-Clause) alone, for the cases of checks/i8051-mame.ts. test/i8051.test.ts
// compiles it at test time with MAME's own sources at the check's revision, fetched then and never stored in this
// repository, and with test/mame-frame/ in place of MAME's framework. This file is UGM's own work (MIT OR Apache-2.0).
//
// Argument: a file that holds the images of checks/i8051-mame.ts (program memory, memory outside, RAM), then for each
// case the bytes that its caseBytes gives. It writes for each case what that check's Runner gives for it.

#include "emu.h"
#define protected public // the driver sets the processor's registers and runs one instruction
#define private public
#include "cpu/mcs51/mcs51.h"
#undef private
#undef protected

static const u8 ADDRESSES[] = {0x80, 0x81, 0x87, 0x88, 0x89, 0x8a, 0x8b, 0x8c, 0x8d, 0x90, 0x98, 0x99, 0xa0, 0xa8, 0xb0, 0xb8,
  0xe0, 0xf0, 0xd0, 0x82, 0x83};

int main(int argc, char **argv) {
  if (argc != 2) return 2;
  std::vector<u8> file;
  FILE *f = fopen(argv[1], "rb");
  if (!f) return 1;
  for (int c = fgetc(f); c != EOF; c = fgetc(f)) file.push_back(c);
  fclose(f);
  size_t at = 0;
  auto byte = [&] { return file[at++]; };
  std::vector<u8> program(0x1000), outside(256), image(256), ram(256), away(256), special(256), out;
  for (u8 &b : program) b = byte();
  for (u8 &b : outside) b = byte();
  for (u8 &b : image) b = byte();
  machine_config config;
  while (at < file.size()) {
    i8751_device made(config, "cpu", nullptr, 12);
    mcs51_cpu_device &cpu = made;
    cpu.m_scratchpad.m_bytes = ram.data();
    cpu.m_sfr_ram.m_bytes = special.data();
    std::vector<u8> code = program;
    u8 access[4] = {};
    bus_read = [&](int space, offs_t a) -> u32 {
      if (space == AS_PROGRAM) return code[a & 0xfff];
      if (space == AS_DATA) return a & 0x100 ? special[a & 0xff] : a & 0x80 ? 0xff : ram[a]; // nothing is at 80 to FF
      access[0] = 1; access[1] = a; access[2] = a >> 8; access[3] = away[a & 0xff];
      return away[a & 0xff];
    };
    bus_write = [&](int space, offs_t a, u32 d) {
      if (space == AS_DATA) {
        if (a & 0x100) special[a & 0xff] = d; else if (!(a & 0x80)) ram[a] = d;
        return;
      }
      access[0] = 2; access[1] = a; access[2] = a >> 8; access[3] = d;
      away[a & 0xff] = d;
    };
    cpu.device_start();
    cpu.device_reset();
    const u8 reset = byte();
    const u16 pc = byte() | byte() << 8;
    const u8 shift = byte();
    for (int k = 0; k < 256; k++) {
      ram[k] = image[(k + shift) & 255];
      away[k] = outside[(k + shift) & 255];
    }
    const u8 r0 = byte(), r1 = byte();
    for (u8 a : ADDRESSES) special[a] = byte();
    ram[special[0xd0] & 0x18] = r0;
    ram[(special[0xd0] & 0x18) + 1] = r1;
    cpu.update_irq_prio(special[0xb8], 0);
    cpu.m_recalc_parity = 1;
    cpu.m_irq_active = byte();
    cpu.m_cur_irq_prio = cpu.m_irq_active & 2 ? 1 : cpu.m_irq_active & 1 ? 0 : -1;
    cpu.m_last_line_state = byte();
    const u8 lines = byte();
    u8 pins[4];
    for (int k = 0; k < 4; k++) {
      pins[k] = byte();
      cpu.m_port_in_cb[k].f = [&pins, k](offs_t) { return pins[k]; };
    }
    for (int k = 0; k < 3; k++) code[(pc + k) & 0xfff] = byte();
    cpu.m_pc = pc;
    for (int k = 0; k < 4; k++)
      if ((lines ^ cpu.m_last_line_state) >> k & 1) cpu.execute_set_input((int[]){MCS51_INT0_LINE, MCS51_INT1_LINE, MCS51_T0_LINE, MCS51_T1_LINE}[k], lines >> k & 1);
    int cycles = 0;
    if (reset) {
      cpu.device_reset();
    } else {
      // What MAME's execute_run does for an instruction; it would take an interrupt that waits already before it.
      const u8 opcode = code[pc & 0xfff];
      cpu.m_ppc = cpu.m_pc;
      cpu.m_pc++;
      cpu.m_inst_cycles = cycles = cpu.mcs51_cycles[opcode];
      cpu.execute_op(opcode);
      cpu.burn_cycles(cycles);
      if ((opcode & 0xe0) == 0x20 && (opcode & 15) > 3) special[0xd0] &= ~4; // OV of ADD and ADDC, which is not compared
    }
    if (cpu.m_recalc_parity) cpu.set_parity();
    out.insert(out.end(), access, access + 4);
    out.insert(out.end(), {u8(cycles), u8(cpu.m_pc), u8(cpu.m_pc >> 8), 0});
    for (u8 a : ADDRESSES) out.push_back(special[a]);
    out.push_back(cpu.m_irq_active);
    out.insert(out.end(), ram.begin(), ram.begin() + 128);
  }
  fwrite(out.data(), 1, out.size(), stdout);
}
