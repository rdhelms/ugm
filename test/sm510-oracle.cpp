// MAME's SM510, SM511, SM512 and SM5A (src/devices/cpu/sm510, BSD-3-Clause) alone, for the runs of checks/sm510-mame.ts.
// test/sm510.test.ts compiles it at test time with MAME's own sources at the check's revision, fetched then and never
// stored in this repository, and with test/mame-frame/ in place of MAME's framework. This file is UGM's own work (MIT OR
// Apache-2.0).
//
// Argument: a file that holds each run: the chip (0 to 3), whether its pins R are its register, the 128 digits of the RAM, the
// 256 bytes of the melody ROM, and STEPS times two bytes of the program and the levels of the pins. It writes for each run
// what the check's results hold.

#include "emu.h"
#define protected public // the driver reads the processor's registers and runs it instruction by instruction
#include "cpu/sm510/sm510.h"
#include "cpu/sm510/sm511.h"
#include "cpu/sm510/sm5a.h"
#undef protected

int main(int argc, char **argv) {
  if (argc != 2) return 2;
  std::vector<u8> file, out;
  FILE *f = fopen(argv[1], "rb");
  if (!f) return 1;
  for (int c = fgetc(f); c != EOF; c = fgetc(f)) file.push_back(c);
  fclose(f);
  const int STEPS = 3000;
  for (size_t at = 0; at < file.size(); at += 2 + 128 + 256 + 3 * STEPS) {
    u8 *run = &file[at], *digits = run + 2, *melody = digits + 128, *steps = melody + 256;
    const int model = run[0];
    machine_config config;
    std::unique_ptr<sm510_base_device> cpu;
    if (model == 0) cpu = std::make_unique<sm510_device>(config, "cpu", nullptr);
    else if (model == 1) cpu = std::make_unique<sm511_device>(config, "cpu", nullptr);
    else if (model == 2) cpu = std::make_unique<sm512_device>(config, "cpu", nullptr);
    else cpu = std::make_unique<sm5a_device>(config, "cpu", nullptr);
    sm5a_device *a = model == 3 ? static_cast<sm5a_device *>(cpu.get()) : nullptr;
    cpu->set_r_mask_option(model == 0 && !run[1] ? 2 : sm510_base_device::RMASK_DIRECT);
    if (model < 3) {
      cpu->m_lcd_ram_a.m_bytes = digits + 0x60;
      cpu->m_lcd_ram_b.m_bytes = digits + 0x70;
      if (model == 2) cpu->m_lcd_ram_c.m_bytes = digits + 0x50;
    }
    if (model == 1 || model == 2) cpu->m_melody_rom.m_bytes = melody;

    const u8 *step = steps;
    int pins = 0, s = 0, r = 0, reads = 0;
    const auto pass = [&](int ticks) { while (ticks-- > 0) cpu->div_timer_cb(0); };
    const auto cell = [&](offs_t place) { return model < 3 ? place : place >= 0x40 ? 0x40 | std::min(place & 15, 12u) : (place & 0x30) | std::min(place & 15, 12u); };
    // The second byte that an instruction reads comes a machine cycle after the first. MAME's address map gives 0 where the SM510 has no ROM.
    bus_read = [&](int space, offs_t place) -> u32 {
      if (space == AS_DATA) return digits[cell(place)];
      if (reads++ == 1) pass(cpu->m_clk_div);
      return model == 0 && (place & 0x3ff) >= 0x2c0 ? 0 : step[reads - 1];
    };
    bus_write = [&](int, offs_t place, u32 d) { digits[cell(place)] = d; };
    u16 lines[64] = {};
    cpu->m_write_segs.at = [&](offs_t place, u16 d) { lines[place] = d; };
    cpu->m_read_k.f = [&](offs_t) { return pins & 15; };
    cpu->m_read_ba.f = [&] { return pins >> 4 & 1; };
    cpu->m_read_b.f = [&] { return pins >> 5 & 1; };
    cpu->m_write_s.f = [&](u8 d) { s = d; };
    cpu->m_write_r.f = [&](u8 d) { r = d; };
    cpu->device_start();
    cpu->device_reset();
    for (int n = 0; n < STEPS; n++, step += 3) {
      pins = step[2];
      cpu->m_ext_wakeup = (pins & 15) != 0;
      pass(1);
      if (cpu->m_halt) {
        if (cpu->m_ext_wakeup || cpu->m_gamma) cpu->do_interrupt();
      } else {
        reads = 0;
        cpu->m_icount = 1;
        cpu->execute_run();
      }
      pass(cpu->m_clk_div - 1);
      cpu->lcd_update();
      const int asked = n & 15;
      u16 segments = 0;
      if (a) {
        if (asked < 9) for (int k = 0; k < 8; k++) segments |= (lines[asked << 1 | (k & 1)] >> (k >> 1) & 1) << k;
      } else {
        for (int k = 0; k < 16; k++) segments |= (lines[k] >> asked & 1) << k;
      }
      const u32 stack = cpu->m_stack[0] | (a ? 0 : cpu->m_stack[1] << 12);
      const u8 flags = cpu->m_c | cpu->m_skip << 1 | cpu->m_halt << 2 | cpu->m_gamma << 3 | (a ? a->m_rsub << 4 | a->m_cb << 5 | a->m_mx << 6 : cpu->m_bc << 4);
      out.insert(out.end(), {u8(cpu->m_pc), u8(cpu->m_pc >> 8), u8(stack), u8(stack >> 8), u8(stack >> 16), u8(cpu->m_acc | cpu->m_bl << 4), u8(cpu->m_bm | cpu->m_bp << 4), flags,
        u8(s), u8(r), u8(cpu->m_div), u8(cpu->m_div >> 8), u8(segments), u8(segments >> 8)});
    }
    for (int k = 0; k < 128; k++) out.push_back(digits[cell(k)]);
  }
  fwrite(out.data(), 1, out.size(), stdout);
}
