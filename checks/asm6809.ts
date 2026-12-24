// A small two-pass 6809 assembler for the programs that this project writes, whose parts serve checks/asm6800.ts too.
//
// Syntax, one statement per line, ";" starts a comment:
//   label:                      defines label as the current address (may precede a statement on the same line)
//   NAME = expr                 defines a constant
//   .org expr                   continues at an address
//   .byte expr, ...   .word expr, ...   .fill count, expr
//   mnemonic [operand]          operand: #e, <e (direct), e (extended), [e], or indexed: e,R  ,R  A,R  B,R  D,R  ,R+
//                               ,R++  ,-R  ,--R  e,PC (e is the address), each but ,R+ and ,-R also in brackets; for
//                               PSHS, PULS, PSHU and PULU registers, and for TFR and EXG two of them
// Expressions: numbers ($hex, %binary, decimal), names, and + - * & | << >> between terms, from left to right. An
// index's offset that names a label is 16 bits wide, any other as short as it can be.

const IMPLIED: Record<string, number> = {
  NOP: 0x12, SYNC: 0x13, DAA: 0x19, SEX: 0x1d, RTS: 0x39, ABX: 0x3a, RTI: 0x3b, MUL: 0x3d, SWI: 0x3f, SWI2: 0x103f, SWI3: 0x113f,
};
// Opcodes of the direct mode (indexed is 10h more on page 0 and 20h less elsewhere, below), which A, B and the inherent forms share.
const UNARY: Record<string, number> = { NEG: 0, COM: 3, LSR: 4, ROR: 6, ASR: 7, ASL: 8, LSL: 8, ROL: 9, DEC: 0xa, INC: 0xc, TST: 0xd, JMP: 0xe, CLR: 0xf };
const BRANCHES = ['BRA', 'BRN', 'BHI', 'BLS', 'BCC', 'BCS', 'BNE', 'BEQ', 'BVC', 'BVS', 'BPL', 'BMI', 'BGE', 'BLT', 'BGT', 'BLE'];
// Opcodes of the immediate mode; direct, indexed and extended are 10h, 20h and 30h more.
const BINARY: Record<string, number> = { CMPX: 0x8c, LDX: 0x8e, LDU: 0xce, LDD: 0xcc, SUBD: 0x83, ADDD: 0xc3, CMPD: 0x1083, CMPY: 0x108c, LDY: 0x108e, LDS: 0x10ce, CMPU: 0x1183, CMPS: 0x118c,
  STX: 0x8f, STU: 0xcf, STD: 0xcd, STY: 0x108f, STS: 0x10cf, JSR: 0x8d };
['SUB', 'CMP', 'SBC', '', 'AND', 'BIT', 'LD', 'ST', 'EOR', 'ADC', 'OR', 'ADD'].forEach((n, k) => { if (n) { BINARY[`${n}A`] = 0x80 + k; BINARY[`${n}B`] = 0xc0 + k; } });
const LEA: Record<string, number> = { LEAX: 0x30, LEAY: 0x31, LEAS: 0x32, LEAU: 0x33 };
const STACKS: Record<string, number> = { PSHS: 0x34, PULS: 0x35, PSHU: 0x36, PULU: 0x37 };
const STACKED: Record<string, number> = { CC: 1, A: 2, B: 4, D: 6, DP: 8, X: 0x10, Y: 0x20, U: 0x40, S: 0x40, PC: 0x80 };
const REGISTERS: Record<string, number> = { D: 0, X: 1, Y: 2, U: 3, S: 4, PC: 5, A: 8, B: 9, CC: 10, DP: 11 };
const INDEX: Record<string, number> = { X: 0, Y: 0x20, U: 0x40, S: 0x60 };

// A statement that is an instruction, for the encoder of a processor: `at` is its address.
export type Statement = {
  name: string; rest: string; list: string[]; at: number; // the mnemonic in capitals, the operand, and its parts between commas
  put: (...bytes: number[]) => void; value: (e: string) => number; fits: (v: number, low: number, high: number) => number; fail: (why: string) => Error;
};
export const word = (v: number): number[] => [(v >> 8) & 0xff, v & 0xff];

// The bytes that `source` puts at each address, with the instructions that `encode` knows.
export function assemble(source: string, encode: (s: Statement) => void): Map<number, number> {
  const names = new Map<string, number>();
  let out = new Map<number, number>();
  for (const pass of [1, 2]) {
    out = new Map();
    let at = 0;
    const put = (...bytes: number[]): void => { for (const b of bytes) out.set(at++, b & 0xff); };
    source.split('\n').forEach((raw, n) => {
      const fail = (why: string): Error => new Error(`line ${n + 1}: ${why}: ${raw.trim()}`);
      const term = (t: string): number => {
        if (/^\$[0-9a-f]+$/i.test(t)) return parseInt(t.slice(1), 16);
        if (/^%[01]+$/.test(t)) return parseInt(t.slice(1), 2);
        if (/^\d+$/.test(t)) return Number(t);
        const v = names.get(t);
        if (v === undefined && pass === 2) throw fail(`no ${t}`);
        return v ?? 0;
      };
      const value = (e: string): number => {
        const parts = e.trim().match(/<<|>>|[-+*&|]|[$%]?\w+/g) ?? [];
        let v = parts[0] === '-' ? 0 : term(parts.shift() ?? '');
        for (let k = 0; k < parts.length; k += 2) {
          const r = term(parts[k + 1] ?? '');
          v = parts[k] === '+' ? v + r : parts[k] === '-' ? v - r : parts[k] === '*' ? v * r : parts[k] === '&' ? v & r : parts[k] === '|' ? v | r : parts[k] === '<<' ? v << r : v >> r;
        }
        return v;
      };
      const fits = (v: number, low: number, high: number): number => {
        if (pass === 2 && (v < low || v > high)) throw fail(`${v} does not fit`);
        return v;
      };
      let line = raw.replace(/;.*/, '').trim();
      const label = /^(\w+):\s*/.exec(line);
      if (label) { names.set(label[1], at); line = line.slice(label[0].length); }
      const constant = /^(\w+)\s*=\s*(.*)$/.exec(line);
      if (constant) { names.set(constant[1], value(constant[2])); return; }
      if (line === '') return;
      const [, word1, rest] = /^(\S+)\s*(.*)$/.exec(line)!;
      const name = word1.toUpperCase();
      const list = rest.split(',').map((x) => x.trim());
      if (name === '.ORG') { at = value(rest); return; }
      if (name === '.BYTE') { put(...list.map((e) => fits(value(e), -128, 255))); return; }
      if (name === '.WORD') { put(...list.flatMap((e) => word(value(e)))); return; }
      if (name === '.FILL') { put(...Array.from({ length: value(list[0]) }, () => value(list[1]))); return; }
      encode({ name, rest, list, at, put, value, fits, fail });
    });
  }
  return out;
}

function encode6809({ name, rest, list, at, put, value, fits, fail }: Statement): void {
  const opcode = (v: number): number[] => (v > 0xff ? word(v) : [v]);
  // The postbyte and offset of an indexed operand.
  const indexed = (text: string): number[] => {
    const inner = /^\[(.*)\]$/.exec(text);
    const [offset, reg] = (inner ? inner[1] : text).split(',').map((x) => x.trim());
    const ind = inner ? 0x10 : 0;
    if (reg === undefined) return [0x9f, ...word(value(offset))];
    if (/^PC$/i.test(reg)) return [0x8d | ind, ...word(value(offset) - (at + size + 3))];
    const step = /^(-{0,2})([XYUS])(\+{0,2})$/i.exec(reg);
    if (!step) throw fail('no such index');
    const r = INDEX[step[2].toUpperCase()] | 0x80 | ind;
    if (step[1] || step[3]) return [r | (step[3] ? step[3].length - 1 : step[1].length + 1)];
    const by = ['B', 'A'].indexOf(offset.toUpperCase());
    if (by >= 0) return [r | 5 + by];
    if (offset.toUpperCase() === 'D') return [r | 0x0b];
    const v = value(offset || '0');
    if (/[a-z_]/i.test(offset.replace(/\$[0-9a-f]+/gi, ''))) return [r | 9, ...word(v)];
    if (v === 0) return [r | 4];
    if (v >= -16 && v <= 15 && !ind) return [(r & 0x60) | (v & 0x1f)];
    return v >= -128 && v <= 127 ? [r | 8, v] : [r | 9, ...word(v)];
  };
  let size = 1;
  const isIndexed = /,|^\[/.test(rest);
  if (IMPLIED[name] !== undefined) return put(...opcode(IMPLIED[name]));
  const branch = BRANCHES.indexOf({ BSR: 'BSR', BLO: 'BCS', BHS: 'BCC' }[name] ?? name);
  if (branch >= 0 || name === 'BSR') {
    return put(branch >= 0 ? 0x20 + branch : 0x8d, fits(value(rest) - (at + 2), -128, 127));
  }
  const long = BRANCHES.indexOf({ LBLO: 'BCS', LBHS: 'BCC' }[name] ?? name.slice(1));
  if (name[0] === 'L' && long >= 0 || name === 'LBSR') {
    const code = name === 'LBSR' ? 0x17 : long === 0 ? 0x16 : 0x1020 + long;
    return put(...opcode(code), ...word(value(rest) - (at + (code > 0xff ? 4 : 3))));
  }
  if (name === 'ANDCC' || name === 'ORCC' || name === 'CWAI') return put({ ANDCC: 0x1c, ORCC: 0x1a, CWAI: 0x3c }[name], value(rest.slice(1)));
  if (name === 'TFR' || name === 'EXG') return put(name === 'TFR' ? 0x1f : 0x1e, (REGISTERS[list[0].toUpperCase()] << 4) | REGISTERS[list[1].toUpperCase()]);
  if (STACKS[name] !== undefined) return put(STACKS[name], list.reduce((m, r) => m | STACKED[r.toUpperCase()], 0));
  if (LEA[name] !== undefined) { size = 1; return put(LEA[name], ...indexed(rest)); }
  const alone = /^(\w+)([AB])$/.exec(name);
  if (alone && UNARY[alone[1]] !== undefined && rest === '') return put((alone[2] === 'A' ? 0x40 : 0x50) + UNARY[alone[1]]);
  if (UNARY[name] !== undefined) {
    if (isIndexed) return put(0x60 + UNARY[name], ...indexed(rest));
    return rest[0] === '<' ? put(UNARY[name], value(rest.slice(1))) : put(0x70 + UNARY[name], ...word(value(rest)));
  }
  const code = BINARY[name];
  if (code === undefined) throw fail('no such instruction');
  size = code > 0xff ? 2 : 1;
  if (rest[0] === '#') {
    const wide = /[DXYUS]$/.test(name) && /^(LD|CMP|SUBD|ADDD)/.test(name);
    return put(...opcode(code), ...(wide ? word(value(rest.slice(1))) : [fits(value(rest.slice(1)), -128, 255)]));
  }
  if (isIndexed) return put(...opcode(code + 0x20), ...indexed(rest));
  return rest[0] === '<' ? put(...opcode(code + 0x10), value(rest.slice(1))) : put(...opcode(code + 0x30), ...word(value(rest)));
}

export const assemble6809 = (source: string): Map<number, number> => assemble(source, encode6809);

// The bytes from `from` on, `length` of them, 0 where the source puts none.
export function image6809(source: string, from: number, length: number): Uint8Array {
  const out = new Uint8Array(length);
  for (const [a, b] of assemble6809(source)) if (a >= from && a < from + length) out[a - from] = b;
  return out;
}
