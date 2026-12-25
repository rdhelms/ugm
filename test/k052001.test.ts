// Checks of the 052001 (machines/k052001) that the evidence check checks/k052001-mame.ts rests on and does not itself make:
// MAME's 052001, built at test time (test/mame-processor.ts, test/m6809-oracle.cpp), gives for the cases of each opcode and
// postbyte exactly the bytes whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { MAME_SAW, UNITS, cases, memory } from '../checks/k052001-mame.ts';
import { CYCLES, caseBytes, digest } from '../checks/m6809-mame.ts';
import { processorOracle, type Processor } from './mame-processor.ts';

const K052001: Processor = {
  name: 'k052001',
  driver: ['m6809', 'KONAMI_052001'],
  files: [
    ['cpu/m6809/m6809.h', 'c59a3e8cd042e8ee79029a2a4439369422410c524dee517739f46794fd64d2c9'],
    ['cpu/m6809/m6809.cpp', '87fe1cd1b1f14e174101ec40f34db5e73c906d7bb661cb8bbf64765472f34333'],
    ['cpu/m6809/m6809inl.h', '91ca26d1bee69674406a1b5bd0045842dd905f2000dff092cb28f6c9d406d1c1'],
    ['cpu/m6809/m6809.lst', 'e382a8c379a9058bfd87479dd03d16d1599ec6dd6fdec362b579c248b9fad7a7'],
    ['cpu/m6809/konami.h', 'a26f50d71501148cf27265dee4eba2947e1a7a2494b8f8d86b3effe88dc28a09'],
    ['cpu/m6809/konami.cpp', '6af9fbb017e6b54f41c253a6800154031cb36335f309811a33d6a945f24933bc'],
    ['cpu/m6809/konami.lst', '0ff4187fab2db60c8369d74814f1754dc92fcefbbdf10c0c14be5f661d267c3a'],
    ['cpu/m6809/base6x09.lst', '1b71b73e97333ec01532e7b94196e879cc492c9004f9b12d12e0a1c49a5c2721'],
    ['cpu/m6809/m6809make.py', '4c64da3f52075a7cbe292d8fbf51ca04f29e02fece04fc24b68e75dd0d66e547'],
  ],
  // MAME's build makes the instructions' code from their lists, by its own program; the disassembler is left out.
  make: (dir) => {
    const at = join(dir, 'cpu', 'm6809');
    for (const name of ['m6809', 'konami']) writeFileSync(join(at, `${name}.hxx`), execFileSync('python3', ['-I', join(at, 'm6809make.py'), join(at, `${name}.lst`)], { maxBuffer: 1 << 26 }));
    writeFileSync(join(at, '6x09dasm.h'), 'struct m6809_disassembler : util::disasm_interface {};\nstruct konami_disassembler : util::disasm_interface {};\n');
  },
};

// What MAME gives for each case of each unit, a case's cycles after another's.
export function mameGives(exe: string): Uint8Array[] {
  const file = join(dirname(exe), 'runs', 'cases');
  mkdirSync(dirname(file), { recursive: true });
  const all = UNITS.map(cases);
  writeFileSync(file, Buffer.concat([memory(), Uint8Array.from(all.flat().flatMap(caseBytes))]));
  const got = execFileSync(exe, [file, String(CYCLES)], { maxBuffer: 1 << 28 });
  let at = 0;
  return all.map((list) => new Uint8Array(got.subarray(at, at += (4 * CYCLES + 1) * list.length)));
}

export const oracle = async (): Promise<string | null> => (spawnSync('python3', ['--version']).status === 0 ? processorOracle(K052001) : null);

partsOnlyTest('MAME\'s 052001 gives, for each unit of checks/k052001-mame.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler or no Python');
  assert.deepEqual(mameGives(exe).map(digest), MAME_SAW);
});
