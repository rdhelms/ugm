// UGM's test card for the Genesis (machines/genesis, root genesis): a cartridge that this file assembles (asm68k.ts),
// under UGM's licence. It draws eight colour bars on plane A over a checkerboard on plane B, with a row of eight
// sprites over the checkerboard, and then holds two tones: the YM2612's channel 1 (algorithm 7, operator 4 alone, a
// sine) at block 4, frequency number 0x43B, and the sound generator's tone 0 at the divider 0x7F.
//
// The check runs the card from power-on on the WebAssembly tier (src/wasm.ts) and judges three parts:
// - the picture of the 20th frame: every pixel of the 320 x 224 picture as the card's tables give it by the rules of
//   the 315-5313 that MAME's 315_5313.cpp follows (machines/sega315-5313): a sprite's pixel over plane A's, plane A's
//   over plane B's where it is not colour 0, and CRAM's 3 bits of red, green and blue at MAME's levels;
// - the YM2612's tone, from its left channel over frames 20 to 79: 440.1 Hz within 1 Hz (the application manual's
//   rate: frequency number x 2^(block - 1) x the chip's clock / 144 / 2^20, with the chip's clock the master clock / 7);
// - the sound generator's tone, over the same frames: 880.8 Hz within 1 Hz (the master clock / 15 / 32 / the divider).

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { abs, Asm68k, d, imm, ind, post } from './asm68k.ts';
import { FILES } from './genesis-wiring.ts';

const MASTER = 53693175;
const FRAME = 127840; // ticks in a frame: 262 lines of 3420 master clock cycles / 7, rounded
const WIDTH = 320;
const HEIGHT = 224;

// The colours (CRAM words: blue in bits 11..9, green 7..5, red 3..1) of palettes 0, 1 and 2.
const PALETTES: number[][] = [
  [0x000, 0xeee, 0x0ee, 0xee0, 0x0e0, 0xe0e, 0x00e, 0xe00, 0x444, 0, 0, 0, 0, 0, 0, 0],
  [0x000, 0x222, 0x666, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0x000, 0x0ae, 0x02e, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  new Array(16).fill(0),
];

// A tile's 8 x 8 colour indices, row by row.
type Tile = number[][];
const solid = (c: number): Tile => Array.from({ length: 8 }, () => new Array(8).fill(c));
const CHECKER: Tile = Array.from({ length: 8 }, (_, y) => Array.from({ length: 8 }, (_, x) => (((x >> 2) ^ (y >> 2)) & 1 ? 2 : 1)));
const RING: Tile = Array.from({ length: 8 }, (_, y) => Array.from({ length: 8 }, (_, x) => (x === 0 || x === 7 || y === 0 || y === 7 ? 2 : 1)));
// Tiles 1..8 the bars' colours, 9 the checker, 10 the sprites'.
const TILES: Tile[] = [...[1, 2, 3, 4, 5, 6, 7, 8].map(solid), CHECKER, RING];
const BAR_ROWS = 20; // plane A's bars fill tile rows 0..19; its other rows are tile 0 (colour 0)
const SPRITE_Y = 180;
const SPRITE_X = (k: number): number => 24 + 36 * k;

const tileWords = (t: Tile): number[] => t.map((row) => [(row[0] << 12) | (row[1] << 8) | (row[2] << 4) | row[3], (row[4] << 12) | (row[5] << 8) | (row[6] << 4) | row[7]]).flat();
const entry = (tile: number, palette: number): number => (palette << 13) | tile;
const planeA = (): number[] => Array.from({ length: 64 * 32 }, (_, k) => (Math.floor(k / 64) < BAR_ROWS && k % 64 < 40 ? entry(1 + Math.floor((k % 64) / 5), 0) : 0));
const planeB = (): number[] => new Array(64 * 32).fill(entry(9, 1));
// Eight 8 x 8 sprites, each linked to the next.
const sprites = (): number[] => Array.from({ length: 8 }, (_, k) => [128 + SPRITE_Y, k < 7 ? k + 1 : 0, entry(10, 2), 128 + SPRITE_X(k)]).flat();

// The registers: mode 5, H40 and 224 lines, the picture off until the tables are written; plane A at 0xC000, the
// window's table at 0xF000 (no window), sprites at 0xD800, plane B at 0xE000, the backdrop colour 0, the horizontal
// scroll table at 0xFC00, an auto-increment of 2, planes of 64 x 32 tiles.
const REGISTERS: [number, number][] = [
  [0, 0x04], [1, 0x04], [2, 0x30], [3, 0x3c], [4, 0x07], [5, 0x6c], [7, 0x00], [10, 0xff], [11, 0x00], [12, 0x81],
  [13, 0x3f], [15, 0x02], [16, 0x01], [17, 0x00], [18, 0x00],
];

// The YM2612's writes (part I): channel 1 with algorithm 7, operators 1-3 silent (total level 0x7F), operator 4 at
// total level 0x08, attack rate 31, no decay, release rate 15; both outputs; block 4, frequency number 0x43B; keyed on.
const YM: [number, number][] = [
  [0x22, 0x00], [0x27, 0x00], [0x28, 0x00], [0x2b, 0x00],
  [0x30, 0x01], [0x34, 0x01], [0x38, 0x01], [0x3c, 0x01],
  [0x40, 0x7f], [0x44, 0x7f], [0x48, 0x7f], [0x4c, 0x08],
  [0x50, 0x1f], [0x54, 0x1f], [0x58, 0x1f], [0x5c, 0x1f],
  [0x60, 0x00], [0x64, 0x00], [0x68, 0x00], [0x6c, 0x00],
  [0x70, 0x00], [0x74, 0x00], [0x78, 0x00], [0x7c, 0x00],
  [0x80, 0x0f], [0x84, 0x0f], [0x88, 0x0f], [0x8c, 0x0f],
  [0x90, 0x00], [0x94, 0x00], [0x98, 0x00], [0x9c, 0x00],
  [0xb0, 0x07], [0xb4, 0xc0], [0xa4, 0x24], [0xa0, 0x3b], [0x28, 0xf0],
];
const YM_HZ = (0x43b * 2 ** 3 * (MASTER / 7 / 144)) / 2 ** 20;

// The sound generator's writes: tone 0's divider 0x7F, its attenuation 4 (8 dB); tones 1 and 2 and the noise silent.
const PSG = [0x8f, 0x07, 0x94, 0xbf, 0xdf, 0xff];
const PSG_HZ = MASTER / 15 / 32 / 0x7f;

// The VDP's command for a write to VRAM (code 1), CRAM (3) or VSRAM (5) at an address.
const command = (code: number, at: number): number => ((((code & 3) << 14) | (at & 0x3fff)) << 16 | ((code >> 2) << 4) | (at >> 14)) >>> 0;

export function testCard(): Uint8Array {
  const a = new Asm68k(0);
  a.dcl(0x00fffe00, 'start');
  for (let v = 2; v < 64; v++) a.dcl('halt');
  a.org(0x200);
  a.label('halt').b('ra', 'halt');
  a.label('start');
  a.move('w', imm(0x2700), d(0)).moveToSr(d(0));
  a.lea(abs(0xc00000), 3).lea(abs(0xc00004), 4);
  for (const [r, v] of REGISTERS) a.move('w', imm(0x8000 | (r << 8) | v), ind(4));
  // VRAM and VSRAM cleared.
  a.move('l', imm(command(1, 0)), ind(4)).move('w', imm(0x7fff), d(7));
  a.label('clear').move('w', imm(0), ind(3)).db('f', 7, 'clear');
  a.move('l', imm(command(5, 0)), ind(4)).move('w', imm(39), d(7));
  a.label('clear_vs').move('w', imm(0), ind(3)).db('f', 7, 'clear_vs');
  // The tables, copied word by word from the cartridge: a0 the source, d7 the count less 1.
  const copy = (label: string, code: number, at: number, words: number) => {
    a.move('l', imm(command(code, at)), ind(4)).lea(abs(label), 0).move('w', imm(words - 1), d(7));
    a.label(`${label}_loop`).move('w', post(0), ind(3)).db('f', 7, `${label}_loop`);
  };
  copy('cram', 3, 0, 64);
  copy('tiles', 1, 0x20, TILES.length * 16);
  copy('plane_a', 1, 0xc000, 64 * 32);
  copy('plane_b', 1, 0xe000, 64 * 32);
  copy('sprites', 1, 0xd800, 32);
  // The Z80 let run and its bus taken, for the YM2612.
  a.move('w', imm(0x100), abs(0xa11100)).move('w', imm(0x100), abs(0xa11200));
  a.label('z_take').btst(0, abs(0xa11100)).b('ne', 'z_take');
  a.lea(abs(0xa04000), 1);
  a.lea(abs('ym'), 0).move('w', imm(YM.length - 1), d(7));
  a.label('ym_loop');
  a.label('ym_busy1').btst(7, ind(1)).b('ne', 'ym_busy1');
  a.move('b', post(0), ind(1));
  a.label('ym_busy2').btst(7, ind(1)).b('ne', 'ym_busy2');
  a.move('b', post(0), abs(0xa04001)).db('f', 7, 'ym_loop');
  a.lea(abs('psg'), 0).move('w', imm(PSG.length - 1), d(7));
  a.label('psg_loop').move('b', post(0), abs(0xc00011)).db('f', 7, 'psg_loop');
  // The picture on, and the card held.
  a.move('w', imm(0x8144), ind(4));
  a.label('hold').b('ra', 'hold');
  // The tables.
  a.label('cram').dcw(...PALETTES.flat());
  a.label('tiles').dcw(...TILES.flatMap(tileWords));
  a.label('plane_a').dcw(...planeA());
  a.label('plane_b').dcw(...planeB());
  a.label('sprites').dcw(...sprites());
  a.label('ym').dcb(YM.flat());
  a.label('psg').dcb(PSG);
  const bytes = a.bytes();
  const rom = new Uint8Array((bytes.length + 0x3fff) & ~0x3fff); // a whole number of 16 KiB
  rom.set(bytes);
  return rom;
}

// MAME's levels of a colour's 3 bits at the normal intensity (machines/sega315-5313, LEVEL[2c]).
const LEVEL = [0, 52, 87, 116, 144, 172, 206, 255];
const rgb = (w: number): number => (LEVEL[(w >> 1) & 7] << 16) | (LEVEL[(w >> 5) & 7] << 8) | LEVEL[(w >> 9) & 7];

// The picture that the card's tables give, as 0xRRGGBB pixels.
export function testCardPicture(): Uint32Array {
  const out = new Uint32Array(WIDTH * HEIGHT);
  const a = planeA();
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const k = [0, 1, 2, 3, 4, 5, 6, 7].find((s) => x >= SPRITE_X(s) && x < SPRITE_X(s) + 8 && y >= SPRITE_Y && y < SPRITE_Y + 8);
      let colour: number;
      if (k !== undefined) colour = PALETTES[2][RING[y - SPRITE_Y][x - SPRITE_X(k)]];
      else {
        const e = a[(y >> 3) * 64 + (x >> 3)];
        const c = TILES[(e & 0x7ff) - 1]?.[y & 7][x & 7] ?? 0;
        colour = c !== 0 ? PALETTES[e >> 13][c] : PALETTES[1][CHECKER[y & 7][x & 7]];
      }
      out[y * WIDTH + x] = rgb(colour);
    }
  }
  return out;
}

// A tone's frequency: the rising crossings of the samples' mean, over the time from the first to the last.
export function frequency(samples: Int32Array, rate: number): { hz: number; span: number } {
  let mean = 0;
  for (const s of samples) mean += s;
  mean /= samples.length;
  let first = -1;
  let last = -1;
  let count = 0;
  for (let i = 1; i < samples.length; i++) {
    if (samples[i - 1] < mean && samples[i] >= mean) {
      if (first < 0) first = i;
      else count++;
      last = i;
    }
  }
  let low = Infinity;
  let high = -Infinity;
  for (const s of samples) { low = Math.min(low, s); high = Math.max(high, s); }
  return { hz: count > 0 ? (count * rate) / (last - first) : 0, span: high - low };
}

export const genesisTestCard: Check = {
  id: 'genesis-test-card',
  machine: 'genesis',
  async run(env: CheckEnv): Promise<CheckResult> {
    const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'genesis');
    const s = new Session(design, wasm);
    s.load('cartridge', testCard());
    s.run(FRAME * 19 + FRAME / 2);
    const shown = s.run(FRAME, { untilFrame: true }).frames[0];
    const expected = testCardPicture();
    const picture: ItemResult = { id: 'the picture: colour bars on plane A over a checkerboard on plane B, and eight sprites', passed: 0, total: 1, failures: [] };
    if (!shown || shown.width !== WIDTH || shown.height !== HEIGHT) {
      picture.failures.push(`the frame is ${shown ? `${shown.width} x ${shown.height}` : 'missing'}, not ${WIDTH} x ${HEIGHT}`);
    } else {
      const rgba = shown.rgba;
      let wrong = 0;
      let firstWrong = '';
      for (let i = 0; i < expected.length; i++) {
        const got = (rgba[i * 4] << 16) | (rgba[i * 4 + 1] << 8) | rgba[i * 4 + 2];
        if (got !== expected[i]) {
          if (wrong === 0) firstWrong = `(${i % WIDTH}, ${Math.floor(i / WIDTH)}) is ${got.toString(16)}, not ${expected[i].toString(16)}`;
          wrong++;
        }
      }
      if (wrong === 0) picture.passed = 1;
      else picture.failures.push(`${wrong} pixels differ; the first: ${firstWrong}`);
    }
    const sound = s.run(FRAME * 60).audio;
    const tone = (name: string, channel: number, rate: number, hz: number, what: string): ItemResult => {
      const got = frequency(sound.find((x) => x.name === name)!.channels[channel], rate);
      const ok = got.span > 0 && Math.abs(got.hz - hz) <= 1;
      return { id: what, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [`${got.hz.toFixed(2)} Hz (from ${got.span} apart at most), not ${hz.toFixed(1)} Hz`] };
    };
    const items = [
      picture,
      tone('fm', 0, MASTER / 1008, YM_HZ, `the YM2612's tone: ${YM_HZ.toFixed(1)} Hz on its left channel`),
      tone('psg', 0, MASTER / 240, PSG_HZ, `the sound generator's tone: ${PSG_HZ.toFixed(1)} Hz`),
    ];
    return { check: this.id, unit: 'part', items };
  },
};
