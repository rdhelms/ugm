// UGM's own cartridge for the Sega Pico (machines/sega-pico), and the check that the console shows and sounds what the
// cartridge means.
//
// The cartridge tries the sample player's queue as it starts. Then it shows in each picture what the console's registers
// give, in hexadecimal digits, and a ring at the pen's place, or a cross when the pen is on the book's page. The red button
// plays a sample, whose bytes interrupt 3 brings to the queue; up holds a tone of the sound generator.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { abs, Asm68k, d, imm, ind, post } from './asm68k.ts';
import { frequency } from './genesis-test-card.ts';
import { FONT } from './neo-geo-pocket-rom.ts';

export const SEGA_PICO_FILES = ['machines/sega-pico/sega_pico.ugm', 'machines/sega315-5641/sega315-5641.ugm', 'machines/upd7759/upd7759.ugm', 'machines/m68000/m68000.ugm',
  'machines/sega315-5313/sega315-5313.ugm', 'machines/tms9918/tms9918.ugm', 'machines/sn76489/sn76489.ugm', 'machines/sn76489/sega-psg.ugm'];
const [WIDTH, HEIGHT] = [320, 224];

const BLACK = 0x000;
const WHITE = 0xeee;
const YELLOW = 0x0ee;
const RING = [0x3c, 0x42, 0x81, 0x81, 0x81, 0x81, 0x42, 0x3c];
const CROSS = [0x18, 0x18, 0x18, 0xff, 0xff, 0x18, 0x18, 0x18];
const TITLE = 'UGM CARD FOR THE SEGA PICO';
const [LEFT, VALUES, TOP] = [4, 20, 6];
const QUEUE = 0xff0020; // what the card found of the queue
// The rows, and where their bytes are.
const ROWS: [string, number[]][] = [
  ['VERSION', [0x800001]], ['BUTTONS', [0x800003]], ['PEN ACROSS', [0x800005, 0x800007]], ['PEN DOWN', [0x800009, 0x80000b]],
  ['PAGES', [0x80000d]], ['QUEUE', [QUEUE, QUEUE + 1, QUEUE + 2]], ['PLAYER', [0x800012]],
];

// The sample: a byte that means nothing, and the blocks: 256 nibbles at a rate, any number of them, silence, the end.
const nibbles = (n: number, seed: number): number[] => Array.from({ length: n / 2 }, (_, k) => {
  const n = (Math.imul(k + seed, 0x9e3779b1) >>> 28) & 7;
  return k & 1 ? 0x80 | n << 4 | n : n << 4 | 0x08 | n; // up and down by turns, so that the signal stays in its range
});
const BLOCKS: { rate: number; nibbles: number[]; count?: boolean }[] = [
  { rate: 40, nibbles: nibbles(256, 3) }, { rate: 20, nibbles: nibbles(100, 90), count: true }, { rate: 27, nibbles: nibbles(256, 41) },
];
const SILENCE = 3;
const SAMPLE = [0, ...BLOCKS.flatMap((b, k) => [
  ...(k === 2 ? [SILENCE] : []), ...(b.count ? [0x80 | (b.rate - 1), 2 * b.nibbles.length - 1] : [0x40 | (b.rate - 1)]), ...b.nibbles]), 0];

const command = (code: number, at: number): number => ((((code & 3) << 14) | (at & 0x3fff)) << 16 | ((code >> 2) << 4) | (at >> 14)) >>> 0;
const PLANE = 0xc000;
const SPRITES = 0xd800;
const cell = (row: number, column: number): number => PLANE + 2 * (64 * row + column);
const REGISTERS: [number, number][] = [
  [0, 0x04], [1, 0x04], [2, 0x30], [3, 0x3c], [4, 0x07], [5, 0x6c], [7, 0x00], [10, 0xff], [11, 0x00], [12, 0x81],
  [13, 0x3f], [15, 0x02], [16, 0x01], [17, 0x00], [18, 0x00],
];
const FLAG = 0xff0000;
const HELD = 0xff0002;
const AT = 0xff0010; // of the sample, and how many bytes are left
const COUNT = 0xff0014;
const CONTROL = 0x800012;
const PSG_DIVIDER = 0x7f;

const text = (s: string): number[] => [...s].map((c) => c.charCodeAt(0) - 32);
const fontRow = (c: number, row: number): number => parseInt(FONT.substr(16 * c + 2 * row, 2), 16);
// A tile of one colour: 8 rows of 8 nibbles.
const tile = (rows: number[], colour: number): number[] => rows.flatMap((r) => [r >> 4, r & 15].map((half) => [3, 2, 1, 0].reduce((v, bit) => v << 4 | ((half >> bit) & 1) * colour, 0)));
const TILES = [...Array.from({ length: 95 }, (_, c) => tile(Array.from({ length: 8 }, (__, r) => fontRow(c, r)), 1)), tile(RING, 2), tile(CROSS, 2)].flat();

export function segaPicoCartridge(): Uint8Array {
  const a = new Asm68k(0);
  a.dcl(0x00fffe00, 'start');
  for (let v = 2; v < 64; v++) a.dcl(v === 27 ? 'bytes' : v === 30 ? 'picture' : 'halt');
  const header = new Uint8Array(0x100).fill(32);
  const put = (at: number, s: string): void => { [...s].forEach((c, k) => { header[at + k] = c.charCodeAt(0); }); };
  put(0, 'SEGA PICO');
  put(0x20, 'UGM CARD');
  put(0xf0, 'JUE');
  a.dcb(header);
  a.label('halt').b('ra', 'halt');
  a.label('start');
  a.move('w', imm(0x2700), d(0)).moveToSr(d(0));
  a.move('l', imm(0x53454741), d(0)).lea(abs(0x800019), 0); // "SEGA", as the games write it
  for (const c of 'SEGA') a.move('b', imm(c.charCodeAt(0)), ind(0)).addq('l', 2, { mode: 1, reg: 0, ext: () => [] });
  a.lea(abs(0xc00000), 3).lea(abs(0xc00004), 4);
  for (const [r, v] of REGISTERS) a.move('w', imm(0x8000 | (r << 8) | v), ind(4));
  a.move('l', imm(command(1, 0)), ind(4)).move('w', imm(0x7fff), d(7));
  a.label('clear').move('w', imm(0), ind(3)).db('f', 7, 'clear');
  a.move('l', imm(command(5, 0)), ind(4)).move('w', imm(39), d(7));
  a.label('clear_vs').move('w', imm(0), ind(3)).db('f', 7, 'clear_vs');
  a.move('l', imm(command(3, 0)), ind(4));
  for (const c of [BLACK, WHITE, YELLOW]) a.move('w', imm(c), ind(3));
  a.move('l', imm(command(1, 0)), ind(4)).lea(abs('tiles'), 0).move('w', imm(TILES.length - 1), d(7));
  a.label('tiles_loop').move('w', post(0), ind(3)).db('f', 7, 'tiles_loop');
  const write = (row: number, s: string): void => {
    a.move('l', imm(command(1, cell(row, LEFT))), ind(4));
    for (const c of text(s)) a.move('w', imm(c), ind(3));
  };
  write(TOP - 4, TITLE);
  ROWS.forEach(([name], k) => write(TOP + 2 * k, name));
  for (const v of [0x80 | (PSG_DIVIDER & 15), PSG_DIVIDER >> 4, 0x9f, 0xbf, 0xdf, 0xff]) a.move('b', imm(v), abs(0xc00011));
  a.clr('l', abs(FLAG)).clr('l', abs(COUNT));
  // The queue: its room when it is empty, after a word, and after a byte more.
  a.move('w', imm(0), abs(CONTROL)).move('w', imm(0x8000), abs(CONTROL)).move('w', imm(0), abs(CONTROL));
  a.move('b', abs(0x800011), abs(QUEUE));
  a.move('w', imm(0x1234), abs(0x800010)).nop().nop().move('b', abs(0x800010), abs(QUEUE + 1));
  a.move('b', imm(0x56), abs(0x800011)).nop().nop().move('b', abs(0x800011), abs(QUEUE + 2));
  a.move('w', imm(0x8164), ind(4)); // the picture and its interrupt
  a.move('w', imm(0x2000), d(0)).moveToSr(d(0));

  a.label('main').tst('b', abs(FLAG)).b('eq', 'main').clr('b', abs(FLAG));
  a.lea(abs('shown'), 0).move('w', imm(ROWS.flatMap(([, at]) => at).length - 1), d(7));
  a.label('number').move('l', post(0), d(0)).move('l', post(0), ind(4)).move('l', d(0), { mode: 1, reg: 1, ext: () => [] });
  a.moveq(0, 1).move('b', ind(1), d(1)).moveq(0, 2).move('b', d(1), d(2)).lsr('b', 4, 2);
  for (const n of [2, 1]) {
    a.andi('w', 15, d(n)).add('w', d(n), n).lea(abs('digits'), 2).adda(d(n), 2).move('w', ind(2), ind(3));
  }
  a.db('f', 7, 'number');
  // The pen's mark.
  a.moveq(0, 3).move('b', abs(0x800005), d(3)).lsl('w', 4, 3).lsl('w', 4, 3).move('b', abs(0x800007), d(3)).addi('w', 128 - 0x3c, d(3));
  a.moveq(0, 4).move('b', abs(0x800009), d(4)).lsl('w', 4, 4).lsl('w', 4, 4).move('b', abs(0x80000b), d(4)).subi('w', 0x1fc, d(4));
  a.move('w', imm(95), d(5)).cmpi('w', 0xfc, d(4)).b('cs', 'pad').subi('w', 0xfc, d(4)).addq('w', 1, d(5));
  a.label('pad').addi('w', 128, d(4));
  a.move('l', imm(command(1, SPRITES)), ind(4)).move('w', d(4), ind(3)).move('w', imm(0), ind(3)).move('w', d(5), ind(3)).move('w', d(3), ind(3));
  // The buttons.
  a.move('b', abs(0x800003), d(5)).not('b', d(5)).move('b', imm(0x9f), d(0)).btst(0, d(5)).b('eq', 'quiet').move('b', imm(0x94), d(0));
  a.label('quiet').move('b', d(0), abs(0xc00011));
  a.move('b', abs(HELD), d(6)).move('b', d(5), abs(HELD)).btst(4, d(6)).b('ne', 'main').btst(4, d(5)).b('eq', 'main');
  a.move('w', imm(0x2700), d(0)).moveToSr(d(0));
  for (const v of [0, 0x8000, 0x0800, 0x4800]) a.move('w', imm(v), abs(CONTROL));
  a.move('l', imm('sample'), abs(AT)).move('w', imm(SAMPLE.length), abs(COUNT)).b('sr', 'fill');
  a.move('w', imm(0x2000), d(0)).moveToSr(d(0)).b('ra', 'main');

  // Gives the queue what it takes of the sample's bytes.
  a.label('fill').move('l', abs(AT), { mode: 1, reg: 0, ext: () => [] });
  a.label('more').tst('w', abs(COUNT)).b('eq', 'enough').cmpi('b', 3, abs(0x800011)).b('cs', 'enough');
  a.move('b', post(0), abs(0x800011)).subq('w', 1, abs(COUNT)).b('ra', 'more');
  a.label('enough').move('l', { mode: 1, reg: 0, ext: () => [] }, abs(AT)).rts();

  a.label('bytes').push().b('sr', 'fill').pop().rte();
  a.label('picture').move('b', imm(1), abs(FLAG)).rte();

  a.label('shown');
  ROWS.forEach(([, at], row) => at.forEach((address, k) => { a.dcl(address, command(1, cell(TOP + 2 * row, VALUES + 2 * k))); }));
  a.label('digits').dcw(...text('0123456789ABCDEF'));
  a.label('tiles').dcw(...TILES);
  a.label('sample').dcb(SAMPLE);
  const bytes = a.bytes();
  const rom = new Uint8Array((bytes.length + 0x3fff) & ~0x3fff);
  rom.set(bytes);
  return rom;
}

type Shown = { version: number; buttons?: number; x?: number; y?: number; page?: boolean; pages?: number };
// The colour of each pixel: 0 black, 1 white, 2 yellow.
function meant({ version, buttons = 0, x = 0, y = 0, page = false, pages = 0 }: Shown): Uint8Array {
  const out = new Uint8Array(WIDTH * HEIGHT);
  const write = (row: number, column: number, s: string): void => text(s).forEach((c, k) => {
    for (let r = 0; r < 8; r++) for (let q = 0; q < 8; q++) if ((fontRow(c, r) >> (7 - q)) & 1) out[(8 * row + r) * WIDTH + 8 * (column + k) + q] = 1;
  });
  write(TOP - 4, LEFT, TITLE);
  const [across, down] = [0x3c + x, (page ? 0x2f8 : 0x1fc) + y + (y >> 3)];
  const values = [[version], [0xff & ~buttons], [across >> 8, across & 255], [down >> 8, down & 255], [pages], [0x3f, 0x3d, 0x3c], [0x80]];
  ROWS.forEach(([name], k) => {
    write(TOP + 2 * k, LEFT, name);
    write(TOP + 2 * k, VALUES, values[k].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase());
  });
  (page ? CROSS : RING).forEach((row, r) => {
    for (let q = 0; q < 8; q++) {
      const [px, py] = [x + q, y + (y >> 3) + r];
      if ((row >> (7 - q)) & 1 && px < WIDTH && py < HEIGHT) out[py * WIDTH + px] = 2;
    }
  });
  return out;
}

// The player's signal from the sample's first nibble on, each value for a quarter of the cycles that it lasts: the steps are
// those of the description's table, and the times those that MAME's uPD7759 has.
function signal(steps: number[]): number[] {
  const out: number[] = [];
  let [level, state] = [0, 0];
  const last = (cycles: number): void => { for (let k = 0; k < cycles / 4; k++) out.push(level); };
  BLOCKS.forEach((b, k) => {
    if (k === 2) {
      [level, state] = [0, 0];
      last(1024 * (SILENCE + 1));
    }
    if (k > 0) last(b.count ? 72 : 36);
    for (const n of b.nibbles.flatMap((v) => [v >> 4, v & 15])) {
      level += (n & 8 ? -1 : 1) * steps[8 * state + (n & 7)];
      state = Math.min(15, Math.max(0, state + [-1, -1, 0, 0, 1, 2, 2, 3][n & 7]));
      last(4 * b.rate);
    }
  });
  return out;
}

export const segaPicoTestCard: Check = {
  id: 'sega-pico-test-card',
  machine: 'sega-pico',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = await Promise.all(SEGA_PICO_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const items: ItemResult[] = [];
    const judge = (id: string, failures: string[]): void => { items.push({ id, passed: failures.length === 0 ? 1 : 0, total: 1, failures: failures.slice(0, 3) }); };
    const start = (root: string, lines: number): { s: Session; frame: number; differ: (shown: Shown) => string[] } => {
      const s = new Session(elaborate(files, root), wasm);
      s.load('cartridge', segaPicoCartridge());
      const frame = Math.ceil((lines * 3420) / 7);
      s.run(frame * 12);
      return { s, frame, differ: (shown) => {
        const f = s.run(frame * 4).frames.at(-1)!;
        if (f.width !== WIDTH || f.height !== HEIGHT) return [`the picture has ${f.width} x ${f.height} pixels`];
        const colours = [0, 0xffffff, 0xffff00];
        const out: string[] = [];
        meant(shown).forEach((c, k) => {
          const got = (f.rgba[4 * k] << 16) | (f.rgba[4 * k + 1] << 8) | f.rgba[4 * k + 2];
          if (got !== colours[c]) out.push(`(${k % WIDTH}, ${Math.floor(k / WIDTH)}) is ${got.toString(16)}, not ${colours[c].toString(16)}`);
        });
        return out;
      } };
    };
    const { s, frame, differ } = start('sega_pico', 262);
    const version = 0x40;
    judge('the card at rest', differ({ version }));
    const heard = (name: string, frames: number): Int32Array => Int32Array.from(s.run(frame * frames).audio.find((x) => x.name === name)!.channels[0], Number);
    judge('silence', [...['psg', 'samples'].filter((name) => new Set(heard(name, 10)).size !== 1)]);

    const BUTTONS = ['up', 'down', 'left', 'right', 'red'];
    BUTTONS.forEach((name, k) => {
      s.setInput('buttons', 1n << BigInt(k));
      const player = k === 4;
      if (player) s.run(frame * 30); // until the sample has ended
      judge(`the button ${name}`, differ({ version, buttons: 1 << k }));
      if (k === 0) {
        const { hz } = frequency(heard('psg', 60), 53693175 / 240);
        const right = 53693175 / 15 / 32 / PSG_DIVIDER;
        judge('the tone of the sound generator', Math.abs(hz - right) <= 1 ? [] : [`${hz} Hz, not ${right}`]);
      }
      s.setInput('buttons', 0n);
      s.run(frame * 2);
    });

    s.setInput('pen', 1n);
    const places: string[] = [];
    for (const [x, y] of [[0, 0], [319, 223], [160, 100], [7, 190]]) for (const page of [false, true]) {
      s.setInput('pen_x', BigInt(x));
      s.setInput('pen_y', BigInt(y));
      s.setInput('buttons', page ? 128n : 0n);
      places.push(...differ({ version, buttons: 128, x, y, page }).map((v) => `${x}, ${y}: ${v}`));
    }
    judge('the pen at four places of the pad and of the page', places);
    for (const [name, value] of [['pen', 0n], ['pen_x', 0n], ['pen_y', 0n], ['buttons', 0n]] as const) s.setInput(name, value);

    const pages: string[] = [];
    let turned = 0;
    for (const key of [5, 5, 5, 6, 5, 5, 5, 5, 5, 6, 6]) {
      s.setInput('buttons', 1n << BigInt(key));
      s.run(frame);
      s.setInput('buttons', 0n);
      turned = key === 5 ? Math.min(6, turned + 1) : turned - 1;
      pages.push(...differ({ version, pages: (1 << turned) - 1 }).map((v) => `page ${turned}: ${v}`));
    }
    judge('the pages, turned and turned back', pages);

    const table = /const STEP: u8\[128\] = \[([^\]]*)\]/.exec(files[2].text)![1].split(',').filter((v) => v.trim() !== '').map(Number);
    const right = signal(table).map((v) => 40 * v);
    s.setInput('buttons', 16n);
    const got = heard('samples', 40);
    const from = got.findIndex((v) => v !== 0);
    const wrong = right.findIndex((v, k) => got[from + k] !== v);
    const after = got.slice(from + right.length).some((v) => v !== 0);
    judge('the sample, each step of its signal at its time', from < 0 ? ['nothing plays'] : wrong >= 0 ? [`at ${wrong} of ${right.length} it is ${got[from + wrong]}, not ${right[wrong]}`] : after ? ['it does not end'] : []);

    judge('the console sold in Japan', start('sega_pico(JAPAN = 1)', 262).differ({ version: 0 }));
    judge('the console sold in Europe', start('sega_pico(PAL = 1)', 313).differ({ version: 0x60 }));
    return { check: this.id, unit: 'part', items };
  },
};
