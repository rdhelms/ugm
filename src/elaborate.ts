// Elaboration: from source text to a Design (ir.ts). Elaboration resolves every name, checks every width, flattens
// the instance tree under the root component, orders the combinational assignments, and rejects every
// description whose meaning would not be fully determined.

import * as S from './syntax.ts';
import type * as I from './ir.ts';
import { DescriptionError, parse, type Pos } from './syntax.ts';
import { constantFunction, evaluateConstant } from './interpret.ts';
import { INSTRUCTIONS } from './instructions.ts';
import { writtenIn } from './analysis.ts';

export type Source = { file: string; text: string };

const BUILTINS = new Set(['zext', 'sext', 'cat', 'slt', 'sle', 'sgt', 'sge', 'sar']);

// A register is register `slot`, or with `cell` an element of a memory; a memory is memory `slot`, its elements at
// the indices that `map` gives (null: the same indices). Both are other than the instance's own when its container
// gives them (syntax.ts, setting).
type Cell = { mem: number; index: I.Expr };
type IndexMap = (index: I.Expr) => I.Expr;

type Member =
  | { k: 'sig'; slot: number; dir: 'in' | 'out' | 'wire'; width: number }
  | { k: 'reg'; slot: number; width: number; cell: Cell | null }
  | { k: 'mem'; slot: number; width: number; size: number; map: IndexMap | null }
  | { k: 'inst'; inst: Inst }
  | { k: 'fn'; decl: S.FnDecl }
  | { k: 'proc'; decl: S.ProcDecl };

type Inst = {
  path: string; // '' for the root
  scope: Scope;
  comp: S.ComponentDecl;
  members: Map<string, Member>;
  fnIds: Map<string, number>;
  procIds: Map<string, number>;
  clock: { name: string; pos: Pos } | null; // the signal of its container that clocks it (syntax.ts, "inst ... clock")
  ruled?: Ruled; // of the instance that rules are
};

type Local = { slot: number; width: number; mutable: boolean };
type Binding = { k: 'local'; local: Local } | { k: 'inline'; expr: I.Expr };

type Mode = 'comb' | 'tick' | 'proc' | 'fn' | 'const' | 'link';

type Ctx = {
  inst: Inst | null;
  mode: Mode;
  scopes: Map<string, Binding>[];
  locals: number[];
  ret: number | null; // the result width of the fn being elaborated
  scope: Scope; // the constants visible here
  linked?: LinkedState; // in a link: the state and signals, by path, of the Design that an expression reads
};

// What the members of rules see besides their own: the machine's state and signals, by path, and the places they name.
type Ruled = { machine: LinkedState; places: Map<string, S.PlaceDecl>; open: Set<string> }; // open: the places being resolved

type LinkedState = {
  regs: Map<string, { slot: number; width: number }>;
  mems: Map<string, { slot: number; width: number; size: number }>;
  signals: Map<string, { slot: number; width: number }>;
};

// What a name or a.b refers to.
type Ref =
  | { k: 'sig'; slot: number; width: number; own: boolean }
  | { k: 'reg'; slot: number; width: number; own: boolean; cell?: Cell | null }
  | { k: 'mem'; slot: number; width: number; size: number; own: boolean; map?: IndexMap | null }
  | { k: 'const'; width: number; value: bigint }
  | { k: 'table'; table: number; width: number };

// The constants visible in a component instance: its parameters, then its component's constants, then the global
// ones. Instances of one component with the same parameter values share one Scope (and one copy of each table).
type Scope = { key: string; comp: string | null; params: Map<string, { width: number; value: bigint }> };
const GLOBAL: Scope = { key: '', comp: null, params: new Map() };

type ConstValue = { width: number; value: bigint } | { table: number; width: number };

const err = (msg: string, pos: Pos | null): DescriptionError => new DescriptionError(msg, pos);
const maskOf = (w: number): bigint => (1n << BigInt(w)) - 1n;
const bitLength = (v: bigint): number => (v === 0n ? 1 : v.toString(2).length);
const stateOf = (d: Pick<I.Design, 'regs' | 'mems' | 'signals'>): LinkedState => ({
  regs: new Map(d.regs.map((r, slot) => [r.path, { slot, width: r.width }])),
  mems: new Map(d.mems.map((m, slot) => [m.path, { slot, width: m.width, size: m.size }])),
  signals: new Map(d.signals.map((x, slot) => [x.path, { slot, width: x.width }])),
});
const join = (path: string, name: string): string => (path === '' ? name : `${path}.${name}`);

class Elaborator {
  private components = new Map<string, S.ComponentDecl>();
  private globalFns = new Map<string, S.FnDecl>();
  private constDecls = new Map<string, S.ConstDecl>();
  private componentConsts = new Map<string, Map<string, S.ConstDecl>>();
  private defaultScopes = new Map<string, Scope>();
  private links = new Map<string, S.LinkDecl>();
  private rules = new Map<string, S.RulesDecl>();
  private constValues = new Map<string, ConstValue>();
  private constInProgress = new Set<string>();
  private globalFnIds = new Map<string, number>();
  private routineInProgress = new Set<string>();

  private regs: I.RegSlot[] = [];
  private mems: I.MemSlot[] = [];
  private signals: I.SignalSlot[] = [];
  private tables: I.Table[] = [];
  private fns: I.Routine[] = [];
  private procs: I.Routine[] = [];
  private fnReads: Set<number>[] = [];
  private combAssigns: { assign: I.CombAssign; pos: Pos }[] = [];
  private driven = new Map<number, Pos>();
  private ticks: I.TickBody[] = [];
  private instances: I.Instance[] = [];
  private host: I.HostInterface = { clock: null, inputs: [], outputs: [], video: [], audio: [], media: [], save: [], keyboard: [], places: [], pads: [], pointers: [], time: [] };

  constructor(sources: Source[]) {
    for (const src of sources) {
      for (const d of parse(src.text, src.file)) {
        if (this.components.has(d.name) || this.globalFns.has(d.name) || this.constDecls.has(d.name) || BUILTINS.has(d.name)) {
          throw err(`"${d.name}" is declared more than once`, d.pos);
        }
        if (this.links.has(d.name) || this.rules.has(d.name)) throw err(`"${d.name}" is declared more than once`, d.pos);
        if (d.k === 'component') this.components.set(d.name, d);
        else if (d.k === 'fn') this.globalFns.set(d.name, d);
        else if (d.k === 'link') this.links.set(d.name, d);
        else if (d.k === 'rules') this.rules.set(d.name, d);
        else this.constDecls.set(d.name, d);
      }
    }
    for (const [name, comp] of this.components) {
      const consts = new Map<string, S.ConstDecl>();
      for (const m of comp.members) if (m.k === 'const') consts.set(m.name, m);
      this.componentConsts.set(name, consts);
    }
  }

  design(rootName: string): I.Design {
    const { name, params, rules } = parseRoot(rootName);
    const rootDecl = this.components.get(name);
    if (!rootDecl) throw err(`no component named "${name}"`, null);
    for (const c of this.constDecls.keys()) this.constant(c, GLOBAL, null);
    const args = params.map(([n, value]) => ({ pos: rootDecl.pos, name: n, index: null, value: { k: 'num' as const, pos: rootDecl.pos, num: { value, width: null, care: null, digitBits: 0 } } }));
    const made = this.instanceOf(rootDecl, args, GLOBAL, rootDecl.pos);
    const root = this.allocate(made.comp, '', [name], made.scope, name, new Map());
    this.bodies(root, null);
    // The machine that each of the rules sees is the root's own, without the other rules.
    const machine = stateOf({ regs: this.regs, mems: this.mems, signals: this.signals });
    const ruled = rules.map((r) => this.addRules(r, [name, made.comp.name], root, machine));
    this.hostDecls(root);
    for (const [, m] of root.members) {
      if (m.k === 'sig' && m.dir === 'in') this.host.inputs.push(m.slot);
      if (m.k === 'sig' && m.dir === 'out') this.host.outputs.push(m.slot);
    }
    this.checkDrivers(root);
    for (const r of ruled) this.checkDrivers(r.inst);
    return {
      root: rootName,
      instances: this.instances,
      regs: this.regs,
      mems: this.mems,
      signals: this.signals,
      tables: this.tables,
      fns: this.fns,
      procs: this.procs,
      comb: this.orderComb(),
      ticks: this.ticks,
      host: this.host,
      ...(rules.length > 0 ? { places: ruled.flatMap((r) => r.places) } : {}),
    };
  }

  // Gives the root `rules` (syntax.ts, rules): an instance of their members, whose tick bodies run last. `names`: the
  // root's component, and the component that it is a model of.
  private addRules(rules: string, names: string[], root: Inst, machine: LinkedState): { inst: Inst; places: I.NamedPlace[] } {
    const d = this.rules.get(rules);
    if (!d) throw err(`no rules named "${rules}"`, null);
    if (!names.includes(d.machine.name)) throw err(`the rules "${rules}" are for the machine "${d.machine.name}", not for "${names[0]}"`, d.machine.pos);
    if (root.members.has(rules) || this.instances.some((i) => i.path === rules)) throw err(`"${rules}" is already the name of a part of the machine`, d.pos);
    const outer = d.members.find((m) => m.k === 'port' || m.k === 'host');
    if (outer) throw err('rules have no ports and no host declarations; they read and write the machine by "machine." and a path', outer.pos);
    const comp: S.ComponentDecl = { k: 'component', pos: d.pos, name: rules, params: [], members: d.members, model: null };
    this.componentConsts.set(rules, new Map(d.members.flatMap((m) => (m.k === 'const' ? [[m.name, m] as const] : []))));
    const scope: Scope = { key: rules, comp: rules, params: new Map() };
    const inst = this.allocate(comp, rules, [...names, rules], scope, rules, new Map());
    inst.ruled = { machine, places: new Map(), open: new Set() };
    const slot = d.at.path.startsWith('machine.') ? machine.signals.get(d.at.path.slice('machine.'.length)) : undefined;
    if (!slot || slot.width !== 1) throw err(`"${d.at.path}" is not "machine." and the path of a u1 signal of the machine`, d.at.pos);
    for (const p of d.places) {
      if (p.name === 'machine' || inst.members.has(p.name) || inst.ruled.places.has(p.name) || this.findConst(p.name, scope) || this.isGlobal(p.name)) throw err(`"${p.name}" is already declared`, p.pos);
      inst.ruled.places.set(p.name, p);
    }
    for (const m of d.members) if ('name' in m && m.name === 'machine') throw err('"machine" names the machine in its rules; choose another name', m.pos);
    const ctx = (): Ctx => ({ inst, mode: 'tick', scopes: [new Map()], locals: [], ret: null, scope });
    const places = d.places.map((p) => {
      this.exprAt(p.value, null, { ...ctx(), mode: 'link' });
      const parts = this.partsOf({ k: 'name', pos: p.pos, name: p.name }, ctx());
      return { rules, name: p.name, width: parts.reduce((n, x) => n + x.w, 0), parts };
    });
    let at: I.Expr = { k: 'sig', w: 1, slot: slot.slot };
    if (d.at.when) at = { k: 'bin', w: 1, op: 'and', l: at, r: this.exprAt(d.at.when, 1, ctx()) };
    this.bodies(inst, at);
    return { inst, places };
  }

  // The places that an assignment to `t` writes, the most significant bits first: those of a cat(), those of a place
  // that rules name, or the one that `t` is.
  private partsOf(t: S.Expr, ctx: Ctx): I.PlacePart[] {
    const named = this.placeNamed(t, ctx);
    if (named) return this.inPlace(named, t.pos, ctx, (e, c) => this.partsOf(e, c));
    if (ctx.inst?.ruled && t.k === 'call' && t.name === 'cat') return t.args.flatMap((a) => this.partsOf(a, ctx));
    return [this.place(t, ctx)];
  }

  // What `f` makes of the expression of the place `p`, where the expression is written: it sees none
  // of the locals of the place's use.
  private inPlace<T>(p: S.PlaceDecl, pos: Pos, ctx: Ctx, f: (e: S.Expr, ctx: Ctx) => T): T {
    const ruled = ctx.inst!.ruled!;
    if (ruled.open.has(p.name)) throw err(`the place "${p.name}" is named in terms of itself`, pos);
    ruled.open.add(p.name);
    try {
      return f(p.value, { ...ctx, scopes: [new Map()] });
    } finally {
      ruled.open.delete(p.name);
    }
  }

  // The place of the rules that `e` names, if it names one.
  private placeNamed(e: S.Expr, ctx: Ctx): S.PlaceDecl | null {
    return e.k === 'name' && !this.lookupLocal(e.name, ctx) ? ctx.inst?.ruled?.places.get(e.name) ?? null : null;
  }

  // The register, memory or signal of the machine that "machine." and a path names in rules.
  private machineRef(e: S.Expr, ctx: Ctx): Ref | null {
    const ruled = ctx.inst?.ruled;
    if (!ruled || e.k !== 'member' || !(e.obj === 'machine' || e.obj.startsWith('machine.'))) return null;
    const path = `${e.obj}.${e.name}`.slice('machine.'.length);
    const r = this.linkedRef(path, { ...ctx, linked: ruled.machine });
    if (!r) throw err(`the machine has no register, memory or signal "${path}"`, e.pos);
    return { ...r, own: true } as Ref;
  }

  link(name: string, designOf: (root: string) => I.Design): I.Link {
    const d = this.links.get(name);
    if (!d) throw err(`no link named "${name}"`, null);
    const lower = designOf(d.lower);
    const higher = designOf(d.higher);
    const ctxOf = (design: I.Design): Ctx => ({ inst: null, mode: 'link', scopes: [], locals: [], ret: null, scope: GLOBAL, linked: stateOf(design) });
    const ctx = ctxOf(lower);
    const point = (design: I.Design, at: S.LinkPoint): { slot: number; when: I.Expr | null } => {
      const slot = design.signals.findIndex((x) => x.path === at.path);
      if (slot < 0 || design.signals[slot].width !== 1) throw err(`"${at.path}" is not a u1 signal of ${design.root}`, at.pos);
      return { slot, when: at.when ? this.exprAt(at.when, 1, design === lower ? ctx : ctxOf(design)) : null };
    };
    const mapped = new Set<string>();
    const maps: I.LinkMap[] = d.maps.flatMap((m): I.LinkMap[] => {
      if (mapped.has(m.path)) throw err(`"${m.path}" is mapped twice`, m.pos);
      mapped.add(m.path);
      const when = m.when === null ? null : this.exprAt(m.when, 1, ctx);
      if (m.index !== null) {
        const mem = higher.mems.findIndex((x) => x.path === m.path);
        if (mem < 0) throw err(`${higher.root} has no memory "${m.path}"`, m.pos);
        const width = bitLength(BigInt(higher.mems[mem].size - 1));
        const local: Local = { slot: 0, width, mutable: false };
        const scoped: Ctx = { ...ctx, scopes: [new Map([[m.index, { k: 'local', local }]])], locals: [width] };
        return [{ k: 'elem', path: m.path, higher: mem, value: this.exprAt(m.value, higher.mems[mem].width, scoped), when }];
      }
      if (m.value !== null) {
        const inst = this.instanceMap(m.path, m.value, m.pos, lower, higher, mapped, when);
        if (inst) return inst;
      }
      const reg = higher.regs.findIndex((r) => r.path === m.path);
      if (reg >= 0) {
        if (m.value === null) throw err('a register is mapped from an expression, not from a range of a memory', m.pos);
        return [{ k: 'reg', path: m.path, higher: reg, value: this.exprAt(m.value, higher.regs[reg].width, ctx), when }];
      }
      const mem = higher.mems.findIndex((x) => x.path === m.path);
      if (mem < 0) throw err(`${higher.root} has no register or memory "${m.path}"`, m.pos);
      const size = higher.mems[mem].size;
      const width = higher.mems[mem].width;
      if (m.from !== null) {
        const src = this.linkedRef(m.from.path, ctx);
        if (!src || src.k !== 'mem') throw err(`${lower.root} has no memory "${m.from.path}"`, m.from.pos);
        const first = this.intConst(m.from.first, GLOBAL);
        const end = this.intConst(m.from.end, GLOBAL);
        if (end > src.size || end - first !== size) throw err(`elements ${first} .. ${end} - 1 of a memory of ${src.size} do not map a memory of ${size}`, m.from.pos);
        if (src.width !== width) throw err('a memory is mapped from a memory of the same width', m.from.pos);
        return [{ k: 'mem', path: m.path, higher: mem, lower: src.slot, offset: first, when }];
      }
      const v = m.value!;
      const src = v.k === 'name' || v.k === 'member' ? this.linkedRef(v.k === 'name' ? v.name : `${v.obj}.${v.name}`, ctx) : null;
      if (!src || src.k !== 'mem') throw err('a memory is mapped from a memory of the lower Design', v.pos);
      if (src.width !== width || src.size !== size) throw err('a memory is mapped from a memory of the same width and size', v.pos);
      return [{ k: 'mem', path: m.path, higher: mem, lower: src.slot, offset: 0, when }];
    });
    const atLower = point(lower, d.atLower);
    const atHigher = d.atHigher ? point(higher, d.atHigher) : null;
    return {
      name,
      lower,
      higher,
      tables: this.tables,
      atLower: atLower.slot,
      whenLower: atLower.when,
      atHigher: atHigher ? atHigher.slot : null,
      whenHigher: atHigher ? atHigher.when : null,
      maps,
    };
  }

  // A map `p = q;` in which p names an instance of the higher Design (a path with registers or memories below it,
  // and none of its own) and q names an instance of the lower one: every register and memory below p equals the one
  // at the same path below q. Returns null when p names a register or memory itself.
  private instanceMap(target: string, v: S.Expr, pos: Pos, lower: I.Design, higher: I.Design, mapped: Set<string>, when: I.Expr | null): I.LinkMap[] | null {
    if (higher.regs.some((r) => r.path === target) || higher.mems.some((x) => x.path === target)) return null;
    const prefix = `${target}.`;
    const regs = higher.regs.flatMap((r, slot) => (r.path.startsWith(prefix) ? [{ r, slot }] : []));
    const mems = higher.mems.flatMap((x, slot) => (x.path.startsWith(prefix) ? [{ x, slot }] : []));
    if (regs.length === 0 && mems.length === 0) return null;
    if (v.k !== 'name' && v.k !== 'member') throw err('an instance is mapped from an instance of the lower Design', v.pos);
    const from = `${v.k === 'name' ? v.name : `${v.obj}.${v.name}`}.`;
    const out: I.LinkMap[] = [];
    for (const { r, slot } of regs) {
      const path = r.path.slice(prefix.length);
      if (mapped.has(r.path)) throw err(`"${r.path}" is mapped twice`, pos);
      mapped.add(r.path);
      const l = lower.regs.findIndex((x) => x.path === from + path);
      if (l < 0 || lower.regs[l].width !== r.width) throw err(`${lower.root} has no register "${from + path}" of width ${r.width}`, v.pos);
      out.push({ k: 'reg', path: r.path, higher: slot, value: { k: 'reg', w: r.width, slot: l }, when });
    }
    for (const { x, slot } of mems) {
      const path = x.path.slice(prefix.length);
      if (mapped.has(x.path)) throw err(`"${x.path}" is mapped twice`, pos);
      mapped.add(x.path);
      const l = lower.mems.findIndex((y) => y.path === from + path);
      if (l < 0 || lower.mems[l].width !== x.width || lower.mems[l].size !== x.size) {
        throw err(`${lower.root} has no memory "${from + path}" of the same width and size`, v.pos);
      }
      out.push({ k: 'mem', path: x.path, higher: slot, lower: l, offset: 0, when });
    }
    return out;
  }

  // ----- constants ---------------------------------------------------------------------------------------------

  // The constant `name` as seen from `scope`: a parameter, a constant of the component, or a global constant.
  private findConst(name: string, scope: Scope): { decl: S.ConstDecl; scope: Scope } | { param: { width: number; value: bigint } } | null {
    const param = scope.params.get(name);
    if (param) return { param };
    const local = scope.comp === null ? undefined : this.componentConsts.get(scope.comp)?.get(name);
    if (local) return { decl: local, scope };
    const global = this.constDecls.get(name);
    return global ? { decl: global, scope: GLOBAL } : null;
  }

  private constant(name: string, scope: Scope, pos: Pos | null): ConstValue {
    const found = this.findConst(name, scope);
    if (!found) throw err(`"${name}" is not a constant`, pos);
    if ('param' in found) return found.param;
    const d = found.decl;
    const key = `${found.scope.key}/${name}`;
    const done = this.constValues.get(key);
    if (done) return done;
    if (this.constInProgress.has(key)) throw err(`constant "${name}" is defined in terms of itself`, pos ?? d.pos);
    this.constInProgress.add(key);
    const ctx: Ctx = { inst: null, mode: 'const', scopes: [], locals: [], ret: null, scope: found.scope };
    let result: ConstValue;
    const width = this.width(d.width, found.scope);
    if (d.size === null) {
      const e = this.exprAt(d.init as S.Expr, width, ctx);
      result = { width, value: evaluateConstant(e, this.tables) };
    } else {
      const size = this.intConst(d.size, found.scope);
      const list = (d.init as S.TableItem[]).flatMap((x) => (x.k === 'repeat' ? new Array<S.Expr>(this.intConst(x.count, found.scope)).fill(x.value) : [x]));
      if (list.length !== size) throw err(`table "${name}" declares ${size} values but lists ${list.length}`, d.pos);
      const values = list.map((x) => evaluateConstant(this.exprAt(x, width, ctx), this.tables));
      this.tables.push({ name: found.scope.key === '' ? name : `${found.scope.key}.${name}`, width, values });
      result = { table: this.tables.length - 1, width };
    }
    this.constInProgress.delete(key);
    this.constValues.set(key, result);
    return result;
  }

  // A width in bits: a number, or the value of a constant expression of `scope` (type "u(expr)").
  private width(w: S.Width, scope: Scope): number {
    if (typeof w === 'number') return w;
    const n = this.intConst(w, scope);
    if (n < 1) throw err(`a width is at least 1 bit; this one is ${n}`, w.pos);
    return n;
  }

  // An integer constant used for a size, a bit position, a width, or a loop bound. Its arithmetic is unbounded.
  private intConst(e: S.Expr, scope: Scope): number {
    const v = this.intConstBig(e, scope);
    if (v < 0n || v > BigInt(Number.MAX_SAFE_INTEGER)) throw err('constant is out of range', e.pos);
    return Number(v);
  }

  private intConstBig(e: S.Expr, scope: Scope): bigint {
    switch (e.k) {
      case 'num':
        if (e.num.care !== null) throw err('"?" digits are only allowed in match patterns', e.pos);
        return e.num.value;
      case 'name': {
        const c = this.constant(e.name, scope, e.pos);
        if ('table' in c) throw err(`"${e.name}" is a table, not a single value`, e.pos);
        return c.value;
      }
      case 'binary': {
        const l = this.intConstBig(e.l, scope);
        const r = this.intConstBig(e.r, scope);
        switch (e.op) {
          case '+': return l + r;
          case '-': return l - r;
          case '*': return l * r;
          case '/': if (r === 0n) throw err('division by zero in a constant', e.pos); return l / r;
          case '%': if (r === 0n) throw err('division by zero in a constant', e.pos); return l % r;
          case '<<': return l << r;
          case '>>': return l >> r;
          case '&': return l & r;
          case '|': return l | r;
          case '^': return l ^ r;
          default: break;
        }
        break;
      }
      default:
        break;
    }
    throw err('expected a constant integer', e.pos);
  }

  // ----- instances ---------------------------------------------------------------------------------------------

  // The scope of an instance of `comp` whose parameters are set by `args`, evaluated in the parent's scope, but for
  // those of `model`, which a model's declaration sets, evaluated among the global constants.
  private scopeOf(comp: S.ComponentDecl, args: S.Setting[], parent: Scope, pos: Pos, model: S.Setting[] = []): Scope {
    const params = new Map<string, { width: number; value: bigint }>();
    for (const a of args) {
      if (!comp.params.some((p) => p.name === a.name)) throw err(`component "${comp.name}" has no parameter "${a.name}"`, a.pos);
      if (args.filter((b) => b.name === a.name).length > 1) throw err(`parameter "${a.name}" is set twice`, a.pos);
    }
    for (const p of comp.params) {
      if (this.isGlobal(p.name) || params.has(p.name)) throw err(`"${p.name}" is already declared`, p.pos);
      const given = args.find((a) => a.name === p.name);
      const expr = given ? given.value : p.default;
      if (!expr) throw err(`parameter "${p.name}" of "${comp.name}" has no default, so it must be set`, pos);
      // A given value is evaluated where it is written; a default, among the global constants.
      const ctx: Ctx = { inst: null, mode: 'const', scopes: [], locals: [], ret: null, scope: given && !model.includes(given) ? parent : GLOBAL };
      params.set(p.name, { width: p.width, value: evaluateConstant(this.exprAt(expr, p.width, ctx), this.tables) });
    }
    const values = [...params].map(([n, v]) => `${n}=${v.value}`).join(',');
    return { key: values === '' ? comp.name : `${comp.name}(${values})`, comp: comp.name, params };
  }

  // The component of an instance of `comp` and the instance's scope: for a model, the component that it is a model of,
  // with the parameters that the model sets (each evaluated among the global constants) and those of the others that
  // `args` sets.
  private instanceOf(comp: S.ComponentDecl, args: S.Setting[], parent: Scope, pos: Pos): { comp: S.ComponentDecl; scope: Scope } {
    if (comp.model === null) return { comp, scope: this.scopeOf(comp, args, parent, pos) };
    const { model } = comp;
    const again = args.find((a) => model.args.some((b) => b.name === a.name));
    if (again) throw err(`"${comp.name}" is a model whose declaration sets "${again.name}"`, again.pos);
    const of = this.components.get(comp.model.component);
    if (!of) throw err(`no component named "${comp.model.component}"`, comp.model.pos);
    if (of.model !== null) throw err(`"${comp.model.component}" is itself a model; a model is of a component declared with its members`, comp.model.pos);
    return { comp: of, scope: this.scopeOf(of, [...args, ...model.args], parent, comp.model.pos, model.args) };
  }

  // `name`: the name of the component instantiated, which for a model is the model's name.
  // `given`: the state that the instance's container gives it, by the name of its memory or register.
  private allocate(comp: S.ComponentDecl, path: string, stack: string[], scope: Scope, name: string, given: Map<string, Member>): Inst {
    const inst: Inst = { path, scope, comp, members: new Map(), fnIds: new Map(), procIds: new Map(), clock: null };
    this.instances.push({ path, component: name });
    let combs = 0;
    let ticks = 0;
    const names = new Set<string>(comp.params.map((p) => p.name));
    for (const m of comp.members) {
      if (m.k === 'comb') { if (++combs > 1) throw err('a component has at most one comb block', m.pos); continue; }
      if (m.k === 'tick') { if (++ticks > 1) throw err('a component has at most one tick block', m.pos); continue; }
      if (m.k === 'host' || m.k === 'join') continue;
      if (names.has(m.name) || this.isGlobal(m.name)) throw err(`"${m.name}" is already declared`, m.pos);
      names.add(m.name);
      const full = join(path, m.name);
      switch (m.k) {
        case 'const':
          this.constant(m.name, scope, m.pos);
          break;
        case 'port': {
          const width = this.width(m.width, scope);
          const role = path === '' ? (m.dir === 'in' ? 'input' : 'output') : 'internal';
          this.signals.push({ path: full, width, role });
          inst.members.set(m.name, { k: 'sig', slot: this.signals.length - 1, dir: m.dir, width });
          break;
        }
        case 'wire': {
          const width = this.width(m.width, scope);
          this.signals.push({ path: full, width, role: 'internal' });
          inst.members.set(m.name, { k: 'sig', slot: this.signals.length - 1, dir: 'wire', width });
          break;
        }
        case 'reg': {
          const ctx: Ctx = { inst: null, mode: 'const', scopes: [], locals: [], ret: null, scope };
          const width = this.width(m.width, scope);
          const init = m.init === null ? 0n : evaluateConstant(this.exprAt(m.init, width, ctx), this.tables);
          const g = given.get(m.name);
          if (g) {
            if (g.k !== 'reg' || g.width !== width) throw err(`register "${m.name}" is u${width}; it is given state of another kind or width`, m.pos);
            inst.members.set(m.name, g);
            break;
          }
          this.regs.push({ path: full, width, init });
          inst.members.set(m.name, { k: 'reg', slot: this.regs.length - 1, width, cell: null });
          break;
        }
        case 'mem': {
          const size = this.intConst(m.size, scope);
          const width = this.width(m.width, scope);
          if (size < 1) throw err('a memory has at least one element', m.pos);
          const g = given.get(m.name);
          if (g) {
            if (g.k !== 'mem' || g.width !== width || g.size !== size) throw err(`memory "${m.name}" holds ${size} elements of u${width}; it is given state of another kind, width or size`, m.pos);
            inst.members.set(m.name, g);
            break;
          }
          let init: number | null = null;
          if (m.init !== null) {
            const c = this.constant(m.init.s, scope, m.init.pos);
            if (!('table' in c)) throw err(`"${m.init.s}" is not a table`, m.init.pos);
            const t = this.tables[c.table];
            if (t.width !== width || t.values.length !== size) {
              throw err(`table "${m.init.s}" holds ${t.values.length} values of u${t.width}; the memory holds ${size} of u${width}`, m.init.pos);
            }
            init = c.table;
          }
          this.mems.push({ path: full, width, size, init });
          inst.members.set(m.name, { k: 'mem', slot: this.mems.length - 1, width, size, map: null });
          break;
        }
        case 'inst': {
          const child = this.components.get(m.component);
          if (!child) throw err(`no component named "${m.component}"`, m.pos);
          if (stack.includes(m.component)) throw err(`component "${m.component}" contains itself`, m.pos);
          const of = child.model === null ? child : this.components.get(child.model.component);
          const stateNames = new Set((of?.members ?? []).flatMap((x) => (x.k === 'reg' || x.k === 'mem' ? [x.name] : [])));
          const params = m.args.filter((a) => !stateNames.has(a.name));
          const indexed = params.find((a) => a.index !== null);
          if (indexed) throw err(`"${indexed.name}" is not a memory of "${m.component}"`, indexed.pos);
          const made = this.instanceOf(child, params, scope, m.pos);
          if (made.comp !== child && stack.includes(made.comp.name)) throw err(`component "${made.comp.name}" contains itself`, m.pos);
          const gives = new Map<string, Member>();
          for (const a of m.args.filter((x) => stateNames.has(x.name))) {
            if (gives.has(a.name)) throw err(`"${a.name}" is given twice`, a.pos);
            gives.set(a.name, this.give(a, made.comp, made.scope, inst));
          }
          const allocated = this.allocate(made.comp, full, [...stack, m.component, made.comp.name], made.scope, m.component, gives);
          allocated.clock = m.clock;
          inst.members.set(m.name, { k: 'inst', inst: allocated });
          break;
        }
        case 'fn':
          inst.members.set(m.name, { k: 'fn', decl: m });
          break;
        case 'proc':
          inst.members.set(m.name, { k: 'proc', decl: m });
          break;
      }
    }
    return inst;
  }

  // The state that setting `a` of an instance of `comp` gives it: state of `inst`, the instance's container, declared
  // before the instance (syntax.ts, setting).
  private give(a: S.Setting, comp: S.ComponentDecl, scope: Scope, inst: Inst): Member {
    const decl = comp.members.find((x) => (x.k === 'reg' || x.k === 'mem') && x.name === a.name) as S.Member & { k: 'reg' | 'mem' };
    const own = (e: S.Expr): Member | null => (e.k === 'name' ? inst.members.get(e.name) ?? null : null);
    const ctx: Ctx = { inst: null, mode: 'const', scopes: [], locals: [], ret: null, scope: inst.scope };
    // Element `index` (an I.Expr) of memory `m`, as the elements of the memory that holds it are indexed.
    const at = (m: Member & { k: 'mem' }, index: I.Expr): I.Expr => (m.map ? m.map(index) : index);
    if (decl.k === 'reg') {
      if (a.index !== null) throw err(`"${a.name}" is a register of "${comp.name}"; it is given a register or an element of a memory`, a.pos);
      const v = a.value;
      const whole = own(v);
      if (whole && whole.k === 'reg') return whole;
      if (v.k === 'index') {
        const m = own(v.base);
        if (m && m.k === 'mem') {
          const k = this.intConstBig(v.index, inst.scope);
          if (k < 0n || k >= BigInt(m.size)) throw err(`element ${k} is not within a memory of ${m.size} elements`, v.index.pos);
          return { k: 'reg', slot: -1, width: m.width, cell: { mem: m.slot, index: at(m, { k: 'const', w: bitLength(k), v: k }) } };
        }
      }
      throw err(`register "${a.name}" is given a register of this component, or an element of one of its memories`, v.pos);
    }
    const m = a.index === null ? own(a.value) : a.value.k === 'index' ? own(a.value.base) : null;
    if (!m || m.k !== 'mem') {
      throw err(a.index === null ? `memory "${a.name}" is given a memory of this component` : `"${a.name}[${a.index}]" is given an element of a memory of this component`, a.value.pos);
    }
    if (a.index === null) return m;
    // m[i] = M[e]: the index of each element, computed from e by the reference interpreter.
    const size = this.intConst((decl as S.Member & { k: 'mem' }).size, scope);
    const iw = bitLength(BigInt(size - 1));
    ctx.scopes = [new Map([[a.index, { k: 'local', local: { slot: 0, width: iw, mutable: false } }]])];
    ctx.locals = [iw];
    const e = this.indexExpr((a.value as S.Expr & { k: 'index' }).index, ctx);
    const element = constantFunction(e, this.tables);
    const values: bigint[] = [];
    let same = size <= m.size;
    for (let i = 0; i < size; i++) {
      const v = element(BigInt(i));
      if (v >= BigInt(m.size)) throw err(`element ${i} of "${a.name}" would be element ${v} of a memory of ${m.size} elements`, a.value.pos);
      if (v !== BigInt(i)) same = false;
      values.push(v);
    }
    // Elements in a row, at index + first, need no table of where each one is.
    const first = values[0];
    const row = !same && values.every((v, i) => v === first + BigInt(i));
    let table = -1;
    if (!same && !row) {
      this.tables.push({ name: `${inst.path === '' ? inst.comp.name : inst.path}: ${a.name}[${a.index}]`, width: bitLength(BigInt(m.size - 1)), values });
      table = this.tables.length - 1;
    }
    // An index at or past the end of the instance's memory is past the end of the memory that holds it, so that reads
    // there give 0 and writes there change nothing, as for a memory of the instance's own.
    const map: IndexMap = (index) => {
      let x: I.Expr = table < 0 ? index : { k: 'table', w: this.tables[table].width, table, index };
      if (row) {
        // Wide enough for the place of any index, past the end of the instance's memory too.
        const w = bitLength(maskOf(index.w) + first);
        x = { k: 'bin', w, op: 'add', l: index.w === w ? index : { k: 'zext', w, e: index }, r: { k: 'const', w, v: first } };
      }
      if (index.w < 53 && 2 ** index.w <= size) return at(m, x);
      const w = Math.max(x.w, bitLength(BigInt(m.size)));
      if (x.w < w) x = { k: 'zext', w, e: x };
      x = { k: 'mux', w, c: { k: 'bin', w: 1, op: 'ltu', l: index, r: { k: 'const', w: index.w, v: BigInt(size) } }, t: x, f: { k: 'const', w, v: BigInt(m.size) } };
      return at(m, x);
    };
    return { k: 'mem', slot: m.slot, width: m.width, size, map };
  }

  private isGlobal(name: string): boolean {
    return this.components.has(name) || this.globalFns.has(name) || this.constDecls.has(name) || this.links.has(name) || BUILTINS.has(name);
  }

  // enable: when not null, the u1 expression that is 1 in the ticks in which the instance ticks (its clock, and its
  // containers' clocks); its tick body runs only then.
  private bodies(inst: Inst, enable: I.Expr | null): void {
    for (const m of inst.comp.members) {
      if (m.k === 'comb') this.comb(inst, m.body);
      if (m.k === 'join') this.join(inst, m);
      if (m.k === 'tick') {
        const ctx: Ctx = { inst, mode: 'tick', scopes: [new Map()], locals: [], ret: null, scope: inst.scope };
        const body = this.block(m.body, ctx);
        this.ticks.push({ instance: inst.path === '' ? inst.comp.name : inst.path, locals: ctx.locals, body: enable === null ? body : [{ k: 'if', cond: enable, then: body, else: [] }] });
      }
      if (m.k === 'host' && inst.path !== '') {
        throw err('host declarations take effect only in the root component; this component is not the root', m.pos);
      }
    }
    for (const [, m] of inst.members) {
      if (m.k !== 'inst') continue;
      let inner = enable;
      const c = m.inst.clock;
      if (c !== null) {
        const s = inst.members.get(c.name);
        if (!s || s.k !== 'sig' || s.width !== 1) throw err(`the clock "${c.name}" is not a u1 signal of this component`, c.pos);
        const own: I.Expr = { k: 'sig', w: 1, slot: s.slot };
        inner = inner === null ? own : { k: 'bin', w: 1, op: 'and', l: inner, r: own };
      }
      this.bodies(m.inst, inner);
    }
  }

  private comb(inst: Inst, body: S.Stmt[]): void {
    const ctx: Ctx = { inst, mode: 'comb', scopes: [new Map()], locals: [], ret: null, scope: inst.scope };
    for (const s of body) {
      if (s.k === 'let') {
        if (s.mutable) throw err('a comb block binds values with "let", not "var"', s.pos);
        const expr = this.exprAt(s.init, s.width === null ? null : this.width(s.width, ctx.scope), ctx);
        this.checkFreeName(s.name, ctx, s.pos);
        ctx.scopes[0].set(s.name, { k: 'inline', expr });
      } else if (s.k === 'assign') {
        const sig = this.combTarget(s.target, inst);
        this.drive(sig.slot, this.exprAt(s.value, sig.width, ctx), s.pos);
      } else {
        throw err('a comb block contains only "let" bindings and signal assignments', s.pos);
      }
    }
    if (ctx.locals.length) throw new Error('internal: comb block allocated locals');
  }

  private drive(slot: number, value: I.Expr, pos: Pos): void {
    const prev = this.driven.get(slot);
    if (prev) throw err(`${this.signals[slot].path} is already driven at line ${prev.line}`, pos);
    this.driven.set(slot, pos);
    this.combAssigns.push({ assign: { signal: slot, value }, pos });
  }

  // Drives each input of either instance that has the name of an output of the other from that output (syntax.ts, "join").
  private join(inst: Inst, m: S.Member & { k: 'join' }): void {
    const [a, b] = [m.a, m.b].map((x) => {
      const c = inst.members.get(x.name);
      if (!c || c.k !== 'inst') throw err(`"${x.name}" is not an instance of this component`, x.pos);
      return { name: x.name, inst: c.inst };
    });
    if (a.inst === b.inst) throw err('an instance is not joined to itself', m.b.pos);
    let joined = 0;
    for (const [to, from] of [[a, b], [b, a]]) {
      for (const [name, p] of to.inst.members) {
        const o = from.inst.members.get(name);
        if (p.k !== 'sig' || p.dir !== 'in' || o?.k !== 'sig' || o.dir !== 'out') continue;
        if (o.width !== p.width) throw err(`"${to.name}.${name}" is u${p.width} but "${from.name}.${name}" is u${o.width}`, m.pos);
        this.drive(p.slot, { k: 'sig', w: o.width, slot: o.slot }, m.pos);
        joined++;
      }
    }
    if (joined === 0) throw err(`no input of "${a.name}" or "${b.name}" has the name of an output of the other`, m.pos);
  }

  private combTarget(t: S.Expr, inst: Inst): { slot: number; width: number } {
    if (t.k === 'name') {
      const m = inst.members.get(t.name);
      if (m && m.k === 'sig') {
        if (m.dir === 'in') throw err(`"${t.name}" is an input of this component; its driver is outside`, t.pos);
        return m;
      }
    } else if (t.k === 'member') {
      const m = inst.members.get(t.obj);
      if (m && m.k === 'inst') {
        const p = m.inst.members.get(t.name);
        if (p && p.k === 'sig' && p.dir === 'in') return p;
        throw err(`"${t.obj}.${t.name}" is not an input of "${t.obj}"`, t.pos);
      }
    }
    throw err('a comb block assigns only outputs and wires of its component and inputs of its instances', t.pos);
  }

  private checkDrivers(inst: Inst): void {
    for (const [name, m] of inst.members) {
      if (m.k === 'inst') {
        for (const [pn, p] of m.inst.members) {
          if (p.k === 'sig' && p.dir === 'in' && !this.driven.has(p.slot)) {
            throw err(`input "${name}.${pn}" is not driven`, inst.comp.pos);
          }
        }
        this.checkDrivers(m.inst);
      } else if (m.k === 'sig' && m.dir !== 'in' && !this.driven.has(m.slot)) {
        throw err(`"${join(inst.path, name)}" is not driven`, inst.comp.pos);
      }
    }
  }

  private orderComb(): I.CombAssign[] {
    const byDriver = new Map<number, number>();
    this.combAssigns.forEach((a, i) => byDriver.set(a.assign.signal, i));
    const deps = this.combAssigns.map((a) => {
      const reads = new Set<number>();
      this.reads(a.assign.value, reads);
      return [...reads].filter((s) => byDriver.has(s)).map((s) => byDriver.get(s)!);
    });
    const order: I.CombAssign[] = [];
    const state = new Array<number>(this.combAssigns.length).fill(0); // 0 new, 1 in progress, 2 done
    const visit = (i: number, chain: number[]): void => {
      if (state[i] === 2) return;
      if (state[i] === 1) {
        const loop = [...chain.slice(chain.indexOf(i)), i].map((j) => this.signals[this.combAssigns[j].assign.signal].path);
        throw err(`combinational loop: ${loop.join(' -> ')}`, this.combAssigns[i].pos);
      }
      state[i] = 1;
      for (const d of deps[i]) visit(d, [...chain, i]);
      state[i] = 2;
      order.push(this.combAssigns[i].assign);
    };
    for (let i = 0; i < this.combAssigns.length; i++) visit(i, []);
    return order;
  }

  // The signals an expression reads, including those read by the functions it calls.
  private reads(e: I.Expr, out: Set<number>): void {
    switch (e.k) {
      case 'sig': out.add(e.slot); return;
      case 'const': case 'reg': case 'local': return;
      case 'mem': case 'table': this.reads(e.index, out); return;
      case 'slice': case 'not': case 'neg': case 'zext': case 'sext': this.reads(e.e, out); return;
      case 'bin': this.reads(e.l, out); this.reads(e.r, out); return;
      case 'mux': this.reads(e.c, out); this.reads(e.t, out); this.reads(e.f, out); return;
      case 'cat': for (const p of e.parts) this.reads(p, out); return;
      case 'call':
        for (const a of e.args) this.reads(a, out);
        for (const s of this.fnReads[e.fn]) out.add(s);
        return;
    }
  }

  private stmtReads(body: I.Stmt[], out: Set<number>): void {
    for (const s of body) {
      switch (s.k) {
        case 'set':
          this.reads(s.value, out);
          if (s.place.k === 'mem') this.reads(s.place.index, out);
          break;
        case 'if': this.reads(s.cond, out); this.stmtReads(s.then, out); this.stmtReads(s.else, out); break;
        case 'match': this.reads(s.subject, out); for (const a of s.arms) this.stmtReads(a.body, out); break;
        case 'for': s.samePath?.forEach((e) => this.reads(e, out)); this.stmtReads(s.body, out); break;
        case 'proc': for (const a of s.args) this.reads(a, out); break;
        case 'return': if (s.value) this.reads(s.value, out); break;
      }
    }
  }

  // ----- host declarations -------------------------------------------------------------------------------------

  private hostDecls(root: Inst): void {
    for (const m of root.comp.members) {
      if (m.k !== 'host') continue;
      const args = new Map<string, S.HostArg>();
      for (const a of m.args) {
        if (args.has(a.key)) throw err(`"${a.key}" is given twice`, a.pos);
        args.set(a.key, a);
      }
      const take = (key: string): S.HostArg => {
        const a = args.get(key);
        if (!a) throw err(`host ${m.kind} needs "${key} = ..."`, m.pos);
        args.delete(key);
        return a;
      };
      const optional = (key: string): S.HostArg | null => (args.has(key) ? take(key) : null);
      const single = (a: S.HostArg): S.Expr => {
        if (Array.isArray(a.value)) throw err(`"${a.key}" takes one value, not a list`, a.pos);
        return a.value;
      };
      const exprs = (a: S.HostArg): S.Expr[] => {
        if (!Array.isArray(a.value)) throw err(`"${a.key}" is a list: [...]`, a.pos);
        return a.value.map((e) => {
          if (e.k === 'text') throw err(`"${a.key}" lists values, not text`, e.pos);
          return e;
        });
      };
      const int = (a: S.HostArg): number => this.intConst(single(a), root.scope);
      const rate = (count: S.HostArg, seconds: S.HostArg | null): I.Rational => {
        const num = BigInt(int(count));
        const den = seconds ? BigInt(int(seconds)) : 1n;
        if (num < 1n || den < 1n) throw err('a rate is a positive number per a positive number of seconds', count.pos);
        return { num, den };
      };
      switch (m.kind) {
        case 'clock':
          if (this.host.clock) throw err('the root declares at most one host clock', m.pos);
          this.host.clock = rate(take('ticks'), optional('seconds'));
          break;
        case 'video': {
          const mem = this.hostMem(single(take('memory')), root);
          const width = int(take('width'));
          const height = int(take('height'));
          const frame = this.hostSignal(single(take('frame')), root, 1);
          if (this.mems[mem].width !== 24) throw err('video memory holds u24 pixels (0xRRGGBB)', m.pos);
          if (this.mems[mem].size !== width * height) throw err(`video memory has ${this.mems[mem].size} pixels, not width * height`, m.pos);
          const columns = optional('shown_width');
          const rows = optional('shown_height');
          if ((columns === null) !== (rows === null)) throw err('a video gives "shown_width" and "shown_height" together, or neither', m.pos);
          let shown: I.Video['shown'] = null;
          if (columns && rows) {
            shown = { columns: this.hostSignal(single(columns), root, null), rows: this.hostSignal(single(rows), root, null) };
            if (this.signals[shown.columns].width > 32 || this.signals[shown.rows].width > 32) throw err('a shown size is at most 32 bits wide', columns.pos);
          }
          const shapeArg = optional('pixel_shape');
          let pixelShape: I.Video['pixelShape'] = { across: 1, down: 1 };
          if (shapeArg) {
            const bad = () => err('"pixel_shape" is [across, down]: two positive numbers, or signals that give them in each frame, the units each pixel is shown wide for the units it is shown tall', shapeArg.pos);
            const list = exprs(shapeArg);
            if (list.length !== 2) throw bad();
            const member = list.map((e) => this.memberAt(e, root));
            if (member.every((x) => x === null)) {
              const values = list.map((e) => this.intConst(e, root.scope));
              if (values.some((v) => v < 1)) throw bad();
              const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
              const g = gcd(values[0], values[1]);
              pixelShape = { across: values[0] / g, down: values[1] / g };
            } else {
              const [across, down] = list.map((e) => this.hostSignal(e, root, null));
              if (this.signals[across].width > 32 || this.signals[down].width > 32) throw err('a pixel shape\'s signal is at most 32 bits wide', shapeArg.pos);
              pixelShape = { acrossSignal: across, downSignal: down };
            }
          }
          this.host.video.push({ name: m.name, mem, width, height, frame, shown, pixelShape });
          break;
        }
        case 'audio': {
          const r = rate(take('samples'), optional('seconds'));
          const strobe = this.hostSignal(single(take('strobe')), root, 1);
          const list = take('channels');
          if (!Array.isArray(list.value) || list.value.length === 0) throw err('"channels" is a list of signals', list.pos);
          const channels = exprs(list).map((e) => this.hostSignal(e, root, null));
          for (const c of channels) {
            if (this.signals[c].width > 32) throw err('an audio sample is at most 32 bits wide', list.pos);
          }
          this.host.audio.push({ name: m.name, rate: r, strobe, channels });
          break;
        }
        case 'media':
        case 'save': {
          const mem = this.hostMem(single(take('memory')), root);
          const opt = m.kind === 'media' ? optional('optional') : null;
          const flag = opt === null ? 0 : int(opt);
          if (flag !== 0 && flag !== 1) throw err('"optional" is 1 (the machine runs without the content) or 0', opt!.pos);
          const lengthArg = optional('length');
          let length: number | null = null;
          if (lengthArg) {
            const r = this.memberAt(single(lengthArg), root);
            if (!r || r.k !== 'reg' || r.cell) throw err('"length" is a register, which the host sets to the number of elements the content fills', lengthArg.pos);
            if (2 ** r.width <= this.mems[mem].size) throw err(`"length" is a register of ${r.width} bits, too narrow for the memory's ${this.mems[mem].size} elements`, lengthArg.pos);
            length = r.slot;
          }
          const outArg = m.kind === 'media' ? optional('removable') : null;
          const removable = outArg === null ? 0 : int(outArg);
          if (removable !== 0 && removable !== 1) throw err('"removable" is 1 (a person changes the medium while the machine runs) or 0', outArg!.pos);
          if (removable === 1 && (flag !== 1 || length === null)) throw err('a removable medium is optional and has a "length", which is 0 while there is none', outArg!.pos);
          const at = m.kind === 'media' ? optional('at') : null;
          const fetch = m.kind === 'media' ? optional('fetch') : null;
          if ((at === null) !== (fetch === null)) throw err('a medium that the machine reads in parts has both "at" and "fetch"', m.pos);
          let part: I.Part | null = null;
          if (at && fetch) {
            if (length === null) throw err('a medium that the machine reads in parts has a "length", of the whole of it', m.pos);
            const mostArg = optional('most');
            const { width } = this.regs[length];
            const most = mostArg === null ? 2 ** width - 1 : int(mostArg);
            if (most < 1 || most >= 2 ** width) throw err(`"most" is from 1 to ${2 ** width - 1}, which "length" can count`, mostArg!.pos);
            part = { at: this.hostSignal(single(at), root, null), fetch: this.hostSignal(single(fetch), root, 1), most };
            if (this.signals[part.at].width > 32) throw err('"at" is at most 32 bits wide', at.pos);
            if (this.host.media.some((x) => x.mem === mem)) throw err('a medium that the machine reads in parts has a memory of its own', m.pos);
            if (writtenIn({ ticks: this.ticks, procs: this.procs, fns: this.fns }).has(mem)) throw err('no tick body writes the memory of a medium that the machine reads in parts: the host fills it', m.pos);
          }
          const changesArg = m.kind === 'save' ? optional('changes') : null;
          let changes: string | null = null;
          if (changesArg) {
            const of = single(changesArg);
            const medium = of.k === 'name' ? this.host.media.find((x) => x.name === of.name) : undefined;
            if (!medium?.part) throw err('"changes" names a host media declared before the save, which the machine reads in parts', changesArg.pos);
            if (this.mems[medium.mem].width !== this.mems[mem].width) throw err(`the changes of "${medium.name}" are of elements as wide as its own, ${this.mems[medium.mem].width} bits`, changesArg.pos);
            if (![8, 16, 32].includes(this.mems[mem].width)) throw err('a save of changes is of elements of 8, 16 or 32 bits', changesArg.pos);
            if (length === null) throw err('a save of changes has a "length", of the records in it', changesArg.pos);
            changes = medium.name;
          }
          this.host[m.kind].push({ name: m.name, mem, optional: flag === 1, length, removable: removable === 1, part, changes });
          break;
        }
        case 'keyboard': {
          const input = this.hostSignal(single(take('input')), root, null);
          const list = take('chars');
          const chars = this.hostTable(list, root);
          const width = this.signals[input].width;
          if (this.signals[input].role !== 'input') throw err('"input" is an "in" port of the root', list.pos);
          if (chars.length > width) throw err(`"chars" gives ${chars.length} keys; the input has ${width} bits`, list.pos);
          if (chars.some((c) => c > 0x10ffff)) throw err('a character is a Unicode code point, at most 0x10FFFF', list.pos);
          const heldArg = optional('held');
          const held = heldArg === null ? [] : this.hostTable(heldArg, root);
          if (heldArg !== null && held.length === 0) throw err('"held" lists at least one bit', heldArg.pos);
          for (const b of held) {
            if (b >= width) throw err(`bit ${b} is not a bit of the input, which has ${width} bits`, heldArg!.pos);
          }
          const same = (a: number[], b: number[]) => a.length === b.length && a.every((x) => b.includes(x));
          if (this.host.keyboard.some((k) => k.input === input && same(k.held, held))) {
            throw err(held.length === 0 ? 'the input already has a keyboard typed with no bit held' : 'the input already has a keyboard typed with these bits held', m.pos);
          }
          this.host.keyboard.push({ name: m.name, input, chars, held });
          break;
        }
        case 'places': {
          const inputArg = take('input');
          const input = this.hostSignal(single(inputArg), root, null);
          if (this.signals[input].role !== 'input') throw err('"input" is an "in" port of the root', inputArg.pos);
          const list = take('usages');
          const usages = this.hostTable(list, root);
          const width = this.signals[input].width;
          if (usages.length > width) throw err(`"usages" gives ${usages.length} keys; the input has ${width} bits`, list.pos);
          if (usages.some((u) => u > 0xffff)) throw err('a usage is a usage ID of the USB HID Keyboard/Keypad page, at most 0xFFFF', list.pos);
          const taken = new Set(this.host.places.filter((p) => p.input === input).flatMap((p) => p.usages));
          const seen = new Set<number>();
          for (const u of usages) {
            if (u === 0) continue;
            if (taken.has(u) || seen.has(u)) throw err(`usage ${u} is the place of two bits of the input`, list.pos);
            seen.add(u);
          }
          this.host.places.push({ name: m.name, input, usages });
          break;
        }
        case 'pad': {
          const inputArg = take('input');
          const input = this.hostSignal(single(inputArg), root, null);
          if (this.signals[input].role !== 'input') throw err('"input" is an "in" port of the root', inputArg.pos);
          const width = this.signals[input].width;
          const used = new Set(this.host.pads.filter((p) => p.input === input).flatMap((p) => [...Object.values(p.directions ?? {}), ...p.buttons.map((b) => b.bit)]));
          used.delete(null);
          const sticksTaken = new Set(this.host.pads.flatMap((p) => p.sticks.flatMap((s) => [s.x, s.y])));
          const bit = (a: S.HostArg, e: S.Expr = single(a)): number => {
            const b = this.intConst(e, root.scope);
            if (b >= width) throw err(`bit ${b} is not a bit of the input, which has ${width} bits`, e.pos);
            if (used.has(b)) throw err(`bit ${b} of the input is already a control of a pad`, e.pos);
            used.add(b);
            return b;
          };
          const sides = (['up', 'down', 'left', 'right'] as const).map((k) => optional(k));
          let directions: I.Directions | null = null;
          if (sides.some((a) => a !== null)) {
            const [up, down, left, right] = sides.map((a) => (a === null ? null : bit(a)));
            directions = { up, down, left, right };
          }
          const buttonsArg = optional('buttons');
          const labelsArg = optional('labels');
          const bits = buttonsArg ? exprs(buttonsArg).map((e) => bit(buttonsArg, e)) : [];
          const labels = labelsArg === null ? [] : Array.isArray(labelsArg.value) ? labelsArg.value : [labelsArg.value];
          if (labels.length !== bits.length) throw err(`"labels" gives ${labels.length} labels for ${bits.length} buttons`, (labelsArg ?? buttonsArg ?? m).pos);
          const buttons = bits.map((b, k) => {
            const l = labels[k];
            if (l.k !== 'text' || l.s.trim() === '') throw err('a label is a text, such as "Start"', l.pos);
            return { bit: b, label: l.s };
          });
          const sticksArg = optional('sticks');
          const ports = sticksArg === null ? [] : exprs(sticksArg).map((e) => {
            const s = this.hostSignal(e, root, null);
            if (this.signals[s].role !== 'input') throw err('"sticks" lists "in" ports of the root', e.pos);
            if (this.signals[s].width < 2 || this.signals[s].width > 32) throw err('a stick sets ports of 2 to 32 bits', e.pos);
            if (sticksTaken.has(s) || s === input) throw err('a port of a stick is set by that stick alone', e.pos);
            sticksTaken.add(s);
            return s;
          });
          if (ports.length % 2 !== 0) throw err('"sticks" lists two ports for each stick, for the right and for down', sticksArg!.pos);
          const sticks = Array.from({ length: ports.length / 2 }, (_, k) => ({ x: ports[2 * k], y: ports[2 * k + 1] }));
          if (directions === null && buttons.length === 0 && sticks.length === 0) throw err('a pad has a direction pad, buttons or sticks', m.pos);
          this.host.pads.push({ name: m.name, input, directions, buttons, sticks });
          break;
        }
        case 'pointer': {
          const videoArg = single(take('video'));
          const video = videoArg.k === 'name' ? this.host.video.findIndex((v) => v.name === videoArg.name) : -1;
          if (video < 0) throw err('"video" names a host video declared before the pointer', videoArg.pos);
          const port = (a: S.HostArg | null): number | null => {
            if (a === null) return null;
            const s = this.hostSignal(single(a), root, null);
            if (this.signals[s].role !== 'input') throw err(`"${a.key}" is an "in" port of the root`, a.pos);
            if (this.signals[s].width > 32) throw err(`"${a.key}" is at most 32 bits wide`, a.pos);
            return s;
          };
          const pair = (a: string, b: string): [number | null, number | null] => {
            const [p, q] = [optional(a), optional(b)];
            if ((p === null) !== (q === null)) throw err(`a pointer takes "${a}" and "${b}" together`, (p ?? q)!.pos);
            return [port(p), port(q)];
          };
          const [x, y] = pair('x', 'y');
          const [motionX, motionY] = pair('motion_x', 'motion_y');
          if (x === null && motionX === null) throw err('a pointer gives "x" and "y", "motion_x" and "motion_y", or both', m.pos);
          this.host.pointers.push({ name: m.name, video, x, y, motionX, motionY, buttons: port(optional('buttons')), wheelX: port(optional('wheel_x')), wheelY: port(optional('wheel_y')) });
          break;
        }
        case 'time': {
          const inputArg = take('input');
          const input = this.hostSignal(single(inputArg), root, null);
          if (this.signals[input].role !== 'input') throw err('"input" is an "in" port of the root', inputArg.pos);
          if (this.signals[input].width < 34) throw err('"input" holds seconds since 1970: at least 34 bits', inputArg.pos);
          this.host.time.push({ name: m.name, input });
          break;
        }
        default:
          throw err(`unknown host declaration "${m.kind}"; expected clock, video, audio, media, save, keyboard, places, pad, pointer or time`, m.pos);
      }
      for (const [key, a] of args) throw err(`host ${m.kind} does not take "${key}"`, a.pos);
      const all = [...this.host.video, ...this.host.audio, ...this.host.media, ...this.host.save, ...this.host.keyboard, ...this.host.places, ...this.host.pads, ...this.host.pointers, ...this.host.time];
      if (all.filter((x) => x.name === m.name).length > 1) throw err(`host name "${m.name}" is used twice`, m.pos);
    }
  }

  // The values of a list of constants, or of a constant table: NAME, or C.NAME, a table of component C.
  private hostTable(a: S.HostArg, root: Inst): number[] {
    if (Array.isArray(a.value)) {
      return a.value.map((e) => {
        if (e.k === 'text') throw err(`"${a.key}" lists values, not text`, e.pos);
        return this.intConst(e, root.scope);
      });
    }
    const e = a.value;
    const ref = e.k === 'name' ? this.constRef(e.name, root.scope, e.pos)
      : e.k === 'member' && this.components.has(e.obj) ? this.qualifiedConst(this.components.get(e.obj)!, e.name, e.pos)
      : null;
    if (!ref || ref.k !== 'table') throw err(`"${a.key}" is a list of constants or a constant table`, a.pos);
    return this.tables[ref.table].values.map(Number);
  }

  private hostMem(e: S.Expr, root: Inst): number {
    const m = this.memberAt(e, root);
    if (!m || m.k !== 'mem') throw err('expected a memory', e.pos);
    if (m.map) throw err('this memory is given to its instance element by element; name the memory that holds it', e.pos);
    return m.slot;
  }

  private hostSignal(e: S.Expr, root: Inst, width: number | null): number {
    const m = this.memberAt(e, root);
    if (!m || m.k !== 'sig') throw err('expected a signal', e.pos);
    if (width !== null && m.width !== width) throw err(`expected a u${width} signal`, e.pos);
    return m.slot;
  }

  private memberAt(e: S.Expr, inst: Inst): Member | null {
    if (e.k === 'name') return inst.members.get(e.name) ?? null;
    if (e.k === 'member') {
      // a member of an instance at any depth: a.b.c is member c of instance b of instance a
      let at: Inst = inst;
      for (const part of e.obj.split('.')) {
        const c = at.members.get(part);
        if (!c || c.k !== 'inst') return null;
        at = c.inst;
      }
      return at.members.get(e.name) ?? null;
    }
    return null;
  }

  // ----- routines ----------------------------------------------------------------------------------------------

  private fnId(name: string, ctx: Ctx, pos: Pos): number {
    const m = ctx.inst?.members.get(name);
    if (m && m.k === 'fn') {
      const inst = ctx.inst!;
      const id = inst.fnIds.get(name);
      if (id !== undefined) return id;
      return this.routine(m.decl, inst, (id) => inst.fnIds.set(name, id), pos);
    }
    if (m && m.k === 'proc') throw err(`"${name}" is a procedure; call it as a statement`, pos);
    const g = this.globalFns.get(name);
    if (!g) throw err(`no function named "${name}"`, pos);
    const id = this.globalFnIds.get(name);
    if (id !== undefined) return id;
    return this.routine(g, null, (id) => this.globalFnIds.set(name, id), pos);
  }

  private procId(name: string, ctx: Ctx, pos: Pos): number {
    const m = ctx.inst?.members.get(name);
    if (!m || m.k !== 'proc') throw err(`no procedure named "${name}" in this component`, pos);
    const inst = ctx.inst!;
    const id = inst.procIds.get(name);
    if (id !== undefined) return id;
    return this.routine(m.decl, inst, (id) => inst.procIds.set(name, id), pos);
  }

  private routine(decl: S.FnDecl | S.ProcDecl, inst: Inst | null, record: (id: number) => void, pos: Pos): number {
    const key = `${inst ? inst.path : ''}/${decl.name}`;
    if (this.routineInProgress.has(key)) throw err(`"${decl.name}" calls itself; recursion is not allowed`, pos);
    this.routineInProgress.add(key);
    const scope = inst ? inst.scope : GLOBAL;
    const ctx: Ctx = { inst, mode: decl.k, scopes: [new Map()], locals: [], ret: decl.k === 'fn' ? this.width(decl.ret, scope) : null, scope };
    const params = decl.params.map((p) => this.width(p.width, scope));
    decl.params.forEach((p, i) => this.bindLocal(p.name, params[i], false, ctx, p.pos));
    const body = this.block(decl.body, ctx, false);
    if (decl.k === 'fn' && !this.returns(body)) throw err(`fn "${decl.name}" can reach its end without "return"`, decl.pos);
    const r: I.Routine = { name: inst && inst.path !== '' ? `${inst.path}.${decl.name}` : decl.name, params, locals: ctx.locals, body };
    if (decl.k === 'fn' && decl.sameAs !== null) {
      const same = INSTRUCTIONS.get(decl.sameAs);
      if (!same) throw err(`no instruction named "${decl.sameAs}"`, decl.pos);
      if (`${params} ${ctx.ret}` !== `${same.params} ${same.result}`) throw err(`"${decl.sameAs}" takes values of ${same.params.join(' and ')} bits and gives one of ${same.result}`, decl.pos);
      r.sameAs = decl.sameAs;
    }
    this.routineInProgress.delete(key);
    let id: number;
    if (decl.k === 'fn') {
      this.fns.push(r);
      id = this.fns.length - 1;
      const reads = new Set<number>();
      this.stmtReads(body, reads);
      this.fnReads[id] = reads;
    } else {
      this.procs.push(r);
      id = this.procs.length - 1;
    }
    record(id);
    return id;
  }

  private returns(body: I.Stmt[]): boolean {
    const last = body[body.length - 1];
    if (!last) return false;
    if (last.k === 'return') return true;
    if (last.k === 'if') return this.returns(last.then) && this.returns(last.else);
    if (last.k === 'match') {
      return last.arms.some((a) => a.patterns.some((p) => p.care === 0n)) && last.arms.every((a) => this.returns(a.body));
    }
    return false;
  }

  // ----- statements --------------------------------------------------------------------------------------------

  private checkFreeName(name: string, ctx: Ctx, pos: Pos): void {
    if (ctx.scopes.some((s) => s.has(name)) || ctx.inst?.members.has(name) || (ctx.inst?.ruled && (name === 'machine' || ctx.inst.ruled.places.has(name))) || this.findConst(name, ctx.scope) || this.isGlobal(name)) {
      throw err(`"${name}" is already declared; choose another name`, pos);
    }
  }

  private bindLocal(name: string, width: number, mutable: boolean, ctx: Ctx, pos: Pos): Local {
    this.checkFreeName(name, ctx, pos);
    ctx.locals.push(width);
    const local = { slot: ctx.locals.length - 1, width, mutable };
    ctx.scopes[ctx.scopes.length - 1].set(name, { k: 'local', local });
    return local;
  }

  private block(body: S.Stmt[], ctx: Ctx, newScope = true): I.Stmt[] {
    if (newScope) ctx.scopes.push(new Map());
    const out = body.flatMap((s) => this.stmt(s, ctx));
    if (newScope) ctx.scopes.pop();
    return out;
  }

  private stmt(s: S.Stmt, ctx: Ctx): I.Stmt | I.Stmt[] {
    switch (s.k) {
      case 'let': {
        const value = this.exprAt(s.init, s.width === null ? null : this.width(s.width, ctx.scope), ctx);
        const local = this.bindLocal(s.name, value.w, s.mutable, ctx, s.pos);
        return { k: 'set', place: { k: 'local', slot: local.slot }, lo: 0, w: value.w, value };
      }
      case 'assign': {
        const parts = this.partsOf(s.target, ctx);
        const w = parts.reduce((n, t) => n + t.w, 0);
        const value = this.exprAt(s.value, w, ctx);
        if (parts.length === 1) return { k: 'set', ...parts[0], value };
        // The value is worked out once, before the first of the places is written.
        ctx.locals.push(w);
        const whole: I.Expr = { k: 'local', w, slot: ctx.locals.length - 1 };
        let lo = w;
        return [
          { k: 'set', place: { k: 'local', slot: whole.slot }, lo: 0, w, value },
          ...parts.map((t): I.Stmt => ({ k: 'set', ...t, value: { k: 'slice', w: t.w, e: whole, lo: (lo -= t.w) } })),
        ];
      }
      case 'if':
        return { k: 'if', cond: this.exprAt(s.cond, 1, ctx), then: this.block(s.then, ctx), else: s.else ? this.block(s.else, ctx) : [] };
      case 'match': {
        const subject = this.exprAt(s.subject, null, ctx);
        const w = subject.w;
        const arms = s.arms.map((a) => ({ patterns: a.patterns.map((p) => this.pattern(p, w, ctx.scope)), body: this.block(a.body, ctx) }));
        return { k: 'match', subject, arms };
      }
      case 'for': {
        const from = BigInt(this.intConst(s.from, ctx.scope));
        const to = BigInt(this.intConst(s.to, ctx.scope));
        if (to < from) throw err('a loop range runs from a lower bound to a higher bound', s.pos);
        const width = this.width(s.width, ctx.scope);
        if (to - 1n > maskOf(width)) throw err(`the loop range does not fit in u${width}`, s.pos);
        const samePath = s.samePath.map((e) => this.exprAt(e, null, ctx));
        ctx.scopes.push(new Map());
        const local = this.bindLocal(s.name, width, false, ctx, s.pos);
        const body = this.block(s.body, ctx);
        ctx.scopes.pop();
        return { k: 'for', local: local.slot, from, to, body, ...(samePath.length && { samePath }) };
      }
      case 'call': {
        if (ctx.mode !== 'tick' && ctx.mode !== 'proc') throw err('procedures are called only from tick blocks and procedures', s.pos);
        const id = this.procId(s.name, ctx, s.pos);
        const r = this.procs[id];
        if (s.args.length !== r.params.length) throw err(`"${s.name}" takes ${r.params.length} arguments`, s.pos);
        return { k: 'proc', proc: id, args: s.args.map((a, i) => this.exprAt(a, r.params[i], ctx)) };
      }
      case 'return':
        if (ctx.mode === 'fn') {
          if (!s.value) throw err('"return" in a fn gives a value', s.pos);
          return { k: 'return', value: this.exprAt(s.value, ctx.ret, ctx) };
        }
        if (s.value) throw err('only a fn returns a value', s.pos);
        return { k: 'return', value: null };
    }
  }

  private pattern(p: S.Pattern, w: number, scope: Scope): I.Pattern {
    if (p.name !== null) {
      const dot = p.name.indexOf('.');
      const comp = dot < 0 ? null : this.components.get(p.name.slice(0, dot));
      if (dot >= 0 && !comp) throw err(`no component named "${p.name.slice(0, dot)}"`, p.pos);
      const c = comp ? this.qualifiedConst(comp, p.name.slice(dot + 1), p.pos) : this.constRef(p.name, scope, p.pos);
      if (c.k !== 'const') throw err(`"${p.name}" is a table, not a single value`, p.pos);
      if (c.width !== w) throw err(`pattern is u${c.width} but the value matched is u${w}`, p.pos);
      return { care: maskOf(w), value: c.value };
    }
    if (p.num === null) return { care: 0n, value: 0n };
    const n = p.num;
    if (n.width !== null && n.width !== w) throw err(`pattern is u${n.width} but the value matched is u${w}`, p.pos);
    if (n.care !== null) {
      if (n.width === null && n.digitBits !== w) throw err(`pattern has ${n.digitBits} bits but the value matched is u${w}`, p.pos);
      return { care: n.care, value: n.value };
    }
    if (n.value > maskOf(w)) throw err(`pattern ${n.value} does not fit in u${w}`, p.pos);
    return { care: maskOf(w), value: n.value };
  }

  private place(t: S.Expr, ctx: Ctx): I.PlacePart {
    const writeState = (pos: Pos): void => {
      if (ctx.mode !== 'tick' && ctx.mode !== 'proc') throw err('state is written only in tick blocks and procedures', pos);
    };
    const whole = (e: S.Expr): I.PlacePart => {
      const named = this.placeNamed(e, ctx);
      if (named) {
        const parts = this.inPlace(named, e.pos, ctx, (x, c) => this.partsOf(x, c));
        if (parts.length !== 1) throw err(`"${named.name}" is more than one place; assign the whole of it`, e.pos);
        return parts[0];
      }
      const m = this.machineRef(e, ctx);
      if (m) {
        if (m.k !== 'reg') throw err(m.k === 'mem' ? 'this is a memory; index it' : 'a signal cannot be assigned; assign the state it is made from', e.pos);
        writeState(e.pos);
        return { place: { k: 'reg', slot: m.slot }, lo: 0, w: m.width };
      }
      if (e.k === 'name') {
        const b = this.lookupLocal(e.name, ctx);
        if (b) {
          if (b.k !== 'local' || !b.local.mutable) throw err(`"${e.name}" is not a "var"; it cannot be assigned`, e.pos);
          return { place: { k: 'local', slot: b.local.slot }, lo: 0, w: b.local.width };
        }
        const m = ctx.inst?.members.get(e.name);
        if (m && m.k === 'reg') {
          writeState(e.pos);
          return { place: m.cell ? { k: 'mem', slot: m.cell.mem, index: m.cell.index } : { k: 'reg', slot: m.slot }, lo: 0, w: m.width };
        }
        if (m && m.k === 'sig') throw err('signals are assigned only in comb blocks', e.pos);
        throw err(`"${e.name}" cannot be assigned`, e.pos);
      }
      if (e.k === 'index' && e.base.k === 'name') {
        const m = ctx.inst?.members.get(e.base.name);
        if (m && m.k === 'mem' && !this.lookupLocal(e.base.name, ctx)) {
          writeState(e.pos);
          const index = this.indexExpr(e.index, ctx);
          return { place: { k: 'mem', slot: m.slot, index: m.map ? m.map(index) : index }, lo: 0, w: m.width };
        }
      }
      if (e.k === 'index') {
        const r = this.machineRef(e.base, ctx);
        if (r && r.k === 'mem') {
          writeState(e.pos);
          return { place: { k: 'mem', slot: r.slot, index: this.indexExpr(e.index, ctx) }, lo: 0, w: r.width };
        }
      }
      throw err('cannot assign to this', e.pos);
    };
    if (t.k === 'slice' || (t.k === 'index' && !this.isMemIndex(t, ctx))) {
      const base = whole(t.base);
      const [hi, lo] = t.k === 'slice' ? [this.intConst(t.hi, ctx.scope), this.intConst(t.lo, ctx.scope)] : [this.intConst(t.index, ctx.scope), this.intConst(t.index, ctx.scope)];
      if (hi < lo || hi >= base.w) throw err(`bits [${hi}:${lo}] are not within u${base.w}`, t.pos);
      return { place: base.place, lo: base.lo + lo, w: hi - lo + 1 };
    }
    return whole(t);
  }

  private isMemIndex(e: S.Expr & { k: 'index' }, ctx: Ctx): boolean {
    if ((e.base.k === 'name' && this.lookupLocal(e.base.name, ctx)) || this.placeNamed(e.base, ctx)) return false;
    if (e.base.k !== 'name' && e.base.k !== 'member') return false;
    const r = this.ref(e.base, ctx);
    return r.k === 'mem' || r.k === 'table';
  }

  // Resolves a name that is not a local, or a.b: a member of this component, a port of an instance, a constant
  // (of this scope, or of component a), or in a link the state or signal at that path of the Design read.
  private ref(e: S.Expr & { k: 'name' | 'member' }, ctx: Ctx): Ref {
    if (e.k === 'name') {
      const m = ctx.inst?.members.get(e.name);
      if (m) {
        if (m.k === 'sig' || m.k === 'reg' || m.k === 'mem') return { ...m, own: true };
        throw err(`"${e.name}" is not a value`, e.pos);
      }
      const lower = this.linkedRef(e.name, ctx);
      if (lower) return lower;
      if (this.findConst(e.name, ctx.scope)) return this.constRef(e.name, ctx.scope, e.pos);
      throw err(`unknown name "${e.name}"`, e.pos);
    }
    const machine = this.machineRef(e, ctx);
    if (machine) return machine;
    const inst = ctx.inst?.members.get(e.obj);
    if (inst && inst.k === 'inst') return { ...this.childPort(e, ctx), own: true };
    const lower = this.linkedRef(`${e.obj}.${e.name}`, ctx);
    if (lower) return lower;
    const comp = this.components.get(e.obj);
    if (comp) return this.qualifiedConst(comp, e.name, e.pos);
    throw err(`"${e.obj}" is neither an instance nor a component`, e.pos);
  }

  private linkedRef(path: string, ctx: Ctx): Ref | null {
    const r = ctx.linked?.regs.get(path);
    if (r) return { k: 'reg', ...r, own: false };
    const m = ctx.linked?.mems.get(path);
    if (m) return { k: 'mem', ...m, own: false };
    const s = ctx.linked?.signals.get(path);
    if (s) return { k: 'sig', ...s, own: false };
    return null;
  }

  private constRef(name: string, scope: Scope, pos: Pos): Ref {
    const c = this.constant(name, scope, pos);
    return 'table' in c ? { k: 'table', table: c.table, width: c.width } : { k: 'const', width: c.width, value: c.value };
  }

  // Constant `name` of component `comp`, as an instance with default parameters sees it.
  private qualifiedConst(comp: S.ComponentDecl, name: string, pos: Pos): Ref {
    let scope = this.defaultScopes.get(comp.name);
    if (!scope) {
      scope = this.scopeOf(comp, [], GLOBAL, pos);
      this.defaultScopes.set(comp.name, scope);
    }
    const found = this.findConst(name, scope);
    if (!found || ('decl' in found && found.scope !== scope)) throw err(`component "${comp.name}" has no constant "${name}"`, pos);
    return this.constRef(name, scope, pos);
  }

  private lookupLocal(name: string, ctx: Ctx): Binding | null {
    for (let i = ctx.scopes.length - 1; i >= 0; i--) {
      const b = ctx.scopes[i].get(name);
      if (b) return b;
    }
    return null;
  }

  // ----- expressions -------------------------------------------------------------------------------------------

  // The width of an expression from its own parts, or null when only the context can give it (unsized numbers).
  private widthOf(e: S.Expr, ctx: Ctx): number | null {
    switch (e.k) {
      case 'num': return e.num.width;
      case 'name':
      case 'member': {
        if (e.k === 'name') {
          const b = this.lookupLocal(e.name, ctx);
          if (b) return b.k === 'local' ? b.local.width : b.expr.w;
          const named = this.placeNamed(e, ctx);
          if (named) return this.inPlace(named, e.pos, ctx, (x, c) => this.widthOf(x, c));
        }
        const r = this.ref(e, ctx);
        if (r.k === 'mem' || r.k === 'table') throw err(`this is a ${r.k === 'mem' ? 'memory' : 'table'}; index it`, e.pos);
        return r.width;
      }
      case 'index':
        return this.isMemIndex(e, ctx) ? this.ref(e.base as S.Expr & { k: 'name' | 'member' }, ctx).width : 1;
      case 'slice': return this.intConst(e.hi, ctx.scope) - this.intConst(e.lo, ctx.scope) + 1;
      case 'unary': return e.op === '!' ? 1 : this.widthOf(e.e, ctx);
      case 'binary':
        switch (e.op) {
          case '||': case '&&': case '==': case '!=': case '<': case '<=': case '>': case '>=': return 1;
          case '<<': case '>>': return this.widthOf(e.l, ctx);
          default: return this.widthOf(e.l, ctx) ?? this.widthOf(e.r, ctx);
        }
      case 'cond': return this.widthOf(e.t, ctx) ?? this.widthOf(e.f, ctx);
      case 'call':
        switch (e.name) {
          case 'zext': case 'sext':
            if (e.args.length !== 2) throw err(`${e.name}(value, width) takes 2 arguments`, e.pos);
            return this.intConst(e.args[1], ctx.scope);
          case 'cat': {
            let w = 0;
            for (const a of e.args) {
              const aw = this.widthOf(a, ctx);
              if (aw === null) throw err('every part of cat() needs a width; write sized numbers such as 4\'h0', a.pos);
              w += aw;
            }
            return w;
          }
          case 'slt': case 'sle': case 'sgt': case 'sge': return 1;
          case 'sar':
            if (e.args.length !== 2) throw err('sar(value, amount) takes 2 arguments', e.pos);
            return this.widthOf(e.args[0], ctx);
          default: return this.fnRet(e.name, ctx, e.pos);
        }
    }
  }

  private fnRet(name: string, ctx: Ctx, pos: Pos): number {
    const m = ctx.inst?.members.get(name);
    if (m && m.k === 'fn') return this.width(m.decl.ret, ctx.inst!.scope);
    const g = this.globalFns.get(name);
    if (!g) throw err(`no function named "${name}"`, pos);
    return this.width(g.ret, GLOBAL);
  }

  private childPort(e: S.Expr & { k: 'member' }, ctx: Ctx): Member & { k: 'sig' } {
    const c = ctx.inst?.members.get(e.obj);
    if (!c || c.k !== 'inst') throw err(`"${e.obj}" is not an instance`, e.pos);
    const p = c.inst.members.get(e.name);
    if (!p || p.k !== 'sig' || p.dir === 'wire') throw err(`"${e.obj}" has no port "${e.name}"`, e.pos);
    return p;
  }

  private exprAt(e: S.Expr, expected: number | null, ctx: Ctx): I.Expr {
    const own = this.widthOf(e, ctx);
    const w = own ?? expected;
    if (w === null) throw err('the width of this value is not known here; write a sized number such as 8\'d1', e.pos);
    if (expected !== null && w !== expected) throw err(`expected a u${expected} value, found u${w}`, e.pos);
    return this.build(e, w, ctx);
  }

  // An index or shift amount: any width; an unsized number gets the fewest bits that hold it.
  private indexExpr(e: S.Expr, ctx: Ctx): I.Expr {
    if (this.widthOf(e, ctx) === null) {
      const v = this.intConstBig(e, ctx.scope);
      if (v < 0n) throw err('expected a non-negative number', e.pos);
      return { k: 'const', w: bitLength(v), v };
    }
    return this.exprAt(e, null, ctx);
  }

  private readState(ctx: Ctx, pos: Pos): void {
    if (ctx.mode === 'const' || ctx.inst === null) throw err('only a component reads state and signals', pos);
  }

  private build(e: S.Expr, w: number, ctx: Ctx): I.Expr {
    switch (e.k) {
      case 'num': {
        if (e.num.care !== null) throw err('"?" digits are only allowed in match patterns', e.pos);
        if (e.num.value > maskOf(w)) throw err(`${e.num.value} does not fit in u${w}`, e.pos);
        return { k: 'const', w, v: e.num.value };
      }
      case 'name':
      case 'member': {
        if (e.k === 'name') {
          const b = this.lookupLocal(e.name, ctx);
          if (b) return b.k === 'local' ? { k: 'local', w, slot: b.local.slot } : b.expr;
          const named = this.placeNamed(e, ctx);
          if (named) return this.inPlace(named, e.pos, ctx, (x, c) => this.build(x, w, c));
        }
        const r = this.ref(e, ctx);
        switch (r.k) {
          case 'sig': case 'reg':
            if (r.own) this.readState(ctx, e.pos);
            if (r.k === 'reg' && r.cell) return { k: 'mem', w, slot: r.cell.mem, index: r.cell.index };
            return { k: r.k, w, slot: r.slot };
          case 'const':
            return { k: 'const', w, v: r.value };
          default:
            throw err('this is a memory or a table; index it', e.pos);
        }
      }
      case 'index': {
        if (this.isMemIndex(e, ctx)) {
          const r = this.ref(e.base as S.Expr & { k: 'name' | 'member' }, ctx);
          const index = this.indexExpr(e.index, ctx);
          if (r.k === 'mem') {
            if (r.own) this.readState(ctx, e.pos);
            return { k: 'mem', w, slot: r.slot, index: r.map ? r.map(index) : index };
          }
          return { k: 'table', w, table: (r as { table: number }).table, index };
        }
        const base = this.exprAt(e.base, null, ctx);
        const bit = this.intConst(e.index, ctx.scope);
        if (bit >= base.w) throw err(`bit ${bit} is not within u${base.w}`, e.pos);
        return { k: 'slice', w: 1, e: base, lo: bit };
      }
      case 'slice': {
        const base = this.exprAt(e.base, null, ctx);
        const hi = this.intConst(e.hi, ctx.scope);
        const lo = this.intConst(e.lo, ctx.scope);
        if (hi < lo || hi >= base.w) throw err(`bits [${hi}:${lo}] are not within u${base.w}`, e.pos);
        return { k: 'slice', w, e: base, lo };
      }
      case 'unary':
        if (e.op === '!') {
          if (w !== 1) throw err('"!" applies to u1 values', e.pos);
          return { k: 'not', w: 1, e: this.exprAt(e.e, 1, ctx) };
        }
        return { k: e.op === '~' ? 'not' : 'neg', w, e: this.exprAt(e.e, w, ctx) };
      case 'binary': {
        const op = e.op;
        if (op === '&&' || op === '||') {
          return { k: 'bin', w: 1, op: op === '&&' ? 'and' : 'or', l: this.exprAt(e.l, 1, ctx), r: this.exprAt(e.r, 1, ctx) };
        }
        if (op === '==' || op === '!=' || op === '<' || op === '<=' || op === '>' || op === '>=') {
          return this.compare(op, e.l, e.r, false, e.pos, ctx);
        }
        if (op === '<<' || op === '>>') {
          return { k: 'bin', w, op: op === '<<' ? 'shl' : 'shr', l: this.exprAt(e.l, w, ctx), r: this.indexExpr(e.r, ctx) };
        }
        const ops: Record<string, I.BinOp> = { '+': 'add', '-': 'sub', '*': 'mul', '/': 'divu', '%': 'remu', '&': 'and', '|': 'or', '^': 'xor' };
        return { k: 'bin', w, op: ops[op], l: this.exprAt(e.l, w, ctx), r: this.exprAt(e.r, w, ctx) };
      }
      case 'cond':
        return { k: 'mux', w, c: this.exprAt(e.c, 1, ctx), t: this.exprAt(e.t, w, ctx), f: this.exprAt(e.f, w, ctx) };
      case 'call':
        return this.call(e, w, ctx);
    }
  }

  private compare(op: '==' | '!=' | '<' | '<=' | '>' | '>=', l: S.Expr, r: S.Expr, signed: boolean, pos: Pos, ctx: Ctx): I.Expr {
    const ow = this.widthOf(l, ctx) ?? this.widthOf(r, ctx);
    if (ow === null) throw err('cannot compare two unsized numbers', pos);
    const a = this.exprAt(l, ow, ctx);
    const b = this.exprAt(r, ow, ctx);
    const lt: I.BinOp = signed ? 'lts' : 'ltu';
    const le: I.BinOp = signed ? 'les' : 'leu';
    switch (op) {
      case '==': return { k: 'bin', w: 1, op: 'eq', l: a, r: b };
      case '!=': return { k: 'bin', w: 1, op: 'ne', l: a, r: b };
      case '<': return { k: 'bin', w: 1, op: lt, l: a, r: b };
      case '<=': return { k: 'bin', w: 1, op: le, l: a, r: b };
      case '>': return { k: 'bin', w: 1, op: lt, l: b, r: a };
      case '>=': return { k: 'bin', w: 1, op: le, l: b, r: a };
    }
  }

  private call(e: S.Expr & { k: 'call' }, w: number, ctx: Ctx): I.Expr {
    const args = e.args;
    const arity = (n: number): void => {
      if (args.length !== n) throw err(`${e.name}() takes ${n} arguments`, e.pos);
    };
    switch (e.name) {
      case 'zext':
      case 'sext': {
        arity(2);
        const x = this.exprAt(args[0], null, ctx);
        if (w < x.w) throw err(`${e.name}() cannot narrow u${x.w} to u${w}; take a slice instead`, e.pos);
        return w === x.w ? x : { k: e.name, w, e: x };
      }
      case 'cat':
        if (args.length < 1) throw err('cat() takes at least 1 argument', e.pos);
        return { k: 'cat', w, parts: args.map((a) => this.exprAt(a, null, ctx)) };
      case 'slt': case 'sle': case 'sgt': case 'sge': {
        arity(2);
        const op = ({ slt: '<', sle: '<=', sgt: '>', sge: '>=' } as const)[e.name];
        return this.compare(op, args[0], args[1], true, e.pos, ctx);
      }
      case 'sar':
        arity(2);
        return { k: 'bin', w, op: 'sar', l: this.exprAt(args[0], w, ctx), r: this.indexExpr(args[1], ctx) };
      default: {
        if (ctx.mode === 'const' || ctx.mode === 'link') throw err('constants, links and places do not call functions', e.pos);
        const id = this.fnId(e.name, ctx, e.pos);
        const r = this.fns[id];
        if (args.length !== r.params.length) throw err(`"${e.name}" takes ${r.params.length} arguments`, e.pos);
        return { k: 'call', w, fn: id, args: args.map((a, i) => this.exprAt(a, r.params[i], ctx)) };
      }
    }
  }
}

// A root as a design names it: a component's name, or its name with values for some of its parameters, each a decimal
// or hexadecimal (0x) integer: "name(P = 1, Q = 0x10)". Parameters it leaves out take their defaults. After either, the
// rules that the component is given (syntax.ts, rules), in order: "name with a, b".
export function parseRoot(root: string): { name: string; params: [string, bigint][]; rules: string[] } {
  const m = /^\s*([A-Za-z_]\w*)\s*(?:\(([^)]*)\))?(?:\s*with\s+([A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)*))?\s*$/.exec(root);
  if (!m) throw err(`"${root}" is not a root: a component's name, or its name and parameters as "name(P = 1)", then any rules it is given as "with a, b"`, null);
  const params: [string, bigint][] = [];
  if (m[2] !== undefined && m[2].trim() !== '') {
    for (const part of m[2].split(',')) {
      const a = /^\s*([A-Za-z_]\w*)\s*=\s*(0x[0-9A-Fa-f]+|[0-9]+)\s*$/.exec(part);
      if (!a) throw err(`"${part.trim()}" in the root "${root}" is not a parameter's value, as "P = 1"`, null);
      params.push([a[1], BigInt(a[2])]);
    }
  }
  return { name: m[1], params, rules: m[3] === undefined ? [] : m[3].split(',').map((x) => x.trim()) };
}

// A root's name as parseRoot reads it, with the parameters' values and the rules in the order given.
export function formatRoot(name: string, params: readonly (readonly [string, bigint])[], rules: readonly string[] = []): string {
  return `${name}${params.length === 0 ? '' : `(${params.map(([k, v]) => `${k} = ${v}`).join(', ')})`}${rules.length === 0 ? '' : ` with ${rules.join(', ')}`}`;
}

export function elaborate(sources: Source[], root: string): I.Design {
  return new Elaborator(sources).design(root);
}

// Elaborates link `name`, its lower root component and its higher root component.
export function elaborateLink(sources: Source[], name: string): I.Link {
  return new Elaborator(sources).link(name, (root) => elaborate(sources, root));
}
