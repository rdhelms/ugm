// MARIA (machines/maria, root maria_bench) against MAME's (src/mame/atari/maria.cpp, BSD-3-Clause) at MAME_REVISION. The
// corpus is UGM's own: this file makes the cases from a pseudo-random sequence. A case is a memory with display lists in
// it, and writes to MARIA's registers at the starts of lines, some of them in the picture. It runs one field from
// power-on, and compares the lines 16 to 257: the colour of each of a line's 320 dots, how long MARIA held the
// processor, in cycles of the processor (or that it held it until the next line), and whether it asked for an interrupt.
// The unit of the result is what the cases of a unit have in common. Each unit has the SHA-256 of what MAME gives for its
// cases, driven by test/maria-oracle.cpp; test/maria.test.ts compiles MAME's at that revision (fetched at test time, never
// stored here) and requires that it gives exactly these hashes. The check runs the cases on the WebAssembly tier.
//
// Not compared: characters whose graphics are in a hole, whose number MAME reads in no time (machines/maria/maria.ugm).

import { elaborate } from '../src/elaborate.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Executor } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';

const FILES = ['machines/maria/bench.ugm', 'machines/maria/maria.ugm'];
const CASES = 16; // of each unit
const LINES = 263;
export const [FIRST, END] = [16, 258];
export const LINE_BYTES = 322; // the dots, the time held, the interrupt

// What a unit's cases have in common: CTRL's bits below the DMA bits, the DLL's holes, whether objects are in write mode
// 1 and whether they are indirect (each always, never or, where not given, now and then), and the most objects a list has.
type Unit = { ctrl?: number; holes?: boolean; two?: boolean; indirect?: boolean; most?: number; change?: boolean; kill?: boolean; off?: boolean };
const UNITS: Record<string, Unit> = {
  '160A': { ctrl: 0, two: false },
  '160B': { ctrl: 0, two: true },
  '320A': { ctrl: 3, two: false },
  '320B': { ctrl: 2, two: true },
  '320C': { ctrl: 3, two: true },
  '320D': { ctrl: 2, two: false },
  'both write modes in one list': { ctrl: 0 },
  'Kangaroo mode': { ctrl: 4 },
  'characters one byte wide': { ctrl: 0, indirect: true },
  'characters two bytes wide': { ctrl: 0x10, indirect: true },
  'holes': { holes: true, indirect: false },
  'lists longer than a line': { most: 40 },
  'no colour burst': { kill: true },
  'reads turned off and on': { off: true },
  'registers changed in the picture': { change: true },
};
export const NAMES: readonly string[] = Object.keys(UNITS);

function sequence(seed: number): (n: number) => number {
  let s = seed >>> 0;
  return (n) => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s % n;
  };
}

export type Case = { memory: Uint8Array; writes: Uint32Array }; // four writes to a line, as machines/maria/bench.ugm has them

export function cases(name: string): Case[] {
  const unit = UNITS[name];
  const next = sequence((NAMES.indexOf(name) + 1) * 0x9e3779b1);
  const often = (given: boolean | undefined, one: number): boolean => given ?? next(one) === 0;
  return Array.from({ length: CASES }, (): Case => {
    const memory = Uint8Array.from({ length: 0x10000 }, () => (next(3) === 0 ? 0 : next(0x100)));
    let free = 0x1800;
    const put = (...bytes: number[]): void => { memory.set(bytes, free); free += bytes.length; };
    const lists = Array.from({ length: 16 }, (_, n) => {
      const at = free;
      const most = n === 0 ? 0 : unit.most ?? 10;
      for (let left = next(most + 1); left > 0; left--) {
        const [low, high, place] = [next(0x100), next(0x100), next(0x100)];
        const shape = (next(8) << 5) | (next(4) ? 24 + next(8) : next(32));
        const indirect = often(unit.indirect, 4);
        if (indirect || next(3) === 0 || left === 1 || unit.two !== undefined) {
          put(low, 0x40 | (often(unit.two, 2) ? 0x80 : 0) | (indirect ? 0x20 : 0), high, shape, place);
        } else {
          put(low, shape & 31 ? shape : shape | 31, high, place);
        }
      }
      put(next(0x100), next(8) << 5 & 0xa0);
      return at;
    });
    const dll = free;
    for (let line = 0; line < LINES;) {
      const row = next(3) ? next(16) : next(4);
      const list = lists[next(lists.length)];
      put((next(3) ? 0 : 0x80) | (unit.holes ? next(4) << 5 : 0) | row, list >> 8, list & 0xff);
      line += row + 1;
    }

    const writes = new Uint32Array(4 * LINES);
    const write = (line: number, k: number, register: number, byte: number): void => { writes[4 * line + k] = 0x2000 | (register << 8) | byte; };
    const control = (): number => (unit.kill ? 0x80 : 0) | (unit.off && next(2) ? 0x60 : 0x40) | (unit.ctrl ?? next(32) & 0x17);
    const first: [number, number][] = Array.from({ length: 32 }, (_, r): [number, number] => [r, next(0x100)]).filter(([r]) => r % 4 !== 0 || r === 0);
    first.push([0x0c, dll >> 8], [0x10, dll & 0xff], [0x14, next(0x100)], [0x1c, control() & 0xdf]);
    first.forEach(([r, b], k) => write(k >> 2, k & 3, r, b));
    if (unit.off || unit.change) {
      for (let line = FIRST + 1; line < END; line += 1 + next(12)) {
        if (unit.off) write(line, 0, 0x1c, control());
        else {
          write(line, next(4), 0x1c, control());
          write(line, next(4), [0x00, 0x14, next(32) | 1][next(3)], next(0x100));
        }
      }
    }
    return { memory, writes };
  });
}

export class Runner {
  private readonly m: Executor;

  constructor(m: Executor) {
    this.m = m;
  }

  // For each line of FIRST to END - 1: its dots, the time that MARIA held the processor in it, and the interrupt.
  run(c: Case): Uint8Array {
    const { m } = this;
    m.design.regs.forEach((r, i) => m.setRegValue(i, r.init));
    for (const name of ['maria.cells', 'maria.palette', 'picture']) {
      const slot = m.memSlot(name);
      m.writeMemory(slot, new Uint32Array(m.design.mems[slot].size));
    }
    m.writeMemory(m.memSlot('ram'), Uint32Array.from(c.memory));
    m.writeMemory(m.memSlot('writes'), c.writes);
    m.run(454 * END + 27, [], () => false);
    const read = (name: string, n: number): Uint32Array => {
      const into = new Uint32Array(n);
      m.copyMemory(m.memSlot(name), into);
      return into;
    };
    const [picture, held, asked] = [read('picture', 320 * LINES), read('held', LINES), read('asked', LINES)];
    const out = new Uint8Array(LINE_BYTES * (END - FIRST));
    for (let line = FIRST; line < END; line++) {
      const at = LINE_BYTES * (line - FIRST);
      out.set(picture.subarray(320 * line, 320 * (line + 1)), at);
      out[at + 320] = held[line] === 511 ? 255 : (held[line] + 3) >> 2;
      out[at + 321] = asked[line];
    }
    return out;
  }
}

// What MAME gives for each unit: the SHA-256 of its cases' lines, its first 8 bytes in hexadecimal digits.
export const MAME_SAW: readonly string[] = [
  '542044140bd6f00c', '51cabcebce45071d', '203017a7260a748e', '2158c156143f4f51', '28645c98980f2ae7', '49924b465caebf8b',
  '5fe089baad48eb8f', '7245aa028f93d418', '57d28b97ccc1bb07', '189f887875d97162', 'a96088994bf6079f', '5e2294cc0cbeb4fc',
  'e3c29acf13a3998d', 'f36fd67dc26e3531', '7aa70af1b6358365',
];
export const digest = (parts: Uint8Array[]): string => sha256(Uint8Array.from(parts.flatMap((p) => [...p]))).slice(0, 16);

export const mariaMame: Check = {
  id: 'maria-mame',
  machine: 'maria',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const runner = new Runner(wasm(elaborate(sources, 'maria_bench')));
    const items = NAMES.map((name, k): ItemResult => {
      const ok = digest(cases(name).map((c) => runner.run(c))) === MAME_SAW[k];
      return { id: name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['its lines differ from those of MAME\'s'] };
    });
    return { check: 'maria-mame', unit: 'group of cases', items };
  },
};
