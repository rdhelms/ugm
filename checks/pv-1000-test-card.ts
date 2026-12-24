// UGM's test card for the Casio PV-1000 (machines/pv-1000, root pv_1000): a cartridge of UGM's own, which this file
// assembles (checks/z80asm.ts). It shows a title, the eight colours, patterns from the cartridge and from the memory, and
// how many joystick interrupts it took in the last frame. In each of those it reads one column of the two joysticks, and in
// each frame a lamp lights for each direction and button held. Triggers 1 and 2 of joystick 1 and 1 of joystick 2 sound the
// three channels alone, and trigger 2 of joystick 2 the second with the channels mixed the other way; Select 1 shows every
// pattern from the cartridge, Start 1 another border, and Start 2 turns the picture off.
//
// The check runs the card from power-on on the WebAssembly tier (src/wasm.ts) and judges:
// - each part of the picture: every dot, as this file's own drawing of TEXTS, the colours, the patterns and the lamps
//   gives it;
// - each direction and button, held alone: its lamp alone is lit, the picture changes as said above, and the sound repeats
//   after the number of samples and spans the heights that SOUNDS gives, or is silent;
// - the time that the picture takes from the processor, by how much further the card counts in a frame without it.
// The memory, the ports, the interrupts, the patterns and the sound are those of MAME's pv1000.cpp.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { FONT } from './neo-geo-pocket-rom.ts';
import { assembleZ80 } from './z80asm.ts';

export const PV1000_FILES = ['machines/pv-1000/pv-1000.ugm', 'machines/z80/z80.ugm'];
const FRAME = Math.ceil((262 * 1152) / 5); // ticks
const [WIDTH, HEIGHT, TOP] = [224, 244, 26];

// Names: a colour's cell, the lamps, and the patterns that the memory holds, or, with every pattern the cartridge's, others.
const [COLOUR, DARK, LIT, STORED] = [0x10, 0x18, 0x19, 0xe0];
const [WHITE, YELLOW, BLACK] = [7, 3, 0]; // bit 0 red, 1 green, 2 blue
const TEXTS: [row: number, column: number, text: string][] = [[1, 7, 'UGM TEST CARD'], [2, 7, 'CASIO PV-1000'], [7, 2, 'PATTERNS IN MEMORY'], [9, 2, 'INTERRUPTS IN A FRAME 16'], [11, 9, '1'], [11, 12, '2']];
const COUNT: [row: number, column: number] = [9, 24];
const BUTTONS = ['UP', 'DOWN', 'LEFT', 'RIGHT', 'TRIG1', 'TRIG2', 'SELECT', 'START']; // in the order of the description's inputs
const lamp = (stick: number, k: number): number => 28 * (12 + k) + 9 + 3 * stick;
// Which input each of port 0xFD's bits 0 and 1 gives, in each column; bits 2 and 3 are joystick 2's.
const COLUMNS = [['SELECT', 'START'], ['DOWN', 'RIGHT'], ['LEFT', 'UP'], ['TRIG1', 'TRIG2']];

// A pattern's 8 rows of 8 colours, by its name, as the cartridge's bank 1 or the memory holds it.
function pattern(name: number, stored: boolean): number[][] {
  if (name >= STORED) return Array.from({ length: 8 }, (_, y) => Array.from({ length: 8 }, (_, x) => (stored ? (x + y + name) & 7 : (x ^ y ^ name) & 4 ? YELLOW : BLACK)));
  if (name >= COLOUR && name < COLOUR + 8) return Array.from({ length: 8 }, () => new Array<number>(8).fill(name - COLOUR));
  if (name === DARK || name === LIT) return Array.from({ length: 8 }, (_, y) => Array.from({ length: 8 }, (_, x) => { const d = (2 * x - 7) ** 2 + (2 * y - 7) ** 2; return d < 40 ? (name === LIT ? YELLOW : BLACK) : d < 72 ? WHITE : BLACK; }));
  if (name < 0x20 || name >= 0x80) return Array.from({ length: 8 }, () => new Array<number>(8).fill(BLACK));
  return Array.from({ length: 8 }, (_, y) => { const at = 16 * (name - 32) + 2 * y; const b = parseInt(FONT.slice(at, at + 2), 16); return Array.from({ length: 8 }, (_, x) => ((b >> (7 - x)) & 1 ? WHITE : BLACK)); });
}
const patternBytes = (name: number, stored: boolean): number[] => {
  const rows = pattern(name, stored);
  return [0, 1, 2, 3].flatMap((plane) => rows.map((r) => (plane === 3 ? 0 : r.reduce((v, c) => (v << 1) | ((c >> plane) & 1), 0))));
};

// The 24 rows of 28 names.
function cells(): number[] {
  const out = new Array<number>(28 * 24).fill(0x20);
  const write = (row: number, column: number, text: string): void => { [...text].forEach((c, k) => { out[28 * row + column + k] = c.charCodeAt(0); }); };
  TEXTS.forEach(([row, column, text]) => write(row, column, text));
  for (const row of [4, 5]) for (let k = 0; k < 24; k++) out[28 * row + 2 + k] = COLOUR + Math.floor(k / 3);
  for (let k = 0; k < 4; k++) out[28 * 7 + 22 + k] = STORED + k;
  BUTTONS.forEach((name, k) => { write(12 + k, 2, name); for (const stick of [0, 1]) out[lamp(stick, k)] = DARK; });
  return out;
}
const at = (cell: number): number => 0xb800 + 32 * Math.floor(cell / 28) + 2 + (cell % 28); // a cell's place in the memory

const [BORDER, OTHER_BORDER] = [4, 5];
const PICTURE = 0x20; // port 0xFF: the cartridge's bank 1
// The sounds, by the joystick and the button: the periods of the three channels, how they mix, and what is heard: the
// samples after which the sound repeats, and how far they lie from the lowest to the highest.
const SOUNDS: Record<string, { periods: number[]; mixing: number; repeats: number; spans: number[] }> = {
  '1 TRIG1': { periods: [20, 0, 0], mixing: 2, repeats: 40, spans: [16] },
  '1 TRIG2': { periods: [0, 15, 0], mixing: 2, repeats: 30, spans: [24] },
  '2 TRIG1': { periods: [0, 0, 10], mixing: 2, repeats: 20, spans: [32] },
  '2 TRIG2': { periods: [0, 12, 0], mixing: 3, repeats: 24, spans: [24 - 16, 24 + 16] }, // by whether channels 1 and 3 stand alike
};

const list = (bytes: number[]): string => Array.from({ length: Math.ceil(bytes.length / 16) }, (_, k) => `        defb ${bytes.slice(16 * k, 16 * k + 16).join(', ')}`).join('\n');
const COUNTED = 0xbb10; // how far the card counted in the last frame, in the names' memory below the picture
const PROGRAM = `
keys    equ 0xbb00          ; what each of the four columns gave last
column  equ 0xbb04          ; the column that is chosen
taken   equ 0xbb05          ; the joystick interrupts of this frame
last    equ 0xbb06          ; the sound of the last frame
counted equ ${COUNTED}
        org 0
        di
        im 1
        ld sp, 0xbc00
        jp start

        org 0x38
        push af
        push bc
        in a, (0xfc)
        ld b, a
        bit 1, b
        jr z, scanned
        push hl
        ld hl, taken
        inc (hl)
        ld hl, column
        ld a, (hl)
        ld l, a
        in a, (0xfd)        ; which ends the interrupt
        and 0x0f
        ld (hl), a
        ld a, l
        inc a
        and 3
        ld l, a
        ld (column), a
        ld a, 1
        jr z, chosen
choose  add a, a
        dec l
        jr nz, choose
chosen  out (0xfd), a       ; which ends the picture's interrupt, already seen
        pop hl
scanned bit 0, b
        call nz, frame
        pop bc
        pop af
        ei
        reti

; Once a frame. HL is how far the program below has counted.
frame   ld (counted), hl
        push de
        push ix
        out (0xfd), a       ; for a frame in which no joystick interrupt came with it
        ld a, (taken)
        ld hl, ${at(28 * COUNT[0] + COUNT[1])}
        ld (hl), '0'
tens    cp 10
        jr c, ones
        sub 10
        inc (hl)
        jr tens
ones    add a, '0'
        inc hl
        ld (hl), a
        xor a
        ld (taken), a

        ld hl, keys
        ld ix, lamps
        ld c, 4
four    ld b, (hl)
        push hl
        ld a, 4
one     push af
        ld l, (ix+0)
        ld h, (ix+1)
        ld (hl), ${DARK}
        rr b
        jr nc, dim
        ld (hl), ${LIT}
dim     inc ix
        inc ix
        pop af
        dec a
        jr nz, one
        pop hl
        inc hl
        dec c
        jr nz, four

        ld a, (keys)        ; Select 1, Start 1, Select 2, Start 2
        ld b, a
        ld a, ${PICTURE | BORDER}
        bit 0, b
        jr z, not_all
        or 0x10
not_all bit 1, b
        jr z, not_other
        ld a, ${PICTURE | OTHER_BORDER}
not_other bit 3, b
        jr z, not_off
        or 0x08
not_off out (0xff), a

        ld a, (last)        ; the sound of the triggers held, when it is not the last frame's
        ld b, a
        ld a, (keys+3)
        cp b
        jr z, same
        ld (last), a
        ld hl, silence
${['1 TRIG1', '1 TRIG2', '2 TRIG1', '2 TRIG2'].map((name, bit) => `        bit ${bit}, a
        jr z, not_${bit}
        ld hl, sound_${bit}
not_${bit}`).join('\n')}
        ld bc, 0x04f8
sounds  ld a, (hl)
        out (c), a
        inc hl
        inc c
        djnz sounds
same    pop ix
        pop de
        ld hl, 0
        ret

start   ld a, 0x08
        out (0xff), a
        ld hl, 0xb800
        ld de, 0xb801
        ld bc, 0x03ff
        ld (hl), 0x20
        ldir
        ld hl, names
        ld de, 0xb802
        ld a, 24
row     ld bc, 28
        ldir
        inc de
        inc de
        inc de
        inc de
        dec a
        jr nz, row
        ld hl, patterns
        ld de, 0xbc00
        ld bc, 32 * 4
        ldir
        xor a
        ld h, a
        ld l, a
        ld (keys), hl
        ld (keys+2), hl
        ld (column), hl
        ld (last), a
        ld hl, silence
        ld bc, 0x04f8
quiet   ld a, (hl)
        out (c), a
        inc hl
        inc c
        djnz quiet
        ld a, 1
        out (0xfd), a
        ld a, 3
        out (0xfc), a
        ld hl, 0
        ei
count   inc hl
        jr count

silence defb 0x3f, 0x3f, 0x3f, 0
${['1 TRIG1', '1 TRIG2', '2 TRIG1', '2 TRIG2'].map((name, bit) => `sound_${bit} defb ${[...SOUNDS[name].periods.map((p) => 63 - p), SOUNDS[name].mixing].join(', ')}`).join('\n')}
lamps   defw ${COLUMNS.flatMap((two) => [0, 1].flatMap((stick) => two.map((name) => at(lamp(stick, BUTTONS.indexOf(name)))))).join(', ')}
patterns
${list([0, 1, 2, 3].flatMap((k) => patternBytes(STORED + k, true)))}
names
${list(cells())}
        org 0x2000
${list(Array.from({ length: 256 }, (_, name) => patternBytes(name, false)).flat())}
`;

export function pv1000Cartridge(): Uint8Array {
  const card = assembleZ80(new Map([['card.asm', PROGRAM]]), 'card.asm');
  return card.memory.slice(0, 0x4000);
}

// The picture that the card means, each dot a colour, with one button held or none.
function drawing(held: string): Uint8Array {
  const out = new Uint8Array(WIDTH * HEIGHT).fill(held === '1 START' ? OTHER_BORDER : BORDER);
  if (held === '2 START') return out;
  const shown = cells();
  const [stick, name] = held.split(' ');
  if (held) shown[lamp(Number(stick) - 1, BUTTONS.indexOf(name))] = LIT;
  shown.forEach((code, cell) => pattern(code, held !== '1 SELECT').forEach((row, y) => row.forEach((c, x) => {
    out[(TOP + 8 * Math.floor(cell / 28) + y) * WIDTH + 8 * (cell % 28) + x] = c;
  })));
  return out;
}

export const pv1000TestCard: Check = {
  id: 'pv-1000-test-card',
  machine: 'pv-1000',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = await Promise.all(PV1000_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const items: ItemResult[] = [];
    const judge = (id: string, failures: string[]): void => { items.push({ id, passed: failures.length === 0 ? 1 : 0, total: 1, failures: failures.slice(0, 3) }); };
    const s = new Session(elaborate(files, 'pv_1000'), wasm);
    s.load('cartridge', pv1000Cartridge());
    const picture = (frame: { rgba: Uint8Array | Uint8ClampedArray }): Uint8Array =>
      Uint8Array.from({ length: WIDTH * HEIGHT }, (_, k) => [0, 1, 2].reduce((v, part) => (frame.rgba[4 * k + part] === 255 ? v | (1 << part) : frame.rgba[4 * k + part] === 0 ? v : 8), 0));
    const differ = (got: Uint8Array, want: Uint8Array, first = 0, end = HEIGHT): string[] => {
      const out: string[] = [];
      for (let k = first * WIDTH; k < end * WIDTH; k++) if (got[k] !== want[k]) out.push(`(${k % WIDTH}, ${Math.floor(k / WIDTH)}) has colour ${got[k]}, not ${want[k]}`);
      return out;
    };
    const counted = (): number => { const names = s.machine.memSlot('names'); return Number(s.machine.memValue(names, COUNTED & 0x3ff)) + 256 * Number(s.machine.memValue(names, (COUNTED & 0x3ff) + 1)); };
    const untouched = picture(s.run(12 * FRAME).frames.at(-1)!);
    const meant = drawing('');
    const PARTS: [string, number, number][] = [['the title', 0, 3], ['the eight colours', 3, 6], ['patterns in the memory', 6, 8], ['16 joystick interrupts in a frame', 8, 10], ['the lamps, untouched', 10, 24]];
    for (const [name, first, end] of PARTS) judge(name, differ(untouched, meant, first ? TOP + 8 * first : 0, end === 24 ? HEIGHT : TOP + 8 * end));
    const withPicture = counted();
    let without = 0;

    for (const stick of [1, 2]) BUTTONS.forEach((name, bit) => {
      const held = `${stick} ${name}`;
      s.setInput(`stick${stick}`, 1n << BigInt(bit));
      s.run(3 * FRAME);
      const ran = s.run(8 * FRAME);
      const wrong = differ(picture(ran.frames.at(-1)!), drawing(held));
      const samples = Array.from(ran.audio[0].channels[0], Number);
      const span = Math.max(...samples) - Math.min(...samples);
      const sound = SOUNDS[held] ?? { repeats: 1, spans: [0] };
      if (!sound.spans.includes(span)) wrong.push(`its samples span ${span}, not ${sound.spans.join(' or ')}`);
      let repeats = 1; // the least shift at which the samples are the same again
      while (repeats < 200 && samples.some((v, k) => k + repeats < samples.length && samples[k + repeats] !== v)) repeats++;
      if (repeats !== sound.repeats) wrong.push(`it repeats after ${repeats} samples, not ${sound.repeats}`);
      if (held === '2 START') without = counted();
      s.setInput(`stick${stick}`, 0n);
      wrong.push(...differ(picture(s.run(3 * FRAME).frames.at(-1)!), meant).map((d) => `after it: ${d}`));
      judge(`joystick ${stick}: ${name}`, wrong);
    });

    // The picture takes 192 lines' first 248 dots, 198.4 of the processor's clocks each, of which the processor runs on
    // until its machine cycle ends: 5 clocks at the most in the loop, whose turn is 18.
    const clocks = 18 * (without - withPicture);
    const most = 192 * 198.4;
    judge('the time that the picture takes', clocks <= most + 36 && clocks >= most - 192 * 5 - 36 ? [] : [`${clocks} clocks of the processor in a frame, not between ${most - 192 * 5} and ${most}`]);
    return { check: this.id, unit: 'part', items };
  },
};
