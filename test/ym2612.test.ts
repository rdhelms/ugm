// Checks of the YM2612 (machines/ym2612) that the evidence check checks/ym2612-ymfm.ts rests on and does not itself
// make: ymfm's YM2612 (https://github.com/aaronsgiles/ymfm, BSD-3-Clause), whose sources at the check's revision are
// fetched at test time, pinned by SHA-256 and never stored in this repository, and compiled with
// test/ym2612-oracle.cpp by the host's C++ compiler, gives for each of the check's runs exactly the bytes whose
// SHA-256 the check records. Also checked: the timers against the application manual's periods.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { Session, sha256 } from '../src/index.ts';
import { compiled } from '../src/compile.ts';
import { heard, RUNS, YMFM_HEARD, type Command } from '../checks/ym2612-ymfm.ts';
import { machineDesign } from './load.ts';
import { ymfmGives, ymfmOracle } from './ymfm.ts';

// What ymfm's YM2612 gives for a run, in the bytes that test/ym2612-oracle.cpp writes.
function ymfm(exe: string, commands: Command[]): Uint8Array {
  return ymfmGives(exe, commands.map((c) => (typeof c === 'number' ? `s ${c}` : `w ${c[0]} ${c[1].toString(16)} ${c[2].toString(16)}`)));
}

const design = machineDesign('ym2612', 'ym2612');

test('ymfm\'s YM2612 gives, for each run of checks/ym2612-ymfm.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await ymfmOracle('ym2612-oracle', ['adpcm', 'ssg']);
  if (!exe) return t.skip('this host has no C++ compiler');
  const got = RUNS.map(([, commands]) => sha256(ymfm(exe, commands)));
  assert.deepEqual(got, YMFM_HEARD);
});

// The status after each sample of a run.
const status = (commands: Command[]): number[] => {
  const b = heard(new Session(design, compiled), commands);
  return Array.from({ length: b.length / 5 }, (_, i) => b[5 * i + 4]);
};

test('the YM2612\'s timers overflow after 1024 less timer A\'s count samples and 16 x (256 less timer B\'s count) samples, as the application manuals give them, and set their flags and the interrupt', () => {
  // Timer A at count 1000 overflows after 24 samples.
  const a = status([[0, 0x24, 1000 >> 2], [0, 0x25, 1000 & 3], [0, 0x27, 0x05], 30]);
  assert.equal(a.findIndex((s) => (s & 1) !== 0), 23);
  // Timer B at count 0xFC overflows after 4 x 16 = 64 samples, less the place of its free-running divider (0 here).
  const b = status([[0, 0x26, 0xFC], [0, 0x27, 0x0A], 70]);
  assert.equal(b.findIndex((s) => (s & 2) !== 0), 63);
  // Without its enable bit, a timer's overflow sets no flag; bit 4 clears timer A's flag.
  assert.ok(status([[0, 0x24, 0xFF], [0, 0x27, 0x01], 40]).every((s) => s === 0));
  assert.deepEqual(status([[0, 0x24, 0xFF], [0, 0x27, 0x05], 8, [0, 0x27, 0x14], 1]).slice(-1), [0]);
});
