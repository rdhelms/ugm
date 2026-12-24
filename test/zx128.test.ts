// Checks of what machines/zx128 does and fusetest (checks/zx48-fusetest.ts) does not judge: which memory each paging port
// shows on the 128 and on the +2A, the second displayed bank, and the sound generator's pitch.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { Session } from '../src/index.ts';
import { wasm } from '../src/wasm.ts';
import { assembleZ80 } from '../checks/z80asm.ts';
import { machineDesign } from './load.ts';

const FRAME = 70908;

// A machine whose ROMs each hold `program`, with the ROM's number at 0x3FFF.
function started(root: string, program: string): Session {
  const s = new Session(machineDesign(root, 'zx128'), wasm);
  const one = assembleZ80(new Map([['p.asm', program]]), 'p.asm').memory.slice(0, 0x4000);
  const rom = new Uint8Array(0x10000);
  for (let n = 0; n < 4; n++) {
    rom.set(one, n * 0x4000);
    rom[n * 0x4000 + 0x3fff] = 0x80 + n;
  }
  s.load('firmware', rom);
  return s;
}
const ram = (s: Session): Uint32Array => {
  const slot = s.machine.memSlot('board.ram');
  const out = new Uint32Array(s.design.mems[slot].size);
  s.machine.copyMemory(slot, out);
  return out;
};

// Marks each bank n with n at its first byte, through 0xC000; then for each pair of values for 0x7FFD and 0x1FFD copies
// the byte at the end of the page at 0 (a ROM's number) or, where `first`, each page's first byte, to bank 2 from 0x8100.
const paging = (pairs: [number, number][]): string => `
        org 0
        di
        ld sp, 0x8100
        ld bc, 0x7ffd
        ld e, 7
mark    out (c), e
        ld a, e
        ld (0xc000), a
        dec e
        jp p, mark
        ld iy, 0x8100
${pairs.map(([p7, p1]) => `
        ld bc, 0x1ffd
        ld a, ${p1}
        out (c), a
        ld bc, 0x7ffd
        ld a, ${p7}
        out (c), a
        ld a, (0x3fff)
        ld h, a
        ld a, (0x4000)
        ld l, a
        ld a, (0x8000)
        ld d, a
        ld a, (0xc000)
        ld e, a
        xor a
        ld bc, 0x1ffd
        out (c), a
        ld bc, 0x7ffd
        out (c), a
        ld (iy+0), h
        ld (iy+1), l
        ld (iy+2), d
        ld (iy+3), e
        ld de, 4
        add iy, de
`).join('')}
        halt
`;

function shown(root: string, pairs: [number, number][]): number[][] {
  const s = started(root, paging(pairs));
  s.run(FRAME);
  const bank2 = ram(s).slice(2 * 0x4000 + 0x100);
  return pairs.map((_, k) => [...bank2.subarray(4 * k, 4 * k + 4)]);
}

test('the ZX Spectrum 128 shows bank 5, bank 2 and any bank, and its two ROMs, by port 0x7FFD, and has no port 0x1FFD', () => {
  assert.deepEqual(shown('zx128', [[0x00, 0], [0x13, 0], [0x16, 4], [0x07, 1]]), [[0x80, 5, 2, 0], [0x81, 5, 2, 3], [0x81, 5, 2, 6], [0x80, 5, 2, 7]]);
});

test('the ZX Spectrum +2A has four ROMs by both paging ports, and four arrangements of RAM alone', () => {
  assert.deepEqual(shown('zx128(PLUS2A = 1)', [[0x01, 0], [0x10, 0], [0x04, 4], [0x17, 4]]), [[0x80, 5, 2, 1], [0x81, 5, 2, 0], [0x82, 5, 2, 4], [0x83, 5, 2, 7]]);
  // With RAM at 0, 0x3FFF holds 0. The program goes on from the RAM, so it is first copied to every bank that shows at 0.
  const banks = [0, 4].map((n) => `
        ld a, ${n}
        ld bc, 0x7ffd
        out (c), a
        ld hl, 0
        ld de, 0xc000
        ld bc, 0x3ff0
        ldir
        ld a, ${n}
        ld (0xfff0), a`).join('');
  const s = started('zx128(PLUS2A = 1)', `
        org 0
        di
        ld sp, 0x5ffe
        ld a, 1
        ld (0x7ff0), a
        ${[1, 2, 3, 6, 7].map((n) => `
        ld a, ${n}
        ld bc, 0x7ffd
        out (c), a
        ld (0xfff0), a`).join('')}
        ld a, 5
        ld (0x7ff0), a
        ${banks}
        ${[1, 3, 5, 7].map((mode, k) => `
        ld a, ${mode}
        ld bc, 0x1ffd
        out (c), a
        ld a, (0x3ff0)
        ld h, a
        ld a, (0x7ff0)
        ld l, a
        ld a, (0xbff0)
        ld d, a
        ld a, (0xfff0)
        ld e, a
        xor a
        out (c), a
        ld (${0x6000 + 4 * k}), hl
        ld (${0x6002 + 4 * k}), de`).join('')}
        halt
`);
  s.run(12 * FRAME);
  const bank5 = ram(s).slice(5 * 0x4000 + 0x2000);
  // Each HL is stored low byte first: the page at 0x4000, then the one at 0; and DE the one at 0xC000, then 0x8000.
  assert.deepEqual([0, 1, 2, 3].map((k) => [bank5[4 * k + 1], bank5[4 * k], bank5[4 * k + 3], bank5[4 * k + 2]]), [[0, 1, 2, 3], [4, 5, 6, 7], [4, 5, 6, 3], [4, 7, 6, 3]]);
});

test('bit 3 of port 0x7FFD displays bank 7 in place of bank 5', () => {
  for (const [value, ink] of [[0x07, 0], [0x0f, 1]]) {
    const s = started('zx128', `
        org 0
        di
        ld bc, 0x7ffd
        ld a, ${value}
        out (c), a
        ld a, 0x47
        ld (0x5800), a
        ld (0xd800), a
        ld a, 0xff
        ld (0xc000), a
        halt
`);
    const f = s.run(3 * FRAME).frames.at(-1)!;
    assert.equal(f.rgba[4 * (24 * f.width + 32)], ink * 0xff);
  }
});

test('the ZX Spectrum 128\'s sound generator plays a period of 252 at 440 Hz, and reads its registers back', () => {
  const s = started('zx128', `
        org 0
        di
        ld hl, sound
        ld e, 4
next    ld bc, 0xfffd
        ld a, (hl)
        out (c), a
        inc hl
        ld b, 0xbf
        ld a, (hl)
        out (c), a
        inc hl
        dec e
        jr nz, next
        ld bc, 0xfffd
        xor a
        out (c), a
        in a, (c)
        ld (0x8000), a
        halt
sound   defb 0, 252, 1, 0, 7, 0x3e, 8, 15
`);
  s.run(FRAME);
  assert.equal(ram(s)[2 * 0x4000], 252);
  const { channels: [heard] } = s.run(3546900).audio[0];
  let rises = 0;
  const middle = heard.reduce((m, v) => m + v, 0) / heard.length;
  for (let k = 1; k < heard.length; k++) if (heard[k - 1] < middle && heard[k] >= middle) rises++;
  assert.ok(Math.abs(rises - 3546900 / 2 / 16 / 252) <= 1, `${rises} periods in a second`);
});
