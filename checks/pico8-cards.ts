// Programs of this project's for PICO-8 that use its functions with pseudo-random arguments, for checks/pico8-zepto8.ts. They leave out
// what zepto8 does in another way than PICO-8: slanting lines, ovals, sprites drawn larger or smaller, pixels outside the map, what
// `print` returns, powers, and patterns on sprites. checks/pico8-recordings.ts has these.

// What every card begins with: numbers, arguments of all kinds, and memory filled with noise.
const COMMON = `
function r(a, b) return a + flr(rnd(b - a + 1)) end
function pick(...)
  local t = pack(...)
  return t[r(1, t.n)]
end
-- a whole number in a range, now and then with a fraction, as a string, or none.
function n(a, b)
  local k = r(1, 40)
  if (k < 28) return r(a, b)
  if (k < 37) return a + rnd(b - a)
  if (k == 37) return tostr(r(a, b))
  if (k == 38) return pick('0x10', ' 7 ', '3.5', 'none', '')
  if (k == 39) return pick(true, false)
  return r(a, b) + 0.5
end
-- the same for a place, which may be far off the picture.
function p(a, b)
  if (r(1, 60) == 1) return pick(32767, -32768, 20000, -8000.5)
  return n(a, b)
end
function col()
  if (r(1, 8) == 1) return n(0, 500)
  return r(0, 15)
end
function noise(from, bytes)
  for i = 0, min(bytes, 0x800) - 4, 4 do poke4(from + i, rnd(-1)) end
  for i = 0x800, bytes - 1, 0x800 do memcpy(from + i, from + i - 0x7f8, min(bytes - i, 0x7f8)) end
end
-- what a call gives goes into a sum that the program shows in memory.
local sum = 0
function note(...)
  local t = pack(...)
  for i = 1, t.n do
    local v = t[i]
    local s = type(v) == 'number' and tostr(v, 1) or tostr(v)
    for j = 1, #s do sum = rotl(sum, 5) * 0x0.0021 ^^ sum ^^ ord(s, j) end
  end
  poke4(0x4300, sum)
end
srand(SEED)
`;
// How the state of the picture changes between the calls of a drawing card.
const SCENE = `
function scene()
  local k = r(1, 40)
  if (k == 1) clip(n(-30, 140), n(-30, 140), r(31, 160), r(31, 160))
  if (k == 2) clip(r(0, 60), r(0, 60), r(10, 128), r(10, 128), pick(true, false))
  if (k == 3 or k == 4) clip()
  if (k == 5) camera(n(-40, 40), n(-40, 40))
  if (k == 6) camera()
  if (k == 7) fillp(rnd(-1) & 0xffff.8)
  if (k == 8) fillp(pick(0x5a5a, 0x5a5a.8, 0x33cc, 0xf0f0.8))
  if (k == 9 or k == 10) fillp()
  if (k == 11) pal(r(0, 15), r(0, 15))
  if (k == 12) palt(r(0, 15), pick(true, false))
  if (k == 13) pal()
  if (k == 14) poke(0x5f5e, rnd(256))
  if (k > 14 and k < 18) poke(0x5f5e, 0xff)
  if (k == 18) poke(0x5f34, r(0, 1))
  if (k == 19) color(r(0, 255))
  if (k == 20) cls(col())
  if (k == 21) poke(0x5f54, pick(0, 0x60))
  if (k == 22) poke(0x5f54, 0)
end
`;
const drawing = (calls: number, body: string, start = ''): string => `${COMMON}${SCENE}
noise(0, 0x3100)
noise(0x6000, 0x2000)
${start}
function _draw() for i = 1, ${calls} do scene() ${body} end end
`;

export const CARDS: [name: string, program: string][] = [
  ['pset, pget, rect, rectfill and line', drawing(12, `
    rect(p(-20, 140), p(-20, 140), p(-20, 140), p(-20, 140), col())
    rectfill(p(-20, 140), p(-20, 140), p(-20, 140), p(-20, 140), col())
    rectfill(r(0, 127), r(0, 127), r(0, 127), r(0, 127), pick(8, 0x18, 0x1008.5a5a, 0x110c.33cc))
    for j = 1, 8 do pset(p(-9, 137), p(-9, 137), col()) end
    note(pget(p(-9, 137), p(-9, 137)))
    local x, y = p(-40, 170), p(-40, 170)
    line(x, y, x, p(-40, 170), col())
    line(x, y, p(-40, 170), y)
    line(n(0, 127), y)
    if (r(1, 9) == 1) line(col())
    if (r(1, 9) == 1) line()
    rect(r(0, 127), r(0, 127), r(0, 127), r(0, 127))`)],
  ['circ and circfill', drawing(9, `
    circ(n(-20, 140), n(-20, 140), n(-2, 50), col())
    circfill(n(-20, 140), n(-20, 140), n(-2, 40), col())
    circfill(r(0, 127), r(0, 127))
    circ(r(0, 127), r(0, 127))`)],
  ['spr and sspr', drawing(16, `
    spr(n(-3, 260), p(-20, 140), p(-20, 140))
    spr(r(0, 255), r(-9, 130), r(-9, 130), n(0, 3), n(0, 3), pick(true, false), pick(true, false, nil))
    local w, h = r(1, 40), r(1, 40)
    sspr(r(0, 88), r(0, 88), w, h, n(-20, 140), n(-20, 140))
    sspr(r(0, 88), r(0, 88), w, h, r(-20, 120), r(-20, 120), w, h, pick(true, false), pick(true, false))
    note(sget(p(-3, 130), p(-3, 130)))
    sset(p(-3, 130), p(-3, 130), col())
    if (r(1, 5) == 1) sset(r(0, 127), r(0, 127))`)],
  ['map, mget and mset', drawing(3, `
    if (i == 1) map()
    map(n(-9, 130), n(-9, 70), n(-20, 100), n(-20, 100), n(-1, 14), n(-1, 14), pick(nil, 0, 1, 0x80, 255))
    map(r(0, 127), r(0, 31), r(0, 100), r(0, 100), r(1, 8), r(1, 8))
    for j = 1, 20 do
      note(mget(p(-3, 130), p(-3, 70)))
      mset(p(-3, 130), p(-3, 70), n(0, 255))
    end
    if (r(1, 6) == 1) poke(0x5f56, pick(0x20, 0x10, 0x80, 0xa0, 0x90)) poke(0x5f57, pick(0, 128, 64, 33, 255))
    if (r(1, 6) == 1) poke(0x5f56, 0x20) poke(0x5f57, 128)`, 'noise(0x8000, 0x4000)')],
  ['tline', drawing(12, `
    if (r(1, 6) == 1) poke(0x5f38, pick(1, 4, 8, 16), pick(1, 4, 32), rnd(64), rnd(32))
    if (r(1, 6) == 1) poke(0x5f38, 0, 0, 0, 0)
    local y = r(-20, 140)
    tline(r(-9, 60), y, r(60, 118), y, rnd(60), rnd(30))
    tline(y, r(-9, 60), y, r(60, 118), rnd(60), rnd(30), rnd(0.5), rnd(0.25))
    tline(0, y, 127, y, rnd(60), rnd(30), rnd(0.5), rnd(0.25), pick(0, 1, 4, 0xff))`)],
  ['print', drawing(5, `
    print(pick('a line', 'two\\nlines', 'x\\ty\\tz', 'back\\b\\bspace', 'over\\rwrite', '▒★🅾️❎⬅️あイ', '\\0hidden', 'cut\\0here', 12.5, true, 'µ\\\\"'), p(-20, 130), p(-20, 130), col())
    print(tostr(rnd(-1), 1), r(0, 100), r(0, 120))
    print(r(0, 32767))
    if (r(1, 3) == 1) print(tostr(rnd(9)), col())
    if (r(1, 6) == 1) cursor(n(0, 127), n(0, 127), col())
    if (r(1, 9) == 1) note(cursor())
    print()`)],
  ['the commands in a text', drawing(4, `
    local s = ''
    for j = 1, r(1, 12) do
      local a, b, c = chr(r(48, 57)), pick('0', '4', '8', 'c', 'g', 'k', 'o'), pick('w', 't', '=', 'p', 'i', 'b', '#')
      s ..= pick('ab', 'wörd', ' ', '웃', '9', '\\n', '\\t', '\\b', '\\r', '\\*' .. a .. 'x', '\\#' .. b, '\\-' .. b, '\\|' .. b, '\\+' .. b .. a, 'o\\v' .. b .. 'o', '\\f' .. b,
        '\\^' .. c, '\\^-' .. c, '\\^' .. c .. c, '\\^g', '\\^h', '\\^j' .. a .. a, '\\^s' .. a, '\\^x' .. a, '\\^y' .. a, '\\14', '\\15')
    end
    print(s, r(-9, 100), r(-9, 120), r(0, 15))
    if (r(1, 3) == 1 and max(@0x5f26, @0x5f27) < 100) print(s)
    if (r(1, 7) == 1) poke(0x5f58, rnd(256)) poke(0x5f59, r(0, 9) | r(0, 9) << 4) poke(0x5f5a, r(0, 9)) poke(0x5f5b, pick(0, 0x11, 0x32))
    if (r(1, 5) == 1) poke(0x5f58, 0, 0, 0, 0)
    if (r(1, 9) == 1) poke(0x5f36, pick(0, 0x40, 0x80, 0xc0, 4))
    if (r(1, 9) == 1) cls()`, 'noise(0x5600, 0x800) poke(0x5600, 6, 9, 8, 1, 2, 0)')],
  ['the state of the picture', `${COMMON}
noise(0x6000, 0x2000)
function _draw()
  for i = 1, 12 do
    local f = pick(color, cursor, camera, clip, pal, palt)
    if (r(1, 4) == 1) note(fillp(rnd(-1) & 0xffff.8))
    if (r(1, 9) == 1) note(fillp())
    note(f(n(-20, 300), n(-20, 300), n(-20, 300), n(-20, 300)))
    if (r(1, 3) == 1) note(f(n(0, 15), n(0, 15)))
    if (r(1, 3) == 1) note(f(n(0, 15)))
    if (r(1, 3) == 1) note(f())
    if (r(1, 4) == 1) pal(r(0, 15), rnd(256) & 0x8f, r(0, 2))
    if (r(1, 9) == 1) pal({r(0, 15), r(0, 15), [0] = r(128, 143), [9] = 3}, r(0, 1))
    if (r(1, 9) == 1) palt(rnd(-1))
    pset(r(0, 127), r(0, 127), col())
  end
end`],
  ['how the picture is shown', `${COMMON}
noise(0x6000, 0x2000)
local t = 0
function _draw()
  for i = 0, 15 do poke(0x5f10 + i, pick(i, rnd(256) & 0x8f)) end
  if (t % 4 == 0) poke(0x5f2c, pick(0, 1, 2, 3, 5, 6, 7, 129, 130, 131, 132, 133, 134, 135, r(0, 255)))
  if (t % 5 == 0) poke(0x5f5f, pick(0, 0x10, 0x30 + r(0, 15), r(0, 255)))
  if (t % 3 == 0) for i = 0, 28, 4 do poke4(0x5f60 + i, i < 16 and rnd(-1) & 0x8f8f.8f8f or rnd(-1)) end
  if (t % 7 == 0) poke(0x5f55, pick(0, 0x60)) rectfill(r(0, 127), r(0, 127), r(0, 127), r(0, 127), 7)
  t += 1
end`],
  ['memory', `${COMMON}
noise(0, 0x5e00)
noise(0x8000, 0x7ff0)
function a()
  local v = pick(r(0, 0x5dff), r(0x6000, 0x7fff), -r(1, 32768), r(0x5e00, 0x5ea0), rnd(0x4000))
  return v
end
function _draw()
  for i = 1, 6 do
    note(peek(a()), peek(a(), n(0, 20)), peek2(a()), peek2(a(), n(-1, 9)), peek4(a()), peek4(a(), n(0, 40)))
    local q = r(0x2000, 0x5dff)
    note(@q, %q, $q)
    poke(a(), n(-300, 300)) poke(a()) poke(a(), 1, 2, 3, n(0, 9), 5)
    poke2(a(), rnd(-1)) poke2(a(), r(0, 999), 7) poke4(a(), rnd(-1)) poke4(a(), rnd(-1), 5.5, rnd(9))
    memset(a(), n(-9, 300), n(-5, 90))
    memcpy(r(0x6000, 0x7000), r(0, 0x5000), n(-9, 900))
    local d = r(0x6000, 0x7800)
    memcpy(d + r(-90, 90), d, r(0, 300))
    if (r(1, 6) == 1) reload(r(0, 0x3000), r(0, 0x3f00), n(1, 900))
    if (r(1, 8) == 1) cstore(r(0, 0x3000), r(0, 0x4000), n(1, 900))
    if (r(1, 12) == 1) poke(0x5f54, pick(0, 0x60)) poke(0x5f55, pick(0, 0x60))
    if (r(1, 40) == 1) reload()
  end
  pal() poke(0x5f2c, 0) poke(0x5f5f, 0)
end`],
  ['buttons, flags and kept numbers', `${COMMON}
note(cartdata('ugm_check'))
function _update60()
  note(btn(), btnp())
  for i = 1, 8 do
    note(btn(r(0, 6)), btnp(r(0, 6)), btn(r(-1, 8), r(-1, 8)), btnp(n(0, 6), n(0, 2)))
    note(fget(n(-3, 260)), fget(n(0, 255), n(-1, 9)), fget())
    fset(n(-3, 260), n(0, 255)) fset(n(0, 255), n(-1, 9), pick(true, false, nil))
    dset(n(-3, 70), rnd(-1)) note(dget(n(-3, 70)))
  end
  if (r(1, 20) == 1) poke(0x5f5c, pick(0, 3, 9, 255), pick(0, 1, 2))
  note(time(), t(), stat(5), stat(16), stat(24), stat(32))
end`],
  ['random numbers and the order of the frames', `${COMMON}
local s = ''
function _init() s ..= 'i' note(t()) flip() note(t()) flip() note(t()) end
function _update() s ..= 'u' note(t()) if (r(1, 9) == 1) flip() end
function _draw()
  cls()
  s ..= 'd'
  s = sub(s, -30)
  print(s) print(t())
  note(rnd(), rnd(0), rnd(-1), rnd(n(0, 99)), rnd({1, 'x', 3}), rnd(split 'a,b,c'))
  if (r(1, 9) == 1) srand(rnd(-1))
  if (r(1, 9) == 1) srand(n(0, 9))
  if (r(1, 9) == 1) flip()
  local c = cocreate(function(a) for i = 1, 3 do a = yield(a + i) end end)
  note(coresume(c, 2)) note(coresume(c, 3)) note(costatus(c))
end`],
];

// Card k as the text of a cartridge.
export const card = (k: number): string => `pico-8 cartridge // http://www.pico-8.com
version 41
__lua__
${CARDS[k][1].replace('SEED', String(k + 1)).trim()}
`;
