// An assembler for the COP410L (machines/cop400), in the data sheet's notation; the codes are the forms of
// cop410-data-sheet.ts. A line is `name:`, an address of this name, which an instruction may follow on the same line; an
// instruction with its operand, a number or a name, or for LBI `r,d`; and after `;` a comment.

import { FORMS } from './cop410-data-sheet.ts';

const SHORT: Record<string, (from: number, to: number) => boolean> = {
  JP: (from, to) => (from >> 7 === 1 ? to >> 7 === 1 : to >> 6 === from >> 6),
  JSRP: (from, to) => from >> 7 !== 1 && to >> 6 === 2,
};

export function assembleCOP410(source: string): Uint8Array {
  const memory = new Uint8Array(512);
  const names = new Map<string, number>();
  for (const pass of [1, 2]) {
    let at = 0;
    source.split('\n').forEach((whole, number) => {
      const fail = (why: string): never => { throw new Error(`line ${number + 1}: ${why}: ${whole.trim()}`); };
      let line = whole.replace(/;.*/, '').trim();
      const label = /^(\w+):\s*/.exec(line);
      if (label) { names.set(label[1], at); line = line.slice(label[0].length); }
      if (line === '') return;
      const [, name, operand] = /^(\S+)\s*(.*)$/.exec(line)!;
      const form = FORMS.find((x) => x.name === name) ?? fail('no such instruction');
      const [high, low] = operand.split(',').map((x) => (/^\d+$/.test(x) ? Number(x) : names.get(x)));
      const value = low === undefined ? high : 16 * (high ?? 0) + low;
      const after = at + form.codes(form.values?.[0] ?? 0, 0).length;
      if (pass === 2 && form.values && !form.values.includes(value ?? -1)) fail('no such operand');
      if (pass === 2 && SHORT[name] && !SHORT[name](after, value!)) fail('too far');
      if (after > 512) fail('no room');
      memory.set(form.codes(pass === 2 ? value ?? 0 : form.values?.[0] ?? 0, after), at);
      at = after;
    });
  }
  return memory;
}
