// Checks of the SM510, SM511, SM512 and SM5A (machines/sm510) that the evidence check checks/sm510-mame.ts rests on and does not
// itself make: MAME's, built at test time (test/mame-processor.ts, test/sm510-oracle.cpp), give for the runs of each unit
// exactly the bytes whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { MAME_SAW, digests, runs } from '../checks/sm510-mame.ts';
import { processorOracle, type Processor } from './mame-processor.ts';

const SM510: Processor = {
  name: 'sm510',
  files: [
    ['cpu/sm510/sm500.cpp', '8144ca1b0a20d31ee994016f3fe3ae4d448e52c531ce0bdd598b67bc864c9a7e'],
    ['cpu/sm510/sm500.h', '2730f6036903d6029ab9e79ca303412e6655ad8513fe1a9c7169ce6eb064e272'],
    ['cpu/sm510/sm500op.cpp', '06eecf6dc5785e9ab63d35401bc97b89f294e9ac157cbaacbfb8ef60f3d6ea30'],
    ['cpu/sm510/sm510.cpp', '0c29272aacf488affca11284455a2c2c59725d6829db1ef1a4fc8d62644d5f45'],
    ['cpu/sm510/sm510.h', 'd425feb12eb6b55f21923fb9a2432ec7c148dde011de644b2494710d50e9178d'],
    ['cpu/sm510/sm510base.cpp', '0e1dbb71443e14ffba88ac1f54f51154babccdbdba7089680dc8bbac986a9bea'],
    ['cpu/sm510/sm510base.h', 'e6a11ad0d21f5f400fd2840861229f48685cefef9d9fd12172a77965cf4ca8ad'],
    ['cpu/sm510/sm510op.cpp', '59fa2aee4b3481fd739bc7ae5541f08e24a3e955334b47e7d357be9ac2eef920'],
    ['cpu/sm510/sm511.cpp', '294936395bb8fc79ec408c2ddb52dba5b5f34366f54450d6fb4b6f1c07d1def2'],
    ['cpu/sm510/sm511.h', '1eef7f6667fb5863036e8200eb2a2dae5d192d4fa4981ee576f9f83dbeb795ed'],
    ['cpu/sm510/sm5a.cpp', 'fc16c80e39c6bc7edc71397382af57d9838b0ce6d87e6369265cfb10c3af02f5'],
    ['cpu/sm510/sm5a.h', 'b1633288ada4f9683b0d002b89e92924f28c803b4c2eb908152d7c43e9e3a401'],
  ],
  // In place of MAME's disassemblers.
  make: (dir) => writeFileSync(join(dir, 'cpu', 'sm510', 'sm510d.h'), ['sm500', 'sm510', 'sm511', 'sm5a'].map((n) => `struct ${n}_disassembler : util::disasm_interface {};\n`).join('')),
};

partsOnlyTest('MAME\'s SM510, SM511, SM512 and SM5A give, for each unit of checks/sm510-mame.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await processorOracle(SM510);
  if (!exe) return t.skip('this host has no C++ compiler');
  const file = join(dirname(exe), 'runs', 'corpus');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, Buffer.concat(runs.map((r) => Uint8Array.from([r.model, r.direct, ...r.ram, ...r.melody, ...r.steps.flat()]))));
  assert.deepEqual(digests(new Uint8Array(execFileSync(exe, [file], { maxBuffer: 1 << 28 }))), MAME_SAW);
});
