// A small assembler of Konami's 052001 (machines/k052001), with the syntax of checks/asm6809.ts and the names of MAME's konami.lst. An operand is #e, <e (its lower half, and DP), e (its address), or indexed: e,R  ,R  A,R  B,R
// D,R  ,R+  ,R++  ,-R  ,--R, each but #e also in brackets. DECBJNZ and DECXJNZ count down and branch while there is something left, BMOVE copies U bytes from Y on to X on, BSET writes A from X on U times.

import { assemble, word, type Statement } from './asm6809.ts';

const ALONE: Record<string, number> = { RTS: 0x8f, RTI: 0x9f, NOP: 0xae, ABX: 0xb0, DAA: 0xb1, SEX: 0xb2, MUL: 0xb3, LMUL: 0xb4, DIVX: 0xb5, BMOVE: 0xb6, MOVE: 0xb7, CLRD: 0xc2, NEGD: 0xc4, INCD: 0xc6, DECD: 0xc8, TSTD: 0xca, BSET: 0xcf, BSET2: 0xd0 };
// The immediate form's opcode, and the indexed one is 1 more; for A and B (B's is 1 more) 2 more.
const WIDE: Record<string, number> = { LDD: 0x40, LDX: 0x42, LDY: 0x44, LDU: 0x46, LDS: 0x48, CMPD: 0x4a, CMPX: 0x4c, CMPY: 0x4e, CMPU: 0x50, CMPS: 0x52, ADDD: 0x54, SUBD: 0x56 };
const NARROW: Record<string, number> = {};
['LD', 'ADD', 'ADC', 'SUB', 'SBC', 'AND', 'BIT', 'EOR', 'OR', 'CMP'].forEach((n, k) => { NARROW[`${n}A`] = 0x10 + 4 * k; NARROW[`${n}B`] = 0x11 + 4 * k; });
const INDEXED: Record<string, number> = { LEAX: 8, LEAY: 9, LEAU: 10, LEAS: 11, STA: 0x3a, STB: 0x3b, STD: 0x58, STX: 0x59, STY: 0x5a, STU: 0x5b, STS: 0x5c, JMP: 0xa8, JSR: 0xa9 };
['CLR', 'COM', 'NEG', 'INC', 'DEC'].forEach((n, k) => { INDEXED[n] = 0x82 + 3 * k; ALONE[`${n}A`] = 0x80 + 3 * k; ALONE[`${n}B`] = 0x81 + 3 * k; });
['TST', 'LSR', 'ROR', 'ASR', 'ASL'].forEach((n, k) => { INDEXED[n] = 0x92 + 3 * k; ALONE[`${n}A`] = 0x90 + 3 * k; ALONE[`${n}B`] = 0x91 + 3 * k; });
const BRANCHES = ['BRA', 'BHI', 'BCC', 'BNE', 'BVC', 'BPL', 'BGE', 'BGT', '', '', '', '', '', '', '', '', 'BRN', 'BLS', 'BCS', 'BEQ', 'BVS', 'BMI', 'BLT', 'BLE'];
const NEAR: Record<string, number> = { BSR: 0xaa, DECBJNZ: 0xac, DECXJNZ: 0xad };
const STACKS: Record<string, number> = { PSHS: 0x0c, PSHU: 0x0d, PULS: 0x0e, PULU: 0x0f };
const STACKED: Record<string, number> = { CC: 1, A: 2, B: 4, D: 6, DP: 8, X: 0x10, Y: 0x20, U: 0x40, S: 0x40, PC: 0x80 };
const INDEX: Record<string, number> = { X: 0x20, Y: 0x30, U: 0x50, S: 0x60, PC: 0x70 };

function encode({ name, rest, list, at, put, value, fits, fail }: Statement): void {
  // The postbyte of an address, and what follows it.
  const address = (text: string): number[] => {
    const inner = /^\[(.*)\]$/.exec(text);
    const [offset, reg] = (inner ? inner[1] : text).split(',').map((x) => x.trim());
    const by = inner ? 8 : 0;
    if (reg === undefined) return offset[0] === '<' ? [0xc4 | by, value(offset.slice(1))] : [0x07 | by, ...word(value(offset))];
    const step = /^(-{0,2})([XYUS])(\+{0,2})$/i.exec(reg);
    if (!step) throw fail('no such index');
    const r = INDEX[step[2].toUpperCase()] | by;
    if (step[1] || step[3]) return [r | (step[3] ? step[3].length - 1 : step[1].length + 1)];
    const register = { A: 0, B: 1, D: 7 }[offset.toUpperCase()];
    if (register !== undefined) return [r | 0x80 | register];
    const v = value(offset || '0');
    return v === 0 ? [r | 6] : v >= -128 && v <= 127 ? [r | 4, v] : [r | 5, ...word(v)];
  };
  const immediate = rest[0] === '#';
  if (ALONE[name] !== undefined && rest === '') return put(ALONE[name]);
  if (BRANCHES.indexOf(name) >= 0 || NEAR[name] !== undefined) return put(NEAR[name] ?? 0x60 + BRANCHES.indexOf(name), fits(value(rest) - (at + 2), -128, 127));
  if (STACKS[name] !== undefined) return put(STACKS[name], list.reduce((m, r) => m | STACKED[r.toUpperCase()], 0));
  if (name === 'ANDCC' || name === 'ORCC') return put(name === 'ANDCC' ? 0x3c : 0x3d, value(rest.slice(1)));
  if (name === 'SETLINE') return immediate ? put(0x38, value(rest.slice(1))) : put(0x39, ...address(rest));
  if (WIDE[name] !== undefined) return immediate ? put(WIDE[name], ...word(value(rest.slice(1)))) : put(WIDE[name] + 1, ...address(rest));
  if (NARROW[name] !== undefined) return immediate ? put(NARROW[name], fits(value(rest.slice(1)), -128, 255)) : put(NARROW[name] + 2, ...address(rest));
  if (INDEXED[name] !== undefined && rest !== '') return put(INDEXED[name], ...address(rest));
  throw fail('no such instruction');
}

export const assemble052001 = (source: string): Map<number, number> => assemble(source, encode);
