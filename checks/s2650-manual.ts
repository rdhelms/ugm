// The 2650 (machines/s2650, root s2650) against this file's own account of Signetics' 2650 manual
// (http://amigan.yatho.com/2650UM.html): its numeric listing of the instructions, what it says that each does, their
// cycles, its section on the program status word, and that on the interrupt.
//
// The cases are UGM's own, from a pseudo-random sequence: one instruction, with registers, flags, return addresses and
// memory. Of each are compared all registers, flags and return addresses, every byte read and written, in turn, for
// memory and for input and output, the address of the next instruction, and the cycles. The check runs on the WebAssembly
// tier.
//
// Not compared: the codes that the manual calls undefined or indeterminate, and the condition code after DAR, which it
// calls meaningless.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Executor } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';

export const S2650_FILES = ['machines/s2650/s2650.ugm'];
const CASES = 64; // of each code

// The numeric listing: the names of 4 codes each, "-" for undefined ones, and the names of single codes.
export const NAMES: string[] = `LODZ LODI LODR LODA . RETC BCTR BCTA EORZ EORI EORR EORA REDC RETE BSTR BSTA ANDZ ANDI ANDR ANDA RRR REDE BRNR BRNA
IORZ IORI IORR IORA REDD . BSNR BSNA ADDZ ADDI ADDR ADDA . DAR BCFR BCFA SUBZ SUBI SUBR SUBA WRTC . BSFR BSFA STRZ - STRR STRA RRL WRTE BIRR BIRA
COMZ COMI COMR COMA WRTD TMI BDRR BDRA`.split(/\s+/).flatMap((name) => [name, name, name, name]);
for (const [code, names] of Object.entries({ 0: '-', 0x10: '- - SPSU SPSL', 0x40: 'HALT', 0x74: 'CPSU CPSL PPSU PPSL', 0x90: '- - LPSU LPSL', 0x9b: 'ZBRR', 0x9f: 'BXA', 0xb4: 'TPSU TPSL - -', 0xbb: 'ZBSR', 0xbf: 'BSXA', 0xc0: 'NOP' })) {
  names.split(' ').forEach((name, k) => { NAMES[Number(code) + k] = name; });
}
const CYCLES: Record<string, number> = { Z: 2, I: 2, R: 3, A: 4 };
const OTHERS: Record<string, number> = {
  RRR: 2, RRL: 2, NOP: 2, HALT: 2, SPSU: 2, SPSL: 2, LPSU: 2, LPSL: 2, REDC: 2, REDD: 2, WRTC: 2, WRTD: 2,
  RETC: 3, RETE: 3, REDE: 3, WRTE: 3, DAR: 3, TMI: 3, TPSU: 3, TPSL: 3, CPSU: 3, CPSL: 3, PPSU: 3, PPSL: 3, BXA: 3, BSXA: 3, ZBRR: 3, ZBSR: 3,
};

type Access = string; // "read 1F00", "write 1F00 12", "input data", "output 7 12"
class Account {
  r = [0, 0, 0, 0, 0, 0, 0]; // R0, R1 to R3 of bank 0, and of bank 1
  ras = [0, 0, 0, 0, 0, 0, 0, 0];
  iar = 0; psu = 0; psl = 0;
  halted = false;
  accesses: Access[] = [];
  private readonly at: (a: number) => number;
  private readonly port: number;
  constructor(at: (a: number) => number, port: number) { this.at = at; this.port = port; }

  private index(n: number): number { return n === 0 || (this.psl & 0x10) === 0 ? n : n + 3; }
  private get(n: number): number { return this.r[this.index(n)]; }
  private put(n: number, v: number): void { this.r[this.index(n)] = v; }
  private flag(bit: number, v: boolean | number): void { this.psl = v ? this.psl | bit : this.psl & ~bit; }
  private condition(cc: number): void { this.psl = (this.psl & 0x3f) | (cc << 6); }
  private load(n: number, v: number): void { this.put(n, v); this.condition(v === 0 ? 0 : v < 128 ? 1 : 2); }
  private read(a: number): number { this.accesses.push(`read ${a.toString(16)}`); return this.at(a); }
  private write(a: number, v: number): void { this.accesses.push(`write ${a.toString(16)} ${v.toString(16)}`); }
  private input(from: string): number { this.accesses.push(`input ${from}`); return this.port; }
  private within(a: number, by: number): number { return (a & 0x6000) + ((a + by) & 0x1fff); } // the page
  private next(): number { const v = this.read(this.iar); this.iar = this.within(this.iar, 1); return v; }
  private push(): void { this.psu = (this.psu & 0xf8) | ((this.psu + 1) & 7); this.ras[this.psu & 7] = this.iar; }

  private combine(operation: string, n: number, v: number): void {
    const x = this.get(n);
    const signed = (b: number): number => (b > 127 ? b - 256 : b);
    switch (operation) {
      case 'LOD': return this.load(n, v);
      case 'EOR': return this.load(n, x ^ v);
      case 'AND': return this.load(n, x & v);
      case 'IOR': return this.load(n, x | v);
      case 'ADD': {
        const carry = this.psl & 8 ? this.psl & 1 : 0;
        this.flag(0x20, (x & 15) + (v & 15) + carry > 15);
        this.flag(1, x + v + carry > 255);
        const all = (x + v + carry) & 255;
        this.flag(4, x > 127 === v > 127 && all > 127 !== x > 127);
        return this.load(n, all);
      }
      case 'SUB': {
        const borrow = this.psl & 8 ? 1 - (this.psl & 1) : 0;
        this.flag(0x20, (x & 15) - (v & 15) - borrow >= 0);
        this.flag(1, x - v - borrow >= 0);
        const all = (x - v - borrow) & 255;
        this.flag(4, x > 127 !== v > 127 && all > 127 !== x > 127);
        return this.load(n, all);
      }
      case 'COM': {
        const [p, q] = this.psl & 2 ? [x, v] : [signed(x), signed(v)];
        return this.condition(p > q ? 1 : p === q ? 0 : 2);
      }
      default: throw new Error(operation);
    }
  }

  // One instruction; or, with a vector, the interrupt. Gives the cycles.
  step(vector: number | null = null): number {
    const code = vector === null ? this.next() : 0xbb;
    const name = NAMES[code];
    const n = code & 3;
    if (vector !== null) this.psu |= 0x20;
    const second = (): number => (vector === null ? this.next() : (this.accesses.push('vector'), vector));
    let more = 0;
    const pointed = (a: number): number => {
      more = 2;
      const high = this.read(a);
      return ((high & 0x7f) << 8) + this.read(this.within(a, 1));
    };
    const relative = (base: number, b: number): (() => number) => {
      const a = this.within(base, (b & 0x3f) - (b & 0x40));
      return () => (b & 0x80 ? pointed(a) : a);
    };
    const mode = name.at(-1)!;
    const operation = name.slice(0, 3);
    const condition = (this.psl >> 6) & 3;

    if (/^(LOD|EOR|AND|IOR|ADD|SUB|COM|STR)[ZIRA]$/.test(name)) {
      if (mode === 'Z') { if (operation === 'STR') this.load(n, this.get(0)); else this.combine(operation, 0, this.get(n)); return 2; }
      if (mode === 'I') { this.combine(operation, n, second()); return 2; }
      let [register, address] = [n, 0];
      if (mode === 'R') {
        const b = second();
        address = relative(this.iar, b)();
      } else {
        const [high, low] = [second(), this.next()];
        address = (this.iar & 0x6000) + ((high & 0x1f) << 8) + low;
        if (high & 0x80) address = pointed(address);
        const control = (high >> 5) & 3;
        if (control) {
          this.put(n, (this.get(n) + [0, 1, 255, 0][control]) & 255);
          address = this.within(address, this.get(n));
          register = 0;
        }
      }
      if (operation === 'STR') this.write(address, this.get(register)); else this.combine(operation, register, this.read(address));
      return CYCLES[mode] + more;
    }
    if (/^B[CSRIDX]/.test(name) || name.startsWith('ZB')) {
      const isAbsolute = mode === 'A';
      const b = second();
      const low = isAbsolute ? this.next() : 0;
      const kind = name.slice(1, 3);
      if (kind === 'IR') this.put(n, (this.get(n) + 1) & 255);
      if (kind === 'DR') this.put(n, (this.get(n) + 255) & 255);
      const goes = { CT: n === 3 || condition === n, ST: n === 3 || condition === n, CF: condition !== n, SF: condition !== n, XA: true, SX: true, BR: true, BS: true }[kind] ?? this.get(n) !== 0;
      if (goes) {
        const a = ((b & 0x7f) << 8) + low;
        let to = isAbsolute ? (b & 0x80 ? pointed(a) : a) : relative(kind[0] === 'B' ? 0 : this.iar, b)();
        if (kind.includes('X')) to = (to + this.get(3)) & 0x7fff;
        if (name[1] === 'S' || name === 'ZBSR') this.push();
        this.iar = to;
      }
      return 3 + more;
    }
    const cycles = OTHERS[name];
    switch (name) {
      case 'HALT': this.halted = true; break;
      case 'RRL': case 'RRR': {
        const x = this.get(n);
        const carry = this.psl & 1;
        const through = (this.psl & 8) !== 0;
        const v = name === 'RRL' ? ((x << 1) & 255) + (through ? carry : x >> 7) : (x >> 1) + 128 * (through ? carry : x & 1);
        if (through) {
          this.flag(1, name === 'RRL' ? x >> 7 : x & 1);
          this.flag(0x20, v & 0x20);
          this.flag(4, (x ^ v) & 0x80);
        }
        this.load(n, v);
        break;
      }
      case 'RETC': case 'RETE':
        if (n === 3 || condition === n) {
          this.iar = this.ras[this.psu & 7];
          this.psu = (this.psu & 0xf8) | ((this.psu + 7) & 7);
          if (name === 'RETE') this.psu &= ~0x20;
        }
        break;
      case 'SPSU': this.load(0, this.psu); break;
      case 'SPSL': this.load(0, this.psl); break;
      case 'LPSU': this.psu = (this.psu & 0x80) | (this.get(0) & 0x67); break;
      case 'LPSL': this.psl = this.get(0); break;
      case 'CPSU': this.psu &= ~(second() & 0x67); break;
      case 'CPSL': this.psl &= ~second(); break;
      case 'PPSU': this.psu |= second() & 0x67; break;
      case 'PPSL': this.psl |= second(); break;
      case 'TPSU': { const v = second(); this.condition((this.psu & v) === v ? 0 : 2); break; }
      case 'TPSL': { const v = second(); this.condition((this.psl & v) === v ? 0 : 2); break; }
      case 'TMI': { const v = second(); this.condition((this.get(n) & v) === v ? 0 : 2); break; }
      case 'DAR': {
        const x = this.get(n);
        const [high, low] = [(x >> 4) + (this.psl & 1 ? 0 : 10), (x & 15) + (this.psl & 0x20 ? 0 : 10)];
        this.put(n, (high % 16) * 16 + (low % 16));
        break;
      }
      case 'REDC': this.load(n, this.input('control')); break;
      case 'REDD': this.load(n, this.input('data')); break;
      case 'REDE': this.load(n, this.input(String(second()))); break;
      case 'WRTC': this.accesses.push(`output control ${this.get(n)}`); break;
      case 'WRTD': this.accesses.push(`output data ${this.get(n)}`); break;
      case 'WRTE': this.accesses.push(`output ${second()} ${this.get(n)}`); break;
      default: break;
    }
    return cycles;
  }
}

function sequence(seed: number): (n: number) => number {
  let s = seed >>> 0 || 1;
  return (n) => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s % n; };
}

// The machine, set to an account's state at the beginning of an instruction.
class Runner {
  private readonly m: Executor;
  accesses: Access[] = [];
  constructor(m: Executor) { this.m = m; }
  see(name: string): number { return Number(this.m.signal(name)); }
  private readonly flags: [string, number, number][] = [['c', 0, 1], ['com', 1, 1], ['ovf', 2, 1], ['wc', 3, 1], ['rs', 4, 1], ['idc', 5, 1], ['cc', 6, 3]];
  start(a: Account): void {
    const { m } = this;
    m.design.regs.forEach((x, i) => m.setRegValue(i, x.init));
    const set = (name: string, v: number): void => m.setReg(name, BigInt(v));
    for (const [name, bit, mask] of this.flags) set(name, (a.psl >> bit) & mask);
    set('sp', a.psu & 7);
    set('ii', (a.psu >> 5) & 1);
    set('f', (a.psu >> 6) & 1);
    set('r0', a.r[0]);
    set('pc', a.iar);
    m.writeMemory(m.memSlot('bank'), Uint32Array.from(a.r.slice(1)));
    m.writeMemory(m.memSlot('ras'), Uint32Array.from(a.ras));
    this.accesses = [];
    for (const [name, v] of [['clock_enable', 1], ['reset', 0], ['irq', 0], ['sense', a.psu >> 7]] as const) m.setInput(name, BigInt(v));
    m.settle();
  }
  // Up to the first byte of the next instruction, the interrupt's vector or a halt. Gives the cycles.
  run(at: (a: number) => number, port: number, vector: number | null): number {
    const { m } = this;
    m.setInput('irq', vector === null ? 0n : 1n);
    let cycles = 0;
    do {
      m.settle();
      const a = this.see('addr');
      if (this.see('inta')) {
        this.accesses.push('vector');
        m.setInput('din', BigInt(vector ?? 0));
        m.setInput('irq', 0n);
      } else if (this.see('memory')) {
        if (this.see('rd')) { this.accesses.push(`read ${a.toString(16)}`); m.setInput('din', BigInt(at(a))); }
        if (this.see('wr')) this.accesses.push(`write ${a.toString(16)} ${this.see('dout').toString(16)}`);
      } else {
        const which = this.see('extended') ? String(a) : this.see('data') ? 'data' : 'control';
        if (this.see('rd')) { this.accesses.push(`input ${which}`); m.setInput('din', BigInt(port)); }
        if (this.see('wr')) this.accesses.push(`output ${which} ${this.see('dout')}`);
      }
      m.settle();
      m.clock();
      m.settle();
      cycles++;
    } while (!this.see('opcode') && !this.see('halted') && cycles < 20);
    return cycles;
  }
  reset(): void {
    this.m.setInput('reset', 1n);
    this.m.settle();
    this.m.clock();
    this.m.setInput('reset', 0n);
    this.m.settle();
  }
  state(): string {
    const { m } = this;
    const reg = (name: string): number => Number(m.reg(name));
    const [bank, ras] = [new Uint32Array(6), new Uint32Array(8)];
    m.copyMemory(m.memSlot('bank'), bank);
    m.copyMemory(m.memSlot('ras'), ras);
    const psl = this.flags.reduce((v, [name, bit]) => v | (reg(name) << bit), 0);
    return describe([reg('r0'), ...bank], [...ras], reg('pc'), (this.see('sense') << 7) | (reg('f') << 6) | (reg('ii') << 5) | reg('sp'), psl);
  }
}
const describe = (r: number[], ras: number[], iar: number, psu: number, psl: number): string =>
  `R ${r.map((v) => v.toString(16)).join(' ')}, IAR ${iar.toString(16)}, PSU ${psu.toString(16)}, PSL ${psl.toString(16)}, RAS ${ras.map((v) => v.toString(16)).join(' ')}`;

const INTERRUPT = 'the interrupt';
const RESET = 'the reset';
const HALTS = 'an interrupt after HALT';
function runCase(runner: Runner, code: number, what: string, next: (n: number) => number): string | null {
  const salt = next(0x7fffffff);
  const some = (): number => (next(4) ? next(256) : [0, 1, 127, 128, 255][next(5)]);
  const iar = next(4) ? next(0x8000) : next(4) * 0x2000 + 0x1ffc + next(4);
  const bytes = [code, some(), some()];
  const at = (a: number): number => {
    const k = (a & 0x6000) === (iar & 0x6000) ? (a - iar) & 0x1fff : 3;
    return k < 3 ? bytes[k] : (Math.imul(a ^ salt, 0x9e3779b1) >>> 13) & 255;
  };
  const port = some();
  const a = new Account(at, port);
  a.r = a.r.map(some);
  a.ras = a.ras.map(() => next(0x8000));
  a.iar = iar;
  a.psu = next(256) & 0xe7;
  a.psl = next(256);
  if (what === HALTS || what === INTERRUPT) a.psu &= ~0x20;
  runner.start(a);
  if (what === RESET) {
    runner.run(at, port, null);
    runner.reset();
    return runner.see('addr') === 0 && runner.see('opcode') && !((parseInt(/PSU (\w+)/.exec(runner.state())![1], 16) >> 5) & 1) ? null : 'it does not begin at 0 with interrupts enabled';
  }
  let wanted = 0;
  let took = 0;
  // An interrupt comes after the instruction during which it is requested; the request is there from the first cycle on.
  if (what === INTERRUPT) {
    a.iar = iar;
    const vector = next(256);
    wanted = a.step() + a.step(vector);
    took = runner.run(at, port, vector);
  } else if (what === HALTS) {
    a.step();
    runner.run(at, port, null);
    if (!runner.see('halted')) return 'it does not halt';
    if (runner.run(at, port, null) !== 1 || !runner.see('halted')) return 'it goes on by itself';
    const vector = next(256);
    wanted = 1 + a.step(vector);
    // One cycle more leaves the halt.
    took = runner.run(at, port, vector);
    if (runner.see('halted')) return 'it stays halted';
  } else {
    wanted = a.step();
    took = runner.run(at, port, null);
    if (a.halted !== (runner.see('halted') === 1)) return a.halted ? 'it does not halt' : 'it halts';
  }
  if (NAMES[code] === 'DAR') a.psl &= 0x3f;
  const got = NAMES[code] === 'DAR' ? runner.state().replace(/PSL (\w+)/, (_, v: string) => `PSL ${(parseInt(v, 16) & 0x3f).toString(16)}`) : runner.state();
  const want = describe(a.r, a.ras, a.iar, a.psu, a.psl);
  const code3 = bytes.map((v) => v.toString(16).padStart(2, '0')).join(' ');
  if (got !== want) return `${code3}: ${got}; not ${want}`;
  if (runner.accesses.join(', ') !== a.accesses.join(', ')) return `${code3}: ${runner.accesses.join(', ')}; not ${a.accesses.join(', ')}`;
  if (took !== wanted) return `${code3}: ${took} cycles, not ${wanted}`;
  return null;
}

export const s2650Manual: Check = {
  id: 's2650-manual',
  machine: 's2650',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = await Promise.all(S2650_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const runner = new Runner(wasm(elaborate(files, 's2650')));
    const next = sequence(0x1d872b41);
    const items: ItemResult[] = [];
    const judge = (id: string, codes: number[]): void => {
      const failures = codes.flatMap((code) => Array.from({ length: CASES }, () => runCase(runner, code, id, next))).filter((x) => x !== null);
      const total = codes.length * CASES;
      items.push({ id, passed: total - failures.length, total, failures: failures.slice(0, 3) });
    };
    for (const name of new Set(NAMES)) if (name !== '-') judge(name, NAMES.flatMap((x, code) => (x === name ? [code] : [])));
    judge(INTERRUPT, [0xc0, 0x04, 0x85, 0x1b, 0x77]);
    judge(HALTS, [0x40]);
    judge(RESET, [0xc0, 0x0d]);
    return { check: this.id, unit: 'instruction or exception', items };
  },
};
