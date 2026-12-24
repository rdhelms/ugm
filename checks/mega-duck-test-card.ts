// UGM's test card for the Mega Duck (machines/mega-duck, root mega_duck): a cartridge of UGM's own, which this file
// assembles (checks/z80asm.ts, with the SM83's own instructions of OWN). With the picture off, it writes the registers
// of TRIALS and says whether each read back what it should; then it shows a title, the four shades, objects of 8 by 16
// dots, the window, and, from an interrupt at line 127 on, the background moved by 4 dots. In each frame it reads the
// eight buttons: a lamp lights for each one held, and A, B, Select and Start each sound one of the four channels.
//
// The check runs the card from power-on on the WebAssembly tier (src/wasm.ts) and judges:
// - each part of the picture: every dot, as this file's own drawing of TEXTS, the shades, the objects, the window and the
//   lamps gives it, in the four colours of machines/mega-duck;
// - each button, held alone: its lamp alone is lit, and its channel, or silence, sounds as SOUNDS gives it: how often the
//   sound repeats, and how loud it is;
// - the cartridge alone (dmg_cartridge with DUCK = 1): what it gives at each address after the writes that change its banks.
// The registers' places, their bits' places and the cartridge's banks are those of MAME's gb.cpp and bus/gameboy/rom.cpp;
// what the registers do is a Game Boy's, by the Pan Docs.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { FONT } from './neo-geo-pocket-rom.ts';
import { assembleZ80 } from './z80asm.ts';

export const MEGA_DUCK_FILES = ['mega-duck/mega-duck.ugm', 'dmg/dmg.ugm', 'dmg/ppu.ugm', 'dmg/apu.ugm', 'dmg/timer.ugm', 'dmg/cartridge.ugm', 'sm83/sm83.ugm'].map((f) => `machines/${f}`);
const FRAME = 70224; // ticks

// The registers, by the low byte of their address.
const [LCDC, STAT, SCY, SCX, OBP0, OBP1, WY, WX, LYC, DMA, BGP] = [0x10, 0x11, 0x12, 0x13, 0x14, 0x15, 0x16, 0x17, 0x19, 0x1a, 0x1b];
const [NR10, NR12, NR11, NR13, NR14, NR22, NR21, NR23, NR24] = [0x20, 0x21, 0x22, 0x23, 0x24, 0x27, 0x25, 0x28, 0x29];
const [NR30, NR31, NR32, NR33, NR34, NR41, NR43, NR42, NR44, NR50, NR52, NR51] = [0x2a, 0x2b, 0x2c, 0x2d, 0x2e, 0x40, 0x41, 0x42, 0x43, 0x44, 0x45, 0x46];

// What is written and what then reads back. LCDC and the halves that are in each other's place take values that a wrong
// place would change.
const TRIALS: [low: number, written: number, read: number][] = [
  [LCDC, 0x51, 0x51], [LCDC, 0x2a, 0x2a], [SCY, 0x5a, 0x5a], [SCX, 0xa5, 0xa5], [OBP0, 0x1b, 0x1b], [OBP1, 0x2d, 0x2d], [WY, 0x36, 0x36], [WX, 0x47, 0x47], [LYC, 0x58, 0x58], [BGP, 0x69, 0x69],
  [NR52, 0x80, 0xf0], [NR12, 0x1f, 0x1f], [NR22, 0x2e, 0x2e], [NR42, 0x3d, 0x3d], [NR43, 0x4c, 0x4c], [NR10, 0x12, 0x92], [NR11, 0x40, 0x7f], [NR21, 0x80, 0xbf], [NR14, 0x40, 0xff], [NR30, 0x00, 0x7f],
  [NR32, 0x20, 0xbf], [NR50, 0x35, 0x35], [NR51, 0x24, 0x24], [0x30, 0x12, 0x12], [0x3f, 0xed, 0xed],
];

const [SHADE, DARK, LIT, OBJECT, INVERSE] = [1, 5, 6, 8, 0x80]; // the first shade's tile, the lamps', the object's, and what makes a letter light on dark
const TEXTS: [row: number, column: number, text: string][] = [[1, 3, 'UGM TEST CARD'], [2, 5, 'MEGA DUCK'], [7, 2, 'REGISTERS RIGHT'], [16, 1, 'MOVED']];
const WRONG = 'REGISTERS WRONG'; // in the place of REGISTERS RIGHT
const BUTTONS = ['RIGHT', 'LEFT', 'UP', 'DOWN', 'A', 'B', 'SELECT', 'START']; // in the order of the description's input
const PLACES: Record<string, [row: number, column: number]> = { UP: [9, 1], DOWN: [10, 1], LEFT: [11, 1], RIGHT: [12, 1], A: [9, 10], B: [10, 10], SELECT: [11, 10], START: [12, 10] };
const lamp = (name: string): number => 32 * PLACES[name][0] + PLACES[name][1] + 7; // the lamp's place in the map as shown
const MOVE = { line: 128, by: 4 };
const WINDOW = { x: 80, y: 112, text: ' WINDOW   ' };
const UP_BY = 8; // SCY: the map's row 1 is the picture's row 0
const [BACKGROUND, FIRST, SECOND] = [0xe4, 0xd8, 0x4c]; // BGP, OBP0, OBP1: 2 bits a colour, colour 0 lowest
type Thing = { x: number; y: number; flags: number };
const THINGS: Thing[] = [{ x: 8, y: 112, flags: 0 }, { x: 24, y: 112, flags: 0x20 }, { x: 40, y: 112, flags: 0x50 }, { x: 56, y: 112, flags: 0x10 }]; // flags: 40h upside down, 20h mirrored, 10h OBP1
const THING_ROWS = ['11111111', '12222221', '12333321', '12333321', '12222221', '11111111', '1.......', '12......', '123.....', '1233....', '12333...', '123333..', '1233333.', '12222222', '11111111', '...33333'];

const letter = (code: number): number[] => Array.from({ length: 8 }, (_, y) => { const at = 16 * ((code & 0x7f) - 32) + 2 * y; return parseInt(FONT.slice(at, at + 2), 16) ^ (code & INVERSE ? 0xff : 0); });
const RING = ['.333333.', '3......3', '3......3', '3......3', '3......3', '3......3', '3......3', '.333333.'];
const DISC = ['.333333.', '33333333', '33333333', '33333333', '33333333', '33333333', '33333333', '.333333.'];

// A tile's 8 rows of 8 colours.
function tile(code: number): number[][] {
  if (code >= SHADE && code < SHADE + 4) return Array.from({ length: 8 }, () => new Array<number>(8).fill(code - SHADE));
  const rows = code === DARK ? RING : code === LIT ? DISC : code === OBJECT ? THING_ROWS.slice(0, 8) : code === OBJECT + 1 ? THING_ROWS.slice(8) : null;
  if (rows) return rows.map((r) => [...r].map((d) => (d === '.' ? 0 : Number(d))));
  if ((code & 0x7f) < 0x20) return Array.from({ length: 8 }, () => new Array<number>(8).fill(0));
  return letter(code).map((b) => Array.from({ length: 8 }, (_, x) => ((b >> (7 - x)) & 1 ? 3 : 0)));
}
const tileBytes = (code: number): number[] => tile(code).flatMap((r) => [0, 1].map((plane) => r.reduce((v, c) => (v << 1) | ((c >> plane) & 1), 0)));

// The background's rows as shown, 32 tiles each.
function map(): number[] {
  const out = new Array<number>(32 * 18).fill(0x20);
  const write = (row: number, column: number, text: string): void => { [...text].forEach((c, k) => { out[32 * row + column + k] = c.charCodeAt(0); }); };
  TEXTS.forEach(([row, column, text]) => write(row, column, text));
  for (const row of [4, 5]) for (let k = 0; k < 20; k++) out[32 * row + k] = SHADE + Math.floor(k / 5);
  BUTTONS.forEach((name) => { write(PLACES[name][0], PLACES[name][1], name); out[lamp(name)] = DARK; });
  return out;
}

// The sounds: the registers that start each, and what is heard: how many samples it takes to repeat, and how far its
// samples lie from its lowest to its highest (a channel's 4-bit value counts 2, and NR50 makes it 8 times as much). A
// pulse channel repeats after 8 steps of 4 * (2048 - period) dots, the wave after 32 of 2 * (2048 - period), and the
// noise, of 7 bits, after 127 of 16 * 2 ^ shift.
const DOTS = 64; // in a sample
const SOUNDS: Record<string, { on: [number, number][]; off: [number, number][]; repeats: number; height: number }> = {
  A: { on: [[NR10, 0], [NR11, 0x80], [NR12, 0x0f], [NR13, 0x00], [NR14, 0x84]], off: [[NR12, 0]], repeats: (8 * 4 * 1024) / DOTS, height: 15 * 2 * 8 },
  B: { on: [[NR21, 0x40], [NR22, 0x08], [NR23, 0x00], [NR24, 0x86]], off: [[NR22, 0]], repeats: (8 * 4 * 512) / DOTS, height: 8 * 2 * 8 },
  SELECT: { on: [[NR30, 0x80], [NR31, 0], [NR32, 0x20], [NR33, 0x00], [NR34, 0x84]], off: [[NR30, 0]], repeats: (32 * 2 * 1024) / DOTS, height: 15 * 2 * 8 },
  START: { on: [[NR41, 0], [NR42, 0x0c], [NR43, 0x93], [NR44, 0x80]], off: [[NR42, 0]], repeats: (127 * 16 * 8) / DOTS, height: 12 * 2 * 8 },
};
const WAVE = [0xfe, 0xdc, 0xba, 0x98, 0x76, 0x54, 0x32, 0x10, 0x01, 0x23, 0x45, 0x67, 0x89, 0xab, 0xcd, 0xee]; // read from NR30's channel, the higher half first

// The instructions of the SM83 that a Z80 has not.
const OWN: [RegExp, (...parts: string[]) => string][] = [
  [/^(\S*\s+)ldh \(c\), a/, (_, start) => `${start}defb 0xe2`],
  [/^(\S*\s+)ldh a, \(c\)/, (_, start) => `${start}defb 0xf2`],
  [/^(\S*\s+)ldh \((\w+)\), a/, (_, start, low) => `${start}defb 0xe0, ${low}`],
  [/^(\S*\s+)ldh a, \((\w+)\)/, (_, start, low) => `${start}defb 0xf0, ${low}`],
  [/^(\S*\s+)ld a, \(hl\+\)/, (_, start) => `${start}defb 0x2a`],
  [/^(\S*\s+)reti/, (_, start) => `${start}defb 0xd9`],
];
const own = (source: string): string => source.split('\n').map((line) => OWN.reduce((l, [from, to]) => l.replace(from, to), line)).join('\n');
const list = (bytes: number[]): string => Array.from({ length: Math.ceil(bytes.length / 16) }, (_, k) => `        defb ${bytes.slice(16 * k, 16 * k + 16).join(', ')}`).join('\n');
const at = (place: number): number => 0x9800 + UP_BY / 8 * 32 + place;

const PROGRAM = own(`
held    equ 0x80            ; the buttons held in this frame, in the last page of the memory
before  equ 0x81            ; and in the one before
dma     equ 0xff90          ; the routine that copies the objects
        org 0
        di
        ld sp, 0xdffe
        jp start

        org 0x40            ; the picture's end
        jp frame
        org 0x48            ; line ${MOVE.line - 1}
        push af
        ld a, ${MOVE.by}
        ldh (${SCX}), a
        pop af
        reti

        org 0x100
start   xor a
        ldh (${LCDC}), a
        ldh (0x07), a
        ld b, 0             ; B: 0 while every register reads back what it should
        ld hl, trials
trial   ld a, (hl+)
        or a
        jr z, tried
        ld c, a
        ld a, (hl+)
        ldh (c), a
        ldh a, (c)
        xor (hl)
        or b
        ld b, a
        inc hl
        jr trial
tried   xor a
        ldh (${NR52}), a    ; the sound off and on again, which clears its registers
        ldh (${LCDC}), a

        push bc
        ld hl, tiles
        ld de, 0x8000
        ld bc, 4096
        call copy
        ld hl, rows
        ld de, ${at(0)}
        ld bc, ${32 * 18}
        call copy
        ld hl, window
        ld de, 0x9c00
        ld bc, ${32 * 4}
        call copy
        ld hl, objects
        ld de, 0xc100
        ld bc, 160
        call copy
        ld hl, routine
        ld de, dma
        ld bc, 16
        call copy
        call dma
        pop bc
        ld a, b
        or a
        jr z, right
        ld hl, wrong
        ld de, ${at(32 * TEXTS[2][0] + TEXTS[2][1])}
        ld bc, ${WRONG.length}
        call copy
right   ld hl, setting
        call send
        xor a
        ldh (0x0f), a
        ldh (held), a
        ld a, 0x03
        ldh (0xff), a
        ei
stay    halt
        nop
        jr stay

; The registers from HL on, each the low byte of an address and a value, up to a 0.
send    ld a, (hl+)
        or a
        ret z
        ld c, a
        ld a, (hl+)
        ldh (c), a
        jr send

; BC bytes from HL to DE.
copy    ld a, (hl+)
        ld (de), a
        inc de
        dec bc
        ld a, b
        or c
        jr nz, copy
        ret

; It runs from the last page of the memory, the only one open to the processor meanwhile.
routine ld a, 0xc1
        ldh (${DMA}), a
        ld a, 40
wait    dec a
        jr nz, wait
        ret

frame   push af
        push bc
        push de
        push hl
        xor a
        ldh (${SCX}), a
        ldh a, (held)
        ldh (before), a
        ld a, 0x20          ; the directions, in bits 3..0, 0 for one held
        ldh (0x00), a
        ldh a, (0x00)
        ldh a, (0x00)
        cpl
        and 0x0f
        ld b, a
        ld a, 0x10          ; the other buttons
        ldh (0x00), a
        ldh a, (0x00)
        ldh a, (0x00)
        cpl
        and 0x0f
        add a, a
        add a, a
        add a, a
        add a, a
        or b
        ldh (held), a
        ld b, a
        ld hl, lamps
light   ld a, (hl+)
        ld e, a
        ld a, (hl+)
        ld d, a
        or a
        jr z, lit
        ld a, ${DARK}
        rr b
        jr nc, dim
        ld a, ${LIT}
dim     ld (de), a
        jr light
lit
${Object.keys(SOUNDS).map((name) => `        ldh a, (held)
        ld b, a
        ldh a, (before)
        xor b
        bit ${BUTTONS.indexOf(name)}, a
        jr z, same_${name}
        ld hl, on_${name}
        bit ${BUTTONS.indexOf(name)}, b
        jr nz, go_${name}
        ld hl, off_${name}
go_${name} call send
same_${name}`).join('\n')}
        pop hl
        pop de
        pop bc
        pop af
        reti

lamps   defw ${[...BUTTONS.map((name) => at(lamp(name))), 0].join(', ')}
trials  defb ${[...TRIALS.flat(), 0].join(', ')}
setting defb ${[
  [NR52, 0x80], [NR50, 0x77], [NR51, 0xff], ...WAVE.map((b, k) => [0x30 + k, b]), [SCY, UP_BY], [SCX, 0], [WY, WINDOW.y], [WX, WINDOW.x + 7], [BGP, BACKGROUND], [OBP0, FIRST], [OBP1, SECOND],
  [LYC, MOVE.line - 1], [STAT, 0x40], [LCDC, 0xfb]].flat().join(', ')}, 0
${Object.entries(SOUNDS).map(([name, { on, off }]) => `on_${name} defb ${[...on.flat(), 0].join(', ')}\noff_${name} defb ${[...off.flat(), 0].join(', ')}`).join('\n')}
wrong   defb '${WRONG}'
window
${list(Array.from({ length: 32 * 4 }, (_, k) => (k < WINDOW.text.length ? WINDOW.text.charCodeAt(k) : 0x20) | INVERSE))}
objects
${list(Array.from({ length: 40 }, (_, k) => (THINGS[k] ? [THINGS[k].y + 16, THINGS[k].x + 8, OBJECT, THINGS[k].flags] : [0, 0, 0, 0])).flat())}
rows
${list(map())}
tiles
${list(Array.from({ length: 256 }, (_, c) => tileBytes(c)).flat())}
`);

export function megaDuckCartridge(): Uint8Array {
  return assembleZ80(new Map([['card.asm', PROGRAM]]), 'card.asm').memory.slice(0, 0x8000);
}

const COLOURS = [0x6ba64a, 0x437a63, 0x255955, 0x12424c];
const [WIDTH, HEIGHT] = [160, 144];

// The picture that the card means, each dot a shade, with one button held or none.
function drawing(held: string | null): Uint8Array {
  const out = new Uint8Array(WIDTH * HEIGHT);
  const shown = map();
  if (held !== null) shown[lamp(held)] = LIT;
  const shade = (colours: number, c: number): number => (colours >> (2 * c)) & 3;
  for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) {
    const over = x >= WINDOW.x && y >= WINDOW.y;
    const from = over ? x - WINDOW.x : (x + (y >= MOVE.line ? MOVE.by : 0)) & 255;
    const line = over ? y - WINDOW.y : y;
    const code = over ? (line < 8 ? WINDOW.text.charCodeAt(from >> 3) : 0x20) | INVERSE : shown[32 * (line >> 3) + (from >> 3)];
    out[y * WIDTH + x] = shade(BACKGROUND, tile(code)[line & 7][from & 7]);
  }
  const rows = [...tile(OBJECT), ...tile(OBJECT + 1)];
  for (const t of THINGS) for (let y = 0; y < 16; y++) for (let x = 0; x < 8; x++) {
    const c = rows[t.flags & 0x40 ? 15 - y : y][t.flags & 0x20 ? 7 - x : x];
    if (c) out[(t.y + y) * WIDTH + t.x + x] = shade(t.flags & 0x10 ? SECOND : FIRST, c);
  }
  return out;
}

// The cartridge alone: its byte k is mixed(k). A trial reads an address, or writes a byte there.
const mixed = (k: number): number => ((k * 0x9e37) ^ (k >> 7)) & 0xff;
type Trial = [at: number, wanted: number] | [at: number, write: 'write', byte: number];
const CARTRIDGES: { name: string; bytes: number; trials: Trial[] }[] = [
  { name: '32 KiB', bytes: 0x8000, trials: [[0, mixed(0)], [0x3fff, mixed(0x3fff)], [0x4000, mixed(0x4000)], [0x7fff, mixed(0x7fff)], [0xa000, 0xff], [0xa000, 'write', 0x12], [0xa000, 0xff]] },
  { name: 'banks of 16 KiB', bytes: 0x20000,
    trials: [[0x4000, mixed(0x4000)], [1, 'write', 5], [0x4000, mixed(0x14000)], [0x7fff, mixed(0x17fff)], [0x3fff, mixed(0x3fff)], [2, 'write', 3], [0x4001, mixed(0x14001)], [1, 'write', 0], [0x4002, mixed(2)]] },
  { name: 'banks of 32 KiB', bytes: 0x80000,
    trials: [[0xb000, 'write', 3], [0, mixed(0x18000)], [0x7fff, mixed(0x1ffff)], [0xb001, 'write', 1], [0x4000, mixed(0x1c000)], [0xb000, 'write', 15], [0x1234, mixed(0x79234)], [0xb000, 'write', 0], [0x5678, mixed(0x5678)]] },
];

export const megaDuckTestCard: Check = {
  id: 'mega-duck-test-card',
  machine: 'mega-duck',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = await Promise.all(MEGA_DUCK_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const items: ItemResult[] = [];
    const judge = (id: string, failures: string[]): void => { items.push({ id, passed: failures.length === 0 ? 1 : 0, total: 1, failures: failures.slice(0, 3) }); };
    const s = new Session(elaborate(files, 'mega_duck'), wasm);
    s.load('cartridge', megaDuckCartridge());
    const picture = (frame: { rgba: Uint8Array | Uint8ClampedArray }): Uint8Array =>
      Uint8Array.from({ length: WIDTH * HEIGHT }, (_, k) => COLOURS.indexOf((frame.rgba[4 * k] << 16) | (frame.rgba[4 * k + 1] << 8) | frame.rgba[4 * k + 2]));
    const differ = (got: Uint8Array, want: Uint8Array, first = 0, end = HEIGHT, from = 0, to = WIDTH): string[] => {
      const out: string[] = [];
      for (let y = first; y < end; y++) for (let x = from; x < to; x++) if (got[y * WIDTH + x] !== want[y * WIDTH + x]) out.push(`(${x}, ${y}) has shade ${got[y * WIDTH + x]}, not ${want[y * WIDTH + x]}`);
      return out;
    };
    const untouched = picture(s.run(12 * FRAME).frames.at(-1)!);
    const meant = drawing(null);
    judge('the title', differ(untouched, meant, 0, 32));
    judge('the four shades', differ(untouched, meant, 32, 56));
    judge('the registers read back', differ(untouched, meant, 56, 72));
    judge('the buttons, untouched', differ(untouched, meant, 72, 112));
    judge('the objects', differ(untouched, meant, 112, 128, 0, WINDOW.x));
    judge('the window', differ(untouched, meant, 112, HEIGHT, WINDOW.x));
    judge('the background moved from an interrupt', differ(untouched, meant, 128, HEIGHT, 0, WINDOW.x));

    BUTTONS.forEach((name, bit) => {
      s.setInput('buttons', 1n << BigInt(bit));
      s.run(3 * FRAME);
      const ran = s.run(8 * FRAME);
      const wrong = differ(picture(ran.frames.at(-1)!), drawing(name));
      const wide = ran.audio[0].channels[0];
      const samples = Array.from(wide, Number);
      const height = Math.max(...samples) - Math.min(...samples);
      const sound = SOUNDS[name] ?? { repeats: 1, height: 0 };
      if (height !== sound.height) wrong.push(`its samples span ${height}, not ${sound.height}`);
      // The least shift at which the samples are the same again.
      let repeats = 1;
      while (repeats < 2000 && samples.some((v, k) => k + repeats < samples.length && samples[k + repeats] !== v)) repeats++;
      if (repeats !== sound.repeats) wrong.push(`it repeats after ${repeats} samples, not ${sound.repeats}`);
      s.setInput('buttons', 0n);
      wrong.push(...differ(picture(s.run(3 * FRAME).frames.at(-1)!), meant).map((d) => `after it: ${d}`));
      judge(`the button ${name}`, wrong);
    });

    const alone = elaborate(files, 'dmg_cartridge(DUCK = 1)');
    for (const { name, bytes, trials } of CARTRIDGES) {
      const { machine: m } = new Session(alone, wasm);
      m.writeMemory(m.memSlot('rom'), Uint32Array.from({ length: bytes }, (_, k) => mixed(k)));
      m.setReg('rom_length', BigInt(bytes));
      const wrong: string[] = [];
      for (const [place, what, byte] of trials) {
        m.setInput('addr', BigInt(place));
        m.setInput('write', what === 'write' ? 1n : 0n);
        m.setInput('wdata', BigInt(byte ?? 0));
        m.settle();
        if (what === 'write') m.clock();
        else if (Number(m.signal('rdata')) !== what) wrong.push(`${place.toString(16)}h gives ${m.signal('rdata').toString(16)}h, not ${what.toString(16)}h`);
      }
      judge(`the cartridge: ${name}`, wrong);
    }
    return { check: this.id, unit: 'part', items };
  },
};
