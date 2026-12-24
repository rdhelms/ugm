// Programs of this project's for TIC-80 that use its functions with pseudo-random arguments, for the checks of machines/tic80.

// What every card begins with: numbers, arguments of all kinds, and memory filled with noise.
const COMMON = `
local R = math.random
math.randomseed(SEED)
local function pick(...) return (select(R(select('#', ...)), ...)) end
-- A whole number in a range, now and then with a fraction, as a string, or none.
local function n(a, b)
  local k = R(40)
  if k < 28 then return R(a, b) end
  if k < 37 then return a + R() * (b - a) end
  if k == 37 then return tostring(R(a, b)) end
  if k == 38 then return pick('0x10', ' 7 ', '3.5', 'none', '') end
  if k == 39 then return pick(true, false) end
  return R(a, b) + 0.0
end
-- The same for a place, which may be far off the picture.
local function p(a, b) return R(60) == 1 and pick(1e6, -1e6, 70000, -40000.5) or n(a, b) end
local function color() return R(12) == 1 and n(-300, 300) or R(0, 15) end
local function clear()
  local k = R(6)
  if k == 1 then return -1 end
  if k < 4 then return R(0, 15) end
  local t = {}
  for i = 1, R(0, 17) do t[i] = R(30) == 1 and pick('3', 'x', 2.5, 77) or R(0, 15) end
  if R(8) == 1 then t[R(1, 5)] = nil end
  return t
end
local function noise(from, bytes) for i = from, from + bytes - 1 do poke(i, R(0, 255)) end end
local function words(from, bytes) for i = from, from + bytes - 4, 4 do poke(i, R(0, 255)) poke(i + R(3), R(0, 255)) end end
-- What a call gives, or how it fails, goes into a sum that the program shows in memory.
local sum = 0
local function add(s) for i = 1, #s do sum = (sum * 31 + s:byte(i)) % 1000000007 end end
local function note(...)
  for i = 1, select('#', ...) do
    local v = select(i, ...)
    add(type(v) == 'number' and string.format('%.14g;', v) or tostring(v) .. ';')
  end
  for i = 0, 3 do poke(0xFF00 + i, sum >> 8 * i) end
end
local function try(f, ...) note(pcall(f, ...)) end
local function anything()
  local k = R(12)
  if k < 7 then return n(-20, 260) end
  if k == 7 then return nil end
  if k == 8 then return pick(true, false) end
  if k == 9 then return clear() end
  if k == 10 then return pick('C-4', 'A#1', 'text', '12', 'H-9') end
  return R(0, 9)
end
local function some(count)
  local t = {}
  for i = 1, count do t[i] = anything() end
  return table.unpack(t, 1, count)
end
`;

// How the picture's state changes between the calls of a drawing card.
const SCENE = `
local function scene()
  local k = R(30)
  if k == 1 then clip(n(-30, 200), n(-30, 100), n(0, 260), n(0, 150)) elseif k < 4 then clip() end
  if k == 4 then vbank(R(0, 2)) end
  if k == 5 then poke4(0x3FF0 * 2 + R(0, 15), R(0, 15)) end
  if k == 6 then poke(0x3FFC, R(0, 15)) end
  if k == 7 then poke(0x3FC0 + R(0, 47), R(0, 255)) end
  if k == 8 then poke(pick(0x3FF8, 0x3FF9, 0x3FFA), R(0, 255)) end
  if k == 9 then cls(color()) end
end
`;
const drawing = (calls: number, body: string): string => `${COMMON}${SCENE}
function BOOT() words(0x4000, 0x4000) words(0x8000, 32640) end
function TIC() for i = 1, ${calls} do scene() ${body} end end
`;

export const CARDS: [name: string, program: string][] = [
  ['rect, rectb, pix and line', drawing(60, `
    rect(p(-40, 240), p(-40, 140), n(-5, 90), n(-5, 60), color())
    rectb(p(-40, 240), p(-40, 140), n(-5, 90), n(-5, 60), color())
    for i = 1, 20 do pix(p(-10, 250), p(-10, 146), color()) end
    note(pix(p(-10, 250), p(-10, 146)))
    line(n(-60, 300), n(-60, 200), n(-60, 300), n(-60, 200), color())
    line(R(0, 239), R(0, 135), R(0, 239), R(0, 135), color())`)],
  ['rrect and rrectb', drawing(16, `
    rrect(n(-20, 240), n(-20, 140), n(-3, 90), n(-3, 60), color(), n(-2, 30), R() * 9)
    rrectb(n(-20, 240), n(-20, 140), n(-3, 90), n(-3, 60), color(), n(-2, 30), R() * 9)
    rrect(R(0, 200), R(0, 100), R(1, 90), R(1, 60), color())
    rrectb(R(0, 200), R(0, 100), R(1, 90), R(1, 60), color(), R(1, 20))`)],
  ['circ, circb, elli and ellib', drawing(30, `
    circ(n(-20, 260), n(-20, 150), n(-1, 40), color())
    circb(n(-20, 260), n(-20, 150), n(-1, 40), color())
    elli(n(-20, 260), n(-20, 150), n(-1, 60), n(-1, 40), color())
    ellib(n(-20, 260), n(-20, 150), n(-1, 60), n(-1, 40), color())`)],
  ['tri, trib and paint', drawing(12, `
    tri(n(-60, 300), n(-60, 200), n(-60, 300), n(-60, 200), n(-60, 300), n(-60, 200), color())
    tri(R() * 240, R() * 136, R() * 240, R() * 136, R() * 240, R() * 136, color())
    trib(n(-60, 300), n(-60, 200), n(-60, 300), n(-60, 200), n(-60, 300), n(-60, 200), color())
    if R(2) == 1 then paint(n(0, 240), n(0, 136), color(), color()) else paint(R(0, 239), R(0, 135), color()) end`)],
  ['ttri', drawing(20, `
    ttri(n(-30, 270), n(-30, 170), n(-30, 270), n(-30, 170), n(-30, 270), n(-30, 170), n(0, 128), n(0, 128), n(0, 128), n(0, 128), n(0, 128), n(0, 128), pick(0, 1, 2, 3, true, false, nil), clear())
    ttri(R() * 240, R() * 136, R() * 240, R() * 136, R() * 240, R() * 136, R() * 128, R() * 256, R() * 128, R() * 256, R() * 128, R() * 256, R(0, 2), clear(), R() * 4, R() * 4, R() * 4 + 0.1)
    ttri(R() * 240, R() * 136, R() * 240, R() * 136, R() * 240, R() * 136, R(0, 1900), R(0, 1000), R(0, 1900), R(0, 1000), R(0, 1900), R(0, 1000), 1)`)],
  ['textri', drawing(20, `
    textri(n(-30, 270), n(-30, 170), n(-30, 270), n(-30, 170), n(-30, 270), n(-30, 170), R(0, 128), R(0, 128), R(0, 128), R(0, 128), R(0, 128), R(0, 128), pick(true, false, nil), clear())
    textri(R(0, 240), R(0, 136), R(0, 240), R(0, 136), R(0, 240), R(0, 136), R() * 128, R() * 256, R() * 128, R() * 256, R() * 128, R() * 256, R(2) == 1)`)],
  ['spr', drawing(60, `
    spr(n(-2, 1100), p(-20, 250), p(-20, 140))
    spr(n(0, 1100), n(-20, 250), n(-20, 140), clear(), R(-1, 4), n(0, 4), n(0, 4), n(-1, 5), n(-1, 4))
    spr(R(0, 511), R(-10, 240), R(-10, 136), R(0, 15), 1, R(0, 3), R(0, 3))
    if R(10) == 1 then spr() spr(R(511)) end`)],
  ['map', drawing(4, `
    map()
    map(n(-250, 250), n(-140, 140), n(-1, 32), n(-1, 18), n(-20, 200), n(-20, 100), clear(), R(-1, 3))
    map(n(0, 230), n(0, 130), n(0, 9), n(0, 9), n(0, 200), n(0, 100), clear(), 1, function(t, x, y)
      if R(4) == 1 then return end
      if R(50) == 1 then return t + 0.5, tostring(x % 4), 1 end
      return (t + x) & 255, x, y
    end)`)],
  ['print and font', drawing(12, `
    local text = pick('Hello, world!', 'two\\nlines', '', 'gjpqy |_~\\1\\127\\128\\255', 12345, 0.1, true, 'a\\nbb\\nccc', '1e5')
    note(print(text, p(-20, 220), p(-20, 130), color(), pick(true, false, nil), R(-1, 4), pick(true, false)))
    note(font(text, n(-20, 220), n(-20, 130), color(), n(0, 12), n(0, 12), pick(true, false), R(-1, 3), pick(true, false)))
    note(print(text), print(text, 5), print(text, R(200), R(100)))
    note(font(text, R(200), R(100)))
    if R(9) == 1 then poke(0x14604 + R(0, 2047), R(0, 255)) end`)],
  ['peek, poke, memcpy, memset, mget, mset, fget, fset, pmem and sync', `${COMMON}
function BOOT() words(0x4000, 0xC000 - 128) for i = 0, 255 do pmem(i, R(0, 1 << 31)) end end
function TIC()
  for i = 1, 60 do
    local bits = pick(1, 2, 4, 8, 3)
    poke(n(0x4000, 0x7FFF), n(0, 255))
    poke(R(0, 0x17000 * 8 // bits), R(0, 255), bits)
    poke1(R(0, 0x7F00 * 8), R(0, 3)) poke2(R(0, 0x7F00 * 4), R(0, 9)) poke4(R(0, 0x7F00 * 2), n(0, 20))
    note(peek(n(-10, 100000)), peek(R(0, 800000), bits), peek1(R(0, 800000)), peek2(R(0, 400000)), peek4(n(0, 200000)))
    mset(n(-3, 243), n(-3, 139), n(0, 255))
    note(mget(n(-3, 243), n(-3, 139)))
    fset(R(0, 511), R(0, 8), pick(true, false, nil)) note(fget(R(0, 511), R(0, 8)))
    note(pmem(R(0, 255)), pmem(R(0, 255), pick(R(0, 1 << 33), -1, 2.0, 2.5, '9', nil)))
  end
  memcpy(n(-3, 0xFF00), n(-3, 0xFF00), n(-3, 600))
  local at = R(0, 0xF000) memcpy(at, at + R(-70, 70), R(0, 900))
  memset(n(-3, 0xF000), n(0, 255), n(-3, 300))
  memcpy(R(0, 98304), R(0, 98304), R(0, 30000)) if R(5) == 1 then noise(0xFF80, 32) end
  local k = R(8)
  if k < 4 then sync(R(0, 255), R(0, 7), R(2) == 1) elseif k == 4 then sync() elseif k == 5 then sync(1 << R(0, 9), R(0, 1)) sync(0, 1) end
  if R(20) == 1 then vbank(R(0, 1)) end
end
`],
  ['btn, btnp, btnr, key, keyp, keyr and mouse', `${COMMON}
function TIC()
  cls(R(0, 15))
  note(btn(), btnp(), btnr(), key(), keyp(), keyr(), mouse())
  for i = -1, 33 do note(btn(i), btnp(i), btnr(i), btnp(i, R(-1, 9), R(-1, 5)), btnp(i, 5, 0)) end
  for i = 0, 94 do note(key(i), keyp(i), keyr(i), keyp(i, R(-1, 9), R(-1, 5))) end
  if R(9) == 1 then poke(0xFF80 + R(0, 11), R(0, 255)) end
  if R(40) == 1 then poke(0x3FFB, R(0, 3)) end
end
`],
  ['wrong calls', `${COMMON}
local NAMES = {'cls', 'pix', 'line', 'rect', 'rectb', 'rrect', 'rrectb', 'circ', 'circb', 'elli', 'ellib', 'tri', 'trib', 'ttri', 'textri', 'paint', 'spr', 'map', 'clip',
  'btn', 'btnp', 'btnr', 'key', 'keyp', 'keyr', 'mouse', 'peek', 'poke', 'peek1', 'poke1', 'peek2', 'poke2', 'peek4', 'poke4', 'memcpy', 'memset', 'mget', 'mset', 'fget', 'fset',
  'pmem', 'sfx', 'music', 'sync', 'vbank', 'print', 'trace', 'font', 'fft', 'ffts', 'fftr', 'fftrs', 'vqt', 'vqts', 'vqtr', 'vqtrs', 'vqtw', 'vqtsw', 'vqtrw', 'vqtrsw', 'dofile', 'loadfile'}
function BOOT() words(0x4000, 0x4000) end
function TIC()
  for i = 1, 40 do
    local name = NAMES[R(#NAMES)]
    -- Without an error these would read or write outside memory in TIC-80 itself.
    if name == 'fget' or name == 'fset' then try(_G[name]) try(_G[name], R(0, 511)) try(_G[name], R(0, 511), R(0, 9), anything())
    elseif name == 'sfx' then try(sfx) try(sfx, 64) try(sfx, R(0, 63), 'D#', 3) try(sfx, R(0, 63), 2.5) try(sfx, R(0, 63), 9, 9, 4)
    elseif name == 'ttri' or name == 'textri' then try(_G[name], some(R(0, 11)))
    elseif name == 'font' then try(font, pick('some text', 5, true), some(R(0, 8)))
    else try(_G[name], some(R(0, 9))) end
  end
  clip()
end
`],
  ['what a program finds', `${COMMON}
local seen = {}
local function names(t, path)
  if seen[t] then return end
  seen[t] = true
  local list = {}
  for k in pairs(t) do list[#list + 1] = tostring(k) end
  table.sort(list)
  for _, k in ipairs(list) do
    note(path .. k, type(t[k]), math.type(t[k]))
    if type(t[k]) == 'table' then names(t[k], path .. k .. '.') elseif type(t[k]) ~= 'function' then note(t[k]) end
  end
end
names(_G, '')
names(getmetatable(''), 'string:')
function TIC() end
`],
  ['sfx, noise as its samples', `${COMMON}
function BOOT() noise(0xFFE4, 256) for i = 0, 3 do poke(0xFFE4 + R(0, 15) * 16 + i, 0) end noise(0x100E4, 64 * 66) end
function TIC()
  if R(3) == 1 then sfx(R(-1, 63), pick(R(0, 95), 'C-4', 'F#7', 'B-8', nil, 'xyz'), R(-1, 40), R(0, 3), pick(R(0, 15), {9, 4}, 15, 3), R(-4, 3)) end
  if R(9) == 1 then sfx(R(0, 63)) end
  if R(9) == 1 then sfx(R(0, 63), R(0, 95), R(1, 30)) end
  if R(30) == 1 then sfx(-1) end
  if R(9) == 1 then poke(0x100E4 + R(0, 64 * 66 - 1), R(0, 255)) end
  for i = 0xFF8C, 0xFF9B do note(peek(i)) end
end
`],
  ['music, noise as its tracks', `${COMMON}
local function tracks()
  noise(0x13E64, 8 * 51)
  for t = 0, 7 do
    local a = 0x13E64 + t * 51
    for i = 0, 47 do poke(a + i, R(0, 255) & R(0, 255)) end
    poke(a + 48, R(-90, 90)) poke(a + 49, R(0, 50)) poke(a + 50, R(-5, 5))
  end
end
function BOOT() noise(0xFFE4, 256) noise(0x100E4, 64 * 66) noise(0x11164, 11520) tracks() end
local t = 0
function TIC()
  if t % 60 == 0 then music(R(0, 7), R(-1, 15), R(-1, 40), pick(true, false, nil), pick(true, false), pick(-1, R(100, 250)), pick(-1, R(1, 8))) end
  if R(100) == 1 then pick(music, function() music(R(0, 7)) end)() end
  if R(9) == 1 then sfx(R(0, 63), R(0, 95), R(1, 30), R(0, 3)) end
  t = t + 1
end
`],
  ['BDR, SCN, OVR, vbank and reset', `${COMMON}
local t = 0
function BOOT() words(0x4000, 0x4000) words(0x8000, 32640) end
function TIC()
  t = t + 1
  map(t, t // 2)
  if t == 25 then vbank(1) cls(3) circ(120, 60, 50, 5) poke(0x3FF8, 3) vbank(0) end
  if t == 40 then scanline = function(row) poke(0x3FFA, row // 9) end end
  if t == 50 then OVR = function() print('over ' .. t, t, 20, 4, false, 2) poke(0x3FFB, R(0, 9)) end end
  if t == 75 then SCN, BDR = nil, nil end
  if t == 90 then _G.changed = true string.rep = nil reset() end
  note(tostring(changed), type(string.rep))
end
function BDR(row) poke(0x3FF8, row // 9) vbank(1) poke(0x3FF9, row) vbank(0) end
function SCN(row) poke(0x3FC0 + row % 48, row) poke(0x3FF9, 20 * math.sin((row + t) / 9)) end
`],
];

// The colours that TIC-80 gives a new cartridge. A program's text without colours has only black.
export const COLOURS = '\n-- <PALETTE>\n-- 000:1a1c2c5d275db13e53ef7d57ffcd75a7f07038b76425717929366f3b5dc941a6f673eff7f4f4f494b0c2566c86333c57\n-- </PALETTE>\n';
export const card = (k: number): string => `-- script: lua\nlocal SEED = ${k + 1}\n${CARDS[k][1]}${COLOURS}`;
