// Evidence for the 2A03's processor core (machines/nes/rp2a03.ugm: machines/mos6502 with decimal_enable = 0):
// the SingleStepTests 65x02 "nes6502" corpus (MIT licence, https://github.com/SingleStepTests/65x02), fetched
// into .cache at test time and never committed. Each case is compared on every bus cycle and the final state.
//
// The core differs from the 6502 only in the instructions that use decimal arithmetic, so by default this check
// runs every case of those 32 opcodes; the other opcodes are the 6502's, checked by test/mos6502.test.ts. With
// UGM_FULL=1 (npm run test:full) it runs every case of all 256 opcodes.

import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { elaborate } from '../src/index.ts';
import { Bench, corpusFile, loadCases } from './singlestep-6502.ts';
import { design, sources } from './load.ts';

const DECIMAL = [
  0x61, 0x65, 0x69, 0x6d, 0x71, 0x75, 0x79, 0x7d, // ADC
  0xe1, 0xe5, 0xe9, 0xeb, 0xed, 0xf1, 0xf5, 0xf9, 0xfd, // SBC
  0x63, 0x67, 0x6f, 0x73, 0x77, 0x7b, 0x7f, // RRA
  0xe3, 0xe7, 0xef, 0xf3, 0xf7, 0xfb, 0xff, // ISC
  0x6b, // ARR
];
const JAM = new Set([0x02, 0x12, 0x22, 0x32, 0x42, 0x52, 0x62, 0x72, 0x92, 0xb2, 0xd2, 0xf2]);
const OPCODES = process.env.UGM_FULL === '1' ? Array.from({ length: 256 }, (_, i) => i) : DECIMAL;

// The bench of machines/mos6502 with the core's decimal_enable tied as the 2A03 ties it.
const BENCH = `
component nes6502_bench {
  inst cpu: mos6502;
  inst ram: ram64k;
  wire data: u8;
  comb {
    data = cpu.rw == 1 ? ram.dout : cpu.dout;
    ram.addr = cpu.addr;
    ram.din = data;
    ram.we = !cpu.rw;
    cpu.din = data;
    cpu.clock_enable = 1;
    cpu.decimal_enable = 0;
    cpu.irq = 0;
    cpu.nmi = 0;
    cpu.res = 0;
    cpu.rdy = 1;
  }
}`;

test('the 2A03 ties its core\'s decimal_enable to 0', () => {
  const d = design('nes', 'machines/mos6502', 'machines/nes');
  const slot = d.signals.findIndex((s) => s.path === 'cpu.core.decimal_enable');
  const driver = d.comb.find((c) => c.signal === slot);
  assert.deepEqual(driver?.value, { k: 'const', w: 1, v: 0n });
});

before(async () => {
  const queue = [...OPCODES];
  const worker = async (): Promise<void> => {
    for (let op = queue.shift(); op !== undefined; op = queue.shift()) await corpusFile(op, 'nes6502');
  };
  await Promise.all(Array.from({ length: 8 }, worker));
});

const bench = new Bench(elaborate([...sources('machines/mos6502'), { file: 'nes6502_bench.ugm', text: BENCH }], 'nes6502_bench'));

for (const op of OPCODES) {
  test(`2A03 core opcode ${op.toString(16).padStart(2, '0')}`, async (t) => {
    const cases = await loadCases(op, 'nes6502');
    let passed = 0;
    const failures: string[] = [];
    for (const c of cases) {
      const f = bench.run(c, JAM.has(op));
      if (f === null) passed++;
      else if (failures.length < 3) failures.push(f);
    }
    t.diagnostic(`${passed}/${cases.length} cases pass`);
    assert.deepEqual(failures, [], `${passed}/${cases.length} cases pass`);
  });
}
