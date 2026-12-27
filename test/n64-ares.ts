// The whole Nintendo 64 of ares, built at test time (ares.ts, n64-ares-oracle.cpp), on the runs of checks/n64-ares.ts, on
// the test card, and on other cartridges.

import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ARES_REVISION, DONE, LOG, LOGGED, TIMED, TIMES, type Logs, type Run } from '../checks/n64-ares.ts';
import { startRom } from '../checks/n64-start-rom.ts';
import { FRAME, STATE, testCard } from '../checks/n64-test-card.ts';
import type { AresConsole } from './ares.ts';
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

// The files that a run reads, in a folder of its own: runs go on at the same time, and one that reads a file while another
// writes it over finds it empty.
function filesOf(cartridge: Uint8Array): { roms: [cartridge: string, start: string]; remove: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'ugm-n64-ares-'));
  const roms: [string, string] = [join(dir, 'cartridge.rom'), join(dir, 'start.rom')];
  writeFileSync(roms[0], cartridge);
  writeFileSync(roms[1], startRom());
  return { roms, remove: () => rmSync(dir, { recursive: true }) };
}

// What ares's console logs in a run.
export function aresLogs(exe: string, run: Run): Logs {
  const { roms, remove } = filesOf(run.rom());
  const given = { pal: Number(!!run.pal), eeprom: run.eeprom ?? 0, ram: run.save === 'ram' ? 131072 : 0, flash: run.save === 'flash' ? 131072 : 0,
    log: LOG, times: TIMES, done: DONE, logged: LOGGED, timed: TIMED, ...Object.fromEntries((run.pads ?? []).map((held, n) => [`pad${n + 1}`, held])) };
  const got = execFileSync(exe, [...roms, ...Object.entries(given).map(([name, v]) => `${name}=${v}`)], { maxBuffer: 1 << 24, stdio: ['ignore', 'pipe', 'pipe'] });
  remove();
  const words = new Uint32Array(got.buffer.slice(got.byteOffset, got.byteOffset + got.length));
  return { log: words.slice(0, LOGGED), times: words.slice(LOGGED) };
}

// The dots of a picture that ares's console shows of a cartridge, which `asked` names as n64-ares-oracle.cpp has it; null where
// this host has no Vulkan driver that can run it.
export async function aresPicture(exe: string, cartridge: Uint8Array, asked: Record<string, number>): Promise<Uint32Array | null> {
  const { roms, remove } = filesOf(cartridge);
  const { status, stdout, stderr } = await new Promise<{ status: unknown; stdout: Buffer; stderr: Buffer }>((done) => {
    execFile(exe, [...roms, ...Object.entries(asked).map(([name, v]) => `${name}=${v}`)], { encoding: 'buffer', maxBuffer: 1 << 24, timeout: 300000 },
      (error, stdout, stderr) => done({ status: error ? error.code : 0, stdout, stderr }));
  });
  remove();
  if (status === 3) return null;
  assert.equal(status, 0, String(stderr));
  return new Uint32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + stdout.length));
}
export const aresCard = (exe: string, pal: boolean): Promise<Uint32Array | null> => aresPicture(exe, testCard(), { pal: Number(pal), state: STATE, picture: FRAME });
