// A small two-pass 6800 assembler for the programs that this project writes.
//
// Syntax, one statement per line, ";" starts a comment:
//   label:                      defines label as the current address (may precede a statement on the same line)
//   NAME = expr                 defines a constant
//   .org expr                   continues at an address
//   .byte expr, ...   .word expr, ...
//   mnemonic [operand]          operand: #e, <e (direct), e (extended), or e,X
// Expressions: numbers ($hex, decimal), names, and + and - between terms, from left to right.

const ALONE: Record<string, number> = {
  NOP: 0x01, TAP: 0x06, TPA: 0x07, INX: 0x08, DEX: 0x09, CLV: 0x0a, SEV: 0x0b, CLC: 0x0c, SEC: 0x0d, CLI: 0x0e, SEI: 0x0f, SBA: 0x10, CBA: 0x11, TAB: 0x16, TBA: 0x17, DAA: 0x19, ABA: 0x1b,
  TSX: 0x30, INS: 0x31, PULA: 0x32, PULB: 0x33, DES: 0x34, TXS: 0x35, PSHA: 0x36, PSHB: 0x37, RTS: 0x39, RTI: 0x3b, WAI: 0x3e, SWI: 0x3f,
};
const BRANCHES: Record<string, number> = { BSR: 0x8d };
['BRA', '', 'BHI', 'BLS', 'BCC', 'BCS', 'BNE', 'BEQ', 'BVC', 'BVS', 'BPL', 'BMI', 'BGE', 'BLT', 'BGT', 'BLE'].forEach((n, k) => { if (n) BRANCHES[n] = 0x20 + k; });
// Opcodes of the immediate mode; direct, indexed and extended are 10h, 20h and 30h more. The unary ones have only the last two.
const BINARY: Record<string, number> = { CPX: 0x8c, LDS: 0x8e, LDX: 0xce, STS: 0x8f, STX: 0xcf, JSR: 0x8d, JMP: 0x4e };
['SUB', 'CMP', 'SBC', '', 'AND', 'BIT', 'LDA', 'STA', 'EOR', 'ADC', 'ORA', 'ADD'].forEach((n, k) => { if (n) { BINARY[`${n}A`] = 0x80 + k; BINARY[`${n}B`] = 0xc0 + k; } });
['NEG', '', '', 'COM', 'LSR', '', 'ROR', 'ASR', 'ASL', 'ROL', 'DEC', '', 'INC', 'TST', '', 'CLR'].forEach((n, k) => { if (n) { ALONE[`${n}A`] = 0x40 + k; ALONE[`${n}B`] = 0x50 + k; BINARY[n] = 0x40 + k; } });
const WIDE = ['CPX', 'LDS', 'LDX'];

// The bytes that `source` puts at each address.
export function assemble6800(source: string): Map<number, number> {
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
        if (/^\d+$/.test(t)) return Number(t);
        const v = names.get(t);
        if (v === undefined && pass === 2) throw fail(`no ${t}`);
        return v ?? 0;
      };
      const value = (e: string): number => (e.match(/[-+]?\s*[$\w]+/g) ?? []).reduce((v, t) => v + (t[0] === '-' ? -1 : 1) * term(t.replace(/^[-+]?\s*/, '')), 0);
      const word = (e: string): number[] => { const v = value(e); return [v >> 8, v]; };
      let line = raw.replace(/;.*/, '').trim();
      const label = /^(\w+):\s*/.exec(line);
      if (label) {
        names.set(label[1], at);
        line = line.slice(label[0].length);
      }
      if (!line) return;
      const constant = /^(\w+)\s*=\s*(.+)$/.exec(line);
      if (constant) { names.set(constant[1], value(constant[2])); return; }
      const [, name, operand] = /^(\S+)\s*(.*)$/.exec(line)!;
      if (name === '.org') at = value(operand);
      else if (name === '.byte') put(...operand.split(',').map(value));
      else if (name === '.word') put(...operand.split(',').flatMap(word));
      else if (ALONE[name] !== undefined && !operand) put(ALONE[name]);
      else if (BRANCHES[name] !== undefined) {
        const by = value(operand) - at - 2;
        if (pass === 2 && (by < -128 || by > 127)) throw fail('too far');
        put(BRANCHES[name], by);
      } else if (BINARY[name] !== undefined) {
        const indexed = /^(.*),\s*X$/.exec(operand);
        if (operand[0] === '#') put(BINARY[name], ...(WIDE.includes(name) ? word(operand.slice(1)) : [value(operand.slice(1))]));
        else if (operand[0] === '<') put(BINARY[name] + 0x10, value(operand.slice(1)));
        else if (indexed) put(BINARY[name] + 0x20, value(indexed[1]));
        else put(BINARY[name] + 0x30, ...word(operand));
      } else throw fail('no such instruction');
    });
  }
  return out;
}
