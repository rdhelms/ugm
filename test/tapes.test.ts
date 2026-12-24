// The computers' cassette inputs, with machines/tape-deck: the ZX Spectrums' own ROMs, which UGM serves, load a BASIC program
// from a tape's image, and a program on the Amstrad CPC runs the cassette's motor and times the tape's pulses. Which pulses an image
// gives is judged by checks/tape-deck-pulses.ts.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { Session } from '../src/index.ts';
import { wasm } from '../src/wasm.ts';
import { assembleZ80 } from '../checks/z80asm.ts';
import { servedBytes, setupsOf } from '../web/build.ts';
import { machineDesign, root as repo } from './load.ts';

const word = (n: number): number[] => [n & 0xff, n >> 8];
const TZX = [...new TextEncoder().encode('ZXTape!'), 0x1a, 1, 20];

// A BASIC program of one line, 10 REM and 300 bytes that are no numbers and no end of line; and the two blocks of its tape: the header
// (a program, its name, its length, no line to start at) and the program, each between its kind and the check of all its bytes.
const REM = Array.from({ length: 300 }, (_, k) => 0x20 + ((k * 7) % 90));
const PROGRAM = [0, 10, ...word(REM.length + 2), 0xea, ...REM, 13];
const block = (kind: number, bytes: number[]): number[] => [kind, ...bytes, bytes.reduce((a, b) => a ^ b, kind)];
const BLOCKS = [block(0, [0, ...new TextEncoder().encode('UGM       '), ...word(PROGRAM.length), ...word(0x8000), ...word(PROGRAM.length)]), block(255, PROGRAM)];
const tap = Uint8Array.from(BLOCKS.flatMap((b) => [...word(b.length), ...b]));
// The second block a fifth faster, which the ROMs can still read.
const PULSES = [2168, 667, 735, 712, 1425, 3223];
const tzx = Uint8Array.from([...TZX, 0x30, 3, 85, 71, 77, 0x10, ...word(500), ...word(BLOCKS[0].length), ...BLOCKS[0], 0x11, ...PULSES.flatMap(word), 8, ...word(100), ...word(BLOCKS[1].length), 0, ...BLOCKS[1]]);

const [ENTER, J, SIGNS, P] = [30, 33, 36, 25]; // places in KEYMAP
for (const [root, dir, rom, image, second] of [
  ['zx48', 'zx48', 'rom_of_48k', tap, 3500000], ['zx48', 'zx48', 'rom_of_48k', tzx, 3500000],
  ['zx128', 'zx128', 'rom_of_128', tzx, 3546900], ['zx128(PLUS2A = 1)', 'zx128', 'rom_of_plus2a', tzx, 3546900],
] as const) {
  test(`${root}: its own ROM loads a program from a ${image === tap ? 'TAP' : 'TZX'} image`, async () => {
    const setups = setupsOf(join(repo, 'machines', dir))!;
    const s = new Session(machineDesign(root, dir), wasm);
    s.load('firmware', (await servedBytes(setups)).get(setups.served[rom].file.sha256)!);
    s.load('cassette', image);
    const press = (...keys: number[]): void => {
      s.setInput('keys', keys.reduce((n, k) => n | (1n << BigInt(k)), 0n));
      s.run(second / 10);
      s.setInput('keys', 0n);
      s.run(second / 10);
    };
    s.run(3 * second);
    if (dir === 'zx48') for (const keys of [[J], [SIGNS, P], [SIGNS, P]]) press(...keys); // LOAD ""
    press(ENTER); // or the menu's first line, which loads a tape
    s.run(second / 2);
    s.setInput('play', 1n);
    s.run(11 * second);
    const memory = s.machine.memSlot(dir === 'zx48' ? 'vram' : 'board.ram');
    const at = (a: number): number => Number(s.machine.memValue(memory, a - 0x4000 + (dir === 'zx48' ? 0 : 5 * 16384)));
    const program = at(0x5c53) + 256 * at(0x5c54); // PROG
    assert.deepEqual(Array.from({ length: PROGRAM.length }, (_, k) => at(program + k)), PROGRAM);
  });
}

test('the CPC runs the cassette\'s motor, and reads its signal in bit 7 of port B', () => {
  // Counts turns of 30 T-states (the gate array makes each instruction's a multiple of 4) while the level stays as it is.
  const program = `
        org 0
        di
        ld bc, 0xf782
        out (c), c              ; port A and C out, B in
        ld hl, 0x8000
        ld b, 0xf6
        ld c, 0
        out (c), c
        ld de, 0x100
still   dec de
        ld a, d
        or e
        jr nz, still
        ld bc, 0xf610           ; the motor
        out (c), c
        ld b, 0xf5
        ld e, 0
next    ld d, 0
wait    inc d
        in a, (c)
        xor e
        jp p, wait
        ld (hl), d
        inc l
        ld a, e
        xor 0x80
        ld e, a
        ld a, l
        cp 32
        jr nz, next
        ld bc, 0xf600
        out (c), c
        halt
`;
  const times = Array.from({ length: 40 }, (_, k) => 1000 + 100 * ((k * 7) % 11));
  const s = new Session(machineDesign('amstrad_cpc', 'amstrad-cpc'), wasm);
  const firmware = new Uint8Array(32768);
  firmware.set(assembleZ80(new Map([['p.asm', program]]), 'p.asm').memory.subarray(0, 0x4000));
  s.load('firmware', firmware);
  s.load('cassette', Uint8Array.from([...TZX, 0x13, times.length, ...times.flatMap(word)]));
  s.run(200000);
  const ram = s.machine.memSlot('ram');
  const counts = Array.from({ length: 32 }, (_, k) => Number(s.machine.memValue(ram, 0x8000 + k)));
  // The first is cut short by the program's own start; then the counts stand to each other as the times do.
  const turn = times.slice(1, 32).reduce((a, b) => a + b, 0) / counts.slice(1).reduce((a, b) => a + b, 0);
  assert.ok(turn > 20 && turn < 40, `a turn of ${turn} T-states`);
  counts.slice(1).forEach((c, k) => assert.ok(Math.abs(c * turn - times[k + 1]) <= 1.5 * turn, `pulse ${k + 1}: ${c} turns for ${times[k + 1]}`));
  // The motor stands still again, and the tape with it.
  const at = s.machine.reg('tape.timer');
  s.run(100000);
  assert.equal(s.machine.reg('tape.timer'), at);
});
