// The V810 (machines/v810, root v810_bench): the instructions and flags that MAME's V810 does not give, or gives in
// another way (checks/v810-mame.ts), against this file's own account of what Guy Perfect's Sacred Tech Scroll says of
// them. The arithmetic is JavaScript's: products and quotients of whole numbers are BigInt's, and those of
// floating-point numbers are of IEEE 754's double precision, rounded to single, which gives the same as one rounding.
// The cases are UGM's own, from a pseudo-random sequence: one instruction, with registers, status and 256 bytes of
// memory, seen at every address. Compared are all registers, the program counter, the status, the registers that save
// them, and the stores in turn. The check runs the cases on the WebAssembly tier.
//
// Not compared: FPR after an overflow, of which the Scroll says that it is not known.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { wasm } from '../src/wasm.ts';
import { Bench, V810_FILES, image, sequence } from './v810-mame.ts';

const CASES = 512; // of each unit
const [Z, S, OV, CY, FPR, FUD, FOV, FZD, FIV, FRO] = [1, 2, 4, 8, 0x10, 0x20, 0x40, 0x80, 0x100, 0x200];
const [ID, AE, EP, NP] = [0x1000, 0x2000, 0x4000, 0x8000];
const STATUS = 0xff3ff; // the bits that the status has

type State = { r: number[]; pc: number; psw: number; eipc: number; eipsw: number; fepc: number; fepsw: number; ecr: number };
type Stores = [address: number, value: number][];
type Fields = { a: number; b: number; n: number; read: (a: number) => number; stores: Stores };

// A result's flags; undefined ones stay.
function flags(s: State, v: number, ov: boolean | number, cy?: boolean | number): void {
  s.psw = (s.psw & ~(Z | S | OV | (cy === undefined ? 0 : CY))) | (v === 0 ? Z : 0) | (v < 0 || v > 0x7fffffff ? S : 0) | (ov ? OV : 0) | (cy ? CY : 0);
}
const put = (s: State, n: number, v: number): void => { if (n) s.r[n] = v >>> 0; };
function raise(s: State, code: number, handler: number, stores: Stores, restore = s.pc): void {
  if (s.psw & NP) {
    stores.push([0, (0xffff0000 | code) >>> 0], [4, s.psw], [8, s.pc]);
    return;
  }
  if (s.psw & EP) {
    [s.fepc, s.fepsw, s.ecr] = [restore, s.psw, ((code << 16) | (s.ecr & 0xffff)) >>> 0];
    [s.psw, s.pc] = [s.psw | NP, 0xffffffd0];
  } else {
    [s.eipc, s.eipsw, s.ecr] = [restore, s.psw, ((s.ecr & 0xffff0000) | code) >>> 0];
    [s.psw, s.pc] = [s.psw | EP, handler];
  }
  s.psw = (s.psw | ID) & ~AE;
}

const view = new DataView(new ArrayBuffer(4));
const real = (bits: number): number => { view.setUint32(0, bits); return view.getFloat32(0); };
const bitsOf = (v: number): number => { view.setFloat32(0, v); return view.getUint32(0); };
const reserved = (bits: number): boolean => ((bits >>> 23) & 255) === 255 || (((bits >>> 23) & 255) === 0 && (bits & 0x7fffff) !== 0);

// The result of an operation on floating-point numbers: `exact`, as double precision gives it, and whether that lost
// something already.
function float(s: State, f: Fields, exact: number, lost: boolean): void {
  const SMALLEST = 2 ** -126;
  const nearest = Math.abs(exact) < 2 ** -64 ? Math.fround(exact * 2 ** 150) / 2 ** 150 : Math.fround(exact);
  let v = nearest;
  if (!Number.isFinite(nearest)) {
    s.psw |= FOV;
    raise(s, 0xff64, 0xffffff60, f.stores);
    return;
  }
  if (nearest !== 0 && Math.abs(nearest) < SMALLEST) {
    s.psw |= FUD;
    v = nearest < 0 ? -0 : 0;
  } else if (lost || nearest !== exact) { s.psw |= FPR; }
  const bits = bitsOf(v);
  flags(s, bits, 0, bits >>> 31);
  if (v === 0) s.psw |= Z;
  put(s, f.n, bits);
  s.pc = (s.pc + 4) >>> 0;
}
// An operation of the operands b (the left) and a.
const floats = (of: (s: State, f: Fields, left: number, right: number) => void, operands: 1 | 2 = 2) => (s: State, f: Fields): void => {
  if (reserved(f.a) || (operands === 2 && reserved(f.b))) {
    s.psw |= FRO;
    raise(s, 0xff60, 0xffffff60, f.stores);
  } else { of(s, f, real(f.b), real(f.a)); }
};
const add = (s: State, f: Fields, x: number, y: number): void => {
  const sum = x + y;
  const part = sum - x;
  float(s, f, sum, x - (sum - part) !== 0 || y - part !== 0);
};
const whole = (round: (v: number) => number) => floats((s, f, _, v) => {
  if (v >= 2 ** 31 || v < -(2 ** 31)) {
    s.psw |= FIV;
    raise(s, 0xff70, 0xffffff60, f.stores);
    return;
  }
  const n = round(v);
  if (n !== v) s.psw |= FPR;
  flags(s, n >>> 0, 0);
  put(s, f.n, n);
  s.pc = (s.pc + 4) >>> 0;
}, 1);
const toEven = (v: number): number => {
  const down = Math.floor(v);
  return v - down === 0.5 ? down + (down & 1) : Math.floor(v + 0.5);
};

const multiply = (width: typeof BigInt.asIntN) => (s: State, f: Fields): void => {
  const p = width(32, BigInt(f.a)) * width(32, BigInt(f.b));
  const low = Number(BigInt.asUintN(32, p));
  flags(s, low, width(32, p) !== p);
  s.r[30] = Number(BigInt.asUintN(32, p >> 32n));
  put(s, f.n, low);
  s.pc = (s.pc + 2) >>> 0;
};
const divide = (width: typeof BigInt.asIntN) => (s: State, f: Fields): void => {
  if (f.a === 0) { raise(s, 0xff80, 0xffffff80, f.stores); return; }
  const [x, y] = [width(32, BigInt(f.b)), width(32, BigInt(f.a))];
  const q = Number(BigInt.asUintN(32, x / y));
  flags(s, q, width(32, x / y) !== x / y);
  s.r[30] = Number(BigInt.asUintN(32, x % y));
  put(s, f.n, q);
  s.pc = (s.pc + 2) >>> 0;
};

const search = (wanted: 0 | 1, way: 1 | -1) => (s: State, f: Fields): void => {
  let [word, bit] = [(s.r[30] & ~3) >>> 0, s.r[27] & 31];
  let found = false;
  while (!found && s.r[28] > 0) {
    found = ((f.read(word) >>> bit) & 1) === wanted;
    if (!found) s.r[29] = (s.r[29] + 1) >>> 0;
    s.r[28]--;
    bit += way;
    if (bit & 32) { word = (word + 4 * way) >>> 0; bit &= 31; }
  }
  [s.r[30], s.r[27]] = [word, bit];
  s.psw = found ? s.psw & ~Z : s.psw | Z;
  s.pc = (s.pc + 2) >>> 0;
};

type Unit = { name: string; first: (next: (n: number) => number) => number; second?: number; floats?: true; does: (s: State, f: Fields, first: number) => void };
const operation = (op: number) => (next: (n: number) => number): number => (op << 10) | next(0x400);
const second = (name: string, n: number, does: Unit['does'], isFloat?: true): Unit => ({ name, first: operation(62), second: n, does, floats: isFloat });
const UNITS: Unit[] = [
  second('ADDF.S', 4, floats(add), true),
  second('SUBF.S', 5, floats((s, f, x, y) => add(s, f, x, -y)), true),
  second('MULF.S', 6, floats((s, f, x, y) => float(s, f, x * y, false)), true),
  second('DIVF.S', 7, floats((s, f, x, y) => {
    if (y === 0) {
      s.psw |= x === 0 ? FIV : FZD;
      raise(s, x === 0 ? 0xff70 : 0xff68, 0xffffff60, f.stores);
    } else { float(s, f, x / y, Math.fround(x / y) * y !== x); }
  }), true),
  second('CMPF.S', 0, floats((s, _, x, y) => {
    s.psw = (s.psw & ~(Z | S | OV | CY)) | (x === y ? Z : 0) | (x < y ? S | CY : 0);
    s.pc = (s.pc + 4) >>> 0;
  }), true),
  second('CVT.WS', 2, (s, f) => float(s, f, f.a | 0, false)),
  second('CVT.SW', 3, whole(toEven), true),
  second('TRNC.SW', 11, whole(Math.trunc), true),
  second('MPYHW', 12, (s, f) => { put(s, f.n, Math.imul(f.b, (f.a << 15) >> 15)); s.pc = (s.pc + 4) >>> 0; }),
  second('REV', 10, (s, f) => { put(s, f.n, parseInt(f.a.toString(2).padStart(32, '0').split('').reverse().join(''), 2)); s.pc = (s.pc + 4) >>> 0; }),
  { name: 'MUL', first: operation(8), does: multiply(BigInt.asIntN) },
  { name: 'MULU', first: operation(10), does: multiply(BigInt.asUintN) },
  { name: 'DIV', first: operation(9), does: divide(BigInt.asIntN) },
  { name: 'DIVU', first: operation(11), does: divide(BigInt.asUintN) },
  ...([['SCH0BSU', 0, 1], ['SCH0BSD', 0, -1], ['SCH1BSU', 1, 1], ['SCH1BSD', 1, -1]] as const).map(([name, wanted, way], k): Unit =>
    ({ name, first: (next) => (31 << 10) | (next(32) << 5) | k, does: search(wanted, way) })),
  {
    name: 'CAXI', first: operation(58), does: (s, f, first) => {
      const at = (s.r[first & 31] + ((first >>> 16) << 16 >> 16) & ~3) >>> 0;
      const v = f.read(at);
      const d = (f.b - v) >>> 0;
      flags(s, d, ((f.b ^ v) & (f.b ^ d)) < 0, f.b < v);
      f.stores.push([at, d === 0 ? s.r[30] : v]);
      put(s, f.n, v);
      s.pc = (s.pc + 4) >>> 0;
    },
  },
  {
    name: 'LDSR', first: operation(28), does: (s, f, first) => {
      const n = first & 31;
      if (n === 0) s.eipc = (f.b & ~1) >>> 0;
      if (n === 1) s.eipsw = f.b & STATUS;
      if (n === 2) s.fepc = (f.b & ~1) >>> 0;
      if (n === 3) s.fepsw = f.b & STATUS;
      if (n === 5) s.psw = f.b & STATUS;
      s.pc = (s.pc + 2) >>> 0;
    },
  },
  {
    name: 'STSR', first: operation(29), does: (s, f, first) => {
      const values: Record<number, number> = { 0: s.eipc, 1: s.eipsw, 2: s.fepc, 3: s.fepsw, 4: s.ecr, 5: s.psw, 6: 0x5346, 7: 0xe0, 30: 4 };
      put(s, f.n, values[first & 31] ?? 0);
      s.pc = (s.pc + 2) >>> 0;
    },
  },
  {
    name: 'TRAP', first: operation(24), does: (s, f, first) =>
      raise(s, 0xffa0 + (first & 31), first & 16 ? 0xffffffb0 : 0xffffffa0, f.stores, (s.pc + 2) >>> 0),
  },
  {
    name: 'invalid instructions',
    first: (next) => { const op = [27, 50, 54, 31][next(4)]; return (op << 10) | (next(32) << 5) | (op === 31 ? [4, 5, 6, 7, 16, 24, 31][next(7)] : next(32)); },
    does: (s, f) => raise(s, 0xff90, 0xffffff90, f.stores),
  },
  { name: 'invalid second operations', first: operation(62), second: -1, does: (s, f) => raise(s, 0xff90, 0xffffff90, f.stores) },
];

const EDGES = [0, 1, 2, 0x7fffffff, 0x80000000, 0x80000001, 0xfffffffe, 0xffffffff];
const REALS = [
  0, 0x80000000, 0x3f800000, 0xbf800000, 0x3f000000, 0xbf000000, 0x3fc00000, 0x40200000, 0xc0200000, 0x4effffff, 0x4f000000, 0xcf000000, 0xcf000001,
  0x7f7fffff, 0xff7fffff, 0x00800000, 0x80800000, 0x00800001, 0x00000001, 0x007fffff, 0x7f800000, 0xff800000, 0x7fc00000, 0x7f800001,
];
const NAMES = ['pc', 'psw', 'eipc', 'eipsw', 'fepc', 'fepsw', 'ecr'] as const;

function runUnit(unit: Unit, bench: Bench, seed: number): string[] {
  const next = sequence(seed);
  const any = (): number => (next(0x10000) * 0x10000 + next(0x10000)) >>> 0;
  const near = (): number => (next(4) === 0 ? EDGES[next(8)] : next(4) === 0 ? next(64) : any());
  // Exponents of all sizes, or near 127, so that sums cancel and whole numbers have parts.
  const number = (): number => (next(4) === 0 ? REALS[next(REALS.length)]
    : ((next(2) << 31) | ((next(2) ? 1 + next(254) : 120 + next(40)) << 23) | (next(3) ? next(0x800000) : next(4) << 21)) >>> 0);
  const pattern = image();
  const failures: string[] = [];
  for (let k = 0; k < CASES; k++) {
    const pc = (any() & 0x7ffffffe) >>> 0;
    const first = unit.first(next);
    const low = unit.second === undefined ? next(0x10000)
      : ((unit.second < 0 ? [1, 13 + next(51)][next(2)] : unit.second) << 10) | next(0x400);
    const r = [0, ...Array.from({ length: 31 }, unit.floats ? number : near)];
    if (unit.floats && next(8) === 0) r[first & 31] = (r[(first >> 5) & 31] ^ (next(2) << 31)) >>> 0; // equal, or opposite
    r[0] = 0;
    if (unit.name.startsWith('SCH')) r[28] = next(8) === 0 ? 0 : next(100);
    const busy = [0, 0, 0, EP, NP, EP | NP][next(6)];
    const s: State = { r, pc, psw: (next(16) << 16) | busy | (next(2) * ID) | next(0x400), eipc: (any() & ~1) >>> 0, eipsw: next(0x100000) & STATUS, fepc: (any() & ~1) >>> 0, fepsw: next(0x100000) & STATUS, ecr: any() };
    // Now and then the memory holds long runs of equal bits, which a search has to cross.
    const memory = next(2) ? pattern : pattern.map((v) => (v < 128 ? 0 : v < 250 ? 255 : v));
    const words = [...s.r.slice(1), ...NAMES.map((n) => s[n])];
    const code = [first & 255, first >> 8, low & 255, low >> 8];
    const byte = (a: number): number => ((a - pc) >>> 0 < 4 ? code[(a - pc) >>> 0] : memory[a & 255]);
    const read = (at: number): number => { const a = (at & ~3) >>> 0; return (byte(a) | (byte(a + 1) << 8) | (byte(a + 2) << 16) | (byte(a + 3) << 24)) >>> 0; };

    const stores: Stores = [];
    unit.does(s, { a: r[first & 31], b: r[(first >> 5) & 31], n: (first >> 5) & 31, read, stores }, (first | (low << 16)) >>> 0);
    s.r[0] = 0;
    const wanted = [...s.r.slice(1), ...NAMES.map((n) => s[n])].map((v) => v >>> 0);

    const seen: Stores = [];
    bench.start(words);
    bench.run(read, (a, _, v) => { seen.push([a, v]); }, unit.name.startsWith('SCH'));
    const got = bench.words();
    if (s.psw & FOV && unit.floats) {
      for (const list of [wanted, got]) for (const i of [32, 34, 36]) list[i] = (list[i] & ~FPR) >>> 0;
      for (const list of [stores, seen]) if (list[1]) list[1][1] &= ~FPR;
    }
    const differs = got.findIndex((v, i) => v !== wanted[i]);
    if (differs >= 0 || JSON.stringify(seen) !== JSON.stringify(stores)) {
      const name = differs < 0 ? 'what it stores' : differs < 31 ? `r${differs + 1}` : NAMES[differs - 31];
      const hex = (v: number): string => `${v.toString(16)}h`;
      failures.push(`case ${k}, ${hex(first)} with ${hex(words[(first & 31) - 1] ?? 0)} and ${hex(words[((first >> 5) & 31) - 1] ?? 0)}: ${name} differs`
        + (differs < 0 ? '' : `, ${hex(got[differs])} in the place of ${hex(wanted[differs])}`));
    }
  }
  return failures;
}

export const v810Results: Check = {
  id: 'v810-results',
  machine: 'v810',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(V810_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const bench = new Bench(wasm(elaborate(sources, 'v810_bench')));
    bench.m.setInput('irq', 0n);
    const items = UNITS.map((unit, k): ItemResult => {
      const failures = runUnit(unit, bench, (k + 1) * 0x9e3779b1);
      return { id: unit.name, passed: CASES - failures.length, total: CASES, failures: failures.slice(0, 3) };
    });
    return { check: 'v810-results', unit: 'unit', items };
  },
};
