// UGM's test card for the Bandai RX-78 (machines/rx-78, root rx_78): a start-up program of UGM's own, in place of Bandai's, and a
// cartridge, which this file assembles (checks/z80asm.ts). The start-up program starts what has the byte 1 at 0x2000 or
// at 0x6000. The card shows a title, a lamp for each key and contact, by the columns that port 0xF4 chooses, and what its checks of
// the memory and the ports found. While they are held, the keys 1 to 8 show the six planes of the picture in other ways (SCENES), Q,
// W and E each sound a tone, A and B leave out interrupts, and C lets only a key make them.
//
// The check runs the card from power-on on the WebAssembly tier (src/wasm.ts) and judges every dot of the picture against
// this file's own drawing of it, each key, direction and button held alone, the tones, and the interrupts; and then
// the card in a cartridge of 32 KiB and in one for the second place. The memory, the ports, the keys and the ways of the picture are those
// of MAME's rx78.cpp.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { FONT } from './neo-geo-pocket-rom.ts';
import { assembleZ80 } from './z80asm.ts';

export const RX_78_FILES = ['machines/rx-78/rx_78.ugm', 'machines/z80/z80.ugm', 'machines/sn76489/sn76489.ugm'];
const FRAME = 260 * 262; // ticks
const [WIDTH, HEIGHT, LEFT, TOP] = [256, 224, 32, 20];
const [SHOWN_FROM, PLANE] = [0x2c0, 5120];
const PERIODS = [200, 150, 100]; // of the tones, in 32 cycles
const [LAMP_ROW, LAMP_COLUMN, FOUND_ROW, FOUND_COLUMN] = [4, 14, 21, 12];

// Each way of the picture, without a key and with the keys 1 to 8: ports 0xF5 to 0xFC, and 0xFE.
const COLORS = [0x77, 0x11, 0x22, 0x44, 0x33, 0x66];
const NO_THIRD = [0x77, 0x11, 0, 0x44, 0x33, 0x66];
const SCENES: number[][] = [
  [...COLORS, 0, 0x04, 1], [...COLORS, 0, 0x04, 63], [...COLORS, 63, 0x04, 63], [...COLORS, 0x15, 0x04, 63], [...NO_THIRD, 0x38, 0x04, 63],
  [...NO_THIRD, 0, 0x04, 63], [...NO_THIRD, 4, 0x04, 63], [0x07, 0x01, 0x12, 0x24, 0x03, 0x60, 0x0a, 0x73, 0x2e], [...COLORS, 0, 0x25, 0],
];

// The columns 1 to 9 of the keyboard, by the character that each key types, and '' for no key.
const KEYS = ['01234567', '89:;,-./', '@ABCDEFG', 'HIJKLMNO', 'PQRSTUVW'].flatMap((c) => [...c])
  .concat(['X', 'Y', 'Z', '[', '\\', ']', 'up and down', 'right and left', 'space', 'down', 'up', 'right', 'left', 'home', '', 'delete', '', '', '', 'stop', '', 'return', '', 'shift lock', 'control', '', 'shift']);
// Each direction and button of a stick: the bits of the input, the column and the bit there (4 more for the second stick).
const CONTACTS: [name: string, input: number, column: number, bit: number][] = [
  ['up', 1, 10, 0], ['up and left', 5, 10, 1], ['left', 4, 10, 2], ['button 1', 16, 10, 3], ['down and left', 6, 11, 0],
  ['up and right', 9, 11, 1], ['down', 2, 12, 0], ['down and right', 10, 12, 1], ['right', 8, 12, 2], ['button 2', 32, 12, 3],
];

const letter = (c: string): number[] => Array.from({ length: 8 }, (_, y) => { // bit 0 at the left
  const at = 16 * (c.charCodeAt(0) - 32) + 2 * y;
  return Array.from({ length: 8 }, (__, x) => ((parseInt(FONT.slice(at, at + 2), 16) >> (7 - x)) & 1) << x).reduce((a, b) => a | b);
});
const lampBytes = (lit: boolean): number[] => [0, 0x7e, ...new Array<number>(4).fill(lit ? 0x7e : 0x42), 0x7e, 0];

// The shown part of the first plane, with what the card found and the columns 0 to 15 as it read them.
function page(found: string, held: readonly number[]): number[] {
  const out = new Array<number>(24 * 184).fill(0);
  const put = (row: number, column: number, bytes: number[]): void => bytes.forEach((b, y) => { out[24 * (8 * row + y) + column] = b; });
  const write = (row: number, column: number, text: string): void => [...text].forEach((c, k) => put(row, column + k, letter(c)));
  write(1, 5, 'UGM TEST CARD');
  write(2, 6, 'BANDAI RX-78');
  for (let c = 0; c < 16; c++) {
    write(LAMP_ROW + c, 3, `COLUMN ${c}`);
    for (let bit = 0; bit < 8; bit++) put(LAMP_ROW + c, LAMP_COLUMN + bit, lampBytes(((held[c] >> bit) & 1) === 1));
  }
  write(FOUND_ROW, 3, 'CHECKS');
  write(FOUND_ROW, FOUND_COLUMN, found);
  return out;
}
// The other planes: a byte's place turned by the plane's number, with the place's upper part and the number in it.
const filled = (plane: number, at: number): number => (((at << plane) | ((at & 255) >> (8 - plane))) & 255) ^ (((at >> 8) + 37 * plane) & 255);

const list = (bytes: readonly number[]): string => Array.from({ length: Math.ceil(bytes.length / 16) }, (_, k) => ` defb ${bytes.slice(16 * k, 16 * k + 16).join(', ')}`).join('\n');

const ROM = `
 org 0
 di
 ld sp, 0xEBFF
 im 1
 ld hl, 0x2000
 ld a, (hl)
 dec a
 jr z, begin
 ld hl, 0x6000
 ld a, (hl)
 dec a
 jr z, begin
nothing jr nothing
begin jp (hl)
 org 0x38
 push hl
 ld hl, (0xE788)        ; where the program has its own
 ex (sp), hl
 ret
`;

const card = (org: number): string => `
COUNT   equ 0xB000      ; the interrupts so far
KEYS    equ 0xB002      ; the columns 0 to 15
VRAM    equ 0xEC00
SHOWN   equ VRAM + ${SHOWN_FROM}
 org ${org}
 defb 1                 ; ld bc, 0
 defw 0
 di
 ld hl, 0
 ld (COUNT), hl
 ld hl, interrupt
 ld (0xE788), hl
 ld a, 0x9F             ; silence
 call to_all_channels
 ld hl, tones
 ld b, 6
set_tone ld a, (hl)
 inc hl
 out (0xFF), a
 djnz set_tone

 xor a                  ; nothing shows while the planes fill
 out (0xFE), a
 out (0xFC), a
 out (0xF3), a
 inc a
 out (0xF1), a
 out (0xF2), a
 ld hl, VRAM            ; the first plane
 ld de, VRAM + 1
 ld bc, ${SHOWN_FROM - 1}
 ld (hl), 0
 ldir
 ld hl, page
 ld de, SHOWN
 ld bc, ${24 * 184}
 ldir
 ld c, 1                ; the others
 ld e, 2
one_plane ld a, e
 out (0xF2), a
 ld hl, VRAM
one_byte ld a, l
 ld b, c
turn rlca
 djnz turn
 ld d, a
 ld a, h
 sub VRAM / 256
 ld b, c
more add a, 37
 djnz more
 xor d
 ld (hl), a
 inc hl
 ld a, h
 or l
 jr nz, one_byte
 rlc e
 inc c
 ld a, c
 cp 6
 jr nz, one_plane

 ld ix, SHOWN + ${24 * 8 * FOUND_ROW + FOUND_COLUMN}
 ld hl, VRAM + 16       ; a byte written into three planes at once, before those that show
 ld a, 0x2A
 out (0xF2), a
 ld (hl), 0x5C
 ld a, 2
 call is_it
 jr nz, wrong1
 ld a, 4
 call is_it
 jr nz, wrong1
 ld a, 6
 call is_it
 jr nz, wrong1
 ld a, 1
 out (0xF1), a
 ld a, (hl)
 or a
wrong1 call tell
 xor a                  ; no plane to read
 out (0xF1), a
 ld a, (hl)
 inc a
 jr nz, wrong2
 ld a, 7
 out (0xF1), a
 ld a, (hl)
 inc a
wrong2 call tell
 in a, (0x23)           ; ports that nothing answers, and the cassette recorder
 inc a
 jr nz, wrong3
 in a, (0xF5)
 inc a
 jr nz, wrong3
 in a, (0xF0)
 dec a
wrong3 call tell
 ld hl, 0x9000          ; RAM, or a cartridge before it
 ld (hl), 0x5C
 ld a, (hl)
 cp 0x5C
 jr nz, wrong4
 ld (hl), 0xA3
 ld a, (hl)
 cp 0xA3
wrong4 call tell
 ld a, 1
 out (0xF1), a
 out (0xF2), a
 ei

loop halt
 ld hl, KEYS
 ld c, 0
each_column ld a, c
 out (0xF4), a
 in a, (0xF4)
 ld (hl), a
 inc hl
 inc c
 ld a, c
 cp 16
 jr nz, each_column

 ld de, KEYS            ; the lamps
 ld hl, SHOWN + ${24 * (8 * LAMP_ROW + 2) + LAMP_COLUMN}
 ld b, 16
lamps push bc
 ld a, (de)
 inc de
 ld c, a
 push hl
 ld b, 8
one_lamp push de
 push hl
 ld de, 24
 ld a, 0x42
 rr c
 jr nc, dark
 ld a, 0x7E
dark ld (hl), a
 add hl, de
 ld (hl), a
 add hl, de
 ld (hl), a
 add hl, de
 ld (hl), a
 pop hl
 pop de
 inc hl
 djnz one_lamp
 pop hl
 push de
 ld de, ${24 * 8}
 add hl, de
 pop de
 pop bc
 djnz lamps

 ld a, (KEYS + 1)       ; the picture's way, by the keys 1 to 8
 ld l, a
 ld a, (KEYS + 2)
 ld h, a
 srl h
 rr l
 ld a, l
 ld hl, scenes
 ld de, 9
 ld b, 8
 or a
 jr z, set_scene
which add hl, de
 rrca
 jr c, set_scene
 djnz which
set_scene ld bc, 0x08F5
ports ld a, (hl)
 inc hl
 out (c), a
 inc c
 djnz ports
 ld a, (hl)
 out (0xFE), a

 ld a, (KEYS + 5)       ; the tones, by Q, W and E
 ld c, a
 and 2
 ld a, 0x90
 call loud
 ld a, c
 and 0x80
 ld a, 0xB0
 call loud
 ld a, (KEYS + 3)
 ld c, a
 and 0x20
 ld a, 0xD0
 call loud

 bit 1, c               ; the interrupts, by A, B and C
 ld a, 2
 jr nz, set_left_out
 bit 2, c
 ld a, 3
 jr nz, set_left_out
 xor a
set_left_out out (0xF3), a
 bit 3, c
 ld a, 0x13
 jr nz, set_keys_only
 xor a
set_keys_only out (0xF4), a
 jp loop

loud jr nz, as_loud
 or 15
as_loud out (0xFF), a
 ret
to_all_channels ld b, 4
one_channel out (0xFF), a
 add a, 0x20
 djnz one_channel
 ret
is_it out (0xF1), a
 ld a, (hl)
 cp 0x5C
 ret
; Writes Y if Z, else N, at IX, and goes to the next place.
tell ld de, letters
 jr z, right
 ld de, letters + 8
right ld a, 1
 out (0xF2), a
 push hl
 push ix
 pop hl
 ld bc, 0x0818          ; 8 lines, 24 bytes apart
one_line ld a, (de)
 inc de
 ld (hl), a
 ld a, l
 add a, c
 ld l, a
 jr nc, same
 inc h
same djnz one_line
 pop hl
 inc ix
 ret
interrupt push hl
 ld hl, (COUNT)
 inc hl
 ld (COUNT), hl
 pop hl
 ei
 ret
tones defb ${PERIODS.flatMap((p, k) => [0x80 | (k << 5) | (p & 15), p >> 4]).join(', ')}
scenes
${SCENES.map((s) => ` defb ${s.join(', ')}`).join('\n')}
letters
${list([...letter('Y'), ...letter('N')])}
page
${list(page('', new Array<number>(16).fill(0)))}
`;

export const rx78Rom = (): Uint8Array => assembleZ80(new Map([['rom.asm', ROM]]), 'rom.asm').memory.slice(0, 0x2000);
// The cartridge, for the first place (0x2000) or the second (0x6000), which begins 0x4000 after the first.
export const rx78Cartridge = (org = 0x2000): Uint8Array => assembleZ80(new Map([['card.asm', card(org)]]), 'card.asm').memory.slice(0x2000, org + 0x2000);

// The colours, red, green and blue in 24 bits, of the picture that the card means.
function drawing(scene: number, found: string, held: readonly number[]): Uint32Array {
  const [front, behind, shown] = SCENES[scene].slice(6);
  const color = (byte: number): number => [0, 1, 2].reduce((rgb, n) => (rgb << 8) | (((byte >> n) & 1) === 0 ? 0 : ((byte >> (n + 4)) & 1) === 1 ? 0xff : 0x7f), 0);
  const first = page(found, held);
  const out = new Uint32Array(WIDTH * HEIGHT).fill(color(behind));
  for (let y = 0; y < 184; y++) for (let x = 0; x < 192; x++) {
    const at = 24 * y + (x >> 3);
    const lit = [0, 1, 2, 3, 4, 5].filter((n) => ((shown >> n) & 1) === 1 && (((n === 0 ? first[at] : filled(n, SHOWN_FROM + at)) >> (x & 7)) & 1) === 1);
    const mixed = (inFront: number): number => lit.filter((n) => ((front >> n) & 1) === inFront).reduce((c, n) => c | SCENES[scene][n], 0);
    const hidden = front !== 0 && lit.some((n) => SCENES[scene][n] === 0);
    out[(TOP + y) * WIDTH + LEFT + x] = color(mixed(1) || (hidden ? 0 : mixed(0)) || behind);
  }
  return out;
}

export const rx78TestCard: Check = {
  id: 'rx-78-test-card',
  machine: 'rx-78',
  async run(env: CheckEnv): Promise<CheckResult> {
    const design = elaborate(await Promise.all(RX_78_FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'rx_78');
    const items: ItemResult[] = [];
    const judge = (id: string, failures: string[]): void => { items.push({ id, passed: failures.length === 0 ? 1 : 0, total: 1, failures: failures.slice(0, 3) }); };
    const start = (cartridge: Uint8Array): Session => {
      const s = new Session(design, wasm);
      s.load('rom', rx78Rom());
      s.load('cartridge', cartridge);
      return s;
    };
    const differ = (rgba: Uint8Array | Uint8ClampedArray, want: Uint32Array): string[] => {
      const out: string[] = [];
      want.forEach((c, k) => {
        const got = (rgba[4 * k] << 16) | (rgba[4 * k + 1] << 8) | rgba[4 * k + 2];
        if (got !== c) out.push(`(${k % WIDTH}, ${Math.floor(k / WIDTH)}) is ${got.toString(16)}, not ${c.toString(16)}`);
      });
      return out;
    };
    const none = new Array<number>(16).fill(0);
    const s = start(rx78Cartridge());
    const counted = (frames: number): number => {
      const count = (): number => { const ram = s.machine.memSlot('ram'); return Number(s.machine.memValue(ram, 0x5000)) + 256 * Number(s.machine.memValue(ram, 0x5001)); };
      const before = count();
      s.run(frames * FRAME);
      return count() - before;
    };
    judge('the picture without a key', differ(s.run(80 * FRAME).frames.at(-1)!.rgba, drawing(0, 'YYYY', none)));
    const expect = (id: string, frames: number, want: number): void => { const got = counted(frames); judge(id, got === want ? [] : [`${got}, not ${want}`]); };
    expect('50 interrupts in 50 pictures', 50, 50);

    const hold = (name: string, input: string, value: bigint, column: number, bit: number): void => {
      s.setInput(input, value);
      const leaves = name === 'the key A' || name === 'the key B';
      s.run((leaves ? 70 : 3) * FRAME);
      const held = none.map((_, c) => (c === column || (c === 0 && column < 10) ? 1 << bit : 0));
      const key = column < 3 ? 8 * (column - 1) + bit : 0;
      const ran = s.run(10 * FRAME);
      const wrong = differ(ran.frames.at(-1)!.rgba, drawing(key <= 8 ? key : 0, 'YYYY', held));
      const samples = ran.audio[0].channels[0];
      const middle = (Math.max(...samples) + Math.min(...samples)) / 2;
      let rises = 0;
      for (let n = 1; n < samples.length; n++) if (samples[n - 1] < middle && samples[n] >= middle) rises++;
      const tone = ['the key Q', 'the key W', 'the key E'].indexOf(name);
      const wants = tone < 0 ? 0 : (10 * FRAME * 7) / 8 / (32 * PERIODS[tone]);
      if (Math.abs(rises - wants) > 1) wrong.push(`the sound rises ${rises} times, not ${wants.toFixed(1)}`);
      judge(name, wrong);
      if (leaves) expect(`the interrupts with ${name}`, 130 * 9, name === 'the key A' ? 130 : 18);
      if (name === 'the key C') expect(`the interrupts with ${name}`, 50, 50);
      s.setInput(input, 0n);
      if (name === 'the key C') { s.run(2 * FRAME); expect('no interrupt when it is no longer held', 50, 0); s.setInput(input, 2n << 16n); s.run(2 * FRAME); s.setInput(input, 0n); }
      if (leaves || name === 'the key C') s.run(70 * FRAME);
    };
    KEYS.forEach((name, k) => { if (name !== '') hold(`the key ${name}`, 'keys', 1n << BigInt(k), 1 + (k >> 3), k & 7); });
    for (const stick of [1, 2]) for (const [name, input, column, bit] of CONTACTS) hold(`stick ${stick}: ${name}`, `stick${stick}`, BigInt(input), column + 3 * (stick - 1), bit + 4 * (stick - 1));

    const long = new Uint8Array(0x8000).fill(0xff);
    long.set(rx78Cartridge());
    judge('a cartridge of 32 KiB', differ(start(long).run(80 * FRAME).frames.at(-1)!.rgba, drawing(0, 'YYYN', none)));
    judge('a cartridge in the second place', differ(start(rx78Cartridge(0x6000)).run(80 * FRAME).frames.at(-1)!.rgba, drawing(0, 'YYYY', none)));
    return { check: this.id, unit: 'part', items };
  },
};
