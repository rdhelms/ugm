// The wiring of the TRS-80 Color Computer and the Dragon 32 (machines/coco, root coco), and UGM's own start-up ROM and loader for them
// (checks/coco-roms.ts), on the WebAssembly tier (src/wasm.ts). The corpus is UGM's own, in two parts. The cases of the wiring are 6809
// programs in the place of the computer's ROM, assembled by checks/asm6809.ts: a program records what it reads in the RAM from $2000 on
// (`rec`), and goes to `done` when it has finished; each case states what the computers' memory map, memory controller, adapters and connections
// make of it, as machines/coco/coco.ugm states them. The cases of the start-up ROM give it a cartridge or a program, and state what the
// "Color Computer Technical Reference Manual" says of the routines, or what checks/coco-roms.ts says that the ROM does. An item is one
// case. The picture's dots are judged by checks/mc6847-chips.ts.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import type { Design } from '../src/ir.ts';
import { wasm } from '../src/wasm.ts';
import { image6809 } from './asm6809.ts';
import { COCO_FILES, cocoLoader, cocoRom, cocoRomAtA000 } from './coco-roms.ts';

const RECORD = 0x2000;
const DONE = 0x1fff;
const LINE = 114;
const SECOND = 1789773;
const DRAGON = 'coco(DRAGON = 1)';

const START = `
.org $B000
start:  ORCC #$50
        LDS #$1F00
        LDY #${RECORD}
        LDU #$FF00              ; adapter 0: port A reads and port B writes; adapter 1: the converter and the picture's mode
        CLR 1,U
        CLR 3,U
        CLR ,U
        LDA #$FF
        STA 2,U
        LDD #$3434
        STD $20,U
        CLR $21,U
        CLR $23,U
        LDA #$FE
        STA $20,U
        LDA #$FA
        STA $22,U
        LDA #$34
        STA 1,U
        STA 3,U
        STA $21,U
        STA $23,U
        CLR $20,U
        CLR $22,U
        BRA program
rec:    STA ,Y+
        RTS
done:   LDA #$A5
        STA ${DONE}
stop:   BRA stop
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
  ram(at: number, count = 1): number[] {
    const slot = this.s.machine.memSlot('ram');
    return Array.from({ length: count }, (_, k) => Number(this.s.machine.memValue(slot, at + k)));
  }
  signal(name: string): number {
    this.s.machine.settle();
    return Number(this.s.machine.signal(name));
  }
  // Runs until the byte of the RAM at `at` is `value`, looked at every 500 ticks.
  until(value: number, at: number, most = 2 * SECOND): boolean {
    for (let t = 0; t < most; t += 500) {
      if (this.ram(at)[0] === value) return true;
      this.s.run(500);
    }
    this.wrong.push(`$${at.toString(16)} did not become ${value}`);
    return false;
  }
  finish(): void { this.until(0xa5, DONE); }
  // The ticks at which a signal rises, of the next `count`.
  rises(name: string, count: number): number[] {
    const out: number[] = [];
    for (let t = 0, last = 1; t < count; t++) {
      this.s.run(1);
      const now = this.signal(name);
      if (now === 1 && last === 0) out.push(t);
      last = now;
    }
    return out;
  }
  is(what: string, got: unknown, want: unknown): void {
    if (JSON.stringify(got) !== JSON.stringify(want)) this.wrong.push(`${what}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`.slice(0, 400));
  }
  records(what: string, want: number[], at = 0): void { this.is(what, this.ram(RECORD + at, want.length), want); }
  // The text of the screen's lines that have any, in the MC6847's signs.
  text(): string[] {
    const codes = this.ram(0x400, 512);
    return Array.from({ length: 16 }, (_, y) => codes.slice(y * 32, y * 32 + 32).map((c) => String.fromCharCode(c >= 0x60 ? c - 0x40 : c < 0x20 ? c + 0x60 : c)).join('').trimEnd()).filter((l) => l !== '');
  }
  hold(...keys: number[]): void { this.s.setInput('keys', keys.reduce((k, n) => k | (1n << BigInt(n)), 0n)); }
}

const get = (...at: string[]): string => at.map((a) => ` LDA ${a}\n JSR rec`).join('\n');
const set = (value: number, at: string): string => ` LDA #${value}\n STA ${at}`;
// A write to an address that is a switch of the memory controller.
const switches = (...at: number[]): string => at.map((a) => ` STA ${a}`).join('\n');
const bytes = (size: number, seed: number): Uint8Array => Uint8Array.from({ length: size }, (_, k) => (k * 3 + (k >> 8) * 7 + seed) & 0xff);

type Make = (root: string, media: Media) => Computer;
// A computer with a program in the place of its ROM.
const wired = (make: Make, root: string, source: string, media: Media = []): Computer => {
  const labels = (['nmi', 'irq', 'firq'] as const).map((l) => (new RegExp(`^${l}:`, 'm').test(source) ? '' : `${l}: RTI\n`)).join('');
  const rom = image6809(`${START}${source}\n BRA stop2\nstop2: JMP done\n${labels}.org $8000\n .byte 1,2,3\n.org $A000\n .byte 4,5,6\n.org $BFF2\n .word 0,0,firq,irq,0,nmi,start`, 0x8000, 0x4000);
  return make(root, [['rom', rom], ['color_basic', rom.slice(0x2000)], ...media]);
};
// A computer that UGM's ROM starts.
const started = (make: Make, root: string, media: Media = []): Computer => make(root, [['rom', cocoRom()], ['color_basic', cocoRomAtA000()], ...media]);
const loaded = (make: Make, root: string, program: Uint8Array): Computer => started(make, root, [['cartridge', cocoLoader()], ['program', program]]);
const code = (address: number, source: string): number[] => {
  const all = [...image6809(`.org ${address}\n${source}`, address, 256)];
  return all.slice(0, 1 + Math.max(...all.map((b, k) => (b === 0 ? -1 : k))));
};
const word = (v: number): number[] => [v >> 8, v & 0xff];
// A block of a tape's file.
const block = (type: number, data: number[]): number[] => [0x55, 0x3c, type, data.length, ...data, [type, data.length, ...data].reduce((a, b) => a + b) & 0xff, 0x55];
const SAYS = ` LDA #$A5\n STA ${DONE}\nhere: BRA here`;

// The Color Computer's keys by the bits of `keys`, with their characters without and with SHIFT.
const KEY_CHARS: [number, number, number][] = [
  ...Array.from({ length: 27 }, (_, k): [number, number, number] => [k, 64 + k, k === 0 ? 0x13 : 64 + k]),
  [27, 0x5e, 0x5f], [28, 10, 0x5b], [29, 8, 0x15], [30, 9, 0x5d], [31, 32, 32],
  ...Array.from({ length: 9 }, (_, k): [number, number, number] => [33 + k, 49 + k, 33 + k]),
  [42, 58, 42], [43, 59, 43], [44, 44, 60], [45, 45, 61], [46, 46, 62], [47, 47, 63], [48, 13, 13], [49, 12, 0x5c], [50, 3, 3],
];
const SHIFT = 55;

const CASES: [string, (make: Make) => Computer][] = [
  ['the memory map: RAM, the ROMs, a cartridge, and the vectors', (make) => {
    const cartridge = bytes(0x4000, 5);
    const c = wired(make, 'coco', `${set(0x77, '$7FFF')}\n${set(0x12, '$8001')}\n${get('$7FFF', '$8000', '$8001', '$A000', '$A002', '$C000', '$FEFF', '$FFF2+12', '$FFFF')}`, [['cartridge', cartridge]]);
    c.finish();
    c.records('the bytes read', [0x77, 1, 2, 4, 6, cartridge[0], cartridge[0x3eff], 0xb0, 0]);
    return c;
  }],
  ['the RAM that the memory controller puts in the ROMs\' place, and its page at 0', (make) => {
    const c = wired(make, 'coco', `
        LDX #copied             ; a program in RAM, for the time without a ROM
        LDU #$1000
copy:   LDA ,X+
        STA ,U+
        CMPX #copied+128
        BNE copy
        JMP $1000
copied: STA $FFDD
        LDA #$31
        STA $4000
        STA $FFDF
        LDA #$32
        STA $C000
        LDA #$33
        STA $FEFF
        LDA $C000
        STA ,Y+
        LDA $FEFF
        STA ,Y+
        LDA $FFFF
        STA ,Y+
        STA $FFDE
        LDA $C000
        STA ,Y+
        STA $FFD5
        LDA $4000
        LDB $7EFF
        STA $FFD4
        STA ,Y+
        STB ,Y+
        LDA $4000
        STA ,Y+
        JMP done`);
    c.finish();
    const nothing = c.ram(RECORD + 3)[0];
    c.records('the bytes read', [0x32, 0x33, 0, nothing, 0x32, 0x33, 0x31]);
    c.is('the RAM at $C000', c.ram(0xc000)[0], 0x32);
    return c;
  }],
  ['the Dragon\'s 32 KiB, which repeat', (make) => {
    const c = wired(make, DRAGON, `
        STA $FFDD
        LDA #$44
        STA $4000
        STA $FFD5
        LDA $4000
        STA $FFD4
        JSR rec`);
    c.finish();
    c.records('the byte read', [0x44]);
    c.is('the upper half', c.ram(0xc000)[0], 0);
    return c;
  }],
  ['reads of nothing: the byte that was on the bus', (make) => {
    const c = wired(make, 'coco', ` LDX #$FF70\n LDA ,X\n LDB $FF70\n STD ,Y++`);
    c.finish();
    c.records('the first byte of the instruction after LDA ,X, and the byte at $FFFF', [0xf6, 0]);
    return c;
  }],
  ['the processor\'s cycle at each rate, for RAM and ROM', (make) => {
    const loop = (k: number): string => `t${k}: INC $1E00\n LDB #100\nl${k}: LDA $20\n DECB\n BNE l${k}\n INC $1E00\n`;
    const c = wired(make, 'coco', ` CLR $1E00\n${loop(0)}${switches(0xffd7)}\n${loop(1)}${switches(0xffd9)}\n${loop(2)}${switches(0xffd8, 0xffd6)}\n${loop(3)}`);
    const marks: number[] = [];
    for (let t = 0, last = 0; marks.length < 8 && t < 40000; t++) {
      c.s.run(1);
      const now = c.ram(0x1e00)[0];
      if (now !== last) marks.push(t);
      last = now;
    }
    const lengths = [0, 1, 2, 3].map((k) => marks[2 * k + 1] - marks[2 * k]);
    // INC's cycles: 7, of which 2 reach RAM; LDB 2; a round LDA 5 (1 of RAM), DECB 2, BNE 3.
    c.is('the ticks', lengths, [2 * 1009, 1009 + 100 + 2, 1009, 2 * 1009]);
    return c;
  }],
  ...([[0, 'the pixels and signs that the MC6847\'s own addresses give'], [1, 'the finer blocks that a mode of its own gives']] as const).map(([other, what]): [string, (make: Make) => Computer] =>
    [`the memory controller's address for the picture: ${what}`, (make) => {
      // The modes V and what the picture chip is set to (its pins AG, GM2-GM0), with the lines in each row and the bytes in each line.
      const modes: [v: number, pins: number, row: number, wide: number][] = other === 0
        ? [[0, 0x00, 12, 32], [1, 0x80, 3, 16], [2, 0xa0, 3, 32], [3, 0xb0, 2, 16], [4, 0xc0, 2, 32], [5, 0xd0, 1, 16], [6, 0xe0, 1, 32], [6, 0xf0, 1, 32]]
        : [[2, 0x00, 3, 32], [4, 0x00, 2, 32], [6, 0x00, 1, 32]];
      const c = make('coco', []);
      for (const [v, pins, row, wide] of modes) {
        const one = wired(make, 'coco', `${set(pins, '$FF22')}\n${switches(...[0, 1, 2].map((k) => 0xffc0 + 2 * k + ((v >> k) & 1)), 0xffc6, 0xffc9, 0xffdd)}`);
        one.finish();
        const end = one.rises('vdg.fs', 262 * LINE + 200)[0];
        one.s.run(0);
        const seen: number[] = [];
        for (let t = 0; t < 262 * LINE && seen.length < 192 * wide; t++) {
          if (one.signal('vdg.read') === 1) seen.push(one.signal('sam.video'));
          one.s.run(1);
        }
        // The first frame begins in the middle of a picture: only whole lines from the start of the next are compared.
        const from = seen.indexOf(0x400);
        const want = Array.from({ length: 192 * wide }, (_, k) => 0x400 + Math.floor(Math.floor(k / wide) / row) * wide + (k % wide));
        c.is(`mode ${v}, pins ${pins.toString(16)}`, [end !== undefined, from, seen.slice(from, from + 192 * wide).findIndex((a, k) => a !== want[k])], [true, 0, -1]);
      }
      return c;
    }]),
  ...(['coco', DRAGON] as const).map((root): [string, (make: Make) => Computer] => [`the lines and frames of the ${root === 'coco' ? 'Color Computer' : 'Dragon'}`, (make) => {
    const c = wired(make, root, '');
    c.finish();
    const lines = root === 'coco' ? 262 : 312;
    const frames = c.rises('vdg.fs', 3 * lines * LINE);
    c.is('the ticks from FS to FS', frames[1] - frames[0], lines * LINE);
    const rows = c.rises('pia0.ca1', lines * LINE);
    c.is('the lines', [rows.length, rows.slice(1).every((t, k) => t - rows[k] === LINE)], [lines, true]);
    return c;
  }]),
  ...(['coco', DRAGON] as const).map((root): [string, (make: Make) => Computer] => [`each key of the ${root === 'coco' ? 'Color Computer' : 'Dragon'}, by its row and column`, (make) => {
    const c = wired(make, root, `
        CLRA
again:  LDX #$1000
        LDB #$FE
        ORCC #1
one:    STB $FF02
        LDA $FF00
        STA ,X+
        ORCC #1
        ROLB
        CMPB #$FF
        BNE one
        INC $1100
        BRA again`);
    c.s.run(4000);
    const order = root === 'coco' ? [0, 1, 2, 3, 4, 5, 6] : [2, 3, 4, 5, 0, 1, 6];
    for (let k = 0; k < 56; k++) {
      c.hold(k);
      c.s.run(3000);
      const want = Array.from({ length: 8 }, (_, col) => (col === (k & 7) ? 0x7f & ~(1 << order[k >> 3]) : 0x7f));
      c.is(`key ${k}`, c.ram(0x1000, 8).map((b) => b & 0x7f), want);
    }
    return c;
  }]),
  ['the joysticks\' buttons, and their ways as the converter finds them', (make) => {
    // For each axis, the highest level of the converter that is not above the stick.
    const axis = (a: number, b: number): string => `
${set(a, '$FF01')}\n${set(b, '$FF03')}
        LDA #$FC
        STA $FF20
        TST $FF00
        BMI f${a}${b}
s${a}${b}: SUBA #4
        STA $FF20
        TST $FF00
        BPL s${a}${b}
f${a}${b}: JSR rec\n`;
    const c = wired(make, 'coco', `again: LDY #${RECORD}\n${axis(0x34, 0x34)}${axis(0x3c, 0x34)}${axis(0x34, 0x3c)}${axis(0x3c, 0x3c)}${set(0xff, '$FF02')}\n${get('$FF00')}\n JMP again`);
    const way = (what: string, joy1: number, joy2: number, want: number[], rows: number, at = [0, 0]): void => {
      c.s.setInput('joy1', BigInt(joy1));
      c.s.setInput('joy2', BigInt(joy2));
      c.s.setInput('point_x', BigInt(at[0]));
      c.s.setInput('point_y', BigInt(at[1]));
      c.s.run(40000);
      c.is(what, [...c.ram(RECORD, 4).map((v) => v >> 2), c.ram(RECORD + 4)[0] & 0x7f], [...want, rows]);
    };
    way('nothing held', 0, 0, [32, 32, 32, 32], 0x7f);
    way('the right one up and left', 0b00101, 0, [0, 0, 32, 32], 0x7f);
    way('the left one down and right, both buttons', 0b10000, 0b11010, [32, 32, 63, 63], 0x7c);
    way('a pointer', 0, 0, [16, 32, 32, 32], 0x7f, [96, 121]);
    way('a pointer at the picture\'s end', 0, 0, [63, 63, 32, 32], 0x7f, [319, 242]);
    return c;
  }],
  ['the sound: the converter while the adapters choose it, and the bit of its own', (make) => {
    const c = wired(make, 'coco', `
${set(0x3c, '$FF23')}\n${set(0x80, '$FF20')}\n JSR wait
${set(0x34, '$FF23')}\n${set(0x40, '$FF20')}\n JSR wait
${set(0x3c, '$FF23')}\n${set(2, '$FF22')}\n JSR wait\n JMP done\nwait: BSR idle\n INC $1E00\nidle: LDX #2000\nidle1: LEAX -1,X\n BNE idle1\n RTS`);
    const levels = [1, 2, 3].map((n) => {
      c.until(n, 0x1e00);
      return c.signal('heard');
    });
    c.is('the levels', levels, [32 * 64, 32 * 64, 32 * (32 + 127)]);
    return c;
  }],
  ['the interrupts of HS and FS, and of a cartridge\'s line', (make) => {
    const count = (media: Media): Computer => {
      const c = wired(make, 'coco', `
        CLR $1E00
        CLR $1E01
        CLR $1E02
${set(0x35, '$FF01')}\n${set(0x35, '$FF03')}\n${set(0x35, '$FF23')}
        TST $FF00
        TST $FF02
        TST $FF22
        ANDCC #$AF
wait:   LDA $1E01
        CMPA #3
        BNE wait
        ORCC #$50
        JMP done
irq:    TST $FF03
        BPL line
        INC $1E01
        TST $FF02
        CLR $1E00
        RTI
line:   INC $1E00
        TST $FF00
        RTI
firq:   INC $1E02
        PSHS A
        LDA #$34
        STA $FF23
        LDA $FF22
        PULS A
        RTI`, media);
      c.finish();
      return c;
    };
    const c = count([['cartridge', bytes(8192, 5)]]);
    c.is('the frames counted, and the cartridge\'s interrupt', c.ram(0x1e01, 2), [3, 1]);
    c.is('no cartridge, and one that begins with DK', [count([]).ram(0x1e02), count([['cartridge', Uint8Array.from([0x44, 0x4b, 0])]]).ram(0x1e02)], [[0], [0]]);
    // A line has 57 cycles and the interrupt takes 60 with its return: only the lines' interrupts that find the time are counted.
    return c;
  }],
  ['the parts of a cartridge of more than 16 KiB, and UGM\'s program port', (make) => {
    const big = Uint8Array.from({ length: 65536 }, (_, k) => (k >> 14) * 16 + (k & 15));
    const c = wired(make, 'coco', `${get('$C001')}\n${set(3, '$FF40')}\n${get('$C001')}\n${set(1, '$FF40')}\n${get('$FEFF', '$FF5F', '$FF5E', '$FF5F', '$FF5E', '$FF5F')}\n STA $FF5F\n${get('$FF5E')}`, [['cartridge', big], ['program', Uint8Array.from([7, 9])]]);
    c.finish();
    c.records('the bytes read', [1, 0x31, 0x1f, 1, 7, 1, 9, 0, 7]);
    return c;
  }],
  ['the reset button', (make) => {
    const c = wired(make, 'coco', ` INC $1D00\n STA $FFDD`);
    c.finish();
    c.s.setInput('reset_button', 1n);
    c.s.run(1000);
    c.is('the memory controller\'s switches', c.signal('sam.all_ram') + Number(c.s.machine.reg('sam.m')), 0);
    c.s.setInput('reset_button', 0n);
    c.s.run(4000);
    c.is('the starts', c.ram(0x1d00), [2]);
    return c;
  }],
  ['the start-up ROM with nothing in the port, and cartridges that start by the line and by DK', (make) => {
    const c = started(make, 'coco');
    c.s.run(SECOND / 2);
    c.is('the text', c.text(), ["UGM'S START-UP ROM", 'NO CARTRIDGE']);
    const line = started(make, DRAGON, [['cartridge', image6809(`.org $C000\n${SAYS}`, 0xc000, 8192)]]);
    line.finish();
    const dk = started(make, 'coco', [['cartridge', image6809(`.org $C000\n .byte $44,$4B\n${SAYS}`, 0xc000, 8192)]]);
    dk.finish();
    c.wrong.push(...line.wrong, ...dk.wrong);
    return c;
  }],
  ['programs: Disk BASIC\'s file in two blocks, Dragon DOS\'s, and tapes\'', (make) => {
    const main = code(0x3000, ` LDX $3E00\n STX $1D00\n${SAYS}`);
    const c = loaded(make, 'coco', Uint8Array.from([0, ...word(main.length), ...word(0x3000), ...main, 0, 0, 2, ...word(0x3e00), 0x12, 0x34, 0xff, 0, 0, ...word(0x3000)]));
    c.finish();
    c.is('the second block', c.ram(0x1d00, 2), [0x12, 0x34]);
    const plain = code(0x3003, SAYS);
    const dragon = loaded(make, DRAGON, Uint8Array.from([0x55, 2, ...word(0x3003), ...word(plain.length), ...word(0x3003), 0xaa, ...plain]));
    dragon.finish();
    const long = [...main, ...Array(0xe00 - main.length).fill(0), 0x56, 0x78];
    const parts = Array.from({ length: Math.ceil(long.length / 255) }, (_, k) => long.slice(k * 255, k * 255 + 255));
    const name = (type: number): number[] => [...Buffer.from('GAME    ')].concat([type, 0, 0, ...word(0x3000), ...word(0x3000)]);
    const lead = Array<number>(128).fill(0x55);
    const tape = loaded(make, 'coco', Uint8Array.from([...lead, ...block(0, name(2)), ...lead, ...parts.flatMap((p) => block(1, p)), ...block(0xff, [])]));
    tape.finish();
    c.is('the tape\'s last bytes', tape.ram(0x1d00, 2), [0x56, 0x78]);
    const basic = loaded(make, 'coco', Uint8Array.from([...lead, ...block(0, name(0)), ...lead, ...block(1, [0, 0]), ...block(0xff, [])]));
    basic.s.run(SECOND / 2);
    c.is('a program in BASIC', basic.text(), ['A PROGRAM IN BASIC NEEDS', "THE COMPUTER'S OWN ROM"]);
    c.wrong.push(...dragon.wrong, ...tape.wrong);
    return c;
  }],
  ...(['coco', DRAGON] as const).map((root): [string, (make: Make) => Computer] => [`POLCAT on the ${root === 'coco' ? 'Color Computer' : 'Dragon'}: each key's character, once, and with SHIFT`, (make) => {
    const c = started(make, root, [['cartridge', image6809(`.org $C000\n ANDCC #$AF\nmore: JSR [$A000]\n BEQ more\n STA $1D00\n INC $1D01\n BRA more`, 0xc000, 8192)]]);
    c.s.run(SECOND / 8);
    let count = 0;
    const press = (keys: number[], want: number): void => {
      if (keys.length > 1) c.hold(SHIFT);
      c.s.run(8000);
      c.hold(...keys);
      c.s.run(12000);
      c.is(`keys ${keys.join(' ')}`, c.ram(0x1d00, 2), [want, ++count & 0xff]);
      c.hold();
      c.s.run(8000);
    };
    for (const [key, plain, shifted] of KEY_CHARS) {
      press([key], plain);
      press([key, SHIFT], shifted);
    }
    return c;
  }]),
  ['CHROUT, JOYIN and the frames\' counter, with a program that ends', (make) => {
    const text = [...'ONE'].map((ch) => ` LDA #${ch.charCodeAt(0)}\n JSR [$A002]`).join('\n');
    const c = loaded(make, 'coco', Uint8Array.from((() => {
      const main = code(0x3000, `
        LDB #15
down:   LDA #13
        JSR [$A002]
        DECB
        BNE down
${text}
        LDA #8
        JSR [$A002]
        LDA #97
        JSR [$A002]
        LDX $0112
wait:   LDD $0112
        SUBD #20
        CMPD #0
        BLT wait
        JSR [$A00A]
        RTS`);
      return [0, ...word(main.length), ...word(0x3000), ...main, 0xff, 0, 0, ...word(0x3000)];
    })()));
    c.s.setInput('joy1', 0b01001n);
    c.s.run(SECOND);
    c.is('the text', c.text(), ['ONa', 'THE PROGRAM HAS ENDED']);
    c.is('the joysticks', c.ram(0x15a, 4), [63, 0, 32, 32]);
    return c;
  }],
  ['BLKIN: the blocks of a tape\'s file after the program that the loader has started', (make) => {
    const main = code(0x3000, `
        LDX #$3800
        STX $7E
        JSR [$A004]
        JSR [$A006]
        BNE bad
        LDD $7C
        STD $1D00
        LDX #$3900
        STX $7E
        JSR [$A006]
        BEQ bad
${SAYS}
bad:    BRA bad`);
    const name = [...Buffer.from('GAME    '), 2, 0, 0, ...word(0x3000), ...word(0x3000)];
    const c = loaded(make, 'coco', Uint8Array.from([0x55, 0x55, ...block(0, name), ...block(1, main), ...block(0xff, []), ...block(1, [9, 8, 7]), 0x3c, 1, 1, 5, 0]));
    c.finish();
    c.is('its type, its length and its bytes', [...c.ram(0x1d00, 2), ...c.ram(0x3800, 3)], [1, 3, 9, 8, 7]);
    return c;
  }],
];

export const cocoWiring: Check = {
  id: 'coco-wiring',
  machine: 'coco',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(COCO_FILES.map(async (f) => ({ file: f, text: await env.text(f) })));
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
