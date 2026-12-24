// The text of the rules that a person writes for a game (src/syntax.ts, rules), as the page's tools read and change it.
// The text is the one record of the numbers that the person has named and of those they hold: naming a number adds a
// line that names its place, holding it adds a line that sets it in every turn, and the person may write any more.

import { encodeAs, expressionOf, valueOf, type Form, type Found } from '../src/search.ts';

// A place that the text names: the expression that it is (`at`), how its bits are a number, and whether the text holds it at one.
export type Named = { name: string; at: string; parts: number; kind: Form['kind']; held: boolean };

// How the line that names a place says that its bits are decimal digits and not a binary number.
const KINDS: Record<Form['kind'], string> = { number: '', decimal: ' // binary-coded decimal', digits: ' // a decimal digit in each element' };
const HELD = ' // held';

const PLACE = /^[ \t]*place[ \t]+([A-Za-z_]\w*)[ \t]*=[ \t]*(.*?);[ \t]*(\/\/.*)?$/;
const heldLine = (name: string): RegExp => new RegExp(`^[ \\t]*${name}[ \\t]*=[ \\t]*(?:0x[0-9A-Fa-f]+|[0-9]+);${HELD}$`);

// Rules without a member, for the machine `root`, that run in the ticks in which its u1 signal `turn` is 1.
export const emptyRules = (root: string, turn: string): string => `// Rules for this game, in UGM's language. They run beside
// the game's own, after each picture that the machine shows.
rules my_rules {
  machine ${root};
  at machine.${turn};

  tick {
  }
}
`;

// The number of elements that a place's expression puts together.
function partsIn(expression: string): number {
  const cat = /^cat\((.*)\)$/.exec(expression);
  if (!cat) return 1;
  let depth = 0;
  let n = 1;
  for (const c of cat[1]) {
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (c === ',' && depth === 0) n++;
  }
  return n;
}

export function namedIn(text: string): Named[] {
  const lines = text.split('\n');
  return lines.flatMap((line) => {
    const m = PLACE.exec(line);
    if (!m) return [];
    const parts = partsIn(m[2]);
    const kind = (['decimal', 'digits'] as const).find((k) => ` ${m[3] ?? ''}`.trimEnd() === KINDS[k]) ?? 'number';
    return [{ name: m[1], at: m[2], parts, kind, held: lines.some((l) => heldLine(m[1]).test(l)) }];
  });
}

// The number that the `width` bits of a named place hold, null when they hold none; and the bits that hold a number.
const formOf = (n: Named, width: number): [Form, number] =>
  n.kind === 'number' ? [{ kind: 'number', parts: 1, low: true }, width] : [{ kind: n.kind, parts: n.parts, low: true }, width / n.parts];
// (A place of up to 53 bits is one number exactly; a wider one is not a number that a search finds.)
export const numberOf = (n: Named, width: number, bits: bigint): number | null => (n.kind === 'number' ? Number(bits) : valueOf(...formOf(n, width), bits));
export const bitsOf = (n: Named, width: number, value: number): bigint => encodeAs(...formOf(n, width), value);

// A name that the language takes, from what the person typed: letters, digits and "_", from a letter on.
export function nameFrom(typed: string): string {
  const s = typed.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return s === '' ? '' : /^[a-z]/.test(s) ? s : `n_${s}`;
}

// The text with a line that names a found place, after the last such line, or else before the first tick block.
export function withPlace(text: string, name: string, f: Found): string {
  const lines = text.split('\n');
  const line = `  place ${name} = ${expressionOf(f)};${KINDS[f.form.kind]}`;
  const last = lines.map((l) => PLACE.test(l)).lastIndexOf(true);
  if (last >= 0) lines.splice(last + 1, 0, line);
  else {
    const tick = lines.findIndex((l) => /^\s*tick\s*\{/.test(l));
    if (tick < 0) throw new Error('the rules have no "tick {" line to name a number before');
    lines.splice(tick, 0, line, '');
  }
  return lines.join('\n');
}

// The text without the line that names a place, and without the blank line that withPlace set the first one off with.
export function withoutPlace(text: string, name: string): string {
  const lines = withHeld(text, name, null).split('\n');
  const at = lines.findIndex((l) => PLACE.exec(l)?.[1] === name);
  if (at < 0) return text;
  const alone = !lines.some((l, k) => k !== at && PLACE.test(l)) && lines[at - 1] === '' && lines[at + 1] === '';
  lines.splice(at, alone ? 2 : 1);
  return lines.join('\n');
}

// The text with the place held at `bits` (null: not held): set first of all in every turn.
export function withHeld(text: string, name: string, bits: bigint | null, kind: Form['kind'] = 'number'): string {
  const lines = text.split('\n').filter((l) => !heldLine(name).test(l));
  if (bits === null) return lines.join('\n');
  const tick = lines.findIndex((l) => /^\s*tick\s*\{\s*$/.test(l));
  if (tick < 0) throw new Error('the rules have no "tick {" line to hold a number after');
  lines.splice(tick + 1, 0, `    ${name} = ${kind === 'number' ? bits : `0x${bits.toString(16)}`};${HELD}`);
  return lines.join('\n');
}

// ----- a case of the game's own rule for a number, changed (src/logic.ts) -----

// A place that a rule reads: the text that names it, how many bits it has, and whether it is what the person's controls say.
export type Reading = { text: string; width: number; control: boolean };

// The lines that a changed case adds end with these. A case is set at the end of a turn, and what it reads is what the
// machine kept when the turn began, which the rules keep in registers of their own.
const CASE = ' // instead of what the game does';
const BEFORE = ' // as it was a picture ago';
const BEGUN = 'picture_seen';

const beforeOf = (text: string): string => `${text.replace(/^machine\./, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/_+$/, '')}_before`;

// The text of an expression over what places held a picture ago.
function asBefore(expression: string, reads: readonly Reading[]): string {
  return reads.filter((r) => !r.control).reduce((s, r) => s.replace(new RegExp(`(?<![\\w.])${r.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w.])`, 'g'), beforeOf(r.text)), expression);
}

// The conditions of a case as one.
export const caseOf = (conds: readonly string[], reads: readonly Reading[]): string => conds.map((c) => `(${asBefore(c, reads)})`).join(' && ') || "1'd1";

// The text in which the named number becomes `value` in the case that all of `conds` are so (null: what the game makes
// it again).
export function withCase(text: string, name: string, conds: readonly string[], value: string | null, reads: readonly Reading[]): string {
  const start = `    if ${BEGUN} == 1 && ${caseOf(conds, reads)} { ${name} = `;
  let lines = text.split('\n').filter((l) => !(l.startsWith(start) && l.endsWith(CASE)));
  const isTick = (l: string): boolean => /^\s*tick\s*\{\s*$/.test(l);
  if (!lines.some(isTick)) throw new Error('the rules have no "tick {" line to change a case after');
  if (value !== null) {
    let at = lines.findIndex(isTick) + 1;
    while (lines[at].endsWith(HELD) || lines[at].endsWith(CASE)) at++;
    lines.splice(at, 0, `${start}${asBefore(value, reads)}; }${CASE}`);
  }
  // Of the registers for what was a picture ago, those that the cases read.
  const cases = lines.filter((l) => l.endsWith(CASE)).join('\n');
  const used = (register: string): boolean => new RegExp(`\\b${register}\\b`).test(cases);
  lines = lines.filter((l) => !l.endsWith(BEFORE) || used(/^\s*(?:reg )?(\w+)/.exec(l)![1]));
  const add = (register: string, width: number, is: string): void => {
    if (!used(register) || lines.some((l) => l.startsWith(`  reg ${register}:`) && l.endsWith(BEFORE))) return;
    const tick = lines.findIndex(isTick);
    let depth = 0;
    const end = lines.findIndex((l, k) => k >= tick && (depth += braces(l)) === 0);
    if (end < 0) throw new Error('the "tick {" of the rules has no end');
    lines.splice(end, 0, `    ${register} = ${is};${BEFORE}`);
    lines.splice(tick, 0, `  reg ${register}: u${width};${BEFORE}`);
  };
  for (const r of reads) if (!r.control) add(beforeOf(r.text), r.width, r.text);
  add(BEGUN, 1, '1');
  return lines.join('\n');
}

// By how many a line opens more braces than it closes, outside of comments.
const braces = (line: string): number => [...line.replace(/\/\/.*$/, '')].reduce((n, c) => n + (c === '{' ? 1 : c === '}' ? -1 : 0), 0);
