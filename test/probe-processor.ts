// Temporary.
// What UGM asks both of Microsoft's Windows and of its own description of Windows about Microsoft's C library (msvcrt.dll): programs
// made by windows-program.ts, as windows-cases.ts has them for the functions of Windows itself.

import { chance, type Sheet } from '../checks/windows-program.ts';

const halvesOf = (v: number): [number, number] => [...new Uint32Array(Float64Array.of(v).buffer)] as [number, number];
// The instructions that programs for Windows XP may take for granted since the Pentium Pro has them, on the processor itself: routines
// that take numbers as a function does.
export const processor: Sheet = {
  name: 'instructions of the Pentium Pro',
  make(p) {
    const c = chance(41);
    for (let when = 0; when < 16; when++) {
      // mov eax, [esp + 12]; mov ecx, 0x12345678; mov edx, [esp + 4]; cmp edx, [esp + 8]; cmovcc eax, ecx, or its lower half; ret
      const compare = [0x8B, 0x44, 0x24, 0x0C, 0xB9, 0x78, 0x56, 0x34, 0x12, 0x8B, 0x54, 0x24, 0x04, 0x3B, 0x54, 0x24, 0x08];
      const [whole, half] = [[], [0x66]].map((size) => p.routine(...compare, ...size, 0x0F, 0x40 + when, 0xC1, 0xC3));
      for (const [a, b] of [[1, 1], [1, 2], [2, 1], [-1, 1], [1, -1], [0x7FFFFFFF, -2], [-0x80000000, 1], [c.below(1 << 30), c.below(1 << 30)]]) {
        p.value(whole, a >>> 0, b >>> 0, 0xCAFEF00D);
        p.value(half, a >>> 0, b >>> 0, 0xCAFEF00D);
      }
      p.end(`CMOVcc, condition ${when}`);
    }
    // fninit; fld qword [esp + 4]; fld qword [esp + 12]; an instruction of ST(0) and ST(1), after `before`; `after`; ret
    const two = (before: number[], code: number[], after: number[]): number => p.routine(0xDB, 0xE3, 0xDD, 0x44, 0x24, 0x04, 0xDD, 0x44, 0x24, 0x0C, ...before, ...code, ...after, 0xC3);
    for (const [name, code] of [['FCMOVB', [0xDA, 0xC1]], ['FCMOVE', [0xDA, 0xC9]], ['FCMOVBE', [0xDA, 0xD1]], ['FCMOVU', [0xDA, 0xD9]], ['FCMOVNB', [0xDB, 0xC1]], ['FCMOVNE', [0xDB, 0xC9]], ['FCMOVNBE', [0xDB, 0xD1]], ['FCMOVNU', [0xDB, 0xD9]]] as const) {
      // mov eax, [esp + 20]; push eax; popfd; ...; mov edx, [esp + 24]; fstp qword [edx]
      const choose = two([0x8B, 0x44, 0x24, 0x14, 0x50, 0x9D], [...code], [0x8B, 0x54, 0x24, 0x18, 0xDD, 0x1A]);
      for (const flags of [0, 1, 4, 0x40, 0x41, 0x45]) p.call(choose, ...halvesOf(1.5), ...halvesOf(-2.25), flags | 0x202, p.tell(8));
      p.end(name);
    }
    for (const [name, code] of [['FCOMI', [0xDB, 0xF1]], ['FUCOMI', [0xDB, 0xE9]], ['FCOMIP', [0xDF, 0xF1]], ['FUCOMIP', [0xDF, 0xE9]]] as const) {
      // pushfd; pop ecx; and ecx, 0x45; fnstsw ax; shl eax, 16; or eax, ecx
      const compare = two([], [...code], [0x9C, 0x59, 0x83, 0xE1, 0x45, 0xDF, 0xE0, 0xC1, 0xE0, 0x10, 0x09, 0xC8]);
      const values = [0, -0, 1, -1, 1.5, Infinity, -Infinity, NaN, 5e-324];
      for (const a of values) for (const b of values) p.value(compare, ...halvesOf(a), ...halvesOf(b));
      p.end(name);
    }
    p.value(p.routine(0x31, 0xC0, 0x0F, 0x1F, 0x00, 0x40, 0x0F, 0x1F, 0x44, 0x00, 0x00, 0x40, 0x66, 0x0F, 0x1F, 0x84, 0x00, 0x00, 0x00, 0x00, 0x00, 0x40, 0xC3)); // xor eax, eax and three inc eax, with NOPs of 3, 5 and 9 bytes between
    p.end('long NOPs');
  },
};

