// Why a change came when it did (src/reason.ts): that the places which decided it are found with the values with which it
// comes, and that a game changed so that such a condition moves plays by the moved one, on a small processor, on a small
// game described in UGM, and on a published NES game.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { cellName, conditionOf, edgesOf, elaborate, lastChange, movesOf, reasonsOf, Rewind, Session, type Cell, type Reason, type Tier } from '../src/index.ts';
import { interpreter } from '../src/interpret.ts';
import { closures } from '../src/closure.ts';
import { wasm } from '../src/wasm.ts';
import { INPUT } from '../src/trace.ts';
import { machineDesign } from './load.ts';
import { playTableTennis, tableTennisRom } from './table-tennis.ts';

const LONG = 60000; // more time than any search here takes, so that none is cut short

const conditions = (d: Session['design'], reasons: Reason[]): string[] =>
  reasons.map((r) => conditionOf(r, cellName(d, r.cell)).text + (r.turned ? ' (turned)' : '')).sort();

// A processor of six instructions, each an operation and an operand: 1 loads a register from memory, 2 adds a number to
// it, 3 stores it, 4 jumps, 5 loads a number, and 6 leaves out the next instruction unless the register holds at least a
// number.
const TOY = `component toy {
  mem rom: u8[256];
  mem ram: u8[128];
  reg pc: u8;
  reg a: u8;
  wire op: u8;
  wire by: u8;
  host clock main(ticks = 1200);
  host media program(memory = rom);
  comb { op = rom[pc]; by = rom[pc + 1]; }
  tick {
    pc = pc + 2;
    if (op == 1) { a = ram[by[6:0]]; }
    if (op == 2) { a = a + by; }
    if (op == 3) { ram[by[6:0]] = a; }
    if (op == 4) { pc = by; }
    if (op == 5) { a = by; }
    if (op == 6 && a < by) { pc = pc + 2; }
  }
}`;
const COINS = 5;
const LIVES = 6;
// for ever: coins = coins + 1; if (coins >= 100) { coins = 0; lives = lives + 1; }
const PROGRAM = [1, COINS, 2, 1, 3, COINS, 6, 100, 4, 12, 4, 0, 5, 0, 3, COINS, 1, LIVES, 2, 1, 3, LIVES, 4, 0];

const toy = (tier: Tier, program = PROGRAM): Session => {
  const s = new Session(elaborate([{ file: 'toy.ugm', text: TOY }], 'toy'), tier);
  s.load('program', Uint8Array.from(program));
  return s;
};

test('the number that decided a change is found with the values with which it comes, and a changed byte of the program moves them', () => {
  for (const tier of [interpreter, closures]) {
    const s = toy(tier);
    const ram = s.machine.memSlot('ram');
    const at = (index: number): Cell[] => [{ slot: ram, index }];
    const r = new Rewind(s, 1 << 20);
    for (let k = 0; k < 15; k++) { s.run(100); r.capture(); }
    const [hash, log] = [s.hash(), s.log.length];
    const change = lastChange(r, at(LIVES), tier)!;
    const why = reasonsOf(r, at(LIVES), change, tier, LONG);
    // (99 coins are kept when the last is added; 255 and one more are none.)
    assert.deepEqual(conditions(s.design, why.reasons), ['machine.ram[0x5] >= 99 && machine.ram[0x5] <= 254 (turned)']);
    const [coins] = why.reasons;
    assert.deepEqual([coins.held, coins.every], [99n, true]);
    assert.deepEqual(edgesOf(coins), [{ edge: 'first', at: 99n }, { edge: 'last', at: 254n }]);
    const [move] = movesOf(r, at(LIVES), change, why, coins, 'first', 49n, tier, 1, LONG);
    assert.deepEqual([move.cell.index, move.was, move.now], [PROGRAM.indexOf(100), 100, 50]);
    assert.deepEqual([s.hash(), s.log.length, s.tick], [hash, log, 1500]);
    // The game that has the byte gives a life for each 50 coins, from its start.
    const changed = toy(tier, PROGRAM.map((b, i) => (i === move.cell.index ? move.now : b)));
    let most = 0n;
    while (changed.machine.memValue(ram, LIVES) === 0n) {
      const held = changed.machine.memValue(ram, COINS);
      if (held > most) most = held;
      changed.run(1);
    }
    assert.equal(most, 50n);
  }
});

test('in a game described in UGM, what the player pressed and what the game keeps in registers decide a change', () => {
  const text = `component jumper {
    in buttons: u8;
    mem picture: u8[4];
    reg frame: u8;
    reg height: u8;
    reg up: u8;
    reg jumps: u8;
    reg tired: u2;
    host clock main(ticks = 600);
    tick {
      frame = frame + 1;
      if (frame == 9) {
        frame = 0;
        if (height == 0 && buttons[2] && tired != 3) { jumps = jumps + 1; up = 4; tired = tired + 1; }
        if (up != 0) { height = height + 2; up = up - 1; }
        else if (height != 0) { height = height - 1; }
      }
    }
  }`;
  const d = elaborate([{ file: 'jumper.ugm', text }], 'jumper');
  const s = new Session(d, interpreter);
  const r = new Rewind(s, 1 << 20);
  for (let k = 0; k < 60; k++) {
    s.setInput('buttons', k % 7 < 3 ? 0x24n : 0x20n);
    s.run(10);
    r.capture();
  }
  const jumps: Cell[] = [{ slot: s.machine.regSlot('jumps'), index: -1 }];
  const change = lastChange(r, jumps, interpreter)!;
  const { reasons } = reasonsOf(r, jumps, change, interpreter, LONG);
  const found = conditions(d, reasons);
  assert.ok(found.some((c) => c.startsWith('machine.buttons[2] == 1')), found.join('; '));
  // (A height of 1 would have come down to 0 in the frame before.)
  assert.ok(found.some((c) => c.startsWith('machine.height <= 1')), found.join('; '));
  assert.ok(found.some((c) => c.startsWith('machine.tired <= 2') || c.startsWith('machine.tired != 3')), found.join('; '));
  assert.ok(reasons.some((x) => x.cell.index === INPUT));
});

test('8-Bit Table Tennis on the NES: a player scores because the ball has come to the edge and is not at the paddle, and a byte of the cartridge moves the edge', async () => {
  const nes = machineDesign('nes', 'nes');
  const rom = await tableTennisRom();
  const [BALL_X, BALL_Y, SCORE] = [0x12, 0x13, 0x17]; // as machines/tabletennis/link.ugm maps them
  const FRAMES = 960;
  let r: Rewind | null = null;
  const ballAtScore = (program: Uint8Array, seen: (s: Session, frame: number) => void = () => {}): { s: Session; x: bigint } => {
    let [x, score] = [-1n, 0n];
    const s = playTableTennis(nes, program, FRAMES, (t, frame) => {
      const ram = t.machine.memSlot('ram');
      const now = t.machine.memValue(ram, SCORE);
      if (now > score && x < 0n) x = t.machine.memValue(ram, BALL_X);
      score = now;
      seen(t, frame);
    });
    return { s, x };
  };
  const { s, x } = ballAtScore(rom, (t, frame) => {
    if (frame === 840) r = new Rewind(t, 64 << 20);
    else if (frame % 6 === 0) r?.capture();
  });
  const slot = s.machine.memSlot('ram');
  const score = [{ slot, index: SCORE }];
  const change = lastChange(r!, score, wasm)!;
  const why = reasonsOf(r!, score, change, wasm, 6000);
  const at = (index: number): Reason => why.reasons.find((q) => q.cell.slot === slot && q.cell.index === index)!;
  assert.ok(at(BALL_X).turned);
  assert.ok(at(BALL_Y).comes.length === 2, 'every height but those of the paddle');
  const [first] = at(BALL_X).comes[0];
  assert.ok(at(BALL_X).before < first && first <= at(BALL_X).held);
  const [move] = movesOf(r!, score, change, why, at(BALL_X), 'first', first - 40n, wasm, 1, 6000);
  assert.equal(cellName(nes, move.cell).split('[')[0], 'machine.cart.file');
  const moved = ballAtScore(rom.map((b, i) => (i === move.cell.index ? move.now : b)));
  assert.ok(moved.x >= first - 40n && moved.x < x, `the ball was at ${x} when a player scored, and is now at ${moved.x}`);
});
