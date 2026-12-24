// A small two-pass CP1610 assembler for the programs that this project writes.
//
// Syntax, one statement per line, ";" starts a comment:
//   label:                      defines label as the current address (may precede a statement on the same line)
//   NAME = expr                 defines a constant
//   .org expr                   continues at an address
//   .word expr, ...
//   mnemonic operands           registers are R0 to R7. ADD, SUB, CMP, AND, XOR and MVI take `address, Rd`, with an @
//                               `@Rs, Rd` and with an I `#value, Rd`, as in ADDI #1, R0; MVO is `Rs, address`,
//                               `Rs, @Rd` and `Rs, #value`; with an R, and for MOVR, `Rs, Rd`. The shifts are by 1,
//                               or by the number after the register; J, JE and JD are followed by an address, and
//                               JSR, JSRE and JSRD by R4, R5 or R6 and an address. PSHR, PULR, JR and CLRR stand
//                               for the instructions that do these.
// Expressions: numbers ($hex, decimal), names, and + - * & | << >> between terms, from left to right.

const ALONE: Record<string, number> = { HLT: 0, SDBD: 1, EIS: 2, DIS: 3, TCI: 5, CLRC: 6, SETC: 7, NOP: 0x34, SIN: 0x36 };
const ONE: Record<string, number> = { INCR: 0x08, DECR: 0x10, COMR: 0x18, NEGR: 0x20, ADCR: 0x28, GSWD: 0x30, RSWD: 0x38 };
const SHIFTS = ['SWAP', 'SLL', 'RLC', 'SLLC', 'SLR', 'SAR', 'RRC', 'SARC'];
const BRANCHES: Record<string, number> = { B: 0, BC: 1, BOV: 2, BPL: 3, BEQ: 4, BLT: 5, BLE: 6, BUSC: 7, NOPP: 8, BNC: 9, BNOV: 10, BMI: 11, BNEQ: 12, BGE: 13, BGT: 14, BESC: 15 };
const MEMORY: Record<string, number> = { MVO: 1, MVI: 2, ADD: 3, SUB: 4, CMP: 5, AND: 6, XOR: 7 };
const JUMPS: Record<string, [link: boolean, enable: number]> = { J: [false, 0], JE: [false, 1], JD: [false, 2], JSR: [true, 0], JSRE: [true, 1], JSRD: [true, 2] };

// The words that `source` puts at each address.
export function assemble1610(source: string): Map<number, number> {
  const names = new Map<string, number>();
  let out = new Map<number, number>();
  for (const pass of [1, 2]) {
    out = new Map();
    let at = 0;
    const put = (...words: number[]): void => { for (const w of words) out.set(at++, w & 0xffff); };
    source.split('\n').forEach((raw, n) => {
      const fail = (why: string): Error => new Error(`line ${n + 1}: ${why}: ${raw.trim()}`);
      const term = (t: string): number => {
        if (/^\$[0-9a-f]+$/i.test(t)) return parseInt(t.slice(1), 16);
        if (/^\d+$/.test(t)) return Number(t);
        const v = names.get(t);
        if (v === undefined && pass === 2) throw fail(`no ${t}`);
        return v ?? 0;
      };
      const value = (e: string): number => {
        const parts = e.trim().match(/<<|>>|[-+*&|]|\$?\w+/g) ?? [];
        let v = parts[0] === '-' ? 0 : term(parts.shift() ?? '');
        for (let k = 0; k < parts.length; k += 2) {
          const r = term(parts[k + 1] ?? '');
          v = parts[k] === '+' ? v + r : parts[k] === '-' ? v - r : parts[k] === '*' ? v * r : parts[k] === '&' ? v & r : parts[k] === '|' ? v | r : parts[k] === '<<' ? v << r : v >> r;
        }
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
      const list = rest === '' ? [] : rest.split(',').map((x) => x.trim());
      if (name === '.ORG') { at = value(rest); return; }
      if (name === '.WORD') { put(...list.map(value)); return; }
      const register = (text: string | undefined): number => {
        const r = /^R([0-7])$/i.exec(text ?? '');
        if (!r) throw fail('a register is expected');
        return Number(r[1]);
      };
      if (name in ALONE) return put(ALONE[name]);
      if (name in ONE) return put(ONE[name] | register(list[0]));
      if (SHIFTS.includes(name)) return put(0x40 | (SHIFTS.indexOf(name) << 3) | (list[1] === '2' ? 4 : 0) | register(list[0]));
      if (name === 'PSHR') return put(0x270 | register(list[0]));
      if (name === 'PULR') return put(0x2b0 | register(list[0]));
      if (name === 'JR') return put(0x87 | (register(list[0]) << 3));
      if (name === 'CLRR') return put(0x1c0 | (register(list[0]) * 9));
      if (name in BRANCHES) {
        const away = value(rest) - (at + 2);
        return put(0x200 | (away < 0 ? 0x20 : 0) | BRANCHES[name], away < 0 ? ~away : away);
      }
      if (name in JUMPS) {
        const [link, enable] = JUMPS[name];
        const to = value(list.at(-1) ?? '');
        const back = link ? register(list[0]) - 4 : 3;
        if (back < 0 || back > 3 || (link && back === 3)) throw fail('the return address goes to R4, R5 or R6');
        return put(4, (back << 8) | ((to >> 10) << 2) | enable, to & 0x3ff);
      }
      if (name === 'MOVR') return put(0x80 | (register(list[0]) << 3) | register(list[1]));
      const stem = MEMORY[name.slice(0, 3)];
      const mode = name.slice(3);
      if (stem === undefined || !['', '@', 'I', 'R'].includes(mode) || list.length !== 2) throw fail('no such instruction');
      if (mode === 'R') {
        if (stem < 3) throw fail('no such instruction');
        return put((stem << 6) | (register(list[0]) << 3) | register(list[1]));
      }
      const [place, own] = stem === 1 ? [list[1], list[0]] : list;
      const code = 0x200 | (stem << 6) | register(own);
      if (mode === '@') return put(code | (register(place.replace(/^@/, '')) << 3));
      put(code | (mode === 'I' ? 0x38 : 0), value(place.replace(/^#/, '')));
    });
  }
  return out;
}

// The words from `from` on, `length` of them, upper byte first, 0 where the source puts none.
export function image1610(source: string, from: number, length: number): Uint8Array {
  const out = new Uint8Array(2 * length);
  for (const [a, w] of assemble1610(source)) {
    if (a >= from && a < from + length) { out[2 * (a - from)] = w >> 8; out[2 * (a - from) + 1] = w & 0xff; }
  }
  return out;
}
