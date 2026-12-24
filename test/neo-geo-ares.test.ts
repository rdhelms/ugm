// Checks of the Neo Geo (machines/neo-geo) that the evidence checks checks/neo-geo-ares.ts and checks/neo-geo-krom.ts rest on
// and do not themselves make: the whole Neo Geo of ares, built at test time (test/ares.ts, test/neo-geo-ares-oracle.cpp),
// gives for each of their runs exactly the bytes whose SHA-256 they record.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { ARES_REVISION, ARES_SAW, RUNS, startRom } from '../checks/neo-geo-ares.ts';
import { neoFile, shown, swapped } from '../checks/neo-geo-cartridge.ts';
import { ARES_SAW as KROM_SAW, FRAMES, kromCartridge } from '../checks/neo-geo-krom.ts';
import { neoGeoStartRom } from '../checks/neo-geo-start-rom.ts';
import { aresFolder, aresOracle, type AresConsole } from './ares.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';

const NEO_GEO: AresConsole = {
  name: 'neo-geo',
  revision: ARES_REVISION,
  folders: [
    ...['system', 'cpu', 'apu', 'lspc', 'opnb', 'controller', 'card'].map((d) => `ares/ng/${d}`),
    'ares/component/processor/m68000', 'ares/component/processor/z80', 'ares/component/arcade', 'ares/component/rtc/upd4990a', 'thirdparty/ymfm/src',
  ],
  units: [
    ...['system', 'cpu', 'apu', 'lspc', 'opnb', 'controller', 'card'].map((d) => `ares/ng/${d}/${d}.cpp`),
    'ares/component/processor/m68000/m68000.cpp', 'ares/component/processor/z80/z80.cpp', 'ares/component/arcade/dip-switches.cpp',
    'ares/component/rtc/upd4990a/upd4990a.cpp', ...['adpcm', 'opn', 'ssg'].map((u) => `thirdparty/ymfm/src/ymfm_${u}.cpp`),
  ],
  include: ['thirdparty/ymfm/src'],
  own: join(root, 'test', 'neo-geo-ares-oracle'),
  resource: '',
  apart: false,
};

partsOnlyTest('ares\'s whole Neo Geo gives, for each run of checks/neo-geo-ares.ts and checks/neo-geo-krom.ts, the bytes whose SHA-256 they record', async (t) => {
  const exe = await aresOracle(NEO_GEO);
  if (!exe) return t.skip('this host has no git, C compiler or C++ compiler');
  const dir = join(aresFolder(NEO_GEO), 'runs');
  mkdirSync(dir, { recursive: true });
  const [bios, colours] = [join(dir, 'bios'), join(dir, 'colours')];
  writeFileSync(colours, Uint8Array.from(Array.from({ length: 0x20000 }, (_, k) => shown(k & 0xffff, k >> 16 ? 1 : 0)).flatMap((c) => [c >> 16, (c >> 8) & 0xff, c & 0xff])));
  const ares = (run: { mvs?: boolean; frames: number; pads?: [number, number]; cabinet?: number }, rom: Uint8Array, cartridge: Uint8Array): Uint8Array => {
    const file = join(dir, 'cartridge.neo');
    writeFileSync(bios, swapped(rom));
    writeFileSync(file, cartridge);
    const args = [run.mvs ? 'MVS' : 'AES', bios, file, colours, run.frames, ...(run.pads ?? [0, 0]), run.cabinet ?? 0].map(String);
    return new Uint8Array(execFileSync(exe, args, { maxBuffer: 1 << 26 }));
  };
  assert.equal(RUNS.length, ARES_SAW.length);
  RUNS.forEach((run, k) => assert.equal(sha256(ares(run, (run.bios ?? startRom)(), neoFile(run.cartridge()))), ARES_SAW[k], run.name));
  // The picture is the first of what the oracle writes.
  const seen: Record<string, string> = {};
  for (const folder of Object.keys(KROM_SAW)) seen[folder] = sha256(ares({ frames: FRAMES }, neoGeoStartRom(), await kromCartridge(folder, nodeEnv.fetch)).subarray(0, 320 * 224 * 3));
  assert.deepEqual(seen, KROM_SAW);
});
