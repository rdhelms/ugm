// The V9938 (machines/v9938) against MAME's (src/devices/video/v9938.cpp, BSD-3-Clause, at revision MAME_REVISION), from
// which the description takes what its data book leaves open. The corpus is UGM's own: the runs below (port writes and
// reads, lines, pictures and copies of the VRAM taken), each with the SHA-256 of what MAME's code gives for it, driven by
// test/v9938-oracle.cpp. test/v9938.test.ts compiles MAME's file at that revision (fetched at test time, never stored here)
// and requires that it gives exactly these hashes. MAME's code draws a line at once; so the runs make their accesses, up to 6 a line,
// between the display of one line and the search for the sprites of the next. The unit of the result is one run.
//
// Not in the runs, because the description follows the data book, or measurements, where MAME's code does not: when the line
// interrupt comes (status register 1); the scroll by register 23 in the text modes, G1 and MULTICOLOR; sprites that begin left of
// the picture, and their collisions; the collision's place; register 34 after a copy to the processor. Nor are how long a
// command takes, a change of registers 9 and 18 in the picture's last line, the mouse, the light pen, the interlaced picture, and status bit HR.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';

export const MAME_REVISION = 'mame0270';
export const FILES = ['machines/v9938/v9938.ugm'];

// A run: a write of a byte ([port, byte]), a read of a port of whose byte some bits are compared (['r', port, bits]), a number of
// lines (['l', n]), a picture taken ('s'), and a copy of the VRAM taken ('v').
export type Command = [number, number] | ['r', number, number] | ['l', number] | 's' | 'v';
const PER_LINE = 6;

// xorshift32, so that the runs are the same on every host.
type Random = (n: number) => number;
function random(seed: number): Random {
  let x = seed >>> 0 || 1;
  return (n) => {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    return x % n;
  };
}

const PICTURE = 262;
const reg = (r: number, v: number): Command[] => [[1, v], [1, 0x80 | r]];
const regs = (from: number, ...values: number[]): Command[] => values.flatMap((v, k) => reg(from + k, v));
const at = (address: number, write: boolean): Command[] => [...reg(14, address >> 14), [1, address & 0xff], [1, ((address >> 8) & 0x3f) | (write ? 0x40 : 0)]];
const bytes = (address: number, values: number[]): Command[] => [...at(address, true), ...values.map((b): Command => [0, b])];
const noise = (int: Random, n: number): number[] => Array.from({ length: n }, () => int(256));
const lines = (n: number): Command => ['l', n];

// Puts the accesses at most PER_LINE on a line.
function spread(commands: Command[]): Command[] {
  const out: Command[] = [];
  let used = 0;
  for (const c of commands) {
    if (c === 's' || c === 'v' || c[0] === 'l') used = 0;
    else if (used++ === PER_LINE) {
      out.push(lines(1));
      used = 1;
    }
    out.push(c);
  }
  return out;
}

// A palette of random colours.
const colours = (int: Random): Command[] => [...reg(16, 0), ...Array.from({ length: 16 }, (): Command[] => [[2, int(256)], [2, int(256)]]).flat()];

// Attributes of n sprites placed on a few lines so that some lines hold more than the mode shows, ended by the Y that ends
// the list, and, for mode 2, their colours, of which those of the sprites near the left edge do not move them out of it.
function crowd(int: Random, n: number, end: number): { attributes: number[]; colours: number[] } {
  const attributes: number[] = [];
  const colours: number[] = [];
  for (let k = 0; k < 32; k++) {
    const x = int(4) === 0 ? 100 + int(24) : int(256);
    const early = x >= 32 ? 0x80 : 0;
    attributes.push(k === n ? end : (20 + 14 * (k % 6) + int(9)) & 0xff, x, int(256), (int(256) & early) | (1 + int(15)));
    for (let l = 0; l < 16; l++) colours.push((int(256) & early) | (int(3) === 0 ? 0x40 : 0) | (int(6) === 0 ? 0x20 : 0) | int(16));
  }
  return { attributes, colours };
}

// Registers 0 to 13; the mode, the tables with random bytes; two pictures, and the status.
type Scene = { seed: number; registers: number[]; tables: [number, number][]; more?: (int: Random) => Command[] };
function scene({ seed, registers, tables, more }: Scene): Command[] {
  const int = random(seed);
  return [
    ...reg(1, 0), ...colours(int), ...reg(0, registers[0]), ...tables.flatMap(([address, n]) => bytes(address, noise(int, n))), ...(more?.(int) ?? []),
    ...regs(0, ...registers), lines(2 * PICTURE), ['r', 1, 0x7f], lines(PICTURE), 's', ['r', 1, 0xff], lines(PICTURE), ['r', 1, 0xff], ['r', 1, 0xff], 's',
  ];
}
const sprites1 = (table: number, n: number) => (int: Random): Command[] => bytes(table, crowd(int, n, 208).attributes);
const sprites2 = (table: number, n: number) => (int: Random): Command[] => {
  const { attributes, colours: c } = crowd(int, n, 216);
  return [...bytes(table, attributes), ...bytes(table - 0x200, c)];
};
// Then: these registers, changed between lines at random over two pictures.
const splits = (seed: number, choices: [number, (int: Random) => number][]): Command[] => {
  const int = random(seed);
  const out: Command[] = [];
  for (let line = 0; line < 2 * PICTURE;) {
    const [r, value] = choices[int(choices.length)];
    const n = 1 + int(12);
    out.push(...reg(r, value(int)), lines(n));
    line += n;
  }
  return [...out, 's', ['r', 1, 0xff]];
};
const any = (int: Random): number => int(256);

// A command: registers 32 to 46.
const command = (sx: number, sy: number, dx: number, dy: number, nx: number, ny: number, colour: number, arguments_: number, op: number): Command[] => [
  ...reg(17, 32), ...[sx, sx >> 8, sy, sy >> 8, dx, dx >> 8, dy, dy >> 8, nx, nx >> 8, ny, ny >> 8, colour, arguments_, op].map((b): Command => [3, b & 0xff])];
const status = (r: number, bits = 0xff): Command[] => [...reg(15, r), ['r', 1, bits], ...reg(15, 0)];

// Commands at random in a bitmap mode, over two pages whose first lines are random.
function commands(seed: number, mode: number, sizes: { x: number; y: number }): Command[] {
  const int = random(seed);
  const out: Command[] = [...reg(1, 0), ...regs(0, mode, 0), ...reg(8, 2), ...bytes(0, noise(int, 6000)), ...bytes(0x10000, noise(int, 3000))];
  for (let k = 0; k < 60; k++) {
    const op = [4, 5, 6, 7, 8, 9, 12, 13, 14][k % 9];
    const wild = int(6) === 0;
    const nx = wild ? int(1024) : 1 + int(60);
    const ny = op === 7 ? int(nx + 1) : 1 + int(wild ? 60 : 24);
    const logic = [0, 1, 2, 3, 4, 8, 9, 10, 11, 12][int(10)];
    out.push(...command(int(sizes.x), int(60), int(sizes.x), int(wild ? 1024 : 60), nx, ny, int(256), int(16), (op << 4) | logic), lines(wild ? 2700 : op === 14 ? 900 : 260),
      ...status(2, 0x11), ...status(7), ...(op === 6 ? [...status(8), ...status(9)] : []));
  }
  return [...out, 'v'];
}
// Bytes and dots that the processor writes and reads for a command.
function transfers(seed: number, mode: number, x: number): Command[] {
  const int = random(seed);
  const out: Command[] = [...reg(1, 0), ...regs(0, mode, 0), ...reg(8, 2), ...bytes(0, noise(int, 3000))];
  for (let k = 0; k < 8; k++) {
    const op = [15, 11, 10][k % 3];
    const nx = 8 + int(12);
    const ny = 1 + int(4);
    if (op === 10) out.push(...status(7, 0));
    out.push(...command(int(x - 40), int(20), int(x - 40), int(40), nx, ny, int(256), int(16), (op << 4) | (op === 11 ? int(5) : 0)), lines(2));
    for (let n = 0; n < nx * ny + 2; n++) {
      if (op === 10) out.push(...status(2, 0x81), ...status(7), lines(2));
      else out.push(...reg(44, int(256)), lines(2), ...status(2, 0x81));
    }
  }
  return [...out, 'v'];
}

export const RUNS: [string, Command[]][] = ([
  ['TEXT 1', scene({ seed: 1, registers: [0, 0x50, 0x03, 0, 0x02, 0, 0, 0xf4], tables: [[0x0c00, 1024], [0x1000, 2048]] })],
  ['TEXT 2, with the other colours in turn, and its tables under masks', [
    ...scene({ seed: 2, registers: [0x04, 0x50, 0x07, 0x2f, 0x02, 0, 0, 0xe4, 0, 0, 0, 0, 0x3a, 0x12], tables: [[0x0a00, 512], [0x1000, 4096]] }),
    lines(12 * PICTURE), 's', lines(8 * PICTURE), 's', ...reg(2, 0x05), ...reg(13, 0xf0), lines(2 * PICTURE), 's']],
  ['MULTICOLOR, with sprites', [
    ...scene({ seed: 3, registers: [0, 0x48, 0x05, 0, 0x01, 0x20, 0x02, 0x13], tables: [[0x0800, 2048], [0x1400, 768]], more: sprites1(0x1000, 20) }),
    ...splits(103, [[7, any], [1, (int) => 0x08 | int(2) << 6 | int(4)]])]],
  ['GRAPHIC 1, with sprites', [
    ...scene({ seed: 4, registers: [0, 0x40, 0x05, 0x80, 0x01, 0x20, 0x02, 0x01], tables: [[0x0800, 2048], [0x1400, 768], [0x2000, 32]], more: sprites1(0x1000, 24) }),
    ...reg(1, 0x42), lines(PICTURE), ['r', 1, 0x5f], lines(PICTURE), 's', ['r', 1, 0xff], ...splits(124, [[7, any], [1, (int) => int(2) << 6 | int(2) << 1], [2, () => 5], [18, any]])]],
  ['GRAPHIC 2, with its tables under masks, and moved up by register 23', [
    ...scene({ seed: 5, registers: [2, 0x43, 0x0e, 0xff, 0x03, 0x36, 0x07, 0x05], tables: [[0, 0x1b00], [0x1b80, 0x80], [0x2000, 0x1c00], [0x3800, 768]], more: sprites1(0x1b00, 31) }),
    ...reg(23, 77), ...reg(4, 0x01), ...reg(3, 0xbf), lines(2 * PICTURE), 's', ...splits(105, [[7, any], [23, any], [3, (int) => 0x80 | any(int)], [4, (int) => int(4)]])]],
  ['GRAPHIC 3, with sprites of 8 and 16 dots, doubled and not', [
    ...scene({ seed: 6, registers: [4, 0x40, 0x0e, 0xff, 0x03, 0x37, 0x07, 0x05], tables: [[0, 0x1800], [0x2000, 0x1c00], [0x3800, 2048]], more: sprites2(0x1a00, 32) }),
    ...[0x41, 0x42, 0x43].flatMap((v): Command[] => [...reg(1, v), lines(PICTURE), ['r', 1, 0x5f], lines(PICTURE), 's', ['r', 1, 0xff]]), ...splits(106, [[7, any], [23, any], [8, (int) => int(4) << 4 & 0x20 | int(2) << 1]])]],
  ['GRAPHIC 4 of 192 and 212 lines, its two pages, their turns, and sprites', [
    ...scene({ seed: 7, registers: [6, 0x42, 0x1f, 0, 0, 0xef, 0x0f, 0x07], tables: [[0, 27136], [0x7800, 2048], [0x8000, 6000]], more: sprites2(0x7600, 28) }),
    ...reg(9, 0x80), ...reg(8, 0x20), ...reg(23, 200), lines(2 * PICTURE), 's', ...reg(2, 0x3f), lines(2 * PICTURE), 's', ...reg(13, 0x11), lines(5 * PICTURE), 's', lines(9 * PICTURE), 's',
    ...reg(13, 0), ...reg(9, 0x84), lines(2 * PICTURE), 's', lines(PICTURE), 's', ...status(2, 0x0e), lines(PICTURE), ...status(2, 0x0e),
    ...splits(107, [[7, any], [23, any], [2, (int) => int(4) << 5 & 0x20 | 0x1f], [18, any], [8, (int) => int(2) << 5], [1, (int) => int(2) << 6 | int(4)], [16, () => 0]])]],
  ['GRAPHIC 5, with sprites and its two backdrops', [
    ...scene({ seed: 8, registers: [8, 0x40, 0x1f, 0, 0, 0xef, 0x0f, 0xf9], tables: [[0, 24576], [0x7800, 2048]], more: sprites2(0x7600, 28) }),
    ...splits(108, [[7, any], [23, any], [18, any], [8, (int) => int(2) << 5], [1, (int) => int(2) << 6 | int(4)]])]],
  ['GRAPHIC 6, with sprites', [
    ...scene({ seed: 9, registers: [0x0a, 0x43, 0x1f, 0, 0, 0xf7, 0x1e, 0x06, 0, 0, 0, 1], tables: [[0, 30000], [0xf000, 2048]], more: sprites2(0xfa00, 28) }),
    ...splits(109, [[7, any], [23, any], [18, any], [8, (int) => int(2) << 5], [1, (int) => int(2) << 6 | int(4)]])]],
  ['GRAPHIC 7, with sprites', [
    ...scene({ seed: 10, registers: [0x0e, 0x42, 0x1f, 0, 0, 0xf7, 0x1e, 0x6d, 0, 0x80, 0, 1], tables: [[0, 30000], [0xf000, 2048]], more: sprites2(0xfa00, 28) }),
    ...splits(110, [[7, any], [23, any], [18, any], [8, (int) => int(2) << 5], [1, (int) => int(2) << 6 | int(4)]])]],
  ['the picture of 313 lines, moved by register 18', [
    ...scene({ seed: 11, registers: [6, 0x40, 0x1f, 0, 0, 0xef, 0x0f, 0x07, 0x02, 0x82], tables: [[0, 9000]] }), ...reg(9, 0x02), ...reg(18, 0x3c), lines(700), 's', ...reg(18, 0xc3), lines(700), 's']],
  ['the VRAM, the registers and the palette through their ports', (() => {
    const int = random(12);
    const reads: Command[] = Array.from({ length: 5 }, () => ['r', 0, 0xff]);
    return [
      ...bytes(0x3ffc, noise(int, 8)), ...at(0x3ffc, false), ...reads, ...reg(0, 6), ...bytes(0x3ffc, noise(int, 8)), ...at(0x3ffc, false), ...reads, ...at(0x1fffd, false), ...reads,
      ...at(0x4000, false), ...reads, [1, 0x34], ['r', 1, 0x7f], ...bytes(0x7000, noise(int, 9)), ...reg(0, 0x0a), ...bytes(0x7001, noise(int, 9)), ...at(0x7000, false), ...reads,
      ...reg(17, 0x80 | 7), [3, 0x31], [3, 0x05], ...reg(1, 0x40), ...reg(17, 7), [3, 0x0c], [3, 0x02], lines(2 * PICTURE), 's', ...reg(16, 0x0c), [2, 0xff], [2, 0x00], [2, 0x12], [2, 0x05],
      ...status(4), ...status(6), ...status(9, 0), ...status(12), lines(2 * PICTURE), 's', 'v'];
  })()],
  ['commands in GRAPHIC 4', commands(13, 6, { x: 256, y: 1024 })],
  ['commands in GRAPHIC 5', commands(14, 8, { x: 512, y: 1024 })],
  ['commands in GRAPHIC 6', commands(15, 0x0a, { x: 512, y: 512 })],
  ['commands in GRAPHIC 7', commands(16, 0x0e, { x: 256, y: 512 })],
  ['commands that take or give the dots one by one', [...transfers(17, 6, 256), ...transfers(18, 8, 512), ...transfers(19, 0x0a, 512), ...transfers(20, 0x0e, 256)]],
] as [string, Command[]][]).map(([name, run]) => [name, spread(run)]);

// The SHA-256 of MAME's bytes for each run, in the order of RUNS.
export const MAME_SAW: string[] = [
  'd53ec91b02399c958ff9496eebbb00d77571af74e85174d616bbfcd3ac8bafc8',
  '138c21f569c88f2a63ccdeb9544beac1c7b1f309d1078560d23e787b28be4253',
  '877db321c0b8bcf17bdab460e72e7b24551ca1464989b8b264b36c746accef26',
  '70ecc943ceb19efc4581512f519925c4d3d2db60a64245fab3c59973b4d71248',
  'bd61ed8fe99feef47733231625567f78ebc05c351f70315705e5284d4f0e76ed',
  '35e13f38893336b41320ecf1bdea8d4ecff0ba8d1fc8bcdee379bdcbfdf39684',
  'a29e457a5534584752490cea80037506ad427a5abc81421d0d4ee9f2dd228fc7',
  '828e940b3097d265edfb765f796146c77ad32c52e287f33befc9c355c54b876f',
  'dc57a010bdeb725c0f1136fc83ac9a58548997d35ea76d28b1f7d415b1d24ccd',
  '10f7f1baad45b32ccb6e56fc1bc680d4a48851451271fa96390f7c2237920b8d',
  'a194015368fd27c894a942c78c5da752bfd9dec2ad28d99be770e5c5c6bf46c6',
  '87fd60fe1c3c917d115c6b388af0f089fe5a8cd553eded0ecb6edf2a0dc35235',
  '7a638cba9ccb699920d3e26fd6490d20ab464e32539c91842eeef72d83051eba',
  'b61192c47bbd248ed21aebaeeceaafdd9fef78642638eff7f7084f42ba805427',
  '69908ab5bbf8eead6df329c97ef67f2e1b20d9852b79cb761891a972aee8a486',
  '3908e9762273edbb37ce63ad6f768d7adb4f505a94eaf341a50b84973a3f0008',
  'a1a60688f5c3645151d3fff105e496dd17f5a7e69e38aab83f67b6e9ecc8eb87',
];

// What the chip gives for a run, in the bytes test/v9938-oracle.cpp writes. Each access takes one tick, from the tick after the
// line's display and border are drawn.
const DRAWN = 183;
const LINE = 228;
export function saw(s: Session, commands: Command[]): Uint8Array {
  const out: Uint8Array[] = [];
  const m = s.machine;
  const picture = m.memSlot('picture');
  const vram = m.memSlot('vram');
  let used = 0;
  s.run(DRAWN);
  for (const c of commands) {
    if (c === 's') {
      const pixels = new Uint32Array(s.design.mems[picture].size);
      m.copyMemory(picture, pixels);
      out.push(Uint8Array.from({ length: 3 * pixels.length }, (_, k) => pixels[Math.floor(k / 3)] >>> (16 - 8 * (k % 3))));
    } else if (c === 'v') {
      const all = new Uint32Array(s.design.mems[vram].size);
      m.copyMemory(vram, all);
      out.push(Uint8Array.from(all));
    } else if (c[0] === 'l') {
      s.run(LINE * c[1] - used);
      used = 0;
    } else if (c[0] === 'r') {
      s.setInput('a', BigInt(c[1]));
      s.setInput('rd', 1n);
      m.settle();
      out.push(Uint8Array.of(Number(m.signal('dout')) & c[2]));
      s.run(1);
      s.setInput('rd', 0n);
      used++;
    } else {
      s.setInput('a', BigInt(c[0]));
      s.setInput('din', BigInt(c[1]));
      s.setInput('wr', 1n);
      s.run(1);
      s.setInput('wr', 0n);
      used++;
    }
  }
  const all = new Uint8Array(out.reduce((n, b) => n + b.length, 0));
  let n = 0;
  for (const b of out) {
    all.set(b, n);
    n += b.length;
  }
  return all;
}

export const v9938Mame: Check = {
  id: 'v9938-mame',
  machine: 'v9938',
  async run(env: CheckEnv): Promise<CheckResult> {
    const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'v9938');
    const items: ItemResult[] = RUNS.map(([name, commands_], k) => {
      const ok = sha256(saw(new Session(design, wasm), commands_)) === MAME_SAW[k];
      return { id: name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['the bytes differ from MAME\'s'] };
    });
    return { check: 'v9938-mame', unit: 'run', items };
  },
};
