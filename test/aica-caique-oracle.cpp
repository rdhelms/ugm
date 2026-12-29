// Runs orders on caique's sample model of the AICA (MIT), fetched at test time by test/aica-caique.test.ts. Orders and answers are
// numbers of 32 bits: 1 AT VALUE writes a register, 2 AT reads one, 3 COUNT makes samples, 4 AT COUNT NUMBERS... writes
// memory. An answer has what was read, and for each sample both sides and the first four parts of what the slots sent.
#include "aica_model.h"
#include <cstdio>
#include <vector>

int main() {
  static caique::AicaModel m;
  m.eg_K = 0; // as after a console's start
  std::vector<uint32_t> in, out;
  for (uint32_t x; fread(&x, 4, 1, stdin) == 1;) in.push_back(x);
  for (size_t i = 0; i < in.size();) {
    switch (in[i]) {
      case 1: m.write(in[i + 1], in[i + 2]); i += 3; break;
      case 2: out.push_back(m.read(in[i + 1])); i += 2; break;
      case 3:
        for (uint32_t k = 0; k < in[i + 1]; k++) {
          m.step();
          out.push_back(uint32_t(uint16_t(m.outL)) << 16 | uint16_t(m.outR));
          for (int b = 0; b < 4; b++) out.push_back(uint32_t(m.MIXS[b]) & 0xfffff);
        }
        i += 2;
        break;
      case 4:
        for (uint32_t k = 0; k < in[i + 2]; k++) memcpy(m.ram + in[i + 1] + 4 * k, &in[i + 3 + k], 4);
        i += 3 + in[i + 2];
        break;
      default: return 1;
    }
  }
  fwrite(out.data(), 4, out.size(), stdout);
}
