// UGM's test card for VTech's Socrates (machines/socrates, root socrates): a start-up program of UGM's own, in place of VTech's, and a
// cartridge, which this file assembles (checks/z80asm.ts). The start-up program starts a cartridge that has the four bytes
// that VTech's looks for. The card shows a title, what its checks of the memory and the ports found, the last code that the keyboard sent
// and how many it has sent, and below them the sixteen colour numbers, of which 8 to 15 have another colour in each row; the rest of
// the RAM's 480 rows have a pattern. The keys 1 to 0 choose the first row that the picture shows, Q, W and E sound the first channel, the
// second, and both, A and B sound one of them louder with each press, and P silences them.
//
// The check runs the card from power-on on the WebAssembly tier (src/wasm.ts) and judges every dot of the picture against
// this file's own drawing of it, each key and button, the sounds, a key that is held, and the interrupts, one in each picture. The memory, the
// ports, the keys and the picture are those of MAME's socrates.cpp, the sound is that of its socrates_a.cpp, and the
// colours are computed here from the levels that MAME's author measured.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { FONT } from './neo-geo-pocket-rom.ts';
import { assembleZ80 } from './z80asm.ts';

export const SOCRATES_FILES = ['machines/socrates/socrates.ugm', 'machines/z80/z80.ugm'];
const FRAME = 228 * 262; // ticks
const [WIDTH, HEIGHT, ROWS] = [264, 228, 480];
const [COLORS_FROM, PATTERN_FROM] = [96, 228]; // the rows below the texts
const PERIODS = [99, 149];
const TEXTS: [row: number, column: number, text: string][] = [[1, 9, 'UGM TEST CARD'], [2, 10, 'VTECH SOCRATES'], [5, 3, 'CHECKS'], [7, 3, 'LAST KEY'], [9, 3, 'KEYS']];
const [FOUND, LAST, COUNTED] = [[5, 14], [7, 14], [9, 14]];

// The first rows that the keys 1, 0, 9, 8, 7, 6, 5, 4, 3 and 2 choose, in the order of their codes 0x4380 to 0x4389.
const FIRST_ROWS = [0, 1, 100, 228, 300, 479, 480, 500, 511, 252];

// The inputs, the bit of each, and its code.
type Key = { name: string; input: string; bit: number; code: number };
const KEYS: Key[] = [['', '', 'space', ...'ZYXWVUT'], [...'JSRQPONMLK'], [...'A.IHGFEDCB'], [...'1098765432'], ['+', '', 'ENTER', 'MENU', 'ANSWER', 'HELP', 'ERASE', '/', '*', '-']]
  .flatMap((row, r) => row.flatMap((name, n) => (name === '' ? [] : [{ name: `the key ${name}`, input: 'keys', bit: 10 * r + n, code: 0x4080 + 0x100 * r + n }])))
  .concat([{ name: 'the key SHIFT', input: 'keys', bit: 50, code: 0x5080 }]);
const PADS: Key[] = ['right', 'up', 'left', 'down'].map((way, k) => ({ name: `the left pad: ${way}`, input: 'left_pad', bit: k, code: 0x0080 + (1 << k) }))
  .concat(['down', 'left', 'up', 'right'].map((way, k) => ({ name: `the right pad: ${way}`, input: 'right_pad', bit: k, code: 0x0180 + 0x100 * ((1 << k) - 1) })))
  .concat([{ name: 'the left pad: red button', input: 'left_pad', bit: 4, code: 0x1080 }, { name: 'the right pad: red button', input: 'right_pad', bit: 4, code: 0x2080 }]);

const glyphs = FONT.slice(0, 16 * 64).match(/../g)!.map((b) => parseInt(b, 16)); // from the space on
const hex = (v: number, digits: number): string => v.toString(16).toUpperCase().padStart(digits, '0');

const ROM = `
 org 0
 di
 ld sp, 0xF7F0
 im 1
 ld a, 0x0C             ; the RAM's last 16 KiB at 0xC000
 out (8), a
 ld a, 0x10
 out (0), a
 ld hl, 0x7FF0
 ld de, marks
 ld b, 4
each_mark ld a, (de)
 cp (hl)
 jr nz, nothing
 inc hl
 inc de
 djnz each_mark
 jp 0x4000
nothing jr nothing
marks defb 0xAA, 0x55, 0xE7, 0x18
 org 0x38
 push af
 push hl
 ld hl, (0xF000)
 inc hl
 ld (0xF000), hl
 pop hl
 pop af
 ei
 ret
; The byte at HL with bank A at 0x4000, in A.
 org 0x100
 out (0), a
 ld a, (hl)
 push af
 ld a, 0x10
 out (0), a
 pop af
 ret
`;

const CARD = `
PEEK    equ 0x100
KEYS    equ 0xF002      ; the codes so far
LAST    equ 0xF004
LOUD1   equ 0xF006
LOUD2   equ 0xF007
CODES   equ 0xF200      ; the last 256 codes
 org 0x4000
 ld hl, 0
 ld (0xF000), hl
 ld (KEYS), hl
 ld (LAST), hl
 ld (LOUD1), hl
 call silence

 ld de, 0               ; the 480 rows
each_row ld a, e
 rla
 ld a, d
 rla
 or 0x0C
 out (8), a
 ld a, e
 and 127
 srl a
 ld l, 0
 rr l
 or 0x80
 ld h, a
 ld b, 128
 ld a, d
 or a
 jr nz, pattern
 ld a, e
 cp ${COLORS_FROM}
 jr c, empty
 cp ${PATTERN_FROM}
 jr c, colors
pattern ld c, 0
one_pattern ld a, c
 xor e
 ld (hl), a
 ld a, c
 add a, 5
 ld c, a
 inc hl
 djnz one_pattern
 jr row_done
empty ld (hl), 0
 inc hl
 djnz empty
 jr row_done
colors ld a, 128
 sub b
 rrca
 rrca
 rrca
 and 15
 ld c, a
 rlca
 rlca
 rlca
 rlca
 or c
 ld (hl), a
 inc hl
 djnz colors
row_done inc de
 ld a, d
 cp ${ROWS >> 8}
 jr nz, each_row
 ld a, e
 cp ${ROWS & 255}
 jr nz, each_row

 ld hl, 0xF800          ; the colours of the numbers 8 to 15 in each row
one_color ld a, h
 rrca
 rrca
 rrca
 and 0xE0
 add a, l
 ld (hl), a
 inc hl
 ld a, h
 or l
 jr nz, one_color

 ld a, 0x0C
 out (8), a
 xor a
 out (0x20), a
 out (0x21), a
 ld hl, texts
one_text ld e, (hl)
 inc hl
 ld d, (hl)
 inc hl
 ld a, d
 cp 0xFF
 jr z, texts_done
letters ld a, (hl)
 inc hl
 or a
 jr z, one_text
 call letter
 jr letters
texts_done
 ld de, ${0x8000 + 1024 * FOUND[0] + 4 * FOUND[1]}
 in a, (0x50)           ; what the keyboard's port has before the first key
 cp 0xFF
 jr nz, wrong1
 in a, (0x51)
 cp 0x8F
wrong1 call tell
 ld a, 0x20             ; nothing answers
 ld hl, 0x4000
 call PEEK
 cp 0xF3
 jr nz, wrong2
 in a, (0x10)
 cp 0xF3
 jr nz, wrong2
 in a, (0x20)
 cp 0xF3
 jr nz, wrong2
 in a, (0x30)
 cp 0xF3
 jr nz, wrong2
 in a, (0x60)
 cp 0xF3
 jr nz, wrong2
 in a, (0xFF)
 cp 0xF3
wrong2 call tell
 ld b, 16               ; the ROM's sixteen parts, also with bits 7 and 6 of the choice
 ld hl, 0x7FFF
rom_part ld a, b
 dec a
 or 0xC0
 call PEEK
 sub 0x9F
 cp b
 jr nz, wrong3
 djnz rom_part
wrong3 call tell
 ld a, 0x11             ; the cartridge's second part, and the first where its 32 KiB repeat
 call PEEK
 cp 0xB1
 jr nz, wrong4
 ld a, 0x1E
 call PEEK
 cp 0xB0
 jr nz, wrong4
 in a, (7)
 cp 0x10
wrong4 call tell
 ld b, 4                ; the RAM's four parts at 0x8000, and again as a part at 0xC000
ram_write ld a, b
 dec a
 or 0x0C
 out (0x0F), a
 ld a, b
 ld (0xBFF0), a         ; in the first three beside the picture's rows on this page, in the last beside the colours
 djnz ram_write
 ld a, 0xFC
 out (8), a
 in a, (9)
 cp 0xFC
 jr nz, wrong5
 ld a, (0xFFF0)
 cp 4
 jr nz, wrong5
 di
 xor a
 out (8), a
 ld a, (0xFFF0)
 ld c, a
 ld a, 0x04
 out (8), a
 ld a, (0xFFF0)
 rlca
 rlca
 or c
 ld c, a
 ld a, 0x0C
 out (8), a
 ld a, c
 cp 9
wrong5 call tell
 ; The bytes as they were.
 ld hl, 0xFFF0
 ld a, 0xD0
 ld (hl), a
 ld a, 0x0C
 out (8), a
 ld a, 0xEE
 call put_back
 ld a, 0x0D
 out (8), a
 ld a, ${(5 * 0x70) & 255 ^ 255}
 call put_back
 ld a, 0x0E
 out (8), a
 ld a, ${(5 * 0x70) & 255 ^ (383 & 255)}
 call put_back
 ld a, 0x0C
 out (8), a
 ld a, 0x3A             ; the state's bits 7 and 6 and 3 to 0
 out (0x40), a
 in a, (0x4F)
 and 0xCF
 cp 0x4A
 jr nz, wrong6
 ld a, 0xE5
 out (0x40), a
 in a, (0x40)
 and 0xCF
 cp 0x40
 jr nz, wrong6
 out (0x60), a
 in a, (0x40)
 and 0xCF
 cp 0x45
wrong6 call tell
 ld bc, 0               ; the state's bits 5 and 4 at 1 and at 0, together all four
 ld hl, 20000
watch in a, (0x40)
 ld c, a
 rrca
 rrca
 rrca
 rrca
 and 3                  ; 0 to 3: which of the four
 push hl
 ld hl, one_of
 add a, l
 ld l, a
 jr nc, no_carry
 inc h
no_carry ld a, (hl)
 pop hl
 or b
 ld b, a
 dec hl
 ld a, h
 or l
 jr nz, watch
 ld a, b
 cp 15
 call tell

 out (0x30), a
 out (0x50), a
 ei
show ld de, ${0x8000 + 1024 * LAST[0] + 4 * LAST[1]}
 ld a, (LAST + 1)
 call byte
 ld a, (LAST)
 call byte
 ld de, ${0x8000 + 1024 * COUNTED[0] + 4 * COUNTED[1]}
 ld a, (KEYS)
 call byte
loop ld c, 120              ; shows the last code when none has come for two looks of the receiver
wait in a, (0x51)
 bit 7, a
 jr nz, has_come
 inc hl
 dec hl
 dec c
 jr nz, wait
 jr show
has_come ld l, a
 in a, (0x50)
 ld h, a
 out (0x50), a          ; the next one
 ld (LAST), hl
 ex de, hl
 ld a, (KEYS)
 ld l, a
 inc a
 ld (KEYS), a
 ld h, 0
 add hl, hl
 ld a, h
 or CODES / 256
 ld h, a
 ld (hl), e
 inc hl
 ld (hl), d
 ld de, (LAST)
 ld a, d
 cp 0x43
 jr nz, other
 ld a, e                ; the keys 1 to 0: the first row
 and 15
 add a, a
 ld c, a
 ld b, 0
 ld hl, first_rows
 add hl, bc
 ld a, (hl)
 out (0x20), a
 inc hl
 ld a, (hl)
 out (0x21), a
 jr loop
other ld hl, actions
each_action ld a, (hl)
 inc hl
 or a
 jr z, loop
 ld b, (hl)
 inc hl
 ld c, (hl)
 inc hl
 push hl
 cp d
 jr nz, not_this
 ld a, b
 cp e
 jr nz, not_this
 ld a, c
 ld hl, loop
 ex (sp), hl
 ld hl, first_action
 add a, l
 ld l, a
 jr nc, no_carry2
 inc h
no_carry2 jp (hl)
not_this pop hl
 jr each_action

first_action
silence xor a
 out (0x12), a
 out (0x13), a
 ret
first_channel call silence
only_first ld a, ${PERIODS[0]}
 out (0x10), a
 ld a, 0x1F
 out (0x12), a
 ret
second_channel call silence
only_second ld a, ${PERIODS[1]}
 out (0x11), a
 ld a, 0x1F
 out (0x13), a
 ret
both call only_first
 jr only_second
louder1 call first_channel
 ld hl, LOUD1
 ld c, 0x12
louder ld a, (hl)
 inc a
 and 15
 ld (hl), a
 or 0x10
 out (c), a
 ret
louder2 call second_channel
 ld hl, LOUD2
 ld c, 0x13
 jr louder

put_back ld (0xBFF0), a
 ret
; Y if Z, else N, at DE.
tell ld a, 0x59
 jr z, letter
 ld a, 0x4E
; The character A at DE, which goes to the next place. Its dots have the numbers 7 and 0.
letter push hl
 push de
 push bc
 sub 32
 ld l, a
 ld h, 0
 add hl, hl
 add hl, hl
 add hl, hl
 ld bc, font
 add hl, bc
 ld b, 8
one_line push bc
 ld c, (hl)
 inc hl
 push de
 ld b, 4
two_dots xor a
 rl c
 jr nc, left_empty
 or 0x07
left_empty rl c
 jr nc, right_empty
 or 0x70
right_empty ld (de), a
 inc de
 djnz two_dots
 pop de
 ld a, e                ; a row further
 add a, 128
 ld e, a
 jr nc, same
 inc d
same pop bc
 djnz one_line
 pop bc
 pop de
 pop hl
 inc de
 inc de
 inc de
 inc de
 ret
byte push af
 rrca
 rrca
 rrca
 rrca
 call digit
 pop af
digit and 15
 cp 10
 jr c, decimal
 add a, 7
decimal add a, 0x30
 jr letter

one_of defb 1, 2, 4, 8
first_rows defw ${FIRST_ROWS.join(', ')}
actions defb 0x41, 0x83, first_channel - first_action, 0x40, 0x86, second_channel - first_action, 0x42, 0x86, both - first_action
 defb 0x42, 0x80, louder1 - first_action, 0x42, 0x89, louder2 - first_action, 0x41, 0x84, 0, 0
texts
${TEXTS.map(([row, column, text]) => ` defw ${0x8000 + 1024 * row + 4 * column}\n defb ${[...text].map((c) => c.charCodeAt(0)).join(', ')}, 0`).join('\n')}
 defw 0xFFFF
font defb ${glyphs.join(', ')}
 org 0x7FF0
 defb 0xAA, 0x55, 0xE7, 0x18
`;

export function socratesRom(): Uint8Array {
  const out = new Uint8Array(0x40000);
  out.set(assembleZ80(new Map([['rom.asm', ROM]]), 'rom.asm').memory.slice(0, 0x3ff0));
  for (let part = 0; part < 16; part++) out[0x4000 * part + 0x3fff] = 0xa0 + part;
  return out;
}
export function socratesCartridge(): Uint8Array {
  const out = new Uint8Array(0x8000);
  out.set(assembleZ80(new Map([['card.asm', CARD]]), 'card.asm').memory.slice(0x4000, 0x8000));
  [0x3fff, 0x7fff].forEach((at, k) => { out[at] = 0xb0 + k; });
  return out;
}

// The colours in 24 bits, from each hue's brightness for bits 7..4 of the number, how strong its colour is, and its angle.
const GREYS = [[0.355, 0.139, 0.205, 0, 0.569, 0.355, 0.419, 0.205, 0.502, 0.288, 0.358, 0.142, 0.72, 0.502, 0.571, 0.358], [0.69, 0.904, 0.83, 1.053, 0.91, 1.12, 1.053, 1.27, 0.84, 1.053, 0.99, 1.202, 1.053, 1.27, 1.202, 1.42]];
const BRIGHT: Record<number, number[]> = {
  0: GREYS[0], 15: GREYS[1],
  2: [0.574, 0.6565, 0.625, 0.71, 0.792, 0.87, 0.8425, 0.925, 0.724, 0.8055, 0.7825, 0.865, 0.94275, 1.0225, 0.99555, 1.07525],
  5: [0.4585, 0.382, 0.4065, 0.337, 0.6715, 0.5975, 0.6205, 0.5465, 0.6075, 0.531, 0.5555, 0.45, 0.8255, 0.7455, 0.774, 0.6985],
};
const STRONG: Record<number, number[]> = { 0: [0, 0, 0, 0], 15: [0, 0, 0, 0], 2: [0.125125, 0.27525, 0.230225, 0.384875], 5: [0.1235, 0.2695, 0.22625, 0.378] };
const ANGLES = [0, 90, 220, 150, 270, 40, 0, 315, 180, 210, 240, 300, 330, 60, 120, 0];
function color(number: number): number {
  const [hue, level] = [number & 15, number >> 4];
  const y = Math.min(1, (BRIGHT[hue]?.[level] ?? [0.52, 0.734, 0.667, 0.885][level >> 2]) / 1.42);
  const strong = (STRONG[hue] ?? [0.148, 0.3125, 0.26475, 0.42075])[level & 3] / 0.42075;
  const angle = (ANGLES[hue] / 180) * Math.PI;
  const [i, q] = [0.5957 * Math.cos(angle) * strong, 0.5226 * Math.sin(angle) * strong];
  return [y + 0.9563 * i + 0.621 * q, y - 0.2721 * i - 0.6474 * q, y - 1.107 * i + 1.7046 * q]
    .reduce((rgb, v) => (rgb << 8) | Math.trunc(Math.min(1, Math.max(0, v)) ** (1 / 1.5) * 255), 0);
}
const COLORS = Array.from({ length: 256 }, (_, n) => color(n));
const LOUD = [0, 61, 100, 132, 158, 183, 201, 218, 233, 242, 253, 255, 250, 240, 224, 211];
const loud1 = (n: number): number => 8 * Math.trunc(LOUD[n] * 9.4);
const loud2 = (n: number): number => 8 * 4 * LOUD[n];

// The picture that the card means from this row on.
function drawing(first: number, last: number, keys: number): Uint32Array {
  const texts = [...TEXTS, [...FOUND, 'YYYYYYY'], [...LAST, hex(last, 4)], [...COUNTED, hex(keys & 255, 2)]] as typeof TEXTS;
  const number = (row: number, x: number): number => {
    if (row >= PATTERN_FROM) return ((((x >> 1) * 5) ^ row) >> (4 * (x & 1))) & 15;
    if (row >= COLORS_FROM) return x >> 4;
    const at = texts.find(([r, column, text]) => r === row >> 3 && x >> 3 >= column && x >> 3 < column + text.length);
    return at && (glyphs[8 * (at[2].charCodeAt((x >> 3) - at[1]) - 32) + (row & 7)] >> (7 - (x & 7))) & 1 ? 7 : 0;
  };
  const out = new Uint32Array(WIDTH * HEIGHT);
  for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) {
    const n = number((first + y) % ROWS, Math.min(x, 255));
    // The row by which it takes its colours is not counted from 0 again after the last.
    out[y * WIDTH + x] = COLORS[n < 7 ? 0x30 + n : n === 7 ? 0xf7 : (32 * n + first + y) & 255];
  }
  return out;
}

export const socratesTestCard: Check = {
  id: 'socrates-test-card',
  machine: 'socrates',
  async run(env: CheckEnv): Promise<CheckResult> {
    const s = new Session(elaborate(await Promise.all(SOCRATES_FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'socrates'), wasm);
    s.load('rom', socratesRom());
    s.load('cartridge', socratesCartridge());
    const items: ItemResult[] = [];
    const judge = (id: string, failures: string[]): void => { items.push({ id, passed: failures.length === 0 ? 1 : 0, total: 1, failures: failures.slice(0, 3) }); };
    const word = (at: number): number => { const ram = s.machine.memSlot('ram'); return Number(s.machine.memValue(ram, at)) + 256 * Number(s.machine.memValue(ram, at + 1)); };
    let [first, last, keys] = [0, 0, 0];
    const differ = (rgba: Uint8Array | Uint8ClampedArray): string[] => {
      const out: string[] = [];
      drawing(first, last, keys).forEach((c, k) => {
        const got = (rgba[4 * k] << 16) | (rgba[4 * k + 1] << 8) | rgba[4 * k + 2];
        if (got !== c) out.push(`(${k % WIDTH}, ${Math.floor(k / WIDTH)}) is ${got.toString(16)}, not ${c.toString(16)}`);
      });
      return out;
    };
    judge('the picture before a key', differ(s.run(260 * FRAME).frames.at(-1)!.rgba));
    const before = word(0xf000);
    s.run(50 * FRAME);
    judge('50 interrupts in 50 pictures', word(0xf000) - before === 50 ? [] : [`${word(0xf000) - before}`]);

    const press = ({ input, bit, code }: Key): void => {
      s.setInput(input, 1n << BigInt(bit));
      s.run(2 * FRAME);
      s.setInput(input, 0n);
      s.run(2 * FRAME);
      keys++;
      last = code;
      if (code >> 8 === 0x43) first = FIRST_ROWS[code & 15];
    };
    for (const key of [...KEYS, ...PADS]) {
      press(key);
      judge(key.name, differ(s.run(2 * FRAME).frames.at(-1)!.rgba));
    }
    const named = (name: string): Key => KEYS.find((k) => k.name === `the key ${name}`)!;
    s.setInput('keys', (1n << 50n) | (1n << BigInt(named('K').bit)) | (1n << BigInt(named('S').bit)));
    s.run(2 * FRAME);
    s.setInput('keys', 0n);
    s.run(2 * FRAME);
    keys++;
    last = 0x5189;
    judge('SHIFT and two keys, of which the left one of the row is told', differ(s.run(2 * FRAME).frames.at(-1)!.rgba));

    // How often the sound rises in 40 pictures, and by how much.
    const sound = (id: string, channel: number | null, height: number): void => {
      const samples = [0, 1, 2, 3].flatMap(() => [...s.run(10 * FRAME).audio[0].channels[0]]);
      let [rises, top] = [0, 0];
      samples.forEach((v, n) => { top = Math.max(top, v - samples[0]); if (n > 0 && v > samples[n - 1]) rises++; });
      const bottom = samples.reduce((a, b) => Math.min(a, b), Infinity);
      const wrong = samples.reduce((a, b) => Math.max(a, b), -Infinity) - bottom === height ? [] : [`it is ${top} high, not ${height}`];
      const wants = channel === null || height === 0 ? null : (40 * FRAME) / 128 / (2 * (PERIODS[channel] + 1));
      if (wants !== null && Math.abs(rises - wants) > 1) wrong.push(`it rises ${rises} times, not ${wants.toFixed(1)}`);
      judge(id, wrong);
    };
    press(named('Q'));
    sound('the first channel', 0, loud1(15));
    press(named('W'));
    sound('the second channel', 1, loud2(15));
    press(named('E'));
    sound('both channels', null, loud1(15) + loud2(15));
    press(named('P'));
    sound('silence', null, 0);
    // Since the keys that have been pressed before, the first channel is at loudness 1 and the second too.
    for (const [name, channel, loud] of [['A', 0, loud1], ['B', 1, loud2]] as const) for (let n = 2; n < 18; n++) { press(named(name)); sound(`channel ${channel + 1} at loudness ${n & 15}`, channel, loud(n & 15)); }

    s.setInput('keys', 1n << BigInt(named('Z').bit));
    s.run(20 * FRAME);
    s.setInput('keys', 0n);
    s.run(4 * FRAME);
    const came = (word(0xf002) - keys) & 255;
    const looks = (20 * FRAME * 9) / 20 / 3000;
    const codes = Array.from({ length: came }, (_, k) => word(0xf200 + 2 * ((keys + k) & 255)));
    const wrong = codes.flatMap((c, k) => { const want = k === 0 || k % 2 === 1 ? 0x4083 : 0x0080; return c === want ? [] : [`code ${k} is ${hex(c, 4)}, not ${hex(want, 4)}`]; });
    if (Math.abs(came - (1 + looks - 32)) > 3) wrong.push(`${came} codes, not about ${Math.round(1 + looks - 32)}`);
    judge('a key that is held', wrong);
    return { check: this.id, unit: 'part', items };
  },
};
