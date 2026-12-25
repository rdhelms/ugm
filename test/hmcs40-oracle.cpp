// MAME's HD38750, HD38800 and HD38820 (src/devices/cpu/hmcs40, BSD-3-Clause) alone, for the runs of checks/hmcs40-mame.ts.
// test/hmcs40.test.ts compiles it at test time with MAME's own sources at the check's revision, fetched then and never
// stored in this repository, and with test/mame-frame/ in place of MAME's framework. This file is UGM's own work (MIT OR
// Apache-2.0).
//
// Argument: a file that holds each run: the chip (0 to 2), the 160 digits of the RAM, and STEPS times the opcode and the word
// where P looks, two bytes each, the levels of the pins R, four bytes, and D, two, the lower byte first, and those of INT0 and INT1.
// It writes for each run what the check's results hold.

#include "emu.h"
#define protected public // the driver reads the processor's registers and runs it instruction by instruction
#include "cpu/hmcs40/hmcs40.h"
#undef protected

int main(int argc, char **argv) {
  if (argc != 2) return 2;
  std::vector<u8> file, out;
  FILE *f = fopen(argv[1], "rb");
  if (!f) return 1;
  for (int c = fgetc(f); c != EOF; c = fgetc(f)) file.push_back(c);
  fclose(f);
  const int STEPS = 3000, STEP = 11;
  for (size_t at = 0; at < file.size(); at += 1 + 160 + STEP * STEPS) {
    u8 *run = &file[at], *digits = run + 1;
    const u8 *step = digits + 160;
    machine_config config;
    std::unique_ptr<hmcs40_cpu_device> cpu;
    if (run[0] == 0) cpu = std::make_unique<hd38750_device>(config, "cpu", nullptr, 1);
    else if (run[0] == 1) cpu = std::make_unique<hd38800_device>(config, "cpu", nullptr, 1);
    else cpu = std::make_unique<hd38820_device>(config, "cpu", nullptr, 1);
    if (run[0] == 0) std::fill(digits + 80, digits + 160, 0);

    // The places of the data that MAME's address maps say are one.
    const auto cell = [&](offs_t place) -> u8 & {
      if (run[0] == 0) return digits[place >= 0x40 ? 0x40 | (place & 15) : place];
      return digits[place >= 0x80 ? 0x80 | (place >> 2 & 0x10) | (place & 15) : place];
    };
    int reads = 0;
    bus_read = [&](int space, offs_t place) -> u32 {
      if (space == AS_DATA) return cell(place);
      const u8 *word = step + 2 * reads++;
      return word[0] | word[1] << 8;
    };
    bus_write = [&](int, offs_t place, u32 d) { cell(place) = d; };
    for (int k = 0; k < 8; k++) cpu->m_read_r[k].f = [&, k](offs_t) { return step[4 + (k >> 1)] >> 4 * (k & 1) & 15; };
    cpu->m_read_d.f = [&](offs_t) { return step[8] | step[9] << 8; };
    cpu->device_start();
    cpu->device_reset();
    for (int n = 0; n < STEPS; n++, step += STEP) {
      cpu->execute_set_input(0, step[10] & 1);
      cpu->execute_set_input(1, step[10] >> 1);
      reads = 0;
      cpu->m_icount = 1;
      cpu->execute_run();
      const hmcs40_cpu_device &c = *cpu;
      out.insert(out.end(), {u8(c.m_pc), u8(c.m_pc >> 8), u8(c.m_stack[0]), u8(c.m_stack[0] >> 8), u8(c.m_a | c.m_b << 4), u8(c.m_x | c.m_spx << 4), u8(c.m_y | c.m_spy << 4),
        u8(c.m_s | c.m_c << 1 | c.m_cf << 2 | c.m_ie << 3 | c.m_iri << 4 | c.m_irt << 5 | c.m_if[0] << 6 | c.m_if[1] << 7), u8(c.m_tf | c.m_tc << 4), c.m_prescaler, u8(1 - c.m_icount),
        u8(c.m_r[0] | c.m_r[1] << 4), u8(c.m_r[2] | c.m_r[3] << 4), u8(c.m_r[4] | c.m_r[5] << 4), u8(c.m_r[6] | c.m_r[7] << 4), u8(c.m_d), u8(c.m_d >> 8)});
    }
    out.insert(out.end(), digits, digits + 160);
  }
  fwrite(out.data(), 1, out.size(), stdout);
}
