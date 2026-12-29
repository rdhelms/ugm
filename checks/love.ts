// machines/love beside the original LÖVE 11.5 (https://love2d.org, zlib licence), which test/love.test.ts fetches and runs. A program is a
// LÖVE game, and both run the same one: WRAPPER goes around it, and gives it the same clock, the same chances and the same keys in both.
// love-answers: what the programs ANSWERS of checks/love-programs.ts, which are UGM's own, print; the unit is a line.
// love-scenes: the first pictures of its programs SCENES; the unit is a square of 40 by 40 dots.
// love-games: pictures of published games, which the check fetches; the unit is a picture.
// checks/love-results.ts has the first 48 bits of the SHA-256 of what the original gives for each unit.

import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { type Design, elaborate } from '../src/index.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm, type WasmMachine } from '../src/wasm.ts';
import { unzip, zip } from '../web/zip.ts';
import { ANSWERS, BEFORE, SCENES } from './love-programs.ts';
import { RESULTS } from './love-results.ts';
import { latin1 } from './lua.ts';
import { unitsOfRun } from './singlestep.ts';

export type Files = { name: string; bytes: Uint8Array }[];

const PARTS = ['webassembly/float', 'lua/elementary', 'lua/library', 'lua/pico8', 'lua/luajit', 'lua/lua', 'deflate/inflate', 'png/png', 'jpeg/jpeg',
  'truetype/truetype', 'truetype/hinting', 'mp3/mp3', 'fourier/fourier', 'vorbis/vorbis', 'glsl/words', 'glsl/arithmetic', 'glsl/text', 'glsl/compile', 'glsl/looking', 'glsl/glsl',
  ...['graphics', 'letters', 'library', 'library-boot', 'library-files', 'library-graphics', 'library-misc', 'library-particles', 'library-shader', 'library-sound', 'library-start', 'library-text', 'love', 'numbers', 'shading', 'shapes', 'sound', 'vera']
    .map((f) => `love/${f}`)];
const loveDesign = async (env: CheckEnv): Promise<Design> =>
  elaborate(await Promise.all(PARTS.map(async (f) => ({ file: `machines/${f}.ugm`, text: await env.text(`machines/${f}.ugm`) }))), 'love(MIB = 64)');

const bytesOf = (text: string): Uint8Array => new TextEncoder().encode(text);

// ----- the programs

const lastOf = (pictures: readonly number[]): number => pictures[pictures.length - 1];

// The program is main_of_game.lua. After each picture of `pictures` it prints SHOT and the picture's number; the original has the library ffi,
// which UGM's LÖVE lacks, and also writes the picture to a file. A key goes down (+), up (-), or down and up at once, after the picture whose
// number is before it.
const wrapper = (pictures: readonly number[], keys: string): string => String.raw`local original = pcall(require, 'ffi')
local pictures, last, keys, held = {[${pictures.join('] = true, [')}] = true}, ${lastOf(pictures)}, {}, {}
for at, key, way in ('${keys}'):gmatch('(%d+):([^%s%+%-]+)([%+%-]?)') do
  at = tonumber(at) keys[at] = keys[at] or {} table.insert(keys[at], {key, way})
end
local count, now = 0, 0
love.timer.getTime = function() now = now + 1e-5 return now end
love.timer.step = function() return 1 / 60 end
love.timer.getDelta, love.timer.getFPS, love.timer.sleep = love.timer.step, function() return 60 end, function() end
os.time, os.clock = function() return 1766800000 end, love.timer.getTime
love.math.setRandomSeed(1234)
love.setDeprecationOutput(false)
if love.keyboard then
  love.keyboard.isDown = function(...) for _, key in ipairs{...} do if held[key] then return true end end return false end
  love.keyboard.isScancodeDown = love.keyboard.isDown
end
if love.mouse then
  love.mouse.getPosition, love.mouse.getX, love.mouse.getY = function() return 5, 5 end, function() return 5 end, function() return 5 end
end
require('main_of_game')
local present = love.graphics.present
love.graphics.present = function()
  count = count + 1
  now = now + 1 / 60
  local n = count
  if original and pictures[n] then
    love.graphics.captureScreenshot(function(data)
      local w, h = data:getDimensions()
      love.filesystem.write(('picture-%d-%d-%d'):format(n, w, h), data:getString())
    end)
  end
  present()
  if pictures[n] then print('SHOT ' .. n) end
  for _, key in ipairs(keys[n] or {}) do
    if key[2] ~= '-' then held[key[1]] = true love.event.push('keypressed', key[1], key[1], false) end
    if key[2] ~= '+' then held[key[1]] = nil love.event.push('keyreleased', key[1], key[1]) end
  end
  if n >= last then love.event.quit() end
end
`;

export const wrapped = (game: Files, pictures: readonly number[], keys: string): Files => [
  ...game.map((f) => (f.name === 'main.lua' ? { ...f, name: 'main_of_game.lua' } : f)),
  { name: 'main.lua', bytes: bytesOf(wrapper(pictures, keys)) },
];
export const sceneFiles = (name: string): Files => wrapped([{ name: 'main.lua', bytes: bytesOf(SCENES[name]) }], [3], '');
export const answerFiles = (name: string): Files => [{ name: 'main.lua', bytes: bytesOf(`${BEFORE}\n${ANSWERS[name]}\nprint('END')\nlove.event.quit()\n`) }];

// ----- the games: none is stored in this repository. Those that ask for an older LÖVE say so in conf.lua, and LÖVE then shows a message first.

const KEYS = '60:return 120:return 180:return 240:space 300:return 360:x 400:right+ 480:x 520:right- 540:left+ 560:z 600:left- 640:space+ '
  + '700:space- 720:right+ 760:up+ 800:up- 820:x 860:z 900:s+ 950:s- 1000:right- 1040:down+ 1100:down-';
const PICTURES = [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1100, 1200];
export const GAMES: Record<string, string> = {
  'Mr. Rescue': 'SimonLarsen/mrrescue/zip/a5be73c60acb8d1be506f7b5e48e784492ba96ce',
  'Neon Phase': 'eevee/neon-phase/zip/e86f7654b04e3e7b2f450ea6a99c84a0c96d23a9',
  'Fox Flux': 'eevee/fox-flux/zip/059bf95e6a038bcf0f387965e5acdeab6e1ff47e',
  'Gravity Wars': 'whyboris/Gravity-Wars/zip/e66964fc33a37cc8d2a824ec4fad255d38c0d54f',
};
export async function gameFiles(env: Pick<CheckEnv, 'fetch'>, name: string): Promise<Files> {
  const { files } = await unzip(await env.fetch(`https://codeload.github.com/${GAMES[name]}`));
  const game = files.map((f) => ({ name: f.name.slice(f.name.indexOf('/') + 1), bytes: f.bytes }));
  const conf = game.find((f) => f.name === 'conf.lua');
  if (conf) conf.bytes = bytesOf(new TextDecoder().decode(conf.bytes).replace(/^(\s*)t\.version/gm, '$1local _'));
  return wrapped(game, PICTURES, KEYS);
}

// ----- what is compared

export const hash = (bytes: Uint8Array): string => sha256(bytes).slice(0, 12);
export const lineHashes = (text: string): string[] => text.trimEnd().split('\n').map((l) => hash(latin1.encode(l)));
export interface Picture { readonly width: number; readonly height: number; readonly rgba: Uint8Array | Uint8ClampedArray }
// The colours of a part of a picture, without how opaque it is.
export function pictureHash(p: Picture, x0 = 0, y0 = 0, w = p.width, h = p.height): string {
  const rgb = new Uint8Array(w * h * 3);
  for (let y = 0, to = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) rgb[to++] = p.rgba[((y0 + y) * p.width + x0 + x) * 4 + c];
  return hash(rgb);
}
const SQUARE = 40;
export function squareHashes(p: Picture): string[] {
  const all: string[] = [];
  for (let y = 0; y < p.height; y += SQUARE) for (let x = 0; x < p.width; x += SQUARE) all.push(pictureHash(p, x, y, SQUARE, SQUARE));
  return all;
}

// ----- the run on UGM: what the program printed, and its pictures

const TICKS = 25600;  // of a sixtieth of a second

function ran(design: Design, game: Files, end: string): { text: string; pictures: Picture[] } {
  let machine!: WasmMachine;
  const session = new Session(design, (d) => (machine = wasm(d) as WasmMachine));
  session.setInput('now', 1_766_800_000n);
  session.load('game', zip(game));
  const slot = machine.memSlot('said');
  const pictures: Picture[] = [];
  let [text, at] = ['', 0];
  for (let i = 0; i < 6000 && !text.includes(end); i++) {
    const shown = session.run(TICKS).frames.at(-1);
    const n = Number(machine.reg('said_n'));
    const before = text.length;
    for (; at < n; at++) text += String.fromCharCode(Number(machine.memValue(slot, at % 65536)));
    if (shown && /^SHOT \d+$/m.test(text.slice(before))) pictures.push({ width: shown.width, height: shown.height, rgba: shown.rgba.slice() });
  }
  return { text, pictures };
}

// One item for each line, square or picture of the program or game `name`.
const compared = (name: string, got: string[], want: readonly string[], what: string): ItemResult[] =>
  want.map((h, i) => (got[i] === h
    ? { id: `${name}, ${what} ${i + 1}`, passed: 1, total: 1, failures: [] }
    : { id: `${name}, ${what} ${i + 1}`, passed: 0, total: 1, failures: ['differs'] }));
const check = (id: string, unit: string, names: readonly string[], one: (env: CheckEnv, design: Design, name: string) => Promise<ItemResult[]>): Check => ({
  id,
  machine: 'love',
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    const design = await loveDesign(env);
    const items: ItemResult[] = [];
    for (const name of unitsOfRun(names, units)) items.push(...await one(env, design, name));
    return { check: id, unit, items };
  },
});

export const loveAnswers = check('love-answers', 'line', Object.keys(ANSWERS), async (_, design, name) =>
  compared(name, lineHashes(ran(design, answerFiles(name), '\nEND\n').text), RESULTS[name], 'line'));
export const loveScenes = check('love-scenes', '40-by-40-dot square', Object.keys(SCENES), async (_, design, name) => {
  const { pictures } = ran(design, sceneFiles(name), 'SHOT 3\n');
  return compared(name, pictures.flatMap(squareHashes), RESULTS[name], 'square');
});
export const loveGames = check('love-games', 'picture', Object.keys(GAMES), async (env, design, name) => {
  const { pictures } = ran(design, await gameFiles(env, name), `SHOT ${lastOf(PICTURES)}\n`);
  return compared(name, pictures.map((p) => pictureHash(p)), RESULTS[name], 'picture');
});
