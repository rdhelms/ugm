// MAME's PIC1655 and PIC1650 (src/devices/cpu/pic16c5x, BSD-3-Clause) alone, for the runs of checks/pic1650-mame.ts.
// test/pic1650.test.ts compiles it at test time with MAME's own sources at the check's revision, fetched then and never stored
// in this repository, and with test/mame-frame/ in place of MAME's framework. This file is UGM's own work (MIT OR Apache-2.0).
//
// Argument: a file that holds each run: the chip (0 or 1), the 32 registers of the RAM, and STEPS times the instruction, low byte first, the
// levels of the ports' pins, and in which of its cycles RTCC falls (bit 0: the first). It writes for each run what the check's
// results hold.
//
// In one thing MAME's is not compared, and the driver does here what machines/pic1650 does: the upper five bits of F3 are 1 from the
// start, as they are in MAME's once the program has written F3.

#include "emu.h"
#define protected public // the driver reads the processor's registers and runs it instruction by instruction
#define private public
#include "cpu/pic16c5x/pic16c5x.h"
#undef protected
#undef private

int main(int argc, char **argv) {
  if (argc != 2) return 2;
  std::vector<u8> file, out;
  FILE *f = fopen(argv[1], "rb");
  if (!f) return 1;
  for (int c = fgetc(f); c != EOF; c = fgetc(f)) file.push_back(c);
  fclose(f);
  const int STEPS = 2000, STEP = 7;
  for (size_t at = 0; at < file.size(); at += 1 + 32 + STEP * STEPS) {
    u8 *run = &file[at], *ram = run + 1;
    const u8 *step = ram + 32;
    machine_config config;
    std::unique_ptr<pic16c5x_device> cpu;
    if (run[0] == 0) cpu = std::make_unique<pic1655_device>(config, "cpu", nullptr, 1);
    else cpu = std::make_unique<pic1650_device>(config, "cpu", nullptr, 1);
    pic16c5x_device &c = *cpu;
    const offs_t first = run[0] == 0 ? 8 : 9; // the RAM's first place, as MAME's address maps say
    for (offs_t k = 0; k < first; k++) ram[k] = 0;
    bool wrote = false;
    bus_read = [&](int space, offs_t place) -> u32 {
      if (space == AS_PROGRAM) return step[0] | step[1] << 8;
      switch (place) {
        case 0: return 0;
        case 1: return c.tmr0_r();
        case 2: return c.pcl_r();
        case 3: return c.status_r();
        case 4: return c.fsr_r();
        case 5: return c.porta_r();
        case 6: return c.portb_r();
        case 7: return c.portc_r();
        default: return place < first ? c.portd_r() : ram[place];
      }
    };
    bus_write = [&](int, offs_t place, u32 d) {
      switch (place) {
        case 0: break;
        case 1: wrote = true; c.tmr0_w(d); break;
        case 2: c.pcl_w(d); break;
        case 3: c.status_w(d); break;
        case 4: c.fsr_w(d); break;
        case 5: if (first == 9) c.porta_w(d); break;
        case 6: c.portb_w(d); break;
        case 7: c.portc_w(d); break;
        default: if (place < first) c.portd_w(d); else ram[place] = d;
      }
    };
    for (int k = 0; k < 4; k++) c.m_read_port[k].f = [&, k](offs_t) { return step[2 + k]; };
    c.device_start();
    c.device_reset();
    c.m_STATUS |= 0xF8;
    for (int n = 0; n < STEPS; n++, step += STEP) {
      // MAME counts at the end of an instruction what fell in it, so the falls of its later cycles are counted one by one.
      c.m_icount = 1;
      c.m_count_cycles = step[6] & 1;
      wrote = false;
      c.execute_run();
      const int cycles = c.m_inst_cycles;
      c.m_inst_cycles = 1;
      for (int k = 1; k < cycles && !wrote; k++) if (step[6] >> k & 1) c.update_timer(1);
      out.insert(out.end(), {u8(c.m_PC), u8(c.m_PC >> 8), u8(c.m_STACK[1]), u8(c.m_STACK[1] >> 8), u8(c.m_STACK[0]), u8(c.m_STACK[0] >> 8),
        c.m_W, c.m_STATUS, c.m_FSR, c.m_TMR0, c.m_port_data[0], c.m_port_data[1], c.m_port_data[2], c.m_port_data[3], u8(cycles)});
    }
    out.insert(out.end(), ram, ram + 32);
  }
  fwrite(out.data(), 1, out.size(), stdout);
}
