// Tests of what checks/atari7800-test-card.ts does not judge: the boards that byte 53 of a cartridge's header names, as
// machines/atari7800/cartridge.ugm describes them, and the paddles.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { compiled } from '../src/compile.ts';
import { Session } from '../src/host.ts';
import { assemble, image } from './asm6502.ts';
import { machineDesign } from './load.ts';

const BANK = 16384;

// A cartridge's file of `banks` banks, each byte of a bank its number, with the header's bytes 53 and 54.
function file(banks: number, high: number, low: number): Uint8Array {
  const out = new Uint8Array(128 + banks * BANK);
  out.set([high, low], 53);
  for (let b = 0; b < banks; b++) out.fill(b + 1, 128 + b * BANK, 128 + (b + 1) * BANK);
  return out;
}

// The cartridge alone, with one cycle of the processor's clock in each tick.
function cartridge(rom: Uint8Array): { read: (at: number, maria?: boolean) => number | null; write: (at: number, v: number) => void; sound: () => number[] } {
  const m = compiled(machineDesign('atari7800_cartridge', 'atari7800'));
  m.writeMemory(m.memSlot('file'), Uint32Array.from(rom));
  m.setReg('length', BigInt(rom.length));
  const cycle = (at: number, access: number, rw: number, din: number): number | null => {
    for (const [name, v] of Object.entries({ phi2_end: 1, access, rw, addr: at, din })) m.setInput(name, BigInt(v));
    m.settle();
    const got = m.signal('has') === 1n ? Number(m.signal('dout')) : null;
    m.clock();
    return got;
  };
  return {
    read: (at, maria = false) => cycle(at, maria ? 0 : 1, 1, 0),
    write: (at, v) => { cycle(at, 1, 0, v); },
    sound: () => { cycle(0, 1, 1, 0); return [Number(m.signal('audio')), Number(m.signal('audio2'))]; },
  };
}

test('a SOUPER cartridge of the Atari 7800 starts with banks at 8000h, the last bank at C000h and RAM at 4000h', () => {
  const c = cartridge(file(32, 0x10, 0));
  assert.deepEqual([c.read(0x8000), c.read(0xc000), c.read(0x4000)], [1, 32, 0]);
  c.write(0x8000, 30);
  c.write(0x5000, 77);
  assert.deepEqual([c.read(0xbfff), c.read(0xffff), c.read(0x5000), c.read(0x5000, true)], [31, 32, 77, 77]);
});

test('an Atari 7800 cartridge with two sets of ROM gives the processor the first and MARIA the second', () => {
  const flat = cartridge(file(4, 0x20, 0));
  assert.deepEqual([0x8000, 0xc000].map((at) => [flat.read(at), flat.read(at, true)]), [[1, 3], [2, 4]]);
  assert.equal(flat.read(0x7fff), null, 'below its 32 KiB');
  const banks = cartridge(file(16, 0x20, 0x02));
  banks.write(0x8000, 5);
  assert.deepEqual([0x4000, 0x8000, 0xc000].map((at) => [banks.read(at), banks.read(at, true)]), [[7, 15], [6, 14], [8, 16]]);
});

test('an Atari 7800 cartridge whose RAM is the processor\'s and MARIA\'s own lets the processor write MARIA\'s from C000h on', () => {
  for (const [banks, low] of [[4, 0], [16, 0x02]]) {
    const c = cartridge(file(banks, 0x60, low));
    c.write(0x4123, 11);
    c.write(0xc123, 22);
    assert.deepEqual([c.read(0x4123), c.read(0x4123, true), c.read(0xc123)], [11, 22, banks / 2]);
  }
});

test('an Atari 7800 cartridge\'s POKEYs are where its header says', () => {
  // A channel that gives its volume whatever its pitch.
  const heard = (high: number, low: number, at: number): number[] => {
    const c = cartridge(file(2, high, low));
    c.write(at + 15, 3);
    c.write(at + 1, 0x1f);
    return c.sound();
  };
  assert.deepEqual(heard(0x04, 0, 0x440), [15, 0]);
  assert.deepEqual(heard(0x80, 0, 0x800), [15, 0]);
  assert.deepEqual(heard(0x80, 0, 0xff0), [15, 0]);
  assert.deepEqual(heard(0, 0x40, 0x450), [15, 0]);
  assert.deepEqual(heard(0x04, 0x40, 0x450), [15, 0]);
  assert.deepEqual(heard(0x04, 0x40, 0x440), [0, 15]);
  assert.deepEqual(heard(0, 0x40, 0x440), [0, 0]);
});

// Grounds the paddles' capacitors, lets them go, and counts lines until each input reads 1, at 80h and 81h; stores the
// 6532's port A at 82h.
const PADDLES = `
  .org $C000
start: SEI
  CLD
  LDX #$FF
  TXS
  LDA #$07
  STA $01
  LDA #$60
  STA $3C
  LDA #0
  STA $281
again: LDA #$86
  STA $01
  LDX #10
rest: STA $24
  DEX
  BNE rest
  LDA #$06
  STA $01
  LDX #0
  LDY #0
  STX $80
  STX $81
line: STA $24
  INX
  BIT $08
  BPL first
  LDA $80
  BNE first
  STX $80
first: BIT $09
  BPL second
  LDA $81
  BNE second
  STX $81
second: CPX #250
  BNE line
  LDA $280
  STA $82
  LDA $80
  STA $83
  LDA $81
  STA $84
  JMP again
  .org $FFF8
  .word $FFFF, start, start, start
`;

test('the pointer turns the Atari 7800\'s paddles from the time that its button is held until the controller is used', () => {
  const s = new Session(machineDesign('atari7800', 'atari7800'), compiled);
  const rom = new Uint8Array(128 + BANK);
  rom.set(image(assemble(PADDLES), 0xc000, 0x10000), 128);
  s.load('cartridge', rom);
  const seen = (inputs: Record<string, number>): number[] => {
    for (const name of ['pad1', 'paddle_x', 'paddle_y', 'paddle_buttons']) s.setInput(name, BigInt(inputs[name] ?? 0));
    s.run(454 * 1200);
    const m = s.machine;
    return [0x83, 0x84, 0x82].map((at) => Number(m.memValue(m.memSlot('ram'), 0x800 + at)));
  };
  assert.deepEqual(seen({ paddle_x: 300, paddle_y: 200 }), [0, 0, 0xff], 'the controller, with nothing held');
  assert.deepEqual(seen({ pad1: 0x30 }).slice(0, 2), [1, 1], 'its buttons');
  const near = (got: number[], want: number[]): void => got.forEach((v, k) => assert.ok(Math.abs(v - want[k]) <= 1, `${got}, not ${want}`));
  const held = seen({ paddle_x: 219, paddle_y: 123, paddle_buttons: 1 });
  near(held.slice(0, 2), [51, 73]);
  assert.equal(held[2], 0x7f, 'the first paddle\'s button');
  assert.equal(seen({ paddle_x: 219, paddle_buttons: 2 })[2], 0xbf, 'the second\'s');
  near(seen({ paddle_x: 319, paddle_y: 223 }).slice(0, 2), [1, 1]);
  assert.deepEqual(seen({ pad1: 1, paddle_x: 219 }), [0, 0, 0xef], 'the controller again');
});
