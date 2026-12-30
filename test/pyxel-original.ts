// The original Pyxel 3.0.8 (https://github.com/kitao/pyxel, MIT), for the test that compares UGM's checks with it: the package that Pyxel's makers
// published for Python on Linux is fetched at test time and never stored in this repository. It runs without a window, one picture after the other.

import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { type Files, KEYS, lengthOf, PACKAGE, PACKAGE_SHA256, type Picture, programFiles, savedAs, SECONDS, SOUNDS, STRIDE } from '../checks/pyxel.ts';
import { unzip } from '../web/zip.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';

// Runs the program argv[1], writes the pictures, and presses the keys of argv[2].
const RUNNER = `import sys, os, json
import pyxel, runpy
path, plan = sys.argv[1], json.loads(sys.argv[2])
first, flip, n = pyxel.init, pyxel.flip, 0
TYPES = 'abcdefghijklmnopqrstuvwxyz1234567890\\r\\x1b\\x08\\t '
def press():
    for k in plan['keys']:
        if k['at'] == n: pyxel.set_btn(ord(TYPES[k['usage'] - 4]) if k['usage'] < 45 else 0x40000000 | k['usage'], k['down'])
def shot():
    global n
    n += 1
    if n % plan['each'] == 0:
        colours = [bytes((c >> 16, c >> 8 & 255, c & 255, 255)) for c in pyxel.colors]
        with open(os.path.join(plan['out'], f'{n}-{pyxel.width}-{pyxel.height}'), 'wb') as f: f.write(b''.join([colours[v] for v in bytes(pyxel.screen.data_ptr())]))
    if n >= plan['pictures']: os._exit(0)
def init(*a, **k):
    here = os.getcwd()
    k.pop('display_scale', None)
    first(*a, **k, headless=True)
    os.chdir(here)
    os.chdir(os.path.dirname(path))
def run(update, draw):
    while True:
        press()
        update()
        draw()
        shot()
        pyxel._advance_headless_frame()
def next_picture():
    shot()
    flip()
    press()
def show():
    while True: next_picture()
pyxel.init, pyxel.run, pyxel.flip, pyxel.show = init, run, next_picture, show
sys.path.insert(0, os.path.dirname(path))
sys.argv = [path]
runpy.run_path(path, run_name='__main__')
`;

export interface Original {
  pictures(name: string): Promise<Picture[]>;
  samples(name: string): Promise<string>;
}

// Null when this host cannot run it.
export async function pyxel(): Promise<Original | null> {
  if (process.platform !== 'linux' || process.arch !== 'x64') return null;
  if (spawnSync('python3', ['-I', '-c', 'import sys; sys.exit(sys.version_info < (3, 11))']).status !== 0) return null;
  const folder = join(root, '.cache', 'pyxel', '3.0.8');
  if (!existsSync(folder)) {
    const file = await nodeEnv.fetch(PACKAGE);
    if (createHash('sha256').update(file).digest('hex') !== PACKAGE_SHA256) throw new Error('the package is not the one that this test was made with');
    mkdirSync(dirname(folder), { recursive: true });
    const partial = mkdtempSync(`${folder}.`);
    write(partial, (await unzip(file)).files);
    renameSync(partial, folder);
  }
  const inPlace = <T>(files: Files, run: (place: string, python: (...args: string[]) => void) => T): T => {
    const place = mkdtempSync(join(tmpdir(), 'pyxel-'));
    try {
      write(place, files);
      return run(place, (...args) => void execFileSync('python3', args, {
        cwd: place, stdio: ['ignore', 'ignore', 'pipe'], timeout: 300_000,
        env: { PATH: process.env.PATH, HOME: place, PYTHONPATH: folder, PYTHONDONTWRITEBYTECODE: '1', PYXEL_HEADLESS_STEP: '1' },
      }));
    } finally {
      rmSync(place, { recursive: true, force: true });
    }
  };
  return {
    async pictures(name) {
      const { main, files } = await programFiles(nodeEnv, name);
      return inPlace(files, (place, python) => {
        const out = join(place, 'pictures of the test');
        mkdirSync(out);
        python('-c', RUNNER, join(place, main), JSON.stringify({ keys: KEYS, ...lengthOf(name), out }));
        return readdirSync(out).map((f) => f.split('-').map(Number)).sort((a, b) => a[0] - b[0])
          .map(([n, width, height]) => ({ width, height, rgba: new Uint8Array(readFileSync(join(out, `${n}-${width}-${height}`))) }));
      });
    },
    async samples(name) {
      const { files } = await programFiles(nodeEnv, '18_audio_playback');
      return inPlace(files, (place, python) => {
        python('-c', savedAs(SOUNDS[name], 'sound.wav').replace('init(8, 8)', 'init(8, 8, headless=True)'));
        const wave = readFileSync(join(place, 'sound.wav'));
        const from = wave.indexOf('data', 12, 'latin1') + 8;
        const out = Buffer.alloc(2 * Math.ceil((22050 * SECONDS) / STRIDE));
        for (let i = 0; i * 2 < out.length; i++) out.writeInt16LE(wave.readInt16LE(from + 2 * i * STRIDE), i * 2);
        return out.toString('base64');
      });
    },
  };
}
function write(place: string, files: Files): void {
  for (const f of files) {
    if (f.name.endsWith('/')) continue;
    if (f.name.split('/').includes('..')) throw new Error(`${f.name} is outside the folder`);
    mkdirSync(dirname(join(place, f.name)), { recursive: true });
    writeFileSync(join(place, f.name), f.bytes);
  }
}
