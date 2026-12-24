// The wiring of the Apple II Plus and the Apple IIe (machines/apple2), on the WebAssembly tier (src/wasm.ts). The corpus is UGM's
// own: 6502 programs in the place of the computer's ROM, assembled by test/asm6502.ts, one for each case below. A program records what
// it reads in the RAM from 0x6000 on (`rec`), and jumps to `done` when it has finished. Each case states what the computer makes of
// it by the "Apple IIe Technical Reference Manual" (Apple, 1987: the codes of the keys are its Table 2-3, the places of the picture's
// bytes its Figures 2-2 to 2-9) and the "Apple II Reference Manual" (Apple, 1979); the ticks of the repeats and of the picture are as
// "Understanding the Apple IIe" (Sather, 1985) gives them. An item is one case. The memory's switches and the colours of the
// picture are judged by checks/apple2-a2audit.ts, the disk's controller by checks/disk-ii-disk.ts.

import { assemble, image } from '../test/asm6502.ts';
import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Design } from '../src/ir.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { woz } from './disk-ii-disk.ts';
import { APPLE2_FILES, KEY, diskRom, eCharacters, eRom, plusCharacters, plusRom, screenText } from './apple2-roms.ts';

const RECORD = 0x6000;
const DONE = 0x5fff;
const LINE = 65;
const FRAME = LINE * 262;
const PLUS = 'apple2(MODEL = 0)';
const E = 'apple2';

const START = `
pointer = $00
.org $E000
start:  LDX #$FF
        TXS
        LDA #<${RECORD}
        STA pointer
        LDA #>${RECORD}
        STA pointer+1
        JMP program
rec:    STY $02
        LDY #0
        STA (pointer),Y
        INC pointer
        BNE rec1
        INC pointer+1
rec1:   LDY $02
        RTS
done:   LDA #$A5
        STA ${DONE}
stop:   JMP stop
program:
`;

class Computer {
  readonly s: Session;
  readonly wrong: string[] = [];
  // `source` null: UGM's own start-up ROM.
  constructor(design: Design, plus: boolean, source: string | null, media: [string, Uint8Array][] = []) {
    this.s = new Session(design, wasm);
    const rom = source === null ? (plus ? plusRom() : eRom()) : image(assemble(`${START}${source}\n.org $FFFA\n.word start, start, start`), 0xc000, 0x10000, 0xff);
    this.s.load('firmware', source !== null && plus ? rom.subarray(0x1000) : rom);
    this.s.load('characters', plus ? plusCharacters() : eCharacters());
    this.s.load('disk_rom', diskRom());
    for (const [name, bytes] of media) this.s.load(name, bytes);
  }
  mem(name: string, at: number, count = 1): number[] {
    const slot = this.s.machine.memSlot(name);
    return Array.from({ length: count }, (_, k) => Number(this.s.machine.memValue(slot, at + k)));
  }
  poke(at: number, value: number): void { this.s.machine.writeMemory(this.s.machine.memSlot('ram'), Uint32Array.of(value), at); }
  now(reg: string): number { return Number(this.s.machine.reg(reg)); }
  until(value: number, at: number, most = 80 * FRAME, step = 500): boolean {
    for (let t = 0; t < most; t += step) {
      if (this.mem('ram', at)[0] === value) return true;
      this.s.run(step);
    }
    this.wrong.push(`0x${at.toString(16)} did not become ${value}`);
    return false;
  }
  finish(): void { this.until(0xa5, DONE); }
  // The ticks, of the next `count`, at which a value changes.
  changes(value: () => number, count: number): number[] {
    const out: number[] = [];
    let last = -1;
    for (let t = 0; t < count; t++) {
      this.s.run(1);
      const now = value();
      if (now !== last && last >= 0) out.push(t);
      last = now;
    }
    return out;
  }
  is(what: string, got: unknown, want: unknown): void {
    if (JSON.stringify(got) !== JSON.stringify(want)) this.wrong.push(`${what}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`.slice(0, 400));
  }
  records(what: string, want: number[], at = 0): void { this.is(what, this.mem('ram', RECORD + at, want.length), want); }
  // The next whole picture: the colour of a dot as 0xRRGGBB.
  picture(): (x: number, y: number) => number {
    this.s.run(FRAME + 100);
    const f = this.s.run(3 * FRAME, { untilFrame: true }).frames[0];
    return (x, y) => (f.rgba[(y * f.width + x) * 4] << 16) | (f.rgba[(y * f.width + x) * 4 + 1] << 8) | f.rgba[(y * f.width + x) * 4 + 2];
  }
  // The dots of a line of it, from the one at which the 40 columns start: 1 lit.
  lit(p: (x: number, y: number) => number, y: number, from = 7, count = 560): number[] {
    return Array.from({ length: count }, (_, x) => (p(from + x, y) !== 0 ? 1 : 0));
  }
}

const lines = (...text: string[]): string => text.join('\n');
const hex = (n: number): string => `$${n.toString(16)}`;
const set = (value: number, at: number): string => ` LDA #${value}\n STA ${hex(at)}`;
const get = (at: number): string => ` LDA ${hex(at)}\n JSR rec`;
const touch = (...at: number[]): string => lines(...at.map((a) => ` STA ${hex(a)}`));
const held = (...keys: number[]): bigint => keys.reduce((k, n) => k | (1n << BigInt(n)), 0n);

// Table 2-3: a key's number here, its code, with CTRL, with SHIFT, with both.
const CODES: [string, number, number, number, number][] = (() => {
  const order = '\x1b1234567890-=\tqwertyuiop[]\\asdfghjkl;\'\rzxcvbnm,./ `\b\x15\n\x0b\x7f';
  const signs: Record<string, [number, number, number]> = {
    '1': [0x31, 0x21, 0x21], '2': [0x00, 0x40, 0x00], '3': [0x33, 0x23, 0x23], '4': [0x34, 0x24, 0x24], '5': [0x35, 0x25, 0x25], '6': [0x1e, 0x5e, 0x1e],
    '7': [0x37, 0x26, 0x26], '8': [0x38, 0x2a, 0x2a], '9': [0x39, 0x28, 0x28], '0': [0x30, 0x29, 0x29], '-': [0x1f, 0x5f, 0x1f], '=': [0x3d, 0x2b, 0x2b],
    '[': [0x1b, 0x7b, 0x1b], ']': [0x1d, 0x7d, 0x1d], '\\': [0x1c, 0x7c, 0x1c], ';': [0x3b, 0x3a, 0x3a], '\'': [0x27, 0x22, 0x22], ',': [0x2c, 0x3c, 0x3c],
    '.': [0x2e, 0x3e, 0x3e], '/': [0x2f, 0x3f, 0x3f], '`': [0x60, 0x7e, 0x7e],
  };
  return [...order].map((c) => {
    const code = c.charCodeAt(0);
    if (/[a-z]/.test(c)) return [c, code, code - 0x60, code - 0x20, code - 0x60];
    const [control, shift, both] = signs[c] ?? [code, code, code];
    return [c, code, control, shift, both];
  });
})();

// Records each new key, until RESET of the test's own making.
const TYPED = lines('type: LDA $C000', ' BPL type', ' AND #$7F', ' JSR rec', ' STA $C010', ' JMP type');
function type(c: Computer, presses: number[][]): void {
  c.s.run(20000);
  for (const keys of presses) {
    // Those that go with the key are down before it.
    c.s.setInput('keys', held(...keys.slice(1)));
    c.s.run(200);
    c.s.setInput('keys', held(...keys));
    c.s.run(2000);
    c.s.setInput('keys', 0n);
    c.s.run(200);
  }
}

// The paddle X's place, as the Apple's own routine counts it: a turn of 11 cycles, 255 at most.
const PADDLE = lines('paddle: LDA $C070', ' LDY #0', ' NOP', ' NOP', 'count: LDA $C064,X', ' BPL counted', ' INY', ' BNE count', ' DEY', 'counted: TYA', ' JSR rec', ' LDY #0', 'rest: DEY', ' BNE rest', 'rest1: DEY', ' BNE rest1', 'rest2: DEY', ' BNE rest2', ' RTS');

// The places of the picture's bytes in the memory (Figures 2-5 to 2-9).
const textAt = (row: number, column: number, page = 0x400): number => page + (row % 8) * 0x80 + (row >> 3) * 0x28 + column;
const highAt = (y: number, column: number, page = 0x2000): number => page + (y % 8) * 0x400 + textAt(y >> 3, column, 0);

const bitsOf = (byte: number, count = 7): number[] => Array.from({ length: count }, (_, k) => (byte >> k) & 1);
const wide = (dots: number[]): number[] => dots.flatMap((d) => [d, d]);
const known = (n: number): number => (n * 37 + (n >> 5) * 11 + 5) & 0xff;

type Make = (root: string, source: string | null, media?: [string, Uint8Array][]) => Computer;
// A program that stops with the picture's switches as given; the memory is then the check's to fill.
const shown = (make: Make, root: string, at: number[], first = 0xc050): Computer => {
  const c = make(root, lines(touch(first, ...at), ' JMP done'));
  c.finish();
  return c;
};

const CASES: [string, (make: Make) => Computer][] = [
  ['IIe: the code of each key, alone, with CTRL, with SHIFT and with both', (make) => {
    const c = make(E, TYPED);
    type(c, [[KEY.capitals]]); // CAPS LOCK is down at the start
    type(c, CODES.flatMap((_, n) => [[n], [n, KEY.control], [n, KEY.shift], [n, KEY.control, KEY.shift]]));
    const got = c.mem('ram', RECORD, CODES.length * 4);
    CODES.forEach(([name, ...want], n) => c.is(`the key ${JSON.stringify(name)}`, got.slice(4 * n, 4 * n + 4), want));
    return c;
  }],
  ['IIe: CAPS LOCK', (make) => {
    const c = make(E, TYPED);
    const both = [[KEY.a], [KEY.a, KEY.shift], [1], [1, KEY.shift]];
    type(c, both);
    type(c, [[KEY.capitals], ...both, [KEY.capitals], ...both]);
    c.records('down, up, down', [0x41, 0x41, 0x31, 0x21, 0x61, 0x41, 0x31, 0x21, 0x41, 0x41, 0x31, 0x21]);
    return c;
  }],
  ['II Plus: capitals only', (make) => {
    const c = make(PLUS, TYPED);
    type(c, [[KEY.capitals], [KEY.a], [KEY.a, KEY.shift], [KEY.a, KEY.control], [KEY.return], [KEY.left], [KEY.escape], [KEY.space], [1]]);
    c.records('A, SHIFT A, CTRL A, RETURN, left, ESC, space, 1', [0x41, 0x41, 0x01, 0x0d, 0x08, 0x1b, 0x20, 0x31]);
    return c;
  }],
  ...([[PLUS, 'II Plus'], [E, 'IIe']] as const).map(([root, name]): [string, (make: Make) => Computer] => [`${name}: the strobe`, (make) => {
    const c = make(root, lines('one: LDA $C000', ' BPL one', ' JSR rec', get(0xc00f), get(0xc000), get(0xc010), get(0xc000), set(1, 0x1000), 'two: LDA $1001', ' BEQ two', get(0xc010), ' LDA $C01A', ' JSR rec',
      'three: LDA $1001', ' CMP #2', ' BNE three', get(0xc000), ' STA $C015', get(0xc000), ' JMP done'));
    c.poke(0x1001, 0);
    c.s.run(1000);
    c.s.setInput('keys', held(KEY.a));
    c.until(1, 0x1000);
    c.s.setInput('keys', 0n);
    c.s.run(200);
    c.poke(0x1001, 1);
    c.s.run(300);
    c.s.setInput('keys', held(KEY.y));
    c.s.run(200);
    c.poke(0x1001, 2);
    c.finish();
    const [a, b, d, ako, off, none, state, again, cleared] = c.mem('ram', RECORD, 9);
    c.is('until it is cleared', [a, b, d], [0xc1, 0xc1, 0xc1]);
    c.is('then', off, 0x41);
    if (root === E) c.is('whether a key is down', [ako, none], [0xc1, 0x41]);
    if (root === E) c.is('the switch for text, at power-on on', state, 0xc1);
    c.is('the next key', [again, cleared], [0xd9, 0x59]);
    return c;
  }]),
  ['the repeats of a held key: the IIe\'s 15 a second, none on the II Plus', (make) => {
    const count = (root: string): number[] => {
      const c = make(root, lines(' LDA #0', ' STA $1000', 'type: LDA $C000', ' BPL type', ' STA $C010', ' INC $1000', ' JMP type'));
      c.s.run(5000);
      c.s.setInput('keys', held(KEY.a));
      const out: number[] = [];
      for (let t = 0, last = 0; t < 2 * 1020484; t += 500) {
        c.s.run(500);
        const now = c.mem('ram', 0x1000)[0];
        if (now !== last) out.push(t / 1020.484);
        last = now;
      }
      return out;
    };
    const c = make(E, ' JMP done');
    const [first, second, ...more] = count(E);
    c.is('the pause before the first, 534 to 801 ms', second - first >= 534 && second - first <= 801, true);
    const all = [second, ...more];
    c.is('the repeats a second', Math.round((all.length - 1) / ((all.at(-1)! - all[0]) / 1000)), 15);
    c.is('the II Plus', count(PLUS).length, 1);
    return c;
  }],
  ['the buttons', (make) => {
    const c = make(E, lines(' LDX #0', 'next: LDA $C061', ' ASL', ' ROL $10', ' LDA $C062', ' ASL', ' ROL $10', ' LDA $C063', ' ASL', ' ROL $10', set(1, 0x1000), 'wait: LDA $1000', ' BNE wait', ' LDA $10', ' AND #7', ' JSR rec', ' INX', ' CPX #7', ' BNE next', ' JMP done'));
    const STEPS: [bigint, bigint, bigint][] = [[0n, 0n, 0n], [16n, 0n, 0n], [32n, 0n, 0n], [0n, 16n, 0n], [0n, 0n, held(KEY.open)], [0n, 0n, held(KEY.solid)], [0n, 0n, held(KEY.shift)]];
    c.poke(0x1000, 0);
    for (const [k, [joy1, joy2, keys]] of STEPS.entries()) {
      c.s.setInput('joy1', joy1); c.s.setInput('joy2', joy2); c.s.setInput('keys', keys);
      if (k > 0) c.poke(0x1000, 0);
      if (k > 0) c.s.run(20);
      else c.s.run(200);
      c.until(1, 0x1000);
    }
    c.poke(0x1000, 0);
    c.finish();
    c.records('none, button 0, 1, 2, the two Apple keys, SHIFT', [0, 4, 2, 1, 4, 2, 1]);
    return c;
  }],
  ['the paddles, by two joysticks', (make) => {
    const c = make(PLUS, lines(...[0, 1, 2, 3].flatMap((x) => [` LDX #${x}`, ' JSR paddle']), set(1, 0x1000), 'wait: LDA $1000', ' BNE wait', ...[0, 1, 2, 3].flatMap((x) => [` LDX #${x}`, ' JSR paddle']), ' JMP done', PADDLE));
    c.s.setInput('joy1', 0b1001n); // up, right
    c.s.setInput('joy2', 0b0110n); // down, left
    c.until(1, 0x1000);
    c.s.setInput('joy1', 0n);
    c.s.setInput('joy2', 0n);
    c.poke(0x1000, 0);
    c.finish();
    c.records('right, up, left, down', [255, 0, 0, 255]);
    c.is('in the middle', c.mem('ram', RECORD + 4, 4).every((v) => v >= 126 && v <= 129), true);
    return c;
  }],
  ['a pointer as the first two paddles', (make) => {
    const c = make(E, lines(' LDX #0', ' JSR paddle', ' LDX #1', ' JSR paddle', ' JMP done', PADDLE));
    c.s.setInput('point_x', 143n);
    c.s.setInput('point_y', 143n);
    c.finish();
    const [x, y] = c.mem('ram', RECORD, 2);
    c.is('a quarter across, three quarters down', [Math.abs(x - 64) <= 2, Math.abs(y - 192) <= 4], [true, true]);
    return c;
  }],
  ['the loudspeaker', (make) => {
    // 1 kHz: 1020 cycles for both ways of the cone.
    const c = make(PLUS, lines('tone: LDA $C030', ' LDY #99', 'half: DEY', ' BNE half', ' NOP', ' NOP', ' LDA $00', ' JMP tone')); // 4 + 2 + 494 + 4 + 3 + 3
    c.s.run(3000);
    const at = c.changes(() => c.now('cone'), 6000);
    c.is('the ticks between its moves', at.slice(1, 9).map((t, k) => t - at[k]), Array(8).fill(4 + 2 + 99 * 5 - 1 + 4 + 3 + 3));
    const sound = c.s.run(16 * 640).audio;
    c.is('it is heard', sound.length > 0, true);
    return c;
  }],
  ['CTRL with RESET', (make) => {
    const c = make(E, lines(' INC $1000', get(0xc01a), get(0xc01f), get(0xc018), get(0xc01c), get(0xc012), get(0xc011), touch(0xc050, 0xc00d, 0xc001, 0xc055), ' LDA $C08A', set(1, 0x1001), 'here: JMP here'));
    c.poke(0x1000, 0);
    c.until(1, 0x1001);
    c.s.setInput('keys', held(KEY.reset));
    c.s.run(2000);
    c.is('RESET alone', c.mem('ram', 0x1000), [1]);
    const states = c.mem('ram', RECORD, 6).map((v) => v >> 7);
    c.poke(0x1001, 0);
    c.s.setInput('keys', held(KEY.reset, KEY.control));
    c.s.run(2000);
    c.is('while both are down', c.mem('ram', 0x1000), [1]);
    c.s.setInput('keys', 0n);
    c.until(1, 0x1001);
    c.is('the program starts again', c.mem('ram', 0x1000), [2]);
    c.is('text; 80 columns, 80STORE, page 2 off; the ROM is read; the second 4 KB', states, [1, 0, 0, 0, 0, 1]);
    c.is('the same after it', c.mem('ram', RECORD, 6).map((v) => v >> 7), states);
    return c;
  }],
  ['the time of a picture, and where its byte is', (make) => {
    const c = make(E, lines(touch(0xc057, 0xc050), ' JMP done'));
    c.finish();
    const at = c.changes(() => c.now('line'), 3 * FRAME).filter((_, k) => k % 262 === 0);
    c.is('the ticks between two', at[1] - at[0], 17030);
    // What an access that nothing answers reads while each byte of the lines shows, in high resolution and in text.
    for (const [name, pokes, place] of [
      ['high resolution', [], (y: number, x: number) => highAt(y, x)], ['high resolution, page 2', [0xc055], (y: number, x: number) => highAt(y, x, 0x4000)],
      ['text', [0xc051, 0xc054], (y: number, x: number) => textAt(y >> 3, x)], ['text, page 2', [0xc055], (y: number, x: number) => textAt(y >> 3, x, 0x800)],
    ] as [string, number[], (y: number, x: number) => number][]) {
      const d = shown(make, E, [0xc057, ...(name.startsWith('text') ? [0xc051] : []), ...pokes.filter((p) => p !== 0xc051)]);
      for (let k = 0x400; k < 0x6000; k++) d.poke(k, known(k));
      for (let t = 0; t < FRAME && !(d.now('line') === 0 && d.now('x') === 0); t++) d.s.run(1);
      let wrong = 0;
      for (let y = 0; y < 192; y++) for (let x = 0; x < LINE; x++) {
        d.s.machine.settle();
        if (x < 40 && Number(d.s.machine.signal('floating')) !== known(place(y, x))) wrong++;
        d.s.run(1);
      }
      c.is(`${name}: the bytes that are not the picture's`, wrong, 0);
    }
    return c;
  }],
  ['IIe: the switch that tells the picture\'s end', (make) => {
    const c = make(E, lines('one: LDA $C019', ' BPL one', 'two: LDA $C019', ' BMI two', set(1, 0x1000), 'three: LDA $C019', ' BPL three', set(2, 0x1000), 'four: LDA $C019', ' BMI four', set(3, 0x1000), ' JMP done'));
    const at = [1, 2, 3].map((v) => { let t = 0; for (; t < 3 * FRAME && c.mem('ram', 0x1000)[0] !== v; t++) c.s.run(1); return t; });
    c.is('70 lines without a picture, then 192 with one, to 8 ticks', [Math.abs(at[1] - 70 * LINE) <= 8, Math.abs(at[2] - 192 * LINE) <= 8], [true, true]);
    return c;
  }],
  ['II Plus: text, inverse, flashing and normal', (make) => {
    const c = shown(make, PLUS, [], 0xc051);
    for (let k = 0; k < 256; k++) c.poke(textAt(k >> 4, (k & 15) * 2), k);
    const rom = plusCharacters();
    const states = [0, 1].map(() => { const p = c.picture(); c.s.run(15 * FRAME); return p; });
    const seen = states.map((p) => Array.from({ length: 256 }, (_, k) => {
      const glyph = Array.from({ length: 8 }, (_, l) => bitsOf(rom[k * 8 + l]).reverse());
      const dots = Array.from({ length: 8 }, (_, l) => c.lit(p, (k >> 4) * 8 + l, 7 + (k & 15) * 28, 14));
      const same = (invert: number): boolean => glyph.every((g, l) => JSON.stringify(wide(g.map((d) => d ^ invert))) === JSON.stringify(dots[l]));
      return same(0) ? 'normal' : same(1) ? 'inverse' : 'other';
    }));
    const of = (from: number, to: number, k: number): string => [...new Set(seen[k].slice(from, to))].join();
    c.is('0x00-0x3F', [of(0, 64, 0), of(0, 64, 1)], ['inverse', 'inverse']);
    c.is('0x40-0x7F, a quarter of a second apart', [of(64, 128, 0), of(64, 128, 1)].sort(), ['inverse', 'normal']);
    c.is('0x80-0xFF', [of(128, 256, 0), of(128, 256, 1)], ['normal', 'normal']);
    return c;
  }],
  ...([['40 columns', false], ['80 columns', true]] as [string, boolean][]).map(([name, dense]): [string, (make: Make) => Computer] => [`IIe: ${name}, and both sets of characters`, (make) => {
    const c = shown(make, E, dense ? [0xc00d] : [], 0xc051);
    const rom = eCharacters();
    const per = dense ? 80 : 40;
    const code = (row: number, column: number): number => (row * per + column) & 0xff;
    for (let row = 0; row < 24; row++) for (let column = 0; column < per; column++) {
      c.poke(dense ? textAt(row, column >> 1) + (column & 1 ? 0 : 0x10000) : textAt(row, column), code(row, column));
    }
    // The ROM's place of a code: in the first set 0x40-0x7F are 0x00-0x3F, and flash; in the other each code has its own.
    const sets = [(k: number, flash: number) => (k >= 0x40 && k < 0x80 ? (flash ? (k & 0x3f) | 0x80 : k & 0x3f) : k), (k: number) => k];
    for (const other of [0, 1]) {
      if (other) { c.s.machine.setReg('other_set', 1n); }
      const p = c.picture();
      const fails = [0, 1].map((flash) => {
        let wrong = 0;
        for (let y = 0; y < 192; y++) {
          const want = Array.from({ length: per }, (_, x) => {
            const at = sets[other](code(y >> 3, x), flash);
            return bitsOf(rom[at * 8 + (y & 7)] ^ 0x7f);
          });
          const got = c.lit(p, y, dense ? 0 : 7);
          if (JSON.stringify(got) !== JSON.stringify(want.flatMap((d) => (dense ? d : wide(d))))) wrong++;
        }
        return wrong;
      });
      c.is(`${other ? 'the other set' : 'the first set'}: lines that differ`, Math.min(...fails), 0);
    }
    return c;
  }]),
  ['high resolution: the dots, half a dot later with bit 7', (make) => {
    const c = shown(make, 'apple2(MONITOR = 1)', [0xc057, 0xc052]);
    for (let y = 0; y < 192; y++) for (let x = 0; x < 40; x++) c.poke(highAt(y, x), known(y * 40 + x));
    const p = c.picture();
    let wrong = 0;
    for (let y = 0; y < 192; y++) {
      // Half dots: a byte with bit 7 = 1 begins one later, and the half dot that this leaves shows what was before it.
      const want: number[] = Array(561).fill(0);
      for (let x = 0; x < 40; x++) {
        const b = known(y * 40 + x);
        const late = b >> 7;
        if (late) want[x * 14] = x === 0 ? 0 : (known(y * 40 + x - 1) >> 6) & 1;
        wide(bitsOf(b)).forEach((d, k) => { if (k + late < 14) want[x * 14 + k + late] = d; });
      }
      if (JSON.stringify(c.lit(p, y)) !== JSON.stringify(want.slice(0, 560))) wrong++;
    }
    c.is('lines that differ', wrong, 0);
    return c;
  }],
  ['double high resolution: the dots of both memories', (make) => {
    const c = shown(make, 'apple2(MONITOR = 1)', [0xc057, 0xc052, 0xc00d, 0xc05e]);
    for (let y = 0; y < 192; y++) for (let x = 0; x < 80; x++) c.poke(highAt(y, x >> 1) + (x & 1 ? 0 : 0x10000), known(y * 80 + x));
    const p = c.picture();
    let wrong = 0;
    for (let y = 0; y < 192; y++) if (JSON.stringify(c.lit(p, y, 0)) !== JSON.stringify(Array.from({ length: 80 }, (_, x) => bitsOf(known(y * 80 + x))).flat())) wrong++;
    c.is('lines that differ', wrong, 0);
    return c;
  }],
  ['the 16 colours of low resolution, and of the doubled ones', (make) => {
    // By their names: black, magenta, dark blue, purple, dark green, grey, blue, light blue, brown, orange, grey, pink, green,
    // yellow, aqua, white. A name says which of red, green and blue is the greatest, and which the least; -1: it does not say, -2: that they are the same.
    const NAMES: [string, number, number][] = [
      ['black', -2, -1], ['magenta', 0, 1], ['dark blue', 2, 1], ['purple', 2, 1], ['dark green', 1, 0], ['grey', -2, -1], ['blue', 2, 0], ['light blue', 2, 1],
      ['brown', -1, 2], ['orange', 0, 2], ['grey', -2, -1], ['pink', 0, 1], ['green', 1, 2], ['yellow', 1, 2], ['aqua', 1, 0], ['white', -2, -1],
    ];
    const judge = (c: Computer, what: string, at: (n: number) => number): number[] => NAMES.map(([name, most, least], n) => {
      const v = at(n);
      const parts = [v >> 16, (v >> 8) & 255, v & 255];
      if (most === -2) c.is(`${what} ${n}, ${name}`, new Set(parts).size, 1);
      else c.is(`${what} ${n}, ${name}`, [most < 0 || parts[most] === Math.max(...parts), parts[least] === Math.min(...parts)], [true, true]);
      return v;
    });
    const c = shown(make, E, [0xc056, 0xc052]);
    for (let row = 0; row < 24; row++) for (let x = 0; x < 40; x++) c.poke(textAt(row, x), row < 16 ? row * 17 : 0xf0);
    const p = c.picture();
    const low = judge(c, 'low resolution', (n) => p(287, n * 8 + 4));
    c.is('each the same over its row', low.map((v, n) => Array.from({ length: 500 }, (_, x) => p(30 + x, n * 8 + (x & 7))).every((w) => w === v)), Array(16).fill(true));
    c.is('bits 0 to 3 above, 4 to 7 below', [p(287, 16 * 8 + 1), p(287, 16 * 8 + 5)], [low[0], low[15]]);
    // Double high resolution: 4 dots a colour, from the left edge, their first the lowest bit after a turn by one.
    const d = shown(make, E, [0xc057, 0xc052, 0xc00d, 0xc05e]);
    for (let y = 0; y < 192; y++) {
      const n = Math.min(15, y >> 3);
      const dots = Array.from({ length: 560 }, (_, k) => (n >> (k & 3)) & 1);
      for (let x = 0; x < 80; x++) d.poke(highAt(y, x >> 1) + (x & 1 ? 0 : 0x10000), dots.slice(x * 7, x * 7 + 7).reduce((b, v, k) => b | (v << k), 0));
    }
    const q = d.picture();
    const doubled = Array.from({ length: 16 }, (_, n) => q(287, n * 8 + 4));
    // The same colours, whose number has its bits turned by one (the manual's Table 2-9).
    c.is('double high resolution', doubled, Array.from({ length: 16 }, (_, n) => low[((n << 1) & 15) | (n >> 3)]));
    return c;
  }],
  ['the colours of high resolution', (make) => {
    const c = shown(make, PLUS, [0xc057, 0xc052]);
    const ROWS: [string, number, number, number][] = [['violet', 0x55, 0x2a, 3], ['green', 0x2a, 0x55, 12], ['blue', 0xd5, 0xaa, 6], ['orange', 0xaa, 0xd5, 9], ['white', 0x7f, 0x7f, 15], ['black', 0x80, 0x80, 0]];
    ROWS.forEach(([, even, odd], r) => { for (let y = 0; y < 8; y++) for (let x = 0; x < 40; x++) c.poke(highAt(r * 8 + y, x), x & 1 ? odd : even); });
    const p = c.picture();
    const lowres = shown(make, PLUS, [0xc056, 0xc052]);
    for (let row = 0; row < 16; row++) for (let x = 0; x < 40; x++) lowres.poke(textAt(row, x), row * 17);
    const q = lowres.picture();
    // They are the low resolution's purple, green, blue and orange.
    ROWS.forEach(([name, , , low], r) => c.is(name, [...new Set(Array.from({ length: 400 }, (_, x) => p(80 + x, r * 8 + 4)))], [q(287, low * 8 + 4)]));
    return c;
  }],
  ['graphics over 4 lines of text, and page 2', (make) => {
    for (const root of [PLUS, E]) {
      const c = shown(make, root, [0xc057, 0xc053, 0xc055]);
      for (let y = 0; y < 192; y++) for (let x = 0; x < 40; x++) c.poke(highAt(y, x, 0x4000), 0x7f);
      for (let row = 0; row < 24; row++) for (let x = 0; x < 40; x++) c.poke(textAt(row, x, 0x800), 0xa0);
      const p = c.picture();
      c.is(`${root}: lines 0, 159, 160 and 191`, [0, 159, 160, 191].map((y) => c.lit(p, y, 100, 300).reduce((a, b) => a + b)), [300, 300, 0, 0]);
      if (c.wrong.length > 0 || root === E) return c;
    }
    throw new Error('no model');
  }],
  ['bytes written to a disk, and read again', (make) => {
    // The program writes 64 bytes, each 32 cycles after the one before, and reads the track until it finds the first three.
    const c = make('apple2(FORMAT = 2)', lines(' LDA $C0E9', ' LDA $C0EA', ' LDX #0', ' LDY #0', 'spin: DEX', ' BNE spin', ' DEY', ' BNE spin',
      ' LDA $C0ED', ' LDA $C0EE', ' BPL may', set(1, 0x1000), 'may: LDX #0', ' LDA #$FF', ' STA $C0EF', ' CMP $C0EC', ' PHA', ' PLA', ' NOP',
      'put: LDA bytes,X', ' STA $C0ED', ' CMP $C0EC', ' PHA', ' PLA', ' NOP', ' NOP', ' NOP', ' INX', ' CPX #64', ' BNE put', // 32 cycles
      ' LDA $C0EE', ' LDA $C0EC', 'find: JSR byte', 'find1: CMP #$D5', ' BNE find', ' JSR byte', ' CMP #$AA', ' BNE find1', ' JSR byte', ' CMP #$96', ' BNE find1', ' LDY #0',
      'more: JSR byte', ' STA $1100,Y', ' INY', ' CPY #40', ' BNE more', ' LDA $C0E8', ' JMP done', 'byte: LDA $C0EC', ' BPL byte', ' RTS',
      `bytes: .byte ${[...Array(12).fill(0xff), 0xd5, 0xaa, 0x96, ...WRITTEN, ...Array(9).fill(0xff)].join(', ')}`), [['disk', woz(2, [{ quarters: [0], bits: Array<number>(50000).fill(1) }])]]);
    c.poke(0x1000, 0);
    c.finish();
    c.is('the disk may be written', c.mem('ram', 0x1000), [0]);
    c.is('the 40 bytes after the three', c.mem('ram', 0x1100, 40), WRITTEN);
    return c;
  }],
  ...([[PLUS, 'II Plus'], [E, 'IIe']] as const).map(([root, name]): [string, (make: Make) => Computer] => [`${name}: UGM's own start-up ROM`, (make) => {
    const c = make(root, null);
    c.s.run(20 * FRAME);
    c.is('its first line without a disk', screenText(c.s)[0], 'UGM: PUT IN A DISK THAT STARTS BY ITSELF');
    // A disk whose first sector clears the screen, writes and shows what is typed, by the routines at the manual's addresses,
    // and shows 0x2B, in which the disk's slot stays through them.
    const disk = new Uint8Array(143360);
    disk.set(image(assemble(lines('.org $0800', '.byte 1', ' LDA $C0E8', ' JSR $FB2F', ' JSR $FE89', ' JSR $FE93', ' JSR $FC58', ' LDA $2B', ' PHA', ' LDA #5', ' JSR $FB5B', ' LDX #0', 'say: LDA words,X', ' BEQ said', ' JSR $FDED', ' INX', ' BNE say',
      'said: LDA #$3C', ' JSR $FDDA', ' PLA', ' JSR $FDDA', ' JSR $FD8E', ' LDA #$AA', ' STA $33', ' JSR $FD6A', ' TXA', ' JSR $FDDA', 'stay: JMP stay',
      `words: .byte ${[...'HELLO '].map((t) => t.charCodeAt(0) | 0x80).join(', ')}, 0`)), 0x800, 0x900, 0));
    const d = make(root, null, [['disk', disk]]);
    d.s.run(140 * FRAME);
    type(d, [[KEY.a], [KEY.y], [KEY.left], [KEY.y], [1], [KEY.return]]);
    d.s.run(10 * FRAME);
    c.is('the lines from the disk\'s program', screenText(d.s).slice(5, 8), ['HELLO 3C60', '*AY1', '03']);
    disk.set([1, 0x4c, 0x00, 0xe0], 0); // JMP $E000
    const b = make(root, null, [['disk', disk]]);
    b.s.run(140 * FRAME);
    c.is('the line for a disk that starts BASIC', screenText(b.s)[0], 'THIS DISK NEEDS THE BASIC OF APPLE\'S ROM');
    return c;
  }]),
];
const WRITTEN = Array.from({ length: 40 }, (_, k) => [0x96, 0xb2, 0xcb, 0xdf, 0xed, 0xf7, 0x9b, 0xa7, 0xbd, 0xfe][(k * 7) % 10]);

export const apple2Wiring: Check = {
  id: 'apple2-wiring',
  machine: 'apple2',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(APPLE2_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const designs = new Map<string, Design>();
    const make: Make = (root, source, media) => {
      if (!designs.has(root)) designs.set(root, elaborate(sources, root));
      return new Computer(designs.get(root)!, root === PLUS, source, media);
    };
    const items = CASES.map(([id, run]): ItemResult => {
      const failures = run(make).wrong;
      return { id, passed: failures.length === 0 ? 1 : 0, total: 1, failures };
    });
    return { check: this.id, unit: 'case', items };
  },
};
