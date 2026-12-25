// UGM's own programs for the VideoBrain (machines/videobrain) in place of the computer's two ROMs, UGM's own cartridge, and
// the check that the machine shows what they mean and sounds as they mean.
//
// The first ROM starts a cartridge and has the interrupt's routine, which gives the picture chip a new background, final
// modifier and command at four lines of each picture; the second has the title's letters. The cartridge tries the
// memory, and then shows eight bars in the dark colours and, with the final modifier, the bright ones; the title, twice as
// large; 36 boxes for the keys, whose middles fill while they are held, column by column, and below them those of its
// trials, of which the fourth is a cartridge's own RAM, and of the four sticks' buttons; and four discs that go where the sticks
// do. The keys I, O, P and ; sound four tones of four levels.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { assembleF8 } from './f8-asm.ts';
import { FONT } from './neo-geo-pocket-rom.ts';

export const VIDEOBRAIN_FILES = ['machines/videobrain/videobrain.ugm', 'machines/f8/f8.ugm'];
const FRAME = 232 * 262;
const SAMPLES = 40e6 / 704; // in a second
const [WIDTH, HEIGHT, TOP] = [193, 241, 21];

// What is shown. A colour is red, green and blue in bits 0 to 2, and the strong ones have bit 4. A thing's bytes repeat along
// its line if it has `wide`.
type Thing = { x: number; y: number; bytes: number; lines: number; colour: number; place: number; wide?: boolean };
const TITLE = 'VIDEOBRAIN';
const SHAPES = 0x1700;
const CELLS = 0x0c00;
const BAR = [0xff, 0xff, 0xff, 0xff, 0xf0, 0xf0, 0xf0, 0xf0, 0xaa, 0xaa, 0xaa, 0xaa];
const DISC = [0x3c, 0x7e, 0xff, 0xff, 0xff, 0xff, 0x7e, 0x3c];
const SOLID = Array<number>(24).fill(0xff);
const DATA = [...BAR, ...DISC, ...SOLID];
const THINGS: Thing[] = [
  ...Array.from({ length: 8 }, (_, k) => ({ x: 24 * k, y: 26, bytes: 3, lines: 12, colour: k, place: SHAPES, wide: true })),
  { x: 8, y: 70, bytes: TITLE.length, lines: 8, colour: 0x17, place: 0x0010 },
  { x: 20, y: 100, bytes: 9, lines: 40, colour: 0x07, place: CELLS },
  ...[1, 2, 3, 6].map((c, k) => ({ x: 8 + 48 * k, y: 164, bytes: 1, lines: 8, colour: 0x10 | c, place: SHAPES + BAR.length })),
  { x: 120, y: 104, bytes: 3, lines: 24, colour: 0x05, place: SHAPES + BAR.length + DISC.length, wide: true },
  { x: 130, y: 112, bytes: 2, lines: 8, colour: 0x13, place: 0x0800 }, // the chip's own first 16 bytes
];
const STICKS = 10;
const LOWER = 48; // the bars' first line in the other list, whose order is the reverse
// From its line on (the next one has the colours): the background, the final modifier, and the command.
const BANDS = [
  { line: 258, background: 0x04, modifier: 0, command: 0x5c },
  { line: 44, background: 0x06, modifier: 0x10, command: 0x1c },
  { line: 64, background: 0x01, modifier: 0, command: 0x7d },
  { line: 90, background: 0x00, modifier: 0, command: 0xdc },
];
const REGISTERS = ((): number[] => {
  const r = Array<number>(144).fill(0xff);
  THINGS.forEach((t, k) => {
    r[k] = t.place & 255;
    r[0x10 + k] = t.place >> 8 | (t.colour & 1) << 7 | (t.colour & 2) << 5 | (t.colour & 4) << 3;
    r[0x20 + k] = t.bytes | (t.colour & 0x18) << 2 | (t.wide ? 0x80 : 0);
    r[0x30 + k] = t.lines;
    r[0x40 + k] = t.x;
    r[0x50 + k] = t.y;
    r[0x70 + k] = k;
    r[0x60 + 15 - k] = k < 8 ? LOWER : 0xff;
    r[0x80 + 15 - k] = k < 8 ? k : 0x80 | k;
  });
  return r;
})();
const lines = (bytes: number[]): string => bytes.map((b) => `        DEFB ${b}`).join('\n');

// r7: the band that comes next, four bytes each; r3 to r6: what it brings. The interrupt keeps A in r8, the status in J, and uses the
// other data counter.
const START = `
        DI
        CLR
        OUTS 0
        LI 0x80
        OUTS 1
        DCI 0x1000
        LM
        CI 0x56
        BNZ none
        LM
        CI 0x42
        BNZ none
        JMP 0x1002
none:   BR none

        ORG 0x0180
        LR 8,A
        LR J,W
        XDC
        DCI 0x08F5
        LR A,5
        ST
        DCI 0x08F2
        LR A,4
        ST
        DCI 0x08F7
        LR A,6
        ST
        DCI 0x08F0
        LR A,3
        ST
        LR A,7
        AI 4
        NI 15
        LR 7,A
        DCI bands
        ADC
        LM
        LR 3,A
        LM
        LR 4,A
        LM
        LR 5,A
        LM
        LR 6,A
        XDC
        LR W,J
        LR A,8
        EI
        POP
bands:
${lines(BANDS.flatMap((b, k) => [BANDS[(k + 1) % 4].line & 255, b.modifier, b.background, b.command]))}
`;

// The registers 16 to 24: of each column the held keys in bits 0 to 3, and in bit 4 the box below them.
const CARTRIDGE = `
        ORG 0x1000
        DEFB 0x56, 0x42
; The chip's registers, by both data counters.
        LI 144
        LR 0,A
        DCI table
        XDC
        DCI 0x0800
        XDC
copy:   LM
        XDC
        ST
        XDC
        DS 0
        BNZ copy

; The boxes, empty.
        DCI ${CELLS}
        LIS 5
        LR 1,A
boxes:  LI 0xFE
        LR 0,A
        PI nine
        LIS 6
        LR 2,A
sides:  LI 0x82
        DS 2
        BZ under
        LR 0,A
        PI nine
        BR sides
under:  LI 0xFE
        LR 0,A
        PI nine
        CLR
        LR 0,A
        PI nine
        DS 1
        BNZ boxes

        CLR
        LR 1,A
        LI 24
        LR IS,A
clear:  CLR
        LR S,A
        LR A,IS
        AI -1
        LR IS,A
        CI 15
        BNZ clear

; Bit 4 of the registers 16 to 19 says that a trial went well: the second ROM and the 2 KiB of the cartridge again,
        DCI 0x27FF
        LM
        CI 0xC3
        BNZ rams
        DCI 0x1FFF
        LM
        CI 0x3C
        BNZ rams
        LI 16
        LR IS,A
        PI good
; the 512 bytes of RAM from 0x0E00 on, again from 0x2E00 on,
rams:   LI 0x0E
        LR 10,A
        LI 0x2E
        LR 2,A
        PI trial
        BNZ own
        LI 17
        LR IS,A
        PI good
; and 512 bytes of the cartridge's RAM.
own:    LI 0x3A
        LR 10,A
        LI 0x3E
        LR 2,A
        PI trial
        BNZ count
        LI 19
        LR IS,A
        PI good

; A start after the first, which finds what it left in the RAM, gives the keys' boxes the other strength.
count:  DCI 0x0DF0
        LM
        CI 0xA5
        LM
        BZ again
        LI 0xFF
again:  INC
        NI 1
        LR 0,A
        DCI 0x0DF0
        LI 0xA5
        ST
        LR A,0
        ST
        SL 4
        SL 1
        SL 1
        AI ${THINGS[9].bytes}
        DCI 0x0829
        ST

; The interrupt, at 0x0180, whose bit 7 stands for the outer one.
        CLR
        LR 7,A
        LI ${BANDS[1].line}
        LR 3,A
        LI ${BANDS[0].modifier}
        LR 4,A
        LI ${BANDS[0].background}
        LR 5,A
        LI ${BANDS[0].command}
        LR 6,A
        LIS 1
        OUTS 12
        LI 0x80
        OUTS 13
        LIS 1
        OUTS 14
        DCI 0x08F0
        LI ${BANDS[0].line - 256}
        ST
        DCI 0x08F2
        LI ${BANDS[3].modifier}
        ST
        DCI 0x08F5
        LI ${BANDS[3].background}
        ST
        DCI 0x08F7
        LI ${BANDS[3].command}
        ST
        EI

; The sticks, below the last of the four lines: r0 the bit of port 0, r1 the axis.
loop:   PI last
        LI ${BANDS[3].command | 2}
        DCI 0x08F7
        ST
        CLR
        OUTS 1
        LR 1,A
        LIS 1
        LR 0,A
axis:   LR A,0
        OUTS 0
        LI 95
        LR 2,A
ends:   DS 2
        BNZ ends
        DCI 0x08F8
        LM
        LR 2,A
        LR A,1
        SR 1
        LR 10,A
        LR A,1
        NI 1
        SL 4
        AI ${0x40 + STICKS}
        AS 10
        LR 11,A
        LIS 8
        LR 10,A
        LR A,2
        CI 56
        BC least
        CI 120
        BC most
        LI 16
        BR put
most:   LI 32
        BR put
least:  CLR
put:    LR 2,A
        LR A,11
        CI ${0x4f}
        BNC down
        AI ${-0x40 - STICKS}
        DCI places
        ADC
        LM
        BR sum
down:   LI ${THINGS[STICKS].y}
sum:    AS 2
        LR DC,H
        ST
        LR A,1
        INC
        LR 1,A
        LR A,0
        SL 1
        LR 0,A
        BNZ axis
        LI 0x80
        OUTS 1
        CLR
        OUTS 0
        LI ${BANDS[3].command}
        DCI 0x08F7
        ST

; The buttons, r11, and the keys, of which the last column is chosen by the chip.
        PI last
        INS 1
        NI 15
        LR 11,A
        LI 16
        LR IS,A
        LIS 1
        LR 0,A
column: LR A,0
        OUTS 0
        INS 1
        LR 2,A
        PI put9
        LR A,IS
        INC
        LR IS,A
        LR A,0
        SL 1
        LR 0,A
        BNZ column
        OUTS 0
        DCI 0x08F7
        LI ${BANDS[3].command & ~0x10}
        ST
        INS 1
        LR 2,A
        PI put9
        DCI 0x08F7
        LI ${BANDS[3].command}
        ST
        LI 21
        LR IS,A
        LIS 4
        LR 0,A
button: LR A,S
        NI 15
        LR S,A
        LR A,11
        SL 4
        NI 16
        XS S
        LR S,A
        LR A,11
        SR 1
        LR 11,A
        LR A,IS
        INC
        LR IS,A
        DS 0
        BNZ button

; What the picture chip says of itself: the line that it kept, and what it was given.
        LI 18
        LR IS,A
        LR A,S
        NI 15
        LR S,A
        DCI 0x08F9
        LM
        CI ${BANDS[3].line}
        BNZ middle
        LM
        CI 0x80
        BNZ middle
        LM
        CI ${BANDS[3].line}
        BC middle
        LM
        CI 0xFF
        BNZ middle
        DCI 0x2B${(0x20 + 9 - 1).toString(16)}
        LM
        CI ${REGISTERS[0x20 + 8]}
        BNZ middle
        LI 18
        LR IS,A
        PI good

; The middles of the boxes: r0 the row's bit, r1 the lines, r2 the columns.
middle: DCI ${CELLS + 18}
        LIS 1
        LR 0,A
row:    LIS 3
        LR 1,A
three:  LI 16
        LR IS,A
        LIS 9
        LR 2,A
box:    LR A,S
        NS 0
        LI 0x82
        BZ empty
        LI 0xBA
empty:  ST
        LR A,IS
        INC
        LR IS,A
        DS 2
        BNZ box
        DS 1
        BNZ three
        LI 45
        ADC
        LR A,0
        SL 1
        LR 0,A
        CI 32
        BNZ row

; A tone for a key of the first column: r0 how long each level lasts.
        LI 16
        LR IS,A
        LR A,S
        NI 15
        BZ still
        LR 0,A
        SL 1
        SL 1
        AS 0
        LR 0,A
        LI 16
        LR 1,A
wave:   LIS 3
level:  LR 2,A
        OUTS 0
        LI 0x90
        OUTS 1
        LI 0x80
        OUTS 1
        LR A,0
hold:   AI -1
        BNZ hold
        LR A,2
        AI -1
        BC level
        DS 1
        BNZ wave
still:  JMP loop

; Waits for the beginning of the last of the four parts of the picture.
last:   LR K,P
within: LR A,7
        CI 0
        BZ within
until:  LR A,7
        CI 0
        BNZ until
        PK

; Stores r0 nine times.
nine:   LR K,P
        LIS 9
        LR 11,A
store:  LR A,0
        ST
        DS 11
        BNZ store
        PK

; Puts a 1 in bit 4 of the register that IS names.
good:   LR K,P
        LR A,S
        OI 16
        LR S,A
        PK

; Stores r2, the keys of a column, without the buttons.
put9:   LR K,P
        LR A,2
        XS 11
        NI 15
        LR 2,A
        LR A,S
        NI 16
        XS 2
        LR S,A
        PK

; Whether 512 bytes from page r10 on keep what they are given, and show it from page r2 on too: the zero flag.
trial:  LR K,P
        CLR
        LR 11,A
        LR DC,H
        LIS 2
        LR 1,A
        CLR
        LR 0,A
fill:   LR A,0
        AS 1
        ST
        DS 0
        BNZ fill
        DS 1
        BNZ fill
        LR A,2
        LR 10,A
        LR DC,H
        LIS 2
        LR 1,A
look:   LR A,0
        AS 1
        LR 2,A
        LM
        XS 2
        BNZ bad
        DS 0
        BNZ look
        DS 1
        BNZ look
bad:    PK

places: DEFB ${THINGS.slice(STICKS, STICKS + 4).map((t) => t.x).join(', ')}
table:
${lines(REGISTERS)}
        ORG ${SHAPES}
${lines(DATA)}
        ORG 0x17FF
        DEFB 0x3C
`;

export function videobrainRom1(): Uint8Array { return assembleF8(START, 2048).memory; }
export function videobrainRom2(): Uint8Array {
  const rom = new Uint8Array(2048);
  for (let y = 0; y < 8; y++) {
    [...TITLE].forEach((c, x) => { rom[0x10 + y * TITLE.length + x] = parseInt(FONT.substr(16 * (c.charCodeAt(0) - 32) + 2 * y, 2), 16); });
  }
  rom[0x7ff] = 0xc3;
  return rom;
}
export function videobrainCartridge(): Uint8Array { return assembleF8(CARTRIDGE, 2048, 0x1000).memory; }

// This file's own account of the picture. A stick's place is 0 (left, up), 1 or 2 on each axis.
type Shown = { keys: number[]; trials: number[]; buttons: number; sticks: [number, number][]; again: boolean };
const IDLE: Shown = { keys: [], trials: [0, 1, 2], buttons: 0, sticks: [[1, 1], [1, 1], [1, 1], [1, 1]], again: false };
const PRIMARY = [0xa00000, 0x00a000, 0x0000a0];
function rgb(colour: number): number {
  return [0, 1, 2].reduce((sum, b) => sum | (colour >> b & 1 ? (colour & 16 ? 0xff << 16 - 8 * b : PRIMARY[b]) : colour & 16 ? 0xc0 << 16 - 8 * b : 0), 0);
}
function meant(shown: Shown): Uint32Array {
  const picture = new Uint32Array(WIDTH * HEIGHT);
  const title = videobrainRom2();
  const boxes = (x: number, y: number): number => {
    const [column, row, u, v] = [x >> 3, y >> 3, x & 7, y & 7];
    const on = row < 4 ? shown.keys.includes(4 * column + row) : column < 5 ? shown.trials.includes(column) : shown.buttons >> (column - 5) & 1;
    return u < 7 && v < 7 && (u === 0 || u === 6 || v === 0 || v === 6 || (on && u > 1 && u < 5 && v > 1 && v < 5)) ? 1 : 0;
  };
  for (let y = 0; y < HEIGHT; y++) {
    const line = y + TOP;
    // What the interrupt changes is seen from the next line on.
    const band = BANDS[line <= 44 || line > 258 ? 0 : line <= 64 ? 1 : line <= 90 ? 2 : 3];
    const row = picture.subarray(y * WIDTH, (y + 1) * WIDTH);
    row.fill(rgb(band.background));
    const twice = band.command & 1;
    const order = [...THINGS.keys()];
    if ((band.command & 0x40) === 0) order.reverse();
    for (const k of order) {
      const t = THINGS[k];
      let [left, top] = [t.x, t.y];
      if (k >= STICKS && k < STICKS + 4) { left += 16 * shown.sticks[k - STICKS][0]; top += 16 * shown.sticks[k - STICKS][1]; }
      if ((band.command & 0x40) === 0) { if (k > 7) continue; top = LOWER; }
      const down = line - top >> twice;
      if (line < top || down >= t.lines) continue;
      for (let x = 0; x < 8 * t.bytes; x++) {
        let on: number;
        if (k < 8) on = BAR[down] >> (7 - (x & 7)) & 1;
        else if (k === 8) on = title[0x10 + down * t.bytes + (x >> 3)] >> (7 - (x & 7)) & 1;
        else if (k === 9) on = boxes(x, down);
        else if (k < 14) on = DISC[down] >> (7 - x) & 1;
        else on = k === 14 ? 1 : (THINGS[2 * down + (x >> 3)].place & 255) >> (7 - (x & 7)) & 1;
        const colour = k === 9 && shown.again ? t.colour | 16 : t.colour;
        for (let n = 0; n <= twice; n++) {
          const at = (left + x << twice) + n;
          if (at < WIDTH) row[at] = rgb((on ? colour : band.background) ^ band.modifier);
        }
      }
    }
  }
  return picture;
}

export const videobrainTestCard: Check = {
  id: 'videobrain-test-card',
  machine: 'videobrain',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = await Promise.all(VIDEOBRAIN_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const items: ItemResult[] = [];
    const judge = (id: string, failures: string[]): void => { items.push({ id, passed: failures.length === 0 ? 1 : 0, total: 1, failures: failures.slice(0, 3) }); };
    const began = (root: string): Session => {
      const s = new Session(elaborate(files, root), wasm);
      s.load('rom1', videobrainRom1());
      s.load('rom2', videobrainRom2());
      s.load('cartridge', videobrainCartridge());
      s.run(FRAME * 20);
      return s;
    };
    const differ = (s: Session, shown: Partial<Shown>): string[] => {
      const { rgba } = s.run(FRAME * 12).frames.at(-1)!;
      const out: string[] = [];
      meant({ ...IDLE, ...shown }).forEach((colour, at) => {
        const is = rgba[4 * at] << 16 | rgba[4 * at + 1] << 8 | rgba[4 * at + 2];
        if (is !== colour) out.push(`(${at % WIDTH}, ${Math.floor(at / WIDTH)}) is ${is.toString(16)}, not ${colour.toString(16)}`);
      });
      return out;
    };
    const s = began('videobrain');
    judge('the picture, with the lamps that the trials hold, and none for a cartridge\'s RAM', differ(s, {}));
    judge('the picture with a cartridge that has RAM', differ(began('videobrain(CARTRIDGE_RAM = 1)'), { trials: [0, 1, 2, 3] }));
    judge('silence', s.run(FRAME * 5).audio[0].channels[0].some((v) => Number(v) !== 0) ? ['it sounds'] : []);
    for (let key = 4; key < 36; key++) {
      s.setInput('keys', 1n << BigInt(key));
      judge(`the key ${key & 3} of column ${key >> 2}`, differ(s, { keys: [key] }));
    }
    s.setInput('keys', 1n << 5n | 1n << 10n | 1n << 32n);
    judge('three keys at once', differ(s, { keys: [5, 10, 32] }));
    s.setInput('keys', 0n);
    for (let n = 1; n <= 4; n++) {
      const wrong: string[] = [];
      const [up, down, left, right] = [1n, 2n, 4n, 8n];
      for (const [held, x, y] of [[up, 1, 0], [down, 1, 2], [left, 0, 1], [right, 2, 1], [up | right, 2, 0], [down | left, 0, 2]] as const) {
        s.setInput(`stick${n}`, held);
        const sticks = IDLE.sticks.map((at, k): [number, number] => (k === n - 1 ? [x, y] : at));
        wrong.push(...differ(s, { sticks }).map((d) => `${held}: ${d}`));
      }
      judge(`six ways to hold stick ${n}`, wrong);
      s.setInput(`stick${n}`, 16n);
      judge(`the button of stick ${n}`, differ(s, { buttons: 1 << n - 1 }));
      s.setInput(`stick${n}`, 0n);
    }
    judge('all of them let go', differ(s, {}));
    // By the instructions' clocks, of which 2 million make a second, a level lasts 78 and 24 for each of its rounds, 5 for the
    // key I and twice as many for each next one, and a wave 22 more. The middle one of the waves' lengths has no interrupt in it.
    for (const [key, name] of ['I', 'O', 'P', ';'].entries()) {
      s.setInput('keys', 1n << BigInt(key));
      const wrong = differ(s, { keys: [key] });
      const samples = s.run(FRAME * 20).audio[0].channels[0];
      const starts: number[] = [];
      const levels = new Set<number>();
      samples.forEach((v, k) => { levels.add(Number(v)); if (k > 0 && Number(samples[k - 1]) === 0 && Number(v) !== 0) starts.push(k); });
      const lengths = starts.slice(1).map((v, k) => v - starts[k]).sort((a, b) => a - b);
      const [length, clocks] = [lengths[lengths.length >> 1], 4 * (78 + 24 * (5 << key)) + 22];
      if (!(Math.abs(length - clocks / 2e6 * SAMPLES) <= 1)) wrong.push(`a wave has ${length} samples`);
      if ([...levels].sort((a, b) => a - b).join() !== '0,8192,16384,24576') wrong.push(`the levels are ${[...levels]}`);
      judge(`the tone of the key ${name}`, wrong);
      s.setInput('keys', 0n);
    }
    judge('the end of the tones', [...differ(s, {}), ...(s.run(FRAME * 5).audio[0].channels[0].some((v) => Number(v) !== 0) ? ['it sounds'] : [])]);
    s.setInput('master', 1n);
    s.run(FRAME);
    s.setInput('master', 0n);
    s.run(FRAME * 10);
    judge('the same after the key MASTER CONTROL, with the boxes in the other strength', differ(s, { again: true }));
    return { check: this.id, unit: 'part', items };
  },
};
