// The rule of a number (logic.ts) in the description language: its conditions and what the number becomes, as expressions
// that a person reads, and that rules beside a machine (syntax.ts, rules) can hold as they stand.

import type { Design } from './ir.ts';
import type { Rule } from './logic.ts';
import { cellName, same } from './past.ts';
import { INPUT, isC, type Cell, type Node } from './trace.ts';
import { big } from './values.ts';

// A name for the value that some places hold together, the highest first.
export type Name = { cells: readonly Cell[]; name: string };

// cond: of one bit, and so when it is 1. value null: it was not found. sayable: whether the language can say it in rules,
// which cannot name the tables of a machine's description.
export type RuleText = { k: 'is'; value: string | null; sayable: boolean } | { k: 'if'; cond: string; sayable: boolean; then: RuleText; else: RuleText };

const LOOSEST = 0;
const TIGHTEST = 9;
// The operators, loosest first, as they bind (syntax.ts).
const BINDS: Partial<Record<Node['op'], [string, number]>> = { eq: ['==', 3], ne: ['!=', 3], ltu: ['<', 3], leu: ['<=', 3], or: ['|', 4], xor: ['^', 5], and: ['&', 6], shl: ['<<', 7], shr: ['>>', 7], add: ['+', 8], sub: ['-', 8], mul: ['*', 9], divu: ['/', 9], remu: ['%', 9] };
const CALLS: Partial<Record<Node['op'], string>> = { lts: 'slt', les: 'sle', sar: 'sar' };
const TURNED = { '==': '!=', '!=': '==', '<': '>=', '<=': '>', '>': '<=', '>=': '<' } as const;
const MIRRORED = { '==': '==', '!=': '!=', '<': '>', '<=': '>=' } as const;

const digits = (v: bigint): string => (v < 1000n ? String(v) : `0x${v.toString(16).toUpperCase()}`);

class Writer {
  private readonly design: Design;
  private readonly names: readonly Name[];
  sayable = true;

  constructor(design: Design, names: readonly Name[]) {
    this.design = design;
    this.names = names;
  }

  // The places whose values an expression puts side by side, the highest first; null when it is something else.
  private together(x: Node): Cell[] | null {
    if (x.op === 'cell') return [x.cell];
    if (x.op === 'cat') {
      const [a, b] = [this.together(x.a), this.together(x.b)];
      return a && b && [...a, ...b];
    }
    // As a sum: one value above the bits of the other.
    if (x.op !== 'add') return null;
    for (const [high, low] of [[x.a, x.b], [x.b, x.a]]) {
      if (high.op !== 'shl' || !isC(high.b) || high.a.op !== 'zext' || low.op !== 'zext') continue;
      if (Number(high.b.v) !== low.a.w || high.a.a.w + low.a.w !== x.w) continue;
      const [a, b] = [this.together(high.a.a), this.together(low.a)];
      if (a && b) return [...a, ...b];
    }
    return null;
  }

  private place(cells: readonly Cell[]): string {
    const n = this.names.find((x) => x.cells.length === cells.length && x.cells.every((c, i) => same(c, cells[i])));
    return n?.name ?? (cells.length === 1 ? cellName(this.design, cells[0]) : `cat(${cells.map((c) => this.place([c])).join(', ')})`);
  }

  // A number of which nothing beside it says how many bits it has.
  private sized(x: Node): string {
    return isC(x) ? `${x.w}'d${big(x.v)}` : this.expr(x);
  }

  // `within`: how tight what is around it binds.
  expr(x: Node, within = LOOSEST): string {
    const paren = (at: number, s: string): string => (at < within ? `(${s})` : s);
    const cells = this.together(x);
    if (cells) return this.place(cells);
    switch (x.op) {
      case 'const': return digits(big(x.v));
      case 'input': return this.place([{ slot: x.signal, index: INPUT }]);
      case 'zext': case 'sext': return `${x.op}(${this.expr(x.a)}, ${x.w})`;
      case 'cat': return `cat(${this.sized(x.a)}, ${this.sized(x.b)})`;
      case 'slice': return `${this.expr(x.a, TIGHTEST + 1)}[${x.w === 1 ? '' : `${x.lo + x.w - 1}:`}${x.lo}]`;
      case 'not': return x.w === 1 ? this.compared(x, within) : `~${this.expr(x.a, TIGHTEST + 1)}`;
      case 'pick': {
        if ('of' in x.how) return paren(1, `${this.condition(x.a, 2)} ? ${x.w}'d${x.how.of[0]} : ${x.w}'d${x.how.of[1]}`);
        if ('mem' in x.how) return `machine.${this.design.mems[x.how.mem].path}[${this.expr(x.a)}]`;
        this.sayable = false;
        return `${this.design.tables[x.how.table].name}[${this.expr(x.a)}]`;
      }
      case 'eq': case 'ne': case 'ltu': case 'leu': return this.compared(x, within);
      case 'lost': case 'cell': this.sayable = false; return '…';
    }
    const call = CALLS[x.op];
    if (call) return `${call}(${this.sized(x.a)}, ${this.sized(x.b)})`;
    const [sign, at] = BINDS[x.op]!;
    // Less a number, where more a large one comes to the same.
    if (x.op === 'add' && isC(x.b) && x.w > 1 && big(x.b.v) >> BigInt(x.w - 1) === 1n) return paren(at, `${this.expr(x.a, at)} - ${digits((1n << BigInt(x.w)) - big(x.b.v))}`);
    // (Only sums and products are read without parentheses in one another.)
    const loose = at < 8;
    return paren(at, `${this.expr(x.a, loose && x.a.op !== x.op ? 8 : at)} ${sign} ${this.expr(x.b, loose ? 8 : at + 1)}`);
  }

  // A comparison, with a number that it compares with on the right.
  private compared(x: Node, within: number): string {
    let turned = false;
    while (x.op === 'not') { x = x.a; turned = !turned; }
    if (x.op !== 'eq' && x.op !== 'ne' && x.op !== 'ltu' && x.op !== 'leu') return turned ? `!${this.expr(x, TIGHTEST + 1)}` : this.expr(x, within);
    let sign: keyof typeof TURNED = BINDS[x.op]![0] as '==';
    let [a, b] = [x.a, x.b];
    if (isC(a)) { [a, b] = [b, a]; sign = MIRRORED[sign as keyof typeof MIRRORED]; }
    if (turned) sign = TURNED[sign];
    const s = `${this.expr(a, 8)} ${sign} ${this.expr(b, 8)}`;
    return within > 3 ? `(${s})` : s;
  }

  // A value of one bit, as a condition.
  condition(x: Node, within = LOOSEST): string {
    let y = x;
    let is = 1;
    while (y.op === 'not') { y = y.a; is = 1 - is; }
    return y.op === 'slice' || y.op === 'cell' || y.op === 'input' ? `${this.expr(y, 4)} == ${is}` : this.expr(x, within);
  }
}

// The text of a rule, in which some places have names.
export function textOfRule(d: Design, r: Rule, names: readonly Name[] = []): RuleText {
  const w = new Writer(d, names);
  if (r.k === 'is') return { k: 'is', value: r.value && w.expr(r.value), sayable: w.sayable };
  const cond = w.condition(r.cond);
  return { k: 'if', cond, sayable: w.sayable, then: textOfRule(d, r.then, names), else: textOfRule(d, r.else, names) };
}
