// A driver of this project's for the sound of WASM-4's native runtime (test/wasm4-runtimes.ts). It reads lines and
// writes samples: "t A B C D", a tone; "f", the end of a frame; "s N", N samples, each 16 bits for the left and 16 for
// the right.

#include <stdint.h>
#include <stdio.h>

#include "apu.h"

int main(void) {
  static int16_t samples[2 * 65536];
  char line[256];
  w4_apuInit();
  while (fgets(line, sizeof line, stdin)) {
    long a, b, c, d;
    if (sscanf(line, "t %ld %ld %ld %ld", &a, &b, &c, &d) == 4) w4_apuTone((int)a, (int)b, (int)c, (int)d);
    else if (line[0] == 'f') w4_apuTick();
    else if (sscanf(line, "s %ld", &a) == 1 && a <= 65536) {
      w4_apuWriteSamples(samples, a);
      fwrite(samples, 4, a, stdout);
    }
  }
  return 0;
}
