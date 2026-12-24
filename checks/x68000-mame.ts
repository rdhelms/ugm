// The Sharp X68000 (machines/x68000) against MAME's own driver for it, compiled: MAME's x68k.cpp (BSD-3-Clause, revision
// MAME_REVISION), set "x68000", built by test/mame.ts. The corpus is UGM's own: programs of checks/x68000-programs.ts, which
// take the place of the start-up ROM and of the characters' ROM in both.
//
// Each run's result is two hashes, each of which MAME's run gives as test/x68000-mame.test.ts requires:
// - the pictures: for each picture that the program shows, once it has been shown for HELD frames, its width and its height
//   (32-bit little-endian each) and its pixels, 3 bytes each (red, green, blue). Where the monitor gets each of 256 lines
//   twice, UGM's picture has 256 lines and MAME's 512, of which every second one is taken: MAME's lines between them are
//   the same as the ones above them for the text, but not for graphics and sprites. Of an interlaced picture of 480 lines,
//   479 are taken, which is what MAME gives;
// - the log: the words that the program read from memories and registers (16-bit little-endian each).
//
// What MAME does otherwise than Sharp's or the chip's documents say is left out of the programs, and nothing here shows
// which of the two is right:
// - a mix of graphics with the text screen or the sprites, for which MAME takes a quarter of a colour in place of a half;
//   and the mix of two graphics screens, which MAME rounds otherwise;
// - special dots in a graphics screen that is not the first one on;
// - bit 1 of the system's port E8E007, which divides the dot clock otherwise, and which MAME leaves out;
// - the DMA controller's status at the end of a transfer, its errors, and its base address after a chain;
// - the bits of the serial chip's register 1 that tell the last character's length, and its register 0 after the only
//   character received has been read, where MAME still says that there is one;
// - the clock chip's register for its output, its adjustment and its day of the week 7. The clock's seconds are left
//   out too, because MAME's are not the same in each run.
// In MAME's programs the vertical start of the sprites' screen is one more (screen), except where 256 lines are given
// twice: with the same number, MAME's sprites and UGM's are a line apart.

import { elaborate } from '../src/elaborate.ts';
import { Session, type VideoFrame } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import type { Tier } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { LOG, LOGGED, program, SCENE, startUpRom, type Step } from './x68000-programs.ts';

export const MAME_REVISION = 'mame0270';
export const MAME_SET = 'x68000';
export const HELD = 5;

// ----- the programs ------------------------------------------------------------------------------------------------------

export type Run = { name: string; steps: Step[]; mame?: Step[] }; // mame: the steps that MAME runs, where they differ
type Both = Step | { ugm: Step; mame: Step };
const run = (name: string, ...steps: Both[]): Run => {
  const of = (which: 'ugm' | 'mame'): Step[] => steps.map((s) => (typeof s === 'object' && 'ugm' in s ? s[which] : s));
  return steps.some((s) => typeof s === 'object' && 'ugm' in s) ? { name, steps: of('ugm'), mame: of('mame') } : { name, steps: of('ugm') };
};

// The CRT controller's registers 0 to 8, and the low byte of its register 20, for each kind of picture.
const MODES = {
  '768 x 512': [[137, 14, 28, 124, 567, 5, 40, 552, 27], 0x16], '512 x 512': [[91, 9, 17, 81, 567, 5, 40, 552, 27], 0x15],
  '256 x 256 at 31 kHz': [[45, 4, 6, 38, 567, 5, 40, 552, 27], 0x10], '512 x 256 at 31 kHz': [[91, 9, 17, 81, 567, 5, 40, 552, 27], 0x11],
  '256 x 240 at 15 kHz': [[37, 1, 0, 32, 259, 2, 16, 256, 36], 0x00], '512 x 240 at 15 kHz': [[75, 3, 5, 69, 259, 2, 16, 256, 36], 0x01],
  '512 x 480 at 15 kHz, interlaced': [[75, 3, 5, 69, 259, 2, 16, 256, 36], 0x05], '256 x 512': [[45, 4, 6, 38, 567, 5, 40, 552, 27], 0x14],
} as const;
const mode = (m: keyof typeof MODES, memory = 0): Step[] => [['w', 0xe80000, ...MODES[m][0]], ['w', 0xe80028, MODES[m][1] | memory]];
const control = (colours: number, order: number, on: number): Step[] => [['w', 0xe82400, colours], ['w', 0xe82500, order], ['w', 0xe82600, on]];
// The contrast at its most, and the scrolls, the raster copy and the sprites' scrolls at 0.
const START: Step[] = [['b', 0xe8e001, 15], ['w', 0xe80012, ...new Array(11).fill(0)], ['w', 0xe8002a, 0, 0, 0], ['b', 0xe80481, 0], ['w', 0xeb0800, 0, 0, 0, 0, 0]];
const PALETTES: Step[] = [['fill', 0xe82000, 256, 0x1234, 0xffff, 1], ['fill', 0xe82200, 256, 0x4321, 0xffff, 1], ['w', 0xe82000, 0], ['w', 0xe82200, 0]];
const PALETTES_65536: Step = ['w', 0xe82000, ...Array.from({ length: 256 }, (_, w) => ((w & 0xfe) << 8) | (w & 0xff) | 1)];
const text = (seed = 77, mask = 0xffff): Step => ['fill', 0xe00000, 0x40000, seed, mask, 0];
const graphics = (seed = 99, mask = 0xffff): Step[] => [['w', 0xe80028, 0x0b00], ['fill', 0xc00000, 0x40000, seed, mask, 0]];
const SCROLLS: Step = ['w', 0xe80018, 3, 5, 17, 33, 100, 200, 511, 511];

const patterns = (mask = 0xffff): Step => ['fill', 0xeb8000, 0x4000, 0x2222, mask, 0];
function sprites(seed: number, count: number, width: number, height: number): Step {
  let x = seed;
  const below = (n: number): number => { x = (Math.imul(x, 1103515245) + 12345) >>> 0; return (x >>> 8) % n; };
  return ['w', 0xeb0000, ...Array.from({ length: 128 }, (_, i) => (i < count ? [below(width) + 8, below(height) + 8, below(0x10000) & 0xcfff, below(4)] : [0, 0, 0, 0])).flat()];
}
// The sprites' screen: its control, its horizontal total, start and vertical start, and its resolution.
const screen = (on: number, total: number, across: number, down: number, resolution: number): Both => (resolution & 0x1c) === 0x10
  ? ['w', 0xeb0808, on, total, across, down, resolution]
  : { ugm: ['w', 0xeb0808, on, total, across, down, resolution], mame: ['w', 0xeb0808, on, total, across, down + 1, resolution] };
const on = (bits: number): Step => ['w', 0xeb0808, bits];
const SPRITES_ON = control(0, 0, 0x40);

const PRIORITIES = [0, 1, 2].flatMap((s) => [0, 1, 2].flatMap((t) => [0, 1, 2].filter((g) => t !== 2 || (s !== 2 && g !== 2)).map((g) => (s << 12) | (t << 10) | (g << 8))));

// One transfer by the DMA controller's channel 2, and what it leaves in its counts, its addresses and the memory.
const FROM = 0x30000, TO = 0x50000, TABLE = 0x70000;
const long = (n: number): [number, number] => [n >>> 16, n & 0xffff];
type Transfer = { dcr: number; ocr: number; scr: number; mtc?: number; mar?: number; dar?: number; btc?: number; bar?: number; table?: Step[] };
function transfer({ dcr, ocr, scr, mtc = 0, mar = 0, dar = TO, btc = 0, bar = 0, table = [] }: Transfer): Step[] {
  const at = 0xe84080;
  return [['fill', FROM, 600, 5, 0xffff, 0], ['fill', TO, 1200, 9, 0, 0], ...table, ['p', at, 0xff], ['w', at + 4, (dcr << 8) | ocr], ['b', at + 6, scr],
    ['w', at + 10, mtc], ['w', at + 12, ...long(mar)], ['w', at + 20, ...long(dar)], ['w', at + 26, btc], ['w', at + 28, ...long(bar)], ['b', at + 7, 0x80], ['wait', 2],
    ['r', at + 10, 1], ['r', at + 12, 2], ['r', at + 20, 2], ['r', at + 26, 1], ['r', TO, 300], ['p', at, 0xff]];
}

// The serial chip: writes and reads of its registers, which are chosen through register 0.
const A = 0xe98005, B = 0xe98001;
const set = (channel: number, register: number, value: number): Step[] => (register === 0 ? [['p', channel, 0], ['p', channel, value]] : [['p', channel, register], ['p', channel, value]]);
const get = (channel: number, register: number): Step[] => [['p', channel, register], ['t', channel, 1]];
const SERIAL: Step[] = [...set(A, 9, 0xc0), ['wait', 1], ...set(A, 9, 0), ...set(A, 2, 0x50),
  ...[A, B].flatMap((c) => [[4, 0x4c], [3, 0xc0], [5, 0xe0], [11, 0x56], [12, 0x1f], [13, 0], [14, 2], [14, 3], [3, 0xc1], [5, 0xea], [15, 0]].flatMap(([r, v]) => set(c, r, v)))];

export const RUNS: Run[] = [
  run('text at 31 kHz', ...START, ...PALETTES, text(), ...mode('768 x 512'), ...control(0, 0, 0x20), 'show', ['w', 0xe80014, 13, 100], 'show', ...mode('512 x 512'), 'show',
    ...mode('256 x 256 at 31 kHz'), 'show', ...mode('512 x 256 at 31 kHz'), 'show', ...mode('256 x 512'), 'show'),
  run('text at 15 kHz', ...START, ...PALETTES, text(), ...control(0, 0, 0x20), ...mode('256 x 240 at 15 kHz'), 'show', ...mode('512 x 240 at 15 kHz'), 'show', ...mode('512 x 480 at 15 kHz, interlaced'), 'show'),
  run('four graphics screens of 16 colours', ...START, ...PALETTES, ...graphics(), ...mode('512 x 512'), ...control(0, 0xe4, 0x0f), 'show', SCROLLS, 'show',
    ...control(0, 0x1b, 0x0f), 'show', ...control(0, 0xe4, 0x05), 'show', ...control(0, 0xe4, 0x08), 'show', ...mode('256 x 256 at 31 kHz'), ...control(0, 0xe4, 0xf), 'show', ...mode('256 x 240 at 15 kHz'), 'show'),
  run('two graphics screens of 256 colours', ...START, ...PALETTES, ...graphics(), ...mode('512 x 512', 0x100), ...control(1, 0xe4, 0x0f), 'show', SCROLLS, 'show',
    ...control(1, 0x4e, 0x0f), 'show', ...control(1, 0xe4, 0x3), 'show', ...control(1, 0xe4, 0xc), 'show'),
  run('a graphics screen of 65536 colours', ...START, PALETTES_65536, ...graphics(), ...mode('512 x 512', 0x300), ...control(3, 0xe4, 0x0f), 'show', ['w', 0xe80018, 50, 60], 'show'),
  run('a graphics screen of 1024 x 1024', ...START, ...PALETTES, ['w', 0xe80028, 0x0400], ['fill', 0xc00000, 0x100000, 99, 0xffff, 0], ...mode('768 x 512', 0x400), ...control(4, 0xe4, 0x10), 'show',
    ['w', 0xe80018, 300, 700], 'show'),
  run('sprites', ...START, ...PALETTES, patterns(), sprites(5, 128, 512, 512), ...mode('512 x 512'), screen(0x200, 91, 21, 40, 0x15), ...SPRITES_ON, 'show', sprites(6, 128, 512, 512), 'show',
    sprites(7, 128, 256, 256), ...mode('256 x 256 at 31 kHz'), screen(0x200, 45, 10, 40, 0x10), 'show', ...mode('256 x 240 at 15 kHz'), screen(0x200, 37, 4, 16, 0), 'show'),
  run('a background of 16 x 16 dots', ...START, ...PALETTES, ['fill', 0xeb8000, 0x4000, 0x2222, 0x33ff, 0xc000], sprites(5, 0, 512, 512), ...mode('512 x 512'), screen(0x201, 91, 21, 40, 0x15),
    ...SPRITES_ON, 'show', on(0x203), 'show', ['w', 0xeb0800, 37, 21], 'show'),
  run('backgrounds of 8 x 8 dots', ...START, ...PALETTES, patterns(), sprites(5, 0, 512, 512), ...mode('256 x 256 at 31 kHz'), screen(0x201, 45, 10, 40, 0x10), ...SPRITES_ON, 'show', on(0x211), 'show',
    on(0x20a), 'show', on(0x20b), 'show', on(0x219), 'show', ['w', 0xeb0800, 37, 21, 100, 211], 'show', sprites(8, 60, 256, 256), 'show', ...mode('256 x 240 at 15 kHz'), screen(0x219, 37, 4, 16, 0), 'show'),
  ...[0, 1, 2].map((part) => run(`the order of text, graphics and sprites, part ${part + 1}`, ...START, ...PALETTES, patterns(), sprites(7, 40, 256, 256), ...graphics(3), text(7, 0x0f0f),
    ...mode('256 x 256 at 31 kHz'), screen(0x219, 45, 10, 40, 0x10), ...PRIORITIES.filter((_, i) => i % 3 === part).flatMap((p): Step[] => [...control(0, 0xe4 | p, 0x6f), 'show']))),
  ...[0xeeef, 0xfeff].map((mask, colours) => run(`special dots of ${colours === 0 ? 16 : 256} colours`, ...START, ...PALETTES, ...graphics(3, mask), text(7, 0x0f0f), ...mode('512 x 512'),
    ...[0x1000, 0x1400].flatMap((special) => (colours === 0 ? [0x2f, 0x23, 0x2c] : [0x2f, 0x23]).flatMap((screens): Step[] => [...control(colours, 0xe4, screens | special), 'show'])))),
  run('the raster copy', ...START, ...PALETTES, text(), ...mode('768 x 512'), ...control(0, 0, 0x20), ['w', 0xe8002a, 5], ['w', 0xe8002c, 0x1020], ['b', 0xe80481, 8], ['wait', 3], ['b', 0xe80481, 0],
    ['r', 0xe02000, 520], ['r', 0xe22000, 260], ['r', 0xe42000, 260], ['r', 0xe04000, 300], ['r', 0xe44000, 300], 'show'),
  run('the fast clear', ...START, ...PALETTES, ...graphics(), ...mode('512 x 512'), ...control(0, 0xe4, 0x0f), ['w', 0xe8002a, 5], ['b', 0xe80481, 2], ['wait', 3], ['s', 0xe80481, 1],
    ['r', 0xc00000, 40], ['r', 0xc80000, 40], ['r', 0xd00000, 40], ['r', 0xd80000, 40], 'show', ...graphics(4), ...mode('256 x 256 at 31 kHz'), ['w', 0xe80018, 30, 40], ['b', 0xe80481, 2], ['wait', 3], 'show',
    ['w', 0xe80028, 0x0b00], ['r', 0xc00000, 600]),
  run('DMA of words and long words', ...transfer({ dcr: 8, ocr: 0x11, scr: 5, mtc: 100, mar: FROM }), ...transfer({ dcr: 8, ocr: 0x21, scr: 5, mtc: 50, mar: FROM }),
    ...transfer({ dcr: 8, ocr: 0x91, scr: 5, mtc: 100, mar: TO, dar: FROM }), ...transfer({ dcr: 8, ocr: 0x11, scr: 6, mtc: 60, mar: FROM, dar: TO + 400 }), ...transfer({ dcr: 8, ocr: 0x11, scr: 4, mtc: 60, mar: FROM }),
    ...transfer({ dcr: 8, ocr: 0x11, scr: 1, mtc: 60, mar: FROM }), ...transfer({ dcr: 8, ocr: 0x21, scr: 9, mtc: 30, mar: FROM + 400 }), ...transfer({ dcr: 0x88, ocr: 0x10, scr: 5, mtc: 100, mar: FROM })),
  run('DMA of chains', ...transfer({ dcr: 8, ocr: 0x19, scr: 5, btc: 3, bar: TABLE, table: [['w', TABLE, ...long(FROM), 10, ...long(FROM + 100), 20, ...long(FROM + 40), 5]] }),
    ...transfer({ dcr: 8, ocr: 0x1d, scr: 5, bar: TABLE, table: [['w', TABLE, ...long(FROM), 10, ...long(TABLE + 40)], ['w', TABLE + 40, ...long(FROM + 200), 30, ...long(TABLE + 20)], ['w', TABLE + 20, ...long(FROM + 6), 1, 0, 0]] })),
  run('DMA of bytes', ...transfer({ dcr: 8, ocr: 0x01, scr: 5, mtc: 101, mar: FROM }), ...transfer({ dcr: 8, ocr: 0x01, scr: 5, mtc: 101, mar: FROM + 1 }),
    ...transfer({ dcr: 8, ocr: 0x01, scr: 9, mtc: 33, mar: FROM + 77, dar: TO + 3 }), ...transfer({ dcr: 0, ocr: 0x01, scr: 4, mtc: 33, mar: FROM, dar: TO + 3 })),
  run('the serial chip looped back', ...SERIAL, ...set(A, 14, 0x13), ...[0x55, 0xaa, 0x00, 0xff, 0x31].flatMap((v): Step[] => [['p', A + 2, v], ['wait', 1], ...get(A, 0), ['t', A + 2, 1]])),
  run('the clock carries to a new month', ['b', 0xe8a01b, 9], ['b', 0xe8a015, 1], ['b', 0xe8a01b, 0], ['b', 0xe8a001, 8, 5, 9, 5, 3, 2, 3, 8, 2, 2, 0, 0, 0], ['b', 0xe8a01b, 8], ['wait', 170], ['s', 0xe8a005, 11]),
  run('the parallel ports', ['s', 0xe9a001, 4], ['b', 0xe9a007, 0x92], ['s', 0xe9a001, 4], ['b', 0xe9a005, 0x5a], ['s', 0xe9a001, 4], ['b', 0xe9a007, 1], ['s', 0xe9a005, 1], ['b', 0xe9a007, 8], ['s', 0xe9a005, 1]),
];

// ----- what they give ----------------------------------------------------------------------------------------------------

export type Picture = { width: number; height: number; rgb: Uint8Array };
export type Result = { pictures: string; log: string };

// The first `rows` lines of a picture; of one with twice as many, every second line.
function lines({ width, height, rgb }: Picture, rows: number): Picture {
  const every = height === 2 * rows ? 2 : 1;
  const out = new Uint8Array(width * rows * 3);
  for (let y = 0; y < rows; y++) out.set(rgb.subarray(y * every * width * 3, (y * every + 1) * width * 3), y * width * 3);
  return { width, height: every === 1 && height > rows ? rows : height / every, rgb: out };
}

// How many lines of each picture of a run are compared, by the CRT controller's register 20.
const rowsOf = ({ steps }: Run): number[] => steps.flatMap((s, i) => {
  if (s !== 'show') return [];
  const set = steps.slice(0, i).reverse().find((t) => t[0] === 'w' && t[1] === 0xe80028) as [string, number, number];
  return [(set[2] & 0x10) !== 0 ? ((set[2] & 0x0c) !== 0 ? 512 : 256) : (set[2] & 0x0c) !== 0 ? 479 : 240];
});

export function hashesOf(run: Run, pictures: Picture[], log: Uint16Array): Result {
  const rows = rowsOf(run);
  const parts = pictures.map((p, i) => lines(p, rows[i]!)).flatMap((p) => [new Uint8Array(Uint32Array.of(p.width, p.height).buffer), p.rgb]);
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.length; }
  return { pictures: sha256(all), log: sha256(new Uint8Array(log.buffer, log.byteOffset, log.byteLength)) };
}

function pictureOf({ width, height, rgba }: VideoFrame): Picture {
  const rgb = new Uint8Array(width * height * 3);
  for (let i = 0, j = 0; j < rgb.length; i += 4, j += 3) { rgb[j] = rgba[i]!; rgb[j + 1] = rgba[i + 1]!; rgb[j + 2] = rgba[i + 2]!; }
  return { width, height, rgb };
}

const LIMIT = 60 * 10_000_000; // ticks: a minute

// What UGM gives for a run.
export function played(s: Session, { steps }: Run): { pictures: Picture[]; log: Uint16Array } {
  s.load('ipl', startUpRom());
  s.load('characters', program(steps));
  const slot = s.machine.memSlot('ram');
  const read = (at: number, words: number): Uint32Array => { const out = new Uint32Array(words); s.machine.copyMemory(slot, out, at / 2); return out; };
  const pictures: Picture[] = [];
  for (let shown = 0, frames = 0; s.tick < LIMIT;) {
    const out = s.run(600_000, { untilFrame: true }).frames;
    const [now] = read(SCENE, 1);
    if (now === 0xffff) break;
    if (now !== shown) { shown = now!; frames = 0; } else if (out.length > 0 && ++frames === HELD && shown > 0) pictures.push(pictureOf(out[0]!));
  }
  const [high, low] = read(LOGGED, 2);
  return { pictures, log: Uint16Array.from(read(LOG, Math.max(0, high! * 65536 + low! - LOG) / 2)) };
}

// The hashes of what MAME gives for each run, in the order of RUNS.
export const MAME_SEEN: Result[] = [
  { pictures: '8c83bf642441252a4daf0000528cc721ff0f864209f227fe53143601d1a85d22', log: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' },
  { pictures: '5cc07df9dca75c597101deabfa78c675612d53d1417b617763e3377d0a3bd3ca', log: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' },
  { pictures: '441abcdf9ae9442d98edf1d50f9891238cdd5dfbb1895db22acae90f745e487e', log: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' },
  { pictures: 'af489a205d1ecfef240c394861fef3441e885a2e4e20c7e9538383131d9a4d66', log: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' },
  { pictures: '7939e7745f7fe55a25bd7bfc43fbfff0678c270957d3b751479c09d4dc9c31b2', log: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' },
  { pictures: 'faedea99e8fa8b7b622cd026af92910b2d9a0187d8fb70f2053c8387a966f817', log: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' },
  { pictures: 'eb6a66b76610e2c0b78c382f1ef111ed7db99db8401df154cfc50b799f8b1831', log: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' },
  { pictures: '07ffef756325d44e5a31ca22dfd12073ab9532ca7fa38a1a4489d7caf12bc12b', log: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' },
  { pictures: '4b5e8d600f098c51b83c406bf9ef91728292f17777b94f4aa8cceb5f11bdc00d', log: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' },
  { pictures: 'cd4d43fc58c2cef573c64a2866f1ef78915ec22157ef460c4ea0d79c5dc07b43', log: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' },
  { pictures: '29077fb3985aa06bb01b15713b19fe2b465c30f2b003e63c0f85c60358ef1421', log: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' },
  { pictures: 'cd497d08b0de36722e7d46554090701b2c8e9afcb7f0cc6144dd4d2bca8030b9', log: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' },
  { pictures: '558d0b72ef9d2ac82bff7ec6ad4f92781059230eeafa10a4d33b8ff5c96c7ede', log: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' },
  { pictures: '6b8755219710c1ebcea51b62a203eb9d6907744f4476a4ee804ef4e3966a2bcd', log: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' },
  { pictures: '638837ce4c6630baf58152ceac8dec53c4286c548e387b742f126e30fff1461f', log: '3f8823f43401f11c26f4d57f2be3d22300b12fe8e804bb3bf8860301d101c2a8' },
  { pictures: '111dd13512cb111cd6576201fc893347c57f714aea57d35aa4199f6d0d4b51ca', log: 'a87f575ae5ef86848b5ca602ffb897cc8d9b965b1dbbaa537769bbb885ac7c0f' },
  { pictures: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', log: 'cfe933d2ace8d56af915e6af64883c9e161f452c78f9f2fd577df12737634bf5' },
  { pictures: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', log: '62bd7c2b2a0fe9ccc19677b0336d82de29e8b2bd7933d193d7a32c11402eb776' },
  { pictures: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', log: '3efb4883179b41382c7502074561e9354e069929076731c01222e7acfbe1deb7' },
  { pictures: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', log: '3fc9c87930260e3c593b67297a165f3c62406c0ab5241b9adf07848c14c07b3c' },
  { pictures: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', log: '2c6a2ca4944e6a3f8e183947bf5e9070ecd3e0a5d54306f47d1483a764838c49' },
  { pictures: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', log: 'f39b6588b91e08e9384b7429697963ec7c744acb176ffbf6d6bb911210c24664' },
];

export const FILES = ['machines/x68000/x68000.ugm', 'machines/x68000/video.ugm', 'machines/x68000/keyboard.ugm', 'machines/x68000/drive.ugm', 'machines/m68000/m68000.ugm', 'machines/mc68901/mc68901.ugm',
  'machines/hd63450/hd63450.ugm', 'machines/z8530/z8530.ugm', 'machines/msm6258/msm6258.ugm', 'machines/rp5c15/rp5c15.ugm', 'machines/ym2151/ym2151.ugm', 'machines/ym3812/ym3812.ugm', 'machines/upd765/upd765a.ugm', 'machines/i8255/i8255.ugm'];

async function runAll(env: CheckEnv, tier: Tier, units: readonly string[]): Promise<ItemResult[]> {
  const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'x68000');
  return RUNS.filter((r) => units.includes(r.name)).map((r) => {
    const { pictures, log } = played(new Session(design, tier), r);
    const got = hashesOf(r, pictures, log);
    const want = MAME_SEEN[RUNS.indexOf(r)];
    const failures = (['pictures', 'log'] as const).filter((p) => got[p] !== want?.[p]).map((p) => `the ${p} differ from MAME's`);
    return { id: r.name, passed: failures.length === 0 ? 1 : 0, total: 1, failures };
  });
}

const NAMES = RUNS.map((r) => r.name);
export const x68000Mame: Check = {
  id: 'x68000-mame',
  machine: 'x68000',
  divide: { slices: 6, units: async () => NAMES },
  async run(env: CheckEnv, units: readonly string[] = NAMES): Promise<CheckResult> {
    return { check: 'x68000-mame', unit: 'run', items: await runAll(env, wasm, units) };
  },
};
