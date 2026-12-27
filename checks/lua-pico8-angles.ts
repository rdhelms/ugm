// The sine and the arc tangent of PICO-8 (https://www.lexaloffle.com/pico-8.php) as machines/lua computes them, against two tables that
// PICO-8 itself printed: z8lua has them in its source, with the programs that printed them (trigtables.h), so that it can look up what
// PICO-8 gives. Here the same two programs run on UGM, which computes each value. The unit of the result is one table.

import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { printer } from './lua-pico8.ts';

export const Z8LUA = '4a7089ea55556aef95a82a618d7bf19c1be1b568';
const TABLES: [name: string, program: string][] = [
  ['sintable', `for i = 0,0.25,0x.0004 do x = i * -4 - sin(i) printh('0x'..sub(tostr(x,1),8,11)..', ') end`],
  ['atantable', `for i=0,1,0x.002 do printh('0x'..sub(tostr(atan2(1,-i),1),8,13)) end`],
];
const values = (text: string): number[] => [...text.matchAll(/0x([0-9a-f]{4})/g)].map((m) => parseInt(m[1], 16));

export const luaPico8Angles: Check = {
  id: 'lua-pico8-angles',
  machine: 'lua',
  async run(env: CheckEnv): Promise<CheckResult> {
    const source = new TextDecoder().decode(await env.fetch(`https://raw.githubusercontent.com/samhocevar/z8lua/${Z8LUA}/trigtables.h`));
    const print = await printer(env);
    const items = TABLES.map(([name, program]): ItemResult => {
      const table = values(new RegExp(`${name}\\[\\] =\\s*\\{([^}]*)\\}`).exec(source)![1]);
      const got = values(print(program));
      // z8lua leaves out the last value that the first program prints, 0.
      const passed = table.filter((v, i) => v === got[i]).length;
      return { id: name, passed, total: table.length, failures: passed === table.length ? [] : [`${passed} of ${table.length} values are the same`] };
    });
    return { check: this.id, unit: 'table', items };
  },
};
