// The wiring of the BBC Micro (machines/bbc-micro, root bbc_micro), on the WebAssembly tier (src/wasm.ts). The corpus is
// UGM's own: 6502 programs in the place of the operating system's ROM, assembled by test/asm6502.ts, one for each case below. A
// program records what it reads in the RAM from 0x2000 on (`rec`), and jumps to `done` when it has finished. Each case states what the
// computer's memory map, chips and connections make of it, as machines/bbc-micro/bbc-micro.ugm states them after the "BBC
// Microcomputer User Guide", its Service Manual and the "Advanced User Guide for the BBC Microcomputer". An item is one case.
// The picture's colours and dots, and the sound, are judged by checks/bbc-micro-test-card.ts.

import { assemble, image } from '../test/asm6502.ts';
import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Design } from '../src/ir.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { BBC_FILES } from './bbc-micro-test-card.ts';
import { COLUMNS, PAGES, ROWS } from './saa5050-mame.ts';

const RECORD = 0x2000;
const DONE = 0x1fff;
const FRAME = 128 * 312;
const MS = 2000;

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
crtc:   LDX #15                 ; the 6845's registers, from the table at $80
crtc1:  STX $FE00
        LDA $80,X
        STA $FE01
        DEX
        BPL crtc1
        RTS
program:
`;

class Computer {
  readonly s: Session;
  readonly wrong: string[] = [];
  constructor(design: Design, source: string, media: [string, Uint8Array][] = []) {
    this.s = new Session(design, wasm);
    const text = `${START}${source}\n${/^nmi:/m.test(source) ? '' : 'nmi: RTI\n'}${/^irq:/m.test(source) ? '' : 'irq: RTI\n'}.org $FFFA\n.word nmi, start, irq`;
    this.s.load('os', image(assemble(text), 0xc000, 0x10000, 0xff));
    for (const [name, bytes] of media) this.s.load(name, bytes);
  }
  ram(at: number, count = 1): number[] {
    const a = new Uint32Array(32768);
    this.s.machine.copyMemory(this.s.machine.memSlot('ram'), a);
    return [...a.subarray(at, at + count)];
  }
  // Runs until the byte of the RAM at `at` is `value`, looked at every `step` ticks.
  until(value: number, at: number, most = 40 * FRAME, step = 500): boolean {
    for (let t = 0; t < most; t += step) {
      if (this.ram(at)[0] === value) return true;
      this.s.run(step);
    }
    this.wrong.push(`0x${at.toString(16)} did not become ${value}`);
    return false;
  }
  finish(): void { this.until(0xa5, DONE); }
  // The ticks at which a signal rises, of the next `count`.
  rises(signal: string, count: number): number[] {
    const out: number[] = [];
    for (let t = 0, last = 0; t < count; t++) {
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
  // The colours of the next whole picture, 0 to 7 (bit 0 red, 1 green, 2 blue).
  picture(): { width: number; height: number; at: (x: number, y: number) => number } {
    this.s.run(2 * FRAME);
    const f = this.s.run(3 * FRAME, { untilFrame: true }).frames[0];
    return { width: f.width, height: f.height, at: (x, y) => [0, 1, 2].reduce((c, k) => c + (f.rgba[(y * f.width + x) * 4 + k] >= 128 ? 1 << k : 0), 0) };
  }
}

const lines = (...text: string[]): string => text.join('\n');
const set = (value: number, at: string): string => ` LDA #${value}\n STA ${at}`;
const get = (at: string): string => ` LDA ${at}\n JSR rec`;
const rom = (size: number, seed: number): Uint8Array => Uint8Array.from({ length: size }, (_, k) => (k * 3 + (k >> 8) * 7 + seed) & 0xff);
const crtc = (r: number[]): string => lines(...r.map((v, k) => set(v, `$${(0x80 + k).toString(16)}`)), ' JSR crtc');

// The 6845 as the computer's own ROM sets it for 40 characters of 8 dots at 1 MHz (its mode 4), without the interlace, and for
// teletext (mode 7).
const MODE4 = [63, 40, 49, 0x24, 38, 0, 32, 34, 0, 7, 0x20, 8, 0x0b, 0, 0, 0];
const MODE7 = [63, 40, 51, 0x24, 30, 2, 25, 28, 0x93, 18, 0x20, 19, 0x28, 0, 0, 0];
// Two colours: black, and white.
const WHITE = lines(...Array.from({ length: 16 }, (_, n) => set((n << 4) | (n < 8 ? 7 : 0), '$FE21')));

const KEYS_HELD = [0x01, 0x10, 0x17, 0x26, 0x35, 0x44, 0x53, 0x62, 0x71, 0x87, 0x94]; // column * 16 + row

type Make = (root: string, source: string, media?: [string, Uint8Array][]) => Computer;
const CASES: [string, (make: Make) => Computer][] = [
  ['the memory map', (make) => {
    const basic = rom(16384, 1);
    const disk = rom(8192, 2);
    const other = rom(16384, 3);
    const c = make('bbc_micro', lines(
      set(0x11, '$0300'), set(0x22, '$7ffe'), set(0x33, '$3000'),
      set(0x99, '$8000'), set(0x99, '$C000'),
      get('$0300'), get('$7ffe'), get('$3000'),
      ...[3, 2, 1, 0, 0x0f, 0xfe].flatMap((n) => [set(n, n & 1 ? '$FE30' : '$FE3F'), get('$8000'), get('$9234'), get('$A101'), get('$BFFF')]),
      get('$C000'), get('$FF00'),
      get('$FC00'), get('$FD80'), get('$FE08'), get('$FE09'), get('$FE20'), get('$FE30'), get('$FEA0'), get('$FEE0'),
      ' JMP done'), [['basic', basic], ['disk_rom', disk], ['other_rom', other]]);
    c.finish();
    const of = (r: Uint8Array): number[] => [0, 0x1234, 0x2101, 0x3fff].map((a) => r[a % r.length]);
    c.records('the RAM', [0x11, 0x22, 0x33]);
    c.records('the ROMs by their number', [...of(basic), ...of(disk), ...of(other), 0xff, 0xff, 0xff, 0xff, ...of(basic), ...of(disk)], 3);
    c.records('the operating system\'s ROM', [0x78, 0xff], 27);
    c.records('where nothing answers, and the serial port', [0xff, 0xff, 0x02, 0x00, 0xfe, 0xfe, 0xfe, 0xfe], 29);
    return c;
  }],
  ['the longer cycles at the chips of 1 MHz', (make) => {
    // Runs of an instruction between two writes to the RAM, each of 4 cycles. The first cycle of the program's first run begins
    // in a known half of the 1 MHz clock's cycle, as a read of a 1 MHz chip ends with one.
    const RUNS: [string, number, number[]][] = [ // the instruction, its cycles, and those (from 0) at a 1 MHz chip
      ['LDA $FE40', 4, [3]], ['STA $FE61', 4, [3]], ['LDA $FC00', 4, [3]], ['LDA $FDFF', 4, [3]], ['LDA $FE00', 4, [3]], ['LDA $FEC0', 4, [3]], ['LDA $FE10', 4, [3]],
      ['LDA $FE20', 4, []], ['LDA $FE30', 4, []], ['LDA $FE80', 4, []], ['LDA $FEE0', 4, []], ['LDA $FEA0', 4, []], ['INC $FE61', 6, [3, 4, 5]], ['LDA $0300', 4, []],
    ];
    const c = make('bbc_micro', lines(
      ' LDA $FE40', ...RUNS.flatMap(([op], n) => [` LDX #${n + 1}`, ' STX $1000', ...Array(5).fill(` ${op}`), ' STX $1001']), ' JMP done'));
    // The ticks at which each marker is written.
    const m = c.s.machine;
    const a = new Uint32Array(32768);
    const at = (): number[] => { m.copyMemory(m.memSlot('ram'), a); return [a[0x1000], a[0x1001]]; };
    const seen: [number, number][] = [];
    let last = at();
    let begun = 0;
    for (let t = 1; t < 20000 && seen.length < RUNS.length; t++) {
      c.s.run(1);
      const now = at();
      if (now[0] !== last[0]) begun = t;
      if (now[1] !== last[1]) seen.push([begun, t]);
      last = now;
    }
    // A 1 MHz cycle ends in every second tick, and the power-on's first tick begins one.
    const want = RUNS.map(([, cycles, slow], n) => {
      let t = seen[n]?.[0] ?? 0;
      for (let k = 0; k < 5; k++) for (let i = 0; i < cycles; i++) t += !slow.includes(i) ? 1 : t % 2 === 0 ? 2 : 3;
      return t + 4;
    });
    RUNS.forEach(([op], n) => c.is(`the ticks of 5 times ${op}`, seen[n]?.[1] - seen[n]?.[0], want[n] - seen[n]?.[0]));
    return c;
  }],
  ['the user 6522\'s timer and interrupt', (make) => {
    // Timer 1 runs again and again through 9998 + 2 cycles of 1 MHz.
    const c = make('bbc_micro', lines(
      set(0x7f, '$FE6E'), set(0xc0, '$FE6E'), set(0x40, '$FE6B'), set(0x0e, '$FE64'), set(0x27, '$FE65'), set(0, '$10'), ' CLI', 'loop: LDA $10', ' CMP #8', ' BNE loop', ' JMP done',
      'irq: PHA', ' LDA $FE64', ' INC $10', ' PLA', ' RTI'));
    c.is('one each 10 ms', c.rises('user.irq', 9 * 10 * MS).slice(0, 8).map((t, k, all) => t - (all[k - 1] ?? t)), [0, ...Array(7).fill(10 * MS)]);
    c.finish();
    return c;
  }],
  ['the vertical sync pulse\'s interrupt', (make) => {
    const c = make('bbc_micro', lines(
      crtc(MODE4), set(0x04, '$FE4C'), set(0x7f, '$FE4E'), set(0x82, '$FE4E'), set(0, '$10'), ' CLI', 'loop: LDA $10', ' CMP #12', ' BNE loop', ' JMP done',
      'irq: INC $10', set(0x7f, '$FE4D'), ' RTI'));
    c.is('one each 312 lines of 64 us', c.rises('system.irq', 14 * FRAME).slice(2, 12).map((t, k, all) => t - (all[k - 1] ?? t)), [0, ...Array(9).fill(FRAME)]);
    return c;
  }],
  ['the keyboard, read key by key', (make) => {
    const c = make('bbc_micro(START = 1)', lines(
      set(0x0f, '$FE42'), set(0x03, '$FE40'), set(0x7f, '$FE43'), ' LDX #0', 'next: STX $FE4F', ' LDA $FE4F', ' JSR rec', ' INX', ' CPX #$80', ' BNE next', ' JMP done'));
    c.s.setInput('keys', KEYS_HELD.reduce((k, code) => k | (1n << BigInt((code >> 4) * 8 + (code & 15))), 0n));
    c.finish();
    // The bus holds the row in bits 6..4 and the column in bits 3..0.
    const held = (code: number): boolean => KEYS_HELD.some((k) => ((k & 15) << 4 | k >> 4) === code) || code === 0x06;
    c.records('bit 7 of each of 8 rows of 16 columns', Array.from({ length: 128 }, (_, code) => code | (held(code) ? 0x80 : 0)));
    return c;
  }],
  ['the keyboard\'s interrupt', (make) => {
    // CA2 rises as the counter comes to the column of a key; row 0 does not count.
    const c = make('bbc_micro', lines(
      set(0x0f, '$FE42'), set(0x0b, '$FE40'), set(0x04, '$FE4C'), set(0x7f, '$FE4D'),
      ...[1, 2, 3, 4].flatMap((n) => [set(n, '$1000'), ' JSR wait', set(0x7f, '$FE4D'), ' JSR wait', ' LDA $FE4D', ' AND #1', ' JSR rec']), ' JMP done',
      'wait: LDX #20', 'wait1: LDY #250', 'wait2: DEY', ' BNE wait2', ' DEX', ' BNE wait1', ' RTS'));
    [0n, 1n << 8n, 1n << 74n, 0n].forEach((keys, n) => { if (c.until(n + 1, 0x1000)) c.s.setInput('keys', keys); });
    c.finish();
    c.records('none, CTRL, cursor down, none', [0, 0, 1, 0]);
    return c;
  }],
  ['BREAK, which resets the processor and leaves the system 6522 as it is', (make) => {
    const c = make('bbc_micro', lines(get('$FE4E'), get('$FE6E'), set(0x81, '$FE4E'), set(0x81, '$FE6E'), ' INC $20', ' LDA $20', ' CMP #2', ' BEQ over', set(1, '$1000'), 'here: JMP here', 'over: JMP done'));
    c.until(1, 0x1000);
    c.s.setInput('keys', 1n << 80n);
    c.s.run(1000);
    c.is('the program while it is held', c.ram(0x20), [1]);
    c.records('the interrupts enabled at power-on', [0x80, 0x80]);
    c.s.setInput('keys', 0n);
    c.finish();
    c.records('and after BREAK', [0x81, 0x80]);
    return c;
  }],
  ['the joysticks', (make) => {
    const convert = (n: number): string[] => [set(n, '$FEC0'), get('$FEC0'), `wait${n}: BIT $FEC0`, ` BMI wait${n}`, get('$FEC0'), get('$FEC1'), get('$FEC2')];
    const c = make('bbc_micro', lines(set(0x0f, '$FE42'), ...[0, 1, 2, 3].flatMap(convert), get('$FE40'), ' JMP done'));
    c.s.setInput('joy1', 0b11001n); // up, right, fire
    c.s.setInput('joy2', 0b00100n); // left
    c.finish();
    const of = (n: number, level: number): number[] => [0x80 | n, 0x40 | ((level >> 14) << 4) | n, level >> 8, level & 0xf0];
    c.records('the levels', [...of(0, 0), ...of(1, 0xffff), ...of(2, 0xffff), ...of(3, 0x7fff)]);
    c.is('the fire buttons, bits 4 and 5 of port B', c.ram(RECORD + 16)[0] & 0x30, 0x20);
    return c;
  }],
  ['a pointer as the first joystick', (make) => {
    const c = make('bbc_micro', lines(crtc(MODE4), set(0x88, '$FE20'), set(0, '$1000'), ' JSR wait', set(0, '$FEC0'), ' JSR wait', get('$FEC1'), set(1, '$FEC0'), ' JSR wait', get('$FEC1'), ' JMP done',
      'wait: LDX #60', 'wait1: LDY #250', 'wait2: DEY', ' BNE wait2', ' DEX', ' BNE wait1', ' RTS'));
    c.s.setInput('point_x', 176n);
    c.s.setInput('point_y', 72n);
    c.finish();
    c.records('three quarters to the left and up', [0xc0, 0xc0]);
    return c;
  }],
  ['the time of a conversion, and its end\'s interrupt', (make) => {
    const c = make('bbc_micro', lines(set(0x7f, '$FE4E'), set(0x90, '$FE4E'), set(0, '$FE4C'), set(1, '$1000'), set(0, '$FEC0'), ' CLI', 'one: LDA $1001', ' BEQ one', set(2, '$1000'), set(8, '$FEC0'), 'two: LDA $1001', ' CMP #1', ' BEQ two', ' JMP done',
      'irq: LDA #$10', ' STA $FE4D', ' INC $1001', ' RTI'));
    const at = c.rises('system.irq', 20 * MS);
    c.finish();
    c.is('4 ms, then 10 ms', [Math.round(at[0] / MS), Math.round((at[1] - at[0]) / MS)], [4, 10]);
    return c;
  }],
  ...([['16 KiB', 0, 0x4000], ['8 KiB', 1, 0x6000], ['20 KiB', 2, 0x3000], ['10 KiB', 3, 0x5800]] as [string, number, number][]).map(([name, code, first]): [string, (make: Make) => Computer] => [
    `the picture's memory going round after its end: ${name}`, (make) => {
      // The RAM from 0x3000 on holds a sequence; the picture starts 24 bytes before the RAM's end.
      const c = make('bbc_micro', lines(
        set(0x0f, '$FE42'), set(0x04 | ((code & 1) << 3), '$FE40'), set(0x05 | ((code >> 1) << 3), '$FE40'),
        set(0, '$70'), set(0x30, '$71'), set(1, '$72'), ' LDY #0', 'fill: LDA $72', ' ASL', ' BCC no', ' EOR #$1D', 'no: STA $72', ' STA ($70),Y', ' INY', ' BNE fill', ' INC $71', ' BPL fill',
        crtc(MODE4.map((v, k) => (k === 12 ? 0x0f : k === 13 ? 0xfd : v))), WHITE, set(0x88, '$FE20'), ' JMP done'));
      c.finish();
      const p = c.picture();
      const ram = c.ram(0, 32768);
      const got: number[] = [];
      const want: number[] = [];
      for (let row = 0; row < 3; row++) for (let line = 0; line < 8; line++) for (let k = 0; k < 40; k++) {
        let byte = 0;
        for (let d = 0; d < 8; d++) byte = byte * 2 + (p.at(32 + (k * 8 + d) * 2, 16 + row * 8 + line) === 7 ? 1 : 0);
        got.push(byte);
        let at = 0x7fe8 + (row * 40 + k) * 8 + line;
        if (at >= 0x8000) at = at - 0x8000 + first;
        want.push(ram[at]);
      }
      const n = got.findIndex((b, k) => b !== want[k]);
      if (n >= 0) c.wrong.push(`byte ${n} is ${got[n]}, not ${want[n]}`);
      return c;
    }]),
  ['the cursor, of 1, 2 and 4 characters', (make) => {
    const c = make('bbc_micro', lines(' LDA #0', ' TAX', 'clear: STA $5800,X', ' INX', ' BNE clear', crtc(MODE4.map((v, k) => (k === 10 ? 2 : k === 11 ? 4 : k === 14 ? 0x0b : k === 15 ? 3 : v))), WHITE,
      set(0x88, '$FE20'), set(1, '$1000'), 'two: LDA $1001', ' BEQ two', set(0xc8, '$FE20'), set(2, '$1000'), 'four: LDA $1001', ' CMP #1', ' BEQ four', set(0xe8, '$FE20'), set(3, '$1000'), ' JMP done'));
    for (const [n, width] of [[1, 1], [2, 2], [3, 4]]) {
      if (!c.until(n, 0x1000)) break;
      const p = c.picture();
      const runs = [1, 2, 3, 4, 5].map((line) => Array.from({ length: 640 }, (_, x) => x).filter((x) => p.at(32 + x, 16 + line) === 7));
      c.is(`the dots lit of width ${width}, in lines 1 to 5`, runs.map((r) => (r.length === 0 ? [] : [r[0], r.length])), [[], [48, 16 * width], [48, 16 * width], [48, 16 * width], []]);
      if (n < 3) c.s.machine.writeMemory(c.s.machine.memSlot('ram'), Uint32Array.from(c.ram(0, 32768), (v, k) => (k === 0x1001 ? n : v)));
    }
    return c;
  }],
  ['a teletext page of two fields', (make) => {
    const page = PAGES.find(([name]) => name.startsWith('colours'))![1].codes;
    const c = make('bbc_micro', lines(crtc(MODE7), set(0x4b, '$FE20'),
      ...[0, 1, 2, 3].flatMap((k) => [` LDX #0`, `copy${k}: LDA page+${k * 256},X`, ` STA $${(0x7c00 + k * 256).toString(16)},X`, ' INX', ` BNE copy${k}`]), ' JMP done',
      'page:', ...Array.from({ length: ROWS }, (_, r) => `.byte ${page.slice(r * COLUMNS, (r + 1) * COLUMNS).join(', ')}`), '.fill 24, 32'));
    c.finish();
    c.s.run(4 * FRAME);
    const p = c.picture();
    c.is('the picture\'s size', [p.width, p.height], [528, 576]);
    // What the SAA5050 shows for the page by itself.
    const chip = new Session(SAA!, wasm);
    const put = (inputs: Record<string, number>): void => { for (const [k, v] of Object.entries(inputs)) chip.setInput(k, BigInt(v)); chip.run(1); };
    const failures: string[] = [];
    for (const crs of [0, 1]) {
      put({ dew: 1, lose: 0, crs, code: 32 });
      put({ dew: 0 });
      for (let line = 0; line < ROWS * 10; line++) {
        for (let k = 0; k < COLUMNS; k++) {
          put({ lose: 1, code: page[Math.floor(line / 10) * COLUMNS + k] });
          chip.machine.settle();
          const [dots, fg, bg] = ['dots', 'fg', 'bg'].map((n) => Number(chip.machine.signal(n)));
          for (let d = 0; d < 12; d++) {
            const want = (dots >> (11 - d)) & 1 ? fg : bg;
            const x = 24 + k * 12 + d;
            const y = 16 + line * 2 + crs;
            if (p.at(x, y) !== want) failures.push(`(${x}, ${y}) is ${p.at(x, y)}, not ${want}`);
          }
        }
        put({ lose: 0, code: 32 });
      }
    }
    if (failures.length > 0) c.wrong.push(`${failures.length} dots differ; the first: ${failures[0]}`);
    return c;
  }],
  ...([['one side', 1], ['two sides', 2]] as [string, number][]).map(([name, sides]): [string, (make: Make) => Computer] => [`a disk of ${name}, read by the non-maskable interrupt`, (make) => {
    const disk = Uint8Array.from({ length: 40 * 2560 * sides }, (_, k) => (k * 11 + (k >> 8) * 13 + (k >> 16)) & 0xff);
    const command = (...b: number[]): string => lines(...b.map((v, k) => lines(k === 0 ? 'x: LDA $FE80\n AND #$80\n BNE x'.replace(/x/g, `busy${serial++}`) : ` LDA #0`, set(v, k === 0 ? '$FE80' : '$FE81'), ' JSR short')));
    let serial = 0;
    const c = make(`bbc_micro(SIDES = ${sides})`, lines(
      set(1, '$FE82'), ' JSR short', set(0, '$FE82'), set(0, '$30'), set(0, '$31'), set(0x24, '$32'),
      command(0x35, 0x0d, 3, 8, 0xc8), command(0x3a, 0x17, 0xc1), command(0x3a, 0x23, 0x48), command(0x2c), ' JSR short', ' LDA $FE81',
      command(0x53, 5, 3, 0x22), 'wait: LDA $30', ' BEQ wait', ' JSR rec',
      command(0x3a, 0x23, 0x68), set(0, '$30'), command(0x53, 6, 0, 0x21), 'again: LDA $30', ' BEQ again', ' JSR rec', ' JMP done',
      'short: LDY #20', 'short1: DEY', ' BNE short1', ' RTS',
      'nmi: PHA', ' LDA $FE80', ' AND #4', ' BEQ over', ' LDA $FE84', ' STY $33', ' LDY #0', ' STA ($31),Y', ' LDY $33', ' INC $31', ' BNE same', ' INC $32', 'same: PLA', ' RTI',
      'over: LDA $FE81', ' ORA #$40', ' STA $30', ' PLA', ' RTI'), [['disk', disk]]);
    c.finish();
    c.records('the results, with 40 added: done, and done or not found', [0x40, sides === 2 ? 0x40 : 0x58]);
    const sector = (track: number, side: number, n: number, count: number): number[] => (side < sides ? [...disk.subarray(((track * sides + side) * 10 + n) * 256, ((track * sides + side) * 10 + n + count) * 256)] : []);
    c.is('track 5, sectors 3 and 4', c.ram(0x2400, 512), sector(5, 0, 3, 2));
    if (sides === 2) c.is('track 6 of the other side, sector 0', c.ram(0x2600, 256), sector(6, 1, 0, 1));
    return c;
  }]),
];

let SAA: Design | null = null;

export const bbcMicroWiring: Check = {
  id: 'bbc-micro-wiring',
  machine: 'bbc-micro',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(BBC_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    SAA = elaborate(sources.filter((s) => s.file.includes('saa5050')), 'saa5050');
    const designs = new Map<string, Design>();
    const make: Make = (root, source, media) => {
      if (!designs.has(root)) designs.set(root, elaborate(sources, root));
      return new Computer(designs.get(root)!, source, media);
    };
    const items = CASES.map(([id, run]): ItemResult => {
      const failures = run(make).wrong;
      return { id, passed: failures.length === 0 ? 1 : 0, total: 1, failures };
    });
    return { check: this.id, unit: 'case', items };
  },
};
