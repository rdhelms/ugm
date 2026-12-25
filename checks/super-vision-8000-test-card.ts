// UGM's test card for the Bandai Super Vision 8000 (machines/super-vision-8000, root super_vision_8000): a cartridge of
// UGM's own, which this file assembles (checks/z80asm.ts). It shows a title, the 64 signs in both ways, and a sign for each
// direction and key of the two hands, which turns around while it is held. The keys 1 to 8 of the left hand show, while
// held, the picture's memory as pixels in the modes 0 to 7, and those of the right hand the same in the other colours. The
// right hand's # shows the signs in the other colours, and the left hand's 9, * and 0 sound the three channels.
//
// The check runs the card from power-on on the WebAssembly tier (src/wasm.ts) and judges every dot of the picture against
// this file's own drawing of it, each direction and key held alone, the three tones, and the interrupts, one in each
// picture. The memory, the ports, the keys and the modes are those of MAME's sv8000.cpp and mc6847.cpp, and so are the
// signs' forms and the colours, which the drawing takes from the description.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { assembleZ80 } from './z80asm.ts';

export const SUPER_VISION_8000_FILES = ['machines/super-vision-8000/super_vision_8000.ugm', 'machines/z80/z80.ugm', 'machines/mc6847/mc6847.ugm', 'machines/ay38910/ay38910.ugm', 'machines/i8255/i8255.ugm'];
const FRAME = 262 * 114; // ticks
const [WIDTH, HEIGHT, TOP, LEFT] = [320, 243, 25, 32];
const PERIODS = [200, 150, 100]; // of the channels, in 16 cycles

const INPUTS = ['up', 'down', 'left', 'right', '1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];
const SIGNS = 'UDLR123456789*0#';
const LAMPS = [13 * 32 + 8, 14 * 32 + 8]; // the places of the left and of the right hand's
const TITLE = 'BANDAI SUPER VISION 8000';

// The sign's code of a character.
const code = (c: string): number => c.charCodeAt(0) & 63;

// The picture's memory, without a key: 512 signs, and behind them the pixels.
function memory(): number[] {
  const out = Array.from({ length: 3072 }, (_, k) => (k < 512 ? 32 : ((k * 73) ^ (k >> 3) ^ (k >> 6)) & 255));
  const write = (at: number, text: string): void => { [...text].forEach((c, k) => { out[at + k] = code(c); }); };
  write(32 + 9, 'UGM TEST CARD');
  write(3 * 32 + 4, TITLE);
  for (let k = 0; k < 128; k++) out[6 * 32 + k] = (k & 63) | (k >> 6 << 7); // the byte 0 is a space
  write(LAMPS[0] - 6, 'LEFT');
  write(LAMPS[1] - 6, 'RIGHT');
  LAMPS.forEach((at) => write(at, SIGNS));
  return out;
}
const list = (bytes: readonly number[]): string => Array.from({ length: Math.ceil(bytes.length / 16) }, (_, k) => ` defb ${bytes.slice(16 * k, 16 * k + 16).join(', ')}`).join('\n');

const PROGRAM = `
VRAM    equ 0xC000
COUNT   equ 0x8000      ; the interrupts so far
KEYS    equ 0x8002      ; for each hand: the 16 inputs, 1 held
 org 0
 di
 ld sp, 0x8400
 im 1
 jp start
 org 0x38
 push af
 push hl
 ld hl, (COUNT)
 inc hl
 ld (COUNT), hl
 pop hl
 pop af
 ei
 ret
start ld hl, picture
 ld de, VRAM
 ld bc, 512
 ldir
 ld hl, 512             ; the pixels: (k * 73) ^ (k >> 3) ^ (k >> 6)
fill push hl
 ld d, h
 ld e, l
 ld b, 3
times8 add hl, hl
 djnz times8
 add hl, de             ; k * 9
 ld b, 3
times64 add hl, hl
 djnz times64
 add hl, de             ; k * 73
 ld a, l
 ld h, d
 ld l, e
 ld b, 3
by8 srl h
 rr l
 djnz by8
 xor l
 ld b, 3
by64 srl h
 rr l
 djnz by64
 xor l
 ld hl, VRAM
 add hl, de
 ld (hl), a
 pop hl
 inc hl
 ld a, h
 cp 12
 jr nz, fill
 ld hl, 0
 ld (COUNT), hl
 ld a, 0x92             ; ports A and B read, C writes
 out (0x83), a
 ld hl, sound
 ld b, 11
 ld c, 0
set_sound ld d, (hl)
 inc hl
 call register
 inc c
 djnz set_sound
 ei

loop halt
 in a, (0x80)
 cpl
 ld b, a                ; the left hand's directions in bits 7 to 4
 and 15
 ld (KEYS + 2), a
 ld a, b
 rrca
 rrca
 rrca
 rrca
 and 15
 ld (KEYS), a
 xor a
 ld (KEYS + 1), a
 ld (KEYS + 3), a
 ld c, 0                ; each key: its hand's bit
 ld hl, places
each_key ld a, (hl)
 inc hl
 out (0x82), a          ; its column
 in a, (0x81)
 cpl
 and (hl)
 inc hl
 jr z, not_held
 push hl
 ld e, (hl)             ; where its bit goes
 inc hl
 ld d, (hl)
 inc hl
 ld a, (de)
 or (hl)
 ld (de), a
 pop hl
not_held inc hl
 inc hl
 inc hl
 inc c
 ld a, c
 cp 24
 jr nz, each_key

 ld a, (KEYS)           ; the lamps
 ld hl, VRAM + ${LAMPS[0]}
 call lamps
 ld a, (KEYS + 1)
 call lamps
 ld a, (KEYS + 2)
 ld hl, VRAM + ${LAMPS[1]}
 call lamps
 ld a, (KEYS + 3)
 call lamps

 ld a, (KEYS + 1)       ; the keys 9, * and 0 of the left hand
 rrca
 and 0x38
 rrca
 rrca
 rrca
 cpl
 and 7
 or 0x78
 ld d, a
 ld c, 7
 call register

 ld hl, (KEYS)          ; the mode
 ld b, 0
 call mode_of
 jr nz, set_mode
 ld hl, (KEYS + 2)
 ld b, 2
 call mode_of
 jr nz, set_mode
 ld a, (KEYS + 3)
 rlca
 rlca
 and 2
set_mode ld d, a
 ld c, 14
 call register
 jp loop

; The keys 1 to 8 in bits 11 to 4 of HL: the mode in A, with B, or none, with Z.
mode_of ld a, l
 and 0xF0
 ld l, a
 ld a, h
 and 15
 or l
 ret z
 rrca
 rrca
 rrca
 rrca
 ld l, a
 ld a, 8
next_mode srl l
 jr c, found_mode
 add a, 16
 jr next_mode
found_mode or b
 or a
 ret

; Turns the eight signs at HL around, each whose bit of A is 1.
lamps ld b, 8
one_lamp rrca
 res 7, (hl)
 jr nc, off
 set 7, (hl)
off inc hl
 djnz one_lamp
 ret

; Writes D into the sound generator's register C.
register ld a, c
 out (0xC1), a
 ld a, d
 out (0xC0), a
 ret

sound defb ${PERIODS.flatMap((p) => [p & 255, p >> 8]).join(', ')}, 0, 0x7F, 15, 15, 15
places
${[0, 1].flatMap((hand) => Array.from({ length: 12 }, (_, k) => ` defb ${7 & ~(1 << (k % 3))}, ${1 << (3 - Math.floor(k / 3) + (hand === 0 ? 4 : 0))}
 defw KEYS + ${2 * hand + ((4 + k) >> 3)}
 defb ${1 << ((4 + k) & 7)}`)).join('\n')}
picture
${list(memory().slice(0, 512))}
`;

export const superVision8000Cartridge = (): Uint8Array => assembleZ80(new Map([['card.asm', PROGRAM]]), 'card.asm').memory.slice(0, 0x1000);

// The modes 0 to 7: the bytes of a line, the lines of a row of bytes, and whether the pixels have two bits.
const MODES: [bytes: number, lines: number, two: boolean][] = [[16, 3, true], [16, 3, false], [32, 3, true], [16, 2, false], [32, 2, true], [32, 2, false], [32, 1, true], [32, 1, false]];

// The numbers of the colours of the picture that the card means, with one key held or none: `rows` gives each sign's 7.
function drawing(rows: readonly number[], hand: number, k: number): Uint8Array {
  const bytes = memory();
  if (k >= 0) bytes[LAMPS[hand] + k] |= 0x80;
  const mode = k >= 4 && k < 12 ? k - 4 : -1;
  const css = mode >= 0 ? hand : Number(hand === 1 && k === 15);
  const out = new Uint8Array(WIDTH * HEIGHT).fill(mode >= 0 ? 9 + 2 * css : 12 + 2 * css);
  for (let y = 0; y < 192; y++) for (let x = 0; x < 256; x++) {
    let color: number;
    if (mode < 0) {
      const byte = bytes[32 * Math.floor(y / 12) + (x >> 3)];
      const sign = byte === 0 ? 32 : byte & 63;
      const line = (y % 12) - 3;
      const dot = line >= 0 && line < 7 ? (rows[7 * sign + line] >> (7 - (x & 7))) & 1 : 0;
      color = 12 + 2 * css + (dot ^ (byte >> 7));
    } else {
      const [length, lines, two] = MODES[mode];
      const at = (length * Math.floor(y / lines) + Math.floor((x * length) / 256)) & 0xfff;
      const byte = at < 3072 ? bytes[at] : 255;
      const eighth = Math.floor((x * length) / 32) & 7; // which eighth of the byte
      color = two ? 4 * css + ((byte >> (6 - (eighth & 6))) & 3) : 8 + 2 * css + ((byte >> (7 - eighth)) & 1);
    }
    out[(TOP + y) * WIDTH + LEFT + x] = color;
  }
  return out;
}

export const superVision8000TestCard: Check = {
  id: 'super-vision-8000-test-card',
  machine: 'super-vision-8000',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = await Promise.all(SUPER_VISION_8000_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const numbers = (name: string): number[] => new RegExp(` ${name}: u\\d+\\[\\d+\\] = \\[([^\\]]*)\\]`).exec(files[2].text)![1].match(/0x[0-9A-F]+/g)!.map(Number);
    const [rows, colors] = [numbers('SIGNS_S68047'), numbers('COLORS_S68047')];
    const items: ItemResult[] = [];
    const judge = (id: string, failures: string[]): void => { items.push({ id, passed: failures.length === 0 ? 1 : 0, total: 1, failures: failures.slice(0, 3) }); };
    const s = new Session(elaborate(files, 'super_vision_8000'), wasm);
    s.load('cartridge', superVision8000Cartridge());
    const differ = (rgba: Uint8Array | Uint8ClampedArray, want: Uint8Array): string[] => {
      const out: string[] = [];
      want.forEach((c, k) => {
        const got = (rgba[4 * k] << 16) | (rgba[4 * k + 1] << 8) | rgba[4 * k + 2];
        if (got !== colors[c]) out.push(`(${k % WIDTH}, ${Math.floor(k / WIDTH)}) is ${got.toString(16)}, not ${colors[c].toString(16)}`);
      });
      return out;
    };
    const counted = (): number => { const ram = s.machine.memSlot('ram'); return Number(s.machine.memValue(ram, 0)) + 256 * Number(s.machine.memValue(ram, 1)); };
    const none = drawing(rows, 0, -1);
    judge('the picture without a key', differ(s.run(60 * FRAME).frames.at(-1)!.rgba, none));
    const before = counted();
    s.run(50 * FRAME);
    judge('50 interrupts in 50 pictures', counted() - before === 50 ? [] : [`${counted() - before}`]);
    for (const hand of [0, 1]) INPUTS.forEach((name, k) => {
      s.setInput(['left_hand', 'right_hand'][hand], 1n << BigInt(k));
      s.run(3 * FRAME);
      const ran = s.run(10 * FRAME);
      const wrong = differ(ran.frames.at(-1)!.rgba, drawing(rows, hand, k));
      const samples = ran.audio[0].channels[0];
      const middle = (Math.max(...samples) + Math.min(...samples)) / 2;
      let rises = 0;
      for (let n = 1; n < samples.length; n++) if (samples[n - 1] < middle && samples[n] >= middle) rises++;
      const channel = hand === 0 && k >= 12 && k < 15 ? k - 12 : -1;
      const wants = channel < 0 ? 0 : (10 * FRAME) / (16 * PERIODS[channel]);
      if (Math.abs(rises - wants) > 1) wrong.push(`the sound rises ${rises} times, not ${wants.toFixed(1)}`);
      judge(`the ${['left', 'right'][hand]} hand: ${name}`, wrong);
      s.setInput(['left_hand', 'right_hand'][hand], 0n);
    });
    return { check: this.id, unit: 'part', items };
  },
};
