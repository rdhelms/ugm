// MAME's MM75, MM76EL, MM78, MM77LA and MM78LA (src/devices/cpu/pps41, BSD-3-Clause) alone, for the runs of checks/pps41-mame.ts.
// test/pps41.test.ts compiles it at test time with MAME's own sources at the check's revision, fetched then and never stored in
// this repository, and with test/mame-frame/ in place of MAME's framework. This file is UGM's own work (MIT OR Apache-2.0).
//
// Argument: a file that holds each run: the chip (0 to 4), the 128 digits of the RAM, and STEPS times the byte of the program and the
// levels of the pins: PI, DIO1 to DIO8, the other four DIO with INT0, INT1 and DATAI in the bits 4 to 6, and RIO. It writes for each run what the check's
// results hold.

#include "emu.h"
#define protected public // the driver reads the processor's registers and runs it instruction by instruction
#include "cpu/pps41/mm75.h"
#include "cpu/pps41/mm76.h"
#include "cpu/pps41/mm78.h"
#include "cpu/pps41/mm78la.h"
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
    const int chip = run[0];
    machine_config config;
    std::unique_ptr<pps41_base_device> cpu;
    if (chip == 0) cpu = std::make_unique<mm75_device>(config, "cpu", nullptr, 1);
    else if (chip == 1) cpu = std::make_unique<mm76el_device>(config, "cpu", nullptr, 1);
    else if (chip == 2) cpu = std::make_unique<mm78_device>(config, "cpu", nullptr, 1);
    else if (chip == 3) cpu = std::make_unique<mm77la_device>(config, "cpu", nullptr, 1);
    else cpu = std::make_unique<mm78la_device>(config, "cpu", nullptr, 1);
    pps41_base_device &c = *cpu;
    mm78la_device *tone = chip >= 3 ? static_cast<mm78la_device *>(cpu.get()) : nullptr;

    // What MAME's address maps make of a place in the RAM: where its digit is, or nowhere.
    const auto cell = [&](offs_t place) -> int {
      if (chip < 2) return place < 0x30 ? place : -1;
      if (chip == 3 && place >= 0x40) return (place & 0x18) == 0x10 ? place : place & 0x67;
      return place;
    };
    bus_read = [](int, offs_t) -> u32 { return 0; };
    bus_write = [](int, offs_t, u32) {};
    c.device_start();
    for (int k = 0; k < 128; k++) if (cell(k) != k) digits[k] = 0;
    bus_read = [&](int space, offs_t place) -> u32 { return space == AS_DATA ? (cell(place) < 0 ? 15 : digits[cell(place)]) : step[0]; };
    bus_write = [&](int, offs_t place, u32 d) { if (cell(place) >= 0) digits[cell(place)] = d; };
    pla_device array;
    array.outputs = [&](u32 inputs) { return ((inputs + 1) * 0x9E3779B1u >> 3) & (chip < 2 ? 0xFF : chip == 3 ? 0x3FF : 0xFFFFFFF); };
    c.m_opla.set_tag(&array);
    u8 speaker = 0, clock = 0;
    c.m_read_p.f = [&](offs_t) { return step[1]; };
    c.m_read_d.f = [&](offs_t) { return step[2] | (step[3] & 15) << 8; };
    c.m_read_r.f = [&](offs_t) { return step[4]; };
    c.m_read_sdi.f = [&]() { return step[3] >> 6 & 1; };
    c.m_write_ssc.f = [&](int d) { clock = d; };
    c.m_write_spk.f = [&](u8 d) { speaker = d; };
    c.device_reset();
    for (int n = 0; n < STEPS; n++, step += STEP) {
      c.execute_set_input(0, step[3] >> 4 & 1);
      c.execute_set_input(1, step[3] >> 5 & 1);
      c.m_icount = 1;
      c.execute_run();
      const u16 second = c.m_stack_levels == 2 ? c.m_stack[1] : 0;
      out.insert(out.end(), {u8(c.m_pc), u8(c.m_pc >> 8), u8(c.m_stack[0]), u8(c.m_stack[0] >> 8), u8(second), u8(second >> 8), u8(c.m_a | c.m_x << 4),
        u8(c.m_s | c.m_c << 4 | c.m_c_in << 5 | c.m_skip << 6), c.m_b, c.m_ram_addr, u8(c.m_skip_count), u8(c.m_d_output), u8(c.m_d_output >> 8), u8(c.m_r_output), u8(c.m_r_output >> 8),
        u8(c.m_int_ff[0] | c.m_int_ff[1] << 1 | clock << 2 | speaker << 3), u8(tone ? tone->m_tone_freq : 0), u8(tone ? tone->m_tone_count : 0), u8(tone ? tone->m_tone_on | tone->m_ios_state << 1 : 0)});
    }
    out.insert(out.end(), digits, digits + 128);
  }
  fwrite(out.data(), 1, out.size(), stdout);
}
