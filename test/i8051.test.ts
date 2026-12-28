// Checks of the 8051 (machines/i8051) that the evidence check checks/i8051-mame.ts rests on and does not itself make:
// MAME's MCS-51, built at test time (test/mame-processor.ts, test/i8051-oracle.cpp), gives for the cases of each unit
// exactly the bytes whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { digest } from '../checks/i8048-mame.ts';
import { FILES, MAME_SAW, SIZE, UNITS, caseBytes, cases, images } from '../checks/i8051-mame.ts';
import { elaborate } from '../src/elaborate.ts';
import { wasm } from '../src/wasm.ts';
import { root } from './load.ts';
import { processorOracle, type Processor } from './mame-processor.ts';

const MCS51: Processor = {
  name: 'i8051',
  files: [
    ['cpu/mcs51/mcs51.h', 'ec5c7864501cca310874769c397e5d01bedff553667e6d1c5baab47880083113'],
    ['cpu/mcs51/mcs51ops.hxx', '1584abcf3f5a3120d82b20e6719e107bfd2d686f2d3922df1b5f6050aad0c933'],
    ['cpu/mcs51/mcs51.cpp', '596e47719e8f6db52ed19a71903f0502792942d2274c478568eecb1fc17a74e7'],
  ],
  // The names of the disassemblers, which no case uses.
  make: (dir) => writeFileSync(join(dir, 'cpu', 'mcs51', 'mcs51dasm.h'), [
    'i8051', 'i8052', 'i80c51', 'i80c52', 'i8xc51fx', 'i8xc51gb', 'ds80c320', 'sab80c515', 'rupi44', 'p8xc552', 'p8xc562', 'ds5002fp',
  ].map((name) => `struct ${name}_disassembler : util::disasm_interface {};\n`).join('')),
};

// What MAME gives for each unit's cases, one case after another.
export function mameGives(exe: string): Uint8Array[] {
  const file = join(dirname(exe), 'runs', 'cases');
  mkdirSync(dirname(file), { recursive: true });
  const all = UNITS.map(cases);
  writeFileSync(file, Buffer.concat([...images(), Uint8Array.from(all.flat().flatMap(caseBytes))]));
  const got = execFileSync(exe, [file], { maxBuffer: 1 << 26 });
  let at = 0;
  return all.map((list) => new Uint8Array(got.subarray(at, at += list.length * SIZE)));
}

export const oracle = (): Promise<string | null> => processorOracle(MCS51);

partsOnlyTest('MAME\'s MCS-51 gives, for each unit of checks/i8051-mame.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  assert.deepEqual(mameGives(exe).map(digest), MAME_SAW);
});

// OV and the carries, from their definition in Intel's manual: whether the signed and the unsigned result fit.
partsOnlyTest('ADD, ADDC, SUBB and MUL set the flags of the 8051 that their definitions say, for all pairs of bytes', () => {
  const m = wasm(elaborate(FILES.map((file) => ({ file, text: readFileSync(join(root, file), 'utf8') })), 'i8051_bench'));
  const rom = m.memSlot('rom');
  const signed = (v: number): number => (v << 24) >> 24;
  const [fits, small] = [(v: number): boolean => v >= -128 && v <= 127, (v: number): boolean => v >= 0 && v <= 255];
  for (const op of [0x24, 0x34, 0x94, 0xa4]) {
    for (let a = 0; a < 256; a++) {
      for (let v = 0; v < 256; v++) {
        const carry = (a ^ v ^ (v >> 3)) & 1;
        m.writeMemory(rom, Uint32Array.of(op, v));
        const now: Record<string, number> = { pc: 0, a, b: v, c: carry, half: 0 };
        for (const [n, value] of Object.entries(now)) m.setReg(`cpu.${n}`, BigInt(value));
        for (let k = 0; k < (op === 0xa4 ? 8 : 2); k++) { m.settle(); m.clock(); }
        const got = ['a', 'c', 'ac', 'ov'].map((n) => Number(m.reg(`cpu.${n}`)));
        const c = op === 0x24 ? 0 : carry;
        const with_c = (x: number, y: number): number => (op === 0x94 ? x - y - c : x + y + c);
        const want = op === 0xa4 ? [(a * v) & 255, 0, got[2], Number(a * v > 255)]
          : [with_c(a, v) & 255, Number(!small(with_c(a, v))), Number(with_c(a & 15, v & 15) < 0 || with_c(a & 15, v & 15) > 15), Number(!fits(with_c(signed(a), signed(v))))];
        assert.deepEqual(got, want, `opcode ${op.toString(16)} of ${a} and ${v} with carry ${c}`);
      }
    }
  }
});
