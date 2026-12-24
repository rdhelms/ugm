// MAME's Jaguar processors (src/devices/cpu/jaguar, BSD-3-Clause) alone, for the cases of checks/jaguar-risc-mame.ts.
// test/jaguar-risc-mame.test.ts compiles them at test time with MAME's own sources at the check's revision, fetched then and
// never stored in this repository, and with test/mame-frame/ in place of MAME's framework. This file is UGM's own work
// (MIT OR Apache-2.0).
//
// Argument: a file of 32-bit words, the low byte first: for each unit, 1 for the DSP, the words of the outside's memory
// that it starts with (16384 of the RAM, 16384 of the cartridge), and the number of cases; for each case its words as
// checks/jaguar-risc-mame.ts gives them (caseWords). It writes what that file's Runner gives.

#include "emu.h"
#define protected public // the driver sets the processors' registers and runs them by instructions
#define private public
#include "cpu/jaguar/jaguar.h"
#undef private
#undef protected

int main(int argc, char **argv) {
  std::vector<u32> file, out;
  FILE *f = argc == 2 ? fopen(argv[1], "rb") : nullptr;
  if (!f) return 1;
  for (u32 w; fread(&w, 4, 1, f) == 1;) file.push_back(w);
  fclose(f);
  size_t at = 0;
  auto next = [&] { return file[at++]; };
  machine_config config;
  std::vector<u32> ram(16384), rom(16384), own(2048), written;
  jaguar_cpu_device *cpu = nullptr;
  u32 base = 0, words = 0, registers = 0;
  auto place = [&](offs_t a) -> u32 * {
    a &= 0xffffff;
    if (a >= base && a < base + words * 4) return &own[(a - base) >> 2];
    if (a < 0x10000) return &ram[a >> 2];
    if (a >= 0x800000 && a < 0x810000) return &rom[(a - 0x800000) >> 2];
    return nullptr;
  };
  auto word = [&](offs_t a) -> u32 {
    a &= 0xfffffc;
    if (u32 *p = place(a)) return *p;
    if (a >= registers && a < registers + 0x24) switch (a - registers) {
      case 0x00: return cpu->flags_r();
      case 0x10: return cpu->m_pc;
      case 0x14: return cpu->status_r();
      case 0x18: return cpu->m_isdsp ? 0 : cpu->m_hidata;
      default: return 0;
    }
    return a * 0x9e3779b1u; // a device
  };
  bus_read = [&](int, offs_t a) -> u32 {
    const u32 w = word(a);
    return bus_bytes == 1 ? w >> (~a & 3) * 8 & 0xff : bus_bytes == 2 ? w >> (~a & 2) * 8 & 0xffff : w;
  };
  bus_write = [&](int, offs_t a, u32 d) {
    const int down = bus_bytes == 1 ? (~a & 3) * 8 : bus_bytes == 2 ? (~a & 2) * 8 : 0;
    const u32 bits = (bus_bytes == 1 ? 0xff : bus_bytes == 2 ? 0xffff : 0xffffffff) << down;
    a &= 0xffffff;
    if (u32 *p = place(a)) { if (a < 0x800000 || a >= 0xe00000) *p = (*p & ~bits) | (d << down & bits); }
    else if (a >= registers && a < registers + 0x24) switch (a - registers) {
      case 0x00: cpu->flags_w(0, d); break;
      case 0x04: cpu->matrix_control_w(0, d); break;
      case 0x08: cpu->matrix_address_w(0, d); break;
      case 0x14: cpu->control_w(0, d); break;
      case 0x18: if (cpu->m_isdsp) static_cast<jaguardsp_cpu_device *>(cpu)->modulo_w(0, d); else cpu->m_hidata = d; break;
      case 0x1c: cpu->div_control_w(d); break;
    }
    else for (u32 v : {a, (d << down & bits) >> down}) written.push_back(v);
  };
  while (at < file.size()) {
    const bool dsp = next();
    base = dsp ? 0xf1b000 : 0xf03000;
    registers = dsp ? 0xf1a100 : 0xf02100;
    words = dsp ? 2048 : 1024;
    for (u32 &w : ram) w = next();
    for (u32 &w : rom) w = next();
    for (u32 left = next(); left; left--) {
      const u32 most = next(), end = next(), start = next();
      std::unique_ptr<jaguar_cpu_device> made(dsp ? static_cast<jaguar_cpu_device *>(new jaguardsp_cpu_device(config, "", nullptr, 1))
                                                  : new jaguargpu_cpu_device(config, "", nullptr, 1));
      cpu = made.get();
      cpu->device_start();
      cpu->device_reset();
      std::fill(own.begin(), own.end(), 0xd7e0e400); // JR to itself, and NOP
      for (int k = 0; k < 32; k++) cpu->m_r[k] = next();
      for (int k = 0; k < 32; k++) cpu->m_a[k] = next();
      const u32 flags = next(), latch = next(), control = next(), matrix = next();
      cpu->m_hidata = next();
      cpu->m_modulo = next();
      cpu->m_div_offset = next();
      cpu->m_accum = s64(s32(next()));
      cpu->m_accum = (cpu->m_accum << 32) | next();
      for (u32 n = next(); n; n--) { const u32 a = next(); own[a] = next(); }
      cpu->matrix_control_w(0, control);
      cpu->matrix_address_w(0, matrix);
      cpu->m_go = true;
      cpu->m_pc = start;
      if (flags & 8) cpu->m_imask = true;
      cpu->m_int_latch = latch;
      cpu->flags_w(0, flags & ~0x23e00);
      written.clear();
      for (u32 k = 0; k < most && !(end && cpu->m_pc == end); k++) {
        cpu->m_icount = 1;
        cpu->execute_run();
      }
      for (int k = 0; k < 32; k++) out.push_back(cpu->m_b0[k]);
      for (int k = 0; k < 32; k++) out.push_back(cpu->m_b1[k]);
      for (u32 v : {cpu->flags_r(), u32(cpu->m_int_latch), cpu->m_pc >> 2, dsp ? 0 : cpu->m_hidata, u32(written.size())}) out.push_back(v);
      out.insert(out.end(), written.begin(), written.end());
      out.insert(out.end(), own.begin() + 512, own.begin() + 768);
    }
    out.insert(out.end(), ram.begin(), ram.end());
  }
  fwrite(out.data(), 4, out.size(), stdout);
}
