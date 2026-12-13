// Runs the interrupt tests of floooh/chips-test (tests/z80-int.c, MIT licence) against machines/z80. The file is
// C: each UTEST builds a program in a 64 KiB memory, then ticks a Z80 one T-state at a time, sets and clears the
// INT and NMI pins between ticks, and asserts the bus and the registers after ticks. This check reads that file at
// a fixed revision and runs each UTEST on the z80_bench machine on the closure tier, the fastest tier on it as
// measured (the other tiers agree with it by the machine's tier agreement check, checks/tiers.ts), with its
// statements interpreted as follows.
//
// - Its z80_init gives every register 0 except AF, BC, DE, HL, their alternates, IX, IY, SP and WZ, which are
//   0xFFFF; the first tick starts the first opcode fetch at address 0.
// - tick() puts 0xE0 on the data bus in an interrupt acknowledge cycle, and im0_tick() puts 0xFF (RST 38h).
// - A pin assertion after tick n names what the bus does in that T-state, in the file's own terms, and holds when
//   the description's outputs show the same:
//     pins_m1      an opcode fetch starts: m1 rises after tick n, and m1, mreq and rd are all asserted after n + 1
//     pins_m1iorq  iorq rises after tick n while m1 is asserted (interrupt acknowledge)
//     pins_mread   mreq and rd are asserted after tick n without m1
//     pins_mwrite  mreq and wr are asserted after tick n
//     pins_rfsh    rfsh rises after tick n
//     pins_none    none of the above
//   Z80_GET_DATA(pins) is the data bus after tick n: `din` while rd, or m1 and iorq, are asserted, else `data`.
// - A register assertion holds when the description's register has that value after tick n: pc, sp, a, d, e, i,
//   im, iff1, iff2, wz and its bytes wzl and wzh, and int_bits, which is NMI when an NMI is pending and INT when
//   the int input is 1. mem[a] is RAM, with a write that the bus shows after tick n already made.
// - Z80_RETI is a signal of the chips emulator that the Z80 does not have (its daisy chain decodes RETI from the
//   bus); assertions about it are not checked, and are not counted.
// - The chips emulator (chips/z80.h) makes the last writes of an instruction, those of the step that also starts the
//   next M1 (the statements before its _fetch(), or after its _z80_fetch(), such as the IFF1 and IFF2 that DI, EI,
//   RETN and RETI set), in the T-state in which that M1 begins, one later than the Z80's registers show them (as the
//   SingleStepTests corpus gives them after an instruction's last T-state, claim every-opcode-matches-singlesteptests).
//   So after the tick before m1 rises, its registers hold some of the instruction's last writes and not others: a
//   register assertion there holds when the register has the asserted value after that tick or before it.
// The unit of the result is the UTEST: it passes when every assertion it makes holds.

import { elaborate } from '../src/elaborate.ts';
import type { Executor, Tier } from '../src/executor.ts';
import { closures } from '../src/closure.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';

export const CHIPS_TEST_REVISION = '66e33887371ef7b2e4daa21e8e0902f676d0b72a';
const URL = `https://raw.githubusercontent.com/floooh/chips-test/${CHIPS_TEST_REVISION}/tests/z80-int.c`;
const FILES = ['machines/z80/z80.ugm', 'machines/z80/bench.ugm'];

// ----- the C that the file is written in -----

type Token = { kind: 'num' | 'id' | 'op'; text: string };

function tokenize(src: string): Token[] {
  const out: Token[] = [];
  // Spaces, comments, preprocessor lines and string literals are skipped.
  const re = /\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/|#[^\n]*|"(?:[^"\\\n]|\\.)*"|(0[xX][0-9a-fA-F]+|\d+)|([A-Za-z_]\w*)|(\+\+|--|\|=|&=|==|!=|<=|>=|&&|\|\||[-+*\/%<>=!&|~^(){}\[\];,.])/y;
  let at = 0;
  while (at < src.length) {
    re.lastIndex = at;
    const m = re.exec(src);
    if (!m) throw new Error(`z80-int.c: cannot read "${src.slice(at, at + 20)}"`);
    at = re.lastIndex;
    if (m[1] !== undefined) out.push({ kind: 'num', text: m[1] });
    else if (m[2] !== undefined) out.push({ kind: 'id', text: m[2] });
    else if (m[3] !== undefined) out.push({ kind: 'op', text: m[3] });
  }
  return out;
}

type Expr =
  | { k: 'num'; v: bigint }
  | { k: 'name'; name: string }
  | { k: 'field'; name: string } // cpu.<name>
  | { k: 'call'; name: string; args: Expr[] }
  | { k: 'index'; name: string; at: Expr }
  | { k: 'unary'; op: string; e: Expr }
  | { k: 'binary'; op: string; l: Expr; r: Expr };

type Stmt =
  | { k: 'array'; name: string; bytes: number[] }
  | { k: 'expr'; e: Expr } // a call such as tick(), T(...), init(...)
  | { k: 'assign'; target: Expr; op: string; value: Expr }
  | { k: 'while'; cond: Expr; body: Stmt[] }
  | { k: 'for'; count: Expr; body: Stmt[] };

class Parser {
  private at = 0;
  private readonly t: Token[];
  constructor(t: Token[]) { this.t = t; }

  private peek(o = 0): Token | undefined { return this.t[this.at + o]; }
  private next(): Token {
    const tok = this.t[this.at++];
    if (!tok) throw new Error('z80-int.c: unexpected end');
    return tok;
  }
  private is(text: string, o = 0): boolean { return this.peek(o)?.text === text; }
  private eat(text: string): void {
    const tok = this.next();
    if (tok.text !== text) throw new Error(`z80-int.c: expected "${text}", found "${tok.text}"`);
  }
  done(): boolean { return this.at >= this.t.length; }

  // The UTESTs of the file, by name.
  tests(): { name: string; body: Stmt[] }[] {
    const out: { name: string; body: Stmt[] }[] = [];
    while (!this.done()) {
      if (this.is('UTEST') && this.is('(', 1) && this.peek(2)?.text === 'z80') {
        this.at += 4;
        const name = this.next().text;
        this.eat(')');
        out.push({ name, body: this.block() });
      } else {
        this.at++;
      }
    }
    return out;
  }

  private block(): Stmt[] {
    this.eat('{');
    const out: Stmt[] = [];
    while (!this.is('}')) out.push(this.stmt());
    this.eat('}');
    return out;
  }

  private stmt(): Stmt {
    if (this.is('uint8_t')) {
      this.next();
      const name = this.next().text;
      this.eat('['); this.eat(']'); this.eat('='); this.eat('{');
      const bytes: number[] = [];
      while (!this.is('}')) {
        bytes.push(Number(this.next().text));
        if (this.is(',')) this.next();
      }
      this.eat('}'); this.eat(';');
      return { k: 'array', name, bytes };
    }
    if (this.is('while')) {
      this.next(); this.eat('(');
      const cond = this.expr();
      this.eat(')');
      return { k: 'while', cond, body: this.block() };
    }
    if (this.is('for')) {
      // for (int i = 0; i < N; i++) { ... }
      this.next(); this.eat('('); this.eat('int');
      const v = this.next().text;
      this.eat('='); this.eat('0'); this.eat(';'); this.eat(v); this.eat('<');
      const count = this.expr();
      this.eat(';'); this.eat(v); this.eat('++'); this.eat(')');
      return { k: 'for', count, body: this.block() };
    }
    const e = this.expr();
    if (this.is('=') || this.is('|=') || this.is('&=')) {
      const op = this.next().text;
      const value = this.expr();
      this.eat(';');
      return { k: 'assign', target: e, op, value };
    }
    this.eat(';');
    return { k: 'expr', e };
  }

  private static readonly LEVELS = [['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '<=', '>', '>='], ['+', '-']];

  expr(level = 0): Expr {
    if (level === Parser.LEVELS.length) return this.unary();
    let l = this.expr(level + 1);
    while (Parser.LEVELS[level].includes(this.peek()?.text ?? '') && this.peek()?.kind === 'op') {
      const op = this.next().text;
      l = { k: 'binary', op, l, r: this.expr(level + 1) };
    }
    return l;
  }

  private unary(): Expr {
    if (this.is('!') || this.is('~') || this.is('-')) {
      const op = this.next().text;
      return { k: 'unary', op, e: this.unary() };
    }
    return this.primary();
  }

  private primary(): Expr {
    const tok = this.next();
    if (tok.kind === 'num') return { k: 'num', v: BigInt(tok.text) };
    if (tok.text === '(') {
      const e = this.expr();
      this.eat(')');
      return e;
    }
    if (tok.kind !== 'id') throw new Error(`z80-int.c: unexpected "${tok.text}"`);
    if (tok.text === 'cpu' && this.is('.')) {
      this.next();
      return { k: 'field', name: this.next().text };
    }
    if (this.is('(')) {
      this.next();
      const args: Expr[] = [];
      while (!this.is(')')) {
        args.push(this.expr());
        if (this.is(',')) this.next();
      }
      this.eat(')');
      return { k: 'call', name: tok.text, args };
    }
    if (this.is('[')) {
      this.next();
      const at = this.expr();
      this.eat(']');
      return { k: 'index', name: tok.text, at };
    }
    return { k: 'name', name: tok.text };
  }
}

// ----- running a UTEST on the description -----

const PIN_NMI = 1n;
const PIN_INT = 2n;
const PIN_RETI = 4n; // not a pin of the Z80
const CONSTANTS: Record<string, bigint> = { Z80_NMI: PIN_NMI, Z80_INT: PIN_INT, Z80_RETI: PIN_RETI, true: 1n, false: 0n };

class NotChecked extends Error {}

// The registers of the description that reg() reads.
const REGS = ['pc', 'sp', 'a', 'de', 'i', 'im', 'iff1', 'iff2', 'wz', 'nmi_pending'];

// The description's outputs after one tick.
type Bus = { addr: number; data: number; din: number; m1: number; mreq: number; iorq: number; rd: number; wr: number; rfsh: number };
type PinClass = 'm1' | 'm1iorq' | 'mread' | 'mwrite' | 'rfsh' | 'none';

// The file's name for what the bus does in the T-state whose outputs are `now`.
function pinClass(before: Bus, now: Bus, after: Bus): PinClass {
  if (now.m1 && !before.m1 && after.m1 && after.mreq && after.rd) return 'm1';
  if (now.m1 && now.iorq && !before.iorq) return 'm1iorq';
  if (now.mreq && now.rd && !now.m1) return 'mread';
  if (now.mreq && now.wr) return 'mwrite';
  if (now.rfsh && !before.rfsh) return 'rfsh';
  return 'none';
}

const IDLE_BUS: Bus = { addr: 0, data: 0, din: 0, m1: 0, mreq: 0, iorq: 0, rd: 0, wr: 0, rfsh: 0 };

class Run {
  private readonly arrays = new Map<string, number[]>();
  private readonly ram: number;
  private readonly slots: Record<keyof Bus, number>;
  private pins = 0n; // the NMI and INT pins as the file sets them
  private buses: Bus[] = [IDLE_BUS]; // the outputs after each tick of this init, from tick 0
  // Pin assertions wait for the tick after theirs, which tells an opcode fetch from an interrupt acknowledge.
  private pending: { tick: number; want: PinClass; line: string }[] = [];
  // Register assertions, judged once the next tick shows whether m1 rises in it: whether each holds after its tick,
  // and before it.
  private pendingRegs: { tick: number; after: boolean; before: boolean; line: string }[] = [];
  private before: Map<string, bigint> | null = null; // the registers before the last tick
  private view: Map<string, bigint> | null = null; // the registers that reg() reads, when not the current ones
  passed = 0;
  total = 0;
  failures: string[] = [];

  private readonly m: Executor;

  constructor(m: Executor) {
    this.m = m;
    this.ram = m.memSlot('ram');
    const at = (p: string): number => m.signalSlot(`cpu.${p}`);
    this.slots = { addr: at('addr'), data: at('data'), din: at('din'), m1: at('m1'), mreq: at('mreq'), iorq: at('iorq'), rd: at('rd'), wr: at('wr'), rfsh: at('rfsh') };
  }

  private fail(why: string): void {
    if (this.failures.length < 8) this.failures.push(why);
  }

  private bus(): Bus {
    const b = {} as Bus;
    for (const k of Object.keys(this.slots) as (keyof Bus)[]) b[k] = this.m.signalNumber(this.slots[k]);
    return b;
  }

  private get tickCount(): number { return this.buses.length - 1; }

  private init(addr: number, bytes: number[]): void {
    this.resolve();
    const m = this.m;
    m.design.regs.forEach((r, i) => m.setRegValue(i, r.init));
    for (let k = 0; k < 65536; k++) m.setMemValue(this.ram, k, 0n);
    for (const r of ['bc', 'de', 'hl', 'af_alt', 'bc_alt', 'de_alt', 'hl_alt', 'ix', 'iy', 'sp', 'wz']) m.setReg(`cpu.${r}`, 0xffffn);
    m.setReg('cpu.a', 0xffn);
    m.setReg('cpu.f', 0xffn);
    this.copy(addr, bytes);
    this.pins = 0n;
    this.buses = [IDLE_BUS];
    this.pending = [];
    this.pendingRegs = [];
    this.before = null;
  }

  private copy(addr: number, bytes: number[]): void {
    bytes.forEach((b, k) => this.m.setMemValue(this.ram, addr + k, BigInt(b)));
  }

  private tick(vector: number): void {
    const m = this.m;
    m.setInput('nmi', this.pins & PIN_NMI ? 1n : 0n);
    m.setInput('int', this.pins & PIN_INT ? 1n : 0n);
    m.setInput('vector', BigInt(vector));
    m.settle();
    this.before = new Map(REGS.map((r) => [r, m.reg(`cpu.${r}`)]));
    m.clock();
    m.settle();
    this.buses.push(this.bus());
    this.resolve(this.tickCount - 1);
  }

  // Judges the pin assertions whose following tick has run (all of them when `upTo` is omitted).
  private resolve(upTo = Infinity): void {
    const keep: typeof this.pending = [];
    for (const p of this.pending) {
      if (p.tick > upTo) { keep.push(p); continue; }
      const got = pinClass(this.buses[p.tick - 1], this.buses[p.tick], this.buses[p.tick + 1] ?? IDLE_BUS);
      this.total++;
      if (got === p.want) this.passed++;
      else this.fail(`tick ${p.tick} (${p.line}): the bus shows ${got}`);
    }
    this.pending = keep;
    const regs: typeof this.pendingRegs = [];
    for (const r of this.pendingRegs) {
      if (r.tick > upTo) { regs.push(r); continue; }
      const next = this.buses[r.tick + 1] ?? IDLE_BUS;
      const lastOfInstruction = next.m1 && !this.buses[r.tick].m1;
      this.total++;
      if (r.after || (lastOfInstruction && r.before)) this.passed++;
      else this.fail(`tick ${r.tick}: ${r.line} does not hold`);
    }
    this.pendingRegs = regs;
  }

  private reg(name: string): bigint {
    const get = (r: string): bigint => this.view?.get(r) ?? this.m.reg(`cpu.${r}`);
    switch (name) {
      case 'd': return get('de') >> 8n;
      case 'e': return get('de') & 0xffn;
      case 'wzl': return get('wz') & 0xffn;
      case 'wzh': return get('wz') >> 8n;
      case 'int_bits': return (get('nmi_pending') ? PIN_NMI : 0n) | (this.pins & PIN_INT);
      case 'pc': case 'sp': case 'a': case 'i': case 'im': case 'iff1': case 'iff2': case 'wz': return get(name);
      default: throw new Error(`z80-int.c: no register cpu.${name} in this check`);
    }
  }

  private value(e: Expr): bigint {
    switch (e.k) {
      case 'num': return e.v;
      case 'name': {
        if (e.name === 'Z80_RETI') throw new NotChecked();
        if (e.name === 'pins') return this.pins;
        if (e.name in CONSTANTS) return CONSTANTS[e.name];
        throw new Error(`z80-int.c: unknown name ${e.name}`);
      }
      case 'field': return this.reg(e.name);
      case 'index': {
        if (e.name !== 'mem') throw new Error(`z80-int.c: unknown array ${e.name}`);
        const at = Number(this.value(e.at));
        const b = this.buses[this.tickCount];
        if (b.mreq && b.wr && b.addr === at) return BigInt(b.data);
        return this.m.memValue(this.ram, at);
      }
      case 'call': {
        if (e.name === 'Z80_GET_DATA') {
          // While the processor reads, the data bus carries what memory or the device drives.
          const b = this.buses[this.tickCount];
          return BigInt(b.rd || (b.m1 && b.iorq) ? b.din : b.data);
        }
        throw new Error(`z80-int.c: ${e.name}() in an expression`);
      }
      case 'unary': {
        const v = this.value(e.e);
        return e.op === '!' ? (v === 0n ? 1n : 0n) : e.op === '-' ? -v : ~v;
      }
      case 'binary': {
        const l = this.value(e.l);
        const r = this.value(e.r);
        switch (e.op) {
          case '==': return l === r ? 1n : 0n;
          case '!=': return l !== r ? 1n : 0n;
          case '<': return l < r ? 1n : 0n;
          case '&': return l & r;
          case '|': return l | r;
          case '&&': return l && r ? 1n : 0n;
          case '||': return l || r ? 1n : 0n;
          default: throw new Error(`z80-int.c: operator ${e.op}`);
        }
      }
    }
  }

  private show(e: Expr): string {
    switch (e.k) {
      case 'num': return e.v.toString();
      case 'name': return e.name;
      case 'field': return `cpu.${e.name}`;
      case 'call': return `${e.name}(${e.args.map((a) => this.show(a)).join(', ')})`;
      case 'index': return `${e.name}[${this.show(e.at)}]`;
      case 'unary': return `${e.op}${this.show(e.e)}`;
      case 'binary': return `(${this.show(e.l)} ${e.op} ${this.show(e.r)})`;
    }
  }

  private assert(e: Expr): void {
    if (e.k === 'call' && e.name.startsWith('pins_')) {
      this.pending.push({ tick: this.tickCount, want: e.name.slice(5) as PinClass, line: this.show(e) });
      return;
    }
    let v: bigint;
    try {
      v = this.value(e);
    } catch (x) {
      if (x instanceof NotChecked) return;
      throw x;
    }
    let before = false;
    if (this.before) {
      this.view = this.before;
      try {
        before = this.value(e) !== 0n;
      } finally {
        this.view = null;
      }
    }
    this.pendingRegs.push({ tick: this.tickCount, after: v !== 0n, before, line: this.show(e) });
  }

  private bytes(e: Expr): number[] {
    if (e.k !== 'name' || !this.arrays.has(e.name)) throw new Error(`z80-int.c: not an array: ${this.show(e)}`);
    return this.arrays.get(e.name)!;
  }

  exec(body: Stmt[]): void {
    for (const s of body) {
      switch (s.k) {
        case 'array': this.arrays.set(s.name, s.bytes); break;
        case 'assign': {
          const t = s.target;
          if (t.k === 'name' && t.name === 'pins') {
            const v = this.value(s.value);
            this.pins = s.op === '|=' ? this.pins | v : s.op === '&=' ? this.pins & v : v;
          } else if (t.k === 'field' && s.op === '=') {
            this.m.setReg(`cpu.${t.name}`, this.value(s.value));
          } else {
            throw new Error(`z80-int.c: assignment to ${this.show(t)}`);
          }
          break;
        }
        case 'while': {
          for (let guard = 0; this.value(s.cond) !== 0n; guard++) {
            if (guard > 100000) throw new Error('z80-int.c: a while loop does not end');
            this.exec(s.body);
          }
          break;
        }
        case 'for': {
          const n = Number(this.value(s.count));
          for (let k = 0; k < n; k++) this.exec(s.body);
          break;
        }
        case 'expr': {
          const e = s.e;
          if (e.k !== 'call') throw new Error(`z80-int.c: statement ${this.show(e)}`);
          switch (e.name) {
            case 'init': this.init(Number(this.value(e.args[0])), this.bytes(e.args[1])); break;
            case 'copy': this.copy(Number(this.value(e.args[0])), this.bytes(e.args[1])); break;
            case 'tick': this.tick(0xe0); break;
            case 'im0_tick': this.tick(0xff); break;
            case 'skip': for (let k = Number(this.value(e.args[0])); k > 0; k--) this.tick(0xe0); break;
            case 'T': this.assert(e.args[0]); break;
            default: throw new Error(`z80-int.c: call ${e.name}`);
          }
        }
      }
    }
  }

  finish(): void {
    this.tick(0xe0); // the tick after the last, which pin assertions on the last tick look at
    this.resolve();
  }
}

const runs = new WeakMap<CheckEnv, Promise<Map<string, ItemResult[]>>>();
const TIERS: [string, Tier][] = [['closure', closures]];

function testRun(env: CheckEnv): Promise<Map<string, ItemResult[]>> {
  let r = runs.get(env);
  if (!r) {
    r = runTests(env);
    runs.set(env, r);
  }
  return r;
}

async function runTests(env: CheckEnv): Promise<Map<string, ItemResult[]>> {
  const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'z80_bench');
  const tests = new Parser(tokenize(new TextDecoder().decode(await env.fetch(URL)))).tests();
  const out = new Map<string, ItemResult[]>();
  for (const [name, tier] of TIERS) {
    const m = tier(design);
    out.set(name, tests.map((t) => {
      const run = new Run(m);
      run.exec(t.body);
      run.finish();
      return { id: t.name, passed: run.passed, total: run.total, failures: run.failures };
    }));
  }
  return out;
}

// The tests on the closure tier: the evidence that the description matches them.
export const z80Interrupts: Check = {
  id: 'z80-chips-test-interrupts',
  machine: 'z80',
  async run(env: CheckEnv): Promise<CheckResult> {
    return { check: this.id, unit: 'test', items: (await testRun(env)).get('closure')! };
  },
};
