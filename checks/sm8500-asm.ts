// An assembler for Sharp's SM85CPU (machines/sm8521), in the notation of MAME's comments in sm85ops.h. A program is lines of
//   name:  an address of this name, which an instruction may follow
//   MOV r1,#5 / ADD 0x80,r3 / MOV r2,(RR8)+ / MOV -(r3),r1 / MOV r0,@0xE000(RR8) / MOVW RR8,#address / INC r1 / CALL address
//   BR Z,address / JMP NC,address / DBNZ r2,address / BBS 0x34,#7,address / BSET r1,#3 / HALT
//   ORG x / DEFB x, ... / DEFW x, ... / DEFS n   (bytes, words with the high byte first, n zeros)
//   ; a comment
// A register is r0 to r15, or RR0 to RR14 for two, or its address, 0 to 0xFF; "#" is a number, "( )" the address that a
// register has, "@" an address in memory. A value is a sum or difference of numbers (decimal or 0x) and names.

const ONE = ['CLR', 'NEG', 'COM', 'RR', 'RL', 'RRC', 'RLC', 'SRL', 'INC', 'DEC', 'SRA', 'SLL', 'DA', 'SWAP', 'PUSH', 'POP'];
const ONE_WORD: Record<string, number> = { INCW: 0x18, DECW: 0x19, PUSHW: 0x1e, POPW: 0x1f };
const TWO = ['CMP', 'ADD', 'SUB', 'ADC', 'SBC', 'AND', 'OR', 'XOR', 'MOV'];
const PLAIN: Record<string, number> = { HALT: 0xf1, RET: 0xf8, IRET: 0xf9, CLRC: 0xfa, COMC: 0xfb, SETC: 0xfc, EI: 0xfd, DI: 0xfe, NOP: 0xff };
const CONDITIONS = ['F', 'LT', 'LE', 'ULE', 'OV', 'MI', 'Z', 'C', 'T', 'GE', 'GT', 'UGT', 'NOV', 'PL', 'NZ', 'NC'];
const BITS: Record<string, number> = { BBC: 0x80, BBS: 0x88, BCLR: 0xa0, BSET: 0xa8 };

export function assembleSm8500(source: string, size: number, origin: number): { memory: Uint8Array; names: Map<string, number> } {
  const memory = new Uint8Array(size);
  const names = new Map<string, number>();
  for (const pass of [1, 2]) {
    let at = origin;
    source.split('\n').forEach((whole, number) => {
      const fail = (why: string): never => { throw new Error(`line ${number + 1}: ${why}: ${whole.trim()}`); };
      let line = whole.replace(/;.*/, '').trim();
      const label = /^(\w+):\s*/.exec(line);
      if (label) {
        if (pass === 1 && names.has(label[1])) fail('this name is taken');
        names.set(label[1], at);
        line = line.slice(label[0].length);
      }
      if (line === '') return;
      const put = (...all: number[]): void => all.forEach((v) => {
        if (at - origin >= size) fail('no room');
        memory[at++ - origin] = v & 255;
      });
      const word = (v: number): void => put(v >> 8, v);
      const value = (text: string): number => (text.match(/[+-]?[^+-]+/g) ?? fail('no value')).reduce((sum, term) => {
        const name = term.replace(/^[+-]/, '').trim();
        const v = /^\d/.test(name) ? Number(name) : names.get(name) ?? (pass === 1 ? 0 : fail(`no ${name}`));
        if (Number.isNaN(v)) fail(`no number ${name}`);
        return term[0] === '-' ? sum - v : sum + v;
      }, 0);
      const within = (v: number, low: number, high: number): number => (pass === 1 || (v >= low && v <= high) ? v : fail(`${v} is not from ${low} to ${high}`));
      const register = (text: string): number => within(value(text.replace(/^(r|RR)(?=\d)/, '')), 0, 255);
      const low = (text: string): number => (/^r[0-7]$/.test(text) ? Number(text[1]) : fail('only r0 to r7'));
      const pair = (n: number): number => (n % 2 === 0 && n < 16 ? ((n & 6) | (n >> 3)) : fail('no such pair'));
      const near = (text: string): void => put(within(value(text) - at - 1, -128, 127));
      const [, operation, rest] = /^(\S+)\s*(.*)$/.exec(line)!;
      const given = rest === '' ? [] : rest.split(',').map((x) => x.trim());
      const count = (n: number): void => { if (given.length !== n) fail(`${n} operands`); };

      // The byte after the opcode for an address in a register or in memory, `with` the other operand, and what follows it.
      const pointed = (text: string, byte: number, wide: number, other: number): void => {
        const m = /^(-?)\((r|RR)(\d+)\)(\+?)$/.exec(text);
        if (m) {
          const way = m[1] ? 3 : m[4] ? 1 : 0;
          const n = m[2] === 'r' ? within(Number(m[3]), 0, 7) : pair(Number(m[3]));
          put(m[2] === 'r' ? byte : wide, (way << 6) | (other << 3) | n);
          return;
        }
        const [, address, , by] = /^@([^(]+)(\(RR(\d+)\))?$/.exec(text) ?? fail('no such operand');
        const n = by === undefined ? 0 : pair(Number(by));
        if (by !== undefined && n === 0) fail('RR0 cannot be added');
        put(wide, 0x80 | (other << 3) | n);
        word(value(address));
      };
      const isPointer = (text: string): boolean => /[(@]/.test(text);

      if (operation === 'ORG') { at = value(rest); return; }
      if (operation === 'DEFB') { given.forEach((x) => put(within(value(x), -128, 255))); return; }
      if (operation === 'DEFW') { given.forEach((x) => word(value(x))); return; }
      if (operation === 'DEFS') { at += value(rest); return; }
      const [one, two, words] = [ONE.indexOf(operation), TWO.indexOf(operation), TWO.indexOf(operation.replace(/W$/, ''))];
      if (operation in PLAIN) {
        count(0);
        put(PLAIN[operation]);
      } else if (one >= 0 || operation in ONE_WORD) {
        count(1);
        put(one >= 0 ? one : ONE_WORD[operation], register(given[0]));
      } else if (operation in BITS) {
        const bit = within(value(given[1].replace('#', '')), 0, 7);
        put(BITS[operation] | bit, register(given[0]));
        count(BITS[operation] < 0xa0 ? 3 : 2);
        if (given.length === 3) near(given[2]);
      } else if (operation === 'DBNZ') {
        count(2);
        put(0x70 | low(given[0]));
        near(given[1]);
      } else if (operation === 'CALL') {
        count(1);
        put(0x49);
        word(value(given[0]));
      } else if (operation === 'BR' || operation === 'JMP') {
        const condition = given.length === 1 ? 8 : CONDITIONS.indexOf(given[0]);
        if (condition < 0) fail('no such condition');
        put((operation === 'BR' ? 0xd0 : 0x90) | condition);
        if (operation === 'BR') near(given.at(-1)!); else word(value(given.at(-1)!));
      } else if (two >= 0) {
        count(2);
        if (given[1][0] === '#') put(0x50 | two, within(value(given[1].slice(1)), -128, 255), register(given[0]));
        else if (isPointer(given[1])) pointed(given[1], 0x20 | two, 0x30 | two, low(given[0]));
        else if (isPointer(given[0]) && operation === 'MOV') pointed(given[0], 0x29, 0x39, low(given[1]));
        else put(0x40 | two, register(given[1]), register(given[0]));
      } else if (words >= 0) {
        count(2);
        const moves = operation === 'MOVW';
        if (given[1][0] === '#') {
          put(moves ? 0x4b : 0x68 | words, register(given[0]));
          word(value(given[1].slice(1)));
        } else if (moves && isPointer(given[1])) {
          pointed(given[1], 0, 0x3a, pair(register(given[0])));
        } else if (moves && isPointer(given[0])) {
          pointed(given[0], 0, 0x3b, pair(register(given[1])));
        } else {
          put(moves ? 0x4a : 0x60 | words, register(given[1]), register(given[0]));
        }
      } else {
        fail('no such instruction');
      }
    });
  }
  return { memory, names };
}
