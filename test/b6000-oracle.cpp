// MAME's B6000 and B6100 (src/devices/cpu/rw5000, BSD-3-Clause) alone, for the runs of checks/b6000-mame.ts. test/b6000.test.ts
// compiles it at test time with MAME's own sources at the check's revision, fetched then and never stored in this
// repository, and with test/mame-frame/ in place of MAME's framework. This file is UGM's own work (MIT OR Apache-2.0).
//
// Argument: a file that holds each run: the chip (0 or 1), the 64 digits of the RAM, and STEPS times the byte of the program and the
// levels of the pins KB and DIN, four bits each. It writes for each run what the check's results hold.

#include "emu.h"
#define protected public // the driver reads the processor's registers and runs it instruction by instruction
#include "cpu/rw5000/b6000.h"
#include "cpu/rw5000/b6100.h"
#undef protected

int main(int argc, char **argv) {
  if (argc != 2) return 2;
  std::vector<u8> file, out;
  FILE *f = fopen(argv[1], "rb");
  if (!f) return 1;
  for (int c = fgetc(f); c != EOF; c = fgetc(f)) file.push_back(c);
  fclose(f);
  const int STEPS = 3000, STEP = 2;
  for (size_t at = 0; at < file.size(); at += 1 + 64 + STEP * STEPS) {
    u8 *run = &file[at], *digits = run + 1;
    const u8 *step = digits + 64;
    machine_config config;
    std::unique_ptr<b6000_cpu_device> cpu;
    if (run[0] == 0) cpu = std::make_unique<b6000_cpu_device>(config, "cpu", nullptr, 1);
    else cpu = std::make_unique<b6100_cpu_device>(config, "cpu", nullptr, 1);

    // Which digits MAME's address maps say are there.
    const auto there = [&](offs_t place) { return (place & 15) < (run[0] == 0 && place >= 16 ? 11 : 12); };
    for (int k = 0; k < 64; k++) if (!there(k)) digits[k] = 0;
    u16 strobe = 0;
    u8 speaker = 0;
    bus_read = [&](int space, offs_t place) -> u32 { return space == AS_DATA ? digits[place] : step[0]; };
    bus_write = [&](int, offs_t place, u32 d) { if (there(place)) digits[place] = d; };
    cpu->m_read_kb.f = [&](offs_t) { return step[1] & 15; };
    cpu->m_read_din.f = [&](offs_t) { return step[1] >> 4; };
    cpu->m_write_str.f = [&](u16 d) { strobe = d; };
    cpu->m_write_spk.f = [&](int d) { speaker = d; };
    cpu->device_start();
    cpu->device_reset();
    for (int n = 0; n < STEPS; n++, step += STEP) {
      cpu->m_icount = 1;
      cpu->execute_run();
      const b6000_cpu_device &c = *cpu;
      out.insert(out.end(), {u8(c.m_pc), u8(c.m_pc >> 8 | c.m_sr << 2 | c.m_skip << 3 | c.m_c << 4 | speaker << 5), u8(c.m_s), u8(c.m_s >> 8 | c.m_a << 4), u8(c.m_bl | c.m_bu << 4), c.m_ram_addr,
        u8(strobe), u8(strobe >> 8), u8(c.m_seg), u8(c.m_seg >> 8)});
    }
    out.insert(out.end(), digits, digits + 64);
  }
  fwrite(out.data(), 1, out.size(), stdout);
}
