// Rules (src/syntax.ts, rules): what rules beside a machine's own mean, on every tier; the places that they name; mods
// that hold them (src/mod.ts); and rules on a published game, whose own code goes on running under them.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { applyMod, carryState, checkMod, compose, DescriptionError, elaborate, encodeState, fingerprint, formatRoot, MOD_FORMAT, parseMod, parseRoot, placeValue, RULES_FILE, Session, setPlace, stateHash, withRules, type Design, type Mod, type Source } from '../src/index.ts';
import type { Found } from '../src/index.ts';
import { bitsOf, emptyRules, nameFrom, namedIn, numberOf, withHeld, withoutPlace, withPlace } from '../web/rules.ts';
import { interpreter } from '../src/interpret.ts';
import { closures } from '../src/closure.ts';
import { compiled } from '../src/compile.ts';
import { wasm, wasmSupport } from '../src/wasm.ts';
import { roots } from '../web/roots.ts';
import { machineDesign, machineSources } from './load.ts';
import { playTableTennis, tableTennisRom } from './table-tennis.ts';

// A machine that counts its ticks, and in every fourth tick (f) shows them.
const MACHINE: Source = { file: 'counter.ugm', text: `
component part { in go: u1; reg seen: u8 = 200; tick { if go == 1 { seen = seen + 1; } } }
component counter(STEP: u8 = 1) {
  mem ram: u8[16];
  reg n: u8;
  wire f: u1;
  inst p: part;
  comb { f = n[1:0] == 3; p.go = f; }
  tick { n = n + 1; ram[2] = ram[2] + STEP; }
}
component counter_by_two = counter(STEP = 2);
` };

const ruled = (text: string, root = 'counter'): Design => {
  const w = withRules([MACHINE], root, text);
  return elaborate(w.sources, w.root);
};
const refuses = (text: string, why: RegExp, root = 'counter'): void => assert.throws(() => ruled(text, root), (e) => e instanceof DescriptionError && why.test(e.message), text);
const after = (d: Design, ticks: number): Session => {
  const s = new Session(d);
  s.run(ticks);
  return s;
};
const ram = (s: Session, i: number): number => Number(s.machine.memValue(s.machine.memSlot('ram'), i));

test('rules run only in the ticks they name, after the machine\'s own, and read and write its state', () => {
  const d = ruled(`rules r {
    machine counter;
    at machine.f;
    place shown = machine.ram[2];
    reg turns: u8;
    reg was: u8;
    reg n: u8;
    tick { turns = turns + 1; was = shown; n = machine.n; shown = 100; machine.p.seen = 7; }
  }`);
  const s = after(d, 3);
  assert.deepEqual([ram(s, 2), s.machine.reg('r.turns'), s.machine.reg('p.seen')], [3, 0n, 200n]);
  s.run(1);
  // The fourth tick is one of f's: the machine's own tick has counted it before the rules read the count.
  assert.deepEqual([s.machine.reg('r.was'), s.machine.reg('r.n'), ram(s, 2), s.machine.reg('r.turns'), s.machine.reg('p.seen')], [4n, 4n, 100, 1n, 7n]);
  s.run(4);
  assert.deepEqual([s.machine.reg('r.was'), ram(s, 2), s.machine.reg('r.turns')], [104n, 100, 2n]);
});

test('a machine without rules is the same as before, and a root with rules adds only what the rules keep', () => {
  const plain = elaborate([MACHINE], 'counter');
  const idle = ruled('rules r { machine counter; at machine.f; reg own: u4; tick { own = own + 1; } }');
  assert.equal(plain.places, undefined);
  assert.deepEqual(idle.regs.filter((r) => !r.path.startsWith('r.')), plain.regs);
  assert.deepEqual(idle.mems, plain.mems);
  const a = after(plain, 50);
  const b = after(idle, 50);
  for (const r of plain.regs) assert.equal(a.machine.reg(r.path), b.machine.reg(r.path));
});

test('"when" narrows the ticks; rules of a model\'s component run on the model; several rules run in the order named', () => {
  const some = after(ruled('rules r { machine counter; at machine.f when machine.n[2] == 1; reg k: u8; tick { k = k + 1; } }'), 32);
  assert.equal(some.machine.reg('r.k'), 4n);
  const model = after(ruled('rules r { machine counter; at machine.f; reg k: u8; tick { k = machine.ram[2]; } }', 'counter_by_two'), 4);
  assert.equal(model.machine.reg('r.k'), 8n);
  const text = 'rules a { machine counter; at machine.f; tick { machine.ram[9] = 1; } } rules b { machine counter; at machine.f; tick { machine.ram[9] = machine.ram[9] * 2 + 1; } }';
  assert.equal(ram(after(ruled(text), 4), 9), 3);
  assert.equal(ram(after(elaborate([MACHINE, { file: RULES_FILE, text }], 'counter with b, a'), 4), 9), 1);
});

test('a place reads and writes elements together, bits of one, and an element that the state picks', () => {
  const d = ruled(`rules r {
    machine counter;
    at machine.f;
    place score = cat(machine.ram[5], machine.ram[4]);
    place high = machine.ram[6][7:4];
    place picked = machine.ram[machine.ram[2]];
    place both = cat(high, score);
    proc add(by: u16) { score = score + by; }
    tick { add(300); high = 4'hA; high[0] = 1; picked = 77; }
  }`);
  const s = after(d, 4);
  // picked is element 4, whose number is what ram[2] holds then; the assignment comes last.
  assert.deepEqual([ram(s, 5), ram(s, 4), ram(s, 6)], [1, 77, 0xb0]);
  const place = (name: string) => d.places!.find((p) => p.name === name)!;
  assert.deepEqual(d.places!.map((p) => [p.name, p.width]), [['score', 16], ['high', 4], ['picked', 8], ['both', 20]]);
  assert.equal(placeValue(s.machine, place('score')), BigInt(256 + 77));
  assert.equal(placeValue(s.machine, place('both')), 0xb014dn);
  setPlace(s.machine, place('both'), 0x31234n);
  assert.deepEqual([ram(s, 6), ram(s, 5), ram(s, 4)], [0x30, 0x12, 0x34]);
  assert.throws(() => setPlace(s.machine, place('high'), 16n), /does not fit in the 4 bits/);
  s.machine.setMemValue(s.machine.memSlot('ram'), 2, 200n);
  assert.equal(placeValue(s.machine, place('picked')), 0n); // past the memory's end, as in the language
});

test('an assignment to several places works out its value once, before it writes any', () => {
  const s = after(ruled(`rules r { machine counter; at machine.f; place swapped = cat(machine.ram[0], machine.ram[1]);
    reg first: u1 = 1;
    tick { if first == 1 { machine.ram[0] = 1; machine.ram[1] = 2; first = 0; } swapped = cat(machine.ram[1], machine.ram[0]); } }`), 4);
  assert.deepEqual([ram(s, 0), ram(s, 1)], [2, 1]);
});

test('rules whose meaning is not determined, or that reach outside the machine, are refused where they are written', () => {
  const rules = (body: string, head = 'machine counter; at machine.f;') => `rules r { ${head} ${body} }`;
  refuses(rules('', 'machine other; at machine.f;'), /^rules\.ugm:1:\d+: the rules "r" are for the machine "other", not for "counter"/);
  refuses(rules('', 'machine counter; at machine.n;'), /not "machine\." and the path of a u1 signal/);
  refuses(rules('', 'machine counter; at f;'), /not "machine\." and the path of a u1 signal/);
  refuses(rules('tick { machine.nothing = 1; }'), /the machine has no register, memory or signal "nothing"/);
  refuses(rules('tick { machine.f = 1; }'), /a signal cannot be assigned/);
  refuses(rules('tick { machine.ram = 1; }'), /this is a memory; index it/);
  refuses(rules('place a = b; place b = a;'), /named in terms of itself/);
  refuses(rules('place a = machine.n + 1;'), /cannot assign to this|cannot be assigned/);
  refuses(rules('place a = machine.ram[f(1)]; fn f(x: u1) -> u1 { return x; }'), /places do not call functions/);
  refuses(rules('place a = machine.n; reg a: u8;'), /"a" is already declared/);
  refuses(rules('place a = machine.n; tick { let a = 1\'d1; }'), /"a" is already declared/);
  refuses(rules('reg machine: u8;'), /"machine" names the machine/);
  refuses(rules('in x: u8;'), /rules have no ports and no host declarations/);
  refuses(rules('host clock main(ticks = 5);'), /rules have no ports and no host declarations/);
  refuses(rules('place s = cat(machine.ram[1], machine.ram[0]); tick { s[3:0] = 1; }'), /more than one place; assign the whole of it/);
  refuses('rules p { machine counter; at machine.f; }', /"p" is already the name of a part of the machine/);
  // A place sees none of the locals of its use.
  refuses(rules('place a = machine.ram[i]; tick { for i: u4 in 0..2 { a = 1; } }'), /unknown name "i"/);
  assert.throws(() => elaborate([MACHINE], 'counter with r'), /no rules named "r"/);
});

test('a root\'s name gives its rules after its parameters, and rules are no root of their own', () => {
  for (const root of ['a', 'a(P = 1, Q = 2)', 'a with r', 'a(P = 1) with r, q']) {
    const { name, params, rules } = parseRoot(root);
    assert.equal(formatRoot(name, params, rules), root);
  }
  assert.throws(() => parseRoot('a with'), /is not a root/);
  assert.deepEqual(roots([MACHINE, { file: RULES_FILE, text: 'rules r { machine counter; at machine.f; }' }]), ['counter_by_two']);
});

test('every tier runs rules as the reference interpreter does, and the state of a machine carries over when its rules change', () => {
  const text = `rules r {
    machine counter;
    at machine.f when machine.n > 20;
    place score = cat(machine.ram[5], machine.ram[4]);
    mem log: u8[8];
    reg at: u3;
    const BONUS: u16[3] = [1, 300, 5000];
    proc keep(v: u8) { log[at] = v; at = at + 1; }
    tick {
      for i: u2 in 0..3 { if machine.n[2:1] == i { score = score + BONUS[i]; } }
      if score > 9000 { score = 0; keep(machine.n); return; }
      machine.p.seen = machine.p.seen ^ 0x55;
    }
  }`;
  const d = ruled(text);
  assert.equal(wasmSupport(d), null);
  const want = after(d, 500);
  assert.notEqual(want.machine.reg('r.at'), 0n);
  for (const tier of [closures, compiled, wasm]) {
    const s = new Session(d, tier);
    s.run(500);
    assert.equal(s.hash(), want.hash());
  }
  const plain = elaborate([MACHINE], 'counter');
  const on = new Session(plain, wasm);
  const carried = carryState(d, encodeState(want.machine), on.machine);
  assert.deepEqual(carried.sort(), [...plain.regs, ...plain.mems].map((x) => x.path).sort());
  assert.equal(ram(on, 4), ram(want, 4));
  const back = interpreter(d);
  carryState(d, encodeState(want.machine), back);
  assert.equal(stateHash(back), want.hash());
});

test('a mod holds rules as text: it is validated, composes, and may repeat no content of the game in a table or a number', () => {
  const rules = 'rules r { machine counter; at machine.f; tick { machine.ram[1] = 3; } }';
  const none = { machine: 'counter', root: 'counter', content: {}, lenses: [] };
  const game = Uint8Array.from({ length: 64 }, (_, i) => (i * 37 + 11) & 0xff);
  const base = new Map([['memory:ram', game]]);
  const mod = (text: string): Mod => ({ format: MOD_FORMAT, machine: 'counter', base: { 'memory:ram': '0'.repeat(64) }, edits: [], rules: text });
  const named = (text: string): Mod => ({ ...mod(text), base: {} });
  assert.deepEqual(parseMod(JSON.parse(JSON.stringify(mod(rules)))), mod(rules));
  assert.throws(() => parseMod({ ...mod(rules), rules: 'component c { }' }), /rules declares no rules/);
  assert.throws(() => parseMod({ ...mod(rules), rules: 'rules {' }), /rules\.ugm:1:7/);
  assert.throws(() => parseMod({ ...mod(rules), rules: 5 }), /rules is not a text/);
  assert.throws(() => applyMod(mod(rules), base, none), /not the content this mod was made for/);
  assert.equal(compose(named(rules), named(rules.replace('rules r', 'rules q'))).rules!.match(/rules \w/g)!.length, 2);
  assert.equal('rules' in compose({ ...named(rules), rules: undefined }, { ...named(rules), rules: undefined }), false);

  const of = (text: string): string[] => {
    const m = mod(text);
    m.base['memory:ram'] = fingerprint(game);
    return checkMod(m, base, none);
  };
  const table = (values: Iterable<number | string>, type = 'u8') => `rules r { machine counter; at machine.f; const T: ${type}[${[...values].length}] = [${[...values].join(', ')}]; }`;
  assert.deepEqual(of(rules), []);
  assert.deepEqual(of(table([1, 2, 3, 4, 5, 6, 7, 8, 9])), []);
  assert.match(of(table(game.subarray(8, 16))).join(), /repeat 8 bytes of base content in the table "T"/);
  const words = Array.from({ length: 4 }, (_, i) => game[20 + 2 * i] | (game[21 + 2 * i] << 8));
  assert.match(of(table(words, 'u16')).join(), /in the table "T"/);
  const whole = game.subarray(0, 8).reduce((v, b) => (v << 8n) | BigInt(b), 0n);
  assert.match(of(`rules r { machine counter; at machine.f; reg x: u64 = ${whole}; }`).join(), /in the number/);
});

test('on a published NES game, rules change play as they say, and the game goes on by its own rules', async () => {
  const rom = await tableTennisRom();
  const plain = playTableTennis(machineDesign('nes', 'nes'), rom, 1300);
  // The game keeps player 1's score in the byte at 0x17 (machines/tabletennis/link.ugm).
  const w = withRules(machineSources('nes'), 'nes', `rules no_points_for_player_1 {
    machine nes;
    at machine.tv.frame;
    place score = machine.ram[0x17];
    reg taken: u8;
    tick { if score != 0 { taken = taken + score; score = 0; } }
  }`);
  const changed = playTableTennis(elaborate(w.sources, w.root), rom, 1300);
  assert.equal(ram(plain, 0x17), 2);
  assert.equal(ram(changed, 0x17), 0);
  assert.equal(changed.machine.reg('no_points_for_player_1.taken'), 2n);
});

test('the page\'s tools name, hold and let go of a number by changing only their own lines of the rules', () => {
  const empty = emptyRules('counter', 'f');
  const score: Found = { path: 'ram', index: 4, width: 8, form: { kind: 'digits', parts: 3, low: false }, value: 407 };
  const lives: Found = { path: 'lives', index: null, width: 4, form: { kind: 'number', parts: 1, low: true }, value: 3 };
  const named = withPlace(withPlace(empty, 'score', score), 'lives', lives);
  assert.match(named, /\n  place score = cat\(machine\.ram\[0x4\], machine\.ram\[0x5\], machine\.ram\[0x6\]\); \/\/ a decimal digit in each element\n  place lives = machine\.lives;\n\n  tick \{\n/);
  assert.deepEqual(namedIn(named), [{ name: 'score', at: 'cat(machine.ram[0x4], machine.ram[0x5], machine.ram[0x6])', parts: 3, kind: 'digits', held: false }, { name: 'lives', at: 'machine.lives', parts: 1, kind: 'number', held: false }]);
  const [n] = namedIn(named);
  assert.equal(bitsOf(n, 24, 407), 0x040007n);
  assert.equal(numberOf(n, 24, 0x040007n), 407);
  const held = withHeld(withHeld(named, 'score', 0x040007n, 'digits'), 'lives', 9n);
  assert.deepEqual(namedIn(held).map((x) => x.held), [true, true]);
  assert.match(held, /\n    score = 0x40007; \/\/ held\n/);
  // A line that the person wrote is not the tools' to change, also when it sets the same number.
  const written = held.replace('  tick {\n', '  tick {\n    if lives < 3 { lives = 3; }\n');
  assert.equal(withHeld(withHeld(written, 'lives', 5n), 'lives', null), withHeld(written, 'lives', null));
  assert.match(withoutPlace(written, 'score'), /if lives < 3 \{ lives = 3; \}/);
  assert.equal(withoutPlace(withoutPlace(held, 'lives'), 'score'), empty);
  assert.equal(nameFrom(' Player 1’s Lives! '), 'player_1_s_lives');
  assert.equal(nameFrom('2nd score'), 'n_2nd_score');
  assert.equal(nameFrom('!'), '');
  // What the tools write is rules that the machine takes.
  const counter: Source = { file: 'counter.ugm', text: 'component counter { mem ram: u8[8]; reg lives: u4 = 3; wire f: u1; comb { f = 1; } tick { ram[0] = ram[0] + 1; } }' };
  const w = withRules([counter], 'counter', held);
  const s = new Session(elaborate(w.sources, w.root));
  s.run(2);
  assert.equal(s.machine.regValue(s.machine.regSlot('lives')), 9n);
  assert.deepEqual([4, 5, 6].map((i) => s.machine.memValue(s.machine.memSlot('ram'), i)), [4n, 0n, 7n]);
});
