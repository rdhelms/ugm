// Checks of the Atari 2600 (machines/atari2600) running programs that this project writes (test/asm6502.ts): the
// console's wiring of the 6507, the TIA, the RIOT and the cartridge. They check this description's own behaviour; no
// claim rests on them.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { Session } from '../src/index.ts';
import { compiled } from '../src/compile.ts';
import { assemble, image } from './asm6502.ts';
import { machineDesign, root as repo } from './load.ts';
import { setupsOf } from '../web/build.ts';
import { chooseRoot, makeStorages } from '../web/setup.ts';
import { join } from 'node:path';

const SECOND = 7159090; // ticks

// Each cartridge scheme's root: the console with that scheme's cartridge parameters (machines/atari2600/setups.json
// chooses among the same roots).
const ROOT = {
  '4k': 'atari2600',
  '2k': 'atari2600(ROM_BITS = 11)',
  f8: 'atari2600(ROM_BITS = 13, HOT_LO = 0xFF8, HOT_HI = 0xFF9, HOTS_PER_SLICE = 2)',
  f8sc: 'atari2600(ROM_BITS = 13, HOT_LO = 0xFF8, HOT_HI = 0xFF9, HOTS_PER_SLICE = 2, RAM = 1)',
  f6: 'atari2600(ROM_BITS = 14, HOT_LO = 0xFF6, HOT_HI = 0xFF9, HOTS_PER_SLICE = 4)',
  f4: 'atari2600(ROM_BITS = 15, HOT_LO = 0xFF4, HOT_HI = 0xFFB, HOTS_PER_SLICE = 8)',
  e0: 'atari2600(ROM_BITS = 13, SLICE = 10, HOT_LO = 0xFE0, HOT_HI = 0xFF7, HOTS_PER_SLICE = 8, FIXED_LAST = 1)',
  '3f': 'atari2600(ROM_BITS = 13, SLICE = 11, FIXED_LAST = 1, PORT = 1)',
  fe: 'atari2600(ROM_BITS = 13, NEXT_AT = 0x1FE, NEXT = 1)',
  fa: 'atari2600(ROM_BITS = 14, HOT_LO = 0xFF8, HOT_HI = 0xFFA, HOTS_PER_SLICE = 3, BANKS = 3, RAM = 1, RAM_BITS = 8)',
  e7: 'atari2600(ROM_BITS = 14, SLICE = 11, HOT_LO = 0xFE0, HOT_HI = 0xFE7, HOTS_PER_SLICE = 8, FIXED_LAST = 1, RAM = 1, RAM_BITS = 10, RAM_BASE = 0x400, RAM_BANK = 7, RAM2 = 1, RAM2_BITS = 8, RAM2_AT = 0x800, RAM2_HOT_LO = 0xFE8, RAM2_HOT_HI = 0xFEB)',
  dpc: 'atari2600(ROM_BITS = 13, HOT_LO = 0xFF8, HOT_HI = 0xFF9, HOTS_PER_SLICE = 2, DPC = 1)',
};

// A frame of 262 lines: VSYNC for 3, 37 blanked, 192 whose background colour is the line's number (times 2), 30
// blanked. The RIOT's RAM counts the frames.
const RAINBOW = `
VSYNC = $00
VBLANK = $01
WSYNC = $02
COLUBK = $09
  .org $F000
start:
  SEI
  CLD
  LDX #$FF
  TXS
  LDA #0
  STA $80
frame:
  LDA #2
  STA VSYNC
  STA WSYNC
  STA WSYNC
  STA WSYNC
  LDA #0
  STA VSYNC
  LDA #2
  STA VBLANK
  LDX #37
top:
  STA WSYNC
  DEX
  BNE top
  LDA #0
  STA VBLANK
  LDX #0
lines:
  STA WSYNC
  TXA
  ASL A
  STA COLUBK
  INX
  CPX #192
  BNE lines
  LDA #2
  STA VBLANK
  LDX #30
bottom:
  STA WSYNC
  DEX
  BNE bottom
  INC $80
  JMP frame
  .org $FFFC
  .word start
  .word start
`;

function run(root: string, source: string, seconds: number) {
  const s = new Session(machineDesign(root, 'atari2600'), compiled);
  s.load('cartridge', image(assemble(source), 0xF000, 0x10000));
  const out = s.run(Math.round(SECOND * seconds));
  return { s, out };
}

test('the Atari 2600 runs a program of 262-line frames at 59.9 a second, and shows each line\'s background colour', () => {
  const { s, out } = run('atari2600', RAINBOW, 1);
  const frames = Number(s.machine.memValue(s.machine.memSlot('riot.ram'), 0));
  assert.ok(frames >= 59 && frames <= 60, `${frames} frames in a second`);
  assert.ok(out.frames.length >= 58, `${out.frames.length} pictures`);
  const picture = out.frames[out.frames.length - 1];
  const rows = new Set<number>();
  for (let y = 0; y < 228; y++) {
    const at = (x: number): number => { const k = (y * 160 + x) * 4; return (picture.rgba[k] << 16) | (picture.rgba[k + 1] << 8) | picture.rgba[k + 2]; };
    const row = Array.from({ length: 160 }, (_, x) => at(x));
    assert.ok(row.every((p) => p === row[0]), `row ${y} is one colour`);
    rows.add(row[0]);
  }
  assert.ok(rows.size >= 100, `${rows.size} colours down the picture`);
});

// A cartridge of `banks` banks of `size` bytes, each assembled at `org`; bank k is `code[k]` (or zeros).
function cartridge(size: number, org: number, banks: number, code: Record<number, string>): Uint8Array {
  const out = new Uint8Array(size * banks);
  for (const [k, src] of Object.entries(code)) out.set(image(assemble(src), org, org + size), Number(k) * size);
  return out;
}

// Runs a cartridge for a fiftieth of a second and gives the first byte of the console's RAM.
function marker(root: string, rom: Uint8Array): number {
  const s = new Session(machineDesign(root, 'atari2600'), compiled);
  s.load('cartridge', rom);
  s.run(Math.round(SECOND / 50));
  return Number(s.machine.memValue(s.machine.memSlot('riot.ram'), 0));
}

// Code at `at` that stores `value` in RAM's first byte and stops.
const store = (at: number, value: number) => `
  .org $${at.toString(16)}
  LDA #$${value.toString(16)}
  STA $80
done:
  JMP done
`;
// The reset code at $FF00, below every scheme's hotspots (in the bank or slice the console starts with): `body`,
// then the vectors.
const reset = (body: string) => `
  .org $FF00
start:
${body}
  .org $FFFC
  .word start
  .word start
`;

test('the 2600\'s cartridges switch their banks as their schemes say: F8, F6, F4, E0, 3F, and the Super Chip\'s RAM', () => {
  // F8, F6, F4: the console starts in the last bank, whose code touches a hotspot; the chosen bank's code follows.
  const hotspot = (root: string, banks: number, hot: number, chosen: number): void => {
    const code: Record<number, string> = {};
    for (let k = 0; k < banks; k++) code[k] = store(0xF000, 0x10 + k) + reset(`  LDA $${hot.toString(16)}\n  JMP $F000`);
    assert.equal(marker(root, cartridge(4096, 0xF000, banks, code)), 0x10 + chosen, root);
  };
  hotspot(ROOT.f8, 2, 0x1FF8, 0);
  hotspot(ROOT.f6, 4, 0x1FF8, 2);
  hotspot(ROOT.f4, 8, 0x1FF9, 5);
  // E0: 1 KiB slices; the last slice shows the last bank. 1FE3h puts bank 3 in the first slice.
  const e0: Record<number, string> = {};
  for (let k = 0; k < 7; k++) e0[k] = store(0xF000, 0x20 + k);
  e0[7] = reset('  LDA $1FE9\n  LDA $1FF2\n  LDA $1FE3\n  JMP $F000');
  assert.equal(marker(ROOT.e0, fixE0(e0)), 0x23, 'E0');
  // 3F: 2 KiB slices; the last shows the last bank. Writing 2 to 3Fh puts bank 2 in the first.
  const tf: Record<number, string> = { 0: store(0xF000, 0x30), 1: store(0xF000, 0x31), 2: store(0xF000, 0x32), 3: reset('  LDA #1\n  STA $3F\n  LDA #2\n  STA $3F\n  JMP $F000') };
  assert.equal(marker(ROOT['3f'], fix3F(tf)), 0x32, '3F');
  // The Super Chip: written at 1000h-107Fh, read at 1080h-10FFh.
  const sc = { 0: '', 1: reset('  LDA #$5A\n  STA $1005\n  LDA $1085\n  STA $80\nloop:\n  JMP loop') };
  assert.equal(marker(ROOT.f8sc, cartridge(4096, 0xF000, 2, sc)), 0x5A, 'Super Chip');
});

// FE's two banks: bank 0 assembled at $F000, bank 1 (where the console starts) at $D000. Bank 1 resets the stack, calls
// a subroutine of its own twice, then calls $F000 in bank 0, which stores 51h and returns; back in bank 1, it stores
// 52h.
const feCart = (): Uint8Array => {
  const out = new Uint8Array(8192);
  out.set(image(assemble(`
  .org $F000
  LDA #$51
  STA $80
  RTS
`), 0xF000, 0x10000), 0);
  out.set(image(assemble(`
  .org $DE00
  RTS
  .org $DF00
start:
  LDX #$FF
  TXS
  JSR $DE00
  JSR $DE00
  JSR $F000
  LDA #$52
  STA $81
done:
  JMP done
  .org $DFFC
  .word start
  .word start
`), 0xD000, 0xE000), 4096);
  return out;
};

// FA's three banks, each at $F000; the console starts in bank 2, whose reset code (in bank 1 too, where the code
// goes on after the switch) chooses bank 1 by 1FF9h. Bank 1 writes 5Ah to
// the RAM at 1005h, reads it back at 1105h, and stores what it read.
const faCart = (): Uint8Array => cartridge(4096, 0xF000, 3, {
  0: store(0xF000, 0x60),
  1: '  .org $F000\n  LDA #$5A\n  STA $1005\n  LDA $1105\n  STA $80\nloop:\n  JMP loop\n' + reset('  LDA $1FF9\n  JMP $F000'),
  2: store(0xF000, 0x62) + reset('  LDA $1FF9\n  JMP $F000'),
});

test('the 2600\'s FE and FA cartridges switch their banks as their schemes say', () => {
  const s = new Session(machineDesign(ROOT.fe, 'atari2600'), compiled);
  s.load('cartridge', feCart());
  s.run(Math.round(SECOND / 50));
  const ram = (i: number) => Number(s.machine.memValue(s.machine.memSlot('riot.ram'), i));
  assert.deepEqual([ram(0), ram(1)], [0x51, 0x52], 'FE: the JSR goes to bank 0 and the RTS back to bank 1');
  assert.equal(marker(ROOT.fa, faCart()), 0x5A, 'FA: bank 1, and the 256 bytes of RAM');
});

// E7's 16 KiB: banks 0..6 of 2 KiB shown at $F000 when chosen; bank 7, the last, always at $F800. Bank 7's reset code
// chooses the 1 KiB of RAM by 1FE7h, writes 5Ah at 1005h and reads it back at 1405h; chooses the second page of the
// 256-byte RAM by 1FE9h, writes A5h at 1801h and reads it back at 1901h; chooses bank 2 by 1FE2h and reads its first
// byte, 42h; and stores the three.
const e7Cart = (): Uint8Array => {
  const out = new Uint8Array(16384);
  out[2 * 2048] = 0x42;
  out.set(image(assemble(`
  .org $FF00
start:
  LDA $1FE7
  LDA #$5A
  STA $1005
  LDA $1405
  STA $80
  LDA $1FE9
  LDA #$A5
  STA $1801
  LDA $1901
  STA $81
  LDA $1FE2
  LDA $F000
  STA $82
done:
  JMP done
  .org $FFFC
  .word start
  .word start
`), 0xF800, 0x10000), 7 * 2048);
  return out;
};

// The DPC's cartridge: 8 KiB of F8 and the DPC's 2 KiB display ROM, whose byte at k is k's low byte XOR 3Ch. The
// reset code (in bank 1, where the console starts) points data fetcher 0 at the display ROM's byte 2047 - 0x123 (its
// counter is 0123h, which the fetcher complements) and reads it, then reads the next (the counter counts down), and
// stores both.
const dpcCart = (): Uint8Array => {
  const out = new Uint8Array(10240);
  out.set(image(assemble(`
  .org $FF00
start:
  LDA #$23
  STA $1050
  LDA #$01
  STA $1058
  LDA $1008
  STA $80
  LDA $1008
  STA $81
done:
  JMP done
  .org $FFFC
  .word start
  .word start
`), 0xF000, 0x10000), 4096);
  for (let k = 0; k < 2048; k++) out[8192 + k] = (k & 0xFF) ^ 0x3C;
  return out;
};

test('the 2600\'s E7 cartridge shows its RAM and its banks, and its DPC cartridge reads the display ROM through the DPC', () => {
  const run = (root: string, cart: Uint8Array) => {
    const s = new Session(machineDesign(root, 'atari2600'), compiled);
    s.load('cartridge', cart);
    s.run(Math.round(SECOND / 50));
    return [0, 1, 2].map((i) => Number(s.machine.memValue(s.machine.memSlot('riot.ram'), i)));
  };
  assert.deepEqual(run(ROOT.e7, e7Cart()), [0x5A, 0xA5, 0x42], 'E7: the 1 KiB of RAM, a page of the 256 bytes, and bank 2');
  const at = 2047 - 0x123;
  assert.deepEqual(run(ROOT.dpc, dpcCart()).slice(0, 2), [(at & 0xFF) ^ 0x3C, ((at + 1) & 0xFF) ^ 0x3C], 'DPC: fetcher 0 reads the display ROM and counts down');
});

// E0's banks are 1 KiB: bank k's code is assembled where it is shown, the first slice ($F000) for banks 0..6 and the
// last ($FC00) for bank 7.
function fixE0(code: Record<number, string>): Uint8Array {
  const out = new Uint8Array(8 * 1024);
  for (let k = 0; k < 8; k++) {
    const org = k === 7 ? 0xFC00 : 0xF000;
    out.set(image(assemble(code[k]), org, org + 1024), k * 1024);
  }
  return out;
}

// 3F's banks are 2 KiB: banks 0..2 shown at $F000, bank 3 (the last) at $F800.
function fix3F(code: Record<number, string>): Uint8Array {
  const out = new Uint8Array(4 * 2048);
  for (let k = 0; k < 4; k++) {
    const org = k === 3 ? 0xF800 : 0xF000;
    out.set(image(assemble(code[k]), org, org + 2048), k * 2048);
  }
  return out;
}

test('the 2600\'s setup takes a cartridge the person gives, and chooses its bank switching by its size and its code', async () => {
  const setups = setupsOf(join(repo, 'machines', 'atari2600'))!;
  const setup = setups.setups[0];
  const carts: [string, Uint8Array][] = [
    [ROOT['2k'], image(assemble(store(0xF800, 1) + reset('  JMP $F800')), 0xF800, 0x10000)],
    [ROOT['4k'], image(assemble(RAINBOW), 0xF000, 0x10000)],
    [ROOT.f8, cartridge(4096, 0xF000, 2, { 0: store(0xF000, 2), 1: reset('  LDA $1FF8\n  JMP $F000') })],
    [ROOT.f8sc, cartridge(4096, 0xF000, 2, { 0: '', 1: reset('  LDA #$5A\n  STA $1005\n  LDA $1085\n  STA $80\nloop:\n  JMP loop') })],
    [ROOT.f6, cartridge(4096, 0xF000, 4, { 0: store(0xF000, 3), 1: store(0xF000, 4), 2: store(0xF000, 5), 3: store(0xF000, 6) + reset('  LDA $1FF8\n  JMP $F000') })],
    [ROOT.f4, cartridge(4096, 0xF000, 8, Object.fromEntries([...Array(8).keys()].map((k) => [k, store(0xF000, 0x40 + k) + (k === 7 ? reset('  LDA $1FF9\n  JMP $F000') : '')])))],
    [ROOT.e0, fixE0(Object.fromEntries([...Array(7).keys()].map((k) => [k, store(0xF000, 0x20 + k)]).concat([[7, reset('  LDA $1FE9\n  LDA $1FF2\n  LDA $1FE3\n  JMP $F000')]])))],
    [ROOT.fe, feCart()],
    [ROOT.fa, faCart()],
    [ROOT.e7, e7Cart()],
    [ROOT.dpc, dpcCart()],
    [ROOT['3f'], fix3F({ 0: store(0xF000, 0x30), 1: store(0xF000, 0x31), 2: store(0xF000, 0x32), 3: reset('  LDA #1\n  STA $3F\n  LDA #2\n  STA $3F\n  JMP $F000') })],
  ];
  for (const [want, cart] of carts) assert.equal(chooseRoot(setup, 'cartridge.a26', cart), want, `a cartridge of ${cart.length} bytes`);
  assert.equal(chooseRoot(setup, 'cartridge.a26', new Uint8Array(3000)), null, 'no scheme has 3000 bytes');
  const made = await makeStorages(setups, setup, () => null, async () => new Uint8Array(0), null, '', { cartridge: 32768 }, { cartridge: carts[2][1] });
  assert.deepEqual(made.cartridge, carts[2][1]);
});

// Grounds paddle 0's capacitor (VBLANK's D7), lets it go, and counts lines until INPT0 reads 1; stores the count, and
// SWCHA (where the paddle's button is bit 7).
const PADDLE = `
  .org $F000
start:
  SEI
  CLD
  LDX #$FF
  TXS
  LDA #$80
  STA $01
  STA $02
  STA $02
  LDA #0
  STA $01
  LDX #0
count:
  STA $02
  INX
  BIT $08
  BPL count
  STX $80
  LDA $0280
  STA $81
done:
  JMP done
  .org $FFFC
  .word start
  .word start
`;

test('the 2600\'s paddle 0 charges its capacitor for 3/2 of a line for each step from its turn to 160, and its button is SWCHA\'s bit 7', () => {
  for (const [turn, button] of [[0, 0], [40, 1], [100, 0], [159, 0]]) {
    const s = new Session(machineDesign('atari2600', 'atari2600'), compiled);
    s.load('cartridge', image(assemble(PADDLE), 0xF000, 0x10000));
    s.setInput('paddle_x', BigInt(turn));
    s.setInput('paddle_button', BigInt(button));
    s.run(Math.round(SECOND / 20));
    const ram = (i: number) => Number(s.machine.memValue(s.machine.memSlot('riot.ram'), i));
    const lines = ram(0);
    assert.ok(Math.abs(lines - (160 - turn) * 1.5) <= 1, `turn ${turn}: ${lines} lines`);
    assert.equal(ram(1) >> 7, button === 1 ? 0 : 1, `turn ${turn}: the button`);
  }
});

// A PAL frame of 312 lines: VSYNC for 3, 45 blanked, 228 of colour 24h (hue 2, luminance 2), 36 blanked. The RIOT's
// RAM counts the frames.
const PAL_FRAMES = `
  .org $F000
start:
  SEI
  CLD
  LDX #$FF
  TXS
  LDA #0
  STA $80
  LDA #$24
  STA $09
frame:
  LDA #2
  STA $00
  STA $02
  STA $02
  STA $02
  LDA #0
  STA $00
  LDA #2
  STA $01
  LDX #45
top:
  STA $02
  DEX
  BNE top
  LDA #0
  STA $01
  LDX #228
lines:
  STA $02
  DEX
  BNE lines
  LDA #2
  STA $01
  LDX #36
bottom:
  STA $02
  DEX
  BNE bottom
  INC $80
  JMP frame
  .org $FFFC
  .word start
  .word start
`;

test('the 2600\'s television standard is a parameter: PAL and SECAM run the colour clock at 3 546 895 Hz, show 274 lines, and have their own colours', () => {
  const picture = (tv: number) => {
    const s = new Session(machineDesign(`atari2600(TV = ${tv})`, 'atari2600'), compiled);
    s.load('cartridge', image(assemble(PAL_FRAMES), 0xF000, 0x10000));
    const out = s.run(Number(s.info.clock!.num / s.info.clock!.den));
    const frames = Number(s.machine.memValue(s.machine.memSlot('riot.ram'), 0));
    const last = out.frames[out.frames.length - 1];
    const k = (100 * last.width + 80) * 4;
    return { s, frames, size: [last.width, last.height], colour: (last.rgba[k] << 16) | (last.rgba[k + 1] << 8) | last.rgba[k + 2] };
  };
  const ntsc = picture(0), pal = picture(1), secam = picture(2);
  assert.equal(Number(pal.s.info.clock!.num), 7093790);
  assert.ok(Math.abs(pal.frames - 50) <= 1, `PAL: ${pal.frames} frames in a second`);
  assert.ok(Math.abs(secam.frames - 50) <= 1, `SECAM: ${secam.frames} frames in a second`);
  assert.deepEqual([ntsc.size, pal.size, secam.size], [[160, 228], [160, 274], [160, 274]]);
  assert.equal(secam.colour, 0xF03C79, 'SECAM shows luminance 2 as red');
  assert.notEqual(pal.colour, ntsc.colour, 'PAL\'s hue 2 is not NTSC\'s');
});
