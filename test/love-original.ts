// The original LÖVE 11.5 (https://love2d.org, zlib licence), for the test that compares UGM's checks with it: the program that LÖVE's makers
// published for Linux is fetched at test time and never stored in this repository. It draws with this host's Mesa, without a graphics card,
// on a screen that nobody sees (Xvfb).

import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { type Files, type Picture } from '../checks/love.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';

const PROGRAM = 'https://github.com/love2d/love/releases/download/11.5/love-11.5-x86_64.AppImage';
const PROGRAM_SHA256 = '65a673406431eff7167a15a032bf7a2e4ba50108e091eb7b176465831f9b5e00';

export interface Original {
  // The version of Mesa, which decides the colour of some dots.
  readonly mesa: string;
  run(game: Files): { text: string; pictures: Picture[] };
}

// Null when this host cannot run it.
export async function love(): Promise<Original | null> {
  if (process.platform !== 'linux' || process.arch !== 'x64' || spawnSync('sh', ['-c', 'command -v xvfb-run']).status !== 0) return null;
  const folder = join(root, '.cache', 'love', '11.5');
  if (!existsSync(folder)) {
    const file = await nodeEnv.fetch(PROGRAM);
    if (createHash('sha256').update(file).digest('hex') !== PROGRAM_SHA256) throw new Error('the program is not the one that this test was made with');
    mkdirSync(dirname(folder), { recursive: true });
    const partial = mkdtempSync(`${folder}.`);
    writeFileSync(join(partial, 'love.AppImage'), file);
    chmodSync(join(partial, 'love.AppImage'), 0o755);
    execFileSync('./love.AppImage', ['--appimage-extract'], { cwd: partial, stdio: 'ignore' });
    renameSync(join(partial, 'squashfs-root'), folder);
    rmSync(partial, { recursive: true });
  }
  const run = (game: Files): { text: string; pictures: Picture[] } => {
    const place = mkdtempSync(join(tmpdir(), 'love-'));
    try {
      const files = join(place, 'game');
      for (const f of game) {
        if (f.name.split('/').includes('..')) throw new Error(`${f.name} is outside the game's folder`);
        mkdirSync(dirname(join(files, f.name)), { recursive: true });
        writeFileSync(join(files, f.name), f.bytes);
      }
      // Without -noreset, Xvfb starts anew when its last program ends, and can miss the signal to end that xvfb-run sends it then.
      const { stdout, error } = spawnSync('xvfb-run', ['-a', '-s', '-screen 0 1280x1024x24 -noreset', join(folder, 'bin', 'love'), files], {
        encoding: 'latin1', maxBuffer: 1 << 28, timeout: 300_000,
        env: { PATH: process.env.PATH, HOME: place, LD_LIBRARY_PATH: join(folder, 'lib'), SDL_AUDIODRIVER: 'dummy', ALSOFT_DRIVERS: 'null', ALSOFT_LOGLEVEL: '0', LIBGL_ALWAYS_SOFTWARE: '1' },
      });
      if (error) throw error;
      const saved = join(place, '.local', 'share', 'love');
      const pictures = (existsSync(saved) ? readdirSync(saved, { recursive: true, encoding: 'utf8' }) : []).flatMap((name) => {
        const at = /(?:^|\/)picture-(\d+)-(\d+)-(\d+)$/.exec(name);
        return at ? [{ n: Number(at[1]), width: Number(at[2]), height: Number(at[3]), rgba: new Uint8Array(readFileSync(join(saved, name))) }] : [];
      }).sort((a, b) => a.n - b.n);
      return { text: stdout.replaceAll('\r\n', '\n'), pictures };
    } finally {
      rmSync(place, { recursive: true, force: true });
    }
  };
  const said = run([{ name: 'main.lua', bytes: new TextEncoder().encode('print(love.graphics.getRendererInfo()) love.event.quit()') }]).text;
  return { mesa: /Mesa (\d+\.\d+)/.exec(said)?.[1] ?? 'none', run };
}
