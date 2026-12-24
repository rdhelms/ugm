// An assembler for the TLCS-900/H, for the programs that this project writes itself for the Neo Geo Pocket. It takes
// Toshiba's names, one statement a line, in lower case:
//   - "label:" may stand before a statement; ";" starts a comment; "name equ value" names a number;
//   - directives org, db, dw, dl (numbers, and in db "text"), and ds (that many zeros);
//   - numbers in decimal or 0x hexadecimal, 'c' for a character's code, labels, "$" for the statement's address, and +
//     and - between them;
//   - memory is (n), (r32), (r32+n), (r32+r8), (r32+r16), (-r32) or (r32+), where + and - step by the size moved;
//   - a register gives the size of what is moved; without one, ".b", ".w" or ".l" after the name does.
// It knows the instructions that its programs use; any other statement throws.

const R8 = ['w', 'a', 'b', 'c', 'd', 'e', 'h', 'l'];
const R16 = ['wa', 'bc', 'de', 'hl', 'ix', 'iy', 'iz', 'sp'];
const R32 = R16.map((r) => `x${r}`);
const CC = ['f', 'lt', 'le', 'ule', 'pe', 'mi', 'z', 'c', 't', 'ge', 'gt', 'ugt', 'po', 'pl', 'nz', 'nc'];
const ALU = ['add', 'adc', 'sub', 'sbc', 'and', 'xor', 'or', 'cp'];
const SHIFTS = ['rlc', 'rrc', 'rl', 'rr', 'sla', 'sra', 'sll', 'srl'];
const BITS = ['andcf', 'orcf', 'xorcf', 'ldcf', 'stcf', 'tset', 'res', 'set', 'chg', 'bit'];
const SIZES = ['b', 'w', 'l'];
const ALONE: Record<string, number[]> = {
  nop: [0x00], halt: [0x05], ret: [0x0e], reti: [0x07], scf: [0x11], rcf: [0x10], incf: [0x0c], decf: [0x0d], di: [0x06, 0x07],
};

type Mem = { k: 'mem'; base: number; index: 'none' | 'number' | 'register' | 'before' | 'after'; number: string; register: number };
type Operand = { k: 'reg'; size: number; code: number } | Mem | { k: 'number'; text: string };

const register = (t: string): { size: number; code: number } | null => {
  for (const [size, set] of [R8, R16, R32].entries()) if (set.includes(t)) return { size, code: set.indexOf(t) };
  return null;
};

function operand(text: string): Operand {
  const t = text.trim();
  const r = register(t);
  if (r) return { k: 'reg', ...r };
  if (!t.startsWith('(')) return { k: 'number', text: t };
  const m: Mem = { k: 'mem', base: -1, index: 'none', number: '0', register: 0 };
  const inner = t.slice(1, -1).trim();
  if (inner.startsWith('-x')) return { ...m, base: R32.indexOf(inner.slice(1)), index: 'before' };
  const plus = inner.indexOf('+');
  const base = R32.indexOf((plus < 0 ? inner : inner.slice(0, plus)).trim());
  if (base < 0) return { ...m, number: inner };
  if (plus < 0) return { ...m, base };
  const rest = inner.slice(plus + 1).trim();
  if (rest === '') return { ...m, base, index: 'after' };
  const i = register(rest);
  // A register in the byte after the mode: a word's code, or a byte's, whose low half (A, C, E, L) has the even code.
  if (i) return { ...m, base, index: 'register', register: i.size === 1 ? 0xe0 + 4 * i.code + 0x100 : 0xe0 + 4 * (i.code >> 1) + (i.code & 1 ? 0 : 1) };
  return { ...m, base, index: 'number', number: rest };
}

// Splits at the commas that are outside brackets and quotes.
function split(text: string): string[] {
  const out: string[] = [];
  let depth = 0, quote = '', from = 0;
  for (let k = 0; k < text.length; k++) {
    const c = text[k];
    if (quote) quote = c === quote ? '' : quote;
    else if (c === '"' || c === "'") quote = c;
    else if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (c === ',' && depth === 0) { out.push(text.slice(from, k).trim()); from = k + 1; }
  }
  if (text.slice(from).trim()) out.push(text.slice(from).trim());
  return out;
}

const bytes = (v: number, n: number): number[] => Array.from({ length: n }, (_, k) => Math.floor(v / 256 ** k) & 0xff);

export type Program = { from: number; bytes: Uint8Array; labels: Map<string, number> };

// The program, from its first `org` on.
export function assemble900(source: string): Program {
  let labels = new Map<string, number>();
  for (let pass = 0; pass < 20; pass++) {
    const next = onePass(source, labels, false);
    if ([...next.labels].every(([name, v]) => labels.get(name) === v)) return onePass(source, labels, true);
    labels = next.labels;
  }
  throw new Error('the lengths of the statements do not settle');
}

function onePass(source: string, known: Map<string, number>, last: boolean): Program {
  const out = new Map<number, number>();
  const labels = new Map<string, number>();
  let here = 0;
  source.split('\n').forEach((raw, n) => {
    let line = raw.replace(/;.*$/, '').trim();
    const fail = (why: string): never => { throw new Error(`line ${n + 1}: ${why}: ${raw.trim()}`); };
    const name = (label: string, v: number): void => {
      if (labels.has(label)) fail('named twice');
      labels.set(label, v);
    };
    const label = /^(\w+):\s*/.exec(line);
    if (label) {
      name(label[1], here);
      line = line.slice(label[0].length);
    }
    if (!line) return;
    const value = (text: string): number => {
      let sum = 0;
      for (const [, sign, term] of text.replace(/\s/g, '').matchAll(/([+-]?)('.'|[^+-]+)/g)) {
        const v = term === '$' ? here : /^'.'$/.test(term) ? term.charCodeAt(1) : /^(0x[0-9a-fA-F]+|\d+)$/.test(term) ? Number(term)
          : known.get(term) ?? labels.get(term) ?? (last ? fail(`no "${term}"`) : 0xffffff);
        sum += sign === '-' ? -v : v;
      }
      return sum;
    };
    const equ = /^(\w+)\s+equ\s+(.*)$/.exec(line);
    if (equ) return name(equ[1], value(equ[2]));
    const [, word, size, rest] = /^(\w+)(?:\.([bwl]))?\s*(.*)$/.exec(line) ?? fail('not a statement');
    const put = (...b: number[]): void => { for (const v of b) out.set(here++, v & 0xff); };
    const args = split(rest);
    if (word === 'org') { here = value(args[0]); return; }
    if (word === 'ds') return put(...Array<number>(value(args[0])).fill(0));
    if (word === 'db' || word === 'dw' || word === 'dl') {
      const each = { db: 1, dw: 2, dl: 4 }[word];
      for (const a of args) put(...(a.startsWith('"') ? [...a.slice(1, -1)].map((c) => c.charCodeAt(0)) : bytes(value(a), each)));
      return;
    }
    if (word in ALONE && args.length === 0) return put(...ALONE[word]);

    const at = here;
    const near = (a: string, length: number, wide: boolean): number[] => {
      const d = value(a) - (at + length);
      if (last && (wide ? d < -32768 || d > 32767 : d < -128 || d > 127)) fail('too far');
      return bytes(d, wide ? 2 : 1);
    };
    const cc = (a: string): number => { const c = CC.indexOf(a); return c >= 0 ? c : fail('no such condition'); };
    // A place in memory: read in size s, or (s = null) the target of a store.
    const place = (m: Mem, s: number | null, step: number): number[] => {
      const [short, long] = s === null ? [0xb0, 0xf0] : [0x80 + 16 * s, 0xc0 + 16 * s];
      if (m.base < 0) {
        const v = value(m.number);
        const wide = v < 0x100 ? 1 : v < 0x10000 ? 2 : 3;
        return [long + wide - 1, ...bytes(v, wide)];
      }
      const code = 0xe0 + 4 * m.base;
      if (m.index === 'none') return [short + m.base];
      if (m.index === 'before' || m.index === 'after') return [long + (m.index === 'before' ? 4 : 5), code + step];
      if (m.index === 'register') return [long + 3, m.register >= 0x100 ? 7 : 3, code, m.register];
      const d = value(m.number);
      return d >= -128 && d < 128 ? [short + 8 + m.base, d] : [long + 3, code + 1, ...bytes(d, 2)];
    };

    if (word === 'jr' || word === 'jrl') {
      const c = args.length === 2 ? cc(args[0]) : 8;
      return word === 'jr' ? put(0x60 + c, ...near(args[args.length - 1], 2, false)) : put(0x70 + c, ...near(args[args.length - 1], 3, true));
    }
    if (word === 'calr') return put(0x1e, ...near(args[0], 3, true));
    if (word === 'ret') return put(0xb0, 0xf0 + cc(args[0]));
    if (word === 'swi') return put(0xf8 + value(args[0]));
    if (word === 'ei') return put(0x06, value(args[0]));
    if (word === 'ldf') return put(0x17, value(args[0]));

    const ops = args.map(operand);
    const [a, b] = ops;
    const s = size ? SIZES.indexOf(size) : ops.reduce((found, o) => (found >= 0 || o.k !== 'reg' ? found : o.size), -1);
    if (word === 'jp' || word === 'call') {
      const to = ops[ops.length - 1];
      const c = args.length === 2 ? cc(args[0]) : 8;
      if (to.k === 'mem') return put(...place(to, null, 0), (word === 'jp' ? 0xd0 : 0xe0) + c);
      if (to.k === 'reg') return put(0xb0 + to.code, (word === 'jp' ? 0xd0 : 0xe0) + c);
      if (args.length === 1) return put(word === 'jp' ? 0x1b : 0x1d, ...bytes(value(args[0]), 3));
      return put(0xf2, ...bytes(value(args[1]), 3), (word === 'jp' ? 0xd0 : 0xe0) + c);
    }
    if (word === 'djnz' && a.k === 'reg') return put(0xc8 + 16 * a.size + a.code, 0x1c, ...near(args[1], 3, false));
    if ((word === 'ldir' || word === 'ldi') && size) return put(0x83 + 16 * s, word === 'ldi' ? 0x10 : 0x11); // (xde+), (xhl+), bc
    if (word === 'push' || word === 'pop') {
      const pop = word === 'pop';
      if (args[0] === 'sr') return put(pop ? 0x03 : 0x02);
      if (a.k === 'reg' && a.size > 0) return put((a.size === 1 ? 0x28 : 0x38) + (pop ? 0x20 : 0) + a.code);
      if (a.k === 'reg') return put(0xc8 + a.code, pop ? 0x05 : 0x04);
      if (a.k === 'mem' && !pop && s < 2) return put(...place(a, s, s), 0x04);
    }
    if (BITS.includes(word) && a.k === 'number' && b.k === 'mem') return put(...place(b, null, 0), 0x80 + 8 * BITS.indexOf(word) + value(a.text));
    if (s < 0) fail('of which size?');
    const reg = (o: { size: number; code: number }): number => 0xc8 + 16 * o.size + o.code;
    if (word === 'ld') {
      if (a.k === 'reg' && b.k === 'number') return put([0x20, 0x30, 0x40][a.size] + a.code, ...bytes(value(b.text), 1 << a.size));
      if (a.k === 'reg' && b.k === 'reg' && a.size === b.size) return put(reg(b), 0x88 + a.code);
      if (a.k === 'reg' && b.k === 'mem') return put(...place(b, a.size, a.size), 0x20 + a.code);
      if (a.k === 'mem' && b.k === 'reg') return put(...place(a, null, b.size), 0x40 + 16 * b.size + b.code);
      if (a.k === 'mem' && b.k === 'number' && s < 2) return put(...place(a, null, s), 2 * s, ...bytes(value(b.text), 1 << s));
    }
    if (word === 'lda' && a.k === 'reg' && b.k === 'mem' && a.size > 0) return put(...place(b, null, 0), 0x10 + 16 * a.size + a.code);
    if (word === 'ldc') { // control registers: dmas 0, dmad 10h, dmac 20h, dmam 22h, each 4 a channel; by its number
      if (a.k === 'number' && b.k === 'reg') return put(reg(b), 0x2e, value(a.text));
      if (a.k === 'reg' && b.k === 'number') return put(reg(a), 0x2f, value(b.text));
    }
    if (ALU.includes(word)) {
      const f = 0x80 + 16 * ALU.indexOf(word);
      if (a.k === 'reg' && b.k === 'reg' && a.size === b.size) return put(reg(b), f + a.code);
      if (a.k === 'reg' && b.k === 'number') return put(reg(a), 0xc8 + ALU.indexOf(word), ...bytes(value(b.text), 1 << a.size));
      if (a.k === 'reg' && b.k === 'mem') return put(...place(b, a.size, a.size), f + a.code);
      if (a.k === 'mem' && b.k === 'reg') return put(...place(a, b.size, b.size), f + 8 + b.code);
      if (a.k === 'mem' && b.k === 'number' && s < 2) return put(...place(a, s, s), 0x38 + ALU.indexOf(word), ...bytes(value(b.text), 1 << s));
    }
    if (word === 'inc' || word === 'dec') { // by 1 to 8
      const f = (word === 'inc' ? 0x60 : 0x68) + (a.k === 'number' ? value(a.text) & 7 : fail('by a number'));
      if (b.k === 'reg') return put(reg(b), f);
      if (b.k === 'mem' && s < 2) return put(...place(b, s, s), f);
    }
    if (SHIFTS.includes(word) && a.k === 'number' && b.k === 'reg') return put(reg(b), 0xe8 + SHIFTS.indexOf(word), value(a.text) & 15);
    if (BITS.includes(word) && a.k === 'number') {
      const n = BITS.indexOf(word) - 6;
      if (b.k === 'reg' && n >= 0) return put(reg(b), 0x30 + n, value(a.text));
    }
    if (a.k === 'reg') {
      const one: Record<string, number> = { cpl: 0x06, neg: 0x07, extz: 0x12, exts: 0x13 };
      if (word in one) return put(reg(a), one[word]);
      if (word === 'mul' && b.k === 'number') return put(0xc8 + 16 * (a.size - 1) + (a.size === 1 ? 2 * a.code + 1 : a.code), 0x08, ...bytes(value(b.text), a.size));
    }
    return fail('unknown');
  });
  const from = Math.min(...out.keys());
  const image = new Uint8Array(Math.max(...out.keys()) + 1 - from);
  for (const [a, v] of out) image[a - from] = v;
  return { from, bytes: image, labels };
}
