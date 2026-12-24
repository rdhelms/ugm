// UGM's test card for the CreatiVision (machines/creativision, root creativision): a program in the place of the console's
// start-up program and a cartridge of 8 KiB with the letters, both of UGM's own, which this file assembles
// (test/asm6502.ts). It tries every byte of the RAM, shows a title and the 16 colours, and in each frame reads the four
// columns of the two controllers: each of the 32 lines that a column can pull down has a lamp. The left controller's
// button 1 sounds a tone, and the console's Reset key counts how often it was pressed.
//
// The check runs the card from power-on on the WebAssembly tier (src/wasm.ts) and judges, with a picture of 313 lines:
// - each part of the picture: every dot, as this file's own drawing gives it, in the colours that
//   machines/tms9918/tms9918.ugm states;
// - each direction of both sticks, each button and each key, held alone: the lamps lit are the lines that CONTROLLERS
//   gives for it, and the tone sounds, within 1 Hz, or nothing does;
// - the Reset key: one press counts one;
// - the frames in a second, with PAL = 1 and with PAL = 0;
// - the cartridge alone (creativision_cartridge) with a file of each size: what it gives at each address tried.
// The memory, the lines of the keys and the cartridges are those of MAME's crvision.cpp and bus/crvision/rom.cpp.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { assemble, image } from '../test/asm6502.ts';
import { FONT } from './neo-geo-pocket-rom.ts';

export const CREATIVISION_FILES = ['creativision/creativision.ugm', 'mos6502/mos6502.ugm', 'tms9918/tms9918.ugm', 'sn76489/sn76489.ugm', 'mos6520/mos6520.ugm'].map((f) => `machines/${f}`);
const HZ = 3579545;
const FRAME = 228 * 313; // ticks
const PERIOD = 142; // of the tone: 2 000 000 / 32 / 142 Hz, about 440

const [OFF, ON, BAR] = [0x00, 0x08, 0x80]; // the codes of a dark lamp, a lit one, and a solid cell of the first colour
const [WHITE, BLACK, BACKDROP] = [15, 1, 4];
const TEXTS: [row: number, column: number, text: string][] = [
  [1, 9, 'UGM TEST CARD'], [2, 10, 'CREATIVISION'], [8, 9, 'EVERY BYTE OK'], [11, 3, 'LEFT STICK'], [13, 3, 'LEFT KEYS'], [15, 3, 'RIGHT STICK'], [17, 3, 'RIGHT KEYS'], [20, 3, 'RESET KEY PRESSED'],
];
const MEMORY_WRONG = 'MEMORY  WRONG'; // in the place of EVERY BYTE OK
const COUNT = 32 * 20 + 22;
const lampRow = (column: number): number => 11 + 2 * column;
const LAMPS = 16; // the first lamp's column: line 7's

// What pulls each line down, by the columns that bits 0 to 3 of port A choose: MAME gives each key as one of six groups
// (0 to 5) and a line, and pulls down both the line and the one of its group's number.
type Held = { name: string; input: 'stick1' | 'stick2' | 'keys'; bits: number; column: number; lines: number[] };
const DIRECTIONS: [name: string, bits: number, group: number, line: number][] = [
  ['down', 2, 1, 1], ['down and right', 10, 1, 0], ['right', 8, 2, 2], ['up and right', 9, 2, 6], ['up', 1, 3, 3], ['up and left', 5, 3, 4], ['left', 4, 5, 5], ['down and left', 6, 5, 6],
];
const GROUPS: [column: number, keys: string][] = [ // by group, the keys of lines 0 to 6; "." for none, "<" the arrow to the left, "=" RETURN
  [1, '.FG<ASD ..BZXCV ...WERT ....Q45 .....26 ......3'], [3, '.UY=POI ..7:098 ...LKJH ....;,M ...../N .......'],
];
const KEYS = 'FG<ASDBZXCVWERTQ45263UY=POI7:098LKJH;,M/N.'; // the order of the description's input
const CONTROLLERS: Held[] = [
  ...([['stick1', 0], ['stick2', 2]] as const).flatMap(([input, column]) => [
    ...DIRECTIONS.map(([name, bits, group, line]) => ({ name: `${input}: ${name}`, input, bits, column, lines: [group, line] })),
    { name: `${input}: button 1`, input, bits: 16, column: column + 1, lines: [7] }, { name: `${input}: button 2`, input, bits: 32, column, lines: [7] },
  ]),
  ...GROUPS.flatMap(([column, groups]) => groups.split(' ').flatMap((lines, group) => [...lines].flatMap((key, line): Held[] => {
    const stop = column === 3 && group === 5 && line === 6; // the full stop, whose mark is the one for none
    const bit = stop ? 41 : KEYS.indexOf(key);
    return key === '.' && !stop ? [] : [{ name: `key ${key}`, input: 'keys', bits: 2 ** bit, column, lines: [group, line] }];
  }))),
  { name: 'key 1', input: 'keys', bits: 2 ** 42, column: 0, lines: [2, 3] }, { name: 'the space', input: 'keys', bits: 2 ** 43, column: 2, lines: [2, 3] },
  { name: 'key -', input: 'keys', bits: 2 ** 44, column: 3, lines: [7] }, { name: 'the arrow to the right', input: 'keys', bits: 2 ** 45, column: 2, lines: [7] },
  { name: 'SHIFT', input: 'keys', bits: 2 ** 46, column: 1, lines: [7] }, { name: 'CTRL', input: 'keys', bits: 2 ** 47, column: 0, lines: [7] },
];

const LAMP_ROWS = [0x3c, 0x7e, 0xff, 0xff, 0xff, 0xff, 0x7e, 0x3c];
const letter = (code: number): number[] => Array.from({ length: 8 }, (_, y) => { const at = 16 * (code - 32) + 2 * y; return parseInt(FONT.slice(at, at + 2), 16); });
const pattern = (code: number): number[] => (code >= BAR ? new Array<number>(8).fill(0xff) : code === OFF || code === ON ? LAMP_ROWS : code >= 0x20 ? letter(code) : new Array<number>(8).fill(0));
// Each group of 8 codes' colours: the pattern's in bits 7..4, the ground's in bits 3..0.
const COLOURS = Array.from({ length: 32 }, (_, g) => (g >= BAR >> 3 ? ((g - (BAR >> 3)) << 4) | BLACK : g === OFF >> 3 ? (5 << 4) | BLACK : g === ON >> 3 ? (3 << 4) | BLACK : WHITE << 4));

function names(): number[] {
  const out = new Array<number>(768).fill(0x20);
  TEXTS.forEach(([row, column, text]) => [...text].forEach((c, k) => { out[32 * row + column + k] = c.charCodeAt(0); }));
  for (const row of [4, 5, 6]) for (let k = 0; k < 32; k++) out[32 * row + k] = BAR + 8 * (k >> 1);
  for (let column = 0; column < 4; column++) for (let k = 0; k < 8; k++) out[32 * lampRow(column) + LAMPS + k] = OFF;
  out[COUNT] = 0x30;
  return out;
}

const list = (bytes: number[]): string => Array.from({ length: Math.ceil(bytes.length / 16) }, (_, k) => `        .byte ${bytes.slice(16 * k, 16 * k + 16).join(', ')}`).join('\n');
// The cartridge: the patterns, the names of the picture's cells and the colours.
const [PATTERNS, NAMES, COLOUR_TABLE] = [0x8000, 0xa800, 0xab00]; // the second and third at the cartridge's other place
export function creativisionCartridge(): Uint8Array {
  const out = new Uint8Array(8192);
  out.set(Array.from({ length: 256 }, (_, c) => pattern(c)).flat(), 0);
  out.set(names(), NAMES & 0x1fff);
  out.set(COLOURS, COLOUR_TABLE & 0x1fff);
  return out;
}

const PROGRAM = `
from    = $00               ; two bytes: where a copy reads
pages   = $02
wrong   = $03
frames  = $04
seen    = $05               ; the frame drawn last
resets  = $06
line    = $07
PA      = $1000
CRA     = $1001
PB      = $1002
CRB     = $1003
        .org $F800
start:  SEI
        CLD
        LDX #$FF
        TXS
        LDA #0              ; every byte of the RAM but the first four takes two values that differ from its neighbours'
        STA from
        STA wrong
        LDX #0
        STX pages
pass:   LDY #4
        LDA #0
        STA from+1
fill:   TYA
        EOR from+1
        EOR pages
        STA (from),Y
        INY
        BNE fill
        INC from+1
        LDA from+1
        CMP #4
        BNE fill
        LDY #4
        LDA #0
        STA from+1
try:    TYA
        EOR from+1
        EOR pages
        EOR (from),Y
        ORA wrong
        STA wrong
        INY
        BNE try
        INC from+1
        LDA from+1
        CMP #4
        BNE try
        LDA pages
        EOR #$FF
        STA pages
        BNE pass

        LDX #0              ; the video chip's registers, the picture off
        LDY #$80
regs:   LDA registers,X
        STA $3001
        STY $3001
        INY
        INX
        CPX #8
        BNE regs
        LDA #0              ; the patterns to 0000h, the names to 1800h, the colours to 2000h
        LDX #$40
        JSR to
        LDA #${PATTERNS >> 8}
        LDX #8
        JSR copy
        LDA #0
        LDX #$58
        JSR to
        LDA #${NAMES >> 8}
        LDX #3
        JSR copy
        LDA #0
        LDX #$60
        JSR to
        LDY #0
colour: LDA $${COLOUR_TABLE.toString(16)},Y
        STA $3000
        INY
        CPY #32
        BNE colour
        LDA #0
        LDX #$5B
        JSR to
        LDA #208
        STA $3000
        LDA wrong
        BEQ memory
        LDA #<${0x5800 + 32 * TEXTS[2][0] + TEXTS[2][1]}
        LDX #>${0x5800 + 32 * TEXTS[2][0] + TEXTS[2][1]}
        JSR to
        LDX #0
bad:    LDA badly,X
        STA $3000
        INX
        CPX #${MEMORY_WRONG.length}
        BNE bad
memory: LDA #0
        STA frames
        STA seen
        STA resets
        STA CRA             ; the adapter: port A's bits 0 to 3 out
        LDA #$0F
        STA PA
        LDA #$04
        STA CRA
        LDX #0              ; every channel of the sound generator silent, and the first one's period
quiet:  LDA sounds,X
        JSR sound
        INX
        CPX #6
        BNE quiet
        LDA $2001
        LDA #$E0            ; the picture on, with an interrupt a frame
        STA $3001
        LDA #$81
        STA $3001
        CLI

frame:  LDA frames
        CMP seen
        BEQ frame
        STA seen
        LDA #0              ; port B in
        STA CRB
        STA PB
        LDA #$04
        STA CRB
        LDX #0
column: LDA choices,X
        STA PA
        LDA PB
        STA line
        LDA lows,X          ; the lamps' place
        STA $3001
        LDA highs,X
        STA $3001
        LDY #8
light:  LDA #${ON}
        ASL line
        BCC lit
        LDA #${OFF}
lit:    STA $3000
        DEY
        BNE light
        INX
        CPX #4
        BNE column
        LDA #<${0x5800 + COUNT}
        LDX #>${0x5800 + COUNT}
        JSR to
        LDA resets
        ORA #$30
        STA $3000
        LDA #$0D            ; the tone while the left controller's button 1 is held
        STA PA
        LDA PB
        ASL A
        LDA #$90
        BCC loud
        LDA #$9F
loud:   JSR sound
        JMP frame

; A to the sound generator, once it has taken the last byte: port B out.
sound:  PHA
        LDA #0
        STA CRB
        LDA #$FF
        STA PB
        LDA #$06            ; the generator's ready line rises: bit 7
        STA CRB
        LDA PB
        PLA
        STA PB
ready:  LDA CRB
        BPL ready
        RTS

; The next byte written to 3000h goes to X:A less 4000h of the video memory.
to:     STA $3001
        STX $3001
        RTS

; X pages of 256 bytes from A00h on to the video chip.
copy:   STA from+1
        LDY #0
        STY from
byte:   LDA (from),Y
        STA $3000
        INY
        BNE byte
        INC from+1
        DEX
        BNE byte
        RTS

irq:    PHA
        LDA $2001
        INC frames
        PLA
        RTI
nmi:    INC resets
        RTI

registers: .byte $00, $82, $06, $80, $00, $36, $07, ${(WHITE << 4) | BACKDROP}
sounds: .byte $9F, $BF, $DF, $FF, ${0x80 | (PERIOD & 15)}, ${PERIOD >> 4}
choices: .byte $0E, $0D, $0B, $07
lows:   .byte ${[0, 1, 2, 3].map((c) => (32 * lampRow(c) + LAMPS) & 0xff).join(', ')}
highs:  .byte ${[0, 1, 2, 3].map((c) => (0x5800 + 32 * lampRow(c)) >> 8).join(', ')}
badly:  .byte ${[...MEMORY_WRONG].map((c) => c.charCodeAt(0)).join(', ')}
        .org $FFFA
        .word nmi, start, irq
`;

export function creativisionBios(): Uint8Array {
  return image(assemble(PROGRAM), 0xf800, 0x10000);
}

const COLOUR = [0x000000, 0x000000, 0x21c842, 0x5edc78, 0x5455ed, 0x7d76fc, 0xd4524d, 0x42ebf5, 0xfc5554, 0xff7978, 0xd4c154, 0xe6ce80, 0x21b03b, 0xc95bba, 0xcccccc, 0xffffff];
const [WIDTH, HEIGHT] = [256, 192];

// The picture that the card means, each dot a colour, with what is held, or nothing, and the Reset key's presses.
function drawing(held: Held | null, resets: number): Uint32Array {
  const shown = names();
  if (held) for (const line of held.lines) shown[32 * lampRow(held.column) + LAMPS + 7 - line] = ON;
  shown[COUNT] = 0x30 + resets;
  const out = new Uint32Array(WIDTH * HEIGHT);
  shown.forEach((code, n) => pattern(code).forEach((bits, y) => {
    for (let x = 0; x < 8; x++) out[((n >> 5) * 8 + y) * WIDTH + (n & 31) * 8 + x] = COLOUR[((bits >> (7 - x)) & 1 ? COLOURS[code >> 3] >> 4 : COLOURS[code >> 3] & 15) || BACKDROP];
  }));
  return out;
}

// The cartridge alone: the file's byte k is mixed(k). For each size, places of the memory and of the file (-1: none).
const mixed = (k: number): number => (k * 0x35 + (k >> 8) * 0x1d + (k >> 13)) & 0xff;
const CARTRIDGES: [bytes: number, trials: [at: number, place: number][]][] = [
  [4096, [[0x4000, -1], [0x8000, -1], [0x9000, 0], [0x9fff, 0xfff], [0xa000, -1], [0xb123, 0x123]]],
  [6144, [[0x8000, 0x1000], [0x8900, 0x1100], [0x9000, 0], [0xa7ff, 0x17ff], [0xb000, 0], [0x4000, -1]]],
  [8192, [[0x7fff, -1], [0x8000, 0], [0x9fff, 0x1fff], [0xa000, 0], [0xbfff, 0x1fff]]],
  [10240, [[0x4000, 0x2000], [0x47ff, 0x27ff], [0x4800, 0x2000], [0x8000, 0], [0xb000, 0x1000]]],
  [12288, [[0x4000, 0x2000], [0x4fff, 0x2fff], [0x5001, 0x2001], [0x8000, 0], [0xb000, 0x1000]]],
  [16384, [[0x4000, -1], [0x8000, 0x2000], [0x9fff, 0x3fff], [0xa000, 0], [0xbfff, 0x1fff]]],
  [18432, [[0x4000, 0x4000], [0x47ff, 0x47ff], [0x7800, 0x4000], [0x8000, 0x2000], [0xa000, 0]]],
];

export const creativisionTestCard: Check = {
  id: 'creativision-test-card',
  machine: 'creativision',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = await Promise.all(CREATIVISION_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const items: ItemResult[] = [];
    const judge = (id: string, failures: string[]): void => { items.push({ id, passed: failures.length === 0 ? 1 : 0, total: 1, failures: failures.slice(0, 3) }); };
    const start = (root: string): Session => {
      const s = new Session(elaborate(files, root), wasm);
      s.load('bios', creativisionBios());
      s.load('cartridge', creativisionCartridge());
      return s;
    };
    const s = start('creativision');
    const picture = (frame: { rgba: Uint8Array | Uint8ClampedArray }): Uint32Array => Uint32Array.from({ length: WIDTH * HEIGHT }, (_, k) => (frame.rgba[4 * k] << 16) | (frame.rgba[4 * k + 1] << 8) | frame.rgba[4 * k + 2]);
    const differ = (got: Uint32Array, want: Uint32Array, first = 0, end = 24): string[] => {
      const out: string[] = [];
      for (let k = 8 * first * WIDTH; k < 8 * end * WIDTH; k++) if (got[k] !== want[k]) out.push(`(${k % WIDTH}, ${Math.floor(k / WIDTH)}) is ${got[k].toString(16)}, not ${want[k].toString(16)}`);
      return out;
    };
    const untouched = picture(s.run(16 * FRAME).frames.at(-1)!);
    const PARTS: [string, number, number][] = [['the title', 0, 4], ['the 16 colours', 4, 7], ['every byte of the RAM', 7, 10], ['the lamps, untouched', 10, 19], ['the count of the Reset key', 19, 24]];
    for (const [name, first, end] of PARTS) judge(name, differ(untouched, drawing(null, 0), first, end));

    // The rising crossings of the samples' middle, over the time from the first to the last.
    const tone = (samples: number[]): number => {
      const middle = (Math.max(...samples) + Math.min(...samples)) / 2;
      const rises = samples.flatMap((v, i) => (i > 0 && samples[i - 1] < middle && v >= middle ? [i] : []));
      return rises.length > 1 ? ((rises.length - 1) * 125000) / (rises.at(-1)! - rises[0]) : 0;
    };
    for (const held of CONTROLLERS) {
      s.setInput(held.input, BigInt(held.bits));
      s.run(3 * FRAME);
      const ran = s.run(6 * FRAME);
      s.setInput(held.input, 0n);
      const wrong = differ(picture(ran.frames.at(-1)!), drawing(held, 0));
      const hz = tone(Array.from(ran.audio[0].channels[0], Number).slice(0, 12000));
      const want = held.column === 1 && held.lines[0] === 7 ? 2000000 / 32 / PERIOD : 0;
      if (Math.abs(hz - want) > 1) wrong.push(`${hz.toFixed(2)} Hz, not ${want.toFixed(2)}`);
      judge(held.name, wrong);
    }
    s.setInput('stick1', 64n);
    s.run(5 * FRAME);
    s.setInput('stick1', 0n);
    judge('the Reset key', differ(picture(s.run(3 * FRAME).frames.at(-1)!), drawing(null, 1)));

    for (const [pal, lines] of [[1, 313], [0, 262]]) {
      const frames = start(`creativision(PAL = ${pal})`).run(HZ).frames.length;
      judge(`the frames in a second with PAL = ${pal}`, Math.abs(frames - HZ / 228 / lines) <= 1 ? [] : [`${frames}, not ${(HZ / 228 / lines).toFixed(2)}`]);
    }

    const alone = elaborate(files, 'creativision_cartridge');
    for (const [bytes, trials] of CARTRIDGES) {
      const { machine: m } = new Session(alone, wasm);
      m.writeMemory(m.memSlot('rom'), Uint32Array.from({ length: bytes }, (_, k) => mixed(k)));
      m.setReg('rom_length', BigInt(bytes));
      judge(`the cartridge: ${bytes} bytes`, trials.flatMap(([place, from]) => {
        m.setInput('at', BigInt(place));
        m.settle();
        const [got, want] = [Number(m.signal('dout')), from < 0 ? 0xff : mixed(from)];
        return got === want ? [] : [`${place.toString(16)}h gives ${got.toString(16)}h, not ${want.toString(16)}h`];
      }));
    }
    return { check: this.id, unit: 'part', items };
  },
};
