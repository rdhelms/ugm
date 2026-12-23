// WASM-4's own runtimes (https://github.com/aduros/wasm4, ISC), run by the tests that compare UGM's checks with them:
// the drawing of its web runtime (runtimes/web/src/framebuffer.ts), called by a program that runs on the WebAssembly of
// this JavaScript engine, and the sound of its native runtime (runtimes/native/src/apu.c), compiled by the host's C
// compiler with a driver of this project's (test/wasm4-oracle.c). Their sources are fetched at test time, never stored
// in this repository.

import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { FRAMES, REVISION, SHOWN, held, type Run } from '../checks/wasm4-runtime.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';

const FOLDER = join(root, '.cache', 'wasm4', REVISION);
const source = async (path: string): Promise<string> =>
  new TextDecoder().decode(await nodeEnv.fetch(`https://raw.githubusercontent.com/aduros/wasm4/${REVISION}/runtimes/${path}`));

type Framebuffer = {
  clear(): void;
  blit(...a: unknown[]): void;
  drawText(text: Uint8Array | Uint16Array, x: number, y: number): void;
} & Record<'drawLine' | 'drawHLine' | 'drawVLine' | 'drawOval' | 'drawRect', (...a: number[]) => void>;

// The web runtime's Framebuffer.
export async function framebuffer(): Promise<new (memory: ArrayBuffer) => Framebuffer> {
  mkdirSync(FOLDER, { recursive: true });
  writeFileSync(join(FOLDER, 'constants.ts'), await source('web/src/constants.ts'));
  const file = join(FOLDER, 'framebuffer.ts');
  writeFileSync(file, (await source('web/src/framebuffer.ts')).replace('"./constants"', '"./constants.ts"')); // as Node names a module
  return ((await import(pathToFileURL(file).href)) as { Framebuffer: new (memory: ArrayBuffer) => Framebuffer }).Framebuffer;
}

// A program's first `frames` frames, with what the web runtime's runtime.ts does around it, or fewer if it stops.
export function play(Screen: new (memory: ArrayBuffer) => Framebuffer, program: Uint8Array, frames = FRAMES): Run {
  const memory = new WebAssembly.Memory({ initial: 1, maximum: 1 });
  const buffer = memory.buffer as ArrayBuffer;
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  [0xe0f8cf, 0x86c06c, 0x306850, 0x071821].forEach((c, k) => view.setUint32(4 + 4 * k, c, true));
  view.setUint16(0x14, 0x1203, true);
  view.setUint16(0x1a, 0x7fff, true);
  view.setUint16(0x1c, 0x7fff, true);
  const screen = new Screen(buffer);
  const disk = new Uint8Array(1024);
  let size = 0;
  let tones: number[] = [];
  const blitSub = (at: number, ...a: number[]): void => screen.blit(new Uint8Array(buffer, at), ...a.slice(0, 7), ...[1, 2, 4, 8].map((bit) => a[7] & bit));
  const env = {
    memory,
    blitSub,
    blit: (at: number, x: number, y: number, w: number, h: number, flags: number) => blitSub(at, x, y, w, h, 0, 0, w, flags),
    line: screen.drawLine.bind(screen),
    hline: screen.drawHLine.bind(screen),
    vline: screen.drawVLine.bind(screen),
    oval: screen.drawOval.bind(screen),
    rect: screen.drawRect.bind(screen),
    text: (at: number, x: number, y: number) => screen.drawText(new Uint8Array(buffer, at), x, y),
    textUtf8: (at: number, n: number, x: number, y: number) => screen.drawText(new Uint8Array(buffer, at, n), x, y),
    textUtf16: (at: number, n: number, x: number, y: number) => screen.drawText(new Uint16Array(buffer, at, n >> 1), x, y),
    tone: (...a: number[]) => void tones.push(...a.map((v) => v >>> 0)),
    diskr: (at: number, n: number) => {
      const read = Math.min(n, size);
      new Uint8Array(buffer, at).set(new Uint8Array(disk.buffer, 0, read));
      return read;
    },
    diskw: (at: number, n: number) => {
      const from = new Uint8Array(buffer, at, Math.min(n, 1024));
      disk.set(from);
      return (size = from.length);
    },
    trace() {}, traceUtf8() {}, traceUtf16() {}, tracef() {},
  };
  const run: Run = { frames: [], stopped: false, memory: new Uint8Array(65536), disk: new Uint8Array(1026) };
  try {
    const { exports } = new WebAssembly.Instance(new WebAssembly.Module(program as BufferSource), { env });
    const call = (name: string): void => { if (typeof exports[name] === 'function') (exports[name] as () => void)(); };
    call('_start');
    call('_initialize');
    for (let frame = 0; frame < frames; frame++) {
      const { pads, mouse } = held(frame);
      bytes.set(pads, 0x16);
      if (mouse) {
        view.setUint16(0x1a, mouse[0], true);
        view.setUint16(0x1c, mouse[1], true);
        bytes[0x1e] = mouse[2];
      }
      if (frame === 0) call('start');
      else if ((bytes[0x1f] & 1) === 0) screen.clear();
      call('update');
      run.memory = bytes.slice();
      run.disk = Uint8Array.from([size & 0xff, size >> 8, ...disk]);
      run.frames.push({ tones, shown: run.memory.slice(0, SHOWN) });
      tones = [];
    }
  } catch (e) {
    if (!(e instanceof WebAssembly.RuntimeError || e instanceof RangeError)) throw e;
    run.stopped = true;
  }
  return run;
}

// The native runtime's sound: what the driver writes for the lines it reads (test/wasm4-oracle.c); null when the host
// has no C compiler.
export async function sound(): Promise<((lines: string) => Uint8Array) | null> {
  if (spawnSync('cc', ['--version']).status !== 0) return null;
  mkdirSync(FOLDER, { recursive: true });
  for (const name of ['apu.c', 'apu.h']) writeFileSync(join(FOLDER, name), await source(`native/src/${name}`));
  const exe = join(FOLDER, 'sound');
  execFileSync('cc', ['-O1', '-w', '-std=gnu11', `-I${FOLDER}`, '-o', exe, join(root, 'test', 'wasm4-oracle.c'), join(FOLDER, 'apu.c'), '-lm']);
  return (lines) => new Uint8Array(execFileSync(exe, { input: lines, maxBuffer: 1 << 28 }));
}
