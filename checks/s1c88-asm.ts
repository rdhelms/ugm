// An assembler for Epson's S1C88 (machines/s1c88). The instructions, their operands' notation and their codes are those
// of the table in s1c88-manual.ts: LD A,[BR:0x52], JRS NZ,loop, LD [IX+3],A. A program is lines of
//   name:  an address of this name, which an instruction may follow
//   ORG x / DEFB x, ... / DEFW x, ... / DEFS n   (bytes, words with the low byte first, n zeros)
//   ; a comment
// A value is a sum or difference of numbers (decimal or 0x), names, and "$", the address of the line.

import { TABLE } from './s1c88-manual.ts';

type Form = (typeof TABLE)[number];
type Kind = 'byte' | 'word' | 'near' | 'far' | null;

// What an operand of the table takes, and the pattern of its text.
function operand(text: string): { kind: Kind; pattern: RegExp } {
  const kind: Kind = /#nn|:ll|\+dd|\[kk/.test(text) ? 'byte' : /#mmnn|hhll/.test(text) ? 'word' : text === 'rr' ? 'near' : text === 'qqrr' ? 'far' : null;
  const pattern = text.replace(/[[\]+]/g, '\\$&').replace('hhll', '([^:]+)').replace(/#(nn|mmnn)/, '#(.+)').replace(/ll|dd|kk|^rr|^qqrr/, '(.+)');
  return { kind, pattern: new RegExp(`^${pattern}$`) };
}
const forms = new Map<string, { form: Form; operands: ReturnType<typeof operand>[] }[]>();
for (const form of [...TABLE, { code: 0xceae, name: 'HLT', to: '', from: '', cycles: 0 }, { code: 0xceaf, name: 'SLP', to: '', from: '', cycles: 0 }]) {
  forms.set(form.name, [...(forms.get(form.name) ?? []), { form, operands: [form.to, form.from].filter((x) => x !== '').map(operand) }]);
}
// [HL] and [SP+2] are read as such before an address is looked for between the brackets.
const general = ({ form }: { form: Form }): number => [form.to, form.from].reduce((n, x) => n + (x === '[hhll]' ? 2 : /#|:|dd|kk|rr/.test(x) ? 1 : 0), 0);
for (const list of forms.values()) list.sort((x, y) => general(x) - general(y));

export function assembleS1C88(source: string, size: number): { memory: Uint8Array; names: Map<string, number> } {
  const memory = new Uint8Array(size);
  const names = new Map<string, number>();
  for (const pass of [1, 2]) {
    let at = 0;
    source.split('\n').forEach((whole, number) => {
      const fail = (why: string): never => { throw new Error(`line ${number + 1}: ${why}: ${whole.trim()}`); };
      const put = (v: number): void => { memory[at++] = v; };
      let line = whole.replace(/;.*/, '').trim();
      const label = /^(\w+):\s*/.exec(line);
      if (label) {
        if (pass === 1 && names.has(label[1])) fail('this name is taken');
        names.set(label[1], at);
        line = line.slice(label[0].length);
      }
      if (line === '') return;
      const begin = at;
      const value = (text: string): number => (text.match(/[+-]?[^+-]+/g) ?? fail('no value')).reduce((sum, term) => {
        const word = term.replace(/^[+-]/, '').trim();
        const v = word === '$' ? begin : /^\d/.test(word) ? Number(word) : names.get(word) ?? (pass === 1 ? 0 : fail(`no ${word}`));
        if (Number.isNaN(v)) fail(`no number ${word}`);
        return term[0] === '-' ? sum - v : sum + v;
      }, 0);
      const byte = (v: number): void => { if (v < -128 || v > 255) fail(`${v} is no byte`); put(v & 255); };
      const word = (v: number): void => { if (v < -32768 || v > 65535) fail(`${v} is no word`); put(v & 255); put((v >> 8) & 255); };
      const [, name, rest] = /^(\S+)\s*(.*)$/.exec(line)!;
      const given = rest === '' ? [] : rest.split(',').map((x) => x.trim());
      if (name === 'ORG') { at = value(rest); return; }
      if (name === 'DEFB') { given.forEach((x) => byte(value(x))); return; }
      if (name === 'DEFW') { given.forEach((x) => word(value(x))); return; }
      if (name === 'DEFS') { at += value(rest); return; }
      const found = (forms.get(name) ?? []).find(({ operands }) => operands.length === given.length && operands.every((o, k) => o.pattern.test(given[k])))
        ?? fail('no such instruction');
      const { code } = found.form;
      if (code > 255) put(code >> 8);
      put(code & 255);
      found.operands.forEach(({ kind, pattern }, k) => {
        if (kind === null) return;
        const v = value(pattern.exec(given[k])![1]);
        if (kind === 'byte') byte(v);
        else if (kind === 'word') word(v);
        else if (kind === 'far') word(((v - at - 1 + 0x18000) % 0x10000) - 0x8000);
        else {
          const far = v - at;
          if (pass === 2 && (far < -128 || far > 127)) fail(`${far} is too far`);
          put(far & 255);
        }
      });
    });
  }
  return { memory, names };
}
