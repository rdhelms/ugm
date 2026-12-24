// UGM's test card for the Virtual Boy (machines/virtual-boy, root virtual_boy): a cartridge that this file assembles
// (checks/asmv810.ts), under UGM's licence, with characters of UGM's own font. From behind to the front, the picture has
// a grid that is far away; a band of the four shades, whose lines swing from side to side; UGM's name, which turns and
// grows and shrinks; eight balls that go round, the near ones larger; and the names of the 14 buttons, bright while they
// are held. Two of the sound's channels play a tune, a step for each interrupt of the timer.
//
// The check runs the card from power-on on the WebAssembly tier (src/wasm.ts) and judges:
// - the picture after some times, with no button held and with each held alone, for the left eye, for both side by side,
//   and for red-cyan glasses: every point, as `drawn` of checks/virtual-boy-picture.ts gives it for the scene that
//   `sceneAt` below computes, in the shade that the console's three brightnesses give;
// - that the stick of a gamepad does what the direction buttons do;
// - the tune: the note that the first channel has at each picture, and that it is heard.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { assembleV810 } from './asmv810.ts';
import { FONT } from './neo-geo-pocket-rom.ts';
import { drawn, type Scene } from './virtual-boy-picture.ts';

export const VIRTUAL_BOY_FILES = ['v810/v810.ugm', 'virtual-boy/vip.ugm', 'virtual-boy/vsu.ugm', 'virtual-boy/virtual-boy.ugm'].map((f) => `machines/${f}`);
const range = (n: number): number[] => Array.from({ length: n }, (_, k) => k);
const [ORIGIN, SIZE] = [0xffff0000, 0x10000];
const FRAME = 100000; // ticks
const [WIDE, HIGH] = [384, 224];

// ----- what does not move -----

const PALETTES = [0xe4, 0x80, 0xe4, 0x00, 0xe4, 0xe4, 0xe4, 0xe4]; // as they are; dim letters; as they are; black
const BRIGHT = [8, 24, 48]; // BRTA, BRTB, BRTC, in 128ths of the most light: the shades are 8, 24 and 80
const [SOLID, GRID, SMALL, LARGE] = [1, 4, 5, 6]; // characters: 1 to 3 of one shade
const [TURNING, SWINGING] = [0x8000, 0x9000]; // the places of the parameters
const LOGO = { x: 36, y: 84, size: 96 };
const BAND = { x: 64, y: 40, high: 24 };
const BALLS = { x: 272, y: 120 };
// The bit of the pad's data, the bit of the console's `keys`, the name, and its place in cells.
const LAMPS = [
  { bit: 11, key: 0, name: 'UP', x: 6, y: 23 }, { bit: 10, key: 1, name: 'DOWN', x: 5, y: 26 }, { bit: 9, key: 2, name: 'LEFT', x: 2, y: 25 },
  { bit: 8, key: 3, name: 'RIGHT', x: 8, y: 25 }, { bit: 2, key: 4, name: 'A', x: 28, y: 26 }, { bit: 3, key: 5, name: 'B', x: 24, y: 26 },
  { bit: 5, key: 6, name: 'L', x: 16, y: 23 }, { bit: 4, key: 7, name: 'R', x: 28, y: 23 }, { bit: 14, key: 8, name: 'LEFT', x: 34, y: 25 },
  { bit: 6, key: 9, name: 'UP', x: 38, y: 23 }, { bit: 7, key: 10, name: 'RIGHT', x: 40, y: 25 }, { bit: 15, key: 11, name: 'DOWN', x: 37, y: 26 },
  { bit: 12, key: 12, name: 'START', x: 24, y: 25 }, { bit: 13, key: 13, name: 'SELECT', x: 16, y: 25 },
];
const SINES = range(256).map((a) => Math.round(256 * Math.sin((a * Math.PI) / 128)));

const cellOf = (map: number, x: number, y: number): number => 0x10000 + 4096 * map + 64 * y + x;
const STILL = ((): Uint16Array => {
  const m = new Uint16Array(0x20000);
  const character = (n: number, rows: string[]): void => rows.forEach((row, y) => {
    m[0x3000 + 8 * n + y] = [...row].reduce((v, c, x) => v | ('.123'.indexOf(c) << (2 * x)), 0);
  });
  for (const shade of [1, 2, 3]) character(SOLID + shade - 1, range(8).map(() => String(shade).repeat(8)));
  character(GRID, ['11111111', ...range(7).map(() => '1.......')]);
  character(SMALL, ['........', '..222...', '.23332..', '.23332..', '.23222..', '..222...', '........', '........']);
  character(LARGE, ['..3333..', '.333333.', '33113333', '31133333', '33333332', '33333322', '.333322.', '..2222..']);
  for (let c = 33; c < 127; c++) {
    character(c, range(8).map((y) => [...parseInt(FONT.slice(16 * (c - 32) + 2 * y, 16 * (c - 32) + 2 * y + 2), 16).toString(2).padStart(8, '0')].map((b) => (b === '1' ? '3' : '.')).join('')));
  }
  const text = (map: number, x: number, y: number, words: string, palette: number): void => [...words].forEach((c, k) => {
    m[cellOf(map, x + k, y)] = c === ' ' ? 0 : c.charCodeAt(0) | (palette << 14);
  });
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) m[cellOf(0, x, y)] = GRID;
  for (let y = 0; y < 3; y++) for (let x = 0; x < 32; x++) m[cellOf(1, x, y)] = x < 8 ? SOLID | (3 << 14) : SOLID + (x >> 3) - 1;
  text(2, 0, 0, 'UGM', 0);
  text(3, 8, 1, 'UGM TEST CARD FOR THE VIRTUAL BOY', 0);
  for (const l of LAMPS) text(3, l.x, l.y, l.name, 1);
  // The worlds: both eyes; the kind; past the background's edge an empty cell (that of map 3's first place).
  const world = (n: number, kind: number, map: number, rest: number[]): void => { m.set([0xc000 | (kind << 12) | 0x80 | map, ...rest], 0x1ec00 + 16 * n); };
  const past = cellOf(3, 0, 0) & 0xffff;
  world(31, 0, 0, [0, 0, 0, 16, -8, 0, 383, 223, 0, past]);
  world(30, 1, 1, [BAND.x, 3, BAND.y, 0, 0, 0, 255, BAND.high - 1, SWINGING, past]);
  world(29, 2, 2, [LOGO.x, 0, LOGO.y, 0, 0, 0, LOGO.size - 1, LOGO.size - 1, TURNING, past]);
  world(28, 3, 0, []);
  world(27, 0, 3, [0, -2, 0, 0, 0, 0, 383, 223, 0, past]);
  m[0x1ec00 + 16 * 26] = 0x40;
  // The column tables, the same for each eye: each column's time is the same, and one pulse gives its light.
  m.fill(0x00fe, 0x1ee00, 0x1f000);
  return m;
})();

// ----- what moves: the scene of picture t -----

const PULSE = { least: 170, more: 80 };
function sceneAt(t: number, data: number): Scene {
  const memory = STILL.slice();
  const sine = (a: number): number => SINES[a & 255];
  const size = PULSE.least + ((sine(t) * PULSE.more) >> 8);
  const [sn, cs] = [(sine(2 * t) * size) >> 8, (sine(2 * t + 64) * size) >> 8];
  let [x, y] = [12 * 512 - 48 * cs - 48 * sn, 4 * 512 + 48 * sn - 48 * cs];
  for (let j = 0; j < LOGO.size; j++) {
    memory.set([x >> 6, -4, y >> 6, cs, -sn], 0x10000 + TURNING + 8 * j);
    x += sn;
    y += cs;
  }
  for (let j = 0; j < BAND.high; j++) memory.fill(sine(4 * t + 8 * j) >> 5, 0x10000 + SWINGING + 2 * j, 0x10000 + SWINGING + 2 * j + 2);
  for (let k = 0; k < 8; k++) {
    const [s, c] = [sine(t + 32 * k), sine(t + 32 * k + 64)];
    const away = -((s * 6) >> 8);
    memory.set([(BALLS.x + ((c * 72) >> 8)) & 0xffff, 0xc000 | (away & 0x3ff), BALLS.y + ((s * 28) >> 8), s >= 0 ? LARGE : SMALL], 0x1f000 + 4 * k);
  }
  for (const l of LAMPS) if ((data >> l.bit) & 1) for (let k = 0; k < l.name.length; k++) memory[cellOf(3, l.x + k, l.y)] &= 0x3fff;
  return { memory, ends: [0, 0, 1023, 7], palettes: PALETTES, behind: 0, before: 0 };
}

// ----- the program -----

// Frequencies of the first two channels, for a wave of 32 samples; 0 rests.
const NOTE: Record<string, number> = { C3: 130.81, F3: 174.61, G3: 196, A3: 220, C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392, A4: 440, B4: 493.88, C5: 523.25 };
const TUNE = 'C4 E4 G4 C5 G4 E4 F4 A4 C5 A4 G4 B4 D4 G4 E4 C4'.split(' ');
const BASS = 'C3 C3 C3 C3 F3 F3 F3 F3 G3 G3 G3 G3 C3 G3 C3 C3'.split(' ');
const frequency = (note: string): number => 2048 - Math.round(5e6 / 32 / NOTE[note]);
const STEP = 1800; // 100 us each

// The runs of halfwords of `STILL` that are not 0, as (address, place in the ROM, count).
function blocks(): { table: string; data: string } {
  const runs: { at: number; from: number; to: number }[] = [];
  for (let k = 0; k < STILL.length; k++) {
    if (STILL[k] === 0) continue;
    const last = runs.at(-1);
    if (last && k - last.to < 16) last.to = k + 1; else runs.push({ at: k, from: k, to: k + 1 });
  }
  const registers: [number, number[]][] = [
    [0x5f824, [...BRIGHT, 0]], [0x5f82e, [0]], [0x5f848, [0, 0, 1023, 7]], [0x5f860, [...PALETTES, 0]], [0x5f804, [0xffff]], [0x5f802, [0x4000]],
    [0x5f822, [0x0302]], [0x5f842, [0x0002]],
  ];
  const all = [...runs.map((r): [number, number[]] => [2 * r.at, [...STILL.subarray(r.from, r.to)]]), ...registers];
  return {
    table: all.map(([at, v], k) => `.word ${at}, block${k}, ${v.length}`).join('\n'),
    data: all.map(([, v], k) => `block${k}: ${range(Math.ceil(v.length / 64)).map((i) => `.half ${v.slice(64 * i, 64 * i + 64).join(', ')}`).join('\n')}`).join('\n'),
  };
}

// The bytes that the sound chip starts with: the waves, a triangle and a square; levels, envelopes that fall, waves.
const SOUND: [number, number][] = [
  [0x580, 1], ...range(32).map((k): [number, number] => [4 * k, k < 16 ? 4 * k : 4 * (31 - k)]), ...range(32).map((k): [number, number] => [0x80 + 4 * k, k < 16 ? 40 : 0]),
  [0x404, 0xdd], [0x410, 0xf0], [0x414, 1], [0x418, 0], [0x444, 0xaa], [0x450, 0xf1], [0x454, 1], [0x458, 1],
];

const program = (): string => {
  const { table, data } = blocks();
  return `
RAM = $05000000                  ; the number of the next picture; +4 a picture is drawn; +8 the tune's step; +12 the buttons
VIP = $20000
HARD = $02000000

start:  LDSR r0, 5               ; interrupts are let in, once devices ask
        LI 2000, r6
wait:   ADD -1, r6
        BNE wait                 ; the RAM needs 200 us
        LI RAM, r4
        LD.W 0[r4], r6
        LD.W 0[r4], r6
        LD.W 0[r4], r6
        LD.W 0[r4], r6
        LD.W 0[r4], r6
        LD.W 0[r4], r6
        LD.W 0[r4], r6
        LD.W 0[r4], r6
        ST.W r0, 0[r4]
        ST.W r0, 4[r4]
        ST.W r0, 8[r4]
        ST.W r0, 12[r4]
        LI HARD, r5
        MOV 1, r6
        ST.B r6, $24[r5]         ; the ROM is fast
        MOVEA $80, r0, r6
        ST.B r6, $28[r5]
        LI VIP, r6
        LI $8000, r7
clear:  ST.W r0, 0[r6]
        ADD 4, r6
        ADD -1, r7
        BNE clear
        JAL first                ; the first picture
        LI table, r10
copy:   LD.W 0[r10], r6
        CMP 0, r6
        BE copied
        LD.W 4[r10], r7
        LD.W 8[r10], r8
        ADDI 12, r10, r10
half:   LD.H 0[r7], r9
        ST.H r9, 0[r6]
        ADD 2, r7
        ADD 2, r6
        ADD -1, r8
        BNE half
        BR copy
copied: LI sound, r10
        LI $01000000, r6
        MOVEA ${SOUND.length}, r0, r8
tones:  LD.H 0[r10], r7
        ADD r6, r7
        LD.H 2[r10], r9
        ST.B r9, 0[r7]
        ADD 4, r10
        ADD -1, r8
        BNE tones
        MOVEA ${STEP - 1} & 255, r0, r6
        ST.B r6, $18[r5]
        MOVEA ${STEP - 1} >> 8, r0, r6
        ST.B r6, $1C[r5]
        MOVEA 9, r0, r6
        ST.B r6, $20[r5]         ; the timer runs and asks

main:   HALT
        LD.B 4[r4], r6
        CMP 0, r6
        BE main
        ST.B r0, 4[r4]
        IN.B $10[r5], r6         ; the buttons as they were read since the last picture
        IN.B $14[r5], r7
        SHL 8, r7
        OR r6, r7
        ST.H r7, 12[r4]
        MOVEA $84, r0, r6
        ST.B r6, $28[r5]         ; and they are read again
        JAL move
        BR main

first:  MOV r31, r29
        JAL move
        JMP [r29]

; Sets what moves for picture r12, and counts it.
move:   MOV r31, r28
        LD.W 0[r4], r12
        LI sines, r11
        MOV r12, r6
        JAL sine
        MOVEA ${PULSE.more}, r0, r7
        MUL r7, r6
        SAR 8, r6
        ADDI ${PULSE.least}, r6, r10
        MOV r12, r6
        SHL 1, r6
        JAL sine
        MUL r10, r6
        SAR 8, r6
        MOV r6, r8               ; sn
        MOV r12, r6
        SHL 1, r6
        ADDI 64, r6, r6
        JAL sine
        MUL r10, r6
        SAR 8, r6
        MOV r6, r9               ; cs
        MOVEA -48, r0, r7
        MOV r8, r6
        MUL r7, r6
        MOV r9, r7
        MOVEA -48, r0, r13
        MUL r13, r7
        MOV r6, r13
        ADD r7, r13
        ADDI ${12 * 512}, r13, r13
        MOV r7, r14
        SUB r6, r14
        ADDI ${4 * 512}, r14, r14
        MOV r0, r18
        SUB r8, r18
        MOV -4, r17
        LI VIP + ${2 * TURNING}, r15
        MOVEA ${LOGO.size}, r0, r16
turn:   MOV r13, r6
        SAR 6, r6
        ST.H r6, 0[r15]
        ST.H r17, 2[r15]
        MOV r14, r6
        SAR 6, r6
        ST.H r6, 4[r15]
        ST.H r9, 6[r15]
        ST.H r18, 8[r15]
        ADD r8, r13
        ADD r9, r14
        ADDI 16, r15, r15
        ADD -1, r16
        BNE turn

        LI VIP + ${2 * SWINGING}, r15
        MOVEA ${BAND.high}, r0, r16
        MOV r12, r13
        SHL 2, r13
swing:  MOV r13, r6
        JAL sine
        SAR 5, r6
        ST.H r6, 0[r15]
        ST.H r6, 2[r15]
        ADDI 8, r13, r13
        ADD 4, r15
        ADD -1, r16
        BNE swing

        LI $3E000, r15
        MOV 8, r16
        MOV r12, r13
ball:   ADDI 64, r13, r6
        JAL sine
        MOVEA 72, r0, r7
        MUL r7, r6
        SAR 8, r6
        ADDI ${BALLS.x}, r6, r6
        ST.H r6, 0[r15]
        MOV r13, r6
        JAL sine
        MOV r6, r8
        MOV 6, r7
        MUL r7, r6
        SAR 8, r6
        MOV r0, r7
        SUB r6, r7
        ANDI $3FF, r7, r7
        ORI $C000, r7, r7
        ST.H r7, 2[r15]
        MOV r8, r6
        MOVEA 28, r0, r7
        MUL r7, r6
        SAR 8, r6
        ADDI ${BALLS.y}, r6, r6
        ST.H r6, 4[r15]
        MOV ${LARGE}, r7
        CMP 0, r8
        BGE near
        MOV ${SMALL}, r7
near:   ST.H r7, 6[r15]
        ADDI 32, r13, r13
        ADDI 8, r15, r15
        ADD -1, r16
        BNE ball

        LD.H 12[r4], r13
        LI lamps, r15
        MOVEA ${LAMPS.length}, r0, r16
lamp:   LD.H 0[r15], r6
        AND r13, r6
        SETF 2, r8               ; 1: not held, the dim palette
        SHL 14, r8
        LD.H 2[r15], r7
        LD.W 4[r15], r9
cells:  LD.H 0[r9], r6
        ANDI $3FFF, r6, r6
        OR r8, r6
        ST.H r6, 0[r9]
        ADD 2, r9
        ADD -1, r7
        BNE cells
        ADDI 8, r15, r15
        ADD -1, r16
        BNE lamp

        ADD 1, r12
        ST.W r12, 0[r4]
        JMP [r28]

; r6: the sine of its low 8 bits.
sine:   ANDI 255, r6, r6
        SHL 1, r6
        ADD r11, r6
        LD.H 0[r6], r6
        JMP [r31]

; A picture is drawn. The interrupts' own registers are r20 to r24.
drew:   LI $5F800, r20
        LD.H 0[r20], r21
        ST.H r21, 4[r20]
        MOV 1, r21
        ST.B r21, 4[r4]
        RETI

; The next step of the tune.
beat:   MOV 1, r20               ; while the counter is 0, only not asking takes the request back
        ST.B r20, $20[r5]
        MOV 9, r20
        ST.B r20, $20[r5]
        LD.W 8[r4], r21
        ANDI 15, r21, r22
        ADD 1, r21
        ST.W r21, 8[r4]
        SHL 2, r22
        LI tune, r20
        ADD r20, r22
        LI $01000400, r20
        LD.H 0[r22], r21
        ST.B r21, 8[r20]
        SHR 8, r21
        ST.B r21, 12[r20]
        LD.H 2[r22], r21
        ST.B r21, $48[r20]
        SHR 8, r21
        ST.B r21, $4C[r20]
        MOVEA $F0, r0, r21
        ST.B r21, $10[r20]
        MOVEA $F1, r0, r21
        ST.B r21, $50[r20]
        MOVEA $80, r0, r21
        ST.B r21, 0[r20]
        ST.B r21, $40[r20]
        RETI
stop:   BR stop

        .org (ORIGIN + $1000)
sines:  .half ${SINES.join(', ')}
tune:   .half ${TUNE.map((n, k) => `${frequency(n)}, ${frequency(BASS[k])}`).join(', ')}
sound:  .half ${SOUND.flat().join(', ')}
lamps:
${LAMPS.map((l) => `.half ${1 << l.bit}, ${l.name.length}\n .word ${2 * cellOf(3, l.x, l.y)}`).join('\n')}
table:
${table}
        .word 0
${data}

        .org $FFFFFDE0           ; the cartridge's name, no maker, a code and the version
        .byte ${[...'UGM TEST CARD       '].map((c) => c.charCodeAt(0)).join(', ')}, 0, 0, 0, 0, 0, 48, 48, 86, 85, 71, 77, 0
        .org $FFFFFE00
        JR stop
        .org $FFFFFE10
        JR beat
        .org $FFFFFE40
        JR drew
        .org $FFFFFFF0
        JR start
`.replace('(ORIGIN + $1000)', `$${(ORIGIN + 0x1000).toString(16)}`);
};
export const virtualBoyCard = (): Uint8Array => assembleV810(program(), ORIGIN, SIZE);

// ----- the check -----

const srgb = (x: number): number => Math.round(255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055));
const SHADES = [0, BRIGHT[0], BRIGHT[1], BRIGHT[0] + BRIGHT[1] + BRIGHT[2]].map((v) => srgb(v / 128));

export const virtualBoyTestCard: Check = {
  id: 'virtual-boy-test-card',
  machine: 'virtual-boy',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = await Promise.all(VIRTUAL_BOY_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const items: ItemResult[] = [];
    const judge = (id: string, failures: string[]): void => { items.push({ id, passed: failures.length === 0 ? 1 : 0, total: 1, failures: failures.slice(0, 3) }); };
    const card = virtualBoyCard();
    for (const view of [0, 1, 2]) {
      const s = new Session(elaborate(files, `virtual_boy(VIEW = ${view})`), wasm);
      s.load('cartridge', card);
      const ram = s.machine.memSlot('board.cpu.ram');
      // The picture shown, and what is wrong with it; `data`: what the program reads from the pad.
      const look = (id: string, data: number, ticks: number): void => {
        const { rgba } = s.run(ticks).frames.at(-1)!;
        const t = Number(s.machine.memValue(ram, 0)) - 3; // the program has set the next picture, and the chip has drawn the one after this
        const scene = sceneAt(t, data);
        const [left, right] = [drawn(scene, 0), drawn(scene, 1)];
        const wide = view === 1 ? 2 * WIDE : WIDE;
        const failures: string[] = [];
        for (let y = 0; y < HIGH; y++) for (let x = 0; x < wide; x++) {
          const l = SHADES[(view === 1 && x >= WIDE ? right : left)[y * WIDE + (x % WIDE)]];
          const r = view === 2 ? SHADES[right[y * WIDE + x]] : 0;
          const at = 4 * (y * wide + x);
          if (rgba[at] !== l || rgba[at + 1] !== r || rgba[at + 2] !== r) failures.push(`picture ${t}, (${x}, ${y}): ${[...rgba.subarray(at, at + 3)].join()}, not ${[l, r, r].join()}`);
        }
        judge(`${['the left eye', 'both eyes', 'red-cyan glasses'][view]}: ${id}`, failures);
      };
      look('no button', 2, 20 * FRAME);
      look('no button, later', 2, 57 * FRAME);
      look('no button, once more', 2, 101 * FRAME);
      if (view !== 0) continue;
      for (const l of LAMPS) {
        s.setInput('keys', 1n << BigInt(l.key));
        look(`${l.name}, bit ${l.bit}`, 2 | (1 << l.bit), 6 * FRAME);
      }
      s.setInput('keys', 0n);
      for (const [stick, bits] of [['left_x', [9, 8]], ['left_y', [11, 10]], ['right_x', [14, 7]], ['right_y', [6, 15]]] as const) {
        for (const end of [0, 1]) {
          s.setInput(stick, end ? 127n : 129n);
          look(`${stick} at its ${end ? 'highest' : 'lowest'}`, 2 | (1 << bits[end]), 6 * FRAME);
        }
        s.setInput(stick, 0n);
      }
      // The tune: the interrupts are 1,800 * 100 us apart, 9 pictures.
      const written = s.machine.memSlot('board.sound.written');
      const notes: number[] = [];
      let [low, high] = [0, 0];
      for (let k = 0; k < 9 * 34; k++) {
        const out = s.run(FRAME).audio[0].channels[0];
        for (const v of out) { low = Math.min(low, v); high = Math.max(high, v); }
        notes.push(Number(s.machine.memValue(written, 0)));
      }
      const wanted = TUNE.map(frequency);
      const turn = notes.findIndex((v, k) => k > 0 && v !== notes[k - 1]);
      const start = wanted.findIndex((v, k) => v === notes[turn] && wanted[(k + 1) & 15] === notes[turn + 9] && wanted[(k + 2) & 15] === notes[turn + 18]);
      const wrong = notes.slice(turn).flatMap((v, k) => (v === wanted[(start + Math.floor(k / 9)) & 15] ? [] : [`picture ${k}: ${v}`]));
      judge('the tune\'s notes', turn < 0 || start < 0 ? ['the tune is not found'] : wrong);
      judge('the tune is heard', high - low > 0.1 ? [] : [`from ${low} to ${high}`]);
    }
    return { check: 'virtual-boy-test-card', unit: 'part of the test card', items };
  },
};
