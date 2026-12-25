// Reading the tables of a C source as data: its constants, its strings and its initializers.

import { execFileSync } from 'node:child_process';

// The value of a constant expression of C: whole numbers, parentheses, and + - * / & ^ | << >>.
export function value(text: string): number {
  const tokens = text.match(/0x[0-9a-f]+|\d+|<<|>>|[-+*/&|()]|\S/gi) ?? [];
  let at = 0;
  const atom = (): bigint => {
    const t = tokens[at++];
    if (t === '(') { const v = level(0); if (tokens[at++] !== ')') throw new Error(`"${text}" is no constant`); return v; }
    if (t === '-') return -atom();
    if (!/^\d/.test(t ?? '')) throw new Error(`"${text}" is no constant that this reads`);
    return BigInt(t);
  };
  const LEVELS = [['|'], ['^'], ['&'], ['<<', '>>'], ['+', '-'], ['*', '/']];
  const level = (n: number): bigint => {
    if (n === LEVELS.length) return atom();
    let v = level(n + 1);
    while (LEVELS[n].includes(tokens[at])) {
      const op = tokens[at++], w = level(n + 1);
      v = op === '|' ? v | w : op === '^' ? v ^ w : op === '&' ? v & w : op === '<<' ? v << w : op === '>>' ? v >> w : op === '+' ? v + w : op === '-' ? v - w : op === '*' ? v * w : v / w;
    }
    return v;
  };
  const v = level(0);
  if (at !== tokens.length) throw new Error(`"${text}" is no constant that this reads`);
  return Number(v);
}
// The nested lists of a C initializer, each value the text that gives it.
export type Initializer = string | Initializer[];
export function initializer(text: string): Initializer[] {
  const tokens = text.match(/"(?:[^"\\]|\\.)*"|[{},]|[^{},"]+/g) ?? [];
  let at = 1; // after the first {
  const list = (): Initializer[] => {
    const out: Initializer[] = [];
    let item: Initializer = '';
    for (;;) {
      const t = tokens[at++];
      if (t === undefined) throw new Error('an initializer without its end');
      if (t === '{') item = list();
      else if (t === ',' || t === '}') {
        if (item !== '') out.push(item);
        item = '';
        if (t === '}') return out;
      } else if (typeof item === 'string') item = (item + t).trim();
    }
  };
  return list();
}

// A source's text as the C preprocessor expands it by its own macros alone.
export const expanded = (text: string): string => execFileSync('cpp', ['-P', '-undef', '-w', '-'], { input: Buffer.from(text.replace(/^\s*#\s*include.*$/gm, ''), 'latin1'), maxBuffer: 1 << 28 }).toString('latin1');

// The text of one or more adjacent string literals of C.
export const string = (text: string): string => [...text.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1].replace(/\\(.)/g, '$1')).join('');
