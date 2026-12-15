// The x87 unit of the processor that runs it (an x86-64 processor, a later member of the 80387's family), driven by
// the cases of checks/x87-host.ts: test/x87-host.test.ts compiles this file with the host's C compiler and requires
// that it gives, for every case, the lines whose SHA-256 the check records. This file is UGM's own work (MIT OR
// Apache-2.0).
//
// It reads cases from standard input, one per line, numbers in hexadecimal: "CW N V1 .. VN OP MODRM P M", and runs
// for each: FNINIT, FLDZ 8 times, FNINIT (so that every register, empty, holds +0); FLDCW with CW; FLD of the 80-bit values VN, .., V1 (so V1 is ST(0)); the instruction OP MODRM
// (OP D8h-DFh; a MODRM of 0C0h or more is the register form, any other names the reg field of the memory form, whose
// operand is the 112 bytes M, with the operand size prefix 66h when P is 1); then FNSAVE. FNSAVE waits for nothing,
// so an exception that the instruction raised with its mask clear is not taken. It writes one line: the control,
// status and tag words that FNSAVE stored, each register ST(0) to ST(7) (or "-" for one that the tag word gives as
// empty), and the 112 bytes of the memory operand after the instruction, in hexadecimal. The operand's bytes 12 to
// 27 are written as "-" after FNSTENV and FNSAVE (D9h /6, DDh /6) with no prefix, and bytes 6 to 13 with one: they
// hold the address of the last instruction and operand, which differ from one machine to another.

#include <stdint.h>
#include <stdlib.h>
#include <stdio.h>
#include <string.h>

static unsigned char mem[112];

#define F8(op, b) X(op, b##0) X(op, b##1) X(op, b##2) X(op, b##3) X(op, b##4) X(op, b##5) X(op, b##6) X(op, b##7) \
  X(op, b##8) X(op, b##9) X(op, b##A) X(op, b##B) X(op, b##C) X(op, b##D) X(op, b##E) X(op, b##F)
#define ROW(op) F8(op, C) F8(op, D) F8(op, E) F8(op, F)
#define X(op, m) case 0x##op##m: __asm__ volatile(".byte 0x" #op ", 0x" #m ::: "memory", "rax"); break;

// The register forms.
static void reg_form(unsigned code) {
  switch (code) {
    ROW(D8) ROW(D9) ROW(DA) ROW(DB) ROW(DC) ROW(DD) ROW(DE) ROW(DF)
  }
}
#undef X

// The memory forms, of operand mem (by [rdi]), with or without the prefix 66h.
#define M(op, g, b) \
  case 0x##op##g: __asm__ volatile(".byte 0x" #op ", 0x" #b :: "D"(mem) : "memory"); break; \
  case 0x1##op##g: __asm__ volatile(".byte 0x66, 0x" #op ", 0x" #b :: "D"(mem) : "memory"); break;
#define MROW(op) M(op, 0, 07) M(op, 1, 0F) M(op, 2, 17) M(op, 3, 1F) M(op, 4, 27) M(op, 5, 2F) M(op, 6, 37) M(op, 7, 3F)

static void mem_form(unsigned code) {
  switch (code) {
    MROW(D8) MROW(D9) MROW(DA) MROW(DB) MROW(DC) MROW(DD) MROW(DE) MROW(DF)
  }
}

static int hexbyte(const char *s) {
  int v = 0;
  for (int i = 0; i < 2; i++) {
    char c = s[i];
    v = v * 16 + (c >= '0' && c <= '9' ? c - '0' : (c >= 'a' && c <= 'f' ? c - 'a' + 10 : c - 'A' + 10));
  }
  return v;
}

// An 80-bit value from 20 hexadecimal digits, as its 10 bytes from the lowest.
static void value(const char *s, unsigned char *out) {
  for (int i = 0; i < 10; i++) out[9 - i] = (unsigned char) hexbyte(s + 2 * i);
}

int main(void) {
  static char line[4096];
  static unsigned char loads[8][10];
  static unsigned char save[112];
  while (fgets(line, sizeof line, stdin)) {
    char *p = strtok(line, " \n");
    unsigned short cw = (unsigned short) strtoul(p, 0, 16);
    int n = (int) strtoul(strtok(0, " \n"), 0, 16);
    for (int i = 0; i < n; i++) value(strtok(0, " \n"), loads[i]);
    unsigned op = (unsigned) strtoul(strtok(0, " \n"), 0, 16);
    unsigned modrm = (unsigned) strtoul(strtok(0, " \n"), 0, 16);
    unsigned prefix = (unsigned) strtoul(strtok(0, " \n"), 0, 16);
    const char *m = strtok(0, " \n");
    for (int i = 0; i < 112; i++) mem[i] = (unsigned char) hexbyte(m + 2 * i);
    __asm__ volatile("fninit\n\tfldz\n\tfldz\n\tfldz\n\tfldz\n\tfldz\n\tfldz\n\tfldz\n\tfldz\n\tfninit" ::: "memory");
    __asm__ volatile("fldcw %0" :: "m"(cw) : "memory");
    for (int i = n - 1; i >= 0; i--) __asm__ volatile("fldt %0" :: "m"(*(unsigned char (*)[10]) loads[i]) : "memory");
    if (modrm >= 0xC0) reg_form((op << 8) | modrm);
    else mem_form((prefix << 12) | (op << 4) | ((modrm >> 3) & 7));
    __asm__ volatile("fnsave %0" : "=m"(*(unsigned char (*)[108]) save) :: "memory");
    unsigned tw = save[8] | (save[9] << 8);
    unsigned top = ((save[4] | (save[5] << 8)) >> 11) & 7;
    printf("%04x %04x %04x", save[0] | (save[1] << 8), save[4] | (save[5] << 8), tw);
    for (int i = 0; i < 8; i++) {
      if (((tw >> (2 * ((top + i) & 7))) & 3) == 3) {
        printf(" -");
      } else {
        printf(" ");
        for (int k = 9; k >= 0; k--) printf("%02x", save[28 + 10 * i + k]);
      }
    }
    int env = modrm < 0xC0 && (op == 0xD9 || op == 0xDD) && ((modrm >> 3) & 7) == 6;
    int lo = prefix ? 6 : 12, hi = prefix ? 13 : 27;
    printf(" ");
    for (int i = 0; i < 112; i++) {
      if (env && i >= lo && i <= hi) printf("-");
      else printf("%02x", mem[i]);
    }
    printf("\n");
  }
  return 0;
}
