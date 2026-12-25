// The processor of ares's Nintendo 64, built at test time (ares.ts, vr4300-ares-oracle.cpp), on the cases of
// checks/vr4300-ares.ts.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ARES_REVISION, RESULT, TABLE, UNITS, cases } from '../checks/vr4300-ares.ts';
import { aresFolder, type AresConsole } from './ares.ts';

// ares's Nintendo 64, for the driver test/<name>-ares-oracle.cpp: without its Vulkan part, which draws.
export const aresNintendo64 = (name: string, revision: string): AresConsole => ({
  name,
  revision,
  folders: ['ares/n64', 'ares/component', 'thirdparty'],
  units: [
    ...['memory', 'system', 'cartridge', 'cic', 'controller', 'dd', 'mi', 'vi', 'ai', 'pi', 'pif', 'ri', 'si', 'rdram', 'cpu', 'rsp', 'rdp', 'aleck64'].map((d) => `ares/n64/${d}/${d}.cpp`),
    'ares/component/processor/sm5k/sm5k.cpp', 'ares/component/arcade/dip-switches.cpp', 'thirdparty/sljitAllocator.cpp', 'thirdparty/sljit/sljit_src/sljitLir.c',
  ],
  changes: [
    // Its interpreters, which it calls the reference.
    { file: 'n64/accuracy.hpp', from: 'bool Reference = 0', to: 'bool Reference = 1' },
    // The one place that names the Vulkan part where it is left out.
    { file: 'n64/system/system.cpp', from: '    vulkan.load(node);\n', to: '' },
  ],
  // Without these instructions of an x86 processor ares rounds in other ways, which do not mark every inexact result.
  flags: process.arch === 'x64' ? ['-msse4.1'] : [],
  apart: false,
  resource: '',
});
export const VR4300 = aresNintendo64('vr4300', ARES_REVISION);

// What ares gives for each unit.
export function aresGives(exe: string): BigUint64Array[] {
  const dir = join(aresFolder(VR4300), 'runs');
  mkdirSync(dir, { recursive: true });
  const all = UNITS.map((_, k) => cases(k));
  const words: bigint[] = [BigInt(TABLE.length), ...TABLE.flat(), BigInt(all.flat().length)];
  for (const c of all.flat()) {
    words.push(BigInt(c.steps), BigInt(c.timed), BigInt(c.goesOn), ...c.r, c.hi, c.lo, c.pc, ...c.f, ...c.system, BigInt(c.link), BigInt(c.fcsr), c.latch, c.latch2,
      BigInt(c.words.length), ...c.words.map(([a, w]) => (BigInt(a) << 32n) | BigInt(w >>> 0)));
  }
  const file = join(dir, 'cases');
  writeFileSync(file, new Uint8Array(BigUint64Array.from(words).buffer));
  const got = execFileSync(exe, [file], { maxBuffer: 1 << 28 });
  const out = new BigUint64Array(got.buffer.slice(got.byteOffset, got.byteOffset + got.length));
  let at = 0;
  const units = all.map((list) => out.slice(at, at += list.length * RESULT));
  assert.equal(at, out.length);
  return units;
}
