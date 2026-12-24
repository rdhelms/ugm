// The S1C88 (machines/s1c88, root s1c88) against this file's own account of Epson's S1C88 Core CPU Manual (MF657-05):
// its table of the instructions (section 4.3: code, operands and cycles), what section 4.4 says that each does, and
// sections 2.3, 3.3 and 3.5 for banks, reset and exceptions. The account reads an instruction by its name: it finds the
// operands from their notation and computes with JavaScript's numbers, those of decimal digits in tens and ones.
//
// The cases are UGM's own, from a pseudo-random sequence: one instruction, with registers, flags, bank and memory. Of
// each are compared all registers and flags, the bytes stored, in turn, the addresses read other than those of the
// code, the address of the next instruction, and the cycles. The check runs the cases on the WebAssembly tier.
//
// Not compared: decimal arithmetic on what is no decimal digit, and the order of two reads, which the manual leaves
// open. The flag Z after a division by 0, which it leaves open, too, is taken to be 0.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Executor } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';

export const S1C88_FILES = ['machines/s1c88/s1c88.ugm'];
const CASES = 48; // of each instruction

// The table: a code, how far on the next one is, the names, and the operands with their cycles. Names go on within the
// operands of each: the second name's codes follow the first one's.
type Instruction = { code: number; name: string; to: string; from: string; cycles: number };
export const TABLE: Instruction[] = [];
function codes(first: number, names: string, operands: string, skip = 1): void {
  const all = operands.split(' ');
  names.split(' ').forEach((name, k) => all.forEach((entry, i) => {
    if (entry === '-') return;
    const [, cycles, to, from = ''] = /^(\d+):([^,]*),?(.*)$/.exec(entry)!;
    TABLE.push({ code: first + (k * all.length + i) * skip, name, to, from, cycles: Number(cycles) - (name === 'CP' && to.startsWith('[') && first === 0xce00 ? 1 : 0) });
  }));
}
const eachOf = (list: string, of: (x: string) => string): string => list.split(' ').map(of).join(' ');
const ARITHMETIC = 'ADD ADC SUB SBC AND OR CP XOR';
const WORDS = 'BA HL IX IY';
codes(0x00, ARITHMETIC, '2:A,A 2:A,B 2:A,#nn 2:A,[HL] 3:A,[BR:ll] 4:A,[hhll] 2:A,[IX] 2:A,[IY]');
codes(0x40, 'LD', eachOf('A B L H', (r) => `1:${r},A 1:${r},B 1:${r},L 1:${r},H 3:${r},[BR:ll] 2:${r},[HL] 2:${r},[IX] 2:${r},[IY]`));
codes(0x60, 'LD', eachOf('[IX] [HL] [IY]', (r) => `2:${r},A 2:${r},B 2:${r},L 2:${r},H 4:${r},[BR:ll] 3:${r},[HL] 3:${r},[IX] 3:${r},[IY]`));
codes(0x78, 'LD', '3:[BR:ll],A 3:[BR:ll],B 3:[BR:ll],L 3:[BR:ll],H - 4:[BR:ll],[HL] 4:[BR:ll],[IX] 4:[BR:ll],[IY]');
codes(0x80, 'INC DEC', '2:A 2:B 2:L 2:H 2:BR 4:[BR:ll] 3:[HL] 2:SP');
codes(0x90, 'INC', '2:BA 2:HL 2:IX 2:IY');
codes(0x94, 'BIT', '2:A,B 3:[HL],#nn 2:A,#nn 2:B,#nn');
codes(0x98, 'DEC', '2:BA 2:HL 2:IX 2:IY');
codes(0x9c, 'AND OR XOR LD', '3:SC,#nn');
codes(0xa0, 'PUSH', '4:BA 4:HL 4:IX 4:IY 3:BR 3:EP 4:IP 3:SC');
codes(0xa8, 'POP', '3:BA 3:HL 3:IX 3:IY 2:BR 2:EP 3:IP 2:SC');
codes(0xb0, 'LD', '2:A,#nn 2:B,#nn 2:L,#nn 2:H,#nn 2:BR,#nn 3:[HL],#nn 3:[IX],#nn 3:[IY],#nn');
codes(0xb8, 'LD', `${eachOf(WORDS, (r) => `5:${r},[hhll]`)} ${eachOf(WORDS, (r) => `5:[hhll],${r}`)}`);
codes(0xc0, 'ADD LD', eachOf(WORDS, (r) => `3:${r},#mmnn`));
codes(0xc8, 'EX', '3:BA,HL 3:BA,IX 3:BA,IY 3:BA,SP 2:A,B 3:A,[HL]');
codes(0xd0, 'SUB CP', eachOf(WORDS, (r) => `3:${r},#mmnn`));
codes(0xd8, 'AND OR XOR', '5:[BR:ll],#nn');
codes(0xdb, 'CP BIT LD', '4:[BR:ll],#nn');
codes(0xde, 'PACK UPCK', '2:');
codes(0xe0, 'CARS', '5:C,rr 5:NC,rr 5:Z,rr 5:NZ,rr');
codes(0xe4, 'JRS', '2:C,rr 2:NC,rr 2:Z,rr 2:NZ,rr');
codes(0xe8, 'CARL', '6:C,qqrr 6:NC,qqrr 6:Z,qqrr 6:NZ,qqrr');
codes(0xec, 'JRL', '3:C,qqrr 3:NC,qqrr 3:Z,qqrr 3:NZ,qqrr');
codes(0xf0, 'CARS', '5:,rr');
codes(0xf1, 'JRS', '2:,rr');
codes(0xf2, 'CARL', '6:,qqrr');
codes(0xf3, 'JRL', '3:,qqrr');
codes(0xf4, 'JP', '2:HL');
codes(0xf5, 'DJR', '4:NZ,rr');
codes(0xf6, 'SWAP', '2:A 3:[HL]');
codes(0xf8, 'RET', '4:');
codes(0xf9, 'RETE', '5:');
codes(0xfa, 'RETS', '6:');
codes(0xfb, 'CALL', '8:[hhll]');
codes(0xfc, 'INT', '8:[kk]');
codes(0xfd, 'JP', '4:[kk]');
codes(0xff, 'NOP', '2:');
codes(0xce00, ARITHMETIC, '4:A,[IX+dd] 4:A,[IY+dd] 4:A,[IX+L] 4:A,[IY+L] 4:[HL],A 5:[HL],#nn 5:[HL],[IX] 5:[HL],[IY]');
const INDEXED = '[IX+dd] [IY+dd] [IX+L] [IY+L]';
codes(0xce40, 'LD', eachOf('A B L H', (r) => `${eachOf(INDEXED, (m) => `4:${r},${m}`)} ${eachOf(INDEXED, (m) => `4:${m},${r}`)}`));
codes(0xce60, 'LD', eachOf(INDEXED, (m) => `5:[HL],${m}`));
codes(0xce68, 'LD', eachOf(INDEXED, (m) => `5:[IX],${m}`));
codes(0xce78, 'LD', eachOf(INDEXED, (m) => `5:[IY],${m}`));
codes(0xce80, 'SLA SLL SRA SRL RL RLC RR RRC CPL NEG', '3:A 3:B 5:[BR:ll] 4:[HL]');
codes(0xcea8, 'SEP', '3:');
codes(0xceb0, 'AND OR XOR', '3:B,#nn 3:L,#nn 3:H,#nn -');
codes(0xcebc, 'CP', '3:B,#nn 3:L,#nn 3:H,#nn 3:BR,#nn');
codes(0xcec0, 'LD', '2:A,BR 2:A,SC 2:BR,A 3:SC,A 4:NB,#nn 3:EP,#nn 3:XP,#nn 3:YP,#nn 2:A,NB 2:A,EP 2:A,XP 2:A,YP 3:NB,A 2:EP,A 2:XP,A 2:YP,A');
codes(0xced0, 'LD', '5:A,[hhll] 5:B,[hhll] 5:L,[hhll] 5:H,[hhll] 5:[hhll],A 5:[hhll],B 5:[hhll],L 5:[hhll],H');
codes(0xced8, 'MLT', '12:');
codes(0xced9, 'DIV', '13:');
const CONDITIONS = 'LT LE GT GE V NV P M F0 F1 F2 F3 NF0 NF1 NF2 NF3';
codes(0xcee0, 'JRS', eachOf(CONDITIONS, (c) => `3:${c},rr`));
codes(0xcef0, 'CARS', eachOf(CONDITIONS, (c) => `6:${c},rr`));
for (const [k, r] of ['BA', 'HL'].entries()) {
  codes(0xcf00 + 32 * k, 'ADD ADC SUB SBC', eachOf(WORDS, (x) => `4:${r},${x}`));
  codes(0xcf18 + 32 * k, 'CP', eachOf(WORDS, (x) => `4:${r},${x}`));
}
codes(0xcf40, 'ADD', '4:IX,BA 4:IX,HL 4:IY,BA 4:IY,HL 4:SP,BA 4:SP,HL');
codes(0xcf48, 'SUB', '4:IX,BA 4:IX,HL 4:IY,BA 4:IY,HL 4:SP,BA 4:SP,HL');
codes(0xcf5c, 'CP', '4:SP,BA 4:SP,HL');
codes(0xcf60, 'ADC SBC', '4:BA,#mmnn 4:HL,#mmnn');
codes(0xcf68, 'ADD SUB CP LD', '4:SP,#mmnn', 2);
codes(0xcf70, 'LD', `${eachOf(WORDS, (r) => `6:${r},[SP+dd]`)} ${eachOf(WORDS, (r) => `6:[SP+dd],${r}`)} 6:SP,[hhll] - - - 6:[hhll],SP`);
codes(0xcfb0, 'PUSH POP', '3:A 3:B 3:L 3:H');
codes(0xcfb8, 'PUSH', '12:ALL 15:ALE');
codes(0xcfbc, 'POP', '11:ALL 14:ALE');
for (const [k, m] of ['[HL]', '[IX]'].entries()) codes(0xcfc0 + 16 * k, 'LD', `${eachOf(WORDS, (r) => `5:${r},${m}`)} ${eachOf(WORDS, (r) => `5:${m},${r}`)}`);
codes(0xcfd8, 'LD', `${eachOf(WORDS, (r) => `5:${r},[IY]`)} ${eachOf(WORDS, (r) => `5:[IY],${r}`)}`);
codes(0xcfe0, 'LD', eachOf(WORDS, (r) => eachOf(WORDS, (x) => `2:${r},${x}`)));
codes(0xcff0, 'LD', '2:SP,BA 2:SP,HL 2:SP,IX 2:SP,IY 2:HL,SP 2:HL,PC - - 2:BA,SP 2:BA,PC 2:IX,SP - - - 2:IY,SP');

const BYTE_REGISTERS = ['A', 'B', 'L', 'H', 'BR', 'EP', 'XP', 'YP', 'NB', 'CB'] as const;
const WORD_REGISTERS = ['IX', 'IY', 'SP', 'PC'] as const;
const FLAGS = ['Z', 'C', 'V', 'N', 'D', 'U', 'I'] as const;
type Name = (typeof BYTE_REGISTERS)[number] | (typeof WORD_REGISTERS)[number] | (typeof FLAGS)[number];
const NAMES: Name[] = [...BYTE_REGISTERS, ...WORD_REGISTERS, ...FLAGS];

function sequence(seed: number): (n: number) => number {
  let s = seed >>> 0 || 1;
  return (n) => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s % n;
  };
}

// The bytes at first: a mixture of the address and a number of the case.
const scrambled = (a: number, salt: number): number => (Math.imul(a ^ salt, 0x9e3779b1) >>> 13) & 255;

class Memory {
  readonly reads: number[] = [];
  readonly stores: [number, number][] = [];
  private readonly held = new Map<number, number>();
  private readonly salt: number;
  private readonly digits: boolean;
  constructor(salt: number, digits: boolean) { this.salt = salt; this.digits = digits; }
  peek(a: number): number {
    const v = this.held.get(a) ?? scrambled(a, this.salt);
    return this.digits && !this.held.has(a) ? tens(v % 100) : v;
  }
  put(a: number, v: number): void { this.held.set(a, v); }
  read(a: number): number { this.reads.push(a); return this.peek(a); }
  write(a: number, v: number): void { this.stores.push([a, v]); this.held.set(a, v); }
}
const tens = (v: number): number => Math.floor(v / 10) * 16 + (v % 10);

class Account {
  readonly r = {} as Record<Name, number>;
  readonly f: number;    // F3 to F0
  readonly memory: Memory;
  asleep = 0;            // 1 after HLT, 2 after SLP
  divided = false;       // by 0
  constructor(memory: Memory, f: number) { this.memory = memory; this.f = f; }

  code(at: number): number { return at >= 0x8000 ? this.r.CB * 0x8000 + (at - 0x8000) : at; }
  word(name: string): number {
    const { r } = this;
    return name === 'BA' ? r.B * 256 + r.A : name === 'HL' ? r.H * 256 + r.L : r[name as Name];
  }
  setWord(name: string, v: number): void {
    const { r } = this;
    if (name === 'BA') [r.B, r.A] = [v >> 8, v & 255];
    else if (name === 'HL') [r.H, r.L] = [v >> 8, v & 255];
    else r[name as Name] = v;
  }
  get sc(): number { const { r } = this; return r.I * 64 + r.U * 32 + r.D * 16 + r.N * 8 + r.V * 4 + r.C * 2 + r.Z; }
  set sc(v: number) { this.r.I = v >> 6; ['Z', 'C', 'V', 'N', 'D', 'U'].forEach((n, k) => { this.r[n as Name] = (v >> k) & 1; }); }
  push(v: number): void { this.r.SP = (this.r.SP + 0xffff) % 0x10000; this.memory.write(this.r.SP, v); }
  pop(): number { const v = this.memory.read(this.r.SP); this.r.SP = (this.r.SP + 1) % 0x10000; return v; }
  pushWord(v: number): void { this.push(v >> 8); this.push(v & 255); }
  popWord(): number { const low = this.pop(); return this.pop() * 256 + low; }
  // Where an exception or INT goes.
  vector(at: number): void {
    const { r, memory } = this;
    this.push(r.CB);
    this.pushWord(r.PC);
    this.push(this.sc);
    r.PC = memory.read(at) + 256 * memory.read(at + 1);
    r.CB = r.NB;
  }

  // Runs the instruction, whose first byte is at PC. Gives the cycles.
  step(): number {
    const { r, memory } = this;
    const begin = r.PC;
    const next = (): number => { const v = memory.peek(this.code(r.PC)); r.PC = (r.PC + 1) % 0x10000; return v; };
    let code = next();
    if (code === 0xce || code === 0xcf) code = code * 256 + next();
    const one = TABLE.find((x) => x.code === code)!;
    const { name } = one;
    let { cycles } = one;
    const signed = (v: number): number => (v > 127 ? v - 256 : v);

    // The operands in memory have their address, and the others their register. The bytes of the code come in the order
    // of their operands.
    type Operand = { register?: string; at?: number; value?: number; wide: boolean };
    const wide = [one.to, one.from].some((x) => ['BA', 'HL', 'IX', 'IY', 'SP', '#mmnn'].includes(x));
    const operand = (text: string): Operand => {
      const near = (page: number, base: number, by: number): Operand => ({ at: page * 0x10000 + ((base + by + 0x10000) % 0x10000), wide });
      switch (text) {
        case '#nn': case 'rr': return { value: next(), wide };
        case '#mmnn': case 'qqrr': { const low = next(); return { value: low + 256 * next(), wide }; }
        case '[HL]': return near(r.EP, this.word('HL'), 0);
        case '[IX]': return near(r.XP, r.IX, 0);
        case '[IY]': return near(r.YP, r.IY, 0);
        case '[IX+dd]': return near(r.XP, r.IX, signed(next()));
        case '[IY+dd]': return near(r.YP, r.IY, signed(next()));
        case '[SP+dd]': return near(0, r.SP, signed(next()));
        case '[IX+L]': return near(r.XP, r.IX, signed(r.L));
        case '[IY+L]': return near(r.YP, r.IY, signed(r.L));
        case '[BR:ll]': return near(r.EP, r.BR * 256, next());
        case '[hhll]': { const low = next(); return near(r.EP, next() * 256, low); }
        case '[kk]': return { at: next(), wide };
        default: return { register: text, wide };
      }
    };
    const above = (at: number): number => at - (at % 0x10000) + ((at + 1) % 0x10000);
    const get = (o: Operand): number => {
      if (o.value !== undefined) return o.value;
      if (o.at === undefined) return o.register === 'SC' ? this.sc : this.word(o.register!);
      const low = memory.read(o.at);
      return o.wide ? low + 256 * memory.read(above(o.at)) : low;
    };
    const set = (o: Operand, v: number): void => {
      if (o.at === undefined) {
        if (o.register === 'SC') this.sc = v; else this.setWord(o.register!, v);
      } else {
        memory.write(o.at, v & 255);
        if (o.wide) memory.write(above(o.at), v >> 8);
      }
    };
    const to = operand(one.to);
    const from = operand(one.from);
    const size = wide ? 65536 : 256;

    // The sum or the difference, and its flags.
    const add = (x: number, y: number, carry: number, sign: 1 | -1, plain: boolean): number => {
      const low = !plain && r.U === 1;
      if (!plain && r.D === 1) {
        const number = (v: number): number => (low ? v % 16 : Math.floor(v / 16) * 10 + (v % 16));
        const range = low ? 10 : 100;
        const all = number(x) + sign * (number(y) + carry);
        const v = tens((all + range) % range);
        Object.assign(r, { C: Number(all < 0 || all >= range), Z: Number(v === 0), N: 0, V: 0 });
        return v;
      }
      const range = low ? 16 : size;
      const about = (v: number): number => ((v % range) >= range / 2 ? (v % range) - range : v % range);
      const all = (x % range) + sign * ((y % range) + carry);
      const v = (all + range) % range;
      const exact = about(x) + sign * (about(y) + carry);
      Object.assign(r, { C: Number(all < 0 || all >= range), Z: Number(v === 0), N: Number(v >= range / 2), V: Number(exact < -range / 2 || exact >= range / 2) });
      return v;
    };
    const signs = (v: number): number => { r.N = Number(v > 127); r.Z = Number(v === 0); return v; };
    const shift = (v: number, lost: number): void => { set(to, signs(v)); r.C = lost; };

    const holds = (condition: string): boolean => {
      if (condition === '') return true;
      if (/^N[A-Z]/.test(condition)) return !holds(condition.slice(1));
      if (/^F\d$/.test(condition)) return ((this.f >> Number(condition[1])) & 1) === 1;
      const less = r.N !== r.V;
      return { C: r.C === 1, Z: r.Z === 1, V: r.V === 1, P: r.N === 0, M: r.N === 1, LT: less, GE: !less, LE: less || r.Z === 1, GT: !less && r.Z === 0 }[condition]!;
    };
    const go = (address: number): void => { r.PC = (address + 0x10000) % 0x10000; r.CB = r.NB; };
    const distance = (): number => (one.from === 'rr' ? signed(from.value!) : from.value!) + r.PC - 1;

    switch (name) {
      case 'LD': set(to, get(from.register === 'PC' ? { value: begin + 2, wide } : from)); break;
      case 'EX': { const [x, y] = [get(to), get(from)]; set(to, y); set(from, x); break; }
      case 'ADD': set(to, add(get(to), get(from), 0, 1, wide)); break;
      case 'ADC': set(to, add(get(to), get(from), r.C, 1, wide)); break;
      case 'SUB': set(to, add(get(to), get(from), 0, -1, wide)); break;
      case 'SBC': set(to, add(get(to), get(from), r.C, -1, wide)); break;
      case 'CP': add(get(to), get(from), 0, -1, true); break;
      case 'NEG': set(to, add(0, get(to), 0, -1, false)); break;
      case 'AND': case 'OR': case 'XOR': case 'BIT': {
        const [x, y] = [get(to), get(from)];
        const v = name === 'OR' ? x | y : name === 'XOR' ? x ^ y : x & y;
        if (name !== 'BIT') set(to, v);
        if (one.to !== 'SC') signs(v);
        break;
      }
      case 'INC': case 'DEC': {
        const v = (get(to) + (name === 'INC' ? 1 : size - 1)) % size;
        set(to, v);
        r.Z = Number(v === 0);
        break;
      }
      case 'CPL': set(to, signs(255 - get(to))); break;
      case 'SWAP': { const v = get(to); set(to, (v % 16) * 16 + (v >> 4)); break; }
      case 'SLA': case 'SLL': {
        const v = get(to);
        if (name === 'SLA') r.V = Number(signed(v) * 2 < -128 || signed(v) * 2 > 127);
        shift((v * 2) % 256, v >> 7);
        break;
      }
      case 'RL': { const v = get(to); shift((v * 2) % 256 + r.C, v >> 7); break; }
      case 'RLC': { const v = get(to); shift((v * 2) % 256 + (v >> 7), v >> 7); break; }
      case 'SRA': { const v = get(to); r.V = 0; shift((signed(v) >> 1) & 255, v % 2); break; }
      case 'SRL': { const v = get(to); shift(v >> 1, v % 2); break; }
      case 'RR': { const v = get(to); shift((v >> 1) + 128 * r.C, v % 2); break; }
      case 'RRC': { const v = get(to); shift((v >> 1) + 128 * (v % 2), v % 2); break; }
      case 'PACK': r.A = (r.B % 16) * 16 + (r.A % 16); break;
      case 'UPCK': [r.B, r.A] = [r.A >> 4, r.A % 16]; break;
      case 'SEP': r.B = r.A > 127 ? 255 : 0; break;
      case 'MLT': {
        const v = r.L * r.A;
        this.setWord('HL', v);
        Object.assign(r, { N: v >> 15, V: 0, C: 0, Z: Number(v === 0) });
        break;
      }
      case 'DIV': {
        const v = this.word('HL');
        r.C = 0;
        if (r.A === 0) { this.divided = true; Object.assign(r, { N: 1, V: 1, Z: 0 }); break; }
        const quotient = Math.floor(v / r.A);
        r.V = Number(quotient > 255);
        r.N = Number(quotient > 127);
        r.Z = Number(quotient === 0);
        if (quotient < 256) [r.L, r.H] = [quotient, v % r.A];
        break;
      }
      case 'PUSH': case 'POP': {
        const lists: Record<string, string> = { ALL: 'BA HL IX IY BR', ALE: 'BA HL IX IY BR EP XP YP', IP: 'XP YP' };
        const list = (lists[one.to] ?? one.to).split(' ');
        const isWord = (x: string): boolean => WORDS.split(' ').includes(x);
        if (name === 'PUSH') {
          for (const x of list) if (isWord(x)) this.pushWord(this.word(x)); else this.push(x === 'SC' ? this.sc : r[x as Name]);
        } else {
          for (const x of list.reverse()) if (isWord(x)) this.setWord(x, this.popWord()); else if (x === 'SC') this.sc = this.pop(); else r[x as Name] = this.pop();
        }
        break;
      }
      case 'JRS': case 'JRL': if (holds(one.to)) go(distance()); else r.NB = r.CB; break;
      case 'DJR': {
        r.B = (r.B + 255) % 256;
        r.Z = Number(r.B === 0);
        if (r.B) go(distance()); else r.NB = r.CB;
        break;
      }
      case 'JP': go(one.to === 'HL' ? this.word('HL') : memory.read(to.at!) + 256 * memory.read(to.at! + 1)); break;
      case 'CARS': case 'CARL': case 'CALL': {
        if (name !== 'CALL' && !holds(one.to)) { r.NB = r.CB; cycles -= 3; break; }
        this.push(r.CB);
        this.pushWord(r.PC);
        go(name === 'CALL' ? memory.read(to.at!) + 256 * memory.read(above(to.at!)) : distance());
        break;
      }
      case 'INT': this.vector(to.at!); break;
      case 'RETE': case 'RET': case 'RETS':
        if (name === 'RETE') this.sc = this.pop();
        r.PC = (this.popWord() + (name === 'RETS' ? 2 : 0)) % 0x10000;
        r.CB = r.NB = this.pop();
        break;
      default: break; // NOP
    }
    return cycles;
  }
}

// The machine. A run begins in the cycle in which the first byte of an instruction is read.
class Runner {
  readonly m: Executor;
  private readonly signals: Record<'addr' | 'rd' | 'wr' | 'dout' | 'sync' | 'iack' | 'halted' | 'asleep', number>;
  constructor(m: Executor) {
    this.m = m;
    this.signals = Object.fromEntries(['addr', 'rd', 'wr', 'dout', 'sync', 'iack', 'halted', 'asleep'].map((n) => [n, m.signalSlot(n)])) as Runner['signals'];
    this.lines(0, 0, 0);
    m.setInput('clock_enable', 1n);
    m.setInput('reset', 0n);
  }
  see(name: keyof Runner['signals']): number { return this.m.signalNumber(this.signals[name]); }
  lines(level: number, vector: number, nmi: number): void {
    this.m.setInput('level', BigInt(level));
    this.m.setInput('vector', BigInt(vector));
    this.m.setInput('nmi', BigInt(nmi));
  }
  start(account: Account): void {
    const { m } = this;
    const { r } = account;
    m.design.regs.forEach((x, i) => m.setRegValue(i, x.init));
    const set = (name: string, v: number): void => m.setReg(name, BigInt(v));
    for (const n of ['BR', 'EP', 'XP', 'YP', 'NB', 'CB', 'IX', 'IY', 'SP', ...FLAGS]) set(n.toLowerCase(), r[n as Name]);
    set('ba', r.B * 256 + r.A);
    set('hl', r.H * 256 + r.L);
    set('pc', (r.PC + 1) % 0x10000);
    set('address', account.code(r.PC));
    set('st', 2);
    m.setInput('f', BigInt(account.f));
  }
  // One cycle, on `memory`. Gives whether the next one begins an instruction.
  cycle(memory: Memory, code: (a: number) => boolean): boolean {
    const { m } = this;
    m.settle();
    const a = this.see('addr');
    if (this.see('rd')) m.setInput('din', BigInt(code(a) ? memory.peek(a) : memory.read(a)));
    if (this.see('wr')) memory.write(a, this.see('dout'));
    m.settle();
    m.clock();
    m.settle();
    return this.see('sync') === 1;
  }
  // The registers, with the program counter at the instruction that is read now.
  registers(): Record<Name, number> {
    const { m } = this;
    const reg = (name: string): number => Number(m.reg(name));
    const all = Object.fromEntries(NAMES.filter((n) => !'ABLH'.includes(n)).map((n) => [n, reg(n.toLowerCase())])) as Record<Name, number>;
    const [ba, hl] = [reg('ba'), reg('hl')];
    Object.assign(all, { A: ba & 255, B: ba >> 8, L: hl & 255, H: hl >> 8, PC: (all.PC + (reg('taking') ? 0 : 0xffff)) % 0x10000 });
    return all;
  }
}

const hex = (v: number, digits = 2): string => `${v.toString(16).toUpperCase().padStart(digits, '0')}H`;

// What differs between the account and the machine after a run, or nothing.
function difference(account: Account, runner: Runner, memory: Memory, cycles: number, ran: number): string | null {
  const got = runner.registers();
  const name = NAMES.find((n) => got[n] !== account.r[n]);
  if (name) return `${name} is ${hex(got[name])}, not ${hex(account.r[name])}`;
  if (runner.see('addr') !== account.code(account.r.PC)) return `the next instruction is read from ${hex(runner.see('addr'), 6)}`;
  const text = (list: [number, number][]): string => list.map(([a, v]) => `${hex(v)} at ${hex(a, 6)}`).join(', ');
  if (text(memory.stores) !== text(account.memory.stores)) return `it stores ${text(memory.stores) || 'nothing'}, not ${text(account.memory.stores) || 'anything'}`;
  const sorted = (list: number[]): string => [...list].sort((a, b) => a - b).map((a) => hex(a, 6)).join(', ');
  if (sorted(memory.reads) !== sorted(account.memory.reads)) return `it reads ${sorted(memory.reads) || 'nothing'}, not ${sorted(account.memory.reads) || 'anything'}`;
  if (ran !== cycles) return `it takes ${ran} cycles, not ${cycles}`;
  return null;
}

// A case: registers from the sequence, and the bytes `code` at the program counter, in two equal memories.
function situation(next: (n: number) => number, code: number[], change: (a: Account) => void = () => {}): [Account, Memory] {
  const digits = next(2) === 1;
  const salt = next(0x7fffffff);
  const [mine, its] = [new Memory(salt, digits), new Memory(salt, digits)];
  const account = new Account(mine, next(16));
  const { r } = account;
  const some = (): number => (next(4) ? next(256) : [0, 1, 127, 128, 255][next(5)]);
  for (const n of BYTE_REGISTERS) r[n] = some();
  for (const n of WORD_REGISTERS) r[n] = some() * 256 + some();
  for (const n of FLAGS) r[n] = next(2);
  r.I = next(4);
  r.D = Number(digits && next(4) > 0);
  if (r.D) for (const n of ['A', 'B'] as const) r[n] = tens(r[n] % 100);
  if (next(3)) r.NB = r.CB;
  r.PC = Math.max(4, Math.min(0xfff0, r.PC));
  change(account);
  const bytes = [...code, ...Array.from({ length: 6 }, () => (digits ? tens(next(100)) : some()))];
  bytes.forEach((v, k) => { for (const m of [mine, its]) m.put(account.code(r.PC + k), v); });
  return [account, its];
}

// Whether an address is one of the bytes at the program counter as it is now. Data read there counts as code.
function codeOfCase(account: Account): (a: number) => boolean {
  const all = new Set(Array.from({ length: 8 }, (_, k) => account.code((account.r.PC + k) % 0x10000)));
  return (a) => all.has(a);
}

const codeOf = (x: Instruction): number[] => (x.code > 255 ? [x.code >> 8, x.code & 255] : [x.code]);

// One instruction. `most` is far beyond the longest.
function runOne(runner: Runner, account: Account, memory: Memory): string | null {
  const isCode = codeOfCase(account);
  runner.start(account);
  runner.lines(0, 0, 0);
  const cycles = account.step();
    let ran = 1;
  for (; ran < 40 && !runner.cycle(memory, isCode); ran++);
  const reads = account.memory.reads.filter((a) => !isCode(a));
  account.memory.reads.splice(0, Infinity, ...reads);
  return difference(account, runner, memory, cycles, ran);
}

const INSTRUCTIONS = [...new Set(TABLE.map((x) => x.name))];

function runInstruction(name: string, runner: Runner, next: (n: number) => number): [number, string[]] {
  const failures: string[] = [];
  const all = TABLE.filter((x) => x.name === name);
  for (const x of all) {
    for (let k = 0; k < CASES; k++) {
      const [account, memory] = situation(next, codeOf(x), name === 'DIV' ? (a) => { a.r.A ||= 7; if (k % 2) a.r.H = next(a.r.A); } : undefined);
      const bad = runOne(runner, account, memory);
      if (bad) failures.push(`${codeOf(x).map((v) => hex(v)).join(' ')}, ${x.name} ${x.to}${x.from ? `,${x.from}` : ''}: ${bad}`);
    }
  }
  return [all.length * CASES, failures];
}

// The exceptions. Each runs one instruction, or some, with the lines as given, and then the exception.
type Situation = { name: string; run: (runner: Runner, next: (n: number) => number) => string | null };
const NOP = 0xff;
const nothing = (): boolean => false;

// The instructions of `code` run, with a request of `level` or an NMI from the first cycle on. The exception is due
// after `before` of them, or never.
function interrupted(runner: Runner, next: (n: number) => number, code: number[], before: number, given: { level?: number; nmi?: boolean; mask: number; zero?: boolean }): string | null {
  const vector = 6 + 2 * next(125);
  const [account, memory] = situation(next, code, (a) => { a.r.I = given.mask; if (given.zero) a.r.A = 0; });
  const isCode = codeOfCase(account);
  runner.start(account);
  runner.lines(given.level ?? 0, vector, given.nmi ? 1 : 0);
  let cycles = 0;
  for (let k = 0; k < before; k++) cycles += account.step();
  let ran = 0;
  for (let begun = 0; begun < before && ran < 100; ran++) if (runner.cycle(memory, isCode)) begun++;
  const taken = Number(runner.m.reg('taking')) === 1;
  const level = account.divided ? 3 : given.nmi ? 3 : given.level ?? 0;
  const due = account.divided || given.nmi || level > account.r.I;
  if (taken !== due) return due ? 'the exception does not come' : 'an exception comes';
  if (due) {
    const i = level;
    account.vector(account.divided ? 2 : given.nmi ? 4 : vector);
    account.r.I = i;
    cycles += 8;
    let acknowledged = 0;
    do {
      ran++;
      acknowledged += runner.see('iack');
      if (runner.see('iack')) runner.lines(given.level ?? 0, vector, 0);
    } while (!runner.cycle(memory, nothing) && ran < 100);
    // The first of these cycles reads a byte that is not used.
    if (memory.reads.length) memory.reads.shift();
    if (acknowledged !== 1) return `${acknowledged} cycles acknowledge it, not 1`;
    // The next request has to wait for a higher level.
    if (!given.nmi && !account.divided && Number(runner.m.reg('taking')) === 1) return 'the same level comes twice';
  }
  account.memory.reads.splice(0, Infinity, ...account.memory.reads.filter((a) => !isCode(a) || due));
  return difference(account, runner, memory, cycles, ran);
}

const SITUATIONS: Situation[] = [
  ...[0, 1, 2, 3].map((mask): Situation => ({
    name: `requests of all levels, with I at ${mask}`,
    run: (runner, next) => interrupted(runner, next, [NOP], 1, { level: next(4), mask }),
  })),
  { name: 'NMI, which no level keeps away', run: (runner, next) => interrupted(runner, next, [NOP], 1, { nmi: true, mask: next(4) }) },
  { name: 'division by 0', run: (runner, next) => interrupted(runner, next, [0xce, 0xd9], 1, { mask: next(4), zero: true }) },
  {
    name: 'one instruction more after those that change SC or NB',
    run: (runner, next) => {
      const code = [[0x9c, 0x3f], [0x9d, 0x00], [0x9e, 0x00], [0x9f, 0x00], [0xce, 0xc4, 0x02], [0xce, 0xcc]][next(6)];
      const [account, memory] = situation(next, [...code, NOP], (a) => { a.r.I = 0; });
      runner.start(account);
      runner.lines(1 + next(3), 6, 0);
      const steps = [account.step(), account.step()];
      const isCode = (): boolean => true;
      let ran = 0;
      while (ran < 100 && (ran++, !runner.cycle(memory, isCode)));
      if (Number(runner.m.reg('taking'))) return 'the exception comes at once';
      if (ran !== steps[0]) return `the instruction takes ${ran} cycles, not ${steps[0]}`;
      while (ran < 100 && (ran++, !runner.cycle(memory, isCode)));
      if (!Number(runner.m.reg('taking'))) return 'the exception does not come after the next instruction';
      return difference(account, runner, memory, steps[0] + steps[1], ran);
    },
  },
  ...[0xae, 0xaf].map((code): Situation => ({
    name: `${code === 0xae ? 'HLT' : 'SLP'}, until a request comes`,
    run: (runner, next) => {
      const [account, memory] = situation(next, [0xce, code], (a) => { a.r.I = next(3); });
      runner.start(account);
      runner.lines(account.r.I, 6, 0);
      for (let k = 0; k < 50; k++) if (runner.cycle(memory, () => true)) return 'it goes on without a request';
      if (!runner.see('halted') || runner.see('asleep') !== (code & 1)) return 'halted and asleep do not say so';
      const vector = 6 + 2 * next(125);
      const level = account.r.I + 1;
      runner.lines(level, vector, 0);
      account.r.PC = (account.r.PC + 2) % 0x10000;
      account.vector(vector);
      account.r.I = level;
      for (let k = 0; k < 20 && !runner.cycle(memory, () => true); k++);
      for (let k = 0; k < 20 && !runner.cycle(memory, () => true); k++);
      account.memory.reads.splice(0);
      return difference(account, runner, memory, 0, 0);
    },
  })),
  {
    name: 'reset',
    run: (runner, next) => {
      const [account, memory] = situation(next, [NOP]);
      runner.start(account);
      runner.lines(3, 6, 1);
      for (let k = next(3); k > 0; k--) runner.cycle(memory, () => true);
      runner.m.setInput('reset', 1n);
      runner.cycle(memory, () => true);
      runner.m.setInput('reset', 0n);
      const { r } = account;
      Object.assign(r, { PC: memory.peek(0) + 256 * memory.peek(1), CB: 1, NB: 1, EP: 0, XP: 0, YP: 0, U: 0, D: 0, N: 0, V: 0, C: 0, Z: 0, I: 3 });
      for (let k = 0; k < 20 && !runner.cycle(memory, () => true); k++);
      return difference(account, runner, memory, 0, 0);
    },
  },
];

export const s1c88Manual: Check = {
  id: 's1c88-manual',
  machine: 's1c88',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(S1C88_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const runner = new Runner(wasm(elaborate(sources, 's1c88')));
    const items = INSTRUCTIONS.map((name, k): ItemResult => {
      const [total, failures] = runInstruction(name, runner, sequence((k + 1) * 0x9e3779b1));
      return { id: name, passed: total - failures.length, total, failures: failures.slice(0, 3) };
    });
    items.push(...SITUATIONS.map((s, k): ItemResult => {
      const next = sequence((k + 101) * 0x9e3779b1);
      const failures = Array.from({ length: CASES }, () => s.run(runner, next)).filter((x) => x !== null);
      return { id: s.name, passed: CASES - failures.length, total: CASES, failures: failures.slice(0, 3) };
    }));
    return { check: 's1c88-manual', unit: 'instruction or exception', items };
  },
};
