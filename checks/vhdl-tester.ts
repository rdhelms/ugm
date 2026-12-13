// An interpreter of the subset of VHDL in which testbench processes drive a chip's pins and assert what its pins and
// registers must show: for checks that rerun such a testbench on a description. A binding (Chip) connects the
// testbench's signals to the description: it is given the signals the testbench drives at each rising edge of the
// testbench's clock, and it resolves the value of a signal that the chip drives or shares (a bus or a port).
//
// The subset: a process's statements and the procedures declared in it, with signal parameters bound by name;
//   s <= v;  s(i) <= v;  s(h downto l) <= v;            v: "0101", X"5A", '1', (others => 'H'), a signal, or a
//                                                       slice of one, joined with &
//   wait for n ns;  wait for n us;  wait until rising_edge(clk);  wait; (the end of the process)
//   assert c report "..." severity ...;                 c: v = v, v /= v, joined with and / or, in parentheses;
//                                                       assert false (the end of the simulation) asserts nothing
//   if c then ... elsif c then ... else ... end if;  case v is when "..." => ... when others => ... end case;
//   for i in a to b loop ... end loop;                  i may index a signal: s(i)
//   write(...); writeline(...);                         text output: a write of a string that starts with "---"
//                                                       starts a new section of the result
// Signals hold std_logic characters ('0', '1', 'H', 'L', 'Z', 'X'); a comparison treats 'H' as '1' and 'L' as '0', and
// a 'Z' or 'X' equals nothing. The testbench's clock is `clock` signal of half-period `half` ns starting at '0' (as
// `clk_s <= not clk_s after 40 ns;` declares it), so its rising edges are at half, 3 half, 5 half, ... ns.

export type Bits = string; // std_logic characters, most significant first

export interface Chip {
  // One rising edge of the testbench's clock, with the signals the testbench drives as they are.
  edge(driven: Map<string, Bits>): void;
  // The resolved value of signal `name` as the testbench reads it, given what the testbench drives on it; null when
  // the chip has no part in it.
  resolve(name: string, driven: Map<string, Bits>): Bits | null;
  // Whether an assertion that reads these signals is checked; when it is not, it is not counted either. A binding
  // without it checks every assertion.
  judged?(reads: Read[]): boolean;
}

// A signal that a condition reads: its bits hi down to lo, or the whole signal (null).
export type Read = { name: string; hi: number | null; lo: number | null };

type Tok = { t: string; kind: 'id' | 'num' | 'str' | 'chr' | 'bits' | 'hex' | 'p' };

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  const re = /\s+|--[^\n]*|[A-Za-z][A-Za-z0-9_]*'\(|X"[0-9A-Fa-f_]*"|"[^"\n]*"|'.'|[A-Za-z][A-Za-z0-9_]*|\d+(?:\.\d+)?|<=|=>|\/=|>=|:=|[();,&=<>:.+\-*\/]/y;
  let at = 0;
  while (at < src.length) {
    re.lastIndex = at;
    const m = re.exec(src);
    if (!m) throw new Error(`VHDL: no token at "${src.slice(at, at + 30)}"`);
    at = re.lastIndex;
    const s = m[0];
    if (/^\s/.test(s) || s.startsWith('--')) continue;
    if (/^[A-Za-z][A-Za-z0-9_]*'\($/.test(s)) { out.push({ t: s.slice(0, -2).toLowerCase(), kind: 'id' }, { t: "'", kind: 'p' }, { t: '(', kind: 'p' }); continue; }
    if (/^X"/i.test(s)) out.push({ t: s.slice(2, -1).replace(/_/g, ''), kind: 'hex' });
    else if (s.startsWith('"')) out.push({ t: s.slice(1, -1), kind: /^[01HLZXU-]*$/.test(s.slice(1, -1)) ? 'bits' : 'str' });
    else if (s.startsWith("'")) out.push({ t: s[1], kind: 'chr' });
    else if (/^[A-Za-z]/.test(s)) out.push({ t: s.toLowerCase(), kind: 'id' });
    else if (/^\d/.test(s)) out.push({ t: s, kind: 'num' });
    else out.push({ t: s, kind: 'p' });
  }
  return out;
}

type Stmt =
  | { k: 'assign'; target: string; hi: Index | null; lo: Index | null; value: Expr }
  | { k: 'wait'; ns: number }
  | { k: 'edge' }
  | { k: 'assert'; cond: Cond; text: string }
  | { k: 'if'; arms: { cond: Cond | null; body: Stmt[] }[] }
  | { k: 'case'; value: Expr; arms: { choice: Bits | null; body: Stmt[] }[] }
  | { k: 'call'; name: string; args: string[] }
  | { k: 'for'; v: string; from: number; to: number; body: Stmt[] }
  | { k: 'section'; text: string }
  | { k: 'stop' }
  | { k: 'nothing' };
// An index: a number, or the name of a loop's variable.
type Index = number | string;
type Expr = { k: 'lit'; bits: Bits } | { k: 'others'; c: string } | { k: 'sig'; name: string; hi: Index | null; lo: Index | null } | { k: 'cat'; parts: Expr[] };
type Cond = { k: 'cmp'; op: '=' | '/='; a: Expr; b: Expr } | { k: 'and' | 'or'; a: Cond; b: Cond };
type Procedure = { params: string[]; body: Stmt[] };

class Parser {
  private at = 0;
  private toks: Tok[];
  constructor(toks: Tok[]) { this.toks = toks; }
  peek(k = 0): string { return this.toks[this.at + k]?.t ?? ''; }
  tok(): Tok {
    const t = this.toks[this.at++];
    if (!t) throw new Error('VHDL: the text ends early');
    return t;
  }
  expect(t: string): void {
    const got = this.tok();
    if (got.t !== t) throw new Error(`VHDL: "${t}" expected, "${got.t}" found near ${this.toks.slice(this.at - 3, this.at + 3).map((x) => x.t).join(' ')}`);
  }
  done(): boolean { return this.at >= this.toks.length; }
  skipTo(t: string): void { while (this.peek() !== t) this.tok(); }

  // Statements up to one of `ends` (not consumed).
  statements(ends: string[]): Stmt[] {
    const out: Stmt[] = [];
    while (!ends.includes(this.peek())) out.push(this.statement());
    return out;
  }

  statement(): Stmt {
    const t = this.peek();
    if (t === 'wait') {
      this.tok();
      if (this.peek() === ';') {
        // wait; (for ever): the process ends.
        this.tok();
        return { k: 'stop' };
      }
      if (this.peek() === 'for') {
        this.tok();
        const n = Number(this.tok().t);
        const unit = this.tok().t;
        this.expect(';');
        const scale: Record<string, number> = { fs: 1e-6, ps: 1e-3, ns: 1, us: 1000, ms: 1e6 };
        if (!(unit in scale)) throw new Error(`VHDL: a wait in ${unit}`);
        return { k: 'wait', ns: n * scale[unit] };
      }
      this.expect('until');
      this.expect('rising_edge');
      this.expect('(');
      this.tok();
      this.expect(')');
      this.expect(';');
      return { k: 'edge' };
    }
    if (t === 'assert') {
      this.tok();
      if (this.peek() === 'false') {
        // assert false: the testbench's way of ending the simulation, which asserts nothing.
        this.skipTo(';');
        this.tok();
        return { k: 'nothing' };
      }
      const cond = this.cond();
      let text = '';
      if (this.peek() === 'report') { this.tok(); text = this.tok().t; }
      if (this.peek() === 'severity') { this.tok(); this.tok(); }
      this.expect(';');
      return { k: 'assert', cond, text };
    }
    if (t === 'if') {
      const arms: { cond: Cond | null; body: Stmt[] }[] = [];
      this.tok();
      let cond: Cond | null = this.cond();
      this.expect('then');
      for (;;) {
        const body = this.statements(['elsif', 'else', 'end']);
        arms.push({ cond, body });
        const w = this.tok().t;
        if (w === 'elsif') { cond = this.cond(); this.expect('then'); continue; }
        if (w === 'else') { cond = null; continue; }
        this.expect('if');
        this.expect(';');
        return { k: 'if', arms };
      }
    }
    if (t === 'case') {
      this.tok();
      const value = this.expr();
      this.expect('is');
      const arms: { choice: Bits | null; body: Stmt[] }[] = [];
      while (this.peek() === 'when') {
        this.tok();
        const c = this.tok();
        this.expect('=>');
        arms.push({ choice: c.t === 'others' ? null : c.t, body: this.statements(['when', 'end']) });
      }
      this.expect('end');
      this.expect('case');
      this.expect(';');
      return { k: 'case', value, arms };
    }
    if (t === 'for') {
      this.tok();
      const v = this.tok().t;
      this.expect('in');
      const from = Number(this.tok().t);
      this.expect('to');
      const to = Number(this.tok().t);
      this.expect('loop');
      const body = this.statements(['end']);
      this.expect('end');
      this.expect('loop');
      this.expect(';');
      return { k: 'for', v, from, to, body };
    }
    if (t === 'write' || t === 'writeline') {
      this.tok();
      this.expect('(');
      let text = '';
      let depth = 1;
      while (depth > 0) {
        const x = this.tok();
        if (x.t === '(') depth++;
        if (x.t === ')') depth--;
        if (x.kind === 'str' && text === '') text = x.t;
      }
      this.expect(';');
      return t === 'write' && text.startsWith('---') ? { k: 'section', text: text.replace(/^-+\s*|\s*-+$/g, '') } : { k: 'nothing' };
    }
    const name = this.tok().t;
    if (this.peek() === ';') { this.tok(); return { k: 'call', name, args: [] }; }
    if (this.peek() === '(' && !this.isIndexedAssign()) {
      this.tok();
      const args: string[] = [];
      while (this.peek() !== ')') {
        args.push(this.tok().t);
        if (this.peek() === ',') this.tok();
      }
      this.tok();
      this.expect(';');
      return { k: 'call', name, args };
    }
    let hi: Index | null = null;
    let lo: Index | null = null;
    if (this.peek() === '(') { [hi, lo] = this.range(); }
    this.expect('<=');
    const value = this.expr();
    this.expect(';');
    return { k: 'assign', target: name, hi, lo, value };
  }

  private isIndexedAssign(): boolean {
    let k = 1;
    let depth = 1;
    while (depth > 0) {
      const t = this.peek(k++);
      if (t === '(') depth++;
      if (t === ')') depth--;
      if (t === '') return false;
    }
    return this.peek(k) === '<=';
  }

  private index(): Index {
    const t = this.tok();
    return t.kind === 'num' ? Number(t.t) : t.t;
  }

  private range(): [Index, Index] {
    this.expect('(');
    const hi = this.index();
    let lo = hi;
    if (this.peek() === 'downto') { this.tok(); lo = this.index(); }
    this.expect(')');
    return [hi, lo];
  }

  expr(): Expr {
    const parts = [this.atom()];
    while (this.peek() === '&') { this.tok(); parts.push(this.atom()); }
    return parts.length === 1 ? parts[0] : { k: 'cat', parts };
  }

  private atom(): Expr {
    const t = this.tok();
    if (t.kind === 'bits') return { k: 'lit', bits: t.t };
    if (t.kind === 'hex') return { k: 'lit', bits: [...t.t].map((h) => parseInt(h, 16).toString(2).padStart(4, '0')).join('') };
    if (t.kind === 'chr') return { k: 'lit', bits: t.t };
    if (t.t === '(') {
      if (this.peek() === 'others') {
        this.tok();
        this.expect('=>');
        const c = this.tok().t;
        this.expect(')');
        return { k: 'others', c };
      }
      const e = this.expr();
      this.expect(')');
      return e;
    }
    if (t.kind === 'id') {
      if (this.peek() === '(') { const [hi, lo] = this.range(); return { k: 'sig', name: t.t, hi, lo }; }
      return { k: 'sig', name: t.t, hi: null, lo: null };
    }
    throw new Error(`VHDL: "${t.t}" in an expression`);
  }

  cond(): Cond {
    let a = this.condAtom();
    while (this.peek() === 'and' || this.peek() === 'or') {
      const k = this.tok().t as 'and' | 'or';
      a = { k, a, b: this.condAtom() };
    }
    return a;
  }

  private condAtom(): Cond {
    if (this.peek() === '(' && this.parenIsCond()) {
      this.tok();
      const c = this.cond();
      this.expect(')');
      return c;
    }
    const a = this.expr();
    const op = this.tok().t;
    if (op !== '=' && op !== '/=') throw new Error(`VHDL: "${op}" in a condition`);
    return { k: 'cmp', op, a, b: this.expr() };
  }

  // Whether the parenthesis at the cursor holds a condition (it has a comparison at its own depth).
  private parenIsCond(): boolean {
    let k = 1;
    let depth = 1;
    while (depth > 0) {
      const t = this.peek(k++);
      if (t === '(') depth++;
      else if (t === ')') depth--;
      else if (depth === 1 && (t === '=' || t === '/=')) return true;
      else if (t === '') return false;
    }
    return false;
  }
}

// The procedures declared in the process, and the statements of the process's body.
export function parseProcess(source: string): { procedures: Map<string, Procedure>; body: Stmt[]; widths: Map<string, number> } {
  // The width of each signal and port the file declares (std_logic_vector (h downto l), or std_logic).
  const widths = new Map<string, number>();
  const text = source.replace(/--[^\n]*/g, '');
  for (const m of text.matchAll(/([A-Za-z][\w, ]*?)\s*:\s*(?:in|out|inout|buffer)?\s*std_logic_vector\s*\(\s*(\d+)\s+downto\s+(\d+)\s*\)/gi)) {
    for (const name of m[1].split(',')) widths.set(name.trim().toLowerCase(), Number(m[2]) - Number(m[3]) + 1);
  }
  for (const m of text.matchAll(/([A-Za-z][\w, ]*?)\s*:\s*(?:in|out|inout|buffer)?\s*std_logic\b(?!_)/gi)) {
    for (const name of m[1].split(',')) widths.set(name.trim().toLowerCase(), 1);
  }
  const toks = tokenize(source);
  const start = toks.findIndex((t, i) => t.t === 'process' && toks[i - 1]?.t !== 'end' && toks[i + 1]?.t !== '(');
  if (start < 0) throw new Error('VHDL: no process');
  const p = new Parser(toks.slice(start + 1));
  const procedures = new Map<string, Procedure>();
  for (;;) {
    const t = p.peek();
    if (t === 'begin') { p.tok(); break; }
    if (t === 'procedure') {
      p.tok();
      const name = p.tok().t;
      const params: string[] = [];
      if (p.peek() === '(') {
        p.tok();
        let depth = 1;
        let fresh = true;
        while (depth > 0) {
          const x = p.tok();
          if (x.t === '(') depth++;
          else if (x.t === ')') depth--;
          else if (x.t === ';' && depth === 1) fresh = true;
          else if (fresh && x.kind === 'id' && !['signal', 'variable', 'constant', 'file'].includes(x.t)) { params.push(x.t); fresh = false; }
        }
      }
      p.expect('is');
      p.skipTo('begin');
      p.tok();
      const body = p.statements(['end']);
      p.expect('end');
      if (p.peek() === name) p.tok();
      p.expect(';');
      procedures.set(name, { params, body });
      continue;
    }
    p.skipTo(';');
    p.tok();
  }
  const body = p.statements(['end']);
  return { procedures, body, widths };
}

const STOP = Symbol('the process ends');

export type Section = { id: string; passed: number; total: number; failures: string[] };

// Runs the process's body on the chip. The result has one section for each section header the process writes, and one
// for the statements before the first header; a section that asserts nothing judges nothing and is left out.
export function runProcess(parsed: { procedures: Map<string, Procedure>; body: Stmt[]; widths: Map<string, number> }, chip: Chip, half: number): Section[] {
  const sections: Section[] = [{ id: '0 (before the first section)', passed: 0, total: 0, failures: [] }];
  const driven = new Map<string, Bits>();
  let now = 0; // ns
  let nextEdge = half;

  const advanceTo = (t: number): void => {
    while (nextEdge <= t) {
      now = nextEdge;
      chip.edge(driven);
      nextEdge += 2 * half;
    }
    now = t;
  };

  const read = (name: string): Bits => {
    const r = chip.resolve(name, driven);
    if (r !== null) return r;
    const v = driven.get(name);
    if (v === undefined) throw new Error(`VHDL: the signal ${name} has no value`);
    return v;
  };

  const vars = new Map<string, number>(); // the loops' variables
  const at = (i: Index): number => {
    if (typeof i === 'number') return i;
    const v = vars.get(i);
    if (v === undefined) throw new Error(`VHDL: the index ${i} has no value`);
    return v;
  };
  const slice = (bits: Bits, hi: Index | null, lo: Index | null): Bits => {
    if (hi === null) return bits;
    const w = bits.length;
    return bits.slice(w - 1 - at(hi), w - at(lo!));
  };

  const value = (e: Expr, width: number, bind: Map<string, string>): Bits => {
    switch (e.k) {
      case 'lit': return e.bits;
      case 'others': return e.c.repeat(width);
      case 'sig': return slice(read(bind.get(e.name) ?? e.name), e.hi, e.lo);
      case 'cat': return e.parts.map((p) => value(p, 0, bind)).join('');
    }
  };

  const reads = (c: Cond, bind: Map<string, string>): Read[] => {
    const of = (e: Expr): Read[] => e.k === 'sig'
      ? [{ name: bind.get(e.name) ?? e.name, hi: e.hi === null ? null : at(e.hi), lo: e.lo === null ? null : at(e.lo) }]
      : e.k === 'cat' ? e.parts.flatMap(of) : [];
    return c.k === 'cmp' ? [...of(c.a), ...of(c.b)] : [...reads(c.a, bind), ...reads(c.b, bind)];
  };

  const strong = (c: string): string => (c === 'H' ? '1' : c === 'L' ? '0' : c);
  const equal = (a: Bits, b: Bits): boolean => a.length === b.length && [...a].every((c, i) => {
    const x = strong(c);
    const y = strong(b[i]);
    return (x === '0' || x === '1') && x === y;
  });

  const test = (c: Cond, bind: Map<string, string>): boolean => {
    if (c.k !== 'cmp') return c.k === 'and' ? test(c.a, bind) && test(c.b, bind) : test(c.a, bind) || test(c.b, bind);
    const a = value(c.a, 0, bind);
    const b = value(c.b, a.length, bind);
    return c.op === '=' ? equal(a, b) : !equal(a, b);
  };

  const exec = (stmts: Stmt[], bind: Map<string, string>): void => {
    for (const s of stmts) {
      switch (s.k) {
        case 'nothing': break;
        case 'stop': throw STOP;
        case 'section': sections.push({ id: `${sections.length} ${s.text}`, passed: 0, total: 0, failures: [] }); break;
        case 'wait': advanceTo(now + s.ns); break;
        case 'edge': advanceTo(nextEdge); break;
        case 'assign': {
          const target = bind.get(s.target) ?? s.target;
          const old = driven.get(target);
          if (s.hi === null) {
            const width = parsed.widths.get(target) ?? old?.length ?? 0;
            driven.set(target, value(s.value, width, bind));
          } else {
            if (old === undefined) throw new Error(`VHDL: a part of ${target}, which has no value`);
            const w = old.length;
            const [hi, lo] = [at(s.hi), at(s.lo!)];
            const v = value(s.value, hi - lo + 1, bind);
            driven.set(target, old.slice(0, w - 1 - hi) + v + old.slice(w - lo));
          }
          break;
        }
        case 'assert': {
          if (chip.judged && !chip.judged(reads(s.cond, bind))) break;
          const sec = sections[sections.length - 1];
          sec.total++;
          if (test(s.cond, bind)) sec.passed++;
          else sec.failures.push(`at ${now} ns: ${s.text}`);
          break;
        }
        case 'if': {
          const arm = s.arms.find((a) => a.cond === null || test(a.cond, bind));
          if (arm) exec(arm.body, bind);
          break;
        }
        case 'case': {
          const v = value(s.value, 0, bind);
          const arm = s.arms.find((a) => a.choice === null || equal(v, a.choice));
          if (arm) exec(arm.body, bind);
          break;
        }
        case 'for': {
          for (let i = s.from; i <= s.to; i++) {
            vars.set(s.v, i);
            exec(s.body, bind);
          }
          vars.delete(s.v);
          break;
        }
        case 'call': {
          const p = parsed.procedures.get(s.name);
          if (!p) throw new Error(`VHDL: no procedure ${s.name}`);
          if (p.params.length !== s.args.length) throw new Error(`VHDL: ${s.name} takes ${p.params.length} arguments`);
          const inner = new Map(bind);
          p.params.forEach((name, i) => inner.set(name, bind.get(s.args[i]) ?? s.args[i]));
          exec(p.body, inner);
          break;
        }
      }
    }
  };

  try {
    exec(parsed.body, new Map());
  } catch (e) {
    if (e !== STOP) throw e;
  }
  return sections.filter((s) => s.total > 0);
}
