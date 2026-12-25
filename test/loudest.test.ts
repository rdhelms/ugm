// A sample is read as two's complement (src/host.ts), so a machine whose sound is a sum that is never below 0 needs a bit
// above the largest sum: without it, the loudest sounds turn over and crackle. Each case holds everything that sounds on,
// at its loudest, by the machine's own registers.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { compiled } from '../src/compile.ts';
import type { Executor } from '../src/executor.ts';
import { Session } from '../src/host.ts';
import { machineDesign } from './load.ts';

type Held = { regs?: Record<string, number>; mems?: Record<string, number[]> };
const CASES: [machine: string, root: string, loudest: number, held: Held][] = [
  ['atari2600', 'atari2600', 30, { mems: { 'video.audv': [15, 15], 'video.audc': [0, 0], 'video.pulse': [15, 15] } }],
  ['apple2', 'apple2', 16, { regs: { cone: 1 } }],
  ['coco', 'coco', 32 * (2 * 63 + 127), { regs: { level: 63, 'pia1.orb': 2, 'pia1.ddrb': 2 } }],
  ['vic20', 'vic20', 16 * 4 * 15, { mems: { 'vic.r': [...Array(14).fill(0), 15], 'vic.bits': [255, 255, 255, 255] } }],
  ['apf-mp1000', 'apf_mp1000', 32, { regs: { level: 32 } }],
  ['vc4000', 'vc4000', (256 + 256 + 255) * 4 * 10, { regs: { latch: 15, shift: 0x0ffff, blast: 0xffff, 'video.level': 1 } }],
];

function hold(m: Executor, held: Held): void {
  for (const [path, v] of Object.entries(held.regs ?? {})) m.setReg(path, BigInt(v));
  for (const [path, list] of Object.entries(held.mems ?? {})) list.forEach((v, k) => m.setMemValue(m.memSlot(path), k, BigInt(v)));
}

for (const [machine, root, loudest, held] of CASES) {
  test(`the loudest sound of ${machine} is a sample above 0`, () => {
    const s = new Session(machineDesign(root, machine), compiled);
    let most = -Infinity;
    let least = Infinity;
    for (let k = 0; k < 4000; k++) {
      hold(s.machine, held);
      for (const v of s.run(1).audio[0].channels[0]) [most, least] = [Math.max(most, v), Math.min(least, v)];
    }
    assert.equal(most, loudest);
    assert.ok(least >= 0, `${least}`);
  });
}

test('the loudest sound of atari7800 is a sample above 0', () => {
  const s = new Session(machineDesign('atari7800', 'atari7800'), compiled);
  const rom = new Uint8Array(128 + 32768);
  rom.set([0x04, 0x40], 53); // two POKEYs
  s.load('cartridge', rom);
  const held: Held = { mems: { 'video.audv': [15, 15], 'video.audc': [0, 0], 'video.pulse': [15, 15] } };
  for (const p of ['pokey', 'pokey2']) held.mems![`cart.${p}.audc`] = [0x1f, 0x1f, 0x1f, 0x1f];
  const heard: number[] = [];
  for (let k = 0; k < 2000; k++) {
    hold(s.machine, held);
    heard.push(...s.run(1).audio[0].channels[0]);
  }
  assert.equal(Math.max(...heard), 148 * (30 * 21 + 640));
  assert.ok(Math.min(...heard) >= 0);
});
