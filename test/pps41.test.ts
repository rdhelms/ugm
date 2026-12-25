// Checks of the PPS-4/1 processors (machines/pps41) that the evidence check checks/pps41-mame.ts rests on and does not
// itself make: MAME's, built at test time (test/mame-processor.ts, test/pps41-oracle.cpp), give for the runs of each unit
// exactly the bytes whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { MAME_SAW, digests, runs } from '../checks/pps41-mame.ts';
import { processorOracle, type Processor } from './mame-processor.ts';

const PPS41: Processor = {
  name: 'pps41',
  files: [
    ['cpu/pps41/mm75.cpp', 'bc716f6aaaed408abe499e3142d04cc04906856482444097227507b1da18956a'],
    ['cpu/pps41/mm75.h', '1bcbac72df9bae8fa544fef1ea0f02d9126675313b11c44ce78300e5886c8723'],
    ['cpu/pps41/mm75op.cpp', '0941a7cf18e2dff0eab976d9e78904143dbbffbfb4607c957368bead324c55c3'],
    ['cpu/pps41/mm76.cpp', 'a586274d05213d80d6e496d4e527f47f0738c5328400b919f5d90c4b2865e4d7'],
    ['cpu/pps41/mm76.h', '2e8cf67ef1c66eda1353a2821c3a90a36c7b408bdacd948cb7f6260919c4252e'],
    ['cpu/pps41/mm76op.cpp', '7f4da36d5ec10b4cc9ac7fd6b23bc24b9b081cd48a023425c215a216ea038d25'],
    ['cpu/pps41/mm78.cpp', '662b7c77f1845a2f62705b81f8bc9ea0cf81898501a14a6cae9ad4ccd254678e'],
    ['cpu/pps41/mm78.h', '6c2d32f5c34e43c9143db141a8b6ae7fabd7d03b7b66db09ff2ef564073b8137'],
    ['cpu/pps41/mm78la.cpp', 'ea04b81313da3bed75d784d14d15922ecca884f9a8f90412ee1bdde589a17f48'],
    ['cpu/pps41/mm78la.h', 'db43f5d446f01805e85610329d839e380ef9af7a8923a4a6df3167a9c122a48e'],
    ['cpu/pps41/mm78laop.cpp', '32e791732c7edcab560be2edfb5a8b85bacbc930dfa07a41e27f3dc96be1b10b'],
    ['cpu/pps41/mm78op.cpp', '72d49ee3be3697a92aa196174db50ad329e21c32d6d8a19f251bfee7b840b134'],
    ['cpu/pps41/pps41base.cpp', 'a544262d895a6a3fd539412c93d498e4df4c15807bc4c1cb77f3bd8357b22561'],
    ['cpu/pps41/pps41base.h', '99f739640d162b36b07df11930904393d92b143b3dea84d77dbc3dba5b01e694'],
  ],
  // In place of MAME's disassemblers.
  make: (dir) => writeFileSync(join(dir, 'cpu', 'pps41', 'pps41d.h'), ['mm76', 'mm78'].map((chip) => `struct ${chip}_disassembler : util::disasm_interface {};\n`).join('')),
};

partsOnlyTest('MAME\'s MM75, MM76EL, MM78, MM77LA and MM78LA give, for each unit of checks/pps41-mame.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await processorOracle(PPS41);
  if (!exe) return t.skip('this host has no C++ compiler');
  const file = join(dirname(exe), 'runs', 'corpus');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, Buffer.concat(runs.map((r) => Uint8Array.from([r.model, ...r.ram, ...r.steps.flat()]))));
  assert.deepEqual(digests(new Uint8Array(execFileSync(exe, [file], { maxBuffer: 1 << 28 }))), MAME_SAW);
});
