// Checks of Lua that the evidence checks checks/lua-compiler.ts and checks/lua-programs.ts rest on and do not themselves
// make: the original Lua (test/lua-original.ts) gives exactly the results that the checks record.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { suiteFile } from '../checks/lua.ts';
import * as compiler from '../checks/lua-compiler.ts';
import * as jit from '../checks/lua-luajit.ts';
import * as programs from '../checks/lua-programs.ts';
import { nodeEnv } from './corpus.ts';
import { lua, luac, luajit } from './lua-original.ts';

partsOnlyTest("the original Lua's compiler gives, for each file of checks/lua-compiler.ts, the functions whose SHA-256 the check records", async (t) => {
  const original = await luac();
  if (!original) return t.skip('this host has no C compiler');
  for (const [name, seen] of compiler.SEEN) {
    assert.equal(compiler.resultOf(original(compiler.programOf(await suiteFile(nodeEnv, name)))), seen, name);
  }
});

partsOnlyTest('the original Lua prints, for each program of checks/lua-programs.ts, the text whose SHA-256 the check records', async (t) => {
  const original = await lua();
  if (!original) return t.skip('this host has no C compiler');
  for (const name of Object.keys(programs.PROGRAMS)) assert.equal(programs.resultOf(original(programs.programText(name))), programs.RESULTS[name], name);
});

partsOnlyTest('the original LuaJIT prints, for each program of checks/lua-luajit.ts, the text whose SHA-256 the check records', async (t) => {
  const original = await luajit();
  if (!original) return t.skip('this host has no C compiler, make or tar');
  for (const name of Object.keys(jit.PROGRAMS)) assert.equal(programs.resultOf(original(jit.programText(name))), jit.RESULTS[name], name);
});
