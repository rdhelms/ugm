// The site in the engines of the browsers other than Chrome (webdriver.ts): what a person comes to first works in each, and each
// computes what the reference interpreter computes. browser.test.ts checks the app itself, in Chromium.
//
// It runs where UGM_ENGINES names the engines to run, separated by commas: in the engines job of ci.yml, and on a host that
// has their drivers.

import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, partsOnlyTest as test } from './part.ts';
import { root } from './load.ts';
import { Driven, hasDriver, type Engine } from './webdriver.ts';
import { serve } from '../web/serve.ts';

const dist = join(root, 'dist');
const GOLDEN = 'c72d826783117cefa39ccc0b03cfe6698741a37b843face437a85b207d08de30'; // from determinism.test.ts
const engines = (process.env.UGM_ENGINES ?? '').split(',').filter(Boolean) as Engine[];

// A test in an engine of its own, on a site of its own.
const inEngine = (engine: Engine, name: string, f: (page: Driven, site: { url: string; close: () => Promise<void> }) => Promise<void>) => test(`${engine}: ${name}`, async () => {
  assert.ok(existsSync(join(dist, 'index.html')), 'build the site first: node web/build.ts');
  assert.ok(hasDriver(engine), `this host lacks ${engine}'s driver`);
  const site = await serve(dist);
  try {
    const page = await Driven.start(engine);
    try {
      await f(page, site);
    } finally {
      await page.stop();
    }
  } finally {
    await site.close();
  }
});

const tick = (page: Driven): Promise<number> => page.run(() => Number(document.getElementById('status')!.dataset.tick ?? 0));
const plays = async (page: Driven, what: string): Promise<void> => {
  await page.until(`${what} is open`, () => document.body.dataset.ready !== undefined);
  const from = await tick(page);
  await page.until(`${what} runs`, (from: number) => Number(document.getElementById('status')!.dataset.tick) > from, from);
  assert.equal(await page.run(() => document.getElementById('error')!.textContent), '');
};

// Whether a canvas is there and shows more than one colour.
const drawn = (selector: string): boolean => {
  const c = document.querySelector<HTMLCanvasElement>(selector);
  if (!c?.width || !c.height) return false;
  const pixels = new Uint32Array(c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data.buffer);
  return pixels.some((p) => p !== pixels[0]);
};

for (const engine of engines) describe(engine, () => {
  // Nothing of the site is in the browser yet, whose service worker comes while the page loads the game.
  inEngine(engine, 'a game that is the first page that a person opens plays, answers their keys, and plays without a connection', async (page, site) => {
    await page.open(`${site.url}play/?machine=square`);
    await plays(page, 'the first page');
    const y = () => page.run(() => Number(document.querySelector<HTMLElement>('#state tr[data-path="y"]')?.dataset.value));
    await page.click('#views [data-view="inside"]');
    await page.click('#state-panel > summary');
    await page.until('the state is in sight', () => document.querySelector('#state tr[data-path="y"]') !== null);
    const before = await y();
    await page.key('keyDown', '\uE015');
    await page.until('the square moves down', (before: number) => Number(document.querySelector<HTMLElement>('#state tr[data-path="y"]')!.dataset.value) > before, before);
    await page.key('keyUp', '\uE015');

    await page.open(`${site.url}play/?machine=glide`);
    await plays(page, 'the second game');
    await page.until('the browser keeps the game', async () => {
      const kept = await caches.open('ugm-offline');
      const games = await kept.match(`${location.origin}/kept-by-offline-worker/games`);
      return await kept.match(`${location.origin}/kept-by-offline-worker/page`) !== undefined && games !== undefined && '?machine=glide' in await games.json();
    });
    await site.close();
    await page.open(`${site.url}play/?machine=glide`);
    await plays(page, 'the game without a connection');
  });

  // The driver's windows keep nothing once they close, as private ones do, which in WebKit take no Blob into the browser's storage.
  inEngine(engine, 'a game is kept with its picture among the person’s games, and its saves go to a file', async (page, site) => {
    await page.open(`${site.url}play/?machine=dmg&play=2048`);
    await plays(page, 'the game');
    await page.until('it draws', drawn, '#screens canvas');
    await page.click('#pause');
    await page.click('#saves-save');
    await page.until('the saves are in a file', () => document.getElementById('saves-said')!.textContent!.startsWith('Saved to a file.'));
    await page.open(`${site.url}play/`);
    await page.until('its picture is in the library', drawn, '#your-games a.card canvas');
  });

  // The scripted run of determinism.test.ts on every tier, as browser.test.ts runs it in Chromium.
  inEngine(engine, 'every tier gives the reference interpreter’s state', async (page, site) => {
    await page.open(`${site.url}play/`);
    await page.until('the library shows', () => document.body.dataset.view === 'library');
    const hashes = await page.run(async () => {
      const load = (path: string) => import(path); // modules of the built site, not of this repository
      const core = await load('/play/src/index.js');
      const compile = await load('/play/src/compile.js');
      const { closures } = await load('/play/src/closure.js');
      const { wasm, prepareWasm } = await load('/play/src/wasm.js');
      const { machine } = await load('/play/machines/square.js');
      const design = core.elaborate(machine.sources, 'square');
      const program = await load(`/play/compiled/${compile.programModule(design).key}.js`);
      await prepareWasm(design);
      const tiers = { reference: undefined, compiled: compile.precompiled([program]), closure: closures, wasm };
      return Object.fromEntries(Object.entries(tiers).map(([name, tier]) => {
        const s = tier === undefined ? new core.Session(design) : new core.Session(design, tier);
        s.load('cartridge', Uint8Array.from(atob(machine.content.storages.cartridge.base64), (c) => c.charCodeAt(0)));
        s.load('counter', new Uint8Array([0xfe, 0x00]));
        s.setInput('buttons', 0b10010n);
        s.run(3072 * 3 + 17);
        s.setInput('buttons', 0b01001n);
        s.run(3072 * 2);
        s.setInput('buttons', 0n);
        s.run(500);
        return [name, s.hash()];
      }));
    });
    assert.deepEqual(hashes, { reference: GOLDEN, compiled: GOLDEN, closure: GOLDEN, wasm: GOLDEN });
  });
});
