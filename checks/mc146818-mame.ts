// The MC146818 (machines/mc146818) against MAME's MC146818 (src/devices/machine/mc146818.cpp, BSD-3-Clause), at
// revision MAME_REVISION, an outside implementation used only to compare with: nothing of it is in the description,
// which is written from Motorola's data sheet. The corpus is UGM's own: the runs below (the address and a byte
// written, a byte read, the IRQ line read, and cycles of the 32.768 kHz crystal let pass), each with the SHA-256 of
// what MAME's code gives for it, driven by test/mc146818-oracle.cpp: a line for each byte read and for each reading of
// the IRQ line. test/mc146818-mame.test.ts compiles MAME's file at that revision (fetched at test time, never stored
// here) and requires that it gives exactly these hashes.
//
// The check runs each run on the WebAssembly tier (the other tiers agree with it by the machine's tier agreement
// check, checks/tiers.ts): each write and each read takes two ticks, and each cycle of the crystal two (`osc` high,
// then low), so that the accesses of a moment fall between two of the crystal's rises. The unit is one run.
//
// The runs keep to what the data sheet defines, and every run is checked to keep to it (lawful) before it runs:
//   - register A is written only with the divider bits 010 (running from the crystal) or 11x (the chain held in
//     reset), and, while the chain runs, only to hold it in reset or with the value it has: the rate and the divider
//     are chosen while the chain is held, as the data sheet's start-up sequence does;
//   - while an update is in progress (UIP set: from the moment it starts to 73 cycles after it), nothing is written,
//     and nothing is read but register A, as the data sheet says the time is not valid then; and register A is not
//     read at the moment the update ends, 73 cycles after it starts, since the data sheet's 1984 us, the length of
//     an update, is 65.01 cycles of the crystal, not a whole number;
//   - register C and the IRQ line are read, and the chain is held in reset, only where the phase of the periodic flag
//     within its period (P cycles, counted from the chain leaving reset) is not from P/4 to below 3P/4: the data sheet
//     gives the flag's rate, not its phase, which the description sets at P/2 and MAME at P/4 or 3P/4 (by the state
//     its square wave was left in), so that each read sees the same flags under any of them;
//   - the time is written only with values that are valid in the mode of register B (the data sheet leaves the clock
//     undefined otherwise), and every run begins by writing register A, before which MAME's timers have not started.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';

export const MAME_REVISION = 'mame0270';
export const FILES = ['machines/mc146818/mc146818.ugm'];

// A command: the address written (['a', byte]), the byte addressed written (['w', byte]) or read (['r']), the IRQ line
// read (['i']), or cycles of the crystal let pass (['c', n]).
export type Command = ['a', number] | ['w', number] | ['r'] | ['i'] | ['c', number];

const set = (index: number, v: number): Command[] => [['a', index], ['w', v]];
const get = (index: number): Command[] => [['a', index], ['r']];
const SECOND = 32768;
const HALF = 16384;
const UPDATE = 73; // cycles from the start of an update to its end
const bcd = (n: number): number => Math.floor(n / 10) * 16 + (n % 10);

// The time: seconds, minutes, hours, day of the week, day of the month, month, year, as written in the mode.
function time(t: number[], binary: boolean): Command[] {
  const [s, m, h, w, d, mo, y] = t;
  const v = (n: number): number => (binary ? n : bcd(n));
  return [...set(0, v(s)), ...set(2, v(m)), ...set(4, h), ...set(6, v(w)), ...set(7, v(d)), ...set(8, v(mo)), ...set(9, v(y))];
}
const readTime: Command[] = [0, 2, 4, 6, 7, 8, 9].flatMap((i) => get(i));
const readAll: Command[] = Array.from({ length: 64 }, (_, i) => get(i)).flat();

// The chain held in reset with rate r, the mode written, then the chain started: the data sheet's start-up.
const start = (b: number, rate = 0): Command[] => [...set(0x0A, 0x60 | rate), ...set(0x0B, b)];
const run = (rate = 0): Command[] => set(0x0A, 0x20 | rate);

// From one cycle before an update starts to 79 cycles after, reading register A where it shows UIP rising and
// falling, then the time and register C, and the IRQ line.
const throughUpdate = (): Command[] => [...get(0x0A), ['c', 1], ...get(0x0A), ['c', 8], ...get(0x0A), ['c', UPDATE - 10],
  ...get(0x0A), ['c', 8], ...get(0x0A), ...readTime, ...get(0x0C), ['i']];
// From the chain's start to one cycle before the first update; from 79 cycles after an update to one before the next.
const toFirst: Command = ['c', HALF - 1];
const toNext: Command = ['c', SECOND - 80];

const SCENARIOS: [string, Command[]][] = [
  ['every byte written and read back, at addresses that reach the 64 bytes again above 3Fh', [
    ...set(0x0A, 0x60),
    ...Array.from({ length: 50 }, (_, i): Command[] => set(0x0E + i + (i % 4) * 0x40, (i * 37 + 11) & 0xFF)).flat(),
    ...time([59, 59, 0x23, 7, 31, 12, 99], false), ...set(1, 0x12), ...set(3, 0x34), ...set(5, 0x56),
    ...set(0x0B, 0x80), ...set(0x0C, 0xFF), ...set(0x0D, 0x00), ...readAll, ...get(0x4C), ...get(0x8D)]],
  ['BCD and 24 hours: four updates carry the seconds through the end of a century', [
    ...start(0x02), ...time([58, 59, 0x23, 7, 31, 12, 99], false), ...run(),
    ['c', HALF - 1], ...get(0x0A), ['c', 1], ...get(0x0A), ['c', 7], ...get(0x0A), ['c', 1], ...get(0x0A),
    ['c', UPDATE - 10], ...get(0x0A), ['c', 3], ...get(0x0A), ...readTime, ...get(0x0C), ['i'],
    ['c', SECOND - UPDATE - 2], ...get(0x0A), ['c', UPDATE + 2], ...readTime, ...get(0x0C),
    ['c', SECOND - UPDATE - 2], ...get(0x0A), ['c', UPDATE + 2], ...readTime,
    ['c', SECOND - UPDATE - 2], ['c', UPDATE + 2], ...readTime, ...get(0x0C), ...get(0x0A)]],
  ['BCD and 12 hours: AM to PM at noon, PM to 1, and midnight to 12 AM of the next day', [
    ...start(0x00), ...time([59, 59, 0x11, 3, 14, 6, 21], false), ...run(), toFirst, ...throughUpdate(),
    ...set(0x0B, 0x80), ...time([59, 59, 0x92, 3, 14, 6, 21], false), ...set(0x0B, 0x00), toNext, ...throughUpdate(),
    ...set(0x0B, 0x80), ...time([59, 59, 0x91, 3, 14, 6, 21], false), ...set(0x0B, 0x00), toNext, ...throughUpdate()]],
  ['binary and 24 hours: the ends of months, of February in years divisible by 4 and not, and of a week', [
    ...start(0x06), ...time([59, 59, 23, 6, 28, 2, 4], true), ...run(), toFirst, ...throughUpdate(),
    ...[[29, 2, 4, 7], [28, 2, 5, 1], [30, 4, 7, 2], [31, 1, 8, 3], [31, 12, 50, 7], [15, 7, 33, 4]].flatMap(([d, mo, y, w]): Command[] => [
      ...set(0x0B, 0x86), ...time([59, 59, 23, w, d, mo, y], true), ...set(0x0B, 0x06), toNext, ...throughUpdate()])]],
  ['binary and 12 hours', [
    ...start(0x04), ...time([59, 59, 0x0B, 1, 1, 1, 0], true), ...run(), toFirst, ...throughUpdate(),
    ...set(0x0B, 0x84), ...time([59, 59, 0x8B, 1, 1, 1, 0], true), ...set(0x0B, 0x04), toNext, ...throughUpdate(),
    ...set(0x0B, 0x84), ...time([59, 59, 0x8C, 1, 1, 1, 0], true), ...set(0x0B, 0x04), toNext, ...throughUpdate()]],
  ['SET stops the updates and clears UIE; the update-ended flag and its interrupt', [
    ...start(0x12), ...time([10, 20, 0x10, 2, 3, 4, 5], false), ...run(), toFirst, ...throughUpdate(), ...get(0x0C), ['i'],
    toNext, ...throughUpdate(), ['i'], ...get(0x0C), ['i'],
    ...set(0x0B, 0x92), ...get(0x0B), toNext, ...throughUpdate(), ...get(0x0B),
    ...set(0x0B, 0x12), toNext, ...throughUpdate(), ['i'], ...set(0x0B, 0x02), ['i'], ...get(0x0C), ['i']]],
  ['the alarm: each byte equal, or with its top two bits set, and its interrupt', [
    ...start(0x22), ...time([4, 30, 0x06, 1, 1, 1, 1], false), ...set(1, 0x05), ...set(3, 0x30), ...set(5, 0x06), ...run(),
    toFirst, ...throughUpdate(), toNext, ...throughUpdate(), ['i'], ...get(0x0C), ['i'],
    ...set(1, 0xC0), ...set(3, 0x30), ...set(5, 0xFF), toNext, ...throughUpdate(), toNext, ...throughUpdate(),
    ...set(1, 0x10), ...set(3, 0xC5), ...set(5, 0xC1), toNext, ...throughUpdate(), toNext, ...throughUpdate(),
    ...set(0x0B, 0x02), ...set(1, 0xC0), ...set(3, 0xC0), ...set(5, 0xC0), toNext, ...throughUpdate(), ['i']]],
  ['the divider chain held in reset and started again: the first update half a second after', [
    ...start(0x02), ...time([0, 0, 0, 1, 1, 1, 0], false), ...run(), ['c', 5000], ...set(0x0A, 0x60), ['c', 70000], ...get(0x0A),
    ...readTime, ...run(), ['c', HALF - 1], ...get(0x0A), ['c', 1], ...get(0x0A), ['c', 100], ...readTime,
    ...set(0x0A, 0x70), ['c', 3], ...set(0x0A, 0x20), ...get(0x0A), toFirst, ...throughUpdate(), ...set(0x0A, 0x20), toNext, ...throughUpdate()]],
  ...Array.from({ length: 15 }, (_, k): [string, Command[]] => {
    const rate = k + 1;
    const p = rate <= 2 ? 64 << rate : 1 << (rate - 1);
    const reads = Math.min(6, Math.max(2, Math.floor(40000 / p)));
    const at = (o: number): number => Math.floor(o); // an offset within the period
    const steps: Command[] = [];
    let now = 0;
    // Reads of C and the IRQ line at offsets 0, 3P/4, P/8 and 7P/8 of successive periods.
    const offsets = [0, at(p * 3 / 4), at(p / 8), at(p * 7 / 8)];
    for (let n = 0; n < reads; n++) {
      for (const o of offsets) {
        const t = n * p + o;
        if (t <= now) continue;
        steps.push(['c', t - now], ...get(0x0C), ['i']);
        now = t;
      }
    }
    return [`the periodic flag at rate ${rate}, with its interrupt enabled and not, the updates stopped by SET`, [
      ...start(0xC2, rate), ...run(rate), ...steps, ...set(0x0B, 0x82), ['c', p], ...get(0x0C), ['i'], ['c', p], ['i'], ...get(0x0C)]];
  }),
];

// xorshift32, so that the random runs are the same on every host.
function random(seed: number): (n: number) => number {
  let x = seed >>> 0 || 1;
  return (n) => {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    return x % n;
  };
}

// Random use: the chain started at a random rate in a random mode at a random valid time, then random waits, reads,
// writes of the RAM, of register B and of the alarm, and of the time with SET, each kept only where the rules above
// allow it (lawful), and the chain now and then held in reset and started at a new rate.
function fuzz(seed: number): Command[] {
  const int = random(seed);
  const out: Command[] = [];
  const begin = (): void => {
    const binary = int(2) === 1;
    const h24 = int(2) === 1;
    const rate = int(3) === 0 ? 0 : 1 + int(15);
    const b = (binary ? 4 : 0) | (h24 ? 2 : 0) | (int(2) ? 0x10 : 0) | (int(2) ? 0x20 : 0) | (int(3) ? 0 : 0x40);
    const hour = h24 ? int(24) : (int(2) ? 0x80 : 0) | (binary ? 1 + int(12) : bcd(1 + int(12)));
    out.push(...start(b, rate), ...time([55 + int(5), 58 + int(2), h24 && !binary ? bcd(hour) : hour, 1 + int(7), 26 + int(3), 1 + int(12), int(100)], binary), ...run(rate));
  };
  begin();
  for (let i = 0; i < 120; i++) {
    const k = int(10);
    if (k < 3) out.push(['c', 1 + int(k === 0 ? 40000 : 300)]);
    else if (k === 3) out.push(...get(int(64)));
    else if (k === 4) out.push(...get(0x0C), ['i']);
    else if (k === 5) out.push(...set(0x0E + int(50), int(256)));
    else if (k === 6) out.push(...set(0x0B, (int(256) & 0x78) | 0x02));
    else if (k === 7) out.push(...set([1, 3, 5][int(3)], int(2) ? 0xC0 : int(10)));
    else if (k === 8) out.push(...readTime, ...get(0x0A));
    else if (int(4) === 0) begin();
  }
  return lawful(out);
}

// The commands of a run that the rules above allow, each run's state followed from its commands: the chain (whether
// it runs, its start, the rate), and register B's SET bit as written. A command that breaks a rule is left out, and a
// wait is split where needed.
export function lawful(commands: Command[]): Command[] {
  const out: Command[] = [];
  let index = 0;
  let running = false;
  let a = 0;
  let b = 0;
  let t = 0; // cycles since the chain started
  let upd = -1; // the start of the update in progress or last started, in cycles since the chain started
  const updating = (): boolean => running && upd >= 0 && t >= upd && t <= upd + UPDATE;
  const period = (): number => {
    const r = a & 0x0F;
    return r === 0 ? 0 : r <= 2 ? 64 << r : 1 << (r - 1);
  };
  const phaseOk = (): boolean => {
    const p = period();
    if (!running || p === 0) return true;
    const o = t % p;
    return !(o >= p / 4 && o < p * 3 / 4);
  };
  for (const c of commands) {
    if (c[0] === 'c') {
      for (let n = 0; n < c[1]; n++) {
        if (running) {
          t++;
          if (t % SECOND === HALF && (b & 0x80) === 0) upd = t;
        }
      }
      out.push(c);
    } else if (c[0] === 'a') {
      index = c[1] & 0x3F;
      out.push(c);
    } else if (c[0] === 'w') {
      if (updating()) continue;
      if (index === 0x0A) {
        const dv = (c[1] >> 4) & 7;
        if (dv !== 2 && dv !== 6 && dv !== 7) continue;
        if (running && dv === 2 && c[1] !== a) continue;
        if (running && dv !== 2 && !phaseOk()) continue;
        if (!running && dv === 2) { t = 0; upd = -1; }
        running = dv === 2;
        a = c[1] & 0x7F;
      } else if (index === 0x0B) {
        b = c[1];
      }
      out.push(c);
    } else if (c[0] === 'r') {
      if (updating() && (index !== 0x0A || t === upd + UPDATE)) continue;
      if (index === 0x0C && !phaseOk()) continue;
      out.push(c);
    } else {
      if (updating() || !phaseOk()) continue;
      out.push(c);
    }
  }
  return out;
}

// Every run of the corpus, by name: each kept to the rules (a scenario that breaks one is an error of this file).
export const RUNS: [string, Command[]][] = [
  ...SCENARIOS.map(([name, commands]): [string, Command[]] => {
    const kept = lawful(commands);
    const at = commands.findIndex((c, i) => kept[i] !== c);
    if (at >= 0) throw new Error(`mc146818-mame: command ${at} of the run "${name}" breaks the rules of its corpus`);
    return [name, commands];
  }),
  ...[1, 2, 3, 4, 5, 6].map((seed): [string, Command[]] => [`random use, seed ${seed}`, fuzz(seed)]),
];

// The SHA-256 of MAME's lines for each run, in the order of RUNS.
export const MAME_SAW: string[] = [
  "beb46e586d145df2848c4143ccc5f80adaee73890ae8747f9ce726371289de4d",
  "32292b8561d95795e5f3b4609149d3f985d7332e6f363d4cff7309cf44e86372",
  "aacba333354c07dc1b21a7044c2dd2b016931b27804bb7b580297ec1d9c95920",
  "8d34893c4436f36d9a0747a749957a02249110193783a3b0321e3cd8090b74de",
  "0394351aaa12bd9f05f827578f2b6bfaf2b22cbf725e5206e25424a0cf245c9f",
  "2b4813f2a810ed1417b9a616c037cf98c9c4836631484f3a863c0289a53eef84",
  "915ad4d6b2e32ef64290f9cc70c6b74210f4efd07353cc161599284ed0cdec82",
  "407a9ac025371bf2ede8ab93f5343349ddfe49978478ec72ad9bcfeca24d807b",
  "c667b98c7b3fb9a25893d05bb6a74321c2d64a314d477a2974b9e9671e53ab6d",
  "c667b98c7b3fb9a25893d05bb6a74321c2d64a314d477a2974b9e9671e53ab6d",
  "5e032ba36b8a92cd3b3fd394646fb123c11bab21b3a15f5a619cfe1b2ae92268",
  "c667b98c7b3fb9a25893d05bb6a74321c2d64a314d477a2974b9e9671e53ab6d",
  "c667b98c7b3fb9a25893d05bb6a74321c2d64a314d477a2974b9e9671e53ab6d",
  "c667b98c7b3fb9a25893d05bb6a74321c2d64a314d477a2974b9e9671e53ab6d",
  "c667b98c7b3fb9a25893d05bb6a74321c2d64a314d477a2974b9e9671e53ab6d",
  "c667b98c7b3fb9a25893d05bb6a74321c2d64a314d477a2974b9e9671e53ab6d",
  "c667b98c7b3fb9a25893d05bb6a74321c2d64a314d477a2974b9e9671e53ab6d",
  "c667b98c7b3fb9a25893d05bb6a74321c2d64a314d477a2974b9e9671e53ab6d",
  "c667b98c7b3fb9a25893d05bb6a74321c2d64a314d477a2974b9e9671e53ab6d",
  "c667b98c7b3fb9a25893d05bb6a74321c2d64a314d477a2974b9e9671e53ab6d",
  "c667b98c7b3fb9a25893d05bb6a74321c2d64a314d477a2974b9e9671e53ab6d",
  "23d1d3b6a5270d5d3b6484cde1f02ba16ac03050a5dd6d015a49cbfcd10effb4",
  "24323ad2acf0944687410e1a20ee614537e8ffab9549b15e0523caae8d676588",
  "d4f51ccf1319efcd9e98664d9c067333c8e7eb072dfeea910682bdcd96662cad",
  "866e6c7144bf9160c110a81b23a091adb4a66bbd2fbb3d43ad782e9a7f989e9c",
  "5680db5cf714d1de6025a55b72e10f9dbf5ef2eb9d69d0c26164fa6b182d1c4f",
  "4abc17dedc01a3d5a306bb21ee9b7c996eaf8e5a23d2f988a50afc48e1c57d02",
  "1dc538fcab7911212c3965c1492a8bbe325638f9a1c9bb33234a44f71f947bce",
  "71300d823f905cf768e95833ae6695e30088927ce837ffff1db046b679e8f741",
];

// What the chip gives for a run, in the lines that test/mc146818-oracle.cpp writes.
export function seen(s: Session, commands: Command[]): string {
  const out: string[] = [];
  const m = s.machine;
  const access = (a: number, port: 'wr' | 'rd', v = 0): void => {
    s.setInput('a', BigInt(a));
    s.setInput('din', BigInt(v));
    s.setInput(port, 1n);
    if (port === 'rd') {
      m.settle();
      out.push(`r ${Number(m.signal('dout')).toString(16).padStart(2, '0')}`);
    }
    s.run(1);
    s.setInput(port, 0n);
    s.run(1);
  };
  for (const c of commands) {
    if (c[0] === 'a') access(0, 'wr', c[1]);
    else if (c[0] === 'w') access(1, 'wr', c[1]);
    else if (c[0] === 'r') access(1, 'rd');
    else if (c[0] === 'i') {
      m.settle();
      out.push(`i ${Number(m.signal('irq'))}`);
    } else {
      for (let n = 0; n < c[1]; n++) {
        s.setInput('osc', 1n);
        s.run(1);
        s.setInput('osc', 0n);
        s.run(1);
      }
    }
  }
  return out.map((l) => `${l}\n`).join('');
}

export const mc146818Mame: Check = {
  id: 'mc146818-mame',
  machine: 'mc146818',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const design = elaborate(sources, 'mc146818');
    const items: ItemResult[] = RUNS.map(([name, commands], k) => {
      const ok = sha256(new TextEncoder().encode(seen(new Session(design, wasm), commands))) === MAME_SAW[k];
      return { id: name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['the reads differ from MAME\'s'] };
    });
    return { check: 'mc146818-mame', unit: 'run', items };
  },
};
