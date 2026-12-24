// Checks of the WonderSwan (machines/wonderswan) that the evidence check checks/wonderswan-ares.ts rests on and does not
// itself make: the whole WonderSwan of ares, built at test time (test/ares.ts, test/wonderswan-ares-oracle.cpp), gives
// for each of the check's runs exactly the bytes whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { ARES_REVISION, ARES_SAW, RUNS, bootRom, cartridge, type Run } from '../checks/wonderswan-ares.ts';
import { aresFolder, aresOracle, type AresConsole } from './ares.ts';

const ICONS = ['Auxiliary0', 'Auxiliary1', 'Auxiliary2', 'Headphones', 'Initialized', 'LowBattery', 'Orientation0', 'Orientation1', 'PoweredOn', 'Sleeping',
  'VolumeA0', 'VolumeA1', 'VolumeA2', 'VolumeB0', 'VolumeB1', 'VolumeB2', 'VolumeB3'];

export const WONDERSWAN: AresConsole = {
  name: 'wonderswan',
  revision: ARES_REVISION,
  folders: ['ares/ws', 'ares/component/processor/v30mz', 'ares/component/eeprom/m93lcx6'],
  units: [
    ...['apu', 'cartridge', 'cpu', 'eeprom', 'memory', 'ppu', 'serial', 'system'].map((d) => `ares/ws/${d}/${d}.cpp`),
    'ares/component/processor/v30mz/v30mz.cpp', 'ares/component/eeprom/m93lcx6/m93lcx6.cpp', 'thirdparty/sljitAllocator.cpp',
  ],
  apart: false,
  resource: `namespace Resource::Sprite::WonderSwan { inline const unsigned char ${ICONS.map((i) => `${i}[1] = {}`).join(', ')}; }`,
};

// What ares gives for a run.
export function aresGives(exe: string, run: Run, k: number): Uint8Array {
  const dir = join(aresFolder(WONDERSWAN), 'runs');
  mkdirSync(dir, { recursive: true });
  const { color, wide, ram, eeprom, clock } = { color: false, wide: true, ram: 0, eeprom: 0, clock: false, ...run.card };
  const boot = join(dir, `boot${color ? 'color' : ''}`);
  const rom = join(dir, `run${k}.ws`);
  writeFileSync(boot, bootRom(color));
  writeFileSync(rom, cartridge(run.card));
  const args = [`[Bandai] WonderSwan${color ? ' Color' : ''}`, boot, rom, wide ? '16' : '8', String(ram), String(eeprom), clock ? '1' : '0', String(run.keys ?? 0), String(run.frames)];
  return new Uint8Array(execFileSync(exe, args, { maxBuffer: 1 << 26 }));
}

partsOnlyTest('ares\'s whole WonderSwan gives, for each run of checks/wonderswan-ares.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await aresOracle(WONDERSWAN);
  if (!exe) return t.skip('this host has no git, C compiler or C++ compiler');
  assert.equal(RUNS.length, ARES_SAW.length);
  RUNS.forEach((run, k) => assert.equal(sha256(aresGives(exe, run, k)), ARES_SAW[k], run.name));
});
