// Runs the link chip8_extension (machines/chip8/link.ugm) side by side on generated programs. Each program fills
// 0x200-0xDFB with pseudo-random CHIP-8 instructions from a fixed seed and ends with jumps back to 0x200. The
// instructions are those of CHIP-8 other than DXY0, with jumps only to even addresses inside the program and I
// only outside it (in the font or after the program), so that what runs is always one of the generated
// instructions. The keys and the random seed are pseudo-random too, and held for the whole run. The unit of the
// result is the program: it passes when the two machines agree at every tick of three seconds.

import { elaborateLink } from '../src/elaborate.ts';
import { LinkChecker } from '../src/link.ts';
import { Machine } from '../src/interpret.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';

const FILES = ['machines/chip8/chip8.ugm', 'machines/chip8/link.ugm'];
const PROGRAMS = 24;
const TICKS = 256 * 60 * 3;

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

// One generated CHIP-8 instruction.
export function instruction(next: () => number): number {
  const x = next() & 15;
  const y = next() & 15;
  const nn = next() & 0xff;
  const choices = [
    () => 0x00e0,
    () => 0x1000 | (0x200 + 2 * (next() % 0x5fe)),
    () => 0x3000 | (x << 8) | nn,
    () => 0x4000 | (x << 8) | nn,
    () => 0x5000 | (x << 8) | (y << 4),
    () => 0x6000 | (x << 8) | nn,
    () => 0x7000 | (x << 8) | nn,
    () => 0x8000 | (x << 8) | (y << 4) | [0, 1, 2, 3, 4, 5, 6, 7, 0xe][next() % 9],
    () => 0x9000 | (x << 8) | (y << 4),
    () => 0xa000 | (next() % 2 ? 0x050 + (next() % 0xa0) : 0xe00 + (next() % 0x1f0)),
    () => 0xc000 | (x << 8) | nn,
    () => 0xd000 | (x << 8) | (y << 4) | (1 + (next() % 15)),
    () => 0xe09e | (x << 8),
    () => 0xe0a1 | (x << 8),
    () => 0xf007 | (x << 8),
    () => 0xf015 | (x << 8),
    () => 0xf018 | (x << 8),
    () => 0xf029 | (x << 8),
    () => 0xf033 | (x << 8),
    () => 0xf055 | (x << 8),
    () => 0xf065 | (x << 8),
  ];
  return choices[next() % choices.length]();
}

export const chip8Link: Check = {
  id: 'chip8-link-extension',
  machine: 'chip8',
  async run(env: CheckEnv): Promise<CheckResult> {
    const link = elaborateLink(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'chip8_extension');
    const items: ItemResult[] = [];
    for (let k = 0; k < PROGRAMS; k++) {
      const next = generator(0xc8_0000 + k);
      const program = new Uint8Array(3584);
      for (let a = 0; a < 0xbfc; a += 2) {
        const op = instruction(next);
        program[a] = op >> 8;
        program[a + 1] = op & 0xff;
      }
      program.set([0x12, 0x00, 0x12, 0x00], 0xbfc); // at 0xDFC and 0xDFE
      const keys = BigInt(next() & 0xffff);
      const entropy = BigInt(next() & 0xffff);
      const machines = [new Machine(link.lower), new Machine(link.higher)];
      for (const m of machines) {
        const slot = m.memSlot('m.program');
        program.forEach((b, a) => m.setMemValue(slot, a, BigInt(b)));
        m.setInput('keys', keys);
        m.setInput('entropy', entropy);
      }
      const run = new LinkChecker(link, machines[0], machines[1]).run(TICKS, 1);
      const failures: string[] = [];
      if (run.divergence) {
        const d = run.divergence;
        const diffs = d.differences.slice(0, 8).map((x) => `${x.path}${x.index === null ? '' : `[${x.index}]`}: ${x.higher} vs ${x.mapped}`);
        failures.push(`at tick ${d.lowerTick}: ${d.reason}${diffs.length ? `; ${diffs.join('; ')}` : ''}`);
      }
      items.push({ id: `program ${k}`, passed: run.points, total: run.points + (run.divergence ? 1 : 0), failures });
    }
    return { check: this.id, unit: 'program', items };
  },
};
