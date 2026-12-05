// Runs the link mos6502_instructions (machines/mos6502/link.ugm) side by side on generated programs: the
// instruction-level description against the bus-cycle one, which is the ground truth. Each program is 64 KiB of
// pseudo-random memory and pseudo-random registers, from a fixed seed. In most programs the opcodes that stop the
// processor are replaced in the initial memory, so that runs are long; in every eighth program they are kept, so
// that stopping is checked too. The unit of the result is the program: it passes when the mapped states agree at
// every instruction boundary. Its counts are the instruction boundaries compared.

import { elaborateLink } from '../src/elaborate.ts';
import { LinkChecker } from '../src/link.ts';
import { Machine } from '../src/interpret.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';

const FILES = ['machines/mos6502/mos6502.ugm', 'machines/mos6502/bench.ugm', 'machines/mos6502/isa.ugm', 'machines/mos6502/link.ugm'];
const PROGRAMS = 100;
const INSTRUCTIONS = 3000;
const JAM = new Set([0x02, 0x12, 0x22, 0x32, 0x42, 0x52, 0x62, 0x72, 0x92, 0xb2, 0xd2, 0xf2]);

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

export const mos6502Link: Check = {
  id: 'mos6502-link-instructions',
  machine: 'mos6502',
  async run(env: CheckEnv): Promise<CheckResult> {
    const link = elaborateLink(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'mos6502_instructions');
    const items: ItemResult[] = [];
    for (let k = 0; k < PROGRAMS; k++) {
      const next = generator(0x6502_0000 + k);
      const lower = new Machine(link.lower);
      const higher = new Machine(link.higher);
      const lram = lower.mems[lower.memSlot('ram.m')];
      const hram = higher.mems[higher.memSlot('m')];
      for (let i = 0; i < 65536; i++) {
        let b = next() & 0xff;
        if (k % 8 !== 7 && JAM.has(b)) b = 0xea;
        lram[i] = hram[i] = BigInt(b);
      }
      for (const r of ['a', 'x', 'y', 's'] as const) {
        const v = BigInt(next() & 0xff);
        lower.setReg(`cpu.${r}`, v);
        higher.setReg(r, v);
      }
      const pc = BigInt(next() & 0xffff);
      lower.setReg('cpu.pc', pc);
      lower.setReg('cpu.ab', pc); // at an instruction boundary the next cycle reads the opcode at pc
      higher.setReg('pc', pc);
      const p = next() & 0xcf;
      higher.setReg('p', BigInt(p));
      for (const [flag, bit] of [['n', 7], ['v', 6], ['d', 3], ['i', 2], ['z', 1], ['c', 0]] as const) lower.setReg(`cpu.${flag}`, BigInt((p >> bit) & 1));
      const run = new LinkChecker(link, lower, higher).run(INSTRUCTIONS, 16);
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
