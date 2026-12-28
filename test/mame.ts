// MAME's sources at one revision, as the descriptions derived from MAME and the checks that compare UGM with MAME's
// compiled code use them. Nothing of MAME is stored in this repository: every file is fetched at the time it is
// needed and kept only under the gitignored .cache.
//
// The licence gate. A description derived from MAME is derived only from files that MAME publishes under the BSD
// 3-Clause License. Each of MAME's files states its own licence in its first lines (`// license:BSD-3-Clause`), and
// MAME also holds files under the GNU GPL and LGPL, under CC0, and some that state none. `gated` fetches a file and
// gives its text only when that line says BSD-3-Clause; for any other file it gives the licence that the file states,
// and never its text. `node test/mame.ts sources PATH...` stages, under .cache/mame-sources/<revision>, the files a
// person or an AI reads to write a description: each path named and every file of MAME's devices and of the driver's
// own directory that it includes, followed through their includes; and it lists every file it refused. The framework
// that every driver includes (src/emu, src/lib, src/osd) is not followed: a description takes nothing from it.
//
// The whole-board reference. `boardMame` builds, from MAME's whole source tree at the revision, a MAME that holds only
// the drivers of BOARD_SOURCES (MAME's own `SOURCES=` build), into .cache/mame-board/<revision>. Building it
// compiles GPL code among MAME's framework; that program is run on this host and is never distributed.

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join, posix } from 'node:path';
import { root } from './load.ts';
import { nodeEnv } from './corpus.ts';
import { holdsIn } from './part.ts';

export const MAME_REVISION = 'mame0270';
export const MAME_REPOSITORY = 'https://github.com/mamedev/mame';

// The only licence the gate lets through.
export const GATE_LICENCE = 'BSD-3-Clause';

// The licence that a MAME file states in its first lines, as it states it, or null when it states none.
export function statedLicence(text: string): string | null {
  const m = /^\s*\/\/\s*license:\s*(\S[^\r\n]*?)\s*$/m.exec(text.split('\n').slice(0, 5).join('\n'));
  return m ? m[1] : null;
}

// The copyright holders that a MAME file names in its first lines, as it names them, or null.
export function statedHolders(text: string): string | null {
  const m = /^\s*\/\/\s*copyright-holders:\s*(\S[^\r\n]*?)\s*$/m.exec(text.split('\n').slice(0, 5).join('\n'));
  return m ? m[1] : null;
}

export type Gated = { path: string; licence: string | null; text: string | null }; // text: null when refused

const rawUrl = (revision: string, path: string) => `https://raw.githubusercontent.com/mamedev/mame/${revision}/${path}`;

// A file of MAME's tree at a revision through the gate: its text when it states BSD-3-Clause, else none.
export async function gated(path: string, revision = MAME_REVISION): Promise<Gated> {
  const text = new TextDecoder('latin1').decode(await nodeEnv.fetch(rawUrl(revision, path)));
  const licence = statedLicence(text);
  return { path, licence, text: licence === GATE_LICENCE ? text : null };
}

// The paths, in MAME's tree, of the files that a file's quoted #include lines name, where they lie in the driver's
// own directory (`dir`) or under src/devices; the framework's headers are left out. A header's .cpp, where MAME has
// one, is named with it, since a description takes the behaviour from there.
export async function includedPaths(text: string, dir: string, exists: (path: string) => Promise<boolean>): Promise<string[]> {
  const out: string[] = [];
  for (const m of text.matchAll(/^\s*#\s*include\s+"([^"]+)"/gm)) {
    for (const base of [dir, 'src/devices']) {
      const path = posix.normalize(posix.join(base, m[1]));
      if (!path.startsWith(`${base}/`) || !(await exists(path))) continue;
      out.push(path);
      const cpp = path.replace(/\.h$/, '.cpp');
      if (cpp !== path && (await exists(cpp))) out.push(cpp);
      break;
    }
  }
  return out;
}

// Whether MAME's tree at a revision holds a file, asked of GitHub's raw files (an answer of 404 is no).
async function holds(revision: string, path: string): Promise<boolean> {
  try {
    await nodeEnv.fetch(rawUrl(revision, path));
    return true;
  } catch (e) {
    if (e instanceof Error && / HTTP 404$/.test(e.message)) return false;
    throw e;
  }
}

// Every file that `starts` names and includes, through the gate, in the order found. A refused file's includes are
// not followed: its text is never read.
export async function gatedClosure(starts: string[], revision = MAME_REVISION): Promise<Gated[]> {
  const seen = new Set<string>();
  const out: Gated[] = [];
  const queue = [...starts];
  while (queue.length > 0) {
    const path = queue.shift()!;
    if (seen.has(path)) continue;
    seen.add(path);
    const g = await gated(path, revision);
    out.push(g);
    if (g.text !== null) queue.push(...(await includedPaths(g.text, posix.dirname(path), (p) => (seen.has(p) ? Promise.resolve(true) : holds(revision, p)))));
  }
  return out;
}

// The sources (paths under src/mame) whose drivers the checks run. All are in one MAME, so that it is built once.
export const BOARD_SOURCES = [ // one a line, so that git can merge branches that each add one
  'apple/mac128',
  'atari/asteroid',
  'atari/centiped',
  'atlus/cave',
  'capcom/1942',
  'capcom/1943',
  'capcom/commando',
  'capcom/cps1',
  'capcom/exedexes',
  'capcom/gng',
  'capcom/gunsmoke',
  'capcom/higemaru',
  'capcom/lwings',
  'capcom/sidearms',
  'capcom/sonson',
  'capcom/srumbler',
  'capcom/vulgus',
  'dataeast/dec0',
  'exidy/circus',
  'exidy/exidy',
  'exidy/exidy440',
  'exidy/starfire',
  'exidy/vertigo',
  'exidy/victory',
  'galaxian/galaxian',
  'irem/m52',
  'irem/m57',
  'irem/m58',
  'irem/m62',
  'irem/m72',
  'irem/travrusa',
  'konami/aliens',
  'konami/blockhl',
  'konami/crimfght',
  'konami/gyruss',
  'konami/nemesis',
  'konami/pooyan',
  'konami/thunderx',
  'konami/timeplt',
  'konami/tmnt',
  'konami/tmnt2',
  'konami/trackfld',
  'konami/yiear',
  'midw8080/8080bw',
  'midw8080/mw8080bw',
  'midway/astrocde',
  'midway/gridlee',
  'midway/mcr',
  'midway/mcr3',
  'midway/williams',
  'namco/baraduke',
  'namco/galaga',
  'namco/mappy',
  'namco/namcos1',
  'namco/namcos86',
  'namco/pacland',
  'namco/skykid',
  'nec/pc9801',
  'nintendo/dkong',
  'nmk/nmk16',
  'pacman/pacman',
  'seta/downtown',
  'seta/seta',
  'sega/segahang',
  'sega/segaorun',
  'sega/segas16a',
  'sega/segas16b',
  'sega/segaxbd',
  'sega/segaybd',
  'sharp/x68k',
  'sinclair/ql',
  'snk/snk',
  'snk/snk68',
  'taito/asuka',
  'taito/taito_f2',
  'taito/taito_x',
  'taito/tnzs',
  'technos/ddragon',
  'tecmo/bombjack',
  'tecmo/solomon',
  'tecmo/tecmo',
  'toaplan/toaplan1',
  'toaplan/toaplan2',
  'universal/ladybug',
  'universal/mrdo',
].map((x) => `src/mame/${x}.cpp`);

// Switches in those sources: System 16B's sound past its chips goes through a simulated circuit of MAME's, whose own description gives no exact samples; with this one off MAME adds the chips' samples as on other boards.
const SWITCHES = [['src/mame/sega/segas16b.cpp', '#define USE_NL (1)', '#define USE_NL (0)']];

// A MAME that holds only the drivers of BOARD_SOURCES, built once per revision; null when this host cannot build it (no
// C++ compiler, or no SDL2 headers, which MAME's own interface needs).
export async function boardMame(revision = MAME_REVISION): Promise<string | null> {
  if (spawnSync('c++', ['--version']).status !== 0 || spawnSync('sdl2-config', ['--version']).status !== 0) return null;
  const name = 'boards';
  const dir = join(root, '.cache', 'mame-board', revision);
  const exe = join(dir, 'bin', name);
  if (existsSync(exe)) return exe;
  // Several test files run it, and may run at the same time: one builds it, and the others wait for it.
  const built = await holdsIn(new URL('../.cache/test-locks/mame-board/', import.meta.url)).exclusive();
  try {
    if (!existsSync(exe)) build(dir, name, revision, exe);
  } finally {
    built();
  }
  return exe;
}

function build(dir: string, name: string, revision: string, exe: string): void {
  const tree = join(dir, 'tree');
  if (!existsSync(join(tree, 'makefile'))) {
    rmSync(tree, { recursive: true, force: true });
    mkdirSync(dirname(tree), { recursive: true });
    execFileSync('git', ['clone', '--quiet', '--depth', '1', '--branch', revision, `${MAME_REPOSITORY}.git`, tree], { stdio: 'inherit' });
  }
  for (const [path, from, to] of SWITCHES) {
    const text = readFileSync(join(tree, path), 'utf8');
    if (!text.includes(from) && !text.includes(to)) throw new Error(`${path}: no "${from}"`);
    writeFileSync(join(tree, path), text.replace(from, to));
  }
  // The compilers are CC and CXX where they are set (GCC 15's headers no longer give what MAME_REVISION's sources
  // take from them, so a host whose own GCC is 15 or later sets an earlier one). GCC 14 makes an error of a template
  // body that cannot be valid, which the sol2 that MAME_REVISION holds has (-Wtemplate-body); earlier compilers ignore
  // the option that turns it off. A compiler for a processor that has fused multiply-adds rounds once where MAME's source
  // rounds twice, by which a colour or a sample comes out 1 lower; without them each host's MAME gives the same.
  const compilers = [...(process.env.CC ? [`OVERRIDE_CC=${process.env.CC}`] : []), ...(process.env.CXX ? [`OVERRIDE_CXX=${process.env.CXX}`] : [])];
  execFileSync('make', [`-j${availableParallelism()}`, 'REGENIE=1', `SUBTARGET=${name}`, `SOURCES=${BOARD_SOURCES.join(',')}`, 'NOWERROR=1', 'USE_QTDEBUG=0',
    'NO_USE_PORTAUDIO=1', 'NO_USE_PULSEAUDIO=1', 'USE_WAYLAND=0', 'TOOLS=0', 'OPTIMIZE=2', 'ARCHOPTS=-ffp-contract=off', 'ARCHOPTS_CXX=-Wno-template-body', ...compilers],
  { cwd: tree, stdio: ['ignore', 'ignore', 'inherit'] });
  mkdirSync(dirname(exe), { recursive: true });
  execFileSync('cp', [join(tree, name), `${exe}.part`]);
  renameSync(`${exe}.part`, exe);
}

// Runs a set of a board's MAME with the files of `roms` (by MAME's names for them, or by the SHA-1 that MAME has for them) and a Lua script, with no picture,
// sound or input of this host's, as fast as it runs; gives what the program wrote to standard output. MAME runs a set
// whose files differ from the set's own, saying so: the files are UGM's own programs. A file of the set that `roms` does
// not name, such as the contents of a logic chip, which MAME asks for and does not use, is 0s.
export function runBoardMame(exe: string, set: string, roms: Record<string, Uint8Array>, lua: string, args: string[] = []): string {
  const work = join(root, '.cache', 'mame-run', `${process.pid}-${set}`);
  rmSync(work, { recursive: true, force: true });
  mkdirSync(join(work, 'roms', set), { recursive: true });
  mkdirSync(join(work, 'cfg'));
  writeFileSync(join(work, 'cfg', `${set}.cfg`), `<mameconfig version="10"><system name="${set}"><crosshairs><crosshair player="0" mode="0"/><crosshair player="1" mode="0"/></crosshairs></system></mameconfig>`); // MAME draws where a light gun aims
  const all = [...execFileSync(exe, ['-listxml', set], { maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'ignore'] }).toString('latin1').matchAll(/<rom name="([^"]*)"[^>]* size="(\d+)"(?:[^>]* sha1="(\w+)")?/g)];
  for (const [, name, size, sha1] of all) writeFileSync(join(work, 'roms', set, name), roms[sha1] ?? roms[name] ?? new Uint8Array(Number(size)));
  writeFileSync(join(work, 'run.lua'), lua);
  try {
    return execFileSync(exe, [set, '-rompath', join(work, 'roms'), '-video', 'none', '-sound', 'none', '-nothrottle', '-skip_gameinfo',
      '-nvram_directory', join(work, 'nvram'), '-cfg_directory', join(work, 'cfg'), '-snapshot_directory', join(work, 'snap'),
      '-homepath', work, '-noreadconfig', '-autoboot_script', join(work, 'run.lua'), ...args],
    { cwd: work, env: { ...process.env, SDL_VIDEODRIVER: 'dummy', SDL_AUDIODRIVER: 'dummy' }, maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'ignore'] }).toString('latin1');
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

// node test/mame.ts build: builds the MAME of BOARD_SOURCES where this host lacks it (CI's mame job).
if (import.meta.url === `file://${process.argv[1]}` && process.argv[2] === 'build') {
  if ((await boardMame()) === null) throw new Error('this host cannot build MAME (it needs a C++ compiler and the SDL2 headers)');
}

// node test/mame.ts sources PATH...: stages the gated files for reading, and lists those refused.
if (import.meta.url === `file://${process.argv[1]}` && process.argv[2] === 'sources') {
  const files = await gatedClosure(process.argv.slice(3));
  const dir = join(root, '.cache', 'mame-sources', MAME_REVISION);
  for (const f of files) {
    if (f.text === null) { console.log(`refused ${f.path}: its licence line says ${f.licence ?? 'nothing'}`); continue; }
    mkdirSync(dirname(join(dir, f.path)), { recursive: true });
    writeFileSync(join(dir, f.path), f.text, 'latin1');
    console.log(`staged ${f.path} (${f.licence}; ${statedHolders(f.text) ?? 'no copyright holders named'})`);
  }
}

// What a board's MAME gives for a run: `frames` frames, from power-on, of the set `set` with the files `roms`; before
// frame k (counted from 0, at the end of frame k - 1, from the callback MAME makes once it has drawn a frame), every
// field of input port P that is not a DIP switch or a setting takes the value of its bits in inputs[P][k] (1 pressed);
// `turns`: also the controls that are no switches have the values of `inputs`, else they stay where they are at power-on. `dips` sets fields of DIP switches and settings, by their port and mask, before the first frame. Gives each frame's
// pixels as the monitor shows them (turned as the set's monitor is, 3 bytes a pixel: red, green, blue), the bytes of each of
// `memory` (in a space of a CPU, the one of its programs unless `space` says another, from `from` to `to` inclusive) read after the last frame, and the sound that MAME writes at
// `rate` samples a second (16-bit, left channel, or with `right` the right one, as MAME scales it; MAME_REVISION writes the last sample before its
// first sound update, at 1/50 s, twice, and the copy is left out here). Frame k starts at k frames' time, as MAME's screen
// counts it. MAME calls back at the end of each frame, once it has drawn it: the picture is then that of its view for
// snapshots (that of its screen's own bitmap is the frame before in the colours of this one), the inputs for frame k are
// set at the end of frame k - 1, that view shows the whole of the screen's visible area, where a driver may cut its edges off, and the memory is read at the start of frame `frames`.
export type BoardRun = { frames: number; inputs: Record<string, number[]>; turns?: boolean; dips?: { port: string; mask: number; value: number }[]; memory: { cpu: string; space?: string; from: number; to: number }[]; rate: number; right?: boolean };
export type BoardResult = { pictures: Uint8Array[]; memory: Uint8Array; sound: Int16Array };

export function recordBoard(exe: string, set: string, roms: Record<string, Uint8Array>, run: BoardRun): BoardResult {
  const out = join(root, '.cache', 'mame-run', `${process.pid}-${set}-out`);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const lua = `
local inputs = ${luaTable(run.inputs)}
local dips = ${luaTable(Object.fromEntries((run.dips ?? []).map((d, i) => [String(i + 1), [d.port, d.mask, d.value]])))}
local frames = 0
local pics = io.open(${JSON.stringify(join(out, 'pictures.bin'))}, "wb")
local function apply(k)
  for tag, values in pairs(inputs) do
    local port = manager.machine.ioport.ports[tag] -- nil: a port that this set does not have
    for _, field in pairs(port and port.fields or {}) do
      if field.type_class ~= "dipswitch" and field.type_class ~= "config" then
        if field.is_analog then
          if ${run.turns === true} then field:set_value((values[k + 1] or 0) & field.mask) end
        else field:set_value(((values[k + 1] or 0) & field.mask) ~= 0 and 1 or 0) end
      end
    end
  end
end
emu.register_start(function()
  for _, d in pairs(dips) do
    for _, field in pairs(manager.machine.ioport.ports[d[1]].fields) do
      if field.mask == d[2] then field.user_value = d[3] end
    end
  end
  apply(0)
end)
emu.register_frame_done(function()
  for _, screen in pairs(manager.machine.screens) do
    local place = screen.container
    if place then place.xscale = 1; place.yscale = 1; place.xoffset = 0; place.yoffset = 0 end
  end
  if frames < ${run.frames} then pics:write(manager.machine.video:snapshot_pixels()) end
  if frames == ${run.frames} then pics:close() end
  if frames == ${run.frames} - 1 then
    local mem = io.open(${JSON.stringify(join(out, 'memory.bin'))}, "wb")
${run.memory.map((m) => `    local space = manager.machine.devices[${JSON.stringify(m.cpu)}].spaces[${JSON.stringify(m.space ?? 'program')}]
    for a = ${m.from}, ${m.to} do mem:write(string.char(space:read_u8(a))) end
`).join('')}    mem:close()
  end
  if frames == ${run.frames} + 2 then manager.machine:exit() end
  frames = frames + 1
  apply(frames)
end)
`;
  try {
    runBoardMame(exe, set, roms, lua, ['-nocompressor', '-samplerate', String(run.rate), '-wavwrite', join(out, 'sound.wav'), '-snapview', 'native', '-snapsize', 'auto', '-nosnapbilinear']);
    const pictures = readFileSync(join(out, 'pictures.bin'));
    const size = pictures.length / run.frames;
    const wav = readFileSync(join(out, 'sound.wav'));
    const data = wav.indexOf('data', 12);
    const pcm = wav.subarray(data + 8);
    const written = Array.from({ length: pcm.length / 4 }, (_, i) => pcm.readInt16LE(4 * i + (run.right ? 2 : 0)));
    const twice = Math.floor(run.rate / 50);
    const sound = Int16Array.from(written.length > twice ? [...written.slice(0, twice), ...written.slice(twice + 1)] : written);
    return {
      pictures: Array.from({ length: run.frames }, (_, k) => {
        const rgb = new Uint8Array((size / 4) * 3); // from B, G, R, A
        for (let i = k * size, j = 0; j < rgb.length; i += 4, j += 3) { rgb[j] = pictures[i + 2]; rgb[j + 1] = pictures[i + 1]; rgb[j + 2] = pictures[i]; }
        return rgb;
      }),
      memory: new Uint8Array(readFileSync(join(out, 'memory.bin'))),
      sound,
    };
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

// A Lua table literal of string keys and number arrays (or arrays of strings and numbers).
function luaTable(t: Record<string, (number | string)[]>): string {
  return `{${Object.entries(t).map(([k, v]) => `[${JSON.stringify(k)}] = {${v.map((x) => (typeof x === 'string' ? JSON.stringify(x) : String(x))).join(', ')}}`).join(', ')}}`;
}
