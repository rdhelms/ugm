// PICO-8 (machines/pico8) against what PICO-8 itself printed: the cartridges of picante8's tests (https://github.com/MustardOS/picante8)
// draw, calculate, write texts and play sounds with pseudo-random arguments, and print a line about each, for a picture its hash. Beside
// each cartridge is what PICO-8 0.2.6b printed for it. Both are fetched when the check runs and never stored here; picante8's source,
// which is under the GPL, was not read for the description. The unit of the result is one line.

import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { design, inserted, TICKS } from './pico8-zepto8.ts';

const TESTS = 'https://raw.githubusercontent.com/MustardOS/picante8/70ed664c55b6e53df0b38f7e683865f3a593348f/tests/pico8';
const NAMES = ['circles', 'lines', 'maths', 'operators', 'ovals', 'precision', 'sounds', 'sprites', 'stretched', 'text', 'textured'];
const FRAMES = 1000; // more than any of them takes

export const pico8Recordings: Check = {
  id: 'pico8-recordings',
  machine: 'pico8',
  async run(env: CheckEnv): Promise<CheckResult> {
    const console = await design(env);
    const lines = async (name: string): Promise<string[]> =>
      new TextDecoder('latin1').decode(await env.fetch(`${TESTS}/${name}.txt`)).split('\n').filter((line) => line !== '');
    const items: ItemResult[] = [];
    for (const name of NAMES) {
      const wanted = await lines(name);
      const m = inserted(console, await env.fetch(`${TESTS}/${name}.p8`));
      const printed = m.memSlot('printed');
      const got = [''];
      for (let frame = 0, at = 0; frame < FRAMES && got.length <= wanted.length; frame++) {
        m.run(TICKS, [], () => false);
        for (; at < Number(m.reg('printed_n')); at++) {
          const c = String.fromCharCode(Number(m.memValue(printed, at & 0xffff)));
          if (c === '\n') got.push('');
          else got[got.length - 1] += c;
        }
      }
      wanted.forEach((line, i) => {
        const failures = got[i] === line ? [] : [`printed ${JSON.stringify(got[i])} and not ${JSON.stringify(line)}`];
        items.push({ id: `${name} ${i + 1}`, passed: failures.length ? 0 : 1, total: 1, failures });
      });
    }
    return { check: this.id, unit: 'line', items };
  },
};
