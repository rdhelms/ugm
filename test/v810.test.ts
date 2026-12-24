// Checks of the V810 (machines/v810) that the evidence check checks/v810-mame.ts rests on and does not itself make:
// MAME's V810, built at test time (test/mame-processor.ts, test/v810-oracle.cpp), gives for the cases of each unit exactly
// the bytes whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { MAME_SAW, SIZE, UNITS, caseBytes, cases, digest, image } from '../checks/v810-mame.ts';
import { processorOracle, type Processor } from './mame-processor.ts';

const V810: Processor = {
  name: 'v810',
  files: [
    ['cpu/v810/v810.h', 'edee01e483959d86b8008f25f7736ec5ca0108cba8357b37258426664c3a5eea'],
    ['cpu/v810/v810.cpp', '9e8e8496e82fc837f9ba3efb42fa1e7c916124c5ab8969b9be700f3d2f77a28b'],
  ],
  make: (dir) => writeFileSync(join(dir, 'cpu', 'v810', 'v810dasm.h'), 'struct v810_disassembler : util::disasm_interface {};\n'),
};

// What MAME gives for each unit's cases, one case after another.
export function mameGives(exe: string): Uint8Array[] {
  const file = join(dirname(exe), 'runs', 'cases');
  mkdirSync(dirname(file), { recursive: true });
  const all = UNITS.map(cases);
  writeFileSync(file, Buffer.concat([image(), Uint8Array.from(all.flat().flatMap(caseBytes))]));
  const got = execFileSync(exe, [file], { maxBuffer: 1 << 27 });
  let at = 0;
  return all.map((list) => new Uint8Array(got.subarray(at, at += list.length * SIZE)));
}

export const oracle = (): Promise<string | null> => processorOracle(V810);

partsOnlyTest('MAME\'s V810 gives, for each unit of checks/v810-mame.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  assert.deepEqual(mameGives(exe).map(digest), MAME_SAW);
});
