// Checks of the TLCS-900/H (machines/tlcs900h) that the evidence check checks/tlcs900h-ares.ts rests on and does not
// itself make: the TLCS-900/H of ares, built at test time (test/ares.ts, test/tlcs900h-ares-oracle.cpp), gives for the
// cases of each unit exactly the transfers whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ARES_REVISION, ARES_SAW, STATES, UNITS, bytes, cases, digest, memory, type Moved } from '../checks/tlcs900h-ares.ts';
import { aresFolder, aresOracle, type AresConsole } from './ares.ts';

export const TLCS900H: AresConsole = {
  name: 'tlcs900h',
  revision: ARES_REVISION,
  folders: ['ares/component/processor/tlcs900h'],
  units: ['ares/component/processor/tlcs900h/tlcs900h.cpp', 'thirdparty/sljitAllocator.cpp'],
  apart: false,
  resource: '',
};

// What ares gives for each case of each unit.
export function aresGives(exe: string): Moved[][][] {
  const dir = join(aresFolder(TLCS900H), 'runs');
  mkdirSync(dir, { recursive: true });
  const all = UNITS.map(cases);
  const words = all.flat().flatMap((c) => [...c.registers, ...c.words, ...c.places, ...c.asks, c.pc, c.code.length, ...c.code]);
  const file = join(dir, 'cases');
  writeFileSync(file, Buffer.concat([memory(), new Uint8Array(new Uint32Array(words).buffer)]));
  const got = execFileSync(exe, [file, String(STATES)], { maxBuffer: 1 << 28 });
  let at = 0;
  return all.map((unit) =>
    unit.map(() => {
      const moved: Moved[] = [];
      for (; got[at] !== 0xff; at += 7) moved.push([got[at], got[at + 1], got.readUIntLE(at + 2, 3), got.readUInt16LE(at + 5)]);
      at++;
      return moved;
    }),
  );
}

partsOnlyTest('the TLCS-900/H of ares gives, for each unit of checks/tlcs900h-ares.ts, the transfers whose SHA-256 the check records', async (t) => {
  const exe = await aresOracle(TLCS900H);
  if (!exe) return t.skip('this host has no git, C compiler or C++ compiler');
  assert.deepEqual(aresGives(exe).map((unit) => digest(bytes(unit))), ARES_SAW);
});
