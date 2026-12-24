// The compiler of machines/lua against the original's (luac of Lua 5.3.6): for each file of Lua's own test suite, every
// function has the same instructions, each with the same line, constants, upvalues, local variables with the
// instructions between which they are in scope, parameters and number of registers. SEEN has the first 128 bits of the
// SHA-256 of what the original gives; test/lua.test.ts builds the original from its source and requires exactly these.
// The unit of the result is one file.

import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { sha256 } from '../src/sha256.ts';
import { latin1, LuaRun, luaDesign, suiteFile, type Compiled } from './lua.ts';

export const SEEN: [string, string][] = [
  ['all', '2cd79d710195d9d60b536f951ff3143d'],
  ['api', '71e4a44204a013955d5dff03b7d19633'],
  ['attrib', '9bbb73c55a8015c6f30753f85ea2da3c'],
  ['big', '4787bbf8b6ff14a482ca7542a01e0928'],
  ['bitwise', 'd26fc2373c671a3a950ec03c1951aea2'],
  ['calls', '8856f17230e892879111fa81c8ad8a23'],
  ['closure', '8db361217656d83d6d46c875c8b05f2b'],
  ['code', '65b53081b8d94febfd7e4fc415c307dc'],
  ['constructs', 'b10004dd31998ff9576825b11ee24b5e'],
  ['coroutine', '333796b1e0fd6c0a2459e70735894651'],
  ['db', 'fb616e508bdc919465edd69c395979d1'],
  ['errors', '39e1d988b9290e89cb7dfbb9a01ab0b1'],
  ['events', '81fc1b2fde608daeb9536c08c58ab1be'],
  ['files', 'c5c9b52365de49fc7482e83c331a2964'],
  ['gc', '8f9493486cb9534ffca6929edc7bace1'],
  ['goto', 'e2710d2520fe5ce387b6c3b7336c671b'],
  ['literals', '56637238963335659dfdf0aa43fe4eca'],
  ['locals', '9833964f07aea9459a0f7cc08d5f15da'],
  ['main', 'e5b04602f7fde96e355ce5d8ca5bb237'],
  ['math', '61c85e2221b63a80a09d42e04d6e0f7e'],
  ['nextvar', '3bab7dfcccbe43e4c7ee655ddaea8980'],
  ['pm', '7b1e8c27fc999c2daea5e529b3c37f30'],
  ['sort', 'eaed07428b21f1ce9ac0f61e02d03694'],
  ['strings', '24d4f0308f10693c349efca98d1d58c4'],
  ['tpack', '7eff278969daec5de6048f3f78882682'],
  ['utf8', '49f79d5f46b02027cf3d2c43c51a97e1'],
  ['vararg', '9a11454912f1bb7194357b093b6e60cd'],
  ['verybig', '2b6f98cb580338e19725b45acfa44276'],
];

// A library that compiles the program and gives the function as the error that ends it.
const LIBRARY = `local native = ...
native('trap', function(k, a, b, ca, cb) native('raise')(k) end)
local compile = native('compile')
return function(text)
  local f, a = compile(text, '=program')
  native('raise')(f or a)
end
`;

export const resultOf = (c: Compiled): string => sha256(latin1.encode(encodeURIComponent(JSON.stringify(c)))).slice(0, 32);
// As the original's own program for files does: a first line that begins with # is no part of the program.
export const programOf = (text: string): string => (text.startsWith('#') ? text.slice(text.indexOf('\n')) : text);

export const luaCompiler: Check = {
  id: 'lua-compiler',
  machine: 'lua',
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    const design = await luaDesign(env, LIBRARY);
    const items: ItemResult[] = [];
    for (const [name, seen] of SEEN) {
      if (units && !units.includes(name)) continue;
      const run = new LuaRun(design, programOf(await suiteFile(env, name)), 400_000);
      const failures = !run.ended || run.error === null || !run.error.startsWith('an error value') ? [`not compiled: ${run.error}`]
        : resultOf(run.proto(run.low(run.low(1) + 1))) !== seen ? ['other functions than the original gives'] : [];
      items.push({ id: name, passed: failures.length ? 0 : 1, total: 1, failures });
    }
    return { check: this.id, unit: 'file', items };
  },
};
