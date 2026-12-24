// Checks of the 6800 and the MC6801's and HD6301's processors (machines/m6800) that the evidence check checks/m6800-mame.ts rests on and
// does not itself make: MAME's 6800, 6803 and HD63701, built at test time (test/mame-processor.ts, test/m6800-oracle.cpp), give for
// the cases of each opcode exactly the bytes whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { CYCLES, DEFINED, MAME_SAW, UNITS, caseBytes, cases, digest, memory } from '../checks/m6800-mame.ts';
import { processorOracle, type Processor } from './mame-processor.ts';

const M6800: Processor = {
  name: 'm6800',
  files: [
    ['cpu/m6800/m6800.h', '3de077ca2face114bd8e9579af8b665242fb67a5889e857fbd0df6efe5773375'],
    ['cpu/m6800/m6800.cpp', '5395d854e1a91839e1d72e0bb3fbee2cf1d81571488c8506f5b05464cd31e7c0'],
    ['cpu/m6800/6800ops.hxx', 'f53ef076ae9e9f37f5beaa203649b228a838318ba6aa00ec32ae29b5588a4a2a'],
    ['cpu/m6800/m6801.cpp', 'b18ae0998b4bdcdcb4a20d50bdae30e8b94f931558270fbdd3490abab0d85d71'],
  ],
  // The disassembler is left out, and of m6801.cpp all but the 6803's and the HD63701's two tables each: the instructions and their cycles.
  make: (dir) => {
    const at = join(dir, 'cpu', 'm6800');
    writeFileSync(join(at, '6800dasm.h'), 'struct m680x_disassembler : util::disasm_interface { m680x_disassembler(int) {} };\n');
    const text = readFileSync(join(at, 'm6801.cpp'), 'latin1');
    const tables = ['cycles_6803', 'm6803_insn', 'cycles_63701', 'hd63701_insn'].map((name) => new RegExp(`const [\\w:]+ m6801_cpu_device::${name}\\[\\w+\\] =\\s*\\{[^}]*\\};`).exec(text)![0].replace('m6801_cpu_device::', '').replaceAll('m6801_', 'm6800_'));
    writeFileSync(join(at, 'm6803-tables.h'), `#define XX 4 // as in MAME: an undefined opcode\n${tables.join('\n')}\n#undef XX\n`);
    writeFileSync(join(at, 'm6801.cpp'), '');
  },
};

// What MAME gives for the cases of each unit, each case's bytes after their number.
export function mameGives(exe: string): Uint8Array[] {
  const file = join(dirname(exe), 'runs', 'cases');
  mkdirSync(dirname(file), { recursive: true });
  const all = UNITS.map(cases);
  writeFileSync(file, Buffer.concat([memory(), ...DEFINED, Uint8Array.from(all.flat().flatMap(caseBytes))]));
  const got = execFileSync(exe, [file, String(CYCLES)], { maxBuffer: 1 << 28 });
  let at = 0;
  return all.map((list) => {
    const from = at;
    for (let k = 0; k < list.length; k++) at += 2 + got[at] + 256 * got[at + 1];
    return new Uint8Array(got.subarray(from, at));
  });
}

export const oracle = (): Promise<string | null> => processorOracle(M6800);

partsOnlyTest('MAME\'s 6800, 6803 and HD63701 give, for each opcode of checks/m6800-mame.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  assert.deepEqual(mameGives(exe).map(digest), MAME_SAW);
});
