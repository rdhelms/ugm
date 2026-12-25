// MAME's MCS-48 (src/devices/cpu/mcs48, BSD-3-Clause) alone, for the cases of checks/i8048-mame.ts. test/i8048.test.ts
// compiles it at test time with MAME's own sources at the check's revision, fetched then and never stored in this
// repository, and with test/mame-frame/ in place of MAME's framework. This file is UGM's own work (MIT OR Apache-2.0).
//
// Argument: a file that holds the images of checks/i8048-mame.ts (program memory, memory outside, RAM), then for each
// case the bytes that its caseBytes gives. It writes for each case what that check's Runner gives for it.

#include "emu.h"
#define protected public // the driver sets the processor's registers and runs it instruction by instruction
#define private public
#include "cpu/mcs48/mcs48.h"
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
  std::vector<u8> program(0x1000), outside(256), image(256), ram(256), away(256), out, log;
  for (u8 &b : program) b = byte();
  for (u8 &b : outside) b = byte();
  for (u8 &b : image) b = byte();
  machine_config config;
  while (at < file.size()) {
    const int chip = byte(); // 0 the 8048, 1 the 8050, 2 the 8742
    std::unique_ptr<mcs48_cpu_device> made;
    if (chip == 1) made.reset(new i8050_device(config, "cpu", nullptr, 1));
    else if (chip == 2) made.reset(new i8742_device(config, "cpu", nullptr, 1));
    else made.reset(new i8048_device(config, "cpu", nullptr, 1));
    mcs48_cpu_device &cpu = *made;
    const u8 mask = chip == 1 ? 255 : chip == 2 ? 127 : 63;
    cpu.m_dataptr.m_bytes = ram.data();
    cpu.device_start();
    cpu.m_sts = 0; // which only a reset clears
    const u8 steps = byte(), shift = byte();
    for (int k = 0; k < 256; k++) {
      ram[k] = image[(k + shift) & 255];
      away[k] = outside[(k + shift) & 255];
    }
    cpu.m_pc = byte();
    cpu.m_pc |= byte() << 8;
    const u16 from = cpu.m_pc;
    const u8 lines = byte();
    cpu.m_a = byte();
    cpu.m_psw = byte();
    cpu.m_f1 = byte();
    cpu.m_a11 = byte() ? 0x800 : 0;
    cpu.m_p1 = byte();
    cpu.m_p2 = byte();
    u8 latch = byte();
    cpu.m_timer = byte();
    cpu.m_prescaler = byte();
    cpu.m_t1_history = byte();
    cpu.m_timecount_enabled = byte();
    cpu.m_irq_in_progress = byte();
    cpu.m_timer_overflow = byte();
    cpu.m_timer_flag = byte();
    cpu.m_tirq_enabled = byte();
    cpu.m_xirq_enabled = byte();
    const u8 bus = byte(), p1 = byte(), p2 = byte();
    std::vector<std::pair<u16, u8>> undo;
    for (int k = 0; k < 2; k++) {
      const u16 a = (from & 0x800) | ((from + k) & 0x7ff);
      undo.push_back({a, program[a]});
      program[a] = byte();
    }
    u8 master[8] = {};
    if (chip == 2) for (u8 &b : master) b = byte();
    log.clear();
    bus_read = [&](int space, offs_t a) -> u32 {
      if (space == AS_PROGRAM) return program[a];
      if (space == AS_DATA) return ram[a & mask];
      log.insert(log.end(), {1, u8(a), away[a]});
      return away[a];
    };
    bus_write = [&](int space, offs_t a, u32 d) {
      if (space == AS_DATA) { ram[a & mask] = d; return; }
      log.insert(log.end(), {2, u8(a), u8(d)});
      away[a] = d;
    };
    // ORL and ANL on BUS read the latch, which this device leaves to whatever is on BUS.
    cpu.m_bus_in_cb.f = [&](offs_t) -> u8 { return (program[cpu.m_prevpc] & 0xef) == 0x88 ? latch : bus; };
    cpu.m_bus_out_cb.f = [&](u8 d) { latch = d; };
    cpu.m_port_in_cb[0].f = [&](offs_t) { return p1; };
    cpu.m_port_in_cb[1].f = [&](offs_t) { return p2; };
    cpu.m_test_in_cb[0].f = [&] { return lines >> 1 & 1; };
    cpu.m_test_in_cb[1].f = [&] { return lines >> 2 & 1; };
    cpu.m_prog_out_cb.f = [&](int v) {
      if (!v) log.insert(log.end(), {3, u8(cpu.m_p2 & 15), 0});
      else if (log[log.size() - 2] & 12) log.back() = cpu.m_p2 & 15;
    };
    cpu.update_regptr();
    cpu.execute_set_input(MCS48_INPUT_IRQ, lines & 1);
    u8 answer = 0;
    if (chip == 2) {
      auto &upi = static_cast<upi41_cpu_device &>(cpu);
      cpu.m_dbbo = latch;
      cpu.m_dbbi = master[0];
      cpu.m_sts = master[1] << 1 | master[2] | master[3] << 4;
      cpu.m_flags_enabled = master[4] & 1;
      cpu.m_dma_enabled = master[4] >> 1;
      if (master[5] == 1) answer = upi.upi41_master_r(master[6]);
      if (master[5] == 2) upi.master_callback(master[6] << 8 | master[7]);
    }
    int cycles = 0;
    if (lines & 8) {
      cpu.device_reset();
      latch = 0xff;
    } else for (int k = 0; k < steps; k++) {
      cpu.m_icount = 1;
      cpu.execute_run();
      cycles += 1 - cpu.m_icount;
    }
    if (chip == 2) latch = cpu.m_dbbo;
    log.resize(9);
    out.insert(out.end(), log.begin(), log.end());
    out.insert(out.end(), {u8(cycles), u8(cpu.m_pc), u8(cpu.m_pc >> 8), cpu.m_a, u8(cpu.m_psw | 8), cpu.m_f1, u8(cpu.m_a11 >> 11),
      cpu.m_p1, cpu.m_p2, latch, cpu.m_timer, cpu.m_prescaler, u8(cpu.m_t1_history & 1), cpu.m_timecount_enabled,
      cpu.m_irq_in_progress, cpu.m_timer_overflow, cpu.m_timer_flag, cpu.m_tirq_enabled, cpu.m_xirq_enabled});
    out.insert(out.end(), ram.begin(), ram.begin() + mask + 1);
    if (chip == 2)
      out.insert(out.end(), {answer, static_cast<upi41_cpu_device &>(cpu).upi41_master_r(1), cpu.m_dbbi});
    for (auto u = undo.rbegin(); u != undo.rend(); ++u) program[u->first] = u->second;
  }
  fwrite(out.data(), 1, out.size(), stdout);
}
