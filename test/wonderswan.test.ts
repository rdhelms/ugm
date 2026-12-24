// Checks of what machines/wonderswan does and checks/wonderswan-ares.ts does not compare: the cartridge's clock against
// the calendar, the picture that is held upright, the interrupt of a key, and the sound that comes out.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { Session } from '../src/index.ts';
import { wasm } from '../src/wasm.ts';
import { boot, cartridge, testCard, type Card } from '../checks/wonderswan-ares.ts';
import { mem, word } from '../checks/asm86.ts';
import { machineDesign } from './load.ts';

const design = machineDesign('wonderswan', 'wonderswan');
const FRAME = 159 * 256;
const started = (rom: Uint8Array): Session => {
  const s = new Session(design, wasm);
  s.load('boot', boot());
  s.load('cartridge', rom);
  return s;
};
const cells = (s: Session, path: string): Uint32Array => {
  const slot = s.machine.memSlot(path);
  const out = new Uint32Array(s.design.mems[slot].size);
  s.machine.copyMemory(slot, out);
  return out;
};

test('the clock of a WonderSwan cartridge starts at the host\'s time and follows the calendar over the ends of months and years', () => {
  for (const at of ['2023-12-31T23:59:59Z', '2024-02-28T23:59:59Z', '2024-02-29T23:59:59Z', '2025-02-28T23:59:59Z', '2026-04-30T12:59:59Z', '2026-10-31T23:59:59Z']) {
    const s = started(cartridge({ clock: true }));
    const from = Date.parse(at);
    s.setInput('now', BigInt(from / 1000));
    for (const seconds of [0, 1]) {
      s.run(seconds === 0 ? 1536000 : 3072000);
      const d = new Date(from + seconds * 1000);
      const told = [...cells(s, 'board.clock_chip.time')].map((v) => v.toString(16).padStart(2, '0'));
      const want = [d.getUTCFullYear() % 100, d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCDay(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()];
      assert.deepEqual(told, want.map((v) => String(v).padStart(2, '0')), `${seconds} s after ${at}`);
    }
  }
});

test('a WonderSwan that is held upright shows its picture turned to the left', () => {
  const pictures = [0x04, 0x02].map((held) => {
    const card: Card = { mode: 0, data: [[0x1000, Array.from({ length: 2048 }, (_, k) => (k & 1 ? 0 : k * 7))], [0x2000, Array.from({ length: 4096 }, (_, k) => k ^ (k >> 5))]],
      ports: [[0x15, held], [0x07, 0x02], [0x1c, 0x20], [0x1d, 0x64], [0x20, 0x10], [0x21, 0x32], [0x00, 1], [0x14, 1]] };
    return started(cartridge(card)).run(4 * FRAME).frames.at(-1)!;
  });
  const [level, upright] = pictures;
  assert.deepEqual([level.width, level.height, upright.width, upright.height], [224, 144, 144, 224]);
  assert.ok(new Set(level.rgba).size > 3, 'a picture is drawn');
  const dot = (f: typeof level, x: number, y: number): number[] => [...f.rgba.subarray(4 * (y * f.width + x), 4 * (y * f.width + x) + 3)];
  for (let y = 0; y < 144; y++) for (let x = 0; x < 224; x += 5) assert.deepEqual(dot(upright, y, 223 - x), dot(level, x, y));
});

test('a key that is pressed asks the WonderSwan\'s processor for an interrupt, one for each press', () => {
  const s = started(cartridge({ code: (a) => {
    a.db(0xc7, 0x06).dw(0x104).dwLabel('key').mov(word(mem('', 0x106)), 0xf000).mov(word(mem('', 0x500)), 0);
    for (const [port, v] of [[0xb0, 0x40], [0xb5, 0x40], [0xb6, 0xff], [0xb2, 0x02]]) a.mov('al', v).out(port, 'al');
    a.sti().label('wait').db(0xf4).jmp('wait');
    a.label('key').inc(word(mem('', 0x500))).mov('al', 0x02).out(0xb6, 'al').iret();
  } }));
  const A = 1n << 8n;
  const counts = [0n, A, A, 0n, A, 0n].map((keys) => {
    s.setInput('keys', keys);
    s.run(2 * FRAME);
    return cells(s, 'board.ram')[0x280];
  });
  assert.deepEqual(counts, [0, 1, 1, 1, 2, 2]);
});

test('the test card\'s bass note comes out of the WonderSwan at its pitch', () => {
  const s = started(testCard());
  s.run(12 * FRAME);
  const out = s.run(60 * FRAME).audio[0]; // within the 80 frames of the first bass note
  for (const side of out.channels) {
    // How much of the frequency `hz` the sound holds.
    const strength = (hz: number): number => {
      const step = (2 * Math.PI * hz) / 24000;
      return Math.hypot(side.reduce((m, v, k) => m + v * Math.cos(step * k), 0), side.reduce((m, v, k) => m + v * Math.sin(step * k), 0));
    };
    const heard = Array.from({ length: 101 }, (_, k) => [strength(170 + k), 170 + k]).sort(([a], [b]) => b - a)[0][1];
    assert.equal(heard, 220);
  }
});
