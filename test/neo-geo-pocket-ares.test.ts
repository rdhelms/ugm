// Checks of the Neo Geo Pocket (machines/neo-geo-pocket) that the evidence check checks/neo-geo-pocket-ares.ts rests on
// and does not itself make: the whole Neo Geo Pocket of ares, built at test time (test/ares.ts,
// test/neo-geo-pocket-ares-oracle.cpp), gives for each of the check's runs exactly the bytes whose SHA-256 the check
// records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { ARES_REVISION, ARES_SAW, RUNS, type Run } from '../checks/neo-geo-pocket-ares.ts';
import { systemRom } from '../checks/neo-geo-pocket-rom.ts';
import { aresFolder, aresOracle, type AresConsole } from './ares.ts';

export const NEO_GEO_POCKET: AresConsole = {
  name: 'neo-geo-pocket',
  revision: ARES_REVISION,
  folders: ['ares/ngp', 'ares/component'],
  units: [
    ...['system', 'cartridge', 'cpu', 'apu', 'kge', 'psg'].map((d) => `ares/ngp/${d}/${d}.cpp`),
    'ares/component/processor/tlcs900h/tlcs900h.cpp', 'ares/component/processor/z80/z80.cpp', 'ares/component/audio/t6w28/t6w28.cpp',
    'thirdparty/sljitAllocator.cpp',
  ],
  apart: false,
  resource: '',
};

// What ares gives for a run.
export function aresGives(exe: string, run: Run, k: number): Uint8Array {
  const dir = join(aresFolder(NEO_GEO_POCKET), 'runs');
  mkdirSync(dir, { recursive: true });
  const rom = join(dir, `rom${run.color ? 'color' : ''}`);
  const cartridge = join(dir, `run${k}.ngp`);
  writeFileSync(rom, systemRom(run.color));
  writeFileSync(cartridge, run.cartridge());
  const args = [`[SNK] Neo Geo Pocket${run.color ? ' Color' : ''}`, rom, cartridge, String(run.keys ?? 0), String(run.frames)];
  return new Uint8Array(execFileSync(exe, args, { maxBuffer: 1 << 26 }));
}

partsOnlyTest('ares\'s whole Neo Geo Pocket gives, for each run of checks/neo-geo-pocket-ares.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await aresOracle(NEO_GEO_POCKET);
  if (!exe) return t.skip('this host has no git, C compiler or C++ compiler');
  assert.equal(RUNS.length, ARES_SAW.length);
  RUNS.forEach((run, k) => assert.equal(sha256(aresGives(exe, run, k)), ARES_SAW[k], run.name));
});
