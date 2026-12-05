// Reruns the tests of Daniel Balsom's Arduino8253 (https://github.com/dbalsom/arduino_8253) on the 8253
// (machines/i8253, root i8253). Arduino8253 is an Arduino sketch that drives a real 8253's pins: it writes its
// ports, pulses its clock, sets the gate of counter 2 and reads the counters and the outputs. Its test functions
// (sketches/validate/tests.cpp) do the same to counter 2 of the chip and to the publisher's own emulator of it side by
// side. Where a test states the value that a counter or an output must have, the value is written into the test:
// test_counters_exact(c, access, value) reads counter c and requires `value` of both the chip and the emulator, and
// test_output(c, state) requires `state` of the chip's output c and of the emulator's. Those stated values are the
// expected results that this check compares with. A step that compares the chip only with the emulator, giving no
// value of its own (test_counters, v_compare_counters, v_compare_output, and comparisons with emu's readings), is
// done here for its effect on the chip (a read moves the counter's byte order) and judges nothing.
//
// The sketch's files are fetched at test time at a fixed revision and never committed: tests.cpp, the headers whose
// constants it uses (arduino_8253.h, validate.h, pit_emulator.h) and validate.ino, which sets the chip's model. The
// test functions are interpreted here, statement by statement, with the meaning that the sketch's own functions give
// each call (validate.ino, arduino_8253.cpp): v_set_mode writes the control word that build_command_byte makes,
// v_write_counter writes the count's bytes in the order of its access, v_latch writes a latch command, v_ticks(n) gives
// n clock pulses, v_set_gate sets the gate of counter 2 (the only gate the sketch drives), and pit_read_counter reads
// the counter's bytes in the order of its access. Each pin that the sketch sets is held for one tick of the description
// (one clock of the bus) before the next step, as a write or a read is. pit_reset starts a new machine (the 8253 has no
// reset pin; a description's power-on state stands for the state that the publisher's reset gave), whose gate pins
// keep the levels the sketch drives. delay passes no clock.
//
// A branch whose condition is unknown (a comparison that only the publisher's chip decides) is not taken, and reading
// past it refuses any call in it that would act on the chip, so the path through each test never depends on it.
//
// The units are the test functions that state at least one expected value; each stated value is one case. A test
// function whose statements this interpreter does not know fails the check with an error rather than being skipped.

import { elaborate, type Source } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';

export const REVISION = '4bac7fa00e10f958d5232861f6be68be44fbd3b2';
const SKETCH = `https://raw.githubusercontent.com/dbalsom/arduino_8253/${REVISION}/sketches/validate`;
const FILES = ['machines/i8253/i8253.ugm'];

// ----- the chip, driven at its pins --------------------------------------------------------------------------------

class Chip {
  private s!: Session;
  private gates = 0; // the sketch sets its pins low before its tests
  private sources: Source[];
  constructor(sources: Source[]) {
    this.sources = sources;
    this.reset();
  }
  // A new machine; the gate pins keep the levels that the sketch drives.
  reset(): void {
    this.s = new Session(elaborate(this.sources, 'i8253'));
    this.s.setInput('gate', BigInt(this.gates));
    this.s.run(1);
  }
  private signal(name: string): number {
    this.s.machine.settle();
    return Number(this.s.machine.signal(name));
  }
  write(port: number, byte: number): void {
    this.s.setInput('a', BigInt(port));
    this.s.setInput('din', BigInt(byte & 0xff));
    this.s.setInput('wr', 1n);
    this.s.run(1);
    this.s.setInput('wr', 0n);
    this.s.run(1);
  }
  read(port: number): number {
    this.s.setInput('a', BigInt(port));
    this.s.setInput('rd', 1n);
    const v = this.signal('dout');
    this.s.run(1);
    this.s.setInput('rd', 0n);
    this.s.run(1);
    return v;
  }
  gate(c: number, high: boolean): void {
    this.gates = high ? this.gates | (1 << c) : this.gates & ~(1 << c);
    this.s.setInput('gate', BigInt(this.gates));
    this.s.run(1);
  }
  // One pulse of the clock, which the sketch gives all three counters.
  tick(): void {
    this.s.setInput('clk', 7n);
    this.s.run(1);
    this.s.setInput('clk', 0n);
  }
  output(c: number): boolean {
    return ((this.signal('outs') >> c) & 1) === 1;
  }
}

// ----- the subset of C++ that the tests are written in -------------------------------------------------------------

type Token = { kind: 'id' | 'num' | 'str' | 'punct'; text: string };

export function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  const re = /\s+|\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|0[xX][0-9a-fA-F]+|\d+|[A-Za-z_]\w*|==|!=|&&|\|\||<<|>>|<=|>=|->|[{}()\[\];,.!=&|+\-*/<>~?:#%^]/y;
  let at = 0;
  while (at < source.length) {
    re.lastIndex = at;
    const m = re.exec(source);
    if (!m) throw new Error(`tests.cpp: no token at "${source.slice(at, at + 20)}"`);
    at = re.lastIndex;
    const t = m[0];
    if (/^\s/.test(t) || t.startsWith('/*') || t.startsWith('//')) continue;
    if (t.startsWith('"') || t.startsWith("'")) tokens.push({ kind: 'str', text: t });
    else if (/^\d/.test(t)) tokens.push({ kind: 'num', text: t });
    else if (/^[A-Za-z_]/.test(t)) tokens.push({ kind: 'id', text: t });
    else tokens.push({ kind: 'punct', text: t });
  }
  return tokens;
}

// The constants that the headers define: #define NAME number, and the members of each enum, numbered as C numbers
// them.
export function constants(...headers: string[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const h of headers) {
    const text = h.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    for (const m of text.matchAll(/^\s*#define\s+(\w+)\s+(0[xX][0-9a-fA-F]+|\d+)\s*$/gm)) out.set(m[1], Number(m[2]));
    for (const m of text.matchAll(/enum\s*\w*\s*\{([^}]*)\}/g)) {
      let next = 0;
      for (const part of m[1].split(',').map((p) => p.trim()).filter((p) => p !== '')) {
        const [name, value] = part.split('=').map((p) => p.trim());
        next = value !== undefined ? Number(value) : next;
        out.set(name, next++);
      }
    }
  }
  return out;
}

// The body of each function `bool name() { ... }`, as its tokens.
export function functions(tokens: Token[]): Map<string, Token[]> {
  const out = new Map<string, Token[]>();
  for (let i = 0; i + 4 < tokens.length; i++) {
    if (tokens[i].text !== 'bool' || tokens[i + 1].kind !== 'id' || tokens[i + 2].text !== '(' || tokens[i + 3].text !== ')' || tokens[i + 4].text !== '{') continue;
    let depth = 0;
    let j = i + 4;
    for (; j < tokens.length; j++) {
      if (tokens[j].text === '{') depth++;
      if (tokens[j].text === '}' && --depth === 0) break;
    }
    out.set(tokens[i + 1].text, tokens.slice(i + 5, j));
    i = j;
  }
  return out;
}

// A value: a number, or unknown (what the publisher's emulator, or a comparison with the chip that states no value,
// would give).
type Value = number | null;
class Stop {
  value: Value;
  constructor(value: Value) { this.value = value; }
}

// One case: a value that a test states, and whether the description gave it.
type Case = { passed: boolean; failure: string };

class Interpreter {
  private at = 0;
  private vars = new Map<string, Value>();
  readonly cases: Case[] = [];
  private tokens: Token[];
  private known: Map<string, number>;
  private chip: Chip;
  private where: string;
  constructor(tokens: Token[], known: Map<string, number>, chip: Chip, where: string) {
    this.tokens = tokens;
    this.known = known;
    this.chip = chip;
    this.where = where;
  }

  private peek(k = 0): string { return this.tokens[this.at + k]?.text ?? ''; }
  private next(): Token {
    const t = this.tokens[this.at++];
    if (!t) throw new Error(`${this.where}: the function ends early`);
    return t;
  }
  private expect(text: string): void {
    const t = this.next();
    if (t.text !== text) throw new Error(`${this.where}: "${text}" expected, "${t.text}" found`);
  }
  private fail(what: string): never { throw new Error(`${this.where}: ${what} is not known to this interpreter`); }

  run(): void {
    try {
      while (this.at < this.tokens.length) this.statement(true);
    } catch (e) {
      if (!(e instanceof Stop)) throw e;
    }
  }

  // A statement; executed when `live`, otherwise only read past, which a statement with an effect may not be.
  private statement(live: boolean): void {
    const t = this.peek();
    if (t === '{') {
      this.next();
      while (this.peek() !== '}') this.statement(live);
      this.next();
      return;
    }
    if (t === 'if') {
      this.next();
      this.expect('(');
      const cond = this.expression(live);
      this.expect(')');
      const known = cond !== null;
      this.statement(live && known && cond !== 0);
      if (this.peek() === 'else') {
        this.next();
        this.statement(live && known && cond === 0);
      }
      return;
    }
    if (t === 'return') {
      this.next();
      const v = this.peek() === ';' ? null : this.expression(live);
      this.expect(';');
      if (live) throw new Stop(v);
      return;
    }
    if (t === ';') { this.next(); return; }
    if (['u8', 'u16', 'bool', 'int', 'pit_access', 'unsigned'].includes(t)) {
      this.next();
      if (t === 'unsigned' && this.peek() === 'long') this.next();
      const name = this.next().text;
      let v: Value = 0;
      if (this.peek() === '=') {
        this.next();
        v = this.expression(live);
      }
      this.expect(';');
      if (live) this.vars.set(name, v);
      return;
    }
    if (this.tokens[this.at]?.kind === 'id' && this.peek(1) === '=') {
      const name = this.next().text;
      this.next();
      const v = this.expression(live);
      this.expect(';');
      if (live) this.vars.set(name, v);
      return;
    }
    this.expression(live);
    this.expect(';');
  }

  private expression(live: boolean): Value { return this.binary(live, 0); }

  private static readonly LEVELS = [['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '>', '<=', '>='], ['<<', '>>'], ['+', '-'], ['*', '/', '%']];

  private binary(live: boolean, level: number): Value {
    if (level === Interpreter.LEVELS.length) return this.unary(live);
    let left = this.binary(live, level + 1);
    while (Interpreter.LEVELS[level].includes(this.peek())) {
      const op = this.next().text;
      const right = this.binary(live, level + 1);
      left = left === null || right === null ? null : Interpreter.apply(op, left, right);
    }
    return left;
  }

  private static apply(op: string, a: number, b: number): number {
    switch (op) {
      case '||': return a !== 0 || b !== 0 ? 1 : 0;
      case '&&': return a !== 0 && b !== 0 ? 1 : 0;
      case '|': return a | b;
      case '^': return a ^ b;
      case '&': return a & b;
      case '==': return a === b ? 1 : 0;
      case '!=': return a !== b ? 1 : 0;
      case '<': return a < b ? 1 : 0;
      case '>': return a > b ? 1 : 0;
      case '<=': return a <= b ? 1 : 0;
      case '>=': return a >= b ? 1 : 0;
      case '<<': return a << b;
      case '>>': return a >> b;
      case '+': return a + b;
      case '-': return a - b;
      case '*': return a * b;
      case '/': return Math.trunc(a / b);
      default: return a % b;
    }
  }

  private unary(live: boolean): Value {
    const t = this.peek();
    if (t === '!') { this.next(); const v = this.unary(live); return v === null ? null : v === 0 ? 1 : 0; }
    if (t === '-') { this.next(); const v = this.unary(live); return v === null ? null : -v; }
    if (t === '~') { this.next(); const v = this.unary(live); return v === null ? null : ~v; }
    if (t === '(') {
      // A cast such as (FuzzerOp) is not used by the tests interpreted here.
      this.next();
      const v = this.expression(live);
      this.expect(')');
      return v;
    }
    return this.primary(live);
  }

  private args(live: boolean): Value[] {
    this.expect('(');
    const out: Value[] = [];
    while (this.peek() !== ')') {
      out.push(this.expression(live));
      if (this.peek() === ',') this.next();
    }
    this.next();
    return out;
  }

  private skipArgs(): void {
    this.expect('(');
    let depth = 1;
    while (depth > 0) {
      const t = this.next().text;
      if (t === '(') depth++;
      if (t === ')') depth--;
    }
  }

  private primary(live: boolean): Value {
    const t = this.next();
    if (t.kind === 'num') return Number(t.text);
    if (t.kind !== 'id') this.fail(`"${t.text}"`);
    const name = t.text;
    if (name === 'true') return 1;
    if (name === 'false') return 0;
    if (name === 'mprintf' || name === 'Serial') {
      // Printing: nothing reaches the chip. Its arguments are not evaluated.
      if (name === 'Serial') { this.expect('.'); this.next(); }
      this.skipArgs();
      return null;
    }
    if (name === 'emu') {
      // The publisher's emulator: what it gives is unknown here, and it does nothing to the chip.
      while (this.peek() === '.' || this.peek() === '[') {
        if (this.next().text === '.') {
          this.next();
          if (this.peek() === '(') this.skipArgs();
        } else {
          this.expression(false);
          this.expect(']');
        }
      }
      return null;
    }
    if (this.peek() === '(') return this.call(name, live);
    if (this.vars.has(name)) return this.vars.get(name)!;
    if (this.known.has(name)) return this.known.get(name)!;
    return this.fail(`the name ${name}`);
  }

  private call(name: string, live: boolean): Value {
    const a = this.args(live);
    const num = (k: number): number => {
      const v = a[k];
      if (v === null || v === undefined) throw new Error(`${this.where}: argument ${k + 1} of ${name} is not known`);
      return v;
    };
    const effect = (): boolean => {
      if (!live) throw new Error(`${this.where}: ${name} would act on the chip in a branch whose condition only the publisher's chip decides`);
      return true;
    };
    const access = this.known;
    const readCounter = (c: number, acc: number): number => {
      if (acc === access.get('LSB')) return this.chip.read(c);
      if (acc === access.get('MSB')) return this.chip.read(c) << 8;
      if (acc === access.get('LSBMSB')) { const lo = this.chip.read(c); return lo | (this.chip.read(c) << 8); }
      throw new Error(`${this.where}: a read with access ${acc}`);
    };
    switch (name) {
      case 'delay': return null;
      case 'pit_reset': if (effect()) this.chip.reset(); return null;
      case 'v_set_gate': if (effect() && num(0) === 2) this.chip.gate(2, num(1) !== 0); return null;
      case 'v_set_mode': {
        if (effect()) this.chip.write(3, ((num(0) & 3) << 6) | ((num(1) & 3) << 4) | ((num(2) & 7) << 1) | (num(3) & 1));
        return null;
      }
      case 'v_latch': if (effect()) this.chip.write(3, (num(0) & 3) << 6); return null;
      case 'v_write_counter': {
        if (!effect()) return null;
        const [c, acc, v] = [num(0), num(1), num(2)];
        if (acc === access.get('LSB')) this.chip.write(c, v & 0xff);
        else if (acc === access.get('MSB')) this.chip.write(c, (v >> 8) & 0xff);
        else if (acc === access.get('LSBMSB')) { this.chip.write(c, v & 0xff); this.chip.write(c, (v >> 8) & 0xff); }
        else throw new Error(`${this.where}: a write with access ${acc}`);
        return null;
      }
      case 'v_ticks': if (effect()) for (let k = 0; k < num(0); k++) this.chip.tick(); return null;
      case 'v_tick': if (effect()) this.chip.tick(); return null;
      case 'pit_read_counter': return effect() ? readCounter(num(0), num(1)) : null;
      case 'v_compare_counters':
      case 'test_counters':
        if (effect()) readCounter(num(0), num(1));
        return null;
      case 'v_compare_output': return null;
      case 'test_counters_exact': {
        if (!effect()) return null;
        const got = readCounter(num(0), num(1));
        const want = num(2) & 0xffff;
        this.cases.push({ passed: got === want, failure: `counter ${num(0)}: read ${got}, the test states ${want}` });
        return 1;
      }
      case 'test_output': {
        if (!effect()) return null;
        const got = this.chip.output(num(0));
        const want = num(1) !== 0;
        this.cases.push({ passed: got === want, failure: `output ${num(0)}: ${got ? 'high' : 'low'}, the test states ${want ? 'high' : 'low'}` });
        return 1;
      }
      default: return this.fail(`the function ${name}`);
    }
  }
}

export type SketchFiles = { tests: string; headers: string[]; validate: string };

export async function fetchSketch(env: CheckEnv): Promise<SketchFiles> {
  const text = async (f: string): Promise<string> => new TextDecoder().decode(await env.fetch(`${SKETCH}/${f}`));
  return {
    tests: await text('tests.cpp'),
    headers: await Promise.all(['arduino_8253.h', 'validate.h', 'pit_emulator.h'].map(text)),
    validate: await text('validate.ino'),
  };
}

// The units: each test function of tests.cpp that states an expected value (calls test_counters_exact or
// test_output), in the file's order.
export function units(files: SketchFiles): string[] {
  return [...functions(tokenize(files.tests))].filter(([, body]) => body.some((t) => t.text === 'test_counters_exact' || t.text === 'test_output')).map(([name]) => name);
}

export async function runSketch(env: CheckEnv, files: SketchFiles): Promise<ItemResult[]> {
  const known = constants(...files.headers);
  const model = /PitType\s+pit_type\s*=\s*(\w+)\s*;/.exec(files.validate);
  if (!model || !known.has(model[1])) throw new Error('validate.ino: no model of the chip');
  known.set('pit_type', known.get(model[1])!);
  const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
  const bodies = functions(tokenize(files.tests));
  return units(files).map((name) => {
    const chip = new Chip(sources);
    const run = new Interpreter(bodies.get(name)!, known, chip, `tests.cpp ${name}`);
    run.run();
    const failures = run.cases.filter((c) => !c.passed).map((c) => c.failure);
    return { id: name, passed: run.cases.length - failures.length, total: run.cases.length, failures };
  });
}

export const i8253Arduino: Check = {
  id: 'i8253-arduino8253',
  machine: 'i8253',
  async run(env: CheckEnv): Promise<CheckResult> {
    return { check: this.id, unit: 'test', items: await runSketch(env, await fetchSketch(env)) };
  },
};
