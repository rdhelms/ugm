// Checks of the MOO reader (checks/moo.ts) on a file made here, with the chunks of the 8088's and the 80386's corpora:
// 16-bit and 32-bit registers and masks, memory, the queue, the bus cycles, an exception, and a chunk of a type that
// the reader does not know, which it skips.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { readMoo } from '../checks/moo.ts';

const le = (n: number, bytes: number): number[] => Array.from({ length: bytes }, (_, k) => (n / 2 ** (8 * k)) & 0xff);
const ascii = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));
const chunk = (type: string, payload: number[]): number[] => [...ascii(type), ...le(payload.length, 4), ...payload];

function file(tests: number[][], extra: number[] = []): Uint8Array {
  const head = chunk('MOO ', [1, 2, 0, 0, ...le(tests.length, 4), ...ascii('386E')]);
  const meta = chunk('META', [1, 0, 3, ...le(0x0f, 4), ...ascii('CLTS    '), ...le(tests.length, 4), ...le(0, 8), 0, 0, 0, 0]);
  return new Uint8Array([...head, ...meta, ...extra, ...tests.flat()]);
}

test('the MOO reader reads every chunk of a case, and skips a chunk it does not know', () => {
  const regs16 = chunk('REGS', [...le(0b11 | (1 << 12) | (1 << 13), 2), ...le(0x1234, 2), ...le(0xabcd, 2), ...le(0x100, 2), ...le(0xf002, 2)]);
  const mask16 = chunk('RMSK', [...le(1 << 13, 2), ...le(0xffef, 2)]);
  const ram = chunk('RAM ', [...le(2, 4), ...le(0x10100, 4), 0x90, ...le(0x10101, 4), 0xf4]);
  const queue = chunk('QUEU', [...le(2, 4), 0x90, 0xf4]);
  const cycle = [0x01, ...le(0x10100, 4), 2, 4, 0, 0, ...le(0x90, 2), 4, 1, 0, 0];
  const test1 = chunk('TEST', [
    ...le(0, 4),
    ...chunk('NAME', [...le(3, 4), ...ascii('nop')]),
    ...chunk('BYTS', [...le(2, 4), 0x90, 0xf4]),
    ...chunk('INIT', [...regs16, ...ram, ...queue]),
    ...chunk('FINA', [...chunk('REGS', [...le(1 << 12, 2), ...le(0x101, 2)]), ...mask16, ...chunk('RAM ', le(0, 4))]),
    ...chunk('CYCL', [...le(1, 4), ...cycle]),
    ...chunk('GMET', [1, 2, 3]),
    ...chunk('EXCP', [13, ...le(0x2fffe, 4)]),
    ...chunk('HASH', Array.from({ length: 20 }, (_, k) => k)),
  ]);
  const regs32 = chunk('RG32', [...le((1 << 2) | (1 << 10) | (1 << 17), 4), ...le(0xdeadbeef, 4), ...le(0xffff1234, 4), ...le(0xfffc0002, 4)]);
  const test2 = chunk('TEST', [...le(1, 4), ...chunk('INIT', [regs32].flat()), ...chunk('FINA', chunk('RG32', le(0, 4)))]);
  const moo = readMoo(file([test1, test2], chunk('RM32', [...le(1 << 17, 4), ...le(0xfffff72a, 4)])), { cycles: true });

  assert.deepEqual(moo.version, [1, 2]);
  assert.equal(moo.cpu, '386E');
  assert.deepEqual(moo.meta, { cpuType: 3, opcode: 0x0f, mnemonic: 'CLTS', cpuMode: 0 });
  assert.deepEqual(moo.masks, { eflags: 0xfffff72a });
  const [a, b] = moo.cases;
  assert.equal(a.name, 'nop');
  assert.deepEqual(a.bytes, [0x90, 0xf4]);
  assert.deepEqual(a.initial, { regs: { ax: 0x1234, bx: 0xabcd, ip: 0x100, flags: 0xf002 }, masks: null, ram: [[0x10100, 0x90], [0x10101, 0xf4]], queue: [0x90, 0xf4] });
  assert.deepEqual(a.final, { regs: { ip: 0x101 }, masks: { flags: 0xffef }, ram: [], queue: null });
  assert.deepEqual(a.cycles, [{ pins0: 1, address: 0x10100, segment: 2, memory: 4, io: 0, pins1: 0, data: 0x90, status: 4, tState: 1, queueOp: 0, queueByte: 0 }]);
  assert.deepEqual(a.exception, { number: 13, flagAddress: 0x2fffe });
  assert.equal(a.hash, '000102030405060708090a0b0c0d0e0f10111213');
  // A segment register of a 32-bit register chunk is its low 16 bits; the cycles are read only when asked for.
  assert.deepEqual(b.initial.regs, { eax: 0xdeadbeef, cs: 0x1234, eflags: 0xfffc0002 });
  assert.equal(readMoo(file([test1])).cases[0].cycles, null);

  assert.throws(() => readMoo(new Uint8Array(chunk('META', []))), /does not begin with a "MOO " chunk/);
  assert.throws(() => readMoo(file([test1]).subarray(0, 60)), /runs past its container's end/);
});
