// UGM's own cartridge for the Pokémon mini (machines/pokemon-mini), the check that the machine shows what the cartridge
// means and sounds as it means, and a check of the machine's timers and display alone against this file's own accounts
// of them (https://github.com/pokemon-mini/pm-dev-docs/wiki, Timers and LCD_Controller).
//
// The cartridge tries the timers, the interrupts, the EEPROM and the calls to the console's programs as it starts, and shows "OK" or the number of the first
// trial that fails. Below are objects, over a map that is moved by (5, 11) dots, and a lamp for each button. A, B and C
// each play a tone; B's is at half volume.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { FONT } from './neo-geo-pocket-rom.ts';
import { pokemonMiniPrograms } from './pokemon-mini-rom.ts';
import { assembleS1C88 } from './s1c88-asm.ts';

export const POKEMON_MINI_FILES = [
  'machines/pokemon-mini/pokemon-mini.ugm', 'machines/pokemon-mini/lcd.ugm', 'machines/pokemon-mini/timer.ugm', 'machines/s1c88/s1c88.ugm', 'machines/nes/serial-eeprom.ugm',
];
const [WIDTH, HEIGHT] = [96, 64];
const FRAME = 41730; // ticks between two pictures: 3 times 65 steps of 214

const BUTTONS = ['A', 'B', 'C', 'up', 'down', 'left', 'right', 'Power', 'Shake'] as const;
// A button's tone: a period in timer counts, and the volume's code. 40 counts are one sample.
const TONES: Record<string, { period: number; volume: number; height: number }> = {
  A: { period: 2000, volume: 3, height: 16000 }, B: { period: 4000, volume: 1, height: 8000 }, C: { period: 1000, volume: 3, height: 16000 },
};

// The map: 16 by 12 tiles, of which (5, 11) is at the picture's top left. Every tile is its character.
const [COLUMNS, ROWS] = [16, 12];
const [LEFT, TOP] = [5, 11];
const [PLAIN, DIM, LIT] = [0x01, 0x02, 0x03];
const TEXTS: [row: number, column: number, text: string][] = [
  [2, 1, 'UGM TRIALS'], [3, 1, 'OK'], [6, 1, 'A  B  C'], [7, 1, 'U  D  L  R'], [8, 1, 'PWR  SHAKE'],
];
const LAMPS: [row: number, column: number][] = [[6, 2], [6, 5], [6, 8], [7, 2], [7, 5], [7, 8], [7, 11], [8, 4], [8, 11]];
const [RESULT_ROW, RESULT_COLUMN] = [3, 1];

function map(): number[] {
  const out = Array.from({ length: COLUMNS * ROWS }, () => PLAIN);
  for (const [row, column, text] of TEXTS) [...text].forEach((c, k) => { out[row * COLUMNS + column + k] = c.charCodeAt(0); });
  for (const [row, column] of LAMPS) out[row * COLUMNS + column] = DIM;
  return out;
}

// A tile's 8 columns, the topmost dot in bit 0.
function tile(c: number): number[] {
  if (c === PLAIN) return [0x01, 0, 0, 0, 0x10, 0, 0, 0];
  if (c === DIM) return [0, 0x3c, 0x42, 0x42, 0x42, 0x42, 0x3c, 0];
  if (c === LIT) return [0, 0x3c, 0x7e, 0x7e, 0x7e, 0x7e, 0x3c, 0];
  if (c < 0x20 || c > 0x7e) return Array(8).fill(0) as number[];
  const rows = Array.from({ length: 8 }, (_, y) => parseInt(FONT.slice(16 * (c - 32) + 2 * y, 16 * (c - 32) + 2 * y + 2), 16));
  return Array.from({ length: 8 }, (_, x) => rows.reduce((v, row, y) => v | (((row >> (7 - x)) & 1) << y), 0));
}

// The object: 16 by 16 dots, 0 light, 1 dark, null the map's.
const SHAPE = Array.from({ length: 16 }, (_, y) => Array.from({ length: 16 }, (_, x): 0 | 1 | null => {
  const far = (2 * x - 15) ** 2 + (2 * y - 15) ** 2;
  if (far > 230) return null;
  return far > 150 || (x > 8 && y > 3 && y < 7) || (x < 5 && y > 9) ? 1 : 0;
}));
// Its bytes: for each half of 8 columns, its mask's upper and lower 8 rows, and then the dots' ones.
const objectBytes = [0, 8].flatMap((half) => [(v: 0 | 1 | null) => v === null, (v: 0 | 1 | null) => v === 1].flatMap((is) => [0, 8].flatMap((down) =>
  Array.from({ length: 8 }, (_, x) => Array.from({ length: 8 }, (_, y) => Number(is(SHAPE[down + y][half + x])) << y).reduce((a, b) => a | b)))));
const [ACROSS, DOWN, INVERT] = [1, 2, 4];
const THINGS = [
  { x: 4, y: 22, flags: 0 }, { x: 14, y: 25, flags: ACROSS }, { x: 40, y: 20, flags: DOWN }, { x: 60, y: 23, flags: INVERT }, { x: 88, y: 17, flags: ACROSS | DOWN }, { x: -7, y: -3, flags: 0 },
];

const list = (bytes: number[]): string => Array.from({ length: Math.ceil(bytes.length / 16) }, (_, k) => `      DEFB ${bytes.slice(16 * k, 16 * k + 16).join(',')}`).join('\n');
const at = (row: number, column: number): number => 0x1360 + row * COLUMNS + column;
const [HELD, SHOOK, ORDER] = [0x1f00, 0x1f01, 0x1f02];
const DATA = 0x04;
const CLOCK = 0x08;

const PROGRAM = `
      ORG 0x2100
      DEFB 0x50,0x4D
      JRL begin
      ORG 0x2108
      JRL frame
      ORG 0x2114            ; timer 2 has ended
      JRL second
      ORG 0x2120            ; timer 1 has ended
      JRL first

      ORG 0x21D0
begin: LD SP,#0x2000
      LD BR,#0x20
      LD SC,#0xC0
      LD IX,#shown
      LD IY,#0x1360
      LD HL,#${COLUMNS * ROWS}
      CARL copy
      LD IX,#things
      LD IY,#0x1300
      LD HL,#96
      CARL copy

; Trial 1: 16 of the 256 parts of a second are 7812 counts of the main clock divided by 32.
      LD [BR:0x19],#0x30
      LD [BR:0x18],#0x0A
      LD [BR:0x32],#0xFF
      LD [BR:0x33],#0xFF
      LD [BR:0x40],#0x03
ready1: LD A,[BR:0x41]     ; the first part may be short
      CP A,#1
      JRS C,ready1
      LD [BR:0x30],#0x86
wait1: LD A,[BR:0x41]
      CP A,#17
      JRS C,wait1
      LD [BR:0x30],#0x80
      LD B,#0x31
      LD A,[BR:0x37]
      CP A,#0xE1
      JRL NZ,failed
; Trial 2: and 2048 beats of the clock of 32 768 Hz.
      LD [BR:0x1A],#0x08
      LD [BR:0x1B],#0x01
      LD [BR:0x3A],#0x80
      LD [BR:0x3B],#0x08
      LD [BR:0x40],#0x03
ready2: LD A,[BR:0x41]     ; the first part may be short
      CP A,#1
      JRS C,ready2
      LD [BR:0x38],#0x86
wait2: LD A,[BR:0x41]
      CP A,#17
      JRS C,wait2
      LD [BR:0x38],#0x80
      LD B,#0x32
      LD A,[BR:0x3F]
      CP A,#0
      JRL NZ,failed
; Trial 3: of two interrupts that wait, that of the higher level comes first.
      LD [BR:0x1B],#0
      LD [BR:0x1A],#0x08
      LD [BR:0x18],#0x08
      LD [BR:0x32],#3
      LD [BR:0x33],#0
      LD [BR:0x3A],#3
      LD [BR:0x3B],#0
      LD [BR:0x20],#0x18    ; timer 2 has level 1, and timer 1 level 2
      LD [BR:0x23],#0x28
      LD [BR:0x27],#0xFF
      LD [BR:0x30],#0x86
      LD [BR:0x38],#0x86
      LD B,#20
wait3: DJR NZ,wait3
      LD [BR:0x30],#0x80
      LD [BR:0x38],#0x80
      LD A,#0
      LD [${ORDER}],A
      LD SC,#0
      NOP
      NOP
      LD SC,#0xC0
      LD [BR:0x23],#0
      LD B,#0x33
      LD A,[${ORDER}]
      CP A,#0x12
      JRL NZ,failed
; Trial 4: the EEPROM keeps two bytes.
      CARL i2c_begin
      LD A,#0xA0
      CARL send
      LD A,#0x1F
      CARL send
      LD A,#0xF0
      CARL send
      LD A,#0x5A
      CARL send
      LD A,#0xC3
      CARL send
      CARL i2c_end
      LD [BR:0x40],#0x03
wait4: LD A,[BR:0x41]
      CP A,#4
      JRS C,wait4
      CARL i2c_begin
      LD A,#0xA0
      CARL send
      LD A,#0x1F
      CARL send
      LD A,#0xF0
      CARL send
      CARL i2c_begin
      LD A,#0xA1
      CARL send
      CARL receive
      PUSH A
      LD [BR:0x60],#${DATA | CLOCK} ; "more"
      AND [BR:0x61],#${255 - DATA}
      CARL pulse
      CARL receive
      LD L,A
      LD [BR:0x60],#${DATA | CLOCK}
      OR [BR:0x61],#${DATA}
      CARL pulse
      CARL i2c_end
      POP A
      LD B,#0x34
      CP A,#0x5A
      JRL NZ,failed
      LD A,L
      CP A,#0xC3
      JRL NZ,failed
; Trial 5: the calls: a cartridge of one game is there; the rate, the contrast and one step of it are kept.
      LD B,#0x35
      LD SC,#0xC1
      INT [0x7A]
      JRL Z,failed
      INT [0x82]
      JRL NZ,failed
      LD A,#5
      INT [0x7E]
      LD A,#0
      INT [0x80]
      CP A,#5
      JRL NZ,failed
      LD A,#0x3E
      INT [0x4C]
      LD SC,#0xC0           ; one more
      INT [0x4E]
      CP A,#0
      JRL NZ,failed
      LD SC,#0xC0           ; and there is no more
      INT [0x4E]
      CP A,#0xFF
      JRL NZ,failed
      LD SC,#0xC1           ; one less
      INT [0x4E]
      INT [0x52]
      CP A,#0x3E
      JRL Z,passed

failed: LD A,B
      LD [${at(RESULT_ROW, RESULT_COLUMN)}],A
      LD A,#0x20
      LD [${at(RESULT_ROW, RESULT_COLUMN + 1)}],A

passed: LD [BR:0x82],#0
      LD [BR:0x83],#0x40         ; the tiles are at 4000
      LD [BR:0x84],#0
      LD [BR:0x87],#0
      LD [BR:0x88],#0x48         ; and the object's at 4800
      LD [BR:0x89],#0
      LD [BR:0x80],#0x1E    ; the map of 16 by 12, the objects, and the copy
      LD [BR:0x85],#${TOP}
      LD [BR:0x86],#${LEFT}
      LD [BR:0x81],#0
      LD [BR:0x1C],#0x08    ; timer 3: the main clock's 2 000 000 counts a second
      LD [BR:0x1D],#0
      LD [BR:0x70],#0
      LD [BR:0x71],#0
      LD [BR:0x48],#0x86
      LD [BR:0x27],#0xFF
      LD [BR:0x2A],#0xFF
      LD [BR:0x20],#0x40
      LD [BR:0x23],#0x80
      LD SC,#0
stay: HLT
      JRS stay

; HL bytes from IX to IY.
copy: LD [IY],[IX]
      INC IX
      INC IY
      DEC HL
      JRS NZ,copy
      RET

first: LD [BR:0x27],#0x08
      LD A,#1
      JRS came
second: LD [BR:0x27],#0x20
      LD A,#2
came: LD B,A
      LD A,[${ORDER}]
      SLL A
      SLL A
      SLL A
      SLL A
      OR A,B
      LD [${ORDER}],A
      RETE

; The EEPROM: bit 2 is its data and bit 3 its clock.
i2c_begin: OR [BR:0x61],#${DATA}
      LD [BR:0x60],#${DATA | CLOCK}
      OR [BR:0x61],#${CLOCK}
      AND [BR:0x61],#${255 - DATA}
      AND [BR:0x61],#${255 - CLOCK}
      RET
i2c_end: AND [BR:0x61],#${255 - DATA}
      OR [BR:0x61],#${CLOCK}
      OR [BR:0x61],#${DATA}
      RET
pulse: OR [BR:0x61],#${CLOCK}
      AND [BR:0x61],#${255 - CLOCK}
      RET
send: LD B,#8
send1: BIT A,#0x80
      JRS Z,send0
      OR [BR:0x61],#${DATA}
      JRS sent
send0: AND [BR:0x61],#${255 - DATA}
sent: CARL pulse
      SLL A
      DJR NZ,send1
      LD [BR:0x60],#${CLOCK}
      CARL pulse
      LD [BR:0x60],#${DATA | CLOCK}
      RET
receive: LD [BR:0x60],#${CLOCK}
      LD A,#0
      LD B,#8
receive1: SLL A
      OR [BR:0x61],#${CLOCK}
      BIT [BR:0x61],#${DATA}
      JRS Z,receive0
      OR A,#1
receive0: AND [BR:0x61],#${255 - CLOCK}
      DJR NZ,receive1
      RET

frame: PUSH ALL
      LD BR,#0x20
      LD [BR:0x27],#0x80
      LD A,[BR:0x52]
      XOR A,#0xFF
      LD [${HELD}],A
      LD IX,#lamps
      LD B,#8
light: LD IY,[IX]
      INC IX
      INC IX
      LD [IY],#${LIT}
      RRC A
      JRS C,lit
      LD [IY],#${DIM}
lit:  DJR NZ,light
      LD A,[${SHOOK}]       ; a shake is only an interrupt: its lamp stays on for 8 pictures
      CP A,#0
      JRS Z,still
      DEC A
still: BIT [BR:0x2A],#0x40
      JRS Z,no_shake
      LD [BR:0x2A],#0x40
      LD A,#8
no_shake: LD [${SHOOK}],A
      LD IY,[IX]
      LD [IY],#${LIT}
      CP A,#0
      JRS NZ,shaken
      LD [IY],#${DIM}
shaken: LD A,[${HELD}]
${Object.keys(TONES).map((name, k) => `      LD IX,#tone_${name}\n      BIT A,#${1 << k}\n      JRS NZ,play`).join('\n')}
      LD [BR:0x71],#0
      JRS done
play: LD BA,[IX]
      LD [0x204A],BA
      INC IX
      INC IX
      LD BA,[IX]
      LD [0x204C],BA
      INC IX
      INC IX
      LD A,[IX]
      LD [BR:0x71],A
done: POP ALL
      RETE

lamps: DEFW ${LAMPS.map(([row, column]) => at(row, column)).join(', ')}
${Object.entries(TONES).map(([name, { period, volume }]) => `tone_${name}: DEFW ${period - 1}, ${period / 2}\n      DEFB ${volume}`).join('\n')}
things:
${list(Array.from({ length: 24 }, (_, k) => (THINGS[k] ? [THINGS[k].x + 16, THINGS[k].y + 16, 0, 8 | THINGS[k].flags] : [0, 0, 0, 0])).flat())}
shown:
${list(map())}

      ORG 0x4000
tiles:
${list(Array.from({ length: 256 }, (_, c) => tile(c)).flat())}
      ORG 0x4800
${list(objectBytes)}
`;

export function pokemonMiniCartridge(): Uint8Array {
  return assembleS1C88(PROGRAM, 0x8000).memory;
}

// The picture that the card means, 1 for a dark dot, with one button held or none.
function drawing(held: number | null): Uint8Array {
  const shown = map();
  if (held !== null) shown[LAMPS[held][0] * COLUMNS + LAMPS[held][1]] = LIT;
  const out = new Uint8Array(WIDTH * HEIGHT);
  for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) {
    const [mx, my] = [x + LEFT, y + TOP];
    out[y * WIDTH + x] = (tile(shown[(my >> 3) * COLUMNS + (mx >> 3)])[mx & 7] >> (my & 7)) & 1;
    // The first object is above the others.
    for (const { x: left, y: top, flags } of THINGS) {
      const [i, j] = [x - left, y - top];
      if (i < 0 || i > 15 || j < 0 || j > 15) continue;
      const v = SHAPE[flags & DOWN ? 15 - j : j][flags & ACROSS ? 15 - i : i];
      if (v === null) continue;
      out[y * WIDTH + x] = flags & INVERT ? 1 - v : v;
      break;
    }
  }
  return out;
}

function sequence(seed: number): (n: number) => number {
  let s = seed;
  return (n) => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s % n; };
}

// A timer: two halves, or one of 16 bits with the low half's clock. It says what a half does at one count of its clock.
class TimerAccount {
  wide = false; on = [false, false]; preset = 0; pivot = 0; count = 0;
  ends = [0, 0]; reaches = 0;
  private past(): boolean { return this.wide ? this.count > this.pivot : this.count >> 8 > this.pivot >> 8; }
  sounds(): boolean { return this.wide ? this.count < this.pivot : this.count >> 8 < this.pivot >> 8; }
  step(half: 0 | 1): void {
    const before = this.past();
    if (this.wide) {
      if (this.count === 0) { this.count = this.preset; this.ends[1]++; } else this.count--;
    } else {
      const halves = [this.count & 255, this.count >> 8];
      if (halves[half] === 0) { halves[half] = half ? this.preset >> 8 : this.preset & 255; this.ends[half]++; } else halves[half]--;
      this.count = halves[1] * 256 + halves[0];
    }
    if (before && !this.past()) this.reaches = 1;
  }
  write(place: number, v: number): void {
    const half = place & 1;
    const put = (old: number): number => (half ? (old & 255) | (v << 8) : (old & 0xff00) | v);
    if (place < 2) {
      if (half === 0) this.wide = v > 127;
      this.on[half] = (v & 4) !== 0;
      if (v & 2 && !(this.wide && half)) this.count = this.wide ? this.preset : half ? (this.preset & 0xff00) | (this.count & 255) : (this.count & 0xff00) | (this.preset & 255);
    } else if (place < 4) this.preset = put(this.preset);
    else if (place < 6) this.pivot = put(this.pivot);
  }
  read(place: number): number {
    const word = [0, this.preset, this.pivot, this.count][place >> 1];
    return place === 0 ? Number(this.wide) * 128 + Number(this.on[0]) * 4 : place === 1 ? Number(this.on[1]) * 4 : place & 1 ? word >> 8 : word & 255;
  }
}
const MAIN = [2, 8, 32, 64, 128, 256, 1024, 4096]; // the main clock, 4 to a tick, is divided by these

function timers(files: { file: string; text: string }[]): string[] {
  const { machine: m } = new Session(elaborate(files, 'pokemini_timer'), wasm);
  const random = sequence(0x2545f491);
  const wrong: string[] = [];
  const say = (what: string): void => { if (wrong.length < 3) wrong.push(what); };
  const account = new TimerAccount();
  const set = (name: string, v: number): void => m.setInput(name, BigInt(v));
  const see = (name: string): number => Number(m.signal(name));
  let [speeds, slow] = [[0, 0], [0, 0]];
  let [counting, main, second] = [[false, false], 1, 1];
  let beats = 0;
  for (let t = 0; t < 120000 && wrong.length < 3; t++) {
    if (t % 400 === 0) {
      speeds = [random(3) ? random(3) : random(8), random(3) ? random(3) : random(8)];
      slow = [random(2), random(2)];
      counting = [random(8) > 0, random(8) > 0];
      [main, second] = [Number(random(8) > 0), Number(random(8) > 0)];
      set('scale', (Number(counting[1]) << 7) | (speeds[1] << 4) | (Number(counting[0]) << 3) | speeds[0]);
      set('second', slow[1] * 2 + slow[0]);
      set('main_on', main);
      set('second_on', second);
    }
    const beat = Number(t % 5 === 0);
    beats += beat;
    const write = Number(random(t % 400 < 20 ? 2 : 150) === 0);
    const [place, din] = [random(8), random(4) ? random(256) : random(4)];
    set('ticks', t % 1024);
    set('beat', beat);
    set('beats', beats % 128);
    set('write', write);
    set('place', place);
    set('din', din);
    m.settle();
    if (see('dout') !== account.read(place)) say(`tick ${t}: register ${place} is ${see('dout')}, not ${account.read(place)}`);
    m.clock();
    account.ends = [0, 0];
    account.reaches = 0;
    let loud = 0;
    // The tick's two halves: each half of the timer counts as often as its divided clock ends a period within it.
    for (const part of [1, 2]) {
      for (const half of [0, 1] as const) {
        if (!account.on[half] || !counting[half] || (account.wide && half)) continue;
        const edge = slow[half] ? part === 1 && second && beat && beats % (1 << speeds[half]) === (1 << speeds[half]) - 1
          : main && (speeds[half] === 0 || (part === 1 && (4 * (t + 1)) % MAIN[speeds[half]] === 0));
        if (edge) account.step(half);
      }
      loud += Number(account.sounds());
    }
    if (write) account.write(place, din);
    m.settle();
    const got = [see('low_ends'), see('high_ends'), see('reaches'), see('loud')].join(' ');
    const want = [Math.min(1, account.ends[0]), Math.min(1, account.ends[1]), account.reaches, loud].join(' ');
    if (got !== want) say(`tick ${t}: the ends, the pivot and the sound are ${got}, not ${want}`);
  }
  return wrong;
}

// The display's commands: pairs of an address and a byte, after which the panel shows what `dark` says of a column, a
// row and the bytes written before: byte x of page p is mixed(p, x).
const mixed = (p: number, x: number): number => ((p * 131 + x) * 0x9e37 >> 5) & 255;
const kept = (x: number, y: number): number => (mixed(y >> 3, x) >> (y & 7)) & 1;
const DISPLAYS: { name: string; bytes: [data: 0 | 1, byte: number][]; dark: (x: number, y: number) => number }[] = [
  { name: 'as written', bytes: [], dark: kept },
  { name: 'from line 11 on', bytes: [[0, 0x4b]], dark: (x, y) => kept(x, (y + 11) % 64) },
  { name: 'inverse', bytes: [[0, 0xa7]], dark: (x, y) => 1 - kept(x, y) },
  { name: 'all dots', bytes: [[0, 0xa5]], dark: () => 1 },
  { name: 'off', bytes: [[0, 0xae]], dark: () => 0 },
  { name: 'upside down', bytes: [[0, 0xc8]], dark: (x, y) => kept(x, 63 - y) },
  { name: 'a byte at column 37 of page 3', bytes: [[0, 0xb3], [0, 0x12], [0, 0x05], [1, 0xa5]], dark: (x, y) => (y >> 3 === 3 && x === 37 ? (0xa5 >> (y & 7)) & 1 : kept(x, y)) },
  { name: 'columns counted from the right', bytes: [[0, 0xa1], [0, 0xb0], [0, 0x10], [0, 0x00], ...Array.from({ length: 132 }, (): [1, number] => [1, 0x0f])], dark: (x, y) => (y < 8 ? Number(y < 4) : kept(x, y)) },
  { name: 'the contrast is no command', bytes: [[0, 0x81], [0, 0xae]], dark: kept },
];

function display(files: { file: string; text: string }[], { bytes, dark }: (typeof DISPLAYS)[number]): string[] {
  const { machine: m } = new Session(elaborate(files, 'pokemini_lcd'), wasm);
  const send = (data: number, byte: number): void => {
    m.setInput('write', 1n);
    m.setInput('data', BigInt(data));
    m.setInput('din', BigInt(byte));
    m.settle();
    m.clock();
  };
  send(0, 0xe2);
  send(0, 0xaf);
  for (let p = 0; p < 9; p++) {
    send(0, 0xb0 + p);
    send(0, 0x10);
    send(0, 0x00);
    for (let x = 0; x < 132; x++) send(1, mixed(p, x));
  }
  for (const [data, byte] of bytes) send(data, byte);
  m.setInput('write', 0n);
  m.setInput('begin', 1n);
  m.settle();
  m.clock();
  m.setInput('begin', 0n);
  m.settle();
  let ticks = 0;
  for (; ticks < 20000 && Number(m.signal('shown')) === 0; ticks++) { m.clock(); m.settle(); }
  const picture = new Uint32Array(WIDTH * HEIGHT);
  m.copyMemory(m.memSlot('picture'), picture);
  const wrong: string[] = [];
  for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) {
    if (Number(picture[y * WIDTH + x] === 0x4e4e4e) !== dark(x, y)) wrong.push(`(${x}, ${y}) is not ${dark(x, y) ? 'dark' : 'light'}`);
  }
  return wrong;
}

export const pokemonMiniTestCard: Check = {
  id: 'pokemon-mini-test-card',
  machine: 'pokemon-mini',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = await Promise.all(POKEMON_MINI_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const items: ItemResult[] = [];
    const judge = (id: string, failures: string[]): void => { items.push({ id, passed: failures.length === 0 ? 1 : 0, total: 1, failures: failures.slice(0, 3) }); };
    const s = new Session(elaborate(files, 'pokemon_mini'), wasm);
    s.load('programs', pokemonMiniPrograms());
    s.load('cartridge', pokemonMiniCartridge());
    const picture = (): Uint8Array => {
      const { rgba } = s.run(FRAME * 2).frames.at(-1)!;
      return Uint8Array.from({ length: WIDTH * HEIGHT }, (_, k) => (rgba[4 * k] === 0x4e ? 1 : rgba[4 * k] === 0xff ? 0 : 2));
    };
    const differ = (got: Uint8Array, want: Uint8Array, first = 0, end = HEIGHT): string[] => {
      const out: string[] = [];
      for (let k = first * WIDTH; k < end * WIDTH; k++) if (got[k] !== want[k]) out.push(`(${k % WIDTH}, ${Math.floor(k / WIDTH)}) is ${got[k]}, not ${want[k]}`);
      return out;
    };
    s.run(500000);
    const untouched = picture();
    const meant = drawing(null);
    judge('the title', differ(untouched, meant, 0, 13));
    judge('the timers, the interrupts, the EEPROM and the calls, tried by the card', differ(untouched, meant, 13, 21));
    judge('the objects', differ(untouched, meant, 21, 37));
    judge('the buttons, untouched', differ(untouched, meant, 37));

    BUTTONS.forEach((name, bit) => {
      s.setInput('keys', 1n << BigInt(bit));
      s.run(3 * FRAME);
      const wide = s.run(FRAME).audio[0].channels[0];
      const samples = Array.from(wide, Number);
      const height = Math.max(...samples) - Math.min(...samples);
      const wrong = differ(picture(), drawing(bit));
      const { period, height: high } = TONES[name] ?? { period: 40, height: 0 };
      if (height !== high) wrong.push(`its samples span ${height}, not ${high}`);
      // The least shift at which the samples are the same again.
      let repeats = 1;
      while (repeats < 500 && samples.some((v, k) => k + repeats < samples.length && samples[k + repeats] !== v)) repeats++;
      if (repeats !== period / 40) wrong.push(`it repeats after ${repeats} samples, not ${period / 40}`);
      s.setInput('keys', 0n);
      s.run(12 * FRAME);
      wrong.push(...differ(picture(), meant).map((d) => `after it: ${d}`));
      judge(`the button ${name}`, wrong);
    });

    judge('a timer alone', timers(files));
    for (const one of DISPLAYS) judge(`the display alone: ${one.name}`, display(files, one));
    return { check: this.id, unit: 'part', items };
  },
};
