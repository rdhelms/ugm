// Compares the dots that the rendering engine of machines/nds gives a slanted edge with those that nds-interp's programs
// recorded on the console (https://github.com/StrikerX3/nds-interp, MIT): every slope from each corner of the picture to each
// place in it, whose first and last dots in each line they took from the console's own capture of the picture. The unit is
// the corner, and its cases are its 49,601 slopes, from (0, 0) to (256, 192). machines/nds/bench.ugm draws them and compares them,
// on the WebAssembly tier. The recording is fetched and never stored here.

import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { design } from './nds-console.ts';
import { sevenZip } from './seven-zip.ts';

const RECORDING = 'https://raw.githubusercontent.com/StrikerX3/nds-interp/e3acde4c35ac53e628a2548238870a287409733e/nds-interp/data/data.7z';
const CORNERS = [['TL', 'top left'], ['TR', 'top right'], ['BL', 'bottom left'], ['BR', 'bottom right']];
const SLOPES = 257 * 193;
const TICKS = 6000000; // more than the lines of all slopes from one corner

export const ndsInterp: Check = {
  id: 'nds-interp',
  machine: 'nds',
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    const files = sevenZip(await env.fetch(RECORDING));
    const of = await design(env, 'nds_slope_bench');
    const items: ItemResult[] = [];
    for (const [file, id] of CORNERS) {
      if (units && !units.includes(id)) continue;
      const s = new Session(of, wasm);
      s.load('recorded', files.get(`${file}.bin`)!);
      const value = (name: string): number => Number(s.machine.reg(name));
      for (let t = 0; t < TICKS && !value('ended'); t += 100000) s.run(100000);
      const equal = value('equal');
      const failures = value('ended') === 0 ? ['has not ended'] : equal === SLOPES ? [] : [`(${value('wrong_x')}, ${value('wrong_y')}) differs in line ${value('wrong_line')}, and ${SLOPES - equal - 1} other slopes`];
      items.push({ id, passed: value('slopes') === SLOPES ? equal : 0, total: SLOPES, failures });
    }
    return { check: 'nds-interp', unit: 'corner', items };
  },
};
