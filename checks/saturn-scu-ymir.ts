// The Saturn's system controller (machines/saturn-scu) against Ymir's (checks/saturn-ymir.ts): programs for its geometry processor,
// and moves between the main RAM and VDP1's memory. Each unit is a kind of program or of move, from pseudo-random sequences. What is
// compared is the 256 words of the geometry processor's memory after a program, or 4,096 words of each memory and the registers after
// a move.
//
// Not compared: how long any of it takes, and what follows, which Ymir has ways of its own for: the program counter after a program's
// end; two parts of one instruction that use one column of the memory in different ways; a loop that is written into a loop of one
// instruction; a move into the program's own memory; and moves whose place goes on from an address that is no multiple of 4.

import { elaborate } from '../src/elaborate.ts';
import { wasm } from '../src/wasm.ts';
import { checkOf, sequence, type Comparison, type Next } from './saturn-ymir.ts';

const BASE = 0x25fe0000;
const HIGH = 0x06000000; // the main RAM
const VDP1 = 0x05c00000;
const WORDS = 4096;

// ----- programs for the geometry processor -----

const SUMS = [0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 15];
const pick = (n: Next, list: readonly number[]): number => list[n(list.length)];
const some32 = (n: Next): number => {
  const any = ((n(65536) << 16) | n(65536)) >>> 0;
  return n(12) > 5 ? pick(n, [any, n(100), -n(100) >>> 0, 0x80000000, 0x7fffffff, 0, 0xffffffff]) : any;
};
const sum = (n: Next): number => ((pick(n, SUMS) << 26) | (n(2) << 25) | (n(4) << 23) | (n(8) << 20) | (n(2) << 19) | (n(4) << 17) | (n(8) << 14)) >>> 0;
const move = (n: Next): number => (sum(n) | (pick(n, [0, 1, 3]) << 12) | (pick(n, [0, 1, 2, 3, 4, 5, 12, 13, 14, 15, 10]) << 8) | (n(2) ? n(8) : 9 + n(2))) >>> 0;
// The same, but without a column that is both read and written.
function calm(n: Next): number {
  for (;;) {
    const i = move(n);
    const reads = ((i >>> 25) & 1 || ((i >>> 23) & 3) === 3 ? 1 << ((i >>> 20) & 3) : 0) | ((i >>> 19) & 1 || ((i >>> 17) & 3) === 3 ? 1 << ((i >>> 14) & 3) : 0);
    if (((i >>> 12) & 3) !== 1 || ((i >>> 8) & 15) > 3 || !((reads >>> ((i >>> 8) & 3)) & 1)) return i;
  }
}
const LOAD = 0x80000000;
const JUMP = 0xd0000000;
const AGAIN = 0xe8000000; // the next instruction, as often as LOP says
const BACK = 0xe0000000; // to TOP
const END = 0xf0000000;
const condition = (n: Next): number => 0x40 | (n(2) << 5) | pick(n, [1, 2, 3, 4]);
const load = (n: Next): number => (n(3) ? calm(n) : (LOAD | (pick(n, [0, 1, 2, 3, 4, 5, 10]) << 26) | (n(2) ? n(1 << 25) : (1 << 25) | (condition(n) << 19) | n(1 << 19))) >>> 0);
const loops = (times: number): number => (LOAD | (10 << 26) | times) >>> 0;

function program(n: Next, make: (n: Next) => number): number[] {
  const p = [0, 1, 2, 3].map((k) => 0x1000 | ((12 + k) << 8) | n(64));
  while (p.length < 60) p.push(make(n));
  return p;
}
// No jump leads into the middle of a loop, which might then never end.
function jumping(n: Next): number[] {
  const p = [0, 1, 2, 3].map((k) => 0x1000 | ((12 + k) << 8) | n(64));
  while (p.length < 104) {
    const at = p.length;
    switch (n(6)) {
      case 0: p.push((JUMP | (condition(n) << 19) | (at + 2 + n(4))) >>> 0, calm(n), sum(n), sum(n), sum(n)); break;
      case 1: p.push(JUMP + at + 2 + n(4), calm(n), sum(n), sum(n), sum(n)); break;
      case 2: p.push(loops(n(5)), AGAIN, sum(n)); break;
      case 3:
        p.push(loops(n(4)), 0x1b00 | (at + 2));
        for (let i = 1 + n(4); i > 0; i--) p.push(sum(n));
        p.push(BACK, sum(n));
        break;
      default: p.push(calm(n));
    }
  }
  return p;
}
// A program writes out at its end what its registers hold.
const LAST = [0x3009, 0x310a, 0x18000000, 0x3209, 0x330a, 2 << 17, 0x18000000 | (2 << 23), 0x3009, 0x310a, 0x20000, 0x18000000, 0x3209, 0x330a, END];
const whole = (p: number[]): number[] => [...p, ...Array<number>(118 - p.length).fill(0), ...LAST];
// A program that lets the processor move words: from the main RAM or VDP1's memory (at 100h) into a column, or out of it.
const [FROM, TO] = [6, 7];
const place = (register: number, at: number): number => (LOAD | (register << 26) | (at >>> 2)) >>> 0;
const moves = (step: number, column: number, count: number, out: boolean, keeps: boolean): number => (0xc0000000 | (step << 15) | ((keeps ? 1 : 0) << 14) | ((out ? 1 : 0) << 12) | (column << 8) | count) >>> 0;
const waits = (at: number): number => (JUMP | (0x68 << 19) | at) >>> 0;
function moving(n: Next, out: boolean): number[] {
  const memory = n(2) ? HIGH : VDP1;
  const step = out ? n(8) : n(2);
  const p = [0x1c00, 0x1d00, 0x1e00, 0x1f00, place(out ? TO : FROM, memory + 0x100), moves(step, 0, 1 + n(6), out, n(2) === 1), waits(6), 0, moves(step, 1, 1 + n(4), out, false), waits(9), 0];
  return [...p, 0, 0, 0, 0, END];
}

// ----- moves by the controller -----

type Order = ['write', number, number] | ['read', number] | 'wait';
type Case = { orders: Order[]; high: number[]; low: number[]; memories: boolean };

const running = (p: number[], n: Next): Order[] => [
  ['write', 0x80, 0x8000], ...p.map((x): Order => ['write', 0x84, x]), ['write', 0x88, 0], ...Array.from({ length: 256 }, (): Order => ['write', 0x8c, some32(n)]),
  ['write', 0x80, 0x18000], 'wait', ['write', 0x88, 0], ...Array.from({ length: 256 }, (): Order => ['read', 0x8c]),
];
const numbered = (kind: number): number[] => Array.from({ length: WORDS }, (_, i) => ((kind << 24) | (((i * 4) & 255) << 16) | (((i * 4 + 2) & 255) << 8) | (i >> 6)) >>> 0);
const TABLE = 0x3000;

function carried(n: Next, how: 'in' | 'out' | 'table', unit: 1 | 2 | 4): Case {
  const high = numbered(0x11);
  const outward = how === 'out' || (how === 'table' && n(2) === 1);
  const make = (): { from: number; to: number; count: number } => ({
    from: (outward ? HIGH : VDP1) + 0x400 + n(64 / unit) * unit, to: (outward ? VDP1 : HIGH) + 0x800 + n(64 / unit) * unit, count: (1 + n(40 / unit)) * unit,
  });
  const channel = n(3) * 0x20;
  // Work RAM is written in steps of 4 bytes, and what is unaligned goes out in steps of 2.
  const steps = (1 << 8) | (outward ? (unit === 4 ? n(8) : 1) : 2);
  const orders: Order[] = [];
  if (how === 'table') {
    const count = 1 + n(3);
    for (let i = 0; i < count; i++) {
      const m = make();
      high.splice(TABLE / 4 + 3 * i, 3, m.count, m.to + i * 0x800, (m.from | (i === count - 1 ? 0x80000000 : 0)) >>> 0);
    }
    orders.push(['write', channel + 4, HIGH + TABLE], ['write', channel + 0xc, steps], ['write', channel + 0x14, 0x01000007]);
  } else {
    const m = make();
    orders.push(['write', channel, m.from], ['write', channel + 4, m.to], ['write', channel + 8, m.count], ['write', channel + 0xc, steps], ['write', channel + 0x14, (n(2) << 16) | (n(2) << 8) | 7]);
  }
  orders.push(['write', channel + 0x10, 0x101], 'wait', ['read', channel], ['read', channel + 4], ['read', channel + 8], ['read', 0x7c]);
  return { orders, high, low: numbered(0x22), memories: true };
}
const reckoning = (n: Next, p: number[]): Case => ({ orders: running(p, n), high: [], low: [], memories: false });
const reckoningWithMoves = (n: Next, out: boolean): Case => ({ orders: running(moving(n, out), n), high: numbered(0x11), low: numbered(0x22), memories: true });

const KINDS: [string, (n: Next) => Case][] = [
  ['programs that add and multiply', (n) => reckoning(n, whole(program(n, sum)))],
  ['programs that also move numbers', (n) => reckoning(n, whole(program(n, calm)))],
  ['programs that also load numbers, on conditions', (n) => reckoning(n, whole(program(n, load)))],
  ['programs that jump and repeat', (n) => reckoning(n, whole(jumping(n)))],
  ['programs that fetch from the memories', (n) => reckoningWithMoves(n, false)],
  ['programs that store into the memories', (n) => reckoningWithMoves(n, true)],
  ['moves of words into the main RAM', (n) => carried(n, 'in', 4)],
  ['moves of halves of words into the main RAM', (n) => carried(n, 'in', 2)],
  ['moves of bytes into the main RAM', (n) => carried(n, 'in', 1)],
  ["moves of words into VDP1's memory", (n) => carried(n, 'out', 4)],
  ["moves of halves of words into VDP1's memory", (n) => carried(n, 'out', 2)],
  ['moves that a table lists', (n) => carried(n, 'table', 4)],
];
const CASES = 8;
const caseOf = (unit: number, k: number): Case => KINDS[unit][1](sequence(1 + unit * CASES + k));

export const saturnScu: Comparison = {
  id: 'saturn-scu-ymir',
  machine: 'saturn-scu',
  unit: 'kind of program or move',
  units: KINDS.map(([name]) => name),
  cases: CASES,
  files: ['machines/saturn-scu/saturn-scu.ugm', 'machines/saturn-scu/dsp.ugm'],
  orders(unit, k) {
    const { orders, high, low, memories } = caseOf(unit, k);
    return [7, HIGH, high.length, ...high, 7, VDP1, low.length, ...low,
      ...orders.flatMap((o) => (o === 'wait' ? [2, 1] : o[0] === 'write' ? [7, BASE + o[1], 1, o[2]] : [10, BASE + o[1], 1])),
      ...(memories ? [4, HIGH, 2 * WORDS, 4, VDP1, 2 * WORDS] : [])];
  },
  judged(answer, unit, k) {
    const { orders, memories } = caseOf(unit, k);
    const reads = orders.filter((o) => o[0] === 'read').length;
    if (!memories) return answer;
    return [...answer.subarray(0, reads), ...Array.from({ length: 2 * WORDS }, (_, i) => ((answer[reads + 2 * i] << 16) | answer[reads + 2 * i + 1]) >>> 0)];
  },
  runner(sources) {
    const design = elaborate(sources, 'saturn_scu');
    return (unit, k) => {
      const { orders, high, low, memories } = caseOf(unit, k);
      const m = wasm(design);
      const ram = new Uint32Array(524288);
      ram.set(high);
      m.writeMemory(m.memSlot('ram'), ram);
      const outside = new Uint32Array(131072);
      outside.set(low);
      const set = (name: string, v: number): void => m.setInput(name, BigInt(v >>> 0));
      const [ask, asksWrite, askAt, askLanes, askData, read] = ['ask', 'ask_write', 'ask_at', 'ask_lanes', 'ask_data', 'read'].map((s) => m.signalSlot(s));
      const get = (slot: number): number => m.signalNumber(slot) >>> 0;
      // One tick, in which VDP1's memory answers.
      const tick = (): void => {
        m.settle();
        const asked = get(ask) !== 0;
        if (asked) {
          const i = (get(askAt) >>> 2) & 0x1ffff;
          if (get(asksWrite)) {
            const lanes = [0, 1, 2, 3].reduce((r, b) => r | ((get(askLanes) >> b) & 1 ? 0xff << (8 * b) : 0), 0);
            outside[i] = (outside[i] & ~lanes) | (get(askData) & lanes);
          }
          set('answer', outside[i]);
        }
        set('answered', asked ? 1 : 0);
        m.run(1, [], () => false);
      };
      const out: number[] = [];
      tick();
      for (const o of orders) {
        if (o === 'wait') { for (let i = 0; i < 3000; i++) tick(); continue; }
        set('at', o[1]);
        if (o[0] === 'write') {
          set('go', 1);
          set('write', 1);
          set('lanes', 15);
          set('value', o[2]);
          tick();
          set('go', 0);
          set('write', 0);
          continue;
        }
        m.settle();
        out.push(get(read));
        if (o[1] !== 0x8c) continue;
        set('go', 1);
        tick();
        set('go', 0);
      }
      if (!memories) return out;
      m.copyMemory(m.memSlot('ram'), ram);
      return [...out, ...ram.subarray(0, WORDS), ...outside.subarray(0, WORDS)];
    };
  },
  saw: [
    '25be689f3165a3f3', '3f50451408970ced', '6710d91e50cceff4', '2085cab06d6c45d8', 'dd5b2353ebd459f2', '2160aa85f1852a80',
    'f5b79c11425050f2', '1f0fe8de78336c55', '1c0d134ef6206a66', '9ca3ada6beb722ee', 'e03017692fddbcb6', '815b3e1c927ce2e3',
  ],
};
export const saturnScuYmir = checkOf(saturnScu);
