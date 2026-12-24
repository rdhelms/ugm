// TIC-80's own core (https://github.com/nesbox/TIC-80, MIT), for the test that compares UGM's checks with it: its source is
// fetched when the test runs, never stored in this repository, and compiled by the host's C compiler with a driver of
// this project's (test/tic80-original.c). Its library for the samples of sound is left out: only its header's names are declared.

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { held, REVISION, STATE, type Run } from '../checks/tic80-core.ts';
import { root } from './load.ts';
import { luaSource, OPTIONS } from './lua-original.ts';

const FOLDER = join(root, '.cache', 'tic80', REVISION);
const SOUND = `typedef struct blip_t blip_buffer_t;
blip_buffer_t* blip_new(int);
void blip_delete(blip_buffer_t*);
void blip_set_rates(blip_buffer_t*, double, double);
void blip_add_delta(blip_buffer_t*, unsigned, int);
void blip_end_frame(blip_buffer_t*, unsigned);
int blip_read_samples(blip_buffer_t*, short*, int, int);
`;
const PARTS = [
  'core/core', 'core/draw', 'core/io', 'core/sound', 'tic', 'cart', 'tools', 'tilesheet', 'script', 'fftdata', 'vqtdata', 'ext/fft', 'ext/vqt', 'ext/vqt_kernel',
  'ext/kiss_fft', 'ext/kiss_fftr', 'api/lua', 'api/luaapi', 'api/parse_note', 'studio/project',
];
const LUA_PROGRAMS = ['lua.c', 'luac.c'];

async function compile(): Promise<string | null> {
  const lua = await luaSource();
  if (lua === null || spawnSync('git', ['--version']).status !== 0) return null;
  const exe = join(FOLDER, 'core');
  if (existsSync(exe)) return exe;
  const source = join(FOLDER, `source.${process.pid}`);
  mkdirSync(join(source, 'ugm'), { recursive: true });
  const git = (...a: string[]): void => void execFileSync('git', ['-C', source, ...a], { stdio: 'ignore' });
  git('init');
  git('fetch', '--depth', '1', 'https://github.com/nesbox/TIC-80', REVISION);
  git('checkout', REVISION, '--', 'include', 'src', 'build/assets');
  writeFileSync(join(source, 'ugm', 'blip_buf.h'), SOUND);
  const partial = `${exe}.${process.pid}`;
  execFileSync('cc', [
    ...OPTIONS.map((o) => (o === '-std=gnu99' ? '-std=gnu11' : o)), '-Drand=ugm_rand', '-Dsrand=ugm_srand', '-DRAND_MAX=2147483647',
    '-DBUILD_DEPRECATED', '-DTIC_RUNTIME_STATIC', '-DTIC_BUILD_WITH_LUA', '-DTIC80_FFT_UNSUPPORTED',
    ...[join(source, 'include'), join(source, 'src'), lua, join(source, 'ugm')].map((d) => `-I${d}`), '-o', partial, join(root, 'test', 'tic80-original.c'),
    ...PARTS.map((f) => join(source, 'src', `${f}.c`)), ...readdirSync(lua).filter((f) => f.endsWith('.c') && !LUA_PROGRAMS.includes(f)).map((f) => join(lua, f)), '-lm',
  ], { stdio: 'pipe' });
  renameSync(partial, exe);
  return exe;
}

// What the core gives for a cartridge's file, when its program is told the times that UGM's was; or null when this host cannot compile it.
export async function core(): Promise<((file: Uint8Array, times: number[][]) => Run) | null> {
  const exe = await compile();
  return exe === null ? null : ((file, times) => {
    const [cartridge, script] = ['cartridge', 'script'].map((name) => join(FOLDER, `${name}.${process.pid}`));
    writeFileSync(cartridge, file);
    writeFileSync(script, Uint32Array.from(times.flatMap((told, frame) => {
      const { pads, mouse: [x, y, b], keys } = held(frame);
      // The host's second button is the right one, and TIC-80's second the middle one.
      return [pads[0] | (pads[1] << 8), x | (y << 8) | ((b & 1) << 16) | ((b & 4) << 15) | ((b & 2) << 17), keys.reduce((all, k, i) => all | ((k + 1) << (8 * i)), 0), told.length, ...told];
    })));
    const out = execFileSync(exe, [cartridge, script], { maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'ignore'] });
    const FRAME = 98304 + 16384 + 256 * 144 * 4 + 1;
    return Array.from({ length: out.length / FRAME }, (_, f) => {
      const o = out.subarray(f * FRAME, (f + 1) * FRAME);
      const bank = o[FRAME - 1];
      // UGM has bank 0 in memory's first 16 KiB and bank 1 after memory; the core has there the bank that is chosen, and the other.
      const state = new Uint8Array(STATE);
      state.set(o.subarray(0, 114688));
      if (bank === 1) {
        state.set(o.subarray(98304, 114688), 0);
        state.set(o.subarray(0, 16384), 98304);
      }
      state[114688] = bank;
      for (let i = 0; i < 256 * 144; i++) state.set(o.subarray(114688 + i * 4, 114691 + i * 4), 114689 + i * 3);
      return { state, times: times[f] };
    });
  });
}
