// The whole Nintendo 64 of ares, built at test time (ares.ts, n64-ares-oracle.cpp), on the runs of checks/n64-ares.ts and on
// the test card.

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ARES_REVISION, DONE, LOG, LOGGED, TIMED, TIMES, type Logs, type Run } from '../checks/n64-ares.ts';
import { startRom } from '../checks/n64-start-rom.ts';
import { FRAME, STATE, testCard } from '../checks/n64-test-card.ts';
import { aresFolder, type AresConsole } from './ares.ts';
import { DRAWING_HEADERS, DRAWING_UNITS } from './rdp-ares.ts';
import { aresNintendo64 } from './vr4300-ares.ts';

// With its Vulkan part, which needs a Vulkan driver only where it draws.
const plain = aresNintendo64('n64', ARES_REVISION);
export const N64: AresConsole = {
  ...plain,
  units: [...plain.units, 'ares/n64/vulkan/vulkan.cpp', ...DRAWING_UNITS],
  changes: plain.changes!.filter((c) => c.to !== ''),
  flags: [...plain.flags!, '-DVULKAN'],
  include: DRAWING_HEADERS,
};

// What ares's console logs in a run.
export function aresLogs(exe: string, run: Run, k: number): Logs {
  const dir = join(aresFolder(N64), 'runs');
  mkdirSync(dir, { recursive: true });
  const [rom, start] = [join(dir, `run${k}.rom`), join(dir, 'start.rom')];
  writeFileSync(rom, run.rom());
  writeFileSync(start, startRom());
  const given = { pal: Number(!!run.pal), eeprom: run.eeprom ?? 0, ram: run.save === 'ram' ? 131072 : 0, flash: run.save === 'flash' ? 131072 : 0,
    log: LOG, times: TIMES, done: DONE, logged: LOGGED, timed: TIMED, ...Object.fromEntries((run.pads ?? []).map((held, n) => [`pad${n + 1}`, held])) };
  const got = execFileSync(exe, [rom, start, ...Object.entries(given).map(([name, v]) => `${name}=${v}`)], { maxBuffer: 1 << 24, stdio: ['ignore', 'pipe', 'pipe'] });
  const words = new Uint32Array(got.buffer.slice(got.byteOffset, got.byteOffset + got.length));
  return { log: words.slice(0, LOGGED), times: words.slice(LOGGED) };
}

// The dots of the test card's FRAMEth picture as ares's console shows it; null where this host has no Vulkan driver that can
// run it.
export function aresCard(exe: string, pal: boolean): Uint32Array | null {
  const dir = join(aresFolder(N64), 'runs');
  mkdirSync(dir, { recursive: true });
  const [rom, start] = [join(dir, 'card.rom'), join(dir, 'start.rom')];
  writeFileSync(rom, testCard());
  writeFileSync(start, startRom());
  const { status, stdout, stderr } = spawnSync(exe, [rom, start, `pal=${Number(pal)}`, `state=${STATE}`, `picture=${FRAME}`], { maxBuffer: 1 << 24, timeout: 300000 });
  if (status === 3) return null;
  assert.equal(status, 0, String(stderr));
  return new Uint32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + stdout.length));
}
