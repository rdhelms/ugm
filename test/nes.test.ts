// Evidence for machines/nes: test programs written for this project (test/nes-programs.ts), run on the reference
// interpreter through the host boundary. Their expected pictures and values are written from the NESdev wiki's
// descriptions of the hardware; they are not recorded from a console.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Session, type VideoFrame } from '../src/index.ts';
import { design } from './load.ts';
import { ntscColor } from './nes-palette.ts';
import { nrom, PICTURE } from './nes-programs.ts';

const NES = design('nes', 'machines/mos6502', 'machines/nes');
const FRAME_TICKS = 341 * 262;

function boot(file: Uint8Array): Session {
  const s = new Session(NES);
  s.load('cartridge', file);
  return s;
}

function nextFrame(s: Session): VideoFrame {
  const out = s.run(2 * FRAME_TICKS, { untilFrame: true });
  assert.equal(out.frames.length, 1, 'a frame is produced within two frame times');
  return out.frames[0];
}

const ram = (s: Session, at: number) => Number(s.machine.mems[s.machine.memSlot('ram')][at]);

test('the host learns the NES from info: NTSC master clock / 4, a 256x240 screen, the cartridge and its battery RAM', () => {
  const s = new Session(NES);
  assert.deepEqual(s.info.clock, { num: 236250000n, den: 44n });
  assert.deepEqual(s.info.video, [{ name: 'screen', width: 256, height: 240 }]);
  assert.deepEqual(s.info.inputs.map((i) => i.name), ['pad1', 'pad2', 'reset_button']);
  assert.deepEqual(s.info.media.map((m) => m.name), ['cartridge']);
  assert.deepEqual(s.info.save, [{ name: 'battery', bytes: 8192 }]);
  assert.equal(s.info.audio[0].rate.num * 5280n, 236250000n * s.info.audio[0].rate.den);
});

test('picture program: background tiles, palette, sprite 0 and its hit, NMI each frame, controller 1', () => {
  const s = boot(nrom(PICTURE));
  s.setInput('pad1', 0b1001_0001n); // Right, Up, A
  // The program waits for two vertical blanks after power-on, then sets up the picture and turns rendering on.
  const frames = [nextFrame(s), nextFrame(s), nextFrame(s), nextFrame(s)];
  const background = [0x0f, 0x16, 0x2a, 0x12];
  const expected = (x: number, y: number) => (x >= 50 && x < 58 && y >= 100 && y < 108 ? 0x30 : background[(x >> 3) & 3]);
  const last = frames[3];
  const wrong: string[] = [];
  for (let y = 0; y < 240; y++) {
    for (let x = 0; x < 256; x++) {
      const i = (y * 256 + x) * 4;
      const got = (last.rgba[i] << 16) | (last.rgba[i + 1] << 8) | last.rgba[i + 2];
      if (got !== ntscColor(expected(x, y)) && wrong.length < 5) wrong.push(`(${x}, ${y}): ${got.toString(16)}`);
    }
  }
  assert.deepEqual(wrong, []);
  const nmis = ram(s, 0x11);
  assert.ok(nmis >= 1, 'NMIs were counted');
  nextFrame(s);
  assert.equal(ram(s, 0x11), nmis + 1, 'one NMI per frame');
  assert.equal(ram(s, 0x12), 1, 'sprite 0 hit was seen');
  assert.equal(ram(s, 0x13), 0b1001_0001, 'controller 1 reads back in the order A, B, Select, Start, Up, Down, Left, Right');
  assert.equal(s.machine.reg('ppu.sprite0_hit'), 1n);
});

test('frames are 89342 ticks, or 89341 when an odd frame renders', () => {
  const s = boot(nrom(PICTURE));
  for (let i = 0; i < 4; i++) nextFrame(s);
  const a = nextFrame(s).tick;
  const b = nextFrame(s).tick;
  const c = nextFrame(s).tick;
  assert.deepEqual([b - a, c - b].sort(), [FRAME_TICKS - 1, FRAME_TICKS]);
});
