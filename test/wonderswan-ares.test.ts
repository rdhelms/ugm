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
import { V30MZ_CHANGES } from './v30mz-ares-changes.ts';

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
  changes: [
    ...V30MZ_CHANGES,
    // What WSHWTest's README and tables say of the console: the sweep needs its channel, and writing its time restarts
    // its count; a sound DMA of no bytes does not start; port 48 has the DMA's direction in the bit that sets it; a
    // serial port that is off holds no byte to send, and port B3 tells that one can be sent only while the port is on;
    // and a port that is not there reads as 0 on the Color in every mode.
    { file: 'ws/apu/channel3.cpp', from: 'if(io.sweep && ', to: 'if(io.enable && io.sweep && ' },
    { file: 'ws/apu/io.cpp', from: '    channel3.io.sweepTime = data.bit(0,4);', to: '    channel3.io.sweepTime = channel3.state.sweepCounter = data.bit(0,4);\n    state.sweepClock = 0;' },
    { file: 'ws/apu/io.cpp', from: '    dma.io.enable    = data.bit(7);', to: '    dma.io.enable    = data.bit(7) && dma.io.length;' },
    { file: 'ws/cpu/io.cpp', from: '    data.bit(0) = dma.direction;', to: '    data.bit(6) = dma.direction;' },
    { file: 'ws/serial/serial.cpp', from: '    data.bit(2) = !state.txFull;', to: '    data.bit(2) = state.enable && !state.txFull;' },
    { file: 'ws/serial/serial.cpp', from: '      state.txFull = 1;', to: '      state.txFull = state.enable;' },
    { file: 'ws/serial/serial.cpp', from: '    state.enable    = data.bit(7);', to: '    state.enable    = data.bit(7);\n    if (!state.enable) state.txFull = 0;' },
    { file: 'ws/memory/memory.cpp', from: '  return system.color() ? 0x00 : 0x90;', to: '  return SoC::ASWAN() ? 0x90 : 0x00;' },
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
