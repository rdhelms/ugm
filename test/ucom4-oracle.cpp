// MAME's uPD553, uPD557L and uPD552 (src/devices/cpu/ucom4, BSD-3-Clause) alone, for the runs of checks/ucom4-mame.ts.
// test/ucom4.test.ts compiles it at test time with MAME's own sources at the check's revision, fetched then and never
// stored in this repository, and with test/mame-frame/ in place of MAME's framework. This file is UGM's own work (MIT OR
// Apache-2.0).
//
// Argument: a file that holds each run: the chip (0 to 2), the 128 digits of the RAM, and STEPS times two bytes of the program, the
// levels of the ports A to D, four bits each, and that of the interrupt's pin. It writes for each run what the check's results hold.

#include "emu.h"
#define protected public // the driver reads the processor's registers and runs it instruction by instruction
#include "cpu/ucom4/ucom4.h"
#undef protected

int main(int argc, char **argv) {
  if (argc != 2) return 2;
  std::vector<u8> file, out;
  FILE *f = fopen(argv[1], "rb");
  if (!f) return 1;
  for (int c = fgetc(f); c != EOF; c = fgetc(f)) file.push_back(c);
  fclose(f);
  const int STEPS = 3000, STEP = 5;
  for (size_t at = 0; at < file.size(); at += 1 + 128 + STEP * STEPS) {
    u8 *run = &file[at], *digits = run + 1;
    const u8 *step = digits + 128;
    machine_config config;
    std::unique_ptr<ucom4_cpu_device> cpu;
    if (run[0] == 0) cpu = std::make_unique<upd553_cpu_device>(config, "cpu", nullptr, 1);
    else if (run[0] == 1) cpu = std::make_unique<upd557l_cpu_device>(config, "cpu", nullptr, 1);
    else cpu = std::make_unique<upd552_cpu_device>(config, "cpu", nullptr, 1);

    // Which digits MAME's address maps say are there.
    const auto there = [&](offs_t place) { return place < 0x40 || (run[0] != 2 && (place < 0x50 || place >= 0x70)); };
    for (int k = 0; k < 128; k++) if (!there(k)) digits[k] = 0;
    int reads = 0;
    bus_read = [&](int space, offs_t place) -> u32 { return space == AS_DATA ? digits[place] : step[reads++]; };
    bus_write = [&](int, offs_t place, u32 d) { if (there(place)) digits[place] = d; };
    cpu->m_read_a.f = [&](offs_t) { return step[2] & 15; };
    cpu->m_read_b.f = [&](offs_t) { return step[2] >> 4; };
    cpu->m_read_c.f = [&](offs_t) { return step[3] & 15; };
    cpu->m_read_d.f = [&](offs_t) { return step[3] >> 4; };
    cpu->device_start();
    cpu->device_reset();
    s64 left = -1; // clocks until the timer is due
    for (int n = 0; n < STEPS; n++, step += STEP) {
      cpu->execute_set_input(0, step[4]);
      if (left == 0) { cpu->simple_timer_cb(0); left = -1; }
      reads = 0;
      cpu->m_icount = 1;
      cpu->m_timer->set = attotime::never;
      cpu->execute_run();
      const ucom4_cpu_device &c = *cpu;
      const int cycles = 1 - c.m_icount;
      if (left >= 0 && (left -= 4 * cycles) < 0) cpu->simple_timer_cb(0); // it was due while the instruction ran
      if (c.m_timer->set.ticks >= 0) left = c.m_timer->set.ticks;
      u32 ports = 0;
      for (int k = 2; k <= 8; k++) ports |= c.m_port_out[k] << 4 * (k - 2);
      out.insert(out.end(), {u8(c.m_pc), u8(c.m_pc >> 8), u8(c.m_stack[0]), u8(c.m_stack[0] >> 8), u8(c.m_acc | c.m_dpl << 4),
        u8(c.m_dph | c.m_carry_f << 4 | c.m_carry_s_f << 5 | c.m_timer_f << 6 | c.m_int_f << 7), u8(c.m_inte_f | c.m_skip << 1), u8(cycles), u8(ports), u8(ports >> 8), u8(ports >> 16), u8(ports >> 24)});
    }
    out.insert(out.end(), digits, digits + 128);
  }
  fwrite(out.data(), 1, out.size(), stdout);
}
