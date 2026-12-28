// Programs written for UGM in LuaJIT's form of Lua, on machines/lua and on LuaJIT 2.1 (https://luajit.org, MIT), the one inside LÖVE 11.5:
// each prints thousands of results of the language and its library for pseudo-random values, with the messages of errors. RESULTS has the
// first 128 bits of the SHA-256 of what the original prints; test/lua.test.ts builds it and requires exactly these. The unit of the
// result is one program.

import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { LuaRun, luaDesign } from './lua.ts';
import { resultOf } from './lua-programs.ts';

// Before each program: pseudo-random whole numbers below n, values of many kinds, and a call whose error is printed.
const BEFORE = String.raw`
jit.off()
local seed = 1
local function below(n) seed = (seed * 16807) % 2147483647 return math.floor(seed / 256) % n end
local function whole()
  local k = below(4)
  if k == 0 then return below(20) - 10 elseif k == 1 then return below(2^30) * 2^below(40) - below(2^30) elseif k == 2 then return 2^below(64) - below(3) end
  return below(100000) - 50000
end
local function float()
  local k = below(5)
  if k == 0 then return (below(2^23) - 2^22) * 2^(below(100) - 60)
  elseif k == 1 then return below(2000) / 8 - 100
  elseif k == 2 then return tonumber((below(2^23) - 4000000) .. 'e' .. (below(40) - 20))
  elseif k == 3 then return ({0, -0, 1/0, -1/0, 2^53, 2^63, -2^63, 1e308, 5e-324, 0.1})[below(10) + 1] end
  return below(2^23) / (below(2^23) + 1)
end
local function number() if below(2) == 0 then return whole() end return float() end
local LETTERS = 'abcABC019 _-+.%()[]^$*?xyz\n\t\200\255'
local function text(n) local t = {} for i = 1, below(n + 1) do local k = below(#LETTERS) + 1 t[i] = LETTERS:sub(k, k) end return table.concat(t) end
local function show(...)
  local t = {...}
  for i = 1, select('#', ...) do
    local v = t[i]
    if type(v) == 'string' then v = ('%q'):format(v) elseif type(v) == 'table' or type(v) == 'function' or type(v) == 'thread' or type(v) == 'userdata' then v = type(v) end
    t[i] = tostring(v)
  end
  print(table.concat(t, ' '))
end
-- The name of a library's function, which the original does not always know, is left out.
local function try(f, ...)
  local t, n = {pcall(f, ...)}, select('#', pcall(f, ...))
  if not t[1] and type(t[2]) == 'string' then t[2] = t[2]:gsub("to '[^']*'", 'to it') end
  show(unpack(t, 1, n))
end
`;

export const PROGRAMS: Record<string, string> = {
  'numbers as text': String.raw`
for i = 1, 3000 do local v = number() show(v, string.format('%.14g', v)) print(v) print(v .. '|' .. -v) end
for i = 1, 600 do
  local v, w, p = float(), below(20), below(18)
  for _, c in ipairs{'f', 'e', 'g', 'E', 'G'} do
    if math.abs(v) < 1e60 then show(string.format('%' .. ({'', '-', '+', '0', ' ', '#'})[below(6) + 1] .. w .. '.' .. p .. c, v)) end
  end
  for _, c in ipairs{'d', 'i', 'x', 'X', 'o', 'c'} do
    local n = below(2^31) if below(2) == 0 and c ~= 'c' and c ~= 'o' then n = -n end
    show(string.format('%' .. ({'', '-', '0'})[c == 'c' and 1 or below(3) + 1] .. (w > 0 and w or '') .. c, c == 'c' and below(256) or n + below(4) / 4))
  end
end`,
  'text as numbers': String.raw`
local PARTS = {'0', '1', '9', '.', 'e', 'E', '+', '-', '0x', 'x', 'p', 'a', 'F', ' ', '12', '99999999999999999999', '\n', '_'}
for i = 1, 4000 do
  local s = '' for j = 1, below(7) + 1 do s = s .. PARTS[below(#PARTS) + 1] end
  show(s, tonumber(s), loadstring('return ' .. s) and 1)
  if i % 4 == 0 and not s:find('%-') then try(tonumber, s, below(35) + 2) end
end
for i = 1, 800 do local v = float() show(tonumber(string.format('%.17g', v)) == v, tonumber(string.format('%.' .. below(20) .. 'e', v))) end`,
  'arithmetic': String.raw`
local OPS = {'+', '-', '*', '/', '%', '^', '==', '<', '<=', '..'}
local F = {} for i, o in ipairs(OPS) do F[i] = loadstring('local a, b = ... return a ' .. o .. ' b') end
local U = {loadstring'return -(...)', loadstring'return not (...)', loadstring'return #(...)'}
local function value() local k = below(12) if k == 0 then return tostring(whole()) elseif k == 1 then return 'x' elseif k == 2 then return ({true, {}, print})[below(3) + 1] end return number() end
for i = 1, 6000 do
  local a, b = value(), value()
  local k = below(#OPS) + 1
  if OPS[k] ~= '^' or (type(a) == 'number' and type(b) == 'number' and b > -4 and b < 5 and b % 1 == 0) then try(F[k], a, b) end
  if type(a) == 'number' and type(b) == 'number' and (OPS[k] ~= '^' or b == 2) then local r = F[k](a, b) if type(r) == 'number' then show(string.format('%.17g', r), 1 / r) end end
  if i % 5 == 0 then try(U[below(3) + 1], a) end
end
local n = 0 for i = 2^53 - 3, 2^53 do n = n + 1 if n > 10 then break end end show(n)
for i = 1, 0.5 do show(i) end for i = 3, 1, -0.75 do show(i) end for i = 0.1, 1, 0.3 do show(i) end for i = 1, '3' do show(i) end
for i = 1, 2000 do
  local a, b, c = whole(), whole(), whole()
  if math.abs(a) < 2^51 and math.abs(b) < 2^51 and math.abs(c) < 2^51 then
    show(bit.band(a, b, c), bit.bor(a, b), bit.bxor(a, b, c), bit.bnot(a), bit.lshift(a, b % 40), bit.rshift(a, b % 40), bit.arshift(a, b % 40), bit.rol(a, b % 40), bit.ror(a, b % 40), bit.bswap(a), bit.tobit(a / 4), bit.tohex(a, c % 17 - 8))
  end
end`,
  'mathematics': String.raw`
for _, f in ipairs{'abs', 'ceil', 'floor', 'sqrt', 'exp', 'log', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'deg', 'rad', 'modf', 'cosh', 'sinh', 'tanh', 'log10', 'frexp'} do
  for i = 1, 150 do
    local v = number()
    if below(3) > 0 then v = (below(2^23) - 2^22) / 2^below(24) end
    if math.abs(v) < 100000 or f ~= 'sin' and f ~= 'cos' and f ~= 'tan' then
      local r = {math[f](v)}
      for j = 1, #r do r[j] = string.format('%.13g', r[j]) end
      show(f, v, unpack(r))
    end
  end
end
for i = 1, 400 do local a, b = number(), number() show(math.fmod(a, b)) show(math.max(a, b, number())) show(math.min(a, b)) show(string.format('%.13g', math.atan2(a, b))) show(math.ldexp(a, below(40) - 20)) end
for i = 1, 300 do show(math.random(), math.random(below(1000) + 1), math.random(-below(100), below(100) + 0.5)) if i % 50 == 0 then math.randomseed(number()) end end`,
  'patterns': String.raw`
local PIECES = {'a', 'b', '.', '%a', '%d', '%s', '%w', '%p', '%c', '%x', '%A', '[abc]', '[^a]', '[a-c]', '[%d_]', '(', ')', '()', '%1', '%b()', '%f[%w]', '^', '$', '%%', ' ', '1'}
local function good(p) return pcall(string.find, ('ab1 (_'):rep(3), p) end
for i = 1, 5000 do
  local p = '' for j = 1, below(6) + 1 do p = p .. PIECES[below(#PIECES) + 1] .. ({'', '', '', '*', '+', '-', '?'})[below(7) + 1] end
  local s = text(30)
  if good(p) and pcall(string.find, s, p) then
    try(string.find, s, p, below(12) - 4)
    try(string.match, s, p)
    try(string.gsub, s, p, ({'<%0>', '%%', '', '%.x', 'z', '%z'})[below(6) + 1], below(5) > 0 and below(5) or nil)
    if i % 5 == 0 then try(function() local n = 0 for a, b in s:gmatch(p) do n = n + 1 show(a, b) if n == 5 then break end end end) end
  end
end`,
  'strings': String.raw`
for i = 1, 2500 do
  local s, t, a, b = text(20), text(4), below(30) - 15, below(30) - 15
  show(s:sub(a, b), s:byte(a, b)) show(s:upper(), s:lower(), s:reverse(), #s, s < t, s <= t, s == t, s:find(t, 1, true))
  show(string.rep(t, below(5), s:sub(1, 2)), string.char(below(256), below(256)), s:rep(1.9), s:sub(1.5, 3.7))
  if i % 5 == 0 then show(string.format('%q %s %10s %-7.3s|', s, t, 'ab', 'abcde')) end
end`,
  'tables': String.raw`
for i = 1, 400 do
  local t = {} local n = below(140)
  for j = 1, n do t[j] = below(100) end
  local u = {} for j = 1, n do u[j] = below(30) end
  table.insert(u, below(50)) table.insert(u, 1, below(50)) show(table.remove(u), table.remove(u, 1), #u, table.remove(u, below(150)), table.remove(u, 1), #u)
  table.insert(u, below(#u + 1) + 1, below(50))
  local order = {} table.sort(u, function(a, b) order[#order + 1] = a * 100 + b return a < b end) show(table.concat(u, ' '), table.concat(order, ' '))
  local v = {} for j = 1, n do v[j] = {below(10), j} end table.sort(v, function(a, b) return a[1] < b[1] end) for j = 1, n do v[j] = v[j][2] end show(table.concat(v, ' '))
  try(table.concat, u, '-', below(8), below(#u + 1)) show(unpack(u, below(8), below(20)))
  show(table.maxn({1, 2, [below(100) + 3.5] = 1}), table.getn(u), table.maxn(u))
end
local m = {} for _, e in ipairs{'index', 'newindex', 'call', 'add', 'concat', 'eq', 'lt', 'le', 'len', 'unm'} do m['__' .. e] = function(...) show(e, ...) return ... end end
local a, b, c = setmetatable({}, m), setmetatable({}, m), setmetatable({}, {__eq = function() show('other eq') return true end})
show(a.x, a(1, 2), a + 1, 2 + a, a .. 'x', 1 .. a, a == b, a < b, a <= b, #a, -a, a == c, c == a, a ~= b) a.y = 5
local p = setmetatable({1, 2, 3}, {__pairs = function() show('pairs') end, __index = function(_, k) return k < 6 and k or nil end})
for k, v in pairs(p) do show(k, v) end for k, v in ipairs(p) do show(k, v) end
local e = {} local function f() x = 1 y = (y or 0) + 1 return function() z = x end end setfenv(f, e) local g = f() f() g() show(x, e.x, e.y, e.z, getfenv(f) == e, getfenv(g) == e, getfenv(1) == _G)
local function h() setfenv(1, {show = show}) q = 5 show(q) end h() show(q)
local chunk = loadstring('v = 7 return v') setfenv(chunk, e) show(chunk(), v, e.v)`,
  'errors': String.raw`
local BAD = {'nope()', 'local a a()', 'local a a.b = 1', 'x.y.z = 1', 'local t = {} t.x.y = 1', 'local t = {} t[nil] = 1', 'local t = {} t[0/0] = 1', 'return 1 + {}', 'return "a" + 1', 'return "a" .. {}', 'return {} < {}', 'return 1 < "2"',
  'return #5', 'return -{}', 'for i = "a", 2 do end', 'for i = 1, {} do end', 'return ("x"):bad()', 'goto x', 'x = = 1', 'x = "abc', 'if x then', 'for a in 5 do end', 'local a = 1 & 2', 'local a = 1 // 2', 'local a = ~1',
  'error("m", 0)', 'error("m")', 'error({})', 'assert(false)', 'assert(nil, "m")', 'local up local function f() up() end f()', 'local t = {f = {}} t.f.g()', 'local t = {} t:m()', 'local t = {} local n = t.n + 1', 'local t = {} return t.a .. "x"', 'local a = {} a.b.c.d = 1', 'return nil > 1', 'global.x.y()',
  'coroutine.wrap(function() error("in") end)()', 'require("nothing.here")'}
for _, p in ipairs(BAD) do
  local f, m = loadstring(p, '=p')
  if not f then print(p, m) else
    local ok, m = pcall(f)
    print(p, ok, type(m) == 'string' and m:match('^[^\n]*') or type(m))
  end
end`,
  'coroutines': String.raw`
local function tree(n) if n > 0 then tree(n - 1) coroutine.yield(n) tree(n - 1) end end
for n = 1, 8 do local t = {} for v in coroutine.wrap(function() tree(n) end) do t[#t + 1] = v end print(table.concat(t)) end
local all = {}
for i = 1, 60 do all[i] = coroutine.create(function(...)
  local sum = select('#', ...)
  while true do
    local k, v = coroutine.yield(sum, (coroutine.running()) == all[i])
    sum = sum + (v or 0)
    if k == 0 then error('stop ' .. sum) elseif k == 1 then return sum, 'end'
    elseif k == 2 then show(pcall(function(x) local y = coroutine.yield('inside') error(y or 'none', 0) end))
    elseif k == 3 then local t = setmetatable({}, {__index = function(_, a) return coroutine.yield(a) end}) sum = sum + #tostring(t.name)
    elseif k == 4 then for a, b in function(_, a) return coroutine.yield('step'), a end do sum = sum + 1 end
    elseif k == 5 then table.sort({3, 1, 2}, function(a, b) return a < b end) end
  end
end) end
show(coroutine.running())
for i = 1, 4000 do local c = all[below(60) + 1] show(coroutine.status(c), coroutine.resume(c, below(6), below(3) > 0 and below(100) or nil)) end`,
};

export const RESULTS: Record<string, string> = {
  'numbers as text': '8bda868b8ca79a3f443001d5624fd59d',
  'text as numbers': '19543f73aa96a693b9bc3ae0f4eca7b8',
  'arithmetic': 'd9360633fea50db7ad6ff045ddb26e22',
  'mathematics': 'fad002fe8862d4b749a786bd7b39d59f',
  'patterns': '3c18d03432a60ce59795749c9541f933',
  'strings': 'd80c9ed6991564c1070bf6c5a12c2f02',
  'tables': 'd9fd771c64015e6963d92422593a5c0f',
  'errors': 'a72ccbd565c0d91aab964a02e617bfe9',
  'coroutines': 'e08c705289be8b81f61cae7aa643bc8f',
};
export const programText = (name: string): string => `${BEFORE}${PROGRAMS[name]}`;

export const luaLuajit: Check = {
  id: 'lua-luajit',
  machine: 'lua',
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    const design = await luaDesign(env, undefined, 'lua_bench_jit');
    const items: ItemResult[] = [];
    for (const name of Object.keys(PROGRAMS)) {
      if (units && !units.includes(name)) continue;
      const run = new LuaRun(design, programText(name), 4_000_000, 'bench.');
      const failures = run.error !== null ? [run.error] : resultOf(run.printed) !== RESULTS[name] ? ['it prints other text than the original'] : [];
      items.push({ id: name, passed: failures.length ? 0 : 1, total: 1, failures });
    }
    return { check: this.id, unit: 'program', items };
  },
};
