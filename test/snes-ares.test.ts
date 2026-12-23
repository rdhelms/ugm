// Checks of the SNES (machines/snes, machines/snes-ppu) that the evidence check checks/snes-ares.ts rests on and does
// not itself make: the whole SNES of ares, built at test time (test/ares.ts, test/snes-ares-oracle.cpp), with the sound
// unit's boot ROM (UGM's loader) as its argument, gives for each of the check's runs exactly the bytes whose SHA-256
// the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { ARES_REVISION, ARES_SAW, RUNS, build } from '../checks/snes-ares.ts';
import { aresFolder, aresOracle, type AresConsole } from './ares.ts';
import { machineDesign } from './load.ts';

const PROCESSORS = ['arm7tdmi', 'gsu', 'hg51b', 'spc700', 'upd96050', 'wdc65816'];

const SNES: AresConsole = {
  name: 'snes',
  revision: ARES_REVISION,
  folders: ['ares/sfc', 'mia/medium', 'mia/Database', ...PROCESSORS.map((p) => `ares/component/processor/${p}`)],
  units: [
    ...['cartridge', 'controller', 'coprocessor', 'cpu', 'dsp', 'expansion', 'memory', 'ppu', 'slot', 'smp', 'system'].map((d) => `ares/sfc/${d}/${d}.cpp`),
    'ares/sfc/ppu-performance/ppu.cpp',
    ...PROCESSORS.map((p) => `ares/component/processor/${p}/${p}.cpp`),
    'thirdparty/sljitAllocator.cpp',
  ],
  apart: false,
  // Only the light guns' crosshairs, which the oracle defines empty.
  resource: `namespace Resource::Sprite::SuperFamicom {
extern const unsigned char CrosshairBlue[1];
extern const unsigned char CrosshairGreen[1];
extern const unsigned char CrosshairRed[1];
}
`,
};

partsOnlyTest('ares\'s whole SNES gives, for each run of checks/snes-ares.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await aresOracle(SNES);
  if (!exe) return t.skip('this host has no git, C compiler or C++ compiler');
  // The boot ROM that the sound unit's description holds at power-on.
  const d = machineDesign('snes_sound', 'snes');
  const ipl = d.mems.find((m) => m.path === 'ipl');
  assert.ok(ipl && ipl.init !== null);
  const dir = join(aresFolder(SNES), 'runs');
  mkdirSync(dir, { recursive: true });
  const iplFile = join(dir, 'ipl.rom');
  writeFileSync(iplFile, Uint8Array.from(d.tables[ipl.init].values.map(Number)));
  const boards = join(aresFolder(SNES), 'src', 'mia', 'Database', 'Super Famicom Boards.bml');
  assert.equal(RUNS.length, ARES_SAW.length);
  RUNS.forEach((run, k) => {
    const cartridge = run.cartridge();
    const file = join(dir, `run${k}.sfc`);
    writeFileSync(file, build(cartridge));
    const bytes = new Uint8Array(execFileSync(exe, [iplFile, boards, file, String(run.frames), String(run.lines), String(run.buttons)], { maxBuffer: 1 << 26 }));
    assert.equal(sha256(bytes), ARES_SAW[k], run.name);
  });
});
