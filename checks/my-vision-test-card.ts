// UGM's test card for the My Vision (machines/my-vision, root my_vision): a cartridge of UGM's own, which this file
// assembles (checks/z80asm.ts). It tries every byte of the RAM and says whether each kept what was written, shows a
// title and the video chip's 16 colours, and in each frame reads the four columns of keys: a lamp lights for each key
// held, a numbered key plays a note, and A, B, C and D move a sprite left, up, down and right.
//
// The check runs the card from power-on on the WebAssembly tier (src/wasm.ts) and judges:
// - each part of the picture: every dot, as this file's own drawing of TEXTS, the colours, the lamps and the sprite gives
//   it, in the colours that machines/tms9918/tms9918.ugm states;
// - each of the 19 keys, held alone: its lamp alone is lit, a numbered key's note is within 1 Hz of what NOTES asks for,
//   and a lettered key is silent;
// - A, B, C and D: the sprite moves one dot a frame, its way.
// The keys' columns and lines, the memory map and the ports are those of MAME's myvision.cpp.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { FONT } from './neo-geo-pocket-rom.ts';
import { assembleZ80 } from './z80asm.ts';

const FILES = ['my-vision/my-vision.ugm', 'z80/z80.ugm', 'tms9918/tms9918.ugm', 'ay38910/ay38910.ugm'].map((f) => `machines/${f}`);
const HZ = 3579545;
const FRAME = 228 * 262; // ticks

// The picture: 24 rows of 32 characters. A character's colours are those of its code's group of 8.
const [WHITE, BLACK, BACKDROP] = [15, 1, 4];
const [OFF, ON, BAR] = [0x00, 0x08, 0x80]; // the codes of a dark lamp, a lit one, and a solid cell of the first colour
const TEXTS: [row: number, column: number, text: string][] = [
  [1, 9, 'UGM TEST CARD'], [2, 11, 'MY VISION'], [8, 9, 'EVERY BYTE OK'], [21, 5, 'A B C D MOVE THE SHAPE'],
];
const MEMORY_WRONG = 'MEMORY  WRONG'; // in the place of EVERY BYTE OK
const BARS = [4, 5, 6];
// The keys, in the order of the description's input: where each one's name and, under it, its lamp are.
const KEYS: { name: string; row: number; column: number }[] = [
  ...[...'BCADE'].map((name) => ({ name, row: 16, column: 4 + 5 * 'ABCDE'.indexOf(name) })),
  ...Array.from({ length: 14 }, (_, k) => ({ name: String(k + 1), row: k < 7 ? 10 : 13, column: 3 + 4 * (k % 7) })),
];
// The keys that port A's bits 7 to 3 give, for each column of keys that a value written to port B chooses.
const COLUMNS: [select: number, keys: string[]][] = [
  [0x70, ['1', '5', '9', 'C', '13']], [0xb0, ['4', '8', '12', '', 'B']], [0xd0, ['2', '6', '10', 'D', '14']], [0xe0, ['3', '7', '11', 'E', 'A']],
];
const MOVES: Record<string, [x: number, y: number]> = { A: [-1, 0], B: [0, -1], C: [0, 1], D: [1, 0] };
// The numbered keys' notes: the sound generator's periods for the scale of C major from 261.63 Hz on.
const NOTES = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 21, 23].map((half) => Math.round(HZ / 32 / (261.63 * 2 ** (half / 12))));
const SPRITE = { x: 120, y: 152, colour: 10 };
const SPRITE_ROWS = Array.from({ length: 16 }, (_, y) => Array.from({ length: 16 }, (_, x) => (Math.abs(2 * x - 15) + Math.abs(2 * y - 15) <= 15 ? 1 : 0)));

const cell = (row: number, column: number): number => 0x1800 + 32 * row + column; // the name table's place
const lampOf = (name: string): number => { const k = KEYS.find((key) => key.name === name); return k ? cell(k.row + 1, k.column) : 0; };
const letter = (code: number): number[] => Array.from({ length: 8 }, (_, y) => parseInt(FONT.slice(16 * (code - 32) + 2 * y, 16 * (code - 32) + 2 * y + 2) || '0', 16)); // the font starts at 32
const LAMP_ROWS = [0x3c, 0x7e, 0xff, 0xff, 0xff, 0xff, 0x7e, 0x3c];
// Each group's colours: the first in bits 7..4, the second in bits 3..0.
const COLOURS = Array.from({ length: 32 }, (_, g) => (g >= BAR >> 3 ? ((g - (BAR >> 3)) << 4) | BLACK : g === OFF >> 3 ? (5 << 4) | BLACK : g === ON >> 3 ? (3 << 4) | BLACK : WHITE << 4));

function names(): number[] {
  const out = new Array<number>(768).fill(0x20);
  const write = (row: number, column: number, codes: number[]): void => { codes.forEach((c, k) => { out[32 * row + column + k] = c; }); };
  const text = (row: number, column: number, t: string): void => write(row, column, [...t].map((c) => c.charCodeAt(0)));
  TEXTS.forEach(([row, column, t]) => text(row, column, t));
  BARS.forEach((row) => write(row, 0, Array.from({ length: 32 }, (_, k) => BAR + 8 * (k >> 1))));
  KEYS.forEach((k) => { text(k.row, k.column, k.name); write(k.row + 1, k.column, [OFF]); });
  return out;
}

const list = (bytes: number[]): string => Array.from({ length: Math.ceil(bytes.length / 16) }, (_, k) => `        defb ${bytes.slice(16 * k, 16 * k + 16).join(', ')}`).join('\n');
const PROGRAM = `
stack   equ 0xa800
x       equ 0xa000          ; the sprite's place
y       equ 0xa001
period  equ 0xa002          ; the note's period, 0 for silence
        org 0
        di
        im 1
        ld sp, stack
        jp start

        org 0x38            ; the video chip's interrupt: reading its status ends it
        push af
        ld a, (0xe002)
        pop af
        ei
        reti

; Every byte of the RAM takes two values that differ from its neighbours'. B is 0 when each kept both.
start   ld b, 0
        ld c, 0
pass    ld hl, 0xa000
fill    ld a, l
        xor h
        xor c
        ld (hl), a
        inc hl
        ld a, h
        cp 0xa8
        jr nz, fill
        ld hl, 0xa000
try     ld a, l
        xor h
        xor c
        xor (hl)
        or b
        ld b, a
        inc hl
        ld a, h
        cp 0xa8
        jr nz, try
        ld a, c
        cpl
        ld c, a
        or a
        jr nz, pass
        ld a, b
        ex af, af'

        ld hl, registers    ; the video chip's registers, the picture off
        ld b, 8
        ld c, 0x80
reg     ld a, (hl)
        ld (0xe002), a
        ld a, c
        ld (0xe002), a
        inc hl
        inc c
        djnz reg
        ld hl, patterns
        ld de, 0x0000
        ld bc, 2048
        call copy
        ld hl, colours
        ld de, 0x2000
        ld bc, 32
        call copy
        ld hl, names
        ld de, 0x1800
        ld bc, 768
        call copy
        ld hl, shape
        ld de, 0x3800
        ld bc, 32
        call copy
        ld hl, sprites
        ld de, 0x1b00
        ld bc, 5
        call copy
        ex af, af'
        or a
        jr z, memory
        ld hl, wrong
        ld de, ${cell(TEXTS[2][0], TEXTS[2][1])}
        ld bc, ${MEMORY_WRONG.length}
        call copy
memory  ld a, ${SPRITE.x}
        ld (x), a
        ld a, ${SPRITE.y - 1}
        ld (y), a
        ld a, 0x07          ; the sound generator: port B out, port A in, and the first tone alone
        ld d, 0xbe
        call psg
        ld a, (0xe002)
        ld a, 0xe2          ; the picture on, with an interrupt a frame and sprites of 16 by 16
        ld (0xe002), a
        ld a, 0x81
        ld (0xe002), a
        ei

frame   halt
        ld hl, 0
        ld (period), hl
        ld ix, columns
        ld b, 4
column  ld a, 0x0f
        ld d, (ix+0)
        call psg
        ld a, 0x0e
        out (0x00), a
        in a, (0x02)
        cpl
        ld c, a             ; the column's keys: bits 7..3, 1 for one that is held
        inc ix
        push bc
        ld b, 5
key     ld e, (ix+0)        ; the lamp's place, and the key's routine
        ld d, (ix+1)
        ld a, d
        or e
        jr z, next
        call vram
        ld a, ${ON}
        rl c
        push af
        jr c, lamp
        ld a, ${OFF}
lamp    ld (0xe000), a
        pop af
        jr nc, passed
        ld l, (ix+2)
        ld h, (ix+3)
        ld a, h             ; a number below 0x1000 is a period, and any other an address
        cp 0x10
        jr nc, move
        ld (period), hl
        jr passed
move    ld de, passed
        push de
        jp (hl)
next    rl c
passed  ld de, 4
        add ix, de
        djnz key
        pop bc
        djnz column

        ld hl, (period)
        ld a, 0
        ld d, l
        call psg
        ld a, 1
        ld d, h
        call psg
        ld a, h
        or l
        jr z, quiet
        ld a, 12
quiet   ld d, a
        ld a, 8
        call psg
        ld de, 0x1b00
        call vram
        ld a, (y)
        ld (0xe000), a
        ld a, (x)
        ld (0xe000), a
        jp frame

; Register A of the sound generator takes D.
psg     out (0x00), a
        ld a, d
        out (0x01), a
        ret
; The next byte written to 0xE000 goes to DE of the video memory.
vram    ld a, e
        ld (0xe002), a
        ld a, d
        or 0x40
        ld (0xe002), a
        ret
; BC bytes from HL on go to DE of the video memory.
copy    call vram
byte    ld a, (hl)
        ld (0xe000), a
        inc hl
        dec bc
        ld a, b
        or c
        jr nz, byte
        ret

registers defb 0x00, 0x82, 0x06, 0x80, 0x00, 0x36, 0x07, ${(WHITE << 4) | BACKDROP}
sprites defb ${SPRITE.y - 1}, ${SPRITE.x}, 0, ${SPRITE.colour}, 208
wrong   defb '${MEMORY_WRONG}'
shape
${list([0, 8].flatMap((left) => SPRITE_ROWS.map((r) => parseInt(r.slice(left, left + 8).join(''), 2))))}
columns
${COLUMNS.map(([select, keys]) => [`        defb ${select}`, ...keys.map((k) => `        defw ${lampOf(k)}, ${k in MOVES ? `move_${k}` : NOTES[Number(k) - 1] ?? 0}`)].join('\n')).join('\n')}
colours
${list(COLOURS)}
names
${list(names())}
patterns
${list(Array.from({ length: 256 }, (_, c) => (c >= BAR ? new Array<number>(8).fill(0xff) : c === OFF || c === ON ? LAMP_ROWS : c >= 0x20 ? letter(c) : new Array<number>(8).fill(0))).flat())}
        org 0x3000
${Object.entries(MOVES).map(([k, [dx, dy]]) => `move_${k} ld hl, ${dx ? 'x' : 'y'}\n        ${dx + dy > 0 ? 'inc' : 'dec'} (hl)\n        ret`).join('\n')}
`;

export function myVisionCartridge(): Uint8Array {
  return assembleZ80(new Map([['card.asm', PROGRAM]]), 'card.asm').memory.slice(0, 0x4000);
}

const COLOUR = [0x000000, 0x000000, 0x21c842, 0x5edc78, 0x5455ed, 0x7d76fc, 0xd4524d, 0x42ebf5, 0xfc5554, 0xff7978, 0xd4c154, 0xe6ce80, 0x21b03b, 0xc95bba, 0xcccccc, 0xffffff];
const [WIDTH, HEIGHT] = [256, 192];

// The picture that the card means, each dot a colour, with one key held or none, and the sprite moved.
function drawing(held: string | null, moved: [x: number, y: number]): Uint32Array {
  const out = new Uint32Array(WIDTH * HEIGHT);
  names().forEach((code, n) => {
    const c = held !== null && n + 0x1800 === lampOf(held) ? ON : code;
    const rows = c >= BAR ? new Array<number>(8).fill(0xff) : c < 0x20 ? LAMP_ROWS : letter(c);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const shown = (rows[y] >> (7 - x)) & 1 ? COLOURS[c >> 3] >> 4 : COLOURS[c >> 3] & 15;
      out[((n >> 5) * 8 + y) * WIDTH + (n & 31) * 8 + x] = COLOUR[shown || BACKDROP];
    }
  });
  SPRITE_ROWS.forEach((r, y) => r.forEach((d, x) => { if (d) out[(SPRITE.y + moved[1] + y) * WIDTH + SPRITE.x + moved[0] + x] = COLOUR[SPRITE.colour]; }));
  return out;
}

export const myVisionTestCard: Check = {
  id: 'my-vision-test-card',
  machine: 'my-vision',
  async run(env: CheckEnv): Promise<CheckResult> {
    const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'my_vision');
    const items: ItemResult[] = [];
    const judge = (id: string, failures: string[]): void => { items.push({ id, passed: failures.length === 0 ? 1 : 0, total: 1, failures: failures.slice(0, 3) }); };
    const s = new Session(design, wasm);
    s.load('cartridge', myVisionCartridge());
    const picture = (frame: { rgba: Uint8Array | Uint8ClampedArray }): Uint32Array => Uint32Array.from({ length: WIDTH * HEIGHT }, (_, k) => (frame.rgba[4 * k] << 16) | (frame.rgba[4 * k + 1] << 8) | frame.rgba[4 * k + 2]);
    const differ = (got: Uint32Array, want: Uint32Array, first = 0, end = HEIGHT): string[] => {
      const out: string[] = [];
      for (let k = first * WIDTH; k < end * WIDTH; k++) if (got[k] !== want[k]) out.push(`(${k % WIDTH}, ${Math.floor(k / WIDTH)}) is ${got[k].toString(16)}, not ${want[k].toString(16)}`);
      return out;
    };
    const untouched = picture(s.run(12 * FRAME).frames.at(-1)!);
    const PARTS: [string, number, number][] = [['the title', 0, 32], ['the 16 colours', 32, 56], ['every byte of the RAM', 56, 72], ['the keys, untouched', 72, 144], ['the sprite and the text under it', 144, 192]];
    for (const [name, first, end] of PARTS) judge(name, differ(untouched, drawing(null, [0, 0]), first, end));

    const moved: [number, number] = [0, 0];
    KEYS.forEach(({ name }, bit) => {
      const wrong: string[] = [];
      s.setInput('keys', 1n << BigInt(bit));
      const HELD = 10;
      const ran = s.run(HELD * FRAME);
      s.setInput('keys', 0n);
      s.run(3 * FRAME);
      const [dx, dy] = MOVES[name] ?? [0, 0];
      // The key is held for 10 frames, and the program reads the keys once in each; the lamp is lit in the last of them.
      const at = [HELD - 2, HELD - 1, HELD].map((n): [number, number] => [moved[0] + n * dx, moved[1] + n * dy]);
      const lit = at.map((m) => differ(picture(ran.frames.at(-1)!), drawing(name, m)));
      wrong.push(...lit.reduce((a, b) => (a.length <= b.length ? a : b)));
      moved[0] += HELD * dx;
      moved[1] += HELD * dy;
      wrong.push(...differ(picture(s.run(2 * FRAME).frames.at(-1)!), drawing(null, moved)).map((d) => `after it: ${d}`));
      // The note: the rising crossings of the samples' middle, over the time from the first to the last.
      const samples = ran.audio[0].channels[0].slice(-Math.floor((7 * FRAME) / 16));
      const middle = (Math.max(...samples.slice(0, 20000)) + Math.min(...samples.slice(0, 20000))) / 2;
      const rises = [...samples.keys()].filter((i) => i > 0 && samples[i - 1] < middle && samples[i] >= middle);
      const hz = rises.length > 1 ? ((rises.length - 1) * HZ) / 16 / (rises.at(-1)! - rises[0]) : 0;
      const want = name in MOVES || name === 'E' ? 0 : HZ / 32 / NOTES[Number(name) - 1];
      if (Math.abs(hz - want) > 1) wrong.push(`${hz.toFixed(2)} Hz, not ${want.toFixed(2)}`);
      judge(`the key ${name}`, wrong);
    });
    return { check: this.id, unit: 'part', items };
  },
};
