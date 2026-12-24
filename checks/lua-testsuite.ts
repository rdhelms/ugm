// Lua's own test suite (https://www.lua.org/tests, MIT; the suite of 5.3.4 is the last that its makers published for
// 5.3) on machines/lua, on the WebAssembly tier. Each file of it is a program that tests itself and ends with an error
// where Lua does not do what its makers expect. The unit of the result is one file: it passes when it runs to its end.
//
// The files that test the language and its library run, as on any host that is not the makers' own ("_port"), with the
// limits that the suite has for small computers in constructs.lua ("_soft"). The files that test what machines/lua does
// not have do not run: the C interface (api, code), files (files, attrib, verybig), the program for command lines (main),
// memory beyond 2^31 bytes (big), and all, which runs the others. From the files that run, DROPPED takes the lines
// that need the operating system, files, hooks, finalizers, compiled functions as strings (string.dump), or the
// values that the original's functions written in C keep in their stack frames and upvalues. Where gc.lua waits for a
// finalizer to tell that a collection is over, it asks for a collection instead.

import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { LuaRun, luaDesign, suiteFile } from './lua.ts';
import { programOf } from './lua-compiler.ts';

export const UNITS = [
  'bitwise', 'calls', 'closure', 'constructs', 'coroutine', 'db', 'errors', 'events', 'gc', 'goto', 'literals', 'locals',
  'math', 'nextvar', 'pm', 'sort', 'strings', 'tpack', 'utf8', 'vararg',
];
const TICKS = 4_000_000;

// For each file, in the file's order: the text that begins what is dropped, and the text that ends it, or null where it is
// just the first. The lines stay, empty, so that the others keep their numbers.
export const DROPPED: Record<string, [string, string | null][]> = {
  calls: [
    ['f = load(string.dump(function () return 1 end), nil, "b", {})', 'assert(type(f) == "function" and f() == 1)'],
    ['x = string.dump(load("x = 1; return x"))', 'cannotload("attempt to load a binary chunk", load(x, nil, "t"))'],
    ['local d = string.dump(h)', 'assert(x() == 123)'],
    ['x = load(string.dump(function (x)', 'assert(x() == 24)'],
    ['  f = load(string.dump(f))', null],
    ['do\n  local header', '\nend\n'],
  ],
  closure: [
    ['assert(debug.upvalueid(string.gmatch("x", "x"), 1) ~= nil)', null],
  ],
  db: [
    ['  assert(#l == 0)', null],
    ['do   -- test hook presence', '\nend\n'],
    ['a = {}; L = nil', 'assert(not debug.getlocal(0, 3))'],
    ['debug.sethook(function (e)', 'assert(debug.gethook() == nil)'],
    ['-- testing access to local variables in return hook', '\nend\n'],
    ['assert(debug.getupvalue(string.gmatch("x", "x"), 1) == "")  ', null],
    ['-- testing count hooks', 'debug.sethook()\n'],
    ['local b = {}\ndebug.sethook', 'assert(b == 2)   -- two tail calls'],
    ['assert(a == 2)   -- ensure all two lines where hooked', null],
    ['assert(debug.gethook(co) == foo)\nassert(#tr == 2', 'tr[2] == l.currentline)'],
    ['assert(#tr == 4', 'debug.gethook(co) == foo)'],
    ['do   -- testing debug info for finalizers', '\nend\n'],
    ['print("testing debug functions on chunk without debug info")', '         debug.getinfo(h).source == \'=?\')\nend\n'],
  ],
  errors: [
    ['  checkmessage("math.sin(io.input())", "(number expected, got FILE*)")', null],
    ['  checkmessage("io.input(XX)", "(FILE* expected, got My Type)")', null],
    ['  checkmessage("return ~io.stdin", "on a FILE* value")', null],
    ['  checkmessage("return XX < io.stdin", "My Type with FILE*")', null],
    ['checkmessage("(io.write or print){}", "io.write")', null],
    ['  f = assert(load(string.dump(f, true)))', '  assert(f(3) == 4)'],
    ['  checkerr("^%?:%-1:", f, {})', null],
    ['  f = assert(load(string.dump(f, true)))', null],
    ['  checkerr("^%?:%-1:.*table value", f)', null],
    ['checkmessage("getmetatable(io.stdin).__gc()", "no value")', null],
  ],
  events: [
    ['assert(not pcall(rawlen, io.stdin))', null],
  ],
  gc: [
    ['-- testing errors during GC\n', 'find(b, "error in __gc"))\n\nend'],
    ['-- __gc x weak tables', 'assert(not pcall(collectgarbage))'],
    ['  -- Now, thread and closure are not reacheable', '  assert(collected)'],
  ],
};

// What the suite asks of the operating system before it tests anything, and its switches.
const BEFORE = `_port, _nomsg = true, true
os = {setlocale = function() end, time = function() return 1 end, clock = function() return 0 end, getenv = function() end}
io = {stdin = {}, input = function() return io.stdin end, output = function() return print end, write = function() end}
package.loaded.io = io
function collected() collectgarbage() return true end
`.replaceAll('\n', ' ');

export async function program(env: CheckEnv, name: string): Promise<string> {
  let text = programOf(await suiteFile(env, name));
  let from = 0;
  for (const [first, last] of DROPPED[name] ?? []) {
    from = text.indexOf(first, from);
    const end = last === null ? from + first.length : text.indexOf(last, from) + last.length;
    if (from < 0 || end < from) throw new Error(`${name}.lua has no ${first}`);
    text = text.slice(0, from) + text.slice(from, end).replace(/[^\n]/g, '') + text.slice(end);
  }
  // The program's name in messages is "program", not that of a file.
  text = text.replaceAll('%w+%.lua:', '%w+:').replaceAll('"db.lua"', '"program"').replaceAll('until finish', 'until collected()');
  return BEFORE + (name === 'constructs' ? '_soft = true ' : '') + text;
}

export const luaTestsuite: Check = {
  id: 'lua-testsuite',
  machine: 'lua',
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    const design = await luaDesign(env);
    const items: ItemResult[] = [];
    for (const name of UNITS) {
      if (units && !units.includes(name)) continue;
      const run = new LuaRun(design, await program(env, name), TICKS);
      items.push({ id: name, passed: run.error === null ? 1 : 0, total: 1, failures: run.error === null ? [] : [run.error] });
    }
    return { check: this.id, unit: 'file', items };
  },
};
