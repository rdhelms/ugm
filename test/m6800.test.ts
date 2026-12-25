// Checks of the 6800 (machines/m6800) that the evidence check checks/m6800-mame.ts rests on and does not itself make:
// MAME's 6800, built at test time (test/mame-processor.ts, test/m6800-oracle.cpp), gives for the cases of each opcode
// exactly the results whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { MAME_SAW, OPCODES, RESULT, caseBytes, cases, digest, memory } from '../checks/m6800-mame.ts';
import { processorOracle, type Processor } from './mame-processor.ts';

const M6800: Processor = {
  name: 'm6800',
  files: [
    ['cpu/m6800/m6800.h', '3de077ca2face114bd8e9579af8b665242fb67a5889e857fbd0df6efe5773375'],
    ['cpu/m6800/m6800.cpp', '5395d854e1a91839e1d72e0bb3fbee2cf1d81571488c8506f5b05464cd31e7c0'],
    ['cpu/m6800/6800ops.hxx', 'f53ef076ae9e9f37f5beaa203649b228a838318ba6aa00ec32ae29b5588a4a2a'],
  ],
  // The disassembler is left out.
  make: (dir) => writeFileSync(join(dir, 'cpu', 'm6800', '6800dasm.h'), 'struct m680x_disassembler : util::disasm_interface { m680x_disassembler(int) {} };\n'),
};

// What MAME gives for each case of each opcode.
export function mameGives(exe: string): Uint8Array[][] {
  const file = join(dirname(exe), 'runs', 'cases');
  mkdirSync(dirname(file), { recursive: true });
  const all = OPCODES.map(cases);
  writeFileSync(file, Buffer.concat([memory(), Uint8Array.from(all.flat().flatMap(caseBytes))]));
  const got = execFileSync(exe, [file], { maxBuffer: 1 << 26 });
  let at = 0;
  return all.map((list) => list.map(() => new Uint8Array(got.subarray(at, at += RESULT))));
}

export const oracle = (): Promise<string | null> => processorOracle(M6800);

partsOnlyTest('MAME\'s 6800 gives, for each opcode of checks/m6800-mame.ts, the results whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  assert.deepEqual(mameGives(exe).map(digest), MAME_SAW);
});
