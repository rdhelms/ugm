// The signal processor of ares's Nintendo 64, built at test time (ares.ts, rsp-ares-oracle.cpp), on the cases of
// checks/rsp-ares.ts.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ARES_REVISION, RESULT, UNITS, cases } from '../checks/rsp-ares.ts';
import { aresFolder } from './ares.ts';
import { aresNintendo64 } from './vr4300-ares.ts';

export const RSP = aresNintendo64('rsp', ARES_REVISION);

// What ares gives for each unit.
export function aresGives(exe: string): BigUint64Array[] {
  const dir = join(aresFolder(RSP), 'runs');
  mkdirSync(dir, { recursive: true });
  const all = UNITS.map((_, k) => cases(k));
  const words: bigint[] = [BigInt(all.flat().length)];
  for (const c of all.flat()) {
    words.push(...[c.steps, c.fill, c.pc, ...c.r].map(BigInt), ...c.v, ...c.acc, ...[...c.flags, ...c.state, c.words.length].map(BigInt), ...c.words.map(([a, w]) => (BigInt(a) << 32n) | BigInt(w)));
  }
  const file = join(dir, 'cases');
  writeFileSync(file, new Uint8Array(BigUint64Array.from(words).buffer));
  const got = execFileSync(exe, [file], { maxBuffer: 1 << 28 });
  const out = new BigUint64Array(got.buffer.slice(got.byteOffset, got.byteOffset + got.length));
  let at = 0;
  const units = all.map((list) => out.slice(at, at += list.length * RESULT));
  assert.equal(at, out.length);
  return units;
}
