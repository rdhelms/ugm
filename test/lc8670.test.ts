// Checks of the LC86K87 (machines/lc8670) that the evidence check checks/lc8670-mame.ts rests on and does not itself make:
// MAME's, built at test time (test/mame-processor.ts, test/lc8670-oracle.cpp), gives for the instructions of each unit
// exactly the bytes whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { MAME_SAW, PLACES, compared, digests, rounds } from '../checks/lc8670-mame.ts';
import { processorOracle, type Processor } from './mame-processor.ts';

const LC8670: Processor = {
  name: 'lc8670',
  files: [
    ['cpu/lc8670/lc8670.cpp', 'c5140e511016eefa3ae937de5a6b85908d33661ad7b52b7bdd0e72bcfef80989'],
    ['cpu/lc8670/lc8670.h', 'cc0c7b911d9b06ea63a95c43915a5f1e41490673afa2cc15b325c2dd1b6ba4b2'],
  ],
  // In place of MAME's disassembler.
  make: (dir) => writeFileSync(join(dir, 'cpu', 'lc8670', 'lc8670dsm.h'), 'struct lc8670_disassembler : util::disasm_interface {};\n'),
};

partsOnlyTest('MAME\'s LC8670 gives, for each unit of checks/lc8670-mame.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await processorOracle(LC8670);
  if (!exe) return t.skip('this host has no C++ compiler');
  const file = join(dirname(exe), 'runs', 'corpus');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, Buffer.concat(rounds.flatMap(({ rom, flash, units }) => [rom, flash, ...units.flatMap((u) => [u.ram, u.xram,
    Uint8Array.from(u.steps.flatMap((s) => [s.pc & 255, s.pc >> 8, ...s.state, s.cell & 255, s.cell >> 8, s.points, compared(rom[s.pc])]))])])));
  assert.deepEqual(digests(new Uint8Array(execFileSync(exe, [String(16 * PLACES), file], { maxBuffer: 1 << 26 }))), MAME_SAW);
});
