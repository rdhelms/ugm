// The F8's 3850, 3851 and 3853 (machines/f8) against this file's own account of Fairchild's "Guide to Programming the
// Fairchild F8 Microcomputer" (1976): its chapter 6 on the instructions, their list with cycles and privilege in
// Appendix D, sections 2.5, 2.7 and 8.2 on the 3851, the 3853 and interrupts, and the timer's counts in Appendix C.
//
// The cases are UGM's own, from a pseudo-random sequence: an instruction with registers, flags, memory and pins. After
// it are compared the registers and flags, the 64 bytes, the addresses in the 3853, the memory, the ports and the clocks up
// to the end of the next instruction's fetch, of which a cycle has 4. The check runs on the WebAssembly tier.
//
// Not in the Guide, and so not compared: what an interrupt's acknowledgement takes, and instructions that do not exist.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Executor } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';

export const F8_FILES = ['machines/f8/f8.ugm'];
const CASES = 200; // of each unit

// Appendix D: name, operand, code (x is the operand that varies), bytes after the code, cycles, and * for a privileged
// instruction. A branch takes half a cycle more when it is taken.
export const LIST = `
SR 1 00010010 0 1
SR 4 00010100 0 1
SL 1 00010011 0 1
SL 4 00010101 0 1
COM - 00011000 0 1
LNK - 00011001 0 1
INC - 00011111 0 1
LIS n 0111xxxx 0 1
LI n 00100000 1 2.5
NI n 00100001 1 2.5
OI n 00100010 1 2.5
XI n 00100011 1 2.5
AI n 00100100 1 2.5
CI n 00100101 1 2.5
LR A,r 0100xxxx 0 1
LR A,KU 00000000 0 1
LR A,KL 00000001 0 1
LR A,QU 00000010 0 1
LR A,QL 00000011 0 1
LR r,A 0101xxxx 0 1
LR KU,A 00000100 0 1
LR KL,A 00000101 0 1
LR QU,A 00000110 0 1
LR QL,A 00000111 0 1
AS r 1100xxxx 0 1
ASD r 1101xxxx 0 2
NS r 1111xxxx 0 1
XS r 1110xxxx 0 1
DS r 0011xxxx 0 1.5
LR Q,DC 00001110 0 4
LR H,DC 00010001 0 4
LR DC,Q 00001111 0 4
LR DC,H 00010000 0 4
ADC - 10001110 0 2.5
DCI a 00101010 2 6
XDC - 00101100 0 2
LR A,IS 00001010 0 1
LR IS,A 00001011 0 1
LISU n 01100xxx 0 1
LISL n 01101xxx 0 1
LM - 00010110 0 2.5
ST - 00010111 0 2.5
AM - 10001000 0 2.5
AMD - 10001001 0 2.5
NM - 10001010 0 2.5
OM - 10001011 0 2.5
XM - 10001100 0 2.5
CM - 10001101 0 2.5
LR W,J 00011101 0 2 *
LR J,W 00011110 0 1
NOP - 00101011 0 1
LR K,P 00001000 0 4
LR P,K 00001001 0 4
LR P0,Q 00001101 0 4
PK - 00001100 0 4 *
PI a 00101000 2 6.5 *
POP - 00011100 0 2 *
JMP a 00101001 2 5.5 *
BT n,d 10000xxx 1 3
BF n,d 1001xxxx 1 3
BR7 d 10001111 1 2
DI - 00011010 0 2
EI - 00011011 0 2 *
INS p 1010000x 0 2
INS n 1010xxxx 0 4
IN n 00100110 1 4
OUTS p 1011000x 0 2
OUTS n 1011xxxx 0 4 *
OUT n 00100111 1 4 *`.trim().split('\n').map((line) => {
  const [name, operand, code, bytes, cycles, privileged] = line.split(' ');
  const wide = (code.match(/x/g) ?? []).length;
  return { name, operand, code: parseInt(code.replace(/x/g, '0'), 2), wide, bytes: Number(bytes), cycles: Number(cycles), privileged: privileged === '*' };
});
export type Instruction = (typeof LIST)[number];

type Next = (n: number) => number;
function sequence(seed: number): Next {
  let s = seed >>> 0 || 1;
  return (n) => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s % n; };
}

// The state that a program sees. W is the interrupt bit, overflow, zero, carry and sign (1 for not negative) from bit 4 down.
class Account {
  a = 0;
  w = 0;
  is = 0;
  r: number[] = Array<number>(64).fill(0);
  pc0 = 0;
  pc1 = 0;
  dc0 = 0;
  dc1 = 0;
  ports = [0, 0];
  pins = [0, 0];
  vector = 0;
  memory: (a: number) => number;
  written = new Map<number, number>();
  constructor(memory: (a: number) => number) { this.memory = memory; }

  read(a: number): number { return this.written.get(a & 0xffff) ?? this.memory(a & 0xffff); }
  private operand(): number { this.pc0 = (this.pc0 + 1) & 0xffff; return this.read(this.pc0 - 1); }
  private word(): number { const high = this.operand(); return high * 256 + this.operand(); }
  private status(o: boolean, c: boolean, value: number): number {
    this.w = (this.w & 16) | (o ? 8 : 0) | (value === 0 ? 4 : 0) | (c ? 2 : 0) | (value < 128 ? 1 : 0);
    return value;
  }
  private logic(v: number): number { return this.status(false, false, v & 255); }
  private add(x: number, y: number, c = 0): number {
    const signed = (v: number): number => (v > 127 ? v - 256 : v);
    const exact = signed(x) + signed(y) + c;
    return this.status(exact < -128 || exact > 127, x + y + c > 255, (x + y + c) & 255);
  }
  // Steps 2 and 3 of the Guide's decimal addition; the first, the addition of 66, is another instruction's.
  private decimal(y: number): number {
    const s = this.add(this.a, y);
    const [c, ic] = [this.a + y > 255, (this.a & 15) + (y & 15) > 15];
    return ((s & 0xf0) + (c ? 0 : 0xa0)) & 0xf0 | ((s & 15) + (ic ? 0 : 10)) & 15;
  }
  // r: the first twelve bytes, or with S, I and D the byte that ISAR names, whose low digit then goes up or down.
  private at(n: number): number { return n < 12 ? n : this.is; }
  private turn(n: number): void { if (n > 12) this.is = (this.is & 0x38) | ((this.is + (n === 13 ? 1 : 7)) & 7); }
  private pair(k: number): number { return this.r[k] * 256 + this.r[k + 1]; }
  private split(k: number, v: number): void { [this.r[k], this.r[k + 1]] = [v >> 8, v & 255]; }
  private input(p: number): number {
    return p < 2 ? this.ports[p] | (~this.pins[p] & 255) : p === 12 ? this.vector >> 8 : p === 13 ? this.vector & 255 : p === 14 || p === 15 ? 0 : 255;
  }

  // Carries out the instruction whose code's varying bits are n; gives its cycles.
  run(i: Instruction, n: number): number {
    this.pc0 = (this.pc0 + 1) & 0xffff;
    let { cycles } = i;
    const { r } = this;
    switch (`${i.name} ${i.operand}`) {
      case 'SR 1': this.a = this.logic(this.a >> 1); break;
      case 'SR 4': this.a = this.logic(this.a >> 4); break;
      case 'SL 1': this.a = this.logic(this.a << 1); break;
      case 'SL 4': this.a = this.logic(this.a << 4); break;
      case 'COM -': this.a = this.logic(this.a ^ 255); break;
      case 'LNK -': this.a = this.add(this.a, this.w & 2 ? 1 : 0); break;
      case 'INC -': this.a = this.add(this.a, 1); break;
      case 'LIS n': this.a = n; break;
      case 'LI n': this.a = this.operand(); break;
      case 'NI n': this.a = this.logic(this.a & this.operand()); break;
      case 'OI n': this.a = this.logic(this.a | this.operand()); break;
      case 'XI n': this.a = this.logic(this.a ^ this.operand()); break;
      case 'AI n': this.a = this.add(this.a, this.operand()); break;
      case 'CI n': this.add(this.a ^ 255, this.operand(), 1); break;
      case 'LR A,r': this.a = r[this.at(n)]; this.turn(n); break;
      case 'LR r,A': r[this.at(n)] = this.a; this.turn(n); break;
      case 'LR A,KU': case 'LR A,KL': case 'LR A,QU': case 'LR A,QL': this.a = r[12 + i.code]; break;
      case 'LR KU,A': case 'LR KL,A': case 'LR QU,A': case 'LR QL,A': r[8 + i.code] = this.a; break;
      case 'AS r': this.a = this.add(this.a, r[this.at(n)]); this.turn(n); break;
      case 'ASD r': this.a = this.decimal(r[this.at(n)]); this.turn(n); break;
      case 'NS r': this.a = this.logic(this.a & r[this.at(n)]); this.turn(n); break;
      case 'XS r': this.a = this.logic(this.a ^ r[this.at(n)]); this.turn(n); break;
      case 'DS r': r[this.at(n)] = this.add(r[this.at(n)], 255); this.turn(n); break;
      case 'LR Q,DC': this.split(14, this.dc0); break;
      case 'LR H,DC': this.split(10, this.dc0); break;
      case 'LR DC,Q': this.dc0 = this.pair(14); break;
      case 'LR DC,H': this.dc0 = this.pair(10); break;
      case 'ADC -': this.dc0 = (this.dc0 + (this.a > 127 ? this.a - 256 : this.a)) & 0xffff; break;
      case 'DCI a': this.dc0 = this.word(); break;
      case 'XDC -': [this.dc0, this.dc1] = [this.dc1, this.dc0]; break;
      case 'LR A,IS': this.a = this.is; break;
      case 'LR IS,A': this.is = this.a & 63; break;
      case 'LISU n': this.is = (this.is & 7) | (n << 3); break;
      case 'LISL n': this.is = (this.is & 0x38) | n; break;
      case 'LM -': this.a = this.data(); break;
      case 'ST -': this.written.set(this.dc0, this.a); this.data(); break;
      case 'AM -': this.a = this.add(this.a, this.data()); break;
      case 'AMD -': this.a = this.decimal(this.data()); break;
      case 'NM -': this.a = this.logic(this.a & this.data()); break;
      case 'OM -': this.a = this.logic(this.a | this.data()); break;
      case 'XM -': this.a = this.logic(this.a ^ this.data()); break;
      case 'CM -': this.add(this.a ^ 255, this.data(), 1); break;
      case 'LR W,J': this.w = r[9] & 31; break;
      case 'LR J,W': r[9] = this.w; break;
      case 'NOP -': break;
      case 'LR K,P': this.split(12, this.pc1); break;
      case 'LR P,K': this.pc1 = this.pair(12); break;
      case 'LR P0,Q': this.pc0 = this.pair(14); break;
      case 'PK -': [this.pc1, this.pc0] = [this.pc0, this.pair(12)]; break;
      case 'PI a': case 'JMP a': {
        const to = this.word();
        this.a = to >> 8;
        if (i.name === 'PI') this.pc1 = this.pc0;
        this.pc0 = to;
        break;
      }
      case 'POP -': this.pc0 = this.pc1; break;
      case 'BT n,d': case 'BF n,d': case 'BR7 d': {
        const d = this.operand();
        if (i.name === 'BR7' ? (this.is & 7) !== 7 : ((this.w & n) !== 0) === (i.name === 'BT')) {
          cycles += 0.5;
          this.pc0 = (this.pc0 - 1 + (d > 127 ? d - 256 : d)) & 0xffff;
        }
        break;
      }
      case 'DI -': this.w &= 15; break;
      case 'EI -': this.w |= 16; break;
      case 'INS p': case 'INS n': this.a = this.logic(this.input(n)); break;
      case 'IN n': this.a = this.logic(this.input(this.operand())); break;
      case 'OUTS p': case 'OUTS n': this.output(n); break;
      case 'OUT n': this.output(this.operand()); break;
      default: throw new Error(`${i.name} ${i.operand}`);
    }
    return cycles;
  }
  private data(): number { this.dc0 = (this.dc0 + 1) & 0xffff; return this.memory(this.dc0 === 0 ? 0xffff : this.dc0 - 1); }
  private output(p: number): void {
    if (p < 2) this.ports[p] = this.a;
    if (p === 12) this.vector = (this.vector & 255) | (this.a << 8);
    if (p === 13) this.vector = (this.vector & 0xff00) | this.a;
  }
}

class Runner {
  readonly m: Executor;
  private readonly memory: number;
  constructor(m: Executor) { this.m = m; this.memory = m.memSlot('memory'); }
  see(name: string): number { return Number(this.m.signal(name)); }
  reg(name: string): number { return Number(this.m.reg(name)); }
  set(name: string, v: number): void { this.m.setReg(name, BigInt(v)); }
  input(name: string, v: number): void { this.m.setInput(name, BigInt(v)); }
  byte(a: number): number { return Number(this.m.memValue(this.memory, a)); }
  place(a: number, bytes: number[]): void { bytes.forEach((v, k) => this.m.setMemValue(this.memory, (a + k) & 0xffff, BigInt(v))); }
  clock(n = 1): void {
    for (; n > 0; n--) { this.m.settle(); this.m.clock(); }
    this.m.settle();
  }
  // At the start of an instruction's fetch.
  begin(): void {
    this.m.design.regs.forEach((x, i) => this.m.setRegValue(i, x.init));
    for (const name of ['reset', 'external']) this.input(name, 0);
    for (const name of ['pins0', 'pins1']) this.input(name, 255);
    this.set('cpu.state', 0);
    this.set('cpu.order', 0);
    this.set('cpu.left', 4);
    this.set('cpu.gives', 0);
  }
  // Runs from the end of a fetch to the end of the next one but for its last clock; gives the clocks with that one.
  instruction(): number {
    for (let n = 1; ; n++) {
      if (this.reg('cpu.state') !== 1 && this.see('cpu.ends') === 1) return n;
      if (n > 40) return -1;
      this.clock();
    }
  }
}

const expectAll = (what: [string, number, number][]): string | null => {
  const wrong = what.filter(([, found, meant]) => found !== meant);
  return wrong.length === 0 ? null : wrong.slice(0, 4).map(([name, found, meant]) => `${name} is ${found.toString(16)} and not ${meant.toString(16)}`).join(', ');
};

function runCase(runner: Runner, i: Instruction, n: number, next: Next): string | null {
  const some = (): number => (next(4) ? next(256) : [0, 1, 127, 128, 255][next(5)]);
  const s = new Account((a) => runner.byte(a));
  runner.begin();
  [s.a, s.w, s.is, s.pc0, s.pc1, s.dc0, s.dc1, s.vector] = [some(), next(32), next(64), next(0x10000), next(0x10000), next(0x10000), next(0x10000), next(0x10000)];
  if (i.name === 'ASD' || i.name === 'AMD') s.a = next(10) * 16 + next(10) + 0x66;
  s.r = s.r.map(some);
  s.ports = [some(), some()];
  s.pins = [some(), some()];
  const bytes = Array.from({ length: i.bytes }, some);
  if ((i.name === 'IN' || i.name === 'OUT') ) bytes[0] = next(3) ? 12 + next(4) : 16 + next(240); // the Guide has them from port 4 on
  runner.place(s.pc0, [i.code | n, ...bytes]);
  const { m } = runner;
  [['cpu.a', s.a], ['cpu.w', s.w], ['cpu.is', s.is], ['cpu.latch0', s.ports[0]], ['cpu.latch1', s.ports[1]], ['smi.vector', s.vector],
    ...(['pc0', 'pc1', 'dc0', 'dc1'] as const).map((x) => [`smi.addresses.${x}`, s[x]])].forEach(([name, v]) => runner.set(name as string, v as number));
  m.writeMemory(m.memSlot('cpu.r'), Uint32Array.from(s.r));
  runner.input('pins0', s.pins[0]);
  runner.input('pins1', s.pins[1]);
  runner.clock(4);
  const cycles = s.run(i, n);
  const clocks = runner.instruction();
  const r = new Uint32Array(64);
  m.copyMemory(m.memSlot('cpu.r'), r);
  const result = expectAll([
    ['the clocks', clocks, cycles * 4], ['A', runner.reg('cpu.a'), s.a], ['W', runner.reg('cpu.w'), s.w], ['ISAR', runner.reg('cpu.is'), s.is],
    ...(['pc0', 'pc1', 'dc0', 'dc1'] as const).map((x): [string, number, number] => [x.toUpperCase(), runner.reg(`smi.addresses.${x}`), s[x]]),
    ...s.r.map((v, k): [string, number, number] => [`byte ${k}`, r[k], v]),
    ['port 0', runner.see('port0'), s.ports[0]], ['port 1', runner.see('port1'), s.ports[1]], ['the interrupt address', runner.reg('smi.vector'), s.vector],
    ...[...s.written].map(([a, v]): [string, number, number] => [`the memory at ${a.toString(16)}`, runner.byte(a), v]),
  ]);
  return result === null ? null : `${i.name} ${i.operand} with ${n}: ${result}`;
}

// Appendix C's timer counts, of every fifth line: what the timer holds, and how many counts are left to the interrupt.
const COUNTS = `FE 254 EE 250 C7 245 ED 240 A3 235 7E 230 CD 225 B6 220 C8 215 1B 210 7D 205 A9 200 25 195 A6 190 D3 185 78 180 04 175 90 170
14 165 8B 160 77 155 F2 150 4E 145 C3 140 63 135 67 130 E9 125 2D 120 BA 115 5A 110 56 105 C4 100 89 95 30 90 10 85 05 80 B3 75 65 70 AE 65
CF 60 F1 55 2A 50 50 45 0D 40 AF 35 EC 30 80 25 0F 20 E8 15 0E 10 CB 5 BF 1`.split(/\s+/);

const NOP = 0x2b;
const PRIVILEGED = LIST.filter((i) => i.privileged);
const OTHERS: { id: string; cases?: number; run: (runner: Runner, next: Next, k: number) => string | null }[] = [
  {
    id: 'the timer: its counts in Appendix C, and an interrupt every 255 counts after that',
    cases: COUNTS.length / 2,
    run(runner, next, k) {
      const [value, count] = [parseInt(COUNTS[2 * k], 16), Number(COUNTS[2 * k + 1])];
      runner.begin();
      runner.set('smi.interrupt.control', 3);
      runner.set('smi.interrupt.timer', value);
      const { m } = runner;
      const until = (): number => { let n = 0; while (!runner.reg('smi.interrupt.asked') && n < 9000) { m.clock(); n++; } return n; };
      const first = until();
      runner.set('smi.interrupt.asked', 0);
      return expectAll([['the clocks to the interrupt', first, count * 31], ['the clocks to the next', until(), 255 * 31]]);
    },
  },
  {
    id: 'the timer stands still with FF, and asks for nothing when timer interrupts are not on',
    cases: 40,
    run(runner, next) {
      runner.begin();
      const stopped = next(2);
      runner.set('smi.interrupt.control', stopped ? 3 : next(3));
      runner.set('smi.interrupt.timer', stopped ? 255 : next(255));
      for (let k = 0; k < 8000; k++) runner.m.clock();
      return expectAll([['the request', runner.reg('smi.interrupt.asked'), 0], ...(stopped ? [['the timer', runner.reg('smi.interrupt.timer'), 255] as [string, number, number]] : [])]);
    },
  },
  {
    id: 'an interrupt is taken after an instruction without privilege, at the address in ports 0C and 0D with bit 7 for its kind',
    run(runner, next) {
      const at = next(0xff00);
      const vector = (next(0xf0) * 256 + next(256)) ^ (at & 0x8000); // not where the program is
      const external = next(2);
      runner.begin();
      runner.place(at, [NOP, NOP]);
      runner.set('smi.addresses.pc0', at);
      runner.set('cpu.w', 16 | next(16));
      runner.set('smi.vector', vector);
      runner.set('smi.interrupt.control', external ? 1 : 3);
      runner.set('smi.interrupt.asked', 1);
      const w = runner.reg('cpu.w');
      const to = external ? vector | 0x80 : vector & ~0x80;
      runner.place(to, [NOP]);
      runner.clock(4);
      runner.instruction();
      const state = runner.reg('cpu.state');
      for (let k = 0; k < 60 && !(runner.reg('cpu.state') === 0 && runner.see('cpu.ends')); k++) runner.clock();
      return expectAll([['the interrupt', state, 2], ['PC0', runner.reg('smi.addresses.pc0'), to], ['PC1', runner.reg('smi.addresses.pc1'), at + 1],
        ['W', runner.reg('cpu.w'), w & 15], ['the request', runner.reg('smi.interrupt.asked'), 0]]);
    },
  },
  {
    id: 'an interrupt waits until the instruction after a privileged one is done, and while interrupts are off',
    run(runner, next) {
      const off = next(2);
      const i = PRIVILEGED[next(PRIVILEGED.length)];
      const at = 0x100 + next(0x7000);
      runner.begin();
      runner.place(at, off ? [NOP] : [i.code | (i.wide ? 12 : 0), 0x90, 0x00]);
      runner.set('smi.addresses.pc0', at);
      runner.set('smi.interrupt.control', 1);
      runner.set('smi.interrupt.asked', 1);
      runner.set('cpu.w', off ? 0 : 16);
      runner.m.setMemValue(runner.m.memSlot('cpu.r'), 9, 16n);
      runner.clock(4);
      runner.instruction();
      return expectAll([['the state', runner.reg('cpu.state'), 0]]);
    },
  },
  {
    id: 'ports 0E and 0F: the interrupt control, whose 3 clears a request, and the timer',
    run(runner, next) {
      const at = next(0xff00);
      const [port, value] = [0x0e + next(2), next(2) ? 3 : next(256)];
      runner.begin();
      runner.place(at, [0xb0 | port, NOP]);
      runner.set('smi.addresses.pc0', at);
      runner.set('cpu.a', value);
      runner.set('smi.interrupt.control', 3);
      runner.set('smi.interrupt.asked', 1);
      runner.clock(4);
      runner.instruction();
      return expectAll(port === 0x0e ? [['the control', runner.reg('smi.interrupt.control'), value & 3], ['the request', runner.reg('smi.interrupt.asked'), (value & 3) === 3 ? 0 : 1]]
        : [['the timer', runner.reg('smi.interrupt.timer'), value], ['the request', runner.reg('smi.interrupt.asked'), 0]]);
    },
  },
  {
    id: 'EXT INT asks for an interrupt when it begins, if external interrupts are on',
    run(runner, next) {
      const control = next(4);
      runner.begin();
      runner.set('smi.interrupt.control', control);
      runner.clock(3);
      const before = runner.reg('smi.interrupt.asked');
      runner.input('external', 1);
      runner.clock(2);
      const after = runner.reg('smi.interrupt.asked');
      runner.set('smi.interrupt.asked', 0);
      runner.clock(5);
      return expectAll([['the request before', before, 0], ['the request', after, control === 1 ? 1 : 0], ['the request later', runner.reg('smi.interrupt.asked'), 0]]);
    },
  },
  {
    id: 'a reset: address 0 with interrupts off, and the old address in PC1',
    run(runner, next) {
      const at = next(0x10000);
      runner.begin();
      runner.set('smi.addresses.pc0', at);
      runner.set('cpu.w', next(32));
      runner.input('reset', 1);
      runner.clock(3);
      runner.input('reset', 0);
      for (let k = 0; k < 20 && runner.reg('cpu.state') !== 0; k++) runner.clock();
      return expectAll([['PC0', runner.reg('smi.addresses.pc0'), 0], ['PC1', runner.reg('smi.addresses.pc1'), at], ['the interrupt bit', runner.reg('cpu.w') >> 4, 0]]);
    },
  },
];

// A 3851 alone, told by ROMC what to do: its own page, its ports and their pins, and its one data counter.
function psu(m: Executor, next: Next): string | null {
  const set = (name: string, v: number): void => m.setInput(name, BigInt(v));
  const see = (name: string): number => Number(m.signal(name));
  m.design.regs.forEach((x, i) => m.setRegValue(i, x.init));
  for (const [name, v] of [['external', 0], ['first', 1], ['pins_a', 255], ['pins_b', 255], ['rom', 0], ['ends', 1]] as const) set(name, v);
  // One cycle, with this on the bus; gives what the chip had there, or -1.
  const cycle = (romc: number, bus: number): number => {
    set('romc', romc);
    set('bus', bus);
    m.settle();
    const had = see('drives') ? see('dout') : -1;
    m.clock();
    m.settle();
    return had;
  };
  const [high, low, page, port, value, other, pins] = [next(256), next(256), 2, 4 + next(2), next(256), next(256), next(256)];
  cycle(0x16, high);
  cycle(0x19, low);
  set('rom', value);
  const read = cycle(0x02, 0);
  const place = high >> 2 === page;
  cycle(0x1d, 0); // XDC does nothing here
  const back = cycle(0x06, 0);
  cycle(0x1c, port);
  cycle(0x1a, other);
  set(port === 4 ? 'pins_a' : 'pins_b', pins);
  cycle(0x1c, port);
  const seen = cycle(0x1b, 0);
  cycle(0x1c, 8 + next(200));
  const others = cycle(0x1b, 0);
  const after = (high * 256 + low + 1) & 0xffff;
  return expectAll([['the byte of the ROM', read, place ? value : -1], ['DC0, high', back, after >> 10 === page ? after >> 8 : -1],
    [`port ${port}`, see(port === 4 ? 'port_a' : 'port_b'), other], [`port ${port} read`, seen, other | (~pins & 255)], ['another chip\'s port', others, -1]]);
}

export const f8Guide: Check = {
  id: 'f8-guide',
  machine: 'f8',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = await Promise.all(F8_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const next = sequence(0x3850f8);
    const runner = new Runner(wasm(elaborate(files, 'f8')));
    runner.m.writeMemory(runner.m.memSlot('memory'), Uint32Array.from({ length: 65536 }, () => next(256)));
    const items: ItemResult[] = [];
    const unit = (id: string, cases: number, run: (k: number) => string | null): void => {
      const failures = Array.from({ length: cases }, (_, k) => run(k)).filter((x) => x !== null);
      items.push({ id, passed: cases - failures.length, total: cases, failures: failures.slice(0, 3) });
    };
    for (const i of LIST) {
      // S, I and D are the registers 12, 13 and 14, and there is no 15; INS and OUTS 0 and 1 are listed apart.
      const values = Array.from({ length: 1 << i.wide }, (_, n) => n).filter((n) => (i.operand.includes('r') ? n < 15 : i.wide === 4 && /^(INS|OUTS)$/.test(i.name) ? n >= 12 : true));
      unit(`${i.name} ${i.operand}`, CASES, (k) => runCase(runner, i, values[k % values.length], next));
    }
    for (const other of OTHERS) unit(other.id, other.cases ?? CASES, (k) => other.run(runner, next, k));
    const alone = wasm(elaborate(files, 'f3851(PAGE = 2)'));
    unit('the 3851: its page of the ROM, its ports, and one data counter', CASES, () => psu(alone, next));
    return { check: this.id, unit: 'instruction or mechanism', items };
  },
};
