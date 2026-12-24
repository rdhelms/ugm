// UGM's own characters for the Epoch Super Cassette Vision (machines/super-cassette-vision), and its own program and
// cartridge, with the check that the console shows what they mean and sounds as they mean.
//
// The program in the place of the ROM only starts the cartridge. The cartridge fills the picture chip's memories, reads
// the cells again, and tries the cartridge's banks and memory; then, in every picture, it lights the lamps of what is held
// and sounds a tone for it, for Pause pulses, for Enter samples.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { drawn, type Memory } from './epoch-tv1.ts';
import { FONT } from './neo-geo-pocket-rom.ts';
import { assembleUCOM87 } from './ucom87-asm.ts';

export const SCV_FILES = ['machines/super-cassette-vision/super_cassette_vision.ugm', 'machines/ucom87/ucom87.ugm', 'machines/epoch-tv1/epoch_tv1.ugm', 'machines/upd1771/upd1771.ugm'];
const PICTURE = 260 * 263;
const [WIDTH, HEIGHT] = [208, 232];
const range = (n: number): number[] => Array.from({ length: n }, (_, k) => k);

// The signs before the space and in the place of the backslash, 5 dots by 7: alpha, beta, gamma, pi, Sigma, Omega, spade;
// heart, diamond, club, copyright, two arrows, division, backslash; circles, squares, corners, a cross, notes, arrows; yen.
const SIGNS: [number, string][] = [
  [0x01, '..... ..... .##.# #..#. #..#. .##.# .....'], [0x02, '.##.. #..#. ###.. #..#. #..#. ###.. #....'], [0x03, '..... #...# .#.#. ..#.. .#.#. .#.#. ..#..'],
  [0x04, '..... ##### .#.#. .#.#. .#.#. .#.#. .....'], [0x05, '##### .#... ..#.. ...#. ..#.. .#... #####'], [0x06, '.###. #...# #...# #...# .#.#. .#.#. ##.##'],
  [0x07, '..#.. .###. ##### ##### ..#.. .###. .....'], [0x08, '.#.#. ##### ##### ##### .###. ..#.. .....'], [0x09, '..#.. .###. ##### ##### .###. ..#.. .....'],
  [0x0a, '.###. .###. ##### ##### ..#.. .###. .....'], [0x0b, '.###. #...# #.### #.#.. #.### #...# .###.'], [0x0c, '#.... #.... #..#. ##### ...#. ..... .....'],
  [0x0d, '....# ....# .#..# ##### .#... ..... .....'], [0x0e, '..... ..#.. ..... ##### ..... ..#.. .....'], [0x0f, '..... #.... .#... ..#.. ...#. ....# .....'],
  [0x10, '..... .###. #...# #...# #...# .###. .....'], [0x11, '..... .###. ##### ##### ##### .###. .....'], [0x12, '.###. #...# #.#.# #.#.# #.#.# #...# .###.'],
  [0x13, '##### #...# #...# #...# #...# #...# #####'], [0x14, '##### #.#.# ##### #.#.# ##### #.#.# #####'], [0x15, '##### #.... #.... #.... #.... #.... #....'],
  [0x16, '##### ....# ....# ....# ....# ....# ....#'], [0x17, '#.... #.... #.... #.... #.... #.... #####'], [0x18, '....# ....# ....# ....# ....# ....# #####'],
  [0x19, '.#.#. .#.#. ##### .#.#. ##### .#.#. .#.#.'], [0x1a, '..#.. ..##. ..#.# ..#.. .##.. ###.. .#...'], [0x1b, '.#### .#..# .#..# .#..# ##.## ##.## .....'],
  [0x1c, '..... ..#.. ...#. ##### ...#. ..#.. .....'], [0x1d, '..... ..#.. .#... ##### .#... ..#.. .....'], [0x1e, '..#.. .###. #.#.# ..#.. ..#.. ..#.. .....'],
  [0x1f, '..... ..#.. ..#.. ..#.. #.#.# .###. ..#..'], [0x5c, '#...# .#.#. ##### ..#.. ##### ..#.. ..#..'], [0x60, ''], [0x7f, '##### ##### ##### ##### ##### ##### #####'],
];
// The picture chip's ROM has 128 characters of 8 bytes, whose dots are in bits 5 to 0.
export function scvCharacters(): Uint8Array {
  const rom = new Uint8Array(1024);
  for (let k = 0; k < FONT.length / 2; k++) rom[256 + k] = parseInt(FONT.slice(2 * k, 2 * k + 2), 16) >> 1;
  for (const [c, rows] of SIGNS) {
    rom.fill(0, 8 * c, 8 * c + 8);
    rows.split(' ').filter(Boolean).forEach((row, y) => { rom[8 * c + y] = parseInt(row.replace(/./g, (v) => (v === '#' ? '1' : '0')), 2) << 1; });
  }
  return rom;
}

// The patterns 0 to 15; 64 to 79 are the same.
const inDisc = (x: number, y: number, from: number, to: number): boolean => { const d = Math.hypot(x, y); return d >= from && d < to; };
const dotOf: Record<number, (x: number, y: number) => boolean> = {
  0: (x, y) => Math.abs(x - 7.5) + Math.abs(y - 7.5) < 8,
  4: (x, y) => (x < 8 ? x >= Math.abs(y - 7.5) : x === 11 || x === 12 || y === 7 || y === 8),
  5: (x, y) => y % 4 < 2 && x <= y,
  6: (x, y) => x === 0 || y === 0 || x === 15 || y === 15, 7: (x, y) => inDisc(x - 7.5, y - 7.5, 0, 5),
  14: (x, y) => x > 2 && x < 13 && y > 2 && y < 13 && (x + y) % 2 === 0, 15: (x, y) => x > 1 && y > 1 && x < 14 && y < 14 && (x === y || x + y === 15),
};
for (const [k, dx, dy] of [[2, 0, 0], [10, 16, 0], [3, 0, 16], [11, 16, 16]]) dotOf[k] = (x, y) => inDisc(x + dx - 15.5, y + dy - 15.5, 7, 16);
const PATTERNS = range(512).map((at) => {
  const [pattern, y, x] = [at >> 5, 2 * ((at >> 2) & 7), 4 * (at & 3)];
  return range(8).reduce((v, bit) => v + (dotOf[pattern]?.(x + (bit & 3), y + (bit >> 2)) ? 128 >> bit : 0), 0);
});

// Sprites by their numbers: x, y, colour, pattern and what byte 3's bit 7 is; the links; the first line. Those from 32 on
// have two colours.
const sprite = (x: number, y: number, color: number, pattern: number, right = 0, below = 0, line = 0): number[] => [y | below, line << 4 | color, x | right, pattern];
const SPRITES: Record<number, number[]> = {
  0: sprite(30, 180, 4, 0), 1: sprite(54, 180, 9, 2, 1), 2: sprite(94, 180, 12, 2, 0, 1), 3: sprite(118, 180, 6, 2, 1, 1),
  4: sprite(158, 180, 8, 0x84), 5: sprite(172, 180, 10, 0x84, 1), 6: sprite(188, 180, 15, 0xc4), 7: sprite(200, 180, 15, 0xc4, 1), 8: sprite(188, 192, 15, 0xc4, 0, 1), 9: sprite(200, 192, 15, 0xc4, 1, 1),
  10: sprite(214, 180, 5, 5, 0, 0, 3), 32: sprite(30, 216, 4, 6, 1), 33: sprite(54, 216, 9, 6, 0, 1), 96: sprite(78, 216, 8, 6, 1, 1), 97: sprite(102, 216, 3, 6),
};
const REGISTERS = [0x33, 0xf1, 0x9f, 0xf2];
const [BANKS, LAMPS] = [32 * 7 + 15, 32 * 8 + 3];
const CELLS = ((): number[] => {
  const cells = Array<number>(512).fill(0x20);
  const write = (text: string, x: number, y: number): void => [...text].forEach((c, k) => { cells[32 * y + x + k] = c.charCodeAt(0); });
  write('UGM TEST CARD', 9, 1);
  for (const c of range(128)) cells[32 * (2 + Math.floor(c / 25)) + 3 + (c % 25)] = c;
  write('Banks', 9, 7);
  for (let k = 32 * 9; k < 512; k++) cells[k] = 0x11;
  for (const c of range(16)) { cells[32 * 9 + 8 + c] = 17 * c; cells[32 * 10 + 8 + c] = 16 * c + 15 - c; }
  return cells;
})();

// What is held: the pad, its bit, and where port A and port B have it.
const HELD: { name: string; pad: string; bit: number; port: [number, number] }[] = [
  ...[['left', 2, 0, 0], ['up', 0, 0, 1], ['button 1', 4, 0, 2], ['down', 1, 1, 0], ['right', 3, 1, 1], ['button 2', 5, 1, 2]].flatMap(([name, bit, line, at]) =>
    ['left', 'right'].map((pad, k) => ({ name: `the ${pad} pad's ${name}`, pad: `${pad}_pad`, bit: bit as number, port: [line, (at as number) + 3 * k] as [number, number] }))),
  ...range(12).map((k) => ({ name: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'Clear', 'Enter'][k], pad: 'number_keys', bit: k, port: [2 + (k >> 1), 6 + (k & 1)] as [number, number] })),
  { name: 'Pause', pad: 'pause', bit: 0, port: [0, 0] },
];
// The tone of each but the last two: its wave, the wave's first step, and its period.
const toneOf = (k: number): [number, number, number] => [k % 8, k % 8 === 5 && k > 8 ? 8 : 0, 44 + 8 * k];
const hertzOf = (k: number): number => {
  const [, first, period] = toneOf(k);
  return k === 24 ? 1.5e6 / (256 * 13) : k === 23 ? 750 : 1.5e6 / (period * (32 - first));
};

const PROGRAM = `
start:  MVI V,$FF
        LXI SP,$FFF0
        MVI A,$3F
        MOV MK,A
        MVI A,$FF
        MOV MB,A
        MOV MC,A
        MVI A,0
        MOV PC,A
; The sprites are not copied while they are written.
        MVI A,8
        MOV $3400,A
        CALL blank
        CALL blank
        LXI H,patterns
        LXI D,$2000
        LXI B,512
        CALL copy
        LXI H,patterns
        LXI D,$2800
        LXI B,512
        CALL copy
        LXI H,cells
        LXI D,$3000
        LXI B,512
        CALL copy
        LXI H,sprites
        LXI D,$3200
        LXI B,512
        CALL copy
        LXI H,registers
        LXI D,$3400
        LXI B,4
        CALL copy
; Are the cells what was written, and the registers FF?
        LXI H,cells
        LXI D,$3000
        LXI B,512
same:   LDAX H+
        STAW $80
        LDAX D+
        EQAW $80
bad:    JR bad
        DCX B
        MOV A,B
        ORA A,C
        EQI A,0
        JR same
        MOV A,$3402
        EQI A,$FF
        JR bad
; For each value of the banks' two bits: the bank's number, and what F000 holds after a write.
        MVI C,0
        LXI D,$3000+${BANKS}
bank:   MOV A,C
        SHAL
        SHAL
        SHAL
        SHAL
        SHAL
        MOV PC,A
        MOV A,$BFFF
        STAX D+
        MOV A,C
        ADI A,$41
        MOV $F000,A
        MOV A,$F000
        STAX D+
        INR C
        MOV A,C
        EQI A,4
        JRE bank
        MVI A,0
        MOV PC,A
        MVI A,$FF
        STAW $82
; Once a picture: the lamps, with the number of the last that is lit in C.
main:   CALL blank
        LXI H,ports
        LXI D,$3000+${LAMPS}
        MVI B,0
        MVI C,$FF
lamp:   LDAX H+
        MOV PA,A
        LDAX H+
        STAW $81
        MOV A,B
        EQI A,24
        JR port
        MOV A,PC
        JR test
port:   MOV A,PB
test:   ANAW $81
        EQI A,0
        JR open
        MOV A,B
        MOV C,A
        MVI A,$11
        JR light
open:   MVI A,$10
light:  STAX D+
        INR B
        MOV A,B
        EQI A,25
        JRE lamp
        LDAW $82
        EQA A,C
        JR change
        JMP main
; The sound: the bytes of a packet, each after the chip's answer to the one before.
change: MOV A,C
        STAW $82
        SKIT F1
        NOP
        EQI A,$FF
        JR loud
        MVI A,0
        MOV $3600,A
        JMP main
loud:   NEI A,23
        JMP pieces
        EQI A,24
        JR tone
        LXI H,pulses
        MVI B,9
        JR send
tone:   SHAL
        SHAL
        ADI A,<tones
        MOV L,A
        MVI A,>tones
        ACI A,0
        MOV H,A
        MVI B,3
send:   LDAX H+
        MOV $3600,A
        DCR B
        JR more
        JMP main
more:   SKIT F1
        JR more
        JR send
pieces: LXI H,head
        MVI B,4
piece:  LDAX H+
        CALL give
        DCR B
        JR piece
        MVI B,63
wave:   MVI A,$F0
        CALL give
        DCR B
        JR wave
        MVI A,$FE
        CALL give
        MVI A,0
        MOV $3600,A
        JMP main
give:   MOV $3600,A
taken:  SKIT F1
        JR taken
        RET
blank:  SKIT F2
        JR blank
        RET
copy:   LDAX H+
        STAX D+
        DCX B
        MOV A,B
        ORA A,C
        EQI A,0
        JR copy
        RET
head:   .byte $1F,4,$64,1,0
pulses: .byte 1,0,0,0,12,0,0,31,0,0
tones:  .byte ${range(23).map(toneOf).flatMap(([wave, first, period]) => [2, wave << 5 | first, period, 31]).join(',')}
ports:  .byte ${HELD.flatMap(({ port: [line, bit] }) => [255 ^ (1 << line), 1 << bit]).join(',')}
registers: .byte ${REGISTERS.join(',')}
patterns: .byte ${PATTERNS.join(',')}
cells:  .byte ${CELLS.join(',')}
sprites: .byte ${range(128).flatMap((n) => SPRITES[n] ?? [0, 0, 0, 0]).join(',')}
`;
export const scvFirmware = (): Uint8Array => assembleUCOM87('        JMP $8000', 4096, 0);
// Every bank has the program, its own number at BFFF, and a hyphen at F000.
export function scvCartridge(size = 8192): Uint8Array {
  const program = assembleUCOM87(PROGRAM, 4096, 0, 0x8000);
  const rom = new Uint8Array(size);
  for (let bank = 0; bank < size; bank += 32768) {
    const length = Math.min(size, 32768);
    rom.set(program, bank);
    rom[bank + (0x3fff & (length - 1))] = 0x30 + bank / 32768;
    rom[bank + (0x7000 & (length - 1))] = 0x2d;
  }
  return rom;
}
const banksOf = (size: number, memory: number): number[] => range(4).flatMap((bits) => {
  const bank = size > 65536 ? bits : size > 32768 ? bits & 1 : 0;
  return [0x30 + bank, memory && bits & (size > 32768 ? 2 : 1) ? 0x41 + bits : 0x2d];
});

export const scvTestCard: Check = {
  id: 'super-cassette-vision-test-card',
  machine: 'super-cassette-vision',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = await Promise.all(SCV_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const items: ItemResult[] = [];
    const judge = (id: string, failures: string[]): void => { items.push({ id, passed: failures.length === 0 ? 1 : 0, total: 1, failures: failures.slice(0, 3) }); };
    const start = (size: number, memory: number): Session => {
      const s = new Session(elaborate(files, `super_cassette_vision(MEMORY = ${memory})`), wasm);
      s.load('firmware', scvFirmware());
      s.load('characters', scvCharacters());
      s.load('cartridge', scvCartridge(size));
      s.run(10 * PICTURE);
      return s;
    };
    const LEVELS = ['0001010022222112', '0000222101012112', '1022012000210012'].map((v) => [...v].map((x) => [0, 161, 255][Number(x)]));
    const differ = (s: Session, held: number, banks: number[]): string[] => {
      const cells = [...CELLS];
      banks.forEach((v, k) => { cells[BANKS + k] = v; });
      HELD.forEach((_, k) => { cells[LAMPS + k] = k === held ? 0x11 : 0x10; });
      const sprites = range(128).flatMap((n) => SPRITES[n] ?? [0, 0, 0, 0]);
      const patterns = Array<number>(4096).fill(0);
      PATTERNS.forEach((v, k) => { patterns[k] = v; patterns[2048 + k] = v; });
      const memory: Memory = { patterns, cells, sprites, characters: [...scvCharacters()], registers: REGISTERS };
      const should = drawn(memory, range(128).map((n) => sprites[4 * n + 1] >> 4));
      const { frames } = s.run(PICTURE);
      if (frames.length !== 1) return [`${frames.length} pictures in the time of one`];
      const { rgba } = frames[0];
      return should.flatMap((c, k) => {
        const [is, meant] = [[...rgba.slice(4 * k, 4 * k + 3)], LEVELS.map((v) => v[c])];
        return is.join() === meant.join() ? [] : [`dot ${k % WIDTH} of line ${Math.floor(k / WIDTH)} is ${is.join()}, not ${meant.join()}`];
      }).slice(0, WIDTH * HEIGHT);
    };
    // The pitch and the peak of 80 ms.
    const heard = (s: Session): { hertz: number; peak: number } => {
      const samples = Array.from(s.run(Math.round((0.08 * 45e6) / 11)).audio[0].channels[0], Number);
      const peak = Math.max(...samples);
      const rises = samples.flatMap((v, k) => (k > 0 && samples[k - 1] < peak / 2 && v >= peak / 2 ? [k] : []));
      return { hertz: peak > 0 && rises.length > 1 ? (46875 * (rises.length - 1)) / (rises[rises.length - 1] - rises[0]) : 0, peak };
    };

    const s = start(8192, 0);
    const plain = banksOf(8192, 0);
    judge('the picture', differ(s, -1, plain));
    judge('silence', heard(s).peak === 0 ? [] : ['it sounds']);
    HELD.forEach(({ name, pad, bit }, k) => {
      s.setInput(pad, 1n << BigInt(bit));
      s.run(PICTURE);
      const { hertz, peak } = heard(s);
      const [should, loud] = [hertzOf(k), k === 24 ? 2 * 127 * 31 : k === 23 ? 8000 : 4 * 31 * (toneOf(k)[1] ? 60 : [127, 127, 127, 127, 111, 124, 127, 120][k % 8])];
      const wrong = Math.abs(hertz - should) > should / 100 ? [`${hertz.toFixed(1)} Hz, not ${should.toFixed(1)}`] : [];
      if (Math.abs(peak - loud) > loud / 10) wrong.push(`as loud as ${peak}, not ${loud}`);
      s.run(2 * PICTURE);
      judge(`${name}: its lamp and its sound`, [...differ(s, k, plain), ...wrong]);
      s.setInput(pad, 0n);
      s.run(2 * PICTURE);
    });
    judge('all let go: the picture and silence again', [...differ(s, -1, plain), ...(heard(s).peak === 0 ? [] : ['it sounds'])]);
    for (const [size, memory] of [[16384, 0], [32768, 0], [65536, 0], [131072, 0], [32768, 1], [131072, 1]]) {
      judge(`a cartridge of ${size / 1024} KiB${memory ? ' with memory' : ''}`, differ(start(size, memory), -1, banksOf(size, memory)));
    }
    return { check: this.id, unit: 'part', items };
  },
};
