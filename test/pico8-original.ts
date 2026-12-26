// zepto8 (https://github.com/samhocevar/zepto8, WTFPL 2), an open-source player of PICO-8's cartridges, for the test that compares UGM's
// checks with it: its source, and that of the libraries it needs, is fetched when the test runs, never stored in this repository, and
// compiled by the host's C++ compiler with a driver of this project's (test/pico8-original.cpp).

import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { Z8LUA } from '../checks/lua-pico8-angles.ts';
import { FRAMES, held, REVISION, STATE } from '../checks/pico8-zepto8.ts';
import { SAMPLES, type Sound } from '../checks/pico8-sounds.ts';
import { root } from './load.ts';

const FOLDER = join(root, '.cache', 'pico8', REVISION);
const SOURCES: [folder: string, url: string, revision: string][] = [
  ['zepto8', 'https://github.com/samhocevar/zepto8', REVISION],
  ['z8lua', 'https://github.com/samhocevar/z8lua', Z8LUA],
  ['lol', 'https://github.com/lolengine/lol', '497e98cbf9c6277c4b71bad58dafc231e39dfea1'],
  ['lol/include/lol/3rdparty/pegtl', 'https://github.com/lolengine/ext-pegtl', '135fa654481dbb541a1b99cf1b2284e582318684'],
  ['lol/include/lol/3rdparty/step', 'https://github.com/lolengine/ext-step', '82a867265e69dc65555a54ec54168cb2600a28f0'],
  ['lodepng', 'https://github.com/lvandeve/lodepng', '34628e89e80cd007179b25b0b2695e6af0f57fac'],
];

// In place of what the player does not need here: the network, the folder of the person's files, and a language of zepto8's own. And
// what makes a run give the same each time: clocks that stand still, and seeds that are all 1.
const HEADERS: Record<string, string> = {
  'lol/engine.h': `#pragma once
#include <string>
namespace lol::net::http {
enum class status { none, pending, success, error };
struct client { void get(std::string const &) {} status get_status() const { return status::error; } std::string get_result() const { return ""; } };
}
#include <lol/sys/init.h>
`,
  'lol/sys/init.h': `#pragma once
#include <string>
#include <lol/utils>
namespace lol::sys { inline std::string get_data_path(std::string const &s) { return s; } }
`,
  '3rdparty/quickjs/quickjs.h': `#pragma once
#include <cstddef>
#include <cstdint>
typedef int JSValue; struct JSRuntime; struct JSContext;
inline JSRuntime *JS_NewRuntime() { return nullptr; } inline JSContext *JS_NewContext(JSRuntime *) { return nullptr; }
inline JSValue JS_ParseJSON(JSContext *, char const *, size_t, char const *) { return 0; }
inline int JS_IsException(JSValue) { return 1; } inline int JS_IsArray(JSContext *, JSValue) { return 0; }
inline JSValue JS_GetPropertyUint32(JSContext *, JSValue, uint32_t) { return 0; } inline int JS_IsUndefined(JSValue) { return 1; }
inline int JS_ToUint32(JSContext *, uint32_t *, JSValue) { return 1; } inline void JS_FreeValue(JSContext *, JSValue) {}
inline void JS_FreeContext(JSContext *) {} inline void JS_FreeRuntime(JSRuntime *) {}
`,
  'ugm.h': `#include <chrono>
#include <cmath>
#include <cstdlib>
#include <cstring>
#include <random>
#include <string>
#include <utility>
using std::abs;
namespace std {
struct ugm_device { unsigned operator()() { return 1; } };
namespace chrono { struct ugm_clock { using duration = nanoseconds; using rep = duration::rep; using period = duration::period; using time_point = chrono::time_point<ugm_clock>; static constexpr bool is_steady = true; static time_point now() { return time_point(); } }; }
}
#define random_device ugm_device
#define steady_clock ugm_clock
#define high_resolution_clock ugm_clock
`,
};
// What is changed in zepto8 and z8lua: a pair of bytes that a newer compiler does not take where it stands; cstore writes no file, so that a run
// leaves nothing for the next; the order of a table's keys, which in z8lua differs from run to run; the last value of its table of sines,
// which it lacks; and the four faults of zepto8's sound that machines/pico8/sound.ugm names.
const CHANGES: [file: string, from: string, to: string, times?: number][] = [
  ['z8lua/lstate.c', 'return luaS_hash(buff, p, h);', 'return 0;'],
  ['z8lua/lpico8lib.c', 'sintable[a >> 2]', '(a >> 2 == 4096 ? 0 : sintable[a >> 2])'],
  ['zepto8/src/pico8/memory.h', 'lol::u8vec2 offset;', 'struct { uint8_t x, y; } offset;', 2],
  ['zepto8/src/pico8/vm.cpp', '    // save in cstore\n', '    return true;\n'],
  ['zepto8/src/pico8/sfx.cpp', 'value += chan_reverb1_value * channel_state.reverb_4', 'value += chan_reverb2_value * channel_state.reverb_4'],
  ['zepto8/src/pico8/sfx.cpp', '    // stop all previously playing music sounds\n', '    for (int n = 0; n < 4; ++n) m_state.channels[n].sfx_music = -1;\n'],
  ['zepto8/src/pico8/sfx.cpp', '                    new_synth.volume *= main_sfx_volume;\n', '                    new_synth.volume *= main_sfx_volume;\n                    new_synth.is_music = channel_state.is_music;\n'],
  ['zepto8/src/pico8/sfx.cpp', 'chan > 4', 'chan > 3'],
];
const PARTS = [
  'pico8/vm', 'pico8/gfx', 'pico8/sfx', 'pico8/code', 'pico8/cart', 'pico8/private', 'pico8/render', 'pico8/api', 'synth', 'filter', 'bios', 'textfile',
];
const LUA = [
  'lapi', 'lcode', 'lctype', 'ldebug', 'ldo', 'ldump', 'lfunc', 'lgc', 'llex', 'lmem', 'lobject', 'lopcodes', 'lparser', 'lstate', 'lstring', 'ltable', 'ltm',
  'lundump', 'lvm', 'lzio', 'lauxlib', 'lbaselib', 'lbitlib', 'lcorolib', 'ldblib', 'ltablib', 'lstrlib', 'lpico8lib', 'linit', 'eris', 'loslib', 'liolib', 'loadlib',
];

async function compile(): Promise<string | null> {
  if ([['c++', '--version'], ['git', '--version']].some(([tool, ...a]) => spawnSync(tool, a).status !== 0)) return null;
  const exe = join(FOLDER, 'zepto8');
  if (existsSync(exe)) return exe;
  const all = join(FOLDER, `source.${process.pid}`);
  for (const [name, url, revision] of SOURCES) {
    const source = join(all, name);
    mkdirSync(source, { recursive: true });
    const git = (...a: string[]): void => void execFileSync('git', ['-C', source, ...a], { stdio: 'ignore' });
    git('init');
    git('fetch', '--depth', '1', url, revision);
    git('checkout', 'FETCH_HEAD');
  }
  const instead = join(all, 'instead');
  for (const [name, text] of Object.entries(HEADERS)) {
    mkdirSync(dirname(join(instead, name)), { recursive: true });
    writeFileSync(join(instead, name), text);
  }
  for (const name of ['z8lua', 'lodepng']) symlinkSync(join(all, name), join(instead, '3rdparty', name));
  const src = join(all, 'zepto8', 'src');
  for (const [name, from, to, times = 1] of CHANGES) {
    const file = join(all, name);
    const parts = readFileSync(file, 'utf8').split(from);
    if (parts.length !== times + 1) throw new Error(`${name} has "${from.trim()}" ${parts.length - 1} times, not ${times}`);
    writeFileSync(file, parts.join(to));
  }
  const flags = [
    '-std=c++20', '-O1', '-w', '-fpermissive', '-Dluai_makeseed()=0', '-include', join(instead, 'ugm.h'), `-I${instead}`, `-I${src}`, `-I${join(all, 'lol', 'include')}`,
  ];
  const units: [object: string, args: string[]][] = [
    ...PARTS.map((f): [string, string[]] => [f.replace('/', '-'), [...flags, '-c', join(src, `${f}.cpp`)]]),
    ['driver', [...flags, '-c', join(root, 'test', 'pico8-original.cpp')]],
    ['lodepng', ['-O1', '-w', '-c', join(all, 'lodepng', 'lodepng.cpp')]],
    ...LUA.map((f): [string, string[]] => [`lua-${f}`, ['-x', 'c++', '-std=c++17', '-O1', '-w', '-fpermissive', '-Dluai_makeseed()=0', '-c', join(all, 'z8lua', `${f}.c`)]]),
  ];
  const object = (name: string): string => join(all, `${name}.o`);
  const run = promisify(execFile);
  const left = [...units];
  await Promise.all(Array.from({ length: availableParallelism() }, async () => {
    for (let unit = left.shift(); unit; unit = left.shift()) await run('c++', [...unit[1], '-o', object(unit[0])], { maxBuffer: 1 << 28 });
  }));
  const partial = `${exe}.${process.pid}`;
  await run('c++', ['-o', partial, ...units.map(([name]) => object(name)), '-lm']);
  // zepto8 reads the part of itself that is written in Lua from the folder that it runs in.
  mkdirSync(join(FOLDER, 'pico8'), { recursive: true });
  copyFileSync(join(src, 'pico8', 'bios.p8'), join(FOLDER, 'pico8', 'bios.p8'));
  renameSync(partial, exe);
  rmSync(all, { recursive: true });
  return exe;
}

export type Zepto8 = { play(name: string, file: Uint8Array): Uint8Array[]; hear(sound: Sound): Uint8Array; print(program: string): string };
// zepto8, or null when this host cannot compile it.
export async function zepto8(): Promise<Zepto8 | null> {
  const exe = await compile();
  if (exe === null) return null;
  const run = (what: string, files: [name: string, bytes: Uint8Array][], gives: boolean): Buffer => {
    const folder = join(FOLDER, `run.${process.pid}`);
    mkdirSync(folder, { recursive: true });
    const paths = files.map(([name, bytes]) => {
      writeFileSync(join(folder, name), bytes);
      return join(folder, name);
    });
    const out = join(folder, 'out');
    const printed = execFileSync(exe, [what, ...paths, ...(gives ? [out] : [])], { cwd: FOLDER, env: { ...process.env, HOME: folder }, maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] });
    const result = gives ? readFileSync(out) : printed;
    rmSync(folder, { recursive: true });
    return result;
  };
  const words = (v: number[]): Uint8Array => new Uint8Array(Int32Array.from(v).buffer);
  return {
    play(name, file) {
      const out = run('cartridge', [[/\.png$/.test(name) ? 'game.p8.png' : 'game.p8', file], ['held', Uint8Array.from({ length: FRAMES * 2 }, (_, i) => held(i >> 1)[i & 1])]], true);
      return Array.from({ length: FRAMES }, (_, k) => out.subarray(k * STATE, (k + 1) * STATE));
    },
    hear({ memory, events }) {
      const kinds = { sfx: 1, music: 2, poke: 3 };
      return run('sound', [['memory', memory], ['events', words([...events.flatMap(({ at, kind, args }) => [at, kinds[kind], ...args]), SAMPLES, 0, 0, 0, 0, 0])]], true);
    },
    print: (program) => run('lua', [['program', Buffer.from(program, 'latin1')]], false).toString('latin1'),
  };
}
