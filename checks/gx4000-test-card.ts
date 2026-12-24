// UGM's test card for the Amstrad GX4000 (machines/gx4000, root gx4000): a cartridge of UGM's own, which this file assembles
// (checks/z80asm.ts). It first tries, and notes in the RAM, the lock, the places of the cartridge's pages, the registers that read back and
// a sound channel's interrupt. Then it shows a picture in mode 0 with the 16 sprites, of all nine sizes, in front of each other
// and across the picture's edges. While they are held, the first pad's directions scroll the picture, to the right with and without the
// wider border and up, and split it; its fire buttons run sound lists, a tone and a train of eight pulses; and each input of the second pad, and
// Pause, moves a sprite.
//
// The check runs the card from power-on on the WebAssembly tier (src/wasm.ts), once as a file of pages and once as a .cpr file, and
// judges what it noted, every dot of the picture against this file's own drawing of it, and the sound. What it expects is what Amstrad's
// 'Arnold "V" Specification' (issue 1.4) says; the place of the picture on the screen, that of the CPC, is measured.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { assembleZ80 } from './z80asm.ts';

export const GX4000_FILES = ['machines/gx4000/gx4000.ugm', 'machines/amstrad-cpc/amstrad-cpc.ugm', 'machines/z80/z80.ugm', 'machines/mc6845/mc6845.ugm', 'machines/ay38910/ay38910.ugm', 'machines/i8255/i8255.ugm'];
const FRAME = 312 * 256; // ticks
const LINE = 8;          // samples of the sound
const [WIDTH, HEIGHT, TOP, LEFT] = [768, 272, 37, 64];
const PAGES = 12;
const KEY = [0xff, 0, 0xff, 0x77, 0xb3, 0x51, 0xa8, 0xd4, 0x62, 0x39, 0x9c, 0x46, 0x2b, 0x15, 0x8a, 0xcd];

const color = (n: number): number => (n * 0x3a7 + 0x15c) & 0xfff; // green, red, blue
const pixel = (s: number, x: number, y: number): number => ((x >> 1) + (y >> 2) * 3 + s) % 5 === 0 ? 0 : (x ^ y ^ s) & 15;
const SPRITES = Array.from({ length: 16 }, (_, s) => ({ x: s === 14 ? -20 : s === 15 ? 600 : 24 + ((s * 83) % 560), y: s === 13 ? -9 : s === 12 ? 180 : 4 + ((s * 37) % 140), size: (1 + (s % 3)) * 4 + 1 + (Math.floor(s / 3) % 3) }));
const MOVED = 8; // the sprite of the second pad's first input
const INPUTS = ['up', 'down', 'left', 'right', 'fire 2', 'fire 1'];

// What the card notes, by name: how many bytes, and what they are.
const NOTES: [name: string, bytes: number[]][] = [
  ['locked: 0x4000 is RAM', [0x5a]],
  ['unlocked: a sprite\'s pixel has 4 bits', [0x0f]],
  ['the RAM under the registers keeps its byte', [0x5a]],
  ['locked again: RMR2 is not there', [0x5a]],
  ['the low page at 0x4000', [0, 1, 2, 3, 4, 5, 6, 7]],
  ['the low page at 0x8000', [0, 1, 2, 3, 4, 5, 6, 7]],
  ['a write goes to the RAM under the page', [0xa7]],
  ['the high page', [1, 1, 3, 1, 0, 2, 11, 0xff]],
  ['a sprite\'s place reads back', [0x34, 0x02, 0xf0, 0xff, 0x56, 0x00, 0xf1, 0xff]],
  ['a colour reads back', [0xbc, 0x0a]],
  ['a sound channel\'s interrupt in the status', [0x10, 0x00]],
];
const HIGH = [0, 1, 7, 127, 128, 130, 128 + 11, 128 + 12];

const note = ' ld (iy+0), a\n inc iy\n';
const PROGRAM = `
NOTES   equ 0xA000
COUNT   equ 0xA080      ; the raster interrupts, and those of the sound channels 0 to 2
KEYS    equ 0xA088      ; the first pad, the second, and Pause, 1 held
WAS     equ 0xA08C
 org 0
 di
 ld sp, 0xBF00
 jp start
 org 0x40
start ld bc, 0xF782     ; the 8255: ports A and C outputs, B an input
 out (c), c
 ld bc, 0x7F88          ; mode 0, the low page shown and the high one hidden
 out (c), c
 ld hl, crtc + 15
 ld bc, 0xBC0F
next out (c), c
 inc b
 ld a, (hl)
 out (c), a
 dec b
 dec hl
 dec c
 jp p, next

 ld iy, NOTES
 ld bc, 0x7FB8          ; the lock is locked
 out (c), c
 ld a, 0x5A
 ld (0x4000), a
 ld a, (0x4000)
${note} call unlock
 ld bc, 0x7FB8
 out (c), c
 ld a, 0xFF
 ld (0x4000), a
 ld a, (0x4000)
${note} ld bc, 0x7FA0
 out (c), c
 ld a, (0x4000)
${note} ld a, 0xCC
 call unlock_with
 ld bc, 0x7FB8
 out (c), c
 ld a, (0x4000)
${note} call unlock
 ld bc, 0x7F88
 out (c), c
 ld hl, 0               ; this program into the RAM under it, which shows while the low page is elsewhere
 ld de, 0
 ld bc, 0x4000
 ldir
 ld de, 0x7FF0
 ld c, 0xA8
 call low_pages
 ld de, 0xBFF0
 ld c, 0xB0
 call low_pages
 ld a, 0xA7
 ld (0xBFF1), a
 ld bc, 0x7FA0
 out (c), c
 ld a, (0xBFF1)
${note} ld bc, 0x7F80
 out (c), c
 ld hl, high
 ld d, 8
high_page ld b, 0xDF
 ld a, (hl)
 out (c), a
 inc hl
 ld a, (0xFFF0)
${note} dec d
 jr nz, high_page
 ld bc, 0x7F88
 out (c), c

 ld bc, 0x7FB8          ; the registers from here on
 out (c), c
 ld hl, 0x0234
 ld (0x6000), hl
 ld hl, 0xFFF0
 ld (0x6002), hl
 ld hl, 0x0056
 ld (0x6078), hl
 ld hl, 0xFFF1
 ld (0x607A), hl
 ld hl, 0x6000
 call read4
 ld hl, 0x6078
 call read4
 ld hl, 0xFABC
 ld (0x6410), hl
 ld a, (0x6410)
${note} ld a, (0x6411)
${note} ld hl, stops
 ld (0x6C08), hl
 ld hl, stops_rom       ; the lists are in the RAM
 ld de, stops
 ld bc, lists_end - stops_rom
 ldir
 ld a, 4
 ld (0x6C0F), a
 ld b, 200
late djnz late
 ld a, (0x6C0F)
${note} ld a, 0x10
 ld (0x6C0F), a
 ld a, (0x6C0F)
${note}
 ld hl, sprite_data     ; two pixels a byte
 ld de, 0x4000
pixels ld a, (hl)
 rrca
 rrca
 rrca
 rrca
 ld (de), a
 inc de
 ld a, (hl)
 ld (de), a
 inc de
 inc hl
 ld a, d
 cp 0x50
 jr nz, pixels
 ld hl, colors
 ld de, 0x6400
 ld bc, 64
 ldir
 ld bc, 0x7F03          ; the CPC's way sets pen 3 to bright green
 out (c), c
 ld c, 0x52
 out (c), c
 ld hl, 0xC000          ; the picture: the address's bytes, mixed
fill ld a, h
 rlca
 rlca
 rlca
 xor l
 add a, h
 ld (hl), a
 inc hl
 ld a, h
 or l
 jr nz, fill
 ld hl, vectors
 ld de, 0xBE20
 ld bc, 8
 ldir
 ld a, 0xBE
 ld i, a
 im 2
 ld a, 0x20
 ld (0x6805), a
 ld hl, COUNT
 ld b, 16
clear ld (hl), 0
 inc hl
 djnz clear
 ld a, 199
 ld (0x6800), a
 ei

loop ld a, (COUNT)
wait_line ld hl, COUNT
 cp (hl)
 jr z, wait_line
 call read_pads
 ld ix, sprite_table    ; the sprites, with those moved whose input is held
 ld hl, 0x6000
 ld de, (KEYS + 1)
 ld a, (KEYS + 2)
 rrca
 rrca
 and 0x40
 or e
 ld e, a
 ld c, 0
place ld a, (ix+0)
 ld b, 0
 bit 3, c
 jr z, unmoved
 rr e
 jr nc, unmoved
 ld b, 1
unmoved ld (hl), a
 inc hl
 ld a, (ix+1)
 ld (hl), a
 inc hl
 ld a, (ix+2)
 dec b
 jr nz, still
 add a, 5
still ld (hl), a
 inc hl
 ld a, (ix+3)
 ld (hl), a
 inc hl
 ld a, (ix+4)
 ld (hl), a
 inc hl
 inc hl
 inc hl
 inc hl
 ld de, (KEYS + 1)      ; the inputs again, moved on by the sprites so far
 ld a, (KEYS + 2)
 rrca
 rrca
 and 0x40
 or e
 ld e, a
 inc c
 ld a, c
 sub 8
 jr c, no_shift
 jr z, no_shift
 ld b, a
shift srl e
 djnz shift
no_shift inc ix
 inc ix
 inc ix
 inc ix
 inc ix
 bit 4, c
 jr z, place

 ld a, (KEYS)
 ld b, 0
 bit 0, a
 jr z, no_up
 ld b, 0x30             ; 3 lines up
no_up bit 2, a
 jr z, no_left
 ld b, 0x86             ; 6 pixels to the right, the border wider
no_left bit 3, a
 jr z, no_right
 ld b, 0x0C             ; 12 pixels to the right
no_right ld hl, 0x6804
 ld (hl), b
 ld b, 0
 bit 1, a
 jr z, no_down
 ld b, 91
no_down ld hl, 0x0032    ; the address 0x3200, the high byte first
 ld (0x6802), hl
 ld hl, 0x6801
 ld (hl), b

 ld hl, WAS
 ld c, (hl)
 ld (hl), a
 xor c
 ld c, a                ; the inputs that changed
 bit 5, c
 jr z, no_tone
 ld hl, tone
 ld a, (KEYS)
 bit 5, a
 jr nz, tone_on
 ld hl, silence
tone_on ld (0x6C00), hl
 ld a, 1
 ld (0x6C0F), a
no_tone bit 4, c
 jr z, no_pulses
 ld a, (KEYS)
 bit 4, a
 jr z, no_pulses
 ld hl, pulses
 ld (0x6C04), hl
 ld a, 1
 ld (0x6C06), a
 ld a, 2
 ld (0x6C0F), a
no_pulses jp loop

; Reads the rows 9, 6 and 3 of the CPC's keyboard.
read_pads di
 ld bc, 0xF40E
 out (c), c
 ld bc, 0xF6C0
 out (c), c
 ld bc, 0xF600
 out (c), c
 ld bc, 0xF792
 out (c), c
 ld hl, KEYS
 ld a, 0x49
 call row
 ld a, 0x46
 call row
 ld a, 0x43
 call row
 ld a, (KEYS + 2)
 and 8
 rlca
 rlca
 rlca
 rlca
 rlca
 ld (KEYS + 2), a
 ld bc, 0xF782
 out (c), c
 ld bc, 0xF600
 out (c), c
 ei
 ret
row ld b, 0xF6
 out (c), a
 ld b, 0xF4
 in a, (c)
 cpl
 and 0x3F
 ld (hl), a
 inc hl
 ret

read4 ld b, 4
one_byte ld a, (hl)
${note} inc hl
 djnz one_byte
 ret

; Notes the last bytes but 15 of the low pages, whose place is in C, at DE.
low_pages ld b, 0x7F
 ld l, 8
low_page out (c), c
 ld a, (de)
${note} inc c
 dec l
 jr nz, low_page
 ld c, 0xA0
 out (c), c
 ret

unlock ld a, 0xCD
unlock_with ld hl, key
 ld bc, 0xBC00
 ld e, 15
one_key ld d, (hl)
 out (c), d
 inc hl
 dec e
 jr nz, one_key
 out (c), a
 ret

raster push hl
 ld hl, COUNT
 jr count
sound0 push hl
 ld hl, COUNT + 1
 jr count
sound1 push hl
 ld hl, COUNT + 2
 jr count
sound2 push hl
 ld hl, COUNT + 3
count inc (hl)
 pop hl
 ei
 reti

crtc defb 63, 40, 46, 0x8E, 38, 0, 25, 30, 0, 7, 0, 0, 0x30, 0, 0, 0
key defb ${KEY.slice(0, 15).join(', ')}
high defb ${HIGH.join(', ')}
vectors defw sound2, sound1, sound0, raster
colors defw ${Array.from({ length: 32 }, (_, n) => color(n)).join(', ')}
sprite_table
${SPRITES.map((s) => ` defb ${s.x & 255}, ${(s.x >> 8) & 255}, ${s.y & 255}, ${(s.y >> 8) & 255}, ${s.size}`).join('\n')}

stops   equ 0x9000
tone    equ stops + (tone_rom - stops_rom)
silence equ stops + (silence_rom - stops_rom)
pulses  equ stops + (pulses_rom - stops_rom)
stops_rom defw 0x4030
tone_rom defw 0x0000 + 100, 0x0100, 0x0700 + 0x3E, 0x0800 + 15, 0x4020
silence_rom defw 0x0800, 0x4020
pulses_rom defw 0x0700 + 0x3F, 0x2000 + 7, 0x0A00 + 15, 0x1000 + 5, 0x0A00, 0x1000 + 5, 0x4001, 0x4030
lists_end
sprite_data
${Array.from({ length: 128 }, (_, r) => ` defb ${Array.from({ length: 16 }, (_, k) => { const at = 32 * r + 2 * k; const p = (n: number): number => pixel(n >> 8, n & 15, (n >> 4) & 15); return p(at) * 16 + p(at + 1); }).join(', ')}`).join('\n')}
`;

export function gx4000Pages(): Uint8Array {
  const out = new Uint8Array(PAGES * 0x4000);
  out.set(assembleZ80(new Map([['card.asm', PROGRAM]]), 'card.asm').memory.slice(0, 0x3ff0));
  for (let n = 0; n < PAGES; n++) out[n * 0x4000 + 0x3ff0] = n;
  return out;
}

// The pages as a .cpr file.
export function gx4000Cartridge(): Uint8Array {
  const pages = gx4000Pages();
  const out = new Uint8Array(12 + PAGES * 0x4008);
  const text = (at: number, t: string): void => { [...t].forEach((c, k) => { out[at + k] = c.charCodeAt(0); }); };
  const view = new DataView(out.buffer);
  text(0, 'RIFF');
  view.setUint32(4, out.length - 8, true);
  text(8, 'AMS!');
  for (let n = 0; n < PAGES; n++) {
    const at = 12 + n * 0x4008;
    text(at, `cb${String(n).padStart(2, '0')}`);
    view.setUint32(at + 4, 0x4000, true);
    out.set(pages.slice(n * 0x4000, (n + 1) * 0x4000), at + 8);
  }
  return out;
}

const rgb = (c: number): number => (((c >> 4) & 15) * 17 << 16) | ((c >> 8) * 17 << 8) | ((c & 15) * 17);

// The picture that the card means, with one input held or none: the colour of each dot, or -1 where nothing is said of it.
function drawing(held: string): Int32Array {
  const colors = Array.from({ length: 32 }, (_, n) => rgb(n === 3 ? 0xf00 : color(n)));
  const byte = (at: number): number => { const [h, l] = [0xc0 | ((at >> 8) & 0x3f), at & 255]; return ((((h << 3) | (h >> 5)) & 255) ^ l) + h & 255; };
  const late = held === 'pad 1: left' ? 6 : held === 'pad 1: right' ? 12 : 0;
  const up = held === 'pad 1: up' ? 3 : 0;
  const out = new Int32Array(WIDTH * HEIGHT);
  for (let sy = 0; sy < HEIGHT; sy++) for (let sx = 0; sx < WIDTH; sx++) {
    const [x, y] = [sx - LEFT, sy - TOP];
    let c = colors[16];
    if (x >= (held === 'pad 1: left' ? 16 : 0) && x < 640 && y >= 0 && y < 200) {
      const split = held === 'pad 1: down' && y > 91;
      const line = y + up;
      const row = split ? Math.floor(y / 8) - 11 : Math.floor(line / 8); // the split falls in the row 11
      const from = split ? 0x200 : 0;
      const at = (((line & 7) << 11) | ((2 * (from + 40 * row) + ((x - late) >> 3)) & 0x7ff));
      const b = byte(at);
      const right = ((x - late) >> 2) & 1;
      const bit = (n: number): number => (b >> (n - right)) & 1;
      c = x < late ? -1 : colors[bit(7) | (bit(3) << 1) | (bit(5) << 2) | (bit(1) << 3)];
      for (let s = 15; s >= 0; s--) {
        const { x: left, y: top, size } = SPRITES[s];
        const move = s >= MOVED && held === (s < MOVED + 6 ? `pad 2: ${INPUTS[s - MOVED]}` : s === MOVED + 6 ? 'pause' : '-') ? 5 : 0;
        const [dx, dy] = [(x - left) >> ((size >> 2) - 1), (y - top - move) >> ((size & 3) - 1)];
        if (dx >= 0 && dx < 16 && dy >= 0 && dy < 16 && pixel(s, dx, dy) !== 0) c = colors[16 + pixel(s, dx, dy)];
      }
    }
    out[sy * WIDTH + sx] = c;
  }
  return out;
}

export const gx4000TestCard: Check = {
  id: 'gx4000-test-card',
  machine: 'gx4000',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = await Promise.all(GX4000_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const items: ItemResult[] = [];
    const judge = (id: string, failures: string[]): void => { items.push({ id, passed: failures.length === 0 ? 1 : 0, total: 1, failures: failures.slice(0, 3) }); };
    const differ = (rgba: Uint8Array | Uint8ClampedArray, want: Int32Array): string[] => {
      const out: string[] = [];
      want.forEach((c, k) => {
        const got = (rgba[4 * k] << 16) | (rgba[4 * k + 1] << 8) | rgba[4 * k + 2];
        if (c >= 0 && got !== c) out.push(`(${k % WIDTH}, ${Math.floor(k / WIDTH)}) is ${got.toString(16)}, not ${c.toString(16)}`);
      });
      return out;
    };
    const design = elaborate(files, 'gx4000');
    const started = (file: Uint8Array): Session => {
      const s = new Session(design, wasm);
      s.load('cartridge', file);
      return s;
    };
    const s = started(gx4000Cartridge());
    const plain = drawing('');
    const first = s.run(30 * FRAME).frames.at(-1)!.rgba;
    const ram = s.machine.memSlot('ram');
    const byte = (at: number): number => Number(s.machine.memValue(ram, at));
    let at = 0xa000;
    for (const [name, bytes] of NOTES) {
      const got = bytes.map(() => byte(at++));
      judge(name, got.every((b, k) => b === bytes[k]) ? [] : [`${got.map((b) => b.toString(16)).join(' ')}, not ${bytes.map((b) => b.toString(16)).join(' ')}`]);
    }
    judge('the picture without an input', differ(first, plain));
    const before = byte(0xa080);
    s.run(50 * FRAME);
    judge('50 raster interrupts in 50 pictures', ((byte(0xa080) - before) & 255) === 50 ? [] : [`${(byte(0xa080) - before) & 255}`]);
    const inputs: [name: string, input: string, bit: number][] = [...[1, 2].flatMap((pad) => INPUTS.map((name, k): [string, string, number] => [`pad ${pad}: ${name}`, `joy${pad}`, k])), ['pause', 'pause', 0]];
    for (const [name, input, bit] of inputs) {
      s.setInput(input, 1n << BigInt(bit));
      const ran = s.run(12 * FRAME);
      const wrong = differ(ran.frames.at(-1)!.rgba, drawing(name));
      const samples = ran.audio[0].channels[0];
      const other = ran.audio[0].channels[1];
      const rises: number[] = [];
      const of = name === 'pad 1: fire 2' ? other : samples;
      const middle = Math.max(...of) / 2;
      for (let n = 1; n < of.length; n++) if (of[n - 1] < middle && of[n] >= middle) rises.push(n);
      if (name === 'pad 1: fire 1') {
        const period = (rises.at(-1)! - rises[0]) / (rises.length - 1);
        if (rises.length < 100 || Math.abs(period - 200) > 1) wrong.push(`the tone has ${rises.length} waves of ${period} samples, not of 200`);
      } else if (name === 'pad 1: fire 2') {
        // 5 pauses of 2 lines after each of 2 writes, and a line for each write and for the loop.
        const want = Array.from({ length: 7 }, () => (2 * (1 + 5 * 2) + 1) * LINE);
        const got = rises.slice(1).map((n, k) => n - rises[k]);
        if (got.length !== 7 || got.some((n, k) => Math.abs(n - want[k]) > 1)) wrong.push(`the pulses are ${got.join(', ')} samples apart, not ${want.join(', ')}`);
        if (byte(0xa082) !== 1) wrong.push(`${byte(0xa082)} interrupts of channel 1, not 1`);
      } else if (rises.length > 0) wrong.push(`${rises.length} waves of sound`);
      judge(name, wrong);
      s.setInput(input, 0n);
      s.run(3 * FRAME);
    }
    judge('the cartridge as a file of pages', differ(started(gx4000Pages()).run(30 * FRAME).frames.at(-1)!.rgba, plain));
    return { check: this.id, unit: 'part', items };
  },
};
