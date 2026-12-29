// Runs the link i486_instructions (machines/i486/link.ugm) side by side on generated programs: the 80486DX at the level
// of instructions (machines/x86 with TICK 1) against the clock-level one, which is the ground truth. Each program is
// 2 MiB of pseudo-random memory, pseudo-random general registers, segment registers (in real mode, each segment's base
// its selector times 16), EIP and flags, from a fixed seed. In most programs HLT (F4h) is replaced in the initial
// memory, so that runs are long; in every eighth program it is kept, so that halting is checked too. A program runs
// to its 3000th instruction boundary, or to the last boundary within the clock-level processor's first 2^18 clocks
// (a repeated string instruction may take millions), or to the last boundary before the clock-level processor runs an
// instruction from its queue whose bytes in memory the program has changed since they were fetched. The unit of the result is the program: it passes when the
// mapped states agree at every instruction boundary that it reaches. Its counts are the instruction boundaries
// compared.

import { elaborateLink } from '../src/elaborate.ts';
import { LinkChecker } from '../src/link.ts';
import { Machine } from '../src/interpret.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';

const FILES = ['machines/x86/x86.ugm', 'machines/i486/i486.ugm', 'machines/i486/link.ugm'];
const PROGRAMS = 100;
const INSTRUCTIONS = 3000;
const RAM = 2097152;
const HLT = 0xf4;
const NOP = 0x90;
// The most clocks of the clock-level processor in a program, and the most ticks of the instruction-level one between
// two instruction boundaries.
const LIMIT = 1 << 18;
const BUDGET = 1 << 18;
// The most bytes that an instruction has.
const LONGEST = 15;

// xorshift32: the same sequence on every host.
function generator(seed: number): () => number {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    return x;
  };
}

// Whether the queue of the clock-level processor holds, among the bytes of the instruction at CS:IP, one that memory no
// longer holds there (in real mode).
function changedSinceFetched(m: Machine): boolean {
  const reg = (name: string): number => Number(m.regValue(m.regSlot(`cpu.${name}`)));
  const mem = (path: string, i: number): number => Number(m.memValue(m.memSlot(path), i));
  for (let i = 0; i < Math.min(reg('qn'), LONGEST); i++) {
    if (mem('cpu.q', (reg('qh') + i) % 32) !== mem('ram', (mem('cpu.sbase', 1) + ((reg('ip') + i) & 0xffff)) % RAM)) return true;
  }
  return false;
}

export const i486Link: Check = {
  id: 'i486-link-instructions',
  machine: 'i486',
  async run(env: CheckEnv): Promise<CheckResult> {
    const link = elaborateLink(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'i486_instructions');
    const items: ItemResult[] = [];
    const start = (k: number): [Machine, Machine] => {
      const next = generator(0x486_0000 + k);
      const lower = new Machine(link.lower);
      const higher = new Machine(link.higher);
      const both = (path: string, index: number | null, v: number): void => {
        for (const m of [lower, higher]) {
          if (index === null) m.setReg(path, BigInt(v));
          else m.setMemValue(m.memSlot(path), index, BigInt(v));
        }
      };
      const lram = lower.memSlot('ram');
      const hram = higher.memSlot('ram');
      for (let i = 0; i < RAM; i++) {
        let b = next() & 0xff;
        if (k % 8 !== 7 && b === HLT) b = NOP;
        lower.setMemValue(lram, i, BigInt(b));
        higher.setMemValue(hram, i, BigInt(b));
      }
      for (let i = 0; i < 8; i++) both('cpu.r', i, next() >>> 0);
      for (let s = 0; s < 6; s++) {
        const sel = next() & 0xffff;
        both('cpu.sr', s, sel);
        both('cpu.sbase', s, sel * 16);
      }
      const ip = next() & 0xffff;
      both('cpu.ip', null, ip);
      both('cpu.pf', null, ip); // at an instruction boundary with an empty queue the next byte fetched is at CS:IP
      both('cpu.flags', null, (next() & 0x0cd5) | 2); // CF PF AF ZF SF DF OF; TF and IF clear; bit 1 set
      return [lower, higher];
    };
    for (let k = 0; k < PROGRAMS; k++) {
      let run = new LinkChecker(link, ...start(k)).run(INSTRUCTIONS, BUDGET, undefined, LIMIT);
      if (run.divergence) {
        const [lower, higher] = start(k);
        const before = new LinkChecker(link, lower, higher).run(run.divergence.point - 1, BUDGET, undefined, LIMIT);
        if (!before.divergence && changedSinceFetched(lower)) run = before;
      }
      const failures: string[] = [];
      if (run.divergence) {
        const d = run.divergence;
        const diffs = d.differences.slice(0, 8).map((x) => `${x.path}${x.index === null ? '' : `[${x.index}]`}: higher ${x.higher}, mapped from lower ${x.mapped}`);
        failures.push(`at instruction boundary ${d.point} (lower tick ${d.lowerTick}, higher tick ${d.higherTick}): ${d.reason}${diffs.length ? `; ${diffs.join('; ')}` : ''}`);
      }
      items.push({ id: `program ${k}`, passed: run.points, total: run.points + (run.divergence ? 1 : 0), failures });
    }
    return { check: this.id, unit: 'program', items };
  },
};
