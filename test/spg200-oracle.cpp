// veesem's chip SPG200 (src/core/spg200, ISC) for the programs of checks/spg200-veesem.ts. test/vsmile.test.ts compiles it at test time with
// veesem's own sources at the check's revision, fetched then and never stored in this repository. This file is UGM's own work (MIT OR
// Apache-2.0).
//
// Arguments: a file of one unit's words outside the chip (4M words, then 1M of the fourth enable), 1 for 50 pictures a second, how many pictures, and
// the levels of the pins and the converter. It writes the sums that the check compares.
//
// timer.cc is compiled in here, with its one loop done once: as it stands, it counts the cycles of an instruction again after each tick of its clock.

#include <cstdio>
#include <cstdlib>
#include <vector>
#include "core/spg200/spg200.h"
#include "core/spg200/spg200_io.h"
#include "core/spg200/irq.h"
#include "core/spg200/timer.h"
#define while(condition) for (bool once = (condition); once; once = false)
#include "core/spg200/timer.cc"
#undef while

struct Around : Spg200Io {
  std::vector<uint16_t> rom, system, extra = std::vector<uint16_t>(0x20000);
  unsigned levels[7];
  Spg200 *chip = nullptr;
  int gave = -1;
  void RunCycles(int) override {
    if (gave < 0) return;
    const uint8_t v = gave;
    gave = -1;
    if (v & 1) chip->SetExt1Irq(true);
    if ((v & 3) == 0) chip->SetExt2Irq(true);
    chip->UartTx(v + 1);
  }
  unsigned GetAdc0() override { return levels[3]; }
  unsigned GetAdc1() override { return levels[4]; }
  unsigned GetAdc2() override { return levels[5]; }
  unsigned GetAdc3() override { return levels[6]; }
  Word GetPortA() override { return levels[0]; }
  Word GetPortB() override { return levels[1]; }
  Word GetPortC() override { return levels[2]; }
  void SetPortA(Word, Word) override {}
  void SetPortB(Word, Word) override {}
  void SetPortC(Word, Word) override {}
  Word ReadRomCsb(Addr a) override { return rom[a]; }
  Word ReadCsb1(Addr a) override { return rom[a + 0x100000]; }
  Word ReadCsb2(Addr a) override { return extra[a & 0x1FFFF]; }
  Word ReadCsb3(Addr a) override { return system[a]; }
  void WriteRomCsb(Addr, Word) override {}
  void WriteCsb1(Addr, Word) override {}
  void WriteCsb2(Addr a, Word v) override { extra[a & 0x1FFFF] = v; }
  void WriteCsb3(Addr, Word) override {}
  void TxUart(uint8_t v) override { gave = v; }
  void RxUartDone() override {}
};

static uint32_t mix(uint32_t sum, uint32_t v) { return (sum ^ v) * 0x01000193u; }
static uint32_t eight(unsigned c) { return c << 3 | c >> 2; }

int main(int argc, char **argv) {
  if (argc != 11) return 2;
  static Around around;
  around.rom.resize(0x400000);
  around.system.resize(0x100000);
  FILE *f = fopen(argv[1], "rb");
  if (!f || fread(around.rom.data(), 2, around.rom.size(), f) != around.rom.size() || fread(around.system.data(), 2, around.system.size(), f) != around.system.size()) return 1;
  fclose(f);
  for (int k = 0; k < 7; k++) around.levels[k] = atoi(argv[4 + k]);
  static Spg200 chip(atoi(argv[2]) ? VideoTiming::PAL : VideoTiming::NTSC, around);
  around.chip = &chip;
  chip.Reset();
  uint32_t pictures = 0x811C9DC5, sounds = 0x811C9DC5, memory = 0x811C9DC5, samples = 0;
  for (int n = atoi(argv[3]); n; n--) {
    chip.RunFrame();
    const uint16_t *dots = reinterpret_cast<const uint16_t *>(chip.GetPicture().data());
    for (int i = 0; i < 76800; i++) pictures = mix(pictures, eight(dots[i] >> 10 & 31) << 16 | eight(dots[i] >> 5 & 31) << 8 | eight(dots[i] & 31));
    const auto heard = chip.GetAudio();
    for (size_t i = 0; i < heard.size(); i += 2) {
      sounds = mix(sounds, heard[i] << 16 | heard[i + 1]);
      samples++;
    }
  }
  for (int a = 0; a < 0x2800; a++) memory = mix(memory, chip.ReadWord(a));
  printf("%x %x %x %x\n", pictures, sounds, memory, samples);
}
