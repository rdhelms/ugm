// veesem's whole V.Smile (src/core, ISC) with UGM's test card, for checks/vsmile-test-card.ts. test/vsmile.test.ts compiles it at test
// time with veesem's own sources at the check's revision, fetched then and never stored in this repository. This file is UGM's own work
// (MIT OR Apache-2.0).
//
// Arguments: a file of the cartridge's words and one of the console's own ROM, 1 for 50 pictures a second, and then for each part of the run how many
// pictures it has and what a person holds in it: the stick across and up, and the bits of the coloured buttons and of the others. After each part it writes the
// sum of its pictures, and at the end the sum of the memory.
//
// timer.cc is compiled in here as test/spg200-oracle.cpp does it.

#include <cstdio>
#include <cstdlib>
#include "core/vsmile/vsmile.h"
#include "core/spg200/irq.h"
#include "core/spg200/timer.h"
#define while(condition) for (bool once = (condition); once; once = false)
#include "core/spg200/timer.cc"
#undef while

static uint32_t mix(uint32_t sum, uint32_t v) { return (sum ^ v) * 0x01000193u; }
static uint32_t eight(unsigned c) { return c << 3 | c >> 2; }

template <typename T> static std::unique_ptr<T> read(const char *name) {
  auto words = std::make_unique<T>();
  words->fill(0);
  FILE *f = fopen(name, "rb");
  if (!f || fread(words->data(), 2, words->size(), f) == 0) exit(1);
  fclose(f);
  return words;
}

int main(int argc, char **argv) {
  if (argc < 9 || (argc - 4) % 5) return 2;
  VSmile console(read<VSmile::SysRomType>(argv[2]), read<VSmile::CartRomType>(argv[1]), VSmile::CartType::STANDARD, nullptr, 15, true,
                 atoi(argv[3]) ? VideoTiming::PAL : VideoTiming::NTSC);
  console.Reset();
  for (int k = 4; k < argc; k += 5) {
    VSmileJoy::JoyInput held;
    held.x = atoi(argv[k + 1]);
    held.y = atoi(argv[k + 2]);
    const int colours = atoi(argv[k + 3]), others = atoi(argv[k + 4]);
    held.green = colours & 1; held.blue = colours >> 1 & 1; held.yellow = colours >> 2 & 1; held.red = colours >> 3 & 1;
    held.enter = others & 1; held.back = others >> 1 & 1; held.help = others >> 2 & 1; held.abc = others >> 3 & 1;
    console.UpdateJoystick(held);
    uint32_t pictures = 0x811C9DC5;
    for (int n = atoi(argv[k]); n; n--) {
      console.RunFrame();
      console.GetAudio();
      const uint16_t *dots = reinterpret_cast<const uint16_t *>(console.GetPicture().data());
      for (int i = 0; i < 76800; i++) pictures = mix(pictures, eight(dots[i] >> 10 & 31) << 16 | eight(dots[i] >> 5 & 31) << 8 | eight(dots[i] & 31));
    }
    printf("%x\n", pictures);
  }
  uint32_t memory = 0x811C9DC5;
  for (int a = 0; a < 0x2700; a++) memory = mix(memory, console.ReadFromMemory(a));
  printf("%x\n", memory);
}
