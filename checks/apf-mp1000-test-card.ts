// UGM's test card for the APF MP1000 (machines/apf-mp1000, root apf_mp1000): a start-up program of UGM's own, in place of
// APF's, and a cartridge, which this file assembles (checks/asm6800.ts). It shows a title, the 64 signs in both ways, the blocks
// of colour, and a sign for each direction and key of the two hands, which turns around while it is held. While they are held, the
// left hand's keys 1 and 2 each sound a tone, 3 and 4 show the picture as shapes of 4 x 16 and 8 x 16 pixels, 5 shows the first with one shape
// held in the latch, and 6 the signs with their colour held.
//
// The check runs the card from power-on on the WebAssembly tier (src/wasm.ts) and judges every dot of the picture against
// this file's own drawing of it, each direction and key held alone, the tones, and the interrupts, one in each picture; and then the
// machine with a cartridge that has RAM. The memory, the ports, the keys, and the ways of the picture are those of MAME's
// apf.cpp and mc6847.cpp, and so are the signs' forms and the colours, which the drawing takes from the description.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { assemble6800 } from './asm6800.ts';

export const APF_MP1000_FILES = ['machines/apf-mp1000/apf_mp1000.ugm', 'machines/m6800/m6800.ugm', 'machines/mos6520/mos6520.ugm', 'machines/mc6847/mc6847.ugm'];
const FRAME = 262 * 114; // ticks
const [WIDTH, HEIGHT, TOP, LEFT] = [320, 243, 25, 32];
const DELAYS = [80, 40]; // of the two tones, in 6 cycles

// The inputs, and the letter of each. A hand's lamps are in the order in which port A gives its keys, 4 of a column.
const INPUTS = ['up', 'down', 'left', 'right', 'fire', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0', 'clear'];
const SIGNS = 'UDLRF1234567890C';
const ORDER = '1047DRUL3C692F58';
const LAMPS = [13 * 32 + 8, 14 * 32 + 8]; // the places of the left and of the right hand's
const HAS_RAM = 2 * 32 + 30;
const HELD = 9 * 32 + 31; // the choice that the picture before key 5's, key 4's, read last

const code = (c: string): number => c.charCodeAt(0) & 63;

// The RAM without a key: the choice of shapes, and from 0x200 on the signs, which are the shapes too.
function memory(ram: boolean): number[] {
  const out = Array.from({ length: 1024 }, (_, k) => (k >= 512 ? 32 : ((k * 73) ^ (k >> 3)) & ([0, 31].includes(k & 31) ? 0xbf : 0xff)));
  const write = (at: number, text: string): void => { [...text].forEach((c, k) => { out[512 + at + k] = code(c); }); };
  write(32 + 9, 'UGM TEST CARD');
  write(3 * 32 + 11, 'APF MP1000');
  out[512 + HAS_RAM] = code(ram ? 'R' : 'N');
  for (let k = 0; k < 128; k++) out[512 + 5 * 32 + k] = k;
  for (let k = 0; k < 128; k++) out[512 + 9 * 32 + k] = 128 + k;
  write(LAMPS[0] - 6, 'LEFT');
  write(LAMPS[1] - 6, 'RIGHT');
  LAMPS.forEach((at) => write(at, ORDER));
  out[1023] |= 0x40;
  return out;
}
const list = (bytes: readonly number[]): string => Array.from({ length: Math.ceil(bytes.length / 16) }, (_, k) => ` .byte ${bytes.slice(16 * k, 16 * k + 16).join(', ')}`).join('\n');

const ROM = `
 .org $5800             ; one of the start-up program's places
start: SEI
 LDS #$05AF             ; one of the RAM's
 JMP $8000
 .org $5FF8
 .word $8003, start, start, start
`;

const CARD = `
PORTA = $2000
CRA = $2001
PORTB = $2002
CRB = $2003
COUNT = $1B0            ; the interrupts so far
KEYS = $1B2             ; what port A gave in each column, 1 held
TONE = $1B6
MODE = $1B7
LEFTS = $1B8
FROM = $1BA
TO = $1BC
 .org $8000
 JMP start
 JMP picture_done
start: CLRA             ; the choice of shapes: (k * 73) ^ (k >> 3), without bit 6 in the outer columns
 STAA CRA
 STAA CRB
 STAA PORTA
 LDAA #$CF
 STAA PORTB
 LDX #0
 CLRA                   ; k * 73
choices: STX FROM
 PSHA
 LDAB FROM
 LSRB
 LDAB FROM+1
 RORB
 LSRB
 LSRB
 STAB TO
 EORA TO
 LDAB FROM+1
 ANDB #31
 BEQ outer
 CMPB #31
 BNE inner
outer: ANDA #$BF
inner: LDAB FROM
 BEQ keep
 LDAB FROM+1
 ANDB #$E0
 CMPB #$A0              ; the stack and the program's variables are here
 BEQ skip
keep: STAA 0,X
skip: PULA
 ADDA #73
 INX
 CPX #$200
 BNE choices
 LDX #signs
 STX FROM
 LDX #$200
 STX TO
copy: LDX FROM
 LDAA 0,X
 INX
 STX FROM
 LDX TO
 STAA 0,X
 INX
 STX TO
 CPX #$400
 BNE copy
 LDAA #$A5              ; has the cartridge RAM?
 STAA $9800
 COMA
 STAA $9BFF
 LDAA $9800
 CMPA #$A5
 BNE none
 LDAA $9BFF
 CMPA #$5A
 BNE none
 LDAA #${code('R')}
 STAA $${(0x200 + HAS_RAM).toString(16)}
none: LDX #0
 STX COUNT
 CLR TONE
 CLR MODE
 LDAA #$3C              ; CA2 high
 STAA CRA
 LDAA #$3D              ; CB2 high, CB1's fall interrupts
 STAA CRB
 CLR PORTB
 CLI
main: LDAA TONE
 BEQ main
 LDAB CRB
 EORB #8
 STAB CRB
wait: DECA
 BNE wait
 BRA main

picture_done: LDX COUNT
 INX
 STX COUNT
 LDAA PORTB
${[0, 1, 2, 3].map((n) => ` LDAA #${15 & ~(1 << n)}\n ORAA MODE\n STAA PORTB\n LDAB PORTA\n COMB\n STAB KEYS+${n}`).join('\n')}
 LDX #$${(0x200 + LAMPS[0]).toString(16)}
${[0, 1, 2, 3].map((n) => ` LDAB KEYS+${n}\n LSRB\n LSRB\n LSRB\n LSRB\n JSR four`).join('\n')}
 LDX #$${(0x200 + LAMPS[1]).toString(16)}
${[0, 1, 2, 3].map((n) => ` LDAB KEYS+${n}\n JSR four`).join('\n')}
 CLR TONE
 CLR MODE
 LDAB #$3C
 LDAA KEYS              ; 1 and 4
 BITA #$10
 BEQ no1
 LDAA #${DELAYS[0]}
 STAA TONE
no1: LDAA KEYS
 BITA #$40
 BEQ no4
 LDAA #$C0
 STAA MODE
no4: LDAA KEYS+3        ; 2 and 5
 BITA #$10
 BEQ no2
 LDAA #${DELAYS[1]}
 STAA TONE
no2: LDAA KEYS+3
 BITA #$40
 BEQ no5
 LDAA #$80
 STAA MODE
 LDAB #$34
no5: LDAA KEYS+2        ; 3 and 6
 BITA #$10
 BEQ no3
 LDAA #$80
 STAA MODE
no3: LDAA KEYS+2
 BITA #$40
 BEQ no6
 LDAB #$34
no6: STAB CRA
 LDAA MODE
 STAA PORTB
 RTI

; Turns the four signs at X around, each whose bit of B is 1.
four: LDAA #4
 STAA LEFTS
one: LDAA 0,X
 ANDA #$BF
 LSRB
 BCC off
 ORAA #$40
off: STAA 0,X
 INX
 DEC LEFTS
 BNE one
 RTS

 .org $8800
signs:
${list(memory(false).slice(512))}
`;

const placed = (source: string, from: number, length: number): Uint8Array => {
  const out = new Uint8Array(length).fill(0xff);
  for (const [at, byte] of assemble6800(source)) out[at - from] = byte;
  return out;
};
export const apfMp1000Rom = (): Uint8Array => placed(ROM, 0x5800, 0x800);
export const apfMp1000Cartridge = (): Uint8Array => placed(CARD, 0x8000, 0x1000);

// The numbers of the colours of the picture that the card means, with one key held or none: `rows` gives each sign's 7.
function drawing(rows: readonly number[], ram: boolean, lower: number, hand: number, k: number): Uint8Array {
  const bytes = memory(ram);
  if (k >= 0) bytes[512 + LAMPS[hand] + ORDER.indexOf(SIGNS[k])] |= 0x40;
  const key = hand === 0 && k >= 0 ? SIGNS[k] : '';
  const graphics = ['3', '4', '5'].includes(key);
  const out = new Uint8Array(WIDTH * HEIGHT).fill(graphics ? 9 : 8);
  for (let y = 0; y < 192; y++) for (let x = 0; x < 256; x++) {
    const column = x >> 3;
    let color: number;
    if (graphics) {
      const at = (32 * y + column - (key === '4' ? lower : 0)) & 0x1fff;
      const chosen = bytes[key === '5' ? HELD : ((at >> 9) << 5) | (at & 31)];
      const byte = bytes[512 + ((chosen & 31) << 4) + ((at >> 5) & 15)];
      const css = (chosen >> 6) & 1;
      color = key === '4' ? 8 + 2 * css + ((byte >> (7 - (x & 7))) & 1) : 4 * css + ((byte >> (6 - (x & 6))) & 3);
    } else {
      const byte = bytes[512 + 32 * Math.floor(y / 12) + column];
      if (byte & 128) color = (byte >> (3 - (y % 12 >= 6 ? 2 : 0) - ((x >> 2) & 1))) & 1 ? (byte >> 4) & 7 : 8;
      else {
        const line = (y % 12) - 3;
        const dot = line >= 0 && line < 7 ? (rows[7 * (byte & 63) + line] >> (7 - (x & 7))) & 1 : 0;
        const turned = (byte >> 6) & 1;
        color = (key === '6' || turned ? 14 : 12) + (dot ^ turned);
      }
    }
    out[(TOP + y) * WIDTH + LEFT + x] = color;
  }
  return out;
}

export const apfMp1000TestCard: Check = {
  id: 'apf-mp1000-test-card',
  machine: 'apf-mp1000',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = await Promise.all(APF_MP1000_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const numbers = (name: string): number[] => new RegExp(` ${name}: u\\d+\\[\\d+\\] = \\[([^\\]]*)\\]`).exec(files[3].text)![1].match(/0x[0-9A-F]+/g)!.map(Number);
    const [rows, colors] = [numbers('SIGNS'), numbers('COLORS')];
    const items: ItemResult[] = [];
    const judge = (id: string, failures: string[]): void => { items.push({ id, passed: failures.length === 0 ? 1 : 0, total: 1, failures: failures.slice(0, 3) }); };
    const differ = (rgba: Uint8Array | Uint8ClampedArray, want: Uint8Array): string[] => {
      const out: string[] = [];
      want.forEach((c, k) => {
        const got = (rgba[4 * k] << 16) | (rgba[4 * k + 1] << 8) | rgba[4 * k + 2];
        if (got !== colors[c]) out.push(`(${k % WIDTH}, ${Math.floor(k / WIDTH)}) is ${got.toString(16)}, not ${colors[c].toString(16)}`);
      });
      return out;
    };
    const started = (root: string): Session => {
      const s = new Session(elaborate(files, root), wasm);
      s.load('rom', apfMp1000Rom());
      s.load('cartridge', apfMp1000Cartridge());
      return s;
    };
    const s = started('apf_mp1000');
    judge('the picture without a key', differ(s.run(20 * FRAME).frames.at(-1)!.rgba, drawing(rows, false, 0x400, 0, -1)));
    const ram = s.machine.memSlot('ram');
    const counted = (): number => 256 * Number(s.machine.memValue(ram, 0x1b0)) + Number(s.machine.memValue(ram, 0x1b1));
    const before = counted();
    s.run(50 * FRAME);
    judge('50 interrupts in 50 pictures', counted() - before === 50 ? [] : [`${counted() - before}`]);
    for (const hand of [0, 1]) INPUTS.forEach((name, k) => {
      s.setInput(['left_hand', 'right_hand'][hand], 1n << BigInt(k));
      s.run(3 * FRAME);
      const ran = s.run(10 * FRAME);
      const wrong = differ(ran.frames.at(-1)!.rgba, drawing(rows, false, 0x400, hand, k));
      const samples = ran.audio[0].channels[0];
      const middle = (Math.max(...samples) + Math.min(...samples)) / 2;
      let rises = 0;
      for (let n = 1; n < samples.length; n++) if (samples[n - 1] < middle && samples[n] >= middle) rises++;
      // A half of the wave is 6 cycles a step and 23 more; the interrupts, a tenth of the time, hold it up.
      const most = hand === 0 && (name === '1' || name === '2') ? (10 * FRAME) / (4 * (6 * DELAYS[Number(name) - 1] + 23)) : 0;
      if (rises > most || rises < 0.85 * most) wrong.push(`the sound rises ${rises} times, not up to ${most.toFixed(1)}`);
      judge(`the ${['left', 'right'][hand]} hand: ${name}`, wrong);
      s.setInput(['left_hand', 'right_hand'][hand], 0n);
      s.run(2 * FRAME);
    });
    const other = started('apf_mp1000(CART_RAM = 1, LOWER = 0x120)');
    judge('a cartridge with RAM', differ(other.run(20 * FRAME).frames.at(-1)!.rgba, drawing(rows, true, 0x120, 0, -1)));
    other.setInput('left_hand', 1n << BigInt(SIGNS.indexOf('4')));
    judge('a cartridge with RAM: the shapes of 8 x 16 pixels', differ(other.run(3 * FRAME).frames.at(-1)!.rgba, drawing(rows, true, 0x120, 0, SIGNS.indexOf('4'))));
    return { check: this.id, unit: 'part', items };
  },
};
