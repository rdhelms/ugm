// An assembler for Signetics' 2650 (machines/s2650), in Signetics' notation; the codes are those of the names in
// s2650-manual.ts. A program is lines of
//   name:  an address of this name, which an instruction may follow
//   LODZ R1 / LODI,R0 value / BCTR,EQ address / STRA,R0 *address / LODA,R1 address,R2,+ / SPSU
//   ORG x / DEFB x, ... / DEFS n   (bytes, n zeros)
//   ; a comment
// A value is a sum or difference of numbers (decimal or 0x), names, and "$", the address of the line. The register after
// an address is its index; "+" or "-" after that counts it up or down first. "*" is an indirect address.

import { NAMES } from './s2650-manual.ts';

const REGISTERS: Record<string, number> = { R0: 0, R1: 1, R2: 2, R3: 3, EQ: 0, GT: 1, LT: 2, UN: 3 };

export function assembleS2650(source: string, size: number): { memory: Uint8Array; names: Map<string, number> } {
  const memory = new Uint8Array(size);
  const names = new Map<string, number>();
  for (const pass of [1, 2]) {
    let at = 0;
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
      const put = (v: number): void => { if (at >= size) fail('no room'); memory[at++] = v & 255; };
      const value = (text: string): number => (text.match(/[+-]?[^+-]+/g) ?? fail('no value')).reduce((sum, term) => {
        const word = term.replace(/^[+-]/, '').trim();
        const v = word === '$' ? begin : /^\d/.test(word) ? Number(word) : names.get(word) ?? (pass === 1 ? 0 : fail(`no ${word}`));
        if (Number.isNaN(v)) fail(`no number ${word}`);
        return term[0] === '-' ? sum - v : sum + v;
      }, 0);
      const byte = (v: number): void => { if (v < -128 || v > 255) fail(`${v} is no byte`); put(v); };
      const [, operation, rest] = /^(\S+)\s*(.*)$/.exec(line)!;
      const given = rest === '' ? [] : rest.split(',').map((x) => x.trim());
      if (operation === 'ORG') { at = value(rest); return; }
      if (operation === 'DEFB') { given.forEach((x) => byte(value(x))); return; }
      if (operation === 'DEFS') { at += value(rest); return; }

      const [name, which] = operation.split(',');
      const codes = NAMES.flatMap((x, code) => (x === name ? [code] : []));
      if (codes.length === 0) fail('no such instruction');
      const chosen = which ?? (codes.length > 1 ? given.shift() : undefined);
      const register = chosen === undefined ? 0 : REGISTERS[chosen] ?? fail(`no register ${chosen}`);
      const code = codes.length > 1 ? codes.find((x) => (x & 3) === register) ?? fail('not with this register') : codes[0];
      const indirect = given[0]?.startsWith('*') ? 0x80 : 0;
      const operand = (): number => value(given.length === 0 ? fail('no operand') : given[0].replace('*', ''));
      const isBranch = /^(B|ZB)/.test(name);
      if (name === 'BXA' || name === 'BSXA' || (isBranch && name.endsWith('A'))) {
        const a = operand();
        put(code);
        put(indirect | (a >> 8));
        put(a);
      } else if (isBranch || /^(LOD|EOR|AND|IOR|ADD|SUB|COM|STR)R$/.test(name)) {
        const distance = operand() - (name.startsWith('ZB') ? 0 : begin + 2);
        if (pass === 2 && (distance < -64 || distance > 63)) fail(`${distance} is too far`);
        put(code);
        put(indirect | (distance & 0x7f));
      } else if (/^(LOD|EOR|AND|IOR|ADD|SUB|COM|STR)A$/.test(name)) {
        const a = operand();
        if (pass === 2 && a >> 13 !== begin >> 13) fail('another page');
        const control = given[1] === undefined ? 0 : given[2] === '+' ? 1 : given[2] === '-' ? 2 : 3;
        if (control !== 0 && register !== 0) fail('only R0 with an index');
        put(control === 0 ? code : (code & 0xfc) | (REGISTERS[given[1]] ?? fail(`no register ${given[1]}`)));
        put(indirect | (control << 5) | ((a >> 8) & 0x1f));
        put(a);
      } else {
        put(code);
        if (/I$|^(CPS|PPS|TPS)|^(REDE|WRTE)$/.test(name)) byte(operand());
      }
    });
  }
  return { memory, names };
}
