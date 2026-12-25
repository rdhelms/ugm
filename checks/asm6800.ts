// A small assembler of the 6800 and the MC6801, with the syntax of checks/asm6809.ts. An operand is #e, <e (direct), e (extended) or
// e,X (indexed, 0 to 255); a register that an instruction works on is part of its name (LDAA, PSHB, CLRA).

import { assemble, word, type Statement } from './asm6809.ts';

const IMPLIED: Record<string, number> = {
  NOP: 1, LSRD: 4, ASLD: 5, TAP: 6, TPA: 7, INX: 8, DEX: 9, CLV: 0xa, SEV: 0xb, CLC: 0xc, SEC: 0xd, CLI: 0xe, SEI: 0xf, SBA: 0x10, CBA: 0x11, TAB: 0x16, TBA: 0x17, DAA: 0x19, ABA: 0x1b,
  TSX: 0x30, INS: 0x31, PULA: 0x32, PULB: 0x33, DES: 0x34, TXS: 0x35, PSHA: 0x36, PSHB: 0x37, PULX: 0x38, RTS: 0x39, ABX: 0x3a, RTI: 0x3b, PSHX: 0x3c, MUL: 0x3d, WAI: 0x3e, SWI: 0x3f,
};
const BRANCHES = ['BRA', 'BRN', 'BHI', 'BLS', 'BCC', 'BCS', 'BNE', 'BEQ', 'BVC', 'BVS', 'BPL', 'BMI', 'BGE', 'BLT', 'BGT', 'BLE'];
const UNARY: Record<string, number> = { NEG: 0, COM: 3, LSR: 4, ROR: 6, ASR: 7, ASL: 8, ROL: 9, DEC: 0xa, INC: 0xc, TST: 0xd, CLR: 0xf };
// Opcodes of the immediate mode; direct, indexed and extended are 10h, 20h and 30h more.
const BINARY: Record<string, number> = { SUBD: 0x83, CPX: 0x8c, LDS: 0x8e, STS: 0x8f, ADDD: 0xc3, LDD: 0xcc, STD: 0xcd, LDX: 0xce, STX: 0xcf, JSR: 0x8d };
['SUB', 'CMP', 'SBC', '', 'AND', 'BIT', 'LDA', 'STA', 'EOR', 'ADC', 'ORA', 'ADD'].forEach((n, k) => { if (n) { BINARY[`${n}A`] = 0x80 + k; BINARY[`${n}B`] = 0xc0 + k; } });
const WIDE = ['SUBD', 'ADDD', 'CPX', 'LDS', 'LDD', 'LDX'];

function encode({ name, rest, at, put, value, fits, fail }: Statement): void {
  if (IMPLIED[name] !== undefined) return put(IMPLIED[name]);
  const branch = BRANCHES.indexOf(name);
  if (branch >= 0 || name === 'BSR') return put(branch >= 0 ? 0x20 + branch : 0x8d, fits(value(rest) - (at + 2), -128, 127));
  const indexed = /^(.*),\s*X$/i.exec(rest);
  const offset = (): number => fits(value(indexed![1] || '0'), 0, 255);
  const alone = /^(\w+)([AB])$/.exec(name);
  if (alone && UNARY[alone[1]] !== undefined && rest === '') return put((alone[2] === 'A' ? 0x40 : 0x50) + UNARY[alone[1]]);
  const unary = name === 'JMP' ? 0xe : UNARY[name];
  if (unary !== undefined) return indexed ? put(0x60 + unary, offset()) : put(0x70 + unary, ...word(value(rest)));
  const code = BINARY[name];
  if (code === undefined) throw fail('no such instruction');
  if (rest[0] === '#') return put(code, ...(WIDE.includes(name) ? word(value(rest.slice(1))) : [fits(value(rest.slice(1)), -128, 255)]));
  if (indexed) return put(code + 0x20, offset());
  return rest[0] === '<' ? put(code + 0x10, value(rest.slice(1))) : put(code + 0x30, ...word(value(rest)));
}

export const assemble6800 = (source: string): Map<number, number> => assemble(source, encode);
