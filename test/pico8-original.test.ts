// The checks of PICO-8 that the evidence checks checks/pico8-zepto8.ts and checks/lua-pico8.ts rest on and do not themselves make: zepto8
// (test/pico8-original.ts), and the form of Lua in it, give exactly the results that the checks record.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import * as lua from '../checks/lua-pico8.ts';
import { resultOf as printedResult } from '../checks/lua-programs.ts';
import { RESULTS } from '../checks/pico8-results.ts';
import { sound, SOUNDS } from '../checks/pico8-sounds.ts';
import { program, programResult, PROGRAMS, resultOf } from '../checks/pico8-zepto8.ts';
import { nodeEnv } from './corpus.ts';
import { zepto8 } from './pico8-original.ts';

partsOnlyTest('zepto8 gives, for each program and sound of checks/pico8-zepto8.ts and each program of checks/lua-pico8.ts, the result that the check records', async (t) => {
  const original = await zepto8();
  if (!original) return t.skip('this host has no C++ compiler, or no git');
  for (const name of PROGRAMS) assert.equal(programResult(original.play(name, await program(nodeEnv, name))), RESULTS[name], name);
  for (const [k, [name]] of SOUNDS.entries()) assert.equal(resultOf([original.hear(sound(k))]), RESULTS[name], name);
  for (const [name, text] of Object.entries(lua.PROGRAMS)) assert.equal(printedResult(original.print(text)), lua.RESULTS[name], name);
});
