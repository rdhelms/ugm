// Checks of the 8088's interrupt inputs (machines/i8088) on programs written here. They check this description's
// own behaviour, which the SingleStepTests corpus does not exercise: no claim rests on them.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { Session } from '../src/index.ts';
import { compiled } from '../src/compile.ts';
import { machineDesign } from './load.ts';

const design = machineDesign('i8088_bench', 'i8088');

// A bench whose memory holds a program at 0100:0000, with SS:SP at 0000:8000 and the interrupt vectors given.
function bench(program: number[], vectors: Record<number, [number, number]>): Session {
  const s = new Session(design, compiled);
  const m = (s as unknown as { machine: import('../src/executor.ts').Executor }).machine;
  const ram = m.memSlot('ram');
  program.forEach((b, k) => m.setMemValue(ram, 0x1000 + k, BigInt(b)));
  for (const [n, [seg, off]] of Object.entries(vectors)) {
    const a = Number(n) * 4;
    [off & 255, off >> 8, seg & 255, seg >> 8].forEach((b, k) => m.setMemValue(ram, a + k, BigInt(b)));
  }
  const sr = m.memSlot('cpu.sr');
  m.setMemValue(sr, 1, 0x0100n); // CS
  m.setMemValue(sr, 2, 0x0000n); // SS
  m.setMemValue(m.memSlot('cpu.r'), 4, 0x8000n); // SP
  m.setRegValue(m.regSlot('cpu.ip'), 0n);
  m.setRegValue(m.regSlot('cpu.pf'), 0n);
  return s;
}

const reg = (s: Session, path: string): number => Number((s as unknown as { machine: import('../src/executor.ts').Executor }).machine.reg(path));
const word = (s: Session, a: number): number => {
  const m = (s as unknown as { machine: import('../src/executor.ts').Executor }).machine;
  return Number(m.memValue(m.memSlot('ram'), a)) | (Number(m.memValue(m.memSlot('ram'), a + 1)) << 8);
};
const cs = (s: Session): number => {
  const m = (s as unknown as { machine: import('../src/executor.ts').Executor }).machine;
  return Number(m.memValue(m.memSlot('cpu.sr'), 1));
};

test('the 8088 takes INTR while IF is set, reading the vector in its second acknowledge cycle', () => {
  // STI; JMP $ (EB FE); HLT, which is the handler of vector 8, at 0100:0003.
  const s = bench([0xFB, 0xEB, 0xFE, 0xF4], { 8: [0x0100, 0x0003] });
  s.run(200);
  assert.ok([1, 3].includes(reg(s, 'cpu.ip')), 'no interrupt is taken while INTR is low: the loop runs');
  s.setInput('vector', 8n);
  s.setInput('intr', 1n);
  s.run(200);
  assert.equal(reg(s, 'cpu.ip'), 4, 'the handler\'s HLT has run');
  assert.equal(word(s, 0x7FFE), 0xF202, 'FLAGS pushed first, with IF set');
  assert.equal(word(s, 0x7FFC), 0x0100, 'then CS');
  assert.equal([1, 3].includes(word(s, 0x7FFA)), true, 'then the IP of the next instruction');
  assert.equal(reg(s, 'cpu.flags') & 0x0200, 0, 'IF is cleared in the handler');
});

test('the 8088 takes a rise of NMI whatever IF holds, through vector 2, and HLT waits for it', () => {
  // HLT, with IF clear. The handler at 0300:0000 is HLT.
  const s = bench([0xF4], { 2: [0x0300, 0x0000], 8: [0x0400, 0x0000] });
  s.run(100);
  assert.equal(reg(s, 'cpu.ip'), 1, 'halted after HLT');
  s.setInput('intr', 1n);
  s.run(100);
  assert.equal(cs(s), 0x0100, 'INTR is not taken while IF is clear');
  s.setInput('nmi', 1n);
  s.run(200);
  assert.equal(cs(s), 0x0300);
  assert.equal(word(s, 0x7FFA), 1, 'the IP pushed is that after HLT');
});
