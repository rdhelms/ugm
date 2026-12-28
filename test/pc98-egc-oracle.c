// Drives the EGC of Neko Project II (kai) (mem/memegc.c and io/egc.c, MIT licence; test/pc98-egc.test.ts fetches them) for
// checks/pc98-egc.ts. What these two files need of the rest of the emulator is defined here; the headers that they
// name, but for memegc.h and egc.h, are empty files.
//
// Standard input has a command a line, its numbers in hexadecimal:
//   o PORT VALUE    a byte to a port       W PLACE VALUE, B PLACE VALUE    a word or a byte is written
//   R PLACE, r PLACE    a word or a byte is read     c FROM TO    a word that is read is written; b FROM TO    a byte
//   p N I VALUE    word I of plane N is a value, past the EGC
// At the end the four planes of 32 KiB are written to standard output.
#include <stdint.h>
#include <stdio.h>
#include <string.h>

typedef unsigned int UINT;
typedef uint8_t UINT8, REG8;
typedef uint16_t UINT16, REG16;
typedef uint32_t UINT32;
typedef uint64_t UINT64;
typedef struct { int none; } NP2CFG;
#define MEMCALL
#define IOOUTCALL
#define VRAM_STEP 0x100000
#define VRAM_B 0x0a8000
#define VRAM_R 0x0b0000
#define VRAM_G 0x0b8000
#define VRAM_E 0x0e0000
#define VRAMADDRMASKEX(a) ((a) & (VRAM_STEP | 0x7fff))
#define LOW12(a) ((a) & 0x0fff)
#define LOW15(a) ((a) & 0x7fff)
#define LOADINTELWORD(a) ((UINT16)(((const UINT8 *)(a))[0] | (((const UINT8 *)(a))[1] << 8)))
#define ZeroMemory(d, n) memset((d), 0, (n))
#define MEMWAIT_GRCG 0
#define VOPBIT_EGC 1
#define __ASSERT(e)

static UINT8 mem[0x200010];
static UINT8 vramupdate[0x8000];
static struct { UINT operate; } vramop = { 1 << VOPBIT_EGC };
static struct { UINT8 access, grphdisp; } gdcs;
static int CPU_REMCLOCK;
static void iocore_attachout(UINT port, void (*out)(UINT, REG8)) { (void)port; (void)out; }

#include "io/egc.h"
static _EGC egc;
#include "mem/memegc.c"
#include "io/egc.c"

int main(void) {
  char line[64];
  const UINT32 planes[4] = { VRAM_B, VRAM_R, VRAM_G, VRAM_E };
  egc_reset(0);
  while (fgets(line, sizeof line, stdin)) {
    unsigned a = 0, b = 0, c = 0;
    char what = line[0];
    sscanf(line + 1, "%x %x %x", &a, &b, &c);
    if (what == 'o') egc_o4a0(a, (REG8)b);
    else if (what == 'W') memegc_wr16(a, (REG16)b);
    else if (what == 'B') memegc_wr8(a, (REG8)b);
    else if (what == 'R') memegc_rd16(a);
    else if (what == 'r') memegc_rd8(a);
    else if (what == 'c') memegc_wr16(b, memegc_rd16(a));
    else if (what == 'b') memegc_wr8(b, memegc_rd8(a));
    else if (what == 'p') { mem[planes[a] + 2 * b] = (UINT8)c; mem[planes[a] + 2 * b + 1] = (UINT8)(c >> 8); }
  }
  for (int p = 0; p < 4; p++) fwrite(mem + planes[p], 1, 0x8000, stdout);
  return 0;
}
