// The wiring of the Acorn Electron (machines/electron, root electron), and UGM's own ROM for it (checks/electron-roms.ts), on the
// WebAssembly tier (src/wasm.ts). The corpus is UGM's own, in two parts. The cases of the wiring are 6502 programs in the place of the
// operating system's ROM, assembled by test/asm6502.ts: a program records what it reads in the RAM from $2000 on (`rec`), and goes to
// `done` when it has finished; each case states what the ULA, the memory map and the ports make of it, as machines/electron/electron.ugm
// states them after its sources. The cases of the ROM give it a cassette or a cartridge made here, and state what "The Advanced User
// Guide for the Acorn Electron" says of the operating system's calls, or what checks/electron-roms.ts says that the ROM does. An item is
// one case.

import { assemble, image } from '../test/asm6502.ts';
import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import type { Design } from '../src/ir.ts';
import { wasm } from '../src/wasm.ts';
import { glyph } from './apple2-roms.ts';
import { ELECTRON_FILES, electronRom } from './electron-roms.ts';

const RECORD = 0x2000;
const DONE = 0x1fff;
const LINE = 128;
const FIELDS = 625 * LINE; // two of them
const SECOND = 2000000;

const START = `
pointer = $00
.org $C000
start:  SEI
        CLD
        LDX #$FF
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
  constructor(design: Design, media: [string, Uint8Array][]) {
    this.s = new Session(design, wasm);
    for (const [name, bytes] of media) this.s.load(name, bytes);
  }
  ram(at: number, count = 1): number[] {
    const slot = this.s.machine.memSlot('ram');
    return Array.from({ length: count }, (_, k) => Number(this.s.machine.memValue(slot, (at + k) & 0x7fff)));
  }
  poke(at: number, bytes: ArrayLike<number>): void {
    const slot = this.s.machine.memSlot('ram');
    for (let k = 0; k < bytes.length; k++) this.s.machine.setMemValue(slot, at + k, BigInt(bytes[k]));
  }
  reg(name: string): number { return Number(this.s.machine.reg(name)); }
  signal(name: string): number {
    this.s.machine.settle();
    return Number(this.s.machine.signal(name));
  }
  // Runs until the byte of the RAM at `at` is `value`, looked at every `step` ticks.
  until(value: number, at: number, most = 3 * SECOND, step = 1000): boolean {
    for (let t = 0; t < most; t += step) {
      if (this.ram(at)[0] === value) return true;
      this.s.run(step);
    }
    this.wrong.push(`$${at.toString(16)} did not become ${value}`);
    return false;
  }
  finish(): void { this.until(0xa5, DONE); }
  // The ticks, of the next `count`, at which `read` becomes 1.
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
  is(what: string, got: unknown, want: unknown): void {
    if (JSON.stringify(got) !== JSON.stringify(want)) this.wrong.push(`${what}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`.slice(0, 400));
  }
  records(what: string, want: number[], at = 0): void { this.is(what, this.ram(RECORD + at, want.length), want); }
  hold(...keys: number[]): void { this.s.setInput('keys', keys.reduce((k, n) => k | (1n << BigInt(n)), 0n)); }
  // Holds keys for 5 pictures, and none for 5.
  press(...keys: number[]): void {
    this.hold(...keys);
    this.s.run(5 * 40000);
    this.hold();
    this.s.run(5 * 40000);
  }
  // The colours, 0 to 7 (bit 0 red, 1 green, 2 blue), of the 640 x 256 dots within the border of the next whole picture. The border is
  // black.
  picture(): Uint8Array {
    this.s.run(90000, { untilFrame: true });
    const f = this.s.run(90000, { untilFrame: true }).frames[0];
    const out = new Uint8Array(640 * 256);
    let border = 0;
    for (let y = 0; y < f.height; y++) for (let x = 0; x < f.width; x++) {
      const at = (y * f.width + x) * 4;
      const c = (f.rgba[at] >> 7) | ((f.rgba[at + 1] >> 7) << 1) | ((f.rgba[at + 2] >> 7) << 2);
      if (x >= 32 && x < 672 && y >= 16 && y < 272) out[(y - 16) * 640 + x - 32] = c;
      else border |= c;
    }
    this.is('the border', border, 0);
    return out;
  }
  // The text in a row of a mode of 40 letters with one bit for each dot, from the letters' shapes.
  row(y: number, count = 40, base = 0x6000): string {
    const from = (this.reg('start') << 6) + y * 8 * count;
    return Array.from({ length: count }, (_, x) => {
      const at = from + x * 8;
      const cell = this.ram(at < 0x8000 ? at : at - 0x8000 + base, 8);
      for (let c = 32; c < 127; c++) if (cell.every((b, k) => b === ((glyph(c, k) << 1) & 255))) return String.fromCharCode(c);
      return '#';
    }).join('').trimEnd();
  }
}

type Make = (root: string, media: [string, Uint8Array][]) => Computer;
const lines = (...text: string[]): string => text.join('\n');
const set = (value: number, at: string): string => ` LDA #${value}\n STA ${at}`;
const get = (at: string): string => ` LDA ${at}\n JSR rec`;
// A computer with a program in the place of the operating system.
const wired = (make: Make, source: string, media: [string, Uint8Array][] = [], root = 'electron'): Computer => {
  const text = `${START}${source}\n${/^irq:/m.test(source) ? '' : 'irq: RTI\n'}.org $FFFA\n.word irq, start, irq`;
  return make(root, [['os', image(assemble(text), 0xc000, 0x10000, 0xff)], ...media]);
};
const rom = (size: number, seed: number): Uint8Array => Uint8Array.from({ length: size }, (_, k) => (k * 3 + (k >> 8) * 7 + seed) & 0xff);

// Where each colour of a dot has its bits in the palette's registers 8 to 15, which are 0 where the colour has them: for the numbers 0,
// 2, 8 and 10 of a dot the bits of blue, green and red in the registers 8 and 9 (as register * 8 + bit), and the same for the other
// numbers in the pair of registers that the number's bits 2 and 0 choose.
const GUNS: Record<number, [number, number, number]> = { 0: [4, 8 + 4, 8 + 0], 2: [5, 8 + 5, 8 + 1], 8: [6, 2, 8 + 2], 10: [7, 3, 8 + 3] };
const PAIR = [0, 6, 2, 4];
function palette(colours: number[]): string {
  const r = new Uint8Array(8).fill(0xff);
  colours.forEach((colour, n) => {
    GUNS[n & 10].forEach((place, k) => {
      if (colour & (4 >> k)) r[PAIR[((n >> 1) & 2) | (n & 1)] + (place >> 3)] &= ~(1 << (place & 7));
    });
  });
  return lines(...Array.from(r, (v, k) => set(v, `$FE0${(8 + k).toString(16)}`)));
}
const COLOURS = [3, 6, 1, 4, 7, 2, 5, 0, 5, 1, 6, 2, 0, 4, 7, 3];
const BASES = [0x3000, 0x3000, 0x3000, 0x4000, 0x5800, 0x5800, 0x6000, 0x5800];
const screen = (mode: number, start: number): string => lines(set(mode << 3, '$FE07'), set((start >> 1) & 0xe0, '$FE02'), set(start >> 9, '$FE03'));
// The 640 x 256 colours that a mode makes of the RAM.
function drawn(ram: number[], mode: number, start: number, colours: number[]): Uint8Array {
  const out = new Uint8Array(640 * 256);
  const wide = [1, 2, 4, 1, 2, 4, 2, 2][mode];       // dots of 640
  const bits = [1, 2, 4, 1, 1, 2, 1, 1][mode];       // of a dot's number
  const columns = mode < 4 ? 80 : 40;
  const height = mode === 3 || mode === 6 ? 10 : 8;
  for (let y = 0; y < (height === 10 ? 250 : 256); y++) {
    if (y % height >= 8) continue;
    for (let x = 0; x < 640; x++) {
      const dot = Math.floor(x / wide);
      const in_byte = 8 / bits;
      let at = start + (Math.floor(y / height) * columns + Math.floor(dot / in_byte)) * 8 + (y % height);
      if (at >= 0x8000) at += BASES[mode] - 0x8000;
      let number = 0;
      for (let k = 0; k < bits; k++) number |= ((ram[at] >> (7 - (dot % in_byte) - k * in_byte)) & 1) << (3 - k * (bits === 2 ? 2 : 1));
      out[y * 640 + x] = colours[number];
    }
  }
  return out;
}
const same = (c: Computer, what: string, got: Uint8Array, want: Uint8Array): void => {
  const n = want.findIndex((v, k) => v !== got[k]);
  if (n >= 0) c.wrong.push(`${what}: the dot ${n % 640}, ${Math.floor(n / 640)} is ${got[n]}, not ${want[n]}`);
};

// ---- Cassettes: chunks of a UEF image, and the blocks of a file.
const word = (v: number): number[] => [v & 0xff, (v >> 8) & 0xff];
const long = (v: number): number[] => [...word(v), ...word(v >>> 16)];
const letters = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));
const chunk = (kind: number, data: number[]): number[] => [...word(kind), ...long(data.length), ...data];
const tone = (waves = 200): number[] => chunk(0x0110, word(waves));
const uef = (...chunks: number[][]): Uint8Array => Uint8Array.from([...letters('UEF File!'), 0, 10, 0, ...chunks.flat()]);
const crc = (data: number[]): number[] => {
  let c = 0;
  for (const b of data) {
    c ^= b << 8;
    for (let k = 0; k < 8; k++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : c << 1;
  }
  return [c >> 8, c & 255];
};
const block = (name: string, load: number, exec: number, number: number, data: number[], last: boolean): number[] => {
  const head = [...letters(name), 0, ...long(load), ...long(exec), ...word(number), ...word(data.length), last ? 0x80 : 0, 0, 0, 0, 0];
  return [0x2a, ...head, ...crc(head), ...(data.length ? [...data, ...crc(data)] : [])];
};
const blocks = (name: string, load: number, exec: number, data: number[]): number[][] => {
  const count = Math.max(1, Math.ceil(data.length / 256));
  return Array.from({ length: count }, (_, k) => block(name, load, exec, k, data.slice(k * 256, k * 256 + 256), k === count - 1));
};
const file = (name: string, load: number, exec: number, data: number[]): number[] => blocks(name, load, exec, data).flatMap((b) => [...tone(), ...chunk(0x0100, b)]);

const CALLS = `oswrch = $FFEE
osnewl = $FFE7
osrdch = $FFE0
osbyte = $FFF4
osword = $FFF1
oscli = $FFF7
osfile = $FFDD
osfind = $FFCE
osbget = $FFD7
.org $1200
        LDA #<${RECORD}
        STA $70
        LDA #>${RECORD}
        STA $71
        JMP program
rec:    PHA
        STY $72
        LDY #0
        STA ($70),Y
        INC $70
        LDY $72
        PLA
        RTS
say:    STX $74
        STY $75
        LDY #0
say1:   LDA ($74),Y
        INY
        CMP #$FF
        BEQ said
        JSR oswrch
        JMP say1
said:   RTS
done:   LDA #$A5
        STA ${DONE}
stop:   JMP stop
program:
`;
const PROGRAM = 0x1200;
const machineCode = (source: string): number[] => {
  const a = assemble(`${CALLS}${source}\n JMP done\nthe_end:`);
  return [...image(a, PROGRAM, a.labels.get('the_end') as number, 0)];
};
// UGM's ROM with a cassette whose first file is the program, and others after it.
const run = (make: Make, source: string, ...others: number[][]): Computer =>
  make('electron', [['os', electronRom()], ['tape', uef(...[file('PROG', PROGRAM, PROGRAM, machineCode(source)), ...others])]]);
const say = (...codes: (number | string)[]): string => {
  const label = `t${Math.abs(crc(codes.flatMap((c) => (typeof c === 'string' ? letters(c) : [c])))[0] * 256 + crc(codes.flatMap((c) => (typeof c === 'string' ? letters(c) : [c])))[1])}_${codes.length}`;
  return ` LDX #<${label}\n LDY #>${label}\n JSR say\n JMP ${label}_on\n${label}: .byte ${[...codes.flatMap((c) => (typeof c === 'string' ? letters(c) : [c])), 0xff].join(',')}\n${label}_on:`;
};
const call = (a: number, x: number | string = 0, y: number | string = 0): string => ` LDA #${a}\n LDX #${x}\n LDY #${y}\n JSR osbyte`;
const at = (a: number, label: string, entry = 'osword'): string => ` LDA #${a}\n LDX #<${label}\n LDY #>${label}\n JSR ${entry}`;
// The tone of the next second, in Hz.
const pitch = (c: Computer, ticks = SECOND / 5): number => {
  const sound = c.s.run(ticks).audio.find((a) => a.name === 'sound')?.channels[0] ?? [];
  let rises = 0;
  for (let k = 1; k < sound.length; k++) if (sound[k] !== 0 && sound[k - 1] === 0) rises++;
  return rises * (SECOND / ticks);
};
const near = (c: Computer, what: string, got: number, want: number, within: number): void => {
  if (Math.abs(got - want) > within) c.wrong.push(`${what}: ${got}, not ${want}`);
};

const CASES: Record<string, (make: Make) => Computer> = {
  'the memory map: the RAM, the cartridge in slots 2 and 3, sideways RAM in 4, BASIC in 10 and 11, nothing in the others': (make) => {
    const basic = rom(16384, 1);
    const cartridge = rom(32768, 2);
    const slots = [10, 11, 0, 1, 2, 3, 4, 5, 6, 7, 12, 13, 14, 15];
    const source = lines(
      set(0x11, '$0300'), set(0x22, '$7FFE'), get('$0300'), get('$7FFE'), set(12, '$FE05'), set(4, '$FE05'), set(0x55, '$8000'), set(0x66, '$BFFF'),
      ...slots.flatMap((n) => [set(12, '$FE05'), set(n, '$FE05'), ...(n === 4 ? [] : [set(0x99, '$9234')]), get('$8000'), get('$BFFF')]),
      set(0x99, '$C000'), get('$C000'), get('$FC00'), get('$FD80'), ' JMP done');
    const c = wired(make, source, [['basic', basic], ['cartridge', cartridge]]);
    c.finish();
    const nothing = [0xff, 0xff];
    const want = [0x11, 0x22, basic[0], basic[16383], basic[0], basic[16383], ...nothing, ...nothing, cartridge[0], cartridge[16383], cartridge[16384], cartridge[32767], 0x55, 0x66, ...Array(7).fill(nothing).flat()];
    c.records('read', [...want, 0x78, 0xff, 0xff]);
    const small = wired(make, `${set(12, '$FE05')}\n${set(2, '$FE05')}\n${get('$A345')}\n${set(3, '$FE05')}\n${get('$A345')}\n${set(4, '$FE05')}\n${set(7, '$A000')}\n${get('$A000')}\n JMP done`, [['cartridge', cartridge.slice(0, 16384)]], 'electron(SIDEWAYS_RAM = 0)');
    small.finish();
    small.records('a cartridge of 16 KiB, and no sideways RAM', [cartridge[0x2345], cartridge[0x2345], 0xff]);
    c.wrong.push(...small.wrong);
    return c;
  },
  'from the slots 8 to 11 the ULA goes only to 8 to 15': (make) => {
    const go = (...slots: number[]): string => lines(...slots.map((n) => set(n, '$FE05')), get('$8000'));
    const c = wired(make, lines(go(12, 2), go(12, 8, 2), go(12, 9, 3), go(12, 10, 2), go(12, 11, 0), go(12, 10, 13, 2), go(12, 8, 11), ' JMP done'), [['basic', rom(16384, 0x40)], ['cartridge', rom(16384, 0x50)]]);
    c.finish();
    c.records('read', [0x50, 0, 0, 0x40, 0x40, 0x50, 0x40]);
    return c;
  },
  'each key is one bit in the column of an address bit that is 0, in the slots 8 and 9, and several columns are read as one': (make) => {
    const columns = Array.from({ length: 14 }, (_, k) => `$${(0x8000 | (0x3fff & ~(1 << k))).toString(16)}`);
    const c = wired(make, lines(set(8, '$FE05'), ...columns.map(get), get('$BFFF'), get('$8000'), set(9, '$FE05'), get(columns[3]), ' JMP done'));
    c.hold(3, 6, 9, 13, 18, 23, 24, 29, 34, 39, 40, 45, 50, 55);
    c.finish();
    c.records('columns', [8, 4, 2, 2, 4, 8, 1, 2, 4, 8, 1, 2, 4, 8, 0, 15, 2]);
    return c;
  },
  'BREAK holds the processor, and the ULA begins again but for the bit that tells that the power came on': (make) => {
    const c = wired(make, lines(set(4, '$FE00'), ` LDA $1000\n TAY\n INC $1000\n LDA $FE00\n STA $1100,Y`, 'w: JMP w'));
    c.poke(0x1000, [0]);
    c.s.run(20000);
    c.is('registers', c.reg('enabled') !== 0, true);
    c.hold(56);
    c.s.run(500);
    c.is('held', [c.reg('enabled'), c.ram(0x1000)[0]], [0, 1]);
    c.hold();
    c.s.run(20000);
    c.is('twice', [c.ram(0x1000)[0], ...c.ram(0x1100, 2).map((v) => v & 0x82)], [2, 0x82, 0x80]);
    return c;
  },
  'a cycle lasts a tick at a ROM, and 2 or 3 at the RAM, the keyboard and the ULA, so that it ends with an even one': (make) => {
    const loops: [string, string, number][] = [
      ['a ROM alone', ' NOP\n JMP loop', 5], ['one of the RAM', ' LDA $1000\n JMP loop', 8], ['with a cycle more', ' LDA $1000\n JMP next\nnext: JMP loop', 12],
      ['BASIC', ' LDA $8000\n JMP loop', 7], ['the ULA', ' LDA $FE00\n JMP loop', 8], ['0xFC00', ' LDA $FC00\n JMP loop', 8], ['0xFD00', ' LDA $FD00\n JMP next\nnext: JMP loop', 12], ['0xFF00', ' LDA $FF00\n JMP loop', 7],
    ];
    let all: Computer | null = null;
    const time = (what: string, source: string, want: number): void => {
      const c = wired(make, `${set(0x30, '$FE07')}\n${source}`);
      c.s.run(3000);
      const pc = Number(assemble(`${START}${set(0x30, '$FE07')}\n${source}\n.org $FFFA\n.word 0`).labels.get('loop'));
      const turns = c.rises(() => (c.signal('cpu.addr') === pc ? 1 : 0), 1000);
      const spans = new Set(turns.slice(1).map((t, k) => t - turns[k]));
      c.is(what, [...spans], [want]);
      if (all) all.wrong.push(...c.wrong);
      else all = c;
    };
    for (const [what, source, want] of loops) time(what, `${set(10, '$FE05')}\nloop: ${source}`, want);
    time('the keyboard', `${set(8, '$FE05')}\nloop: LDA $8000\n JMP loop`, 8);
    return all as unknown as Computer;
  },
  'in the modes 0 to 3 the RAM waits while the ULA reads dots: 24 cycles of a line are left of 64': (make) => {
    let all: Computer | null = null;
    // Turns of a loop of 5 cycles in the RAM, of two fields: lines with dots, and the others.
    for (const [mode, dots] of [[0, 512], [1, 512], [2, 512], [3, 400], [4, 0], [5, 0], [6, 0], [7, 0]]) {
      const c = wired(make, `${set(mode << 3, '$FE07')}\n LDA #$EA\n STA $1000\n LDA #$4C\n STA $1001\n LDA #0\n STA $1002\n LDA #$10\n STA $1003\n JMP $1000`);
      c.s.run(3 * LINE * 312);
      let turns = 0;
      c.s.run(1);
      for (let t = 0, last = 0; t < FIELDS; t++) {
        const now = c.signal('cpu.addr') === 0x1000 ? 1 : 0;
        if (now === 1 && last === 0) turns++;
        last = now;
        c.s.run(1);
      }
      near(c, `mode ${mode}`, turns, (dots * 24 + (625 - dots) * 64) / 5, 1);
      if (all) all.wrong.push(...c.wrong);
      else all = c;
    }
    return all as unknown as Computer;
  },
  'the clock comes every 312 and a half lines, and the end of the picture after 312 and 313 lines by turns, 6 lines earlier in the modes 3 and 6': (make) => {
    const times = (mode: number, bit: number): Computer & { at: number[] } => {
      const c = wired(make, `${set(mode << 3, '$FE07')}\n${set(bit, '$FE00')}\n CLI\nw: JMP w\nirq: PHA\n${set(0x3c, '$FE05')}\n PLA\n RTI`);
      c.s.run(1000);
      return Object.assign(c, { at: c.rises(() => c.signal('cpu.irq'), 4 * 40000 + 200) });
    };
    const c = times(4, 8);
    const spans = (a: number[]): number[] => a.slice(1).map((t, k) => t - a[k]);
    c.is('the clock', spans(c.at), [40000, 40000, 40000].slice(0, c.at.length - 1));
    const end = times(4, 4);
    c.is('the end of the picture', spans(end.at).slice(0, 2).sort(), [312 * LINE, 313 * LINE]);
    const text = times(6, 4);
    c.is('in mode 6', text.at[0], end.at[0] - 6 * LINE);
    const clock = c.at[0] - end.at[0];
    c.is('from the end to the clock', [(312 + 98 - 255) * LINE + 30, (312 + 99 - 255) * LINE - 34, (313 + 98 - 255) * LINE + 30].map((n) => (((clock - n) % 40000) + 40000) % 40000).includes(0) || clock, true);
    c.wrong.push(...end.wrong, ...text.wrong);
    return c;
  },
  'the status tells what has come, whether or not it is let through, and register 5 ends the clock and the end of the picture each by its bit': (make) => {
    const c = wired(make, lines(get('$FE00'), get('$FE00'),
      'w1: LDA $FE00\n AND #$0C\n CMP #$0C\n BNE w1', get('$FE00'), set(0x10, '$FE05'), get('$FE00'), set(0x20, '$FE05'), get('$FE00'),
      set(4, '$FE00'), 'w2: LDA $FE00\n AND #4\n BEQ w2', get('$FE00'), set(0x20, '$FE05'), set(8, '$FE00'), ' LDA $FE00\n AND #5\n JSR rec\n JMP done'));
    c.finish();
    const seen = c.ram(RECORD, 7).map((v) => v & 0x8f);
    c.is('power, both, one, none, let through, another let through', [seen[0], seen[1], seen[2], seen[3], seen[4], seen[5] & 0x85, seen[6]], [0x82, 0x80, 0x8c, 0x88, 0x80, 0x85, 4]);
    return c;
  },
  ...Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 7].map((mode): [string, (make: Make) => Computer] => [`the picture of mode ${mode}, in 16 colours, from the first address and from others`, (make) => {
    let all: Computer | null = null;
    for (const start of [BASES[mode], 0x7a40 & ~63, BASES[mode] + 0x940]) {
      const c = wired(make, `${palette(COLOURS)}\n${screen(mode, start)}\nw: JMP w`);
      c.s.run(3000);
      c.poke(0x3000, Array.from({ length: 0x5000 }, (_, k) => (Math.imul(k + 77, 0x9e3779b1) >>> 13) & 0xff));
      const ram = c.ram(0, 0x8000);
      same(c, `from $${start.toString(16)}`, c.picture(), drawn(ram, mode, start, COLOURS));
      if (all) all.wrong.push(...c.wrong);
      else all = c;
    }
    return all as unknown as Computer;
  }])),
  'a new address of the picture is taken at the end of the field': (make) => {
    const c = wired(make, lines(palette(COLOURS), screen(4, 0x5800), set(4, '$FE00'),
      // A hundred lines after the end of a picture another address is written, and 200 lines later the first again.
      'w: LDA $FE00\n AND #4\n BEQ w', set(0x10, '$FE05'), ' LDY #170\n JSR lines', set(0x60 >> 1, '$FE03'), ' LDY #60\n JSR lines', set(0x58 >> 1, '$FE03'), ' JMP w',
      'lines: LDX #25\nl1: DEX\n BNE l1\n DEY\n BNE lines\n RTS'));
    c.s.run(3000);
    c.poke(0x5800, Array.from({ length: 0x2800 }, (_, k) => (k * 37 + (k >> 8)) & 0xff));
    c.s.run(100000);
    same(c, 'the picture', c.picture(), drawn(c.ram(0, 0x8000), 4, 0x5800, COLOURS));
    return c;
  },
  'a byte written to the ULA while it reads dots, in the modes of 80 bytes, gives its place in the picture to the RAM at the address written': (make) => {
    const lit = (mode: number, address: string): number => {
      const c = wired(make, `${palette([0, 0, 0, 0, 0, 0, 0, 0, 7])}\n${screen(mode, BASES[mode])}\n LDA #0\nw: STA ${address}\n JMP w`);
      c.s.run(3000);
      c.poke(0x3000, new Uint8Array(0x5000));
      c.poke(0x7e06, [0xff]);
      return c.picture().filter((v) => v !== 0).length;
    };
    const c = wired(make, ' JMP done');
    // $7E06 is itself a place of the picture. The loop lasts 8 ticks, as 8 of the 80 bytes do.
    c.is('others written', lit(0, '$FC06'), 8);
    c.is('the ULA written', lit(0, '$FE06'), 8 + 256 * 10 * 8);
    c.is('the ULA written in a mode of 40 bytes, which the ULA reads in the other ticks', lit(4, '$FE06'), 16);
    return c;
  },
  'the sound is a wave of 64 ticks for each count of its period, and is heard only while the ULA makes sound': (make) => {
    let all: Computer | null = null;
    for (const period of [0, 1, 70, 255]) {
      const c = wired(make, `${set(period, '$FE06')}\n${set(2, '$FE07')}\nw: JMP w`);
      c.s.run(40000);
      const at = c.rises(() => (c.signal('amplitude') !== 0 ? 1 : 0), 40000);
      c.is(`the period ${period}`, [...new Set(at.slice(1).map((t, k) => t - at[k]))], [64 * (period + 1)]);
      if (all) all.wrong.push(...c.wrong);
      else all = c;
    }
    for (const other of [0, 4, 6]) {
      const c = wired(make, `${set(9, '$FE06')}\n${set(other, '$FE07')}\nw: JMP w`);
      c.s.run(3000);
      (all as unknown as Computer).is(`mode ${other >> 1} of the ULA`, c.rises(() => (c.signal('amplitude') !== 0 ? 1 : 0), 5000), []);
    }
    return all as unknown as Computer;
  },
  'the cassette: its tone, then each byte by the sound of the tape, while the motor turns and the ULA reads': (make) => {
    const data = [0x2a, 0x00, 0xff, 0x55, 0xaa, 0x01, 0x80, 0xc3];
    const tape = uef(tone(60), chunk(0x0100, data), tone(30), chunk(0x0112, word(100)), tone(30), chunk(0x0100, [0x77]), tone(20));
    const reader = (control: number): string => lines(set(control, '$FE07'), ' LDX #0',
      'w: LDA $FE00\n AND #$50\n BEQ w\n AND #$10\n BNE byte', ' LDA #$40\n STA $FE05', ' INC $1000\n JMP w', 'byte: LDA $FE04\n JSR rec\n LDA $FE00\n AND #$10\n BNE bad\n INX\n CPX #9\n BNE w\n JMP done', 'bad: LDA #1\n STA $1001\n JMP bad');
    const c = wired(make, reader(0x70), [['tape', tape]]);
    c.finish();
    c.records('bytes', [...data, 0x77]);
    c.is('its tone, at each of the three', [c.ram(0x1000)[0] >= 3, c.ram(0x1001)[0]], [true, 0]);
    for (const [what, control] of [['the motor off', 0x30], ['the ULA making sound', 0x72]] as [string, number][]) {
      const off = wired(make, reader(control), [['tape', tape]]);
      off.s.run(SECOND);
      c.is(what, [off.ram(0x1000)[0], off.ram(RECORD)[0]], [0, 0]);
    }
    return c;
  },
  'a byte written to the cassette is gone after ten bits of 1200 a second': (make) => {
    const c = wired(make, lines(set(0x74, '$FE07'), 'w1: LDA $FE00\n AND #$20\n BEQ w1', set(1, '$1000'), set(0x5a, '$FE04'), get('$FE00'), 'w2: LDA $FE00\n AND #$20\n BEQ w2\n JMP done'));
    c.until(1, 0x1000, 20000, 1);
    let ticks = 0;
    while (c.ram(DONE)[0] !== 0xa5 && ticks < 40000) { c.s.run(1); ticks++; }
    near(c, 'ticks', ticks, SECOND / 120, 40);
    c.is('the status before', c.ram(RECORD)[0] & 0x20, 0);
    return c;
  },
  "the joystick is at $FCC0, and UGM's port to the cassette's image at $FCE0": (make) => {
    const c = wired(make, lines(get('$FCC0'), ' LDX #6\nlp: LDA $FCE1\n JSR rec\n LDA $FCE0\n JSR rec\n DEX\n BNE lp', set(0, '$FCE1'), get('$FCE0'), ' JMP done'), [['tape', Uint8Array.from([5, 6, 7, 8])]]);
    c.s.setInput('joy', 0b10101n);
    c.finish();
    c.records('read', [0xea, 0x80, 5, 0x80, 6, 0x80, 7, 0x80, 8, 0, 0, 0, 0, 5]);
    return c;
  },
  'ROM: without a cassette, with one that holds nothing it can read, and with a first file in BASIC, it says so': (make) => {
    const c = make('electron', [['os', electronRom()]]);
    c.s.run(SECOND);
    c.is('no cassette', [c.row(0), c.row(2), c.row(3)], ['UGM', 'PUT A CASSETTE IN (.uef),', 'AND PRESS BREAK (F12)']);
    const empty = make('electron', [['os', electronRom()], ['tape', uef(tone(), chunk(0x0100, [1, 2, 3]))]]);
    empty.s.run(SECOND);
    c.is('nothing on it', empty.row(2), 'THIS CASSETTE HOLDS NO FILE');
    const basic = make('electron', [['os', electronRom()], ['tape', uef(file('GAME', 0xe00, 0x8023, [13, 0, 10, 5, 0xf1, 13, 0xff]))]]);
    basic.s.run(SECOND);
    c.is('in BASIC', [basic.row(2), basic.row(3)], ['THE FIRST PROGRAM IS IN BASIC:', 'IT NEEDS THE ROMS OF ACORN']);
    c.s.load('tape', uef(file('PROG', PROGRAM, PROGRAM, machineCode(''))));
    c.press(56);
    c.finish();
    return c;
  },
  'ROM: a file is loaded block by block, past what follows a block without a tone, blocks that come twice and chunks that hold none of it': (make) => {
    const data = Array.from({ length: 700 }, (_, k) => (k * 31 + (k >> 8)) & 0xff);
    data[300] = 0x2a;
    const [a, b, d] = blocks('DATA', 0x5000, 0, data);
    const held = [tone(), chunk(0x0100, a), chunk(0x0100, [0x2a, 0x2a, 0x2a]), chunk(0x0116, [0, 0, 0, 0x3f]), tone(), chunk(0x0100, b.slice(0, 100)), chunk(0x0100, b.slice(100)), tone(), chunk(0x0100, b),
      chunk(0x0110, word(99)), chunk(0x0104, [8, 78, 1, ...d]), chunk(0x0100, [0x2a])];
    const c = run(make, `${at(0, 'cli', 'oscli')}\n JMP done\ncli: .byte ${letters('LOAD DATA').join(',')},13`.replace(' LDA #0\n', ''), file('OTHER', 0x5000, 0, Array(600).fill(1)), held.flat());
    c.finish();
    c.is('the data', c.ram(0x5000, 700), data);
    return c;
  },
  'ROM: a file that is not there, one of which a block is wrong and one of which a block is missing are errors': (make) => {
    const data = Array.from({ length: 700 }, (_, k) => k & 0xff);
    const spoilt = blocks('DATA', 0x5000, 0, data);
    spoilt[1][60] ^= 4;
    let all: Computer | null = null;
    for (const [what, name, held, error] of [
      ['not there', 'NONE', blocks('DATA', 0x5000, 0, data), [0xd6, ...letters('File not found')]],
      ['wrong', 'DATA', spoilt, [0xd8, ...letters('Data?')]],
      ['missing', 'DATA', blocks('DATA', 0x5000, 0, data).filter((_, k) => k !== 1), [0xda, ...letters('Block?')]],
    ] as [string, string, number[][], number[]][]) {
      const c = run(make, `${set(0, '$0202')}\n LDA #<error\n STA $0202\n LDA #>error\n STA $0203\n LDX #<cli\n LDY #>cli\n JSR oscli\n JMP done
error:  LDY #0
e1:     LDA ($FD),Y
        JSR rec
        INY
        CMP #0
        BNE e1
        JMP done
cli: .byte ${letters(`LOAD ${name} 5000`).join(',')},13`, held.flatMap((b) => [...tone(), ...chunk(0x0100, b)]));
      c.finish();
      c.records(what, [...error, 0]);
      if (all) all.wrong.push(...c.wrong);
      else all = c;
    }
    return all as unknown as Computer;
  },
  'ROM: OSFILE loads to the address given or the file\'s own and tells what the file has, and OSFIND and OSBGET read its bytes': (make) => {
    const data = Array.from({ length: 300 }, (_, k) => (k * 7) & 0xff);
    const c = run(make, `${at(0xff, 'one', 'osfile')}
 JSR rec
${at(0xff, 'two', 'osfile')}
${at(0x40, 'name', 'osfind')}
 JSR rec
 TAY
 STY $78
 LDX #0
 STX $79
g1: LDY $78
 JSR osbget
 BCS over
 CLC
 ADC $79
 STA $79
 INC $7A
 BNE g1
 INC $7B
 JMP g1
over: LDA $79
 JSR rec
 LDA $7A
 JSR rec
 LDA $7B
 JSR rec
 JMP done
name: .byte ${letters('DATA').join(',')},13
one: .word name, $6100, 0, 0, 0, 0, 0, 0, 0
two: .word name, 0, 0, 1, 0, 0, 0, 0, 0`.replace('STX $79', 'STX $79\n STX $7A\n STX $7B'), file('DATA', 0x5000, 0x1234, data));
    c.finish();
    c.is('at the address given', c.ram(0x6100, 300), data);
    c.is('at its own', c.ram(0x5000, 300), data);
    c.records('found, opened, the sum and the count', [1, 1, data.reduce((n, v) => n + v, 0) & 0xff, 300 & 0xff, 1]);
    const block = c.ram(0, 0x8000);
    const at_ = Array.from({ length: 0x400 }, (_, k) => PROGRAM + k).find((a) => block[a + 2] === 0 && block[a + 3] === 0x50 && block[a + 6] === 0x34 && block[a + 7] === 0x12);
    c.is('the addresses and the length in the block', at_ ? block.slice(at_ + 10, at_ + 12) : null, [300 & 255, 1]);
    return c;
  },
  'ROM: the letters in the seven modes, in the colours of their mode, at the place that TAB gives': (make) => {
    let all: Computer | null = null;
    for (const mode of [0, 1, 2, 3, 4, 5, 6]) {
      const wide = [1, 2, 4, 1, 2, 4, 2][mode];
      const inks = [2, 4, 16, 2, 2, 4, 2][mode];
      const ink = Math.min(inks - 1, 5);
      const paper = inks > 2 ? 2 : 0;
      const c = run(make, `${say(22, mode, 19, ink, 6, 0, 0, 0, 19, paper, 1, 0, 0, 0, 17, ink, 17, 128 + paper, 31, 5, 3, 'Ug%', 17, 128, 'x')}`);
      c.finish();
      const p = c.picture();
      const height = mode === 3 || mode === 6 ? 10 : 8;
      let wrong = 0;
      for (let y = 0; y < 256; y++) for (let x = 0; x < 640; x++) {
        const column = Math.floor(x / (8 * wide)) - 5;
        const letter = Math.floor(y / height) === 3 && y % height < 8 ? 'Ug%x'[column] : undefined;
        const back = letter && column < 3 ? 1 : inks > 2 ? 0 : 1;
        const want = letter && (glyph(letter.charCodeAt(0), y % height) << 1 >> (7 - (Math.floor(x / wide) % 8))) & 1 ? 6 : letter || (inks === 2 && y % height < 8 && y < 25 * height * (height === 8 ? 2 : 1)) ? back : 0;
        if (p[y * 640 + x] !== want) wrong++;
      }
      c.is(`mode ${mode}, wrong dots`, wrong, 0);
      if (all) all.wrong.push(...c.wrong);
      else all = c;
    }
    return all as unknown as Computer;
  },
  'ROM: the codes that move, rub out, clear, scroll both ways and set a window': (make) => {
    const c = run(make, `${say(12, 'one', 13, 10, 'two', 8, 8, 'W', 11, 'up', 10, 9, 'on', 127, 31, 0, 23, 'last', 31, 0, 24, 'bottom', 10, 'new')}\n JMP done`);
    c.finish();
    const at_ = Array.from({ length: 25 }, (_, y) => c.row(y));
    c.is('rows', [at_[0], at_[22], at_[23], at_[24]], ['tWo  o', 'last', 'bottom', '      new']);
    const w = run(make, say(12, 'aaaaaaaaaaaa', 13, 10, 'bbbbbbbbbbbb', 13, 10, 'cccccccccccc', 13, 10, 'dddddddddddd', 28, 3, 2, 8, 1, 12, '123456789012345', 30, 11, 'top', 26, 31, 0, 6, 'end'));
    w.finish();
    c.is('a window', [0, 1, 2, 3, 6].map((y) => w.row(y)), ['aaaaaaaaaaaa', 'bbbtop   bbb', 'ccc789012ccc', 'dddddddddddd', 'end']);
    c.wrong.push(...w.wrong);
    return c;
  },
  'ROM: a letter of the program\'s own, VDU 21 and 6, and what OSBYTE 134, 135, 131, 132 and 133 and OSWORD 10 tell': (make) => {
    const c = run(make, `${say(22, 4, 23, 240, 1, 2, 4, 8, 16, 32, 64, 128, 31, 7, 9, 240, 21, 'unseen', 6)}
${call(134)}\n TXA\n JSR rec\n TYA\n JSR rec
${call(135)}\n TYA\n JSR rec
${call(131)}\n TYA\n JSR rec
${call(132)}\n TYA\n JSR rec
${call(133, 1)}\n TYA\n JSR rec
${at(10, 'shape')}\n LDX #0\nr1: LDA shape+1,X\n JSR rec\n INX\n CPX #8\n BNE r1\n JMP done\nshape: .byte 240,0,0,0,0,0,0,0,0`);
    c.finish();
    const seen = c.ram(RECORD, 14);
    c.is('the place, the mode, the memory', [seen[0], seen[1], seen[2], seen[4], seen[5]], [8, 9, 4, 0x58, 0x30]);
    c.is('the shape', seen.slice(6), [1, 2, 4, 8, 16, 32, 64, 128]);
    c.is('on the screen', c.ram(0x5800 + 9 * 320 + 56, 16), [1, 2, 4, 8, 16, 32, 64, 128, 0, 0, 0, 0, 0, 0, 0, 0]);
    return c;
  },
  'ROM: OSRDCH gives the keys\' characters, capitals while CAPS LOCK is on, others with SHIFT and CTRL, and repeats a key that is held': (make) => {
    const c = run(make, 'k: JSR osrdch\n JSR rec\n JMP k');
    c.s.run(SECOND);
    c.press(50); // A
    c.press(48); // 1
    c.press(55, 48);
    c.press(55, 14); // ;
    c.press(54, 43); // CTRL C
    c.press(6);
    c.press(3);
    c.press(53); // CAPS LOCK
    c.press(50);
    c.records('typed', [65, 49, 33, 43, 3, 13, 32, 97, 0]);
    c.hold(33);
    c.s.run(SECOND);
    const count = c.ram(RECORD + 8, 40).filter((v) => v === c.ram(RECORD + 8)[0]).length;
    c.is('held for a second', count >= 7 && count <= 12, true);
    return c;
  },
  'ROM: OSBYTE 129 waits for a key as long as it is told, tells of one key by its number, and OSBYTE 121 finds the keys that are held': (make) => {
    const c = run(make, `${call(145)}\n${at(2, 'zero')}\n${call(129, 50, 0)}\n TYA\n JSR rec\n${at(1, 'time')}\n LDA time\n JSR rec\n LDA #1\n STA $1000
w: ${call(129, 0x9d, 0xff)}\n STX $1001\n${call(129, 0xbe, 0xff)}\n STX $1002\n${call(121, 16)}\n STX $1003\n JMP w\nzero: .byte 0,0,0,0,0\ntime: .byte 0,0,0,0,0`);
    c.until(1, 0x1000);
    c.is('no key in time', c.ram(RECORD)[0], 0xff);
    near(c, 'hundredths', c.ram(RECORD + 1)[0], 51, 2);
    const seen: number[][] = [];
    for (const keys of [[], [3], [50], [3, 50], [52]]) {
      c.hold(...keys);
      c.s.run(400000);
      seen.push(c.ram(0x1001, 3));
    }
    c.is('space, A, the first', seen, [[0, 0, 0xff], [0xff, 0, 0x62], [0, 0xff, 0x41], [0xff, 0xff, 0x41], [0, 0, 0x70]]);
    return c;
  },
  'ROM: the time counts hundredths of a second, OSBYTE 19 waits for the end of a picture, and an event tells of each': (make) => {
    const c = run(make, ` LDA #<event\n STA $0220\n LDA #>event\n STA $0221\n${call(14, 4)}\n${call(14, 5)}\n${at(4, 'soon')}\n${at(2, 'zero')}
 LDX #25\nw: TXA\n PHA\n${call(19)}\n PLA\n TAX\n DEX\n BNE w\n${at(1, 'time')}\n LDA time\n JSR rec\n LDA $1000\n JSR rec\n LDA $1001\n JSR rec\n JMP done
event: CMP #4\n BNE e1\n INC $1000\n RTS\ne1: INC $1001\n RTS
zero: .byte 0,0,0,0,0\nsoon: .byte $E0,$FF,$FF,$FF,$FF\ntime: .byte 0,0,0,0,0`);
    c.finish();
    const [time, pictures, timer] = c.ram(RECORD, 3);
    near(c, 'the time', time, 49, 2);
    near(c, 'the pictures', pictures, 25, 1);
    c.is('the timer once', timer, 1);
    return c;
  },
  'ROM: SOUND has the pitch and the time that it is given, waits for the one before, and an envelope bends it': (make) => {
    const c = run(make, `${at(8, 'envelope')}\n${at(7, 'a')}\n${at(7, 'b')}\n LDA #1\n STA $1000\nw: LDA $1001\n BEQ w\n${at(7, 'c')}\n JMP done
a: .word 1, -15, 89, 10\nb: .word 1, -15, 137, 10\nc: .word 1, 2, 89, 100\nenvelope: .byte 2,5,48,0,0,1,1,1,126,0,0,-126,126,126`.replace(/-15/g, '$FFF1').replace('-126', '130'));
    c.until(1, 0x1000);
    c.s.run(SECOND / 10);
    near(c, 'an A', pitch(c), 440, 8);
    c.s.run(SECOND / 5);
    near(c, 'an octave higher', pitch(c), 880, 12);
    c.s.run(SECOND / 2);
    c.is('silence after both', pitch(c), 0);
    c.poke(0x1001, [1]);
    c.finish();
    c.s.run(4000);
    const bent = [pitch(c, 80000), pitch(c, 80000), pitch(c, 80000)];
    c.is('an envelope between two octaves', bent.some((p) => p > 700) && bent.some((p) => p < 600), true);
    return c;
  },
  'ROM: a cartridge is offered the service calls, and a language in it starts': (make) => {
    const made = (type: number): Uint8Array => image(assemble(`.org $8000
 JMP language
 JMP service
 .byte ${type}, 18, 1, "T", 0, 0, 0, 0, 0, 0, 0, 0, 0, 40, 67, 41
language: CMP #1
 BNE no
 LDA #$77
 STA $1000
 CLI
 LDA #65
 JSR $FFEE
w: JMP w
service: PHA
 STX $1010
 TAX
 INC $1020,X
 PLA
no: RTS`.replace('"T"', '84')), 0x8000, 0xc000, 0);
    const c = make('electron', [['os', electronRom()], ['cartridge', made(0xc2)]]);
    c.until(0x77, 0x1000);
    c.s.run(100000);
    c.is('what it prints', c.row(2), 'A');
    c.is('the calls 1 to 3', c.ram(0x1021, 3).every((n) => n >= 1), true);
    const none = make('electron', [['os', electronRom()], ['cartridge', made(0x82)]]);
    none.s.run(SECOND);
    c.is('one that is no language', [none.ram(0x1000)[0], none.row(2)], [0, 'PUT A CASSETTE IN (.uef),']);
    return c;
  },
};

export const electronWiring: Check = {
  id: 'electron-wiring',
  machine: 'electron',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = await Promise.all(ELECTRON_FILES.map(async (file) => ({ file, text: await env.text(file) })));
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
    return { check: 'electron-wiring', unit: 'case', items };
  },
};
