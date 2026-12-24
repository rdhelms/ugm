// Checks of the V30MZ (machines/v30mz) that the evidence check checks/v30mz-ares.ts rests on and does not itself make:
// the V30MZ of ares, built at test time (test/ares.ts, test/v30mz-ares-oracle.cpp), gives for the cases of each opcode
// exactly the bytes whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ARES_REVISION, ARES_SAW, BASE, CLOCKS, OPCODES, bytes, cases, digest, memory, type Moved } from '../checks/v30mz-ares.ts';
import { aresFolder, aresOracle, type AresConsole } from './ares.ts';
import { V30MZ_CHANGES } from './v30mz-ares-changes.ts';

export const V30MZ: AresConsole = {
  name: 'v30mz',
  revision: ARES_REVISION,
  folders: ['ares/component/processor/v30mz'],
  units: ['ares/component/processor/v30mz/v30mz.cpp', 'thirdparty/sljitAllocator.cpp'],
  changes: V30MZ_CHANGES,
  apart: false,
  resource: '',
};

// What ares gives for each case of each opcode of OPCODES.
export function aresGives(exe: string): Moved[][][] {
  const dir = join(aresFolder(V30MZ), 'runs');
  mkdirSync(dir, { recursive: true });
  const words = OPCODES.flatMap((op) => cases(Number(`0x${op}`)).flatMap((c) => [...c.registers, c.requests, BASE, c.code.length, ...c.code]));
  const file = join(dir, 'cases');
  writeFileSync(file, Buffer.concat([memory(), new Uint8Array(new Uint16Array(words).buffer)]));
  const got = execFileSync(exe, [file, String(CLOCKS)], { maxBuffer: 1 << 28 });
  let at = 0;
  return OPCODES.map((op) =>
    cases(Number(`0x${op}`)).map(() => {
      const moved: Moved[] = [];
      for (; got[at] !== 0xff; at += 6) moved.push([got[at], got[at + 1], got.readUIntLE(at + 2, 3), got[at + 5]]);
      at += 2;
      return moved;
    }),
  );
}

partsOnlyTest('the V30MZ of ares gives, for each opcode of checks/v30mz-ares.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await aresOracle(V30MZ);
  if (!exe) return t.skip('this host has no git, C compiler or C++ compiler');
  const gives = aresGives(exe);
  assert.deepEqual(OPCODES.map((op, k) => digest(bytes(Number(`0x${op}`), gives[k]))), ARES_SAW);
});
