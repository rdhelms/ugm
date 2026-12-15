// Checks of the 8086 assembler of checks/asm86.ts against encodings from Intel's 8086 Family User's Manual, and of a
// program it builds, run on the 8088 (machines/i8088).

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { Asm, byte, mem, word } from '../checks/asm86.ts';
import { Session } from '../src/index.ts';
import { machineDesign } from './load.ts';

const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join(' ');
const one = (f: (a: Asm) => void) => { const a = new Asm(); f(a); return hex(a.build()); };

test('the assembler encodes instructions as the 8086 manual gives them', () => {
  assert.equal(one((a) => a.mov('ax', 0x1234)), 'b8 34 12');
  assert.equal(one((a) => a.mov('bh', 5)), 'b7 05');
  assert.equal(one((a) => a.mov('ds', 'ax')), '8e d8');
  assert.equal(one((a) => a.mov('ax', 'es')), '8c c0');
  assert.equal(one((a) => a.mov(mem('', 0x449, 'es'), 'al')), '26 88 06 49 04');
  assert.equal(one((a) => a.mov('si', mem('bx+si', 2))), '8b 70 02');
  assert.equal(one((a) => a.mov(byte(mem('bp')), 7)), 'c6 46 00 07');
  assert.equal(one((a) => a.mov(word(mem('di', 300)), 1)), 'c7 85 2c 01 01 00');
  assert.equal(one((a) => a.cmp('bl', 3)), '80 fb 03');
  assert.equal(one((a) => a.add('cx', -1)), '83 c1 ff');
  assert.equal(one((a) => a.and(byte(mem('', 0x410)), 0xCF)), '80 26 10 04 cf');
  assert.equal(one((a) => a.xor('ax', 'ax')), '31 c0');
  assert.equal(one((a) => a.shl('ax')), 'd1 e0');
  assert.equal(one((a) => a.shr('bl', 'cl')), 'd2 eb');
  assert.equal(one((a) => a.rcr('dx').rcl('ax')), 'd1 da d1 d0');
  assert.equal(one((a) => a.div('bx').div(byte(mem('si')))), 'f7 f3 f6 34');
  assert.equal(one((a) => a.out('dx', 'al').in('al', 0x60).push('es').pop('ds').rep().stosw()), 'ee e4 60 06 1f f3 ab');
  assert.equal(one((a) => a.label('top').inc('cx').j('jnz', 'top').jmp('top').call('top')), '41 75 fd e9 fa ff e8 f7 ff');
});

test('a program the assembler builds runs on the 8088: a loop that sums 1 to 10 into memory', () => {
  const a = new Asm();
  a.xor('ax', 'ax').mov('cx', 10).label('next').add('ax', 'cx').j('loop', 'next').mov(mem('', 0x0200), 'ax').db(0xF4);
  const code = a.build();
  const s = new Session(machineDesign('i8088_bench', 'i8088'));
  const m = (s as unknown as { machine: import('../src/executor.ts').Executor }).machine;
  // The bench starts at FFFF:0000; put the program there.
  code.forEach((b, i) => m.setMemValue(m.memSlot('ram'), 0xFFFF0 + i, BigInt(b)));
  s.run(2000);
  const ram = (i: number) => Number(m.memValue(m.memSlot('ram'), i));
  assert.equal(ram(0x200) | (ram(0x201) << 8), 55);
});
