// veesem's processor (src/core/spg200/cpu.cc, ISC) alone, for the runs of checks/unsp-veesem.ts. test/vsmile.test.ts compiles it at test
// time with veesem's own sources at the check's revision, fetched then and never stored in this repository. This file is UGM's own work
// (MIT OR Apache-2.0).
//
// Argument: a file that holds each run: STEPS times the instruction (two bytes, the lower first), the levels of the IRQs and that of FIQ. It
// writes for each step what the check's results hold.

#include <array>
#include <bitset>
#include <cstdio>
#include <vector>
#define private public // the driver reads the processor's registers
#include "core/spg200/cpu.h"
#undef private
#include "core/spg200/bus_interface.h"

struct Bus : BusInterface {
  uint32_t step = 0, accesses = 0, reads = 0;
  Word opcode = 0;
  bool first = false;
  void mix(uint32_t v) { accesses = (accesses ^ v) * 0x01000193u; }
  Word ReadWord(Addr addr) override {
    mix(addr & 0x3FFFFF);
    mix(reads);
    const Word v = first && reads == 0 ? opcode : ((step * 64 + reads + 1) * 0x9E3779B1u) >> 13;
    reads++;
    return v;
  }
  void WriteWord(Addr addr, Word value) override {
    mix(addr & 0x3FFFFF);
    mix(0x10000 | value);
  }
};

int main(int argc, char **argv) {
  if (argc != 2) return 2;
  std::vector<uint8_t> file, out;
  FILE *f = fopen(argv[1], "rb");
  if (!f) return 1;
  for (int c = fgetc(f); c != EOF; c = fgetc(f)) file.push_back(c);
  fclose(f);
  const size_t STEPS = 6000;
  for (size_t at = 0; at < file.size(); at += 4 * STEPS) {
    Bus bus;
    Cpu cpu(bus);
    cpu.Reset();
    cpu.regs_[7] = 0; // the check reads 0 as the vector
    for (size_t i = 0; i < STEPS; i++) {
      const uint8_t *s = &file[at + 4 * i];
      for (int k = 0; k < 8; k++) cpu.SetIrq(k, s[2] >> k & 1);
      cpu.SetFiq(s[3]);
      bus.step = i;
      bus.reads = 0;
      bus.accesses = 0x811C9DC5;
      bus.opcode = s[0] | s[1] << 8;
      bus.first = !(cpu.fiq_signal_ && !cpu.fiq_ && cpu.fiq_enable_) && !(cpu.irq_signal_.any() && !cpu.irq_ && cpu.irq_enable_);
      const int cycles = cpu.Step();
      for (int k = 0; k < 8; k++) { out.push_back(cpu.regs_[k]); out.push_back(cpu.regs_[k] >> 8); }
      out.push_back(cpu.sb_[0] | cpu.sb_[1] << 4);
      out.push_back(cpu.sb_[2]);
      out.push_back(cpu.irq_ | cpu.fiq_ << 1 | cpu.irq_enable_ << 2 | cpu.fiq_enable_ << 3 | cpu.fir_mov_ << 4);
      out.push_back(cycles);
      for (int k = 0; k < 4; k++) out.push_back(bus.accesses >> 8 * k);
    }
  }
  fwrite(out.data(), 1, out.size(), stdout);
}
