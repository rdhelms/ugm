// The picture chip EPOCH TV-1 (machines/epoch-tv1) against this file's own account of it, which draws a whole picture at
// once from the memories and the registers (`drawn`), after the measurements, MAME and Toshiya Takeda's notes that the
// description names. The cases are UGM's own, from a pseudo-random sequence, each kind with the bits set that it is about.
// The check runs on the WebAssembly tier, with the chip on a board of this file's that keeps the colours of the dots.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Executor } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';

export const EPOCH_TV1_FILES = ['machines/epoch-tv1/epoch_tv1.ugm'];
const BOARD = `
component board {
  in clock_enable: u1;
  in addr: u16;
  in rd: u1;
  in wr: u1;
  in last: u1;
  in din: u8;
  out dout: u8;
  out wait: u1;
  out sound: u1;
  out vbl: u1;
  inst tv: epoch_tv1;
  mem characters: u8[1024];
  mem dots: u8[48256];
  reg at: u16;
  reg pictures: u8;
  comb {
    tv.reset = 0;
    tv.clock_enable = clock_enable;
    tv.addr = addr;
    tv.rd = rd;
    tv.wr = wr;
    tv.opcode = 0;
    tv.last = last;
    tv.din = din;
    tv.character_data = characters[tv.character];
    dout = tv.dout;
    wait = tv.wait;
    sound = tv.sound;
    vbl = tv.vbl;
  }
  tick {
    if tv.shown == 1 { dots[at] = zext(tv.color, 8); at = at + 1; }
    if tv.frame == 1 { at = 0; pictures = pictures + 1; }
  }
}
`;
const [ROW, ROWS, WIDTH, HEIGHT] = [260, 263, 208, 232];
const CASES = 12; // pictures of each kind

type Next = (n: number) => number;
export type Memory = { patterns: number[]; cells: number[]; sprites: number[]; characters: number[]; registers: number[] };

// The second colour of a sprite with two, for the numbers under 64 and from 64 on: Takeda's tables.
const PAIRS = [[0, 15, 12, 13, 10, 11, 8, 9, 6, 7, 4, 5, 2, 3, 1, 1], [0, 1, 8, 11, 2, 3, 10, 9, 4, 5, 12, 13, 6, 7, 14, 15]];

// A picture's colours. `lines` are the sprites' line counters, which the picture moves on.
export function drawn(m: Memory, lines: number[]): number[] {
  const [r0, r1, r2, r3] = m.registers;
  const screen = new Map<number, number>(); // sprites' colours by 256 * row + column of the chip's
  if (r0 & 16) for (let pair = 1; pair < 127; pair++) {
    let left = 251;
    for (let n = 0; n < (r0 & 4 ? 64 : 128) && left > 0; n++) {
      left--;
      const [y, look, x, shape] = m.sprites.slice(4 * n, 4 * n + 4);
      const line = lines[n];
      const color = look & 15;
      if (color === 0 || (((y >> 1) + line) & 127) !== pair) continue;
      const [splitX, splitY] = [shape >= 128, shape >= 128 && (shape & 64) > 0];
      const [linkX, linkY] = [!splitX && x & 1, !splitY && y & 1];
      const two = (r0 & 32) > 0 && (n & 32) > 0 && (linkX || linkY);
      lines[n] = line + 1 > (linkY && !two ? 15 : 7) ? 0 : line + 1;
      left--;
      // The pieces, 4 dots wide and 2 high: the pattern's number, its byte, where, and the colour.
      const pieces: [number, number, number, number][] = [];
      const width = splitX ? 2 : 4;
      const from = splitX && x & 1 ? 2 : 0;
      const row = splitY ? (line & 7) < 4 ? (line & 3) + (y & 1 ? 4 : 0) : -1 : line & 7;
      const pattern = shape & 127;
      const across = (p: number, start: number, c: number): void => { for (let k = 0; k < width; k++) pieces.push([p, row < 0 ? -1 : 4 * row + from + k, start + 4 * k, c]); };
      if (two) {
        across(pattern, 0, color);
        across(pattern ^ (linkX ? 8 : 0) ^ (linkY ? 1 : 0), 0, PAIRS[n >> 6][color]);
      } else {
        const lower = linkY && line > 7 ? 1 : 0;
        across(pattern | lower, 0, color);
        if (linkX) across(pattern | lower | 8, 16, color);
      }
      for (const [p, byte, dx, c] of pieces) {
        if (left-- <= 0) break;
        for (let bit = 0; bit < 8 && byte >= 0; bit++) {
          const column = (x & 254) + dx + (bit & 3);
          if (m.patterns[32 * p + byte] & (128 >> bit) && column < 256) screen.set(256 * (2 * pair + 2 + (bit >> 2)) + column, c);
        }
      }
    }
  }
  return Array.from({ length: WIDTH * HEIGHT }, (_, k) => {
    const [across, down] = [k % WIDTH, Math.floor(k / WIDTH)];
    const [column, row] = [across + 23, down + 16];
    const sprite = screen.get(256 * row + column);
    if (sprite !== undefined) return sprite;
    const [x, y] = [across + 19, down + 16];
    const [tx, ty] = [x >> 3, y >> 4];
    const cell = m.cells[32 * ty + tx];
    const [dx, dy] = [x & 7, y & 15];
    if ((tx < 2 * (r2 & 15)) !== (r0 & 64) > 0 && (ty < r2 >> 4) !== (r0 & 128) > 0) {
      return dy < 8 && m.characters[8 * (cell & 127) + dy] & (128 >> dx) ? r3 >> 4 : r3 & 15;
    }
    if ((r0 & 3) === 1) return cell & (128 >> (2 * (dy >> 2) + (dx >> 2))) ? r1 >> 4 : r1 & 15;
    return (r0 & 3) === 3 ? (dy < 8 ? cell >> 4 : cell & 15) : r1 & 15;
  });
}

// A kind of picture: the bits of register 0, and each sprite.
type Kind = { name: string; r0: (next: Next) => number; sprite?: (n: number, next: Next) => number[] };
const anywhere = (next: Next, link: number, line: number, number: number, linkX: number, high: number): number[] =>
  [2 * next(125) + 2 | link, line << 4 | (next(9) ? 1 + next(15) : 0), 2 * next(128) | linkX, high << 7 | number];
const shown = (next: Next): number => 16 | [0, 1, 3][next(3)];
const some = (n: number, next: Next, make: () => number[]): number[] => (next(4) ? [0, 0, 0, 0] : make());
const KINDS: Kind[] = [
  { name: 'characters, where the registers say', r0: (next) => 1 | next(4) << 6 },
  { name: 'fine graphics', r0: () => 0xc1 },
  { name: 'coarse graphics', r0: () => 0xc3 },
  { name: 'no graphics', r0: (next) => 0xc0 | 2 * next(2) },
  { name: 'sprites', r0: shown, sprite: (n, next) => some(n, next, () => anywhere(next, 0, 0, next(128), 0, 0)) },
  { name: 'sprites with a pattern to the right', r0: shown, sprite: (n, next) => some(n, next, () => anywhere(next, 0, 0, next(128), 1, 0)) },
  { name: 'sprites with a pattern below', r0: shown, sprite: (n, next) => some(n, next, () => anywhere(next, 1, 0, next(128), 0, 0)) },
  { name: 'sprites of four patterns', r0: shown, sprite: (n, next) => some(n, next, () => anywhere(next, 1, 0, next(128), 1, 0)) },
  { name: 'halves of sprites', r0: shown, sprite: (n, next) => some(n, next, () => anywhere(next, 0, 0, next(64), next(2), 1)) },
  { name: 'halves of sprites with a pattern below', r0: shown, sprite: (n, next) => some(n, next, () => anywhere(next, 1, 0, next(64), next(2), 1)) },
  { name: 'quarters of sprites', r0: shown, sprite: (n, next) => some(n, next, () => anywhere(next, next(2), 0, 64 + next(64), next(2), 1)) },
  { name: 'sprites of two colours', r0: (next) => 32 | shown(next), sprite: (n, next) => some(n, next, () => anywhere(next, next(2), 0, next(128), next(2), 0)) },
  { name: 'halves and quarters of sprites of two colours', r0: (next) => 32 | shown(next), sprite: (n, next) => some(n, next, () => anywhere(next, next(2), 0, next(128), next(2), 1)) },
  { name: 'sprites without their first lines', r0: (next) => 32 * next(2) | shown(next), sprite: (n, next) => some(n, next, () => anywhere(next, next(2), next(16), next(128), next(2), next(2))) },
  { name: 'only the first 64 sprites', r0: (next) => 4 | shown(next), sprite: (n, next) => some(n, next, () => anywhere(next, 0, 0, next(128), 0, 0)) },
  { name: 'more sprites in a row than there is time for', r0: (next) => 32 * next(2) | shown(next), sprite: (_, next) => { const s = anywhere(next, next(2), 0, next(128), next(2), next(2)); s[0] = 100 + 2 * next(8) | (s[0] & 1); return s; } },
  { name: 'no sprites', r0: (next) => [0, 1, 3][next(3)], sprite: (_, next) => anywhere(next, 0, 0, next(128), 0, 0) },
];

export const epochTv1: Check = {
  id: 'epoch-tv1',
  machine: 'epoch-tv1',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = await Promise.all(EPOCH_TV1_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const m: Executor = wasm(elaborate([...files, { file: 'board.ugm', text: BOARD }], 'board'));
    let seed = 7;
    const next: Next = (n) => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) % n;
    };
    const items: ItemResult[] = [];
    const judge = (id: string, total: number, failures: string[]): void => { items.push({ id, passed: total - failures.length, total, failures: failures.slice(0, 3) }); };
    const put = (name: string, values: number[]): void => m.writeMemory(m.memSlot(name), Uint32Array.from(values));
    const get = (name: string, length: number): number[] => { const v = new Uint32Array(length); m.copyMemory(m.memSlot(name), v); return [...v]; };
    const input = (name: string, v: number): void => m.setInput(name, BigInt(v));
    const run = (ticks: number): void => { m.run(ticks, [], () => true); };
    const reg = (name: string): number => Number(m.reg(name));
    for (const name of ['clock_enable', 'addr', 'rd', 'wr', 'last', 'din']) input(name, 0);
    const bytes = (length: number): number[] => Array.from({ length }, () => next(256));
    // The end of the picture: the last tick of its last row, and then `at` is 0.
    const toRow = (row: number): void => { m.setReg('tv.row', BigInt(row)); m.setReg('tv.column', 0n); m.setReg('at', 0n); m.setReg('tv.steps', 0n); m.settle(); };
    const place = (kind: Kind): Memory => {
      const memory: Memory = { patterns: bytes(4096), cells: bytes(512), sprites: Array.from({ length: 128 }, (_, n) => kind.sprite?.(n, next) ?? [0, 0, 0, 0]).flat(), characters: bytes(1024), registers: [kind.r0(next), next(256), next(256), next(256)] };
      put('tv.patterns', memory.patterns);
      put('tv.cells', memory.cells);
      put('tv.sprites', memory.sprites);
      put('characters', memory.characters);
      memory.registers.forEach((v, k) => m.setReg(`tv.r${k}`, BigInt(v)));
      return memory;
    };
    const differ = (memory: Memory, lines: number[]): string | null => {
      const should = drawn(memory, lines);
      const is = get('dots', WIDTH * HEIGHT);
      const k = should.findIndex((v, n) => v !== is[n]);
      return k < 0 ? null : `dot ${k % WIDTH} of line ${Math.floor(k / WIDTH)} has the colour ${is[k]}, not ${should[k]}, with register 0 = ${memory.registers[0]}`;
    };
    const PICTURE = (ROWS - 256 + 248) * ROW; // from row 256 to the next picture's end
    const linesOf = (memory: Memory): number[] => Array.from({ length: 128 }, (_, n) => memory.sprites[4 * n + 1] >> 4);

    for (const kind of KINDS) {
      const failures: string[] = [];
      for (let k = 0; k < CASES; k++) {
        const memory = place(kind);
        toRow(256);
        run(PICTURE);
        const wrong = differ(memory, linesOf(memory));
        if (wrong) failures.push(`picture ${k}: ${wrong}`);
      }
      judge(kind.name, CASES, failures);
    }

    // Three pictures without a new copy of the sprites, whose line counters then go on where they were.
    {
      const failures: string[] = [];
      for (let k = 0; k < CASES; k++) {
        const memory = place(KINDS[13]);
        const lines = linesOf(memory);
        toRow(256);
        run(PICTURE);
        const wrong = [differ(memory, lines)];
        memory.registers[0] |= 8;
        m.setReg('tv.r0', BigInt(memory.registers[0]));
        put('tv.sprites', bytes(512));
        for (let n = 0; n < 3; n++) {
          run(ROWS * ROW);
          wrong.push(differ(memory, lines));
        }
        const at = wrong.findIndex((x) => x !== null);
        if (at >= 0) failures.push(`case ${k}, picture ${at}: ${wrong[at]}`);
      }
      judge('sprites that are not copied again', CASES, failures);
    }

    // An access of the processor's as machines/ucom87 makes it, with a clock in every second tick: the byte, and its clocks.
    const access = (address: number, write: number | null): { byte: number; clocks: number; sound: number } => {
      input('addr', address);
      input(write === null ? 'rd' : 'wr', 1);
      input('din', write ?? 0);
      for (let clocks = 1; ; clocks++) {
        input('clock_enable', 0);
        run(1);
        m.settle();
        const last = clocks >= 3 && Number(m.signal('wait')) === 0 ? 1 : 0;
        input('last', last);
        input('clock_enable', 1);
        m.settle();
        const seen = { byte: Number(m.signal('dout')), clocks, sound: Number(m.signal('sound')) };
        run(1);
        if (last === 0 && clocks < 9) continue;
        for (const name of ['rd', 'wr', 'last', 'clock_enable']) input(name, 0);
        run(1);
        return seen;
      }
    };
    const AREAS: [string, string, number, number, number][] = [
      ["the patterns' memory", 'tv.patterns', 0x2000, 4096, 2], ['the cells', 'tv.cells', 0x3000, 512, 3], ['the sprites', 'tv.sprites', 0x3200, 512, 2],
    ];
    for (const [name, memory, base, length, waits] of AREAS) {
      const failures: string[] = [];
      toRow(20);
      for (let k = 0; k < 64; k++) {
        const [offset, v] = [next(length), next(256)];
        const written = access(base + offset, v);
        const read = access(base + offset, null);
        if (written.clocks !== 4 || read.clocks !== 3 + waits || read.byte !== v || get(memory, length)[offset] !== v || read.sound) failures.push(`${(base + offset).toString(16)}: ${v} written in ${written.clocks} clocks, ${read.byte} read in ${read.clocks}`);
      }
      judge(`the processor writes and reads ${name}`, 64, failures);
    }
    {
      const failures: string[] = [];
      for (let k = 0; k < 4; k++) {
        const v = next(256);
        const written = access(0x3400 + k, v);
        const read = access(0x3400 + k, null);
        if (written.clocks !== 4 || read.byte !== 255 || read.clocks !== 5 || reg(`tv.r${k}`) !== v) failures.push(`register ${k}`);
      }
      judge('the registers: written, and FF when they are read', 4, failures);
      const sound = access(0x3600, 1);
      judge('the sound chip is selected at 3600', 1, sound.sound === 1 && sound.clocks === 4 ? [] : [`selected ${sound.sound}, ${sound.clocks} clocks`]);
    }
    {
      const failures: string[] = [];
      for (const [row, open] of [[257, 1], [258, 0], [259, 0], [260, 0], [261, 0], [262, 1]]) for (const no of [0, 8]) {
        m.setReg('tv.s0', BigInt(no));
        m.setReg('tv.r0', BigInt(no));
        const [offset, v] = [next(512), next(256)];
        put('tv.sprites', Array<number>(512).fill(v ^ 0x55));
        toRow(row);
        access(0x3200 + offset, v);
        const read = access(0x3200 + offset, null);
        const free = open || no > 0;
        if (read.byte !== (free ? v : 255) || get('tv.sprites', 512)[offset] !== (free ? v : v ^ 0x55)) failures.push(`row ${row}, register 0 = ${no}: ${read.byte} read`);
      }
      judge('the sprites are out of reach while they are copied', 12, failures);
    }
    {
      // Registers that are written during a picture count from the next one on.
      const memory = place(KINDS[0]);
      toRow(256);
      run(100 * ROW);
      for (let k = 0; k < 4; k++) m.setReg(`tv.r${k}`, BigInt(next(256)));
      run(PICTURE - 100 * ROW);
      const wrong = differ(memory, linesOf(memory));
      judge('registers count from the next picture on', 1, wrong ? [wrong] : []);
    }
    {
      // The signal between the pictures, by column 257 of the row before.
      toRow(0);
      const edges: string[] = [];
      let was = -1;
      for (let k = 0; k < 2 * ROWS * ROW; k++) {
        const v = Number(m.signal('vbl'));
        if (was >= 0 && v !== was) edges.push(`${v} at ${reg('tv.row')}:${reg('tv.column')}`);
        was = v;
        run(1);
        m.settle();
      }
      const should = ['0 at 15:258', '1 at 247:258', '0 at 15:258', '1 at 247:258'];
      judge('the signal between the pictures', 1, edges.slice(-4).join() === should.join() ? [] : [edges.join(', ')]);
    }
    {
      // While the processor uses the patterns' memory all the time, the sprites have no dots.
      const memory = place({ name: '', r0: () => 0x10, sprite: (_, n) => anywhere(n, 0, 0, n(128), 0, 0) });
      input('addr', 0x2000);
      input('rd', 1);
      toRow(256);
      run(PICTURE);
      input('rd', 0);
      const wrong = differ({ ...memory, patterns: memory.patterns.map(() => 0) }, linesOf(memory));
      judge("no dots of sprites while the processor uses the patterns' memory", 1, wrong ? [wrong] : []);
    }
    return { check: this.id, unit: 'mechanism', items };
  },
};
