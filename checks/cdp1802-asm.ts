// An assembler for the CDP1802 (machines/cdp1802), in the data sheet's notation; the codes are those of the names in
// cdp1802-manual.ts. A program is lines of
//   name:  an address of this name, which an instruction may follow
//   LDN 3 / OUT 2 / LDI value / BNZ address / LBR address / IRX
//   ORG x / DEFB x, ...
//   ; a comment
// A value is a sum or difference of numbers (decimal or 0x) and names, or low(value) or high(value), its lower or higher
// byte.

import { NAMES } from './cdp1802-manual.ts';

const WITH_REGISTER = new Set(['LDN', 'INC', 'DEC', 'LDA', 'STR', 'GLO', 'GHI', 'PLO', 'PHI', 'SEP', 'SEX', 'OUT', 'INP']);
const WITH_BYTE = new Set(['LDI', 'ORI', 'ANI', 'XRI', 'ADI', 'SDI', 'SMI', 'ADCI', 'SDBI', 'SMBI']);

export function assembleCDP1802(source: string, size: number): { memory: Uint8Array; names: Map<string, number> } {
  const memory = new Uint8Array(size);
  const names = new Map<string, number>();
  for (const pass of [1, 2]) {
    let at = 0;
    source.split('\n').forEach((whole, number) => {
      const fail = (why: string): never => { throw new Error(`line ${number + 1}: ${why}: ${whole.trim()}`); };
      const put = (v: number): void => { if (at >= size) fail('no room'); memory[at++] = v & 255; };
      const value = (text: string): number => {
        const half = /^(low|high)\((.*)\)$/.exec(text);
        if (half) return half[1] === 'low' ? value(half[2]) & 255 : value(half[2]) >> 8;
        return (text.match(/[+-]?[^+-]+/g) ?? fail('no value')).reduce((sum, term) => {
          const word = term.replace(/^[+-]/, '').trim();
          const v = /^\d/.test(word) ? Number(word) : names.get(word) ?? (pass === 1 ? 0 : fail(`no ${word}`));
          if (Number.isNaN(v)) fail(`no number ${word}`);
          return term[0] === '-' ? sum - v : sum + v;
        }, 0);
      };
      const byte = (v: number): void => { if (v < -128 || v > 255) fail(`${v} is no byte`); put(v); };
      let line = whole.replace(/;.*/, '').trim();
      const label = /^(\w+):\s*/.exec(line);
      if (label) {
        if (pass === 1 && names.has(label[1])) fail('this name is taken');
        names.set(label[1], at);
        line = line.slice(label[0].length);
      }
      if (line === '') return;
      const [, name, rest] = /^(\S+)\s*(.*)$/.exec(line)!;
      if (name === 'ORG') { at = value(rest); return; }
      if (name === 'DEFB') { rest.split(',').forEach((x) => byte(value(x.trim()))); return; }
      const code = NAMES.indexOf(name);
      if (code < 0) fail('no such instruction');
      if (WITH_REGISTER.has(name)) {
        const k = value(rest);
        const whole = name === 'OUT' ? 0x60 + k : name === 'INP' ? 0x68 + k : (code & 0xf0) + k;
        if (k < 0 || k > 15 || NAMES[whole] !== name) fail(`${name} has no ${k}`);
        put(whole);
      } else if (WITH_BYTE.has(name)) {
        put(code);
        byte(value(rest));
      } else if (/^LB/.test(name)) {
        const a = value(rest);
        put(code);
        put(a >> 8);
        put(a);
      } else if (name[0] === 'B') {
        const a = value(rest);
        put(code);
        if (pass === 2 && a >> 8 !== at >> 8) fail('another page');
        put(a);
      } else {
        if (rest !== '') fail('no operand belongs here');
        put(code);
      }
    });
  }
  return { memory, names };
}
