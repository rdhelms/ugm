// Programs written for UGM, on machines/lua and on the original Lua (5.3.6, https://www.lua.org, MIT): each prints
// thousands of results of the language and its library for pseudo-random values, with the messages of errors. RESULTS has
// the first 128 bits of the SHA-256 of what the original prints; test/lua.test.ts builds the original from its source and
// requires exactly these. The unit of the result is one program.

import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { sha256 } from '../src/sha256.ts';
import { latin1, LuaRun, luaDesign } from './lua.ts';

// Before each program: pseudo-random whole numbers below n, values of many kinds, and a call whose error is printed.
const BEFORE = String.raw`
local seed = 1
local function below(n) seed = (seed * 1103515245 + 12345) & 0x7FFFFFFF return (seed >> 8) % n end
local function any64() return below(65536) << 48 | below(65536) << 32 | below(65536) << 16 | below(65536) end
local function whole()
  local k = below(4)
  if k == 0 then return below(20) - 10 elseif k == 1 then return any64() elseif k == 2 then return (1 << below(64)) - below(3) end
  return below(100000) - 50000
end
local function float()
  local k = below(6)
  if k == 0 then return (string.unpack('d', string.pack('j', any64())))
  elseif k == 1 then return below(2000) / 8 - 100
  elseif k == 2 then return tonumber((below(1 << 23) - 4000000) .. 'e' .. (below(40) - 20))
  elseif k == 3 then return below(1000) + 0.0
  elseif k == 4 then return ({0.0, -0.0, 1/0, -1/0, 2.0^53, 2.0^63, -2.0^63, 1e308, 5e-324, 0.1})[below(10) + 1] end
  return below(1 << 23) / (below(1 << 23) + 1)
end
local function number() if below(2) == 0 then return whole() end return float() end
local LETTERS = 'abcABC019 _-+.%()[]^$*?xyz\n\0\200\255'
local function text(n) local t = {} for i = 1, below(n + 1) do local k = below(#LETTERS) + 1 t[i] = LETTERS:sub(k, k) end return table.concat(t) end
-- A number that is none has a sign that differs between computers.
local function show(...)
  local t = table.pack(...)
  for i = 1, t.n do
    local v = t[i]
    if v ~= v then v = 'nan' elseif type(v) == 'string' then v = ('%q'):format(v) elseif type(v) == 'table' or type(v) == 'function' or type(v) == 'thread' then v = type(v) end
    t[i] = tostring(v)
  end
  print(table.concat(t, ' '))
end
local function try(f, ...) show(pcall(f, ...)) end
`;

export const PROGRAMS: Record<string, string> = {
  'numbers as text': String.raw`
for i = 1, 1500 do local v = number() if v == v then show(v, string.format('%.14g', v), math.type(v), math.tointeger(v)) end end
for i = 1, 400 do
  local v, w, p = float(), below(20), below(18)
  for _, c in ipairs{'f', 'e', 'g', 'E', 'G', 'a'} do
    if v == v and (c ~= 'f' or math.abs(v) < 1e60) then show(string.format('%' .. ({'', '-', '+', '0', ' ', '#'})[below(6) + 1] .. (c == 'a' and '' or w .. '.' .. p) .. c, v)) end
  end
  for _, c in ipairs{'d', 'i', 'u', 'x', 'X', 'o', 'c'} do
    try(string.format, '%' .. ({'', '-', '0'})[c == 'c' and 1 or below(3) + 1] .. (w > 0 and w or '') .. c, c == 'c' and below(256) or whole())
  end
end`,
  'text as numbers': String.raw`
local PARTS = {'0', '1', '9', '.', 'e', 'E', '+', '-', '0x', 'x', 'p', 'a', 'F', ' ', '12', '99999999999999999999', '\n', 'nan', 'inf', '_'}
for i = 1, 4000 do
  local s = '' for j = 1, below(7) + 1 do s = s .. PARTS[below(#PARTS) + 1] end
  show(s, tonumber(s), load('return ' .. s) and 1)
  if i % 4 == 0 then try(tonumber, s, below(36) + 1) end
end
for i = 1, 800 do local v = float() if v == v then show(tonumber(string.format('%.17g', v)) == v, tonumber(string.format('%.' .. below(20) .. 'e', v)), tonumber(string.format('%a', v)) == v) end end`,
  'arithmetic': String.raw`
local OPS = {'+', '-', '*', '/', '//', '%', '^', '&', '|', '~', '<<', '>>', '==', '<', '<=', '..'}
local F = {} for i, o in ipairs(OPS) do F[i] = load('local a, b = ... return a ' .. o .. ' b') end
local U = {load'return -(...)', load'return ~(...)', load'return not (...)', load'return #(...)'}
local function value() local k = below(12) if k == 0 then return tostring(whole()) elseif k == 1 then return 'x' elseif k == 2 then return ({nil, true, {}, print})[below(4) + 1] end return number() end
for i = 1, 4000 do
  local a, b = value(), value()
  local k = below(#OPS) + 1
  if OPS[k] ~= '^' or (type(a) == 'number' and math.type(b) == 'integer' and b > -4 and b < 5) then show(a, OPS[k], b, pcall(F[k], a, b)) end
  if i % 5 == 0 then try(U[below(4) + 1], a) end
end`,
  'mathematics': String.raw`
for _, f in ipairs{'abs', 'ceil', 'floor', 'sqrt', 'exp', 'log', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'deg', 'rad', 'modf', 'tointeger', 'type', 'cosh', 'sinh', 'tanh', 'log10', 'frexp'} do
  for i = 1, 150 do
    local v = number()
    if below(3) > 0 then v = (below(1 << 23) - (1 << 22)) / (1 << below(24)) end
    if not math[f] then break end
    if v == v and (math.abs(v) < 100000 or f ~= 'sin' and f ~= 'cos' and f ~= 'tan') then
      local r = table.pack(pcall(math[f], v))
      for j = 1, r.n do if math.type(r[j]) == 'float' and r[j] == r[j] then r[j] = string.format('%.13g', r[j]) end end
      show(f, v, table.unpack(r, 1, r.n))
    end
  end
end
for i = 1, 400 do local a, b = number(), number() try(math.fmod, a, b) try(math.ult, a, b) try(math.max, a, b, number()) try(math.min, a, b) end`,
  'patterns': String.raw`
local PIECES = {'a', 'b', '.', '%a', '%d', '%s', '%w', '%p', '%c', '%x', '%A', '[abc]', '[^a]', '[a-c]', '[%d_]', '(', ')', '()', '%1', '%b()', '%f[%w]', '^', '$', '%%', '[', '%', ' ', '1'}
for i = 1, 5000 do
  local p = '' for j = 1, below(6) + 1 do p = p .. PIECES[below(#PIECES) + 1] .. ({'', '', '', '*', '+', '-', '?'})[below(7) + 1] end
  local s = text(30)
  try(string.find, s, p, below(12) - 4)
  try(string.match, s, p)
  try(string.gsub, s, p, ({'<%0>', '%1', '%%', '', '%2x', 'z', '%z'})[below(7) + 1], below(5) > 0 and below(5) or nil)
  if i % 5 == 0 then try(function() local n = 0 for a, b in s:gmatch(p) do n = n + 1 show(a, b) if n == 5 then break end end end) end
end`,
  'strings': String.raw`
for i = 1, 2500 do
  local s, t, a, b = text(20), text(4), below(30) - 15, below(30) - 15
  show(s:sub(a, b), s:byte(a, b)) show(s:upper(), s:lower(), s:reverse(), #s, s < t, s <= t, s == t, s:find(t, 1, true))
  try(string.rep, t, below(5), s:sub(1, 2)) try(string.char, below(300), below(256))
  if i % 5 == 0 then show(string.format('%q %s %10s %-7.3s|', s, t, 'ab', 'abcde')) try(string.format, '%' .. t, a, b) end
end
local F = {'b', 'B', 'h', 'H', 'i', 'I', 'l', 'j', 'J', 'T', 'i3', 'I5', 'i16', 'z', 's1', 's2', 's4', 'c4', 'x', '!4', '<', '>', '=', 'Xi4', 'f', 'd', 'n', ' '}
for i = 1, 2000 do
  local f, v = '', {}
  for j = 1, below(4) + 1 do
    local k = F[below(#F) + 1] f = f .. k
    if k:find'^[zsc]' then v[#v + 1] = text(4):gsub('%z', '') elseif not k:find'^[x!<>= X]' then v[#v + 1] = k:find'^[fdn]' and below(1000) / 4 or below(3) > 0 and below(200) or whole() end
  end
  local ok, s = pcall(string.pack, f, table.unpack(v)) show(f, ok, s) try(string.packsize, f)
  if ok then try(string.unpack, f, s) try(string.unpack, f, s, 2) try(string.unpack, f, s:sub(1, -2)) end
end
for i = 1, 400 do local s = text(6) .. utf8.char(below(2000) + 1, below(1 << 20), below(128)) .. text(3)
  try(utf8.len, s) try(utf8.codepoint, s, below(8) + 1) try(utf8.offset, s, below(7) - 3) try(function() for p, c in utf8.codes(s) do show(p, c) end end) end`,
  'tables': String.raw`
for i = 1, 400 do
  local t = {} local n = below(40)
  for j = 1, n do t[j] = below(100) end
  for j = 1, below(12) do local k = below(60) if below(2) == 0 then t[k] = nil else t[k + 0.0] = j end end
  local keys = {} for k, v in pairs(t) do keys[#keys + 1] = k .. '=' .. v end
  show(#t, table.concat(keys, ','))                   -- also in which order
  local u = {} for j = 1, n do u[j] = below(30) end
  table.insert(u, below(50)) table.insert(u, 1, below(50)) show(table.remove(u), table.remove(u, 1), #u)
  try(table.insert, u, below(50), 7) try(table.remove, u, below(50))
  local order = {} table.sort(u, function(a, b) order[#order + 1] = a * 100 + b return a < b end) show(table.concat(u, ' '), table.concat(order, ' '))
  try(table.sort, u, function(a, b) return below(2) == 0 end)
  try(table.concat, u, '-', below(8), below(40)) try(table.unpack, u, below(8), below(20))
  u = table.move(u, 1, below(10) + 1, below(20) + 1) show(u[1], u[2], u[3], u[7], u[15], u[25])
end
local m = {} for _, e in ipairs{'index', 'newindex', 'call', 'add', 'concat', 'eq', 'lt', 'le', 'len', 'unm', 'idiv', 'band', 'shl'} do m['__' .. e] = function(...) show(e, ...) return ... end end
local a, b = setmetatable({}, m), setmetatable({}, m)
show(a.x, a(1, 2), a + 1, 2 + a, a .. 'x', 1 .. a, a == b, a < b, a <= 1 and 1, #a, -a, a // 2, 3 & a, a << 1) a.y = 5`,
  'errors': String.raw`
local BAD = {'nope()', 'local a a()', 'local a a.b = 1', 'x.y.z = 1', 'local t = {} t.x.y = 1', 'local t = {} t[nil] = 1', 'local t = {} t[0/0] = 1', 'return 1 + {}', 'return "a" + 1', 'return "a" .. {}', 'return {} < {}', 'return 1 < "2"',
  'return #5', 'return -{}', 'return 2^53 | 0.5', 'return 1 // 0', 'return 1 % 0', 'for i = 1, 10, 0 do end', 'for i = "a", 2 do end', 'for i = 1, {} do end', 'return math.floor({})', 'return ("x"):rep(1e10)', 'return ("x"):bad()',
  'string.rep()', 'setmetatable(1, {})', 'getmetatable()', 'return ipairs()', 'local a <const> = 1', 'goto x', 'break', 'x = = 1', 'x = "abc', 'x = [[abc', 'if x then', 'for a in 5 do end', 'return ...', 'function f(a, ...) return ... end return f(1)()',
  'local s = "\\q"', 'local s = "\\300"', 'local s = "\\u{110000000}"', 'x = 1e', 'x = 0x', 'x = 3x', '::a:: ::a::', 'do goto l1 end local a ::l1:: print(a)', 'a.b:c = 1', '(a) = 1', '(a + b) = 1', 'a, b + 1 = 1', 'return return', 'and', 'local function f() end f().x = 1',
  'error()', 'error("m", 0)', 'error("m", 2)', 'error({})', 'error(nil)', 'assert(false)', 'assert(nil, "m")', 'assert(false, {})', 'select(0)', 'select(-5, 1)', 'tostring()', 'tonumber("1", 99)', 'rawset(1, 2, 3)', 'next({}, 1)', 'load(5)', 'local up = 1 local function f() up() end f()', 'local t = {f = {}} t.f.g()', 'local t = {} t:m()',
  'coroutine.resume(1)', 'coroutine.yield()', 'coroutine.wrap(function() error("in") end)()', 'local c = coroutine.wrap(function() end) c() c()', 'local a = {} ; a.b.c.d = 1', 'return math.random(0)', 'return math.random(3, 1)', 'return table.concat({1, {}, 3})', 'return ("x"):format()', 'return ("%d"):format(1.5)', 'return ("%d"):format("x")', 'require("nothing")'}
for _, p in ipairs(BAD) do
  local f, m = load(p, '=p')
  if not f then print(p, m) else
    print(p, (function(...) local t = table.pack(...) for i = 1, t.n do t[i] = type(t[i]) == 'table' and 'table' or tostring(t[i]) end return table.concat(t, ' ') end)(pcall(f)))
    print((select(2, xpcall(f, function(e) return debug.traceback(type(e) == 'table' and 'table' or tostring(e), 1) end)) or 'fine'):gsub('\n%s*%[C%]: in %?', ''), nil)
  end
end`,
  'coroutines': String.raw`
local function tree(n) if n > 0 then tree(n - 1) coroutine.yield(n) tree(n - 1) end end
for n = 1, 8 do local t = {} for v in coroutine.wrap(function() tree(n) end) do t[#t + 1] = v end print(table.concat(t)) end
local all = {}
for i = 1, 60 do all[i] = coroutine.create(function(...)
  local sum = select('#', ...)
  while true do
    local k, v = coroutine.yield(sum, coroutine.isyieldable(), (coroutine.running()) == all[i])
    sum = sum + (v or 0)
    if k == 0 then error('stop ' .. sum) elseif k == 1 then return sum, 'end'
    elseif k == 2 then show(pcall(function(x) local y = coroutine.yield('inside') error(y or 'none', 0) end))
    elseif k == 3 then local t = setmetatable({}, {__index = function(_, a) return coroutine.yield(a) end, __lt = function() return coroutine.yield('lt') end}) sum = sum + #tostring(t.name) show(t < t)
    elseif k == 4 then for a, b in function(_, a) return coroutine.yield('step'), a end do sum = sum + 1 end
    elseif k == 5 then table.sort({3, 1, 2}, function(a, b) return a < b end) end
  end
end) end
for i = 1, 4000 do local c = all[below(60) + 1] show(coroutine.status(c), coroutine.resume(c, below(6), below(3) > 0 and below(100) or nil)) end`,
  'memory': String.raw`
local keep, weak, sum = {}, setmetatable({}, {__mode = 'k'}), 0
for i = 1, 60000 do
  local k = below(500)
  if below(3) == 0 then keep[k] = nil elseif below(2) == 0 then keep[k] = {i, tostring(i), keep[below(500)] and i} else local up = i keep[k] = function(d) up = up + d return up end end
  local v = keep[below(500)]
  if type(v) == 'function' then sum = (sum + v(1)) % 1000003 elseif v then sum = (sum + v[1] + #v[2]) % 1000003 weak[v] = i end
  if i % 3000 == 0 then collectgarbage() local n = 0 for t in pairs(weak) do n = n + t[1] end local m = 0 for _, t in pairs(keep) do if type(t) == 'table' and weak[t] then m = m + t[1] end end print(i, sum, n == m) end
end
local s = {} for i = 1, 3000 do s[i] = text(60) end print(#table.concat(s), table.concat(s):sub(-30):byte(1, -1))`,
};

export const RESULTS: Record<string, string> = {
  'numbers as text': '53697610dc8a628709304012f40c4000',
  'text as numbers': '94cea7bccd0434b06ef1e681536fb735',
  'arithmetic': 'de6ba3d9b23decb5b15d3bbbd967f1ab',
  'mathematics': '063c7ac0e16b6a49fa53711cb6850eac',
  'patterns': '07f88ac88cd989d7623b1e3209c2ce5c',
  'strings': 'ee64379730ba0f2d5e8fbb029fafd00b',
  'tables': 'b9b7ae35d5d8f5895d45fca664da98ab',
  'errors': '413b87a7b65b423f195cc0e0a8d7689a',
  'coroutines': '148d89ab5adac8c6060a56e89b27d7bf',
  'memory': '3e603c4bcee4470cc354cd0ed30843bc',
};
export const resultOf = (printed: string): string => sha256(latin1.encode(printed)).slice(0, 32);
export const programText = (name: string): string => `${BEFORE}${PROGRAMS[name]}`;

export const luaPrograms: Check = {
  id: 'lua-programs',
  machine: 'lua',
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    const design = await luaDesign(env);
    const items: ItemResult[] = [];
    for (const name of Object.keys(PROGRAMS)) {
      if (units && !units.includes(name)) continue;
      const run = new LuaRun(design, programText(name), 4_000_000);
      const failures = run.error !== null ? [run.error] : resultOf(run.printed) !== RESULTS[name] ? ['it prints other text than the original'] : [];
      items.push({ id: name, passed: failures.length ? 0 : 1, total: 1, failures });
    }
    return { check: this.id, unit: 'program', items };
  },
};
