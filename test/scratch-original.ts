// Scratch's own program, for the test that compares UGM's checks with it: scratch-vm, which plays projects, and scratch-render, which
// draws them, as Scratch published them in its packages (https://www.npmjs.com/package/scratch-vm, BSD-3-Clause until November 2024).
// They are fetched when the test runs, never stored in this repository, and run in a browser without a window.
//
// Three things are not left to the browser, so that a project gives the same each time: the time, which goes on by a thirtieth of a second
// with each frame and a little with each time that it is asked for; the random numbers, which are those of machines/scratch; and the
// functions of test/fdlibm.ts.

import type { Browser, Page } from 'playwright-core';
import { gunzipSync } from 'node:zlib';
import { tarFile } from '../checks/formats.ts';
import { HIGH, resultOf, WIDE, written, type Project, type Result, type Target } from '../checks/scratch-recorded.ts';
import { sha256 } from '../src/sha256.ts';
import { nodeEnv } from './corpus.ts';
import { fdlibm } from './fdlibm.ts';

// Each package's name, its version and the SHA-256 of its archive, in the order in which a page needs them.
const PACKAGES = [
  ['scratch-storage', '3.0.39', '3e698fe4fd205710bf0b887a933a6394f9f1da8e70266a6c96cf0ecb94dcdda1'],
  ['scratch-svg-renderer', '2.5.46', '3d78d704c5eb54018b597f5483b8563e2a9ef57e380bc92c80cb973846b8bec9'],
  ['scratch-render', '1.2.126', '330d9eaadb1d2e7437d05863b62cb639f905e052ef6ce40524052fe8497b0240'],
  ['scratch-vm', '4.8.115', 'a603fdc8df7e22943056d5503f4c48e0e01ec34ead07ba88ff3321fc8b63756a'],
];
export const ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

async function scripts(): Promise<string[]> {
  return Promise.all(PACKAGES.map(async ([name, version, digest]) => {
    const packed = await nodeEnv.fetch(`https://registry.npmjs.org/${name}/-/${name}-${version}.tgz`);
    if (sha256(packed) !== digest) throw new Error(`the package ${name} ${version} is not the one that this test was made with`);
    const text = new TextDecoder().decode(tarFile(new Uint8Array(gunzipSync(packed)), `package/dist/web/${name}.js`));
    // What Scratch names its things by is random too, and must not take the numbers of the project's blocks.
    return text.replace(/Math\.random\(\)( \* soupLength|\*[a-z]+\))/g, (all) => all.replace('Math.random', '(window.forNames ?? Math.random)'));
  }));
}

/* eslint-disable @typescript-eslint/no-explicit-any */
// What runs in the page, for each project from the beginning. `asked`: the time that a project's blocks have taken by asking for it, in
// milliseconds.
async function begin(bytes: number[]): Promise<void> {
  const w = window as any;
  const FRAME = 1000 / 30;
  const own = w.own ??= { random: Math.random.bind(Math), now: Date.now.bind(Date), setTimeout: window.setTimeout.bind(window) };
  Math.random = own.random;
  Date.now = own.now;
  w.setTimeout = own.setTimeout;
  document.body.innerHTML = '<canvas width="480" height="360" style="width: 480px; height: 360px"></canvas>';
  const render = new w.ScratchRender(document.querySelector('canvas'), -240, 240, -180, 180);
  render.resize(960, 720);
  const vm = new w.VirtualMachine();
  vm.attachStorage(new w.ScratchStorage.ScratchStorage());
  vm.attachRenderer(render);
  vm.attachV2BitmapAdapter(new w.ScratchSVGRenderer.BitmapAdapter());
  await vm.loadProject(Uint8Array.from(bytes).buffer);
  await new Promise((r) => setTimeout(r, 300));
  const runtime = vm.runtime;
  runtime.currentStepTime = FRAME;

  // The numbers of splitmix64, from 0 on.
  const MASK = (1n << 64n) - 1n;
  let state = 0n;
  w.forNames = own.random;
  Math.random = () => {
    state = state + 0x9E3779B97F4A7C15n & MASK;
    let a = (state ^ state >> 30n) * 0xBF58476D1CE4E5B9n & MASK;
    a = (a ^ a >> 27n) * 0x94D049BB133111EBn & MASK;
    return Number((a ^ a >> 31n) >> 11n) / 2 ** 53;
  };

  let frame = 0;
  let asked = 0;
  Date.now = () => Math.floor(1.7e12 + frame * FRAME + Math.min(asked += 0.02, 33));
  runtime.updateCurrentMSecs();
  // What is to happen later happens between two frames.
  const soon = own.setTimeout;
  let later: { due: number; what: () => void }[] = [];
  w.setTimeout = (what: () => void, ms: number) => (ms > 0 ? later.push({ due: frame * FRAME + ms, what }) : soon(what, 0));
  w.play = () => {
    frame++;
    asked = 0;
    runtime._step();
    const until = (frame + 1) * FRAME + 1e-6;
    const now = later.filter((l) => l.due <= until).sort((a, b) => a.due - b.due);
    later = later.filter((l) => l.due > until);
    for (const { what } of now) what();
    render.draw();
    return new Promise((r) => soon(r, 0));
  };
  w.targets = () => runtime.targets.map((t: any) => ({ t, layer: t.getLayerOrder() })).sort((a: any, b: any) => a.layer - b.layer).map(({ t }: any) => [
    t.getName(), t.isOriginal, t.x, t.y, t.direction, t.size, t.currentCostume, t.visible, t.draggable, t.volume, t.rotationStyle,
    // An effect that a clone was given as null works as 0.
    Object.values(t.effects).map((e) => e ?? 0),
    Object.values(t.variables).filter((v: any) => v.type !== 'broadcast_msg').map((v: any) => [v.name, v.value]),
  ]);
  w.vm = vm;
  w.render = render;
  render.draw();
  vm.postIOData('mouse', { x: 240, y: 180, canvasWidth: 480, canvasHeight: 360 });
  vm.greenFlag();
}

async function played({ frames, deeds, writtenBy }: { frames: number; deeds: Project['deeds']; writtenBy: string }): Promise<{ held: string[]; dots: string }> {
  const { vm, render, play, targets } = window as any;
  const text = (0, eval)(`(${writtenBy})`) as (t: Target[]) => string;
  const held: string[] = [];
  let next = 0;
  let down = false;
  for (let frame = 1; frame <= frames; frame++) {
    for (; next < deeds.length && deeds[next].frame <= frame; next++) {
      const { mouse, key } = deeds[next];
      if (mouse) {
        vm.postIOData('mouse', { x: mouse[0], y: mouse[1], canvasWidth: 480, canvasHeight: 360, ...(mouse[2] === down ? {} : { isDown: mouse[2] }) });
        down = mouse[2];
      }
      if (key) vm.postIOData('keyboard', { key: key[0], isDown: key[1] });
    }
    await play();
    held.push(text(targets()));
  }
  const copy = document.createElement('canvas');
  [copy.width, copy.height] = [960, 720];
  const pen = copy.getContext('2d')!;
  render.draw();
  pen.drawImage(render.canvas, 0, 0);
  const dots = pen.getImageData(0, 0, 960, 720).data;
  // A page may have only a few of these at a time.
  render.gl.getExtension('WEBGL_lose_context').loseContext();
  let all = '';
  for (let i = 0; i < dots.length; i += 4) all += String.fromCharCode(dots[i], dots[i + 1], dots[i + 2]);
  return { held, dots: btoa(all) };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

// Opens a page with Scratch's own program, which gives what the program does with one project after another.
export async function original(browser: Browser): Promise<(project: Project) => Promise<Result>> {
  const page: Page = await browser.newPage();
  await page.evaluate(fdlibm);
  for (const content of await scripts()) await page.addScriptTag({ content });
  return async ({ bytes, deeds, frames }) => {
    await page.evaluate(begin, [...bytes]);
    const { held, dots } = await page.evaluate(played, { frames, deeds, writtenBy: written.toString() });
    const rgb = Buffer.from(dots, 'base64');
    if (rgb.length !== WIDE * HIGH * 3) throw new Error('the picture has another size');
    return resultOf(held, (at) => rgb[at * 3] << 16 | rgb[at * 3 + 1] << 8 | rgb[at * 3 + 2]);
  };
}
