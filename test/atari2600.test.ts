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
  const frames = Number(s.machine.memValue(s.machine.memSlot('console.riot.ram'), 0));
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
  return Number(s.machine.memValue(s.machine.memSlot('console.riot.ram'), 0));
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
  hotspot('atari2600_f8', 2, 0x1FF8, 0);
  hotspot('atari2600_f6', 4, 0x1FF8, 2);
  hotspot('atari2600_f4', 8, 0x1FF9, 5);
  // E0: 1 KiB slices; the last slice shows the last bank. 1FE3h puts bank 3 in the first slice.
  const e0: Record<number, string> = {};
  for (let k = 0; k < 7; k++) e0[k] = store(0xF000, 0x20 + k);
  e0[7] = reset('  LDA $1FE9\n  LDA $1FF2\n  LDA $1FE3\n  JMP $F000');
  assert.equal(marker('atari2600_e0', fixE0(e0)), 0x23, 'E0');
  // 3F: 2 KiB slices; the last shows the last bank. Writing 2 to 3Fh puts bank 2 in the first.
  const tf: Record<number, string> = { 0: store(0xF000, 0x30), 1: store(0xF000, 0x31), 2: store(0xF000, 0x32), 3: reset('  LDA #1\n  STA $3F\n  LDA #2\n  STA $3F\n  JMP $F000') };
  assert.equal(marker('atari2600_3f', fix3F(tf)), 0x32, '3F');
  // The Super Chip: written at 1000h-107Fh, read at 1080h-10FFh.
  const sc = { 0: '', 1: reset('  LDA #$5A\n  STA $1005\n  LDA $1085\n  STA $80\nloop:\n  JMP loop') };
  assert.equal(marker('atari2600_f8sc', cartridge(4096, 0xF000, 2, sc)), 0x5A, 'Super Chip');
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
    ['atari2600_2k', image(assemble(store(0xF800, 1) + reset('  JMP $F800')), 0xF800, 0x10000)],
    ['atari2600', image(assemble(RAINBOW), 0xF000, 0x10000)],
    ['atari2600_f8', cartridge(4096, 0xF000, 2, { 0: store(0xF000, 2), 1: reset('  LDA $1FF8\n  JMP $F000') })],
    ['atari2600_f8sc', cartridge(4096, 0xF000, 2, { 0: '', 1: reset('  LDA #$5A\n  STA $1005\n  LDA $1085\n  STA $80\nloop:\n  JMP loop') })],
    ['atari2600_f6', cartridge(4096, 0xF000, 4, { 0: store(0xF000, 3), 1: store(0xF000, 4), 2: store(0xF000, 5), 3: store(0xF000, 6) + reset('  LDA $1FF8\n  JMP $F000') })],
    ['atari2600_f4', cartridge(4096, 0xF000, 8, Object.fromEntries([...Array(8).keys()].map((k) => [k, store(0xF000, 0x40 + k) + (k === 7 ? reset('  LDA $1FF9\n  JMP $F000') : '')])))],
    ['atari2600_e0', fixE0(Object.fromEntries([...Array(7).keys()].map((k) => [k, store(0xF000, 0x20 + k)]).concat([[7, reset('  LDA $1FE9\n  LDA $1FF2\n  LDA $1FE3\n  JMP $F000')]])))],
    ['atari2600_3f', fix3F({ 0: store(0xF000, 0x30), 1: store(0xF000, 0x31), 2: store(0xF000, 0x32), 3: reset('  LDA #1\n  STA $3F\n  LDA #2\n  STA $3F\n  JMP $F000') })],
  ];
  for (const [want, cart] of carts) assert.equal(chooseRoot(setup, cart), want, `a cartridge of ${cart.length} bytes`);
  assert.equal(chooseRoot(setup, new Uint8Array(3000)), null, 'no scheme has 3000 bytes');
  const made = await makeStorages(setups, setup, () => null, async () => new Uint8Array(0), null, '', { cartridge: 32768 }, carts[2][1]);
  assert.deepEqual(made.cartridge, carts[2][1]);
});
