// A Z80 assembler, for the test programs that checks build from their published source. It takes the instruction
// set of the Zilog Z80 CPU User Manual (UM0080), with SLL and the halves of IX and IY (IXH, IXL, IYH, IYL) from
// "The Undocumented Z80 Documented", and the source syntax of Pasmo run with --alocal:
//   - a label starts in the first column, with or without ":"; any other statement starts after white space;
//   - ";" starts a comment; '...' is a string in DEFB, and a character's code in an expression;
//   - directives ORG, EQU, DEFB (DB), DEFW (DW), DEFS (DS), INCLUDE, END [entry], PROC and ENDP;
//   - within PROC ... ENDP, a label whose name starts with "_" is local to that PROC;
//   - numbers: decimal, 0x hexadecimal, 0b binary, or hexadecimal with a final "h"; "$" is the address of the
//     statement; operators, loosest first: "|", "&", "+" "-", "*" "/" "%", unary "-" and "~".
// Mnemonics, registers and directives are matched without regard to case; labels are not.

export type Assembly = {
  memory: Uint8Array; // 64 KiB: every byte the program sets, and 0 elsewhere
  start: number; // the lowest address the program sets
  end: number; // one past the highest
  symbols: Map<string, number>; // every global label and EQU
  entry: number | null; // the address that END names
};

type Line = { file: string; line: number; text: string };

class AsmError extends Error {}

const R8: Record<string, number> = { b: 0, c: 1, d: 2, e: 3, h: 4, l: 5, a: 7 };
const RP: Record<string, number> = { bc: 0, de: 1, hl: 2, sp: 3 };
const RP_AF: Record<string, number> = { bc: 0, de: 1, hl: 2, af: 3 };
const CC: Record<string, number> = { nz: 0, z: 1, nc: 2, c: 3, po: 4, pe: 5, p: 6, m: 7 };
const ALU: Record<string, number> = { add: 0, adc: 1, sub: 2, sbc: 3, and: 4, xor: 5, or: 6, cp: 7 };
const ROT: Record<string, number> = { rlc: 0, rrc: 1, rl: 2, rr: 3, sla: 4, sra: 5, sll: 6, sl1: 6, srl: 7 };
const BITOP: Record<string, number> = { bit: 0x40, res: 0x80, set: 0xc0 };
const IMPLIED: Record<string, number[]> = {
  nop: [0x00], halt: [0x76], di: [0xf3], ei: [0xfb], exx: [0xd9], daa: [0x27], cpl: [0x2f], scf: [0x37], ccf: [0x3f],
  rlca: [0x07], rrca: [0x0f], rla: [0x17], rra: [0x1f], neg: [0xed, 0x44], reti: [0xed, 0x4d], retn: [0xed, 0x45],
  rld: [0xed, 0x6f], rrd: [0xed, 0x67], ldi: [0xed, 0xa0], ldd: [0xed, 0xa8], ldir: [0xed, 0xb0], lddr: [0xed, 0xb8],
  cpi: [0xed, 0xa1], cpd: [0xed, 0xa9], cpir: [0xed, 0xb1], cpdr: [0xed, 0xb9], ini: [0xed, 0xa2], ind: [0xed, 0xaa],
  inir: [0xed, 0xb2], indr: [0xed, 0xba], outi: [0xed, 0xa3], outd: [0xed, 0xab], otir: [0xed, 0xb3], otdr: [0xed, 0xbb],
};

// An operand, classified by its text.
type Operand =
  | { k: 'r8'; code: number; prefix: number | null } // B C D E H L A, or IXH IXL IYH IYL (prefix DD or FD)
  | { k: 'mem_hl' } // (HL)
  | { k: 'mem_index'; prefix: number; disp: string | null } // (IX+d), (IY+d)
  | { k: 'rp'; name: string } // BC DE HL SP AF IX IY
  | { k: 'af_alt' } // AF'
  | { k: 'special'; name: 'i' | 'r' }
  | { k: 'mem_rp'; name: 'bc' | 'de' | 'sp' }
  | { k: 'mem_c' } // (C)
  | { k: 'mem'; expr: string } // (nn)
  | { k: 'imm'; expr: string };

function classify(text: string): Operand {
  const t = text.trim();
  const low = t.toLowerCase();
  if (low in R8) return { k: 'r8', code: R8[low], prefix: null };
  const half = /^i([xy])([hl])$/.exec(low);
  if (half) return { k: 'r8', code: half[2] === 'h' ? 4 : 5, prefix: half[1] === 'x' ? 0xdd : 0xfd };
  if (low === "af'") return { k: 'af_alt' };
  if (['bc', 'de', 'hl', 'sp', 'af', 'ix', 'iy'].includes(low)) return { k: 'rp', name: low };
  if (low === 'i' || low === 'r') return { k: 'special', name: low };
  if (low.startsWith('(') && matchingParen(low, 0) === low.length - 1) {
    const inner = low.slice(1, -1).trim();
    if (inner === 'hl') return { k: 'mem_hl' };
    if (inner === 'c') return { k: 'mem_c' };
    if (inner === 'bc' || inner === 'de' || inner === 'sp') return { k: 'mem_rp', name: inner };
    const idx = /^i([xy])\s*(?:([+-])(.*))?$/s.exec(inner);
    if (idx) {
      const raw = t.slice(1, -1).trim().slice(2).trim();
      return { k: 'mem_index', prefix: idx[1] === 'x' ? 0xdd : 0xfd, disp: idx[2] ? raw : null };
    }
    return { k: 'mem', expr: t.slice(1, -1) };
  }
  return { k: 'imm', expr: t };
}

function matchingParen(s: string, open: number): number {
  let depth = 0;
  let quote = false;
  for (let i = open; i < s.length; i++) {
    const c = s[i];
    if (c === "'" && !(i > 0 && /[a-z]/i.test(s[i - 1]) && s.slice(i - 2, i).toLowerCase() === 'af')) quote = !quote;
    if (quote) continue;
    if (c === '(') depth++;
    if (c === ')' && --depth === 0) return i;
  }
  return -1;
}

// Splits an operand list at the commas that are outside quotes and parentheses.
function splitOperands(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = false;
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "'" && !(cur.trim().toLowerCase() === 'af')) quote = !quote;
    if (!quote && c === '(') depth++;
    if (!quote && c === ')') depth--;
    if (!quote && depth === 0 && c === ',') {
      out.push(cur.trim());
      cur = '';
      continue;
    }
    cur += c;
  }
  if (cur.trim() !== '') out.push(cur.trim());
  return out;
}

function stripComment(s: string): string {
  let quote = false;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "'" && s.slice(Math.max(0, i - 2), i).toLowerCase() !== 'af') quote = !quote;
    if (!quote && s[i] === ';') return s.slice(0, i);
  }
  return s;
}

const DIRECTIVES = new Set(['org', 'equ', 'defb', 'db', 'defw', 'dw', 'defs', 'ds', 'include', 'end', 'proc', 'endp']);

export function assembleZ80(files: ReadonlyMap<string, string>, main: string): Assembly {
  const lines: Line[] = [];
  const load = (file: string, depth: number): void => {
    const text = files.get(file);
    if (text === undefined) throw new AsmError(`no file "${file}"`);
    if (depth > 8) throw new AsmError(`INCLUDE nests too deep at "${file}"`);
    text.split(/\r?\n/).forEach((raw, i) => {
      const inc = /^\s*include\s+"?([^"\s;]+)"?/i.exec(stripComment(raw));
      if (inc) load(inc[1], depth + 1);
      else lines.push({ file, line: i + 1, text: raw });
    });
  };
  load(main, 0);

  const symbols = new Map<string, number>();
  const equs = new Map<string, { expr: string; scope: number }>();
  const values = new Map<string, number>(); // every EQU's value, from pass 2
  let entry: number | null = null;

  const run = (pass: 1 | 2, memory: Uint8Array, written: { lo: number; hi: number }): void => {
    let pc = 0;
    let scope = 0;
    let scopes = 0;
    let line: Line = lines[0];
    const fail = (why: string): never => { throw new AsmError(`${line.file}:${line.line}: ${why}`); };
    const local = (name: string, sc: number): string => (name.startsWith('_') && sc !== 0 ? `${name}@${sc}` : name);
    const resolving = new Set<string>();
    const lookup = (name: string, sc: number): number | null => {
      const key = local(name, sc);
      const v = symbols.get(key);
      if (v !== undefined) return v;
      const e = equs.get(key);
      if (e) {
        if (resolving.has(key)) fail(`"${name}" is defined in terms of itself`);
        resolving.add(key);
        const value = evaluate(e.expr, e.scope, 0, true);
        resolving.delete(key);
        return value;
      }
      return null;
    };
    // The value of an expression; in pass 1 an undefined name counts as 0 unless `must` is set.
    const evaluate = (src: string, sc: number, here: number, must = false): number => {
      const toks = src.match(/0x[0-9a-f]+|0b[01]+|[0-9][0-9a-f]*h\b|\d+|'(?:[^']|'')'|[A-Za-z_][\w.]*|\$|[-+*/%&|~()]|\S/gi) ?? [];
      let i = 0;
      const peek = (): string | undefined => toks[i];
      const primary = (): number => {
        const t = toks[i++];
        if (t === undefined) return fail(`the expression "${src}" ends early`);
        if (t === '(') {
          const v = or();
          if (toks[i++] !== ')') fail(`no ")" in "${src}"`);
          return v;
        }
        if (t === '-') return -primary();
        if (t === '+') return primary();
        if (t === '~') return ~primary();
        if (t === '$') return here;
        if (/^0x/i.test(t)) return parseInt(t.slice(2), 16);
        if (/^0b/i.test(t)) return parseInt(t.slice(2), 2);
        if (/^[0-9][0-9a-f]*h$/i.test(t)) return parseInt(t.slice(0, -1), 16);
        if (/^\d+$/.test(t)) return parseInt(t, 10);
        if (t.startsWith("'")) return t.charCodeAt(1);
        if (/^[A-Za-z_]/.test(t)) {
          const v = lookup(t, sc);
          if (v === null) return pass === 2 || must ? fail(`"${t}" is not defined`) : 0;
          return v;
        }
        return fail(`"${t}" in "${src}"`);
      };
      const mul = (): number => {
        let v = primary();
        for (let op = peek(); op === '*' || op === '/' || op === '%'; op = peek()) {
          i++;
          const r = primary();
          if (op !== '*' && r === 0) { if (pass === 2) fail(`division by 0 in "${src}"`); v = 0; continue; }
          v = op === '*' ? v * r : op === '/' ? Math.trunc(v / r) : v % r;
        }
        return v;
      };
      const add = (): number => {
        let v = mul();
        for (let op = peek(); op === '+' || op === '-'; op = peek()) { i++; v = op === '+' ? v + mul() : v - mul(); }
        return v;
      };
      const and = (): number => {
        let v = add();
        while (peek() === '&') { i++; v &= add(); }
        return v;
      };
      const or = (): number => {
        let v = and();
        while (peek() === '|') { i++; v |= and(); }
        return v;
      };
      const v = or();
      if (i !== toks.length) fail(`"${toks[i]}" after the expression "${src}"`);
      return v;
    };

    for (line of lines) {
      const text = stripComment(line.text);
      if (text.trim() === '') continue;
      let rest = text;
      let label: string | null = null;
      if (/^[A-Za-z_]/.test(text)) {
        const m = /^([A-Za-z_][\w.]*):?/.exec(text)!;
        if (!DIRECTIVES.has(m[1].toLowerCase()) || text[m[0].length - 1] === ':') {
          label = m[1];
          rest = text.slice(m[0].length);
        }
      }
      const stmt = /^\s*([A-Za-z]+)\s*(.*)$/s.exec(rest);
      const op = stmt ? stmt[1].toLowerCase() : '';
      const args = stmt ? stmt[2].trim() : '';
      if (op === 'proc') { scope = ++scopes; continue; }
      if (op === 'endp') { scope = 0; continue; }
      if (op === 'equ') {
        const key = local(label ?? fail('EQU has no label'), scope);
        if (pass === 1) {
          if (equs.has(key) || symbols.has(key)) fail(`"${label}" is defined twice`);
          equs.set(key, { expr: args, scope });
        } else {
          values.set(key, evaluate(args, scope, pc, true));
        }
        continue;
      }
      if (label !== null && pass === 1) {
        const key = local(label, scope);
        if (symbols.has(key) || equs.has(key)) fail(`"${label}" is defined twice`);
        symbols.set(key, pc);
      }
      if (!stmt || op === '') continue;
      if (op === 'org') { pc = evaluate(args, scope, pc, true) & 0xffff; continue; }
      if (op === 'end') {
        if (args !== '' && pass === 2) entry = evaluate(args, scope, pc, true);
        break;
      }
      const out: number[] = [];
      const emit = (...bytes: number[]): void => { out.push(...bytes); };
      const val = (expr: string): number => evaluate(expr, scope, pc);
      const byte = (expr: string): number => {
        const v = val(expr);
        if (pass === 2 && (v < -128 || v > 255)) fail(`${v} ("${expr}") does not fit in a byte`);
        return v & 0xff;
      };
      const word = (expr: string): [number, number] => {
        const v = val(expr);
        if (pass === 2 && (v < -32768 || v > 65535)) fail(`${v} ("${expr}") does not fit in a word`);
        return [v & 0xff, (v >> 8) & 0xff];
      };
      const disp = (o: { disp: string | null }): number => {
        if (o.disp === null) return 0;
        const v = val(o.disp);
        if (pass === 2 && (v < -128 || v > 127)) fail(`the displacement ${v} is out of range`);
        return v & 0xff;
      };
      const rel = (expr: string, size: number): number => {
        const d = val(expr) - (pc + size);
        if (pass === 2 && (d < -128 || d > 127)) fail(`the jump to "${expr}" is ${d} bytes away`);
        return d & 0xff;
      };

      if (op === 'defb' || op === 'db') {
        for (const a of splitOperands(args)) {
          if (/^'.*'$/s.test(a) && a.length !== 3) for (const ch of a.slice(1, -1).replace(/''/g, "'")) emit(ch.charCodeAt(0));
          else emit(byte(a));
        }
      } else if (op === 'defw' || op === 'dw') {
        for (const a of splitOperands(args)) emit(...word(a));
      } else if (op === 'defs' || op === 'ds') {
        const [n, fill] = splitOperands(args);
        const count = evaluate(n, scope, pc, true);
        for (let k = 0; k < count; k++) emit(fill === undefined ? 0 : byte(fill));
      } else if (op in IMPLIED) {
        if (args !== '') fail(`${op} takes no operands`);
        emit(...IMPLIED[op]);
      } else {
        encode(op, splitOperands(args).map(classify), emit, { byte, word, disp, rel, val, fail });
      }
      if (pass === 2) {
        for (let k = 0; k < out.length; k++) {
          const a = (pc + k) & 0xffff;
          memory[a] = out[k];
          written.lo = Math.min(written.lo, a);
          written.hi = Math.max(written.hi, a + 1);
        }
      }
      pc = (pc + out.length) & 0xffff;
    }
  };

  const memory = new Uint8Array(65536);
  const written = { lo: 65536, hi: 0 };
  run(1, memory, written);
  run(2, memory, written);
  const globals = new Map<string, number>();
  for (const [k, v] of [...symbols, ...values]) if (!k.includes('@')) globals.set(k, v);
  return { memory, start: written.lo, end: written.hi, symbols: globals, entry };
}

type Encoders = {
  byte(e: string): number;
  word(e: string): [number, number];
  disp(o: { disp: string | null }): number;
  rel(e: string, size: number): number;
  val(e: string): number;
  fail(why: string): never;
};

// The 8-bit operand forms of B C D E H L (HL) A, with IXH..IYL and (IX+d), (IY+d): their prefix, register code,
// and displacement bytes.
function reg8(o: Operand): { prefix: number | null; code: number; index: Operand & { k: 'mem_index' } | null } | null {
  if (o.k === 'r8') return { prefix: o.prefix, code: o.code, index: null };
  if (o.k === 'mem_hl') return { prefix: null, code: 6, index: null };
  if (o.k === 'mem_index') return { prefix: o.prefix, code: 6, index: o };
  return null;
}

const indexPrefix = (name: string): number | null => (name === 'ix' ? 0xdd : name === 'iy' ? 0xfd : null);

function encode(op: string, ops: Operand[], emit: (...b: number[]) => void, x: Encoders): void {
  const [a, b] = ops;
  const bad = (): never => x.fail(`${op} ${ops.map((o) => o.k).join(', ')} is not an instruction`);
  const cond = (o: Operand | undefined): number | null => {
    if (!o) return null;
    const name = o.k === 'r8' && o.code === 1 && o.prefix === null ? 'c' : o.k === 'imm' ? o.expr.toLowerCase() : null;
    return name !== null && name in CC ? CC[name] : null;
  };
  // An instruction on an 8-bit operand: prefix, opcode, then the displacement.
  const on8 = (r: NonNullable<ReturnType<typeof reg8>>, opcode: number, ...after: number[]): void => {
    if (r.prefix !== null) emit(r.prefix);
    emit(opcode);
    if (r.index) emit(x.disp(r.index));
    emit(...after);
  };
  const sizeOfRel = 2;

  switch (op) {
    case 'ld': {
      if (ops.length !== 2) bad();
      const ra = reg8(a);
      const rb = reg8(b);
      if (ra && rb) {
        if (ra.code === 6 && rb.code === 6) bad();
        if (ra.index && rb.prefix !== null) bad();
        if (rb.index && ra.prefix !== null) bad();
        if (ra.prefix !== null && rb.prefix !== null && ra.prefix !== rb.prefix) bad();
        const prefix = ra.prefix ?? rb.prefix;
        if (prefix !== null) emit(prefix);
        emit(0x40 + ra.code * 8 + rb.code);
        const index = ra.index ?? rb.index;
        if (index) emit(x.disp(index));
        return;
      }
      if (ra && b.k === 'imm') return on8(ra, 0x06 + ra.code * 8, x.byte(b.expr));
      if (a.k === 'r8' && a.code === 7 && a.prefix === null) {
        if (b.k === 'mem_rp' && b.name !== 'sp') return emit(b.name === 'bc' ? 0x0a : 0x1a);
        if (b.k === 'mem') return emit(0x3a, ...x.word(b.expr));
        if (b.k === 'special') return emit(0xed, b.name === 'i' ? 0x57 : 0x5f);
      }
      if (b.k === 'r8' && b.code === 7 && b.prefix === null) {
        if (a.k === 'mem_rp' && a.name !== 'sp') return emit(a.name === 'bc' ? 0x02 : 0x12);
        if (a.k === 'mem') return emit(0x32, ...x.word(a.expr));
        if (a.k === 'special') return emit(0xed, a.name === 'i' ? 0x47 : 0x4f);
      }
      if (a.k === 'rp' && a.name !== 'af') {
        const ip = indexPrefix(a.name);
        const p = ip !== null ? 2 : RP[a.name];
        if (b.k === 'imm') { if (ip !== null) emit(ip); return emit(0x01 + p * 16, ...x.word(b.expr)); }
        if (b.k === 'mem') {
          if (ip !== null) return emit(ip, 0x2a, ...x.word(b.expr));
          if (a.name === 'hl') return emit(0x2a, ...x.word(b.expr));
          return emit(0xed, 0x4b + p * 16, ...x.word(b.expr));
        }
        if (a.name === 'sp' && b.k === 'rp' && (b.name === 'hl' || indexPrefix(b.name) !== null)) {
          const bp = indexPrefix(b.name);
          if (bp !== null) emit(bp);
          return emit(0xf9);
        }
      }
      if (a.k === 'mem' && b.k === 'rp' && b.name !== 'af') {
        const ip = indexPrefix(b.name);
        if (ip !== null) return emit(ip, 0x22, ...x.word(a.expr));
        if (b.name === 'hl') return emit(0x22, ...x.word(a.expr));
        return emit(0xed, 0x43 + RP[b.name] * 16, ...x.word(a.expr));
      }
      return bad();
    }
    case 'push':
    case 'pop': {
      if (ops.length !== 1 || a.k !== 'rp' || a.name === 'sp') bad();
      const base = op === 'push' ? 0xc5 : 0xc1;
      const ip = indexPrefix((a as { name: string }).name);
      if (ip !== null) return emit(ip, base + 2 * 16);
      return emit(base + RP_AF[(a as { name: string }).name] * 16);
    }
    case 'ex': {
      if (a?.k === 'rp' && a.name === 'de' && b?.k === 'rp' && b.name === 'hl') return emit(0xeb);
      if (a?.k === 'rp' && a.name === 'af' && b?.k === 'af_alt') return emit(0x08);
      if (a?.k === 'mem_rp' && a.name === 'sp' && b?.k === 'rp') {
        const ip = indexPrefix(b.name);
        if (ip !== null) return emit(ip, 0xe3);
        if (b.name === 'hl') return emit(0xe3);
      }
      return bad();
    }
    case 'add': case 'adc': case 'sub': case 'sbc': case 'and': case 'xor': case 'or': case 'cp': {
      // 16-bit forms.
      if (ops.length === 2 && a.k === 'rp') {
        const ip = indexPrefix(a.name);
        if (b.k !== 'rp') bad();
        const bname = (b as { name: string }).name;
        const pcode = bname === a.name && (ip !== null || bname === 'hl') ? 2 : bname in RP && bname !== 'hl' ? RP[bname] : -1;
        if (pcode < 0) bad();
        if (op === 'add') { if (ip !== null) emit(ip); else if (a.name !== 'hl') bad(); return emit(0x09 + pcode * 16); }
        if ((op === 'adc' || op === 'sbc') && a.name === 'hl') return emit(0xed, (op === 'adc' ? 0x4a : 0x42) + pcode * 16);
        return bad();
      }
      const sel = ALU[op];
      let src = b;
      if (ops.length === 2) {
        if (!(a.k === 'r8' && a.code === 7 && a.prefix === null)) bad();
      } else if (ops.length === 1) src = a;
      else bad();
      const r = reg8(src);
      if (r) return on8(r, 0x80 + sel * 8 + r.code);
      if (src.k === 'imm') return emit(0xc6 + sel * 8, x.byte(src.expr));
      return bad();
    }
    case 'inc':
    case 'dec': {
      if (ops.length !== 1) bad();
      const r = reg8(a);
      if (r) return on8(r, (op === 'inc' ? 0x04 : 0x05) + r.code * 8);
      if (a.k === 'rp' && a.name !== 'af') {
        const ip = indexPrefix(a.name);
        if (ip !== null) emit(ip);
        return emit((op === 'inc' ? 0x03 : 0x0b) + (ip !== null ? 2 : RP[a.name]) * 16);
      }
      return bad();
    }
    case 'rlc': case 'rrc': case 'rl': case 'rr': case 'sla': case 'sra': case 'sll': case 'sl1': case 'srl': {
      const r = ops.length === 1 ? reg8(a) : null;
      if (!r) return bad();
      if (r.index) return emit(r.prefix!, 0xcb, x.disp(r.index), ROT[op] * 8 + 6);
      if (r.prefix !== null) bad();
      return emit(0xcb, ROT[op] * 8 + r.code);
    }
    case 'bit': case 'res': case 'set': {
      const r = ops.length === 2 ? reg8(b) : null;
      if (!r || a.k !== 'imm') return bad();
      const n = x.val((a as { expr: string }).expr);
      if (n < 0 || n > 7) x.fail(`bit ${n} is not 0 to 7`);
      if (r.index) return emit(r.prefix!, 0xcb, x.disp(r.index), BITOP[op] + n * 8 + 6);
      if (r.prefix !== null) bad();
      return emit(0xcb, BITOP[op] + n * 8 + r.code);
    }
    case 'jp': {
      if (ops.length === 1) {
        if (a.k === 'mem_hl') return emit(0xe9);
        if (a.k === 'mem_index' && a.disp === null) return emit(a.prefix, 0xe9);
        if (a.k === 'imm') return emit(0xc3, ...x.word(a.expr));
      }
      const c = cond(a);
      if (ops.length === 2 && c !== null && b.k === 'imm') return emit(0xc2 + c * 8, ...x.word(b.expr));
      return bad();
    }
    case 'jr': {
      if (ops.length === 1 && a.k === 'imm') return emit(0x18, x.rel(a.expr, sizeOfRel));
      const c = cond(a);
      if (ops.length === 2 && c !== null && c < 4 && b.k === 'imm') return emit(0x20 + c * 8, x.rel(b.expr, sizeOfRel));
      return bad();
    }
    case 'djnz': {
      if (ops.length === 1 && a.k === 'imm') return emit(0x10, x.rel(a.expr, sizeOfRel));
      return bad();
    }
    case 'call': {
      if (ops.length === 1 && a.k === 'imm') return emit(0xcd, ...x.word(a.expr));
      const c = cond(a);
      if (ops.length === 2 && c !== null && b.k === 'imm') return emit(0xc4 + c * 8, ...x.word(b.expr));
      return bad();
    }
    case 'ret': {
      if (ops.length === 0) return emit(0xc9);
      const c = cond(a);
      if (ops.length === 1 && c !== null) return emit(0xc0 + c * 8);
      return bad();
    }
    case 'rst': {
      const p = ops.length === 1 && a.k === 'imm' ? x.val(a.expr) : -1;
      if (p < 0 || p > 0x38 || p % 8 !== 0) x.fail(`RST ${p} is not 0, 8, ..., 0x38`);
      return emit(0xc7 + p);
    }
    case 'im': {
      const m = ops.length === 1 && a.k === 'imm' ? x.val(a.expr) : -1;
      if (m < 0 || m > 2) x.fail(`IM ${m} is not 0, 1 or 2`);
      return emit(0xed, [0x46, 0x56, 0x5e][m]);
    }
    case 'in': {
      if (ops.length === 2 && a.k === 'r8' && a.prefix === null) {
        if (b.k === 'mem_c') return emit(0xed, 0x40 + a.code * 8);
        if (b.k === 'mem' && a.code === 7) return emit(0xdb, x.byte(b.expr));
      }
      if (ops.length === 1 && a.k === 'mem_c') return emit(0xed, 0x70);
      if (ops.length === 2 && a.k === 'imm' && a.expr.toLowerCase() === 'f' && b.k === 'mem_c') return emit(0xed, 0x70);
      return bad();
    }
    case 'out': {
      if (ops.length === 2 && a.k === 'mem_c') {
        if (b.k === 'r8' && b.prefix === null) return emit(0xed, 0x41 + b.code * 8);
        if (b.k === 'imm' && x.val(b.expr) === 0) return emit(0xed, 0x71);
      }
      if (ops.length === 2 && a.k === 'mem' && b.k === 'r8' && b.code === 7 && b.prefix === null) return emit(0xd3, x.byte(a.expr));
      return bad();
    }
    default:
      x.fail(`"${op}" is not an instruction or directive`);
  }
}
