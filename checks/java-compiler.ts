// A compiler of UGM's own for the programming language Java, as it was before generics: it makes class files (The Java Virtual
// Machine Specification, chapter 4) of version 49, which every Java since 2004 runs. The class library of UGM's Java machine
// (checks/java-library.ts), its test programs and its own game are compiled with it, so nothing here needs a Java kit.
//
// Left out of the language: classes within classes, generics, `assert`, `for` over a collection that is no array, annotations but @At, and most of
// what a compiler refuses: a program that Java does not allow may be compiled here, and what it then does is not said.
// `@At(N) native` gives a method of the library the number by which the machine's description knows it, in an attribute "At".

import { parameters, readClass, type ClassInfo, type Member } from './class-files.ts';

export type ClassFile = { name: string; bytes: Uint8Array }; // name: with "/" between its parts, as class files write it

// ----- words --------------------------------------------------------------------------------------------------------

type Token = { k: 'name' | 'word' | 'op' | 'int' | 'long' | 'float' | 'double' | 'char' | 'string' | 'end'; s: string; n: bigint; d: number; line: number };

const WORDS = new Set(('abstract boolean break byte case catch char class continue default do double else extends final finally float for if implements '
  + 'import instanceof int interface long native new package private protected public return short static super switch synchronized this throw '
  + 'throws transient try void volatile while true false null strictfp').split(' '));
const OPS = ['>>>=', '<<=', '>>=', '>>>', '==', '!=', '<=', '>=', '&&', '||', '++', '--', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<', '>>',
  '(', ')', '{', '}', '[', ']', ';', ',', '.', '=', '<', '>', '!', '~', '?', ':', '+', '-', '*', '/', '&', '|', '^', '%', '@'];
const ESCAPES: Record<string, number> = { b: 8, t: 9, n: 10, f: 12, r: 13, '"': 34, "'": 39, '\\': 92 };

export class JavaError extends Error {}

function tokens(text: string, file: string): Token[] {
  const out: Token[] = [];
  let at = 0;
  let line = 1;
  const fail = (what: string): never => { throw new JavaError(`${file}:${line}: ${what}`); };
  const add = (k: Token['k'], s: string, n = 0n, d = 0): void => { out.push({ k, s, n, d, line }); };
  const character = (): number => {
    const c = text.charCodeAt(at++);
    if (c !== 92) return c;
    const e = text[at++];
    if (e === 'u') { at += 4; return parseInt(text.slice(at - 4, at), 16); }
    if (e >= '0' && e <= '7') {
      const m = /^([0-3][0-7]{0,2}|[4-7][0-7]?)/.exec(text.slice(at - 1, at + 2))![0];
      at += m.length - 1;
      return parseInt(m, 8);
    }
    return ESCAPES[e] ?? fail(`no such escape: \\${e}`);
  };
  while (at < text.length) {
    const c = text[at];
    if (c === '\n') { line++; at++; continue; }
    if (c <= ' ') { at++; continue; }
    if (c === '/' && text[at + 1] === '/') { while (at < text.length && text[at] !== '\n') at++; continue; }
    if (c === '/' && text[at + 1] === '*') {
      const end = text.indexOf('*/', at + 2);
      line += text.slice(at, end).split('\n').length - 1;
      at = end + 2;
      continue;
    }
    if (/[A-Za-z_$]/.test(c)) {
      const s = /^[A-Za-z_$0-9]+/.exec(text.slice(at, at + 200))![0];
      at += s.length;
      add(WORDS.has(s) ? 'word' : 'name', s);
      continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(text[at + 1] ?? ''))) {
      const rest = text.slice(at, at + 80);
      const whole = /^(0[xX][0-9a-fA-F]+|[0-9]+)[lL]?/.exec(rest)?.[0] ?? '';
      const real = /^([0-9]+\.[0-9]*([eE][-+]?[0-9]+)?|\.[0-9]+([eE][-+]?[0-9]+)?|[0-9]+[eE][-+]?[0-9]+|[0-9]+(?=[fFdD]))[fFdD]?/.exec(rest)?.[0] ?? '';
      if (real.length > whole.length || (real !== '' && !/^0[xX]/.test(whole))) {
        at += real.length;
        add(/[fF]$/.test(real) ? 'float' : 'double', real, 0n, Number(real.replace(/[fFdD]$/, '')));
      } else {
        at += whole.length;
        const digits = whole.replace(/[lL]$/, '');
        add(/[lL]$/.test(whole) ? 'long' : 'int', whole, BigInt(/^0[0-7]+$/.test(digits) ? `0o${digits.slice(1)}` : digits));
      }
      continue;
    }
    if (c === "'") {
      at++;
      const n = character();
      if (text[at++] !== "'") fail('a character ends with \'');
      add('char', '', BigInt(n));
      continue;
    }
    if (c === '"') {
      at++;
      let s = '';
      while (text[at] !== '"') { if (at >= text.length || text[at] === '\n') fail('a text ends with "'); s += String.fromCharCode(character()); }
      at++;
      add('string', s);
      continue;
    }
    const op = OPS.find((o) => text.startsWith(o, at)) ?? fail(`what is ${c}?`);
    at += op.length;
    add('op', op);
  }
  add('end', '');
  return out;
}

// ----- the tree -----------------------------------------------------------------------------------------------------

// Types are written as descriptors (JVM specification 4.3.2), a class's with the name as the source has it until `Program` finds it;
// and N is the type of null.
type Type = string;
type Expr = { line: number } & (
  | { k: 'lit'; type: Type; v: bigint | number | string | null }
  | { k: 'name'; name: string }
  | { k: 'field'; of: Expr; name: string }
  | { k: 'call'; of: Expr | null; name: string; args: Expr[]; up: boolean } // up: super.name()
  | { k: 'this' }
  | { k: 'new'; type: Type; args: Expr[] }
  | { k: 'array'; type: Type; sizes: Expr[]; init: Expr | null } // type: the array's
  | { k: 'items'; items: Expr[] }
  | { k: 'index'; of: Expr; at: Expr }
  | { k: 'unary'; op: string; e: Expr }
  | { k: 'step'; op: string; e: Expr; before: boolean }
  | { k: 'binary'; op: string; l: Expr; r: Expr }
  | { k: 'assign'; op: string; to: Expr; e: Expr }
  | { k: 'choice'; c: Expr; t: Expr; f: Expr }
  | { k: 'cast'; type: Type; e: Expr }
  | { k: 'is'; e: Expr; type: Type }
  | { k: 'class'; type: Type });
type Stmt = { line: number } & (
  | { k: 'block'; body: Stmt[] }
  | { k: 'local'; type: Type; name: string; init: Expr | null }
  | { k: 'expr'; e: Expr }
  | { k: 'if'; c: Expr; t: Stmt; f: Stmt | null }
  | { k: 'loop'; first: Stmt[]; c: Expr | null; next: Stmt[]; body: Stmt; atEnd: boolean }
  | { k: 'each'; type: Type; name: string; of: Expr; body: Stmt }
  | { k: 'switch'; e: Expr; arms: { labels: (Expr | null)[]; body: Stmt[] }[] }
  | { k: 'break' | 'continue'; label: string }
  | { k: 'label'; label: string; body: Stmt }
  | { k: 'return'; e: Expr | null }
  | { k: 'throw'; e: Expr }
  | { k: 'try'; body: Stmt; catches: { type: Type; name: string; body: Stmt }[]; last: Stmt | null }
  | { k: 'sync'; e: Expr; body: Stmt });

const PUBLIC = 1, STATIC = 8, FINAL = 16, SYNCHRONIZED = 32, NATIVE = 256, INTERFACE = 512, ABSTRACT = 1024;
const FLAGS: Record<string, number> = { public: PUBLIC, private: 2, protected: 4, static: STATIC, final: FINAL, synchronized: SYNCHRONIZED, volatile: 64, transient: 128, native: NATIVE, abstract: ABSTRACT, strictfp: 0 };

type Field = { name: string; type: Type; flags: number; init: Expr | null; line: number; value?: bigint | number | string | null; busy?: boolean };
type Method = { name: string; params: { name: string; type: Type }[]; type: Type; flags: number; throws: Type[]; body: Stmt | null; at: number; line: number };
type Class = { file: string; name: string; flags: number; up: Type | null; interfaces: Type[]; fields: Field[]; methods: Method[]; first: Stmt[]; each: Stmt[]; pack: string; imports: string[]; line: number };

const PRIMITIVE: Record<string, Type> = { boolean: 'Z', byte: 'B', char: 'C', short: 'S', int: 'I', long: 'J', float: 'F', double: 'D', void: 'V' };

class Parser {
  private at = 0;
  private readonly file: string;
  private readonly all: Token[];
  private pack = '';
  private readonly imports: string[] = [];
  readonly classes: Class[] = [];

  constructor(text: string, file: string) {
    this.file = file;
    this.all = tokens(text, file);
    if (this.take('package')) { this.pack = this.dotted(); this.need(';'); }
    while (this.take('import')) {
      let name = this.dotted();
      if (this.take('.')) { this.need('*'); name += '/*'; }
      this.imports.push(name);
      this.need(';');
    }
    while (this.t.k !== 'end') this.classes.push(this.classLike());
  }
  private get t(): Token { return this.all[this.at]; }
  private look(n: number): Token { return this.all[Math.min(this.at + n, this.all.length - 1)]; }
  private fail(what: string): never { throw new JavaError(`${this.file}:${this.t.line}: ${what}, before "${this.t.s}"`); }
  private is(s: string): boolean { return (this.t.k === 'op' || this.t.k === 'word') && this.t.s === s; }
  private take(s: string): boolean { if (!this.is(s)) return false; this.at++; return true; }
  private need(s: string): void { if (!this.take(s)) this.fail(`"${s}" is missing`); }
  private name(): string { if (this.t.k !== 'name') this.fail('a name is missing'); return this.all[this.at++].s; }
  private dotted(): string {
    let s = this.name();
    while (this.is('.') && this.look(1).k === 'name') { this.at++; s += `/${this.name()}`; }
    return s;
  }
  private brackets(): string { let s = ''; while (this.is('[') && this.look(1).s === ']') { this.at += 2; s += '['; } return s; }
  private plainType(): Type { // without the brackets
    const p = this.t.k === 'word' ? PRIMITIVE[this.t.s] : undefined;
    if (p) { this.at++; return p; }
    return `L${this.dotted()};`;
  }
  private type(): Type { const t = this.plainType(); return this.brackets() + t; }
  private marks(): { flags: number; at: number } {
    let flags = 0;
    let at = 0;
    for (;;) {
      if (this.take('@')) {
        const what = this.name();
        if (what !== 'At') this.fail(`no such annotation: ${what}`);
        this.need('(');
        at = Number(this.t.n);
        this.at++;
        this.need(')');
        continue;
      }
      const f = this.t.k === 'word' ? FLAGS[this.t.s] : undefined;
      if (f === undefined || (this.t.s === 'synchronized' && this.look(1).s === '(')) return { flags, at };
      flags |= f;
      this.at++;
    }
  }

  private classLike(): Class {
    const { flags } = this.marks();
    const line = this.t.line;
    const isInterface = this.take('interface');
    if (!isInterface) this.need('class');
    const name = this.name();
    const c: Class = { file: this.file, name: this.pack ? `${this.pack}/${name}` : name, flags: flags | (isInterface ? INTERFACE | ABSTRACT : 32), up: null, interfaces: [], fields: [], methods: [], first: [], each: [], pack: this.pack, imports: this.imports, line };
    if (this.take('extends')) {
      if (isInterface) do c.interfaces.push(this.type()); while (this.take(','));
      else c.up = this.type();
    }
    if (this.take('implements')) do c.interfaces.push(this.type()); while (this.take(','));
    this.need('{');
    while (!this.take('}')) this.member(c, name, isInterface);
    return c;
  }
  private member(c: Class, name: string, isInterface: boolean): void {
    if (this.take(';')) return;
    const line = this.t.line;
    if (this.is('static') && this.look(1).s === '{') { this.at++; c.first.push(this.block()); return; }
    if (this.is('{')) { c.each.push(this.block()); return; }
    const { flags, at } = this.marks();
    if (this.t.k === 'name' && this.t.s === name && this.look(1).s === '(') {
      this.at++;
      c.methods.push(this.method('<init>', 'V', flags, at, line));
      return;
    }
    const base = this.plainType();
    const type = this.brackets() + base;
    const first = this.name();
    if (this.is('(')) { c.methods.push(this.method(first, type, isInterface ? flags | PUBLIC | ABSTRACT : flags, at, line)); return; }
    let n = first;
    for (;;) {
      const t = this.brackets() + type;
      const init = this.take('=') ? this.initial(t) : null;
      const f: Field = { name: n, type: t, flags: isInterface ? flags | PUBLIC | STATIC | FINAL : flags, init, line };
      c.fields.push(f);
      if (init) {
        const to: Expr = f.flags & STATIC ? { k: 'name', name: n, line } : { k: 'field', of: { k: 'this', line }, name: n, line };
        (f.flags & STATIC ? c.first : c.each).push({ k: 'expr', line, e: { k: 'assign', op: '=', to, e: init, line } });
      }
      if (!this.take(',')) break;
      n = this.name();
    }
    this.need(';');
  }
  private method(name: string, type: Type, flags: number, at: number, line: number): Method {
    const params: Method['params'] = [];
    this.need('(');
    if (!this.is(')')) do {
      this.take('final');
      const t = this.type();
      const n = this.name();
      params.push({ name: n, type: this.brackets() + t });
    } while (this.take(','));
    this.need(')');
    const throws: Type[] = [];
    if (this.take('throws')) do throws.push(this.type()); while (this.take(','));
    const body = this.is('{') ? this.block() : (this.need(';'), null);
    return { name, params, type, flags, throws, body, at, line };
  }

  private block(): Stmt {
    const line = this.t.line;
    this.need('{');
    const body: Stmt[] = [];
    while (!this.take('}')) this.statement(body);
    return { k: 'block', body, line };
  }
  private one(): Stmt { // a statement that stands alone
    const line = this.t.line;
    const body: Stmt[] = [];
    this.statement(body);
    return body.length === 1 && body[0].k !== 'local' ? body[0] : { k: 'block', body, line };
  }
  // Whether a declaration of a local comes next: a type, then a name.
  private declares(): boolean {
    if (this.t.k === 'word') return this.t.s in PRIMITIVE;
    if (this.t.k !== 'name') return false;
    let n = 1;
    while (this.look(n).s === '.' && this.look(n + 1).k === 'name') n += 2;
    while (this.look(n).s === '[' && this.look(n + 1).s === ']') n += 2;
    return this.look(n).k === 'name';
  }
  private locals(out: Stmt[]): void {
    const type = this.type();
    do {
      const line = this.t.line;
      const name = this.name();
      const t = this.brackets() + type;
      out.push({ k: 'local', type: t, name, init: this.take('=') ? this.initial(t) : null, line });
    } while (this.take(','));
  }
  private statement(out: Stmt[]): void {
    const line = this.t.line;
    if (this.is('{')) { out.push(this.block()); return; }
    if (this.take(';')) return;
    if (this.take('final')) { this.locals(out); this.need(';'); return; }
    if (this.declares()) { this.locals(out); this.need(';'); return; }
    if (this.t.k === 'name' && this.look(1).s === ':') {
      const label = this.name();
      this.at++;
      out.push({ k: 'label', label, body: this.one(), line });
      return;
    }
    if (this.take('if')) {
      const c = this.inParens();
      const t = this.one();
      out.push({ k: 'if', c, t, f: this.take('else') ? this.one() : null, line });
    } else if (this.take('while')) {
      const c = this.inParens();
      out.push({ k: 'loop', first: [], c, next: [], body: this.one(), atEnd: false, line });
    } else if (this.take('do')) {
      const body = this.one();
      this.need('while');
      const c = this.inParens();
      this.need(';');
      out.push({ k: 'loop', first: [], c, next: [], body, atEnd: true, line });
    } else if (this.take('for')) {
      this.need('(');
      if (this.declares()) {
        const from = this.at;
        const type = this.type();
        const name = this.name();
        if (this.take(':')) {
          const of = this.expr();
          this.need(')');
          out.push({ k: 'each', type, name, of, body: this.one(), line });
          return;
        }
        this.at = from;
      }
      const first: Stmt[] = [];
      if (!this.is(';')) { if (this.declares()) this.locals(first); else this.list(first); }
      this.need(';');
      const c = this.is(';') ? null : this.expr();
      this.need(';');
      const next: Stmt[] = [];
      if (!this.is(')')) this.list(next);
      this.need(')');
      out.push({ k: 'loop', first, c, next, body: this.one(), atEnd: false, line });
    } else if (this.take('switch')) {
      const e = this.inParens();
      this.need('{');
      const arms: { labels: (Expr | null)[]; body: Stmt[] }[] = [];
      while (!this.take('}')) {
        const labels: (Expr | null)[] = [];
        while (this.is('case') || this.is('default')) {
          if (this.take('default')) labels.push(null); else { this.at++; labels.push(this.choice()); }
          this.need(':');
        }
        const body: Stmt[] = [];
        while (!this.is('case') && !this.is('default') && !this.is('}')) this.statement(body);
        arms.push({ labels, body });
      }
      out.push({ k: 'switch', e, arms, line });
    } else if (this.is('break') || this.is('continue')) {
      const k = this.all[this.at++].s as 'break' | 'continue';
      const label = this.t.k === 'name' ? this.name() : '';
      this.need(';');
      out.push({ k, label, line });
    } else if (this.take('return')) {
      const e = this.is(';') ? null : this.expr();
      this.need(';');
      out.push({ k: 'return', e, line });
    } else if (this.take('throw')) {
      const e = this.expr();
      this.need(';');
      out.push({ k: 'throw', e, line });
    } else if (this.take('synchronized')) {
      const e = this.inParens();
      out.push({ k: 'sync', e, body: this.block(), line });
    } else if (this.take('try')) {
      const body = this.block();
      const catches: { type: Type; name: string; body: Stmt }[] = [];
      while (this.take('catch')) {
        this.need('(');
        const type = this.type();
        const name = this.name();
        this.need(')');
        catches.push({ type, name, body: this.block() });
      }
      out.push({ k: 'try', body, catches, last: this.take('finally') ? this.block() : null, line });
    } else {
      out.push({ k: 'expr', e: this.expr(), line });
      this.need(';');
    }
  }
  private list(out: Stmt[]): void { do out.push({ k: 'expr', line: this.t.line, e: this.expr() }); while (this.take(',')); }
  private inParens(): Expr { this.need('('); const e = this.expr(); this.need(')'); return e; }

  private initial(type: Type): Expr { return this.is('{') ? { k: 'array', type, sizes: [], init: this.items(type), line: this.t.line } : this.expr(); }
  private items(type: Type): Expr {
    const line = this.t.line;
    this.need('{');
    const items: Expr[] = [];
    while (!this.take('}')) {
      items.push(this.initial(type.slice(1)));
      if (!this.take(',') && !this.is('}')) this.fail('"," is missing');
    }
    return { k: 'items', items, line };
  }
  private expr(): Expr {
    const l = this.choice();
    const line = this.t.line;
    if (this.t.k === 'op' && /^(=|\+=|-=|\*=|\/=|%=|&=|\|=|\^=|<<=|>>=|>>>=)$/.test(this.t.s)) {
      const op = this.all[this.at++].s;
      return { k: 'assign', op, to: l, e: this.expr(), line };
    }
    return l;
  }
  private choice(): Expr {
    const c = this.binary(0);
    const line = this.t.line;
    if (!this.take('?')) return c;
    const t = this.expr();
    this.need(':');
    return { k: 'choice', c, t, f: this.choice(), line };
  }
  private static readonly LEVELS = [['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '>', '<=', '>=', 'instanceof'], ['<<', '>>', '>>>'], ['+', '-'], ['*', '/', '%']];
  private binary(level: number): Expr {
    if (level === Parser.LEVELS.length) return this.unary();
    let l = this.binary(level + 1);
    while ((this.t.k === 'op' || this.t.k === 'word') && Parser.LEVELS[level].includes(this.t.s)) {
      const { line, s: op } = this.all[this.at++];
      l = op === 'instanceof' ? { k: 'is', e: l, type: this.type(), line } : { k: 'binary', op, l, r: this.binary(level + 1), line };
    }
    return l;
  }
  private unary(): Expr {
    const { k, line, s: op } = this.t;
    if (k === 'op' && ['+', '-', '!', '~'].includes(op)) {
      this.at++;
      const t = this.t;
      if (op === '-' && (t.k === 'int' || t.k === 'long')) { // the least number has no positive counterpart
        this.all[this.at] = { ...t, n: -t.n };
        return this.unary();
      }
      return { k: 'unary', op, e: this.unary(), line };
    }
    if (k === 'op' && (op === '++' || op === '--')) { this.at++; return { k: 'step', op, e: this.unary(), before: true, line }; }
    if (this.is('(')) {
      const p = this.look(1).k === 'word' && this.look(1).s in PRIMITIVE;
      let n = 1;
      if (this.look(1).k === 'name') { n = 2; while (this.look(n).s === '.' && this.look(n + 1).k === 'name') n += 2; } else if (p) n = 2;
      while (n > 1 && this.look(n).s === '[' && this.look(n + 1).s === ']') n += 2;
      const after = this.look(n + 1);
      if (n > 1 && this.look(n).s === ')' && this.look(n).k === 'op' && (p || ['name', 'int', 'long', 'float', 'double', 'char', 'string'].includes(after.k) || (after.k === 'op' && ['(', '!', '~'].includes(after.s)) || (after.k === 'word' && ['this', 'super', 'new', 'null', 'true', 'false'].includes(after.s)))) {
        this.at++;
        const type = this.type();
        this.need(')');
        return { k: 'cast', type, e: this.unary(), line };
      }
    }
    return this.postfix();
  }
  private args(): Expr[] {
    this.need('(');
    const out: Expr[] = [];
    if (!this.is(')')) do out.push(this.expr()); while (this.take(','));
    this.need(')');
    return out;
  }
  private postfix(): Expr {
    let e = this.primary();
    for (;;) {
      const line = this.t.line;
      if (this.take('.')) {
        if (this.take('class')) {
          const name = (x: Expr): string => (x.k === 'name' ? x.name : x.k === 'field' ? `${name(x.of)}/${x.name}` : this.fail('no class'));
          e = { k: 'class', type: `L${name(e)};`, line };
          continue;
        }
        const name = this.name();
        e = this.is('(') ? { k: 'call', of: e, name, args: this.args(), up: false, line } : { k: 'field', of: e, name, line };
      } else if (this.take('[')) {
        const at = this.expr();
        this.need(']');
        e = { k: 'index', of: e, at, line };
      } else if (this.is('++') || this.is('--')) {
        e = { k: 'step', op: this.all[this.at++].s, e, before: false, line };
      } else return e;
    }
  }
  private primary(): Expr {
    const t = this.t;
    const line = t.line;
    if (t.k === 'name' || (t.k === 'word' && t.s in PRIMITIVE)) { // the class of an array
      let n = 1;
      while (this.look(n).s === '.' && this.look(n + 1).k === 'name') n += 2;
      const first = n;
      while (this.look(n).s === '[' && this.look(n + 1).s === ']') n += 2;
      if (n > first && this.look(n).s === '.' && this.look(n + 1).s === 'class') {
        const type = this.type();
        this.at += 2;
        return { k: 'class', type, line };
      }
    }
    switch (t.k) {
      case 'int': this.at++; return { k: 'lit', type: 'I', v: BigInt.asIntN(32, t.n), line };
      case 'long': this.at++; return { k: 'lit', type: 'J', v: BigInt.asIntN(64, t.n), line };
      case 'float': this.at++; return { k: 'lit', type: 'F', v: Math.fround(t.d), line };
      case 'double': this.at++; return { k: 'lit', type: 'D', v: t.d, line };
      case 'char': this.at++; return { k: 'lit', type: 'C', v: t.n, line };
      case 'string': this.at++; return { k: 'lit', type: STRING, v: t.s, line };
      case 'name': {
        this.at++;
        return this.is('(') ? { k: 'call', of: null, name: t.s, args: this.args(), up: false, line } : { k: 'name', name: t.s, line };
      }
      default:
    }
    if (this.is('(')) return this.inParens();
    if (this.take('true')) return { k: 'lit', type: 'Z', v: 1n, line };
    if (this.take('false')) return { k: 'lit', type: 'Z', v: 0n, line };
    if (this.take('null')) return { k: 'lit', type: 'N', v: null, line };
    if (this.take('this')) return this.is('(') ? { k: 'call', of: null, name: '<init>', args: this.args(), up: false, line } : { k: 'this', line };
    if (this.take('super')) {
      if (this.is('(')) return { k: 'call', of: null, name: '<init>', args: this.args(), up: true, line };
      this.need('.');
      const name = this.name();
      return this.is('(') ? { k: 'call', of: null, name, args: this.args(), up: true, line } : { k: 'field', of: { k: 'this', line }, name, line };
    }
    if (this.take('new')) {
      const base = this.plainType();
      if (this.is('(')) return { k: 'new', type: base, args: this.args(), line };
      const empty = this.brackets();
      if (empty) return { k: 'array', type: empty + base, sizes: [], init: this.items(empty + base), line };
      const sizes: Expr[] = [];
      let type = base;
      while (this.is('[') && this.look(1).s !== ']') { this.at++; sizes.push(this.expr()); this.need(']'); type = `[${type}`; }
      return { k: 'array', type: this.brackets() + type, sizes, init: null, line };
    }
    return this.fail('an expression is missing');
  }
}

// ----- class files --------------------------------------------------------------------------------------------------

export class ByteWriter {
  readonly b: number[] = [];
  u1(v: number): void { this.b.push(v & 255); }
  u2(v: number): void { this.b.push((v >> 8) & 255, v & 255); }
  u4(v: number): void { this.b.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255); }
  all(v: ArrayLike<number>): void { for (let i = 0; i < v.length; i++) this.b.push(v[i]); }
}

// Texts in class files are UTF-8 but for the character 0 and those above U+FFFF, which are written as two halves (4.4.7).
function modifiedUtf8(s: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c > 0 && c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}

class Pool {
  private readonly found = new Map<string, number>();
  readonly w = new ByteWriter();
  count = 1;
  private add(key: string, write: () => void, size = 1): number {
    const got = this.found.get(key);
    if (got !== undefined) return got;
    write();
    const n = this.count;
    this.count += size;
    this.found.set(key, n);
    return n;
  }
  utf8(s: string): number { return this.add(`u${s}`, () => { const b = modifiedUtf8(s); this.w.u1(1); this.w.u2(b.length); this.w.all(b); }); }
  private pair(tag: number, key: string, a: number, b: number): number { return this.add(`${key}${a}.${b}`, () => { this.w.u1(tag); this.w.u2(a); if (b >= 0) this.w.u2(b); }); }
  class(name: string): number { return this.pair(7, 'c', this.utf8(name), -1); }
  string(s: string): number { return this.pair(8, 's', this.utf8(s), -1); }
  int(v: number): number { return this.add(`i${v}`, () => { this.w.u1(3); this.w.u4(v); }); }
  float(v: number): number { const b = new DataView(new ArrayBuffer(4)); b.setFloat32(0, v); return this.add(`f${b.getUint32(0)}`, () => { this.w.u1(4); this.w.u4(b.getUint32(0)); }); }
  private wide(tag: number, v: bigint): number { return this.add(`w${tag}.${v}`, () => { this.w.u1(tag); this.w.u4(Number(v >> 32n)); this.w.u4(Number(v & 0xffffffffn)); }, 2); }
  long(v: bigint): number { return this.wide(5, BigInt.asUintN(64, v)); }
  double(v: number): number { const b = new DataView(new ArrayBuffer(8)); b.setFloat64(0, v); return this.wide(6, b.getBigUint64(0)); }
  constant(t: Type, v: Constant): number {
    if (typeof v === 'string') return this.string(v);
    return t === 'J' ? this.long(v as bigint) : t === 'D' ? this.double(v as number) : t === 'F' ? this.float(v as number) : this.int(Number(v));
  }
  member(tag: 9 | 10 | 11, of: string, name: string, type: string): number {
    const c = this.class(of);
    return this.pair(tag, `m${tag}.`, c, this.pair(12, 'n', this.utf8(name), this.utf8(type)));
  }
}

const STRING = 'Ljava/lang/String;';
const OBJECT = 'Ljava/lang/Object;';
const isNumber = (t: Type): boolean => 'BSCIJFD'.includes(t);
const isRef = (t: Type): boolean => t === 'N' || t[0] === 'L' || t[0] === '[';
const slots = (t: Type): number => (t === 'V' ? 0 : t === 'J' || t === 'D' ? 2 : 1);
const RANK = 'BSIJFD';
const describe = (params: Type[], type: Type): string => `(${params.join('')})${type}`;
const className = (t: Type): string => (t[0] === 'L' ? t.slice(1, -1) : t); // as class constants name it: an array by its descriptor

// ----- the program --------------------------------------------------------------------------------------------------

type Constant = bigint | number | string;

// What a class file declares, but for what its compiler added.
function declared(c: ClassInfo): Class {
  const SYNTHETIC = 0x1000;
  const view = new DataView(c.bytes.buffer, c.bytes.byteOffset);
  const value = (m: Member): Constant | undefined => {
    const a = m.attributes.find((x) => x.name === 'ConstantValue');
    if (!a) return undefined;
    const k = c.constants[view.getUint16(a.at)];
    return k.tag === 3 ? BigInt(view.getInt32(k.at + 1)) : k.tag === 4 ? view.getFloat32(k.at + 1) : k.tag === 5 ? view.getBigInt64(k.at + 1) : k.tag === 6 ? view.getFloat64(k.at + 1) : c.constants[k.a].text;
  };
  return {
    file: `${c.name}.class`, name: c.name, flags: c.flags, up: c.up && `L${c.up};`, interfaces: c.interfaces.map((i) => `L${i};`), first: [], each: [], pack: '', imports: [], line: 0,
    fields: c.fields.map((f) => ({ name: f.name, type: f.type, flags: f.flags, init: null, line: 0, value: value(f) })),
    methods: c.methods.filter((m) => !(m.flags & SYNTHETIC)).map((m) => ({ name: m.name, params: parameters(m.type).map((type) => ({ name: '', type })), type: m.type.slice(m.type.indexOf(')') + 1), flags: m.flags, throws: [], body: null, at: 0, line: 0 })),
  };
}

// The classes that are compiled together, and those that they may use.
export class Program {
  private readonly classes = new Map<string, Class>();
  private readonly own: Class[] = [];

  // sources: by file name, to compile; others: to use, such as the class library.
  // known: class files, by the names of their classes, that they may use too.
  private readonly known: (name: string) => Uint8Array | undefined;
  constructor(sources: Record<string, string>, others: Record<string, string> = {}, known: (name: string) => Uint8Array | undefined = () => undefined) {
    this.known = known;
    for (const [file, text] of Object.entries(others)) for (const c of new Parser(text, file).classes) this.classes.set(c.name, c);
    for (const [file, text] of Object.entries(sources)) for (const c of new Parser(text, file).classes) { this.classes.set(c.name, c); this.own.push(c); }
    for (const c of [...this.classes.values()]) this.settle(c);
  }
  private find(c: Class, name: string): string | null {
    if (name.includes('/')) return this.has(name) ? name : null;
    const same = c.imports.find((i) => i.endsWith(`/${name}`));
    if (same) return same;
    const local = c.pack ? `${c.pack}/${name}` : name;
    if (this.has(local)) return local;
    for (const i of [...c.imports.filter((x) => x.endsWith('/*')).map((x) => x.slice(0, -2)), 'java/lang']) if (this.has(`${i}/${name}`)) return `${i}/${name}`;
    return null;
  }
  // A type with its class's whole name.
  whole(c: Class, t: Type, line: number): Type {
    const at = t.indexOf('L');
    if (at < 0 || !t.endsWith(';')) return t;
    const name = this.find(c, t.slice(at + 1, -1));
    if (!name) throw new JavaError(`${c.file}:${line}: no class ${t.slice(at + 1, -1)}`);
    return `${t.slice(0, at)}L${name};`;
  }
  classNamed(c: Class, name: string): string | null { return this.find(c, name); }
  private settle(c: Class): void {
    const w = (t: Type, line = c.line): Type => this.whole(c, t, line);
    c.up = c.name === 'java/lang/Object' ? null : c.up ? w(c.up) : OBJECT;
    c.interfaces = c.interfaces.map((t) => w(t));
    for (const f of c.fields) f.type = w(f.type, f.line);
    if (!(c.flags & INTERFACE) && !c.methods.some((m) => m.name === '<init>')) c.methods.push({ name: '<init>', params: [], type: 'V', flags: c.flags & PUBLIC, throws: [], body: { k: 'block', body: [], line: c.line }, at: 0, line: c.line });
    for (const m of c.methods) {
      m.type = w(m.type, m.line);
      m.params = m.params.map((p) => ({ name: p.name, type: w(p.type, m.line) }));
      m.throws = m.throws.map((t) => w(t, m.line));
    }
  }
  get(name: string): Class { const c = this.has(name) && this.classes.get(name); if (!c) throw new JavaError(`no class ${name}`); return c; }
  has(name: string): boolean {
    if (this.classes.has(name)) return true;
    const bytes = this.known(name);
    if (bytes) this.classes.set(name, declared(readClass(bytes)));
    return bytes !== undefined;
  }

  supers(name: string): string[] { // the class itself, what it extends and implements, nearest first
    const out: string[] = [];
    const visit = (n: string): void => {
      if (out.includes(n)) return;
      out.push(n);
      const c = this.get(n);
      if (c.up) visit(className(c.up));
      for (const i of c.interfaces) visit(className(i));
    };
    visit(name);
    return out;
  }
  // Whether a value of type a can be used, unchanged but for its width, where one of type b is wanted.
  fits(a: Type, b: Type): boolean {
    if (a === b) return true;
    if (isNumber(a) && isNumber(b)) return a === 'C' ? RANK.indexOf(b) >= 2 : b !== 'C' && RANK.indexOf(a) < RANK.indexOf(b);
    if (!isRef(a) || !isRef(b)) return false;
    if (a === 'N') return true;
    if (b === OBJECT) return true;
    if (a[0] === '[') return b[0] === '[' && isRef(a.slice(1)) && isRef(b.slice(1)) && this.fits(a.slice(1), b.slice(1));
    return b[0] === 'L' && this.supers(className(a)).includes(className(b));
  }
  field(of: string, name: string): { of: string; f: Field } | null {
    for (const n of this.supers(of)) {
      const f = this.get(n).fields.find((x) => x.name === name);
      if (f) return { of: n, f };
    }
    return null;
  }
  // The method that a call names: of those that take these arguments, the one whose parameters fit all others'.
  method(of: string, name: string, args: Type[]): { of: string; m: Method } | null {
    const seen = new Set<string>();
    const all: { of: string; m: Method }[] = [];
    for (const n of name === '<init>' ? [of] : [...this.supers(of), ...(this.get(of).flags & INTERFACE ? ['java/lang/Object'] : [])]) {
      for (const m of this.get(n).methods) {
        const key = m.params.map((p) => p.type).join('');
        if (m.name !== name || m.params.length !== args.length || seen.has(key)) continue;
        if (!args.every((a, i) => this.fits(a, m.params[i].type))) continue;
        seen.add(key);
        all.push({ of: n, m });
      }
    }
    return all.find((x) => all.every((y) => x.m.params.every((p, i) => this.fits(p.type, y.m.params[i].type)))) ?? null;
  }
  // The value of a constant expression (JLS 15.28), of the type that it has, or null.
  constant(c: Class, e: Expr, isLocal: (name: string) => boolean = () => false): { type: Type; v: Constant } | null {
    const of = (x: Expr): { type: Type; v: Constant } | null => this.constant(c, x, isLocal);
    switch (e.k) {
      case 'lit': return e.v === null ? null : { type: e.type, v: e.v };
      case 'name': return isLocal(e.name) ? null : this.constantField(c.name, e.name);
      case 'field': {
        const text = (x: Expr): string | null => (x.k === 'name' ? x.name : x.k === 'field' ? (text(x.of) === null ? null : `${text(x.of)}/${x.name}`) : null);
        const n = text(e.of);
        if (n === null || isLocal(n.split('/')[0])) return null;
        const found = this.find(c, n);
        return found && !this.field(c.name, n) ? this.constantField(found, e.name) : null;
      }
      case 'cast': {
        const v = of(e.e);
        const t = e.type.length === 1 ? e.type : this.whole(c, e.type, e.line);
        return v && (t.length === 1 || t === STRING) ? { type: t, v: castConstant(v, t) } : null;
      }
      case 'unary': { const v = of(e.e); return v && unaryConstant(e.op, v); }
      case 'binary': { const l = of(e.l); const r = l && of(e.r); return l && r ? binaryConstant(e.op, l, r) : null; }
      case 'choice': {
        const k = of(e.c);
        const t = k && of(e.t);
        const f = t && of(e.f);
        if (!k || !t || !f) return null;
        const type = t.type === f.type ? t.type : isNumber(t.type) && isNumber(f.type) ? choiceType(t.type, f.type, t.v, f.v) : t.type;
        const v = k.v ? t : f;
        return { type, v: castConstant(v, type) };
      }
      default: return null;
    }
  }
  constantField(of: string, name: string): { type: Type; v: Constant } | null {
    const found = this.field(of, name);
    if (!found) return null;
    const f = found.f;
    if (!(f.flags & FINAL) || (!f.init && !f.value) || f.busy || !(f.type.length === 1 || f.type === STRING)) return null;
    if (f.value === undefined) {
      f.busy = true;
      const v = this.constant(this.get(found.of), f.init!);
      f.busy = false;
      f.value = v ? castConstant(v, f.type) : null;
    }
    return f.value === null ? null : { type: f.type, v: f.value };
  }
  compile(): ClassFile[] {
    const faults: string[] = [];
    const all = this.own.flatMap((c) => {
      try { return [{ name: c.name, bytes: new ClassWriter(this, c).bytes() }]; } catch (e) {
        if (!(e instanceof JavaError)) throw e;
        faults.push(e.message);
        return [];
      }
    });
    if (faults.length) throw new JavaError(faults.join('\n'));
    return all;
  }
}

const WIDTH: Record<string, number> = { B: 8, S: 16, C: 16, I: 32, J: 64 };
function whole(v: number, bits: number): bigint { // a real number as a whole one (JLS 5.1.3)
  if (Number.isNaN(v)) return 0n;
  const most = 2n ** BigInt(bits - 1);
  if (v >= Number(most)) return most - 1n;
  return v <= -Number(most) ? -most : BigInt(Math.trunc(v));
}
function castConstant(c: { type: Type; v: Constant }, to: Type): Constant {
  if (typeof c.v === 'string' || to === 'Z' || to.length > 1) return c.v;
  if (to === 'F' || to === 'D') return to === 'F' ? Math.fround(Number(c.v)) : Number(c.v);
  const v = typeof c.v === 'number' ? whole(c.v, to === 'J' ? 64 : 32) : c.v;
  return to === 'C' ? BigInt.asUintN(16, v) : BigInt.asIntN(WIDTH[to], v);
}
const promoted = (t: Type): Type => (t === 'B' || t === 'S' || t === 'C' ? 'I' : t);
const wider = (a: Type, b: Type): Type => (a === 'D' || b === 'D' ? 'D' : a === 'F' || b === 'F' ? 'F' : a === 'J' || b === 'J' ? 'J' : 'I');
function unaryConstant(op: string, c: { type: Type; v: Constant }): { type: Type; v: Constant } | null {
  if (op === '!') return { type: 'Z', v: c.v ? 0n : 1n };
  if (typeof c.v === 'string') return null;
  const type = promoted(c.type);
  if (op === '+') return { type, v: c.v };
  if (op === '-') return { type, v: castConstant({ type, v: -c.v as number | bigint }, type) };
  return typeof c.v === 'bigint' ? { type, v: ~c.v } : null;
}
function binaryConstant(op: string, l: { type: Type; v: Constant }, r: { type: Type; v: Constant }): { type: Type; v: Constant } | null {
  const truth = (b: boolean): { type: Type; v: Constant } => ({ type: 'Z', v: b ? 1n : 0n });
  if (typeof l.v === 'string' || typeof r.v === 'string') {
    if (op !== '+') return null;
    const text = (c: { type: Type; v: Constant }): string | null => (typeof c.v === 'string' ? c.v : c.type === 'Z' ? (c.v ? 'true' : 'false') : c.type === 'C' ? String.fromCharCode(Number(c.v)) : typeof c.v === 'bigint' ? String(c.v) : null);
    const a = text(l);
    const b = text(r);
    return a === null || b === null ? null : { type: STRING, v: a + b };
  }
  if (l.type === 'Z') {
    if (op === '&&' || op === '&') return truth(!!l.v && !!r.v);
    if (op === '||' || op === '|') return truth(!!l.v || !!r.v);
    return op === '==' ? truth(l.v === r.v) : op === '!=' || op === '^' ? truth(l.v !== r.v) : null;
  }
  const shift = op === '<<' || op === '>>' || op === '>>>';
  const t = shift ? promoted(l.type) : wider(l.type, r.type);
  const a = castConstant(l, t) as number | bigint;
  const b = shift ? r.v as bigint : castConstant(r, t) as number | bigint;
  switch (op) {
    case '<': return truth(a < b);
    case '>': return truth(a > b);
    case '<=': return truth(a <= b);
    case '>=': return truth(a >= b);
    case '==': return truth(a === b);
    case '!=': return truth(a !== b);
    default:
  }
  let v: number | bigint;
  if (typeof a === 'number' && typeof b === 'number') {
    v = op === '+' ? a + b : op === '-' ? a - b : op === '*' ? a * b : op === '/' ? a / b : a % b;
  } else if (typeof a === 'bigint' && typeof b === 'bigint') {
    if ((op === '/' || op === '%') && b === 0n) return null;
    const by = b & BigInt(WIDTH[t] - 1);
    v = op === '+' ? a + b : op === '-' ? a - b : op === '*' ? a * b : op === '/' ? a / b : op === '%' ? a % b : op === '&' ? a & b : op === '|' ? a | b : op === '^' ? a ^ b
      : op === '<<' ? a << by : op === '>>' ? a >> by : BigInt.asUintN(WIDTH[t], a) >> by;
  } else return null;
  return { type: t, v: castConstant({ type: t, v }, t) };
}
// The type of c ? t : f with two kinds of number (JLS 15.25).
function choiceType(a: Type, b: Type, va: Constant | null, vb: Constant | null): Type {
  const holds = (t: Type, v: Constant | null): boolean => typeof v === 'bigint' && castConstant({ type: 'I', v }, t) === v;
  if ((a === 'B' && b === 'S') || (a === 'S' && b === 'B')) return 'S';
  if ('BSC'.includes(a) && b === 'I' && holds(a, vb)) return a;
  if ('BSC'.includes(b) && a === 'I' && holds(b, va)) return b;
  return wider(a, b);
}

// ----- code ---------------------------------------------------------------------------------------------------------

type Label = { at: number; uses: { from: number; at: number; wide: boolean }[]; depth: number };
type Target = { label: string; onBreak: Label; onContinue: Label | null; tries: number };

const LETTER = 'IJFDA';
const kind = (t: Type): number => ('ZBSCI'.includes(t) ? 0 : t === 'J' ? 1 : t === 'F' ? 2 : t === 'D' ? 3 : 4); // place in LETTER
const COMPARE: Record<string, number> = { '==': 0, '!=': 1, '<': 2, '>=': 3, '>': 4, '<=': 5 };
const ARITHMETIC: Record<string, number> = { '+': 0x60, '-': 0x64, '*': 0x68, '/': 0x6c, '%': 0x70, '<<': 0x78, '>>': 0x7a, '>>>': 0x7c, '&': 0x7e, '|': 0x80, '^': 0x82 };
const ELEMENT: Record<string, number> = { I: 0, J: 1, F: 2, D: 3, B: 5, Z: 5, C: 6, S: 7 };
const NEW_ARRAY: Record<string, number> = { Z: 4, C: 5, F: 6, D: 7, B: 8, S: 9, I: 10, J: 11 };

class Code {
  private readonly w = new ByteWriter();
  private readonly handlers: { from: number; to: number; at: number; type: number }[] = [];
  private readonly lines: [number, number][] = [];
  private depth = 0;
  private most = 0;
  private locals = 0;
  private mostLocals = 0;
  private live = true;
  private scope: { name: string; type: Type; slot: number }[] = [];
  private targets: Target[] = [];
  private tries: { last: (() => void); from: number; gaps: [number, number][] }[] = []; // what a jump out of each `try` does first
  private readonly p: Program;
  private readonly c: Class;
  private readonly m: Method;
  private readonly pool: Pool;

  constructor(p: Program, c: Class, m: Method, pool: Pool) {
    this.p = p;
    this.c = c;
    this.m = m;
    this.pool = pool;
    if (!(m.flags & STATIC)) this.local('this', `L${c.name};`);
    for (const x of m.params) this.local(x.name, x.type);
    const body = m.body as Stmt & { k: 'block' };
    let rest = body.body;
    if (m.name === '<init>') {
      const first = rest[0];
      const call = first?.k === 'expr' && first.e.k === 'call' && first.e.name === '<init>' ? first.e : null;
      if (call) { this.stmt(first); rest = rest.slice(1); } else if (c.up) this.effect({ k: 'call', of: null, name: '<init>', args: [], up: true, line: m.line });
      if (!call || call.up) for (const x of c.each) this.stmt(x);
    }
    for (const s of rest) this.stmt(s);
    if (this.live) { if (m.type !== 'V') this.fail(m, 'no value is returned'); this.op(0xb1, 0); }
  }
  attribute(): number[] {
    const out = new ByteWriter();
    out.u2(this.most);
    out.u2(this.mostLocals);
    out.u4(this.w.b.length);
    if (this.w.b.length > 32767) this.fail(this.m, 'the method is too long');
    out.all(this.w.b);
    out.u2(this.handlers.length);
    for (const h of this.handlers) { out.u2(h.from); out.u2(h.to); out.u2(h.at); out.u2(h.type); }
    out.u2(1);
    out.u2(this.pool.utf8('LineNumberTable'));
    out.u4(2 + this.lines.length * 4);
    out.u2(this.lines.length);
    for (const [at, line] of this.lines) { out.u2(at); out.u2(line); }
    return out.b;
  }
  private fail(at: { line: number }, what: string): never { throw new JavaError(`${this.c.file}:${at.line}: ${what}`); }

  // ----- instructions -----
  private get here(): number { return this.w.b.length; }
  private grow(n: number): void { this.depth += n; if (this.depth > this.most) this.most = this.depth; }
  private op(code: number, change: number): void {
    this.w.u1(code);
    this.grow(change);
    if ((code >= 0xac && code <= 0xb1) || code === 0xbf || code === 0xa7) this.live = false;
  }
  private op2(code: number, operand: number, change: number): void { this.w.u1(code); this.w.u2(operand); this.grow(change); }
  private label(): Label { return { at: -1, uses: [], depth: -1 }; }
  private jump(code: number, to: Label, change: number): void {
    const from = this.here;
    this.op(code, change);
    if (to.depth < 0) to.depth = this.depth;
    to.uses.push({ from, at: this.here, wide: false });
    this.w.u2(0);
    if (to.at >= 0) this.patch(to);
  }
  private patch(l: Label): void {
    for (const u of l.uses) {
      const d = l.at - u.from;
      if (u.wide) { this.w.b[u.at] = d >> 24; this.w.b[u.at + 1] = d >> 16; this.w.b[u.at + 2] = d >> 8; this.w.b[u.at + 3] = d; for (let i = 0; i < 4; i++) this.w.b[u.at + i] &= 255; } else { this.w.b[u.at] = (d >> 8) & 255; this.w.b[u.at + 1] = d & 255; }
    }
    l.uses = [];
  }
  private place(l: Label): void {
    l.at = this.here;
    if (l.uses.length || l.depth >= 0) { this.live = true; this.depth = l.depth < 0 ? this.depth : l.depth; }
    this.patch(l);
  }
  private local(name: string, type: Type): number {
    const slot = this.locals;
    this.scope.push({ name, type, slot });
    this.locals += slots(type);
    if (this.locals > this.mostLocals) this.mostLocals = this.locals;
    return slot;
  }
  private inScope(f: () => void): void {
    const n = this.scope.length;
    const l = this.locals;
    f();
    this.scope.length = n;
    this.locals = l;
  }
  private access(base: number, slot: number, change: number): void { // xload, xstore and ret
    if (slot > 255) { this.w.u1(0xc4); this.w.u1(base); this.w.u2(slot); } else { this.w.u1(base); this.w.u1(slot); }
    this.grow(change);
  }
  private load(t: Type, slot: number): void { if (slot < 4) this.op(0x1a + kind(t) * 4 + slot, slots(t)); else this.access(0x15 + kind(t), slot, slots(t)); }
  private store(t: Type, slot: number): void { if (slot < 4) this.op(0x3b + kind(t) * 4 + slot, -slots(t)); else this.access(0x36 + kind(t), slot, -slots(t)); }
  private literal(t: Type, v: Constant | null): void {
    if (v === null) { this.op(1, 1); return; }
    const wide = (n: number): void => { if (n < 256) { this.w.u1(0x12); this.w.u1(n); this.grow(1); } else this.op2(0x13, n, 1); };
    if (typeof v === 'string') { wide(this.pool.string(v)); return; }
    if (t === 'J') { if (v === 0n || v === 1n) this.op(9 + Number(v), 2); else this.op2(0x14, this.pool.long(v as bigint), 2); return; }
    if (t === 'D') { if (Object.is(v, 0) || v === 1) this.op(14 + Number(v), 2); else this.op2(0x14, this.pool.double(v as number), 2); return; }
    if (t === 'F') { if (Object.is(v, 0) || v === 1 || v === 2) this.op(11 + Number(v), 1); else wide(this.pool.float(v as number)); return; }
    const n = Number(v);
    if (n >= -1 && n <= 5) this.op(3 + n, 1);
    else if (n >= -128 && n < 128) { this.w.u1(0x10); this.w.u1(n); this.grow(1); } else if (n >= -32768 && n < 32768) this.op2(0x11, n, 1);
    else wide(this.pool.int(n));
  }

  // ----- types -----
  private whole(t: Type, line: number): Type { return this.p.whole(this.c, t, line); }
  private find(name: string): { type: Type; slot: number } | null {
    for (let i = this.scope.length - 1; i >= 0; i--) if (this.scope[i].name === name) return this.scope[i];
    return null;
  }
  private constant(e: Expr): { type: Type; v: Constant } | null { return this.p.constant(this.c, e, (n) => this.find(n) !== null); }
  // The class that an expression names, when it is one and no variable.
  private classOf(e: Expr): string | null {
    const text = (x: Expr): string | null => (x.k === 'name' ? x.name : x.k === 'field' ? (text(x.of) === null ? null : `${text(x.of)}/${x.name}`) : null);
    const n = text(e);
    if (n === null) return null;
    const first = n.split('/')[0];
    return this.find(first) || this.p.field(this.c.name, first) ? null : this.p.classNamed(this.c, n);
  }
  private fieldOf(e: Expr & { k: 'name' | 'field' }): { of: string; f: Field; object: Expr | null } {
    if (e.k === 'name') {
      const got = this.p.field(this.c.name, e.name) ?? this.fail(e, `no variable ${e.name}`);
      return { ...got, object: got.f.flags & STATIC ? null : { k: 'this', line: e.line } };
    }
    const k = this.classOf(e.of);
    const of = k ?? className(this.typeOf(e.of));
    const got = (of[0] === '[' ? null : this.p.field(of, e.name)) ?? this.fail(e, `no field ${e.name} in ${of}`);
    return { ...got, object: k !== null ? null : e.of };
  }
  private methodOf(e: Expr & { k: 'call' }): { of: string; m: Method; named: string } {
    let of: string;
    if (e.name === '<init>' || e.up) of = e.up ? className(this.p.get(this.c.name).up!) : this.c.name;
    else if (e.of === null) of = this.c.name;
    else { const t = this.classOf(e.of) ?? className(this.typeOf(e.of)); of = t[0] === '[' ? 'java/lang/Object' : t; }
    const args = e.args.map((a) => this.typeOf(a));
    if (!this.p.has(of)) this.fail(e, `no class ${of}`);
    return { ...(this.p.method(of, e.name, args) ?? this.fail(e, `no method ${e.name}(${args.join('')}) in ${of}`)), named: of };
  }
  private typeOf(e: Expr): Type {
    switch (e.k) {
      case 'lit': return e.type;
      case 'name': return this.find(e.name)?.type ?? this.fieldOf(e).f.type;
      case 'field': return e.name === 'length' && this.classOf(e.of) === null && this.typeOf(e.of)[0] === '[' ? 'I' : this.fieldOf(e).f.type;
      case 'call': { const { m, of } = this.methodOf(e); return m.name === 'clone' && of === 'java/lang/Object' && e.of && this.typeOf(e.of)[0] === '[' ? OBJECT : m.type; }
      case 'this': return `L${this.c.name};`;
      case 'new': case 'array': case 'cast': return this.whole(e.type, e.line);
      case 'items': return this.fail(e, 'values of an array without its type');
      case 'index': { const t = this.typeOf(e.of); if (t[0] !== '[') this.fail(e, 'no array'); return t.slice(1); }
      case 'unary': return e.op === '!' ? 'Z' : promoted(this.typeOf(e.e));
      case 'step': return this.typeOf(e.e);
      case 'assign': return this.typeOf(e.to);
      case 'is': return 'Z';
      case 'class': return 'Ljava/lang/Class;';
      case 'choice': {
        const t = this.typeOf(e.t);
        const f = this.typeOf(e.f);
        if (t === f) return t;
        if (isNumber(t) && isNumber(f)) return choiceType(t, f, this.constant(e.t)?.v ?? null, this.constant(e.f)?.v ?? null);
        if (t === 'N' || this.p.fits(t, f)) return f;
        // The nearest class that both are.
        let up = t;
        while (up !== OBJECT && !this.p.fits(f, up)) up = up[0] === 'L' ? this.p.get(className(up)).up || OBJECT : OBJECT;
        return up;
      }
      case 'binary': {
        if (['==', '!=', '<', '>', '<=', '>=', '&&', '||'].includes(e.op)) return 'Z';
        const l = this.typeOf(e.l);
        if (e.op === '<<' || e.op === '>>' || e.op === '>>>') return promoted(l);
        const r = this.typeOf(e.r);
        if (e.op === '+' && (l === STRING || r === STRING)) return STRING;
        if (l === 'Z' && r === 'Z') return 'Z';
        if (!isNumber(l) || !isNumber(r)) this.fail(e, `${l} ${e.op} ${r}`);
        return wider(l, r);
      }
    }
  }

  // ----- expressions -----
  private convert(from: Type, to: Type): void { // numbers
    let a = kind(from);
    const b = kind(to);
    if (from === 'Z' || to === 'Z' || isRef(from) || isRef(to)) return;
    const codes = [[0, 0x85, 0x86, 0x87], [0x88, 0, 0x89, 0x8a], [0x8b, 0x8c, 0, 0x8d], [0x8e, 0x8f, 0x90, 0]];
    if (a !== b) { this.op(codes[a][b], slots(LETTER[b]) - slots(LETTER[a])); a = b; }
    if (to === 'B' && from !== 'B') this.op(0x91, 0);
    if (to === 'C' && from !== 'C') this.op(0x92, 0);
    if (to === 'S' && from !== 'S' && from !== 'B') this.op(0x93, 0);
  }
  // The value of e, as a value of type t.
  private valueAs(e: Expr, t: Type): void {
    const c = this.constant(e);
    if (c && (t.length === 1) === (c.type.length === 1)) { this.literal(t, t === STRING || t === OBJECT ? c.v : castConstant(c, t)); return; }
    if (e.k === 'items') { this.items(e, t); return; }
    const from = this.typeOf(e);
    if (t.length === 1 && t !== from && !(isNumber(t) && isNumber(from))) this.fail(e, `${from} is no ${t}`);
    if (isRef(t) && !this.p.fits(from, t)) this.fail(e, `${from} is no ${t}`);
    this.value(e);
    this.convert(from, t);
  }
  private items(e: Expr & { k: 'items' }, type: Type): void {
    this.literal('I', BigInt(e.items.length));
    this.newArray(type);
    e.items.forEach((x, i) => {
      this.op(0x59, 1);
      this.literal('I', BigInt(i));
      this.valueAs(x, type.slice(1));
      this.storeElement(type.slice(1));
    });
  }
  private newArray(type: Type): void {
    const t = type.slice(1);
    if (t in NEW_ARRAY) { this.w.u1(0xbc); this.w.u1(NEW_ARRAY[t]); } else this.op2(0xbd, this.pool.class(className(t)), 0);
  }
  private loadElement(t: Type): void { this.op(0x2e + (ELEMENT[t] ?? 4), slots(t) - 2); }
  private storeElement(t: Type): void { this.op(0x4f + (ELEMENT[t] ?? 4), -2 - slots(t)); }
  private value(e: Expr): void {
    const c = this.constant(e);
    if (c) { this.literal(c.type, c.v); return; }
    const got = this.compute(e, true);
    if (!got) this.fail(e, 'no value');
  }
  private effect(e: Expr): void { if (this.compute(e, false)) { const n = slots(this.typeOf(e)); if (n) this.op(n === 2 ? 0x58 : 0x57, -n); } }

  // Computes e, whose value is on the stack after it when this returns true, which it does whenever `wanted`.
  private compute(e: Expr, wanted: boolean): boolean {
    this.lines.push([this.here, e.line]);
    if (this.lines.length > 1) { const a = this.lines[this.lines.length - 2]; if (a[1] === e.line) this.lines.pop(); else if (a[0] === this.here) this.lines.splice(this.lines.length - 2, 1); }
    switch (e.k) {
      case 'lit': this.literal(e.type, e.v); return true;
      case 'this': this.load(OBJECT, 0); return true;
      case 'name': case 'field': {
        if (e.k === 'name') { const l = this.find(e.name); if (l) { this.load(l.type, l.slot); return true; } }
        if (e.k === 'field' && e.name === 'length' && this.classOf(e.of) === null && this.typeOf(e.of)[0] === '[') { this.value(e.of); this.op(0xbe, 0); return true; }
        const { of, f, object } = this.fieldOf(e);
        const at = this.pool.member(9, of, f.name, f.type);
        if (f.flags & STATIC) { if (object && object.k !== 'this') this.effect(object); this.op2(0xb2, at, slots(f.type)); } else { this.value(object ?? this.fail(e, `${f.name} belongs to an object`)); this.op2(0xb4, at, slots(f.type) - 1); }
        return true;
      }
      case 'class': { const n = this.pool.class(className(this.whole(e.type, e.line))); this.op2(0x13, n, 1); return true; }
      case 'new': {
        const t = className(this.whole(e.type, e.line));
        if (this.p.get(t).flags & ABSTRACT) this.fail(e, `${t} is abstract`);
        const args = e.args.map((a) => this.typeOf(a));
        const got = this.p.method(t, '<init>', args) ?? this.fail(e, `no constructor (${args.join('')}) in ${t}`);
        this.op2(0xbb, this.pool.class(t), 1);
        if (wanted) this.op(0x59, 1);
        this.invoke(0xb7, t, got.m, e.args);
        return wanted;
      }
      case 'array': {
        const type = this.whole(e.type, e.line);
        if (e.init) { this.items(e.init as Expr & { k: 'items' }, type); return true; }
        for (const s of e.sizes) this.valueAs(s, 'I');
        if (e.sizes.length === 1) this.newArray(type); else { this.op2(0xc5, this.pool.class(type), 1 - e.sizes.length); this.w.u1(e.sizes.length); }
        return true;
      }
      case 'items': return this.fail(e, 'values of an array without its type');
      case 'index': this.value(e.of); this.valueAs(e.at, 'I'); this.loadElement(this.typeOf(e)); return true;
      case 'cast': {
        const t = this.whole(e.type, e.line);
        const from = this.typeOf(e.e);
        if (e.e.k === 'items') this.fail(e, 'no cast');
        this.value(e.e);
        if (isRef(t)) { if (!isRef(from)) this.fail(e, `${from} is no ${t}`); if (!this.p.fits(from, t)) this.op2(0xc0, this.pool.class(className(t)), 0); } else { if (isRef(from) || (from === 'Z') !== (t === 'Z')) this.fail(e, `${from} is no ${t}`); this.convert(from, t); }
        return true;
      }
      case 'is': this.value(e.e); this.op2(0xc1, this.pool.class(className(this.whole(e.type, e.line))), 0); return true;
      case 'call': {
        const { of, m, named } = this.methodOf(e);
        const code = this.p.get(of).flags & INTERFACE ? 0xb9 : 0xb6;
        if (m.flags & STATIC) { if (e.of && this.classOf(e.of) === null) this.effect(e.of); this.invoke(0xb8, of, m, e.args); } else {
          if (e.of === null) { if (this.m.flags & STATIC) this.fail(e, `${m.name} belongs to an object`); this.load(OBJECT, 0); } else { if (this.classOf(e.of) !== null) this.fail(e, `${m.name} belongs to an object`); this.value(e.of); }
          const owner = code === 0xb9 || of === 'java/lang/Object' ? of : named;
          this.invoke(m.name === '<init>' || e.up || m.flags & 2 ? 0xb7 : code, owner, m, e.args);
        }
        return m.type !== 'V' || wanted;
      }
      case 'unary': {
        if (e.op === '!') return this.truth(e);
        const t = this.typeOf(e);
        this.valueAs(e.e, t);
        if (e.op === '-') this.op(0x74 + kind(t), 0);
        if (e.op === '~') { this.literal(t, -1n); this.op(t === 'J' ? 0x83 : 0x82, -slots(t)); }
        return true;
      }
      case 'choice': {
        const t = this.typeOf(e);
        const no = this.label();
        const end = this.label();
        this.branch(e.c, no, false);
        this.valueAs(e.t, t);
        this.jump(0xa7, end, 0);
        this.grow(-slots(t));
        this.place(no);
        this.valueAs(e.f, t);
        this.place(end);
        return true;
      }
      case 'binary': {
        const t = this.typeOf(e);
        if (t === STRING) { this.concat(e); return true; }
        if (t === 'Z' && !['&', '|', '^'].includes(e.op)) return this.truth(e);
        const shift = ['<<', '>>', '>>>'].includes(e.op);
        this.valueAs(e.l, t);
        if (shift) this.distance(e.r); else this.valueAs(e.r, t);
        this.arithmetic(e.op, t);
        return true;
      }
      case 'step': return this.change(e.e, (t) => { this.literal(promoted(t), t === 'F' || t === 'D' ? 1 : 1n); this.arithmetic(e.op[0], promoted(t)); this.convert(promoted(t), t); }, wanted, !e.before, e.op === '++' ? 1 : -1);
      case 'assign': {
        if (e.op === '=') return this.assign(e.to, e.e, wanted);
        const op = e.op.slice(0, -1);
        const shift = ['<<', '>>', '>>>'].includes(op);
        const small = this.constant(e.e);
        const by = small && typeof small.v === 'bigint' && 'BSCI'.includes(small.type) && (op === '+' || op === '-') && this.typeOf(e.to) === 'I' ? Number(op === '+' ? small.v : -small.v) : 0;
        return this.change(e.to, (t) => {
          if (t === STRING) { this.append(e.e, true); return; }
          const r = this.typeOf(e.e);
          const w = shift ? promoted(t) : t === 'Z' ? 'Z' : wider(t, r);
          this.convert(t, w);
          if (shift) this.distance(e.e); else this.valueAs(e.e, w);
          this.arithmetic(op, w);
          this.convert(w, t);
        }, wanted, false, Math.abs(by) < 128 ? by : 0);
      }
    }
  }
  private arithmetic(op: string, t: Type): void {
    const shift = ['<<', '>>', '>>>'].includes(op);
    this.op(ARITHMETIC[op] + kind(t), shift ? -1 : -slots(t));
  }
  private distance(e: Expr): void { // of a shift: an int, whatever is shifted
    const t = promoted(this.typeOf(e));
    this.valueAs(e, t);
    this.convert(t, 'I');
  }
  private invoke(code: number, of: string, m: Method, args: Expr[]): void {
    args.forEach((a, i) => this.valueAs(a, m.params[i].type));
    const n = m.params.reduce((s, p) => s + slots(p.type), 0) + (code === 0xb8 ? 0 : 1);
    this.op2(code, this.pool.member(code === 0xb9 ? 11 : 10, of, m.name, describe(m.params.map((p) => p.type), m.type)), 0);
    if (code === 0xb9) { this.w.u1(n); this.w.u1(0); }
    this.grow(-n);
    this.grow(slots(m.type));
  }
  // A condition as 0 or 1.
  private truth(e: Expr): true {
    const no = this.label();
    const end = this.label();
    this.branch(e, no, false);
    this.op(4, 1);
    this.jump(0xa7, end, 0);
    this.grow(-1);
    this.place(no);
    this.op(3, 1);
    this.place(end);
    return true;
  }
  // Goes to `to` when e is `on`.
  private branch(e: Expr, to: Label, on: boolean): void {
    const c = this.constant(e);
    if (c) { if ((c.v !== 0n) === on) this.jump(0xa7, to, 0); return; }
    if (e.k === 'unary' && e.op === '!') { this.branch(e.e, to, !on); return; }
    if (e.k === 'binary' && (e.op === '&&' || e.op === '||')) {
      if ((e.op === '||') === on) { this.branch(e.l, to, on); this.branch(e.r, to, on); } else {
        const past = this.label();
        this.branch(e.l, past, !on);
        this.branch(e.r, to, on);
        this.place(past);
      }
      return;
    }
    if (e.k === 'binary' && e.op in COMPARE) {
      const l = this.typeOf(e.l);
      const r = this.typeOf(e.r);
      const code = COMPARE[e.op] ^ (on ? 0 : 1);
      if (isRef(l) && isRef(r)) {
        if (r === 'N') { this.value(e.l); this.jump(0xc6 + code, to, -1); } else if (l === 'N') { this.value(e.r); this.jump(0xc6 + code, to, -1); } else { this.value(e.l); this.value(e.r); this.jump(0xa5 + code, to, -2); }
        return;
      }
      const t = l === 'Z' && r === 'Z' ? 'Z' : isNumber(l) && isNumber(r) ? wider(l, r) : this.fail(e, `${l} ${e.op} ${r}`);
      this.valueAs(e.l, t);
      const zero = this.constant(e.r);
      if ((t === 'I' || t === 'Z') && zero && zero.v === 0n) { this.jump(0x99 + code, to, -1); return; }
      this.valueAs(e.r, t);
      if (t === 'I' || t === 'Z') { this.jump(0x9f + code, to, -2); return; }
      // Of numbers that cannot be compared, every comparison but != is false.
      const less = e.op === '<' || e.op === '<=';
      this.op(t === 'J' ? 0x94 : (t === 'F' ? 0x95 : 0x97) + (less ? 1 : 0), 1 - 2 * slots(t));
      this.jump(0x99 + code, to, -1);
      return;
    }
    if (this.typeOf(e) !== 'Z') this.fail(e, 'no condition');
    this.value(e);
    this.jump(on ? 0x9a : 0x99, to, -1);
  }
  private concat(e: Expr): void {
    this.op2(0xbb, this.pool.class('java/lang/StringBuffer'), 1);
    this.op(0x59, 1);
    this.op2(0xb7, this.pool.member(10, 'java/lang/StringBuffer', '<init>', '()V'), -1);
    const parts = (x: Expr): void => {
      if (x.k === 'binary' && x.op === '+' && this.typeOf(x) === STRING && !this.constant(x)) { parts(x.l); parts(x.r); } else this.append(x, false);
    };
    parts(e);
    this.op2(0xb6, this.pool.member(10, 'java/lang/StringBuffer', 'toString', `()${STRING}`), 0);
  }
  // Appends x to the StringBuffer; or, with `alone`, to the text on the stack, of which a new text is made.
  private append(x: Expr, alone: boolean): void {
    const add = (t: Type): void => this.op2(0xb6, this.pool.member(10, 'java/lang/StringBuffer', 'append', `(${t})Ljava/lang/StringBuffer;`), -slots(t));
    if (alone) {
      this.op2(0xbb, this.pool.class('java/lang/StringBuffer'), 1);
      this.op(0x59, 1);
      this.op2(0xb7, this.pool.member(10, 'java/lang/StringBuffer', '<init>', '()V'), -1);
      this.op(0x5f, 0);
      add(STRING);
    }
    const t = this.typeOf(x);
    const as = t === 'B' || t === 'S' ? 'I' : t.length === 1 && t !== 'N' ? t : t === STRING ? STRING : OBJECT;
    this.valueAs(x, as);
    add(as);
    if (alone) this.op2(0xb6, this.pool.member(10, 'java/lang/StringBuffer', 'toString', `()${STRING}`), 0);
  }
  private assign(to: Expr, e: Expr, wanted: boolean): boolean {
    const t = this.typeOf(to);
    const l = to.k === 'name' ? this.find(to.name) : null;
    const keep = (one: number, two: number): void => { if (wanted) this.op(slots(t) === 2 ? two : one, slots(t)); };
    if (l) { this.valueAs(e, t); keep(0x59, 0x5c); this.store(t, l.slot); } else if (to.k === 'index') {
      this.value(to.of);
      this.valueAs(to.at, 'I');
      this.valueAs(e, t);
      keep(0x5b, 0x5e);
      this.storeElement(t);
    } else if (to.k === 'name' || to.k === 'field') {
      const { of, f, object } = this.fieldOf(to);
      const at = this.pool.member(9, of, f.name, f.type);
      if (f.flags & STATIC) { this.valueAs(e, t); keep(0x59, 0x5c); this.op2(0xb3, at, -slots(t)); } else { this.value(object!); this.valueAs(e, t); keep(0x5a, 0x5d); this.op2(0xb5, at, -1 - slots(t)); }
    } else this.fail(to, 'nothing that a value can be given to');
    return wanted;
  }
  // Changes what `to` holds, with the value before (`before`) or after it left on the stack when wanted. `by`: the change of an int by a
  // small number, or 0.
  private change(to: Expr, f: (t: Type) => void, wanted: boolean, before: boolean, by: number): boolean {
    const t = this.typeOf(to);
    const l = to.k === 'name' ? this.find(to.name) : null;
    if (l && t === 'I' && by !== 0) {
      if (wanted && before) this.load(t, l.slot);
      if (l.slot > 255) { this.w.u1(0xc4); this.w.u1(0x84); this.w.u2(l.slot); this.w.u2(by); } else { this.w.u1(0x84); this.w.u1(l.slot); this.w.u1(by); }
      if (wanted && !before) this.load(t, l.slot);
      return wanted;
    }
    const two = slots(t) === 2;
    const keep = (codes: [number, number]): void => { if (wanted) this.op(codes[two ? 1 : 0], slots(t)); };
    const around = (under: [number, number], store: () => void): void => { if (before) keep(under); f(t); if (!before) keep(under); store(); };
    if (l) { this.load(t, l.slot); around([0x59, 0x5c], () => this.store(t, l.slot)); } else if (to.k === 'index') {
      this.value(to.of);
      this.valueAs(to.at, 'I');
      this.op(0x5c, 2);
      this.loadElement(t);
      around([0x5b, 0x5e], () => this.storeElement(t));
    } else if (to.k === 'name' || to.k === 'field') {
      const { of, f: field, object } = this.fieldOf(to);
      const at = this.pool.member(9, of, field.name, field.type);
      if (field.flags & STATIC) { this.op2(0xb2, at, slots(t)); around([0x59, 0x5c], () => this.op2(0xb3, at, -slots(t))); } else {
        this.value(object!);
        this.op(0x59, 1);
        this.op2(0xb4, at, slots(t) - 1);
        around([0x5a, 0x5d], () => this.op2(0xb5, at, -1 - slots(t)));
      }
    } else this.fail(to, 'nothing that a value can be given to');
    return wanted;
  }

  // ----- statements -----
  // What each `try` around does last, before a jump out of the innermost ones, down to `n` of them.
  private leave(n: number): void {
    const all = this.tries;
    for (let i = all.length - 1; i >= n; i--) {
      this.tries = all.slice(0, i);
      const from = this.here;
      all[i].last();
      all[i].gaps.push([from, this.here]);
      if (!this.live) break;
    }
    this.tries = all;
  }
  private stmt(s: Stmt): void {
    if (!this.live) return; // nothing goes there
    switch (s.k) {
      case 'block': this.inScope(() => { for (const x of s.body) this.stmt(x); }); return;
      case 'local': {
        const t = this.whole(s.type, s.line);
        if (s.init) this.valueAs(s.init, t);
        const slot = this.local(s.name, t);
        if (s.init) this.store(t, slot);
        return;
      }
      case 'expr': this.effect(s.e); return;
      case 'if': {
        const no = this.label();
        this.branch(s.c, no, false);
        this.stmt(s.t);
        if (!s.f) { this.place(no); return; }
        const end = this.label();
        if (this.live) this.jump(0xa7, end, 0);
        this.place(no);
        this.stmt(s.f);
        this.place(end);
        return;
      }
      case 'loop': this.loop(s, ''); return;
      case 'each': this.each(s, ''); return;
      case 'label': {
        if (s.body.k === 'each') { this.each(s.body, s.label); return; }
        if (s.body.k === 'loop') { this.loop(s.body, s.label); return; }
        const end = this.label();
        this.targets.push({ label: s.label, onBreak: end, onContinue: null, tries: this.tries.length });
        this.stmt(s.body);
        this.targets.pop();
        this.place(end);
        return;
      }
      case 'break': case 'continue': {
        const t = [...this.targets].reverse().find((x) => (s.label ? x.label === s.label : s.k === 'break' || x.onContinue !== null) && (s.label !== '' || x.label === '' || x.onContinue !== null));
        const to = t && (s.k === 'break' ? t.onBreak : t.onContinue);
        if (!to) this.fail(s, `nowhere to ${s.k} to`);
        this.leave(t.tries);
        if (this.live) this.jump(0xa7, to, 0);
        return;
      }
      case 'return': {
        const t = this.m.type;
        if (s.e) this.valueAs(s.e, t);
        if (s.e && this.tries.length) {
          this.inScope(() => { const at = this.local('', t); this.store(t, at); this.leave(0); if (this.live) this.load(t, at); });
          if (!this.live) return;
        } else this.leave(0);
        if (this.live) this.op(s.e ? 0xac + kind(t) : 0xb1, s.e ? -slots(t) : 0);
        return;
      }
      case 'throw': this.value(s.e); this.op(0xbf, -1); return;
      case 'switch': this.choose(s); return;
      case 'try': this.attempt(s.body, s.catches, s.last ? () => this.stmt(s.last!) : null); return;
      case 'sync': this.inScope(() => {
        const at = this.local('', OBJECT);
        this.value(s.e);
        this.op(0x59, 1);
        this.store(OBJECT, at);
        this.op(0xc2, -1);
        this.attempt(s.body, [], () => { this.load(OBJECT, at); this.op(0xc3, -1); });
      });
    }
  }
  private each(s: Stmt & { k: 'each' }, label: string): void { // over an array
    const { line } = s;
    const name = (n: string): Expr => ({ k: 'name', name: `${n} ${s.name}`, line }); // no name of the program's
    const length: Expr = { k: 'field', of: name('all'), name: 'length', line };
    const item: Stmt = { k: 'local', type: s.type, name: s.name, init: { k: 'index', of: name('all'), at: name('i'), line }, line };
    this.inScope(() => {
      this.stmt({ k: 'local', type: this.typeOf(s.of), name: `all ${s.name}`, init: s.of, line });
      this.loop({
        k: 'loop', first: [{ k: 'local', type: 'I', name: `i ${s.name}`, init: { k: 'lit', type: 'I', v: 0n, line }, line }], c: { k: 'binary', op: '<', l: name('i'), r: length, line },
        next: [{ k: 'expr', e: { k: 'step', op: '++', e: name('i'), before: false, line }, line }], body: { k: 'block', body: [item, s.body], line }, atEnd: false, line,
      }, label);
    });
  }
  private loop(s: Stmt & { k: 'loop' }, label: string): void {
    this.inScope(() => {
      for (const x of s.first) this.stmt(x);
      const top = this.label();
      const next = this.label();
      const end = this.label();
      const test = this.label();
      const always = s.c === null || this.constant(s.c)?.v === 1n;
      if (!always && !s.atEnd) this.jump(0xa7, test, 0);
      top.depth = this.depth;
      this.place(top);
      this.targets.push({ label, onBreak: end, onContinue: next, tries: this.tries.length });
      this.stmt(s.body);
      this.targets.pop();
      this.place(next);
      for (const x of s.next) this.stmt(x);
      this.place(test);
      if (this.live) { if (always) this.jump(0xa7, top, 0); else this.branch(s.c!, top, true); }
      this.place(end);
    });
  }
  private choose(s: Stmt & { k: 'switch' }): void {
    this.valueAs(s.e, 'I');
    const end = this.label();
    const arms = s.arms.map(() => this.label());
    let other = end;
    const cases: [number, Label][] = [];
    s.arms.forEach((a, i) => {
      for (const l of a.labels) {
        if (!l) { other = arms[i]; continue; }
        const c = this.constant(l);
        if (!c || typeof c.v !== 'bigint') this.fail(l, 'no constant');
        cases.push([Number(c.v), arms[i]]);
      }
    });
    cases.sort((a, b) => a[0] - b[0]);
    const from = this.here;
    const least = cases[0]?.[0] ?? 0;
    const range = cases.length ? cases[cases.length - 1][0] - least + 1 : 0;
    const table = cases.length > 0 && range <= cases.length * 2 + 8;
    this.op(table ? 0xaa : 0xab, -1);
    while (this.here % 4) this.w.u1(0);
    const go = (l: Label): void => { if (l.depth < 0) l.depth = this.depth; l.uses.push({ from, at: this.here, wide: true }); this.w.u4(0); };
    go(other);
    if (table) {
      const by = new Map(cases);
      this.w.u4(least);
      this.w.u4(least + range - 1);
      for (let i = 0; i < range; i++) go(by.get(least + i) ?? other);
    } else {
      this.w.u4(cases.length);
      for (const [v, l] of cases) { this.w.u4(v); go(l); }
    }
    this.live = false;
    this.targets.push({ label: '', onBreak: end, onContinue: null, tries: this.tries.length });
    this.inScope(() => s.arms.forEach((a, i) => { this.place(arms[i]); for (const x of a.body) this.stmt(x); }));
    this.targets.pop();
    this.place(end);
  }
  // A body, what is done with exceptions of some classes, and what is done last, whichever way it ends.
  private attempt(body: Stmt, catches: { type: Type; name: string; body: Stmt }[], last: (() => void) | null): void {
    const end = this.label();
    const guard = (from: number, to: number, gaps: [number, number][], at: number, type: number): void => {
      let a = from;
      for (const [x, y] of [...gaps].sort((p, q) => p[0] - q[0]).concat([[to, to]])) { if (x > a) this.handlers.push({ from: a, to: x, at, type }); a = Math.max(a, y); }
    };
    const own = { last: last ?? (() => {}), from: this.here, gaps: [] as [number, number][] };
    const inner = { last: () => {}, from: this.here, gaps: [] as [number, number][] };
    const depth = this.depth;
    this.tries.push(own, inner);
    const from = this.here;
    this.stmt(body);
    const to = this.here;
    // Whatever is thrown: the depth is 1.
    const finish = (): void => {
      if (!this.live) return;
      const a = this.here;
      const all = this.tries;
      this.tries = all.slice(0, all.indexOf(own));
      own.last();
      own.gaps.push([a, this.here]);
      this.tries = all;
      if (this.live) this.jump(0xa7, end, 0);
    };
    finish();
    // A jump out of the body does what is done last, outside of what the body guards.
    const gaps = own.gaps.filter(([a]) => a < to);
    for (const c of catches) {
      const type = this.whole(c.type, 0);
      this.live = true;
      this.depth = depth;
      this.grow(1);
      guard(from, to, gaps, this.here, this.pool.class(className(type)));
      this.inScope(() => { this.store(type, this.local(c.name, type)); this.stmt(c.body); });
      finish();
    }
    this.tries.length -= 2;
    if (last) {
      this.live = true;
      this.depth = depth;
      this.grow(1);
      const at = this.here;
      guard(from, at, own.gaps, at, 0);
      this.inScope(() => { const slot = this.local('', OBJECT); this.store(OBJECT, slot); last(); if (this.live) { this.load(OBJECT, slot); this.op(0xbf, -1); } });
    }
    this.live = false;
    this.depth = depth;
    this.place(end);
  }
}

class ClassWriter {
  private readonly p: Program;
  private readonly c: Class;
  constructor(p: Program, c: Class) { this.p = p; this.c = c; }
  bytes(): Uint8Array {
    const { c, p } = this;
    const pool = new Pool();
    const w = new ByteWriter();
    w.u2(c.flags);
    w.u2(pool.class(c.name));
    w.u2(c.up ? pool.class(className(c.up)) : 0);
    w.u2(c.interfaces.length);
    for (const i of c.interfaces) w.u2(pool.class(className(i)));
    w.u2(c.fields.length);
    // A constant's value is in its field; code gives the others theirs.
    const held = new Set<string>();
    for (const f of c.fields) {
      const v = f.flags & STATIC ? p.constantField(c.name, f.name) : null;
      w.u2(f.flags); w.u2(pool.utf8(f.name)); w.u2(pool.utf8(f.type)); w.u2(v ? 1 : 0);
      if (v) { held.add(f.name); w.u2(pool.utf8('ConstantValue')); w.u4(2); w.u2(pool.constant(v.type, v.v)); }
    }
    const methods = [...c.methods];
    const first = c.first.filter((x) => !(x.k === 'expr' && x.e.k === 'assign' && x.e.to.k === 'name' && held.has(x.e.to.name)));
    if (first.length) methods.push({ name: '<clinit>', params: [], type: 'V', flags: STATIC, throws: [], body: { k: 'block', body: first, line: c.line }, at: 0, line: c.line });
    w.u2(methods.length);
    for (const m of methods) {
      w.u2(m.flags);
      w.u2(pool.utf8(m.name));
      w.u2(pool.utf8(describe(m.params.map((x) => x.type), m.type)));
      if (!m.body !== ((m.flags & (ABSTRACT | NATIVE)) !== 0)) throw new JavaError(`${c.file}:${m.line}: ${m.name} ${m.body ? 'has' : 'lacks'} a body`);
      const attributes: [string, number[]][] = [];
      if (m.body) attributes.push(['Code', new Code(p, c, m, pool).attribute()]);
      if (m.throws.length) { const x = new ByteWriter(); x.u2(m.throws.length); for (const t of m.throws) x.u2(pool.class(className(t))); attributes.push(['Exceptions', x.b]); }
      if (m.at) { const x = new ByteWriter(); x.u2(m.at); attributes.push(['At', x.b]); }
      w.u2(attributes.length);
      for (const [name, b] of attributes) { w.u2(pool.utf8(name)); w.u4(b.length); w.all(b); }
    }
    w.u2(1);
    w.u2(pool.utf8('SourceFile'));
    const file = pool.utf8(c.file.split('/').pop()!);
    w.u4(2);
    w.u2(file);
    const out = new ByteWriter();
    out.u4(0xcafebabe);
    out.u2(0);
    out.u2(49);
    out.u2(pool.count);
    out.all(pool.w.b);
    out.all(w.b);
    return Uint8Array.from(out.b);
  }
}

