// Checks of the PC Engine (machines/pc-engine) that the evidence check checks/pc-engine-ares.ts rests on and does not
// itself make: the whole PC Engine of ares, built at test time (test/ares.ts, test/pc-engine-ares-oracle.cpp), gives for
// each of the check's runs exactly the bytes whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { ARES_REVISION, ARES_SAW, RUNS, build } from '../checks/pc-engine-ares.ts';
import { aresFolder, aresOracle } from './ares.ts';
import { PC_ENGINE } from './pc-engine-console.ts';

// ares's name for the board of a card's ROM, which its front end finds from the ROM's length and hash.
export const board = (rom: Uint8Array): string =>
  rom.length === 0x60000 ? 'Split' : rom.length === 0x280000 ? 'Banked' : new TextDecoder('latin1').decode(rom.subarray(0x1f26, 0x1f2e)) === 'POPULOUS' ? 'RAM' : 'Linear';

partsOnlyTest('ares\'s whole PC Engine gives, for each run of checks/pc-engine-ares.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await aresOracle(PC_ENGINE);
  if (!exe) return t.skip('this host has no git, C compiler or C++ compiler');
  const dir = join(aresFolder(PC_ENGINE), 'runs');
  mkdirSync(dir, { recursive: true });
  assert.equal(RUNS.length, ARES_SAW.length);
  RUNS.forEach((run, k) => {
    const rom = build(run.card());
    const file = join(dir, `run${k}.pce`);
    writeFileSync(file, rom);
    const bytes = new Uint8Array(execFileSync(exe, [file, board(rom), String(run.frames), String(run.buttons ?? 0)], { maxBuffer: 1 << 26 }));
    assert.equal(sha256(bytes), ARES_SAW[k], run.name);
  });
});
