// An assembler for NEC's uCOM-87 processors (machines/ucom87), in NEC's notation; the codes are the lines of
// ucom87-data-sheet.ts. A line is `name:`, an address of this name, which an instruction may follow on the same line; an
// instruction with its operands; `.org address`; `.byte value,…`; and after `;` a comment. A value is a sum of numbers
// (decimal, or hexadecimal after `$`) and names, or `<` or `>` before one for its low or high byte. JR, JRE and CALF take
// the address to go to, CALT the number of its place in the table.

import { codeOf, LINES, valuesOf } from './ucom87-data-sheet.ts';

const PAIRS = ['SP', 'B', 'D', 'H'];
const NAMES: Record<string, string[]> = {
  r: [...'VABCDEHL'], r1: [...'VABCDEHL'], r2: [...'VABC'], rp: PAIRS, rp1: ['V', 'B', 'D', 'H'], rpa: ['-', 'B', 'D', 'H', 'D+', 'H+', 'D-', 'H-'], rpa1: PAIRS,
  sr: ['PA', 'PB', 'PC', 'MK', 'MB', 'MC', 'TM0', 'TM1', 'S', 'TMM', 'SM', 'SC'], f: ['F0', 'FT', 'F1', 'F2', 'FS'],
};
NAMES.sr1 = NAMES.sr;
NAMES.sr2 = NAMES.sr;
const REGISTERS = new Set(['A', ...Object.values(NAMES).flat()]);

// `small` is 1 for the uPD78C06, 0 for the uPD7801.
export function assembleUCOM87(source: string, size: number, small: 0 | 1, origin = 0): Uint8Array {
  const memory = new Uint8Array(size);
  const names = new Map<string, number>();
  for (const pass of [1, 2]) {
    let at = origin;
    source.split('\n').forEach((whole, number) => {
      const fail = (why: string): never => { throw new Error(`line ${number + 1}: ${why}: ${whole.trim()}`); };
      const value = (text: string): number => {
        const part = /^[<>]/.exec(text)?.[0];
        const all = text.slice(part ? 1 : 0).split(/(?=[+-])/).reduce((sum, term) => {
          const [, sign, body] = /^([+-]?)\s*(.*)$/.exec(term)!;
          const v = body[0] === '$' ? parseInt(body.slice(1), 16) : /^\d+$/.test(body) ? Number(body) : names.get(body) ?? (pass === 1 ? at : NaN);
          return sum + (sign === '-' ? -v : v);
        }, 0);
        if (Number.isNaN(all)) fail('no such name');
        return part === '<' ? all & 255 : part === '>' ? (all >> 8) & 255 : all;
      };
      const put = (bytes: number[]): void => {
        for (const v of bytes) {
          if (at < origin || at - origin >= size) fail('no room');
          if (v < -128 || v > 255) fail('not a byte');
          memory[at++ - origin] = v;
        }
      };
      let line = whole.replace(/;.*/, '').trim();
      const label = /^(\w+):\s*/.exec(line);
      if (label) { names.set(label[1], at); line = line.slice(label[0].length); }
      if (line === '') return;
      const [, name, rest] = /^(\S+)\s*(.*)$/.exec(line)!;
      const operands = rest === '' ? [] : rest.split(',').map((x) => x.trim());
      if (name === '.org') { at = value(operands[0]); return; }
      if (name === '.byte') { put(operands.map(value)); return; }
      const forms = LINES.filter((x) => x.name === name && x.clocks[small]).flatMap((form) => {
        const kinds = form.operand === '-' ? [] : form.operand.split(',');
        if (kinds.length !== operands.length) return [];
        let x = 0;
        const after: number[] = [];
        for (const [k, kind] of kinds.entries()) {
          const given = operands[k];
          if (kind === 'A') { if (given !== 'A') return []; } else if (NAMES[kind]) {
            x = NAMES[kind].indexOf(given);
            if (!valuesOf(form, small).includes(x)) return [];
          } else if (REGISTERS.has(given)) return []; else if (kind === 'bit') x = value(given);
          else if (kind === 'word' && form.after === 2) { const v = value(given); after.push(v & 255, (v >> 8) & 255); } else if (kind === 'word') {
            const v = value(given);
            const by = v - at - 1 - form.after;
            const far = pass === 2 && (name === 'JR' ? by < -32 || by > 31 : name === 'JRE' ? by < -256 || by > 255 : name === 'CALF' ? v >> 11 !== 1 : v < 0 || v > 63);
            if (far) fail('too far');
            if (name === 'JR') x = by & 63; else if (name === 'CALT') x = v; else {
              x = name === 'JRE' ? (by < 0 ? 1 : 0) : (v >> 8) & 7;
              after.push((name === 'JRE' ? by : v) & 255);
            }
          } else after.push(value(given));
        }
        return [[...codeOf(form, x), ...after]];
      });
      if (forms.length === 0) fail('no such instruction');
      put(forms.reduce((best, form) => (form.length < best.length ? form : best)));
    });
  }
  return memory;
}
