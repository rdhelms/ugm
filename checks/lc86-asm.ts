// A small two-pass assembler of Sanyo's LC86 processors for the programs that this project writes.
//
// Syntax, one statement per line, ";" starts a comment:
//   label:                      defines label as the current address (may precede a statement on the same line)
//   NAME = expr                 defines a constant
//   .org expr                   continues at an address
//   .byte expr, ...             bytes; "text" stands for its characters
//   .word expr, ...             words, the lower byte first
//   mnemonic operands           as Sanyo writes them: `mov #expr, d9`, `ld @r0`, `bp P3, 6, label`, `call label`
// Expressions: numbers ($hex, decimal), names, < and > in front for the lower and the upper byte, and + - * & | between
// terms, from left to right. The special function registers have their names; a byte of the RAM is a number below $100.

const REGISTERS: Record<string, number> = {
  ACC: 0x100, PSW: 0x101, B: 0x102, C: 0x103, TRL: 0x104, TRH: 0x105, SP: 0x106, PCON: 0x107, IE: 0x108, IP: 0x109, EXT: 0x10d, OCR: 0x10e,
  T0CNT: 0x110, T0PRR: 0x111, T0L: 0x112, T0LR: 0x113, T0H: 0x114, T0HR: 0x115, T1CNT: 0x118, T1LC: 0x11a, T1L: 0x11b, T1LR: 0x11b, T1HC: 0x11c, T1H: 0x11d, T1HR: 0x11d,
  MCR: 0x120, STAD: 0x122, CNR: 0x123, TDR: 0x124, XBNK: 0x125, VCCR: 0x127, SCON0: 0x130, SCON1: 0x134, P1: 0x144, P1DDR: 0x145, P1FCR: 0x146, P3: 0x14c, P3DDR: 0x14d, P3INT: 0x14e,
  FPR: 0x154, P7: 0x15c, I01CR: 0x15d, I23CR: 0x15e, ISL: 0x15f, VSEL: 0x163, VRMAD1: 0x164, VRMAD2: 0x165, VTRBF: 0x166, BTCR: 0x17f,
};
const ALONE: Record<string, number> = { nop: 0x00, mul: 0x30, div: 0x40, ldf: 0x50, stf: 0x51, ret: 0xa0, reti: 0xb0, ror: 0xc0, ldc: 0xc1, rorc: 0xd0, rol: 0xe0, rolc: 0xf0 };
const WITH_OPERAND: Record<string, number> = { ld: 0x00, st: 0x10, inc: 0x60, dec: 0x70, add: 0x80, addc: 0x90, sub: 0xa0, subc: 0xb0, xch: 0xc0, or: 0xd0, and: 0xe0, xor: 0xf0 };
const NEAR: Record<string, number> = { br: 0x01, bz: 0x80, bnz: 0x90 };
const BITS: Record<string, number> = { bpc: 0x48, bp: 0x68, bn: 0x88, not1: 0xa8, clr1: 0xc8, set1: 0xe8 };

export type Assembled = { bytes: Uint8Array; names: Map<string, number> };

// The bytes of `source` from address 0 on, `length` of them, 0 where it puts none.
export function assembleLC86(source: string, length: number, known: Record<string, number> = {}): Assembled {
  const names = new Map<string, number>([...Object.entries(REGISTERS), ...Object.entries(known)]);
  let out = new Uint8Array(length);
  for (const pass of [1, 2]) {
    out = new Uint8Array(length);
    let at = 0;
    source.split('\n').forEach((raw, n) => {
      const fail = (why: string): Error => new Error(`line ${n + 1}: ${why}: ${raw.trim()}`);
      const put = (...bytes: number[]): void => {
        for (const b of bytes) {
          if (at >= length) throw fail(`no room at ${at}`);
          out[at++] = b;
        }
      };
      const term = (t: string): number => {
        if (/^\$[0-9a-f]+$/i.test(t)) return parseInt(t.slice(1), 16);
        if (/^\d+$/.test(t)) return Number(t);
        const v = names.get(t);
        if (v === undefined && pass === 2) throw fail(`no ${t}`);
        return v ?? 0;
      };
      const value = (e: string): number => {
        const text = e.trim();
        if (text[0] === '<' || text[0] === '>') return text[0] === '<' ? value(text.slice(1)) & 255 : (value(text.slice(1)) >> 8) & 255;
        const parts = text.match(/[-+*&|]|\$?\w+/g) ?? [];
        let v = parts[0] === '-' ? 0 : term(parts.shift() ?? '');
        for (let k = 0; k < parts.length; k += 2) {
          const r = term(parts[k + 1] ?? '');
          v = parts[k] === '+' ? v + r : parts[k] === '-' ? v - r : parts[k] === '*' ? v * r : parts[k] === '&' ? v & r : v | r;
        }
        return v;
      };
      const near = (e: string, end: number): number => {
        const by = value(e) - end;
        if (pass === 2 && (by < -128 || by > 127)) throw fail(`too far, ${by}`);
        return by & 255;
      };
      let line = raw.replace(/;.*/, '').trim();
      const label = /^(\w+):\s*/.exec(line);
      if (label) { names.set(label[1], at); line = line.slice(label[0].length); }
      const constant = /^(\w+)\s*=\s*(.*)$/.exec(line);
      if (constant) { names.set(constant[1], value(constant[2])); return; }
      if (line === '') return;
      const [, word, rest] = /^(\S+)\s*(.*)$/.exec(line)!;
      const name = word.toLowerCase();
      if (name === '.org') { at = value(rest); return; }
      const operands = (rest.match(/"[^"]*"|[^,]+/g) ?? []).map((x) => x.trim());
      if (name === '.byte') { for (const x of operands) put(...(x[0] === '"' ? [...x.slice(1, -1)].map((c) => c.charCodeAt(0)) : [value(x) & 255])); return; }
      if (name === '.word') { for (const x of operands) put(value(x) & 255, (value(x) >> 8) & 255); return; }
      // The code of an operand in the opcode's lower three bits, and the byte after the opcode if it has one.
      const operand = (x: string, immediate = true): [code: number, bytes: number[]] => {
        const pointer = /^@r([0-3])$/i.exec(x);
        if (pointer) return [4 + Number(pointer[1]), []];
        if (x[0] === '#' && immediate) return [1, [value(x.slice(1)) & 255]];
        const v = value(x);
        if (x[0] === '#' || v < 0 || v > 0x1ff) throw fail(`${x} is no operand here`);
        return [2 + (v >> 8), [v & 255]];
      };
      const count = (n: number): void => { if (operands.length !== n) throw fail(`${name} takes ${n} operands`); };
      if (name in ALONE) { count(0); put(ALONE[name]); }
      else if (name in WITH_OPERAND) {
        count(1);
        const [code, bytes] = operand(operands[0], WITH_OPERAND[name] >= 0x80 && name !== 'xch');
        put(WITH_OPERAND[name] + code, ...bytes);
      } else if (name === 'mov') {
        count(2);
        const [code, bytes] = operand(operands[1], false);
        if (operands[0][0] !== '#') throw fail('mov takes a number');
        put(0x20 + code, ...bytes, value(operands[0].slice(1)) & 255);
      } else if (name === 'push' || name === 'pop') {
        count(1);
        const v = value(operands[0]);
        put((name === 'push' ? 0x60 : 0x70) + (v >> 8), v & 255);
      } else if (name in NEAR) { count(1); put(NEAR[name], near(operands[0], at + 2)); }
      else if (name === 'be' || name === 'bne') {
        const [code, bytes] = operand(operands[0]);
        count(code >= 4 ? 3 : 2);
        put((name === 'be' ? 0x30 : 0x40) + code, ...bytes, ...(code >= 4 ? [value(operands[1].slice(1)) & 255] : []), near(operands[operands.length - 1], at + 3));
      } else if (name === 'dbnz') {
        count(2);
        const [code, bytes] = operand(operands[0], false);
        put(0x50 + code, ...bytes, near(operands[1], at + 2 + bytes.length));
      } else if (name in BITS) {
        const branches = BITS[name] < 0xa0;
        count(branches ? 3 : 2);
        const v = value(operands[0]);
        const bit = value(operands[1]);
        if (bit > 7) throw fail('no such bit');
        put(BITS[name] + ((v >> 8) << 4) + bit, v & 255, ...(branches ? [near(operands[2], at + 3)] : []));
      } else if (name === 'jmp' || name === 'call') {
        count(1);
        const to = value(operands[0]);
        if (pass === 2 && (to ^ (at + 2)) & 0xf000) throw fail('in other 4 KiB');
        put((name === 'jmp' ? 0x28 : 0x08) | ((to >> 11) & 1) << 4 | ((to >> 8) & 7), to & 255);
      } else if (name === 'jmpf' || name === 'callf') {
        count(1);
        const to = value(operands[0]);
        put(name === 'jmpf' ? 0x21 : 0x20, (to >> 8) & 255, to & 255);
      } else if (name === 'brf' || name === 'callr') {
        count(1);
        const by = value(operands[0]) - (at + 2);
        put(name === 'brf' ? 0x11 : 0x10, by & 255, (by >> 8) & 255);
      } else throw fail('no such instruction');
    });
  }
  return { bytes: out, names };
}
