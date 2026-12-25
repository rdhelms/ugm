// An assembler for Fairchild's F8 (machines/f8), in Fairchild's notation; the codes are those of the list in
// f8-guide.ts. A program is lines of
//   name:  an address of this name, which an instruction may follow
//   LR A,KU / LR 5,A / DS I / LI value / PI address / BNZ address / BF 4,address / OUTS 5 / COM
//   ORG x / DEFB x, ... / DEFS n   (bytes, n zeros)
//   ; a comment
// A value is a sum or difference of numbers (decimal or 0x), names, and "$", the address of the line.

import { LIST } from './f8-guide.ts';

const REGISTERS: Record<string, number> = { J: 9, HU: 10, HL: 11, S: 12, I: 13, D: 14 };
// The branches that have names of their own: BT or BF, and its conditions.
const BRANCHES: Record<string, [string, number]> = {
  BP: ['BT', 1], BC: ['BT', 2], BZ: ['BT', 4], BR: ['BF', 0], BM: ['BF', 1], BNC: ['BF', 2], BNZ: ['BF', 4], BNO: ['BF', 8],
};

export function assembleF8(source: string, size: number, origin = 0): { memory: Uint8Array; names: Map<string, number> } {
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
      const begin = at;
      const put = (v: number): void => { if (at - origin >= size) fail('no room'); memory[at++ - origin] = v & 255; };
      const value = (text: string): number => (text.match(/[+-]?[^+-]+/g) ?? fail('no value')).reduce((sum, term) => {
        const word = term.replace(/^[+-]/, '').trim();
        const v = word === '$' ? begin : /^\d/.test(word) ? Number(word) : names.get(word) ?? (pass === 1 ? 0 : fail(`no ${word}`));
        if (Number.isNaN(v)) fail(`no number ${word}`);
        return term[0] === '-' ? sum - v : sum + v;
      }, 0);
      const within = (v: number, low: number, high: number): number => (pass === 1 || (v >= low && v <= high) ? v : fail(`${v} is not from ${low} to ${high}`));
      const [, operation, rest] = /^(\S+)\s*(.*)$/.exec(line)!;
      const given = rest === '' ? [] : rest.split(',').map((x) => x.trim());
      if (operation === 'ORG') { at = value(rest); return; }
      if (operation === 'DEFB') { given.forEach((x) => put(within(value(x), -128, 255))); return; }
      if (operation === 'DEFS') { at += value(rest); return; }

      const [name, condition] = BRANCHES[operation] ?? [operation === 'CLR' ? 'LIS' : operation, null];
      if (operation === 'CLR') given.push('0');
      if (condition !== null) given.unshift(String(condition));
      const found = LIST.filter((i) => i.name === name);
      if (found.length === 0) fail('no such instruction');
      const register = (text: string): number => REGISTERS[text] ?? (/^\d+$/.test(text) ? within(Number(text), 0, 11) : -1);
      const chosen = found.find((i) => /^[A-Z\d-]/.test(i.operand) && i.operand === (given.join(',') || '-'));
      if (chosen) { put(chosen.code); return; }
      const i = found.find(({ operand }) => (operand === 'A,r' ? given[0] === 'A' && register(given[1]) >= 0 : operand === 'r,A' ? given[1] === 'A' && register(given[0]) >= 0
        : operand === 'p' ? value(given[0]) < 2 : !/^[A-Z\d-]/.test(operand) && operand.split(',').length === given.length)) ?? fail('no such operand');
      const last = given[given.length - 1];
      if (i.operand.includes('r')) {
        put(i.code | register(given.find((x) => register(x) >= 0) ?? fail('no such register')));
      } else if (i.operand === 'a') {
        put(i.code);
        put(value(last) >> 8);
        put(value(last));
      } else if (i.operand.endsWith('d')) {
        put(given.length === 2 ? i.code | within(value(given[0]), 0, (1 << i.wide) - 1) : i.code);
        put(within(value(last) - begin - 1, -128, 127));
      } else if (i.bytes === 1) {
        put(i.code);
        put(within(value(last), -128, 255));
      } else {
        put(i.code | within(value(last), 0, i.operand === 'p' ? 1 : (1 << i.wide) - 1));
      }
    });
  }
  return { memory, names };
}
