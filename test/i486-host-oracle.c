// The x86-64 processor that runs it (a later member of the 80486's family), driven by the cases of
// checks/i486-host.ts: test/i486-host.test.ts compiles this file with the host's C compiler and requires that it
// gives, for every case, the lines whose SHA-256 the check records. This file is UGM's own work (MIT OR Apache-2.0).
//
// It reads cases from standard input, one per line, numbers in hexadecimal: "K S F D R A". K is the instruction: 0
// XADD, 1 CMPXCHG, 2 BSWAP; S its operand size in bytes (1, 2 or 4); F the form, 0 with the destination in EBX (or
// BX, BL), 1 with it in memory; D the destination's value (EBX's, or the memory doubleword's); R the source
// register's, ECX's (for BSWAP not used); A the accumulator's, EAX's. It runs the instruction with ECX (CX, CL) as
// its register operand and writes one line: EAX, EBX, ECX and the memory doubleword after it, and the flags CF, PF,
// AF, ZF, SF and OF (mask 8D5h; for BSWAP, which changes no flag, "-"), in hexadecimal.

#include <stdint.h>
#include <stdio.h>

static uint32_t mem;

#define RUN(code) __asm__ volatile(code "\n\tpushfq\n\tpopq %%rdx" : "+a"(a), "+b"(b), "+c"(c), "=d"(fl) : "D"(&mem) : "memory", "cc")

int main(void) {
  unsigned k, s, f, d, r, acc;
  while (scanf("%x %x %x %x %x %x", &k, &s, &f, &d, &r, &acc) == 6) {
    uint64_t a = acc, b = f == 0 ? d : 0, c = r, fl = 0;
    mem = f == 1 ? d : 0;
    unsigned code = (k << 8) | (s << 4) | f;
    switch (code) {
      case 0x010: RUN("xaddb %%cl, %%bl"); break;
      case 0x020: RUN("xaddw %%cx, %%bx"); break;
      case 0x040: RUN("xaddl %%ecx, %%ebx"); break;
      case 0x011: RUN("xaddb %%cl, (%%rdi)"); break;
      case 0x021: RUN("xaddw %%cx, (%%rdi)"); break;
      case 0x041: RUN("xaddl %%ecx, (%%rdi)"); break;
      case 0x110: RUN("cmpxchgb %%cl, %%bl"); break;
      case 0x120: RUN("cmpxchgw %%cx, %%bx"); break;
      case 0x140: RUN("cmpxchgl %%ecx, %%ebx"); break;
      case 0x111: RUN("cmpxchgb %%cl, (%%rdi)"); break;
      case 0x121: RUN("cmpxchgw %%cx, (%%rdi)"); break;
      case 0x141: RUN("cmpxchgl %%ecx, (%%rdi)"); break;
      case 0x220: RUN(".byte 0x66, 0x0F, 0xCB"); break; // BSWAP BX
      case 0x240: RUN("bswapl %%ebx"); break;
      default: return 1;
    }
    if (k == 2) printf("%x %x %x %x -\n", (uint32_t)a, (uint32_t)b, (uint32_t)c, mem);
    else printf("%x %x %x %x %x\n", (uint32_t)a, (uint32_t)b, (uint32_t)c, mem, (unsigned)(fl & 0x8D5));
  }
  return 0;
}
