// Programs of UGM's own for LÖVE, for checks/love.ts. BEFORE goes before each of ANSWERS and MESSAGES, which print; SCENES draw.

export const BEFORE = String.raw`local function text(v)
  if type(v) == 'number' then if v ~= v then return 'nan' end if v == math.floor(v) and math.abs(v) < 2^53 then return ('%d'):format(v) end return ('%.6g'):format(v) end
  if type(v) == 'string' then return #v > 200 and #v .. ' ' .. love.data.encode('string', 'hex', love.data.hash('md5', v)) or ('%q'):format(v) end
  if type(v) == 'userdata' then return v.type and v:type() or 'userdata' end
  if type(v) == 'table' then
    local names, out = {}, {}
    for k in pairs(v) do names[#names + 1] = k end
    table.sort(names, function(a, b) if type(a) == type(b) then return a < b end return type(a) == 'number' end)
    for i, k in ipairs(names) do out[i] = (type(k) == 'number' and '' or tostring(k) .. '=') .. text(v[k]) end
    return '{' .. table.concat(out, ' ') .. '}'
  end
  return type(v) == 'function' and 'function' or tostring(v)
end
local function show(...) local t = {} for i = 1, select('#', ...) do t[i] = text((select(i, ...))) end print(table.concat(t, ' ')) end
local function try(f, ...) show(pcall(f, ...)) end`;

export const ANSWERS: Record<string, string> = {
  maths: String.raw`local m = love.math
m.setRandomSeed(42) for i = 1, 5 do show(m.random(), m.random(100), m.random(-5, 5), m.randomNormal(), m.randomNormal(2, 10)) end
show(m.getRandomSeed()) show(m.getRandomState()) local s = m.getRandomState() local a = m.random() m.setRandomState(s) show(a == m.random())
m.setRandomSeed(1, 2) show(m.getRandomSeed()) show(m.random(2^31)) try(m.random, 5, 1) try(m.setRandomSeed, 'a')
local r = m.newRandomGenerator(7) show(r, r:random(10), r:random(), r:getSeed()) r:setSeed(2^40 + 5) show(r:getSeed()) show(r:randomNormal())
  show(r:getState()) show(m.newRandomGenerator(3, 4):random(1000))
for i = 1, 20 do local x = i * .37 - 3 show(m.noise(x), m.noise(x, 1.5), m.noise(x, x, .3), m.noise(x, 2, .1, x)) end
local t = m.newTransform(10, 20, .5, 2, 3, 4, 5, .1, .2) show(t, t:getMatrix()) show(t:transformPoint(3, 4)) show(t:inverseTransformPoint(3, 4))
  show(t:inverse():getMatrix()) show(t:isAffine2DTransform())
local u = t:clone():translate(1, 2):rotate(.3):scale(2):shear(.1, 0) show(u:getMatrix()) show((t * u):getMatrix()) t:apply(u) show(t:getMatrix())
  show(t:reset():getMatrix())
show(m.newTransform():setMatrix(1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16):getMatrix())
  show(m.newTransform():setMatrix('column',1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16):getMatrix())
show(m.triangulate(0, 0, 10, 0, 10, 10, 5, 3, 0, 10)) show(m.triangulate({0, 0, 40, 10, 30, 30, 20, 12, 5, 20})) try(m.triangulate, 0, 0, 1, 1)
  try(m.triangulate, 0, 0, 10, 10, 0, 10, 10, 0)
show(m.isConvex(0, 0, 10, 0, 10, 10, 0, 10), m.isConvex(0, 0, 10, 0, 5, 3, 0, 10)) show(m.gammaToLinear(.5, .2, .8, .3))
  show(m.linearToGamma(.5, .2, .8, .3)) show(m.gammaToLinear({.1, .2, .3})) show(m.gammaToLinear(.01), m.linearToGamma(.001))
show(m.colorToBytes(.5, 1, 0, .25)) show(m.colorFromBytes(127, 255, 0, 3)) show(m.colorToBytes(2, -1, .1))
local c = m.newBezierCurve(0, 0, 10, 20, 30, -10, 40, 5) show(c, c:getDegree(), c:getControlPointCount()) show(c:getControlPoint(2))
  show(c:getControlPoint(-1))
for i = 0, 4 do show(c:evaluate(i / 4)) end show(c:render(2)) show(c:renderSegment(.2, .6, 2)) show(c:getDerivative():evaluate(.5))
  show(c:getSegment(.25, .75):evaluate(.5))
c:setControlPoint(1, 5, 5) c:insertControlPoint(7, 7, 2) c:removeControlPoint(-1) c:translate(1, 2) c:rotate(.5) c:scale(2, 1, 1)
  for i = 1, c:getControlPointCount() do show(c:getControlPoint(i)) end try(c.evaluate, c, 2) try(c.getControlPoint, c, 9)`,
  data: String.raw`local d = love.data
for _, k in ipairs{'md5', 'sha1', 'sha224', 'sha256', 'sha384', 'sha512'} do for _, s in ipairs{'', 'abc', ('LÖVE '):rep(50)} do
  show(k, d.encode('string', 'hex', d.hash(k, s))) end end
for i = 0, 7 do local s = ('any carnal \0\255'):sub(1, 6 + i) local e = d.encode('string', 'base64', s)
  show(e, d.decode('string', 'base64', e) == s, d.encode('string', 'hex', s), d.decode('string', 'hex', d.encode('string', 'hex', s)) == s) end
show(d.encode('string', 'base64', ('x'):rep(100), 20)) show(d.decode('string', 'base64', 'aGk\nh aGk=')) try(d.encode, 'string', 'none', 'x')
  try(d.hash, 'md6', 'x')
for _, f in ipairs{'lz4', 'zlib', 'gzip'} do local s = ('abcdefgh'):rep(500) local c = d.compress('string', f, s)
  show(f, type(c), d.decompress('string', f, c) == s) local o = d.compress('data', f, s) show(o, o:getFormat(), d.decompress('string', o) == s) end
show(d.decompress('string', 'zlib', d.decode('string', 'base64', 'eJzLSM3JyVfIAJNpRfm5CiUZqQr5QKJIoTgzBchMA0oWpQIAIG8OPg==')))
  try(d.decompress, 'string', 'zlib', 'not packed')
show(d.pack('string', '>I2 i4 z s1 d f <I3', 258, -5, 'text', 'four', 1.5, .25, 66051))
  show(d.unpack('>I2 i4 z s1 d', d.pack('string', '>I2 i4 z s1 d', 258, -5, 'text', 'four', 1.5)))
  show(d.getPackedSize('i4 i8 b'), d.getPackedSize('!8 b i8'))
local b = d.newByteData('hello\0world') show(b, b:getSize(), b:getString()) show(d.newByteData(5):getString())
  show(d.newDataView(b, 2, 4):getString(), b:clone():getString()) try(d.newDataView, b, 9, 9) try(d.newByteData, -1)`,
  files: String.raw`local f = love.filesystem
f.setIdentity('answers') show(f.getIdentity()) for _, n in ipairs(f.getDirectoryItems('')) do if n ~= 'main.lua' then f.remove(n) end end
show(f.write('a.txt', 'one\ntwo\r\nthree')) show(f.append('a.txt', '\nfour')) show(f.read('a.txt')) show(f.read('a.txt', 5))
  show(f.read('data', 'a.txt', 3)) show(f.read('none.txt')) show(f.write('no/where.txt', 'x'))
for l in f.lines('a.txt') do show(l) end show(f.createDirectory('d/e'), f.write('d/e/f.txt', 'x'), f.write('d/g', '')) show(f.getDirectoryItems('d'))
  show(f.getDirectoryItems('nothing'))
  show(f.getInfo('d').type, f.getInfo('a.txt').type, f.getInfo('a.txt').size, f.getInfo('zzz'), f.getInfo('a.txt', 'directory'))
  show(f.remove('d'), f.remove('d/g'), f.remove('zzz'))
local h = f.newFile('b.bin') show(h, h:getMode(), h:isOpen(), h:getFilename())
  show(h:open('w'), h:getMode(), h:write('0123456789'), h:tell(), h:seek(3), h:write('abc'), h:flush(), h:close()) show(f.read('b.bin'))
  show(h:open('r'), h:getSize(), h:read(4), h:tell(), h:isEOF(), h:read(), h:isEOF(), h:read(5)) show(h:seek(100), h:tell()) show(h:open('r'))
  show(h:close(), h:close()) show(h:setBuffer('full', 100)) show(h:getBuffer())
show(h:open('a'), h:write('zz'), h:close(), h:read()) show(f.newFile('none', 'r')) local h = f.newFile('b.bin', 'r') show(h:lines()()) h:close()
  try(h.write, h, 'x')
local x = f.newFileData('some text', 'dir/name.tar.gz') show(x, x:getFilename(), x:getExtension(), x:getSize(), x:getString())
  show(f.newFileData('b.bin'):getString()) try(f.newFileData, 'gone') show(f.newFileData('aGk=', 'x', 'base64') and 1)
f.write('m.lua', 'return ...') show(f.load('m.lua')(1, 2)) f.write('bad.lua', 'x = = 1') try(f.load, 'bad.lua') show(f.load('gone.lua'))
  show(require('m')) show((pcall(require, 'gone'))) show(f.getRequirePath()) f.setRequirePath('?.lua;q/?.lua')
  show(f.getRequirePath()) f.setRequirePath('?.lua;?/init.lua')
show(f.isFused(), f.areSymlinksEnabled(), f.getRealDirectory('gone')) show(f.getInfo('a.txt', {}).size)
  for i, l in ipairs{'\\a', '../a', '/a.txt', 'd//e'} do show(l, f.getInfo(l) and f.getInfo(l).type) end`,
  fonts: String.raw`local g = love.graphics
for _, s in ipairs{8, 10, 12, 13.5, 17, 24, 40, 72} do local f = g.newFont(s)
  show(s, f:getHeight(), f:getAscent(), f:getDescent(), f:getBaseline(), f:getLineHeight(), f:getDPIScale(), f:getFilter())
  show(f:getWidth('Hello, World'), f:getWidth('AVAWATo'), f:getWidth('one\nlonger one'), f:getWidth(''), f:getKerning('A', 'V'), f:getKerning('T', 'o'))
  for _, w in ipairs{50, 120, 200.5} do show(f:getWrap('The quick  brown fox\njumps over\tthe lazy dog incomprehensibilities', w)) end end
local f = g.newFont(14) show(f:hasGlyphs('abc'), f:hasGlyphs('a', 233), f:hasGlyphs('\228\184\173'), f:hasGlyphs(65)) f:setLineHeight(1.5)
  show(f:getLineHeight(), f:getHeight()) show(f:getWrap({{1, 0, 0}, 'red words and ', {0, 1, 0}, 'green ones'}, 60)) try(f.getWidth, f, '\255\254')
  try(g.newFont, 'gone.ttf') try(g.newFont, -1) 
for _, h in ipairs{'normal', 'light', 'mono', 'none'} do local r = love.font.newRasterizer(16, h)
  show(h, r, r:getHeight(), r:getAdvance(), r:getAscent(), r:getDescent(), r:getLineHeight(), r:getGlyphCount(), r:hasGlyphs('a'))
  for _, c in ipairs{'a', 'W', 'g', '@', '\195\159', '.', ' ', '%'} do local d = r:getGlyphData(c)
  show(c, d:getWidth(), d:getHeight(), d:getAdvance(), d:getBearing()) show(d:getBoundingBox())
  show(d:getFormat(), d:getGlyph(), d:getGlyphString(), d:getString()) end end
local T = g.newText(f, 'some text') show(T, T:getWidth(), T:getHeight(), T:getDimensions()) show(T:add('more', 10, 20))
  show(T:addf('some words to wrap', 60, 'center', 5, 40)) show(T:getWidth(), T:getHeight(), T:getWidth(1), T:getHeight(3)) T:clear()
  show(T:getDimensions()) T:set({{1, 1, 0}, 'x', 'y'}) show(T:getWidth()) T:setf('one two three', 40, 'left') show(T:getDimensions())
local p = love.image.newImageData(30, 6) p:mapPixel(function(x, y) if x % 7 == 0 then return 1, 0, 1, 1 end return x / 30, y / 6, 0, 1 end)
  local q = g.newImageFont(p, 'abcd') show(q:getWidth('abcd'), q:getHeight(), q:hasGlyphs('abe')) local q = g.newImageFont(p, 'abcd', 3)
  show(q:getWidth('abcd'))`,
  names: String.raw`local g, d = love.graphics, love.data
local i, c = g.newImage(love.image.newImageData(4, 4)), g.newCanvas(4, 4) local s = love.audio.newSource(love.sound.newSoundData(10, 8000, 16, 1))
  local p, m, f, r = g.newParticleSystem(i, 5), g.newMesh(3), love.filesystem.newFile('x'), love.math.newTransform()
try(g.setBlendMode, 'zz') try(g.setBlendMode, 'alpha', 'zz') try(g.setLineStyle, 'zz') try(g.setLineJoin, 'zz') try(g.setDefaultFilter, 'zz')
  try(i.setFilter, i, 'zz') try(i.setWrap, i, 'zz') try(g.rectangle, 'zz', 1, 1, 1, 1) try(g.circle, 'zz', 1, 1, 1)
  try(g.arc, 'fill', 'zz', 1, 1, 1, 1, 1) try(g.printf, 'x', 1, 1, 1, 'zz') try(g.setStencilTest, 'zz', 1) try(g.stencil, function() end, 'zz')
  try(g.setDepthMode, 'zz', true) try(g.setMeshCullMode, 'zz') try(g.setFrontFaceWinding, 'zz') try(g.newCanvas, 5, 5, {format = 'zz'})
  try(g.newMesh, 3, 'zz') try(g.newMesh, 3, 'fan', 'zz') try(g.push, 'zz') try(p.setInsertMode, p, 'zz') try(p.setEmissionArea, p, 'zz', 1, 1)
  try(m.setDrawMode, m, 'zz') try(m.setAttributeEnabled, m, 'zz', true) try(g.newFont, 12, 'zz') try(love.font.newRasterizer, 12, 'zz')
try(d.encode, 'zz', 'hex', 'x') try(d.encode, 'string', 'zz', 'x') try(d.decode, 'string', 'zz', 'x') try(d.compress, 'string', 'zz', 'x')
  try(d.decompress, 'string', 'zz', 'x') try(d.hash, 'zz', 'x') try(love.filesystem.newFile, 'x', 'zz') try(f.open, f, 'zz') try(f.setBuffer, f, 'zz')
  try(love.filesystem.read, 'zz', 'x') try(love.image.newImageData, 4, 4, 'zz') try(love.audio.newSource, 'x.ogg', 'zz') try(s.seek, s, 1, 'zz')
  try(s.tell, s, 'zz') try(s.getDuration, s, 'zz') try(love.audio.setDistanceModel, 'zz') try(love.keyboard.isDown, 'zz')
  try(love.keyboard.isScancodeDown, 'zz') try(love.keyboard.getScancodeFromKey, 'zz') try(love.keyboard.getKeyFromScancode, 'zz')
  try(love.mouse.getSystemCursor, 'zz') try(r.setMatrix, r, 'zz', 1) try(love.window.setFullscreen, true, 'zz') try(love.filesystem.getInfo, 'x', 'zz')
  try(love.thread.newThread, 5) try(love.math.newBezierCurve, 1) try(love.event.push) try(g.setShader, 5) try(g.setFont, i) try(g.setCanvas, 5)
  try(g.draw, 5) try(g.newQuad, 1) try(g.setNewFont, 'zz.ttf') try(g.newSpriteBatch, 5) try(love.sound.newDecoder, 'zz.ogg') try(p.setSizes, p)
  try(p.setSizeVariation, p, 5) try(p.setParticleLifetime, p) try(p.setEmissionRate, p, -1) try(i.replacePixels, i, 5) try(love.data.newByteData, {})
  try(love.graphics.polygon, 'line', 1, 2, 3) try(love.graphics.points) try(love.graphics.translate) try(love.graphics.setColorMask, 1)
  try(love.math.setRandomState, 'q') try(love.timer.sleep) try(love.graphics.newText) try(love.graphics.print, {}, 5)
  try(love.graphics.print, 'a', 'b') try(love.graphics.line, {1, 2, 3}) try(love.graphics.setPointSize) try(love.graphics.setBackgroundColor)
  try(love.graphics.setLineWidth, 'x')`,
  pictures: String.raw`local I = love.image
local d = I.newImageData(17, 9) show(d, d:getDimensions()) show(d:getFormat(), d:getSize()) show(d:getPixel(3, 3)) d:setPixel(3, 3, .1, .5, .9, .3)
  show(d:getPixel(3, 3)) d:setPixel(4, 3, {1, .25, .75}) show(d:getPixel(4, 3)) try(d.getPixel, d, 17, 0)
  try(d.setPixel, d, -1, 0, 1, 1, 1) d:setPixel(5, 5, 2, -1, .5) show(d:getPixel(5, 5))
d:mapPixel(function(x, y, r, g, b, a) return x / 17, y / 9, a, 1 - x / 40 end)
  show(d:getString()) d:mapPixel(function(x, y, r, g, b, a) return b, a, r, g end, 2, 3, 5, 4) show(d:getString()) try(d.mapPixel, d,
  print, 10, 0, 10, 2)
local e = I.newImageData(10, 10) e:paste(d, 2, 3, 1, 1, 6, 5) show(e:getString()) e:paste(d, -3, -2, 0, 0, 20, 20) show(e:getString())
  show(d:clone():getString() == d:getString()) local p = d:encode('png') show(p, p:getFilename()) show(I.newImageData(p):getString() == d:getString())
  show(I.newImageData(d:encode('tga')):getString() == d:getString())
show(I.newImageData(2, 2, 'rgba8', ('abcd'):rep(4)):getPixel(1, 1)) try(I.newImageData, 2, 2, 'rgba8', 'short') try(I.newImageData, 0, 1)
  try(I.newImageData, 'gone.png') try(I.newImageData, love.filesystem.newFileData('not a picture', 'x.png')) show(I.isCompressed(p))`,
  sound: String.raw`local S, A = love.sound, love.audio
local d = S.newSoundData(1000, 22050, 16, 2)
  show(d, d:getSampleCount(), d:getSampleRate(), d:getBitDepth(), d:getChannelCount(), d:getDuration(), d:getSize())
  for i = 0, 999 do d:setSample(i, 1, math.sin(i / 10) * .8) d:setSample(i, 2, i / 1000) end
  show(d:getSample(10, 1), d:getSample(10, 2), d:getSample(21)) show(d:getString()) try(d.getSample, d, 5000) try(d.setSample, d, -1, 0)
  show(d:clone():getString() == d:getString())
local e = S.newSoundData(300, 8000, 8, 1) for i = 0, 299 do e:setSample(i, (i % 50) / 25 - 1) end show(e:getString()) show(e:getSample(7))
  try(S.newSoundData, 0) try(S.newSoundData, 'gone.ogg') try(S.newSoundData, 10, 44100, 12, 1)
local s = A.newSource(e)
  show(s, s:getType(), s:getChannelCount(), s:getDuration(), s:getDuration('samples'), s:getVolume(), s:getPitch(), s:isLooping(), s:isPlaying(), s:getPosition())
  show(s:getVolumeLimits()) show(s:getAttenuationDistances()) show(s:getCone())
  show(s:getRolloff(), s:getVelocity()) s:setVolume(.5) s:setPitch(1.5) s:setLooping(true)
  show(s:getVolume(), s:getPitch(), s:isLooping()) s:seek(100, 'samples') show(s:tell('samples')) try(s.setPitch, s, 0) try(s.setPosition, s, 1, 2, 3)
  show(s:play(), s:isPlaying()) s:pause() show(s:isPlaying()) s:stop() show(s:tell()) show(s:clone():getVolume())
show(A.getVolume(), A.getActiveSourceCount(), A.getDistanceModel(), A.getPosition()) show(A.getOrientation()) A.setVolume(.3)
  show(A.getVolume()) A.setDistanceModel('linear') show(A.getDistanceModel()) try(A.setDistanceModel, 'far') local m = A.newSource(e)
  show(m:getChannelCount()) m:setPosition(1, 2, 3) show(m:getPosition()) try(A.newSource, 'gone.ogg', 'static')
  local q = A.newQueueableSource(8000, 8, 1, 3) show(q:getType(), q:getFreeBufferCount(), q:queue(e), q:getFreeBufferCount()) try(q.queue, q, d)`,
  state: String.raw`local g = love.graphics
show(g.getDimensions()) show(g.getColor()) show(g.getBackgroundColor()) show(g.getBlendMode())
  show(g.getLineWidth(), g.getLineStyle(), g.getLineJoin(), g.getPointSize()) show(g.getDefaultFilter()) show(g.getColorMask()) show(g.getScissor())
  show(g.getStencilTest()) show(g.getDepthMode()) show(g.getCanvas(), g.getShader(), g.isWireframe(), g.getFrontFaceWinding(), g.getMeshCullMode())
  show(g.isGammaCorrect(), g.isActive(), g.isCreated()) show(g.getStackDepth())
g.setColor(.1, .2, .3) show(g.getColor()) g.setColor({1, 2, 3, .5})
  show(g.getColor()) g.setLineWidth(3) g.setScissor(1, 2, 30, 40) g.push('all') g.setScissor(5, 5, 100, 10)
  show(g.getScissor()) g.intersectScissor(0, 0, 20, 8) show(g.getScissor()) g.setLineWidth(9) show(g.getStackDepth()) g.pop() show(g.getScissor())
  show(g.getLineWidth()) g.reset() show(g.getColor()) try(g.setScissor, 1, 1, -1, 1) try(g.pop) try(g.setBlendMode, 'multiply')
  try(g.setBlendMode, 'none') try(g.setLineStyle, 'wavy') try(g.setColor, 'red')
g.translate(10, 20) g.scale(2) g.rotate(.5) g.shear(.1, .2) show(g.transformPoint(3, 4)) show(g.inverseTransformPoint(3, 4)) g.push() g.origin()
  show(g.transformPoint(3, 4)) g.pop() g.applyTransform(love.math.newTransform(1, 2))
  show(g.transformPoint(0, 0)) g.replaceTransform(love.math.newTransform(5, 6, 0, 2)) show(g.transformPoint(1, 1)) g.origin()
local i = g.newImage(love.image.newImageData(20, 10)) show(i, i:getDimensions()) show(i:getFilter()) show(i:getWrap())
  show(i:getFormat(), i:getMipmapCount(), i:getTextureType(), i:getLayerCount(), i:getDPIScale(), i:getDepth(), i:isReadable(), i:getPixelDimensions()) i:setFilter('nearest', 'linear', 4) i:setWrap('repeat')
  show(i:getFilter()) show(i:getWrap()) try(i.setWrap, i, 'twice') try(i.setFilter, i, 'soft')
local q = g.newQuad(1, 2, 3, 4, 20, 10) show(q, q:getViewport()) show(q:getTextureDimensions()) q:setViewport(5, 6, 7, 8) show(q:getViewport())
  show(g.newQuad(0, 0, 5, 5, i):getTextureDimensions()) show(q:type(), q:typeOf('Object'), q:typeOf('Image'))
local c = g.newCanvas(30, 40) show(c, c:getDimensions()) show(c:getMSAA(), c:getFormat(), c:getMipmapMode(), c:getFilter()) g.setCanvas(c)
  show(g.getCanvas() == c) show(g.getWidth()) g.clear(1, .5, 0, 1) g.setCanvas()
  show(c:newImageData():getPixel(3, 3)) c:renderTo(function() g.points(1.5, 1.5) end) show(c:newImageData():getPixel(1, 1))
  show(c:newImageData(1, 1, 0, 0, 5, 6):getDimensions()) try(g.newCanvas, 0, 5) try(g.setCanvas, i)
local s = g.newSpriteBatch(i, 5) show(s, s:getCount(), s:getBufferSize(), s:add(1, 2), s:add(q, 3, 4), s:getCount(), s:getColor()) s:setColor(1, 0, 0)
  show(s:getColor()) s:set(1, 5, 5) try(s.set, s, 9, 1, 1) s:clear() show(s:getCount(), s:getTexture() == i) for k = 1, 7 do s:add(k, k) end
  show(s:getCount(), s:getBufferSize()) show(s:getDrawRange()) s:setDrawRange(2, 3) show(s:getDrawRange())
local m = g.newMesh({{0, 0, 0, 0, 1, 0, 0}, {10, 0, 1, 0}, {0, 10, 0, 1, 1, 1, 1, .5}}, 'fan')
  show(m, m:getVertexCount(), m:getDrawMode(), m:getVertex(1)) show(m:getVertex(2)) show(m:getVertexFormat()) m:setVertexMap(1, 2, 3, 1)
  show(m:getVertexMap()) show(m:getDrawRange()) m:setDrawRange(1, 2) show(m:getDrawRange()) m:setVertex(1, 5, 6, 7, 8)
  show(m:getVertex(1)) m:setVertexAttribute(1, 1, 9, 9) show(m:getVertexAttribute(1, 1)) show(m:isAttributeEnabled('VertexColor'), m:getTexture())
  local n = g.newMesh({{'VertexPosition', 'float', 2}, {'Extra', 'byte', 4}}, 3, 'triangles') n:setVertex(2, 1, 2, .5, 1, 0, 1) show(n:getVertex(2))
  try(g.newMesh, 0)
local p = g.newParticleSystem(i, 50)
  show(p, p:getBufferSize(), p:getCount(), p:isActive(), p:isStopped(), p:isPaused(), p:getEmissionRate(), p:getEmitterLifetime(), p:getInsertMode(), p:getEmissionArea())
  show(p:getParticleLifetime()) show(p:getSizes()) show(p:getColors())
  show(p:getOffset()) p:setParticleLifetime(1, 2) p:setColors(1, 0, 0, 1, 0, 1, 0, .5) p:setSizes(1, 2, 3) p:setSpin(1, 2) p:setTangentialAcceleration(1)
  show(p:getParticleLifetime()) show(p:getColors()) show(p:getSizes()) show(p:getSpin())
  show(p:getTangentialAcceleration()) p:setEmissionRate(20) p:start() p:update(.5) show(p:getCount(), p:isActive()) p:emit(5)
  show(p:getCount()) p:reset() show(p:getCount()) show(p:clone():getEmissionRate()) p:setQuads(q) show(#p:getQuads()) try(p.setBufferSize, p, 0)`,
  things: String.raw`for _, n in ipairs{'graphics', 'audio', 'data', 'event', 'filesystem', 'font', 'image', 'joystick', 'keyboard', 'math', 'mouse', 'sound', 'system', 'thread', 'timer', 'touch', 'window'} do
  show(n, type(love[n])) end show(love.getVersion())
  show(love.isVersionCompatible('11.4'), love.isVersionCompatible(11, 5), love.isVersionCompatible('0.10.2'), love.hasDeprecationOutput())
local E = love.event E.clear() E.push('mine', 1, 'two', nil, true) E.push('other') for n, a, b, c, d in E.poll() do show(n, a, b, c, d) end
  show(E.poll()()) love.handlers.mine = function(...) show('handled', ...) end
local k = love.keyboard
  show(k.getKeyFromScancode('a'), k.getScancodeFromKey('return'), k.hasKeyRepeat(), k.hasTextInput(), k.isDown('a'), k.isScancodeDown('b'))
  try(k.isDown, 'nokey') k.setKeyRepeat(true) show(k.hasKeyRepeat()) local m = love.mouse
  show(m.isDown(1), m.isVisible(), m.isGrabbed(), m.getRelativeMode(), m.isCursorSupported()) show(m.getSystemCursor('hand'))
  show(love.joystick.getJoystickCount(), love.touch.getTouches())
local w = love.window show(w.getTitle(), w.isOpen(), w.getFullscreen()) w.setTitle('new') show(w.getTitle())
  show(w.toPixels(3), w.fromPixels(4), w.getDPIScale()) show(w.setMode(500, 400, {resizable = true})) local _, _, f = w.getMode()
  show(love.graphics.getDimensions()) show(f.resizable, f.msaa, f.borderless)
local C = love.thread.newChannel() C:push(1) C:push({2, 3, x = 'y'}) C:push('three')
  show(C:getCount(), C:peek(), C:pop(), C:pop(), C:hasRead(1), C:pop(), C:pop()) show(C:push(5), C:clear(), C:getCount())
  show(C:performAtomic(function(c, a) return c:getCount(), a end, 7)) try(C.push, C, print)
  show(love.thread.getChannel('n') == love.thread.getChannel('n'))
local T = love.thread.newThread([[local a, c = ... require('love.timer') 
  c:push(a * 2) c:push(love.getVersion()) c:push(love.thread.getChannel("back"):demand()) error('it ends')]])
  show(T, T:isRunning(), T:getError()) T:start(21, C) show(C:demand()) show(C:demand()) love.thread.getChannel("back"):push("back") T:wait()
  show(C:pop(), T:isRunning(), T:getError())
local o = love.math.newTransform() show(o:type(), o:typeOf('Transform'), o:release(), pcall(o.getMatrix, o)) try(love.graphics.draw)
  try(love.graphics.print) try(love.graphics.rectangle, 'full', 1, 1, 1, 1) try(love.graphics.circle, 'fill')
  try(love.graphics.polygon, 'fill', 1, 2, 3, 4) try(love.graphics.line, 1, 2) try(love.graphics.newImage) try(love.graphics.draw, o)
  show(love.system.getOS() ~= nil, love.system.getPowerInfo() ~= nil, love.system.getProcessorCount() > 0) love.system.setClipboardText('copied')
  show(love.system.getClipboardText())
function love.threaderror() end`,
  messages: String.raw`print(pcall(string.rep)) print(pcall(string.rep, 'x', {})) print(pcall(table.concat, 5)) print(pcall(function() string.rep() end)) print(pcall(function() local s = string.rep s(nil) end))
print(pcall(function() love.graphics.rectangle('zz', 1, 1, 1, 1) end))
print(pcall(function() love.graphics.setColorMask(1) end))
print(pcall(function() love.graphics.draw(nil) end))
print(pcall(function() love.graphics.draw() end))
print(pcall(function() love.graphics.translate(1) end))
print(pcall(function() love.graphics.translate(1, nil) end))
print(pcall(function() local i = love.graphics.newCanvas(5,5) i:setFilter('zz') end))
print(pcall(function() local i = love.graphics.newCanvas(5,5) i:setFilter(nil) end))
print(pcall(function() local i = love.graphics.newCanvas(5,5) i.setFilter(5) end))
print(pcall(function() love.graphics.newFont('zz.ttf') end))
print(pcall(function() love.graphics.newImage('zz.png') end))
print(pcall(function() love.audio.newSource('zz.ogg') end))
print(pcall(function() love.audio.newSource('zz.ogg', 'static') end))
print(pcall(function() love.graphics.newImage(nil) end))
print(pcall(function() love.graphics.setFont(nil) end))
print(pcall(function() return love.graphics.setFont(nil) end))
print(pcall(function() love.graphics.setColor(nil) end))
print(pcall(function() love.graphics.setColor({}) end))
print(pcall(function() love.graphics.setColor(1, nil, 1) end))
print(pcall(function() love.graphics.print(nil) end))
print(pcall(function() love.graphics.print({{1,1,1}}) end))
print(pcall(function() love.graphics.printf('x', 1, 1) end))
print(pcall(function() love.graphics.circle('fill', 1, 1) end))
print(pcall(function() love.graphics.line(1, 2) end))
print(pcall(function() love.graphics.line(1, 2, nil, 4) end))
print(pcall(function() love.graphics.polygon('fill', 1, 2) end))
print(pcall(function() love.graphics.setCanvas(nil) end))
print(pcall(function() love.graphics.pop() end))
print(pcall(function() love.math.random('x') end))
print(pcall(function() love.math.random(1, nil) end))
print(pcall(function() love.filesystem.load('zz') end))
print(pcall(function() love.filesystem.read(nil) end))
print(pcall(function() love.filesystem.read('zz') end))
print(pcall(function() love.filesystem.lines('zz') end))
print(pcall(function() love.window.setMode('x') end))
print(pcall(function() love.audio.play(nil) end))
print(pcall(function() love.timer.sleep('x') end))
print(pcall(function() love.keyboard.isDown(nil) end))
print(pcall(function() love.keyboard.isDown() end))
print(pcall(function() love.graphics.newQuad(1, 1) end))
print(pcall(function() love.graphics.draw(love.graphics.newCanvas(5,5), 'x') end))
print(pcall(function() love.graphics.draw(love.graphics.newCanvas(5,5), nil, nil, nil, 'x') end))
print(pcall(function() love.event.push(nil) end))
print(pcall(function() love.thread.newThread(nil) end))
print(pcall(function() love.math.newRandomGenerator('x') end))
print(pcall(function() love.math.setRandomSeed(nil) end))
print(pcall(function() love.math.triangulate(1, 2) end))
print(pcall(function() love.math.triangulate({1, 2}) end))
print(pcall(function() love.data.decompress('string', 'zlib', 'xx') end))
print(pcall(function() love.image.newImageData('zz') end))
print(pcall(function() love.image.newImageData(0, 5) end))
print(pcall(function() love.image.newImageData(5, 5):getPixel(5, 5) end))
print(pcall(function() love.image.newImageData(5, 5):setPixel(-1, 5, 1, 1, 1, 1) end))
print(pcall(function() love.graphics.newCanvas(5, 5):newImageData(2) end))
print(pcall(function() love.graphics.newMesh({}) end))
print(pcall(function() love.graphics.newSpriteBatch() end))
print(pcall(function() love.graphics.setScissor(1) end))
print(pcall(function() love.graphics.setScissor(1, 1, -1, 1) end))
print(pcall(function() love.graphics.arc('fill', 1, 1, 1) end))
print(pcall(function() love.graphics.setLineWidth() end))
print(pcall(function() love.graphics.newImageFont('zz', 'a') end))
print(pcall(function() love.mouse.setPosition() end))`,
};

export const SCENES: Record<string, string> = {
  shapes: String.raw`local g=love.graphics
function love.draw()
 g.setColor(1,.5,.2) g.rectangle('fill',10.3,12.7,80.5,40.2) g.setColor(.2,.9,.4,.6) g.rectangle('line',50,30,90,50)
 g.setLineWidth(5) g.rectangle('line',160,20,90,50,12,8) g.rectangle('fill',270,20,90,50,12) g.setLineWidth(1)
 g.setColor(.3,.3,1) g.circle('fill',60,150,40) g.circle('line',160,150,40) g.circle('fill',250,150,30,5) g.ellipse('fill',340,150,40,20) g.ellipse('line',440,150,40,20,9)
 g.setColor(1,1,0,.5) g.arc('fill',60,260,40,.3,4) g.arc('line',160,260,40,.3,4) g.arc('line','open',260,260,40,1,5) g.arc('fill','closed',360,260,40,0,2.5) g.arc('line','closed',460,260,40,0,2.5,7)
 g.setColor(1,1,1) g.polygon('fill',20,320,80,330,60,390,30,380) g.polygon('line',120,320,180,330,160,390,130,380) g.polygon('line',{220,320,280,330,260,390})
for i,j in ipairs{'miter','bevel','none'} do g.setLineJoin(j)
  for k,s in ipairs{'smooth','rough'} do g.setLineStyle(s) g.setLineWidth(9) g.line(20+i*110,420+k*70,60+i*110,450+k*70,70+i*110,410+k*70,110+i*110,455+k*70) end end
 g.setLineJoin('miter') g.setLineStyle('smooth') g.setLineWidth(1)
for i=0,12 do g.line(500,500,500+90*math.cos(i/2),500+90*math.sin(i/2)) end
 g.setPointSize(5) g.points(600,20,620,30,640.4,40.7) g.setPointSize(1) g.points({{700,20,1,0,0,1},{710,30,0,1,0,.5}})
 g.push() g.translate(650,300) g.rotate(.4) g.scale(2,1.5) g.shear(.2,0) g.setColor(0,1,1,.7) g.rectangle('fill',-20,-20,40,40) g.rectangle('line',-30,-30,60,60) g.circle('line',0,0,40) g.setLineWidth(3) g.line(-50,0,50,20,60,-20) g.pop()
 g.setScissor(600,420,100,80) g.setColor(1,0,1) g.rectangle('fill',0,0,800,600) g.setScissor() g.setColor(1,1,1)
 g.stencil(function() g.circle('fill',720,520,40) end,'replace',1) g.setStencilTest('greater',0) g.rectangle('fill',680,480,60,60) g.setStencilTest('equal',0) g.setColor(1,0,0) g.rectangle('fill',700,500,70,70) g.setStencilTest()
end`,
  text: String.raw`local g=love.graphics
local fonts={} for _,s in ipairs{9,12,14,18,24,31,48} do fonts[#fonts+1]=g.newFont(s) end
function love.draw()
local y=5
  for i,f in ipairs(fonts) do g.setFont(f) g.setColor(1,1-i*.1,i*.1) g.print('The quick brown fox: AVAWA To. 0123 \195\169\195\159\n'..f:getWidth('The quick')..' '..f:getHeight(),5,y) y=y+f:getHeight()*2 end
 g.setFont(fonts[3]) g.setColor(1,1,1)
local t='Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do  eiusmod tempor\nincididunt ut labore et dolore magna aliqua.'
for i,a in ipairs{'left','center','right','justify'} do g.printf(t,480,5+(i-1)*100,150,a) g.rectangle('line',480,5+(i-1)*100,150,90) end
 g.printf({{1,0,0},'Red words ',{0,1,0,.5},'and green ones that wrap ',{.3,.3,1},'then blue'},650,5,120,'center')
 g.print({{1,1,0},'yel',{1,0,1},'low'},650,120,.5,2,1.5,10,5,.1,.2)
local T=g.newText(fonts[4],'A Text object') T:add({{1,.5,0},'orange'},20,30,.3) T:addf('wrapped text of a Text',80,'right',0,60)
 g.setColor(1,1,1,.8) g.draw(T,650,220) g.draw(T,650,400,0,.5)
 g.print('pos '..T:getWidth()..' '..T:getHeight(),650,500)
local w,l=fonts[2]:getWrap(t,100) g.setFont(fonts[2]) g.print(w..'|'..table.concat(l,'|\n'),650,380-60)
end`,
  images: String.raw`local g=love.graphics
local d=love.image.newImageData(16,16) d:mapPixel(function(x,y) return x/15,y/15,((x+y)%2),(x<8 or y<8) and 1 or .5 end)
local n=g.newImage(d) n:setFilter('nearest','nearest') local l=g.newImage(d) local r=g.newImage(d) r:setWrap('repeat','mirroredrepeat')
local q=g.newQuad(3,4,9,7,16,16) local big=g.newQuad(-8,-8,48,48,16,16)
local b=g.newSpriteBatch(n,50) for i=0,20 do b:setColor(1,i/20,1-i/20) b:add(i*9,math.sin(i)*9,i*.1,1,1,8,8) end b:setColor() b:add(q,0,40,0,3,2)
local c=g.newCanvas(120,90)
local m=g.newMesh({{0,0,0,0,1,0,0},{80,10,1,0,0,1,0},{70,80,1,1,0,0,1},{5,60,0,1,1,1,1,.3}},'fan')
  local mt=g.newMesh({{0,0,0,0},{80,10,2,0},{70,80,2,2},{5,60,0,1}},'fan') mt:setTexture(r)
function love.draw()
 g.draw(n,10,10) g.draw(n,40,10,0,3) g.draw(l,100,10,0,3) g.draw(n,180,40,.7,3,2,8,8) g.draw(l,260,40,.7,3,2,8,8) g.draw(l,300.5,10.25) g.draw(l,330,10,0,.5)
 g.draw(n,q,400,10,0,4) g.draw(l,q,450,10,0,4) g.draw(r,big,500,10,0,2) g.draw(l,q,620,50,1,5,3,2,2,.2,.1)
 g.setColor(1,.5,.7,.6) g.draw(n,10,80,0,3) g.draw(l,80,80,0,3) g.draw(b,200,120) g.setColor(1,1,1) g.draw(b,200,200,.2,1.5)
 g.setCanvas(c) g.clear(.1,.2,.3,.5) g.draw(l,10,10,0,3) g.setColor(1,0,0,.5) g.rectangle('fill',40,40,60,30) g.circle('line',60,40,30) g.print('canvas',5,70) g.setCanvas() g.setColor(1,1,1)
 g.draw(c,10,160) g.setBlendMode('alpha','premultiplied') g.draw(c,10,260) g.setBlendMode('alpha')
 g.draw(m,300,260) g.draw(mt,400,260) g.draw(m,500,260,.5,1.2,.8)
local k=0 for _,mode in ipairs{'alpha','add','subtract','replace','screen'} do
  for _,a in ipairs{'alphamultiply','premultiplied'} do g.setBlendMode('alpha') g.setColor(.6,.5,.3) g.rectangle('fill',10+k*62,380,55,60) g.setBlendMode(mode,a) g.setColor(1,1,1,.7) g.draw(l,15+k*62,385,0,2) g.setColor(.2,.7,.9,.5) g.rectangle('fill',30+k*62,400,30,30) k=k+1 end end
 k=0
  for _,mode in ipairs{'multiply','lighten','darken'} do g.setBlendMode('alpha') g.setColor(.6,.5,.3) g.rectangle('fill',10+k*62,460,55,60) g.setBlendMode(mode,'premultiplied') g.setColor(1,1,1,.7) g.draw(l,15+k*62,465,0,2) g.setColor(.2,.7,.9,.5) g.rectangle('fill',30+k*62,480,30,30) k=k+1 end
 g.setBlendMode('alpha') g.setColorMask(true,false,true,true) g.rectangle('fill',300,460,50,50) g.setColorMask()
end`,
  particles: String.raw`local g=love.graphics local d=love.image.newImageData(8,8) d:mapPixel(function(x,y) return 1,1,1,(x+y)/14 end) local im=g.newImage(d) local L={}
local function P(x,y,f) local p=g.newParticleSystem(im,200) p:setPosition(x,y) p:setParticleLifetime(.5,1) p:setEmissionRate(60) f(p) L[#L+1]=p end
P(100,100,function(p) p:setSpeed(20,80) p:setSpread(6.28) p:setColors(1,0,0,1,0,1,0,1,0,0,1,0) end)
P(300,100,function(p) p:setSpeed(50) p:setDirection(1) p:setSpread(1) p:setLinearAcceleration(-50,20,50,90) p:setSizes(1,3,.5) p:setSizeVariation(.5) end)
P(500,100,function(p) p:setEmissionArea('uniform',40,20,.3) p:setRadialAcceleration(50,90) p:setTangentialAcceleration(80) p:setSpin(1,9) p:setSpinVariation(.5) p:setSizes(2) end)
P(100,300,function(p) p:setEmissionArea('normal',20,20) p:setLinearDamping(3) p:setSpeed(100) p:setRotation(0,3) end)
P(300,300,function(p) p:setEmissionArea('ellipse',60,30,0,true) p:setSpeed(40) p:setRelativeRotation(true) p:setSizes(3) end)
P(500,300,function(p) p:setEmissionArea('borderellipse',60,30) p:setInsertMode('bottom') p:setSizes(2) p:setColors({1,1,0},{1,0,1,.3}) end)
P(100,500,function(p) p:setEmissionArea('borderrectangle',60,30) p:setSizes(2) p:setQuads(g.newQuad(0,0,4,4,8,8),g.newQuad(4,4,4,4,8,8)) end)
P(300,500,function(p) p:setEmitterLifetime(.3) p:setSizes(2) p:setSpeed(60) p:emit(20) end)
for i=1,50 do for _,p in ipairs(L) do p:update(1/64) p:moveTo(p:getPosition()+1,select(2,p:getPosition())) end end
function love.draw() for _,p in ipairs(L) do g.draw(p) g.print(p:getCount(),(p:getPosition())) end end`,
};
