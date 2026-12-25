// MAME's COP410, COP420 and COP444L (src/devices/cpu/cop400, BSD-3-Clause) alone, for the runs of checks/cop400-mame.ts.
// test/cop400.test.ts compiles it at test time with MAME's own sources at the check's revision, fetched then and never stored in
// this repository, and with test/mame-frame/ in place of MAME's framework. This file is UGM's own work (MIT OR Apache-2.0).
//
// Argument: a file that holds each run: the chip (0 to 2), the 128 digits of the RAM, and STEPS times the byte of the program
// and the levels of the pins: L, G with SI in bit 4, and IN with CKO in bit 4. It writes for each run what the check's results hold.
//
// In four things MAME's is not compared, and the driver does here what machines/cop400 does: the interrupt is kept off; the code 33 38 does
// nothing on the COP410L, whose data sheet does not define it (it stops the later COP410C); JID stays in its 256 bytes of ROM also
// when it looks up the last of them; and the counter's look at SI goes back to the cycles in which SIO still shifted.

#include "emu.h"
#define protected public // the driver reads the processor's registers and runs it cycle by cycle
#include "cpu/cop400/cop400.h"
#undef protected

int main(int argc, char **argv) {
  if (argc != 2) return 2;
  std::vector<u8> file, out;
  FILE *f = fopen(argv[1], "rb");
  if (!f) return 1;
  for (int c = fgetc(f); c != EOF; c = fgetc(f)) file.push_back(c);
  fclose(f);
  const int STEPS = 3000, STEP = 4;
  for (size_t at = 0; at < file.size(); at += 1 + 128 + STEP * STEPS) {
    u8 *run = &file[at], *digits = run + 1;
    const u8 *step = digits + 128;
    const int chip = run[0], places = chip == 0 ? 0x37 : chip == 1 ? 0x3F : 0x7F, words = chip == 0 ? 0x1FF : chip == 1 ? 0x3FF : 0x7FF;
    machine_config config;
    std::unique_ptr<cop400_cpu_device> cpu;
    if (chip == 0) cpu = std::make_unique<cop410_cpu_device>(config, "cpu", nullptr, 1);
    else if (chip == 1) cpu = std::make_unique<cop420_cpu_device>(config, "cpu", nullptr, 1);
    else cpu = std::make_unique<cop444l_cpu_device>(config, "cpu", nullptr, 1);
    cop400_cpu_device &c = *cpu;

    for (int k = 0; k < 128; k++) if (k & ~places) digits[k] = 0;
    u8 ports[2] = {0, 0}; // D and SO
    bus_read = [&](int space, offs_t place) -> u32 { return space == AS_DATA ? digits[place & places] : step[0]; };
    bus_write = [&](int, offs_t place, u32 d) { digits[place & places] = d; };
    // A pin has 1 only where neither side pulls it down.
    c.m_read_l.f = [&](offs_t) { return step[1] & (c.m_en & 4 ? c.m_q : 0xFF); };
    c.m_read_g.f = [&](offs_t) { return step[2] & 15 & c.m_g; };
    c.m_read_si.f = [&]() { return step[2] >> 4; };
    c.m_read_in.f = [&](offs_t) { return step[3] & 15; };
    c.m_read_cko.f = [&]() { return step[3] >> 4; };
    c.m_write_d.f = [&](u8 d) { ports[0] = d; };
    c.m_write_so.f = [&](int d) { ports[1] = d; };
    c.device_start();
    c.device_reset();
    for (int n = 0; n < STEPS; n++, step += STEP) {
      const bool jid = c.m_second_byte && c.m_opcode == 0xFF;
      const int page = c.m_pc & 0x700, before = c.m_si;
      c.m_icount = 1;
      c.execute_run();
      if (jid && !c.m_skip) c.m_pc = page | (c.m_pc & 0xFF);
      if (!(c.m_en & 1)) c.m_si = before << 1 | step[2] >> 4;
      c.m_halt = false;
      if (chip != 0 && n % 4 == 3) c.advance_counter(0); // every 4 cycles
      c.m_en &= ~2;
      c.m_pc &= words;
      const auto two = [&](int v) { out.insert(out.end(), {u8(v & words), u8((v & words) >> 8)}); };
      two(c.m_pc);
      two(c.m_sa);
      two(c.m_sb);
      two(c.m_sc);
      out.insert(out.end(), {c.m_a, c.m_b, u8(c.m_c | c.m_skl << 1 | c.m_skip << 2 | ports[1] << 3 | (chip ? c.m_skt_latch << 4 : 0)), c.m_en, c.m_q, c.m_g, ports[0], c.m_sio, u8(chip ? c.m_il : 0)});
    }
    out.insert(out.end(), digits, digits + 128);
  }
  fwrite(out.data(), 1, out.size(), stdout);
}
