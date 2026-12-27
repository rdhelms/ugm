// Syntax tree of the UGM description language, version 0, and the parser that builds it from source text.
//
// Grammar (EBNF; `{ x }` is zero or more x, `[ x ]` is optional x):
//
//   file       = { component | extend | fn | const | link | rules }
//   component  = "component" IDENT [ "(" cparam { "," cparam } ")" ] "{" { member } "}"
//              | "component" IDENT "=" IDENT [ "(" IDENT "=" expr { "," IDENT "=" expr } ")" ] ";"
//                                           (a model: the second component with the parameters given set; an
//                                           instance of the model is an instance of that component with those
//                                           parameters, and may set the others, each of which has its default
//                                           where the instance does not)
//   extend     = "extend" IDENT "{" { member } "}"     (more members of the component IDENT, which another declaration
//                                           begins: the component has its own members, then these, as if one text held
//                                           them all, so that a large component can be written in several files)
//   cparam     = IDENT ":" type [ "=" expr ]       (a constant of each instance, set by "inst"; expr is its default)
//   member     = ("in" | "out") IDENT ":" type ";"
//              | "reg" IDENT ":" type [ "=" expr ] ";"
//              | "mem" IDENT ":" type "[" expr "]" [ "=" IDENT ] ";"   (IDENT names a table of the memory's width
//                                                 and size: the memory's contents at power-on; without it, all 0)
//              | "wire" IDENT ":" type ";"
//              | "inst" IDENT ":" IDENT [ "(" setting { "," setting } ")" ] [ "clock" IDENT ] ";"
//                                           (with "clock" s: the instance ticks only in the ticks in which s, a u1
//                                           signal of this component, is 1; in the others, the tick bodies of the
//                                           instance and of every instance inside it do not run, so that its state
//                                           holds. Its signals are settled in every tick. Instances whose clocks are
//                                           slower than the root's tick, or not a whole fraction of it, are joined
//                                           this way in one machine)
//              | "join" IDENT "," IDENT ";"   (two instances of this component: each input of either that has the name of an
//                                           output of the other is driven by that output, which has its width. The
//                                           two have at least one such input. An input that is joined is driven
//                                           nowhere else)
//              | "comb" block | "tick" block | fn | proc | const
//              | "host" IDENT IDENT "(" [ hostarg { "," hostarg } ] ")" ";"
//   hostarg    = IDENT "=" ( expr | "[" hostitem { "," hostitem } "]" )
//   hostitem   = expr | TEXT              (a TEXT in a host list is one item: a name, such as a button's label)
//   setting    = IDENT "=" expr             (a parameter of the instance's component, set to a constant expression; or
//                                           state that this component gives the instance, which the instance holds in
//                                           place of its own: to a memory of that component, a memory of this one of
//                                           the same width and size; to a register, a register of this one of the same
//                                           width, or element k of a memory of this one of the same width, written
//                                           M[k] with k a constant expression)
//              | IDENT "[" IDENT "]" "=" IDENT "[" expr "]"
//                                           (m[i] = M[e]: each element i of the instance's memory m is element e of
//                                           memory M of this component, of the same width; e reads i, a value of as
//                                           many bits as m's highest index needs, and constants, and lies within M)
//              (State given is declared before the instance. It keeps its own power-on value; a power-on value that
//              the instance's component declares for the memory or register given is not used.)
//   fn         = "fn" IDENT "(" [ param { "," param } ] ")" "->" type [ "same_as" IDENT "." IDENT ] block
//                                          ("same_as" changes nothing that the fn is. It says that WebAssembly's
//                                          instruction of that name (instructions.ts) gives, for all operands, the
//                                          bits that the block does, where that says 0x7FC00000 or 0x7FF8000000000000
//                                          for every result that is no number, so that a tier may use the instruction)
//   proc       = "proc" IDENT "(" [ param { "," param } ] ")" block
//   param      = IDENT ":" type
//   const      = "const" IDENT ":" type [ "[" expr "]" ] "=" ( expr | "[" item { "," item } [","] "]" | TEXT ) ";"
//   item       = expr [ ";" expr ] | TEXT  (a TEXT among the values of a table stands for the code of each character;
//                                         "v ; n" stands for n values v, n a constant expression, which may be 0)
//   link       = "link" IDENT "{" "lower" root ";" "higher" root ";" "at" "lower" point ";" [ "at" "higher" point ";" ]
//                { path [ "[" IDENT "]" ] "=" ( expr | path "[" expr ".." expr "]" ) [ "when" expr ] ";" } "}"
//              (a mapping from the state of the lower root component to the state of the higher one; see link.ts;
//              a path that names an instance maps every register and memory below it, from the same paths below the
//              lower instance that expr names; m[a .. b] is the elements a to b - 1 of lower memory m, a and b
//              constant, from which a higher memory of b - a elements is mapped; m[i] = expr maps each element i of
//              higher memory m from expr, in which i is the element's index; a map with "when" expr, a u1 expression
//              over the lower Design's state and signals, is compared only at the corresponding ticks at which it is 1)
//   rules      = "rules" IDENT "{" "machine" IDENT ";" "at" point ";" { place | member } "}"
//              (rules that a machine is given beside its own: state, and a tick block that reads and writes the state of
//              the machine as well. The machine is a root component, or a component that the root is a model of. A root
//              with rules (root, "with") has all that the root has, and an instance of these members, named by the
//              rules. In the rules, the state and the signals of the machine are "machine." and their path. The tick
//              bodies of the rules run only in the ticks of `point`, after every tick body of the machine, and so read
//              its state as the machine's own tick leaves it, and its signals as they are settled in that tick. The
//              members are those of a component but for ports and host declarations)
//   place      = "place" IDENT "=" expr ";" (a name, in the rules, for a place that the machine keeps a value in: a
//                                           register, an element of a memory, bits of either, or cat() of such places.
//                                           The name reads as the expression; an assignment to it writes the place,
//                                           and for a cat() writes each of its places its own bits, the first first)
//   root       = IDENT [ "(" IDENT "=" NUMBER { "," IDENT "=" NUMBER } ")" ] [ "with" IDENT { "," IDENT } ]
//                                          (a component, with values for some of its parameters, and the rules that it
//                                          is given, whose tick bodies run in this order)
//   point      = path [ "when" expr ]       (the ticks in which u1 signal path is 1 and, when given, the u1 expr over
//                                           that Design's state and signals is 1)
//   path       = IDENT { "." IDENT }
//   type       = "u" DIGITS                 (an N-bit value, N >= 1)
//              | "u" "(" expr ")"           (an N-bit value, N the value of a constant expression of the scope in
//                                           which the type is written: a component's parameters and constants, and
//                                           the global constants; not the type of a component's parameter)
//   block      = "{" { stmt } "}"
//   stmt       = ("let" | "var") IDENT [ ":" type ] "=" expr ";"
//              | lvalue "=" expr ";"
//              | "if" expr block [ "else" ( block | ifstmt ) ]
//              | "match" expr "{" { pattern { "|" pattern } "=>" block } "}"
//              | "for" IDENT ":" type "in" expr ".." expr [ "same_path" "(" expr { "," expr } ")" ] block
//                                          (from inclusive, to exclusive, both constant. "same_path" changes nothing
//                                          that the loop does. It says that two steps of the loop at whose starts
//                                          these expressions have the same values mostly take the same branches, so
//                                          that a tier may prepare code for the steps that follow such a start: in a
//                                          processor's description, the address of the instruction and what else
//                                          decides how it is decoded. The expressions do not read the loop's own local)
//              | IDENT "(" [ expr { "," expr } ] ")" ";"             (procedure call)
//              | "return" [ expr ] ";"
//   pattern    = NUMBER | IDENT [ "." IDENT ] | "_"   (IDENT names a constant, C.IDENT a constant of component C; a binary or hexadecimal NUMBER may
//                                                 contain "?" digits, which match any bit; "_" matches anything)
//   expr       = or [ "?" expr ":" expr ]
//   precedence, loosest first: "||", "&&", comparisons (non-associative), "|", "^", "&", "<<" ">>", "+" "-",
//              "*" "/" "%", unary "!" "~" "-", postfix x[i] x[hi:lo] a.b f(...)
//   a.b is a port of instance a, or constant b of component a (or, in a link, the state or signal at path a.b)
//   NUMBER     = DIGITS | "0x" HEX | "0b" BIN | DIGITS "'" ("d" DIGITS | "h" HEX | "b" BIN)   ("_" separates digits)
//
// A NUMBER without a width ("unsized") takes its width from where it is used; a NUMBER written as W'... has width W.
// TEXT is '"', then characters from " " to "~" other than '"', then '"'. It gives a table one value per character:
// the character's ASCII code, an unsized number.

export type Pos = { file: string; line: number; col: number };

export class DescriptionError extends Error {
  readonly pos: Pos | null;
  constructor(message: string, pos: Pos | null) {
    super(pos ? `${pos.file}:${pos.line}:${pos.col}: ${message}` : message);
    this.pos = pos;
  }
}

export type Num = {
  value: bigint;
  width: number | null; // null: unsized
  care: bigint | null; // null: every bit is given; otherwise the bits that a pattern compares
  digitBits: number; // number of bits written by the digits (for patterns with "?")
};

export type Expr =
  | { k: 'num'; pos: Pos; num: Num }
  | { k: 'name'; pos: Pos; name: string }
  | { k: 'member'; pos: Pos; obj: string; name: string }
  | { k: 'index'; pos: Pos; base: Expr; index: Expr }
  | { k: 'slice'; pos: Pos; base: Expr; hi: Expr; lo: Expr }
  | { k: 'unary'; pos: Pos; op: '!' | '~' | '-'; e: Expr }
  | { k: 'binary'; pos: Pos; op: BinaryOp; l: Expr; r: Expr }
  | { k: 'cond'; pos: Pos; c: Expr; t: Expr; f: Expr }
  | { k: 'call'; pos: Pos; name: string; args: Expr[] };

export type BinaryOp =
  | '||' | '&&'
  | '==' | '!=' | '<' | '<=' | '>' | '>='
  | '|' | '^' | '&' | '<<' | '>>' | '+' | '-' | '*' | '/' | '%';

export type Pattern = { pos: Pos; num: Num | null; name: string | null }; // both null: "_", matches every value

export type Stmt =
  | { k: 'let'; pos: Pos; name: string; mutable: boolean; width: Width | null; init: Expr }
  | { k: 'assign'; pos: Pos; target: Expr; value: Expr }
  | { k: 'if'; pos: Pos; cond: Expr; then: Stmt[]; else: Stmt[] | null }
  | { k: 'match'; pos: Pos; subject: Expr; arms: { pos: Pos; patterns: Pattern[]; body: Stmt[] }[] }
  | { k: 'for'; pos: Pos; name: string; width: Width; from: Expr; to: Expr; samePath: Expr[]; body: Stmt[] }
  | { k: 'call'; pos: Pos; name: string; args: Expr[] }
  | { k: 'return'; pos: Pos; value: Expr | null };

// A width: a number of bits, or a constant expression that gives one (type "u(expr)").
export type Width = number | Expr;

export type Param = { pos: Pos; name: string; width: Width };

export type FnDecl = { k: 'fn'; pos: Pos; name: string; params: Param[]; ret: Width; sameAs: string | null; body: Stmt[] };
export type ProcDecl = { k: 'proc'; pos: Pos; name: string; params: Param[]; body: Stmt[] };

export type HostItem = Expr | { k: 'text'; pos: Pos; s: string };
export type HostArg = { pos: Pos; key: string; value: Expr | HostItem[] };

export type Member =
  | { k: 'port'; pos: Pos; dir: 'in' | 'out'; name: string; width: Width }
  | { k: 'reg'; pos: Pos; name: string; width: Width; init: Expr | null }
  | { k: 'mem'; pos: Pos; name: string; width: Width; size: Expr; init: { s: string; pos: Pos } | null }
  | { k: 'wire'; pos: Pos; name: string; width: Width }
  | { k: 'inst'; pos: Pos; name: string; component: string; args: Setting[]; clock: { name: string; pos: Pos } | null }
  | { k: 'join'; pos: Pos; a: { name: string; pos: Pos }; b: { name: string; pos: Pos } }
  | { k: 'comb'; pos: Pos; body: Stmt[] }
  | { k: 'tick'; pos: Pos; body: Stmt[] }
  | FnDecl
  | ProcDecl
  | ConstDecl
  | { k: 'host'; pos: Pos; kind: string; name: string; args: HostArg[] };

// A setting of an instance: `index` is null for "name = value", and names the element's index for "name[index] = value".
export type Setting = { pos: Pos; name: string; index: string | null; value: Expr };

export type ComponentParam = { pos: Pos; name: string; width: number; default: Expr | null };
// model: for a component declared as a model of another (it then has no parameters and no members of its own), that
// component and the parameters set; null for a component declared with its members.
export type ModelOf = { pos: Pos; component: string; args: Setting[] };
export type ExtendDecl = { k: 'extend'; pos: Pos; component: string; members: Member[] };
export type ComponentDecl = { k: 'component'; pos: Pos; name: string; params: ComponentParam[]; members: Member[]; model: ModelOf | null };

// A value of a table's list, or `count` copies of it ("v ; n").
export type TableItem = Expr | { k: 'repeat'; pos: Pos; value: Expr; count: Expr };

export type ConstDecl = {
  k: 'const';
  pos: Pos;
  name: string;
  width: Width;
  size: Expr | null; // null: a single value; otherwise a table of `size` values
  init: Expr | TableItem[];
};

export type LinkDecl = {
  k: 'link';
  pos: Pos;
  name: string;
  lower: string; // a root, as elaborate.ts's parseRoot reads it
  higher: string; // likewise
  atLower: LinkPoint;
  atHigher: LinkPoint | null;
  maps: LinkMapDecl[];
};

export type LinkPoint = { pos: Pos; path: string; when: Expr | null };

// A map of a higher register or memory: from an expression, or (`from`) from elements first .. end - 1 of a lower memory.
// `index`, when given, names the index of each element of a higher memory in `value`, which maps that element.
// `when`, when given, is the condition at which the map is compared.
export type LinkMapDecl =
  | { pos: Pos; path: string; index: string | null; value: Expr; from: null; when: Expr | null }
  | { pos: Pos; path: string; index: null; value: null; from: { pos: Pos; path: string; first: Expr; end: Expr }; when: Expr | null };

// `place`: an expression that names where a value is kept (grammar, place).
export type PlaceDecl = { k: 'place'; pos: Pos; name: string; value: Expr };
export type RulesDecl = { k: 'rules'; pos: Pos; name: string; machine: { name: string; pos: Pos }; at: LinkPoint; places: PlaceDecl[]; members: Member[] };

export type Decl = ComponentDecl | FnDecl | ConstDecl | LinkDecl | RulesDecl;
export type FileDecl = Decl | ExtendDecl;

// ---------------------------------------------------------------------------------------------------------------
// Lexer

type Tok =
  | { t: 'ident'; pos: Pos; s: string }
  | { t: 'num'; pos: Pos; num: Num; s: string }
  | { t: 'punct'; pos: Pos; s: string }
  | { t: 'text'; pos: Pos; s: string }
  | { t: 'eof'; pos: Pos; s: '' };

const PUNCT = [
  '=>', '==', '!=', '<=', '>=', '<<', '>>', '&&', '||', '..', '->',
  '{', '}', '(', ')', '[', ']', ';', ':', ',', '.', '=', '<', '>', '+', '-', '*', '/', '%', '&', '|', '^', '~', '!', '?', '_',
];

const KEYWORDS = new Set([
  'component', 'in', 'out', 'reg', 'mem', 'wire', 'inst', 'comb', 'tick', 'fn', 'proc', 'host',
  'let', 'var', 'if', 'else', 'match', 'for', 'return', 'const', 'link',
]);

function digitsToNum(digits: string, radix: 2 | 10 | 16, pos: Pos): { value: bigint; care: bigint | null; bits: number } {
  const ds = digits.replace(/_/g, '');
  if (ds.length === 0) throw new DescriptionError('number has no digits', pos);
  const bitsPer = radix === 2 ? 1 : 4;
  let value = 0n;
  let care = 0n;
  let wild = false;
  for (const ch of ds) {
    if (ch === '?') {
      if (radix === 10) throw new DescriptionError('"?" is only allowed in binary and hexadecimal numbers', pos);
      wild = true;
      value = value << BigInt(bitsPer);
      care = care << BigInt(bitsPer);
      continue;
    }
    const d = parseInt(ch, radix);
    if (Number.isNaN(d)) throw new DescriptionError(`invalid digit "${ch}"`, pos);
    if (radix === 10) {
      value = value * 10n + BigInt(d);
    } else {
      value = (value << BigInt(bitsPer)) | BigInt(d);
      care = (care << BigInt(bitsPer)) | BigInt((1 << bitsPer) - 1);
    }
  }
  const bits = radix === 10 ? 0 : ds.length * bitsPer;
  return { value, care: wild ? care : null, bits };
}

function lex(src: string, file: string): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  let line = 1;
  let lineStart = 0;
  const here = (): Pos => ({ file, line, col: i - lineStart + 1 });
  while (i < src.length) {
    const c = src[i];
    if (c === '\n') { i++; line++; lineStart = i; continue; }
    if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
    if (c === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const start = here();
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] === '\n') { line++; lineStart = i + 1; }
        i++;
      }
      if (i >= src.length) throw new DescriptionError('unterminated comment', start);
      i += 2;
      continue;
    }
    const pos = here();
    if (/[A-Za-z]/.test(c) || (c === '_' && /[A-Za-z0-9_]/.test(src[i + 1] ?? ''))) {
      let j = i;
      while (j < src.length && /[A-Za-z0-9_]/.test(src[j])) j++;
      toks.push({ t: 'ident', pos, s: src.slice(i, j) });
      i = j;
      continue;
    }
    if (/[0-9]/.test(c)) {
      let j = i;
      while (j < src.length && /[A-Za-z0-9_?']/.test(src[j])) j++;
      const s = src.slice(i, j);
      toks.push({ t: 'num', pos, num: parseNumber(s, pos), s });
      i = j;
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      while (j < src.length && src[j] !== '"') {
        if (src[j] < ' ' || src[j] > '~') throw new DescriptionError('text holds only the characters from " " to "~"', { file, line, col: j - lineStart + 1 });
        j++;
      }
      if (j >= src.length) throw new DescriptionError('unterminated text', pos);
      toks.push({ t: 'text', pos, s: src.slice(i + 1, j) });
      i = j + 1;
      continue;
    }
    const p = PUNCT.find((q) => src.startsWith(q, i));
    if (!p) throw new DescriptionError(`unexpected character "${c}"`, pos);
    toks.push({ t: 'punct', pos, s: p });
    i += p.length;
  }
  toks.push({ t: 'eof', pos: here(), s: '' });
  return toks;
}

function parseNumber(s: string, pos: Pos): Num {
  const sized = /^([0-9]+)'([dhb])(.*)$/.exec(s);
  if (sized) {
    const width = Number(sized[1]);
    if (!(width >= 1)) throw new DescriptionError(`invalid width in "${s}"`, pos);
    const radix = sized[2] === 'd' ? 10 : sized[2] === 'h' ? 16 : 2;
    const { value, care } = digitsToNum(sized[3], radix, pos);
    const mask = (1n << BigInt(width)) - 1n;
    if (value > mask) throw new DescriptionError(`"${s}" does not fit in ${width} bits`, pos);
    if (care !== null && (care & ~mask) !== 0n) throw new DescriptionError(`"${s}" has more digits than ${width} bits`, pos);
    return { value, width, care: care === null ? null : care & mask, digitBits: width };
  }
  let r: { value: bigint; care: bigint | null; bits: number };
  if (s.startsWith('0x')) r = digitsToNum(s.slice(2), 16, pos);
  else if (s.startsWith('0b')) r = digitsToNum(s.slice(2), 2, pos);
  else if (/^[0-9_]+$/.test(s)) r = digitsToNum(s, 10, pos);
  else throw new DescriptionError(`invalid number "${s}"`, pos);
  return { value: r.value, width: null, care: r.care, digitBits: r.bits };
}

// ---------------------------------------------------------------------------------------------------------------
// Parser

export function parseWidth(s: string): number | null {
  const m = /^u([1-9][0-9]*)$/.exec(s);
  return m ? Number(m[1]) : null;
}

class Parser {
  private toks: Tok[];
  private p = 0;
  constructor(toks: Tok[]) { this.toks = toks; }

  private peek(o = 0): Tok { return this.toks[Math.min(this.p + o, this.toks.length - 1)]; }
  private next(): Tok { return this.toks[this.p++]; }
  private is(s: string, o = 0): boolean {
    const t = this.peek(o);
    return (t.t === 'punct' || t.t === 'ident') && t.s === s;
  }
  private accept(s: string): boolean {
    if (this.is(s)) { this.p++; return true; }
    return false;
  }
  private expect(s: string): Tok {
    const t = this.peek();
    if (!this.is(s)) throw new DescriptionError(`expected "${s}", found "${t.s || 'end of file'}"`, t.pos);
    return this.next();
  }
  private ident(): { s: string; pos: Pos } {
    const t = this.peek();
    if (t.t !== 'ident' || KEYWORDS.has(t.s)) throw new DescriptionError(`expected a name, found "${t.s || 'end of file'}"`, t.pos);
    this.p++;
    return { s: t.s, pos: t.pos };
  }
  // A type whose width is a constant expression, or a number.
  private type(): Width {
    if (this.peek().t === 'ident' && this.peek().s === 'u' && this.peek(1).s === '(') {
      this.p++;
      this.expect('(');
      const e = this.expr();
      this.expect(')');
      return e;
    }
    return this.typeNumber();
  }

  private typeNumber(): number {
    const t = this.peek();
    const w = t.t === 'ident' ? parseWidth(t.s) : null;
    if (w === null) throw new DescriptionError(`expected a type such as u8, found "${t.s || 'end of file'}"`, t.pos);
    this.p++;
    return w;
  }

  file(): FileDecl[] {
    const decls: FileDecl[] = [];
    while (this.peek().t !== 'eof') {
      if (this.is('component')) decls.push(this.component());
      else if (this.peek().s === 'extend') decls.push(this.extend());
      else if (this.is('fn')) decls.push(this.fn());
      else if (this.is('const')) decls.push(this.constDecl());
      else if (this.is('link')) decls.push(this.link());
      else if (this.is('rules')) decls.push(this.rules());
      else throw new DescriptionError(`expected "component", "extend", "fn", "const", "link" or "rules", found "${this.peek().s}"`, this.peek().pos);
    }
    return decls;
  }

  private path(): { pos: Pos; path: string } {
    const first = this.ident();
    let path = first.s;
    while (this.accept('.')) path += `.${this.ident().s}`;
    return { pos: first.pos, path };
  }

  private link(): LinkDecl {
    const pos = this.expect('link').pos;
    const name = this.ident().s;
    this.expect('{');
    this.expect('lower');
    const lower = this.root();
    this.expect(';');
    this.expect('higher');
    const higher = this.root();
    this.expect(';');
    this.expect('at');
    this.expect('lower');
    const atLower = this.point();
    this.expect(';');
    let atHigher: LinkPoint | null = null;
    if (this.accept('at')) {
      this.expect('higher');
      atHigher = this.point();
      this.expect(';');
    }
    const maps: LinkMapDecl[] = [];
    while (!this.accept('}')) {
      const target = this.path();
      if (this.accept('[')) {
        const index = this.ident().s;
        this.expect(']');
        this.expect('=');
        const value = this.expr();
        maps.push({ pos: target.pos, path: target.path, index, value, from: null, when: this.accept('when') ? this.expr() : null });
      } else {
        this.expect('=');
        const source = this.mapSource();
        maps.push({ pos: target.pos, path: target.path, index: null, ...source, when: this.accept('when') ? this.expr() : null });
      }
      this.expect(';');
    }
    return { k: 'link', pos, name, lower, higher, atLower, atHigher, maps };
  }

  private rules(): RulesDecl {
    const pos = this.expect('rules').pos;
    const name = this.ident().s;
    this.expect('{');
    this.expect('machine');
    const of = this.ident();
    this.expect(';');
    this.expect('at');
    const at = this.point();
    this.expect(';');
    const places: PlaceDecl[] = [];
    const members: Member[] = [];
    while (!this.accept('}')) {
      if (!this.is('place')) {
        members.push(this.member());
        continue;
      }
      this.expect('place');
      const n = this.ident();
      this.expect('=');
      places.push({ k: 'place', pos: n.pos, name: n.s, value: this.expr() });
      this.expect(';');
    }
    return { k: 'rules', pos, name, machine: { name: of.s, pos: of.pos }, at, places, members };
  }

  private root(): string {
    let root = this.ident().s;
    if (this.is('(')) {
      const args = this.instArgs().map((a) => {
        if (a.index !== null || a.value.k !== 'num' || a.value.num.care !== null) throw new DescriptionError('a root gives each parameter that it sets a number', a.pos);
        return `${a.name} = ${a.value.num.value}`;
      });
      root += `(${args.join(', ')})`;
    }
    if (this.accept('with')) {
      const names: string[] = [];
      do names.push(this.ident().s); while (this.accept(','));
      root += ` with ${names.join(', ')}`;
    }
    return root;
  }

  private point(): LinkPoint {
    const at = this.path();
    return { ...at, when: this.accept('when') ? this.expr() : null };
  }

  // The source of a link map: path "[" expr ".." expr "]" is a range of a lower memory; anything else an expression.
  private mapSource(): { value: Expr; from: null } | { value: null; from: { pos: Pos; path: string; first: Expr; end: Expr } } {
    const start = this.p;
    if (this.peek().t === 'ident') {
      const mem = this.path();
      if (this.accept('[')) {
        const first = this.expr();
        if (this.accept('..')) {
          const end = this.expr();
          this.expect(']');
          return { value: null, from: { ...mem, first, end } };
        }
      }
    }
    this.p = start;
    return { value: this.expr(), from: null };
  }

  private component(): ComponentDecl {
    const pos = this.expect('component').pos;
    const name = this.ident().s;
    const params: ComponentParam[] = [];
    if (this.accept('(')) {
      do {
        const n = this.ident();
        this.expect(':');
        const width = this.typeNumber();
        params.push({ pos: n.pos, name: n.s, width, default: this.accept('=') ? this.expr() : null });
      } while (this.accept(','));
      this.expect(')');
    } else if (this.accept('=')) {
      const of = this.ident();
      const args = this.peek().s === '(' ? this.instArgs() : [];
      const indexed = args.find((a) => a.index !== null);
      if (indexed) throw new DescriptionError('a model sets parameters, not state', indexed.pos);
      this.expect(';');
      return { k: 'component', pos, name, params, members: [], model: { pos: of.pos, component: of.s, args } };
    }
    return { k: 'component', pos, name, params, members: this.members(), model: null };
  }

  private extend(): ExtendDecl {
    const pos = this.ident().pos;
    return { k: 'extend', pos, component: this.ident().s, members: this.members() };
  }

  private members(): Member[] {
    this.expect('{');
    const members: Member[] = [];
    while (!this.accept('}')) members.push(this.member());
    return members;
  }

  private member(): Member {
    const t = this.peek();
    const pos = t.pos;
    if (this.accept('in') || this.accept('out')) {
      const dir = t.s as 'in' | 'out';
      const name = this.ident().s;
      this.expect(':');
      const width = this.type();
      this.expect(';');
      return { k: 'port', pos, dir, name, width };
    }
    if (this.accept('reg')) {
      const name = this.ident().s;
      this.expect(':');
      const width = this.type();
      const init = this.accept('=') ? this.expr() : null;
      this.expect(';');
      return { k: 'reg', pos, name, width, init };
    }
    if (this.accept('mem')) {
      const name = this.ident().s;
      this.expect(':');
      const width = this.type();
      this.expect('[');
      const size = this.expr();
      this.expect(']');
      const init = this.accept('=') ? this.ident() : null;
      this.expect(';');
      return { k: 'mem', pos, name, width, size, init };
    }
    if (this.accept('wire')) {
      const name = this.ident().s;
      this.expect(':');
      const width = this.type();
      this.expect(';');
      return { k: 'wire', pos, name, width };
    }
    if (this.accept('inst')) {
      const name = this.ident().s;
      this.expect(':');
      const component = this.ident().s;
      const args = this.peek().s === '(' ? this.instArgs() : [];
      let clock: { name: string; pos: Pos } | null = null;
      if (this.peek().s === 'clock') {
        this.ident();
        const c = this.ident();
        clock = { name: c.s, pos: c.pos };
      }
      this.expect(';');
      return { k: 'inst', pos, name, component, args, clock };
    }
    if (this.peek().s === 'join') {
      this.ident();
      const a = this.ident();
      this.expect(',');
      const b = this.ident();
      this.expect(';');
      return { k: 'join', pos, a: { name: a.s, pos: a.pos }, b: { name: b.s, pos: b.pos } };
    }
    if (this.accept('comb')) return { k: 'comb', pos, body: this.block() };
    if (this.accept('tick')) return { k: 'tick', pos, body: this.block() };
    if (this.is('fn')) return this.fn();
    if (this.is('proc')) return this.proc();
    if (this.is('const')) return this.constDecl();
    if (this.accept('host')) {
      const kind = this.ident().s;
      const name = this.ident().s;
      this.expect('(');
      const args: HostArg[] = [];
      if (!this.is(')')) {
        do {
          const key = this.ident();
          this.expect('=');
          if (this.accept('[')) {
            const list: HostItem[] = [];
            if (!this.is(']')) {
              do {
                const t = this.peek();
                if (t.t === 'text') {
                  this.next();
                  list.push({ k: 'text', pos: t.pos, s: t.s });
                } else {
                  list.push(this.expr());
                }
              } while (this.accept(','));
            }
            this.expect(']');
            args.push({ pos: key.pos, key: key.s, value: list });
          } else {
            args.push({ pos: key.pos, key: key.s, value: this.expr() });
          }
        } while (this.accept(','));
      }
      this.expect(')');
      this.expect(';');
      return { k: 'host', pos, kind, name, args };
    }
    throw new DescriptionError(`expected a component member, found "${t.s || 'end of file'}"`, pos);
  }

  // "(" setting { "," setting } ")": the parameters (and, for an instance, the state given) that an instance or a
  // model sets.
  private instArgs(): Setting[] {
    const args: Setting[] = [];
    this.expect('(');
    do {
      const n = this.ident();
      let index: string | null = null;
      if (this.accept('[')) {
        index = this.ident().s;
        this.expect(']');
      }
      this.expect('=');
      args.push({ pos: n.pos, name: n.s, index, value: this.expr() });
    } while (this.accept(','));
    this.expect(')');
    return args;
  }

    private params(): Param[] {
    this.expect('(');
    const ps: Param[] = [];
    if (!this.is(')')) {
      do {
        const n = this.ident();
        this.expect(':');
        ps.push({ pos: n.pos, name: n.s, width: this.type() });
      } while (this.accept(','));
    }
    this.expect(')');
    return ps;
  }

  private fn(): FnDecl {
    const pos = this.expect('fn').pos;
    const name = this.ident().s;
    const params = this.params();
    this.expect('->');
    const ret = this.type();
    let sameAs: string | null = null;
    if (this.accept('same_as')) {
      sameAs = this.ident().s;
      this.expect('.');
      sameAs += `.${this.ident().s}`;
    }
    return { k: 'fn', pos, name, params, ret, sameAs, body: this.block() };
  }

  private proc(): ProcDecl {
    const pos = this.expect('proc').pos;
    const name = this.ident().s;
    const params = this.params();
    return { k: 'proc', pos, name, params, body: this.block() };
  }

  private constDecl(): ConstDecl {
    const pos = this.expect('const').pos;
    const name = this.ident().s;
    this.expect(':');
    const width = this.type();
    let size: Expr | null = null;
    if (this.accept('[')) {
      size = this.expr();
      this.expect(']');
    }
    this.expect('=');
    let init: Expr | TableItem[];
    if (size !== null && this.peek().t === 'text') {
      init = this.text();
    } else if (size !== null) {
      this.expect('[');
      const list: TableItem[] = [];
      while (!this.is(']')) {
        if (this.peek().t === 'text') list.push(...this.text());
        else {
          const value = this.expr();
          list.push(this.accept(';') ? { k: 'repeat', pos: value.pos, value, count: this.expr() } : value);
        }
        if (!this.accept(',')) break;
      }
      this.expect(']');
      init = list;
    } else {
      init = this.expr();
    }
    this.expect(';');
    return { k: 'const', pos, name, width, size, init };
  }

  // The values of a TEXT token: one unsized number per character, its ASCII code.
  private text(): Expr[] {
    const t = this.next();
    return [...t.s].map((ch, k) => ({
      k: 'num',
      pos: { ...t.pos, col: t.pos.col + 1 + k },
      num: { value: BigInt(ch.charCodeAt(0)), width: null, care: null, digitBits: 0 },
    }));
  }

  private block(): Stmt[] {
    this.expect('{');
    const body: Stmt[] = [];
    while (!this.accept('}')) body.push(this.stmt());
    return body;
  }

  private stmt(): Stmt {
    const t = this.peek();
    const pos = t.pos;
    if (this.accept('let') || this.accept('var')) {
      const mutable = t.s === 'var';
      const name = this.ident().s;
      const width = this.accept(':') ? this.type() : null;
      this.expect('=');
      const init = this.expr();
      this.expect(';');
      return { k: 'let', pos, name, mutable, width, init };
    }
    if (this.is('if')) return this.ifStmt();
    if (this.accept('match')) {
      const subject = this.expr();
      this.expect('{');
      const arms: { pos: Pos; patterns: Pattern[]; body: Stmt[] }[] = [];
      while (!this.accept('}')) {
        const apos = this.peek().pos;
        const patterns: Pattern[] = [];
        do {
          const pt = this.peek();
          if (this.accept('_')) patterns.push({ pos: pt.pos, num: null, name: null });
          else if (pt.t === 'num') { this.p++; patterns.push({ pos: pt.pos, num: pt.num, name: null }); }
          else if (pt.t === 'ident' && !KEYWORDS.has(pt.s)) {
            this.p++;
            const name = this.accept('.') ? `${pt.s}.${this.ident().s}` : pt.s;
            patterns.push({ pos: pt.pos, num: null, name });
          }
          else throw new DescriptionError(`expected a number, a constant or "_" as a pattern, found "${pt.s}"`, pt.pos);
        } while (this.accept('|'));
        this.expect('=>');
        arms.push({ pos: apos, patterns, body: this.block() });
      }
      return { k: 'match', pos, subject, arms };
    }
    if (this.accept('for')) {
      const name = this.ident().s;
      this.expect(':');
      const width = this.type();
      this.expect('in');
      const from = this.expr();
      this.expect('..');
      const to = this.expr();
      const samePath: Expr[] = [];
      if (this.accept('same_path')) {
        this.expect('(');
        do samePath.push(this.expr()); while (this.accept(','));
        this.expect(')');
      }
      return { k: 'for', pos, name, width, from, to, samePath, body: this.block() };
    }
    if (this.accept('return')) {
      const value = this.is(';') ? null : this.expr();
      this.expect(';');
      return { k: 'return', pos, value };
    }
    if (t.t === 'ident' && this.is('(', 1) && !KEYWORDS.has(t.s)) {
      const e = this.expr();
      if (e.k !== 'call') throw new DescriptionError('expected a procedure call', pos);
      if (this.is('=')) throw new DescriptionError('cannot assign to a call', pos);
      this.expect(';');
      return { k: 'call', pos, name: e.name, args: e.args };
    }
    const target = this.postfix();
    this.expect('=');
    const value = this.expr();
    this.expect(';');
    return { k: 'assign', pos, target, value };
  }

  private ifStmt(): Stmt {
    const pos = this.expect('if').pos;
    const cond = this.expr();
    const then = this.block();
    let els: Stmt[] | null = null;
    if (this.accept('else')) els = this.is('if') ? [this.ifStmt()] : this.block();
    return { k: 'if', pos, cond, then, else: els };
  }

  expr(): Expr {
    const c = this.binary(0);
    if (this.is('?')) {
      const pos = this.next().pos;
      const t = this.expr();
      this.expect(':');
      const f = this.expr();
      return { k: 'cond', pos, c, t, f };
    }
    return c;
  }

  private static LEVELS: BinaryOp[][] = [
    ['||'], ['&&'], ['==', '!=', '<', '<=', '>', '>='], ['|'], ['^'], ['&'], ['<<', '>>'], ['+', '-'], ['*', '/', '%'],
  ];

  private binary(level: number): Expr {
    if (level === Parser.LEVELS.length) return this.unary();
    const ops = Parser.LEVELS[level];
    let l = this.binary(level + 1);
    const comparison = level === 2;
    for (;;) {
      const t = this.peek();
      if (t.t !== 'punct' || !(ops as string[]).includes(t.s)) return l;
      this.p++;
      const r = this.binary(level + 1);
      l = { k: 'binary', pos: t.pos, op: t.s as BinaryOp, l, r };
      if (comparison) {
        const t2 = this.peek();
        if (t2.t === 'punct' && (ops as string[]).includes(t2.s)) {
          throw new DescriptionError('comparisons cannot be chained; use parentheses', t2.pos);
        }
        return l;
      }
    }
  }

  private unary(): Expr {
    const t = this.peek();
    if (t.t === 'punct' && (t.s === '!' || t.s === '~' || t.s === '-')) {
      this.p++;
      return { k: 'unary', pos: t.pos, op: t.s, e: this.unary() };
    }
    return this.postfix();
  }

  private postfix(): Expr {
    let e = this.primary();
    for (;;) {
      if (this.is('[')) {
        const pos = this.next().pos;
        const a = this.expr();
        if (this.accept(':')) {
          const lo = this.expr();
          this.expect(']');
          e = { k: 'slice', pos, base: e, hi: a, lo };
        } else {
          this.expect(']');
          e = { k: 'index', pos, base: e, index: a };
        }
      } else if (this.is('.') && (e.k === 'name' || e.k === 'member')) {
        this.next();
        const n = this.ident();
        e = { k: 'member', pos: e.pos, obj: e.k === 'name' ? e.name : `${e.obj}.${e.name}`, name: n.s };
      } else {
        return e;
      }
    }
  }

  private primary(): Expr {
    const t = this.peek();
    if (t.t === 'num') {
      this.p++;
      return { k: 'num', pos: t.pos, num: t.num };
    }
    if (this.accept('(')) {
      const e = this.expr();
      this.expect(')');
      return e;
    }
    if (t.t === 'ident' && !KEYWORDS.has(t.s)) {
      this.p++;
      if (this.accept('(')) {
        const args: Expr[] = [];
        if (!this.is(')')) do args.push(this.expr()); while (this.accept(','));
        this.expect(')');
        return { k: 'call', pos: t.pos, name: t.s, args };
      }
      return { k: 'name', pos: t.pos, name: t.s };
    }
    throw new DescriptionError(`expected an expression, found "${t.s || 'end of file'}"`, t.pos);
  }
}

export function parse(src: string, file: string): FileDecl[] {
  return new Parser(lex(src, file)).file();
}

// What some sources declare, each component with the members that "extend" gives it.
export function declarations(sources: readonly { file: string; text: string }[]): Decl[] {
  const all = sources.flatMap((s) => parse(s.text, s.file));
  const decls = all.filter((d) => d.k !== 'extend');
  for (const e of all) {
    if (e.k !== 'extend') continue;
    const i = decls.findIndex((d) => d.k === 'component' && d.name === e.component);
    const of = decls[i];
    if (of?.k !== 'component') throw new DescriptionError(`no component named "${e.component}" to extend`, e.pos);
    if (of.model) throw new DescriptionError(`"${e.component}" is a model, which has the members of its component`, e.pos);
    decls[i] = { ...of, members: [...of.members, ...e.members] };
  }
  return decls;
}
