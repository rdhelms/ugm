// The rule by which a machine computes a number (src/logic.ts): that the marks beside a machine leave it as it is
// (src/marks.ts), that rules are found, right and in few words, on a small game described in UGM and on a published NES
// game, that they are right in play that they were not learned from, and that a case of one can be changed (web/rules.ts).

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { applied, cellsOfPlace, elaborate, logicOf, Rewind, Session, textOfRule, Turns, withRules, type Cell, type Design, type Logic, type Rule, type RuleText, type Tier } from '../src/index.ts';
import { closures } from '../src/closure.ts';
import { interpreter } from '../src/interpret.ts';
import { wasm } from '../src/wasm.ts';
import { withMarks } from '../src/marks.ts';
import { evaluate, type Tables } from '../src/plain.ts';
import { INPUT, type Node } from '../src/trace.ts';
import { big } from '../src/values.ts';
import { emptyRules, withCase, withPlace, type Reading } from '../web/rules.ts';
import { machineDesign } from './load.ts';
import { Random, randomDescription } from './random.ts';
import { playTableTennis, tableTennisRom } from './table-tennis.ts';

const LONG = 60000; // more time than any search here takes, so that none is cut short

const lived = (rewind: Rewind, tier: Tier, most: number): Turns => {
  const turns = new Turns(rewind, tier, most);
  for (const _ of turns.live());
  return turns;
};

const ruleOf = (turns: Turns, cells: Cell[]): Logic => {
  const steps = logicOf(turns, cells, { ms: LONG });
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
};

// In how many of some turns a rule gives what the number became.
function right(turns: Turns, cell: Cell, rule: Rule): number {
  const tables: Tables = { table: (t, i) => turns.design.tables[t].values[i] ?? 0n, mem: turns.contents };
  let n = 0;
  for (let turn = 0; turn < turns.count; turn++) {
    const of = (x: Node) => evaluate(x, (k) => turns.at(turn, cellOf(k)), tables);
    const x = applied(rule, (c) => big(of(c)) === 1n);
    if (x && of(x) === turns.at(turn + 1, cell)) n++;
  }
  return n;
}
const cellOf = (k: number): Cell => (k < 0 ? { slot: -1 - k, index: INPUT } : k < 2 ** 32 ? { slot: k, index: -1 } : { slot: Math.floor(k / 2 ** 32) - 1, index: k % 2 ** 32 });

const written = (r: RuleText): string => (r.k === 'is' ? String(r.value) : `[${r.cond} ? ${written(r.then)} : ${written(r.else)}]`);
const cases = (r: RuleText): number => (r.k === 'is' ? 1 : cases(r.then) + cases(r.else));

test('a machine with marks goes on as the machine without them', () => {
  for (let seed = 1; seed <= 25; seed++) {
    const { text, root } = randomDescription(seed);
    const d = elaborate([{ file: 'random.ugm', text }], root);
    const marked = withMarks(d);
    const [a, b] = [interpreter(d), interpreter(marked.design)];
    const random = new Random(seed);
    d.regs.forEach((_, i) => b.setRegValue(marked.reg(i), BigInt(random.int(2))));
    for (let k = 0; k < 40; k++) {
      for (const slot of d.host.inputs) {
        const v = random.value(d.signals[slot].width);
        a.setSignalValue(slot, v);
        b.setSignalValue(slot, v);
        b.setSignalValue(marked.input(slot), BigInt(random.int(2)));
      }
      a.run(1, [], () => false);
      b.run(1, [], () => false);
      d.regs.forEach((r, i) => assert.equal(b.regValue(i), a.regValue(i), `seed ${seed}, tick ${k}, ${r.path}`));
      d.mems.forEach((m, i) => { for (let j = 0; j < Math.min(m.size, 64); j++) assert.equal(b.memValue(i, j), a.memValue(i, j), `seed ${seed}, tick ${k}, ${m.path}[${j}]`); });
    }
  }
});

// A game of one step a picture: a ball that moves by a speed of two bytes, falls faster and faster, slower while button 0
// is held, and bounces off the ground at 200, where it is counted.
const BALL = `component ball {
  in buttons: u8;
  mem ram: u8[16];
  mem fb: u24[4];
  reg t: u5;
  wire frame: u1;
  wire speed: u16;
  host clock main(ticks = 1920);
  host video screen(memory = fb, width = 2, height = 2, frame = frame);
  host pad player(input = buttons, left = 1, right = 2, buttons = [0], labels = ["A"]);
  comb { frame = t == 31; speed = cat(ram[3], ram[4]) + (buttons[0] == 1 ? 16'd8 : 16'd40); }
  tick {
    t = t + 1;
    if t == 3 { ram[3] = speed[15:8]; ram[4] = speed[7:0]; }
    if t == 5 { ram[1] = ram[1] + ram[3]; }
    if t == 7 && ram[1] >= 200 {
      ram[1] = 10;
      ram[3] = 0;
      ram[5] = ram[5] == 9 ? 0 : ram[5] + 1;
    }
  }
}`;
const FRAME = 32;
const ballAt = (d: Design, i: number): Cell => ({ slot: d.mems.findIndex((m) => m.path === 'ram'), index: i });

function playBall(d: Design, frames: number, seed: number): { session: Session; rewind: Rewind } {
  const session = new Session(d, closures);
  const rewind = new Rewind(session, 1 << 22);
  const random = new Random(seed);
  for (let f = 0; f < frames; f++) {
    if (f % 7 === 0) session.setInput('buttons', BigInt(random.int(2)));
    session.run(FRAME);
    if (f % 20 === 0) rewind.capture();
  }
  return { session, rewind };
}

test('the rules of a small game are found as it was written, and are right in play that they were not learned from', () => {
  const d = elaborate([{ file: 'ball.ugm', text: BALL }], 'ball');
  const turns = lived(playBall(d, 500, 1).rewind, closures, 400);
  const other = lived(playBall(d, 500, 2).rewind, closures, 400);
  assert.ok(turns.count >= 390);
  const names = [{ name: 'y', cells: [ballAt(d, 1)] }, { name: 'speed', cells: [ballAt(d, 3), ballAt(d, 4)] }, { name: 'count', cells: [ballAt(d, 5)] }];
  const rules = names.map(({ name, cells }) => {
    const { rule, right: n, trials } = ruleOf(turns, cells);
    assert.ok(rule && n === turns.count && trials >= 300, `${name} was found`);
    if (cells.length === 1) assert.equal(right(other, cells[0], rule), other.count, `${name} is right in other play`);
    return textOfRule(d, rule, names);
  });
  for (const r of rules) assert.ok(cases(r) <= 8, written(r));
  assert.match(written(rules[1]), /speed \+ \(machine\.buttons\[0\] == 1 \? 16'd8 : 16'd40\)/);
  assert.match(written(rules[2]), /count \+ 1\b/);
});

test('a case of a rule that is changed is changed in the running game, and no other', () => {
  const d = elaborate([{ file: 'ball.ugm', text: BALL }], 'ball');
  const turns = lived(playBall(d, 500, 1).rewind, closures, 400);
  const cell = ballAt(d, 5);
  const names = [{ name: 'count', cells: [cell] }];
  let text = withPlace(emptyRules('ball', 'frame'), 'count', { path: 'ram', index: 5, width: 8, form: { kind: 'number', parts: 1, low: true }, value: 0 });
  const plain = text;
  const reads: Reading[] = [{ text: 'count', width: 8, control: false }, ...[1, 3, 4].map((i) => ({ text: `machine.ram[0x${i}]`, width: 8, control: false })), { text: 'machine.buttons', width: 8, control: true }];
  // Where the game adds 1, it is to add 3.
  const changes: string[][] = [];
  const walk = (r: RuleText, conds: string[]): void => {
    if (r.k === 'if') { walk(r.then, [...conds, r.cond]); walk(r.else, [...conds, `!(${r.cond})`]); return; }
    if (r.value === 'count + 1') changes.push(conds);
  };
  walk(textOfRule(d, ruleOf(turns, [cell]).rule!, names), []);
  assert.ok(changes.length > 0);
  for (const conds of changes) text = withCase(text, 'count', conds, 'count + 3', reads);
  const w = withRules([{ file: 'ball.ugm', text: BALL }], 'ball', text);
  const ruled = elaborate(w.sources, w.root);
  assert.deepEqual(cellsOfPlace(closures(ruled), ruled.places![0]), [cell]);
  const steps = (design: Design): number[] => {
    const t = lived(playBall(design, 500, 3).rewind, closures, 400);
    return Array.from({ length: t.count }, (_, k) => Number(t.at(k + 1, cell)) - Number(t.at(k, cell))).filter((n) => n !== 0);
  };
  assert.ok(steps(d).every((n) => n === 1 || n === -9));
  const now = steps(ruled);
  assert.ok(now.length > 3 && now.every((n) => n === 3 || n === -9), String(now));
  for (const conds of changes) text = withCase(text, 'count', conds, null, reads);
  assert.equal(text, plain);
});

test('8-Bit Table Tennis: the rules of the ball\'s column and of a player\'s place are found on the NES, and are right in the play that comes after', async () => {
  const nes = machineDesign('nes', 'nes');
  const rom = await tableTennisRom();
  // (By then a point has been won and lost, and a new ball served.)
  const [from, to, end] = [700, 1150, 1450];
  let rewind: Rewind | null = null;
  let turns: Turns | null = null;
  playTableTennis(nes, rom, end, (s, frame) => {
    if (frame === from || frame === to) rewind = new Rewind(s, 2 ** 28);
    else if (frame % 30 === 0) rewind?.capture();
    if (frame === to - 1) turns = lived(rewind!, wasm, to - from);
  });
  const later = lived(rewind!, wasm, end - to);
  for (const [name, at] of [['the ball', 0x12], ['the player', 0x10]] as const) {
    const cell = { slot: nes.mems.findIndex((m) => m.path === 'ram'), index: at };
    const { rule, right: n, trials } = ruleOf(turns!, [cell]);
    assert.ok(rule && trials >= 300 && n === turns!.count, `the rule of ${name} was found`);
    const text = textOfRule(nes, rule);
    assert.ok(cases(text) <= 32, written(text));
    const good = right(later, cell, rule);
    assert.ok(good >= later.count * 0.98, `${name}: right in ${good} of ${later.count}: ${written(text)}`);
  }
});
