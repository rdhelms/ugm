// UGM's own cartridge for the Interton VC 4000 (machines/vc4000), and the check that the machine shows what the cartridge
// means and sounds as it means.
//
// As it starts, the cartridge tries the console's memory, its own, what the 2636 tells of the picture's end and of the
// objects, and the interrupts. Then it shows four objects of the four sizes, some of them repeated, bars of every width,
// and digits: on the left the key that is held, by its place, and on the right 00, or the number of the first trial that
// fails, four times. The sticks move two of the objects. A key plays a tone of its own, Clear an explosion and Select a
// noise; Start changes the colours to the objects' way.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { assembleS2650 } from './s2650-asm.ts';

export const VC4000_FILES = ['machines/vc4000/vc4000.ugm', 'machines/s2636/s2636.ugm', 'machines/s2650/s2650.ugm'];
const LINE = 227;
const FRAME = LINE * 312;
const [WIDTH, HEIGHT] = [184, 269];

// The four objects: their shape, their size, where they are with the sticks at rest, and their repeats.
const SHAPES = [
  [0x18, 0x3c, 0x7e, 0xff, 0x18, 0x18, 0x18, 0x18, 0x18, 0x18], [0xff, 0x81, 0x81, 0x99, 0xa5, 0xa5, 0x99, 0x81, 0x81, 0xff],
  [0x3c, 0x42, 0x81, 0xa5, 0x81, 0xa5, 0x99, 0x42, 0x3c, 0x00], [0x01, 0x03, 0x07, 0x0f, 0x1f, 0x3f, 0x7f, 0xff, 0xaa, 0x55],
];
const OBJECTS = [
  { size: 0, across: 88, down: 68, again: 150, gap: 99, colour: 0b001 }, { size: 1, across: 128, down: 68, again: 10, gap: 29, colour: 0b100 },
  { size: 2, across: 2, down: 99, again: 2, gap: 0xfe, colour: 0b010 }, { size: 3, across: 110, down: 149, again: 110, gap: 0xfe, colour: 0b101 },
];
const [BARS, REST] = [0b100, 0b001];
// Bars: two bytes of each of the 20 rows, and the five bytes of their widths.
const GRID = Array.from({ length: 40 }, (_, k) => [0xff, 0xff, 0x81, 0x01, 0xf0, 0x0f, 0xa5, 0x5a][(k + (k >> 3)) & 7]);
const WIDTHS = [0x09, 0x49, 0xc9, 0xa4, 0x52];

const bytes = (list: number[]): string => `DEFB ${list.join(',')}`;
const PROGRAM = `
        BCTA,UN start
; Every interrupt counts. The registers and the condition stay.
        STRA,R0 0x1F50
        PPSL 0x10
        SPSL
        STRA,R0 0x1F51
        LODA,R0 0x1F52
        ADDI,R0 1
        STRA,R0 0x1F52
        LODA,R0 0x1F51
        STRZ R1
        LPSL
        LODA,R0 0x1F50
        ANDI,R1 0xC0
        CPSL 0x10
        RETE,UN

start:  PPSU 0x20
        CPSU 0x47
        CPSL 0xFF
        PPSL 0x02               ; compare without signs
        EORZ R0
        STRA,R0 0x1E80
        STRA,R0 0x1FC7
        STRA,R0 0x1FC6
; Trial 1: the 2636's memory.
        LODI,R0 1
        STRA,R0 0x1F60
        LODI,R3 32
one:    LODZ R3
        STRA,R0 0x1F4D,R3
        SUBI,R3 1
        BRNR,R3 one
        LODI,R0 0x5A
        STRA,R0 0x1F0E
        STRA,R0 0x1F1F
        STRA,R0 0x1FAD
        LODI,R3 32
again1: LODA,R0 0x1F4D,R3
        COMZ R3
        BCFA,EQ failed1
        BDRR,R3 again1
        LODA,R0 0x1F0E
        COMA,R0 0x1F1F
        BCFA,EQ failed1
        COMA,R0 0x1FAD
        BCFA,EQ failed1
; Trial 2: the cartridge's memory, which is there twice.
        LODI,R3 0
two:    LODZ R3
        ADDI,R0 7
        STRA,R0 0x1000,R3
        BIRR,R3 two
two2:   LODZ R3
        ADDI,R0 7
        COMA,R0 0x1800
        BCFR,EQ next2
        LODA,R0 0x1800,R3
        SUBI,R0 7
        COMZ R3
        BCFA,EQ failed2
        BIRR,R3 two2
        BCTR,UN three
next2:  LODA,R0 0x1800,R3
        SUBI,R0 7
        COMZ R3
        BCFA,EQ failed2
        BIRR,R3 two2
; Trial 3: the end of the picture, told by Sense and by CB, and the sticks. A read clears one of the four, no other.
three:  LODI,R0 0xFE            ; no object
        STRA,R0 0x1F0C
        STRA,R0 0x1F1C
        STRA,R0 0x1F2C
        STRA,R0 0x1F4C
        BSTA,UN ends
        BSTA,UN shows
        BSTA,UN ends
        LODA,R0 0x1FCB
        COMI,R0 0x40
        BCFA,EQ failed3
        LODA,R0 0x1FCB
        BCFA,EQ failed3
        LODA,R0 0x1FDB
        COMI,R0 0x40
        BCFA,EQ failed3
        LODA,R0 0x1FCC
        COMI,R0 0x70
        BCFA,EQ failed3
        LODA,R0 0x1FDD
        COMI,R0 0x70
        BCFA,EQ failed3
        BSTA,UN shows
        LODA,R0 0x1FEB          ; and all are clear when the picture begins
        BCFA,EQ failed3
        LODA,R0 0x1FCC          ; the sticks are not there then
        COMI,R0 0xFF
        BCFA,EQ failed3
; Trial 4: object 1 at line 20 is complete after line 29, and each 15 lines from then on.
        BSTA,UN ends
        EORZ R0
        STRA,R0 0x1FC0
        LODI,R0 19
        STRA,R0 0x1F0C
        LODI,R0 4
        STRA,R0 0x1F0D
        BSTA,UN shows
        BSTR,UN complete
        SUBI,R1 46              ; 30 lines of 227 pixels, and a pass has 144 pixels: 47
        COMI,R1 3
        BCFA,LT failed4
        BSTR,UN complete
        SUBI,R1 21              ; 15 lines: 23 or 24, less what the counting itself takes
        COMI,R1 4
        BCFA,LT failed4
        BSTR,UN complete
        SUBI,R1 21
        COMI,R1 4
        BCFA,LT failed4
        BCTA,UN five
; Counts until an object is complete.
complete: LODI,R1 0
pass:   LODA,R0 0x1FCA
        ANDI,R0 0x08
        BCFR,EQ is
        BIRR,R1 pass
is:     RETC,UN

; Trial 5: objects 2 and 3 on each other and object 4 on a bar, each as large as it gets.
five:   BSTA,UN ends
        LODI,R0 0xFC
        STRA,R0 0x1FC0
        LODI,R0 0xFE
        STRA,R0 0x1F0C
        STRA,R0 0x1F1D
        STRA,R0 0x1F2D
        STRA,R0 0x1F4D
        LODI,R0 60
        STRA,R0 0x1F1C
        LODI,R0 65
        STRA,R0 0x1F2C
        LODI,R0 150
        STRA,R0 0x1F4C
        LODI,R0 2
        STRA,R0 0x1F1A
        LODI,R0 8
        STRA,R0 0x1F2A
        LODI,R0 90
        STRA,R0 0x1F4A
        LODI,R3 10
        LODI,R0 0xFF
shapes: STRA,R0 0x1F0F,R3
        STRA,R0 0x1F1F,R3
        STRA,R0 0x1F3F,R3
        BDRR,R3 shapes
        LODI,R3 45
bars5:  LODI,R0 0x01
        STRA,R0 0x1F7F,R3
        BDRR,R3 bars5
        LODI,R0 0x08
        STRA,R0 0x1FC6
        BSTA,UN shows
        BSTA,UN ends
        LODA,R0 0x1FCB
        COMI,R0 0x44
        BCFA,EQ failed5
        LODA,R0 0x1FCA
        COMI,R0 0x17
        BCFA,EQ failed5
; Trial 6: an interrupt for each time that object 1 is complete, 16 of them, and one for the picture's end.
        LODI,R0 0xFE
        STRA,R0 0x1F1C
        STRA,R0 0x1F2C
        STRA,R0 0x1F4C
        LODI,R0 19
        STRA,R0 0x1F0C
        LODI,R0 4
        STRA,R0 0x1F0D
        EORZ R0
        STRA,R0 0x1FC0
        STRA,R0 0x1F52
        BSTA,UN shows
        CPSU 0x20
        BSTA,UN ends
        LODI,R1 9
        BDRR,R1 $
        PPSU 0x20
        LODA,R0 0x1F52
        COMI,R0 17
        BCFA,EQ failed6
        LODI,R0 0x00
        BCTA,UN card
failed1: LODI,R0 0x11
        BCTA,UN card
failed2: LODI,R0 0x22
        BCTA,UN card
failed3: LODI,R0 0x33
        BCTA,UN card
failed4: LODI,R0 0x44
        BCTA,UN card
failed5: LODI,R0 0x55
        BCTA,UN card
failed6: LODI,R0 0x66

card:   STRA,R0 0x1F54
        LODI,R3 14
fill:   ${OBJECTS.map((_, k) => `LODA,R0 object${k + 1}-1,R3\n        STRA,R0 ${[0x1eff, 0x1f0f, 0x1f1f, 0x1f3f][k]},R3`).join('\n        ')}
        BDRR,R3 fill
        LODI,R3 45
fill2:  LODA,R0 bars-1,R3
        STRA,R0 0x1F7F,R3
        BDRR,R3 fill2
        LODI,R3 4
fill3:  LODA,R0 looks-1,R3
        STRA,R0 0x1FBF,R3
        BDRR,R3 fill3
        LODI,R0 ${(BARS << 4) | 8 | REST}
        STRA,R0 0x1FC6
        PPSU 0x40

; Once a picture, after its end: the sticks across and down in turn, then the keys.
picture: BSTA,UN shows
        BSTA,UN ends
        LODA,R1 0x1FCC
        LODA,R2 0x1FCD
        CPSL 0x01
        RRR,R1
        RRR,R2
        ANDI,R1 0x7F
        ANDI,R2 0x7F
        TPSU 0x40
        BCFR,EQ down
        ADDI,R1 32
        STRA,R1 0x1F0A
        RRR,R2
        ANDI,R2 0x3F
        ADDI,R2 100
        STRA,R2 0x1F1A
        CPSU 0x40
        BCTR,UN keys
down:   RRR,R1
        RRR,R2
        ANDI,R1 0x3F
        ANDI,R2 0x3F
        ADDI,R1 40
        ADDI,R2 40
        STRA,R1 0x1F0C
        STRA,R2 0x1F1C
        PPSU 0x40
keys:   LODI,R2 0x03            ; the latch: the loudest
        LODA,R0 0x1E8B
        STRZ R1
        ANDI,R1 0x40
        BCTR,EQ no_start
        IORI,R2 0x20
no_start: ANDI,R0 0x80
        BCTR,EQ no_select
        IORI,R2 0x08
no_select: LODI,R3 7
column: LODA,R0 0x1E87,R3
        ANDI,R0 0xF0
        BCTR,EQ none
        COMI,R3 4
        BCFR,EQ found
none:   BDRR,R3 column
        LODI,R1 0xAA
        EORZ R0
        BCTR,UN sounds
found:  LODI,R1 0               ; the key's row, 1 to 4 from bit 7 on
row:    ADDI,R1 1
        RRL,R0
        TMI,R0 0x01
        BCFR,EQ row
        SUBI,R3 1
        LODZ R3
        RRL,R0
        RRL,R0
        RRL,R0
        RRL,R0
        IORZ R1
        STRZ R1
        COMI,R0 0x04
        BCFR,EQ tone
        IORI,R2 0x10            ; Clear on the left
        EORZ R0
        BCTR,UN sounds
tone:   IORI,R2 0x04
sounds: STRA,R0 0x1FC7
        STRA,R2 0x1E80
        LODA,R0 0x1F54
        STRA,R0 0x1FC9
        BCTR,EQ good
        STRZ R1
good:   STRA,R1 0x1FC8
        BCTA,UN picture

; Until the picture begins, and until it ends.
shows:  TPSU 0x80
        BCTR,EQ shows
        RETC,UN
ends:   TPSU 0x80
        BCFR,EQ ends
        RETC,UN

${OBJECTS.map((o, k) => `object${k + 1}: ${bytes([...SHAPES[k], o.across, o.again, o.down, o.gap])}`).join('\n')}
bars:   ${bytes([...GRID, ...WIDTHS])}
looks:  ${bytes([OBJECTS.reduce((v, o, k) => v | (o.size << (2 * k)), 0), (OBJECTS[0].colour << 3) | OBJECTS[1].colour, (OBJECTS[2].colour << 3) | OBJECTS[3].colour, 0])}
`;

export function vc4000Cartridge(): Uint8Array {
  return assembleS2650(PROGRAM, 4096).memory;
}

const FIGURES = ['####.##.##.####', '..#..#..#..#..#', '###..#####..###', '###..####..####', '#.##.####..#..#', '####..###..####', '####..####.####', '###..#..#..#..#', '####.#####.####', '####.####..####'];
// The picture, as the cartridge means it: with other places of the first two objects, other digits, or Start held.
function drawing(change: { places?: { across: number; down: number }[]; digits?: string; start?: boolean }): Uint32Array {
  const out = new Uint32Array(WIDTH * HEIGHT);
  const colour = (bits: number, full: number): number => [16, 8, 0].reduce((v, shift, k) => v | ((bits >> (2 - k)) & 1 ? full << shift : 0), 0);
  const objects = OBJECTS.map((o, k) => ({ ...o, ...change.places?.[k] }));
  const digits = change.digits ?? '  00';
  for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) {
    let code = 0;
    let object = false;
    const add = (c: number): void => { code |= c; object = true; };
    objects.forEach((o, k) => {
      const tall = 10 << o.size;
      let [left, top] = [o.across + 1, o.down + 1];
      while (y >= top + tall) { left = o.again + 1; top += tall + ((o.gap + 1) & 255); }
      const [column, row] = [(x - left) >> o.size, (y - top) >> o.size];
      if (row >= 0 && column >= 0 && column < 8 && (SHAPES[k][row] >> (7 - column)) & 1) add(o.colour);
    });
    [60, 76, 108, 124].forEach((left, k) => {
      const [column, row] = [(x - left) >> 2, (y - 20) >> 2];
      if (digits[k] !== ' ' && column >= 0 && column < 3 && row >= 0 && row < 5 && FIGURES[Number(digits[k])][3 * row + column] === '#') add(BARS);
    });
    if (!object) {
      const [of20, across] = [(y - 20) % 20, x - 32];
      const pair = Math.floor((y - 20) / 20);
      code = REST;
      if (y >= 20 && y < 220 && across >= 0 && across < 128) {
        const place = 2 * pair + (of20 < 2 ? 0 : 1);
        const extension = WIDTHS[pair >> 1];
        const bit = 3 * (pair & 1) + (of20 < 2 ? 0 : of20 < 11 ? 1 : 2);
        const wide = (extension >> bit) & 1 ? 8 : [1, 2, 1, 4][extension >> 6];
        if ((GRID[2 * place + (across >> 6)] >> (7 - ((across >> 3) & 7))) & 1 && (across & 7) < wide) code = BARS;
      }
    }
    const lit = object || change.start === true;
    out[y * WIDTH + x] = colour(lit ? ~code & 7 : code, lit ? 0xff : 0x80);
  }
  return out;
}

export const vc4000TestCard: Check = {
  id: 'vc4000-test-card',
  machine: 'vc4000',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = await Promise.all(VC4000_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const items: ItemResult[] = [];
    const judge = (id: string, failures: string[]): void => { items.push({ id, passed: failures.length === 0 ? 1 : 0, total: 1, failures: failures.slice(0, 3) }); };
    const s = new Session(elaborate(files, 'vc4000'), wasm);
    for (const stick of ['left_across', 'left_down', 'right_across', 'right_down']) s.setInput(stick, 128n);
    s.load('cartridge', vc4000Cartridge());
    const differ = (meant: Uint32Array, first = 0, end = HEIGHT): string[] => {
      const { rgba } = s.run(FRAME * 2).frames.at(-1)!;
      const out: string[] = [];
      for (let k = first * WIDTH; k < end * WIDTH; k++) {
        const got = (rgba[4 * k] << 16) | (rgba[4 * k + 1] << 8) | rgba[4 * k + 2];
        if (got !== meant[k]) out.push(`(${k % WIDTH}, ${Math.floor(k / WIDTH)}) is ${got.toString(16)}, not ${meant[k].toString(16)}`);
      }
      return out;
    };
    // The samples between two changes from quiet to loud, which are 64 pixels each.
    const heard = (): { period: number; height: number; changes: number } => {
      const samples = Array.from(s.run(FRAME * 8).audio[0].channels[0], Number);
      const [low, high] = [Math.min(...samples), Math.max(...samples)];
      const rises = samples.flatMap((v, k) => (k > 0 && samples[k - 1] === low && v > low ? [k] : []));
      return { period: rises.length > 1 ? (rises.at(-1)! - rises[0]) / (rises.length - 1) : 0, height: high - low, changes: rises.length };
    };

    s.run(FRAME * 30);
    const rest = drawing({});
    judge('the digits, with 00 when all the card\'s trials hold', differ(rest, 0, 40));
    judge('the objects, their repeats and the bars', differ(rest, 40));
    judge('silence', heard().height === 0 ? [] : ['it sounds']);

    const KEYS = ['1', '4', '7', 'Clear', '2', '5', '8', '0', '3', '6', '9', 'Enter'];
    for (const [side, input] of ['left_keys', 'right_keys'].entries()) {
      const wrong: string[] = [];
      KEYS.forEach((name, k) => {
        s.setInput(input, 1n << BigInt(4 + k));
        s.run(FRAME * 3);
        const number = `${4 * side + (k >> 2)}${(k & 3) + 1}`;
        wrong.push(...differ(drawing({ digits: `${number}00` })).map((d) => `${name}: ${d}`));
        const { period, height } = heard();
        if (number === '04') {
          if (height === 0) wrong.push(`${name}: no explosion`);
        } else {
          // Half a period is as many lines as the register's number, and one.
          const meant = (2 * (parseInt(number, 16) + 1) * LINE) / 64;
          if (Math.abs(period - meant) > 0.02 * meant) wrong.push(`${name}: a period of ${period} samples, not ${meant}`);
        }
        s.setInput(input, 0n);
        s.run(FRAME * 3);
      });
      judge(`the keys of the ${side ? 'right' : 'left'} controller, and their tones`, wrong);
    }

    // A direction of the pad, and the stick itself all the way: 0, or 255, which the 2636 measures as 0 and 254.
    const place = (across: number, down: number): { across: number; down: number }[] => [{ across: 32 + (across >> 1), down: 40 + (down >> 2) }, { across: 100 + (across >> 2), down: 40 + (down >> 2) }];
    const REST_AT = 112;
    for (const [side, name] of ['left', 'right'].entries()) {
      const wrong: string[] = [];
      for (const [bit, stick, end, at] of [[0, 'down', 0, [REST_AT, 0]], [1, 'down', 255, [REST_AT, 254]], [2, 'across', 0, [0, REST_AT]], [3, 'across', 255, [254, REST_AT]]] as const) {
        const meant = drawing({ places: [0, 1].map((k) => place(...(k === side ? at : [REST_AT, REST_AT] as const) as [number, number])[k]) });
        s.setInput(`${name}_keys`, 1n << BigInt(bit));
        s.run(FRAME * 12);
        wrong.push(...differ(meant).map((d) => `direction ${bit}: ${d}`));
        s.setInput(`${name}_keys`, 0n);
        s.setInput(`${name}_${stick}`, BigInt(end));
        s.run(FRAME * 12);
        wrong.push(...differ(meant).map((d) => `${stick} ${end}: ${d}`));
        s.setInput(`${name}_${stick}`, 128n);
        s.run(FRAME * 12);
      }
      judge(`the ${name} stick`, wrong);
    }

    s.setInput('console_keys', 1n);
    s.run(FRAME * 3);
    judge('Start, and the colours in the objects\' way', differ(drawing({ start: true })));
    s.setInput('console_keys', 2n);
    s.run(FRAME * 3);
    judge('Select, and the noise', heard().changes > 100 ? [] : ['no noise']);
    s.setInput('console_keys', 4n);
    s.run(FRAME * 3);
    s.setInput('console_keys', 0n);
    s.run(FRAME * 30);
    judge('Reset, and the card again', differ(rest));
    return { check: this.id, unit: 'part', items };
  },
};
