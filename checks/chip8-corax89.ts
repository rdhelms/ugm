// Reruns corax89's CHIP-8 test ROM (https://github.com/corax89/chip8-test-rom, MIT licence, fetched at test time)
// on each CHIP-8 machine in machines/chip8. The ROM tests 18 instructions and draws, for each, a mark meaning OK or
// a mark meaning failed, at a fixed place on the low-resolution display (its source, test_opcode.8o, gives the marks
// and their places). The unit of the result is one instruction test on one machine.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';

export const ROM_REVISION = '6a2cc38be6f5e527221353df024b840a86bc8e5f';
const ROM = `https://raw.githubusercontent.com/corax89/chip8-test-rom/${ROM_REVISION}/test_opcode.ch8`;
const FILES = ['machines/chip8/chip8.ugm'];
export const MACHINES = ['chip8_vip', 'chip8_schip', 'chip8_vip_extended'];

const OK = [0xea, 0xac, 0xaa, 0xea]; // the rows of the OK mark, 8 pixels wide
const FAILED = [0xce, 0xaa, 0xaa, 0xae];
// The tests, by the low-resolution place of their mark (test_opcode.8o).
const TESTS: [string, number, number][] = [
  ['3XNN', 10, 1], ['4XNN', 10, 6], ['5XY0', 10, 11], ['7XNN', 10, 16], ['9XY0', 10, 21], ['ANNN', 10, 26],
  ['00EE', 32, 1], ['8XY0', 32, 6], ['8XY1', 32, 11], ['8XY2', 32, 16], ['8XY3', 32, 21], ['8XY4', 32, 26],
  ['8XY5', 52, 1], ['8XY6', 52, 6], ['8XYE', 52, 11], ['FX55 FX65', 52, 16], ['FX33', 52, 21], ['1NNN', 52, 26],
];

export const chip8Corax89: Check = {
  id: 'chip8-corax89-test-rom',
  machine: 'chip8',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const rom = await env.fetch(ROM);
    const items: ItemResult[] = [];
    for (const root of MACHINES) {
      const s = new Session(elaborate(sources, root));
      s.load('program', rom);
      const out = s.run(256 * 60); // one second
      const frame = out.frames[out.frames.length - 1];
      // A low-resolution pixel is the 2x2 block at twice its place.
      const row = (x: number, y: number): number => {
        let bits = 0;
        for (let k = 0; k < 8; k++) bits = (bits << 1) | (frame.rgba[((2 * y) * 128 + 2 * (x + k)) * 4] ? 1 : 0);
        return bits;
      };
      for (const [name, x, y] of TESTS) {
        const mark = [0, 1, 2, 3].map((r) => row(x, y + r));
        const ok = mark.every((b, r) => b === OK[r]);
        const failed = mark.every((b, r) => b === FAILED[r]);
        items.push({ id: `${root} ${name}`, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [failed ? 'the ROM marks the test failed' : `no mark: rows ${mark.map((b) => b.toString(16)).join(' ')}`] });
      }
    }
    return { check: this.id, unit: 'test', items };
  },
};
