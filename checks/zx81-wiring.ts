// The wiring of the Sinclair ZX81 (machines/zx81, root zx81), and UGM's own ROM for it (checks/zx81-roms.ts), on the WebAssembly tier
// (src/wasm.ts). The corpus is UGM's own, in two parts. The cases of the wiring are Z80 programs in the place of the ROM, assembled by
// checks/z80asm.ts: a program records what it reads in the RAM from $5000 on (IY), and goes to `done` when it has finished; each case
// states what the ULA, the memory map and the ports make of it, as machines/zx81/zx81.ugm states them. The cases of the ROM give it a
// program, and state what "The Complete Timex TS1000 & Sinclair ZX81 ROM Disassembly" says of the routines and the system's variables,
// or what checks/zx81-roms.ts says that the ROM does. An item is one case.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import type { Design } from '../src/ir.ts';
import { wasm } from '../src/wasm.ts';
import { assembleZ80 } from './z80asm.ts';
import { ZX81_FILES, zx81Codes, zx81Rom } from './zx81-roms.ts';

const RECORD = 0x5000;
const DONE = 0x4fff;
const LINE = 207;
const SECOND = 3250000;
const SMALL = 'zx81(MEMORY = 0)';
const SIXTY = 'zx81(HERTZ_60 = 1)';

const START = `
 org 0
 di
 ld sp,0x7F00
 ld iy,${RECORD}
 ld a,0x1E
 ld i,a
 im 1
 jp program
 defs 0x38-$,0
 jp int
 defs 0x66-$,0
 jp nmi
rec: ld (iy+0),a
 inc iy
 ret
done: ld a,0xA5
 ld (${DONE}),a
stop: jr stop
program:
`;

const assemble = (source: string): { memory: Uint8Array; start: number; end: number } => assembleZ80(new Map([['case.asm', source]]), 'case.asm');

class Computer {
  readonly s: Session;
  readonly wrong: string[] = [];
  constructor(design: Design, media: [string, Uint8Array][]) {
    this.s = new Session(design, wasm);
    for (const [name, bytes] of media) this.s.load(name, bytes);
  }
  ram(at: number, count = 1): number[] {
    const slot = this.s.machine.memSlot('ram');
    return Array.from({ length: count }, (_, k) => Number(this.s.machine.memValue(slot, (at + k) & 0x3fff)));
  }
  word(at: number): number {
    const [low, high] = this.ram(at, 2);
    return low | (high << 8);
  }
  reg(name: string): number { return Number(this.s.machine.reg(name)); }
  signal(name: string): number {
    this.s.machine.settle();
    return Number(this.s.machine.signal(name));
  }
  until(value: number, at: number, most = 2 * SECOND): boolean {
    for (let t = 0; t < most; t += 1000) {
      if (this.ram(at)[0] === value) return true;
      this.s.run(1000);
    }
    this.wrong.push(`$${at.toString(16)} did not become ${value}`);
    return false;
  }
  finish(): void { this.until(0xa5, DONE); }
  is(what: string, got: unknown, want: unknown): void {
    if (JSON.stringify(got) !== JSON.stringify(want)) this.wrong.push(`${what}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`.slice(0, 400));
  }
  records(what: string, want: number[]): void { this.is(what, this.ram(RECORD, want.length), want); }
  // The ticks at which a register or signal goes from 0 to 1, of the next `count`.
  rises(read: () => number, count: number): number[] {
    const out: number[] = [];
    for (let t = 0, last = 1; t < count; t++) {
      this.s.run(1);
      const now = read();
      if (now === 1 && last === 0) out.push(t);
      last = now;
    }
    return out;
  }
  // The next whole picture: 1 for each black dot.
  picture(): Uint8Array {
    this.s.run(80000, { untilFrame: true });
    const frame = this.s.run(80000, { untilFrame: true }).frames[0];
    if (!frame) { this.wrong.push('no picture'); return new Uint8Array(76800); }
    return Uint8Array.from({ length: 76800 }, (_, k) => (frame.rgba[k * 4] < 0x80 ? 1 : 0));
  }
  // The lines of the display file, as codes.
  lines(): number[][] {
    const out: number[][] = [];
    let at = this.word(0x400c) + 1;
    for (let k = 0; k < 24; k++) {
      const line: number[] = [];
      for (let c = this.ram(at++)[0]; c !== 0x76 && line.length < 40; c = this.ram(at++)[0]) line.push(c);
      out.push(line);
    }
    return out;
  }
  shows(what: string, row: number, text: string): void {
    const want = zx81Codes(text);
    this.is(what, this.lines()[row].slice(0, want.length), want);
  }
  hold(...keys: number[]): void { this.s.setInput('keys', keys.reduce((k, n) => k | (1n << BigInt(n)), 0n)); }
}

type Make = (root: string, media: [string, Uint8Array][]) => Computer;
// A computer with a program in the place of its ROM.
const wired = (make: Make, root: string, source: string, rom: (memory: Uint8Array) => void = () => {}): Computer => {
  const labels = ['int', 'nmi'].map((l) => (new RegExp(`^${l}:`, 'm').test(source) ? '' : `${l}: ei\n ret\n`)).join('');
  const memory = assemble(`${START}${source}\n jp done\n${labels}`).memory.slice(0, 8192);
  rom(memory);
  return make(root, [['rom', memory]]);
};

const word = (v: number): number[] => [v & 0xff, v >> 8];
// A number as a program's line holds it after its digits.
const float = (n: number): number[] => {
  if (n === 0) return [0x7e, 0, 0, 0, 0, 0];
  const e = Math.floor(Math.log2(n)) + 1;
  const m = n * 2 ** (32 - e);
  return [0x7e, 128 + e, Math.floor(m / 2 ** 24) & 0x7f, Math.floor(m / 65536) & 255, Math.floor(m / 256) & 255, m & 255];
};
const number = (n: number): number[] => [...zx81Codes(String(n)), ...float(n)];
const statement = (n: number, tokens: number[]): number[] => [n >> 8, n & 255, ...word(tokens.length + 1), ...tokens, 0x76];
const USR = 0xd4;
const RAND = 0xf9;
const CODE = 0x4082; // the machine code in the first line, a REM

// A program's file: machine code in line 1, the lines after it, a display file, and the system's variables, started at the line that
// `from` counts (the one after the REM is 0).
function program(source: string, lines: number[][] = [[RAND, USR, ...number(CODE)]], options: { from?: number | null; collapsed?: boolean; slow?: boolean } = {}): Uint8Array {
  const { memory, end } = assemble(` org ${CODE}\n${source}\n nop\n`);
  const list = [statement(1, [0xea, ...memory.slice(CODE, end)]), ...lines.map((l, k) => statement(10 * (k + 1), l))];
  const from = options.from === undefined ? 0 : options.from;
  const starts = list.map((_, k) => 0x407d + list.slice(0, k).flat().length);
  const text = list.flat();
  const dfile = 0x407d + text.length;
  const screen = options.collapsed ? Array(25).fill(0x76) : [0x76, ...Array.from({ length: 24 }, () => [...Array(32).fill(0), 0x76]).flat()];
  const vars = dfile + screen.length;
  const system = new Uint8Array(0x407d - 0x4009);
  const put = (at: number, bytes: number[]): void => system.set(bytes, at - 0x4009);
  put(0x400c, word(dfile));
  put(0x400e, word(dfile + 1));
  put(0x4010, word(vars));
  put(0x4014, word(vars + 1));
  for (const at of [0x4016, 0x401a, 0x401c]) put(at, word(vars + 2));
  put(0x4022, [2]);
  put(0x4028, [55]);
  put(0x4029, word(from === null ? dfile : starts[from + 1]));
  put(0x4034, word(0xffff));
  put(0x4039, [33, 24]);
  put(0x403b, [options.slow === false ? 0 : 0x40]);
  return Uint8Array.from([...system, ...text, ...screen, 0x80, 0x80]);
}
const started = (make: Make, root: string, file: Uint8Array | null): Computer => make(root, [['rom', zx81Rom()], ...(file ? [['program', file] as [string, Uint8Array]] : [])]);
const SAYS = ` ld a,0xA5\n ld (${DONE}),a\n`;
const KEEP = `${SAYS}keep: jr keep\n`;

// The keys by the bits of `keys`: the character alone, and with SHIFT.
const KEY_CHARS = ' ZXCVASDFGQWERT1234509876POIUY\nLKJH .MNB';
const SHIFTED: Record<number, number> = { 1: 0x0e, 2: 0x19, 3: 0x0f, 4: 0x18, 16: 0xda, 19: 0x72, 20: 0x77, 22: 0x73, 23: 0x70, 24: 0x71, 25: 0x0b, 26: 0x11, 27: 0x10, 28: 0x0d, 30: 0x79, 31: 0x14, 32: 0x15, 33: 0x16, 35: 0x0c, 36: 0x1a, 37: 0x12, 38: 0x13, 39: 0x17 };

const CASES: Record<string, (make: Make) => Computer> = {
  'the ROM is at $0000 and again at $2000, the RAM at $4000 and again at $C000, and writes to the ROM do nothing': (make) => {
    const c = wired(make, 'zx81', ' ld a,(0x1FFF)\n call rec\n ld a,(0x3FFF)\n call rec\n ld a,(0x9FFF)\n call rec\n ld a,77\n ld (0x1FFF),a\n ld (0x7ABC),a\n ld a,(0x1FFF)\n call rec\n ld a,(0xFABC)\n call rec\n ld a,78\n ld (0xC123),a\n ld a,(0x4123)\n call rec', (m) => { m[0x1fff] = 0x5c; });
    c.finish();
    c.records('read', [0x5c, 0x5c, 0x5c, 0x5c, 77, 78]);
    return c;
  },
  '1 KiB of RAM is there 16 times': (make) => {
    const c = wired(make, SMALL, ' ld a,99\n ld (0x7F01),a\n ld a,(0x4301)\n call rec\n ld a,(0x4701)\n call rec');
    c.until(99, 0x4001);
    c.is('read', c.ram(0x4000, 2), [99, 99]);
    return c;
  },
  'above $8000 an opcode whose bit 6 is 0 is NOP to the processor, and one whose bit 6 is 1 is itself': (make) => {
    const c = wired(make, 'zx81', ' ld hl,0x4200\n ld (hl),0x3C\n inc hl\n ld (hl),0x04\n inc hl\n ld (hl),0x79\n inc hl\n ld (hl),0xC9\n ld a,10\n ld bc,0x0714\n call 0xC200\n call rec\n ld a,b\n call rec\n ld a,10\n call 0x4200\n ld a,b\n call rec');
    c.finish();
    c.records('A and B', [0x14, 7, 8]);
    return c;
  },
  'the horizontal sync comes every 207 T-states, 16 long, and is the NMI while the generator is on': (make) => {
    const c = wired(make, 'zx81', ' out (0xFE),a\nhere: jr here\nnmi: retn');
    c.s.run(3000);
    const at = c.rises(() => c.signal('hsync'), 5 * LINE);
    c.is('from one to the next', at.slice(1).map((t, k) => t - at[k]), at.slice(1).map(() => LINE));
    let long = 0;
    for (let t = 0; t < LINE; t++) { c.s.run(1); long += c.signal('hsync'); }
    c.is('its length', long, 16);
    const nmis = c.rises(() => (c.reg('cpu.pc') === 0x66 ? 1 : 0), 10 * LINE);
    c.is('the NMIs in 10 lines', nmis.length, 10);
    return c;
  },
  'an output with A1 = 0 turns the NMI off': (make) => {
    const c = wired(make, 'zx81', ` ld b,0
 out (0xFE),a
w1: djnz w1
 out (0xFD),a
 ld a,(0x4F00)
 call rec
w2: djnz w2
 ld a,(0x4F00)
 call rec
 jp done
nmi: push af
 ld a,(0x4F00)
 inc a
 ld (0x4F00),a
 pop af
 retn`);
    c.finish();
    const [before, after] = c.ram(RECORD, 2);
    c.is('some before', before > 10, true);
    c.is('none after', after, before);
    return c;
  },
  'after HALT the processor goes on at the same T-state of each line, whatever it did before': (make) => {
    const c = wired(make, 'zx81', ' ld hl,0x5100\n out (0xFE),a\nagain: ld b,(hl)\n inc l\nw: djnz w\n halt\nmark: out (0xFF),a\n jr again\nnmi: retn');
    const slot = c.s.machine.memSlot('ram');
    for (let k = 0; k < 256; k++) c.s.machine.setMemValue(slot, 0x1100 + k, BigInt(1 + ((k * 7) % 13)));
    const at = new Set<number>();
    for (let t = 0, last = 0; t < 40 * LINE; t++) {
      c.s.run(1);
      const out = c.signal('cpu.iorq') & c.signal('cpu.wr');
      if (out === 1 && last === 0 && t > 3 * LINE) at.add(c.reg('count'));
      last = out;
    }
    c.is('different T-states', at.size, 1);
    return c;
  },
  'the refresh address asks for an interrupt while its bit 6 is 0': (make) => {
    const c = wired(make, 'zx81', ' ld a,0xE0\n ld r,a\n ei\n ld b,0\nw: inc b\n nop\n jr w\nint: ld a,b\n call rec\n jp done');
    c.finish();
    // LD R,A gives $E0; the refresh addresses from EI's on count up, and go from $FF to $80 at the 33rd opcode: the 11th INC B.
    c.records('turns', [11]);
    return c;
  },
  'the interrupt acknowledge starts the line': (make) => {
    const c = wired(make, 'zx81', ' ei\nw: nop\n jr w\nint: ei\n ret');
    c.s.run(200);
    for (let t = 0; t < 2000; t++) {
      c.s.run(1);
      if (c.signal('cpu.iorq') === 1 && c.signal('cpu.m1') === 1) {
        c.s.run(20);
        c.is('T-states of the line 20 after it', c.reg('count') <= 20 && c.reg('count') >= 18, true);
        return c;
      }
    }
    c.wrong.push('no interrupt');
    return c;
  },
  'an input with A0 = 0 starts the vertical sync while the NMI is off, any output ends it, and it holds the count of lines at 0': (make) => {
    const c = wired(make, 'zx81', ' ld b,200\nw0: djnz w0\n in a,(0xFE)\n ld a,1\n call rec\n ld b,200\nw1: djnz w1\n out (0xFF),a\n ld a,2\n call rec\n ld b,200\nw2: djnz w2\n out (0xFE),a\n in a,(0xFE)\n ld a,3\n call rec\nw3: jr w3\nnmi: retn');
    c.until(1, RECORD);
    c.s.run(1200);
    c.is('during', [c.reg('vsync'), c.reg('row')], [1, 0]);
    c.until(2, RECORD + 1);
    c.s.run(900);
    c.is('after', [c.reg('vsync'), c.reg('row') > 0], [0, true]);
    c.until(3, RECORD + 2);
    c.is('with the NMI on', c.reg('vsync'), 0);
    return c;
  },
  'each half-row of keys answers its address line, the joystick as the keys 5 to 8 and 0, and 1 in bit 6 says 50 Hz': (make) => {
    const source = ' ld bc,0xFEFE\n ld d,8\nlp: in a,(c)\n call rec\n rlc b\n dec d\n jr nz,lp\n ld b,0\n in a,(c)\n call rec';
    const c = wired(make, 'zx81', source);
    c.hold(0, 6, 12, 18, 24, 25, 31, 37);
    c.finish();
    const rows = [1, 2, 4, 8, 16, 1, 2, 4].map((k) => 0x7f & ~k);
    c.records('rows', [...rows, 0x60]);
    const j = wired(make, SIXTY, source);
    j.s.setInput('joystick', 0b11111n);
    j.finish();
    j.records('the joystick, at 60 Hz', [0x3f, 0x3f, 0x3f, 0x2f, 0x22, 0x3f, 0x3f, 0x3f, 0x22]);
    c.wrong.push(...j.wrong);
    return c;
  },
  'the ports of the ZON X-81 select, write and read the sound generator\'s registers': (make) => {
    const c = wired(make, 'zx81', ' ld a,2\n out (0xDF),a\n ld a,0x5A\n out (0x0F),a\n ld a,3\n out (0xCF),a\n ld a,0x0C\n out (0x0F),a\n in a,(0xCF)\n call rec\n ld a,2\n out (0xCF),a\n in a,(0xCF)\n call rec');
    c.finish();
    c.records('read', [0x0c, 0x5a]);
    return c;
  },
  'a line of the display is drawn from the shapes at I, with bit 7 of a character inverting it': (make) => {
    // One line of 4 characters over and over, each time from the same T-state after HALT.
    const c = wired(make, 'zx81', ` ld hl,0x4300
 ld (hl),0x01
 inc hl
 ld (hl),0x3F
 inc hl
 ld (hl),0x81
 inc hl
 ld (hl),0x00
 inc hl
 ld (hl),0xC9
 in a,(0xFE)
 ld b,120
v: djnz v
 out (0xFE),a
 ld b,60
lp: halt
 djnz lp
again: halt
 call 0xC300
 jr again
nmi: retn`, (m) => { for (let k = 0; k < 8; k++) { m[0x1e08 + k] = 0x80 | k; m[0x1ff8 + k] = 0x0f << (k >> 1); m[0x1e00 + k] = 0; } });
    c.s.run(3 * SECOND / 50);
    const slot = c.s.machine.memSlot('screen');
    const dot = (x: number, y: number): number => (Number(c.s.machine.memValue(slot, y * 320 + x)) & 0xff) < 0x80 ? 1 : 0;
    const row = (y: number): string => Array.from({ length: 320 }, (_, x) => dot(x, y)).join('');
    const bits = (v: number): string => (v & 255).toString(2).padStart(8, '0');
    const want = Array.from({ length: 8 }, (_, k) => bits(0x80 | k) + bits(0x0f << (k >> 1)) + bits(~(0x80 | k)));
    const seen = Array.from({ length: 16 }, (_, k) => row(100 + k));
    const left = seen[0].indexOf('1');
    const shapes = seen.map((r) => r.slice(left, left + 24));
    const first = shapes.indexOf(want[0]);
    c.is('eight lines', shapes.slice(first, first + 8), want);
    c.is('white beside it', seen.every((r) => !r.slice(0, left).includes('1') && !r.slice(left + 24).includes('1')), true);
    return c;
  },
  'with I in the RAM, a line is drawn from the bytes at the refresh address': (make) => {
    const c = wired(make, 'zx81', ` ld a,0x60
 ld i,a
 ld hl,0x6000
 ld de,0x4300
f: ld (hl),l
 xor a
 ld (de),a
 inc e
 inc l
 jr nz,f
 ld a,0xC9
 ld (0x4304),a
 out (0xFE),a
again: halt
 ld a,0x10
 ld r,a
 call 0xC300
 jr again
nmi: retn`);
    c.s.run(3 * SECOND / 50);
    const slot = c.s.machine.memSlot('screen');
    const row = Array.from({ length: 320 }, (_, x) => ((Number(c.s.machine.memValue(slot, 100 * 320 + x)) & 0xff) < 0x80 ? 1 : 0)).join('');
    // CALL's opcode is refreshed from $6010, and the 4 characters from $6011 on.
    const want = [0x11, 0x12, 0x13, 0x14].map((v) => v.toString(2).padStart(8, '0')).join('');
    c.is('the bytes', row.includes(want), true);
    return c;
  },
  'the program port gives its file byte by byte, and starts again': (make) => {
    const source = ' in a,(0x5F)\n call rec\n in a,(0x57)\n call rec\n in a,(0x57)\n call rec\n in a,(0x5F)\n call rec\n out (0x57),a\n in a,(0x57)\n call rec';
    const c = wired(make, 'zx81', source);
    c.finish();
    c.records('with no file', [255, 255, 255, 255, 255]);
    const memory = assemble(`${START}${source}\n jp done\nint: ret\nnmi: retn`).memory.slice(0, 8192);
    const d = make('zx81', [['rom', memory], ['program', Uint8Array.of(9, 8)]]);
    d.finish();
    d.records('with one', [1, 9, 8, 0, 9]);
    c.wrong.push(...d.wrong);
    return c;
  },

  'ROM: the picture has 24 lines of 8 rows, 310 lines of 207 T-states at 50 Hz, and 262 at 60 Hz': (make) => {
    const lines = Array.from({ length: 24 }, (_, k) => k);
    const source = ` ld hl,(0x400C)\n inc hl\n ld a,0x3F\n ld b,24\nlp: ld (hl),3\n ld de,31\n add hl,de\n ld (hl),0x83\n inc hl\n inc hl\n djnz lp\n${KEEP}`;
    let c: Computer | null = null;
    for (const [root, tall] of [['zx81', 310], [SIXTY, 262]] as const) {
      const d = started(make, root, program(source));
      d.finish();
      const p = d.picture();
      d.is('the left column', lines.map((k) => Array.from({ length: 8 }, (_, r) => p[(24 + k * 8 + r) * 320 + 32]).join('')), lines.map(() => '11110000'));
      d.is('the right column', lines.map((k) => Array.from({ length: 8 }, (_, r) => p[(24 + k * 8 + r) * 320 + 287]).join('')), lines.map(() => '00001111'));
      d.is('around it', [p[23 * 320 + 32], p[216 * 320 + 287], p[24 * 320 + 31], p[28 * 320 + 288]], [0, 0, 0, 0]);
      const at = d.rises(() => d.reg('vsync'), 3 * LINE * tall + 1000);
      d.is(`T-states of a picture at ${root}`, at[1] - at[0], tall * LINE + (at[1] - at[0]) % LINE);
      d.is('every picture as long', at[2] - at[1], at[1] - at[0]);
      if (c) c.wrong.push(...d.wrong); else c = d;
    }
    return c!;
  },
  'ROM: a program\'s line starts its machine code with the address in BC, I = $1E and IY = $4000': (make) => {
    const c = started(make, 'zx81', program(` ld (${RECORD}),bc\n ld (${RECORD + 2}),iy\n ld a,i\n ld (${RECORD + 4}),a\n${SAYS} ret`));
    c.finish();
    c.records('the registers', [...word(CODE), 0, 0x40, 0x1e]);
    c.s.run(SECOND / 10);
    c.is('the last line', c.lines()[23].slice(0, 21), zx81Codes('THE PROGRAM HAS ENDED').map((v) => v | 0x80));
    return c;
  },
  'ROM: numbers in digits, in five bytes and in VAL, LET and PRINT with USR, GOTO, and the first line when none is named': (make) => {
    const count = ` ld hl,${RECORD}\n inc (hl)\n`;
    const lines = [
      [0xf1, 0x26, 0x14, USR, ...number(CODE)],                     // LET A=USR 16514
      [0xf5, USR, 0xc5, 0x0b, ...zx81Codes(String(CODE)), 0x0b],    // PRINT USR VAL "16514"
      [0xea, USR],                                                  // REM
      [0xec, ...number(60)],                                        // GOTO 60
      [RAND, USR, ...number(CODE)],
      [RAND, USR, 0x1c, ...float(CODE)],                            // RAND USR 0, whose five bytes say 16514
      [0xe3],                                                       // STOP
      [RAND, USR, ...number(CODE)],
    ];
    const c = started(make, 'zx81', program(`${count} ret`, lines));
    c.s.run(SECOND / 5);
    c.records('calls', [3]);
    const d = started(make, 'zx81', program(`${count} ret`, lines, { from: null }));
    d.s.run(SECOND / 5);
    d.records('calls from the first line', [3]);
    c.wrong.push(...d.wrong);
    return c;
  },
  'ROM: a program in BASIC, a program that calls BASIC\'s routines, one too long, and none are told so': (make) => {
    const say = (root: string, file: Uint8Array | null, lines: string[]): Computer => {
      const c = started(make, root, file);
      c.s.run(SECOND / 2);
      lines.forEach((l, k) => c.shows(l, 10 + k, l));
      return c;
    };
    const needs = ['THIS PROGRAM NEEDS', 'THE ROM OF SINCLAIR'];
    const c = say('zx81', program(' ret', [[0xeb, 0x26, 0x14, ...number(1), 0xdf, ...number(9)]]), needs);
    for (const d of [
      say('zx81', program(' call 0x19A4\n ret'), needs),
      say(SMALL, program(' defs 1200,0'), ['THIS PROGRAM IS TOO LARGE FOR', 'THE MEMORY']),
      say('zx81', null, ['GIVE A PROGRAM TO START: A .P FILE'.slice(0, 32)]),
    ]) c.wrong.push(...d.wrong);
    return c;
  },
  'ROM: PRINT, PRINT AT, the lines\' ends, SCROLL and CLS': (make) => {
    const c = started(make, 'zx81', program(` ld bc,0x0203
 call 0x08F5
 ld a,0x26
 rst 0x10
 ld a,0x27
 rst 0x10
 ld a,0x76
 rst 0x10
 ld a,0x28
 rst 0x10
 ld bc,0x051F
 call 0x08F5
 ld a,0x29
 rst 0x10
 ld a,0x2A
 rst 0x10
 ld bc,0x1700
 call 0x08F5
 ld de,text
 ld bc,3
 call 0x0B6B
 ld a,(0x4039)
 ld (${RECORD}),a
 ld a,(0x403A)
 ld (${RECORD + 1}),a
 ld a,1
 ld (${DONE}),a
w: ld a,(${DONE})
 dec a
 jr z,w
 call 0x0C0E
 ld a,0x3F
 rst 0x10
 ld a,1
 ld (${DONE}),a
w2: ld a,(${DONE})
 dec a
 jr z,w2
 call 0x0A2A
 ld a,0x3E
 rst 0x10
${KEEP}text: defb 0x30,0x31,0x32`));
    const slot = c.s.machine.memSlot('ram');
    c.until(1, DONE);
    c.shows('line 2', 2, '   AB ');
    c.shows('line 3', 3, 'C ');
    c.is('line 5', c.lines()[5][31], 0x29);
    c.shows('line 6', 6, 'E ');
    c.shows('line 23', 23, 'KLM ');
    c.records('S_POSN', [33 - 3, 24 - 23]);
    c.s.machine.setMemValue(slot, DONE & 0x3fff, 3n);
    c.until(1, DONE);
    c.shows('line 1 after SCROLL', 1, '   AB ');
    c.is('line 22 after SCROLL', c.lines()[22].slice(0, 4), zx81Codes('ZLM '));
    c.is('line 23 after SCROLL', c.lines()[23], Array(32).fill(0));
    c.s.machine.setMemValue(slot, DONE & 0x3fff, 3n);
    c.finish();
    c.is('after CLS', c.lines().flat().filter((v) => v !== 0), [0x3e]);
    c.shows('line 0 after CLS', 0, 'Y ');
    return c;
  },
  'ROM: with 16 KiB, CLS lays a collapsed display file out, and $0A52 collapses it; what follows moves with its addresses': (make) => {
    const c = started(make, 'zx81', program(` ld hl,(0x4010)
 ld (hl),0x5B
 call 0x0A2A
 ld a,1
 ld (${DONE}),a
w: ld a,(${DONE})
 dec a
 jr z,w
 ld hl,(0x400C)
 inc hl
 ld b,24
 call 0x0A52
${KEEP}`, undefined, { collapsed: true }));
    c.until(1, DONE);
    const at = (): number[] => [0x4010, 0x4014, 0x401c].map((a) => c.word(a) - c.word(0x400c));
    c.is('laid out', [at(), c.lines().map((l) => l.length), c.ram(c.word(0x4010))], [[793, 794, 795], Array(24).fill(32), [0x5b]]);
    c.s.machine.setMemValue(c.s.machine.memSlot('ram'), DONE & 0x3fff, 3n);
    c.finish();
    c.is('collapsed', [at(), c.lines().map((l) => l.length), c.ram(c.word(0x4010))], [[25, 26, 27], Array(24).fill(0), [0x5b]]);
    return c;
  },
  'ROM: every key gives LAST_K, and $02BB and $07BD its character, also with SHIFT; two keys give none': (make) => {
    const c = started(make, 'zx81', program(`lp: call 0x02BB
 ld b,h
 ld c,l
 ld a,l
 inc a
 ld a,0
 jr z,n
 call 0x07BD
 ld a,1
 jr nc,n
 ld a,(hl)
n: ld (${RECORD}),a
 jr lp`));
    c.s.run(SECOND / 5);
    const read = (...keys: number[]): number => { c.hold(...keys); c.s.run(150000); return c.ram(RECORD)[0]; };
    c.is('none', [read(), c.word(0x4025)], [0, 0xffff]);
    for (let k = 1; k < 40; k++) {
      c.is(`key ${k}`, read(k), zx81Codes(KEY_CHARS[k])[0]);
      const row = Math.floor(k / 5);
      c.is(`LAST_K of key ${k}`, c.word(0x4025), ((0xff & ~(2 << (k % 5))) << 8) | (0xff & ~(1 << row)));
      if (SHIFTED[k] !== undefined) c.is(`key ${k} with SHIFT`, read(0, k), SHIFTED[k]);
    }
    c.is('two keys', read(6, 12), 1);
    c.is('SHIFT alone', [read(0), c.word(0x4025)], [0, 0xfeff]);
    return c;
  },
  'ROM: FAST stops the pictures, and gives the program more than three times the turns; SLOW starts them again': (make) => {
    const c = started(make, 'zx81', program(` call 0x0F23
 ld a,1
 ld (${DONE}),a
 ld hl,0
a1: inc hl
 ld (${RECORD}),hl
 ld a,(${DONE})
 dec a
 jr z,a1
 call 0x0F2B
 ld a,1
 ld (${DONE}),a
 ld hl,0
a2: inc hl
 ld (${RECORD}),hl
 ld a,(${DONE})
 dec a
 jr a2`));
    c.until(1, DONE);
    c.is('syncs in FAST', c.rises(() => c.reg('vsync'), SECOND / 10).length, 0);
    const turns = (): number => { const from = c.word(RECORD); c.s.run(SECOND / 5); return c.word(RECORD) - from; };
    const fast = turns();
    c.s.machine.setMemValue(c.s.machine.memSlot('ram'), DONE & 0x3fff, 3n);
    c.until(1, DONE);
    c.is('syncs in SLOW', c.rises(() => c.reg('vsync'), SECOND / 10).length, 5);
    c.is('more turns in FAST', fast > 3 * turns(), true);
    return c;
  },
  'ROM: FRAMES counts the pictures down, PAUSE waits for some of them or a key, and $0F46 tells whether SPACE is held': (make) => {
    const c = started(make, 'zx81', program(` ld bc,25
 call 0x0F35
 ld a,1
 ld (${DONE}),a
 ld bc,20000
 call 0x0F35
 ld a,2
 ld (${DONE}),a
lp: call 0x0F46
 ld a,0
 rla
 ld (${RECORD}),a
 jr lp`));
    let pictures = 0;
    while (c.ram(DONE)[0] !== 1 && pictures < 60) { c.s.run(80000, { untilFrame: true }); pictures++; }
    c.is('25 pictures', pictures >= 25 && pictures <= 29, true);
    c.s.run(SECOND);
    c.is('still waiting', c.ram(DONE), [1]);
    c.hold(6);
    c.until(2, DONE, SECOND / 10);
    const from = c.word(0x4034);
    for (let k = 0; k < 10; k++) c.s.run(80000, { untilFrame: true });
    c.is('FRAMES', from - c.word(0x4034), 10);
    c.is('no SPACE', c.ram(RECORD), [1]);
    c.hold(35);
    c.s.run(150000);
    c.is('SPACE', c.ram(RECORD), [0]);
    return c;
  },
  'ROM: a program with a picture routine of its own, reached by IX and ended by $0292, $0220 and $02A4, is shown': (make) => {
    // Lines of their own: 24 characters' lines as the ROM's, but only 10 of them, then the rest of the frame.
    const c = started(make, 'zx81', program(` ld hl,(0x400C)
 inc hl
 ld (hl),0x80
 ld ix,mine
${KEEP}mine: ld a,r
 ld bc,0x0B01
 ld a,0xF5
 call 0x02B5
 ld ix,rest
 ld a,-111
 ex af,af'
 out (0xFE),a
 jp 0x02A4
rest: call 0x0292
 call 0x0220
 ld ix,mine
 jp 0x02A4`));
    c.finish();
    c.s.run(SECOND / 5);
    const at = c.rises(() => c.reg('vsync'), 4 * 310 * LINE);
    c.is('lines of a picture', Math.floor((at[1] - at[0]) / LINE), 310);
    const p = c.picture();
    c.is('the first character', Array.from({ length: 10 }, (_, r) => p[(23 + r) * 320 + 34]).join(''), '0111111110');
    return c;
  },
};

export const zx81Wiring: Check = {
  id: 'zx81-wiring',
  machine: 'zx81',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = await Promise.all(ZX81_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const designs = new Map<string, Design>();
    const make: Make = (root, media) => {
      let design = designs.get(root);
      if (!design) designs.set(root, (design = elaborate(files, root)));
      return new Computer(design, media);
    };
    const items = Object.entries(CASES).map(([id, run]): ItemResult => {
      const failures = run(make).wrong;
      return { id, passed: failures.length === 0 ? 1 : 0, total: 1, failures };
    });
    return { check: 'zx81-wiring', unit: 'case', items };
  },
};
