// What changed a value (src/cause.ts): that a trace computes what the reference interpreter does and that its expressions
// say how, that the last change and its formula are the right ones, that asking leaves the Session as it was, and that a
// game changed as a Stop says plays on without the change, on a small machine and on a published NES game.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { cellName, elaborate, lastChange, Rewind, Session, stopsOf, textOf, type Cell, type Change, type Design, type Tier } from '../src/index.ts';
import { interpreter } from '../src/interpret.ts';
import { closures } from '../src/closure.ts';
import { wasm } from '../src/wasm.ts';
import { partsOf, Trace, type Node } from '../src/trace.ts';
import { big, binaryVal, toVal } from '../src/values.ts';
import { randomDescription } from './random.ts';
import { machineDesign } from './load.ts';
import { playTableTennis, tableTennisRom } from './table-tennis.ts';

// The value of an expression, computed again from its leaves; null where a part of it was left out.
function again(x: Node): bigint | null {
  const of = partsOf(x).map(again);
  if (x.op === 'const' || x.op === 'cell' || x.op === 'input') return big(x.v);
  if (x.op === 'lost' || x.op === 'pick' || of.some((v) => v === null)) return null;
  const [a, b] = of as bigint[];
  if (x.op === 'zext') return a;
  if (x.op === 'not') return BigInt.asUintN(x.w, ~a);
  if (x.op === 'sext') return BigInt.asUintN(x.w, BigInt.asIntN(x.a.w, a));
  if (x.op === 'slice') return (a >> BigInt(x.lo)) & ((1n << BigInt(x.w)) - 1n);
  if (x.op === 'cat') return (a << BigInt(x.b.w)) | b;
  if (!('b' in x)) throw new Error(`no such expression: ${x.op}`);
  return big(binaryVal(x.op, toVal(a, x.a.w), toVal(b, x.b.w), x.a.w, x.w));
}

test('a trace of generated descriptions computes what the reference interpreter does, and each expression has the value it is said to have', () => {
  let ran = 0;
  let checked = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const g = randomDescription(seed, seed % 3 === 0, seed % 2 === 0, seed % 5 === 0);
    const d = elaborate([{ file: 'random.ugm', text: g.text }], g.root);
    // From the last load on: a trace has no loads.
    const start = g.log.reduce((t, e) => (e.kind === 'load' ? Math.max(t, e.tick) : t), 0);
    const end = Math.min(g.ticks, start + 40);
    if (end <= start) continue;
    ran++;
    // The state that the trace starts from, and the state that it is to come to.
    const [from, s] = [start, end].map((to) => {
      const x = new Session(d);
      for (const e of g.log) {
        if (e.tick > start && (e.tick >= to || to === start)) break;
        x.run(e.tick - x.tick);
        if (e.kind === 'load') x.load(e.name, e.bytes);
        else x.setInput(e.name, e.value);
      }
      x.run(to - x.tick);
      return x;
    });
    const trace = new Trace(from.machine);
    for (let t = start; t < end; t++) {
      for (const e of g.log) if (t > start && e.tick === t && e.kind === 'input') trace.setInput(s.machine.signalSlot(e.name), e.value);
      trace.step();
    }
    const check = (cell: Cell, v: bigint): void => {
      const x = trace.at(cell);
      assert.equal(big(x.v), v, `seed ${seed}: ${cellName(d, cell)}`);
      const value = again(x);
      if (value === null) return;
      assert.equal(value, v, `seed ${seed}: the expression of ${cellName(d, cell)}`);
      checked++;
    };
    d.regs.forEach((_, slot) => check({ slot, index: -1 }, s.machine.regValue(slot)));
    d.mems.forEach((m, slot) => { for (let index = 0; index < m.size; index++) check({ slot, index }, s.machine.memValue(slot, index)); });
  }
  assert.ok(ran > 100 && checked > 1000, `${ran} descriptions, ${checked} expressions`);
});

// A processor of four instructions, each an operation and an operand: 1 loads a register from memory, 2 adds a number to
// it, 3 stores it, and 4 jumps.
const TOY = `component toy {
  mem rom: u8[256];
  mem ram: u8[128];
  reg pc: u8;
  reg a: u8;
  wire op: u8;
  wire by: u8;
  host clock main(ticks = 6000);
  host media program(memory = rom);
  comb { op = rom[pc]; by = rom[pc + 1]; }
  tick {
    pc = pc + 2;
    if (op == 1) { a = ram[by[6:0]]; }
    if (op == 2) { a = a + by; }
    if (op == 3) { ram[by[6:0]] = a; }
    if (op == 4) { pc = by; }
  }
}`;
// ram[9] = 7; for ever: ram[5] = ram[5] + 3; ram[6] = ram[5] - 1.
const PROGRAM = [2, 7, 3, 9, 1, 5, 2, 3, 3, 5, 1, 5, 2, 255, 3, 6, 4, 4];

const toy = (tier: Tier, program = PROGRAM): { d: Design; s: Session; at: (index: number) => Cell[] } => {
  const d = elaborate([{ file: 'toy.ugm', text: TOY }], 'toy');
  const s = new Session(d, tier);
  s.load('program', Uint8Array.from(program));
  return { d, s, at: (index) => [{ slot: s.machine.memSlot('ram'), index }] };
};
const formula = (c: Change | null): string => c!.writes.map((w) => textOf(w.formula)).join('; ');

test('the last change of a value is told with its tick and its formula, and goes on to what it was computed from', () => {
  for (const tier of [interpreter, closures]) {
    const { d, s, at } = toy(tier);
    const r = new Rewind(s, 1 << 20);
    const held: number[] = []; // what ram[5] and ram[6] held after each tick
    const kept: number[] = [];
    for (let t = 0; t < 1000; t++) {
      s.run(1);
      held.push(Number(s.machine.memValue(at(5)[0].slot, 5)));
      kept.push(Number(s.machine.memValue(at(6)[0].slot, 6)));
      if (t % 100 === 0) r.capture();
    }
    const last = (of: number[], before: number): number => { let t = before - 1; while (of[t - 1] === of[before - 1]) t--; return t; };
    const [hash, log] = [s.hash(), s.log.length];
    const six = lastChange(r, at(6), tier)!;
    assert.equal(six.tick, last(kept, 1000));
    assert.equal(formula(six), 'machine.ram[0x5] - 1');
    // The -1 is the byte 255 of the program.
    assert.deepEqual(six.writes[0].formula.flatMap((p) => (p.from ?? []).map((c) => cellName(d, c))), ['machine.rom[0xD]']);
    const five = lastChange(r, six.writes[0].formula.find((p) => p.cell)!.cell ? at(5) : [], tier, six.tick)!;
    assert.equal(five.tick, last(held, six.tick));
    assert.equal(formula(five), 'machine.ram[0x5] + 3');
    assert.equal(five.writes[0].now, BigInt(held[five.tick]));
    assert.equal(lastChange(r, at(77), tier), null);
    assert.deepEqual([s.hash(), s.log.length, s.tick], [hash, log, 1000]);
  }
});

test('a change of one byte that stops a value changing does so in the program that is changed', () => {
  const { s, at } = toy(closures);
  const r = new Rewind(s, 1 << 20);
  for (let k = 0; k < 10; k++) { s.run(100); r.capture(); }
  const change = lastChange(r, at(5), closures)!;
  const stops = stopsOf(r, at(5), change, closures);
  assert.ok(stops.length > 0);
  for (const x of stops) {
    assert.ok(x.kept);
    assert.equal(PROGRAM[x.cell.index], x.was);
    const changed = toy(closures, PROGRAM.map((b, i) => (i === x.cell.index ? x.now : b)));
    changed.s.run(200);
    const settled = changed.s.machine.memValue(at(5)[0].slot, 5);
    changed.s.run(800);
    assert.equal(changed.s.machine.memValue(at(5)[0].slot, 5), settled, `byte ${x.cell.index}: ${x.was} to ${x.now}`);
  }
});

test('8-Bit Table Tennis on the NES: the score is told as one more than it was, and a byte found in the cartridge stops it for a whole game', async () => {
  const nes = machineDesign('nes', 'nes');
  const rom = await tableTennisRom();
  const SCORE = 0x17;
  let r: Rewind | null = null;
  const s = playTableTennis(nes, rom, 960, (x, frame) => {
    if (frame === 840) r = new Rewind(x, 64 << 20);
    else if (frame % 6 === 0) r?.capture();
  });
  const slot = s.machine.memSlot('ram');
  const hash = s.hash();
  const score = [{ slot, index: SCORE }];
  const change = lastChange(r!, score, wasm)!;
  assert.equal(formula(change), 'machine.ram[0x17] + 1');
  assert.equal(change.now[0], change.was[0] + 1n);
  const [stop] = stopsOf(r!, score, change, wasm, 1, 4000);
  assert.equal(s.hash(), hash);
  assert.equal(cellName(nes, stop.cell).split('[')[0], 'machine.cart.file');
  assert.equal(rom[stop.cell.index], stop.was);
  let highest = 0n;
  playTableTennis(nes, rom.map((b, i) => (i === stop.cell.index ? stop.now : b)), 960, (x) => {
    const now = x.machine.memValue(slot, SCORE);
    if (now > highest) highest = now;
  });
  assert.equal(highest, 0n);
});
