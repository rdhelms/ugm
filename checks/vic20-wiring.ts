// The wiring of the Commodore VIC-20 (machines/vic20, root vic20) and UGM's own start-up ROM for it (checks/vic20-roms.ts), on the
// WebAssembly tier (src/wasm.ts). The corpus is UGM's own, in two parts. The cases of the wiring are 6502 programs in the place of the
// KERNAL, assembled by test/asm6502.ts: a program records what it reads in the RAM from 0x1000 on (`rec`), and goes to `done` when it
// has finished; each case states what the computer's memory map, chips and connections make of it, as machines/vic20/vic20.ugm
// states them. The cases of the start-up ROM give it a cartridge or a program, and state what the "VIC-20 Programmer's Reference
// Guide" says of the routines, or what checks/vic20-roms.ts says that the ROM does. An item is one case. The picture's dots are judged by
// checks/vic6560-chips.ts.

import { assemble, image } from '../test/asm6502.ts';
import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import type { Design } from '../src/ir.ts';
import { wasm } from '../src/wasm.ts';
import { VIC20_FILES, vic20Characters, vic20Kernal } from './vic20-roms.ts';

const RECORD = 0x1000;
const DONE = 0x03ff;
const FRAME = 71 * 312;
const SECOND = 1108405; // cycles of the PAL computer
const IDLE = 0x5a;      // what the VIC reads at $001C, while it draws nothing

const START = `
pointer = $00
.org $E000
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

type Media = [string, Uint8Array][];

class Computer {
  readonly s: Session;
  readonly wrong: string[] = [];
  constructor(design: Design, media: Media) {
    this.s = new Session(design, wasm);
    for (const [name, bytes] of media) this.s.load(name, bytes);
  }
  mem(name: string, at: number, count = 1): number[] {
    const a = new Uint32Array(name === 'ram' ? 8192 : name === 'color' ? 1024 : 32768);
    this.s.machine.copyMemory(this.s.machine.memSlot(name), a);
    return [...a.subarray(at, at + count)];
  }
  ram(at: number, count = 1): number[] { return this.mem('ram', at, count); }
  // Runs until the byte of the RAM at `at` is `value`, looked at every 500 ticks.
  until(value: number, at: number, most = 2 * SECOND): boolean {
    for (let t = 0; t < most; t += 500) {
      if (this.ram(at)[0] === value) return true;
      this.s.run(500);
    }
    this.wrong.push(`0x${at.toString(16)} did not become ${value}`);
    return false;
  }
  finish(): void { this.until(0xa5, DONE); }
  // The ticks at which a signal rises, of the next `count`.
  rises(signal: string, count: number): number[] {
    const out: number[] = [];
    for (let t = 0, last = 1; t < count; t++) {
      this.s.run(1);
      this.s.machine.settle();
      const now = Number(this.s.machine.signal(signal));
      if (now === 1 && last === 0) out.push(t);
      last = now;
    }
    return out;
  }
  is(what: string, got: unknown, want: unknown): void {
    if (JSON.stringify(got) !== JSON.stringify(want)) this.wrong.push(`${what}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`.slice(0, 400));
  }
  records(what: string, want: number[], at = 0): void { this.is(what, this.ram(RECORD + at, want.length), want); }
  // The text of the screen's lines at `page`, in the ROM's first set of characters, without the spaces at the end of each.
  text(page = 0x1e00): string[] {
    const codes = this.ram(page, 22 * 23).map((c) => c & 0x7f);
    return Array.from({ length: 23 }, (_, y) => String.fromCharCode(...codes.slice(y * 22, y * 22 + 22).map((c) => (c < 32 ? c + 64 : c < 64 ? c : 0x7e))).trimEnd());
  }
  hold(...keys: number[]): void { this.s.setInput('keys', keys.reduce((k, n) => k | (1n << BigInt(n)), 0n)); }
}

const lines = (...text: string[]): string => text.join('\n');
const set = (value: number, at: string): string => ` LDA #${value}\n STA ${at}`;
const get = (at: string): string => ` LDA ${at}\n JSR rec`;
const hex = (v: number): string => `$${v.toString(16)}`;
const rom = (size: number, seed: number): Uint8Array => Uint8Array.from({ length: size }, (_, k) => (k * 3 + (k >> 8) * 7 + seed) & 0xff);
const file = (address: number, bytes: Iterable<number>): Uint8Array => Uint8Array.from([address & 255, address >> 8, ...bytes]);
const CHARACTERS = Uint8Array.from(rom(4096, 9), (v, k) => (k === 0x1c ? IDLE : v));

type Make = (root: string, media: Media) => Computer;
// A computer with a program in the KERNAL's place.
const wired = (make: Make, root: string, source: string, media: Media = []): Computer => {
  const text = `${START}${source}\n${/^nmi:/m.test(source) ? '' : 'nmi: RTI\n'}${/^irq:/m.test(source) ? '' : 'irq: RTI\n'}.org $FFFA\n.word nmi, start, irq`;
  return make(root, [['kernal', image(assemble(text), 0xe000, 0x10000, 0xff)], ['chargen', CHARACTERS], ...media]);
};
// A computer that UGM's ROM starts.
const started = (make: Make, root: string, media: Media): Computer => make(root, [['kernal', vic20Kernal()], ['chargen', vic20Characters()], ...media]);
// A program file: at `address`, machine code that `source` gives, with BASIC's line "10 SYS" and the code's address before it.
const code = (address: number, source: string): number[] => {
  const assembled = assemble(`.org ${hex(address)}\n${source}`);
  return [...image(assembled, address, Math.max(...assembled.bytes.keys()) + 1)];
};
const program = (address: number, source: string): Uint8Array => {
  const first = address | 1;
  const at = first + 13;
  const next = first + 11;
  const line = [next & 255, next >> 8, 10, 0, 0x9e, ...[...String(at)].map((c) => c.charCodeAt(0)), ...(at < 10000 ? [0] : []), 0, 0, 0];
  return file(address, [...(address === first ? [] : [0]), ...line.slice(0, 13), ...Array(Math.max(0, 13 - line.length)).fill(0), ...code(at, source)]);
};

const KEYS = { shift: 25, commodore: 40, control: 16, stop: 24, return: 15, a: 17, space: 32, home: 62, f1: 39 };

const CASES: [string, (make: Make) => Computer][] = [
  ['the ROMs, and the RAM in each place of the expansion port', (make) => {
    const [basic, characters] = [rom(8192, 5), CHARACTERS];
    // For each number of `MEMORY`: which of the first and the last byte of each place keep what is written there.
    const places = [0x0000, 0x0400, 0x0fff, 0x1000, 0x1fff, 0x2000, 0x3fff, 0x4000, 0x5fff, 0x6000, 0x7fff, 0xa000, 0xbfff, 0x9800, 0x9c00];
    const c = ([0, 1, 2, 4, 8, 16, 31] as const).map((memory) => {
      const one = wired(make, `vic20(MEMORY = ${memory})`, lines(
        ...places.filter((a) => a !== 0 && a !== 0x1000).map((a) => lines(` LDA ${hex(a)}`, ' STA $10', set(0x33, hex(a)), ` LDA ${hex(a)}`, ' EOR #$33', ' STA $11', set(0xcc, hex(a)), ` LDA ${hex(a)}`, ' EOR #$CC', ' ORA $11', ' JSR rec')),
        get('$8000'), get('$8FFF'), get('$C000'), get('$DFFF'), get('$E000'), ' JMP done'), [['basic', basic]]);
      one.finish();
      const there = (a: number): boolean => (a < 0x400 || (a >= 0x1000 && a < 0x2000) ? true : a < 0x1000 ? (memory & 1) === 1 : a < 0x8000 ? ((memory >> (a >> 13)) & 1) === 1 : a >= 0xa000 && ((memory >> 4) & 1) === 1);
      const want = places.filter((a) => a !== 0 && a !== 0x1000).map((a) => there(a));
      one.is(`MEMORY = ${memory}: which places are RAM`, one.ram(RECORD, want.length).map((v) => v === 0), want);
      one.records(`MEMORY = ${memory}: the ROMs`, [characters[0], characters[0xfff], basic[0], basic[0x1fff], 0x78], want.length);
      return one;
    });
    c[0].wrong.push(...c.slice(1).flatMap((one) => one.wrong));
    return c[0];
  }],
  ['a read of nothing, and the colour RAM\'s upper half, give the byte that the VIC read', (make) => {
    const c = wired(make, 'vic20', lines(set(0x0c, '$9400'), set(0xf3, '$97FF'), get('$9400'), get('$97FF'), get('$0400'), get('$2000'), get('$A000'), get('$9C00'), get('$9800'), get('$9201'), ' JMP done'));
    c.finish();
    c.records('the reads', [(IDLE & 0xf0) | 0x0c, (IDLE & 0xf0) | 3, IDLE, IDLE, IDLE, IDLE, IDLE, IDLE]);
    return c;
  }],
  ['cartridges', (make) => {
    const reads = (...at: number[]): string => lines(...at.map((a) => get(hex(a))), ' JMP done');
    const [bare, addressed, long, other] = [rom(8192, 1), rom(4096, 2), rom(16384, 3), rom(8192, 4)];
    const c = wired(make, 'vic20(MEMORY = 31)', reads(0xa000, 0xbfff), [['cartridge', bare]]);
    c.finish();
    c.records('a file without an address', [bare[0], bare[0x1fff]]);
    const two = wired(make, 'vic20(MEMORY = 31)', lines(set(7, '$7000'), reads(0x6000, 0x6fff, 0x7000)), [['cartridge', file(0x6000, addressed)]]);
    two.finish();
    two.records('a file for $6000, and the RAM after it', [addressed[0], addressed[0xfff], 7]);
    const three = wired(make, 'vic20', reads(0x4000, 0x7fff, 0xa000, 0xbfff), [['cartridge', file(0x4000, long)], ['cartridge_2', file(0xa000, other)]]);
    three.finish();
    three.records('two files, for $4000 to $7FFF and $A000', [long[0], long[0x3fff], other[0], other[0x1fff]]);
    c.wrong.push(...two.wrong, ...three.wrong);
    return c;
  }],
  ['the memory that the VIC reads', (make) => {
    // One row of 16 codes 0 to 15, from the RAM at $1E00 (register 5's upper half 15, register 2's bit 7) and their forms from each place.
    const forms: [number, string, (at: number) => number][] = [
      [0, 'the character ROM', (at) => CHARACTERS[at]], [2, 'its second half', (at) => CHARACTERS[0x800 + at]],
      [12, 'the RAM at $1000', (at) => (at * 5 + 1) & 255], [15, 'the RAM at $1C00', (at) => (at * 5 + 4) & 255], [8, 'the RAM at $0000', (at) => (at * 7 + 3) & 255],
    ];
    const c = wired(make, 'vic20', lines(' LDX #0', 'fill: TXA', ' STA $1E00,X', ' LDA #1', ' STA $9600,X', ' STA $9400,X', ' INX', ' BNE fill',
      ...[12, 38, 0x80 | 16, 2, 0, 0xf0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x08].map((v, k) => set(v, hex(0x9000 + k))), ' JMP done'));
    c.finish();
    const ram = c.s.machine.memSlot('ram');
    for (const [base, name, form] of forms) {
      for (let k = 0; k < 128; k++) {
        if (base >= 12) c.s.machine.setMemValue(ram, (base === 12 ? 0x1000 : 0x1c00) + k, BigInt(form(k)));
        if (base === 8) c.s.machine.setMemValue(ram, k, BigInt(form(k)));
      }
      c.s.machine.setMemValue(c.s.machine.memSlot('vic.r'), 5, BigInt(0xf0 | base));
      c.s.run(2 * FRAME);
      const f = c.s.run(2 * FRAME, { untilFrame: true }).frames[0];
      const white = (x: number, y: number): boolean => f.rgba[(y * f.width + x) * 4] > 128;
      const [left, top] = [28, 48]; // where registers 0 and 1 put the row in the picture
      const got = Array.from({ length: 128 }, (_, at) => Array.from({ length: 8 }, (_, x) => (white(left + (at >> 3) * 8 + x, top + (at & 7)) ? 128 >> x : 0)).reduce((a, b) => a + b));
      c.is(name, got, Array.from({ length: 128 }, (_, at) => form(at)));
    }
    return c;
  }],
  ['the frames of both computers', (make) => {
    const c = wired(make, 'vic20', ' JMP done');
    const n = wired(make, 'vic20(PAL = 0)', ' JMP done');
    c.is('the cycles of three frames on the PAL computer', gaps(c.rises('vic.frame', 4 * FRAME + 100)), [FRAME, FRAME, FRAME]);
    c.is('the cycles of three frames on the NTSC computer', gaps(n.rises('vic.frame', 4 * 65 * 261 + 100)), [65 * 261, 65 * 261, 65 * 261]);
    return c;
  }],
  ['the 64 keys, by their columns and by their rows', (make) => {
    const c = wired(make, 'vic20', lines(set(0xff, '$9122'), set(0, '$9123'), set(0, '$9112'), 'again: LDA $20', ' BEQ again',
      ' LDX #7', 'columns: LDA bit,X', ' STA $9120', ' LDA $9121', ' STA $30,X', ' DEX', ' BPL columns',
      set(0, '$9122'), set(0xff, '$9123'), ' LDX #7', 'rows: LDA bit,X', ' STA $9121', ' LDA $9120', ' STA $38,X', ' DEX', ' BPL rows',
      set(0, '$9123'), set(0xff, '$9122'), set(0, '$20'), ' JMP again', 'bit: .byte $FE,$FD,$FB,$F7,$EF,$DF,$BF,$7F'));
    c.s.run(2000);
    const slot = c.s.machine.memSlot('ram');
    for (let k = 0; k <= 64; k++) {
      c.hold(...(k < 64 ? [k] : [3 * 8 + 1, 3 * 8 + 6, 7 * 8 + 1]));
      c.s.machine.setMemValue(slot, 0x20, 1n);
      c.s.run(2000);
      const all = Array(8).fill(255);
      const [byColumn, byRow] = k < 64 ? [all.map((v, i) => (i === k >> 3 ? v & ~(1 << (k & 7)) : v)), all.map((v, i) => (i === (k & 7) ? v & ~(1 << (k >> 3)) : v))]
        : [[255, 255, 255, 0xbd, 255, 255, 255, 0xfd], [255, 0x77, 255, 255, 255, 255, 0xf7, 255]];
      c.is(k < 64 ? `key ${k}` : 'three keys', c.ram(0x30, 16), [...byColumn, ...byRow]);
    }
    return c;
  }],
  ['the joystick, and the serial bus', (make) => {
    const c = wired(make, 'vic20', lines(set(0, '$9122'), set(0x80, '$9113'), 'again: LDA $20', ' BEQ again', ' LDA $9111', ' STA $30', ' LDA $9120', ' STA $31',
      set(0xce, '$912C'), get('$911F'), set(0xec, '$912C'), get('$911F'), set(0xcc, '$912C'), set(0, '$20'), ' JMP again'));
    const slot = c.s.machine.memSlot('ram');
    c.s.run(2000);
    [0, 1, 2, 4, 8, 16, 31].forEach((joy, n) => {
      c.s.setInput('joy', BigInt(joy));
      c.s.machine.setMemValue(slot, 0x20, 1n);
      c.s.run(2000);
      c.is(`joystick ${joy}`, c.ram(0x30, 2).map((v, k) => v & (k === 0 ? 0x7c : 0x80)), [0x7c & ~((joy & 7) << 2) & ~((joy >> 4) << 5), joy & 8 ? 0 : 0x80]);
      c.is('CLK and DATA, each pulled low', c.ram(RECORD + 2 * n, 2).map((v) => v & 3), [2, 1]);
    });
    return c;
  }],
  ['the interrupts: RESTORE\'s and the timer\'s', (make) => {
    const c = wired(make, 'vic20', lines(set(0, '$911C'), set(0x82, '$911E'), set(0x40, '$912B'), set(0xc0, '$912E'), set(1000 & 255, '$9124'), set(1000 >> 8, '$9125'), ' CLI', 'loop: JMP loop',
      'nmi: INC $30', ' BIT $9111', ' RTI', 'irq: INC $31', ' BIT $9124', ' RTI'));
    c.s.run(11 * 1002);
    const taken = c.ram(0x31)[0];
    c.is('about 10 of the timer\'s interrupts', taken >= 9 && taken <= 11, true);
    c.is('the cycles between them', gaps(c.rises('via2.irq', 5000)).slice(0, 3), [1002, 1002, 1002]);
    for (const [held, want] of [[1, 1], [0, 1], [1, 2]]) {
      c.s.setInput('restore', BigInt(held));
      c.s.run(1000);
      c.is('the interrupts of RESTORE', c.ram(0x30), [want]);
    }
    return c;
  }],
  ['the reset button', (make) => {
    const c = wired(make, 'vic20', lines(' INC $30', set(0xff, '$9112'), set(0x55, '$9110'), 'loop: JMP loop'));
    c.s.run(2000);
    c.s.setInput('reset_button', 1n);
    c.s.run(20);
    const before = c.ram(0x30);
    c.is('VIA 1\'s port B, while it is held', [c.s.machine.reg('via1.ddrb')].map(Number), [0]);
    c.s.setInput('reset_button', 0n);
    c.s.run(2000);
    c.is('the start, again', c.ram(0x30), [before[0] + 1]);
    return c;
  }],
  ['the program port', (make) => {
    const reads = lines(get('$9801'), get('$9800'), get('$9800'), get('$9801'), get('$9800'), get('$9801'), get('$9800'), set(0, '$9800'), get('$9801'), get('$9800'), ' JMP done');
    const c = wired(make, 'vic20', reads, [['program', Uint8Array.of(11, 22, 33)]]);
    c.finish();
    c.records('a file of three bytes, read and read again', [1, 11, 22, 1, 33, 0], 0);
    c.records('and from its start', [1, 11], 7);
    return c;
  }],
  // UGM's own start-up ROM.
  ['without a program, the ROM says so', (make) => {
    const c = started(make, 'vic20', []);
    c.s.run(SECOND);
    c.is('the screen', c.text().filter((t) => t !== ''), ['NO PROGRAM IS IN THE', 'PROGRAM PORT.']);
    return c;
  }],
  ['programs at each address that BASIC has, and machine code', (make) => {
    const c = started(make, 'vic20', [['program', program(0x1001, ' LDA #$A5\n STA $03FF\n RTS')]]);
    c.finish();
    c.is('at $1001: the memory\'s start and end, and the screen', c.ram(0x281, 8).filter((_, k) => k !== 5 && k !== 6), [0, 0x10, 0, 0x1e, c.ram(0x285)[0], 0x1e]);
    for (const [address, memory, screen] of [[0x1000, 0, 0x1e], [0x0401, 1, 0x1e], [0x0400, 1, 0x1e], [0x1201, 31, 0x10], [0x1200, 2, 0x10]]) {
      const one = started(make, `vic20(MEMORY = ${memory})`, [['program', program(address, ' LDA #$A5\n STA $03FF\n RTS')]]);
      one.finish();
      one.is(`at ${hex(address)}: the screen`, one.ram(0x288), [screen]);
      c.wrong.push(...one.wrong);
    }
    for (const address of [0x1300, 0x1100, 0x2000]) {
      const one = started(make, 'vic20(MEMORY = 31)', [['program', file(address, code(address, ' LDA #$A5\n STA $03FF\n RTS'))]]);
      one.finish();
      c.wrong.push(...one.wrong.map((w) => `machine code at ${hex(address)}: ${w}`));
    }
    return c;
  }],
  ['cartridges start by their signature, and answer RESTORE', (make) => {
    const source = '.word begin, restore\n.byte $41,$30,$C3,$C2,$CD\nbegin: JSR $FD8D\n JSR $FD52\n JSR $FDF9\n JSR $E518\n CLI\n LDA #1\n STA $1000\nloop: JMP loop\nrestore: INC $1000\n JMP $FF56';
    const c = started(make, 'vic20', [['cartridge', file(0xa000, code(0xa000, source))]]);
    c.until(1, 0x1000);
    c.s.setInput('restore', 1n);
    c.s.run(5000);
    c.is('after RESTORE', c.ram(0x1000), [2]);
    return c;
  }],
  ['a program that needs Commodore\'s ROMs, and one that stops, say so', (make) => {
    const c = started(make, 'vic20', [['program', program(0x1001, ' JMP $C000')]]);
    c.s.run(SECOND);
    c.is('BASIC', c.text().filter((t) => t !== ''), ['THIS PROGRAM NEEDS', 'COMMODORE\'S OWN ROMS.']);
    const two = started(make, 'vic20', [['program', program(0x1001, ' BRK')]]);
    two.s.run(SECOND);
    two.is('BRK', two.text().filter((t) => t !== ''), ['THE PROGRAM STOPPED', 'AT A BREAK.']);
    c.wrong.push(...two.wrong);
    return c;
  }],
  ['the screen: text, colours, the cursor, and lines that move up', (make) => {
    const say = (...values: (number | string)[]): string => ` .byte ${values.flatMap((v) => (typeof v === 'number' ? [v] : [...v].map((ch) => ch.charCodeAt(0)))).join(',')},0`;
    const c = started(make, 'vic20', [['program', program(0x1001, lines(' LDY #0', 'next: LDA words,Y', ' BEQ over', ' JSR $FFD2', ' INY', ' BNE next', 'over: LDA $D6', ' STA $033C', ' LDA $D3', ' STA $033D',
      ' LDX #20', 'down: LDA #13', ' JSR $FFD2', ' DEX', ' BNE down', ' LDA #46', ' JSR $FFD2', ' LDA #$A5', ' STA $03FF', ' LDA #1', ' STA $CC', 'loop: JMP loop',
      'words:', say(147, 'AB', 28, 'C', 18, 'D', 146, 13, 5, 'EF', 157, 'G', 17, 'H', 145, 145, 'I', 19, 29, 29, 29, 29, 29, 'J', 13, 13, 13, 'KLM', 20, 'N', 193, 0xff)))]]);
    c.finish();
    c.is('the cursor', c.ram(0x33c, 2), [3, 5]);
    // The 20 lines and the one after them move the picture up by one line.
    c.is('the screen', c.text().map((t) => t.replace(/~/g, '*')).filter((t) => t !== ''), ['EG', '  H', 'KLN**', '.']);
    c.is('the signs', c.ram(0x1e00 + 44 + 3, 2), [65, 94]);
    c.is('the colours of the second line', c.mem('color', 0x200, 2).map((v) => v & 7), [1, 1]);
    return c;
  }],
  ['the keys\' characters, and a line typed', (make) => {
    const c = started(make, 'vic20', [['program', program(0x1001, lines(' LDX #0', 'next: STX $FB', 'none: JSR $FFE4', ' BEQ none', ' LDX $FB', ' STA $1400,X', ' STX $1300', ' INX', ' BNE next'))]]);
    c.s.run(SECOND / 2);
    let n = 0;
    const type = (want: number, what: string, ...keys: number[]): void => {
      c.hold(...keys);
      c.s.run(3 * SECOND / 60);
      c.hold();
      c.s.run(3 * SECOND / 60);
      c.is(what, c.ram(0x1400 + n), [want]);
      n++;
    };
    for (const { chars, held } of c.s.machine.design.host.keyboard) {
      chars.forEach((character, key) => {
        if (character === 0) return;
        const want = character === 8 ? 20 : character >= 97 ? character - 32 : character;
        type(want, `the key of ${JSON.stringify(String.fromCharCode(character))}`, key, ...held);
      });
    }
    type(193, 'SHIFT and A', KEYS.shift, KEYS.a);
    type(176, 'C= and A', KEYS.commodore, KEYS.a);
    type(1, 'CTRL and A', KEYS.control, KEYS.a);
    type(147, 'SHIFT and HOME', KEYS.shift, KEYS.home);
    type(133, 'F1', KEYS.f1);
    const before = c.ram(0x1300)[0];
    c.hold(KEYS.space);
    c.s.run(SECOND);
    c.hold();
    const repeated = c.ram(0x1300)[0] - before;
    c.is('the space bar, held for a second, repeats', repeated > 8 && repeated < 16, true);
    const two = started(make, 'vic20', [['program', program(0x1001, lines(' LDX #0', 'next: STX $FB', ' JSR $FFCF', ' LDX $FB', ' STA $1400,X', ' INX', ' CMP #13', ' BNE next', ' LDA #$A5', ' STA $03FF', 'loop: JMP loop'))]]);
    two.s.run(SECOND / 2);
    for (const key of [KEYS.a, 48, 7, 17, KEYS.return]) { two.hold(key); two.s.run(SECOND / 20); two.hold(); two.s.run(SECOND / 20); }
    two.finish();
    two.is('A Q, DEL, A and RETURN, as a line', two.ram(0x1400, 3), [65, 65, 13]);
    c.wrong.push(...two.wrong);
    return c;
  }],
  ['the clock, on both computers, and RUN/STOP', (make) => {
    const [c, n] = [[1, SECOND], [0, 1022727]].map(([pal, cycles]) => {
      const one = started(make, `vic20(PAL = ${pal})`, [['program', program(0x1001, lines(' LDA #0', ' TAX', ' TAY', ' JSR $FFDB', ' LDA #$A5', ' STA $03FF', 'loop: JSR $FFE1', ' BNE loop', ' JSR $FFDE', ' STA $033C', ' STX $033D', ' STY $033E', ' LDA #1', ' STA $033F', 'stay: JMP stay'))]]);
      one.finish();
      one.s.run(10 * cycles);
      one.hold(KEYS.stop);
      one.until(1, 0x33f);
      const [low, middle, high] = one.ram(0x33c, 3);
      one.is(`PAL = ${pal}: 10 seconds, in 60ths, within 3`, Math.abs(low + middle * 256 + high * 65536 - 600) <= 3, true);
      return one;
    });
    c.wrong.push(...n.wrong);
    return c;
  }],
  ['the other routines of the KERNAL\'s table', (make) => {
    const store = (at: number): string => ` STA ${hex(at)}\n STX ${hex(at + 1)}\n STY ${hex(at + 2)}`;
    const c = started(make, 'vic20', [['program', program(0x1001, lines(
      ' SEC', ' JSR $FF99', store(0x33c), ' SEC', ' JSR $FF9C', store(0x33f), ' JSR $FFED', store(0x342), ' JSR $FFF3', store(0x345),
      ' LDX #5', ' LDY #7', ' CLC', ' JSR $FFF0', ' LDA #42', ' JSR $FFD2', ' SEC', ' JSR $FFF0', store(0x348),
      ' LDA #1', ' LDX #8', ' LDY #1', ' JSR $FFBA', ' LDA #0', ' JSR $FFBD', ' LDA #0', ' JSR $FFD5', ' ROL A', ' STA $034B', ' JSR $FFB7', ' STA $034C',
      ' JSR $E094', ' LDA $8C', ' STA $034D', ' JSR $E094', ' LDA $8C', ' STA $034E', ' LDA #$A5', ' STA $03FF', ' LDA #1', ' STA $CC', 'loop: JMP loop'))]]);
    c.finish();
    c.is('MEMTOP', c.ram(0x33d, 2), [0, 0x1e]);
    c.is('MEMBOT', c.ram(0x340, 2), [0, 0x10]);
    c.is('SCREEN', c.ram(0x343, 2), [22, 23]);
    c.is('IOBASE', c.ram(0x346, 2), [0x10, 0x91]);
    c.is('PLOT, and a character there', [...c.ram(0x349, 2), ...c.ram(0x1e00 + 5 * 22 + 7)], [5, 8, 42]);
    c.is('LOAD: an error, that no device is there', c.ram(0x34b, 2), [(5 << 1) | 1, 0x80]);
    c.is('two random numbers differ', c.ram(0x34d)[0] !== c.ram(0x34e)[0], true);
    return c;
  }],
];

function gaps(at: number[]): number[] { return at.slice(1).map((t, k) => t - at[k]); }

export const vic20Wiring: Check = {
  id: 'vic20-wiring',
  machine: 'vic20',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(VIC20_FILES.map(async (f) => ({ file: f, text: await env.text(f) })));
    const designs = new Map<string, Design>();
    const make: Make = (root, media) => {
      if (!designs.has(root)) designs.set(root, elaborate(sources, root));
      return new Computer(designs.get(root)!, media);
    };
    const items = CASES.map(([id, run]): ItemResult => {
      const failures = run(make).wrong;
      return { id, passed: failures.length === 0 ? 1 : 0, total: 1, failures };
    });
    return { check: this.id, unit: 'case', items };
  },
};
