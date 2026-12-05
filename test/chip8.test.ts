// Original test programs for machines/chip8, written in this repository. Each one checks one documented behaviour
// of CHIP-8 or SUPER-CHIP, and each behaviour on which interpreters differ under both settings of its parameter.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { elaborate, elaborateLink, LinkChecker, Machine, Session } from '../src/index.ts';
import { root, sources } from './load.ts';

const FRAME = 256;
const text = readFileSync(join(root, 'machines/chip8/chip8.ugm'), 'utf8');

// A machine running `program` (16-bit instructions from 0x200) on a chip8 with the given parameters.
function machine(params: string, program: number[], keys = 0n, entropy = 0n): Machine {
  const wrapper = `component t { in keys: u16; in entropy: u16; inst m: chip8(${params}); comb { m.keys = keys; m.entropy = entropy; } }`;
  const params0 = params === '' ? wrapper.replace('chip8()', 'chip8') : wrapper;
  const m = new Machine(elaborate([{ file: 'chip8.ugm', text }, { file: 't.ugm', text: params0 }], 't'));
  const slot = m.memSlot('m.program');
  program.forEach((op, k) => {
    m.setMemValue(slot, 2 * k, BigInt(op >> 8));
    m.setMemValue(slot, 2 * k + 1, BigInt(op & 0xff));
  });
  m.setInput('keys', keys);
  m.setInput('entropy', entropy);
  return m;
}

const run = (m: Machine, ticks: number): Machine => {
  for (let t = 0; t < ticks; t++) m.step();
  return m;
};
const reg = (m: Machine, k: number): number => Number(m.memValue(m.memSlot('m.v'), k));
const self = (index: number): number => 0x1000 | (0x200 + 2 * index); // a jump to the instruction at `index`
// A low-resolution pixel of the display.
const lores = (m: Machine, x: number, y: number): boolean => m.memValue(m.memSlot('m.fb'), 2 * y * 128 + 2 * x) !== 0n;

test('8XY6 and 8XYE shift VY into VX, or VX in place', () => {
  const program = [0x6003, 0x6181, 0x8016, 0x6203, 0x6381, 0x823e, self(6)];
  for (const [shiftVy, v0, v2] of [[1, 0x40, 0x02], [0, 0x01, 0x06]]) {
    const m = run(machine(`SHIFT_VY = ${shiftVy}`, program), FRAME);
    assert.deepEqual([reg(m, 0), reg(m, 2)], [v0, v2], `SHIFT_VY = ${shiftVy}`);
    assert.equal(reg(m, 15), shiftVy === 1 ? 1 : 0); // 8XYE's flag: bit 7 of 0x81 or of 0x03
  }
});

test('FX55 and FX65 leave I after the registers, or unchanged', () => {
  const program = [0xa300, 0x6005, 0x6106, 0xf155, 0xa300, 0xf265, self(6)];
  for (const [increment, i] of [[1, 0x303], [0, 0x300]]) {
    const m = run(machine(`MEM_INCREMENT_I = ${increment}`, program), FRAME);
    assert.equal(Number(m.reg('m.i')), i);
    assert.deepEqual([0x300, 0x301].map((a) => Number(m.memValue(m.memSlot('m.ram'), a))), [5, 6]);
    assert.deepEqual([reg(m, 0), reg(m, 1), reg(m, 2)], [5, 6, 0]);
  }
});

test('BNNN jumps to NNN + V0, or BXNN to XNN + VX', () => {
  // 0x200: V0 = 2, V2 = 6, jump B20A; 0x20C: VA = 1 (from V0); 0x210: VA = 2 (from V2).
  const program = [0x6002, 0x6206, 0xb20a, self(3), 0, 0, 0x6a01, self(7), 0x6a02, self(9)];
  for (const [jumpVx, va] of [[0, 1], [1, 2]]) {
    assert.equal(reg(run(machine(`JUMP_VX = ${jumpVx}`, program), FRAME), 10), va);
  }
});

test('8XY1, 8XY2 and 8XY3 reset VF, or leave it', () => {
  for (const op of [0x8011, 0x8012, 0x8013]) {
    const program = [0x6f05, 0x6001, 0x6103, op, self(4)];
    assert.equal(reg(run(machine('VF_RESET = 1', program), FRAME), 15), 0);
    assert.equal(reg(run(machine('VF_RESET = 0', program), FRAME), 15), 5);
  }
});

test('sprites are cut at the edges of the display, or wrap around', () => {
  // The digit 0 (4 pixels wide) at x = 62: its right half falls off the display.
  const program = [0x603e, 0x6100, 0xa050, 0xd015, self(4)];
  const clip = run(machine('CLIP = 1', program), FRAME);
  const wrap = run(machine('CLIP = 0', program), FRAME);
  assert.ok(lores(clip, 62, 0) && lores(wrap, 62, 0));
  assert.equal(lores(clip, 0, 0), false);
  assert.equal(lores(wrap, 0, 0), true);
  // The starting place itself always wraps: x = 64 + 2 draws at 2.
  const start = run(machine('CLIP = 1', [0x6042, 0x6100, 0xa050, 0xd015, self(4)]), FRAME);
  assert.ok(lores(start, 2, 0));
});

test('DXYN ends the instructions of its frame, or does not', () => {
  // Draw, then count the instructions that run in the same frame (IPF = 11).
  const program = [0xa050, 0x6000, 0xd005, ...Array(20).fill(0x7101), self(23)];
  assert.equal(reg(run(machine('DISPLAY_WAIT = 1', program), FRAME), 1), 0);
  assert.equal(reg(run(machine('DISPLAY_WAIT = 0', program), FRAME), 1), 8);
  assert.equal(reg(run(machine('DISPLAY_WAIT = 1', program), 2 * FRAME), 1), 11); // the next frame runs in full
  // In low resolution only (SUPER-CHIP on the HP 48): it waits in low resolution, and not after 00FF (high).
  assert.equal(reg(run(machine('SCHIP = 1, DISPLAY_WAIT = 2', program), FRAME), 1), 0);
  const high = [0x00ff, 0xa050, 0x6000, 0xd005, ...Array(20).fill(0x7101), self(24)];
  assert.equal(reg(run(machine('SCHIP = 1, DISPLAY_WAIT = 2', high), FRAME), 1), 7);
});

test('the delay timer counts down once a frame, and FX07 reads it', () => {
  const m = run(machine('', [0x600a, 0xf015, self(2)]), 5 * FRAME);
  assert.equal(Number(m.reg('m.dt')), 6);
  // One instruction a frame: dt = 3 in frame 1; frame 2 starts by counting it down, then FX07 reads it.
  const read = run(machine('IPF = 1', [0x6003, 0xf015, 0xf107, self(3)]), 3 * FRAME);
  assert.equal(reg(read, 1), 2);
});

test('the sound timer sounds the speaker until it reaches 0', () => {
  const s = new Session(elaborate(sources('machines/chip8'), 'chip8_vip'));
  s.load('program', Uint8Array.from([0x60, 0x05, 0xf0, 0x18, 0x12, 0x04]));
  const samples = Array.from(s.run(8 * FRAME).audio[0].channels[0]);
  assert.ok(samples.slice(0, FRAME).some((x) => x !== 0));
  assert.ok(samples.slice(6 * FRAME).every((x) => x === 0));
  assert.equal(samples.filter((x) => x !== 0).length, 5 * FRAME - 1); // from the tick after FX18 to frame 5's start
});

test('EX9E and EXA1 skip on held keys; FX0A waits for a key to be pressed and released', () => {
  const skip = [0x6005, 0xe09e, 0x6a01, 0xe0a1, 0x6b01, self(5)];
  const held = run(machine('', skip, 1n << 5n), FRAME);
  const free = run(machine('', skip, 0n), FRAME);
  assert.deepEqual([reg(held, 10), reg(held, 11)], [0, 1]);
  assert.deepEqual([reg(free, 10), reg(free, 11)], [1, 0]);
  const wait = machine('', [0xf30a, 0x6c01, self(2)]);
  run(wait, 2 * FRAME);
  assert.equal(reg(wait, 12), 0);
  wait.setInput('keys', 1n << 7n);
  run(wait, 2 * FRAME);
  assert.equal(reg(wait, 12), 0); // pressed, not yet released
  wait.setInput('keys', 0n);
  run(wait, FRAME);
  assert.deepEqual([reg(wait, 3), reg(wait, 12)], [7, 1]);
});

test('CXNN draws from the seeded generator: the same seed gives the same numbers', () => {
  const program = [0xc0ff, 0xc1ff, 0xc20f, self(3)];
  const a = run(machine('', program, 0n, 1234n), FRAME);
  const b = run(machine('', program, 0n, 1234n), FRAME);
  const c = run(machine('', program, 0n, 4321n), FRAME);
  assert.deepEqual([0, 1, 2].map((k) => reg(a, k)), [0, 1, 2].map((k) => reg(b, k)));
  assert.notDeepEqual([0, 1].map((k) => reg(a, k)), [0, 1].map((k) => reg(c, k)));
  assert.ok(reg(a, 2) < 16);
});

test('00E0 clears the display; FX29 and FX33 find a digit and write decimal digits', () => {
  const program = [0x6007, 0xf029, 0x6100, 0xd115, 0xa300, 0x60fe, 0xf033, self(7)];
  const m = run(machine('DISPLAY_WAIT = 0', program), FRAME);
  assert.equal(Number(m.reg('m.i')), 0x300);
  assert.deepEqual([0x300, 0x301, 0x302].map((a) => Number(m.memValue(m.memSlot('m.ram'), a))), [2, 5, 4]);
  assert.ok(lores(m, 0, 0)); // the top row of the digit 7 (0xF0)
  const cleared = run(machine('DISPLAY_WAIT = 0', [0x6007, 0xf029, 0x6100, 0xd115, 0x00e0, self(5)]), FRAME);
  assert.ok(m.memValue(m.memSlot('m.fb'), 0) !== 0n && cleared.memValue(cleared.memSlot('m.fb'), 0) === 0n);
});

test('SUPER-CHIP: high resolution, 16x16 sprites, the large font, scrolling, saved flags and exit', () => {
  const schip = 'SCHIP = 1, DISPLAY_WAIT = 0';
  const fb = (m: Machine, x: number, y: number) => m.memValue(m.memSlot('m.fb'), y * 128 + x) !== 0n;
  // High resolution, the large digit 8 (8x10) at (0, 0), scrolled down 2 and right 4.
  const program = [0x00ff, 0x6008, 0xf030, 0x6100, 0xd11a, 0x00c2, 0x00fb, self(7)];
  const m = run(machine(schip, program), FRAME);
  assert.equal(m.reg('m.hires'), 1n);
  assert.equal(Number(m.reg('m.i')), 0xa0 + 80);
  // The large 8's top row is 0xFF (0xF0 widened): pixels 0-7 of row 0, now at row 2, columns 4-11.
  assert.ok(fb(m, 4, 2) && fb(m, 11, 2) && !fb(m, 3, 2) && !fb(m, 12, 2));
  assert.ok(!fb(m, 4, 0) && !fb(m, 4, 1));
  // DXY0 draws 16 rows of 16 pixels: here the sprite at 0x20A has a pixel at each end of its first and last rows.
  const sprite = [0x8001, ...Array(14).fill(0), 0x8001];
  const big = run(machine(schip, [0x00ff, 0xa20a, 0x6000, 0xd000, self(4), ...sprite]), FRAME);
  assert.ok(fb(big, 0, 0) && fb(big, 15, 0) && fb(big, 0, 15) && fb(big, 15, 15) && !fb(big, 1, 0) && !fb(big, 0, 16));
  // Scrolling left undoes scrolling right.
  const back = run(machine(schip, [...program.slice(0, 7), 0x00fc, self(8)]), FRAME);
  assert.ok(fb(back, 0, 2) && fb(back, 7, 2) && !fb(back, 8, 2));
  // Saved flags, low resolution again, and exit.
  const flags = run(machine(schip, [0x6011, 0x6122, 0xf175, 0x6000, 0x6100, 0xf185, 0x00fe, 0x00fd, 0x6a01]), FRAME);
  assert.deepEqual([reg(flags, 0), reg(flags, 1), reg(flags, 10)], [0x11, 0x22, 0]);
  assert.equal(flags.reg('m.halted'), 1n);
  assert.equal(flags.reg('m.hires'), 0n);
  // Without SUPER-CHIP these instructions do nothing.
  const plain = run(machine('SCHIP = 0', [0x00ff, 0x6008, 0xf030, self(3)]), FRAME);
  assert.equal(plain.reg('m.hires'), 0n);
  assert.equal(Number(plain.reg('m.i')), 0);
});

test('the SUPER-CHIP link finds DXY0, the one CHIP-8 instruction whose meaning SUPER-CHIP changes', () => {
  const link = elaborateLink(sources('machines/chip8'), 'chip8_extension');
  const program = Uint8Array.from([0x60, 0x00, 0xa0, 0x50, 0xd0, 0x00, 0x12, 0x06]);
  const [lower, higher] = [new Machine(link.lower), new Machine(link.higher)];
  for (const m of [lower, higher]) program.forEach((b, a) => m.setMemValue(m.memSlot('m.program'), a, BigInt(b)));
  const r = new LinkChecker(link, lower, higher).run(FRAME, 1);
  assert.equal(r.ended, 'diverged');
  assert.ok(r.divergence!.differences.some((d) => d.path === 'm.fb'));
});
