// MAME's MB88xx (src/devices/cpu/mb88xx, BSD-3-Clause) alone, for the cases of checks/mb88xx-mame.ts. test/mb88xx.test.ts compiles it at test time with MAME's own sources at the check's revision, fetched then and never stored
// in this repository, and with test/mame-frame/ in place of MAME's framework. This file is UGM's own work (MIT OR Apache-2.0).
//
// Argument: a file that holds the images of checks/mb88xx-mame.ts (program, RAM), then for each case the bytes that its caseBytes gives. It writes for each case what that check's Runner gives for it.

#include "emu.h"
#define protected public // the driver sets the processor's registers and runs it instruction by instruction
#define private public
#include "cpu/mb88xx/mb88xx.h"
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
  std::vector<u8> image(2048), half(256), out, log;
  for (u8 &b : image) b = byte();
  for (u8 &b : half) b = byte();
  machine_config config;
  while (at < file.size()) {
    const int chip = byte(); // 0 the MB8841, 1 the MB8843
    std::unique_ptr<mb88_cpu_device> made;
    if (chip == 1) made.reset(new mb8843_cpu_device(config, "cpu", nullptr, 6));
    else made.reset(new mb8841_cpu_device(config, "cpu", nullptr, 6));
    mb88_cpu_device &cpu = *made;
    const unsigned bytes = chip == 1 ? 1024 : 2048, halves = chip == 1 ? 64 : 128;
    cpu.device_start();
    const u8 steps = byte(), shift = byte();
    std::vector<u8> program(image.begin(), image.begin() + bytes), ram(halves);
    for (unsigned k = 0; k < halves; k++) ram[k] = half[(k + shift) & 255];
    unsigned pc = byte();
    pc |= byte() << 8;
    cpu.m_PC = pc & 63;
    cpu.m_PA = pc >> 6;
    for (u8 *r : {&cpu.m_SI, &cpu.m_A, &cpu.m_X, &cpu.m_Y, &cpu.m_st, &cpu.m_zf, &cpu.m_cf, &cpu.m_vf, &cpu.m_sf, &cpu.m_if, &cpu.m_ctr, &cpu.m_pio, &cpu.m_TH, &cpu.m_TL, &cpu.m_TP, &cpu.m_SB}) *r = byte();
    cpu.m_SBcount = byte();
    cpu.m_pending_interrupt = byte();
    cpu.m_in_irq = byte();
    // UGM keeps a return address as C, Z, ST and 11 bits, MAME as C, Z, ST, two bits that are 0 and 11 bits.
    for (u16 &s : cpu.m_SP) {
      const u16 v = byte();
      const u16 w = v | byte() << 8;
      s = (w >> 11) << 13 | (w & 0x7ff);
    }
    const u8 lines = byte(), k = byte(), low = byte(), high = byte();
    program[pc] = byte();
    program[(pc + 1) & (bytes - 1)] = byte();
    log.clear();
    bus_read = [&](int space, offs_t a) -> u32 { return space == AS_PROGRAM ? program[a & (bytes - 1)] : ram[a & (halves - 1)]; };
    bus_write = [&](int, offs_t a, u32 d) { ram[a & (halves - 1)] = d; };
    cpu.m_read_k.f = [&](offs_t) { return k; };
    cpu.m_read_si.f = [&] { return lines >> 2 & 1; };
    cpu.m_write_o.f = [&](u8 d) { log.insert(log.end(), {1, d}); };
    cpu.m_write_p.f = [&](u8 d) { log.insert(log.end(), {2, d}); };
    for (int p = 0; p < 4; p++) {
      cpu.m_read_r[p].f = [&, p](offs_t) -> u8 { return (low | high << 8) >> (4 * p) & 15; };
      cpu.m_write_r[p].f = [&, p](u8 d) { log.insert(log.end(), {u8(4 + p), d}); };
    }
    int cycles = 0;
    auto shifts = [&](int n) { while (n-- > 0) if ((cpu.m_pio & 0x30) == 0x20) cpu.serial_timer(0); };
    if (steps == 0) cpu.device_reset();
    else {
      cpu.execute_set_input(0, lines & 1);
      cpu.clock_w(lines >> 1 & 1);
    }
    for (int n = 0; n < steps; n++) {
      const u8 op = program[(cpu.m_PA << 6 | cpu.m_PC) & (bytes - 1)];
      const int takes = (op >= 0x3d && op <= 0x3f) || op >> 4 == 6 ? 2 : 1;
      shifts(takes);
      cpu.m_icount = 1;
      cpu.execute_run();
      const int took = 1 - cpu.m_icount;
      shifts(took - takes);
      cycles += took;
    }
    log.resize(6);
    out.insert(out.end(), log.begin(), log.end());
    pc = (cpu.m_PA << 6 | cpu.m_PC) & 0x7ff;
    // A reset leaves MAME's record of the timer's clock line, where UGM's takes the line as it is then.
    out.insert(out.end(), {u8(cycles), u8(pc), u8(pc >> 8), cpu.m_SI, cpu.m_A, cpu.m_X, cpu.m_Y, cpu.m_st, cpu.m_zf, cpu.m_cf, cpu.m_vf, cpu.m_sf, cpu.m_if, steps ? cpu.m_ctr : u8(lines >> 1 & 1), cpu.m_pio, cpu.m_TH,
      cpu.m_TL, cpu.m_TP, cpu.m_SB, u8(std::min<int>(cpu.m_SBcount, 4)), cpu.m_pending_interrupt, u8(cpu.m_in_irq)});
    for (const u16 s : cpu.m_SP) {
      const u16 w = steps ? (s >> 13) << 11 | (s & 0x7ff) : 0;
      out.insert(out.end(), {u8(w), u8(w >> 8)});
    }
    out.insert(out.end(), ram.begin(), ram.end());
  }
  fwrite(out.data(), 1, out.size(), stdout);
}
