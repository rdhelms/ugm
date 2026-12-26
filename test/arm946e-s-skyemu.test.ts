// The check of the ARM946E-S (machines/arm946e-s) that the evidence check checks/arm946e-s-skyemu.ts rests on and does not itself
// make: the ARM9 of SkyEmu, built at test time with test/skyemu-arm9-oracle.c, gives for each of the check's units exactly
// the bytes whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { sha256 } from '../src/index.ts';
import { SKYEMU_SAW, UNITS, corpus } from '../checks/arm946e-s-skyemu.ts';
import { skyemuOracle } from './skyemu.ts';

partsOnlyTest('SkyEmu\'s ARM9 gives, for each unit of checks/arm946e-s-skyemu.ts, the bytes whose SHA-256 the check records', (t) => {
  const exe = skyemuOracle('skyemu-arm9-oracle.c');
  if (!exe) return t.skip('this host has no git or no C compiler');
  assert.equal(UNITS.length, SKYEMU_SAW.length);
  UNITS.forEach((unit, k) => {
    const { memory, cases } = corpus(unit);
    const input = Uint32Array.from([cases.length, ...memory, ...cases.flatMap((c) => [...c.state, c.op])]);
    const bytes = new Uint8Array(execFileSync(exe, { input: new Uint8Array(input.buffer), maxBuffer: 1 << 26 }));
    assert.equal(sha256(bytes), SKYEMU_SAW[k], unit);
  });
});
