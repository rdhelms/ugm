// Sounds that a board's circuits make against MAME's: how loud and how bright each is, not sample by sample, since the two compute the circuits' voltages differently. A run makes one sound, which is
// measured from 0.1 s to 2 s:
// - its loudness, the root of the mean square of its samples about their mean, in volts, or in parts of the loudest sample that there can be;
// - its brightness, the same of the differences between neighbouring samples, divided by its loudness, which rises with its pitch.
// The samples are 48,000 a second, each the mean of those that a run at a higher rate gives in that time. The check records what MAME gives, which test/mame-board.test.ts measures again, and a sound passes when
// both are within TOLERANCE of it.

import { boardGives, setsPath, type BoardCheck } from './mame-board.ts';
import type { Check, CheckEnv } from '../src/evidence.ts';
import { wasm } from '../src/wasm.ts';
import { parseSets } from '../web/sets.ts';

const TOLERANCE = 0.1;

export type Heard = [loudness: number, brightness: number];

export type HeardBoard = BoardCheck & {
  rate?: number; // how many samples a second the board gives, if not as many as the run asks of MAME
  volt: number; // the board's sample for what MAME writes as 32767
  heard: Heard[]; // what MAME gives for each run
};

// The loudness and the brightness of samples, `rate` a second, of which `volt` is 1 V.
export function heard(samples: ArrayLike<number>, volt: number, rate: number): Heard {
  const each = rate / 48000;
  const at = Array.from({ length: 91200 }, (_, i) => { const from = Math.floor(each * (4800 + i)), to = Math.floor(each * (4801 + i)); let sum = 0; for (let k = from; k < to; k++) sum += samples[k]; return sum / (to - from) / volt; });
  const mean = at.reduce((n, x) => n + x, 0) / at.length;
  const loudness = Math.sqrt(at.reduce((n, x) => n + (x - mean) ** 2, 0) / at.length);
  const steps = Math.sqrt(at.slice(1).reduce((n, x, i) => n + (x - at[i]) ** 2, 0) / (at.length - 1));
  return [Number(loudness.toFixed(5)), Number((steps / loudness).toFixed(4))];
}

export const heardCheckOf = (board: HeardBoard): Check => ({
  id: board.id,
  machine: board.machine,
  async run(env: CheckEnv) {
    const sources = await Promise.all(board.files.map(async (file) => ({ file, text: await env.text(file) })));
    const all = parseSets(JSON.parse(await env.text(setsPath(board))), setsPath(board));
    const items = board.runs(all).map((run, k) => {
      const got = heard(boardGives(board, sources, all, run, wasm).sound!, board.volt, board.rate ?? run.sound!.rate);
      const failures = ['loudness', 'brightness'].flatMap((what, i) => {
        const ratio = got[i] / board.heard[k][i];
        return Math.abs(ratio - 1) <= TOLERANCE ? [] : [`its ${what} is ${ratio.toFixed(3)} times MAME's`];
      });
      return { id: run.name, passed: failures.length === 0 ? 1 : 0, total: 1, failures };
    });
    return { check: board.id, unit: 'sound', items };
  },
});
