// A small two-pass V810 assembler for the programs that this project writes.
//
// Syntax, one statement per line, ";" starts a comment:
//   label:                      defines label as the current address (may precede a statement on the same line)
//   NAME = expr                 defines a constant
//   .org expr                   continues at an address
//   .byte expr, ...  .half expr, ...  .word expr, ...
//   mnemonic operands           as NEC writes them, the destination last: `ADD -1, r6`, `MOVEA expr, r1, r2`,
//                               `LD.W expr[r1], r2`, `ST.B r2, expr[r1]`, `JMP [r31]`, `BNE label`
//   LI expr, reg                the 32 bits of expr into reg, by MOVHI and MOVEA
// Expressions: numbers ($hex, decimal), names, and + - * & | << >> between terms, from left to right, in 32 bits.

const REGISTERS = 'MOV ADD SUB CMP SHL SHR JMP SAR MUL DIV MULU DIVU OR AND XOR NOT'.split(' ');              // opcodes 0 to 15
const SHORT = new Map([['MOV', 16], ['ADD', 17], ['SETF', 18], ['CMP', 19], ['SHL', 20], ['SHR', 21], ['SAR', 23], ['TRAP', 24], ['LDSR', 28], ['STSR', 29]]);
const ALONE = new Map([['CLI', 22], ['RETI', 25], ['HALT', 26], ['SEI', 30]]);
const LONG = new Map([['MOVEA', 40], ['ADDI', 41], ['ORI', 44], ['ANDI', 45], ['XORI', 46], ['MOVHI', 47]]);
const LOADS = new Map([['LD.B', 48], ['LD.H', 49], ['LD.W', 51], ['IN.B', 56], ['IN.H', 57], ['IN.W', 59]]);
const STORES = new Map([['ST.B', 52], ['ST.H', 53], ['ST.W', 55], ['OUT.B', 60], ['OUT.H', 61], ['OUT.W', 63]]);
const BRANCHES = new Map([
  ['BV', 0], ['BC', 1], ['BL', 1], ['BE', 2], ['BZ', 2], ['BNH', 3], ['BN', 4], ['BR', 5], ['BLT', 6], ['BLE', 7],
  ['BNV', 8], ['BNC', 9], ['BNL', 9], ['BNE', 10], ['BNZ', 10], ['BH', 11], ['BP', 12], ['NOP', 13], ['BGE', 14], ['BGT', 15],
]);

// The bytes of `source` from the address `origin` on, `length` of them, 0 where it puts none.
export function assembleV810(source: string, origin: number, length: number): Uint8Array {
  const names = new Map<string, number>();
  let out = new Uint8Array(length);
  for (const pass of [1, 2]) {
    out = new Uint8Array(length);
    let at = origin;
    source.split('\n').forEach((raw, n) => {
      const fail = (why: string): Error => new Error(`line ${n + 1}: ${why}: ${raw.trim()}`);
      const put = (value: number, bytes: number): void => {
        for (let k = 0; k < bytes; k++) {
          const place = at - origin;
          if (place < 0 || place >= length) throw fail(`no room at ${at.toString(16)}`);
          out[place] = value >>> (8 * k);
          at++;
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
        const terms = e.trim().match(/<<|>>|[-+*&|]|\$?\w+/g) ?? [];
        let v = terms[0] === '-' ? 0 : term(terms.shift() ?? '');
        for (let k = 0; k < terms.length; k += 2) {
          const r = term(terms[k + 1] ?? '');
          v = terms[k] === '+' ? v + r : terms[k] === '-' ? v - r : terms[k] === '*' ? v * r : terms[k] === '&' ? v & r : terms[k] === '|' ? v | r : terms[k] === '<<' ? v << r : v >>> r;
        }
        return v;
      };
      const within = (v: number, low: number, high: number): number => {
        if (pass === 2 && (v < low || v > high)) throw fail(`${v} is not from ${low} to ${high}`);
        return v;
      };
      const half = (e: string): number => within(value(e), -0x8000, 0xffff);
      let line = raw.replace(/;.*/, '').trim();
      const label = /^(\w+):\s*/.exec(line);
      if (label) { names.set(label[1], at); line = line.slice(label[0].length); }
      const constant = /^(\w+)\s*=\s*(.*)$/.exec(line);
      if (constant) { names.set(constant[1], value(constant[2])); return; }
      if (line === '') return;
      const [, word, rest] = /^(\S+)\s*(.*)$/.exec(line)!;
      const name = word.toUpperCase();
      const operands = rest === '' ? [] : rest.split(',').map((x) => x.trim());
      const isRegister = (t: string | undefined): boolean => /^r([12]?\d|3[01])$/.test(t ?? '');
      const reg = (t: string | undefined): number => { if (!isRegister(t)) throw fail('a register is needed'); return Number(t!.slice(1)); };
      const first = (op: number, reg2: number, reg1: number): void => put((op << 10) | (reg2 << 5) | (reg1 & 31), 2);
      const memory = (op: number, r: string, place: string): void => {
        const [, offset, base] = /^(.*)\[(\w+)\]$/.exec(place) ?? [];
        if (base === undefined) throw fail('an address is written as offset[register]');
        first(op, reg(r), reg(base));
        put(half(offset === '' ? '0' : offset), 2);
      };
      const [a, b, c] = operands;
      if (name === '.ORG') at = value(rest);
      else if (name === '.BYTE' || name === '.HALF' || name === '.WORD') for (const o of operands) put(value(o), { '.BYTE': 1, '.HALF': 2, '.WORD': 4 }[name]);
      else if (name === 'LI') {
        const v = value(a);
        first(47, reg(b), 0);
        put((v + 0x8000) >>> 16, 2);
        first(40, reg(b), reg(b));
        put(v, 2);
      } else if (name === 'JMP') first(6, 0, reg(/^\[(\w+)\]$/.exec(a)?.[1]));
      else if (BRANCHES.has(name)) {
        const far = name === 'NOP' ? 0 : within((value(a) - at) | 0, -256, 254);
        put(0x8000 | (BRANCHES.get(name)! << 9) | (far & 0x1fe), 2);
      } else if (name === 'JR' || name === 'JAL') {
        const far = (value(a) - at) | 0;
        put(((name === 'JR' ? 42 : 43) << 10) | ((far >> 16) & 0x3ff), 2);
        put(far, 2);
      } else if (ALONE.has(name)) first(ALONE.get(name)!, 0, 0);
      else if (REGISTERS.includes(name) && isRegister(a)) first(REGISTERS.indexOf(name), reg(b), reg(a));
      else if (SHORT.has(name)) first(SHORT.get(name)!, name === 'TRAP' ? 0 : reg(name === 'LDSR' ? a : b), within(value(name === 'LDSR' ? b : a), -16, 31));
      else if (LONG.has(name)) { first(LONG.get(name)!, reg(c), reg(b)); put(half(a), 2); }
      else if (LOADS.has(name)) memory(LOADS.get(name)!, b, a);
      else if (STORES.has(name)) memory(STORES.get(name)!, a, b);
      else throw fail(`no ${name}`);
    });
  }
  return out;
}
