// UGM's test card for the Neo Geo's home console (machines/neo-geo, root neogeo_aes): a cartridge that this file builds,
// under UGM's licence. It fills the picture with twenty sprites side by side whose tiles have a colour each, writes two
// lines of text over them, and draws a ball of sixteen tiles that player 1 moves with the joystick, shrinks with A and lets grow
// with B, and seven smaller ones, each shrunk more than the one before. It holds a chord of four tones, one from each
// part of the YM2610: a sine from FM channel 1 (block 4, frequency number 1038), the square wave of the SSG's
// channel A (divider 190), and waves sampled for ADPCM-A (left) and ADPCM-B (right).
//
// The picture is compared with ares's (checks/neo-geo-ares.ts). The check here listens: it runs the card on the WebAssembly
// tier, with UGM's start-up ROM, and requires that the strongest frequency of each of the four tones, in what comes out from frame 60 on
// for half a second, is the one that the chip's manual and the samples give, to the nearest hertz of those from 40 Hz below it
// to 40 Hz above it, and that each is on its side or on both.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { abs, d, disp, imm, post, type Asm68k } from './asm68k.ts';
import { FILES } from './neo-geo-files.ts';
import { fixedTile, header, LSPC, neoFile, PALETTES, program, sized, spriteTile, swapped, WATCHDOG, type Cartridge } from './neo-geo-cartridge.ts';
import { BIOS, CALL, neoGeoStartRom } from './neo-geo-start-rom.ts';
import { assembleZ80 } from './z80asm.ts';

// ----- the picture -----

const list = <T>(n: number, f: (k: number) => T): T[] => Array.from({ length: n }, (_, k) => f(k));
export const FONT: Record<string, string> = { // 7 rows of 5 pixels, a row a character: its 5 bits, and 64
  A: 'NQQ_QQQ', B: '^QQ^QQ^', C: 'NQPPPQN', D: '^QQQQQ^', E: '_PP^PP_', G: 'NQPSQQO', H: 'QQQ_QQQ', I: 'NDDDDDN', J: 'GBBBBRL', K: 'QRTXTRQ',
  M: 'Q[UUQQQ', N: 'QYYUSSQ', O: 'NQQQQQN', R: '^QQ^TRQ', S: 'OPPNAA^', T: '_DDDDDD', U: 'QQQQQQN', V: 'QQQQQJD', W: 'QQQUUUJ', Y: 'QQJDDDD', ' ': '@@@@@@@',
};
export const glyph = (rows: string): number[][] => list(8, (y) => list(8, (x) => (y < 7 && x < 5 && ((rows.charCodeAt(y) >> (4 - x)) & 1) ? 1 : 2)));
const LETTERS = Object.keys(FONT);
// Tile 0x20 covers the picture's edge columns, and tile 0xFF is empty, as the call FIX_CLEAR has them.
export const FIXED = (): Uint8Array => {
  const tiles = new Uint8Array(0x20000);
  tiles.set(fixedTile(list(8, () => list(8, () => 2))), 0x20 * 32);
  LETTERS.forEach((c, k) => tiles.set(fixedTile(glyph(FONT[c])), (0x100 + k) * 32));
  return tiles;
};
// The tiles of a line of text.
export const written = (line: string): number[] => [...line].map((c) => 0x100 + LETTERS.indexOf(c));
const TEXT = ['UGM TEST CARD', 'JOYSTICK MOVES  A SHRINKS  B GROWS'];

// Sprite tiles: 1 to 15 of one colour, and 16 to 31 the ball, by its columns from the left.
const BALL = (x: number, y: number): number => {
  const [dx, dy] = [x - 31.5, y - 31.5];
  if (dx * dx + dy * dy > 31.8 * 31.8) return 0;
  const far = Math.sqrt((dx + 12) ** 2 + (dy + 12) ** 2);
  return Math.min(15, 1 + Math.floor(far / 3.2));
};
const SPRITES = (): Uint8Array => {
  const tiles = list(32, (k) => spriteTile(list(16, (y) => list(16, (x) => (k < 16 ? k : BALL(((k - 16) >> 2) * 16 + x, ((k - 16) & 3) * 16 + y))))));
  return sized(Uint8Array.from(tiles.flat()), 0x10000);
};

// A colour's word from its red, green and blue, 0 to 31 each.
export const colour = (r: number, g: number, b: number): number => ((r & 1) << 14) | ((g & 1) << 13) | ((b & 1) << 12) | ((r >> 1) << 8) | ((g >> 1) << 4) | (b >> 1);
const HUES = 20;
const wheel = (at: number): number => Math.max(0, Math.min(1, Math.abs((((at % 1) + 1) % 1) * 6 - 3) - 1));
// Palettes 16 to 35 have a hue each, from dark to light; 36 and 37 are the balls'.
const PALETTE_WORDS = (): number[] => [
  ...list(HUES, (h) => list(16, (k) => {
    const part = (turn: number): number => { const v = wheel(h / HUES + turn); return Math.round(k <= 8 ? (31 * v * k) / 8 : 31 * (v + ((1 - v) * (k - 8)) / 8)); };
    return k === 0 ? 0 : colour(part(0), part(2 / 3), part(1 / 3));
  })).flat(),
  ...list(16, (k) => (k === 0 ? 0 : colour(31, 31 - 2 * k, 31 - 2 * k))),
  ...list(16, (k) => (k === 0 ? 0 : colour(31 - 2 * k, 31 - k, 31))),
];

const FIRST_BALL = 21;
// The shrinking of the ball and where it is: words in RAM.
const [X, Y, SIZE] = [0x100000, 0x100002, 0x100004];

function code(a: Asm68k): void {
  const put = (at: number, v: number): void => { a.move('w', imm(v), abs(at)); };
  const write = (at: number, step: number, words: number[]): void => { put(LSPC, at); put(LSPC + 4, step); for (const w of words) put(LSPC + 2, w); };
  a.label('start').move('b', d(0), abs(WATCHDOG)).tst('b', abs(BIOS.USER_REQUEST)).b('ne', 'card').jmp(abs(CALL.SYSTEM_RETURN));
  a.label('card').move('b', imm(2), abs(BIOS.USER_MODE)).jsr(abs(CALL.FIX_CLEAR)).jsr(abs(CALL.LSP_1ST));
  put(PALETTES + 2, 0x7fff);
  put(PALETTES + 4, 0x0000);
  a.lea(abs('palettes'), 0).lea(abs(PALETTES + 16 * 32), 1).move('w', imm(PALETTE_WORDS().length - 1), d(7)).label('palette').move('w', post(0), post(1)).db('f', 7, 'palette');
  // The background: sprites 1 to 20, the first in its place and the others following it, 14 tiles each.
  put(LSPC, 64);
  put(LSPC + 4, 1);
  a.lea(abs('background'), 0).move('w', imm(HUES * 64 - 1), d(7)).label('tile').move('w', post(0), abs(LSPC + 2)).db('f', 7, 'tile');
  write(0x8201, 1, [(496 << 7) | 14, ...list(HUES - 1, () => 0x40)]);
  write(0x8401, 1, [0]);
  // The balls, of four sprites each.
  for (let ball = 0; ball < 8; ball++) {
    for (let k = 0; k < 4; k++) write((FIRST_BALL + 4 * ball + k) * 64, 1, list(4, (row) => [16 + 4 * k + row, (ball === 0 ? 36 : 37) << 8]).flat());
    if (ball === 0) continue;
    const size = 15 - 2 * ball;
    const at = FIRST_BALL + 4 * ball;
    write(0x8000 + at, 1, list(4, () => (size << 8) | (size * 17)));
    write(0x8200 + at, 1, [((496 - 144) << 7) | 4, 0x40, 0x40, 0x40]);
    write(0x8400 + at, 1, [[8, 68, 120, 164, 200, 228, 248][ball - 1] << 7]);
  }
  TEXT.forEach((line, k) => write(0x7000 + 32 * (20 - (line.length >> 1)) + 4 + 21 * k, 32, written(line)));
  put(X, 128);
  put(Y, 48);
  put(SIZE, 255);
  a.move('b', imm(4), abs(0x320000)).move('w', imm(7), abs(LSPC + 12)).moveToSr(imm(0x2000));
  a.label('hold').b('ra', 'hold');

  a.label('level1').tst('b', abs(BIOS.SYSTEM_MODE)).b('mi', 'picture').jmp(abs(CALL.SYSTEM_INT1));
  a.label('picture').push().move('w', imm(4), abs(LSPC + 12)).move('b', d(0), abs(WATCHDOG));
  // The ball as it is, and then what the player does with it, for the next picture.
  a.move('w', abs(SIZE), d(1)).move('w', d(1), d(0)).lsr('w', 4, 0).lsl('w', 8, 0).or('w', d(1), 0);
  put(LSPC, 0x8000 + FIRST_BALL);
  put(LSPC + 4, 1);
  for (let k = 0; k < 4; k++) a.move('w', d(0), abs(LSPC + 2));
  put(LSPC, 0x8200 + FIRST_BALL);
  a.move('w', imm(496), d(0)).sub('w', abs(Y), 0).lsl('w', 7, 0).ori('w', 4, d(0)).move('w', d(0), abs(LSPC + 2));
  for (let k = 0; k < 3; k++) put(LSPC + 2, 0x40);
  put(LSPC, 0x8400 + FIRST_BALL);
  a.move('w', abs(X), d(0)).lsl('w', 7, 0).move('w', d(0), abs(LSPC + 2));
  a.jsr(abs(CALL.SYSTEM_IO)).move('b', abs(BIOS.P1 + 2), d(3));
  const held = (bit: number, limit: number, at: number, step: number): void => {
    a.btst(bit, d(3)).b('eq', `no${bit}`).cmpi('w', limit, abs(at)).b('eq', `no${bit}`);
    if (step < 0) a.subq('w', -step, abs(at)); else a.addq('w', step, abs(at));
    a.label(`no${bit}`);
  };
  held(0, 0, Y, -2);
  held(1, 160, Y, 2);
  held(2, 0, X, -2);
  held(3, 256, X, 2);
  held(4, 3, SIZE, -4);
  held(5, 255, SIZE, 4);
  a.pop().rte();
  a.label('level2').label('level3').rte();
  a.label('player').label('demo_end').label('coin').rts();
  a.label('palettes').dcw(...PALETTE_WORDS());
  a.label('background').dcw(...list(HUES, (h) => list(32, (row) => [row < 14 ? 1 + row : 0, (16 + h) << 8]).flat()).flat());
}

// ----- the sound -----

const FM_RATE = 8000000 / 144;
const A_RATE = FM_RATE / 3;
const DELTA = 0x5000;
const B_RATE = (FM_RATE * DELTA) / 0x10000;
// One tone for each part: its frequency, and where it is heard.
const SAMPLES = { a: 83, b: 31 }; // the samples in a period of the two sampled waves
const TONES = [
  { name: 'FM', hz: (1038 * 8 * FM_RATE) / 2 ** 20, audio: 0, sides: [0, 1] },
  { name: 'SSG', hz: 125000 / 190, audio: 1, sides: [0] },
  { name: 'ADPCM-A', hz: A_RATE / SAMPLES.a, audio: 0, sides: [0] },
  { name: 'ADPCM-B', hz: B_RATE / SAMPLES.b, audio: 0, sides: [1] },
];

// The sample codes (4 bits each, high ones of a byte first) that follow `wave` best, by the decoders of the two parts: each
// code moves the value by an odd number of eighths of the step, and changes the step.
export function coded(part: 'a' | 'b', count: number, wave: (n: number) => number): Uint8Array {
  const STEPS = list(49, (k) => Math.floor(16 * 1.1 ** k));
  let [value, k, step] = [0, 0, part === 'a' ? 16 : 127];
  const codes = list(count, (n) => {
    const by = (c: number): number => Math.trunc(((2 * (c & 7) + 1) * step) / 8) * (c & 8 ? -1 : 1);
    const code = list(16, (c) => c).reduce((best, c) => (Math.abs(value + by(c) - wave(n)) < Math.abs(value + by(best) - wave(n)) ? c : best));
    value += by(code);
    if (part === 'a') {
      k = Math.max(0, Math.min(48, k + [-1, -1, -1, -1, 2, 5, 7, 9][code & 7]));
      step = STEPS[k];
    } else step = Math.max(127, Math.min(24576, (step * [57, 57, 57, 57, 77, 102, 128, 153][code & 7]) >> 6));
    return code;
  });
  return Uint8Array.from({ length: count / 2 }, (_, i) => (codes[2 * i] << 4) | codes[2 * i + 1]);
}
// A triangle wave, whose overtones are odd multiples of its frequency: none is near another tone.
const triangle = (period: number, high: number) => (n: number): number => high * (Math.abs((4 * (n % period)) / period - 2) - 1);

const ym = (part: number, r: number, v: number): string => ` ld de,${(r << 8) | v}\n call part${part}\n`;
const FM_WRITES: [number, number][] = [
  [0x27, 0], [0x28, 0], [0x28, 1], [0x28, 2], [0x28, 5], [0x28, 6], ...[0x31, 0x35, 0x39, 0x3d].map((r): [number, number] => [r, 1]),
  [0x41, 0x7f], [0x45, 0x7f], [0x49, 0x7f], [0x4d, 0x12], ...[0x51, 0x55, 0x59, 0x5d].map((r): [number, number] => [r, 0x1f]),
  ...[0x61, 0x65, 0x69, 0x6d, 0x71, 0x75, 0x79, 0x7d, 0x91, 0x95, 0x99, 0x9d].map((r): [number, number] => [r, 0]),
  ...[0x81, 0x85, 0x89, 0x8d].map((r): [number, number] => [r, 0x0f]), [0xb1, 7], [0xb5, 0xc0], [0xa5, 0x20 | (1038 >> 8)], [0xa1, 1038 & 0xff], [0x28, 0xf1],
];
// The 68000's command 3 starts the program anew, 4 the chord, and nothing else does anything.
const SOUND = ` org 0
 di
 im 1
 ld sp,0xfffc
 jr main
 defs 0x38-$
 reti
 defs 0x66-$
 push af
 in a,(0)
 cp 3
 jr z,anew
 ld (0xf800),a
 out (0x0c),a
 pop af
 retn
anew: ld sp,0xfffc
 ld hl,0
 push hl
 retn
main: xor a
 ld (0xf800),a
${ym(2, 0, 0xbf)}${ym(0, 0x10, 1)}${ym(0, 7, 0x3f)} out (8),a
wait: ld a,(0xf800)
 cp 4
 jr nz,wait
${FM_WRITES.map(([r, v]) => ym(0, r, v)).join('')}${ym(0, 0, 190)}${ym(0, 1, 0)}${ym(0, 8, 0x0b)}${ym(0, 7, 0x3e)}
${ym(2, 1, 0x3f)}${ym(2, 8, 0x98)}${ym(2, 0x10, 0)}${ym(2, 0x18, 0)}${ym(2, 0x20, 0xff)}${ym(2, 0x28, 0)}${ym(2, 0, 1)}
${ym(0, 0x10, 0)}${ym(0, 0x11, 0x40)}${ym(0, 0x12, 0)}${ym(0, 0x13, 0)}${ym(0, 0x14, 0xff)}${ym(0, 0x15, 0)}${ym(0, 0x19, DELTA & 0xff)}${ym(0, 0x1a, DELTA >> 8)}${ym(0, 0x1b, 0x50)}${ym(0, 0x10, 0x90)}
 xor a
 ld (0xf800),a
 jp wait
part0: ld a,d
 out (4),a
 call rest
 ld a,e
 out (5),a
 jr rest
part2: ld a,d
 out (6),a
 call rest
 ld a,e
 out (7),a
rest: ld b,12
rest_1: djnz rest_1
 ret
`;

export function neoGeoTestCard(): Cartridge {
  const text = program(code, header({ player: 'player', demoEnd: 'demo_end', coin: 'coin' }));
  const sound = assembleZ80(new Map([['sound', SOUND]]), 'sound');
  return {
    program: sized(text, 0x80000), fixed: FIXED(), sprites: SPRITES(), sound: sized(sound.memory.slice(0, sound.end), 0x20000),
    sampleA: coded('a', 0x20000, triangle(SAMPLES.a, 900)), sampleB: coded('b', 0x20000, triangle(SAMPLES.b, 12000)),
  };
}
// As the media that Play serves: files, whose words have their low byte first.
export const testCardFile = (): Uint8Array => neoFile(neoGeoTestCard());
export const startRomFile = (): Uint8Array => swapped(neoGeoStartRom());

export const neoGeoTestCardCheck: Check = {
  id: 'neo-geo-test-card',
  machine: 'neo-geo',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const s = new Session(elaborate(sources, 'neogeo_aes(MIB = 1)'), wasm);
    s.load('bios', startRomFile());
    s.load('cartridge', testCardFile());
    const FRAME = 264 * 768;
    s.run(60 * FRAME);
    const heard = s.run(30 * FRAME).audio;
    const strength = (audio: number, side: number, hz: number): number => {
      const { num, den } = s.info.audio[audio].rate;
      const wave = heard[audio].channels[side];
      const turn = (2 * Math.PI * hz * Number(den)) / Number(num);
      return Math.hypot(wave.reduce((m, v, n) => m + v * Math.cos(turn * n), 0), wave.reduce((m, v, n) => m + v * Math.sin(turn * n), 0)) / wave.length;
    };
    const items: ItemResult[] = TONES.map(({ name, hz, audio, sides }) => {
      const near = Math.round(hz);
      const failures: string[] = [];
      const levels = heard[audio].channels.map((_, side) => {
        const [best, at] = list(81, (k) => near - 40 + k).map((f) => [strength(audio, side, f), f]).reduce((a, b) => (b[0] > a[0] ? b : a));
        if (sides.includes(side) && Math.abs(at - hz) > 1) failures.push(`channel ${side}: ${at} Hz, not ${hz.toFixed(1)} Hz`);
        return best;
      });
      const loudest = Math.max(...levels);
      if (loudest < 50) failures.push('nothing is heard');
      levels.forEach((v, side) => { if (sides.includes(side) ? v < loudest / 2 : v > loudest / 10) failures.push(`channel ${side} has ${v.toFixed(0)} of ${loudest.toFixed(0)}`); });
      return { id: name, passed: failures.length === 0 ? 1 : 0, total: 1, failures };
    });
    return { check: 'neo-geo-test-card', unit: 'tone', items };
  },
};
