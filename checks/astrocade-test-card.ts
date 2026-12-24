// UGM's test card for the Bally Astrocade (machines/astrocade, root astrocade): a start-up program and a cartridge of UGM's
// own, which this file assembles (checks/z80asm.ts). The start-up program only goes to the cartridge. The card writes its
// letters through the function generator, shows seven colours at once by changing them at a line's interrupt, writes a
// pattern in each of the generator's ways, counts the interrupts of a line that passes while the processor does not look,
// in both of the interrupt's modes, and shows the controllers, the knobs and the keys. The triggers of controllers 1 and 2
// and their sticks to the right sound the three tones and the noise; the trigger of controller 3 shows the fine picture,
// and that of controller 4 moves the line between the two sets of colours and changes the dot outside the memory.
//
// The check runs the card from power-on on the WebAssembly tier (src/wasm.ts) and judges:
// - each part of the picture: every dot, as this file's own drawing of the texts, patterns and lamps gives it, with the
//   hues by the angles that MAME's palette is computed from (of the four lines in which the band's colours change, only
//   where they hold nothing but dot 0, which has one colour in both sets);
// - each direction, trigger and key, held alone: its lamp alone is lit, and it changes the picture as said above;
// - each sound: the samples after which it repeats and its height, or, for the noise, that each bit follows from two
//   before it, and for the vibrato, the lengths of the tone's halves and the time between them;
// - a cartridge of 256 and one of 512 KiB: the card, moved to its last bank, finds each bank that it chooses.
// The memory, the ports, the interrupts, the generator and the sound are those of MAME's astrohome.cpp, astrocde_v.cpp and
// sound/astrocde.cpp.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { FONT } from './neo-geo-pocket-rom.ts';
import { assembleZ80 } from './z80asm.ts';

export const ASTROCADE_FILES = ['machines/astrocade/astrocade.ugm', 'machines/astrocade/picture.ugm', 'machines/astrocade/sound.ugm', 'machines/z80/z80.ugm'];
const FRAME = Math.ceil((262 * 455) / 4); // ticks
const [WIDTH, HEIGHT] = [352, 240];
const [ACROSS, ROWS] = [20, 11]; // characters of 8 x 8 dots
const SHOWN = 8 * ROWS; // lines of dots

// The sets of four colours, left (dots 0 to 3 of colours 4 to 7) and right (colours 0 to 3), usually and in the band.
const [BLUE, WHITE, RED, YELLOW] = [0xf9, 0x07, 0x5a, 0x7e];
const USUAL = { left: [BLUE, 0x04, RED, WHITE], right: [BLUE, 0x04, RED, YELLOW] };
const BAND = { left: [BLUE, 0x07, 0x7d, 0xa4], right: [BLUE, 0x5b, 0xda, 0x24] };
const rightThenLeft = (s: typeof USUAL): number[] => [...s.right, ...s.left];

const TEXTS: [row: number, column: number, text: string][] = [[0, 3, 'UGM TEST CARD'], [1, 2, 'BALLY ASTROCADE'], [3, 0, 'GENERATOR'], [3, 14, 'INT 10'], [5, 0, 'UP'], [6, 0, 'DOWN'], [7, 0, 'LEFT'], [8, 0, 'RIGHT'], [9, 0, 'TRIG'], [10, 0, 'KNOBS']];
const COUNTS: [row: number, column: number] = [3, 18];
const KNOBS: [row: number, column: number][] = [[10, 6], [10, 9]];
const MET: [row: number, column: number] = [4, 17];
const HANDS = 4;
const INPUTS = ['UP', 'DOWN', 'LEFT', 'RIGHT', 'TRIGGER'];
const handLamp = (hand: number, k: number): [number, number] => [5 + k, 7 + hand];
const keyLamp = (key: number): [number, number] => [5 + (key % 6), 18 - Math.floor(key / 6)];

// What the generator is told, the bytes that are written, over what, and what is then in the memory. The bytes of
// PATTERN are 0123, 3210 and 1122 in dots; each case writes four bytes a line, 8 lines.
type Way = { name: string; control: number; expand?: number; written: number[]; over?: number[]; gives: number[] };
const WAYS: Way[] = [
  { name: 'moved by three dots', control: 0x03, written: [0x1b, 0xe4, 0x00, 0x00], gives: [0x00, 0x6f, 0x90, 0x00] },
  { name: 'turned', control: 0x04, written: [0x1b, 0x1b, 0xe4, 0xe4, 0, 0, 0, 0], gives: [0xf0, 0xa5, 0x5a, 0x0f] },
  { name: 'left for right, moved by one', control: 0x41, written: [0x1b, 0x00, 0x05, 0x00], gives: [0x90, 0x03, 0x40, 0x01] },
  { name: 'ORed', control: 0x10, written: [0x1b, 0x0c, 0x00, 0x00], over: [0x00, 0xc0, 0x24, 0x00], gives: [0x1b, 0xcc, 0x24, 0x00] },
  { name: 'XORed, expanded', control: 0x28, expand: 0x0b, written: [0x50, 0x50, 0xa0, 0x00], over: [0x0c, 0x00, 0x00, 0x00], gives: [0xe2, 0xff, 0xbb, 0xff] },
];
const wayPlace = (k: number): [row: number, byte: number] => [4, 6 * k + 1]; // the row of characters, and the byte in the line
// Where two dots not 0 met when the last way was written: in its first byte (bits 7..4: at the last write, none).
const MET_SHOWN = '04';

const letter = (code: number): number[] => Array.from({ length: 8 }, (_, y) => { const at = 16 * (code - 32) + 2 * y; return parseInt(FONT.slice(at, at + 2), 16); });
const DISC = [0x3c, 0x7e, 0xff, 0xff, 0xff, 0xff, 0x7e, 0x3c];
const doubled = (bits: number, dot: number): number[] => [bits >> 4, bits & 15].map((half) => [3, 2, 1, 0].reduce((v, k) => (v << 2) | ((half >> k) & 1 ? dot : 0), 0));
const lampBytes = (lit: boolean): number[] => DISC.flatMap((bits) => doubled(bits, lit ? 3 : 1));

// The memory that the card means: 40 bytes a line.
function memory(held: { hand?: [number, number]; key?: number; knobs?: [number, number] }): Uint8Array {
  const out = new Uint8Array(40 * SHOWN);
  const write = (row: number, column: number, bytes: number[]): void => bytes.forEach((b, k) => { out[320 * row + 40 * (k >> 1) + 2 * column + (k & 1)] = b; });
  const text = (row: number, column: number, s: string): void => [...s].forEach((c, k) => write(row, column + k, letter(c.charCodeAt(0)).flatMap((bits) => doubled(bits, 3))));
  TEXTS.forEach(([row, column, s]) => text(row, column, s));
  for (let y = 1; y < 7; y++) for (let x = 0; x < 40; x++) out[320 * 2 + 40 * y + x] = [0x00, 0x55, 0xaa, 0xff][Math.floor((x % 20) / 5)];
  WAYS.forEach((way, k) => { const [row, byte] = wayPlace(k); for (let y = 0; y < 8; y++) way.gives.forEach((b, x) => { out[320 * row + 40 * y + byte + x] = b; }); });
  text(...MET, MET_SHOWN);
  for (let hand = 0; hand < HANDS; hand++) INPUTS.forEach((_, k) => write(...handLamp(hand, k), lampBytes(held.hand?.[0] === hand && held.hand[1] === k)));
  for (let key = 0; key < 24; key++) write(...keyLamp(key), lampBytes(held.key === key));
  KNOBS.forEach((place, k) => text(...place, (held.knobs ?? [255, 255])[k].toString(16).toUpperCase().padStart(2, '0')));
  return out;
}

// The colour of a hue and a brightness, as MAME computes it: 0xBBGGRR.
function hue(colour: number): number {
  const f = Math.fround;
  const angle = ((colour >> 3) / 32) * 2 * Math.PI;
  const [ry, by] = colour >> 3 ? [f(0.75 * Math.sin(angle)), f(1.15 * Math.cos(angle))] : [0, 0];
  const y = f((2 * (colour & 7)) / 15);
  const part = (v: number): number => Math.max(0, Math.min(255, Math.trunc(f(v * 255))));
  return part(f(ry + y)) | (part(f(f(f(y - f(f(0.299) * f(ry + y))) - f(f(0.114) * f(by + y))) / f(0.587))) << 8) | (part(f(by + y)) << 16);
}

// The picture that the memory gives.
function drawing(bytes: Uint8Array, ways: { fine?: boolean; split?: number; outside?: number } = {}): Uint32Array {
  const { fine = false, split = 20, outside = 0 } = ways;
  return Uint32Array.from({ length: WIDTH * HEIGHT }, (_, at) => {
    const [x, y] = [(at % WIDTH) - 16, Math.floor(at / WIDTH) - 22];
    const lines = fine ? 44 : 2 * SHOWN;
    const byte = fine ? 80 * y + (x >> 2) : 40 * (y >> 1) + (x >> 3);
    const dot = x >= 0 && x < 320 && y >= 0 && y < lines ? (bytes[byte] >> (6 - 2 * ((fine ? x : x >> 1) & 3))) & 3 : outside;
    const set = y >= 34 && y < 46 ? BAND : USUAL;
    return hue((x < 8 * split ? set.left : set.right)[dot]);
  });
}

const list = (bytes: number[]): string => Array.from({ length: Math.ceil(bytes.length / 16) }, (_, k) => `        defb ${bytes.slice(16 * k, 16 * k + 16).join(', ')}`).join('\n');
const at = (row: number, column: number): number => 0x4000 + 320 * row + 2 * column;
// Each sound: the I/O Chip's registers 0 to 7.
const MASTER = 31; // 32 ticks, a sample
const SOUNDS = [
  { name: 'controller 1: TRIGGER', mask: [0, 4], registers: [MASTER, 9, 0, 0, 0, 0, 0x05, 0], half: 10, height: 5 }, // tone A
  { name: 'controller 1: RIGHT', mask: [0, 3], registers: [MASTER, 0, 14, 0, 0, 0, 0x70, 0], half: 15, height: 7 }, // tone B
  { name: 'controller 2: TRIGGER', mask: [1, 4], registers: [MASTER, 0, 0, 19, 0, 0x0b, 0, 0], half: 20, height: 11 }, // tone C
];
const NOISE = { name: 'controller 2: RIGHT', mask: [1, 3], registers: [MASTER, 0, 0, 0, 0, 0x20, 0, 0x90], height: 9 };
const VIBRATO = { name: 'controller 2: LEFT', mask: [1, 2], registers: [2 * MASTER + 1, 19, 0, 0, 32, 0, 0x06, 0], halves: [20, 40], height: 6, switches: 1024 }; // master 32 or 64 ticks
const HEARD = [...SOUNDS, NOISE, VIBRATO];

const PROGRAM = `
counted equ 0x4f00          ; the interrupts of the line that passed, in each mode
last    equ 0x4f02          ; the sound that plays
banks   equ 0x3fc0
        org 0x2000
        jp start
        defs 0x20 - 3
; The interrupts' vectors, by I = 0x20 and port 0x0D.
        defw band, usual, passed

; The start of the band: its colours.
band    push af
        push bc
        push hl
        ld hl, colours_band+7
        ld bc, 0x080b
        otdr
        ld a, 0x22
        out (0x0d), a
        ld a, 46
        out (0x0f), a
        pop hl
        pop bc
        pop af
        ei
        reti

; Its end: the usual colours, and then a line whose interrupt passes unseen, in each mode.
usual   push af
        push bc
        push hl
        ld hl, colours+7
        ld bc, 0x080b
        otdr
        ld a, 0x24
        out (0x0d), a
        ld hl, 0
        ld a, 0x08          ; the interrupt waits until it is taken
        ld c, 60
        call unseen
        ld h, l
        ld l, 0
        ld a, 0x0c          ; it lasts for an instruction
        ld c, 80
        call unseen
        ld a, h
        ld h, l
        ld l, a
        ld (counted), hl
        ld a, 0x20
        out (0x0d), a
        ld a, 0x08
        out (0x0e), a
        ld a, 32
        out (0x0f), a
        pop hl
        pop bc
        pop af
        ei
        reti
unseen  out (0x0e), a
        ld a, c
        out (0x0f), a
        ld b, 200           ; 23 lines
wait    djnz wait
        ei
        nop
        nop
        di
        ret
passed  inc l
        ei
        ret

start   im 2
        ld a, 0x20
        ld i, a
        ld sp, 0x5000
        ld hl, 0x4000
        ld de, 0x4001
        ld bc, 0x0fff
        ld (hl), 0
        ldir
        xor a
        out (0x08), a
        ld a, 20
        out (0x09), a
        ld a, ${2 * SHOWN}
        out (0x0a), a
        ld a, 0xff
        ld (last), a
        ld hl, colours+7
        ld bc, 0x080b
        otdr

        ld hl, texts        ; the texts: an address, characters and 0
text    ld e, (hl)
        inc hl
        ld d, (hl)
        inc hl
        ld a, d
        or a
        jr z, written
letters ld a, (hl)
        inc hl
        or a
        jr z, text
        push hl
        call draw
        pop hl
        jr letters

written ld de, 0x4000 + 320 * 2 + 40
        ld bc, 40 * 6       ; the band
bars    ld hl, colours_dots
        ld a, e
        sub (0x4000 + 320 * 2 + 40) & 255
within  sub 20
        jr nc, within
        add a, 20
fifth   sub 5
        jr c, dot
        inc hl
        jr fifth
dot     ld a, (hl)
        ld (de), a
        inc de
        dec bc
        ld a, b
        or c
        jr nz, bars
${WAYS.map((way, k) => { const [row, byte] = wayPlace(k); return `
        ld de, ${320 * row + byte}
        ld b, 8
way_${k}  push bc
        push de
        ld hl, data_${k}
        push de
        set 6, d
        ld bc, 4
        ldir
        pop de
        ld a, ${way.expand ?? 0}
        out (0x19), a
        ld a, ${way.control}
        out (0x0c), a
        in a, (0x08)
        ld bc, 4${way.written.length === 8 ? `
        push de
        ldir
        pop de
        ld bc, 4` : ''}
        ldir
        pop de
        ld hl, 40
        add hl, de
        ex de, hl
        pop bc
        djnz way_${k}`; }).join('')}
        in a, (0x08)
        ld de, ${at(...MET)}
        call hex

        ld a, 0x20
        out (0x0d), a
        ld a, 0x08
        out (0x0e), a
        ld a, 32
        out (0x0f), a
        ei

; Again and again: the counts, the controllers, the keys and the knobs.
again   ld hl, (counted)
        push hl
        ld a, l
        add a, '0'
        ld de, ${at(...COUNTS)}
        call draw
        pop hl
        ld a, h
        add a, '0'
        call draw
        ld ix, lamps
        ld bc, 0x0510
hand    call column
        ld b, 5
        inc c
        ld a, c
        cp 0x14
        jr nz, hand
        ld b, 6
key     call column
        ld b, 6
        inc c
        ld a, c
        cp 0x18
        jr nz, key
        in a, (0x1c)
        ld de, ${at(...KNOBS[0])}
        call hex
        in a, (0x1d)
        ld de, ${at(...KNOBS[1])}
        call hex

        in a, (0x12)        ; controller 3's trigger: the fine picture, which shows 44 lines
        ld b, ${2 * SHOWN}
        and 0x10
        jr z, coarse
        ld a, 1
        ld b, 44
coarse  out (0x08), a
        ld a, b
        out (0x0a), a
        in a, (0x13)        ; controller 4's: colours 0 to 3 from byte 10 on, and dot 2 outside
        and 0x10
        ld a, 20
        jr z, middle
        ld a, 0x80 + 10
middle  out (0x09), a

        ld hl, silence      ; the sound
${HEARD.map((s, k) => `        in a, (${0x10 + s.mask[0]})
        bit ${s.mask[1]}, a
        jr z, not_${k}
        ld hl, sound_${k}
not_${k}`).join('\n')}
        ld a, (last)
        cp l
        jp z, again
        ld a, l
        ld (last), a
        ld bc, 7
        add hl, bc
        ld bc, 0x0818
        otdr
        jp again

; A column of lamps, B of them, by port C, the topmost by bit 0, at the address that IX gives.
column  ld a, c
        push bc
        ld c, a
        in c, (c)
        ld e, (ix+0)
        ld d, (ix+1)
        inc ix
        inc ix
lamp    push bc
        ld hl, dark
        bit 0, c
        jr z, dim
        ld hl, lit
dim     ld a, 8
line    ldi
        ldi
        ex de, hl
        ld bc, 38
        add hl, bc
        ex de, hl
        dec a
        jr nz, line
        pop bc
        rr c
        djnz lamp
        pop bc
        ret

; Writes A in hexadecimal at DE.
hex     push af
        rrca
        rrca
        rrca
        rrca
        call digit
        pop af
digit   and 15
        add a, '0'
        cp '9' + 1
        jr c, draw
        add a, 7

; Writes the character A at DE through the function generator, and moves DE to the next.
draw    push de
        res 6, d
        ld l, a
        ld h, 0
        add hl, hl
        add hl, hl
        add hl, hl
        ld bc, font - 256
        add hl, bc
        ld a, 0x0c
        out (0x19), a
        ld a, 0x08
        out (0x0c), a
        ld b, 8
row     ld a, (hl)
        inc hl
        ld (de), a
        inc de
        ld (de), a
        ld a, e
        add a, 39
        ld e, a
        jr nc, same
        inc d
same    djnz row
        pop de
        inc de
        inc de
        ret

colours defb ${rightThenLeft(USUAL).join(', ')}
colours_band defb ${rightThenLeft(BAND).join(', ')}
colours_dots defb 0x00, 0x55, 0xaa, 0xff
${WAYS.map((way, k) => `data_${k}  defb ${[...(way.over ?? [0, 0, 0, 0]), ...way.written].join(', ')}`).join('\n')}
lamps   defw ${[...Array.from({ length: HANDS }, (_, h) => at(...handLamp(h, 0))), ...[0, 6, 12, 18].map((k) => at(...keyLamp(k)))].join(', ')}
texts
${TEXTS.map(([row, column, s]) => `        defw ${at(row, column)}\n        defb '${s}', 0`).join('\n')}
        defw 0
dark
${list(lampBytes(false))}
lit
${list(lampBytes(true))}
silence defb 0, 0, 0, 0, 0, 0, 0, 0
${HEARD.map((s, k) => `sound_${k} defb ${s.registers.join(', ')}`).join('\n')}
font
${list(Array.from({ length: 64 }, (_, k) => letter(32 + k)).flat())}
`;

const assembled = (program: string): Uint8Array => assembleZ80(new Map([['card.asm', program]]), 'card.asm').memory;

// The start-up program: the cartridge's first byte is run.
export function astrocadeStartup(): Uint8Array {
  return assembled('        org 0\n        di\n        jp 0x2000\n').slice(0, 0x2000);
}

export function astrocadeCartridge(): Uint8Array {
  return assembled(PROGRAM).slice(0x2000, 0x3000);
}

// A cartridge of 64 or 128 banks whose last one reads the choice of each bank and that bank's first byte, which holds its number.
const FOUND = 0x4000;
function banked(banks: number): Uint8Array {
  const out = new Uint8Array(4096 * banks).map((_, k) => (k % 4096 === 0 ? k / 4096 : 0));
  out.set(assembled(`
        org 0x2000
        ld hl, ${0x4000 - banks}
        ld de, 0
next    ld a, (hl)
        cp e
        jr nz, wrong
        ld a, (0x3000)
        cp e
        jr nz, wrong
        inc d
wrong   inc hl
        inc e
        ld a, e
        cp ${banks - 1}
        jr nz, next
        ld a, d
        ld (${FOUND}), a
stop    jr stop
`).slice(0x2000, 0x3000), 4096 * (banks - 1));
  return out;
}

export const astrocadeTestCard: Check = {
  id: 'astrocade-test-card',
  machine: 'astrocade',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = await Promise.all(ASTROCADE_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const design = elaborate(files, 'astrocade');
    const items: ItemResult[] = [];
    const judge = (id: string, failures: string[]): void => { items.push({ id, passed: failures.length === 0 ? 1 : 0, total: 1, failures: failures.slice(0, 3) }); };
    const s = new Session(design, wasm);
    s.load('startup', astrocadeStartup());
    s.load('cartridge', astrocadeCartridge());
    // The lines that `between` holds, from the memory's first, are not judged.
    const differ = (frame: { rgba: Uint8Array | Uint8ClampedArray }, want: Uint32Array, first = 0, end = HEIGHT, between: number[] = []): string[] => {
      const out: string[] = [];
      for (let k = first * WIDTH; k < end * WIDTH; k++) {
        const got = frame.rgba[4 * k] | (frame.rgba[4 * k + 1] << 8) | (frame.rgba[4 * k + 2] << 16);
        if (got !== want[k] && !between.includes(Math.floor(k / WIDTH) - 22)) out.push(`(${k % WIDTH}, ${Math.floor(k / WIDTH)}) is ${got.toString(16)}, not ${want[k].toString(16)}`);
      }
      return out;
    };
    const line = (row: number): number => 22 + 16 * row;
    const untouched = s.run(24 * FRAME).frames.at(-1)!;
    const meant = drawing(memory({}));
    const PARTS: [string, number, number][] = [['the title', 0, line(2)], ['seven colours in a band', line(2), line(3)], ['the interrupt that passes, in both modes', line(3), line(4)], ['the function generator', line(4), line(5)], ['the lamps and the knobs, untouched', line(5), HEIGHT]];
    for (const [name, first, end] of PARTS) judge(name, differ(untouched, meant, first, end));

    const wait = 8 * FRAME;
    const settled = (ticks: number) => { s.run(wait); return s.run(ticks); };
    const samples = (ran: { audio: { channels: ArrayLike<number | bigint>[] }[] }): number[] => Array.from(ran.audio[0].channels[0], Number);
    for (let hand = 0; hand < HANDS; hand++) INPUTS.forEach((name, k) => {
      const held = `controller ${hand + 1}: ${name}`;
      s.setInput(`hand${hand + 1}`, 1n << BigInt(k));
      const sound = SOUNDS.find((x) => x.name === held);
      const ran = settled(held === VIBRATO.name ? 80 * FRAME : 8 * FRAME);
      const bytes = memory({ hand: [hand, k] });
      const ways = held === 'controller 3: TRIGGER' ? { fine: true } : held === 'controller 4: TRIGGER' ? { split: 10, outside: 2 } : null;
      const wrong = differ(ran.frames.at(-1)!, drawing(bytes, ways ?? {}), 0, HEIGHT, ways ? [32, 33, 46, 47] : []);
      const heard = samples(ran);
      const low = Math.min(...heard);
      const height = (Math.max(...heard) - low) / (32 * 16);
      const wanted = HEARD.find((x) => x.name === held)?.height ?? 0;
      if (height !== wanted) wrong.push(`its sound is ${height} high, not ${wanted}`);
      if (sound) {
        let repeats = 1;
        while (repeats < 200 && heard.some((v, i) => i + repeats < heard.length && heard[i + repeats] !== v)) repeats++;
        if (repeats !== 2 * sound.half) wrong.push(`it repeats after ${repeats} samples, not ${2 * sound.half}`);
      }
      const highs = heard.map((v) => v - low > (32 * 16 * height) / 2);
      if (held === NOISE.name) {
        const bits = highs.filter((_, i) => i % 2 === highs.findIndex((v, j) => j > 0 && v !== highs[j - 1]) % 2);
        const wrongBits = bits.filter((b, n) => n + 15 < bits.length && bits[n + 15] !== (b === bits[n + 1])).length;
        if (wrongBits > 0) wrong.push(`${wrongBits} bits of the noise do not follow from those before`);
      }
      if (held === VIBRATO.name) {
        // Each half's length, and where the length changes from one of the two to the other.
        const halves: [length: number, end: number][] = [];
        let start = -1;
        highs.forEach((v, i) => { if (i > 0 && v !== highs[i - 1]) { if (start >= 0) halves.push([i - start, i]); start = i; } });
        const [short, long] = VIBRATO.halves;
        const whole = halves.filter(([length]) => length <= short + 1 || length >= long - 1).map(([length, end]) => ({ quick: length <= short + 1, end }));
        const changes = whole.filter((h, i) => i > 0 && h.quick !== whole[i - 1].quick).map((h) => h.end);
        const odd = halves.filter(([length]) => length < short - 1 || length > long + 1).length;
        if (odd > 0) wrong.push(`${odd} halves are shorter than ${short} or longer than ${long} samples`);
        if (changes.length < 10) wrong.push(`the tone changes ${changes.length} times`);
        const mean = (changes.at(-1)! - changes[0]) / (changes.length - 1);
        if (Math.abs(mean - VIBRATO.switches) > 20) wrong.push(`the tone changes each ${mean} samples, not ${VIBRATO.switches}`);
      }
      s.setInput(`hand${hand + 1}`, 0n);
      wrong.push(...differ(settled(3 * FRAME).frames.at(-1)!, meant).map((d) => `after it: ${d}`));
      judge(held, wrong);
    });
    for (let key = 0; key < 24; key++) {
      s.setInput('keys', 1n << BigInt(key));
      judge(`key ${key}`, differ(settled(3 * FRAME).frames.at(-1)!, drawing(memory({ key }))));
    }
    s.setInput('keys', 0n);
    for (const [name, value, knobs] of [['turn1', 351n, [0, 255]], ['turn2', 239n, [255, 0]]] as [string, bigint, [number, number]][]) {
      s.setInput(name, value);
      judge(`knob ${name.at(-1)}, turned fully to the right`, differ(settled(3 * FRAME).frames.at(-1)!, drawing(memory({ knobs }))));
      s.setInput(name, 0n);
    }
    for (const banks of [64, 128]) {
      const b = new Session(design, wasm);
      b.load('startup', astrocadeStartup());
      b.load('cartridge', banked(banks));
      b.run(3 * FRAME);
      const found = Number(b.machine.memValue(b.machine.memSlot('picture.ram'), 0));
      judge(`a cartridge of ${4 * banks} KiB`, found === banks - 1 ? [] : [`${found} of ${banks - 1} banks found`]);
    }
    return { check: this.id, unit: 'part', items };
  },
};
