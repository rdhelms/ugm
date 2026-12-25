// MAME's TMS1000, TMS1100 and TMS1400 (src/devices/cpu/tms1000, BSD-3-Clause) alone, for the runs of checks/tms1000-mame.ts.
// test/tms1000.test.ts compiles it at test time with MAME's own sources at the check's revision, fetched then and never
// stored in this repository, and with test/mame-frame/ in place of MAME's framework. This file is UGM's own work (MIT OR
// Apache-2.0).
//
// Argument: a file that holds each run: the chip (0 to 2), the 256 words of its table, the lower byte first, the 128 digits
// of the RAM, and STEPS times an opcode and the levels of K. It writes for each run what the check's results hold.

#include "emu.h"
#define protected public // the driver reads the processor's registers and runs it clock by clock
#include "cpu/tms1000/tms1400.h"
#undef protected

int main(int argc, char **argv) {
  if (argc != 2) return 2;
  std::vector<u8> file, out;
  FILE *f = fopen(argv[1], "rb");
  if (!f) return 1;
  for (int c = fgetc(f); c != EOF; c = fgetc(f)) file.push_back(c);
  fclose(f);
  const int STEPS = 3000;
  for (size_t at = 0; at < file.size(); at += 1 + 512 + 128 + 2 * STEPS) {
    const u8 *run = &file[at], *table = run + 1, *ram = table + 512, *steps = ram + 128;
    machine_config config;
    std::unique_ptr<tms1000_cpu_device> cpu;
    if (run[0] == 2) cpu = std::make_unique<tms1400_cpu_device>(config, "cpu", nullptr, 1);
    else if (run[0]) cpu = std::make_unique<tms1100_cpu_device>(config, "cpu", nullptr, 1);
    else cpu = std::make_unique<tms1000_cpu_device>(config, "cpu", nullptr, 1);
    std::vector<u8> digits(ram, ram + (run[0] ? 128 : 64));
    int step = -1;
    cpu->m_decode_micro.f = [&](offs_t opcode) { return table[2 * opcode] | table[2 * opcode + 1] << 8; };
    cpu->m_read_k.f = [&](offs_t) { return step < 0 ? 0 : steps[2 * step + 1]; };
    // A read of the ROM ends an instruction and begins the next.
    bus_read = [&](int space, offs_t a) -> u32 {
      if (space == AS_DATA) return a < digits.size() ? digits[a] : 0;
      if (step >= 0) out.insert(out.end(), {u8(a), u8(a >> 8), cpu->m_a, cpu->m_x, cpu->m_y, u8(cpu->m_status | cpu->m_status_latch << 1),
        u8(cpu->m_r), u8(cpu->m_r >> 8), cpu->m_o_index});
      return ++step < STEPS ? steps[2 * step] : 0;
    };
    bus_write = [&](int, offs_t a, u32 d) { digits[a] = d; };
    std::vector<u16> pins(32);
    cpu->set_output_pla(pins.data());
    cpu->device_start();
    cpu->device_reset();
    while (step < STEPS) {
      cpu->m_icount = 1;
      cpu->execute_run();
    }
    digits.resize(128);
    out.insert(out.end(), digits.begin(), digits.end());
  }
  fwrite(out.data(), 1, out.size(), stdout);
}
