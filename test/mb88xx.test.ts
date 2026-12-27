// Checks of the MB8840 family (machines/mb88xx) that the evidence check checks/mb88xx-mame.ts rests on and does not itself make: MAME's MB88xx, built at test time (test/mame-processor.ts, test/mb88xx-oracle.cpp), gives for the
// cases of each unit exactly the bytes whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { digest } from '../checks/i8048-mame.ts';
import { MAME_SAW, UNITS, caseBytes, cases, images, size } from '../checks/mb88xx-mame.ts';
import { processorOracle, type Processor } from './mame-processor.ts';

const MB88XX: Processor = {
  name: 'mb88xx',
  files: [
    ['cpu/mb88xx/mb88xx.h', '11b1b9dbed155cfdb19e0f2424aef37b4771534d9f4c123b7f052639b0074957'],
    ['cpu/mb88xx/mb88xx.cpp', 'd78a2a934ce95a9674327d03cedc8d6fe78937366e1135efd4281bdbba2a97e5'],
  ],
  make: (dir) => writeFileSync(join(dir, 'cpu', 'mb88xx', 'mb88dasm.h'), 'struct mb88_disassembler : util::disasm_interface {};\n'),
};

// What MAME gives for each unit's cases, one case after another.
export function mameGives(exe: string): Uint8Array[] {
  const file = join(dirname(exe), 'runs', 'cases');
  mkdirSync(dirname(file), { recursive: true });
  const all = UNITS.map(cases);
  writeFileSync(file, Buffer.concat([...images(), Uint8Array.from(all.flat().flatMap(caseBytes))]));
  const got = execFileSync(exe, [file], { maxBuffer: 1 << 26 });
  let at = 0;
  return all.map((list) => new Uint8Array(got.subarray(at, at += list.reduce((n, c) => n + size(c), 0))));
}

export const oracle = (): Promise<string | null> => processorOracle(MB88XX);

partsOnlyTest('MAME\'s MB88xx gives, for each unit of checks/mb88xx-mame.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  assert.deepEqual(mameGives(exe).map(digest), MAME_SAW);
});
