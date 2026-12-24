// Checks of the PC Engine's CD-ROM unit (machines/pc-engine/cdrom.ugm, cards.ugm) that the evidence check
// checks/pc-engine-cd-ares.ts rests on and does not itself make: the PC Engine of ares, built at test time (test/ares.ts,
// test/pc-engine-cd-ares-oracle.cpp, and test/pc-engine-ares-oracle.cpp for the whole console), gives for each of the
// check's runs exactly what has the SHA-256 that the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { ARES_GAVE, ARES_REVISION, discFiles, oracleInput, RUNS, WHOLE } from '../checks/pc-engine-cd-ares.ts';
import type { Disc } from '../checks/compact-discs.ts';
import { discFiles as consoleDisc, program } from '../checks/pc-engine-disc.ts';
import { aresOracle } from './ares.ts';
import { PC_ENGINE } from './pc-engine-console.ts';

// Runs `use` with the path of the disc's cue sheet, beside which its files are.
function withDisc<T>({ sheet, files }: Disc, use: (sheet: string, folder: string) => T): T {
  const folder = mkdtempSync(join(tmpdir(), 'ugm-pc-engine-cd-'));
  try {
    writeFileSync(join(folder, 'disc.cue'), sheet);
    for (const [name, bytes] of files) writeFileSync(join(folder, name), bytes);
    return use(join(folder, 'disc.cue'), folder);
  } finally {
    rmSync(folder, { recursive: true });
  }
}

partsOnlyTest('ares\'s CD-ROM unit gives, for each run of checks/pc-engine-cd-ares.ts, the text whose SHA-256 the check records', async (t) => {
  const exe = await aresOracle({ ...PC_ENGINE, name: 'pc-engine-cd', revision: ARES_REVISION });
  if (!exe) return t.skip('this host has no git, C compiler or C++ compiler');
  const got = withDisc(discFiles(), (sheet) =>
    RUNS.map(([, steps]) => sha256(new Uint8Array(execFileSync(exe, [sheet], { input: oracleInput(steps), maxBuffer: 1 << 28 })))));
  assert.deepEqual(got, ARES_GAVE);
});

partsOnlyTest('ares\'s whole PC Engine with its CD-ROM unit gives, for each run of UGM\'s disc, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await aresOracle(PC_ENGINE);
  if (!exe) return t.skip('this host has no git, C compiler or C++ compiler');
  const got = withDisc(consoleDisc(), (sheet, folder) => WHOLE.map((run) => {
    const card = join(folder, 'card.pce');
    writeFileSync(card, program());
    return sha256(new Uint8Array(execFileSync(exe, [card, 'Arcade Card Pro', String(run.frames), String(run.buttons), sheet, String(run.from)], { maxBuffer: 1 << 26 })));
  }));
  assert.deepEqual(got, WHOLE.map((run) => run.ares));
});
