// The SH-2 of ares, built at test time (ares.ts, sh2-ares-oracle.cpp), on the cases of checks/sh2-ares.ts.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ARES_REVISION, INSTRUCTIONS, RAM_WORDS, REGISTERS, UNITS, cases, program, programStart } from '../checks/sh2-ares.ts';
import { aresFolder, type AresConsole } from './ares.ts';

export const SH2: AresConsole = {
  name: 'sh2',
  revision: ARES_REVISION,
  folders: ['ares/component/processor/sh2', 'thirdparty'],
  units: ['ares/component/processor/sh2/sh2.cpp', 'thirdparty/sljitAllocator.cpp', 'thirdparty/sljit/sljit_src/sljitLir.c'],
  changes: [
    // ares has address errors, and its interpreter alone, by one switch.
    { file: 'component/processor/sh2/accuracy.hpp', from: 'bool Reference = 0', to: 'bool Reference = 1' },
    // After an illegal instruction ares goes on 2 bytes after the address in the table of vectors.
    { file: 'component/processor/sh2/exceptions.cpp', from: '= 0x04;\n  push(SR);\n  push(PC - 4);\n  jump(', to: '= 0x04;\n  push(SR);\n  push(PC - 4);\n  branch(' },
    { file: 'component/processor/sh2/exceptions.cpp', from: 'push(PPC - 4);\n  jump(', to: 'push(PPC - 4);\n  branch(' },
  ],
  apart: false,
  resource: '',
};

// What ares gives for each unit.
export function aresGives(exe: string): Uint32Array[] {
  const dir = join(aresFolder(SH2), 'runs');
  mkdirSync(dir, { recursive: true });
  const programs = UNITS.length - INSTRUCTIONS.length;
  const all = INSTRUCTIONS.map((_, k) => cases(k));
  const words = [all.flat().length, ...all.flat().flatMap((c) => [...c.registers, c.cache, c.code.length, ...c.code]), programs];
  const file = join(dir, 'cases');
  writeFileSync(file, Buffer.concat([
    new Uint8Array(new Uint32Array(words).buffer),
    ...Array.from({ length: programs }, (_, k) => [new Uint8Array(new Uint32Array(programStart(k)).buffer), new Uint8Array(program(k).buffer)]).flat(),
  ]));
  const got = execFileSync(exe, [file], { maxBuffer: 1 << 28 });
  const out = new Uint32Array(got.buffer.slice(got.byteOffset, got.byteOffset + got.length));
  let at = 0;
  const units = all.map((list) => {
    const from = at;
    for (const _ of list) at += REGISTERS + 1 + 3 * out[at + REGISTERS];
    return out.slice(from, at);
  });
  const each = REGISTERS + RAM_WORDS + 64 + 256 + 1024;
  for (let k = 0; k < programs; k++) units.push(out.slice(at, at += each));
  assert.equal(at, out.length);
  return units;
}
