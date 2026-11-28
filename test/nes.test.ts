// Evidence for machines/nes: test programs written for this project (test/nes-programs.ts), run on the reference
// interpreter through the host boundary. Their expected pictures and values are written from the NESdev wiki's
// descriptions of the hardware; they are not recorded from a console.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Session, type InputEvent, type VideoFrame } from '../src/index.ts';
import { compiled } from '../src/compile.ts';
import { describe, lockstep } from '../src/lockstep.ts';
import { design } from './load.ts';
import { ntscColor } from './nes-palette.ts';
import { nrom, picture, REGISTERS } from './nes-programs.ts';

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

const ram = (s: Session, at: number) => Number(s.machine.memValue(s.machine.memSlot('ram'), at));

test('the host learns the NES from info: NTSC master clock / 4, a 256x240 screen, the cartridge and its battery RAM', () => {
  const s = new Session(NES);
  assert.deepEqual(s.info.clock, { num: 236250000n, den: 44n });
  assert.deepEqual(s.info.video, [{ name: 'screen', width: 256, height: 240 }]);
  assert.deepEqual(s.info.inputs.map((i) => i.name), ['pad1', 'pad2', 'reset_button']);
  assert.deepEqual(s.info.media.map((m) => m.name), ['cartridge']);
  assert.deepEqual(s.info.save, [{ name: 'battery', bytes: 8192 }]);
  assert.equal(s.info.audio[0].rate.num * 5280n, 236250000n * s.info.audio[0].rate.den);
});

test('picture program: background tiles, fine and coarse scrolling, palette, sprite 0 and its hit, sprite overflow, NMI each frame, controller 1', () => {
  const s = boot(nrom(picture(11, 5)));
  s.setInput('pad1', 0b1001_0001n); // Right, Up, A
  // The program waits for two vertical blanks after power-on (a wait loop that reads $2002 in the dot where the flag
  // would be set misses that frame's flag), then sets up the picture and turns rendering on.
  const frames = Array.from({ length: 6 }, () => nextFrame(s));
  const background = [0x0f, 0x16, 0x2a, 0x12];
  // Scrolled 11 dots right: the tile at x is that of column (x + 11) >> 3, also past the right edge, where
  // nametable $2400 mirrors $2000. Scrolled 5 lines down: lines 235..239 show the first rows of nametable $2800,
  // which the program left empty (tile 0, colour $0F).
  const expected = (x: number, y: number) =>
    x >= 50 && x < 58 && y >= 100 && y < 108 ? 0x30 : y >= 235 ? 0x0f : background[((x + 11) >> 3) & 3];
  const last = frames[5];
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
  assert.equal(ram(s, 0x14), 1, 'sprite overflow was seen');
  assert.equal(ram(s, 0x13), 0b1001_0001, 'controller 1 reads back in the order A, B, Select, Start, Up, Down, Left, Right');
  assert.equal(s.machine.reg('ppu.sprite0_hit'), 1n);
});

test('frames are 89342 ticks, or 89341 when an odd frame renders', () => {
  const s = boot(nrom(picture()));
  for (let i = 0; i < 4; i++) nextFrame(s);
  const a = nextFrame(s).tick;
  const b = nextFrame(s).tick;
  const c = nextFrame(s).tick;
  assert.deepEqual([b - a, c - b].sort(), [FRAME_TICKS - 1, FRAME_TICKS]);
});

test('register program: $2007 read buffer and palette reads, increments, OAM byte 2, write toggle, mirroring', () => {
  const s = boot(nrom(REGISTERS));
  for (let i = 0; i < 4 && ram(s, 0x10) !== 1; i++) nextFrame(s);
  assert.equal(ram(s, 0x10), 1, 'the program finished');
  const got = Array.from({ length: 9 }, (_, i) => ram(s, 0x20 + i));
  assert.deepEqual(got.slice(1), [0x11, 0x22, 0x2c, 0xe3, 0x66, 0x77, 0x55, got[8] & 0x7f]);
  assert.equal(got[8] & 0x80, 0);
});

test('the compiled tier agrees with the reference interpreter on the whole NES, running the picture program', () => {
  const log: InputEvent[] = [
    { tick: 0, kind: 'load', name: 'cartridge', bytes: nrom(picture(3, 1)) },
    { tick: 30000, kind: 'input', name: 'pad1', value: 0x81n },
  ];
  const v = lockstep(NES, compiled, log, 2 * FRAME_TICKS + 20000, { every: 4096 });
  assert.equal(v === null ? null : describe(v), null);
});
