// Checks of the 6809 (machines/m6809) that the evidence check checks/m6809-mame.ts rests on and does not itself make:
// MAME's 6809, built at test time (test/mame-processor.ts, test/m6809-oracle.cpp), gives for the cases of each opcode
// exactly the bytes whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { CYCLES, MAME_SAW, UNITS, caseBytes, cases, digest, memory } from '../checks/m6809-mame.ts';
import { processorOracle, type Processor } from './mame-processor.ts';

const M6809: Processor = {
  name: 'm6809',
  files: [
    ['devices/cpu/m6809/m6809.h', 'c59a3e8cd042e8ee79029a2a4439369422410c524dee517739f46794fd64d2c9'],
    ['devices/cpu/m6809/m6809.cpp', '87fe1cd1b1f14e174101ec40f34db5e73c906d7bb661cb8bbf64765472f34333'],
    ['devices/cpu/m6809/m6809inl.h', '91ca26d1bee69674406a1b5bd0045842dd905f2000dff092cb28f6c9d406d1c1'],
    ['devices/cpu/m6809/m6809.lst', 'e382a8c379a9058bfd87479dd03d16d1599ec6dd6fdec362b579c248b9fad7a7'],
    ['devices/cpu/m6809/base6x09.lst', '1b71b73e97333ec01532e7b94196e879cc492c9004f9b12d12e0a1c49a5c2721'],
    ['devices/cpu/m6809/m6809make.py', '4c64da3f52075a7cbe292d8fbf51ca04f29e02fece04fc24b68e75dd0d66e547'],
  ],
  // MAME's build makes the instructions' code from their lists, by its own program; the disassembler is left out.
  make: (dir) => {
    const at = join(dir, 'devices', 'cpu', 'm6809');
    writeFileSync(join(at, 'm6809.hxx'), execFileSync('python3', ['-I', join(at, 'm6809make.py'), join(at, 'm6809.lst')], { maxBuffer: 1 << 26 }));
    writeFileSync(join(at, '6x09dasm.h'), 'struct m6809_disassembler : util::disasm_interface {};\n');
  },
};

// What MAME gives for each case of each unit, a case's cycles after another's.
export function mameGives(exe: string): Uint8Array[] {
  const file = join(dirname(exe), 'runs', 'cases');
  mkdirSync(dirname(file), { recursive: true });
  const all = UNITS.map(cases);
  writeFileSync(file, Buffer.concat([memory(), Uint8Array.from(all.flat().flatMap(caseBytes))]));
  const got = execFileSync(exe, [file, String(CYCLES)], { maxBuffer: 1 << 28 });
  let at = 0;
  return all.map((list) => new Uint8Array(got.subarray(at, at += 4 * CYCLES * list.length)));
}

export const oracle = async (): Promise<string | null> => (spawnSync('python3', ['--version']).status === 0 ? processorOracle(M6809) : null);

partsOnlyTest('MAME\'s 6809 gives, for each opcode of checks/m6809-mame.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler or no Python');
  assert.deepEqual(mameGives(exe).map(digest), MAME_SAW);
});
