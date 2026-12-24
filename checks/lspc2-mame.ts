// The Neo Geo's picture (machines/lspc2) against MAME's (src/mame/neogeo/neogeo_spr.cpp, neogeo_v.cpp and, for the
// interrupts, neogeo.cpp, BSD-3-Clause, at revision MAME_REVISION), whose behaviour the description follows. The corpus
// is UGM's own: the runs below, each with the SHA-256 of what MAME's code gives for it, driven by test/lspc2-oracle.cpp:
// each word read (high byte first), each interrupt level looked at (a byte), and each picture, its 224 lines of 320 pixels of
// 3 bytes (red, green, blue). test/lspc2.test.ts compiles MAME's files at that revision (fetched at test time, never
// stored here) and requires that they give exactly these hashes. The tiles are a function of their address (byteAt), and
// the lines that a sprite keeps when it is shrunk, which MAME reads from the console's own table, are given to MAME as
// ares states them (keptLines). MAME draws nothing in the first frame, so no run looks at that frame's picture or its lists of
// sprites. The check runs each run on the WebAssembly tier (the other tiers agree with it by the machine's tier
// agreement check, checks/tiers.ts). The unit of the result is one run.

import { elaborate } from '../src/elaborate.ts';
import type { Design } from '../src/ir.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { wasm } from '../src/wasm.ts';

export const MAME_REVISION = 'mame0270';
export const FILE = 'machines/lspc2/lspc2.ugm';

// A command: a write of a register ['w', register, word] or of a word of the palettes' bank ['p', place, word]; a read of
// either ['r', register], ['q', place]; the bank, the shadow and whether the fixed tiles are the cartridge's ['o', bank, shadow, fixed]; each of
// these takes a tick. ['t', n] runs n ticks; 'i' looks at the interrupt level; 's' takes the picture.
export type Command = ['w' | 'p', number, number] | ['r' | 'q' | 't', number] | ['o', number, number, number] | 'i' | 's';

const LINE = 768;
const FRAME = 264 * LINE;

// The lines that a sprite keeps, 256 bytes for each shrinking, as ares's ng/lspc/lspc.cpp (ISC, revision 99a40a4)
// makes them: the console's table 000-lo.lo, whose bytes past the kept lines are FF.
export function keptLines(): Uint8Array {
  const turn = [8, 0, 12, 4, 10, 2, 14, 6, 9, 1, 13, 5, 11, 3, 15, 7];
  const out = new Uint8Array(65536).fill(0xFF);
  const all = Array.from({ length: 256 }, (_, i) => (turn[i & 15] << 4) | turn[i >> 4]);
  for (let y = 0; y < 256; y++) out.set(all.slice(0, y + 1).sort((a, b) => a - b), y << 8);
  return out;
}

// The byte at each place of the tiles: the sprites' from 0, the cartridge's fixed tiles from 200000, the board's from
// 300000. Some lines and some tiles are clear.
function byteAt(at: number): number {
  let x = Math.imul(at ^ (at >>> 9), 0x9E3779B1) >>> 0;
  x = (x ^ (x >>> 15)) >>> 0;
  return Math.imul(at >>> 2, 0x85EBCA6B) >>> 30 === 0 || Math.imul(at >>> 7, 0xC2B2AE35) >>> 30 === 0 ? 0 : (x >>> 8) & 0xFF;
}

function random(seed: number): (n: number) => number {
  let x = seed >>> 0 || 1;
  return (n) => {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    return x % n;
  };
}

const words = (at: number, ws: number[], step = 1): Command[] => [['w', 0, at], ['w', 2, step], ...ws.map((w): Command => ['w', 1, w])];
const palettes = (int: (n: number) => number): Command[] => Array.from({ length: 4096 }, (_, i): Command => ['p', i, int(0x10000)]);
const tiles = (int: (n: number) => number): Command[] => words(0, Array.from({ length: 0x7500 }, (_, i) => (i < 0x7000 && (i & 1) ? int(0x10000) & 0xFF1F : int(0x10000))));
type Sprite = { width?: number; shrinking?: number; line?: number; follows?: number; rows?: number; column?: number };
const sprites = (from: number, list: Sprite[]): Command[] => [
  ...words(0x8000 + from, list.map((s) => ((s.width ?? 15) << 8) | (s.shrinking ?? 255))),
  ...words(0x8200 + from, list.map((s) => (((496 - (s.line ?? 0)) & 0x1FF) << 7) | ((s.follows ?? 0) << 6) | (s.rows ?? 0))),
  ...words(0x8400 + from, list.map((s) => ((s.column ?? 0) & 0x1FF) << 7)),
];
const list = <T>(n: number, f: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => f(i));

// The memory filled from the generator, the sprites given, two frames, and pictures of what comes then.
const scene = (seed: number, more: (int: (n: number) => number) => Command[], frames = 1): Command[] => {
  const int = random(seed);
  return [...tiles(int), ...palettes(int), ...more(int), ['t', 3 * FRAME], ...list(frames, (): Command[] => [['t', FRAME], 's']).flat()];
};

const RUNS_WRITTEN: [string, Command[]][] = [
  ['sprites of every height at every place, not shrunk', scene(1, (int) => sprites(0, list(381, (i) => ({ line: int(512), rows: i % 33, column: int(512) }))))],
  ['sprites of every width and shrinking', scene(2, (int) => sprites(1, list(300, (i) => ({ width: i & 15, shrinking: int(256), line: int(224), rows: 1 + int(16), column: int(320) }))))],
  ['sprites that follow one another, of their own widths', scene(3, (int) => sprites(1, list(380, (i) => ({
    width: int(16), shrinking: 64 + int(192), line: int(224), rows: 1 + int(8), column: int(512), follows: i % 20 ? 1 : 0 }))))],
  ['sprites of more than 32 tiles, which repeat down the picture', scene(4, (int) => sprites(1, list(90, (i) => ({ width: int(16), shrinking: i < 4 ? [0, 1, 254, 255][i] : int(256), line: int(512), rows: 32 + int(32), column: 4 * i }))))],
  ['more than 96 sprites on a line', scene(5, (int) => sprites(1, list(380, (i) => ({ line: 100 + int(20), rows: 2, column: i }))))],
  ['exactly 95, 96 and 97 sprites on a line, with sprite 0 in the picture', scene(6, () => [...sprites(0, [{ line: 60, rows: 9, column: 8 }]),
    ...sprites(1, list(97, (i) => ({ line: i < 94 ? 32 : i === 94 ? 64 : i === 95 ? 96 : 128, rows: i < 94 ? 8 : 2, column: 3 * i })))])],
  ['sprite 0 with no height, which is drawn on every line that has a sprite or none', scene(7, () => [...sprites(0, [{ line: 40, rows: 0, column: 100 }]),
    ...sprites(1, list(5, (i) => ({ line: 30 * i, rows: 1, column: 90 + 4 * i })))])],
  ['sprite 0 following the last sprite of each line', scene(8, () => [...sprites(0, [{ follows: 1, width: 9, column: 100 }]),
    ...sprites(1, list(5, (i) => ({ line: 30 * i, rows: 1, column: 90 + 20 * i })))])],
  ['the animation: each speed\'s steps, 3 bits and 2 bits, and stopped', scene(9, (int) => [
    ...words(0x0041, list(0x1000, () => (int(0x100) << 8) | int(16)), 2), ...sprites(1, list(120, (i) => ({ line: 16 * (i >> 3), rows: 2, column: 32 * (i & 7) }))), ['w', 3, 0x0000]], 6).concat(
    [['w', 3, 0x0200]], list(6, (): Command[] => [['t', FRAME], 's', ['r', 3]]).flat(), [['w', 3, 0x0008], ['t', 2 * FRAME], 's'])],
  ['both palette banks, the shadow, and the board\'s and the cartridge\'s fixed tiles', scene(10, (int) => [['o', 1, 0, 0], ...palettes(int), ...sprites(1, list(60, () => ({ line: int(200), rows: 4, column: int(320) })))]).concat(
    ([[0, 0, 1], [0, 1, 0], [1, 1, 1], [1, 0, 0]] as const).flatMap(([b, s, f]): Command[] => [['o', b, s, f], ['t', FRAME], 's', ['q', 0x123], ['q', 0xFFF]]))],
  ['the registers: addresses, what is added to them, the buffer, and the lists of sprites', (() => {
    const int = random(11);
    return [...tiles(int), ...sprites(1, list(200, () => ({ line: int(224), rows: int(40), column: int(512) }))), ['t', 2 * FRAME], ['r', 3], ['t', 100 * LINE],
      ...list(130, (i): Command[] => [['w', 0, 0x8600 + 2 * i], ['r', 0], ['r', 1]]).flat(),
      ...list(300, (): Command[] => {
        const at = int(4) ? int(0x10000) : 0x7FF0 + int(32);
        return [['w', 2, int(3) ? int(4) - 2 & 0xFFFF : int(0x10000)], ['w', 0, at], ['r', 0], ['r', 2], ['w', 1, int(0x10000)], ['r', 1], ['w', 1, int(0x10000)], ['w', 1, int(0x10000)], ['r', 5], ['w', 7, 1]];
      }).flat()] as Command[];
  })()],
  ['the line as register 3 gives it, over two frames', list(2 * 264 + 9, (): Command[] => [['r', 3], ['t', LINE - 1]]).flat()],
  ['the interrupt of the picture\'s end, to the tick, and the acknowledgements', [
    'i', ['w', 6, 1], 'i', ['t', 240 * LINE - 1], ...list(40, (): Command[] => ['i', ['t', 1]]).flat(), ['w', 6, 3], 'i', ['w', 6, 4], 'i',
    ['t', FRAME - 40], ...list(60, (): Command[] => ['i', ['t', 1]]).flat(), ['w', 6, 7], 'i']],
  ['the timer from a write, from the picture\'s end and from its own end, enabled and not', [
    ['w', 6, 7], ['w', 4, 0], ['w', 5, 9], ...list(30, (): Command[] => ['i', ['t', 1]]).flat(),
    ['w', 3, 0x30], ['w', 5, 9], ...list(30, (): Command[] => ['i', ['t', 1]]).flat(), ['w', 6, 2], 'i', ['t', 100], 'i',
    ['w', 3, 0xB0], ['w', 5, 4], ...list(60, (): Command[] => ['i', ['w', 6, 2]]).flat(), ['w', 3, 0x20], ...list(30, (): Command[] => ['i', ['t', 1]]).flat(),
    ['w', 3, 0x50], ['w', 4, 0], ['w', 5, 383], ...list(300, (): Command[] => ['i', ['w', 6, 6], ['t', 666]]).flat(),
    ['w', 3, 0xF0], ['w', 5, 50], ...list(900, (): Command[] => ['i', ['w', 6, 6], ['t', 555]]).flat(),
    ['w', 4, 1], ['w', 5, 0], ...list(300, (): Command[] => ['i', ['w', 6, 6], ['t', 999]]).flat()]],
  ['writes between the lines and within them', (() => {
    const int = random(15);
    return [...scene(15, () => sprites(1, list(200, () => ({ line: int(224), rows: 1 + int(6), column: int(320) })))),
      ...list(400, (): Command[] => [['t', int(2 * LINE)], ([
        ['w', 0, 0x8400 + int(200)], ['w', 1, int(0x10000)], ['w', 1, int(0x10000)], ['o', int(2), int(2), int(2)], ['p', int(4096), int(0x10000)], ['p', 0xFFF, int(0x10000)]] as Command[])[int(6)]]).flat(), 's', ['t', FRAME], 's'];
  })()],
];

// Every word of the video memory at random, and random writes to every register while frames pass.
function fuzz(seed: number): Command[] {
  const int = random(seed);
  const out: Command[] = [...words(0, list(0x7500, () => int(0x10000))), ...words(0x8000, list(0x600, () => int(0x10000))), ...palettes(int), ['t', 2 * FRAME], ['w', 0, 0]];
  for (let i = 0; i < 300; i++) {
    const kind = int(10);
    if (kind < 4) out.push(...words(0x8000 + int(0x600), list(int(8), () => int(0x10000)), 1 + int(4)));
    else if (kind < 6) out.push(['w', [3, 4, 5, 6][int(4)], int(4) ? int(0x100) : int(0x10000)]);
    else if (kind === 6) out.push(['w', 4, 0], ['w', 5, int(0x4000)]);
    else if (kind === 7) out.push(['o', int(2), int(2), int(2)]);
    else out.push('i', ['r', int(4)]);
    out.push(['t', int(4 * LINE)]);
    if (i % 100 === 99) out.push('s');
  }
  return out;
}

export const RUNS: [string, Command[]][] = [
  ...RUNS_WRITTEN,
  ...list(6, (k): [string, Command[]] => [`random video memory and random writes, seed ${k + 1}`, fuzz(k + 1)]),
];

// The SHA-256 of what MAME gives for each run, in the order of RUNS.
export const MAME_SEEN: string[] = [
  '22f57cfa67fd39752c29c47f3b0cbf80d8614faaa8639efa9a171d23733622c5',
  '7d9f38953e319dd64f53e376eee172de1cafd27e490522bc75c6778ddece9536',
  'b2d49a70e79674bf834325f4c1b573a5e7b5635901a56692b6ee79014d7ea5c3',
  '184a5cde20b6c2cb7742bc472118601e8ef96e294424684c2bc769037ec58832',
  '10e4a6f624bec911c786d8e5be0dc6d027287fdd31ce10a11b6a8fc3febebd74',
  '0c0a4cae91957e0aeefff73f1d42f4b4ed99d6879881d32424fed54bb5e6c7b5',
  '7a1497c324bf9e82560ed646eef396b782cc5d4665b65f6058eba46b45dbbd71',
  '1196b09651fa81dc782b43f8d4d8c4182c0be9b968280fea9f2072526a2db23b',
  'c085430c68d1462fbd8038e2acad7d9c5dd356f9bbf7ba6daa46ea1721444de4',
  'aaa8cadd5582300651deac35cff28a4029f262db2d29c52fa23bb120322564d0',
  '6ae45a205d711b29ba2b65175b8c7a6153bb39de1e579150003635c4dfe7aafb',
  '9bdcada6c18b49bde6677b274dd467ee07294fb00936d8a0f82f7585874c41f3',
  'db4f5b32fbb959205e36f60c283ec4ba7448b76f5156f155c4f84d930a2500ef',
  'dad33e6fd49710928ff9ab1720a7effe2173d32e75abdba2a2f67a1da0eb127b',
  'b5cf8a814df271249b6c32865eb89832e5c5d1eef83e1b6538b538dcad7825ef',
  'bb7f36a7a342d47a4648352fe364c598d399a8fef06daea43113050472899e88',
  'c6ae384aa6645c9c37f7a9109e8f94c5fed4b8e048ba359733d2654e5c635334',
  '2cca6bdc816eea8f258a73ac2a2b0990bf57f7e3554157f08729f4e0e707fb70',
  'b3c61a710193af505ccf464044e75ef48cac81d018bb824c05c394490ec3587d',
  'bedda3f2951a1105539c56cf7753dc53c46115db7fe85e966ca839e382890abb',
  '052ee75c3ade03bda9fb1521bf26187ccbca8287686bd6ab0f57bac69603882e',
];

const SPRITES_AT = 0x21000;
const FIXED_AT = 0x1000;
export const ROOT = 'lspc2(SIZE = 0x200000)';

// What machines/lspc2 gives for a run, in the bytes that test/lspc2-oracle.cpp writes.
export function seen(design: Design, commands: Command[]): Uint8Array {
  const m = wasm(design);
  const rom = new Uint32Array(0x200000);
  for (let i = 0; i < 0x20000; i++) rom[FIXED_AT + i] = byteAt(0x200000 + i);
  for (let i = 0; i < 0x180000; i++) rom[SPRITES_AT + i] = byteAt(i);
  m.writeMemory(m.memSlot('rom'), rom);
  m.writeMemory(m.memSlot('board_tiles'), Uint32Array.from({ length: 0x20000 }, (_, i) => byteAt(0x300000 + i)));
  const set = (name: string, v: number) => m.setInput(name, BigInt(v));
  set('sprites_at', SPRITES_AT);
  set('sprites_mask', 0x1FFFFF);
  set('fixed_at', FIXED_AT);
  set('fixed_mask', 0x1FFFF);
  const picture = m.memSlot('picture');
  const pixels = new Uint32Array(71680);
  const out: Uint8Array[] = [];
  const read = (name: string) => {
    m.settle();
    const v = Number(m.signal(name));
    out.push(Uint8Array.of(v >> 8, v & 0xFF));
  };
  for (const c of commands) {
    if (c === 'i') {
      m.settle();
      out.push(Uint8Array.of(Number(m.signal('ipl'))));
      continue;
    }
    if (c === 's') {
      m.copyMemory(picture, pixels);
      const b = new Uint8Array(3 * pixels.length);
      pixels.forEach((v, i) => { b[3 * i] = v >> 16; b[3 * i + 1] = v >> 8; b[3 * i + 2] = v; });
      out.push(b);
      continue;
    }
    let ticks = 1;
    if (c[0] === 'w') { set('a', c[1]); set('din', c[2]); set('wr', 1); }
    else if (c[0] === 'p') { set('palette_a', c[1]); set('din', c[2]); set('palette_wr', 1); }
    else if (c[0] === 'r') { set('a', c[1]); read('dout'); }
    else if (c[0] === 'q') { set('palette_a', c[1]); read('palette_dout'); }
    else if (c[0] === 't') ticks = c[1];
    m.run(ticks, [], () => false);
    if (c[0] === 'w') set('wr', 0);
    if (c[0] === 'p') set('palette_wr', 0);
    if (c[0] === 'o') { set('bank', c[1]); set('shadow', c[2]); set('fixed_from_rom', c[3]); }
  }
  const all = new Uint8Array(out.reduce((n, b) => n + b.length, 0));
  out.reduce((n, b) => { all.set(b, n); return n + b.length; }, 0);
  return all;
}

export const lspc2Mame: Check = {
  id: 'lspc2-mame',
  machine: 'lspc2',
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    const design = elaborate([{ file: FILE, text: await env.text(FILE) }], ROOT);
    const items: ItemResult[] = [];
    RUNS.forEach(([name, commands], k) => {
      if (units && !units.includes(name)) return;
      const got = sha256(seen(design, commands));
      const ok = got === MAME_SEEN[k];
      items.push({ id: name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [`SHA-256 ${got}; MAME's ${MAME_SEEN[k]}`] });
    });
    return { check: 'lspc2-mame', unit: 'run', items };
  },
};
