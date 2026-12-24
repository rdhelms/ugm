// The uPD7801 (machines/ucom87, root ucom87) and the uPD78C06 (root upd78c06) against this file's own account of NEC's
// data sheets: that of the uPD7801 in NEC's 1982 microcomputer catalog, pages 278 to 286, and those of the uPD78C05
// (1981) and the uPD78C06 (1984): their lists of instructions with clocks, their tables of flags, their sections on the
// timers, the interrupts and the stand-by modes, and their lists of what a reset does.
//
// The cases are UGM's own, from a pseudo-random sequence: the unit's instruction and then another one, with registers,
// flags, interrupt requests, memory and pins. After each instruction are compared all registers and flags, the ports,
// the requests, the clocks, the bytes that the bus carried, in turn, and the chip's RAM. Bytes on the bus take up to three
// clocks more, as `wait` asks. The check runs on the WebAssembly tier.
//
// The uPD7801's data sheet does not give the instructions' codes: those that the uPD78C06 shares are from the two other
// data sheets, the rest from MAME, as in the description. After DAA only sums of two decimal numbers are compared, without
// the half carry. Skipped instructions take the clocks in which their bytes are read, which the data sheets do not say.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Executor } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';

export const UCOM87_FILES = ['machines/ucom87/ucom87.ugm'];
const CASES = 120; // of each unit

// NEC's lists: name, operands, code (x is the operand that varies), bytes after the code, clocks of the uPD7801 and of
// the uPD78C05, which has no ROM of its own; "-" if the chip lacks the instruction.
const LIST = `
MOV r1,A 00011xxx 0 4 4
MOV A,r1 00001xxx 0 4 4
MOV sr,A 010011011100xxxx 0 10 10
MOV A,sr1 010011001100xxxx 0 10 10
MOV r,word 0111000001101xxx 2 17 17
MOV word,r 0111000001111xxx 2 17 17
MVI r,byte 01101xxx 1 7 7
MVIW wa,byte 01110001 2 13 -
MVIX rpa1,byte 010010xx 1 10 -
STAW wa 00111000 1 10 10
LDAW wa 00101000 1 10 10
STAX rpa 00111xxx 0 7 7
LDAX rpa 00101xxx 0 7 7
EXX - 00010001 0 4 -
EX - 00010000 0 4 -
BLOCK - 00110001 0 13 -
SBCD word 0111000000011110 2 20 20
SDED word 0111000000101110 2 20 20
SHLD word 0111000000111110 2 20 20
SSPD word 0111000000001110 2 20 20
LBCD word 0111000000011111 2 20 20
LDED word 0111000000101111 2 20 20
LHLD word 0111000000111111 2 20 20
LSPD word 0111000000001111 2 20 20
PUSH rp1 0100100000xx1110 0 17 17
POP rp1 0100100000xx1111 0 15 14
LXI rp,word 00xx0100 2 10 10
TABLE - 00100001 0 19 -
INR r2 010000xx 0 4 4
INRW wa 00100000 1 13 13
DCR r2 010100xx 0 4 4
DCRW wa 00110000 1 13 13
INX rp 00xx0010 0 7 7
DCX rp 00xx0011 0 7 7
DAA - 01100001 0 4 4
STC - 0100100000101011 0 8 8
CLC - 0100100000101010 0 8 8
RLD - 0100100000111000 0 17 17
RRD - 0100100000111001 0 17 17
RAL - 0100100000110000 0 8 8
RCL - 0100100000110010 0 8 -
RAR - 0100100000110001 0 8 8
RCR - 0100100000110011 0 8 -
SHAL - 0100100000110100 0 8 -
SHCL - 0100100000110110 0 8 -
SHAR - 0100100000110101 0 8 -
SHCR - 0100100000110111 0 8 -
JMP word 01010100 2 10 10
JB - 01110011 0 4 4
JR word 11xxxxxx 0 13 10
JRE word 0100111x 1 13 13
CALL word 01000100 2 16 16
CALB - 01100011 0 13 -
CALF word 01111xxx 1 16 13
CALT word 10xxxxxx 0 19 19
SOFTI - 01110010 0 19 -
RET - 00001000 0 11 10
RETS - 00011000 0 11 10
RETI - 01100010 0 15 13
BIT bit,wa 01011xxx 1 10 -
SKC - 0100100000001010 0 8 -
SKNC - 0100100000011010 0 8 8
SKZ - 0100100000001100 0 8 -
SKNZ - 0100100000011100 0 8 8
SKIT f 0100100000000xxx 0 8 -
SKNIT f 0100100000010xxx 0 8 8
NOP - 00000000 0 4 4
EI - 0100100000100000 0 8 8
DI - 0100100000100100 0 8 8
SIO - 00001001 0 4 4
STM - 00011001 0 4 4
IN byte 01001100 1 10 -
OUT byte 01001101 1 10 -
PEX - 0100100000101101 0 11 11
PEN - 0100100000101100 0 11 -
PER - 0100100000111100 0 11 8
`;
// The arithmetic and logic, in the order of their numbers in the codes: NEC's name, and that with an immediate byte.
const OPERATIONS = `ANA ANI, XRA XRI, ORA ORI, ADDNC ADINC, GTA GTI, SUBNB SUINB, LTA LTI, ADD ADI, ONA ONI, ADC ACI, OFFA OFFI, SUB SUI, NEA NEI,
SBB SBI, EQA EQI`.split(',').map((x) => x.trim().split(' '));
const KEEPS = new Set(['GTA', 'LTA', 'ONA', 'OFFA', 'NEA', 'EQA']); // the operands

export type Line = { name: string; operand: string; code: string; after: number; clocks: [number, number]; operation?: string };
const lineOf = (text: string, operation?: string): Line => {
  const [name, operand, code, after, big, small] = text.split(' ');
  return { name, operand, code, after: Number(after), clocks: [big === '-' ? 0 : Number(big), small === '-' ? 0 : Number(small)], operation };
};
export const LINES: Line[] = [...LIST.trim().split('\n').map((text) => lineOf(text)), ...OPERATIONS.flatMap(([name, immediate], k) => {
  const n = (k + 1).toString(2).padStart(4, '0');
  const keeps = KEEPS.has(name);
  const tests = name === 'ONA' || name === 'OFFA';
  const special = keeps ? 14 : 17;
  const lines = [
    `${name} A,r 011000001${n}xxx 0 8 ${tests ? '-' : 8}`, `${name}X rpa 011100001${n}xxx 0 11 11`, `${name}W wa 011101001${n}000 1 14 -`,
    `${immediate} A,byte 0${n.slice(0, 3)}011${n[3]} 1 7 7`, `${immediate} r,byte 011001000${n}xxx 1 11 -`,
    `${immediate} sr2,byte 011001001${n}0xx 1 ${special} ${tests || name === 'ANA' || name === 'ORA' ? special : '-'}`,
  ];
  if (!tests) lines.push(`${name} r,A 011000000${n}xxx 0 8 -`);
  if (n[3] === '1') lines.push(`${immediate}W wa,byte 0${n.slice(0, 3)}0101 2 ${keeps ? 13 : 16} ${keeps ? 13 : 16}`);
  return lines.map((text) => lineOf(text, name));
})];
// The values of x for each operand; [the uPD7801, the uPD78C06].
const upTo = (n: number, from = 0): number[] => Array.from({ length: n - from }, (_, k) => k + from);
const VALUES: Record<string, [number[], number[]]> = {
  r: [upTo(8), upTo(8, 1)], r1: [upTo(8, 2), upTo(8, 2)], r2: [[1, 2, 3], [1, 2, 3]], rp: [upTo(4), upTo(4)], rp1: [upTo(4), upTo(4)], rpa: [upTo(8, 1), upTo(8, 1)],
  rpa1: [[1, 2, 3], []], sr: [upTo(9), [0, 1, 3, 4, 6, 8, 9, 10, 11]], sr1: [[0, 1, 2, 3, 8], [0, 1, 2, 3, 8, 9]], sr2: [upTo(4), upTo(4)], f: [upTo(5), [0, 1, 2, 4]],
};
const widthOf = (line: Line): number => line.code.replace(/[^x]/g, '').length;
export function valuesOf(line: Line, small: 0 | 1): number[] {
  const kind = line.operand.split(',').find((x) => x in VALUES);
  return kind ? VALUES[kind][small] : upTo(2 ** widthOf(line));
}
export const codeOf = (line: Line, value: number): number[] => {
  const width = widthOf(line);
  const code = width ? line.code.replace(/x+/, value.toString(2).padStart(width, '0')) : line.code;
  return code.match(/.{8}/g)!.map((b) => parseInt(b, 2));
};

type Pins = { b: number; c: number; int0: number };
class Account {
  small: 0 | 1; // 1: the uPD78C06
  r = [0, 0, 0, 0, 0, 0, 0, 0]; // V, A, B, C, D, E, H, L
  others = [0, 0, 0, 0, 0, 0, 0, 0];
  pc = 0; sp = 0; z = 0; sk = 0; hc = 0; l1 = 0; l0 = 0; cy = 0; enabled = 0;
  pa = 0; pb = 0; portC = 0; mk = 0; mb = 0; mc = 0; tm = 0; tmm = 0; serial = 0; external = 1; requests = [0, 0, 0, 0, 0]; pe = 0; peMode = 0;
  bus: string[] = [];
  written = new Map<number, number>();
  readonly memory: (a: number) => number;
  readonly pins: Pins;
  clocks = 0;
  skipped = false;
  constructor(small: 0 | 1, memory: (a: number) => number, pins: Pins) { this.small = small; this.memory = memory; this.pins = pins; }

  peek(a: number): number { return this.written.get(a & 0xffff) ?? this.memory(a & 0xffff); }
  private read(at: number): number {
    const a = at & 0xffff;
    if (a < 0xff80) this.bus.push(`read ${a.toString(16)}`);
    return this.peek(a);
  }
  private write(at: number, v: number): void {
    const a = at & 0xffff;
    if (a < 0xff80) this.bus.push(`write ${a.toString(16)} ${v.toString(16)}`);
    this.written.set(a, v);
  }
  private next(): number {
    if (this.small && this.pc < 0x1000) this.clocks += 2;
    const v = this.read(this.pc);
    this.pc = (this.pc + 1) & 0xffff;
    return v;
  }
  private pair(p: number): number { return p === 0 ? this.sp : this.r[2 * p] * 256 + this.r[2 * p + 1]; }
  private setPair(p: number, v: number): void { if (p === 0) this.sp = v & 0xffff; else [this.r[2 * p], this.r[2 * p + 1]] = [(v >> 8) & 255, v & 255]; }
  private store(n: number, v: number): void { if (!this.small || n !== 0) this.r[n] = v; }
  private push(v: number): void { this.sp = (this.sp - 1) & 0xffff; this.write(this.sp, v); }
  private pop(): number { const v = this.read(this.sp); this.sp = (this.sp + 1) & 0xffff; return v; }
  private call(to: () => number): void { this.push(this.pc >> 8); this.push(this.pc & 255); this.pc = to(); }
  private get psw(): number { return 64 * this.z + 32 * this.sk + 16 * this.hc + 8 * this.l1 + 4 * this.l0 + this.cy; }
  // An address in a pair, which may count up or down after it.
  private indirect(n: number): number {
    const p = n < 4 ? n : 2 + (n % 2);
    const a = this.pair(p);
    if (n > 3) this.setPair(p, a + (n < 6 ? 1 : -1));
    return a;
  }
  // Of the port C's pins, 3 to 6 are the chip's own; NEC's table for MODE C.
  get portCPins(): number { return (this.portC & 0x87) | (this.mc & this.portC & 0x78) | (this.mc & 8 ? 0 : 8); }
  private special(n: number): number {
    const { b, c } = this.pins;
    switch (n) {
      case 0: return this.pa;
      case 1: return (b & this.mb) | (this.pb & ~this.mb & 255);
      case 2: { const inputs = this.small ? 255 : 0x84 | (this.mc & 3); return (c & inputs) | (this.portCPins & ~inputs & 255); }
      case 3: return this.mk;
      case 8: return this.serial;
      default: return this.tmm;
    }
  }
  private setSpecial(n: number, v: number): void {
    switch (n) {
      case 0: this.pa = v; break;
      case 1: this.pb = v; break;
      case 2: this.portC = v; break;
      case 3: this.mk = v; break;
      case 4: this.mb = v; break;
      case 5: this.mc = v; break;
      case 6: this.tm = this.small ? v : (this.tm & 0xf00) + v; break;
      case 7: this.tm = (v & 15) * 256 + (this.tm & 255); break;
      case 8: this.serial = v; break;
      case 9: this.tmm = v & 7; break;
      case 10: this.external = (v >> 6) & 1; break;
      default: break;
    }
  }
  // x operation y; the flags; gives what the first operand becomes.
  private operate(name: string, x: number, y: number): number {
    let v = 0;
    const plus = (by: number): void => { this.cy = x + y + by > 255 ? 1 : 0; this.hc = (x & 15) + (y & 15) + by > 15 ? 1 : 0; v = (x + y + by) & 255; };
    const less = (by: number): void => { this.cy = x - y - by < 0 ? 1 : 0; this.hc = (x & 15) - (y & 15) - by < 0 ? 1 : 0; v = (x - y - by) & 255; };
    switch (name) {
      case 'ANA': case 'ONA': case 'OFFA': v = x & y; break;
      case 'XRA': v = x ^ y; break;
      case 'ORA': v = x | y; break;
      case 'ADD': case 'ADDNC': plus(0); break;
      case 'ADC': plus(this.cy); break;
      case 'SBB': less(this.cy); break;
      case 'GTA': less(1); break;
      default: less(0);
    }
    this.z = v === 0 ? 1 : 0;
    const skips: Record<string, boolean> = { ADDNC: !this.cy, SUBNB: !this.cy, GTA: !this.cy, LTA: !!this.cy, ONA: v !== 0, OFFA: v === 0, NEA: v !== 0, EQA: v === 0 };
    this.sk = skips[name] ? 1 : 0;
    return KEEPS.has(name) ? x : v;
  }
  private count(x: number, by: number): number {
    const v = (x + by) & 255;
    this.z = v === 0 ? 1 : 0;
    this.sk = x + by !== v ? 1 : 0;
    this.hc = (x & 15) + by !== (v & 15) ? 1 : 0;
    return v;
  }

  // One instruction, whose line in the lists and operand are known, and the interrupt that may follow. A skipped one does
  // nothing.
  step(line: Line, value: number): void {
    const codes = line.code.length / 8;
    const { r } = this;
    this.skipped = this.sk === 1 && line.name !== 'SOFTI';
    if (this.skipped) {
      this.sk = 0;
      for (let k = 0; k < codes + line.after; k++) this.next();
      const io = [0x4c, 0x4d].includes(codeOf(line, value)[0]);
      this.clocks += (codes === 2 && !io ? 8 : 4 + 3 * (codes - 1)) + 3 * line.after;
      if (!(line.name === 'MVI' && value === 7) && !(line.name === 'LXI' && value === 3)) this.l0 = 0;
      if (!(line.name === 'MVI' && value === 1)) this.l1 = 0;
      return this.interrupt(this.enabled);
    }
    for (let k = 0; k < codes; k++) this.next();
    const after = upTo(line.after).map(() => this.next());
    this.clocks += line.clocks[this.small];
    const [byte] = after;
    const word = after.length === 2 ? after[0] + 256 * after[1] : 0;
    const working = r[0] * 256 + byte;
    const [l1, l0, wasEnabled] = [this.l1, this.l0, this.enabled];
    const { sk } = this;
    [this.l1, this.l0, this.sk] = [0, 0, 0];
    const { operation } = line;
    if (operation) {
      const n = value;
      switch (line.operand) {
        case 'A,r': r[1] = this.operate(operation, r[1], r[n]); break;
        case 'r,A': this.store(n, this.operate(operation, r[n], r[1])); break;
        case 'rpa': r[1] = this.operate(operation, r[1], this.read(this.indirect(n))); break;
        case 'A,byte': r[1] = this.operate(operation, r[1], byte); break;
        case 'r,byte': this.store(n, this.operate(operation, r[n], byte)); break;
        case 'sr2,byte': { const v = this.operate(operation, this.special(n), byte); if (!KEEPS.has(operation)) this.setSpecial(n, v); break; }
        case 'wa': r[1] = this.operate(operation, r[1], this.read(working)); break;
        default: { const v = this.operate(operation, this.read(working), after[1]); if (!KEEPS.has(operation)) this.write(working, v); }
      }
      return this.interrupt(wasEnabled);
    }
    const n = value;
    const rotate = (at: number, right: boolean, into: number): void => {
      const x = r[at];
      r[at] = right ? (x >> 1) + 128 * into : ((2 * x) & 255) + into;
      this.cy = right ? x & 1 : x >> 7;
    };
    const does: Record<string, () => void> = {
      'MOV r1,A': () => { r[n] = r[1]; }, 'MOV A,r1': () => { r[1] = r[n]; }, 'MOV sr,A': () => this.setSpecial(n, r[1]), 'MOV A,sr1': () => { r[1] = this.special(n); },
      'MOV r,word': () => this.store(n, this.read(word)), 'MOV word,r': () => this.write(word, r[n]),
      'MVI r,byte': () => {
        if (n === 1) { if (!l1) r[1] = byte; this.l1 = 1; } else if (n === 7) { if (!l0) r[7] = byte; this.l0 = 1; } else this.store(n, byte);
      },
      'LXI rp,word': () => { if (n === 3) { if (!l0) this.setPair(3, word); this.l0 = 1; } else this.setPair(n, word); },
      'MVIW wa,byte': () => this.write(working, after[1]), 'MVIX rpa1,byte': () => this.write(this.pair(n), byte),
      'STAW wa': () => this.write(working, r[1]), 'LDAW wa': () => { r[1] = this.read(working); },
      'STAX rpa': () => this.write(this.indirect(n), r[1]), 'LDAX rpa': () => { r[1] = this.read(this.indirect(n)); },
      'EXX -': () => { for (const k of upTo(8, 2)) [r[k], this.others[k]] = [this.others[k], r[k]]; },
      'EX -': () => { for (const k of [0, 1]) [r[k], this.others[k]] = [this.others[k], r[k]]; },
      'BLOCK -': () => {
        this.write(this.pair(2), this.read(this.pair(3)));
        this.setPair(2, this.pair(2) + 1);
        this.setPair(3, this.pair(3) + 1);
        r[3] = (r[3] + 255) & 255;
        if (r[3] !== 255) this.pc = (this.pc + 0xffff) & 0xffff; // once more
      },
      'PUSH rp1': () => { this.push(r[2 * n]); this.push(r[2 * n + 1]); }, 'POP rp1': () => { r[2 * n + 1] = this.pop(); this.store(2 * n, this.pop()); },
      'TABLE -': () => { const a = this.pc + 1 + r[1]; r[3] = this.read(a); r[2] = this.read(a + 1); },
      'INR r2': () => { r[n] = this.count(r[n], 1); }, 'DCR r2': () => { r[n] = this.count(r[n], -1); },
      'INRW wa': () => this.write(working, this.count(this.read(working), 1)), 'DCRW wa': () => this.write(working, this.count(this.read(working), -1)),
      'INX rp': () => this.setPair(n, this.pair(n) + 1), 'DCX rp': () => this.setPair(n, this.pair(n) - 1),
      'STC -': () => { this.cy = 1; }, 'CLC -': () => { this.cy = 0; },
      'RLD -': () => { const m = this.read(this.pair(3)); this.write(this.pair(3), (m % 16) * 16 + (r[1] % 16)); r[1] = (r[1] & 0xf0) + (m >> 4); },
      'RRD -': () => { const m = this.read(this.pair(3)); this.write(this.pair(3), (r[1] % 16) * 16 + (m >> 4)); r[1] = (r[1] & 0xf0) + (m % 16); },
      'RAL -': () => rotate(1, false, this.cy), 'RCL -': () => rotate(3, false, this.cy), 'RAR -': () => rotate(1, true, this.cy), 'RCR -': () => rotate(3, true, this.cy),
      'SHAL -': () => rotate(1, false, 0), 'SHCL -': () => rotate(3, false, 0), 'SHAR -': () => rotate(1, true, 0), 'SHCR -': () => rotate(3, true, 0),
      'JMP word': () => { this.pc = word; }, 'JB -': () => { this.pc = this.pair(1); },
      'JR word': () => { this.pc = (this.pc + (n > 31 ? n - 64 : n)) & 0xffff; }, 'JRE word': () => { this.pc = (this.pc + byte - 256 * n) & 0xffff; },
      'CALL word': () => this.call(() => word), 'CALB -': () => this.call(() => this.pair(1)), 'CALF word': () => this.call(() => 0x800 + 256 * n + byte),
      'CALT word': () => this.call(() => { const low = this.read(128 + 2 * n); return low + 256 * this.read(129 + 2 * n); }),
      'SOFTI -': () => { this.sk = sk; this.push(this.psw); this.sk = 0; this.call(() => 0x60); },
      'RET -': () => { const low = this.pop(); this.pc = low + 256 * this.pop(); }, 'RETS -': () => { const low = this.pop(); this.pc = low + 256 * this.pop(); this.sk = 1; },
      'RETI -': () => {
        const low = this.pop();
        this.pc = low + 256 * this.pop();
        const psw = this.pop();
        [this.z, this.sk, this.hc, this.l1, this.l0, this.cy] = [6, 5, 4, 3, 2, 0].map((b) => (psw >> b) & 1);
      },
      'BIT bit,wa': () => { this.sk = (this.read(working) >> n) & 1; },
      'SKC -': () => { this.sk = this.cy; }, 'SKNC -': () => { this.sk = 1 - this.cy; }, 'SKZ -': () => { this.sk = this.z; }, 'SKNZ -': () => { this.sk = 1 - this.z; },
      'SKIT f': () => { this.sk = this.requests[n]; if (n) this.requests[n] = 0; }, 'SKNIT f': () => { this.sk = 1 - this.requests[n]; if (n) this.requests[n] = 0; },
      'NOP -': () => {}, 'EI -': () => { this.enabled = 1; }, 'DI -': () => { this.enabled = 0; }, 'SIO -': () => {}, 'STM -': () => {},
      'IN byte': () => { this.bus.push(`input ${(r[2] * 256 + byte).toString(16)}`); r[1] = this.memory(r[2] * 256 + byte); },
      'OUT byte': () => { this.bus.push(`output ${(r[2] * 256 + byte).toString(16)} ${r[1].toString(16)}`); },
      'PEX -': () => { this.pe = this.pair(1); this.peMode = 2; }, 'PEN -': () => { this.pe = (this.pair(1) & 0xf000) + (this.pe & 0xfff); this.peMode = 1; }, 'PER -': () => { this.peMode = 0; },
    };
    const pairs: Record<string, number> = { BC: 1, DE: 2, HL: 3, SP: 0 };
    const move = /^([SL])(BC|DE|HL|SP)D$/.exec(line.name);
    if (line.name === 'DAA') {
      // The case has put the sum of two decimal numbers in A, with its carries.
      const low = (r[1] & 15) + (this.hc ? 16 : 0);
      const high = (r[1] >> 4) - (this.hc ? 1 : 0) + (this.cy ? 16 : 0);
      const all = 10 * high + low;
      r[1] = (Math.floor(all / 10) % 10) * 16 + (all % 10);
      this.cy = all > 99 ? 1 : 0;
      this.z = r[1] === 0 ? 1 : 0;
    } else if (move) {
      const p = pairs[move[2]];
      if (move[1] === 'S') { const v = this.pair(p); this.write(word, v & 255); this.write(word + 1, v >> 8); }
      else { const low = this.read(word); this.setPair(p, low + 256 * this.read(word + 1)); }
    } else {
      const act = does[`${line.name} ${line.operand}`];
      if (!act) throw new Error(`${line.name} ${line.operand}`);
      act();
    }
    return this.interrupt(line.name === 'DI' ? 0 : wasEnabled);
  }
  // Between instructions, if they were enabled before the last one, which may have been EI.
  private interrupt(enabled: number): void {
    const order = this.small ? [0, 1, 2] : [0, 1, 2, 3, 4];
    const which = order.find((n) => this.requests[n] && !((this.mk >> n) & 1));
    if (!enabled || which === undefined) return;
    this.enabled = 0;
    if (which) this.requests[which] = 0;
    this.push(this.psw);
    [this.sk, this.l1, this.l0] = [0, 0, 0];
    this.call(() => [4, 8, 16, 32, 64][which]);
    this.clocks += 4 + 9;
  }
}

function sequence(seed: number): (n: number) => number {
  let s = seed >>> 0 || 1;
  return (n) => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s % n; };
}
type Next = (n: number) => number;
const hex = (v: number): string => v.toString(16);

class Runner {
  readonly m: Executor;
  readonly small: 0 | 1;
  bus: string[] = [];
  written = new Map<number, number>();
  private more = 0;
  constructor(m: Executor, small: 0 | 1) { this.m = m; this.small = small; }
  see(name: string): number { return Number(this.m.signal(name)); }
  reg(name: string): number { return Number(this.m.reg(name)); }
  set(name: string, v: number): void { this.m.setReg(name, BigInt(v)); }
  input(name: string, v: number): void { this.m.setInput(name, BigInt(v)); }
  begin(): void {
    const { m } = this;
    m.design.regs.forEach((x, i) => m.setRegValue(i, x.init));
    for (const name of ['reset', 'wait', 'int0', 'int1', 'int2', 'release', 'pb_in', 'pc_in', 'si', 'sck_in', 'din']) this.input(name, 0);
    this.input('clock_enable', 1);
    this.bus = [];
    this.written.clear();
    this.more = 0;
    this.set('left', 3);
  }
  // One clock; gives 1 if it does not repeat an access's last clock.
  clock(at: (a: number) => number, next: Next | null): number {
    const { m } = this;
    m.settle();
    const [rd, wr, io] = [this.see('rd'), this.see('wr'), this.see('io')];
    let waits = 0;
    if ((rd || wr) && this.reg('left') === 0) {
      const a = this.see('addr');
      waits = this.more > 0 ? 1 : 0;
      if (waits) this.more--;
      else {
        this.bus.push(rd ? `${io ? 'input' : 'read'} ${hex(a)}` : `${io ? 'output' : 'write'} ${hex(a)} ${hex(this.see('dout'))}`);
        if (rd) this.input('din', io ? at(a) : this.written.get(a) ?? at(a));
        else if (!io) this.written.set(a, this.see('dout'));
        this.more = next && !next(3) ? next(4) : 0;
      }
    }
    this.input('wait', waits);
    m.settle();
    m.clock();
    m.settle();
    return 1 - waits;
  }
}

function runCase(runner: Runner, line: Line, next: Next): string | null {
  const { m, small } = runner;
  const some = (): number => (next(4) ? next(256) : [0, 1, 127, 128, 255][next(5)]);
  const address = (): number => (next(5) ? next(0x10000) : next(2) ? 0xff80 + next(128) : next(0x1000));
  const salt = next(0x7fffffff);
  const placed = new Map<number, number>();
  const at = (a: number): number => placed.get(a) ?? (Math.imul(a ^ salt, 0x9e3779b1) >>> 13) & 255;
  const pins = { b: some(), c: some(), int0: next(2) };
  const s = new Account(small, at, pins);
  s.r = s.r.map(some);
  s.others = s.others.map(some);
  if (small) s.r[0] = 0xff;
  for (const p of [1, 2, 3]) if (next(2)) { const a = address(); [s.r[2 * p], s.r[2 * p + 1]] = [a >> 8, a & 255]; }
  s.pc = address();
  s.sp = address();
  [s.z, s.sk, s.hc, s.l1, s.l0, s.cy] = [next(2), next(6) ? 0 : 1, next(2), next(2), next(2), next(2)];
  // DAA's half carry and the serial port's first clocks would show in an interrupt.
  s.enabled = next(6) || line.name === 'DAA' || line.name === 'SIO' ? 0 : 1;
  [s.pa, s.pb, s.portC, s.mk, s.mb, s.mc, s.tm, s.serial] = [some(), some(), some(), some(), some(), some(), next(small ? 256 : 4096), some()];
  s.tmm = next(8);
  s.requests = [pins.int0, next(2), next(2), small ? 0 : next(2), next(2)];
  if (line.name === 'DAA') {
    const [p, q, carry] = [next(100), next(100), next(2)];
    const [x, y] = [p, q].map((v) => Math.floor(v / 10) * 16 + (v % 10));
    s.r[1] = (x + y + carry) & 255;
    s.cy = x + y + carry > 255 ? 1 : 0;
    s.hc = (x & 15) + (y & 15) + carry > 15 ? 1 : 0;
    s.sk = 0;
  }

  runner.begin();
  const flags = (): Record<string, number> => ({ z: s.z, sk: s.sk, hc: s.hc, l1: s.l1, l0: s.l0, cy: s.cy });
  const registers = (): Record<string, number> => ({
    pc: s.pc, sp: s.sp, ...flags(), enabled: s.enabled, mk: s.mk, mb: s.mb, mc: s.mc, tm: s.tm, tmm: s.tmm, serial: s.serial,
    ft: s.requests[1], f1: s.requests[2], f2: s.requests[3], fs: s.requests[4],
  });
  for (const [name, v] of Object.entries(registers())) runner.set(name, v);
  runner.set('pa_latch', s.pa);
  runner.set('pb_latch', s.pb);
  runner.set('pc_latch', s.portC);
  runner.set('timed', 0);
  runner.set('was2', 0);
  if (small && s.pc < 0x1000) runner.set('left', 5);
  m.writeMemory(m.memSlot('r'), Uint32Array.from([...s.r, ...s.others]));
  m.writeMemory(m.memSlot('ram'), Uint32Array.from(upTo(128), (k) => at(0xff80 + k)));
  runner.input('pb_in', pins.b);
  runner.input('pc_in', pins.c);
  runner.input('int0', pins.int0);

  const trail: string[] = [];
  const mine = LINES.filter((x) => x.clocks[small]);
  for (let count = 0; count < 2; count++) {
    const now = count === 0 ? line : mine[next(mine.length)];
    if (count === 1 && (now.name === 'DAA' || now.name === 'SIO')) continue;
    const values = valuesOf(now, small);
    const value = values[next(values.length)];
    const bytes = [...codeOf(now, value), ...upTo(now.after).map(some)];
    if (/^(IN|OUT)$/.test(now.name)) bytes[1] = next(0xc0);
    const where = bytes.map((_, k) => (s.pc + k) & 0xffff);
    // Not over what the case has used, nor in the RAM, which the machine holds since the case's beginning.
    if (count === 1 && where.some((a) => s.written.has(a) || placed.has(a) || a >= 0xff80)) break;
    bytes.forEach((v, k) => placed.set(where[k], v));
    if (count === 0) m.writeMemory(m.memSlot('ram'), Uint32Array.from(upTo(128), (k) => at(0xff80 + k)));
    // The stand-by modes have units of their own.
    if (now.operand === 'sr,A' && value === 11 && !s.sk) { if ((s.r[1] & 0x11) !== 0x11) break; }
    trail.push(`${now.name} ${now.operand} (${bytes.map(hex).join(' ')})`);
    s.clocks = 0;
    s.step(now, value);
    for (let k = 0; k < s.clocks;) k += runner.clock(at, next);
    const wrong: string[] = [];
    const compare = (name: string, is: number, should: number): void => { if (is !== should) wrong.push(`${name} is ${hex(is)}, not ${hex(should)}`); };
    for (const [name, v] of Object.entries(registers())) if (!(now.name === 'DAA' && name === 'hc')) compare(name, runner.reg(name), v);
    if (now.name === 'DAA') s.hc = runner.reg('hc');
    if (now.name === 'SIO') { compare('the bits to send', runner.reg('bits'), s.skipped ? 0 : 8); runner.set('bits', 0); }
    compare('opcode', runner.see('opcode'), 1);
    compare('the clocks left', runner.reg('left'), small && s.pc < 0x1000 ? 5 : 3);
    compare('port A', runner.see('pa'), s.pa);
    compare('port B', runner.see('pb'), s.pb);
    if (!small) compare('port C', runner.see('pc_out'), s.portCPins | (s.mc & 16 ? 0 : runner.reg('timer_out') * 16));
    compare('port E', runner.see('port_e'), s.pe);
    compare("port E's mode", runner.see('port_e_mode'), s.peMode);
    const r = new Uint32Array(16);
    m.copyMemory(m.memSlot('r'), r);
    const [va, rest] = [runner.reg('other_va'), runner.reg('other')];
    s.r.forEach((v, k) => {
      const bank = k < 2 ? va : rest;
      if (!(small && k === 0)) compare('VABCDEHL'[k], r[8 * bank + k], v);
      if (!small) compare(`${'VABCDEHL'[k]}'`, r[8 * (1 - bank) + k], s.others[k]);
    });
    const ram = new Uint32Array(128);
    m.copyMemory(m.memSlot('ram'), ram);
    ram.forEach((v, k) => compare(`RAM ${hex(0xff80 + k)}`, v, s.peek(0xff80 + k)));
    if (runner.bus.join(', ') !== s.bus.join(', ')) wrong.push(`the bus: ${runner.bus.join(', ')}; not ${s.bus.join(', ')}`);
    if (wrong.length > 0) return `${trail.join(', ')}: ${wrong.join(', ')}`;
  }
  return null;
}

// What is not an instruction. Each gives what is wrong, or null.
type Other = { id: string; small: (0 | 1)[]; run: (runner: Runner, next: Next) => string | null };
const program = (...bytes: number[]): ((a: number) => number) => (a) => bytes[a - 0x2000] ?? 0;
const expectAll = (pairs: [string, number, number][]): string | null => {
  const wrong = pairs.filter(([, is, should]) => is !== should).map(([name, is, should]) => `${name} is ${is}, not ${should}`);
  return wrong.length ? wrong.join(', ') : null;
};
const OTHERS: Other[] = [
  {
    id: 'the timer', small: [0, 1],
    run(runner, next) {
      const { small } = runner;
      const n = next(20);
      const slow = small && next(2);
      runner.begin();
      runner.set('pc', 0x2000);
      runner.set('timed', 0);
      runner.set('tm', n);
      if (slow) runner.set('tmm', 4);
      const at = program(0x19); // STM, and NOP for ever
      for (let k = 0; k < 4; k++) runner.clock(at, null);
      const period = (n + 1) * (slow ? 128 : 8);
      const found: [string, number, number][] = [['TO after STM', runner.see('to'), small ? 0 : 1]];
      let level = small ? 0 : 1;
      for (let match = 1; match <= 3; match++) {
        let clocks = 0;
        while (!runner.reg('ft') && clocks <= period) { runner.clock(at, null); clocks++; }
        const once = small && n === 0 && match > 1; // the uPD78C06's timer with 0 runs once
        level = small ? (n === 0 ? 1 : 1 - level) : 0;
        found.push([`the clocks to match ${match}`, clocks, once ? period + 1 : period], [`TO after match ${match}`, runner.see('to'), level]);
        runner.set('ft', 0);
      }
      return expectAll(found);
    },
  },
  {
    id: 'the serial port', small: [0, 1],
    run(runner, next) {
      const { small } = runner;
      const [out, input, external] = [next(256), next(256), small && next(2) ? 1 : 0];
      runner.begin();
      runner.set('pc', 0x2000);
      runner.set('serial', out);
      runner.set('external', external);
      runner.input('sck_in', 1);
      const at = program(0x09); // SIO
      for (let k = 0; k < 4; k++) runner.clock(at, null);
      let sent = 0;
      let clocks = 0;
      for (let bit = 7; bit >= 0; bit--) {
        runner.input('si', (input >> bit) & 1);
        for (const level of [0, 1]) {
          runner.input('sck_in', level);
          for (let k = external ? 3 : 1; k > 0; k--) { runner.clock(at, null); clocks++; }
          if (level === 0) sent = 2 * sent + runner.see('so');
        }
        if (bit && runner.reg('fs')) return 'its request comes too early';
      }
      return expectAll([['what it sends', sent, out], ['what it receives', runner.reg('serial'), input], ['its request', runner.reg('fs'), 1], ['the clocks', clocks, external ? 48 : 16]]);
    },
  },
  {
    id: 'the lines of the interrupts', small: [0, 1],
    run(runner, next) {
      const { small } = runner;
      runner.begin();
      runner.set('pc', 0x2000);
      runner.set('timed', 0);
      const rises = next(2);
      runner.set('mk', 0xdf | (rises << 5));
      const at = program();
      const pairs: [string, number, number][] = [];
      let [was1, was2, f1, f2] = [0, 0, 0, 0];
      for (let k = 0; k < 40; k++) {
        const [now1, now2] = [next(2), next(2)];
        runner.input('int1', now1);
        runner.input('int2', now2);
        if (now1 && !was1) f1 = 1;
        if (now2 !== was2 && now2 === rises) f2 = 1;
        [was1, was2] = [now1, now2];
        runner.clock(at, null);
        pairs.push([`INTF1 in clock ${k}`, runner.reg('f1'), f1]);
        if (!small) pairs.push([`INTF2 in clock ${k}`, runner.reg('f2'), f2]);
        if (!next(5)) { f1 = 0; f2 = 0; runner.set('f1', 0); runner.set('f2', 0); }
      }
      return expectAll(pairs);
    },
  },
  {
    id: 'HALT', small: [0, 1],
    run(runner, next) {
      const { small } = runner;
      runner.begin();
      runner.set('pc', 0x2000);
      runner.set('sp', 0x3000);
      runner.set('timed', 0);
      const [masked, enabled] = [next(2), next(2)];
      runner.set('mk', masked ? 0xff : 0xfb);
      runner.set('enabled', enabled);
      const at = small ? program(0x4d, 0xcb) : program(0x01); // MOV SC,A with A = 01; HLT
      const r = new Uint32Array(16);
      r[1] = 1;
      runner.m.writeMemory(runner.m.memSlot('r'), r);
      const length = small ? 10 : 6;
      for (let k = 0; k < length; k++) runner.clock(at, null);
      const after = small ? 0x2002 : 0x2001;
      const found: [string, number, number][] = [['the halt', runner.see('halted'), 1]];
      for (let k = 0; k < 20; k++) runner.clock(at, null);
      found.push(['the halt later', runner.see('halted'), 1], ['the address', runner.reg('pc'), after]);
      runner.input('int1', 1);
      for (let k = 0; k < 2; k++) runner.clock(at, null);
      found.push(['the halt after a request', runner.see('halted'), masked]);
      if (!masked) {
        while (!runner.see('opcode')) runner.clock(at, null);
        found.push(['the address after the halt', runner.reg('pc'), enabled ? 0x10 : after]);
      }
      return expectAll(found);
    },
  },
  {
    id: 'STOP', small: [1],
    run(runner) {
      runner.begin();
      runner.set('pc', 0x2000);
      const r = new Uint32Array(16);
      r[1] = 0x10;
      runner.m.writeMemory(runner.m.memSlot('r'), r);
      const at = program(0x4d, 0xcb); // MOV SC,A
      for (let k = 0; k < 30; k++) runner.clock(at, null);
      const found: [string, number, number][] = [['the stop', runner.see('halted'), 1], ['the timer', runner.reg('counter') + runner.reg('divide'), 0], ['the masks', runner.reg('mk'), 255]];
      runner.input('release', 1);
      runner.clock(at, null);
      found.push(['the address after it', runner.see('addr'), 0], ['the first byte', runner.see('opcode'), 1]);
      return expectAll(found);
    },
  },
  {
    id: 'the reset', small: [0, 1],
    run(runner, next) {
      const { small } = runner;
      runner.begin();
      const names = ['pc', 'enabled', 'ft', 'f1', 'f2', 'fs', 'z', 'sk', 'hc', 'l1', 'l0', 'cy', 'mk', 'mb', 'mc', 'timer_out', 'counter', 'skip'];
      for (const name of names) runner.set(name, next(2));
      runner.input('reset', 1);
      runner.clock(() => 0, null);
      const should: Record<string, number> = { mk: 255, mb: 255, mc: 255, counter: small ? 0 : 0xfff };
      return expectAll([...names.map((name): [string, number, number] => [name, runner.reg(name), should[name] ?? 0]), ['the first byte', runner.see('opcode'), 1]]);
    },
  },
];

export const ucom87DataSheet: Check = {
  id: 'ucom87-data-sheet',
  machine: 'ucom87',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = await Promise.all(UCOM87_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const next = sequence(0x2f6e2b1);
    const items: ItemResult[] = [];
    for (const [small, root, chip] of [[0, 'ucom87', 'uPD7801'], [1, 'upd78c06', 'uPD78C06']] as const) {
      const runner = new Runner(wasm(elaborate(files, root)), small);
      const unit = (id: string, run: () => string | null): void => {
        const failures = Array.from({ length: CASES }, run).filter((x) => x !== null);
        items.push({ id: `${chip}: ${id}`, passed: CASES - failures.length, total: CASES, failures: failures.slice(0, 3) });
      };
      for (const line of LINES) if (line.clocks[small]) unit(line.operand === '-' ? line.name : `${line.name} ${line.operand}`, () => runCase(runner, line, next));
      for (const other of OTHERS) if (other.small.includes(small)) unit(other.id, () => other.run(runner, next));
    }
    return { check: this.id, unit: 'instruction or mechanism', items };
  },
};
