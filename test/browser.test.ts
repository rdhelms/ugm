// Checks of the app in a real browser (Chromium, driven by Playwright), against the built site in dist/.

import { after, beforeEach } from 'node:test';
import { describe, measuredTest, partsOnlyTest as test } from './part.ts'; // every test here needs a browser
import assert from 'node:assert/strict';
import { closeSync, cpSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { crc32, inflateRawSync } from 'node:zlib';
import { chromium, devices, type Browser, type BrowserContext, type BrowserContextOptions, type Page } from 'playwright-core';
import { serve } from '../web/serve.ts';
import { listings, machines, readCatalog, releaseFiles, servedMedium, versionOf } from '../web/build.ts';
import { choicesAmong, choicesOf, playedWords, type Choice } from '../web/genres.ts';
import { playedOf, readyToPlay } from '../web/listing.ts';
import { pngSize } from '../web/pictures.ts';
import { declaredPolicy, scriptedPolicy, staticPolicy } from '../web/site/pages.ts';
import { amigaBootRom } from '../checks/amiga-boot.ts';
import { CPS1 } from '../checks/cps1-mame.ts';
import { IREM_M72 } from '../checks/irem-m72-mame.ts';
import { KONAMI_052001 } from '../checks/konami-052001-mame.ts';
import { KONAMI_053251 } from '../checks/konami-053251-mame.ts';
import { KONAMI_TMNT } from '../checks/konami-tmnt-mame.ts';
import { NAMCO_MAPPY } from '../checks/namco-mappy-mame.ts';
import { NEMESIS } from '../checks/nemesis-mame.ts';
import { DOWNTOWN } from '../checks/downtown-mame.ts';
import { GALAXIAN } from '../checks/galaxian-mame.ts';
import { TAITO_F2 } from '../checks/taito-f2-mame.ts';
import { TAITO_X } from '../checks/taito-x-mame.ts';
import { OUTRUN } from '../checks/outrun-mame.ts';
import { SYSTEM16 } from '../checks/system16-mame.ts';
import { HANG_ON } from '../checks/hang-on-mame.ts';
import { X_BOARD } from '../checks/x-board-mame.ts';
import { Y_BOARD } from '../checks/y-board-mame.ts';
import { TNZS } from '../checks/tnzs-mame.ts';
import { CAPCOM_1984 } from '../checks/capcom-1984-mame.ts';
import { CAPCOM_8BIT } from '../checks/capcom-8bit-mame.ts';
import { IREM_M52 } from '../checks/irem-m52-mame.ts';
import { IREM_M62 } from '../checks/irem-m62-mame.ts';
import { WILLIAMS } from '../checks/williams-6809-mame.ts';
import { ASTROCADE_ARCADE } from '../checks/astrocade-arcade-mame.ts';
import { EXIDY_1977 } from '../checks/exidy-1977-mame.ts';
import { EXIDY_440 } from '../checks/exidy-440-mame.ts';
import { EXIDY_6502 } from '../checks/exidy-6502-mame.ts';
import { GRIDLEE } from '../checks/gridlee-mame.ts';
import { LADY_BUG_BOARD } from '../checks/lady-bug-mame.ts';
import { MCR3 } from '../checks/mcr3-mame.ts';
import { MCR } from '../checks/mcr-mame.ts';
import { SETA } from '../checks/seta-mame.ts';
import { CAVE_68000 } from '../checks/cave-68000-mame.ts';
import { NAMCO_8BIT_BOARD } from '../checks/namco-8bit-mame.ts';
import { NAMCO_SYSTEM1 } from '../checks/namco-system1-mame.ts';
import { SNK_Z80 } from '../checks/snk-z80-mame.ts';
import { SNK68 } from '../checks/snk68-mame.ts';
import { STARFIRE } from '../checks/starfire-mame.ts';
import { VERTIGO } from '../checks/vertigo-mame.ts';
import { VICTORY } from '../checks/victory-mame.ts';
import { TECMO_BOARD } from '../checks/tecmo-board-mame.ts';
import { TOAPLAN1 } from '../checks/toaplan1-mame.ts';
import { TOAPLAN2 } from '../checks/toaplan2-mame.ts';
import { filesOf as romsOf, setOf, type BoardCheck } from '../checks/mame-board.ts';
import { build, RUNS } from '../checks/snes-ares.ts';
import { screenReader } from '../checks/zmachine-czech.ts';
import { atari2600Program, CONSOLES, LEAST_SPEED } from './consoles.ts';
import { paintProgram } from './uxn-programs.ts';
import { nrom, picture } from './nes-programs.ts';
import { numberedDisk, timesFound } from './atari-disks.ts';
import { colourDisc, musicDisc } from './playstation-discs.ts';
import { descriptionOf, eventsOf, fingerprint, noteName, noteOf, parseMod, replay, Session, sha256, sha256Of, snapshot, type Recording } from '../src/index.ts';
import { arrived, departed, newId, received, refusal, type Peer } from '../rooms/relay.ts';
import { ROOMS } from '../web/together.ts';
import { replayRecording } from '../web/replay.ts';
import { compiled } from '../src/compile.ts';
import { wasm } from '../src/wasm.ts';
import { makeStorages, rootWith, zipFolder, type FolderFile } from '../web/setup.ts';
import { unzip as unzipEntries, zip } from '../web/zip.ts';
import { defaultBindings } from '../web/controls.ts';
import { allFiles, readFile } from '../web/fat.ts';
import { nodeEnv } from './corpus.ts';
import { pdfGreys, readTable } from './manual.ts';
import { Asm } from '../checks/asm86.ts';
import { dataAndMusic, filesystem } from '../checks/compact-discs.ts';
import { sci0ScreenLines } from '../checks/sci.ts';
import { machineDesign, machineSources, root } from './load.ts';
import { setsFor } from './mame-board.ts';
import { sha1, storagesOf } from '../web/sets.ts';
import { HARD_DISK_SECONDS, KEEP_CREATED, KEEP_WRITTEN, KQ1, KQ1_EGA_ROOM_1, KQ1_ROOM_1, KQ3, KQ3_EGA_ROOM_1, KQ3_KEYS, KQ3_SECONDS, KQ4, KQ4_ASKED, KQ4_CARD, KQ4_KEY_CELLS, KQ4_PAST, KQ4_PAST_AFTER, kq4Answer, kq4Key, kq4Question, keepHardDiskFolder, TONE_SECONDS, toneFolder, VGA_SECONDS, vgaColour, vgaFolder, vgaPixel, sbFolder, CARD_SECONDS, PC_SPEED, PC_LEAST_SPEED, mouseFolder, MOUSE_SECONDS, MOUSE_STATE } from './ibmpc.ts';

const dist = join(root, 'dist');
const GOLDEN = 'c72d826783117cefa39ccc0b03cfe6698741a37b843face437a85b207d08de30'; // from determinism.test.ts
const FRAME = 3072; // ticks per frame of the square machine

let server: { url: string; close: () => Promise<void> };
let browser: Browser;
let scratch: string;

// The server and the browser start before the first test that runs, so that a part (part.ts) without any of this
// file's tests starts neither, and they stop when the file ends.
let started: Promise<void> | null = null;
const start = (): Promise<void> => (started ??= (async () => {
  assert.ok(existsSync(join(dist, 'index.html')), 'build the site first: node web/build.ts');
  server = await serve(dist);
  // Browsers that play together connect directly (WebRTC) by the addresses of this computer, which Chromium otherwise
  // hides behind names that only a network that resolves them (mDNS) can find.
  browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--disable-features=WebRtcHideLocalIpsWithMdns'] });
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (options) => {
    // The service worker (web/offline-worker.ts) answers a page's requests itself, so a test that holds, changes or counts them
    // does without it, as a browser that runs none does; the tests of playing without a connection ask for it.
    const context = await newContext({ serviceWorkers: 'block', ...options });
    const newPage = context.newPage.bind(context);
    context.newPage = async () => comesTo(await newPage());
    return context;
  };
  scratch = mkdtempSync(join(tmpdir(), 'ugm-browser-'));
})());

after(async () => {
  await browser?.close();
  await server?.close();
  if (scratch) rmSync(scratch, { recursive: true, force: true });
});

async function openApp(context: BrowserContext, query = '?machine=square'): Promise<Page> {
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${server.url}play/${query}`);
  await ready(page);
  assert.deepEqual(errors, []);
  return page;
}

// Waits until the page has opened its description and mapped its input. A machine whose program the page makes itself, such as
// the Family Computer, takes seconds of the processor's time to open, and many times that beside other tests.
const ready = (page: Page) => page.waitForSelector('body[data-ready]', { timeout: 120_000 });

const tickOf = async (page: Page) => Number(await page.getAttribute('#status', 'data-tick'));
// Waits until the machine is at the tick or past it: a page that has just opened a game has not heard yet where it is.
const reached = (page: Page, tick: number) => page.waitForFunction((t) => Number(document.getElementById('status')!.dataset.tick) >= t, tick);

// Pauses the page's machine, and waits for the worker's answer. What the worker said before is taken away first: it may be
// from before the machine began to run, which a page that has just opened a game has asked for and not yet heard of.
async function pause(page: Page): Promise<void> {
  await page.$eval('#status', (s) => delete (s as HTMLElement).dataset.advancing);
  // The controls of a machine that waits for a file are not in sight.
  if (await page.$eval('body', (b) => b.classList.contains('waiting'))) await page.$eval('#pause', (b) => (b as HTMLElement).click());
  else await page.click('#pause');
  await page.waitForSelector('#status[data-advancing="false"]', { state: 'attached' });
}

// Opens a panel under the game, in the view (index.html, #views) that has it, unless it shows already.
async function openPanel(page: Page, panel: string): Promise<void> {
  await showViewOf(page, panel);
  const isOpen = () => page.$eval(panel, (d) => (d as HTMLDetailsElement).open);
  while (!(await isOpen())) await page.click(`${panel} > summary`); // the page may open it just before the click, which then closes it
}
async function showViewOf(page: Page, selector: string): Promise<void> {
  const view = await page.$eval(selector, (e) => (e.closest('.tools')!.checkVisibility() ? null : e.closest('.tools')!.id));
  if (view !== null) await page.click(`#views [aria-controls="${view}"]`);
}

// Has a page do what a person does to come to a thing under the game that a test uses or waits to see: before it acts on a
// selector, or waits for it to show, it shows the view and opens the panel that hold the element whose id the selector
// starts with.
function comesTo(page: Page): Page {
  const wait = page.waitForSelector.bind(page);
  const come = async (selector: string): Promise<void> => {
    const id = /^#[\w-]+/.exec(selector)?.[0];
    if (!id || !(await page.evaluate((id) => document.querySelector(id)?.parentElement?.closest('.tools') != null, id))) return;
    await wait('#player:not([hidden])');
    await showViewOf(page, id);
    const panel = await page.$eval(id, (e) => e.parentElement!.closest('.panel')?.id);
    if (panel) await openPanel(page, `#${panel}`);
  };
  type Acts = Record<string, (selector: string, ...rest: unknown[]) => Promise<unknown>>;
  const acts = page as unknown as Acts;
  for (const name of ['click', 'fill', 'selectOption', 'check', 'uncheck', 'press', 'focus']) {
    const act = acts[name].bind(page);
    acts[name] = async (selector, ...rest) => {
      await come(selector);
      // The lenses of a game are buttons when they are few, and a list when they are many (app.ts, onContents).
      if (selector === '#lens' && await page.isHidden('#lens-choice')) return page.locator('#lens-chips button').getByText(String(rest[0]), { exact: true }).click();
      return act(selector, ...rest);
    };
  }
  acts.waitForSelector = async (selector, ...rest) => {
    if (((rest[0] as { state?: string } | undefined)?.state ?? 'visible') === 'visible') await come(selector);
    return (wait as unknown as Acts[string])(selector, ...rest);
  };
  return page;
}

// Leaves a game for the library, once the library shows the person's games. The page keeps the game before it goes there, so the
// click ends before the page is left: only a wait that a change of page does not end may follow it.
async function toLibrary(page: Page): Promise<void> {
  await page.click('a.back');
  await page.waitForFunction(() => document.body?.dataset.view === 'library');
  await page.waitForSelector('#library:not([hidden]) li[data-game]');
}

// Opens the state panel, where the run is inspected: its tier, its Step, and its state.
const openState = (page: Page): Promise<void> => openPanel(page, '#state-panel');

// Opens the state panel and returns the state view once it shows the given tick. A panel that is not in sight shows what it
// showed last, which may be this tick before something was set in it, so that is taken away first: opening it asks anew.
async function stateAt(page: Page, tick: number): Promise<{ hash: string; values: Map<string, bigint> }> {
  await page.$eval('#state-panel', (p) => {
    if (!(p as HTMLDetailsElement).open || !p.checkVisibility()) p.querySelector('#state-head')!.textContent = '';
  });
  await openState(page);
  await page.waitForFunction((t) => document.getElementById('state-head')!.textContent!.startsWith(`tick ${t} `), tick);
  const hash = (await page.getAttribute('#state-head', 'data-hash'))!;
  const rows = await page.$$eval('#state tbody tr', (trs) => trs.map((tr) => [(tr as HTMLElement).dataset.path!, (tr as HTMLElement).dataset.value!]));
  return { hash, values: new Map(rows.map(([p, v]) => [p, BigInt(v)])) };
}

async function pausedState(page: Page) {
  await pause(page);
  return stateAt(page, await tickOf(page));
}

// The scripted run of determinism.test.ts, run in the page from the built site's own modules: the core, the
// square machine and its cartridge from machines/square.js, and for the compiled tier the program the build generated; the
// WebAssembly tier makes and compiles its module in the page.
function scriptedHash(page: Page, tier: 'reference' | 'compiled' | 'closure' | 'wasm'): Promise<string> {
  return page.evaluate(async (tier) => {
    const load = (path: string) => import(path); // modules of the built site, not of this repository
    const core = await load('/play/src/index.js');
    const compile = await load('/play/src/compile.js');
    const { machine: square } = await load('/play/machines/square.js');
    const design = core.elaborate(square.sources, 'square');
    const program = tier === 'compiled' ? await load(`/play/compiled/${compile.programModule(design).key}.js`) : null;
    const closure = tier === 'closure' ? (await load('/play/src/closure.js')).closures : null;
    const wasm = tier === 'wasm' ? await load('/play/src/wasm.js') : null;
    if (wasm) await wasm.prepareWasm(design);
    const s = program ? new core.Session(design, compile.precompiled([program])) : closure ? new core.Session(design, closure) : wasm ? new core.Session(design, wasm.wasm) : new core.Session(design);
    s.load('cartridge', Uint8Array.from(atob(square.content.storages.cartridge.base64), (c) => c.charCodeAt(0)));
    s.load('counter', new Uint8Array([0xfe, 0x00]));
    s.setInput('buttons', 0b10010n);
    s.run(3072 * 3 + 17);
    s.setInput('buttons', 0b01001n);
    s.run(3072 * 2);
    s.setInput('buttons', 0n);
    s.run(500);
    return s.hash();
  }, tier);
}

// A Z-machine story assembled here, which prints back each line typed. Version 5: the text buffer at 0x380, then
// from 0x400: storeb 0x380 1 0; aread 0x380 0 -> g0; loadb 0x380 1 -> g1; print_table 0x382 g1; new_line; jump to
// 0x400.
function echoStory(): string {
  const story = new Uint8Array(0x800);
  const word = (at: number, v: number) => { story[at] = v >> 8; story[at + 1] = v & 0xff; };
  story[0] = 5;
  for (const at of [0x04, 0x06, 0x0e]) word(at, 0x400);
  word(0x0a, 0x40);
  word(0x0c, 0x100);
  word(0x1a, story.length / 4);
  story[0x380] = 40;
  story.set([0xe2, 0x17, 0x03, 0x80, 0x01, 0x00, 0xe4, 0x1f, 0x03, 0x80, 0x00, 0x10, 0xd0, 0x1f, 0x03, 0x80, 0x01, 0x11,
    0xfe, 0x2f, 0x03, 0x82, 0x11, 0xbb, 0x8c, 0xff, 0xe7], 0x400);
  const file = join(scratch, 'echo.z5');
  writeFileSync(file, story);
  return file;
}

// The first rows of text on the Z-machine's screen, once its second row reads `second` (or after five seconds).
async function screenRows(page: Page, second: string): Promise<string[]> {
  const read = screenReader(readFileSync(join(root, 'machines/kit/font.ugm'), 'utf8'));
  let rows: string[] = [];
  for (let k = 0; k < 100 && rows[1] !== second; k++) {
    await page.waitForTimeout(50);
    const rgba = await page.$eval('canvas[data-name="screen"]', (c) => Array.from((c as HTMLCanvasElement).getContext('2d')!.getImageData(0, 0, 640, 200).data));
    rows = read(Uint8Array.from(rgba));
  }
  return rows.slice(0, 3);
}

describe('the browser host', () => {
  beforeEach(start);
  for (const tier of ['reference', 'compiled', 'closure', 'wasm'] as const) {
    test(`the scripted run of determinism.test.ts gives the golden state hash in the browser (${tier} tier)`, async () => {
      const context = await browser.newContext();
      const page = await context.newPage();
      await page.goto(server.url + 'play/');
      assert.equal(await scriptedHash(page, tier), GOLDEN);
      await context.close();
    });
  }

  test('a save state taken on one tier restores exactly on the other', async () => {
    const context = await browser.newContext();
    const page = await openApp(context);
    assert.equal(await page.getAttribute('#run-with', 'data-tier'), 'WebAssembly');
    await openState(page);
    await page.click('#step-frame');
    const saved = await pausedState(page);
    await page.click('#snapshot');
    await page.waitForSelector('#states li');
    await page.selectOption('#tier', 'reference');
    await page.waitForSelector('#run-with[data-tier="reference interpreter"]');
    await ready(page);
    await page.click('#states li button:text("Restore")');
    await openState(page);
    await page.waitForFunction((h) => document.getElementById('state-head')?.dataset.hash === h, saved.hash);
    await context.close();
  });

  // A state view costs the worker a snapshot and a hash of the whole state; asked for at each status the worker sends
  // (every turn of ticks), the views took most of the worker's time, and stepping a PC with the panel open ran ten
  // times slower.
  test('the page asks the worker for a state view only while the state panel is open, and while the machine runs or steps at most 4 times a second', async () => {
    const context = await browser.newContext();
    await context.addInitScript(() => {
      const w = window as unknown as { views: number[] };
      w.views = [];
      const send = Worker.prototype.postMessage as (this: Worker, ...a: unknown[]) => void;
      Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]) {
        if ((args[0] as { t?: string } | null)?.t === 'view') w.views.push(performance.now());
        return send.apply(this, args);
      };
    });
    const page = await openApp(context);
    const views = () => page.evaluate(() => (window as unknown as { views: number[] }).views);
    const runFor = async (ms: number) => {
      const from = await tickOf(page);
      await page.waitForFunction((t) => Number(document.getElementById('status')!.dataset.tick) > t + 1, from);
      await page.waitForTimeout(ms);
    };
    await runFor(1000);
    assert.deepEqual(await views(), [], 'the panel is closed');
    await openState(page);
    await runFor(2000);
    await page.fill('#step-ticks', String(FRAME * 1_000_000)); // more than the page can run in the test's time
    await page.click('#step');
    await page.waitForTimeout(1000);
    const asked = await views();
    assert.ok(asked.length >= 4, `${asked.length} views`);
    for (let i = 1; i < asked.length; i++) assert.ok(asked[i] - asked[i - 1] >= 249, `views ${i - 1} and ${i} are ${asked[i] - asked[i - 1]} ms apart`);
    // At rest, the panel shows the state the machine stopped in.
    await pause(page);
    await stateAt(page, await tickOf(page));
    await context.close();
  });

  test('the page can send nothing anywhere but to the rooms service', async () => {
    const context = await browser.newContext();
    const page = await openApp(context);
    const outcomes = await page.evaluate(async () => {
      const tryIt = async (f: () => Promise<unknown>) => f().then(() => 'sent', () => 'blocked');
      return [
        await tryIt(() => fetch('/index.html')),
        await tryIt(() => fetch('/index.html', { method: 'POST', body: 'x' })),
        await tryIt(() => new Promise((ok, fail) => {
          const x = new XMLHttpRequest();
          x.open('GET', '/index.html');
          x.onload = ok;
          x.onerror = fail;
          x.send();
        })),
        await tryIt(() => new Promise((ok, fail) => {
          try {
            const w = new WebSocket(`ws://${location.host}/`);
            w.onopen = ok;
            w.onerror = fail;
          } catch (e) {
            fail(e);
          }
        })),
      ];
    });
    assert.deepEqual(outcomes, ['blocked', 'blocked', 'blocked', 'blocked']);
    await context.close();
  });

  test('runs the square machine in real time and shows its frames', async () => {
    const context = await browser.newContext();
    const page = await openApp(context);
    await page.waitForFunction(() => Number(document.getElementById('status')!.dataset.tick) > 184320 / 2);
    assert.match((await page.textContent('#status'))!, /running/);
    const { values } = await pausedState(page);
    // The canvas holds the last frame: the square (colour from the palette) at (28, 20), background elsewhere.
    const pixels = await page.$eval('canvas[data-name="screen"]', (c) => {
      const ctx = (c as HTMLCanvasElement).getContext('2d')!;
      return [Array.from(ctx.getImageData(30, 22, 1, 1).data), Array.from(ctx.getImageData(10, 3, 1, 1).data)];
    });
    assert.deepEqual(pixels[1], [40, 15, 0x40, 255]);
    assert.notDeepEqual(pixels[0], pixels[1]);
    assert.ok(values.get('frame_count')! > 30n);
    // The machine started with its own cartridge, which the repository declares as its original content.
    await page.waitForSelector('#content td:text("starts with the machine\'s own cartridge.bin, 32 bytes")');
    await page.selectOption('#mem', 'cart');
    const dump = (await (await page.waitForSelector('#mem-view[data-path="cart"]')).textContent())!;
    const cells = dump.trim().split('\n').flatMap((line) => line.trim().split(/\s+/).slice(1)).slice(0, 32);
    const cartridge = readFileSync(join(root, 'machines/square/cartridge.bin'));
    assert.deepEqual(cells.map((c) => parseInt(c, 16)), [...cartridge]);
    await context.close();
  });

  test('keys drive the input ports; pause, step, and step to the next frame', async () => {
    const context = await browser.newContext();
    const page = await openApp(context);
    await openState(page);
    await page.keyboard.down('ArrowDown'); // bit 3 of buttons by default
    await page.waitForSelector('#bindings td[data-port="buttons"][data-bit="3"]:text("1")', { state: 'attached' });
    // The square moves down at the end of each frame in which the button is held.
    await page.waitForSelector('#state tr[data-path="y"]:not([data-value="20"])');
    const held = await pausedState(page);
    await page.keyboard.up('ArrowDown');
    assert.equal(held.values.get('buttons'), 0b01000n);
    assert.ok(held.values.get('y')! > 20n);

    const t = await tickOf(page);
    await page.fill('#step-ticks', '5');
    await page.click('#step');
    await page.waitForFunction((x) => Number(document.getElementById('status')!.dataset.tick) === x, t + 5);
    await page.click('#step-frame');
    await page.waitForFunction((x) => Number(document.getElementById('status')!.dataset.tick) > x, t + 5);
    const after = await tickOf(page);
    assert.equal(after % FRAME, 1); // the frame is shown in the tick in which the beam is at 0
    assert.equal((await stateAt(page, after)).values.get('beam'), 1n);
    await context.close();
  });

  test('the inputs of a run, saved, replay it from where it started to the state it ended in; other inputs end elsewhere, and a file the run never loaded is named', async () => {
    const context = await browser.newContext();
    const page = await openApp(context);
    await openState(page);
    // Held while the machine runs, so at a tick that real time chooses.
    await page.keyboard.down('ArrowDown');
    await page.waitForSelector('#state tr[data-path="y"]:not([data-value="20"])');
    await page.keyboard.up('ArrowDown');
    await page.waitForSelector('#bindings td[data-port="buttons"][data-bit="3"]:text("0")', { state: 'attached' });
    await pause(page);
    const save = async () => {
      const [saved] = await Promise.all([page.waitForEvent('download'), page.click('#save-inputs')]);
      return JSON.parse(readFileSync(await saved.path(), 'utf8')) as Recording;
    };
    const recording = await save();
    assert.deepEqual(recording.description, descriptionOf(machineSources('square'), 'square'));
    assert.equal(recording.start.tick, 0);
    assert.equal(recording.end.tick, await tickOf(page));
    // Node replays the page's recording from the description it names, with the cartridge it names.
    assert.deepEqual(await replayRecording(recording, [new Uint8Array(readFileSync(join(root, 'machines/square/cartridge.bin')))]), { tick: recording.end.tick, hash: recording.end.hash, same: true });
    assert.equal((await stateAt(page, recording.end.tick)).hash, recording.end.hash);
    const cartridge = readFileSync(join(root, 'machines/square/cartridge.bin'));
    assert.deepEqual(recording.events.find((e) => e.kind === 'load' && e.name === 'cartridge'), { tick: 0, kind: 'load', name: 'cartridge', sha256: sha256(cartridge) });
    assert.deepEqual(recording.events.filter((e) => e.kind === 'input' && e.name === 'buttons').map((e) => e.kind === 'input' && e.value).slice(-2), ['8', '0']);
    // The machine runs on past the end; the replay starts it again and stops where the inputs ended.
    await step(page, 5 * FRAME);
    const replay = async (r: Recording) => {
      await page.evaluate(() => delete document.getElementById('replay-result')!.dataset.same);
      await page.setInputFiles('#replay-inputs', { name: 'square.inputs.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(r)) });
      return page.waitForFunction(() => document.getElementById('replay-result')!.dataset.same ?? null).then((h) => h.jsonValue());
    };
    assert.equal(await replay(recording), 'true');
    assert.equal(await tickOf(page), recording.end.tick);
    assert.equal((await stateAt(page, recording.end.tick)).hash, recording.end.hash);
    assert.deepEqual((await save()).events, recording.events, 'the replayed run took the same loads and inputs at the same ticks');
    // Right held in place of down is another run.
    const right = structuredClone(recording);
    const press = right.events.find((e) => e.kind === 'input' && e.name === 'buttons' && e.value === '8')!;
    if (press.kind === 'input') press.value = '2';
    assert.equal(await replay(right), 'false');
    // A recording that loads a file this run has not loaded is not replayed.
    const other = structuredClone(recording);
    const load = other.events.findIndex((e) => e.kind === 'load' && e.name === 'cartridge');
    other.events[load] = { tick: 0, kind: 'load', name: 'cartridge', sha256: '0'.repeat(64) };
    await page.setInputFiles('#replay-inputs', { name: 'other.inputs.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(other)) });
    await page.waitForSelector(`#error:text("${'0'.repeat(64)}")`);
    // A recording of another description is not replayed.
    await page.setInputFiles('#replay-inputs', { name: 'another.inputs.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ...recording, description: { root: 'square', sources: '1'.repeat(64) } })) });
    await page.waitForSelector('#error:text("a description other than the one open")');
    await context.close();
  });

  test('held, Back goes back a frame at a time; the run goes on from there, and its inputs replay to its state; run-ahead keeps the run as it is', async () => {
    const context = await browser.newContext();
    const page = await openApp(context);
    await openState(page);
    await page.keyboard.down('ArrowDown');
    await page.waitForSelector('#state tr[data-path="y"]:not([data-value="20"])');
    await page.keyboard.up('ArrowDown');
    await page.waitForFunction((t) => Number(document.getElementById('status')!.dataset.tick) > t, 40 * FRAME);
    await pause(page);
    const paused = await tickOf(page);
    // Held while paused, the machine goes back; let go, it stays paused where it went, just after a frame was made.
    await page.hover('#back');
    await page.mouse.down();
    await page.waitForFunction((t) => Number(document.getElementById('status')!.dataset.tick) < t, paused - 5 * FRAME);
    await page.mouse.up();
    await page.waitForSelector('#status[data-advancing="false"]', { state: 'attached' });
    const back = await tickOf(page);
    assert.ok(back < paused - 5 * FRAME, `went back from tick ${paused} to tick ${back}`);
    assert.equal(back % FRAME, 1, 'the frame shown is the one made at the tick before');
    assert.ok(Number(await page.getAttribute('#rewind-status', 'data-earliest')) <= back);
    const save = async () => {
      const [saved] = await Promise.all([page.waitForEvent('download'), page.click('#save-inputs')]);
      return JSON.parse(readFileSync(await saved.path(), 'utf8')) as Recording;
    };
    const cartridge = [new Uint8Array(readFileSync(join(root, 'machines/square/cartridge.bin')))];
    const went = await save();
    assert.equal(went.end.tick, back);
    assert.deepEqual(await replayRecording(went, cartridge), { tick: back, hash: went.end.hash, same: true }, 'the state gone back to is the one its inputs reach');
    // Run on with run-ahead of 2 frames and a key pressed: the run, its inputs and its state are those a run without
    // run-ahead has.
    await page.selectOption('#run-ahead', '2');
    await page.click('#run');
    await page.keyboard.down('ArrowRight');
    await page.waitForSelector('#state tr[data-path="x"]:not([data-value="28"])');
    await page.keyboard.up('ArrowRight');
    await page.waitForFunction((t) => Number(document.getElementById('status')!.dataset.tick) > t, back + 10 * FRAME);
    await pause(page);
    const ahead = await save();
    assert.ok(ahead.events.some((e) => e.kind === 'input' && e.name === 'buttons' && e.value === '2'));
    assert.deepEqual(await replayRecording(ahead, cartridge), { tick: ahead.end.tick, hash: ahead.end.hash, same: true }, 'run-ahead changed nothing of the run');
    await context.close();
  });

  test('save states restore the exact state, within a visit and on a later visit', async () => {
    const context = await browser.newContext();
    const page = await openApp(context);
    await firstPicture(page);
    const saved = await pausedState(page);
    await page.click('#snapshot');
    await page.waitForSelector('#states li');
    // It is listed with the picture that the game showed, and how long the machine had run.
    await page.waitForFunction(() => document.querySelector<HTMLCanvasElement>('#states li canvas')?.width === 64);
    assert.match((await page.textContent('#states li .state-meta'))!, /\d+ s after the start$/);
    await page.click('#step-frame');
    const stepped = await tickOf(page);
    await page.click('#run');
    await page.waitForFunction((t) => Number(document.getElementById('status')!.dataset.tick) > t, stepped + FRAME);
    const moved = await pausedState(page);
    assert.notEqual(moved.hash, saved.hash);
    await page.click('#states li button:text("Restore")');
    await openState(page);
    await page.waitForFunction((h) => document.getElementById('state-head')?.dataset.hash === h, saved.hash);

    // A later visit starts a new Session from the kept state.
    await page.reload();
    await ready(page);
    await page.waitForSelector('#states li');
    await pause(page);
    await page.click('#states li button:text("Restore")');
    await openState(page);
    await page.waitForFunction((h) => document.getElementById('state-head')?.dataset.hash === h, saved.hash);
    await context.close();
  });

  test('save memory is kept between visits', async () => {
    const context = await browser.newContext();
    const page = await openApp(context);
    await page.waitForFunction(() => Number(document.getElementById('status')!.dataset.tick) > 30 * 3072);
    await pause(page);
    // Stop right after the tick that ends a frame, in whose clock phase the machine writes its save memory.
    const paused = await tickOf(page);
    await openState(page);
    await page.fill('#step-ticks', String(FRAME - (paused % FRAME)));
    await page.click('#step');
    const end = (Math.floor(paused / FRAME) + 1) * FRAME;
    await page.waitForFunction((t) => Number(document.getElementById('status')!.dataset.tick) === t, end);
    const first = await stateAt(page, end);
    const count = first.values.get('frame_count')!;
    // The view's signals settle from the state it shows, so frame_count is the save memory of that state.
    await page.selectOption('#mem', 'saved');
    const row = (await page.waitForSelector('#mem-view[data-path="saved"]')).textContent();
    const hex = String(await row).trim().split(/\s+/).slice(1).join('');
    assert.equal(hex, [Number(count & 0xffn), Number(count >> 8n)].map((b) => b.toString(16).padStart(2, '0')).join(''));
    // The kept save memory is exactly the save memory of the paused state.
    await page.waitForSelector(`#content td[data-save="counter"][data-hex="${hex}"]`);
    await page.reload();
    await ready(page);
    const second = await pausedState(page);
    const frames = BigInt(Math.floor((await tickOf(page)) / FRAME));
    assert.equal(second.values.get('frame_count'), count + frames);
    await context.close();
  });

  test('opens descriptions from files, asks for the root, and loads media the person supplies', async () => {
    const context = await browser.newContext();
    const page = await openApp(context);
    const ugm = join(scratch, 'viewer.ugm');
    writeFileSync(ugm, `
      // Shows 16 bytes of media as grey levels; it has no host clock, so the host runs it as fast as it can.
      component viewer {
        mem rom: u8[16];
        mem fb: u24[16];
        reg i: u4;
        wire f: u1;
        host video screen(memory = fb, width = 4, height = 4, frame = f);
        host media cart(memory = rom);
        comb { f = i == 0; }
        tick { fb[i] = cat(rom[i], rom[i], rom[i]); i = i + 1; }
      }
      component spare { reg r: u1; }
    `);
    await page.setInputFiles('#file', ugm);
    await page.waitForSelector('#root-choice:not([hidden])');
    await page.selectOption('#root', 'viewer');
    await page.click('#root-go');
    await ready(page);
    assert.match((await page.textContent('#run-with'))!, /^root viewer · /);
    const media = join(scratch, 'cart.bin');
    writeFileSync(media, Uint8Array.from({ length: 16 }, (_, i) => i * 16));
    await page.setInputFiles('input[data-media="cart"]', media);
    await page.waitForSelector('#content td:text("cart.bin, 16 bytes")');
    await page.click('#reset'); // restarts with the kept media loaded before the first tick
    await ready(page);
    await page.waitForFunction(() => Number(document.getElementById('status')!.dataset.tick) > 100);
    await pausedState(page);
    const grey = await page.$eval('canvas[data-name="screen"]', (c) => Array.from((c as HTMLCanvasElement).getContext('2d')!.getImageData(3, 3, 1, 1).data));
    assert.deepEqual(grey, [240, 240, 240, 255]);
    await context.close();
  });

  test('the player shows the panels of one view at a time, and on a wide window keeps the game in view beside those that change it or look inside it', async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await openApp(context, '?machine=ramble');
    const shown = () => page.$$eval('#tools .tools', (all) => all.filter((v) => v.checkVisibility()).map((v) => v.id));
    const box = async (selector: string) => (await page.locator(selector).boundingBox())!;
    assert.deepEqual(await shown(), ['view-play']);
    // Nothing that is open under a game that runs stands between the person and it.
    assert.deepEqual(await page.$$eval('#view-play .panel[open]', (all) => all.map((d) => d.id)), []);
    assert.ok((await box('#tools')).y > (await box('#game')).y);
    for (const view of ['change', 'inside']) {
      await page.click(`#views [data-view="${view}"]`);
      assert.deepEqual(await shown(), [`view-${view}`]);
      const [game, tools] = [await box('#game'), await box('#tools')];
      assert.ok(tools.x >= game.x + game.width, `${view}: the panels start at ${tools.x}, the game ends at ${game.x + game.width}`);
    }
    // The game stays in view while its panels scroll.
    await page.click('#views [data-view="change"]');
    await page.click('#make-panel > summary');
    await page.click('#make-copy');
    await page.waitForSelector('#make-work:not([hidden])');
    await ready(page);
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    const stage = await box('.stage');
    assert.ok(stage.y >= 0 && stage.y + stage.height <= 800, `the stage is at ${stage.y}, ${stage.height} high`);
    // A saved state opens its panel, which has it when the person goes back to playing.
    await page.click('#snapshot');
    await page.evaluate(() => scrollTo(0, 0));
    await page.click('#views [data-view="play"]');
    await page.waitForSelector('#states li');
    // A narrow window has the game first, then the choice of view, then its panels.
    await page.setViewportSize({ width: 390, height: 800 });
    // All are measured at one moment, and once the page has the new width, which it may take only after setViewportSize has ended.
    await page.waitForFunction(() => innerWidth === 390);
    const [game, views, tools] = await page.evaluate(() => ['game', 'views', 'tools'].map((id) => document.getElementById(id)!.getBoundingClientRect().toJSON() as DOMRect));
    assert.ok(game.bottom <= views.top && views.bottom <= tools.top, `the game ends at ${game.bottom}, the choice of view is from ${views.top} to ${views.bottom}, and its panels start at ${tools.top}`);
    await context.close();
  });

  test('Enter and Space press a control that the person came to with the Tab key, and are the game\'s again once they press another of its keys', async () => {
    const context = await browser.newContext();
    const page = await openApp(context, '?machine=ramble'); // whose start is Enter and whose jump is Space
    const view = () => page.getAttribute('#views [aria-pressed="true"]', 'data-view');
    const held = (label: string) => page.waitForSelector(`#bindings tr:has(td:text-is("${label}")) td[data-port]:text("1")`, { state: 'attached' });
    await page.focus('#views [data-view="play"]');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    assert.equal(await view(), 'change');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Space');
    assert.equal(await view(), 'inside');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('ArrowRight');
    for (const [key, label] of [['Enter', 'Start'], ['Space', 'Jump']]) {
      await page.keyboard.down(key);
      await held(label);
      await page.keyboard.up(key);
    }
    assert.equal(await view(), 'inside');
    await context.close();
  });

  test('typing sets the bits of a declared keyboard: a Z-machine story assembled here prints back each line typed', async () => {
    const context = await browser.newContext();
    const page = await openApp(context, '?machine=zmachine');
    await page.selectOption('#root', 'zmachine_v5');
    await page.click('#root-go');
    await ready(page);
    // Every bit of `keys` is bound to its character, and the bits of `entropy` to keys that type none.
    assert.equal(await page.textContent('#bindings tr:has(td:text-is("keys")):has(td:text-is("7")) button'), 'types h');
    assert.doesNotMatch((await page.$$eval('#bindings tr', (rows) => rows.filter((r) => r.textContent!.startsWith('entropy')).map((r) => r.textContent).join())), /Key|Digit|Space|Enter/);
    await page.setInputFiles('input[data-media="story"]', echoStory());
    await page.click('#reset');
    await ready(page);
    await page.click('canvas[data-name="screen"]');
    await page.keyboard.type('Hello, world?'); // each key is released at once, and uppercase letters type lowercase keys
    await page.keyboard.press('Enter');
    assert.deepEqual(await screenRows(page, 'hello, world?'), ['hello, world?', 'hello, world?', '_']);
    await context.close();
  });

  test('the words that a game shows are text beside its picture once the person asks, are said to a screen reader, and show again when the game is opened again', async () => {
    const context = await browser.newContext();
    const words = ['HI 00000', 'SPARKFALL', 'CATCH THE SPARKS', 'MIND THE STONES', 'PRESS START'];
    const told = (page: Page) => page.waitForFunction((words) => {
      const lines = [...document.querySelectorAll('#telling-text p')].map((p) => p.textContent);
      return JSON.stringify(lines) === JSON.stringify(words);
    }, words);
    let page = await openApp(context, '?machine=sparkfall');
    assert.equal(await page.isHidden('#telling'), true);
    await page.click('#telling-toggle');
    await told(page);
    await page.waitForFunction((words) => document.getElementById('telling-new')!.textContent === words.join('\n'), words);
    // The game's own keys stay the game's while its words have the focus.
    await page.focus('#telling-text');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => [...document.querySelectorAll('#telling-text p')].at(-1)?.textContent !== 'PRESS START');
    await page.close();
    page = await openApp(context, '?machine=sparkfall');
    await page.waitForSelector('#telling-text p');
    await page.click('#telling-toggle');
    assert.equal(await page.isHidden('#telling'), true);
    await context.close();
  });

  // The games are built from machines/kit's components; chip8 runs a program the person supplies.
  for (const [machine, root] of [['sparkfall', 'sparkfall'], ['glide', 'glide'], ['hollow', 'hollow'], ['chip8', 'chip8_vip']]) {
    test(`opens ${machine} from the repository at its lowest level, ${root}, and runs it on the fastest tier, WebAssembly`, async () => {
      const context = await browser.newContext();
      const page = await openApp(context, `?machine=${machine}`);
      assert.equal(await page.textContent('#run-with'), `root ${root} · WebAssembly`);
      const start = await tickOf(page);
      await page.waitForFunction((t) => Number(document.getElementById('status')!.dataset.tick) > t, start);
      assert.equal(await page.isHidden('#error'), true);
      await context.close();
    });
  }

  test('plays audio outputs through an AudioWorklet at the declared rate', async () => {
    const context = await browser.newContext();
    // Record every audio context the page makes, and tap what reaches each destination.
    await context.addInitScript(() => {
      const w = window as unknown as { taps: { rate: number; analyser: AnalyserNode }[] };
      w.taps = [];
      const connect = AudioNode.prototype.connect as (this: AudioNode, ...a: unknown[]) => unknown;
      AudioNode.prototype.connect = function (this: AudioNode, ...args: unknown[]) {
        if (args[0] instanceof AudioDestinationNode) {
          const analyser = this.context.createAnalyser();
          connect.call(this, analyser);
          w.taps.push({ rate: this.context.sampleRate, analyser });
        }
        return connect.apply(this, args);
      } as typeof AudioNode.prototype.connect;
    });
    const page = await openApp(context);
    await page.waitForFunction(() => (window as unknown as { taps: unknown[] }).taps.length === 1);
    assert.equal(await page.evaluate(() => (window as unknown as { taps: { rate: number }[] }).taps[0].rate), 15360);
    const peak = () => page.evaluate(() => {
      const a = (window as unknown as { taps: { analyser: AnalyserNode }[] }).taps[0].analyser;
      const data = new Float32Array(a.fftSize);
      a.getFloatTimeDomainData(data);
      return Math.max(...data.map(Math.abs));
    });
    assert.equal(await peak(), 0);
    await page.keyboard.down('KeyZ'); // bit 4 of buttons by default: the tone
    await page.waitForFunction(() => {
      const a = (window as unknown as { taps: { analyser: AnalyserNode }[] }).taps[0].analyser;
      const data = new Float32Array(a.fftSize);
      a.getFloatTimeDomainData(data);
      return data.some((x) => Math.abs(x) > 0.24); // past where the tone sets in, over a few samples
    });
    const level = await peak();
    assert.ok(Math.abs(level - 0.25) < 0.01, `peak ${level}`); // the tone is ±0x2000 of 16 bits
    // The tone at a chosen speed, heard over 1.5 seconds: how often it crosses zero in a second, and the longest that
    // it was silent, in seconds.
    const heard = async (speed: string) => {
      await page.selectOption('#speed', speed);
      await page.waitForTimeout(500);
      return page.evaluate(async () => {
        const { rate, analyser } = (window as unknown as { taps: { rate: number; analyser: AnalyserNode }[] }).taps[0];
        const data = new Float32Array(analyser.fftSize);
        let crossings = 0, longest = 0, windows = 0;
        for (const until = performance.now() + 1500; performance.now() < until; windows++) {
          await new Promise((r) => setTimeout(r, 100));
          analyser.getFloatTimeDomainData(data);
          for (let i = 1; i < data.length; i++) if ((data[i] > 0) !== (data[i - 1] > 0)) crossings++;
          for (let i = 0, silent = 0; i < data.length; i++) longest = Math.max(longest, silent = Math.abs(data[i]) < 0.02 ? silent + 1 : 0);
        }
        return { pitch: crossings / 2 / (windows * data.length / rate), silent: longest / rate };
      });
    };
    const whole = await heard('1');
    const half = await heard('0.5');
    for (const [speed, h] of [['full', whole], ['half', half]] as const) assert.ok(h.silent < 0.003, `at ${speed} speed the tone was silent for ${h.silent} s`);
    assert.ok(Math.abs(half.pitch / whole.pitch - 1) < 0.05, `the tone's pitch: ${whole.pitch} Hz at full speed, ${half.pitch} Hz at half`);
    // The person's loudness reaches the speakers, and mute silences them.
    await page.selectOption('#speed', '1');
    const settles = (at: number) => page.waitForFunction((want) => {
      const { analyser } = (window as unknown as { taps: { analyser: AnalyserNode }[] }).taps[0];
      const data = new Float32Array(analyser.fftSize);
      analyser.getFloatTimeDomainData(data);
      return Math.abs(Math.max(...data.map(Math.abs)) - want) < 0.01;
    }, at);
    await page.fill('#volume', '50');
    await settles(0.0625);
    await page.click('#mute');
    await settles(0);
    await page.reload();
    await page.waitForFunction(() => document.getElementById('mute')!.getAttribute('aria-pressed') === 'true');
    assert.equal(await page.inputValue('#volume'), '50', 'the loudness is kept');
    await context.close();
  });
});

// The speed of the consoles in the browser, on the WebAssembly tier with the module made in the page (as the app runs
// them, the fastest tier it has): each runs its program of consoles.ts for about two seconds after starting up. The speed checked is
// measured in the page's main thread's processor time (Chrome's ThreadTime metric), so that the other tests that run
// at the same time on the same machine do not count against it. The speed is also measured by the wall clock with
// the page's processor slowed 4 times (Chrome's CPU throttling, which idles the thread), as on a phone-class
// processor, and reported.
describe('the consoles in the browser', () => {
  beforeEach(start);
  for (const c of CONSOLES) {
    measuredTest(`${c.root} runs at no less than ${100 * LEAST_SPEED}% of real time in the browser on the WebAssembly tier`, async (t) => {
      const context = await browser.newContext();
      const page = await context.newPage();
      await page.goto(server.url + 'play/');
      const cdp = await context.newCDPSession(page);
      await cdp.send('Performance.enable', { timeDomain: 'threadTicks' });
      const threadTime = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'ThreadTime')!.value;
      const rate = await page.evaluate(async ({ c, program }) => {
        const load = (path: string) => import(path); // modules of the built site, not of this repository
        const core = await load('/play/src/index.js');
        const design = core.elaborate((await load(`/play/machines/${c.dir}.js`)).machine.sources, c.root);
        const wasm = await load('/play/src/wasm.js');
        await wasm.prepareWasm(design);
        const s = new core.Session(design, wasm.wasm);
        s.load(c.storage, Uint8Array.from(program));
        s.run(c.frame * 30);
        (window as unknown as { run: (ms: number) => number }).run = (ms) => {
          const start = performance.now();
          let ticks = 0;
          while (performance.now() - start < ms) {
            s.run(c.frame);
            ticks += c.frame;
          }
          return ticks;
        };
        return Number(design.host.clock.num) / Number(design.host.clock.den);
      }, { c: { root: c.root, dir: c.dir, frame: c.frame, storage: c.storage ?? 'cartridge' }, program: [...c.program()] });
      const run = () => page.evaluate(() => (window as unknown as { run: (ms: number) => number }).run(2000));
      const before = await threadTime();
      const ticks = await run();
      const full = ticks / (await threadTime() - before) / rate;
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      const wall = performance.now();
      const slowed = (await run()) / ((performance.now() - wall) / 1000) / rate;
      t.diagnostic(`${c.root}: ${(100 * full).toFixed(1)}% of real time in processor time; with the processor slowed 4 times, ${(100 * slowed).toFixed(1)}% by the wall clock`);
      assert.ok(full >= LEAST_SPEED, `${(100 * full).toFixed(1)}% of real time`);
      await context.close();
    });
  }
});

// A machine that takes more than half of the worker's time, as every machine does at the speed "fastest", goes on in a
// module made for what it does (web/fitter.ts).
describe('a machine that runs as fast as it can', () => {
  beforeEach(start);

  test('the page fits its module to what the machine does while it runs, and the machine runs on as Node runs it', async () => {
    const context = await browser.newContext();
    const page = await openApp(context);
    await page.selectOption('#speed', 'max');
    await page.waitForFunction(() => Number(document.getElementById('status')!.dataset.fitted) > 0, undefined, { timeout: 60_000 });
    const at = await tickOf(page);
    await page.waitForFunction((at) => Number(document.getElementById('status')!.dataset.tick) > at, at);
    await pause(page);
    const tick = await tickOf(page);
    assert.ok(tick > at);
    const { hash } = await stateAt(page, tick);
    const s = new Session(machineDesign('square', 'square'), wasm);
    s.load('cartridge', readFileSync(join(root, 'machines/square/cartridge.bin')));
    s.run(tick);
    assert.equal(hash, s.hash());
    await context.close();
  });
});

// The Atari 2600 through its setup "A cartridge" (machines/atari2600/setups.json): the person gives a cartridge's ROM
// file and chooses the television standard; the page chooses the bank-switching root from the file's size and content,
// opens it with the standard as its parameter TV and the file, and runs it as Node runs it. The cartridge is two
// copies of this project's own 4 KiB program, 8 KiB: an F8 cartridge.
describe('an Atari 2600 cartridge, set up in the page', () => {
  beforeEach(start);

  test('the page chooses the root from the cartridge it is given, with the television standard the person chooses as its parameter, and runs the cartridge as Node runs it', async () => {
    const context = await browser.newContext();
    const page = await openApp(context, '?machine=atari2600');
    assert.equal(await page.isVisible('#setup-panel'), true);
    assert.equal(await page.getAttribute('#setup-start', 'disabled'), '', 'Start waits for the cartridge');
    const cart = new Uint8Array(8192);
    cart.set(atari2600Program(), 0);
    cart.set(atari2600Program(), 4096);
    await page.setInputFiles('input[data-setup-given]', { name: 'rainbow.a26', mimeType: 'application/octet-stream', buffer: Buffer.from(cart) });
    await page.waitForSelector('#setup li[data-given="cartridge"][data-kept="true"]');
    await page.selectOption('select[data-setup-parameter="TV"]', '1');
    await pause(page);
    await page.evaluate(() => delete document.body.dataset.ready);
    await page.click('#setup-start');
    await ready(page);
    await pause(page);
    assert.equal(await page.inputValue('select[data-setup-parameter="TV"]'), '1', 'the panel shows the standard of the open root');
    const ticks = 312 * 456 * 2;
    await step(page, ticks - (await tickOf(page)));
    const at = await tickOf(page);
    const { hash } = await stateAt(page, at);
    const s = new Session(machineDesign('atari2600(ROM_BITS = 13, HOT_LO = 0xFF8, HOT_HI = 0xFF9, HOTS_PER_SLICE = 2, TV = 1)', 'atari2600'), compiled);
    s.load('cartridge', cart);
    s.run(at);
    assert.equal(hash, s.hash(), 'the page\'s machine is in the state that Node\'s PAL console with an F8 cartridge is in');
    // The setup and the cartridge are kept: the page opened again needs nothing more.
    const again = await openApp(context, new URL(page.url()).search);
    assert.equal(await again.getAttribute('#setup-start', 'disabled'), null);
    await context.close();
  });
});

// The Super Nintendo through its setup "A cartridge with a DSP" (machines/snes/setups.json), which takes two files: the
// cartridge's ROM and the chip's program, here those of a run of checks/snes-ares.ts, both UGM's own.
describe('a Super Nintendo cartridge and its chip\'s program, set up in the page', () => {
  beforeEach(start);

  test('the page takes a file for each of the setup\'s two storages, starts when it has both, and runs them as Node runs them', async () => {
    const context = await browser.newContext();
    const page = await openApp(context, '?machine=snes');
    await page.evaluate(() => delete document.body.dataset.ready);
    await page.selectOption('#setup-choice', 'A cartridge with a DSP');
    await ready(page);
    const file = build(RUNS.find((r) => r.name.startsWith('the uPD7725 with HiROM and 8 KiB of RAM'))!.cartridge());
    const files = { cartridge: file.slice(0, -8192), coprocessor: file.slice(-8192) };
    for (const [name, bytes] of Object.entries(files)) {
      assert.equal(await page.getAttribute('#setup-start', 'disabled'), '', 'Start waits for both files');
      await page.setInputFiles(`input[data-setup-given="${name}"]`, { name: `${name}.sfc`, mimeType: 'application/octet-stream', buffer: Buffer.from(bytes) });
      await page.waitForSelector(`#setup li[data-given="${name}"][data-kept="true"]`);
    }
    await pause(page);
    await page.evaluate(() => delete document.body.dataset.ready);
    await page.click('#setup-start');
    await ready(page);
    await pause(page);
    await step(page, Math.max(0, 400000 - (await tickOf(page))));
    const at = await tickOf(page);
    const { hash } = await stateAt(page, at);
    const s = new Session(machineDesign('snes', 'snes'), compiled);
    for (const [name, bytes] of Object.entries(files)) s.load(name, bytes);
    s.run(at);
    assert.equal(hash, s.hash());
    await context.close();
  });
});

// The files of a zip archive whose entries are stored (web/zip.ts), each checked against its CRC-32.
function unzip(bytes: Buffer): Map<string, string> {
  const out = new Map<string, string>();
  const end = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  let at = bytes.readUInt32LE(end + 16);
  for (let n = bytes.readUInt16LE(end + 10); n > 0; n--) {
    const size = bytes.readUInt32LE(at + 20);
    const nameLength = bytes.readUInt16LE(at + 28);
    const name = bytes.subarray(at + 46, at + 46 + nameLength).toString('utf8');
    const local = bytes.readUInt32LE(at + 42);
    const data = bytes.subarray(local + 30 + bytes.readUInt16LE(local + 26), local + 30 + bytes.readUInt16LE(local + 26) + size);
    assert.equal(crc32(data), bytes.readUInt32LE(at + 16), name);
    out.set(name, data.toString('utf8'));
    at += 46 + nameLength;
  }
  return out;
}

const pixelAt = (page: Page, x: number, y: number) =>
  page.$eval('canvas[data-name="screen"]', (c, [x, y]) => Array.from((c as HTMLCanvasElement).getContext('2d')!.getImageData(x, y, 1, 1).data), [x, y]);

// A fingerprint of what a screen shows now.
const screenPrint = (page: Page) => page.$eval('canvas[data-name="screen"]', (c) => {
  const d = (c as HTMLCanvasElement).getContext('2d')!.getImageData(0, 0, (c as HTMLCanvasElement).width, (c as HTMLCanvasElement).height).data;
  let h = 0x811c9dc5;
  for (let i = 0; i < d.length; i++) h = Math.imul(h ^ d[i], 0x01000193) >>> 0;
  return h;
});

// Waits until the machine has drawn its first picture, one of more than one colour, and returns its fingerprint. A page
// is ready before that (its machine has only been told to run), and a game may not yet take what is pressed until then.
async function firstPicture(page: Page): Promise<number> {
  await page.waitForFunction(() => {
    const c = document.querySelector('canvas[data-name="screen"]') as HTMLCanvasElement;
    const d = new Uint32Array(c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data.buffer);
    return d.some((v) => v !== d[0]);
  });
  return screenPrint(page);
}

// Waits until the screen shows something other than `before`, and returns its fingerprint.
async function screenChanges(page: Page, before: number): Promise<number> {
  for (let k = 0; k < 100; k++) {
    const now = await screenPrint(page);
    if (now !== before) return now;
    await page.waitForTimeout(50);
  }
  assert.fail('the screen did not change');
}

// Opening any file from the library (web/ways.ts, and `openFiles` in web/app.ts): the person chooses no machine. Each game
// that they open is then on a shelf of its own, with its own saves, and goes on where it was left.
describe('a game of the person\'s own, opened from the library', () => {
  beforeEach(start);

  // A cartridge with a battery that counts, in the first byte that the battery keeps, how many times it has started,
  // and adds `by` for each; it then shows the picture of test/nes-programs.ts, scrolled by `by`.
  const counting = (by: number): Uint8Array => {
    const file = nrom(picture(by).replace('  CLD\n', `  CLD\n  CLC\n  LDA $6000\n  ADC #${by}\n  STA $6000\n`));
    file[6] |= 2; // the header's battery bit
    return file;
  };
  const upload = (name: string, bytes: Uint8Array) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(bytes) });
  const filled = (bytes: number, first: number[] = []): Uint8Array => {
    const out = new Uint8Array(bytes).fill(1);
    out.set(first);
    return out;
  };
  const library = async (context: BrowserContext): Promise<{ page: Page; errors: string[] }> => {
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${server.url}play/`);
    await page.waitForSelector('#library:not([hidden]) .card');
    return { page, errors };
  };
  // What a press or a file opens is ready once the page has marked it so anew.
  const opens = async (page: Page, act: () => Promise<unknown>): Promise<void> => {
    await page.evaluate(() => delete document.body.dataset.ready);
    await act();
    await ready(page);
  };
  const battery = (page: Page) => page.getAttribute('#content td[data-save="battery"]', 'data-hex').then((h) => (h ? parseInt(h.slice(0, 2), 16) : 0));
  const keptBattery = async (page: Page, want: number): Promise<void> => {
    await page.waitForFunction((want) => parseInt((document.querySelector('#content td[data-save="battery"]') as HTMLElement).dataset.hex!.slice(0, 2), 16) === want, want);
  };

  // Opens a run's set of a board in the page, with UGM's own program, tiles and palettes in place of the game's: the board's list of sets has their SHA-1s in
  // place of that game's, and lists none twice, so no two of the run's files may be alike.
  const arcade = async (board: BoardCheck, k: number, device: BrowserContextOptions = {}, on: 'the library' | 'its machine' = 'the library') => {
    const all = setsFor(board);
    const run = board.runs(all)[k];
    const set = setOf(all, run.set);
    const files = Object.entries(romsOf(all, set, run.storages));
    const context = await browser.newContext(device);
    await context.route(`**/play/setups/${board.machine}.js`, async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: files.reduce((text, [name, bytes]) => text.replaceAll(name, sha1(bytes)), await response.text()) });
    });
    const { page, errors } = await library(context);
    if (on === 'its machine') {
      await page.goto(`${server.url}play/?machine=${board.machine}`);
      await ready(page);
    }
    await opens(page, () => page.setInputFiles(on === 'its machine' ? '#needs input' : '#file', upload(`${set.name}.zip`, zip(files.map(([, bytes], n) => ({ name: `${n}.bin`, bytes }))))));
    return { set, all, files, context, page, errors };
  };
  for (const [board, k] of [[ASTROCADE_ARCADE, 0], [EXIDY_1977, 0], [EXIDY_440, 0], [EXIDY_6502, 2], [STARFIRE, 0], [VERTIGO, 0], [VICTORY, 0], [GRIDLEE, 0], [CAPCOM_1984, 0], [CAPCOM_8BIT, 0], [CPS1, 3], [DOWNTOWN, 2], [IREM_M52, 3], [IREM_M62, 1], [IREM_M72, 5], [WILLIAMS, 1], [GALAXIAN, 7], [LADY_BUG_BOARD, 3], [MCR, 3], [MCR3, 3], [SETA, 6], [KONAMI_052001, 4], [KONAMI_053251, 3], [KONAMI_TMNT, 2], [NAMCO_MAPPY, 3], [NEMESIS, 8], [SNK68, 3], [SNK_Z80, 9], [NAMCO_SYSTEM1, 2], [TOAPLAN2, 3], [TAITO_X, 0], [OUTRUN, 0], [SYSTEM16, 0], [HANG_ON, 6], [X_BOARD, 0], [Y_BOARD, 0], [TNZS, 1], [NAMCO_8BIT_BOARD, 7], [CAVE_68000, 3], [TECMO_BOARD, 1], [TOAPLAN1, 3], [TAITO_F2, 4]] as const) test(`an arcade game's ROMs in a .zip, whatever their names, open on its board (${board.machine}), wired as the game has it, and run as Node runs them`, async () => {
    const { set, all, files, context, page, errors } = await arcade(board, k);
    assert.equal(await page.textContent('#name'), set.title);
    await firstPicture(page);
    await pause(page);
    const at = await tickOf(page);
    const { hash } = await stateAt(page, at);
    const s = new Session(machineDesign(set.root, board.machine), wasm);
    const roms = Object.fromEntries(files);
    for (const [name, bytes] of Object.entries(storagesOf(all, set, (rom) => roms[all.roms[rom][2]]))) s.load(name, bytes);
    s.run(at);
    assert.equal(hash, s.hash());
    assert.deepEqual(errors, []);
    await context.close();
  });

  test('a machine\'s page takes a game\'s .zip: an arcade board\'s the ROMs of its set, and the Super Nintendo\'s a cartridge, whose picture then shows', async () => {
    const { set, context, page, errors } = await arcade(LADY_BUG_BOARD, 3, {}, 'its machine');
    assert.equal(await page.textContent('#name'), set.title);
    await firstPicture(page);
    assert.equal(await page.isVisible('#needs'), false);
    await page.goto(`${server.url}play/?machine=snes`);
    await ready(page);
    const cartridge = build(RUNS.find((r) => r.name.startsWith('the uPD7725 with HiROM'))!.cartridge());
    await opens(page, () => page.setInputFiles('#needs input', upload('Counts.zip', zip([{ name: 'Counts.sfc', bytes: cartridge }]))));
    assert.equal(await page.textContent('#name'), 'Counts');
    await page.waitForSelector('canvas[data-name]', { state: 'visible' });
    assert.equal(await page.isVisible('#needs'), false);
    assert.deepEqual(errors, []);
    await context.close();
  });

  test('a machine\'s page says that the machine starts until it asks for what it needs', async () => {
    const context = await browser.newContext();
    const page = await context.newPage();
    let release = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    await page.route('**/web/runner.js', async (route) => { await held; await route.continue(); });
    await page.goto(`${server.url}play/?machine=nes`);
    await page.waitForSelector('#needs .starting');
    release();
    await page.waitForSelector('#needs .needs-title');
    assert.equal(await page.isVisible('#needs .starting'), false);
    await context.close();
  });

  test('a machine that needs files of its own takes them with a game, one by one or all together, tells which is which or asks, and starts once it lacks none', async () => {
    const context = await browser.newContext();
    const { page, errors } = await library(context);
    const on = async (machine: string) => {
      await page.goto(`${server.url}play/?machine=${machine}`);
      await ready(page);
      await page.waitForSelector('#needs:not([hidden]) .needs-title');
    };
    const asked = () => page.$$eval('#needs li', (li) => li.map((x) => [(x as HTMLElement).dataset.needs, (x as HTMLElement).dataset.had]));
    const all = '#needs .button.primary input';
    const cartridge = upload('Hops.col', filled(16384, [0x55, 0xaa]));
    await on('colecovision');
    assert.deepEqual(await asked(), [['bios', 'false'], ['cartridge', 'false']]);
    await page.setInputFiles('#needs li[data-needs="bios"] input', upload('short.rom', filled(4096)));
    await page.waitForSelector('#needs .needs-said');
    assert.equal(await page.textContent('#needs .needs-said'), 'short.rom is not it: it has 4,096 bytes, and not 8,192.');
    // The game first, and then the console's own file, with which it starts.
    await opens(page, () => page.setInputFiles('#needs li[data-needs="cartridge"] input', cartridge).then(() => page.waitForSelector('#needs li[data-needs="cartridge"][data-had="true"]'))
      .then(() => page.setInputFiles('#needs li[data-needs="bios"] input', upload('anything.rom', filled(8192)))));
    assert.equal(await page.textContent('#name'), 'Hops');
    assert.equal(await page.isVisible('#needs'), false);
    // It asks for them no more: the game starts with one press, and another is opened alone.
    await on('colecovision');
    assert.deepEqual(await asked(), []);
    assert.equal(await page.textContent('#needs .needs-title'), 'Start Hops');
    await opens(page, () => page.click('#needs button.primary'));
    assert.equal(await page.textContent('#name'), 'Hops');
    // Files whose names or sizes say what they are, together; and one that may be either, which the person says.
    await on('bbc-micro');
    await page.setInputFiles(all, upload('a.rom', filled(16384)));
    await page.waitForSelector('#ways[open]');
    assert.equal(await page.textContent('#ways-title'), 'What is a.rom?');
    assert.deepEqual(await page.$$eval('#ways .way', (b) => b.map((x) => (x as HTMLElement).dataset.which)), ['os', 'basic', 'disk_rom', '']);
    await page.click('#ways .way[data-which="disk_rom"]');
    await page.waitForSelector('#needs li[data-needs="disk_rom"][data-had="true"]');
    await opens(page, () => page.setInputFiles(all, [upload('BASIC2.rom', filled(16384)), upload('Repeats.ssd', filled(204800)), upload('MOS.rom', filled(16384))]));
    assert.equal(await page.textContent('#name'), 'Repeats');
    assert.equal(await page.isVisible('#needs'), false);
    // What is for another machine is offered to that one.
    await on('colecovision');
    await page.setInputFiles('#needs input', upload('Four Colours.nes', nrom(picture())));
    await page.waitForSelector('#ways[open] .way[data-way="nes"]');
    assert.equal(await page.textContent('#ways-note'), 'It is not for the machine that is open here.');
    await opens(page, () => page.click('#ways .way[data-way="nes"]'));
    assert.equal(await page.textContent('#name'), 'Four Colours');
    assert.deepEqual(errors, []);
    await context.close();
  });

  test('the page of a machine shows the free games for it, and its request for a file can be answered with the keyboard', async () => {
    const context = await browser.newContext();
    const { page, errors } = await library(context);
    const dmg = machines().find((m) => m.name === 'dmg')!;
    await page.goto(`${server.url}play/?machine=dmg`);
    await ready(page);
    await page.waitForSelector('#alike:not([hidden]) .card');
    assert.deepEqual(await page.locator('#alike h3').allTextContents(), [...dmg.setups!.games, ...dmg.setups!.offered].map((g) => g.name));
    assert.equal(await page.$eval('#view-play', (v) => v.firstElementChild!.id), 'alike', 'they come before the panels');
    // Asked for before the keys are pressed: the browser is told of it only a while after.
    const chooser = page.waitForEvent('filechooser');
    while (!(await page.evaluate(() => document.activeElement!.matches('#needs .button')))) await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    assert.equal((await chooser).isMultiple(), true);
    await opens(page, () => page.click('#alike .card'));
    assert.equal(await page.textContent('#name'), dmg.setups!.games[0].name);
    assert.deepEqual(errors, []);
    await context.close();
  });

  test('an arcade game shows the buttons of its own cabinet under their own names, in the hint and, whole, on the buttons of a phone', async () => {
    const names = ['Jab Punch', 'Strong Punch', 'Fierce Punch', 'Short Kick', 'Forward Kick', 'Roundhouse Kick', 'Start', 'Coin'];
    const phone = await arcade(CPS1, 0, devices['iPhone 13 landscape']);
    assert.deepEqual(await phone.page.locator('.pad-button').allTextContents(), names);
    const spilt = await phone.page.$$eval('.pad-button', (all) => all.filter((b) => b.scrollWidth > b.clientWidth || b.scrollHeight > b.clientHeight).map((b) => b.textContent));
    assert.deepEqual(spilt, []);
    await phone.context.close();
    const { page, errors, context } = await arcade(CPS1, 0);
    const hint = (await page.textContent('#hint'))!;
    for (const name of names) assert.ok(hint.includes(name), `${name} in "${hint}"`);
    assert.deepEqual(errors, []);
    await context.close();
  });

  test('a cartridge in a .zip opens on its machine, runs as Node runs it, and has its place on the shelf, where it goes on from the tick it was left at until the person removes it', async () => {
    const context = await browser.newContext();
    // A browser that takes long to encode a picture, which leaving the game has to wait for.
    await context.addInitScript(() => {
      const encode = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob = function (...args) { setTimeout(() => encode.apply(this, args), 500); };
    });
    const { page, errors } = await library(context);
    const cart = nrom(picture());
    await opens(page, () => page.setInputFiles('#file', upload('Four Colours (World).zip', zip([{ name: 'Four Colours (World).nes', bytes: cart }, { name: 'read me.txt', bytes: new Uint8Array(4) }]))));
    assert.equal(await page.textContent('#name'), 'Four Colours (World)');
    assert.match((await page.textContent('#tested'))!, /^On the Nintendo Entertainment System/);
    assert.match(new URL(page.url()).search, /^\?game=[0-9a-f]{32}$/);
    await firstPicture(page);
    await pause(page);
    const at = await tickOf(page);
    const { hash } = await stateAt(page, at);
    const s = new Session(machineDesign('nes', 'nes'), compiled);
    s.load('cartridge', cart);
    s.run(at);
    assert.equal(hash, s.hash());
    await toLibrary(page);
    assert.deepEqual(await page.$$eval('.shelf', (ss) => ss.slice(0, 2).map((x) => x.querySelector('h2')!.textContent)), ['Your games', 'Ready to play']);
    assert.deepEqual(await page.$$eval('li[data-game]', (li) => li.map((x) => [x.querySelector('h3')!.textContent, x.querySelector('.card-roots')!.textContent])), [['Four Colours (World)', 'Nintendo Entertainment System (NES)']]);
    // The card shows the picture that the game was left at.
    await page.waitForFunction(() => (document.querySelector('.card-picture') as HTMLCanvasElement).width > 0);
    await page.click('li[data-game] .card');
    await ready(page);
    const goesOn = await page.waitForFunction(() => Number(document.getElementById('status')!.dataset.tick));
    assert.ok(await goesOn.jsonValue() >= at, 'the first tick shown is not before the one it was left at');
    await toLibrary(page);
    await page.click('li[data-game] .card-remove');
    await page.click('li[data-game] .card-remove:text("Remove it and its saves")');
    await page.waitForSelector('li[data-game]', { state: 'detached' });
    const left = await page.evaluate(() => new Promise<string[]>((resolve, reject) => {
      const r = indexedDB.open('ugm', 1);
      r.onerror = () => reject(r.error);
      r.onsuccess = () => {
        const keys = r.result.transaction('kv').objectStore('kv').getAllKeys();
        keys.onsuccess = () => resolve(keys.result.map(String));
      };
    }));
    assert.deepEqual(left.filter((k) => /^(game|games|setup-file)\//.test(k)), [], 'nothing of the game is kept');
    assert.deepEqual(errors, []);
    await context.close();
  });

  test('a file chosen before the page has loaded its machines opens once it has', async () => {
    const context = await browser.newContext();
    const page = await context.newPage();
    let go = (): void => {};
    const held = new Promise<void>((resolve) => (go = resolve));
    await page.route('**/machines.js', async (route) => { await held; await route.continue(); });
    await page.goto(`${server.url}play/`, { waitUntil: 'commit' });
    await page.waitForFunction(() => (document.getElementById('file') as HTMLInputElement | null)?.onchange);
    await page.setInputFiles('#file', upload('one.nes', counting(1)));
    go();
    await ready(page);
    assert.equal(await page.textContent('#name'), 'one');
    assert.equal(await page.isHidden('#error'), true);
    await context.close();
  });

  test('the library loads what it shows and no machine, and a machine loads its own; the page says when one cannot be loaded', async () => {
    const context = await browser.newContext();
    const page = await context.newPage();
    const asked: string[] = [];
    page.on('request', (r) => asked.push(new URL(r.url()).pathname));
    // Every script and style sheet comes by an address of the version (web/site/pages.ts, atVersion).
    const version = /href="(\/at\/[0-9a-f]{16})\/style\.css"/.exec(readFileSync(join(dist, 'play/index.html'), 'utf8'))![1];
    const described = () => asked.filter((p) => /\/play\/(machines|sources|setups|made)\//.test(p)).sort();
    await page.goto(`${server.url}play/`);
    await page.waitForSelector('#library:not([hidden]) .card');
    assert.equal(await page.isVisible('#loading'), false);
    assert.deepEqual(described(), []);
    await page.goto(`${server.url}play/?machine=square`);
    await ready(page);
    assert.deepEqual(described(), [`${version}/play/machines/square.js`, `${version}/play/sources/square.js`]);
    const code = asked.filter((p) => /\.(js|css)$/.test(p));
    assert.ok(code.includes(`${version}/play/web/runner.js`));
    assert.deepEqual(code.filter((p) => !p.startsWith(`${version}/`)), []);
    await page.route('**/play/machines/glide.js', (route) => route.abort());
    await page.goto(`${server.url}play/?machine=glide`);
    await page.waitForSelector('#error:not([hidden])');
    assert.match((await page.textContent('#error'))!, /^The page could not be opened: a part of it did not arrive\. Check your connection, then load the page again\.$/);
    assert.equal(await page.isVisible('#loading'), false);
    await context.close();
  });

  test('of the setups that take a disk equally, the one whose other files the person has given plays it', async () => {
    const context = await browser.newContext();
    const { page, errors } = await library(context);
    const disk = new Uint8Array(901120);
    disk.set([...'DOS\0'].map((c) => c.charCodeAt(0)));
    disk.set([...'dos.library'].map((c) => c.charCodeAt(0)), 100);
    await opens(page, () => page.setInputFiles('#file', upload('one.adf', disk)));
    assert.equal(await page.inputValue('#setup-choice'), 'A disk with AROS');
    await page.selectOption('#setup-choice', 'A disk and your Kickstart');
    await page.setInputFiles('input[data-setup-given="kickstart"]', upload('kick.rom', amigaBootRom()));
    await page.waitForSelector('li[data-given="kickstart"][data-kept="true"]');
    await page.goto(`${server.url}play/`);
    await page.waitForSelector('#library:not([hidden]) .card');
    await opens(page, () => page.setInputFiles('#file', upload('two.adf', disk)));
    assert.equal(await page.textContent('#name'), 'two');
    assert.equal(await page.inputValue('#setup-choice'), 'A disk and your Kickstart');
    assert.deepEqual(errors, []);
    await context.close();
  });

  test('two games on one machine each keep their own save, and Reset starts a game with its save', async () => {
    const context = await browser.newContext();
    const { page, errors } = await library(context);
    await opens(page, () => page.setInputFiles('#file', upload('one.nes', counting(1))));
    await keptBattery(page, 1);
    await opens(page, () => page.click('#reset'));
    await keptBattery(page, 2);
    await toLibrary(page);
    await opens(page, () => page.setInputFiles('#file', upload('sixteen.nes', counting(16))));
    await keptBattery(page, 16);
    await toLibrary(page);
    assert.deepEqual(await page.$$eval('li[data-game] h3', (h) => h.map((x) => x.textContent)), ['sixteen', 'one'], 'the game played last comes first');
    await page.click('li[data-game]:nth-child(2) .card');
    await ready(page);
    assert.equal(await page.textContent('#name'), 'one');
    assert.equal(await battery(page), 2, 'the other game has not changed it');
    assert.deepEqual(errors, []);
    await context.close();
  });

  // Has the page save a file, and gives its path.
  const savedBy = async (page: Page, press: string): Promise<string> => {
    const [file] = await Promise.all([page.waitForEvent('download'), page.click(press)]);
    const path = join(scratch, `${newId()}-${file.suggestedFilename()}`);
    await file.saveAs(path);
    return path;
  };

  test('the saves of a game go to another browser in a file, without the game: once the person opens their copy of it, it goes on from where it was, with its save and its save states', async () => {
    const [here, there] = [await browser.newContext(), await browser.newContext()];
    const { page, errors } = await library(here);
    const game = upload('one.nes', counting(1));
    await opens(page, () => page.setInputFiles('#file', game));
    await keptBattery(page, 1);
    await opens(page, () => page.click('#reset'));
    await keptBattery(page, 2);
    await pause(page);
    await page.click('#snapshot');
    await page.waitForSelector('#states li');
    const at = await tickOf(page);
    const file = await savedBy(page, '#saves-save');
    assert.match(file, /one-\d{4}-\d\d-\d\d\.ugm-saves$/);
    const cart = Buffer.from(counting(1));
    const letters = cart.subarray(cart.findIndex((b, i) => i >= 16 && b !== cart[i + 1])).subarray(0, 64); // of its program
    for (const f of (await unzipEntries(readFileSync(file))).files) assert.equal((f.name.startsWith('values/') ? inflateRawSync(f.bytes) : Buffer.from(f.bytes)).includes(letters), false, `${f.name} holds none of the game`);

    const { page: other, errors: otherErrors } = await library(there);
    await other.setInputFiles('#file', file);
    await other.waitForSelector('#saves-dialog[open]');
    assert.match((await other.textContent('#saves-list li'))!, /^one.*1 save state.*open your copy \(one\.nes\)/s);
    // Pressing the button asks for the game's file at once.
    const [chooser] = await Promise.all([other.waitForEvent('filechooser'), other.click('#saves-take')]);
    await other.waitForSelector('li[data-game] button.card');
    assert.match((await other.textContent('li[data-game] button.card'))!, /Open your copy of the game \(one\.nes\)/);
    await opens(other, () => chooser.setFiles(game));
    const tick = await other.waitForFunction(() => Number(document.getElementById('status')!.dataset.tick));
    assert.ok(await tick.jsonValue() >= at, 'it goes on from where it was');
    assert.equal(await battery(other), 2);
    assert.equal(await other.$$eval('#states li', (li) => li.length), 1);
    await opens(other, () => other.click('#reset'));
    await keptBattery(other, 3);
    await toLibrary(other);
    assert.equal(await other.$$eval('li[data-game] a.card', (a) => a.length), 1);

    // The file again, where the game has been played on: its save comes back, and where the game was left is a save state now.
    await other.setInputFiles('#file', file);
    await other.waitForSelector('#saves-dialog[open]');
    assert.match((await other.textContent('#saves-list li'))!, /You have played it here too/);
    await opens(other, () => other.click('#saves-take'));
    await other.waitForSelector('#states li:nth-child(2)');
    assert.equal(await battery(other), 2);
    assert.deepEqual([errors, otherErrors], [[], []]);
    await here.close();
    await there.close();
  });

  test('the saves of every game go to another browser in one file; a game that UGM serves goes on there at once, and one whose file is not there says so', async () => {
    const [here, there] = [await browser.newContext(), await browser.newContext()];
    const { page, errors } = await library(here);
    await opens(page, () => page.setInputFiles('#file', upload('one.nes', counting(1))));
    await keptBattery(page, 1);
    await toLibrary(page);
    await page.goto(`${server.url}play/?machine=nes&play=thwaite`);
    await ready(page);
    await page.waitForFunction(() => Number(document.getElementById('status')!.dataset.tick) > 1_000_000);
    await toLibrary(page);
    const file = await savedBy(page, '#saves-all');

    const { page: other, errors: otherErrors } = await library(there);
    await other.setInputFiles('#file', file);
    await other.waitForSelector('#saves-dialog[open]');
    assert.deepEqual(await other.$$eval('#saves-list strong', (x) => x.map((s) => s.textContent)), ['Thwaite', 'one']);
    await other.click('#saves-take');
    await other.waitForSelector('li[data-game]');
    assert.deepEqual(await other.$$eval('li[data-game] .card', (x) => x.map((c) => [c.querySelector('h3')!.textContent, c.tagName])), [['Thwaite', 'A'], ['one', 'BUTTON']]);
    // Each has the picture that it was left at.
    await other.waitForFunction(() => [...document.querySelectorAll<HTMLCanvasElement>('li[data-game] .card-picture')].every((c) => c.width > 0));
    const id = await other.getAttribute('li[data-game]:nth-child(2)', 'data-game');
    await opens(other, () => other.click('li[data-game] a.card'));
    const tick = await other.waitForFunction(() => Number(document.getElementById('status')!.dataset.tick));
    assert.ok(await tick.jsonValue() > 1_000_000);
    await other.goto(`${server.url}play/?game=${id}`);
    await other.waitForSelector('#error:text("To go on with one, open your copy of the game")');
    assert.deepEqual([errors, otherErrors], [[], []]);
    await here.close();
    await there.close();
  });

  test('a game starts with a save that the person gives, and saves its own as a file', async () => {
    const context = await browser.newContext();
    const { page, errors } = await library(context);
    await opens(page, () => page.setInputFiles('#file', upload('one.nes', counting(1))));
    await keptBattery(page, 1);
    const file = await savedBy(page, '#content button:text("Save as a file")');
    const save = readFileSync(file);
    assert.deepEqual([save.length, save[0]], [Number((await page.textContent('#content tr:has([data-save]) td:nth-child(3)'))!.split(' ')[0]), 1]);
    save[0] = 40;
    await opens(page, () => page.setInputFiles('#content input[data-save="battery"]', upload('mine.srm', save.subarray(0, 512))));
    await keptBattery(page, 41);
    await page.setInputFiles('#content input[data-save="battery"]', upload('mine.srm', new Uint8Array(save.length + 1)));
    await page.waitForSelector('#error:text("mine.srm has")');
    assert.deepEqual(errors, []);
    await context.close();
  });

  test('a file that several machines\' files are like is asked about, and starts on the machine that the person chooses; a file that no machine\'s rules know is offered to every machine that takes a file', async () => {
    const context = await browser.newContext();
    const { page, errors } = await library(context);
    await page.setInputFiles('#file', upload('game.rom', atari2600Program()));
    await page.waitForSelector('#ways[open]');
    assert.equal(await page.textContent('#ways-title'), 'What should play game.rom?');
    await opens(page, () => page.click('#ways [data-way="atari2600"]'));
    assert.equal(await page.textContent('#name'), 'game');
    await firstPicture(page);
    await toLibrary(page);
    await page.setInputFiles('#file', upload('notes.xyz', new Uint8Array(100)));
    await page.waitForSelector('#ways[open]');
    assert.equal(await page.textContent('#ways-title'), 'Which machine is notes.xyz for?');
    assert.ok(await page.locator('#ways [data-way]').count() > 10);
    await page.click('#ways-close');
    assert.equal(await page.isVisible('#ways'), false);
    assert.deepEqual(errors, []);
    await context.close();
  });

  test('a DOS game\'s .zip with one program starts it on the DOS PC; with two, the person presses the one that starts it, or plays it on the other PC; the game has the archive\'s name where no directory names it', async () => {
    const context = await browser.newContext();
    const { page, errors } = await library(context);
    const program = Uint8Array.of(0xeb, 0xfe); // JMP to itself
    await opens(page, () => page.setInputFiles('#file', upload('ALONE.ZIP', zip([{ name: 'ALONE/ALONE.COM', bytes: program }]))));
    assert.match((await page.textContent('#tested'))!, /^On the DOS PC/);
    assert.equal(await page.textContent('#name'), 'ALONE');
    assert.equal(await page.inputValue('#setup-command'), 'ALONE.COM');
    await toLibrary(page);
    const pair = upload('A Pair.zip', zip([{ name: 'BOTH.COM', bytes: program }, { name: 'ASETUP.COM', bytes: program }]));
    await page.setInputFiles('#file', pair);
    await page.waitForSelector('#ways[open]');
    assert.equal(await page.textContent('#ways-title'), 'Which program starts A Pair?');
    assert.deepEqual(await page.$$eval('#ways [data-program]', (b) => b.map((x) => (x as HTMLElement).dataset.program)), ['BOTH.COM', 'ASETUP.COM', '']);
    await opens(page, () => page.keyboard.press('Enter'));
    assert.equal(await page.inputValue('#setup-command'), 'BOTH.COM');
    assert.equal(await page.textContent('#name'), 'A Pair');
    await toLibrary(page);
    await page.setInputFiles('#file', pair);
    await page.click('#ways summary');
    await page.click('#ways [data-way="ibmpc"]');
    await opens(page, () => page.click('#ways [data-program=""]'));
    assert.match((await page.textContent('#tested'))!, /^On the IBM PC XT/);
    assert.equal(await page.inputValue('#setup-command'), '');
    assert.deepEqual(errors, []);
    await context.close();
  });

  test('a Windows game in an LHA archive, with pages about it beside it, starts as the .zip of its files does, on the PC of Japan when the program has Japanese text', async () => {
    const context = await browser.newContext();
    const { page, errors } = await library(context);
    const word = (v: number, n: number): number[] => Array.from({ length: n }, (_, i) => Math.floor(v / 256 ** i) & 255);
    const crc = (b: Uint8Array): number => b.reduce((sum, x) => { sum ^= x; for (let i = 0; i < 8; i++) sum = (sum >> 1) ^ (sum & 1 ? 0xa001 : 0); return sum; }, 0);
    const stored = (name: string, bytes: Uint8Array): number[] => {
      const rest = [...Buffer.from('-lh0-'), ...word(bytes.length, 4), ...word(bytes.length, 4), 0, 0, 0, 0, 0x20, 0, name.length, ...Buffer.from(name), ...word(crc(bytes), 2)];
      return [rest.length, rest.reduce((a, b) => a + b, 0) & 255, ...rest, ...bytes];
    };
    const program = new Uint8Array(1024);
    program.set(Buffer.from('MZ'));
    program[0x3c] = 0x80;
    program.set([0x50, 0x45, 0, 0, 0x4c, 1], 0x80);
    program.set([0x82, 0xdc, 0x82, 0xb9, 0x82, 0xf1], 0x200); // \u307e\u305b\u3093 in code page 932
    const page1 = Buffer.from('<!DOCTYPE html><title>How to play</title>');
    await opens(page, () => page.setInputFiles('#file', upload('Game.lzh', Uint8Array.from([...stored('GAME.EXE', program), ...stored('index.html', page1), ...stored('rules.html', page1), 0]))));
    assert.match((await page.textContent('#tested'))!, /^On the Windows PC/);
    assert.equal(await page.textContent('#name'), 'Game');
    assert.match((await page.textContent('#setup'))!, /Sazanami Gothic/);
    assert.deepEqual(errors, []);
    await context.close();
  });

  // A PC's CD: a disc of files (ISO 9660) beside music, as a sheet and the files that it names. Its program, in a
  // directory of the disc, fills the picture with the colour that another file of the disc holds.
  test('a DOS game\'s CD opens on the DOS PC as its drive D, the person presses the program of the disc that starts it, and the game opened again has its disc', async () => {
    const a = new Asm(0x100);
    a.mov('ax', 0x0013).int(0x10); // 320 x 200 in 256 colours
    a.mov('ax', 0x3D00).db(0xBA).dwLabel('name').int(0x21); // opened to be read
    a.mov('bx', 'ax').mov('ah', 0x3F).mov('cx', 1).db(0xBA).dwLabel('colour').int(0x21);
    a.db(0xBE).dwLabel('colour').lodsb().mov('dx', 0xA000).mov('es', 'dx').xor('di', 'di').mov('cx', 64000).cld().rep().stosb();
    a.label('end').jmp('end');
    a.label('name').db(...new TextEncoder().encode('\\DATA\\COLOUR.BIN'), 0);
    a.label('colour').db(0);
    const { sheet, files } = dataAndMusic(filesystem('COLOURS', new Map([['PLAY/COLOURS.COM', a.build()], ['DATA/COLOUR.BIN', Uint8Array.of(4)], ['INSTALL.COM', Uint8Array.of(0xeb, 0xfe)]])), new Uint8Array(2352 * 75));
    const context = await browser.newContext();
    const { page, errors } = await library(context);
    await page.setInputFiles('#file', [upload('Colours.cue', new TextEncoder().encode(sheet)), ...[...files].map(([name, bytes]) => upload(name, bytes))]);
    await page.waitForSelector('#ways[open]');
    assert.equal(await page.textContent('#ways-title'), 'Which program starts Colours?');
    assert.deepEqual((await page.$$eval('#ways [data-program]', (b) => b.map((x) => (x as HTMLElement).dataset.program))).sort(), ['', 'D:\\INSTALL.COM', 'D:\\PLAY\\COLOURS.COM']);
    await opens(page, () => page.click('#ways [data-program$="COLOURS.COM"]'));
    assert.match((await page.textContent('#tested'))!, /^On the DOS PC/);
    assert.equal(await page.inputValue('#setup-command'), 'D:\\PLAY\\COLOURS.COM');
    const red = async (page: Page): Promise<void> => {
      await page.selectOption('#speed', 'max');
      await page.waitForFunction(() => {
        const c = document.querySelector<HTMLCanvasElement>('#screens canvas');
        return c !== null && [...c.getContext('2d')!.getImageData(c.width / 2, c.height / 2, 1, 1).data].slice(0, 3).join(' ') === '170 0 0';
      }, undefined, { timeout: 120_000 });
    };
    await red(page);
    const again = await openApp(context, new URL(page.url()).search);
    assert.equal(await again.isVisible('#needs'), false);
    await red(again);
    assert.deepEqual(errors, []);
    await context.close();
  });

  test('a file dropped on the page opens as one chosen does', async () => {
    const context = await browser.newContext();
    const { page, errors } = await library(context);
    const data = await page.evaluateHandle((bytes) => {
      const d = new DataTransfer();
      d.items.add(new File([Uint8Array.from(bytes)], 'dropped.nes'));
      return d;
    }, [...nrom(picture())]);
    await page.dispatchEvent('body', 'dragover', { dataTransfer: data });
    assert.equal(await page.evaluate(() => document.body.classList.contains('dropping')), true);
    await opens(page, () => page.dispatchEvent('body', 'drop', { dataTransfer: data }));
    assert.equal(await page.textContent('#name'), 'dropped');
    await firstPicture(page);
    assert.deepEqual(errors, []);
    await context.close();
  });
});

// Changing the disks of a game while it runs (web/disks.ts), with a program of three disks (atari-disks.ts): it shows a
// colour for the disk that it finds in the drive, and counts on each disk how many times it has found it.
describe('a game on several disks', () => {
  beforeEach(start);

  const file = (n: number) => `Numbers (Disk ${n} of 3).atr`;
  const archive = { name: 'Numbers.zip', mimeType: 'application/zip', buffer: Buffer.from(zip([3, 1, 2].map((n) => ({ name: file(n), bytes: numberedDisk(n) })))) };
  const opens = async (page: Page, act: () => Promise<unknown>): Promise<void> => {
    await page.evaluate(() => delete document.body.dataset.ready);
    await act();
    await ready(page);
    await page.selectOption('#speed', 'max');
  };
  const opened = async (viewport = { width: 1200, height: 900 }) => {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${server.url}play/`);
    await page.waitForSelector('#library:not([hidden]) .card');
    await opens(page, () => page.setInputFiles('#file', archive));
    return { page, close: async () => { assert.deepEqual(errors, []); await context.close(); } };
  };
  // What this browser keeps of a disk: its bytes, and whether what it held at first is kept beside them.
  const kept = (page: Page, name: string) => page.evaluate((name) => new Promise<{ bytes: number[]; original: boolean } | null>((resolve, reject) => {
    const r = indexedDB.open('ugm', 1);
    r.onerror = () => reject(r.error);
    r.onsuccess = () => {
      const all = r.result.transaction('kv').objectStore('kv').getAll();
      all.onsuccess = () => {
        r.result.close();
        const disk = (all.result as { file?: string; bytes?: Uint8Array; original?: Uint8Array }[]).find((x) => x?.file === name && x.bytes);
        resolve(disk ? { bytes: [...disk.bytes!], original: disk.original !== undefined } : null);
      };
    };
  }), name);
  // Waits until the program has found disk n so many times, by what this browser keeps of the disk.
  const found = async (page: Page, n: number, times: number): Promise<void> => {
    let now = -1;
    for (let k = 0; k < 300 && now !== times; k++) {
      const disk = await kept(page, file(n));
      now = disk ? timesFound(Uint8Array.from(disk.bytes)) : -1;
      if (now !== times) await page.waitForTimeout(100);
    }
    assert.equal(now, times, `disk ${n}`);
  };
  const colour = (page: Page) => page.$eval('#screens canvas', (c) => {
    const { width, height } = c as HTMLCanvasElement;
    return [...(c as HTMLCanvasElement).getContext('2d')!.getImageData(width >> 1, (height * 3) >> 2, 1, 1).data].join(' ');
  });
  const shows = async (page: Page, want: string): Promise<void> => {
    for (let k = 0; k < 300 && await colour(page) !== want; k++) await page.waitForTimeout(100);
    assert.equal(await colour(page), want);
  };
  const row = (n: number) => `#disks-list li:has(strong:text-is("${file(n)}"))`;
  const press = async (page: Page, n: number, text: string): Promise<void> => {
    if (!(await page.isVisible('#disks-dialog'))) await page.click('#disks');
    await page.click(`${row(n)} button:text-is("${text}")`);
  };
  const said = (page: Page, text: string) => page.waitForFunction((t) => document.getElementById('disks-said')!.textContent === t, text);

  test('a .zip of its disks opens as one game; the program finds each disk that the person puts in, and each keeps what the game wrote on it, until the person discards that', async () => {
    const { page, close } = await opened();
    assert.equal(await page.textContent('#name'), 'Numbers');
    await found(page, 1, 1);
    const first = await colour(page);
    assert.equal(await page.textContent('#disks span'), 'Disk');
    await page.click('#disks');
    await page.waitForSelector(row(3));
    assert.deepEqual(await page.$$eval('#disks-list li', (li) => li.map((x) => [x.querySelector('strong')!.textContent, (x as HTMLElement).dataset.at])), [[file(1), 'disk'], [file(2), ''], [file(3), '']]);
    await press(page, 2, 'Put in');
    assert.equal(await page.isVisible('#disks-dialog'), false);
    await said(page, `${file(2)} is in the machine.`);
    await found(page, 2, 1);
    const second = await colour(page);
    assert.notEqual(second, first);
    await press(page, 1, 'Put in');
    await found(page, 1, 2);
    await shows(page, first);
    // Discarded, the second disk is as it was in the archive, and is found for the first time again.
    await press(page, 2, 'Discard what the game wrote');
    await press(page, 2, 'Press again to discard it');
    await page.waitForSelector(`${row(2)}:not(:has(button:text("Discard")))`);
    assert.deepEqual(await kept(page, file(2)), { bytes: [...numberedDisk(2)], original: false });
    await press(page, 2, 'Put in');
    await found(page, 2, 1);
    // Reset starts the game with its first disk, and so does the archive opened again, which is the same game.
    await opens(page, () => page.click('#reset'));
    await found(page, 1, 3);
    await toLibrary(page);
    await opens(page, () => page.setInputFiles('#file', archive));
    await page.waitForSelector('#disks:not([hidden])');
    await page.click('#disks');
    await page.waitForSelector(row(3));
    assert.deepEqual(await page.$$eval('#disks-list strong', (x) => x.map((y) => y.textContent)), [file(1), file(2), file(3)]);
    assert.equal((await kept(page, file(2)))!.original, true);
    await page.click('#disks-close');
    await close();
  });

  test('the disks that a game wrote on go to another browser as what it wrote on them, once the person opens the disks there', async () => {
    const { page, close } = await opened();
    await found(page, 1, 1);
    await press(page, 2, 'Put in');
    await found(page, 2, 1);
    await pause(page);
    const [saved] = await Promise.all([page.waitForEvent('download'), page.click('#saves-save')]);
    const saves = join(scratch, 'numbers.ugm-saves');
    await saved.saveAs(saves);
    const wrote = await kept(page, file(2));
    await close();
    const context = await browser.newContext();
    const other = await context.newPage();
    await other.goto(`${server.url}play/`);
    await other.waitForSelector('#library:not([hidden]) .card');
    // The saves and the disks chosen together.
    await other.setInputFiles('#file', [{ name: 'numbers.ugm-saves', mimeType: 'application/octet-stream', buffer: readFileSync(saves) }, archive]);
    await opens(other, () => other.click('#saves-take'));
    assert.equal(await other.isVisible('#saves-said'), false);
    assert.deepEqual(await kept(other, file(2)), wrote);
    await found(other, 2, 1);
    await press(other, 1, 'Put in');
    await found(other, 1, 2);
    await context.close();
  });

  test('a disk that the person takes out leaves the drive empty; one can be added, blank or from a file, and removed; a file that is no disk of the machine\'s is refused', async () => {
    const { page, close } = await opened({ width: 390, height: 780 });
    await found(page, 1, 1);
    await press(page, 1, 'Take out');
    await said(page, 'There is no disk in the machine.');
    await page.click('#disks');
    await page.waitForSelector(row(1));
    assert.equal(await page.locator('#disks-list [data-at="disk"]').count(), 0);
    await page.click('#disks-blank');
    await page.waitForSelector('#disks-list strong:text-is("Blank disk")');
    await page.click('#disks-blank');
    await page.waitForSelector('#disks-list strong:text-is("Blank disk 2")');
    const four = numberedDisk(4);
    await page.setInputFiles('#disks-add', { name: 'Four.atr', mimeType: 'application/octet-stream', buffer: Buffer.from(four) });
    await page.waitForSelector('#disks-list strong:text-is("Four.atr")');
    await page.setInputFiles('#disks-add', { name: 'notes.zip', mimeType: 'application/zip', buffer: Buffer.from(zip([{ name: 'notes.txt', bytes: new Uint8Array(9) }])) });
    await page.waitForSelector('#disks-problem:not([hidden])');
    assert.equal(await page.textContent('#disks-problem'), 'notes.zip holds no disk that this machine takes.');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.getElementById('disks-dialog')!.getBoundingClientRect().right <= innerWidth), 'it fits a phone\'s screen');
    const blank = '#disks-list li:has(strong:text-is("Blank disk"))';
    await page.click(`${blank} button:text-is("Remove")`);
    await page.click(`${blank} button:text-is("Press again to remove it")`);
    await page.waitForSelector(blank, { state: 'detached' });
    await page.click('#disks-list li:has(strong:text-is("Four.atr")) button:text-is("Put in")');
    for (let k = 0; k < 300 && timesFound(Uint8Array.from((await kept(page, 'Four.atr'))!.bytes)) !== 1; k++) await page.waitForTimeout(100);
    assert.equal(timesFound(Uint8Array.from((await kept(page, 'Four.atr'))!.bytes)), 1);
    await close();
  });

  test('going back across a change, a save state and the page opened again each have the disk of that moment in the drive', async () => {
    const { page, close } = await opened();
    await found(page, 1, 1);
    const first = await colour(page);
    await pause(page);
    await page.click('#snapshot');
    await page.waitForSelector('#states li');
    await page.click('#run');
    // About 10 seconds of the machine's time with the first disk's colour, so that a Back that is let go late still shows it.
    await page.waitForFunction((to) => Number(document.getElementById('status')!.dataset.tick) >= to, await tickOf(page) + 18_000_000);
    await page.selectOption('#speed', '1');
    await press(page, 2, 'Put in');
    await found(page, 2, 1);
    const second = await colour(page);
    // Held until the first disk is in the drive again.
    await page.hover('#back');
    await page.mouse.down();
    await said(page, `${file(1)} is in the machine.`);
    await page.mouse.up();
    await pause(page);
    assert.equal(await colour(page), first);
    assert.deepEqual(await kept(page, file(2)), { bytes: [...numberedDisk(2)], original: false }, 'the second disk was not written on yet');
    // Its inputs, with the changes among them, replay to its state.
    await page.click('#run');
    await page.selectOption('#speed', 'max');
    await press(page, 2, 'Put in');
    await found(page, 2, 1);
    await pause(page);
    await openState(page);
    const [saved] = await Promise.all([page.waitForEvent('download'), page.click('#save-inputs')]);
    const recording = JSON.parse(readFileSync(await saved.path(), 'utf8')) as Recording;
    assert.equal(recording.events.filter((e) => e.kind === 'load' && e.name === 'disk').length, 3, 'the first disk, none, and the second');
    const os = servedMedium(machines().find((m) => m.name === 'atari8bit')!.setups!, 'altirraos_xl');
    assert.equal((await replayRecording(recording, [os, numberedDisk(1), numberedDisk(2)], 'wasm')).same, true);
    // The save state has the first disk in the drive; the second keeps what was written on it.
    await page.click('#states li button:text("Restore")');
    await said(page, `${file(1)} is in the machine.`);
    await page.click('#run');
    await press(page, 2, 'Put in');
    await found(page, 2, 2);
    await shows(page, second);
    // Left with the second disk in, the game goes on with it.
    await toLibrary(page);
    await opens(page, () => page.click('li[data-game] .card'));
    await page.click('#disks');
    await page.waitForSelector(`${row(2)}[data-at="disk"]`);
    await press(page, 1, 'Put in');
    await found(page, 1, 2);
    await shows(page, first);
    await close();
  });
});

// Discs too large for the page to hold (web/files.ts), of a program that fills the picture with a colour that it reads from
// far into the disc in the drive (playstation-discs.ts).
describe('a game on several full-size discs', () => {
  beforeEach(start);

  const NAMES = [1, 2].map((n) => `Colours (Disc ${n} of 2).bin`);
  const opens = async (page: Page, act: () => Promise<unknown>): Promise<void> => {
    await page.evaluate(() => delete document.body.dataset.ready);
    await act();
    await ready(page);
    await page.selectOption('#speed', 'max');
  };
  const [RED, GREEN, BLACK] = ['206 41 82', '16 231 33', '0 0 0'];
  const shows = async (page: Page, want: string): Promise<void> => {
    await page.waitForFunction((want) => {
      const c = document.querySelector<HTMLCanvasElement>('#screens canvas')!;
      return c.width === 320 && [...c.getContext('2d')!.getImageData(100, 100, 1, 1).data].slice(0, 3).join(' ') === want;
    }, want, { timeout: 60_000 });
  };
  const change = async (page: Page, n: number, press: string): Promise<void> => {
    await page.click('#disks');
    await page.click(`#disks-list li:has(strong:text-is("${NAMES[n - 1]}")) button:text-is("${press}")`);
  };
  // The keys under which this browser keeps each large file's bytes.
  const large = (page: Page) => page.evaluate(() => new Promise<string[]>((resolve, reject) => {
    const r = indexedDB.open('ugm', 1);
    r.onerror = () => reject(r.error);
    r.onsuccess = () => {
      const all = r.result.transaction('kv').objectStore('kv').getAllKeys(IDBKeyRange.bound('large/', 'large/~'));
      all.onsuccess = () => { r.result.close(); resolve(all.result.map(String)); };
    };
  }));

  test('its discs open as one game, each kept once; the program reads the disc that the person puts in; a save state and the game opened again have the disc of that moment; and a removed game leaves nothing of them', async () => {
    const path = (name: string) => join(scratch, name);
    const shas = [colourDisc([200, 40, 80]), colourDisc([16, 224, 32])].map((disc, k) => {
      const f = openSync(path(NAMES[k]), 'w');
      for (let at = 0; at < disc.length; at += 2 ** 22) writeSync(f, disc.read(at, 2 ** 22));
      closeSync(f);
      return disc.sha256();
    });
    writeFileSync(path('Colours.cue'), `FILE "${NAMES[0]}" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n`);
    const context = await browser.newContext();
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${server.url}play/`);
    await page.waitForSelector('#library:not([hidden]) .card');
    await opens(page, () => page.setInputFiles('#file', [NAMES[1], NAMES[0], 'Colours.cue'].map(path)));
    assert.equal(await page.textContent('#name'), 'Colours');
    await shows(page, RED);
    assert.deepEqual(await large(page), shas.map((x) => `large/${x}`).sort());
    await openState(page);
    await page.click('#snapshot');
    await page.waitForSelector('#states li');
    await change(page, 1, 'Take out');
    await shows(page, BLACK);
    await change(page, 2, 'Put in');
    await shows(page, GREEN);
    await page.click('#states li button:text("Restore")');
    await shows(page, RED);
    await change(page, 2, 'Put in');
    await shows(page, GREEN);
    // Left with the second disc in, the game goes on with it, and a state of the visit before has the first.
    await toLibrary(page);
    await opens(page, () => page.click('li[data-game] .card'));
    await shows(page, GREEN);
    await openState(page);
    await page.click('#states li button:text("Restore")');
    await shows(page, RED);
    assert.equal(await page.isVisible('#error'), false);
    await toLibrary(page);
    await page.click('li[data-game] .card-remove');
    await page.click('li[data-game] .card-remove:text("Remove it and its saves")');
    await page.waitForSelector('li[data-game]', { state: 'detached' });
    assert.deepEqual(await large(page), []);
    assert.deepEqual(errors, []);
    await context.close();
  });
});

// A PlayStation disc as people have it (playstation-discs.ts): a cue sheet and a file for each track.
describe('a game on a disc with a track of sound', () => {
  beforeEach(start);

  test('its cue sheet and files open as one game, whose save on the memory card is there after a reset; and a gamepad\'s sticks lean the pad\'s', async () => {
    const files = musicDisc().map(({ name, bytes }) => {
      writeFileSync(join(scratch, name), bytes);
      return join(scratch, name);
    });
    const context = await browser.newContext({ acceptDownloads: true });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => { navigator.getGamepads = () => [{ index: 0, id: '', mapping: 'standard', axes: [0, -1, 1, 0], buttons: [] } as unknown as Gamepad]; });
    await page.goto(`${server.url}play/`);
    await page.waitForSelector('#library:not([hidden]) .card');
    // The sheet alone is no disc.
    await page.setInputFiles('#file', files[0]);
    await page.waitForFunction(() => document.querySelector('#error')!.textContent!.includes('names "Tune (Track 1).bin", which is not among the files'));
    await page.evaluate(() => delete document.body.dataset.ready);
    await page.setInputFiles('#file', files);
    await ready(page);
    assert.equal(await page.textContent('#name'), 'Tune');
    await page.selectOption('#speed', 'max');
    const shows = (want: string) => page.waitForFunction((want) => {
      const c = document.querySelector<HTMLCanvasElement>('#screens canvas')!;
      return c.width === 320 && [...c.getContext('2d')!.getImageData(100, 100, 1, 1).data].slice(0, 3).join(' ') === want;
    }, want, { timeout: 60_000 });
    await shows('255 0 0');
    await openState(page);
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#save-inputs')]);
    const { events } = JSON.parse(readFileSync(await download.path(), 'utf8')) as { events: { kind: string; name: string; value?: string }[] };
    const last = (name: string) => events.filter((e) => e.kind === 'input' && e.name === name).at(-1)?.value;
    assert.deepEqual(['left_x_1', 'left_y_1', 'right_x_1', 'right_y_1', 'left_y_2'].map(last), [undefined, '128', '127', undefined, undefined]);
    await page.waitForTimeout(2000); // the page keeps what the machine saves about once a second
    await page.click('#reset');
    await shows('0 255 0');
    assert.deepEqual(errors, []);
    await context.close();
  });
});

// A game that UGM serves, one of the `games` of machines/dmg/setups.json, machines/cgb/setups.json and
// machines/nes/setups.json: the person opens F-Sub, a game whose licence lets UGM pass it on, at the address that its card
// in the library has; the page starts it, names its licence, and runs it as Node runs it; and it then stands among the
// person's games.
describe('a game that UGM serves, opened in the page', () => {
  beforeEach(start);

  // The person opens F-Sub; `frame` is about one frame of the machine, in ticks; `root` is the root that the game asks for.
  const play = async (machine: string, served: string, frame: number, root = machine) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(`${server.url}play/`);
    await page.waitForSelector('#library:not([hidden]) .card');
    await page.fill('#search', 'F-Sub');
    const address = `?machine=${machine}&play=fsub`;
    // A game that UGM serves for several machines has one card, for the first of them.
    if (machine === 'cgb') await page.click(`.shelf:not([hidden]) a.card[href="${address}"]:visible`);
    else await page.goto(new URL(address, page.url()).href);
    await ready(page);
    await pause(page);
    assert.equal(await page.textContent('#name'), 'F-Sub');
    await page.waitForSelector(`#setup li[data-served="${served}"][data-kept="true"]`, { state: 'attached' });
    const setups = machines().find((m) => m.name === machine)!.setups!;
    const medium = setups.served[served];
    const hrefs = await page.$$eval(`#setup li[data-served="${served}"] a`, (as) => as.map((a) => a.getAttribute('href')));
    assert.deepEqual([...new Set(hrefs)].sort(), [medium.file, ...medium.parts.flatMap((p) => p.licenceFiles)].map((f) => `${medium.dir}/${f.path}`).sort());
    for (const p of medium.parts) assert.ok((await page.textContent(`#setup li[data-served="${served}"]`))!.includes(p.notice));
    await step(page, Math.max(frame, frame * 200 - (await tickOf(page))));
    const at = await tickOf(page);
    const { hash } = await stateAt(page, at);
    const s = new Session(machineDesign(root, machine), compiled);
    s.load('cartridge', servedMedium(setups, served));
    s.run(at);
    assert.equal(hash, s.hash(), 'the page\'s machine is in the state that Node\'s is in with F-Sub\'s cartridge');
    const library = await context.newPage();
    await library.goto(`${server.url}play/`);
    await library.waitForSelector('li[data-game]');
    assert.deepEqual(await library.$$eval('li[data-game] a.card', (as) => as.map((a) => a.getAttribute('href'))), [address], 'the game is among the person\'s');
    await context.close();
  };

  test('nes: the person opens F-Sub (MMC5), and the page runs the cartridge UGM serves as Node runs it, on the Family Computer, which plays the MMC5\'s sound', () => play('nes', 'fsub_nes', 341 * 262, 'nes(FAMICOM = 1)'));

  for (const [machine, served] of [['dmg', 'fsub_gb'], ['cgb', 'fsub_gbc']]) {
    test(`${machine}: the person opens F-Sub, and the page runs the cartridge UGM serves as Node runs it`, () => play(machine, served, 70224));

    test(`${machine}: the person opens F-Sub for two players, and the page opens two of the console joined by a link cable, with UGM's cartridge in each, and runs them as Node runs them`, async () => {
      const context = await browser.newContext();
      const page = await openApp(context, `?machine=${machine}&play=fsub_link`);
      await pause(page);
      assert.equal(await page.locator('canvas[data-name]').count(), 2, 'the page shows both screens');
      await step(page, Math.max(70224, 70224 * 200 - (await tickOf(page))));
      const at = await tickOf(page);
      const { hash } = await stateAt(page, at);
      const setups = machines().find((m) => m.name === machine)!.setups!;
      const s = new Session(machineDesign(`${machine}_link`, machine), compiled);
      s.load('cartridge_1', servedMedium(setups, served));
      s.load('cartridge_2', servedMedium(setups, served));
      s.run(at);
      assert.equal(hash, s.hash(), 'the page\'s machines are in the state that Node\'s are in');
      await context.close();
    });
  }
});

// Playing together (src/together.ts, web/together.ts): two browsers, each with storage of its own, play F-Sub on two
// Game Boys joined by a link cable, one player in each. The rooms service is the one the deployed service runs
// (rooms/relay.ts), standing in for it in this process. Neither page sends anything anywhere until the person opens or
// joins a room, and then only to the rooms service (and to the other browser, directly); each browser's pad reaches
// both machines at the same tick; and both pages' machines go through the same states as Node's.
describe('playing together', () => {
  beforeEach(start);

  // The rooms service, in this process: each room by its code, with the browsers in it.
  const rooms = new Map<string, Peer[]>();
  const withRooms = async (context: BrowserContext): Promise<string[]> => {
    const sockets: string[] = [];
    await context.routeWebSocket(`${ROOMS}**`, (ws) => {
      sockets.push(ws.url());
      const url = new URL(ws.url());
      const code = url.pathname.split('/').at(-1)!;
      const inRoom = rooms.get(code) ?? [];
      const why = refusal(inRoom.length, url.searchParams.get('as'));
      if (why) return void ws.close({ code: 4000, reason: why });
      const peer: Peer = { id: newId(), send: (text) => ws.send(text) };
      rooms.set(code, [...inRoom, peer]);
      const others = () => rooms.get(code)!.filter((p) => p !== peer);
      arrived(others(), peer, []);
      ws.onMessage((text) => { if (received(others(), peer, String(text))) ws.close({ code: 4000 }); });
      ws.onClose(() => {
        rooms.set(code, others());
        departed(others(), peer);
      });
    });
    return sockets;
  };

  test('two browsers connect once their connections have their certificates', async () => {
    const contexts = [await browser.newContext(), await browser.newContext()];
    await Promise.all(contexts.map(withRooms));
    // What Chromium does now and then (web/together.ts, `connection`), every time: a connection that has not been made
    // with a certificate, or has not answered getStats() yet, fails to connect.
    for (const c of contexts) await c.addInitScript(() => {
      const { setLocalDescription, getStats } = RTCPeerConnection.prototype;
      const answered = new WeakSet<RTCPeerConnection>();
      RTCPeerConnection.prototype.getStats = async function (this: RTCPeerConnection) {
        const stats = await getStats.call(this);
        if (this.getConfiguration().certificates?.length) answered.add(this);
        return stats;
      };
      RTCPeerConnection.prototype.setLocalDescription = async function (this: RTCPeerConnection) {
        if (!answered.has(this)) throw new Error('Fingerprint provided but no identity available.');
        await (setLocalDescription as () => Promise<void>).call(this);
      };
    });
    const a = await openApp(contexts[0], '?machine=nes');
    await openPanel(a, '#together-panel');
    await a.click('#together-open');
    const link = (await a.getAttribute('#together-link', 'href'))!;
    const b = await openApp(contexts[1], new URL(link).search);
    await b.click('#together-join');
    await b.waitForSelector('#together-status:has-text("Ready")');
    await a.waitForSelector('#together-people li:has-text("runs the same game")');
    await Promise.all(contexts.map((c) => c.close()));
  });

  for (const [machine, served] of [['dmg', 'fsub_gb'], ['cgb', 'fsub_gbc']]) {
    test(`${machine}: two browsers play F-Sub for two players together, each with one pad, and their machines go through the same states`, async () => {
      const setups = machines().find((m) => m.name === machine)!.setups!;
      const contexts = [await browser.newContext(), await browser.newContext()];
      const sockets = await Promise.all(contexts.map(withRooms));
      const requests: string[] = [];
      for (const c of contexts) c.on('request', (r) => requests.push(r.url()));
      const [a, b] = await Promise.all(contexts.map((c, k) => openApp(c, k === 0 ? `?machine=${machine}&play=fsub_link` : `?machine=${machine}`)));
      // The first browser plays F-Sub for two players and opens a room.
      assert.ok(await a.isVisible('#together-panel'), 'a game with two pads offers to play together');
      assert.deepEqual(sockets.map((x) => x.length), [0, 0], 'nothing is sent anywhere until a room is opened');
      assert.deepEqual(requests.filter((u) => !u.startsWith(server.url)), []);
      await openPanel(a, '#together-panel');
      await a.click('#together-open');
      const code = (await (await a.waitForSelector('#together-shown:not(:empty)')).textContent())!;
      // The second browser, which runs one Game Boy with no cartridge, joins: it opens the room's game, which UGM serves to
      // it too, and is ready.
      const link = (await a.getAttribute('#together-link', 'href'))!;
      assert.equal(new URL(link).searchParams.get('room'), code);
      await b.goto(link);
      await ready(b);
      assert.equal(await b.inputValue('#together-code'), code);
      await b.evaluate(() => delete document.body.dataset.ready);
      await b.click('#together-join');
      await ready(b);
      await b.waitForSelector('#together-status:has-text("Ready")');
      await a.waitForSelector('#together-people li:has-text("runs the same game")');
      await a.click('#together-start');
      await Promise.all([a, b].map((p) => p.waitForSelector('#together-status:has-text("Playing together")')));
      assert.match((await a.textContent('#together-status'))!, /as player 1 of 2/);
      assert.match((await b.textContent('#together-status'))!, /as player 2 of 2/);
      // Each person's arrow key drives the pad of their own Game Boy, on both machines.
      await a.keyboard.down('ArrowLeft'); // buttons_1, bit 1
      await b.keyboard.down('ArrowRight'); // buttons_2, bit 0
      const turnAtLeast = (p: Page, turn: number) => p.waitForFunction((t) => Number(document.getElementById('together-status')!.dataset.turn) >= t, turn, { timeout: 120000 });
      const now = Number(await a.getAttribute('#together-status', 'data-turn'));
      await Promise.all([a, b].map((p) => turnAtLeast(p, now + 30)));
      await a.keyboard.up('ArrowLeft');
      await b.keyboard.up('ArrowRight');
      await b.keyboard.press('Enter'); // Start, on the second Game Boy
      await Promise.all([a, b].map((p) => turnAtLeast(p, 150)));
      for (const p of [a, b]) assert.equal(await p.getAttribute('#together-status', 'data-diverged'), 'false');
      await pause(a);
      await pause(b);
      // Each page's inputs and loads, as it saves them, replayed in Node, give the state each page ended in; the two
      // pages gave every input at the same tick.
      const recordings: Recording[] = [];
      for (const p of [a, b]) {
        const [saved] = await Promise.all([p.waitForEvent('download'), p.evaluate(() => document.getElementById('save-inputs')!.click())]);
        recordings.push(JSON.parse(readFileSync(await saved.path(), 'utf8')) as Recording);
      }
      const design = machineDesign(`${machine}_link`, machine);
      const cartridge = servedMedium(setups, served);
      const until = Math.min(...recordings.map((r) => r.end.tick));
      const logs = recordings.map((r) => eventsOf(r, (sha) => (sha === sha256(cartridge) ? cartridge : null)));
      const upTo = (log: typeof logs[0]) => log.filter((e) => e.tick < until).map((e) => (e.kind === 'input' ? `${e.tick} ${e.name}=${e.value}` : `${e.tick} load ${e.name}`));
      assert.deepEqual(upTo(logs[1]), upTo(logs[0]));
      const inputs = upTo(logs[0]).filter((e) => !e.includes(' load '));
      assert.ok(inputs.some((e) => e.endsWith('buttons_1=2')) && inputs.some((e) => e.endsWith('buttons_2=1')) && inputs.some((e) => e.endsWith('buttons_2=128')), inputs.join('; '));
      recordings.forEach((r, k) => assert.equal(replay(design, logs[k], r.end.tick, compiled).hash(), r.end.hash, `page ${k + 1}'s machine is in the state Node's is in`));
      // Nothing was sent but to the site, the rooms service, and (unseen here) the other browser.
      assert.deepEqual(requests.filter((u) => !u.startsWith(server.url)), []);
      assert.deepEqual(sockets.map((s) => s.map((u) => u.replace(/\/[A-Z0-9]{6}\?as=\w+$/, ''))), [[ROOMS.replace(/\/$/, '')], [ROOMS.replace(/\/$/, '')]]);
      await Promise.all(contexts.map((c) => c.close()));
    });
  }
});

describe('playing', () => {
  beforeEach(start);

  test('on a phone: a game opens from the library, fills the width at a whole scale, and plays by touch', async () => {
    const context = await browser.newContext({ ...devices['iPhone 13'] });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${server.url}play/`);
    await page.locator('.card:has(h3:text-is("Glide"))').tap();
    await ready(page);
    // The controls come from glide's `host pad`: a direction pad with four arms, and its two buttons.
    assert.equal(await page.locator('.dpad .arm').count(), 4);
    assert.deepEqual(await page.locator('.pad-button').allTextContents(), ['Start', 'Retry']);
    // The screen and the controls fit the phone's width, and each pixel of the screen is a whole number of device pixels.
    const fit = await page.evaluate(() => {
      const c = document.querySelector('canvas[data-name="screen"]')!.getBoundingClientRect();
      const pad = document.querySelector('.pad-buttons')!.getBoundingClientRect();
      return { scale: (c.width * devicePixelRatio) / 160, width: c.width, pad: pad.bottom, wide: document.documentElement.scrollWidth, view: innerWidth, height: innerHeight };
    });
    assert.ok(Math.abs(fit.scale - Math.round(fit.scale)) < 0.01 && fit.scale >= 3, `scale ${fit.scale}`);
    assert.ok(fit.width > fit.view * 0.7, `width ${fit.width}`);
    assert.ok(fit.wide <= fit.view, 'no sideways scrolling');
    assert.ok(fit.pad <= fit.height, 'the buttons are on the screen without scrolling');
    // A finger held on a control sets its bit until it lifts; a short tap is held long enough for the machine to see.
    const cdp = await context.newCDPSession(page);
    const centre = async (selector: string) => {
      const r = (await page.locator(selector).boundingBox())!;
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    };
    const title = await firstPicture(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [await centre('.pad-button:text-is("Start")')] });
    await page.waitForSelector('.pad-button.held:text-is("Start")');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForSelector('.pad-button.held', { state: 'detached' });
    const board = await screenChanges(page, title);
    // A finger on the right of the direction pad, sliding to its upper right, holds right and then right and up.
    const dpad = (await page.locator('.dpad').boundingBox())!;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: dpad.x + dpad.width * 0.9, y: dpad.y + dpad.height / 2 }] });
    await page.waitForSelector('.arm.right.held');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: dpad.x + dpad.width * 0.9, y: dpad.y + dpad.height * 0.1 }] });
    await page.waitForSelector('.arm.up.held');
    assert.equal(await page.locator('.arm.right.held').count(), 1);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForSelector('.arm.held', { state: 'detached' });
    await screenChanges(page, board);
    assert.deepEqual(errors, []);
    await context.close();
  });

  test('on a phone held sideways: the direction pad, the screen and the buttons share one row', async () => {
    const context = await browser.newContext({ ...devices['iPhone 13 landscape'] });
    const page = await context.newPage();
    await page.goto(`${server.url}play/?machine=hop`);
    await ready(page);
    const boxes = await page.evaluate(() => ['.dpad', 'canvas[data-name="screen"]', '.pad-buttons', '.bar'].map((s) => {
      const r = document.querySelector(s)!.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    }));
    const [dpad, screen, buttons, bar] = boxes;
    assert.ok(dpad.right <= screen.left && screen.right <= buttons.left, JSON.stringify(boxes));
    const height = await page.evaluate(() => innerHeight);
    for (const b of boxes) assert.ok(b.top >= 0 && b.bottom <= height, JSON.stringify(b));
    assert.ok(bar.top >= screen.bottom - 1);
    // The NES needs a cartridge: the request is what the page shows, and neither the screen that it cannot yet draw nor its controls.
    await page.goto(`${server.url}play/?machine=nes`);
    await ready(page);
    assert.equal(await page.isVisible('.stage #needs'), true);
    for (const s of ['canvas[data-name="screen"]', '.dpad', '.pad-buttons', '.bar']) assert.equal(await page.isVisible(s), false, s);
    await context.close();
  });

  // It asks the page nothing but through what the page writes to its console: a script that a test runs in a page counts as the person's
  // doing something there.
  test('the first touch of a game\'s buttons turns its sound on, and no error shows while a game opens', async () => {
    const strict = await chromium.launch({ args: ['--autoplay-policy=document-user-activation-required'] });
    try {
      const context = await strict.newContext({ viewport: { width: 375, height: 740 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
      const page = await context.newPage();
      type Told = { ready: boolean; silent: boolean; button: [number, number] | null };
      await page.addInitScript(() => {
        new MutationObserver(() => {
          const e = document.getElementById('error');
          if (e && !e.hidden) console.log(`error ${e.textContent}`);
        }).observe(document, { subtree: true, childList: true, attributes: true });
        setInterval(() => {
          const r = document.querySelector('#pad-buttons :first-child')?.getBoundingClientRect();
          console.log(`told ${JSON.stringify({ ready: document.body?.dataset.ready !== undefined, silent: document.getElementById('sound')?.hidden === false, button: r?.width ? [r.x + r.width / 2, r.y + r.height / 2] : null })}`);
        }, 50);
      });
      const errors: string[] = [];
      let last: Told | null = null;
      page.on('console', (m) => {
        if (m.text().startsWith('told ')) last = JSON.parse(m.text().slice(5)) as Told;
        else if (m.text().startsWith('error ')) errors.push(m.text());
      });
      const until = async (what: string, f: (t: Told) => boolean): Promise<Told> => {
        for (const end = Date.now() + 60_000; Date.now() < end; await new Promise((r) => setTimeout(r, 50))) if (last && f(last)) return last;
        throw new Error(`not in a minute: ${what}; ${JSON.stringify(last)}`);
      };
      await page.goto(`${server.url}play/?machine=square`);
      const { button } = await until('the game is open, and silent', (t) => t.ready && t.silent && t.button !== null);
      await page.touchscreen.tap(...button!);
      await until('it sounds', (t) => !t.silent);
      assert.deepEqual(errors, []);
    } finally {
      await strict.close();
    }
  });

  test('on a phone: the game stays in view above the panels that change it, with its buttons one press away, and what the person was at in a panel stays in sight', async () => {
    const context = await browser.newContext({ ...devices['iPhone 13'] });
    const page = await openApp(context, '?machine=ramble');
    const box = (selector: string) => page.$eval(selector, (e) => e.getBoundingClientRect().toJSON() as DOMRect);
    // A finger presses what it sees, where that is: unlike tap(), this scrolls nothing.
    const press = async (selector: string) => {
      const r = await box(selector);
      await page.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2);
    };
    const height = await page.evaluate(() => innerHeight);
    await page.locator('#views [data-view="change"]').tap();
    // The choice of view, and the first panel, come right below the game.
    const game = await box('#game');
    const views = await box('#views');
    assert.ok(views.top >= game.bottom && views.bottom < height, `the game ends at ${game.bottom}, the choice of view is from ${views.top} to ${views.bottom}`);
    await page.locator('#numbers-panel > summary').tap();
    await page.$eval('#find-look', (e) => e.scrollIntoView());
    const inSight = async () => {
      const [stage, all, look] = [await box('.stage'), await box('#game'), await box('#find-look')];
      assert.ok(stage.top >= 0 && stage.height > 150, `the picture is at ${stage.top}, ${stage.height} high`);
      assert.ok(look.top >= all.bottom && look.bottom <= height, `the game ends at ${all.bottom}, and the button in the panel is from ${look.top} to ${look.bottom}`);
      return look.top;
    };
    const at = await inSight();
    assert.equal(await page.isVisible('.dpad'), false);
    await press('#pad-toggle');
    await page.waitForSelector('.dpad');
    assert.equal(await page.getAttribute('#pad-toggle', 'aria-pressed'), 'true');
    assert.ok((await inSight()) > at);
    await press('#pad-toggle');
    await page.waitForSelector('.dpad', { state: 'hidden' });
    assert.ok(Math.abs((await inSight()) - at) < 1, 'the panel is where it was');
    // A copy to edit is come to with its code, though its lenses open above it.
    await page.locator('#make-panel > summary').tap();
    await page.locator('#make-copy').tap();
    await page.waitForSelector('#work-run');
    await ready(page);
    // Its lenses take the height that they need once the copy runs, and the browser then moves the page by as much.
    await page.waitForFunction(() => {
      const [name, game] = ['work-run', 'game'].map((id) => document.getElementById(id)!.getBoundingClientRect());
      return name.top >= game.bottom && name.bottom <= innerHeight;
    });
    // Held sideways, the game is beside its panels, and its buttons take the whole window.
    await page.setViewportSize({ width: 750, height: 342 });
    await page.waitForFunction(() => innerWidth === 750 && document.getElementById('tools')!.getBoundingClientRect().left >= document.getElementById('game')!.getBoundingClientRect().right);
    await press('#pad-toggle');
    await page.waitForSelector('.dpad');
    assert.equal((await box('#game')).width, 750);
    await press('#pad-toggle');
    await page.setViewportSize({ width: 390, height });
    // Going back to playing, the game has the window again, with its buttons.
    await page.locator('#views [data-view="play"]').tap();
    await page.waitForSelector('.dpad');
    const pad = await box('.dpad');
    assert.ok(pad.top > 0 && pad.bottom <= height, `the direction pad is from ${pad.top} to ${pad.bottom}`);
    assert.equal(await page.isVisible('#pad-toggle'), false);
    await context.close();
  });

  test('on a phone: the phone\'s own keyboard types to a machine that declares a keyboard', async () => {
    const context = await browser.newContext({ ...devices['iPhone 13'] });
    const page = await openApp(context, '?machine=zmachine');
    await page.selectOption('#root', 'zmachine_v5');
    await page.click('#root-go');
    await ready(page);
    await page.locator('#needs input[type="file"]').setInputFiles(echoStory());
    await page.waitForSelector('#needs[hidden]', { state: 'attached' });
    await ready(page);
    assert.equal(await page.locator('.pad-button, .dpad').count(), 0); // it declares no pad
    await page.locator('#keyboard').tap();
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'type');
    // A phone's keyboard says what it typed (beforeinput), not which keys went down and up.
    await page.evaluate(() => {
      const box = document.getElementById('type')!;
      for (const data of ['Hi', ' there']) box.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data, cancelable: true, bubbles: true }));
      box.dispatchEvent(new InputEvent('beforeinput', { inputType: 'deleteContentBackward', cancelable: true, bubbles: true }));
      box.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertLineBreak', cancelable: true, bubbles: true }));
    });
    assert.deepEqual(await screenRows(page, 'hi ther'), ['hi ther', 'hi ther', '_']);
    // What a story says is text too, from the start, as large as the page's own.
    await page.waitForFunction(() => [...document.querySelectorAll('#telling-text p')].map((p) => p.textContent).join() === 'hi ther,hi ther');
    assert.ok(await page.$eval('#telling-text', (e) => parseFloat(getComputedStyle(e).fontSize)) >= 16);
    await context.close();
  });

  test('on a phone: a game for a keyboard has the keys that it is played with, and the person can choose others', async () => {
    const context = await browser.newContext({ ...devices['iPhone 13'] });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${server.url}play/?machine=zx81&play=pirate_invaders`);
    await ready(page);
    const buttons = () => page.locator('#pad-buttons .pad-button').evaluateAll((all) => all.map((b) => [...b.childNodes].map((c) => c.textContent)));
    assert.deepEqual(await buttons(), [['Space', 'Shoot'], ['S', 'Start']]);
    assert.deepEqual(await page.locator('#pad-directions .arm').evaluateAll((all) => all.map((a) => (a as HTMLElement).dataset.direction)), ['left', 'right']);
    // Everything that the game is played with is on the screen without scrolling, and nothing is wider than it.
    const inside = (selector: string) => page.locator(selector).evaluateAll((all) => all.every((e) => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; }));
    assert.ok(await inside('#screens canvas, #pad-directions .arm, #pad-buttons .pad-button, #pad-change'));
    // The first press of S starts the game, whose picture is another then.
    const cdp = await context.newCDPSession(page);
    const hold = async (selector: string) => {
      const r = (await page.locator(selector).boundingBox())!;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: r.x + r.width / 2, y: r.y + r.height / 2 }] });
    };
    const lift = () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const heldKeys = () => page.locator('#bindings td.num[data-port="keys"]').evaluateAll((all) => all.filter((c) => c.textContent === '1').length);
    await hold('#pad-buttons .pad-button:has-text("Start")');
    await page.waitForSelector('#pad-buttons .pad-button.held:has-text("Start")');
    assert.equal(await heldKeys(), 1);
    await lift();
    await page.waitForSelector('.pad-button.held', { state: 'detached' });
    assert.equal(await heldKeys(), 0);

    // The machine's keyboard takes the place of the pad's controls, and a key is held while the finger is down, wherever it moves.
    await page.locator('#keyboard').tap();
    assert.equal(await page.isVisible('#pad-buttons'), false);
    assert.ok(await inside('#keys-rows .key'));
    await hold('#keys-rows .key[data-key="KeyZ"]');
    await page.waitForSelector('.key.held[data-key="KeyZ"]');
    const q = (await page.locator('#keys-rows .key[data-key="KeyQ"]').boundingBox())!;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: q.x + 5, y: q.y + 5 }] });
    assert.deepEqual(await page.locator('.key.held').allTextContents(), ['Z']);
    assert.equal(await heldKeys(), 1);
    await lift();
    await page.waitForSelector('.key.held', { state: 'detached' });

    // A new button, another key for one that is there, a button taken away, and other directions.
    await page.locator('#keys-choose').tap();
    await page.locator('#buttons-keys .key[data-key="KeyZ"]').tap();
    await page.locator('#buttons-buttons .pad-button:has-text("Shoot")').tap();
    await page.locator('#buttons-keys .key[data-key="KeyM"]').tap();
    await page.locator('#buttons-buttons .pad-button:has-text("Start")').tap();
    await page.locator('#buttons-remove').tap();
    await page.locator('#buttons-sets button:text-is("W A S D")').tap();
    await page.locator('#buttons-close').tap();
    assert.equal(await page.isVisible('#keys'), false);
    const chosen = [['M'], ['Z']];
    assert.deepEqual(await buttons(), chosen);
    assert.equal(await page.locator('#pad-directions .arm').count(), 4);
    // They are kept for this game, and no other game has them.
    await page.goto(`${server.url}play/?machine=zx81&play=knights_quest`);
    await ready(page);
    assert.deepEqual(await buttons(), [['F', 'Fight'], ['R', 'Run'], ['B', 'Bribe']]);
    await page.goto(`${server.url}play/?machine=zx81&play=pirate_invaders`);
    await ready(page);
    assert.deepEqual(await buttons(), chosen);
    await page.locator('#pad-change').tap();
    await page.locator('#buttons-usual').tap();
    assert.deepEqual(await buttons(), [['Space', 'Shoot'], ['S', 'Start']]);
    assert.deepEqual(errors, []);
    await context.close();
  });

  test('keys kept from before named buttons give way to the named defaults, and a key the person chose stays', async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    await page.goto(`${server.url}play/?machine=glide`);
    await ready(page);
    // Glide's keys as the page kept them before named buttons (Start on Z, Retry on X), with Left moved to J.
    const info = new Session(machineDesign('glide', 'glide')).info;
    const earlier = defaultBindings(info.inputs, info.keyboard, info.pads, info.places, false);
    assert.equal(earlier.find((b) => b.label === 'Start')!.key, 'KeyZ');
    earlier.find((b) => b.label === 'Left')!.key = 'KeyJ';
    await page.evaluate((value) => new Promise<void>((resolve, reject) => {
      const r = indexedDB.open('ugm', 1);
      r.onsuccess = () => {
        const put = r.result.transaction('kv', 'readwrite').objectStore('kv').put(value, 'bindings/glide');
        put.onsuccess = () => resolve();
        put.onerror = () => reject(put.error);
      };
      r.onerror = () => reject(r.error);
    }), JSON.parse(JSON.stringify(earlier)));
    await page.reload();
    await ready(page);
    assert.deepEqual(await page.locator('#hint span').allTextContents(), ['J→↑↓ Move', 'Return Start', 'Z Retry']);
    await context.close();
  });

  // A page whose gamepads are those that `hold` gives it: for each, the numbers of the buttons held.
  const openWithGamepads = async (context: BrowserContext, query: string, ...ids: string[]) => {
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => { navigator.getGamepads = () => (window as unknown as { pads?: Gamepad[] }).pads ?? []; });
    await page.goto(`${server.url}play/${query}`);
    await ready(page);
    const hold = (...held: number[][]) => page.evaluate(([ids, held]) => {
      (window as unknown as { pads: unknown[] }).pads = ids.map((id, index) => ({ index, id, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, k) => ({ pressed: held[index]?.includes(k) ?? false })) }));
    }, [ids, held] as const);
    return { page, errors, hold };
  };

  test('a gamepad plays the keys of a game, the page names its buttons, and a button that the person chooses stays chosen', async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const { page, errors, hold } = await openWithGamepads(context, '?machine=glide', 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)');
    const hint = (want: string[]) => page.waitForFunction((want) => [...document.querySelectorAll('#hint span')].map((s) => s.textContent).join('|') === want, want.join('|'));
    await hold([0]);
    await hint(['D-pad Move', 'Options Start', '✕ Retry']);
    await page.waitForSelector('#bindings td[data-port="buttons"][data-bit="5"]:text("1")', { state: 'attached' });
    await hold([]);
    // Retry takes the button that Start was on, and Start the one that Retry was on.
    await page.click('#controls-list tr:has(td:text-is("Retry")) td:nth-child(3) button');
    await page.waitForTimeout(100);
    await hold([9]);
    await hint(['D-pad Move', '✕ Start', 'Options Retry']);
    await hold([]);
    await page.keyboard.press('ArrowLeft');
    await hint(['←→↑↓ Move', 'Return Start', 'Z Retry']);
    await page.reload();
    await ready(page);
    await hold([12]);
    await hint(['D-pad Move', '✕ Start', 'Options Retry']);
    await page.click('#bindings-reset');
    await hint(['D-pad Move', 'Options Start', '✕ Retry']);
    assert.deepEqual(errors, []);
    await context.close();
  });

  test('two gamepads play a player each, in the order in which they are first used, and the person can say otherwise', async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const { page, errors, hold } = await openWithGamepads(context, '?machine=nes&play=fsub', 'One', 'Two');
    const held = (want: string[]) => page.waitForFunction((want) => [...document.querySelectorAll('#controls-list table')].map((t) => [...t.querySelectorAll('tr.held td:first-child')].map((x) => x.textContent).join()).join('|') === want, want.join('|'));
    await hold([], [0]);
    await held(['B', '']);
    await hold([1], [0]);
    await held(['B', 'A']);
    assert.equal(await page.textContent('#said'), 'One plays Player 2. Change this under Controls.');
    await page.selectOption('#gamepads li:has-text("One") select', { label: 'Player 1' });
    await held(['B,A', '']);
    assert.deepEqual(errors, []);
    await context.close();
  });

  test('on a phone, a gamepad has the buttons on the screen put away, and a touch of the picture brings them back', async () => {
    const context = await browser.newContext({ ...devices['iPhone 13'] });
    const { page, errors, hold } = await openWithGamepads(context, '?machine=glide', 'Xbox Wireless Controller');
    await page.waitForSelector('#pad-buttons', { state: 'visible' });
    assert.equal(await page.isVisible('#hint'), false);
    await hold([9]);
    await page.waitForSelector('#pad-buttons', { state: 'hidden' });
    await page.waitForSelector('#hint:has-text("Menu Start")');
    await hold([]);
    await page.locator('#screens').tap();
    await page.waitForSelector('#pad-buttons', { state: 'visible' });
    assert.equal(await page.isVisible('#hint'), false);
    assert.deepEqual(errors, []);
    await context.close();
  });

  test('on a desktop: a game opens from the library, says which keys do what, plays by keyboard, and fills the window', async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    await page.goto(`${server.url}play/`);
    await page.click('.card:has(h3:text-is("Glide"))');
    await ready(page);
    assert.equal(await page.isVisible('.dpad'), false);
    // Start is on Return, as its name asks, and Retry takes the first key in order.
    assert.deepEqual(await page.locator('#hint span').allTextContents(), ['←→↑↓ Move', 'Return Start', 'Z Retry']);
    const title = await firstPicture(page);
    await page.keyboard.press('Enter');
    const board = await screenChanges(page, title);
    await page.keyboard.down('ArrowRight');
    await page.waitForTimeout(100);
    await page.keyboard.up('ArrowRight');
    await screenChanges(page, board);
    const width = () => page.$eval('canvas[data-name="screen"]', (c) => c.getBoundingClientRect().width);
    const before = await width();
    await page.click('#fullscreen');
    await page.waitForSelector('body.immersive');
    assert.ok((await width()) > before, 'full screen makes the screen larger');
    assert.equal((await width()) % 160, 0); // a whole number of pixels per pixel
    await page.keyboard.press('Escape');
    await page.waitForSelector('body:not(.immersive)');
    await context.close();
  });

  test('in full screen, Escape goes to a machine that has a keyboard, and the button leaves', async () => {
    const context = await browser.newContext();
    const page = await openApp(context);
    const ugm = join(scratch, 'escape.ugm');
    writeFileSync(ugm, `
      // Its picture turns white for good at the first press of Escape.
      const KEYS: u8[1] = [27];
      component escape {
        in keys: u1;
        reg seen: u1;
        reg i: u4;
        mem fb: u24[16];
        wire f: u1;
        host clock main(ticks = 960);
        host video screen(memory = fb, width = 4, height = 4, frame = f);
        host keyboard typing(input = keys, chars = KEYS);
        comb { f = i == 0; }
        tick { seen = seen | keys; fb[i] = seen == 1 ? 24'hFFFFFF : 0; i = i + 1; }
      }
    `);
    await page.evaluate(() => delete document.body.dataset.ready);
    await page.setInputFiles('#file', ugm);
    await ready(page);
    await page.click('#fullscreen');
    await page.waitForFunction(() => document.fullscreenElement !== null);
    await page.waitForTimeout(300); // the browser gives the page the keys a moment after full screen
    assert.equal(await canvasPixel(page, 0, 0, 0), 0);
    await page.keyboard.press('Escape', { delay: 100 });
    assert.equal(await canvasPixel(page, 0, 0, 0xffffff), 0xffffff, 'the machine has Escape');
    assert.equal(await page.isVisible('body.immersive'), true);
    await page.click('#fullscreen');
    await page.waitForSelector('body:not(.immersive)');
    await context.close();
  });

  test('a machine that this computer cannot run at its speed is said to run slowly, until the person hides that', async () => {
    const context = await browser.newContext();
    const page = await openApp(context);
    const ugm = join(scratch, 'fast.ugm');
    writeFileSync(ugm, `
      // Its clock is faster than any computer runs it.
      component fast {
        reg i: u4;
        mem fb: u24[16];
        wire f: u1;
        host clock main(ticks = 1000000000000);
        host video screen(memory = fb, width = 4, height = 4, frame = f);
        comb { f = i == 0; }
        tick { i = i + 1; }
      }
    `);
    assert.equal(await page.isVisible('#slow'), false);
    await page.setInputFiles('#file', ugm);
    await page.waitForSelector('#slow:not([hidden])');
    assert.match((await page.textContent('#slow span'))!, /^Your computer runs this at about 0% of its speed, so the game is slower than it should be\.$/);
    await page.click('#slow button');
    await page.waitForTimeout(1500);
    assert.equal(await page.isVisible('#slow'), false);
    await context.close();
  });
});

// The colour of pixel (x, y) of the canvas of the video `screen`, as 0xRRGGBB, once it is `want` (or after 5 s).
async function canvasPixel(page: Page, x: number, y: number, want: number): Promise<number> {
  let got = -1;
  for (let k = 0; k < 100 && got !== want; k++) {
    if (k > 0) await page.waitForTimeout(50);
    got = await page.$eval('canvas[data-name="screen"]', (c, [px, py]) => {
      const d = (c as HTMLCanvasElement).getContext('2d')!.getImageData(px, py, 1, 1).data;
      return (d[0] << 16) | (d[1] << 8) | d[2];
    }, [x, y]);
  }
  return got;
}

// Where pixel (x, y) of the canvas of the video `screen` is on the page.
async function canvasPoint(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
  const [box, width, height] = await page.$eval('canvas[data-name="screen"]', (c) => [c.getBoundingClientRect().toJSON(), (c as HTMLCanvasElement).width, (c as HTMLCanvasElement).height]);
  return { x: box.x + ((x + 0.5) * box.width) / width, y: box.y + ((y + 0.5) * box.height) / height };
}

describe('playing with less of one\'s hands or eyes', () => {
  beforeEach(start);
  const held = (page: Page, want: string) => page.waitForFunction((want) => [...document.querySelectorAll('#controls-list tr.held td:first-child')].map((x) => x.textContent).join() === want, want);
  const lasts = (name: string) => `#controls-list select[aria-label="How long a press of ${name} lasts"]`;

  test('a press of a button that the person chose lasts until the next one, and one that repeats goes on by itself, by key and by touch, in this game alone', async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await openApp(context, '?machine=ramble');
    await page.selectOption(lasts('Right'), { label: 'until you press it again' });
    await page.selectOption(lasts('Jump'), { label: 'until you press it again, repeating' });
    await page.keyboard.press('ArrowRight');
    await held(page, 'Right');
    assert.deepEqual(await page.$$eval('#hint kbd.stays', (ks) => ks.map((k) => k.textContent)), ['→']);
    await page.keyboard.press('ArrowRight');
    await held(page, '');
    await page.keyboard.press('Space');
    for (let k = 0; k < 3; k++) {
      await held(page, 'Jump');
      await held(page, '');
    }
    await page.keyboard.press('Space');
    assert.equal(await page.locator('#hint kbd.stays').count(), 0);
    // The choice is the game's from then on, and no other game's.
    await page.reload();
    await ready(page);
    await openPanel(page, '#controls-panel');
    assert.deepEqual(await page.$$eval('#controls-list select', (all) => all.map((s) => (s as HTMLSelectElement).value)), ['0', '0', '0', '1', '3', '0']);
    const other = await openApp(context, '?machine=hop');
    assert.ok((await other.$$eval('#controls-list select', (all) => all.map((s) => (s as HTMLSelectElement).value))).every((v) => v === '0'));
    await page.bringToFront();
    await page.click('#bindings-reset');
    assert.ok((await page.$$eval('#controls-list select', (all) => all.map((s) => (s as HTMLSelectElement).value))).every((v) => v === '0'));
    await context.close();

    const phone = await browser.newContext({ ...devices['Pixel 7'] });
    const touched = await openApp(phone, '?machine=ramble');
    await touched.selectOption(lasts('Right'), { label: 'until you press it again' });
    await touched.locator('#pad-directions .right').tap();
    await touched.waitForSelector('#pad-directions .right.stays');
    await touched.waitForTimeout(300); // longer than a tap is held for the machine to see it
    await held(touched, 'Right');
    await touched.locator('#pad-directions .right').tap();
    await touched.waitForSelector('#pad-directions .right:not(.stays)');
    await held(touched, '');
    await phone.close();
  });

  test('flashing is softened and colours are moved apart in the picture of any machine, as the person asks once for all games, or as their device asks for less motion', async () => {
    const context = await browser.newContext();
    const page = await openApp(context);
    const file = join(scratch, 'flasher.ugm');
    // The picture is all red or all black, and changes seven and a half times a second.
    writeFileSync(file, `
      component flasher {
        mem fb: u24[16];
        reg n: u9;
        wire f: u1;
        host clock main(ticks = 960);
        host video screen(memory = fb, width = 4, height = 4, frame = f);
        comb { f = n[3:0] == 0; }
        tick { fb[n[3:0]] = n[7] == 1 ? 24'hD03020 : 24'h000000; n = n + 1; }
      }
    `);
    await page.setInputFiles('#file', file);
    await page.waitForFunction(() => document.getElementById('run-with')!.textContent!.startsWith('root flasher'));
    await ready(page);
    // The least and the most red that the picture shows in a second.
    const span = (p: Page) => p.evaluate(async () => {
      const seen: number[] = [];
      const c = document.querySelector<HTMLCanvasElement>('#screens canvas')!;
      for (const until = performance.now() + 1000; performance.now() < until;) {
        await new Promise((next) => setTimeout(next, 8));
        seen.push(c.getContext('2d')!.getImageData(2, 2, 1, 1).data[0]);
      }
      return [Math.min(...seen), Math.max(...seen)];
    });
    const colour = (p: Page) => p.$eval('#screens canvas', (c) => [...(c as HTMLCanvasElement).getContext('2d')!.getImageData(2, 2, 1, 1).data].slice(0, 3));
    assert.deepEqual(await span(page), [0, 0xd0]);
    await page.check('#calm');
    await page.waitForTimeout(1000);
    const [least, most] = await span(page);
    // In light, whose tenth is a flash (sight.ts); the picture's red would change by 0.63 of it.
    const light = (v: number) => ((v / 255 + 0.055) / 1.055) ** 2.4;
    assert.ok(light(most) - light(least) < 0.15, `the red goes from ${least} to ${most}`);
    // A picture that stands still is the machine's own in the end.
    await pause(page);
    await page.waitForFunction(() => [0, 0xd0].includes(document.querySelector<HTMLCanvasElement>('#screens canvas')!.getContext('2d')!.getImageData(2, 2, 1, 1).data[0]));
    while ((await colour(page))[0] === 0) {
      await page.click('#step-frame');
      await page.waitForTimeout(100);
    }
    await page.uncheck('#calm');
    assert.deepEqual(await colour(page), [0xd0, 0x30, 0x20]);
    await page.selectOption('#colours', 'deutan');
    const moved = await colour(page);
    assert.ok(moved[2] > 0x60, `the red is shown as ${moved.join()}`);
    // The next game is seen in the same way.
    const next = await openApp(context, '?machine=hop');
    assert.equal(await next.inputValue('#colours'), 'deutan');
    assert.equal(await next.isChecked('#calm'), false);
    await context.close();
    const still = await browser.newContext({ reducedMotion: 'reduce' });
    assert.equal(await (await openApp(still, '?machine=hop')).isChecked('#calm'), true);
    await still.close();
  });

  // The rules of the Web Content Accessibility Guidelines 2.2, levels A and AA, that axe-core checks by itself: what a screen reader
  // is told, whether text stands out from what is behind it, and whether the keyboard reaches everything.
  const AXE = { url: 'https://cdn.jsdelivr.net/npm/axe-core@4.14.1/axe.min.js', sha256: '29348999450cdf2849a8e70b7912fc2da85a849da39c0d0d5394f51d4a9ed95c' }; // MPL-2.0
  const LEVELS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
  async function faults(page: Page, where: string): Promise<string[]> {
    if (!(await page.evaluate(() => 'axe' in window))) {
      const axe = await nodeEnv.fetch(AXE.url);
      assert.equal(sha256(axe), AXE.sha256);
      await page.evaluate(new TextDecoder().decode(axe));
    }
    return page.evaluate(async ([where, levels]) => {
      type Result = { violations: { id: string; help: string; nodes: { html: string; any: { message: string }[] }[] }[] };
      const { axe } = window as unknown as { axe: { run: (what: Document, how: object) => Promise<Result> } };
      const { violations } = await axe.run(document, { runOnly: levels, resultTypes: ['violations'] });
      return violations.flatMap((v) => v.nodes.map((n) => `${where}: ${v.help}: ${n.html.slice(0, 200)} ${n.any[0]?.message ?? ''}`));
    }, [where, LEVELS] as const);
  }
  const LOOKS: [string, BrowserContextOptions][] = [['on a desktop', { viewport: { width: 1280, height: 800 } }], ['on a phone, in the dark', { ...devices['Pixel 7'], colorScheme: 'dark' }]];
  for (const [look, options] of LOOKS) {
    test(`${look}: the pages of the site meet the accessibility guidelines that can be checked by a program`, async () => {
      const context = await browser.newContext(options);
      const found = await Promise.all(['', 'play/', 'machines/', 'machines/nes/', 'claims/chip8/', 'progress/', 'contribute/', 'articles/', 'articles/first-day/'].map(async (path) => {
        const page = await context.newPage();
        await page.goto(server.url + path);
        if (path === 'play/') await page.waitForSelector('#library:not([hidden]) .card');
        const f = await faults(page, `/${path}`);
        await page.close();
        return f;
      }));
      assert.deepEqual(found.flat(), []);
      await context.close();
    });

    test(`${look}: the player, with every panel open, meets the accessibility guidelines that can be checked by a program`, async () => {
      const context = await browser.newContext(options);
      const found: string[] = [];
      // Games made in UGM, a machine that waits for a game, and a machine with a keyboard.
      for (const machine of ['ramble', 'tinker', 'nes', 'chip8']) {
        const page = await openApp(context, `?machine=${machine}`);
        await page.click('#pause', { force: true }).catch(() => {}); // a machine that waits has no such button
        for (const view of ['play', 'change', 'inside']) {
          await page.click(`#views [data-view="${view}"]`);
          await page.$$eval('details', (all) => { for (const d of all) d.open = true; });
          await page.waitForTimeout(500);
          found.push(...await faults(page, `${machine}, ${view}`));
          // Each editor of a game whose rules, things and levels are all shown in ways of their own. The cells of a picture and of
          // a backdrop are smaller on a phone than the guidelines ask for, so that all of it is in sight there.
          if (machine === 'tinker' && view === 'change') {
            for (const chip of await page.locator('#lens-chips button').all()) {
              await chip.click();
              const small = /: All touch targets must be .*: <button class="lens-cell"/;
              found.push(...(await faults(page, `${machine}, ${await chip.textContent()}`)).filter((f) => !small.test(f)));
            }
          }
        }
        if (machine === 'chip8') {
          await page.click('#controls-choose');
          await page.waitForSelector('#buttons-dialog[open]');
          found.push(...await faults(page, 'chip8, choosing its buttons'));
        }
        await page.close();
      }
      assert.deepEqual(found, []);
      await context.close();
    });
  }
});

describe('a Varvara program', () => {
  beforeEach(start);

  test('on a desktop: the screen takes the size the program gives, the mouse draws, and typed keys reach the program', async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await openApp(context, '?machine=uxn');
    // Only the ROM is asked for: the console's input is optional.
    await page.waitForSelector('#needs:not([hidden])');
    assert.match((await page.textContent('#needs'))!, /The program's ROM file/);
    const file = join(scratch, 'paint.rom');
    writeFileSync(file, paintProgram());
    assert.equal(await page.isVisible('canvas[data-name="screen"]'), false);
    await page.evaluate(() => delete document.body.dataset.ready);
    await page.setInputFiles('#needs input[type="file"]', file);
    await ready(page);
    await page.waitForSelector('canvas[data-name="screen"]', { state: 'visible' }); // shown once nothing is needed
    await page.waitForFunction(() => (document.querySelector('canvas[data-name="screen"]') as HTMLCanvasElement).width === 64);
    assert.equal(await page.$eval('canvas[data-name="screen"]', (c) => (c as HTMLCanvasElement).height), 48);
    const at = await canvasPoint(page, 20, 30);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    assert.equal(await canvasPixel(page, 20, 30, 0x00ff00), 0x00ff00);
    await page.mouse.up();
    await page.keyboard.press('c');
    assert.equal(await canvasPixel(page, 5, 5, 0x0000ff), 0x0000ff);
    await context.close();
  });

  test('on a phone: a finger on the screen is the pointer', async () => {
    const context = await browser.newContext({ ...devices['iPhone 13'] });
    const page = await openApp(context, '?machine=uxn');
    const file = join(scratch, 'paint.rom');
    writeFileSync(file, paintProgram());
    assert.equal(await page.isVisible('canvas[data-name="screen"]'), false);
    await page.evaluate(() => delete document.body.dataset.ready);
    await page.setInputFiles('#needs input[type="file"]', file);
    await ready(page);
    await page.waitForSelector('canvas[data-name="screen"]', { state: 'visible' }); // shown once nothing is needed
    await page.waitForFunction(() => (document.querySelector('canvas[data-name="screen"]') as HTMLCanvasElement).width === 64);
    const cdp = await context.newCDPSession(page);
    const at = await canvasPoint(page, 40, 10);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
    assert.equal(await canvasPixel(page, 40, 10, 0x00ff00), 0x00ff00);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await context.close();
  });
});

describe('the shape of the picture', () => {
  beforeEach(start);

  // The canvas of the video `screen` as the page shows it, in CSS pixels, and the device pixels per CSS pixel.
  const shown = (page: Page) => page.$eval('canvas[data-name="screen"]', (c) => {
    const r = c.getBoundingClientRect();
    return { width: r.width, height: r.height, dpr: window.devicePixelRatio };
  });
  // Whether a picture shown width x height has the shape across:down, to within one device pixel.
  const hasShape = (s: { width: number; height: number; dpr: number }, across: number, down: number) => Math.abs(s.width * down / across - s.height) <= 1 / s.dpr + 1e-6;

  for (const [name, options] of [['desktop', { viewport: { width: 1280, height: 800 } }], ['phone', devices['iPhone 13']]] as const) {
    test(`on a ${name}: the PC's 640 x 200 picture is shown at 4:3, sharply, and a machine that declares no shape with square pixels`, async () => {
      const context = await browser.newContext(options);
      const pc = await openApp(context, '?machine=ibmpc');
      const s = await shown(pc);
      assert.ok(hasShape(s, 4, 3), `the PC's picture is shown ${s.width} x ${s.height}`);
      assert.ok(Math.abs(s.width * s.dpr - Math.round(s.width * s.dpr)) < 1e-6, 'the picture is a whole number of device pixels wide');
      assert.match(await pc.$eval('canvas[data-name="screen"]', (c) => getComputedStyle(c).imageRendering), /^(pixelated|crisp-edges)$/, 'pixels are drawn without blending');
      if (name === 'desktop') assert.equal((s.width * s.dpr) % 640, 0, 'each pixel is a whole number of device pixels wide');
      if (name === 'phone') assert.ok(s.width <= (await pc.evaluate(() => window.innerWidth)), 'the picture fits the phone\'s width');
      const glide = await openApp(context, '?machine=glide');
      const g = await shown(glide);
      assert.ok(hasShape(g, 160, 144), `Glide's picture is shown ${g.width} x ${g.height}`);
      await context.close();
    });
  }

  test('a pointer over a picture of non-square pixels gives the pixel under it', async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await openApp(context);
    const ugm = join(scratch, 'dots.ugm');
    writeFileSync(ugm, `
      // Paints green the pixel under the pointer while its primary button is held. Each pixel is 1 wide, 3 tall.
      component dots {
        in x: u8;
        in y: u8;
        in b: u3;
        mem fb: u24[32];
        reg i: u5;
        wire f: u1;
        host video screen(memory = fb, width = 8, height = 4, frame = f, pixel_shape = [1, 3]);
        host pointer p(video = screen, x = x, y = y, buttons = b);
        comb { f = i == 0; }
        tick {
          if b[0] == 1 && x < 8 && y < 4 { fb[zext(y[1:0], 5) * 8 + zext(x[2:0], 5)] = 24'h00FF00; }
          i = i + 1;
        }
      }
    `);
    await page.setInputFiles('#file', ugm);
    await page.waitForFunction(() => /root dots/.test(document.getElementById('run-with')!.textContent!));
    await ready(page);
    assert.ok(hasShape(await shown(page), 8, 12));
    for (const [x, y] of [[5, 2], [1, 3], [7, 0]]) {
      const at = await canvasPoint(page, x, y);
      await page.mouse.move(at.x, at.y);
      await page.mouse.down();
      assert.equal(await canvasPixel(page, x, y, 0x00ff00), 0x00ff00, `pixel (${x}, ${y}) is painted`);
      await page.mouse.up();
    }
    assert.equal(await canvasPixel(page, 5, 1, 0), 0, 'the pixel above (5, 2) is not');
    await context.close();
  });
});

describe('making in the browser', () => {
  beforeEach(start);
  test('edits a copy of a description: an error shows at its file and line, the edit runs, is kept, and exports as files', async () => {
    const context = await browser.newContext({ acceptDownloads: true });
    const page = await openApp(context);
    await openPanel(page, '#make-panel');
    await page.click('#make-copy');
    // The copy is stored before the page opens it, so the page is still marked ready from opening square until the
    // address names the copy.
    await page.waitForURL(/\?work=[0-9a-f]{16}$/);
    await ready(page);
    assert.equal(await page.inputValue('#work-file option:checked'), '0');
    assert.equal(await page.$eval('#work-file option:checked', (o) => o.textContent), 'machines/square/square.ugm');
    const text = await page.inputValue('#code');
    const line = text.split('\n').findIndex((l) => l.includes("8'h40")) + 1;
    // An unknown name: the check shows the file and line, and the gutter marks the line.
    await page.fill('#code', text.replace("8'h40", 'no_such_name'));
    await page.waitForSelector('#check[data-state="error"]');
    assert.match((await page.textContent('#check'))!, new RegExp(`^machines/square/square\\.ugm:${line}:\\d+ `));
    await page.click('#check .link');
    assert.equal(await page.textContent('#gutter .error-line'), String(line));
    // The fix changes the background's blue from 0x40 to 0xC0, and the edit runs on the WebAssembly tier, from a module
    // that the page makes of the edited description.
    await page.uncheck('#work-live');
    await page.fill('#code', text.replace("8'h40", "8'hC0"));
    await page.waitForSelector('#check[data-state="ok"]');
    await page.click('#work-run');
    await page.waitForSelector('#run-with[data-tier="WebAssembly"]', { state: 'attached' });
    await ready(page);
    await page.waitForFunction(() => Number(document.getElementById('status')!.dataset.tick) > 2 * 3072);
    await pause(page);
    assert.deepEqual(await pixelAt(page, 10, 3), [40, 15, 0xc0, 255]);
    // The work is kept in this browser: a later visit opens it with the edit, and the library lists it.
    await page.reload();
    await ready(page);
    assert.match(await page.inputValue('#code'), /8'hC0/);
    await page.goto(`${server.url}play/`);
    await page.waitForSelector('.shelf .card:has(h3:text-is("Square copy"))');
    await page.click('.card:has(h3:text-is("Square copy"))');
    await ready(page);
    // Exported, the files are the edited sources, the lenses and the original content.
    const [saved] = await Promise.all([page.waitForEvent('download'), page.click('#work-export')]);
    assert.equal(saved.suggestedFilename(), 'Square-copy.zip');
    const files = unzip(readFileSync((await saved.path())!));
    assert.deepEqual([...files.keys()], ['machines/square/square.ugm', 'machines/square/lenses.json', 'machines/square/cartridge.bin', 'LICENSE-MIT']);
    assert.equal(files.get('LICENSE-MIT'), readFileSync(join(root, 'LICENSE-MIT'), 'utf8'));
    assert.match(files.get('machines/square/square.ugm')!, /8'hC0/);
    assert.equal(files.get('machines/square/lenses.json'), readFileSync(join(root, 'machines/square/lenses.json'), 'utf8'));
    await context.close();
  });

  test('undoes and redoes edits of the text and of the files, and renames a file', async () => {
    const context = await browser.newContext();
    const page = await openApp(context);
    await openPanel(page, '#make-panel');
    await page.click('#make-copy');
    await page.waitForURL(/\?work=[0-9a-f]{16}$/);
    await ready(page);
    const names = () => page.$$eval('#work-file option', (os) => os.map((o) => o.textContent));
    const text = await page.inputValue('#code');
    assert.equal(await page.isDisabled('#undo'), true);
    // A change to the text, undone and redone by the buttons, then undone by Ctrl+Z and redone by Ctrl+Shift+Z.
    await page.fill('#code', text.replace("8'h40", "8'hC0"));
    await page.click('#undo');
    assert.equal(await page.inputValue('#code'), text);
    assert.equal(await page.isDisabled('#undo'), true);
    await page.click('#redo');
    assert.match(await page.inputValue('#code'), /8'hC0/);
    await page.focus('#code');
    await page.keyboard.press('Control+z');
    assert.equal(await page.inputValue('#code'), text);
    await page.keyboard.press('Control+Shift+z');
    assert.match(await page.inputValue('#code'), /8'hC0/);
    // Adding a file is a change too: undone, the file is gone and the file shown before is shown again.
    await page.fill('#file-new', 'extra.ugm');
    await page.click('#file-add');
    assert.deepEqual(await names(), ['machines/square/square.ugm', 'machines/square/lenses.json', 'machines/square/extra.ugm']);
    await page.click('#undo');
    assert.deepEqual(await names(), ['machines/square/square.ugm', 'machines/square/lenses.json']);
    assert.match(await page.inputValue('#code'), /8'hC0/);
    await page.click('#redo');
    assert.deepEqual(await names(), ['machines/square/square.ugm', 'machines/square/lenses.json', 'machines/square/extra.ugm']);
    // Renaming: a name that another file has is refused; a new one renames the file shown, and the work still runs.
    await page.selectOption('#work-file', '0');
    await page.fill('#file-new', 'extra.ugm');
    await page.click('#file-rename');
    assert.match((await page.textContent('#file-refused'))!, /already a file machines\/square\/extra\.ugm/);
    await page.fill('#file-new', 'main.ugm');
    assert.equal(await page.isVisible('#file-refused'), false);
    await page.click('#file-rename');
    assert.deepEqual(await names(), ['machines/square/main.ugm', 'machines/square/lenses.json', 'machines/square/extra.ugm']);
    await page.waitForSelector('#check[data-state="ok"]');
    // The renamed file is kept: a later visit opens the work with it.
    await page.reload();
    await ready(page);
    assert.deepEqual(await names(), ['machines/square/main.ugm', 'machines/square/lenses.json', 'machines/square/extra.ugm']);
    assert.match(await page.inputValue('#code'), /8'hC0/);
    await context.close();
  });

  test('edits content through a lens into a mod that holds only the change, applies it, exports it, and edits the running machine', async () => {
    const context = await browser.newContext({ acceptDownloads: true });
    const page = await openApp(context);
    const background = await pixelAt(page, 28, 20);
    await openPanel(page, '#lens-panel');
    // The chooser says in plain words what it chooses.
    assert.equal((await page.textContent('label:has(#lens)'))!.trim().split('\n')[0].trim().startsWith('What to change'), true);
    await page.selectOption('#lens', 'sprite');
    // The sprite is an 8x8 array of 1-bit numbers, so its editor is a grid painted with 0 or 1.
    await page.click('.lens-brush[data-value="1"]');
    await page.click('.lens-cell[data-path="0.0"]');
    await page.waitForSelector('#edit-count[data-count="1"]');
    await page.click('#edits-run');
    await page.waitForSelector('#mod-running:has-text("your changes")');
    await ready(page);
    await page.waitForFunction(() => Number(document.getElementById('status')!.dataset.tick) > 2 * 3072);
    assert.notDeepEqual(await pixelAt(page, 28, 20), background);
    // Saved as a mod, it holds the one edit and the fingerprint of the cartridge it was made for.
    await page.fill('#mod-name', 'corner');
    await page.click('#mod-save');
    await page.waitForSelector('#mods li[data-mod="corner"]');
    const [saved] = await Promise.all([page.waitForEvent('download'), page.click('#mods li[data-mod="corner"] button:text("Export")')]);
    assert.equal(saved.suggestedFilename(), 'corner.mod.json');
    const mod = parseMod(JSON.parse(readFileSync((await saved.path())!, 'utf8')));
    assert.deepEqual(mod.edits, [{ lens: 'sprite', path: [0, 0], value: 1 }]);
    assert.deepEqual(mod.base, { 'storage:cartridge': fingerprint(readFileSync(join(root, 'machines/square/cartridge.bin'))) });
    // Without it, the machine draws its own sprite; applied from the list, the change is back.
    await page.click('#mod-running .link');
    await page.waitForSelector('#mod-running:not(:has-text("your changes"))');
    await ready(page);
    await page.waitForFunction(() => Number(document.getElementById('status')!.dataset.tick) > 2 * 3072);
    assert.deepEqual(await pixelAt(page, 28, 20), background);
    await page.click('#mods li[data-mod="corner"] button:text("Apply")');
    await page.waitForSelector('#mod-running:has-text("corner")');
    await ready(page);
    await page.waitForFunction(() => Number(document.getElementById('status')!.dataset.tick) > 2 * 3072);
    assert.notDeepEqual(await pixelAt(page, 28, 20), background);
    // The running machine, through a lens of a register: the change is a state edit, at once.
    await pause(page);
    await page.selectOption('#lens-source', 'live');
    await page.selectOption('#lens', 'position');
    const field = page.locator('#lens-editor input.lens-input').first();
    await field.fill('3');
    await field.press('Enter');
    await page.waitForSelector('#lens-editor input.lens-input.changed');
    const t = await tickOf(page);
    assert.equal((await stateAt(page, t)).values.get('x'), 3n);
    await context.close();
  });
});

describe('a game with a person\'s changes', () => {
  beforeEach(start);
  const again = async (page: Page, act: () => Promise<unknown>): Promise<void> => {
    await page.evaluate(() => delete document.body.dataset.ready);
    await act();
    await ready(page);
  };
  const ran = (page: Page) => page.waitForFunction((t) => Number(document.getElementById('status')!.dataset.tick) > t, 2 * FRAME);
  const linkOf = async (page: Page): Promise<string> => {
    await page.click('#change-share');
    await page.waitForSelector('#change-link-row');
    return page.inputValue('#change-link');
  };
  // Fills the first cell of the square machine's sprite, which its cartridge holds.
  const fillCorner = async (page: Page): Promise<void> => {
    await openPanel(page, '#lens-panel');
    await page.selectOption('#lens', 'sprite');
    await page.click('.lens-brush[data-value="1"]');
    await page.click('.lens-cell[data-path="0.0"]');
    await page.waitForSelector('#edit-count[data-count="1"]');
  };
  // Has rules set a byte of the memory of a cartridge's machine after each picture.
  const setByte = async (page: Page): Promise<void> => {
    await openPanel(page, '#numbers-panel');
    await page.click('#rules-text > summary');
    await page.fill('#rules', (await page.inputValue('#rules')).replace('\n  tick {', '\n  place total = machine.ram[0x40];\n\n  tick {\n    total = 7;'));
    await page.click('#rules-apply');
    await page.waitForSelector('#edit-count[data-count="1"]');
  };
  const file = (name: string, source: string) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(nrom(source)) });

  test('is kept among their games, goes on from where it was left, and is given to someone by a link, who can play the game unchanged', async () => {
    const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
    const page = await openApp(context);
    const plain = await pixelAt(page, 28, 20);
    assert.ok(await page.isHidden('#unkept'));
    await fillCorner(page);
    await page.click('#unkept-go');
    await page.fill('#mod-name', 'Filled corner');
    // The change is in the content that the machine starts with, so the version starts from its beginning.
    await again(page, () => page.click('#change-keep'));
    await ran(page);
    assert.notDeepEqual(await pixelAt(page, 28, 20), plain);
    assert.match((await page.textContent('#version'))!, /^“Filled corner”: .* with your changes\./);
    assert.ok(await page.isHidden('#unkept'));
    assert.ok(await page.isDisabled('#change-keep'));
    await pause(page);
    const left = await tickOf(page);
    await toLibrary(page);
    assert.deepEqual(await page.locator('li[data-game] .card-changed').allTextContents(), ['“Filled corner”']);
    await page.click('li[data-game] a.card');
    await ready(page);
    await reached(page, left);
    assert.notDeepEqual(await pixelAt(page, 28, 20), plain);
    const link = await linkOf(page);
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), link);
    assert.ok(link.length < 1000, `the link has ${link.length} characters`);
    // The file of its saves holds the changes too.
    const [saves] = await Promise.all([page.waitForEvent('download'), page.click('#saves-save')]);
    const savesFile = { name: saves.suggestedFilename(), mimeType: 'application/octet-stream', buffer: readFileSync((await saves.path())!) };
    await context.close();

    const other = await browser.newContext();
    const friend = await other.newPage();
    await friend.goto(link);
    await ready(friend);
    await ran(friend);
    assert.match((await friend.textContent('#version'))!, /^“Filled corner”: .* with changes from a link\./);
    assert.notDeepEqual(await pixelAt(friend, 28, 20), plain);
    await again(friend, () => friend.click('#version .link'));
    await ran(friend);
    assert.ok(await friend.isHidden('#version'));
    assert.deepEqual(await pixelAt(friend, 28, 20), plain);
    // The link opened again goes on with the version that it made.
    await friend.goto('about:blank');
    await friend.goto(link);
    await ready(friend);
    await toLibrary(friend);
    assert.equal(await friend.locator('li[data-game]').count(), 1);
    await other.close();

    const third = await browser.newContext();
    const elsewhere = await third.newPage();
    await elsewhere.goto(`${server.url}play/`);
    await elsewhere.waitForSelector('#library:not([hidden])');
    await elsewhere.setInputFiles('#file', savesFile);
    await elsewhere.click('#saves-take');
    await ready(elsewhere);
    assert.match((await elsewhere.textContent('#version'))!, /^“Filled corner”/);
    await reached(elsewhere, left);
    assert.notDeepEqual(await pixelAt(elsewhere, 28, 20), plain);
    await third.close();
  });

  test('has saves of its own, and goes on from where it is when the running game has the changes already', async () => {
    const context = await browser.newContext();
    const page = await openApp(context, '?machine=nes&play=thwaite');
    await setByte(page);
    await page.fill('#mod-name', 'Seven');
    await pause(page);
    const at = await tickOf(page);
    await again(page, () => page.click('#change-keep'));
    assert.equal(await page.isVisible('#change-said'), true);
    assert.ok(await tickOf(page) >= at);
    // More changes are kept in the same version.
    await page.fill('#rules', (await page.inputValue('#rules')).replace('= 7;', '= 8;'));
    await page.click('#rules-apply');
    await page.waitForSelector('#unkept');
    await again(page, () => page.click('#change-keep'));
    await toLibrary(page);
    assert.deepEqual(await page.locator('li[data-game] .card-changed').allTextContents(), ['“Seven”']);
    await page.click('li[data-game]:has(.card-changed) a.card');
    await ready(page);
    assert.ok(await tickOf(page) >= at);
    await openPanel(page, '#numbers-panel');
    assert.match(await page.inputValue('#rules'), /= 8/);
    const link = await linkOf(page);
    assert.match(link, /\?machine=nes&play=thwaite#/);
    await context.close();
  });

  test('is given to someone who has the game, who is asked for their copy; in another game the changes are not put, and the page says so; and a link that is cut says so', async () => {
    const context = await browser.newContext();
    const page = await openApp(context, '?machine=nes');
    const mine = file('mine.nes', picture());
    await page.setInputFiles('#file', mine);
    await page.waitForSelector('#name:text-is("mine")');
    await ready(page);
    await setByte(page);
    await page.fill('#mod-name', 'Seven');
    const link = await linkOf(page);
    assert.doesNotMatch(link, /\?/);

    const other = await browser.newContext();
    const friend = await other.newPage();
    await friend.goto(link);
    await friend.waitForSelector('#sent:not([hidden])');
    assert.equal(await friend.textContent('#sent-title'), '“Seven” changes mine.');
    await friend.setInputFiles('#file', file('another.nes', picture().replace('nmi:\n', 'nmi:\n  NOP\n')));
    await friend.waitForSelector('#version:has-text("can’t be put in this copy")');
    await ready(friend);
    await friend.goto('about:blank');
    await friend.goto(link);
    await friend.waitForSelector('#sent:not([hidden])');
    await friend.setInputFiles('#file', { ...mine, name: 'theirs.nes' });
    await friend.waitForSelector('#version:has-text("“Seven”: theirs with changes from a link")');
    await ready(friend);
    await toLibrary(friend);
    assert.deepEqual(await friend.locator('li[data-game]').evaluateAll((l) => l.map((li) => [li.querySelector('h3')!.textContent, li.querySelector('.card-changed')?.textContent ?? null])), [['theirs', '“Seven”'], ['another', null]]);

    await friend.goto('about:blank');
    await friend.goto(link.slice(0, -40));
    await friend.waitForSelector('#error:has-text("only part of it was copied")');
    await other.close();

    // Where the game is among the person's games, the link plays at once.
    await page.goto('about:blank');
    await page.goto(link);
    await page.waitForSelector('#version:has-text("“Seven”: mine with changes from a link")');
    await context.close();
  });
});

describe('how a person played a game', () => {
  beforeEach(start);
  const linkOf = async (page: Page): Promise<string> => {
    await page.click('#play-share');
    await page.waitForSelector('#play-link-row');
    return page.inputValue('#play-link');
  };
  // Holds a key for a time, by which the machine runs on.
  const hold = async (page: Page, key: string, ms = 200): Promise<void> => {
    await page.click('#status');
    await page.keyboard.down(key);
    await page.waitForTimeout(ms);
    await page.keyboard.up(key);
  };
  const ended = (page: Page) => page.waitForSelector('#watch-again');
  // A short play may have ended before the page is asked to skip to its end.
  const skip = async (page: Page): Promise<void> => {
    await page.$eval('#watch-skip', (b) => { if (!(b as HTMLElement).hidden) (b as HTMLElement).click(); });
    await ended(page);
  };
  const cards = (page: Page) => page.locator('li[data-game]').evaluateAll((l) => l.map((li) => li.querySelector('.card-changed')?.textContent ?? null));

  test('is given to someone by a link, who watches it end in the same state, goes back in it, watches it again, and takes it over as a game of their own', async () => {
    const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
    const page = await openApp(context);
    await openState(page);
    // Long enough for the friend to press a key while they watch it.
    await hold(page, 'ArrowRight', 1500);
    await hold(page, 'ArrowDown', 1500);
    const { values, hash } = await pausedState(page);
    assert.ok(values.get('x')! > 28n);
    const link = await linkOf(page);
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), link);
    assert.match(link, /\?machine=square#play=/);
    assert.ok(link.length < 1000, `the link has ${link.length} characters`);
    const end = await tickOf(page);
    await context.close();

    const other = await browser.newContext();
    const friend = await other.newPage();
    await friend.goto(link);
    await ready(friend);
    await friend.waitForSelector('#watch:has-text("You are watching")');
    // Their own keys do nothing while it lasts, and the page says what would have them do something.
    await friend.keyboard.press('ArrowLeft');
    await friend.waitForSelector('#watch:has-text("choose Take over")');
    await skip(friend);
    await openState(friend);
    assert.equal(await tickOf(friend), end);
    assert.equal((await stateAt(friend, end)).hash, hash);
    assert.match((await friend.textContent('#watch-says'))!, /^This is where they stopped\.$/);

    await friend.click('#watch-again');
    await friend.waitForFunction((t) => Number(document.getElementById('status')!.dataset.tick) > t && document.getElementById('watch-again')!.hidden, 20 * FRAME);
    await friend.hover('#back');
    await friend.mouse.down();
    await friend.waitForTimeout(300);
    await friend.mouse.up();
    await ended(friend);
    assert.equal((await stateAt(friend, end)).hash, hash);

    await friend.click('#watch-take');
    await friend.waitForSelector('#version:has-text("took this game over")');
    assert.ok(await friend.isHidden('#watch'));
    await hold(friend, 'ArrowLeft', 400);
    const { values: theirs } = await pausedState(friend);
    const tick = await tickOf(friend);
    assert.ok(tick > end);
    assert.ok(theirs.get('x')! < values.get('x')!);
    // What they give someone in turn holds all of it.
    await friend.goto(await linkOf(friend));
    await ready(friend);
    await toLibrary(friend);
    assert.deepEqual((await cards(friend)).sort(), ['How someone played it', 'How someone played it', 'Taken over from someone’s play']);
    await friend.click('li[data-game]:has-text("Taken over") a.card');
    await ready(friend);
    await reached(friend, tick);
    assert.ok(await friend.isHidden('#watch'));
    await other.close();
  });

  test('is given with the changes that the game was played with and with what it had saved before, and not once the running machine was changed', async () => {
    const context = await browser.newContext();
    const page = await openApp(context);
    await openPanel(page, '#lens-panel');
    await page.selectOption('#lens', 'sprite');
    await page.click('.lens-brush[data-value="1"]');
    await page.click('.lens-cell[data-path="0.0"]');
    await page.fill('#mod-name', 'Filled corner');
    await page.evaluate(() => delete document.body.dataset.ready);
    await page.click('#change-keep');
    await ready(page);
    await hold(page, 'ArrowRight');
    const { hash } = await pausedState(page);
    const end = await tickOf(page);
    const link = await linkOf(page);

    const other = await browser.newContext();
    const friend = await other.newPage();
    await friend.goto(link);
    await ready(friend);
    await skip(friend);
    assert.match((await friend.textContent('#version'))!, /^“Filled corner”/);
    assert.equal((await stateAt(friend, end)).hash, hash);
    await other.close();

    await openPanel(page, '#lens-panel');
    await page.selectOption('#lens-source', 'live');
    await page.selectOption('#lens', 'position');
    const field = page.locator('#lens-editor input.lens-input').first();
    await field.fill('3');
    await field.press('Enter');
    await page.waitForSelector('#lens-editor input.lens-input.changed');
    await page.click('#play-share');
    await page.waitForSelector('#play-said:has-text("Something other than your buttons")');
    assert.ok(await page.isVisible('#play-afresh'));
    await context.close();
  });

  test('goes on with the game when it is opened again; begins without the person\'s saves when they start it afresh; and is given as a file to someone who has the game', async () => {
    const context = await browser.newContext({ acceptDownloads: true });
    const page = await openApp(context, '?machine=nes');
    const saves = Buffer.from(nrom(picture()));
    saves[6] |= 2; // the cartridge keeps its memory at 0x6000
    const mine = { name: 'mine.nes', mimeType: 'application/octet-stream', buffer: saves };
    await page.setInputFiles('#file', mine);
    await page.waitForSelector('#name:text-is("mine")');
    await ready(page);
    await hold(page, 'ArrowRight');
    await pause(page);
    await toLibrary(page);
    await page.click('li[data-game] a.card');
    await ready(page);
    await hold(page, 'ArrowLeft');
    await pause(page);
    const [file] = await Promise.all([page.waitForEvent('download'), page.click('#play-save')]);
    assert.equal(file.suggestedFilename(), 'mine.ugm-play');
    assert.match((await page.textContent('#play-said'))!, /their own copy of mine/);
    const play = { name: file.suggestedFilename(), mimeType: 'application/octet-stream', buffer: readFileSync((await file.path())!) };
    const end = await tickOf(page);

    // A game that starts with a save cannot be given; started afresh, it can. It has the save before it runs, however early Run is
    // pressed.
    await openPanel(page, '#files-panel');
    await page.evaluate(() => {
      let opening = false;
      const pressing = setInterval(() => {
        if (document.body.dataset.ready === undefined) opening = true;
        else if (opening) clearInterval(pressing);
        if (opening) document.getElementById('run')!.click();
      });
    });
    await page.setInputFiles('input[data-save]', { name: 'mine.sav', mimeType: 'application/octet-stream', buffer: Buffer.alloc(8192, 7) });
    await page.waitForFunction(() => Number(document.getElementById('status')!.dataset.tick) < 1000);
    await page.click('#run');
    await ready(page);
    await page.click('#play-share');
    await page.waitForSelector('#play-said:has-text("what you had saved")');
    await page.click('#play-afresh');
    await page.waitForSelector('#version:has-text("afresh")');
    await ready(page);
    await hold(page, 'ArrowRight');
    assert.doesNotMatch(await linkOf(page), /\?/);
    await context.close();

    const other = await browser.newContext();
    const friend = await other.newPage();
    await friend.goto(`${server.url}play/`);
    await friend.waitForSelector('#library:not([hidden])');
    await friend.setInputFiles('#file', play);
    await friend.waitForSelector('#sent:has-text("Someone played mine")');
    await friend.setInputFiles('#file', { ...mine, name: 'theirs.nes' });
    await ready(friend);
    await skip(friend);
    assert.equal(await tickOf(friend), end);
    assert.match((await friend.textContent('#watch-says'))!, /^This is where they stopped\.$/);
    // Another game is not what was played, and plays as itself.
    await friend.goto(`${server.url}play/`);
    await friend.waitForSelector('#library:not([hidden])');
    await friend.click('li[data-game] .card-remove');
    await friend.click('li[data-game] .card-remove');
    await friend.waitForFunction(() => document.querySelector('li[data-game]') === null);
    await friend.setInputFiles('#file', play);
    await friend.waitForSelector('#sent:has-text("Someone played mine")');
    await friend.setInputFiles('#file', { ...mine, name: 'another.nes', buffer: Buffer.from(nrom(picture().replace('nmi:\n', 'nmi:\n  NOP\n'))) });
    await friend.waitForSelector('#version:has-text("The play can’t be shown")');
    await ready(friend);
    assert.ok(await friend.isHidden('#watch'));
    await other.close();
  });
});

describe('finding a number and changing a game\'s rules in the browser', () => {
  beforeEach(start);
  const look = async (page: Page, button: string): Promise<number> => {
    await page.$eval('#find-count', (e) => delete e.dataset.count);
    await page.click(button);
    await page.waitForSelector('#find-count[data-count]');
    return Number(await page.getAttribute('#find-count', 'data-count'));
  };

  test('a number found by looks is named, held and saved as a mod of rules, which starts again with the game it was made for alone', async () => {
    const context = await browser.newContext({ acceptDownloads: true });
    const page = await openApp(context);
    const x = async () => (await pausedState(page)).values.get('x');
    await openState(page);
    await openPanel(page, '#numbers-panel');
    // The sprite starts at column 28. It is moved, and looked for where it is then.
    assert.equal(await x(), 28n);
    await page.fill('#find-value', '28');
    assert.ok(await look(page, '#find-look') >= 1);
    const move = async () => {
      await page.click('#run');
      await page.click('#status');
      await page.keyboard.down('ArrowRight');
      await page.waitForTimeout(150);
      await page.keyboard.up('ArrowRight');
      return x();
    };
    await move();
    await look(page, '#find-more [data-now="changed"]');
    let left = 2;
    for (let moves = 0; left > 1 && moves < 8; moves++) {
      await page.fill('#find-value', String(await move()));
      left = await look(page, '#find-look');
    }
    assert.equal(left, 1);
    const found = page.locator('#found li[data-place="x"]');
    await found.locator('input.number').fill('12');
    await found.locator('button:text("Set")').click();
    await page.waitForFunction(() => document.querySelector('#found li[data-place="x"] .state-tick')!.textContent === '12');
    assert.equal((await stateAt(page, await tickOf(page))).values.get('x'), 12n);
    // Named, the machine goes on where it is, with the rules.
    await openPanel(page, '#numbers-panel');
    const before = await tickOf(page);
    await found.locator('input.name').fill('Column');
    await found.locator('button:text("Name it")').click();
    const named = page.locator('#named li[data-named="column"]');
    await named.waitFor();
    await page.waitForFunction(() => document.querySelector('#named li .state-tick')!.textContent === '12');
    assert.equal(await tickOf(page), before);
    assert.match(await page.inputValue('#rules'), /\n  place column = machine\.x;\n/);
    // Held, no button moves it for longer than a picture.
    await named.locator('button:text("Hold")').click();
    await page.waitForSelector('#named li[data-held="true"]');
    assert.equal(await move(), 12n);
    // Kept as a mod, the rules come with the fingerprint of the cartridge.
    await page.waitForSelector('#edit-count[data-count="1"]');
    await page.fill('#mod-name', 'still');
    await page.click('#mod-save');
    const kept = page.locator('#mods li[data-mod="still"]');
    await kept.waitFor();
    const [saved] = await Promise.all([page.waitForEvent('download'), kept.locator('button:text("Export")').click()]);
    const mod = parseMod(JSON.parse(readFileSync((await saved.path())!, 'utf8')));
    assert.deepEqual(mod.edits, []);
    assert.deepEqual(mod.base, { 'storage:cartridge': fingerprint(readFileSync(join(root, 'machines/square/cartridge.bin'))) });
    assert.match(mod.rules!, /^    column = 12; \/\/ held$/m);
    // Without it, the sprite moves again; with it, the game starts with the rules.
    await page.evaluate(() => delete document.body.dataset.ready);
    await page.click('#mod-running .link');
    await ready(page);
    await page.waitForSelector('#named li', { state: 'detached' });
    assert.notEqual(await move(), 28n);
    await page.evaluate(() => delete document.body.dataset.ready);
    await openPanel(page, '#mod-tools');
    await kept.locator('button:text("Apply")').click();
    await ready(page);
    await page.waitForSelector('#named li[data-held="true"]');
    assert.equal(await move(), 12n);
    // The mod is refused for another game, which runs without it.
    await page.setInputFiles('input[data-media="cartridge"]', { name: 'other.bin', mimeType: 'application/octet-stream', buffer: Buffer.alloc(32, 5) });
    await page.evaluate(() => delete document.body.dataset.ready);
    await openPanel(page, '#mod-tools');
    await kept.locator('button:text("Apply")').click();
    await ready(page);
    await page.waitForSelector('#mod-problems:has-text("not the content this mod was made for")');
    await page.waitForSelector('#named li', { state: 'detached' });
    assert.notEqual(await move(), 28n);
    await context.close();
  });

  test('any description with a video takes rules, written while it runs, and says where they are wrong', async () => {
    const context = await browser.newContext();
    const page = await openApp(context);
    const text = `component meter {
      mem fb: u24[16];
      reg beam: u4;
      reg lives: u8 = 3;
      wire f: u1;
      host clock main(ticks = 960);
      host video screen(memory = fb, width = 4, height = 4, frame = f);
      comb { f = beam == 0; }
      tick { fb[beam] = cat(lives, 16'h0); beam = beam + 1; }
    }`;
    await page.setInputFiles('#file', { name: 'meter.ugm', mimeType: 'text/plain', buffer: Buffer.from(text) });
    await page.waitForSelector('#name:text("meter.ugm")');
    await ready(page);
    assert.equal(await page.textContent('#error'), '');
    assert.ok(await page.isHidden('#lens-panel')); // it has no lenses
    await openPanel(page, '#numbers-panel');
    await page.click('#rules-text > summary');
    const rules = (body: string) => `rules more_lives {\n  machine meter;\n  at machine.f;\n  place lives = machine.lives;\n  tick {\n${body}\n  }\n}\n`;
    await page.fill('#rules', rules('    lifes = 9;'));
    await page.press('#rules', 'Control+Enter');
    await page.waitForSelector('#rules-check[data-state="error"]');
    assert.match((await page.textContent('#rules-check'))!, /^line 6: .*"lifes"/);
    await page.fill('#rules', rules('    if lives < 200 { lives = lives + 1; }'));
    await page.press('#rules', 'Control+Enter');
    await page.waitForSelector('#rules-check[data-state="ok"]');
    await page.waitForFunction(() => document.querySelector('#named li .state-tick')!.textContent === '200');
    // Reset starts again with them.
    await page.evaluate(() => delete document.body.dataset.ready);
    await page.click('#reset');
    await ready(page);
    await page.waitForFunction(() => Number(document.querySelector('#named li .state-tick')!.textContent) > 3);
    assert.match(await page.inputValue('#rules'), /rules more_lives/);
    await context.close();
  });
});

describe('changing a console game in the browser', () => {
  beforeEach(start);

  test('an NES game is asked what changes a number, and the bytes of its program that answer are changed in it, and kept as a mod', async () => {
    const context = await browser.newContext();
    const page = await openApp(context, '?machine=nes');
    // The game adds 3 to a number after every picture.
    const rom = nrom(picture().replace('nmi:\n', 'nmi:\n  PHA\n  CLC\n  LDA $40\n  ADC #3\n  STA $40\n  PLA\n'));
    await page.setInputFiles('input[data-setup-given]', { name: 'adds.nes', mimeType: 'application/octet-stream', buffer: Buffer.from(rom) });
    await page.waitForSelector('#setup li[data-given="cartridge"][data-kept="true"]');
    const again = async (act: () => Promise<unknown>): Promise<void> => {
      await page.evaluate(() => delete document.body.dataset.ready);
      await act();
      await ready(page);
    };
    await again(() => page.click('#setup-start'));
    await openState(page);
    await openPanel(page, '#numbers-panel');
    await page.click('#rules-text > summary');
    await page.fill('#rules', (await page.inputValue('#rules')).replace('\n  tick {', '\n  place total = machine.ram[0x40];\n\n  tick {'));
    await page.click('#rules-apply');
    const named = page.locator('#named li[data-named="total"]');
    await named.waitFor();
    const total = async (): Promise<number> => {
      await page.waitForTimeout(600); // (for the page to read the number again)
      return Number(await named.locator('.state-tick').textContent());
    };
    const play = async (): Promise<void> => {
      const from = await tickOf(page);
      await page.click('#run');
      await page.waitForFunction((t) => Number(document.getElementById('status')!.dataset.tick) > t, from + 341 * 262 * 6);
      await pause(page);
    };
    const formula = page.locator('#causes .cause-formula');
    await play();
    await named.locator('button:text("What changed it?")').click();
    await formula.waitFor();
    assert.equal(await formula.textContent(), 'total = total + 3');
    const [, was, now] = /^total went from (\d+) to (\d+)/.exec((await page.textContent('#causes li p'))!)!.map(Number);
    assert.equal(now, (was + 3) % 256);
    // The formula's number is asked on: what it held came from the change before.
    await formula.locator('button').click();
    await page.waitForFunction(() => document.querySelectorAll('#causes .cause-formula').length === 2);
    assert.match((await page.textContent('#causes > li:last-child p'))!, new RegExp(`^total went from ${(was + 253) % 256} to ${was}\\b`));
    // The 3 is a byte of the cartridge, which is changed in the running game.
    const offset = rom.findIndex((b, i) => b === 0x69 && rom[i + 1] === 3) + 1;
    const number = page.locator('#causes > li').first().locator('.row', { hasText: `Byte 0x${offset.toString(16).toUpperCase()} of the cartridge holds 3.` });
    await number.locator('input').fill('5');
    await number.locator('button').click();
    await page.waitForSelector(`#patches li[data-patch="${offset}"]`);
    await play();
    await named.locator('button:text("What changed it?")').click();
    await page.waitForFunction(() => document.querySelector('#causes .cause-formula')?.textContent === 'total = total + 5');
    await page.locator('#patches button').click();
    await page.waitForSelector('#patches-part', { state: 'hidden' });
    // A byte that stops it is found and used: the number stays as it is, and the rest of the game goes on.
    await play();
    await named.locator('button:text("What changed it?")').click();
    await page.click('#find-stops');
    await page.locator('#stops button').first().click();
    await page.waitForSelector('#patches li');
    const held = await total();
    await play();
    assert.equal(await total(), held);
    // The game starts with it, and it is kept as a mod with the fingerprint of the cartridge.
    await page.waitForSelector('#edit-count[data-count="2"]'); // the byte, and the rules that name the number
    await again(() => page.click('#edits-run'));
    assert.equal(await page.isHidden('#mod-problems'), true);
    await page.waitForSelector('#patches li');
    await play();
    assert.equal(await total(), 0);
    await page.fill('#mod-name', 'stays');
    await page.click('#mod-save');
    await page.waitForSelector('#mods li[data-mod="stays"]');
    // Without it, the number changes again; applied, it does not.
    await again(() => page.click('#mod-running .link'));
    await page.waitForSelector('#patches-part', { state: 'hidden' });
    await again(() => page.click('#mods li[data-mod="stays"] button:text("Apply")'));
    await page.waitForSelector('#patches li');
    await play();
    assert.equal(await total(), 0);
    await context.close();
  });

  test('an NES game is asked for the rule of a number, and one case of it is changed, kept as a part of its rules, and put back', async () => {
    const context = await browser.newContext();
    const page = await openApp(context, '?machine=nes');
    // The game adds 3 to a number after every picture, and from 100 on begins again at 0.
    const rom = nrom(picture().replace('nmi:\n', 'nmi:\n  PHA\n  CLC\n  LDA $40\n  ADC #3\n  STA $40\n  CMP #100\n  BCC less\n  LDA #0\n  STA $40\nless:\n  PLA\n'));
    await page.setInputFiles('input[data-setup-given]', { name: 'counts.nes', mimeType: 'application/octet-stream', buffer: Buffer.from(rom) });
    await page.waitForSelector('#setup li[data-given="cartridge"][data-kept="true"]');
    await page.evaluate(() => delete document.body.dataset.ready);
    await page.click('#setup-start');
    await ready(page);
    await openState(page);
    await openPanel(page, '#numbers-panel');
    await page.click('#rules-text > summary');
    await page.fill('#rules', (await page.inputValue('#rules')).replace('\n  tick {', '\n  place total = machine.ram[0x40];\n\n  tick {'));
    await page.click('#rules-apply');
    const named = page.locator('#named li[data-named="total"]');
    await named.waitFor();
    const plain = await page.inputValue('#rules');
    const play = async (pictures: number): Promise<void> => {
      const from = await tickOf(page);
      await page.click('#run');
      await page.waitForFunction((t) => Number(document.getElementById('status')!.dataset.tick) > t, from + 341 * 262 * pictures);
      await pause(page);
    };
    // Too little play is no play to learn from.
    await play(3);
    await named.locator('button:text("Its rule")').click();
    await page.waitForFunction(() => /^The game has not run long enough/.test(document.getElementById('rule')!.textContent!));
    await play(90);
    await named.locator('button:text("Its rule")').click();
    const cases = page.locator('#rule .rule-is input');
    await cases.first().waitFor({ timeout: 90000 });
    assert.equal(await page.textContent('#rule .rule-if > p code'), 'total >= 97');
    assert.deepEqual(await cases.evaluateAll((all) => all.map((x) => (x as HTMLInputElement).value)), ['0', 'total + 3']);
    // It is to go up by 5.
    await cases.last().fill('total + 5');
    await page.locator('#rule .rule-is button:text("Change")').last().click();
    await page.locator('#rule .rule-is button:text("Put back")').last().waitFor();
    assert.match(await page.inputValue('#rules'), /\(!\(total_before >= 97\)\) \{ total = total_before \+ 5; \}/);
    const seen = async (): Promise<number> => {
      await page.waitForTimeout(600); // (for the page to read the number again)
      return Number(await named.locator('.state-tick').textContent());
    };
    // From its next 0 on, which 45 pictures are enough for, the number is a multiple of 5 where the game stopped between a
    // picture and its own addition of 3 a little later, and 3 more anywhere else.
    await play(45);
    for (let k = 0; k < 3; k++) {
      await play(15);
      const total = await seen();
      assert.ok([0, 3].includes(total % 5), `${total}`);
    }
    await page.locator('#rule .rule-is button:text("Put back")').last().click();
    await page.waitForFunction((text) => (document.getElementById('rules') as HTMLTextAreaElement).value === text, plain);
    await play(45);
    assert.equal((await seen()) % 3, 0);
    await context.close();
  });

  test('the words of an NES game are found in codes of its own where the words shown come from, and changed in it, and kept as a mod', async () => {
    const context = await browser.newContext({ acceptDownloads: true });
    const page = await openApp(context, '?machine=nes');
    // The game writes PRESS START into its RAM after every picture, in codes of its own: A is 10 and a space is 36. Its
    // cartridge holds the words a second time, which it never reads, and another text.
    const code = (text: string): string => [...text].map((c) => (c === ' ' ? 36 : c.charCodeAt(0) - 55)).join(', ');
    const words = ['PRESS START', 'NEW GAME', 'PRESS START'].map((text, i) => `text${i}:\n  .byte 255, ${code(text)}, 255\n`).join('');
    const rom = nrom(picture().replace('colours:\n', `${words}colours:\n`).replace('nmi:\n', 'nmi:\n  PHA\n  TXA\n  PHA\n  LDX #11\ncopy:\n  LDA text2,X\n  STA $0300,X\n  DEX\n  BNE copy\n  PLA\n  TAX\n  PLA\n'));
    await page.setInputFiles('input[data-setup-given]', { name: 'words.nes', mimeType: 'application/octet-stream', buffer: Buffer.from(rom) });
    await page.waitForSelector('#setup li[data-given="cartridge"][data-kept="true"]');
    const again = async (act: () => Promise<unknown>): Promise<void> => {
      await page.evaluate(() => delete document.body.dataset.ready);
      await act();
      await ready(page);
    };
    await again(() => page.click('#setup-start'));
    const play = async (): Promise<void> => {
      const from = await tickOf(page);
      await page.click('#run');
      await page.waitForFunction((t) => Number(document.getElementById('status')!.dataset.tick) > t, from + 341 * 262 * 6);
      await pause(page);
    };
    const find = async (text: string): Promise<number> => {
      await page.$eval('#words-count', (e) => delete e.dataset.count);
      await page.fill('#words-value', text);
      await page.press('#words-value', 'Enter');
      await page.waitForSelector('#words-count[data-count]');
      return Number(await page.getAttribute('#words-count', 'data-count'));
    };
    await play();
    await openPanel(page, '#words-panel');
    assert.equal(await find('PRESS START'), 3);
    // Of the two in the cartridge, the first told is the one that the game copies.
    const at = (text: string, from = 0): number => {
      const codes = [...text].map((c) => (c === ' ' ? 36 : c.charCodeAt(0) - 55));
      return rom.findIndex((_, i) => i >= from && codes.every((c, k) => rom[i + k] === c));
    };
    const copied = at('PRESS START', at('PRESS START') + 1);
    assert.match((await page.textContent('#words-places li:first-child .state-meta'))!, new RegExp(`^what the game shows · the cartridge · 0x${copied.toString(16).toUpperCase()} · in codes of the game’s own$`));
    // The texts come after the places, once the machine's worker has read them.
    await page.waitForSelector('#words-texts li');
    const row = page.locator('#words-texts li').first();
    assert.deepEqual(await page.locator('#words-texts input').evaluateAll((all) => all.map((x) => (x as HTMLInputElement).value)), ['PRESS START', 'NEW GAME', 'PRESS START']);
    // A text that has no room, or a character of no known code, is not taken; a shorter one gets spaces after it.
    await row.locator('input').fill('PRESS ANY BUTTON');
    assert.match((await row.locator('.words-said').textContent())!, /room for 11 characters, and that has 16/);
    assert.ok(await row.locator('button').isDisabled());
    await row.locator('input').fill('START!');
    assert.match((await row.locator('.words-said').textContent())!, /“!” is not known yet/);
    await row.locator('input').fill('HIT START');
    await row.locator('button').click();
    await page.waitForSelector(`#patches li[data-patch="${copied}"]`);
    assert.match((await page.textContent('#patches li'))!, /“HIT START”was “PRESS START”/);
    await play();
    assert.equal(await find('HIT START'), 2); // in the cartridge, and where the game writes it
    // Kept as a mod, it holds the new letters alone, and the game starts with it.
    await page.fill('#mod-name', 'hit');
    await page.click('#mod-save');
    const kept = page.locator('#mods li[data-mod="hit"]');
    await kept.waitFor();
    const [saved] = await Promise.all([page.waitForEvent('download'), kept.locator('button:text("Export")').click()]);
    const mod = parseMod(JSON.parse(readFileSync((await saved.path())!, 'utf8')));
    assert.deepEqual(Object.keys(mod.base), ['storage:cartridge']);
    const edited = rom.slice();
    for (const e of mod.edits) if ('target' in e) edited.set(Buffer.from(e.bytes, 'hex'), e.offset);
    const wanted = rom.slice();
    wanted.set([...'HIT START  '].map((c) => (c === ' ' ? 36 : c.charCodeAt(0) - 55)), copied);
    assert.deepEqual(edited, wanted);
    await again(() => page.click('#mod-running .link'));
    await play();
    assert.equal(await find('HIT START'), 0);
    await again(() => kept.locator('button:text("Apply")').click());
    await play();
    assert.equal(await find('HIT START'), 2);
    // Put back, the game has its own words again.
    await page.locator('#edits-discard').click();
    await page.waitForSelector('#patches-part', { state: 'hidden' });
    await play();
    assert.equal(await find('PRESS START'), 3);
    await context.close();
  });

  test('a part of an NES game\'s picture is painted on, and what is painted is put in its cartridge and kept as a mod', async () => {
    const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1200, height: 1100 } });
    const page = await openApp(context, '?machine=nes');
    const rom = nrom(picture());
    await page.setInputFiles('input[data-setup-given]', { name: 'picture.nes', mimeType: 'application/octet-stream', buffer: Buffer.from(rom) });
    await page.waitForSelector('#setup li[data-given="cartridge"][data-kept="true"]');
    const again = async (act: () => Promise<unknown>): Promise<void> => {
      await page.evaluate(() => delete document.body.dataset.ready);
      await act();
      await ready(page);
    };
    await again(() => page.click('#setup-start'));
    const play = async (): Promise<void> => {
      const from = await tickOf(page);
      await page.click('#run');
      await page.waitForFunction((t) => Number(document.getElementById('status')!.dataset.tick) > t, from + 341 * 262 * 6);
      await pause(page);
    };
    const pixel = (id: string, x: number, y: number): Promise<string> => page.$eval(id, (c, [x, y]) =>
      '#' + [...(c as HTMLCanvasElement).getContext('2d')!.getImageData(x, y, 1, 1).data].slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join(''), [x, y] as const);
    // Drags from the middle of one pixel of a canvas to that of another.
    const drag = async (id: string, from: [number, number], to: [number, number]): Promise<void> => {
      const box = (await page.locator(id).boundingBox())!;
      const [width, height] = await page.$eval(id, (c) => [(c as HTMLCanvasElement).width, (c as HTMLCanvasElement).height]);
      const at = ([x, y]: [number, number]): [number, number] => [box.x + ((x + 0.5) * box.width) / width, box.y + ((y + 0.5) * box.height) / height];
      await page.mouse.move(...at(from));
      await page.mouse.down();
      await page.mouse.move(...at(to), { steps: 3 });
      await page.mouse.up();
    };
    await play();
    await openPanel(page, '#paint-panel');
    await page.click('#paint-choose');
    // The box is of 16 x 8 pixels, two of the tiles of the picture.
    await drag('#screens canvas', [64, 160], [79, 167]);
    await page.waitForSelector('#paint-part:not([hidden])');
    assert.deepEqual(await page.$eval('#paint-canvas', (c) => [(c as HTMLCanvasElement).width, (c as HTMLCanvasElement).height]), [16, 8]);
    const colours = await page.locator('#paint-colours button').evaluateAll((all) => all.map((b) => (b as HTMLElement).dataset.colour!));
    assert.equal(colours.length, 4, colours.join(' ')); // the background's palette
    const row = (id: string, x: number, y: number): Promise<string[]> => Promise.all([0, 1, 2, 3].map((k) => pixel(id, x + k, y)));
    const before = await row('#screens canvas', 66, 163);
    const chosen = colours.find((c) => !before.includes(c))!;
    await page.click(`#paint-colours button[data-colour="${chosen}"]`);
    const stroke = async (): Promise<void> => {
      await drag('#paint-canvas', [2, 3], [5, 3]);
      await page.waitForSelector('#paint-undo:not([disabled])');
    };
    await stroke();
    // The game draws the tile in other places too, 32 pixels on among them, and shows it there as well.
    for (const x of [66, 98]) assert.deepEqual(await row('#screens canvas', x, 163), Array(4).fill(chosen));
    await page.click('#paint-undo');
    await page.waitForSelector('#paint-undo[disabled]');
    assert.deepEqual(await row('#screens canvas', 66, 163), before);
    await stroke();
    await page.click('#paint-keep');
    await page.waitForFunction(() => document.getElementById('paint-said')!.textContent!.startsWith('Done'));
    assert.match((await page.textContent('#paint-said'))!, /^Done: 4 pixels changed in the game’s own file/);
    assert.match((await page.textContent('#patches li'))!, /^a picture4 pixels painted, from column 64 and row 160 on/);
    await play();
    assert.equal(await page.isHidden('#paint-part'), true); // the game has gone on from that picture
    assert.deepEqual(await row('#screens canvas', 66, 163), Array(4).fill(chosen));
    // Kept as a mod, it holds the tile's changed bytes alone, and the game starts with it.
    await page.fill('#mod-name', 'painted');
    await page.click('#mod-save');
    const kept = page.locator('#mods li[data-mod="painted"]');
    await kept.waitFor();
    const [saved] = await Promise.all([page.waitForEvent('download'), kept.locator('button:text("Export")').click()]);
    const mod = parseMod(JSON.parse(readFileSync((await saved.path())!, 'utf8')));
    assert.deepEqual(Object.keys(mod.base), ['storage:cartridge']);
    const bytes = mod.edits.flatMap((e) => ('target' in e ? Array.from({ length: e.bytes.length / 2 }, (_, k) => e.offset + k) : [0]));
    assert.ok(bytes.length >= 1 && bytes.length <= 2 && bytes.every((b) => b >= 16 + rom[4] * 0x4000), bytes.join(' ')); // in its pictures
    await again(() => page.click('#mod-running .link'));
    await play();
    assert.deepEqual(await row('#screens canvas', 66, 163), before);
    await again(() => kept.locator('button:text("Apply")').click());
    await play();
    assert.deepEqual(await row('#screens canvas', 66, 163), Array(4).fill(chosen));
    // Put back, the game has its own picture again.
    await page.click('#edits-discard');
    await page.waitForSelector('#patches-part', { state: 'hidden' });
    await play();
    assert.deepEqual(await row('#screens canvas', 66, 163), before);
    await context.close();
  });

  test('a note of a game\'s tune is moved, heard, and put in the game\'s content and kept as a mod', async () => {
    const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1200, height: 1100 } });
    const page = await openApp(context, '?machine=ramble');
    const from = await tickOf(page);
    if (await page.isVisible('#run')) await page.click('#run');
    await page.waitForFunction((t) => Number(document.getElementById('status')!.dataset.tick) > t, from + 7 * 48000, { timeout: 60000 });
    await openPanel(page, '#tune-panel');
    await page.click('#tune-listen');
    await page.waitForSelector('#tune-part:not([hidden])', { timeout: 60000 });
    await page.waitForSelector('#tune-later:not([disabled])', { timeout: 60000 });
    await page.click('#tune-later');
    const note = async (): Promise<string> => (await page.textContent('#tune-note'))!;
    const [, was] = /^([A-G]#?-?\d), /.exec(await note())!;
    for (let k = 1; k <= 2; k++) {
      await page.click('#tune-up:not([disabled])');
      await page.waitForFunction((name) => document.getElementById('tune-note')!.textContent!.includes(`, now ${name}, `) && !(document.getElementById('tune-up') as HTMLButtonElement).disabled, noteName(noteOf(was)! + k));
    }
    await page.click('#tune-keep');
    await page.waitForFunction(() => document.getElementById('tune-said')!.textContent!.startsWith('Done'));
    assert.match((await page.textContent('#patches li'))!, /^music1 note/);
    await page.fill('#mod-name', 'retuned');
    await page.click('#mod-save');
    const kept = page.locator('#mods li[data-mod="retuned"]');
    await kept.waitFor();
    const [saved] = await Promise.all([page.waitForEvent('download'), kept.locator('button:text("Export")').click()]);
    const mod = parseMod(JSON.parse(readFileSync((await saved.path())!, 'utf8')));
    const content = readFileSync(new URL('../machines/ramble/content.bin', import.meta.url));
    const changed = mod.edits.flatMap((e) => ('target' in e ? Array.from({ length: e.bytes.length / 2 }, (_, k) => parseInt(e.bytes.slice(2 * k, 2 * k + 2), 16) - content[e.offset + k]) : [NaN]));
    assert.deepEqual(changed, [2]);
    // Once the game goes on, its last seconds are others.
    await page.click('#run');
    await page.waitForSelector('#tune-part', { state: 'hidden' });
    await context.close();
  });

  test('an NES game is asked why a number changed just then, and is changed so that it comes at another number', async () => {
    const context = await browser.newContext();
    const page = await openApp(context, '?machine=nes');
    // The game adds 1 to its coins after every picture, and at 40 coins gives a life and begins again.
    const rom = nrom(picture().replace('nmi:\n', 'nmi:\n  PHA\n  INC $40\n  LDA $40\n  CMP #40\n  BCC few\n  LDA #0\n  STA $40\n  INC $41\nfew:\n  PLA\n'));
    await page.setInputFiles('input[data-setup-given]', { name: 'coins.nes', mimeType: 'application/octet-stream', buffer: Buffer.from(rom) });
    await page.waitForSelector('#setup li[data-given="cartridge"][data-kept="true"]');
    await page.evaluate(() => delete document.body.dataset.ready);
    await page.click('#setup-start');
    await ready(page);
    await openState(page);
    await openPanel(page, '#numbers-panel');
    await page.click('#rules-text > summary');
    await page.fill('#rules', (await page.inputValue('#rules')).replace('\n  tick {', '\n  place coins = machine.ram[0x40];\n  place lives = machine.ram[0x41];\n\n  tick {'));
    await page.click('#rules-apply');
    // The game runs on until its rules have been made, and what changed a number is looked for only from there on.
    await page.waitForSelector('#rules-check[data-state="ok"]');
    const ask = async (): Promise<void> => {
      const from = await tickOf(page);
      await page.click('#run');
      await page.waitForFunction((t) => Number(document.getElementById('status')!.dataset.tick) > t, from + 341 * 262 * 45);
      await pause(page);
      await page.locator('#named li[data-named="lives"] button:text("What changed it?")').click();
      await page.click('#find-why');
      await page.waitForSelector('#reasons li');
    };
    await ask();
    const coins = page.locator('#reasons li[data-reason="coins"]');
    assert.equal(await coins.locator('.cause-formula').textContent(), 'coins >= 40');
    await coins.locator('input').first().fill('20');
    await coins.locator('button:text("Find how")').first().click();
    await coins.locator('#moves button').first().click();
    const offset = rom.findIndex((b, i) => b === 0xc9 && rom[i + 1] === 40) + 1;
    await page.waitForSelector(`#patches li[data-patch="${offset}"]`);
    await ask();
    assert.equal(await coins.locator('.cause-formula').textContent(), 'coins >= 20');
    await context.close();
  });

  test('an NES game\'s CHR-ROM, placed by its header, is a sheet of tile pictures that a mod repaints', async () => {
    const context = await browser.newContext({ acceptDownloads: true });
    const page = await openApp(context, '?machine=nes');
    // The cartridge is given through the NES's setup "A cartridge" (machines/nes/setups.json).
    await page.setInputFiles('input[data-setup-given]', { name: 'picture.nes', mimeType: 'application/octet-stream', buffer: Buffer.from(nrom(picture())) });
    await page.waitForSelector('#setup li[data-given="cartridge"][data-kept="true"]');
    await page.evaluate(() => delete document.body.dataset.ready);
    await page.click('#setup-start');
    await ready(page);
    await openPanel(page, '#lens-panel');
    await page.selectOption('#lens', 'CHR-ROM tiles');
    // One 8 KiB bank of 512 tiles, after the 16-byte header and 32 KiB of PRG-ROM; each tile is drawn as a picture.
    assert.equal(await page.textContent('#lens-about'), `storage:cartridge from bit ${(16 + 32768) * 8}`);
    assert.equal(await page.locator('#lens-editor .lens-thumb').count(), 512);
    assert.equal(await page.locator('#lens-editor .lens-thumb canvas').count(), 512);
    await page.click('#lens-editor .lens-thumb[data-index="5"]');
    await page.click('#lens-editor .lens-palette .lens-brush[data-value="3"]');
    await page.click('#lens-editor .lens-cell[data-path="0.5.0.0"]');
    await page.waitForSelector('#edit-count[data-count="1"]');
    await page.fill('#mod-name', 'tile');
    await page.click('#mod-save');
    await page.waitForSelector('#mods li[data-mod="tile"]');
    // The mod holds the one pixel painted, as an edit through the lens, and the fingerprint of the cartridge file.
    const [saved] = await Promise.all([page.waitForEvent('download'), page.click('#mods li[data-mod="tile"] button:text("Export")')]);
    const mod = parseMod(JSON.parse(readFileSync((await saved.path())!, 'utf8')));
    assert.deepEqual(mod.edits, [{ lens: 'CHR-ROM tiles', path: [0, 5, 0, 0], value: 3 }]);
    assert.deepEqual(Object.keys(mod.base), ['storage:cartridge']);
    await context.close();
  });
});

describe('making a new game in the browser', () => {
  beforeEach(start);
  const RED = [0xe0, 0x48, 0x48, 255]; // colour 9 of Hop's palette
  const WHITE = [0xff, 0xff, 0xff, 255]; // colour 1 of Hop's palette, its text

  // The colours of the screen's first row of text (8 lines of 160 pixels), as 0xRRGGBB, and how many pixels have each.
  const textColours = (page: Page) => page.$eval('canvas[data-name="screen"]', (c) => {
    const d = (c as HTMLCanvasElement).getContext('2d')!.getImageData(0, 0, 160, 8).data;
    const n: Record<string, number> = {};
    for (let i = 0; i < d.length; i += 4) {
      const k = ((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]).toString(16).padStart(6, '0');
      n[k] = (n[k] ?? 0) + 1;
    }
    return n;
  });

  for (const [template, title0] of [['hop', '        HOP'], ['vault', '       VAULT']] as const) test(`renames a game made from ${template} by typing its words, which the running game shows at once and keeps`, async () => {
    const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
    const page = await context.newPage();
    await page.goto(`${server.url}play/`);
    await page.click(`.card[data-start="${template}"]`);
    await page.waitForURL(/\?work=[0-9a-f]{16}$/);
    await ready(page);
    await page.waitForFunction(() => Number(document.getElementById('status')!.dataset.tick) > 3 * 27258);
    // The first row of text on the screen, as a fingerprint of its pixels.
    const title = () => page.$eval('canvas[data-name="screen"]', (c) => Array.from((c as HTMLCanvasElement).getContext('2d')!.getImageData(0, 0, 160, 8).data).join());
    const before = await title();
    await page.selectOption('#lens', 'words');
    const name = page.locator('#lens-editor label:has(.lens-name:text-is("name")) input');
    assert.equal(await name.inputValue(), title0);
    await name.fill('      MY GAME');
    await page.waitForFunction((was) => Array.from((document.querySelector('canvas[data-name="screen"]') as HTMLCanvasElement).getContext('2d')!.getImageData(0, 0, 160, 8).data).join() !== was, before);
    // Kept with the game: opened again, the field and the screen show the new name.
    const renamed = await title();
    await page.reload();
    await ready(page);
    await page.waitForFunction(() => Number(document.getElementById('status')!.dataset.tick) > 3 * 27258);
    await page.selectOption('#lens', 'words');
    assert.equal(await name.inputValue(), '      MY GAME');
    assert.equal(await title(), renamed);
    await context.close();
  });

  test('shows a game\'s sounds as named notes, and keeps a note the person picks', async () => {
    const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
    const page = await context.newPage();
    await page.goto(`${server.url}play/`);
    await page.click('.card[data-start="hop"]');
    await page.waitForURL(/\?work=[0-9a-f]{16}$/);
    await ready(page);
    await page.selectOption('#lens', 'sounds');
    const jump = page.locator('#lens-editor label:has(.lens-name:text-is("jump starts at")) select');
    assert.equal(await jump.inputValue(), 'C4');
    await jump.selectOption('A4');
    await page.reload();
    await ready(page);
    await page.selectOption('#lens', 'sounds');
    assert.equal(await jump.inputValue(), 'A4');
    await context.close();
  });

  test('draws a level larger than the screen on a board, writes a tune on a roll, and picks a picture by its looks, each kept with the game', async () => {
    const context = await browser.newContext({ viewport: { width: 1400, height: 1100 } });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${server.url}play/`);
    await page.click('.card[data-start="ramble"]');
    await page.waitForURL(/\?work=[0-9a-f]{16}$/);
    await ready(page);
    // The board: a stroke paints every cell it passes, however fast, and a box fills in one step of undo.
    await page.selectOption('#lens', 'levels');
    const board = page.locator('.lens-board-picture');
    const place = page.locator('.lens-board-place');
    const drag = async (from: [number, number], to: [number, number]) => {
      const b = (await board.boundingBox())!;
      const size = b.width / 96;
      const at = ([c, r]: [number, number]) => [b.x + (c + 0.5) * size, b.y + (r + 0.5) * size] as const;
      await page.mouse.move(...at(from));
      await page.mouse.down();
      await page.mouse.move(...at(to));
      await page.mouse.up();
    };
    // What the cell holds: the arrow keys move to it from the one the pointer was last at.
    const holds = async (c: number, r: number, value: number) => {
      const [, c0, r0] = /column (\d+), row (\d+)/.exec((await place.textContent())!)!.map(Number);
      await board.focus();
      for (let i = c0; i !== c; i += Math.sign(c - c0)) await page.keyboard.press(c > c0 ? 'ArrowRight' : 'ArrowLeft');
      for (let i = r0; i !== r; i += Math.sign(r - r0)) await page.keyboard.press(r > r0 ? 'ArrowDown' : 'ArrowUp');
      assert.equal((await place.textContent())!.split(', ').slice(0, 2).join(', '), `column ${c}, row ${r}: ${value}`);
    };
    await board.scrollIntoViewIfNeeded();
    await page.click('.lens-board .lens-brush[data-value="11"]');
    await drag([2, 11], [9, 11]);
    for (const c of [9, 5, 2]) await holds(c, 11, 11);
    await page.waitForTimeout(700); // changes soon after each other are one step of undo (app.ts, LENS_STROKE_MS)
    await page.click('.lens-board button:text("Fill a box")');
    await page.click('.lens-board .lens-brush[data-value="16"]');
    await drag([8, 9], [3, 7]);
    await holds(3, 7, 16);
    assert.equal(await page.textContent('.lens-board .lens-says'), 'Paint with 16: treasure');
    assert.equal(await place.textContent(), 'column 3, row 7: 16, treasure');
    await holds(6, 8, 16);
    await holds(8, 9, 16);
    await holds(9, 9, 0);
    await page.click('#lens-undo');
    await holds(6, 8, 0);
    await holds(5, 11, 11);
    await page.click('#lens-redo');
    await holds(6, 8, 16);
    // The roll: a click writes a note for the chosen voice, the arrow keys change it, and a click on a note takes it away.
    await page.selectOption('#lens', 'tunes');
    const roll = page.locator('.lens-roll-picture');
    const where = page.locator('.lens-roll .muted');
    await page.click('.lens-roll button:text("Voice 2")');
    await roll.focus();
    await page.keyboard.press('Delete');
    assert.equal(await where.textContent(), 'step 1: rest');
    await page.keyboard.press('ArrowUp');
    assert.equal(await where.textContent(), 'step 1: C4');
    await page.keyboard.press('ArrowUp');
    assert.equal(await where.textContent(), 'step 1: C#4');
    await page.locator('.lens-roll-frame').scrollIntoViewIfNeeded();
    const f = (await page.locator('.lens-roll-frame').boundingBox())!;
    const spot = [f.x + 40 + 2.5 * 12, f.y + 60] as const; // step 3; the names of the notes take 40 pixels
    await page.mouse.click(...spot);
    const written = /^step 3: ([A-G]#?\d)$/.exec((await where.textContent())!)![1];
    await page.mouse.click(...spot);
    assert.equal(await where.textContent(), 'step 3: rest');
    await page.mouse.click(...spot);
    assert.equal(await where.textContent(), `step 3: ${written}`);
    // The picture of the player, picked from the pictures.
    await page.selectOption('#lens', 'player and prizes');
    const standing = page.locator('#lens-editor .lens-pick').first();
    await standing.locator('summary').click();
    await standing.locator('.lens-brush[data-value="42"]').click();
    assert.match((await standing.locator('summary').textContent())!, /42/);
    // Opened again, the game has them all.
    await page.reload();
    await ready(page);
    await page.selectOption('#lens', 'levels');
    await holds(5, 11, 11);
    await holds(6, 8, 16);
    await page.selectOption('#lens', 'tunes');
    await page.click('.lens-roll button:text("Voice 2")');
    assert.equal(await where.textContent(), 'step 1: C#4');
    await roll.focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    assert.equal(await where.textContent(), `step 3: ${written}`);
    await page.selectOption('#lens', 'player and prizes');
    assert.match((await standing.locator('summary').textContent())!, /42/);
    assert.deepEqual(errors, []);
    await context.close();
  });

  test('undoes and redoes a stroke of painting, in the editor and in the running game, and keeps what is left', async () => {
    const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
    const page = await context.newPage();
    await page.goto(`${server.url}play/`);
    await page.click('.card[data-start="hop"]');
    await page.waitForURL(/\?work=[0-9a-f]{16}$/);
    await ready(page);
    await page.waitForFunction(() => Number(document.getElementById('status')!.dataset.tick) > 3 * 27258);
    const sky = await pixelAt(page, 0, 16);
    const shows = (rgba: number[]) => page.waitForFunction((want) => {
      const c = document.querySelector('canvas[data-name="screen"]') as HTMLCanvasElement;
      return Array.from(c.getContext('2d')!.getImageData(0, 16, 1, 1).data).join() === want.join();
    }, rgba);
    assert.equal(await page.isDisabled('#lens-undo'), true);
    // One stroke: two pixels of tile 0 painted in colour 9, then undone as one step, redone, and undone by Ctrl+Z.
    await page.selectOption('#lens', 'tiles');
    await page.click('.lens-thumb[data-index="0"]');
    await page.click('#lens-editor .lens-palette .lens-brush[data-value="9"]');
    // (Both keys are pressed in one task of the page: changes 600 ms apart would be two steps.)
    await page.evaluate(() => {
      for (const path of ['0.0.0', '0.0.1']) {
        document.querySelector(`#lens-editor .lens-cell[data-path="${path}"]`)!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      }
    });
    await shows(RED);
    await page.click('#lens-undo');
    await shows(sky);
    assert.deepEqual(await pixelAt(page, 1, 16), sky, 'the whole stroke is undone');
    await page.click('#lens-redo');
    await shows(RED);
    assert.deepEqual(await pixelAt(page, 1, 16), RED);
    await page.focus('#lens-undo');
    await page.keyboard.press('Control+z');
    await shows(sky);
    // What is left after the undo is what the game keeps: opened again, it shows the sky.
    await page.reload();
    await ready(page);
    await page.waitForFunction(() => Number(document.getElementById('status')!.dataset.tick) > 3 * 27258);
    assert.deepEqual(await pixelAt(page, 0, 16), sky);
    await context.close();
  });

  test('starts a game from a template, paints a tile, changes a rule while it runs, and exports it as one file that opens as a game', async () => {
    const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1400, height: 900 } });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${server.url}play/`);
    // The library offers each template; one becomes a new game of the person's own, kept in this browser.
    await page.click('.card[data-start="hop"]');
    await page.waitForURL(/\?work=[0-9a-f]{16}$/);
    await ready(page);
    assert.equal(await page.textContent('#name'), 'My game from Hop');
    assert.equal(await page.textContent('#lens-title'), 'Draw and tune');
    assert.ok(await page.isHidden('#mod-tools'));
    // Tile 0 is the sky of the level, which starts at the third row of tiles. Painting its top-left pixel with colour
    // 9 of the palette shows in the running game at once.
    await page.waitForFunction(() => Number(document.getElementById('status')!.dataset.tick) > 3 * 27258);
    await page.selectOption('#lens', 'tiles');
    await page.click('.lens-thumb[data-index="0"]');
    await page.click('#lens-editor .lens-palette .lens-brush[data-value="9"]');
    await page.click('#lens-editor .lens-cell[data-path="0.0.0"]');
    await page.waitForFunction((red) => {
      const c = document.querySelector('canvas[data-name="screen"]') as HTMLCanvasElement;
      return Array.from(c.getContext('2d')!.getImageData(0, 16, 1, 1).data).join() === red.join();
    }, RED);
    assert.deepEqual(await pixelAt(page, 1, 16), await pixelAt(page, 2, 16)); // only that pixel of the tile changed
    // Playing: Space is Jump, which starts the game, and the first row of text is the score, in white.
    await page.click('canvas[data-name="screen"]');
    await page.keyboard.down('Space');
    await page.waitForTimeout(100);
    await page.keyboard.up('Space');
    await page.waitForFunction(() => Number(document.getElementById('status')!.dataset.tick) > 30 * 27258);
    const playing = await textColours(page);
    assert.ok(playing['ffffff'] > 100, JSON.stringify(playing));
    // A rule changed in the description applies to the running game as soon as it elaborates: text is now drawn in
    // colour 9, and the game goes on from where it was (the score is still shown; the title would show far less text).
    const text = await page.inputValue('#code');
    assert.equal(await page.$eval('#work-file option:checked', (o) => o.textContent), 'machines/hop/hop.ugm');
    await page.fill('#code', text.replace('glyph_row(id, addr[2:0], number(7)[3:0])', 'glyph_row(id, addr[2:0], 9)'));
    await page.waitForSelector('#check:has-text("Applied to the running game")');
    await ready(page);
    // The tick shown is the earlier description's until the new one first reports its own, and so may the picture be, so what is
    // waited for is a picture with text and none of it in white.
    await page.waitForFunction(() => {
      const c = document.querySelector('canvas[data-name="screen"]') as HTMLCanvasElement | null;
      const colours = c && new Set(new Uint32Array(c.getContext('2d')!.getImageData(0, 0, 160, 8).data.buffer));
      return colours !== null && colours.size > 1 && !colours.has(0xffffffff);
    });
    const after = await textColours(page);
    assert.equal(after['ffffff'], undefined, JSON.stringify(after));
    assert.equal(after['e04848'], playing['ffffff'], JSON.stringify(after));
    assert.deepEqual(await pixelAt(page, 0, 16), RED);
    // An error stays at its file and line, and the running game goes on.
    await page.fill('#code', text.replace('fn kind_of(t: u8) -> u8 {', 'fn kind_of(t: u8) -> u8 { oops'));
    await page.waitForSelector('#check[data-state="error"]');
    assert.match((await page.textContent('#check'))!, /^machines\/hop\/hop\.ugm:\d+:\d+ /);
    await page.fill('#code', text.replace('glyph_row(id, addr[2:0], number(7)[3:0])', 'glyph_row(id, addr[2:0], 9)'));
    await page.waitForSelector('#check:has-text("Applied to the running game")');
    // Exported, it is one file: the sources, the lenses, the content as painted, and the licence of the repository's
    // files it holds; its comment names it and says who decides who gets it.
    const [saved] = await Promise.all([page.waitForEvent('download'), page.click('#work-export')]);
    assert.equal(saved.suggestedFilename(), 'My-game-from-Hop.zip');
    const file = join(scratch, saved.suggestedFilename());
    await saved.saveAs(file);
    const bytes = readFileSync(file);
    const files = unzip(bytes);
    for (const name of ['machines/hop/hop.ugm', 'machines/hop/lenses.json', 'machines/hop/content.bin', 'machines/kit/display.ugm', 'LICENSE-MIT']) assert.ok(files.has(name), name);
    assert.match(files.get('machines/hop/hop.ugm')!, /glyph_row\(id, addr\[2:0\], 9\)/);
    const comment = bytes.subarray(bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06])) + 22).toString('utf8');
    assert.match(comment, /^My game from Hop\nA game made in UGM\. Its maker decides who may see, play, use and share it\./);
    assert.deepEqual(errors, []);
    await context.close();

    // Another person opens the file in Play: it becomes a game of their own, with the painted tile and the changed rule.
    const other = await browser.newContext({ viewport: { width: 1400, height: 900 } });
    const theirs = await other.newPage();
    const theirErrors: string[] = [];
    theirs.on('pageerror', (e) => theirErrors.push(e.message));
    await theirs.goto(`${server.url}play/`);
    await theirs.setInputFiles('#file', file);
    await theirs.waitForURL(/\?work=[0-9a-f]{16}$/);
    await ready(theirs);
    assert.equal(await theirs.textContent('#name'), 'My game from Hop');
    await theirs.waitForFunction(() => Number(document.getElementById('status')!.dataset.tick) > 3 * 27258);
    assert.deepEqual(await pixelAt(theirs, 0, 16), RED);
    const title = await textColours(theirs);
    assert.ok(title['e04848'] > 0 && title['ffffff'] === undefined, JSON.stringify(title));
    await theirs.goto(`${server.url}play/`);
    await theirs.waitForSelector('.shelf .card:has(h3:text-is("My game from Hop"))');
    assert.deepEqual(theirErrors, []);
    await other.close();
  });

  test('starts a game on its level, names it, and gives it by a link that plays it as it is, and that says why when it can\'t', async () => {
    const context = await browser.newContext({ viewport: { width: 1400, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${server.url}play/?new=hop`);
    await page.waitForURL(/\?work=[0-9a-f]{16}$/);
    await ready(page);
    await page.waitForFunction(() => Number(document.getElementById('status')!.dataset.tick) > 3 * 27258);
    // It opens on the level, to paint with the first tile that is not empty; its code is there for whoever looks for it.
    assert.equal(await page.textContent('#lens-chips [aria-pressed="true"]'), 'level');
    assert.equal(await page.textContent('#lens-editor .lens-says'), 'Paint with 2: solid');
    assert.equal(await page.$eval('#make-panel', (p) => (p as HTMLDetailsElement).open), false);
    await page.click('#lens-editor .lens-brush[data-value="8"]');
    await page.click('#lens-editor .lens-cell[data-path="2.0"]');
    // The tiles open on one that shows a picture.
    await page.click('#lens-chips [data-lens="tiles"]');
    assert.equal(await page.getAttribute('#lens-editor .lens-thumb[aria-checked="true"]', 'data-index'), '1');
    const block = await pixelAt(page, 0, 16);
    await page.click('#tested button');
    await page.fill('#work-name', 'Robot “Hill” 🎩');
    await page.press('#work-name', 'Enter');
    await page.click('#work-share');
    await page.waitForSelector('#work-link');
    const link = await page.inputValue('#work-link');
    await page.waitForFunction(() => document.getElementById('work-said')!.textContent!.startsWith('The link is copied.'));
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), link);
    assert.ok(link.length < 2000, `${link.length} characters`);
    // The library shows the game by its picture.
    await page.click('a.back');
    await page.waitForFunction(() => (document.querySelector('#your-work .card canvas') as HTMLCanvasElement | null)?.width === 160);
    assert.deepEqual(errors, []);
    await context.close();

    const other = await browser.newContext({ viewport: { width: 1400, height: 900 } });
    const theirs = await other.newPage();
    const theirErrors: string[] = [];
    theirs.on('pageerror', (e) => theirErrors.push(e.message));
    await theirs.goto(link);
    await ready(theirs);
    assert.match(theirs.url(), /\/play\/\?work=[0-9a-f]{16}$/);
    assert.equal(await theirs.textContent('#name'), 'Robot “Hill” 🎩');
    assert.match((await theirs.textContent('#tested'))!, /^Someone made this game/);
    assert.ok(await theirs.isVisible('#view-play'));
    await theirs.waitForFunction(() => Number(document.getElementById('status')!.dataset.tick) > 3 * 27258);
    assert.deepEqual(await pixelAt(theirs, 0, 16), block);
    // Opened again, the link goes on with the same game.
    await theirs.goto(link);
    await ready(theirs);
    await theirs.goto(`${server.url}play/`);
    await theirs.waitForSelector('#your-work');
    assert.deepEqual(await theirs.$$eval('#your-work .card', (all) => all.map((c) => c.querySelector('.kicker')!.textContent)), ['From a link']);
    await theirs.goto('about:blank'); // so that the link loads the page, and does not only change the open page's address
    await theirs.goto(link.slice(0, -30));
    await theirs.waitForSelector('#error');
    assert.match((await theirs.textContent('#error'))!, /^The game in this link can’t be played: it is damaged/);
    assert.deepEqual(theirErrors, []);
    await other.close();
  });

  test('makes a game out of an empty one: a new thing, its place in the level and the rules about it are chosen, not programmed', async () => {
    const context = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${server.url}play/`);
    // The shelf offers each game that a template can start from as a card of its own.
    await page.click('.card[data-start="empty"]');
    await page.waitForURL(/\?work=[0-9a-f]{16}$/);
    await ready(page);
    const lens = (name: string) => page.click(`#lens-chips [data-lens="${name}"]`);
    // A thing gets a name, which is ready to type over, and a picture.
    await lens('things');
    assert.deepEqual(await page.$$eval('#lens-editor .lens-thumb:not([hidden])', (all) => all.map((b) => b.textContent)), ['nothing', 'Hero']);
    await page.click('#lens-editor .lens-add');
    await page.keyboard.type('Coin');
    assert.equal(await page.textContent('#lens-editor .lens-chosen-title'), 'Coin');
    const picture = '#lens-editor .lens-chosen .lens-field:has(> .lens-name:text-is("picture"))';
    await page.click(`${picture} summary`);
    await page.click(`${picture} .lens-brush[data-value="16"]`);
    // The level is painted with the things by name.
    await lens('levels');
    await page.click('#lens-editor .lens-brush:has-text("Coin")');
    const board = page.locator('.lens-board-picture');
    const cell = await board.evaluate((c) => c.getBoundingClientRect().width / 64);
    await board.click({ position: { x: 12.5 * cell, y: 5.5 * cell } });
    assert.equal(await page.textContent('.lens-board-place'), 'column 12, row 5: Coin');
    // The running game shows it before the backdrop, whose colour is the same all along a line.
    const shown = () => page.waitForFunction(([x, y]) => {
      const at = (document.querySelector('canvas[data-name="screen"]') as HTMLCanvasElement).getContext('2d')!;
      return at.getImageData(x, y, 1, 1).data.join() !== at.getImageData(0, y, 1, 1).data.join();
    }, [12 * 16 + 8, 5 * 16 + 12]);
    await shown();
    // A rule is a sentence, chosen word by word: when Hero meets Coin, then the other vanishes, and the game is won.
    await lens('rules');
    const pick = (what: string, label: string) => page.selectOption(`#lens-editor [aria-label="${what}"]`, { label });
    const rules = () => page.$$eval('#lens-editor .lens-rule', (all) => all.map((r) => [...r.querySelectorAll('.lens-before, select, input, .lens-words')]
      .map((e) => (e instanceof HTMLSelectElement ? e.selectedOptions[0].textContent : e instanceof HTMLInputElement ? e.value : e.textContent)).filter((w) => w).join(' ')));
    assert.deepEqual(await rules(), []);
    await page.click('#lens-editor .lens-add');
    await pick('1 when who', 'Hero');
    await pick('1 when other', 'Coin');
    await page.click('#lens-editor .lens-rule button:text-is("+ then")');
    await pick('1 then 1 who', 'the other');
    await page.click('#lens-editor .lens-rule button:text-is("+ then")');
    await pick('1 then 2 what', 'the game is won');
    const RULE = 'when Hero meets Coin then the other vanishes and the game is won';
    assert.deepEqual(await rules(), [RULE]);
    // Another rule, moved before it, taken away, and brought back.
    await page.click('#lens-editor .lens-rules > .lens-add');
    await pick('2 when who', 'Hero');
    await pick('2 when what', 'comes to the edge');
    await page.click('#lens-editor [aria-label="Move rule 2 up"]');
    assert.deepEqual(await rules(), ['when Hero comes to the edge', RULE]);
    await page.waitForTimeout(700); // changes soon after each other are one step of undo (app.ts, LENS_STROKE_MS)
    await page.click('#lens-editor [aria-label="Take away rule 1"]');
    assert.deepEqual(await rules(), [RULE]);
    await page.click('#lens-undo');
    assert.deepEqual(await rules(), ['when Hero comes to the edge', RULE]);
    await page.click('#lens-redo');
    assert.deepEqual(await rules(), [RULE]);
    // What the game says when it is won, in a line that the page can read from the picture (reader.ts).
    const WON = 'THE COIN IS YOURS AND SO IS THE GAME';
    await lens('words');
    await page.fill('#lens-editor label:has(.lens-name:text-is("when the game is won")) input', WON);
    // Kept with the game: opened again, it has the rule, and the game is won by it.
    await page.reload();
    await ready(page);
    await lens('rules');
    assert.deepEqual(await rules(), [RULE]);
    await shown();
    await page.click('#views [data-view="play"]');
    await page.click('#telling-toggle');
    const says = (line: string) => page.waitForFunction((x) => [...document.querySelectorAll('#telling-text p')].some((p) => p.textContent === x), line);
    await says('PRESS ACTION TO START');
    await page.keyboard.down('Space');
    await says('YOUR LEVEL');
    await page.keyboard.up('Space');
    await page.keyboard.down('ArrowRight');
    await says(WON);
    await page.keyboard.up('ArrowRight');
    assert.deepEqual(errors, []);
    await context.close();
  });

  test('on a phone: a game starts from a template and its level is painted by touch', async () => {
    const context = await browser.newContext({ ...devices['Pixel 7'] });
    const page = await context.newPage();
    await page.goto(`${server.url}play/?new=vault`);
    await page.waitForURL(/\?work=[0-9a-f]{16}$/);
    await ready(page);
    await page.selectOption('#lens', 'levels');
    await page.click('.lens-thumb[data-index="0"]');
    // Tile 2 is a wall; the cell at row 2, column 2 of the first level is floor.
    await page.tap('#lens-editor .lens-palette .lens-brush[data-value="2"]');
    await page.tap('#lens-editor .lens-cell[data-path="0.2.2"]');
    assert.equal(await page.getAttribute('#lens-editor .lens-cell[data-path="0.2.2"]', 'title'), '0.2.2: 2');
    // The title screen copies the first level again every 16 frames: the wall shows there, at (16, 32) of the screen.
    const wall = await pixelAt(page, 16, 16); // the same pixel of a wall in the first row of the level
    await page.waitForFunction((w) => {
      const c = document.querySelector('canvas[data-name="screen"]') as HTMLCanvasElement;
      return Array.from(c.getContext('2d')!.getImageData(16, 32, 1, 1).data).join() === w.join();
    }, wall);
    await context.close();
  });
});

describe('playing without a connection', () => {
  beforeEach(start);

  // A copy of the part of the built site that the library, Glide and the NES need, so that a test can release a newer one.
  type Small = { url: string; dir: string; release: (path: string) => string; close: () => Promise<void> };
  const smallSite = async (): Promise<Small> => {
    const dir = mkdtempSync(join(scratch, 'site-'));
    const large = /^play\/(served|made|compiled)\/(?!index\.js$)/;
    cpSync(dist, dir, { recursive: true, filter: (from) => {
      const path = relative(dist, from).split(sep).join('/');
      return /^((play|progress)(\/.*)?|[^/]*)$/.test(path) && !large.test(path);
    } });
    const page = join(dir, 'play/index.html');
    const versionIn = () => /\/at\/([0-9a-f]{16})\//.exec(readFileSync(page, 'utf8'))![1];
    // What the list says of the files that are not here stays as it is.
    const release = (path: string): string => {
      writeFileSync(join(dir, path), `${readFileSync(join(dir, path), 'utf8')}\n// newer\n`);
      const was = versionIn();
      const version = versionOf(dir, readFileSync(join(dir, 'style.css'), 'utf8'));
      writeFileSync(page, readFileSync(page, 'utf8').replaceAll(was, version));
      writeFileSync(join(dir, 'play/files.json'), releaseFiles(dir, version));
      return version;
    };
    return { dir, release, ...await serve(dir) };
  };
  // What the service worker has kept: the version of the page, and the games and machines that play without a connection.
  const keptNow = (page: Page) => page.evaluate(async () => {
    const cache = await caches.open('ugm-offline');
    const read = async (name: string) => (await cache.match(`${location.origin}/kept-by-offline-worker/${name}`))?.text();
    return { version: /\/at\/([0-9a-f]{16})\//.exec(await read('page') ?? '')?.[1] ?? null, games: Object.keys(JSON.parse(await read('games') ?? '{}') as object).sort(), files: (await cache.keys()).filter((r) => r.url.includes('/file/')).length };
  });
  const untilKept = async (page: Page, is: (k: Awaited<ReturnType<typeof keptNow>>) => boolean) => {
    const until = Date.now() + 20_000;
    for (;;) {
      const k = await keptNow(page);
      if (is(k)) return k;
      if (Date.now() > until) assert.fail(`not kept: ${JSON.stringify(k)}`);
      await page.waitForTimeout(50);
    }
  };
  const showsLibrary = (page: Page) => page.waitForSelector('#library:not([hidden]) .card', { state: 'attached' });
  const cardsShown = (page: Page) => page.$$eval('#shelves .shelf:not([hidden]) .cards > li:not([hidden]) h3', (h) => h.map((x) => x.textContent));

  test('what was played plays without a connection, from the first visit on; the library then shows what does, and a search what needs one; and the rest of the site gives way to the library', async () => {
    const site = await smallSite();
    const context = await browser.newContext({ serviceWorkers: 'allow' });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${site.url}play/?machine=glide`);
    await ready(page);
    await untilKept(page, (k) => k.version !== null && k.games.includes('?machine=glide'));
    await page.goto(`${site.url}play/?machine=nes`);
    await ready(page);
    await untilKept(page, (k) => k.games.includes('?machine=nes'));
    await context.setOffline(true);

    await page.goto(`${site.url}play/`);
    await showsLibrary(page);
    await page.waitForSelector('#cut-off:not([hidden])');
    const shown = await cardsShown(page);
    assert.ok(shown.includes('Glide') && shown.some((t) => /Nintendo Entertainment System/.test(t!)), JSON.stringify(shown));
    assert.ok(shown.length <= 4, JSON.stringify(shown));
    assert.equal(await page.isVisible('#shelf-links a[href="#free"]'), false);
    await page.fill('#search', 'game boy advance');
    await page.waitForSelector('.away:not([hidden]) .card-needs');
    await page.fill('#search', '');

    await page.click('#ready .cards a.card[href="?machine=glide"]');
    await ready(page);
    await page.waitForFunction(() => Number(document.getElementById('status')!.dataset.tick) > 0);
    await page.goto(`${site.url}play/?machine=zx81`);
    await page.waitForSelector('#error:not([hidden])');
    assert.match((await page.textContent('#error'))!, /needs a connection the first time/);
    await page.goto(`${site.url}progress/`);
    await showsLibrary(page);
    assert.equal(new URL(page.url()).pathname, '/play/');

    // Once the connection is back, so is the rest, with nothing pressed.
    await context.setOffline(false);
    await page.waitForFunction(() => document.getElementById('cut-off')!.hidden);
    assert.ok((await cardsShown(page)).length > 10);
    assert.deepEqual(errors, ['it needs a connection the first time that it is opened'], 'that of the ZX81');
    await context.close();
    await site.close();
  });

  test('a new release is shown at once and costs only the files that it changes, and what was played before it still plays without a connection', async () => {
    const site = await smallSite();
    const context = await browser.newContext({ serviceWorkers: 'allow' });
    const page = await context.newPage();
    await page.goto(`${site.url}play/?machine=glide`);
    await ready(page);
    const before = await untilKept(page, (k) => k.version !== null && k.games.includes('?machine=glide'));
    const asked: string[] = [];
    context.on('request', (r) => { if (r.serviceWorker()) asked.push(new URL(r.url()).pathname); });
    const version = site.release('play/catalog.js');
    assert.notEqual(version, before.version);
    await page.goto(`${site.url}play/`);
    await showsLibrary(page);
    assert.ok(await page.$(`script[src^="/at/${version}/"]`), 'the page is the new release\'s');
    const after = await untilKept(page, (k) => k.version === version);
    assert.deepEqual([...new Set(asked.filter((p) => p.startsWith('/at/')))].sort(), [`/at/${version}/play/catalog.js`, `/at/${version}/play/files.json`]);
    assert.deepEqual([after.games, after.files], [before.games, before.files], 'the changed file is in the place of the older one');
    await context.setOffline(true);
    await page.goto(`${site.url}play/?machine=glide`);
    await ready(page);
    assert.equal(await page.getAttribute('html', 'data-cut-off'), '');
    // A release that changes the game itself has it fetched anew, though the person only comes to the library.
    await context.setOffline(false);
    const next = site.release('play/sources/glide.js');
    await page.goto(`${site.url}play/`);
    await untilKept(page, (k) => k.version === next);
    assert.ok(asked.includes(`/at/${next}/play/sources/glide.js`));
    await context.setOffline(true);
    await page.goto(`${site.url}play/?machine=glide`);
    await ready(page);
    await context.close();
    await site.close();
  });

  test('a person who has played something is offered to install UGM, once', async () => {
    const context = await browser.newContext({ serviceWorkers: 'allow' });
    const page = await context.newPage();
    // Chromium offers to install a site by this event, which it does not send without a window.
    const offer = () => page.evaluate(() => window.dispatchEvent(Object.assign(new Event('beforeinstallprompt'), { prompt: async () => ({ outcome: 'accepted' }) })));
    const showsOffer = () => page.waitForSelector('#install:not([hidden])', { timeout: 5000 }).then(() => true, () => false);
    await page.goto(`${server.url}play/`);
    await showsLibrary(page);
    await offer();
    await page.waitForTimeout(500);
    assert.equal(await page.isVisible('#install'), false, 'nothing was played');
    await page.goto(`${server.url}play/?machine=square`);
    await ready(page);
    await untilKept(page, (k) => k.games.includes('?machine=square'));
    await page.goto(`${server.url}play/`);
    await showsLibrary(page);
    await offer();
    assert.equal(await showsOffer(), true);
    await page.click('#install-no');
    assert.equal(await page.isVisible('#install'), false);
    await page.reload();
    await showsLibrary(page);
    await offer();
    await page.waitForTimeout(500);
    assert.equal(await page.isVisible('#install'), false, 'the person said no');
    // What a browser needs to install it.
    const manifest = JSON.parse(readFileSync(join(dist, (await page.getAttribute('link[rel="manifest"]', 'href'))!), 'utf8')) as { start_url: string; icons: { src: string; sizes: string }[] };
    assert.equal(manifest.start_url, '/play/');
    for (const { src, sizes } of manifest.icons) {
      const { width, height } = pngSize(readFileSync(join(dist, src)));
      assert.equal(`${width}x${height}`, sizes);
    }
    await context.close();
  });
});

describe('the site', () => {
  beforeEach(start);
  // Opens a page of the site and returns its response, failing on any script error or console error (such as a
  // resource that the page's policy refused).
  async function visit(context: BrowserContext, path: string) {
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    const response = (await page.goto(server.url + path))!;
    await page.waitForLoadState('load');
    return { page, response, errors };
  }

  test('serves each page with the headers of dist/_headers: the app\'s policy for the app and its worker, a policy that admits no script elsewhere', async () => {
    const app = declaredPolicy(readFileSync(join(root, 'web/index.html'), 'utf8'));
    const context = await browser.newContext();
    const page = await context.newPage();
    for (const [path, policy] of [['play/', app], ['play/web/runner.js', app], ['', staticPolicy(app)], ['progress/', scriptedPolicy(app)], ['claims/dos-pc/', staticPolicy(app)], ['contribute/', staticPolicy(app)], ['articles/', staticPolicy(app)], ['feed.xml', staticPolicy(app)]]) {
      const headers = (await page.goto(server.url + path))!.headers();
      assert.equal(headers['content-security-policy'], policy, path);
      assert.equal(headers['x-content-type-options'], 'nosniff', path);
      assert.equal(headers['referrer-policy'], 'no-referrer', path);
    }
    // The feed is well-formed Atom.
    const feed = await (await page.goto(server.url + 'feed.xml'))!.text();
    await page.goto('about:blank');
    const parsed = await page.evaluate((text) => {
      const doc = new DOMParser().parseFromString(text, 'application/xml');
      return { error: doc.querySelector('parsererror')?.textContent ?? null, root: doc.documentElement.namespaceURI, entries: doc.querySelectorAll('entry').length };
    }, feed);
    assert.deepEqual(parsed, { error: null, root: 'http://www.w3.org/2005/Atom', entries: feed.split('<entry>').length - 1 });
    assert.equal((await page.goto(server.url + 'no-such-page/'))!.status(), 404);
    assert.equal((await page.goto(server.url + '_headers'))!.status(), 404);
    const redirected = (await page.goto(server.url + 'progress'))!;
    assert.equal(new URL(redirected.url()).pathname, '/progress/');
    await context.close();
  });

  test('the home, progress, claims, contribute and articles pages load without errors and link to each other', async () => {
    const context = await browser.newContext();
    for (const path of ['', 'machines/', 'progress/', 'claims/dos-pc/', 'contribute/', 'articles/']) {
      const { page, response, errors } = await visit(context, path);
      assert.equal(response.status(), 200, path);
      assert.deepEqual(errors, [], path);
      const links = await page.$$eval('.nav a', (as) => as.map((a) => a.getAttribute('href')));
      assert.deepEqual(links, ['/', '/play/', '/progress/', '/contribute/', '/articles/', 'https://github.com/rdhelms/ugm'], path);
      assert.equal(await page.$$eval('script', (s) => s.length), path === 'progress/' ? 1 : 0, path);
    }
    await context.close();
  });

  test('the home page starts a game with one press, and its links into the library come to the parts of it that they name', async () => {
    const context = await browser.newContext({ ...devices['iPhone 13'] });
    const { page, errors } = await visit(context, '');
    const game = page.locator('.now-games a').first();
    const name = await game.locator('h3').textContent();
    await game.click();
    await page.waitForSelector('#player:not([hidden])');
    assert.equal(await page.textContent('#name'), name);
    await page.waitForSelector('#run[aria-pressed="true"]');
    assert.deepEqual(errors, []);
    await page.close();
    const home = (await visit(context, '')).page;
    const parts = await home.$$eval('main a[href^="/play/#"]', (as) => [...new Set(as.map((a) => (a as HTMLAnchorElement).hash))]);
    assert.ok(parts.length > 0);
    for (const hash of parts) {
      const library = (await visit(context, `play/${hash}`)).page;
      await library.waitForSelector(`#library:not([hidden]) ${hash}`);
      // At the top of what the page shows below its navigation bar, or, near the page's end, as high as the page scrolls.
      await library.waitForFunction((h) => {
        const under = document.querySelector(h)!.getBoundingClientRect().top - document.querySelector('.nav')!.getBoundingClientRect().bottom;
        return under >= 0 && under < innerHeight / 2;
      }, hash);
      await library.close();
    }
    await context.close();
  });

  test('each machine\'s page draws it, opens a part when the drawing\'s box is selected, and fits a phone', async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const home = await visit(context, '');
    assert.ok(await home.page.isVisible('.ugm-drawing svg.dg-across'));
    for (const m of machines()) {
      const { page, response, errors } = await visit(context, `machines/${m.name}/`);
      assert.equal(response.status(), 200, m.name);
      assert.deepEqual(errors, [], m.name);
      assert.equal(await page.$$eval('script', (x) => x.length), 0, m.name);
      assert.ok(await page.isVisible('.dg-frame svg.dg-across'), m.name);
      assert.ok(!(await page.isVisible('.dg-frame svg.dg-down')), m.name);
    }
    const { page } = await visit(context, 'machines/nes/');
    assert.ok(!(await page.isVisible('#part-cpu svg.dg-across')));
    await page.click('.dg-frame svg.dg-across a[href="#part-cpu"]');
    await page.waitForSelector('#part-cpu svg.dg-across', { state: 'visible' });
    // Its parts' boxes open them, and the part that holds them stays open.
    await page.click('#part-cpu svg.dg-across a[href="#part-cpu-sound"]');
    await page.waitForSelector('#part-cpu-sound svg.dg-across', { state: 'visible' });
    assert.ok(await page.isVisible('#part-cpu > .part-body'));
    await page.click('#part-cpu-sound .part-close a');
    await page.waitForSelector('#part-cpu-sound svg.dg-across', { state: 'hidden' });
    await context.close();
    const phone = await browser.newContext({ ...devices['iPhone 13'], colorScheme: 'dark' });
    for (const path of ['', 'machines/nes/', 'machines/zmachine/']) {
      const { page: p } = await visit(phone, path);
      const fit = await p.evaluate(() => ({ wide: document.documentElement.scrollWidth, view: innerWidth }));
      assert.ok(fit.wide <= fit.view, `${path}: ${fit.wide} > ${fit.view}`);
      assert.ok(await p.isVisible('svg.dg-down'), path);
      assert.ok(!(await p.isVisible('svg.dg-across')), path);
    }
    await phone.close();
  });

  test('in Play, the machine\'s drawing lights the parts whose state changes while it runs', async () => {
    const context = await browser.newContext();
    const page = await openApp(context, '?machine=glide');
    await openPanel(page, '#drawing-panel');
    await page.waitForSelector('#drawing svg.dg-across [data-path="video"].dg-live');
    await pause(page);
    await page.waitForFunction(() => document.querySelectorAll('#drawing .dg-live').length === 0);
    await context.close();
  });

  test('on a phone, every filter of the progress grid is in sight: the chips wrap, and none runs off the screen', async () => {
    const context = await browser.newContext({ viewport: { width: 375, height: 740 }, isMobile: true, hasTouch: true });
    const { page } = await visit(context, 'progress/');
    await page.waitForSelector('.toggle-chip');
    const chips = await page.$$eval('.toggle-chip', (cs) => cs.map((c) => [c.textContent, c.getBoundingClientRect().left, c.getBoundingClientRect().right]));
    assert.ok(chips.length > 5);
    for (const [name, left, right] of chips) assert.ok((left as number) >= 0 && (right as number) <= 375, `${name} is at ${left}-${right}`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375);
    await context.close();
  });

  test('the progress grid names every tile, finds a game by search, keeps the search in its address, offers what the game needs, and leads from a machine\'s panel to its parts\' tiles and from the map of the grid to a tile', async () => {
    const context = await browser.newContext();
    const { page, errors } = await visit(context, 'progress/');
    await page.fill('#atlas-q', 'super mario bros 3');
    await page.waitForURL(/\?q=super\+mario\+bros\+3$/);
    const shown = await page.$$eval('button.g', (bs) => bs.filter((b) => (b as HTMLElement).offsetParent !== null).map((b) => b.textContent));
    assert.deepEqual(shown, ['Super Mario Bros. 3']);
    await page.click('button.g:visible');
    const actions = await page.$$eval('#atlas-detail .detail-actions a', (as) => as.map((a) => a.getAttribute('href') ?? ''));
    assert.ok(actions.some((h) => h.startsWith('/play/?machine=nes&report=')), actions.join(' '));
    assert.ok(actions.some((h) => h.startsWith('https://github.com/rdhelms/ugm/issues/new?template=game-report.yml')), actions.join(' '));
    await page.keyboard.press('Escape');
    assert.equal(await page.isVisible('#atlas-detail'), false);
    // The address restores the search.
    await page.reload();
    assert.equal(await page.inputValue('#atlas-q'), 'super mario bros 3');
    await page.fill('#atlas-q', '');
    // Every tile, of a machine or of a game, is shown with its name.
    const unnamed = await page.$$eval('#atlas button.mt, #atlas button.g', (bs) => bs.filter((b) => (b as HTMLElement).offsetParent === null || !(b.textContent ?? '').trim()).length);
    assert.equal(unnamed, 0);
    // A machine's panel names its parts, and a part's chip leads to the part's tile, even when the filters hide it.
    await page.click('.toggle-chip[data-kind="console"]');
    await page.click('#grid-nes button.mt');
    await page.locator('#atlas-detail a.part-chip').first().click();
    assert.equal(await page.isVisible('#grid-mos6502 button.mt'), true);
    assert.equal(await page.textContent('#detail-name'), await page.textContent('#grid-mos6502 .mt-name'));
    await page.keyboard.press('Escape');
    // Selecting a machine's square on the map of the whole grid shows its tile and opens its panel.
    await page.goto(page.url().replace(/[?#].*$/, ''));
    const at = await page.evaluate(() => {
      const tiles = [...document.querySelectorAll('#atlas button.mt, #atlas button.g')];
      const i = tiles.indexOf(document.querySelector('#grid-nes button.mt')!);
      const width = document.getElementById('minimap')!.clientWidth;
      const pitch = width < 480 ? 4 : 6; // as web/progress.ts draws it
      const columns = Math.floor((width + 1) / pitch);
      return { x: (i % columns) * pitch + 1, y: Math.floor(i / columns) * pitch + 1 };
    });
    await page.click('.minimap-canvas', { position: at });
    assert.equal(await page.textContent('#detail-name'), await page.textContent('#grid-nes .mt-name'));
    // An address that names a tile opens its panel.
    await page.goto(new URL('#grid-nes', page.url().replace(/[?#].*$/, '')).href);
    await page.reload();
    await page.waitForSelector('#atlas-detail:not([hidden])');
    assert.equal(await page.textContent('#detail-name'), await page.textContent('#grid-nes .mt-name'));
    assert.deepEqual(errors, []);
    await context.close();
  });

  test('the pages of the site fit the narrowest phone: nothing, not even text, reaches past the screen\'s edge', async () => {
    const phone = await browser.newContext({ ...devices['iPhone SE'] });
    for (const path of ['', 'machines/', 'progress/', 'claims/dos-pc/', 'contribute/', 'articles/', 'machines/nes/']) {
      const { page, errors } = await visit(phone, path);
      // An element, or the text inside it, that reaches past the right edge or before the left, outside a scroller
      // (whose content may be wider than the screen by design) and outside a fixed panel.
      const out = await page.evaluate(() => {
        const W = innerWidth;
        const scrolls = (el: Element) => { for (let e = el.parentElement; e; e = e.parentElement) if (/(auto|scroll)/.test(getComputedStyle(e).overflowX)) return true; return false; };
        const found: string[] = [];
        for (const el of document.querySelectorAll('body *')) {
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0 || scrolls(el) || el.closest('[hidden]')) continue;
          if (getComputedStyle(el).position === 'fixed' || el.closest('.atlas-detail')) continue;
          const overflow = getComputedStyle(el).overflowX === 'visible' && !(el instanceof SVGElement) ? el.scrollWidth - el.clientWidth : 0;
          if (r.left < -1 || r.right + Math.max(0, overflow) > W + 1) found.push(`${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}.${[...el.classList].join('.')}`);
        }
        // A heading or a paragraph never scrolls sideways: its text wraps.
        for (const el of document.querySelectorAll('h1, h2, h3, h4, p')) if (el.scrollWidth > el.clientWidth + 1 && !el.closest('[hidden]')) found.push(`text of ${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}`);
        return found.slice(0, 10);
      });
      assert.deepEqual(out, [], path);
      assert.deepEqual(errors, [], path);
      await page.close();
    }
    await phone.close();
  });

  test('every claim of every machine is on its claims page, with its result, and the progress grid\'s panel of its tile leads there', async () => {
    const context = await browser.newContext();
    const claiming = machines().filter((m) => m.claims.length > 0);
    assert.ok(claiming.length > 0);
    // Each directory's claims page shows every one of its claims, with its statement and result.
    for (const m of claiming) {
      const { page } = await visit(context, `claims/${m.name}/`);
      const items = await page.evaluate(() => [...document.querySelectorAll('.claim-list > li')].map((li) => [li.querySelector('.claim-statement')!.textContent, li.querySelector('.claim-result .num')!.textContent]));
      assert.deepEqual(items, m.claims.map((c) => [c.statement, `${c.expect.passing}/${c.expect.total} ${c.expect.unit}s pass`]), m.name);
      await page.close();
    }
    // A tile's panel leads to its claims page.
    const { page } = await visit(context, 'progress/');
    const linked = await page.evaluate(() => [...document.querySelectorAll('#atlas .mc > .claims .claims-more a')].map((a) => (a as HTMLAnchorElement).pathname));
    const first = claiming.find((m) => linked.includes(`/claims/${m.name}/`))!;
    assert.ok(first, 'no tile links to a claims page');
    const opened = (await visit(context, `progress/#grid-${first.name}`)).page;
    await opened.waitForSelector('#atlas-detail:not([hidden]) .claims .claims-more a');
    assert.equal(await opened.getAttribute('#atlas-detail .claims .claims-more a', 'href'), `/claims/${first.name}/`);
    await context.close();
  });

  test('each tool of the player is where it is used: speed with the run controls, tier and Step with the state, and what the claims show under the name', async () => {
    const context = await browser.newContext();
    const page = await openApp(context, '?machine=sparkfall');
    for (const id of ['#run', '#pause', '#speed', '#reset', '#snapshot', '#views', '#tested']) assert.equal(await page.isVisible(id), true, id);
    assert.equal(await page.textContent('#tested'), 'Made in UGM.');
    for (const id of ['#tier', '#run-with', '#step', '#step-frame', '#status']) assert.equal(await page.isVisible(id), false, id);
    await openState(page);
    for (const id of ['#tier', '#run-with', '#step', '#step-frame', '#status']) assert.equal(await page.isVisible(id), true, id);
    // A description with claims says what they compare it with, and where the person looks inside, how many of them state
    // their full total; both link to its claims page, which says whether each is checked at the site's commit.
    const tested = machines().find((m) => !m.original && m.claims.length > 1)!;
    const claims = await openApp(context, `?machine=${tested.name}`);
    assert.match((await claims.textContent('#tested'))!, /^Compared (only )?with .+\. Test results$/);
    await claims.click('#views [data-view="inside"]');
    assert.equal(await claims.isVisible('#accuracy'), true);
    assert.match((await claims.textContent('#accuracy'))!, new RegExp(`^${tested.claims.length} claims, (all|\\d+) at their full total(:|,) .*compared with .+\\. Test results$`));
    for (const id of ['#tested', '#accuracy']) assert.equal(await claims.getAttribute(`${id} a`, 'href'), `/claims/${tested.name}/`);
    // A description without a video output opens with its state shown.
    const inspected = machines().find((m) => m.shelf === 'inspect')!;
    const part = await openApp(context, `?machine=${inspected.name}`);
    assert.equal(await part.isVisible('#step'), true);
    // A description that the person opens from a file has no line.
    await part.setInputFiles('#file', { name: 'one.ugm', mimeType: 'text/plain', buffer: Buffer.from('component one { reg r: u1; }') });
    await part.waitForFunction(() => document.getElementById('tested')!.hidden);
    await context.close();
  });

  test('a machine that needs content the person supplies says so, and starts again with the file chosen there', async () => {
    const context = await browser.newContext();
    const page = await openApp(context, '?machine=chip8');
    await page.waitForSelector('#needs:not([hidden])');
    const file = join(scratch, 'jump.ch8');
    writeFileSync(file, Uint8Array.from([0x12, 0x00])); // 1200: jump to 0x200, for ever
    await page.setInputFiles('#needs input[type="file"]', file);
    await page.waitForSelector('#needs[hidden]', { state: 'attached' });
    await page.waitForSelector('#content td:text("jump.ch8, 2 bytes")', { state: 'attached' });
    await context.close();
  });

  test('the library puts each description on the shelf that listing.ts gives it', async () => {
    const context = await browser.newContext();
    const { page } = await visit(context, 'play/');
    await page.waitForSelector('#library:not([hidden]) .card');
    const shelves = await page.$$eval('.shelf', (ss) => ss.map((s) => [s.querySelector('h2')!.textContent, [...s.querySelectorAll('.card h3')].map((h) => h.textContent)]));
    const listed = machines();
    const titles = { ready: 'Ready to play', supply: 'Bring your own game', inspect: 'Without a screen' } as const;
    // What plays at once comes first, the games that UGM serves among it (setup.ts, `games`), each once; then the games that their owners let anyone download (setup.ts, `offered`), each a link to
    // the owners' page; then the templates (listing.ts `About.starts`) together under Make a game;
    // then the other shelves.
    const onShelf = (k: keyof typeof titles) => [titles[k], listed.filter((m) => m.shelf === k && m.about.starts.length === 0).map((m) => m.about.name).sort()] as [string, string[]];
    const offered: [string, string[]] = ['Free to download', listed.flatMap((m) => m.setups?.offered ?? []).map((g) => g.name)];
    const served = [...new Set(listed.flatMap((m) => m.setups?.games ?? []).map((g) => g.name))];
    const ready: [string, string[]] = [titles.ready, [...onShelf('ready')[1], ...served].sort()];
    for (const s of shelves) if ((Object.values(titles) as string[]).includes(s[0] as string)) (s[1] as string[]).sort();
    const expected = [ready, offered, ['Make a game', [...listed].sort((a, b) => b.about.starts.length - a.about.starts.length).flatMap((m) => m.about.starts.map((s) => s.name))],
      ...(['supply', 'inspect'] as const).map(onShelf)].filter(([, names]) => names.length > 0);
    assert.deepEqual(shelves, expected);
    // A game of each machine comes before the second of any. The first cards are in sight, and a press shows the rest.
    const cards = page.locator('.shelf').first().locator('li');
    const kickers = await cards.locator('.kicker').allTextContents();
    const different = new Set(kickers).size;
    assert.equal(new Set(kickers.slice(0, different)).size, different, kickers.join(', '));
    const inSight = async () => (await cards.evaluateAll((ls) => ls.map((l) => (l as HTMLElement).checkVisibility()))).filter((v) => v).length;
    assert.ok(await inSight() < kickers.length);
    await page.click(`button:text-is("Show all ${kickers.length}")`);
    assert.equal(await inSight(), kickers.length);
    // What the shelves name of a game's genres and players is what its setups.json or about.json says of it (genres.ts).
    const says = await cards.evaluateAll((ls) => ls.map((l) => [l.querySelector('h3')!.textContent!, l.querySelector('.card-meta')?.textContent ?? null]));
    const plays = readyToPlay(listings(machines())).map((r) => [(r.game ?? r.machine.about).name, playedOf(r) && playedWords(playedOf(r)!)]);
    assert.deepEqual(says, plays);
    // Each game's picture that the site has is shown whole, in its shape.
    const { pictures } = await import(pathToFileURL(join(dist, 'play/pictures/index.js')).href) as { pictures: Record<string, { width: number; height: number }> };
    for (const img of await page.$$('.shelf img.card-picture')) {
      await img.scrollIntoViewIfNeeded();
      const src = (await img.getAttribute('src'))!;
      const { width, height } = pictures[src];
      const shown = await img.evaluate(async (i: HTMLImageElement) => { await i.decode(); const b = i.getBoundingClientRect(), f = i.parentElement!.getBoundingClientRect(); return { ratio: b.width / b.height, inside: b.width <= f.width + 1 && b.height <= f.height + 1 }; });
      assert.ok(Math.abs(shown.ratio / (width / height) - 1) < 0.02 && shown.inside, `${src}: ${JSON.stringify(shown)} for ${width} x ${height}`);
    }
    // A search leaves the cards that hold its words, on whatever shelf, and says when there is none.
    await page.fill('#search', 'zork ii');
    assert.deepEqual(await page.locator('.shelf li:visible h3').allTextContents(), ['Zork II', 'Zork III', 'Z-machine']);
    await page.fill('#search', 'no game has this name');
    assert.equal(await page.isVisible('#search-none'), true);
    assert.equal(await page.locator('.shelf:visible').count(), 0);
    await page.fill('#search', '');
    assert.deepEqual(await page.$$eval('.card[target="_blank"]', (cs) => cs.map((c) => (c as HTMLAnchorElement).href)), listed.flatMap((m) => m.setups?.offered ?? []).map((g) => g.from));
    // In the first view of a phone, a game to play is in sight.
    const phone = await browser.newContext({ viewport: { width: 375, height: 740 }, isMobile: true, hasTouch: true });
    const small = (await visit(phone, 'play/')).page;
    await small.waitForSelector('#library:not([hidden]) .card');
    const first = await small.$eval('.shelf .card', (c) => [c.closest('.shelf')!.querySelector('h2')!.textContent, c.getBoundingClientRect().top]);
    assert.equal(first[0], 'Ready to play');
    assert.ok((first[1] as number) < 740, `the first card starts at ${first[1]}px`);
    await phone.close();
    await context.close();
  });

  test('the library shows the games of one genre, or those for more than one player; leaving a game comes back to the card that it was started from; and a game leads to others like it', async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const { page: home, errors: homeErrors } = await visit(context, '');
    const games = readyToPlay(listings(machines()));
    const fits = (c: Choice) => games.filter((r) => choicesOf(playedOf(r)).includes(c)).map((r) => (r.game ?? r.machine.about).name);
    const shown = (page: Page) => page.locator('#ready li:visible h3').allTextContents();
    // The home page leads to each of them, with how many there are.
    const links = await home.$$eval('.choices a', (as) => as.map((a) => [a.getAttribute('href')!, a.querySelector('.chip-n')!.textContent!]));
    assert.deepEqual(links, choicesAmong(games.map(playedOf)).map(({ choice, n }) => [`/play/?ready=${choice}#ready`, String(n)]));
    await home.click('.choices a[href*="players"]');
    await home.waitForSelector('#library:not([hidden]) #ready .card:visible');
    assert.deepEqual(await shown(home), fits('players'));
    // Back from a game comes to where the person had scrolled to, below Your games, which now holds the game, and not to the part
    // of the page that the address names.
    await home.waitForFunction(() => scrollY > 0);
    await home.evaluate(() => scrollBy({ top: 150, behavior: 'instant' }));
    const card = home.locator('#ready li:visible a.card').first();
    const y = async () => (await card.boundingBox())!.y;
    const was = await y();
    await card.dispatchEvent('click');
    await ready(home);
    await home.goBack();
    await home.waitForFunction(() => document.body?.dataset.view === 'library' && scrollY > 0);
    assert.ok(Math.abs(await y() - was) < 8, `the card is at ${await y()}px, and was at ${was}px`);
    assert.deepEqual(homeErrors, []);

    const { page, errors } = await visit(context, 'play/');
    await page.waitForSelector('#library:not([hidden]) .card');
    await page.click('#ready .kinds button[data-kind="action"]');
    assert.equal(new URL(page.url()).search, '?ready=action');
    const action = fits('action');
    assert.deepEqual(await shown(page), action.slice(0, 24), 'the first of them');
    assert.equal(await page.getAttribute('#ready .kinds button[data-kind="action"]', 'aria-pressed'), 'true');
    await page.click(`#ready button:text-is("Show all ${action.length}")`);
    assert.deepEqual(await shown(page), action);
    // The last one: it is far below the top, and among the cards that had to be asked for.
    const last = page.locator('#ready li:visible a.card').last();
    const href = (await last.getAttribute('href'))!;
    await last.scrollIntoViewIfNeeded();
    const top = () => page.$eval(`#ready a.card[href="${href}"]`, (a) => a.getBoundingClientRect().top);
    const at = async (before: number) => {
      await page.waitForFunction(() => document.body?.dataset.view === 'library' && scrollY > 0);
      assert.equal(new URL(page.url()).search, '?ready=action');
      assert.deepEqual(await shown(page), action);
      assert.ok(Math.abs(await top() - before) < 8, `the card is at ${await top()}px, and was at ${before}px`); // a card under the mouse is raised a little
    };
    const before = await top();
    // Not by the mouse: while the card under it still rises, Playwright scrolls the page before it clicks.
    await last.dispatchEvent('click');
    await ready(page);
    // The games below its panels are the ones after it in the library.
    await page.waitForSelector('#alike:not([hidden]) .card');
    assert.deepEqual(await page.locator('#alike h3').allTextContents(), action.slice(0, 4));
    assert.equal(await page.getAttribute('#alike-all', 'href'), '?ready=action#ready');
    await page.goBack();
    await at(before);
    await page.goForward();
    await ready(page);
    await page.click('a.back');
    await at(before);
    // From one game to the next; and a visit that comes from elsewhere starts at the top, with all games.
    await page.click(`#ready a.card[href="${href}"]`);
    await ready(page);
    await page.waitForSelector('#alike:not([hidden]) .card');
    await page.click('#alike .card');
    await page.waitForFunction((n) => document.getElementById('name')?.textContent === n, action[0]);
    await page.goto(new URL('/play/', page.url()).href);
    await page.waitForSelector('#library:not([hidden]) .card');
    assert.equal(await page.evaluate(() => scrollY), 0);
    assert.equal((await shown(page)).length, 24);
    // An address that names no kind of the shelf shows all.
    await page.goto(new URL('/play/?ready=other', page.url()).href);
    await page.waitForSelector('#library:not([hidden]) .card');
    assert.equal((await shown(page)).length, 24);
    assert.deepEqual(errors, []);
    await context.close();
  });

  test('the library shows one kind of machine at a time, and a search finds the machine that a game was made for, or says that UGM does not have it yet; going back from a machine comes back to both', async () => {
    const context = await browser.newContext();
    const { page, errors } = await visit(context, 'play/');
    await page.waitForSelector('#library:not([hidden]) .card');
    const { machines: entries } = readCatalog();
    const listed = machines().filter((m) => m.shelf === 'supply');
    const ofKind = (kind: string) => listed.filter((m) => entries.find((e) => e.id === m.name)!.kind === kind).map((m) => m.about.name).sort();
    const tiles = async (shelf: string) => (await page.locator(`#${shelf} .tile:visible h3`).allTextContents()).sort();
    // The link to the shelf brings it into sight.
    await page.click('#shelf-links a[href="#supply"]');
    await page.waitForFunction(() => { const { top } = document.querySelector('#supply h2')!.getBoundingClientRect(); return top >= 52 && top < innerHeight; });
    assert.deepEqual(await tiles('supply'), ofKind('console'));
    await page.click('#supply .kinds button[data-kind="handheld"]');
    assert.deepEqual(await page.$$eval('#supply .kinds button[aria-pressed="true"]', (bs) => bs.map((b) => (b as HTMLElement).dataset.kind)), ['handheld']);
    assert.deepEqual(await tiles('supply'), ofKind('handheld'));
    // Each names the first games that the catalog lists for it.
    const titles = (id: string) => entries.find((e) => e.id === id)!.games.map((g) => g.title);
    const line = (id: string) => page.locator(`.tile[href="?machine=${id}"] .card-about`);
    assert.equal(await line('dmg').textContent(), titles('dmg').slice(0, 3).join(', '));
    // The catalog's games arrive when the person turns to the search. What it finds is of every kind.
    const asked: string[] = [];
    page.on('request', (r) => asked.push(new URL(r.url()).pathname));
    await page.fill('#search', 'mario golf');
    await page.waitForFunction(() => document.querySelector('.found') !== null);
    assert.equal(asked.filter((p) => p.endsWith('/play/catalog.js')).length, 1);
    const golf = (yes: boolean) => entries.filter((e) => listed.some((m) => m.name === e.id) === yes && e.games.some((g) => /mario golf/i.test(g.title)));
    assert.ok(golf(true).length > 0);
    assert.deepEqual(await tiles('supply'), golf(true).map((e) => e.name).sort());
    for (const e of golf(true)) assert.equal(await line(e.id).textContent(), e.games.map((g) => g.title).filter((t) => /mario golf/i.test(t)).join(', '));
    assert.equal(await page.isVisible('#open-game'), false);
    // Back from the machine, the search and what it found are there again; without the search, the chosen kind.
    await page.click(`#supply .tile[href="?machine=${golf(true)[0].id}"]`);
    await page.waitForSelector('#player:not([hidden]) #needs:not([hidden])');
    await page.goBack();
    await page.waitForFunction(() => document.querySelector('#library:not([hidden]) .found') !== null);
    assert.equal(await page.inputValue('#search'), 'mario golf');
    assert.deepEqual(await tiles('supply'), golf(true).map((e) => e.name).sort());
    await page.fill('#search', '');
    assert.deepEqual(await tiles('supply'), ofKind('handheld'));
    assert.equal(new URL(page.url()).search, '?supply=handheld');
    assert.equal(await line('dmg').textContent(), titles('dmg').slice(0, 3).join(', '));
    // What the catalog lists and no directory describes is shown by a search alone, and leads to what it needs.
    const missing = entries.find((e) => !machines().some((m) => m.name === e.id) && e.kind === 'console' && e.games.length > 0)!;
    assert.equal(await page.isVisible('#not-in-ugm-yet'), false);
    await page.fill('#search', missing.name);
    assert.ok((await tiles('not-in-ugm-yet')).includes(missing.name));
    await page.click(`#not-in-ugm-yet .tile:has(h3:text-is("${missing.name}"))`);
    await page.waitForURL(/\/progress\/\?q=/);
    assert.ok(await page.isVisible(`#grid-${missing.id}`));
    // Where nothing is found, the person can still open their file, which UGM knows by what it holds.
    await page.goto(`${server.url}play/?q=no+game+has+this+name`);
    await page.waitForSelector('#search-none:not([hidden]) label[for="file"]');
    assert.deepEqual(errors, []);
    await context.close();
  });

  test('on a phone, setting up the PC fits the screen, and asks for the person\'s folder before it tells what UGM provides', async () => {
    const context = await browser.newContext({ viewport: { width: 375, height: 740 }, isMobile: true, hasTouch: true });
    const { page } = await visit(context, 'play/?machine=ibmpc');
    await page.waitForSelector('#needs:not([hidden]) input[type="file"]', { state: 'attached' });
    assert.deepEqual(await page.locator('#needs label.button').allTextContents(), ['Open its folder…', 'Open its .zip or .lzh…']);
    await page.waitForSelector('#setup .setup-folder');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375, 'nothing is wider than the screen');
    // Where each part is in the page, all read at one moment.
    const [folder, start, details] = await page.evaluate(() => ['#setup .setup-folder', '#setup-start', '#setup .setup-details']
      .map((sel) => document.querySelector(sel)!.getBoundingClientRect().top + scrollY));
    assert.ok(folder < start, `the folder at ${folder}, Start at ${start}`);
    assert.ok(start < details, `Start at ${start}, what UGM provides at ${details}`);
    // What UGM provides is named, and its licences and sources are one tap away.
    assert.equal(await page.$eval('#setup .setup-details', (d) => (d as HTMLDetailsElement).open), false);
    assert.match((await page.textContent('#setup .setup-details > summary'))!, /^What UGM provides with this page: GLaBIOS 0\.4\.2.*FreeDOS 1\.4.*with their licences and sources$/);
    await page.click('#setup .setup-details > summary');
    assert.equal(await page.isVisible('#setup li[data-served="glabios"]'), true);
    await context.close();
  });

  test('the library shows a card for every description in machines/, or for each game to start from that one has, and a card opens its description', async () => {
    const context = await browser.newContext();
    const { page, errors } = await visit(context, 'play/');
    await page.waitForSelector('#library:not([hidden]) .card');
    const listed = machines();
    const cards = await page.$$eval('.card:not([target]) h3', (hs) => hs.map((h) => h.textContent));
    const served = new Set(listed.flatMap((m) => m.setups?.games ?? []).map((g) => g.name));
    assert.deepEqual([...cards].sort(), [...listed.flatMap((m) => (m.about.starts.length > 0 ? m.about.starts : [m.about]).map((x) => x.name)), ...served].sort());
    assert.equal(await page.locator('.kicker.original').count(), listed.filter((m) => m.original).reduce((n, m) => n + Math.max(1, m.about.starts.length), 0));
    await page.fill('#search', 'square');
    await page.click('.card:has(h3:text-is("Square"))');
    await ready(page);
    assert.equal(await page.isHidden('#library'), true);
    assert.match((await page.textContent('#run-with'))!, /^root square · /);
    assert.deepEqual(errors, []);
    await context.close();
  });
});

// The IBM PC's setups in the page, and the same machines in Node.

// Writes a folder's files under the scratch directory, and returns the folder's path.
const writeFolder = (name: string, files: FolderFile[]): string => {
  const dir = join(scratch, name);
  for (const f of files) {
    mkdirSync(dirname(join(dir, f.path)), { recursive: true });
    writeFileSync(join(dir, f.path), f.bytes);
  }
  return dir;
};

// The setups of machines/ibmpc/setups.json, as the build makes them.
const ibmpcSetups = () => machines().find((m) => m.name === 'ibmpc')!.setups!;

// Opens the IBM PC, chooses the setup, opens the folder, gives the command, and starts the machine paused at its
// first tick: UGM serves the BIOS and DOS, so the folder is all that the person supplies. Returns the page.
async function setUp(context: BrowserContext, folder: string, files: FolderFile[], command: string, setup = 'A DOS game') {
  const page = await openApp(context, '?machine=ibmpc');
  assert.equal(await page.isVisible('#setup-panel'), true);
  assert.equal(await page.textContent('#needs .needs-title'), 'Open a DOS game of your own');
  if (setup !== (await page.inputValue('#setup-choice'))) {
    // The setup's machine opens, with its own setup panel.
    await page.evaluate(() => delete document.body.dataset.ready);
    await page.selectOption('#setup-choice', setup);
    await ready(page);
    await page.waitForFunction((x) => (document.getElementById('setup-choice') as HTMLSelectElement | null)?.value === x, setup);
  }
  assert.equal(await page.locator('input[data-setup-file]').count(), 0, 'the setup asks the person for no file');
  for (const id of ['glabios', 'freedos']) await page.waitForSelector(`#setup li[data-served="${id}"][data-kept="true"]`, { state: 'attached' });
  await page.setInputFiles('input[data-setup-folder]', writeFolder(folder, files));
  await page.waitForFunction((f) => document.getElementById('setup-folder')!.textContent!.startsWith(`${f}: `), folder);
  await page.fill('#setup-command', command);
  await pause(page);
  // Start makes the disks, then opens the machine again; it is ready once it has opened again.
  await page.evaluate(() => delete document.body.dataset.ready);
  await page.click('#setup-start');
  await ready(page);
  assert.equal(await tickOf(page), 0);
  return page;
}

// The same machine in Node, from the content that the setup makes with the same files, folder and command.
async function nodeSession(files: FolderFile[], command: string, name = 'A DOS game'): Promise<Session> {
  const setups = ibmpcSetups();
  const setup = setups.setups.find((x) => x.name === name)!;
  const s = new Session(machineDesign(rootWith(setup, setup.roots[0]), 'ibmpc'), compiled);
  const made = await makeStorages(setups, setup, () => null, async (id) => servedMedium(setups, id), files, command, Object.fromEntries(s.info.media.map((m) => [m.name, m.bytes])));
  for (const [name, bytes] of Object.entries(made)) s.load(name, bytes);
  return s;
}

// Steps the page's machine `ticks` ticks (a part of a tick runs as a whole one, as Session.run runs it). The worker
// runs a step in turns, reporting its tick after each, so the page waits while the tick goes on rising to the target.
const step = async (page: Page, ticks: number) => {
  const target = (await tickOf(page)) + Math.ceil(ticks);
  await openState(page);
  await page.fill('#step-ticks', String(target - (await tickOf(page))));
  await page.click('#step');
  for (let at = await tickOf(page); at < target; at = await tickOf(page)) {
    await page.waitForFunction((t) => Number(document.getElementById('status')!.dataset.tick) > t, at, { polling: 100 });
  }
  assert.equal(await tickOf(page), target);
};


// A DOS program in the IBM PC XT through the setup "A DOS game" (machines/ibmpc/setups.json): the person supplies the
// files the setup names and opens a folder, and the page makes the disks and runs the machine. GLaBIOS and FreeDOS
// are fetched from their publishers at test time, as the Node checks fetch them; the page sends nothing anywhere.
describe('a DOS game, set up in the page from a folder a person opens, with the BIOS and DOS that UGM serves', () => {
  beforeEach(start);

  test('a program in a folder runs as it runs in Node, with no file supplied but the folder: it draws in 320 x 200 graphics, and the speaker sounds through the page', async () => {
    const context = await browser.newContext();
    await context.addInitScript(() => {
      const w = window as unknown as { taps: AnalyserNode[] };
      w.taps = [];
      const connect = AudioNode.prototype.connect as (this: AudioNode, ...a: unknown[]) => unknown;
      AudioNode.prototype.connect = function (this: AudioNode, ...args: unknown[]) {
        if (args[0] instanceof AudioDestinationNode) {
          const analyser = this.context.createAnalyser();
          connect.call(this, analyser);
          w.taps.push(analyser);
        }
        return connect.apply(this, args);
      } as typeof AudioNode.prototype.connect;
    });
    const page = await setUp(context, 'tone', toneFolder(), 'TONE');
    assert.match((await page.textContent('#setup-folder'))!, /^tone: 2 files; left out, as DOS cannot name them: Read me first\.txt\.$/);
    // The panel shows what UGM serves for the setup: each medium that it uses, and each of its parts with links to its
    // licence and its source, all on this site; no other.
    const setups = ibmpcSetups();
    const setup = setups.setups.find((x) => x.name === 'A DOS game')!;
    const used = new Set(Object.values(setup.storages).flatMap((st) => [...(st.served === null ? [] : [st.served]), ...Object.values(st.writeMedia)]));
    assert.deepEqual(await page.$$eval('#setup li[data-served]', (li) => li.map((x) => (x as HTMLElement).dataset.served!).sort()), [...used].sort());
    for (const [id, served] of Object.entries(setups.served).filter(([id]) => used.has(id))) {
      const hrefs = await page.$$eval(`#setup li[data-served="${id}"] a`, (as) => as.map((a) => a.getAttribute('href')));
      const want = [served.file, ...served.parts.flatMap((p) => [...p.licenceFiles, ...p.source])].map((f) => `${served.dir}/${f.path}`);
      assert.deepEqual([...new Set(hrefs)].sort(), [...new Set(want)].sort(), id);
      const text = (await page.textContent(`#setup li[data-served="${id}"]`))!;
      for (const p of served.parts) assert.ok(text.includes(p.notice), `${id}: ${p.name}`);
    }
    const ticks = 4772727 * TONE_SECONDS;
    await step(page, ticks);
    const { hash, values } = await stateAt(page, ticks);
    assert.equal(values.get('card.video.mode'), 0x2An, 'the CGA shows 320 x 200 graphics');
    const s = await nodeSession(toneFolder(), 'TONE');
    s.run(ticks);
    assert.equal(hash, s.hash(), 'the page\'s machine is in the state that Node\'s is in');
    await page.click('#run');
    await page.waitForFunction(() => (window as unknown as { taps: AnalyserNode[] }).taps.some((a) => {
      const data = new Float32Array(a.fftSize);
      a.getFloatTimeDomainData(data);
      return data.some((x) => Math.abs(x) > 0.2);
    }), undefined, { timeout: 30_000 });
    // The setup and the person's files are kept: the page opened again needs nothing more.
    const again = await openApp(context, new URL(page.url()).search);
    assert.equal(await again.isVisible('#needs'), false);
    assert.equal(await again.getAttribute('#setup-start', 'disabled'), null);
    await context.close();
  });

  // The PC with an 80486DX (machines/dos-pc), which opens set up to play: the person opens a .zip of a game's files in
  // place of a folder, and the page makes drive C from them, bootable by the FreeDOS that UGM serves, as Node makes it
  // from the same files (makeStorages, zipFolder).
  test('the DOS PC opens set up to play, takes a .zip of a game\'s files as its folder, and runs as it runs in Node', async () => {
    const context = await browser.newContext();
    const page = await openApp(context, '?machine=dos-pc');
    assert.equal(await page.inputValue('#setup-choice'), 'A DOS game');
    const setups = machines().find((m) => m.name === 'dos-pc')!.setups!;
    const setup = setups.setups[0];
    for (const id of ['rombios', 'freedos_boot', 'freedos_kernel', 'freecom', 'jemmex', 'cwsdpmi']) await page.waitForSelector(`#setup li[data-served="${id}"][data-kept="true"]`, { state: 'attached' });
    const files = toneFolder();
    const archive = zip(files.map((f) => ({ name: `TONE/${f.path}`, bytes: f.bytes })));
    const path = join(scratch, 'tone.zip');
    writeFileSync(path, archive);
    await page.setInputFiles('input[data-setup-zip]', path);
    await page.waitForFunction(() => document.getElementById('setup-folder')!.textContent!.startsWith('TONE: '));
    assert.match((await page.textContent('#setup-folder'))!, /^TONE: 2 files; left out, as DOS cannot name them: Read me first\.txt\.$/);
    await page.fill('#setup-command', 'TONE');
    await pause(page);
    await page.evaluate(() => delete document.body.dataset.ready);
    await page.click('#setup-start');
    await ready(page);
    assert.equal(await tickOf(page), 0);
    const ticks = 2_000_000;
    await step(page, ticks);
    const { hash } = await stateAt(page, ticks);
    const s = new Session(machineDesign(rootWith(setup, setup.roots[0]), 'dos-pc'), compiled);
    const { folder, files: unzipped } = zipFolder('tone.zip', (await unzipEntries(archive)).files);
    assert.equal(folder, 'TONE');
    const made = await makeStorages(setups, setup, () => null, async (id) => servedMedium(setups, id), unzipped, 'TONE', Object.fromEntries(s.info.media.map((m) => [m.name, m.bytes])));
    for (const [name, bytes] of Object.entries(made)) s.load(name, bytes);
    s.run(ticks);
    assert.equal(hash, s.hash(), 'the page\'s machine is in the state that Node\'s is in');
    await context.close();
  });

  // The speed of each machine of the PC setups running its program of PC_SPEED (test/ibmpc.ts), which keeps the
  // processor busy and the cards working: in this process on the compiled tier and in the page on the WebAssembly tier
  // (the fastest the app has), from the same state, once the program runs, measured as test/speed.test.ts and the
  // consoles' check above measure: ticks per second of processor time over the
  // clock rate, in the fastest of four windows. The speed with the page's processor slowed 4 times (Chrome's CPU
  // throttling, which idles the thread), as on a phone-class processor, is measured by the wall clock and reported.
  for (const { machine, setup, folder, command, seconds } of PC_SPEED) {
    measuredTest(`${machine} runs a DOS program that keeps its cards working at no less than ${100 * PC_LEAST_SPEED}% of real time in the browser on the WebAssembly tier`, async (t) => {
      const s = await nodeSession(folder(), command, setup);
      const rate = Number(s.design.host.clock!.num) / Number(s.design.host.clock!.den);
      const slice = Math.round(rate / 60);
      s.run(rate * seconds);
      const state = snapshot(s.machine);
      const node: number[] = [];
      for (let k = 0; k < 4; k++) {
        const start = performance.now();
        const cpu = process.cpuUsage();
        let ticks = 0;
        while (performance.now() - start < 1000) ticks += s.run(slice).ticks;
        const used = process.cpuUsage(cpu);
        node.push(ticks / ((used.user + used.system) / 1e6) / rate);
      }
      const context = await browser.newContext();
      const page = await context.newPage();
      await page.goto(server.url + 'play/');
      const cdp = await context.newCDPSession(page);
      await cdp.send('Performance.enable', { timeDomain: 'threadTicks' });
      const threadTime = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'ThreadTime')!.value;
      await page.evaluate(async ({ machine, state }) => {
        const load = (path: string) => import(path); // modules of the built site, not of this repository
        const core = await load('/play/src/index.js');
        const design = core.elaborate((await load('/play/machines/ibmpc.js')).machine.sources, machine);
        const wasm = await load('/play/src/wasm.js');
        await wasm.prepareWasm(design);
        const s = new core.Session(design, wasm.wasm);
        core.restore(s.machine, Uint8Array.from(atob(state), (c) => c.charCodeAt(0)));
        (window as unknown as { run: (ms: number, slice: number) => number }).run = (ms, slice) => {
          const start = performance.now();
          let ticks = 0;
          while (performance.now() - start < ms) ticks += s.run(slice).ticks;
          return ticks;
        };
      }, { machine, state: Buffer.from(state).toString('base64') });
      const run = (ms: number) => page.evaluate(({ ms, slice }) => (window as unknown as { run: (ms: number, slice: number) => number }).run(ms, slice), { ms, slice });
      const page_: number[] = [];
      for (let k = 0; k < 4; k++) {
        const before = await threadTime();
        const ticks = await run(1000);
        page_.push(ticks / (await threadTime() - before) / rate);
      }
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      const wall = performance.now();
      const slowed = (await run(2000)) / ((performance.now() - wall) / 1000) / rate;
      const pct = (v: number[]) => v.map((x) => `${(100 * x).toFixed(1)}%`).join(', ');
      const full = Math.max(...page_);
      t.diagnostic(`${machine}: in the browser ${pct(page_)} of real time by processor time; with the processor slowed 4 times, ${pct([slowed])} by the wall clock; in Node ${pct(node)}`);
      assert.ok(full >= PC_LEAST_SPEED, `${(100 * full).toFixed(1)}% of real time in the browser`);
      await context.close();
    });
  }

  // Waits until the SHA-256 of what the page keeps for the medium `name`, or for the save `name`, of the root `root` of its
  // open game is `want` (null: until the page keeps nothing for it).
  async function keptMedium(page: Page, root: string, name: string, want: string | null, kind: 'media' | 'save' = 'media'): Promise<void> {
    const deadline = Date.now() + 30_000;
    for (;;) {
      const got = await page.evaluate(async (key) => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const r = indexedDB.open('ugm', 1);
          r.onsuccess = () => resolve(r.result);
          r.onerror = () => reject(r.error);
        });
        const value = await new Promise<{ bytes: Uint8Array } | Uint8Array | undefined>((resolve, reject) => {
          const r = db.transaction('kv').objectStore('kv').get(key);
          r.onsuccess = () => resolve(r.result as { bytes: Uint8Array } | Uint8Array | undefined);
          r.onerror = () => reject(r.error);
        });
        db.close();
        if (!value) return null;
        return [...new Uint8Array(await crypto.subtle.digest('SHA-256', (value instanceof Uint8Array ? value : value.bytes) as Uint8Array<ArrayBuffer>))].map((b) => b.toString(16).padStart(2, '0')).join('');
      }, `game/${new URL(page.url()).searchParams.get('game')}/${kind}/${root}/${name}`);
      if (got === want) return;
      assert.ok(Date.now() < deadline, `the page keeps ${name} as ${got}, not ${want}`);
      await new Promise((r) => setTimeout(r, 200));
    }
  }

  test('a folder too large for a floppy disk goes to the hard disk, and what a DOS program writes there is kept: the page opened again starts the machine with it', async () => {
    const context = await browser.newContext();
    const page = await setUp(context, 'keep-c', keepHardDiskFolder(), 'KEEP');
    assert.match((await page.textContent('#setup li[data-served="xtide"]'))!, /XTIDE Universal BIOS r638.*GNU General Public License, version 2 or any later version/s);
    const ticks = 4772727 * HARD_DISK_SECONDS;
    await step(page, ticks);
    const { hash } = await stateAt(page, ticks);
    const first = await nodeSession(keepHardDiskFolder(), 'KEEP');
    first.run(ticks);
    assert.equal(hash, first.hash(), 'the page\'s machine is in the state that Node\'s is in');
    const m = first.machine;
    assert.equal(Number(m.memValue(m.memSlot('card.video.vram'), 0)), KEEP_CREATED, 'the first run creates KEPT.DAT on drive C');
    const disk = first.contents().get('drive_c') as Uint8Array;
    const changes = first.content('drive_c_changes');
    await keptMedium(page, 'ibm_pc_xt', 'drive_c', sha256(disk));
    await keptMedium(page, 'ibm_pc_xt', 'drive_c_changes', sha256(changes), 'save');
    await page.close();
    const second = await nodeSession(keepHardDiskFolder(), 'KEEP');
    second.load('drive_c_changes', changes);
    const secondFrame = second.run(ticks).frames.at(-1)!;
    const n = second.machine;
    assert.equal(Number(n.memValue(n.memSlot('card.video.vram'), 0)), KEEP_WRITTEN, 'the second run reads KEPT.DAT back');
    const again = await openApp(context, new URL(page.url()).search);
    const shows = (frame: { rgba: Uint8Array }) => again.waitForFunction((want) => {
      const c = document.querySelector<HTMLCanvasElement>('#screens canvas');
      return c !== null && [...c.getContext('2d')!.getImageData(0, 0, 1, 1).data].join(',') === want;
    }, [...frame.rgba.subarray(0, 4)].join(','), { timeout: 240_000 });
    await shows(secondFrame);
    await keptMedium(again, 'ibm_pc_xt', 'drive_b', null); // the folder went to C: drive B holds nothing
    // The setup started again goes on with the disk as the game left it, and starts with the folder's files when the person
    // asks for that.
    const press = async (button: string) => {
      await again.evaluate((id) => {
        document.querySelector('#screens canvas')!.remove();
        document.getElementById(id)!.click();
      }, button);
    };
    await press('setup-start');
    await shows(secondFrame);
    await keptMedium(again, 'ibm_pc_xt', 'drive_c', sha256(disk));
    await press('setup-anew');
    await shows(first.run(4772727).frames.at(-1)!);
    await keptMedium(again, 'ibm_pc_xt', 'drive_c_changes', sha256(changes), 'save');
    await context.close();
  });

  test('King\'s Quest III reaches its first room from the hard disk in the page, as it does in Node (needs a copy)', async (t) => {
    const files: FolderFile[] = [];
    for (const f of KQ3) {
      const bytes = await nodeEnv.own(f);
      if (!bytes) {
        t.skip(`this host holds no copy of King's Quest III's ${f.name}`);
        return;
      }
      files.push({ path: f.name, bytes });
    }
    const context = await browser.newContext();
    const page = await setUp(context, 'kq3', files, 'SIERRA', 'A DOS game in 16 colours');
    const second = 4772727;
    const s = await nodeSession(files, 'SIERRA', 'A DOS game in 16 colours');
    assert.equal(s.info.media.find((m) => m.name === 'drive_c')!.bytes, 21411840);
    let at = 0;
    for (const [when, bit] of KQ3_KEYS) {
      const ticks = Math.round(second * (when - at));
      await step(page, ticks);
      s.run(ticks);
      await page.keyboard.down('Enter');
      s.setInput('keys', 1n << BigInt(bit));
      await step(page, second / 5);
      s.run(second / 5);
      await page.keyboard.up('Enter');
      s.setInput('keys', 0n);
      at = when + 0.2;
    }
    const rest = Math.round(second * (KQ3_SECONDS - at));
    await step(page, rest);
    s.run(rest);
    assert.equal(await tickOf(page), s.tick);
    const { hash } = await stateAt(page, s.tick);
    assert.equal(hash, s.hash(), 'the page\'s machine is in the state that Node\'s is in');
    const m = s.machine;
    const planes = new Uint8Array(4 * 8000).map((_, i) => Number(m.memValue(m.memSlot('card.vram'), (i >> 13 << 16) | (i & 0x1FFF))));
    assert.equal(sha256(planes), KQ3_EGA_ROOM_1, 'the first room, as the Node check finds it');
    await context.close();
  });

  test('King\'s Quest IV, asked its copy-protection question in the page, takes the word that the reference card\'s key gives for the place it asks for and goes on to Sierra\'s logo, as it does in Node (needs a copy)', async (t) => {
    const files: FolderFile[] = [];
    for (const f of KQ4) {
      const bytes = await nodeEnv.own(f);
      if (!bytes) return t.skip(`this host holds no copy of King's Quest IV's ${f.name}`);
      files.push({ path: f.name, bytes });
    }
    const card = await nodeEnv.own(KQ4_CARD);
    if (!card) return t.skip('this host holds no copy of King\'s Quest IV\'s reference card');
    const key = kq4Key(await readTable(pdfGreys(card)[0], KQ4_KEY_CELLS));
    const context = await browser.newContext();
    const page = await setUp(context, 'kq4', files, 'SIERRA', 'A DOS game in 256 colours');
    const second = 4772727;
    const s = await nodeSession(files, 'SIERRA', 'A DOS game in 256 colours');
    await step(page, second * KQ4_ASKED);
    const asked = s.run(second * KQ4_ASKED).frames.at(-1)!;
    // The question, read exactly from Node's screen in the game's own font, which the page's machine shows too (its
    // state is checked below).
    const place = kq4Question(sci0ScreenLines(asked, new Map(files.map((f) => [f.path, f.bytes]))).lines.map((l) => l.text));
    assert.ok(place, 'the screen names a section of the manual');
    const word = kq4Answer(key, place);
    // Each letter's key at its place on a US keyboard, which the page binds to the PC's key of that place.
    const chars = s.info.keyboard[0].chars;
    for (const ch of `${word}\r`) {
      const key = ch === '\r' ? 'Enter' : `Key${ch.toUpperCase()}`;
      await page.keyboard.down(key);
      s.setInput('keys', 1n << BigInt(chars.indexOf(ch.charCodeAt(0))));
      await step(page, second / 10);
      s.run(second / 10);
      await page.keyboard.up(key);
      s.setInput('keys', 0n);
      await step(page, second / 10);
      s.run(second / 10);
    }
    const rest = Math.round(second * KQ4_PAST_AFTER);
    await step(page, rest);
    const frame = s.run(rest).frames.at(-1)!;
    assert.equal(await tickOf(page), s.tick);
    const { hash } = await stateAt(page, s.tick);
    assert.equal(hash, s.hash(), 'the page\'s machine is in the state that Node\'s is in');
    assert.equal(sha256(frame.rgba), KQ4_PAST, 'Sierra\'s logo, as the Node check finds it');
    await context.close();
  });

  test('King\'s Quest I reaches its first room in the page, as it does in Node (needs a copy)', async (t) => {
    const files: FolderFile[] = [];
    for (const f of KQ1) {
      const bytes = await nodeEnv.own(f);
      if (!bytes) {
        t.skip(`this host holds no copy of King's Quest I's ${f.name}`);
        return;
      }
      files.push({ path: f.name, bytes });
    }
    const context = await browser.newContext();
    const page = await setUp(context, 'kq1', files, 'KQ1 -r');
    // As the Node check runs it: Esc at the interpreter's first screen, then the space bar at the title.
    const second = 4772727;
    const s = await nodeSession(files, 'KQ1 -r');
    const press = async (key: string, bit: number) => {
      await page.keyboard.down(key);
      s.setInput('keys', 1n << BigInt(bit));
      await step(page, second / 5);
      s.run(second / 5);
      await page.keyboard.up(key);
      s.setInput('keys', 0n);
    };
    await step(page, second * 20);
    s.run(second * 20);
    await press('Escape', 0);
    await step(page, second * 15);
    s.run(second * 15);
    await press('Space', 56);
    await step(page, second * 25);
    s.run(second * 25);
    assert.equal(await tickOf(page), s.tick);
    const { hash } = await stateAt(page, s.tick);
    assert.equal(hash, s.hash(), 'the page\'s machine is in the state that Node\'s is in');
    const m = s.machine;
    const vram = new Uint8Array(16384).map((_, i) => Number(m.memValue(m.memSlot('card.video.vram'), i)));
    assert.equal(sha256(vram), KQ1_ROOM_1, 'the first room, as the Node check finds it');
    await context.close();
  });

  test('King\'s Quest I reaches its first room in the EGA\'s 16 colours in the page, as it does in Node (needs a copy)', async (t) => {
    const files: FolderFile[] = [];
    for (const f of KQ1) {
      const bytes = await nodeEnv.own(f);
      if (!bytes) {
        t.skip(`this host holds no copy of King's Quest I's ${f.name}`);
        return;
      }
      files.push({ path: f.name, bytes });
    }
    const context = await browser.newContext();
    const page = await setUp(context, 'kq1-ega', files, 'KQ1', 'A DOS game in 16 colours');
    // As the Node check runs it: Esc at the interpreter's first screen, then the space bar at the title.
    const second = 4772727;
    const s = await nodeSession(files, 'KQ1', 'A DOS game in 16 colours');
    const press = async (key: string, bit: number) => {
      await page.keyboard.down(key);
      s.setInput('keys', 1n << BigInt(bit));
      await step(page, second / 5);
      s.run(second / 5);
      await page.keyboard.up(key);
      s.setInput('keys', 0n);
    };
    await step(page, second * 22);
    s.run(second * 22);
    await press('Escape', 0);
    await step(page, second * 20);
    s.run(second * 20);
    await press('Space', 56);
    await step(page, second * 25);
    s.run(second * 25);
    assert.equal(await tickOf(page), s.tick);
    const { hash } = await stateAt(page, s.tick);
    assert.equal(hash, s.hash(), 'the page\'s machine is in the state that Node\'s is in');
    const m = s.machine;
    const planes = new Uint8Array(4 * 8000).map((_, i) => Number(m.memValue(m.memSlot('card.vram'), (i >> 13 << 16) | (i & 0x1FFF))));
    assert.equal(sha256(planes), KQ1_EGA_ROOM_1, 'the first room, as the Node check finds it');
    await context.close();
  });

  // King's Quest I in 16 colours, played in Node by a player that presses each key for a fifth of a second and keeps
  // each press with its tick, so that the page can press the same keys at the same ticks.
  const SECOND = 4772727;
  const PRESS = Math.round(SECOND / 5);
  // The keys the player presses, by the page's key code, as bits of `keys` (scan code - 1); the arrow is the
  // Enhanced keyboard's, which sends the code of the keypad's 6.
  const KEY = { Escape: 0, Enter: 27, KeyA: 29, Space: 56, F5: 62, F7: 64, ArrowRight: 76 } as const;
  class Player {
    readonly presses: { tick: number; key: keyof typeof KEY }[] = [];
    readonly s: Session;
    constructor(s: Session) {
      this.s = s;
    }
    run(seconds: number): void {
      this.s.run(Math.round(SECOND * seconds));
    }
    press(key: keyof typeof KEY): void {
      this.presses.push({ tick: this.s.tick, key });
      this.s.setInput('keys', 1n << BigInt(KEY[key]));
      this.s.run(PRESS);
      this.s.setInput('keys', 0n);
    }
    // The EGA's four planes of the 320 x 200 picture.
    planes(): Uint8Array {
      const m = this.s.machine;
      return new Uint8Array(4 * 8000).map((_, i) => Number(m.memValue(m.memSlot('card.vram'), (i >> 13 << 16) | (i & 0x1FFF))));
    }
    ram(at: number): number {
      const m = this.s.machine;
      return Number(m.memValue(m.memSlot('board.ram'), at));
    }
    // The 640 KiB of memory.
    memory(): Uint8Array {
      const m = this.s.machine;
      const slot = m.memSlot('board.ram');
      return new Uint8Array(655360).map((_, i) => Number(m.memValue(slot, i)));
    }
    // Runs until the machine waits for a key in a dialog, or for `most` seconds: until the picture has stayed the
    // same for a second, no drive's motor runs (the BIOS's motor status at 43Fh) and the BIOS's keyboard buffer is
    // empty (its head, at 41Ah, is its tail, at 41Ch).
    settle(most = 4): void {
      let last = '';
      let same = 0;
      for (let k = 0; k < most * 4; k++) {
        this.run(1 / 4);
        const h = sha256(this.planes());
        same = h === last ? same + 1 : 0;
        last = h;
        const word = (at: number) => this.ram(at) | this.ram(at + 1) << 8;
        if (same >= 4 && (this.ram(0x43F) & 0x0F) === 0 && word(0x41A) === word(0x41C)) return;
      }
    }
    // From power on to the first room, as the Node check runs it: Esc at the interpreter's first screen, then the
    // space bar at the title.
    toFirstRoom(): void {
      this.run(22);
      this.press('Escape');
      this.run(20);
      this.press('Space');
      this.run(25);
    }
  }

  // The page presses the keys that a player pressed, at the same ticks, and runs to `end`.
  const replay = async (page: Page, player: Player, end: number) => {
    for (const p of player.presses) {
      await step(page, p.tick - await tickOf(page));
      await page.keyboard.down(p.key);
      await step(page, PRESS);
      await page.keyboard.up(p.key);
    }
    await step(page, end - await tickOf(page));
    assert.equal(await tickOf(page), end);
  };

  test('a game saved in King\'s Quest I is kept: the page opened again starts the machine with its disks, and the game restores what was saved, as it does in Node (needs a copy)', async (t) => {
    const files: FolderFile[] = [];
    for (const f of KQ1) {
      const bytes = await nodeEnv.own(f);
      if (!bytes) {
        t.skip(`this host holds no copy of King's Quest I's ${f.name}`);
        return;
      }
      files.push({ path: f.name, bytes });
    }
    const setup = 'A DOS game in 16 colours';
    const root = 'ibm_pc_xt_ega';
    // In Node: Graham walks right and stops, and the game is saved with F5 through its own dialog: Enter for the
    // directory it offers, Enter at its request for the save disk in drive B, Enter for the first slot, the
    // description "a" and Enter, and Enter to go on.
    const first = new Player(await nodeSession(files, 'KQ1', setup));
    first.toFirstRoom();
    assert.equal(sha256(first.planes()), KQ1_EGA_ROOM_1, 'the first room');
    first.press('ArrowRight');
    first.run(1.5);
    first.press('ArrowRight');
    first.run(1);
    const walked = first.memory();
    const before = new Set(allFiles(first.s.read('drive_b')).map((f) => f.path));
    for (const key of ['F5', 'Enter', 'Enter', 'Enter', 'KeyA', 'Enter', 'Enter'] as const) {
      first.press(key);
      first.settle();
    }
    const added = allFiles(first.s.read('drive_b')).filter((f) => !before.has(f.path));
    assert.deepEqual(added.map((f) => f.path), ['KQ1SG.1'], 'the save adds its file to the game\'s disk');
    // The save's file: its description (31 bytes), then blocks, each after its length (16 bits, low byte first); the
    // second block is the interpreter's table of animated objects, Graham's first, with his x at bytes 3-4 and his
    // y at bytes 5-6. The table is where the memory of the first machine, before the save, holds Graham's entry as
    // the file holds it, and nowhere else.
    const file = readFile(first.s.read('drive_b'), 'KQ1SG.1')!;
    const second0 = 31 + 2 + (file[31] | file[32] << 8) + 2;
    const graham = [...file.subarray(second0, second0 + 7)];
    const position = (bytes: number[]) => `x ${bytes[3] | bytes[4] << 8}, y ${bytes[5] | bytes[6] << 8}`;
    const found: number[] = [];
    for (let a = 0; a + graham.length <= walked.length; a++) if (graham.every((v, k) => walked[a + k] === v)) found.push(a);
    assert.equal(found.length, 1, `Graham's entry (${position(graham)}) is in the memory before the save once, not at ${found.map((a) => a.toString(16))}`);
    const table = found[0];
    const entry = (p: Player) => Array.from({ length: graham.length }, (_, k) => p.ram(table + k));
    assert.deepEqual(entry(first), graham, 'the game goes on where it was saved');
    const media = Object.fromEntries(first.s.info.media.map((m) => [m.name, first.s.read(m.name)]));
    // A new machine with the media the first one wrote: the game, started from power on, reaches its first room with
    // Graham where he starts, and F7 restores the save through the game's own dialog: Enter for the directory, Enter
    // for the save disk, Enter for the first slot, and Enter to go on.
    const second = new Player(await nodeSession(files, 'KQ1', setup));
    for (const [name, bytes] of Object.entries(media)) second.s.load(name, bytes);
    second.toFirstRoom();
    assert.equal(sha256(second.planes()), KQ1_EGA_ROOM_1, 'the first room, before the game is restored');
    const start = entry(second);
    assert.notEqual(position(start), position(graham), 'Graham starts somewhere other than where he was saved');
    for (const key of ['F7', 'Enter', 'Enter', 'Enter', 'Enter'] as const) {
      second.press(key);
      second.settle();
    }
    // The file is read in parts, with the drive's motor stopped between them, so the restore can end after the
    // picture and the drive have been still for a second: the machine runs on until Graham's entry is the save's, or
    // for 10 s, and then a second more, in which the game goes on from there.
    for (let k = 0; k < 40 && entry(second).join() !== graham.join(); k++) second.run(1 / 4);
    second.run(1);
    assert.deepEqual(entry(second), graham, `the restored game has Graham where he was saved (${position(graham)}; he started at ${position(start)})`);
    assert.deepEqual(second.s.read('drive_b'), media.drive_b, 'restoring writes nothing');
    t.diagnostic(`saved after ${(first.s.tick / SECOND).toFixed(1)} s; restored after ${(second.s.tick / SECOND).toFixed(1)} s`);

    // The page: the same keys at the same ticks, the same state; it keeps the disk the game wrote.
    const context = await browser.newContext();
    const page = await setUp(context, 'kq1-save', files, 'KQ1', setup);
    await replay(page, first, first.s.tick);
    assert.equal((await stateAt(page, first.s.tick)).hash, first.s.hash(), 'the page\'s machine is in the state that Node\'s first is in');
    await keptMedium(page, root, 'drive_b', sha256(media.drive_b));
    await page.close();
    // The page opened again, its setup chosen and its machine started again from power on with the disks it kept:
    // the same keys at the same ticks, the same state as Node's second machine.
    const again = await openApp(context, new URL(page.url()).search);
    await pause(again);
    await again.evaluate(() => delete document.body.dataset.ready);
    if ((await again.inputValue('#setup-choice')) !== setup) await again.selectOption('#setup-choice', setup);
    else await again.click('#reset');
    await ready(again);
    assert.equal(await tickOf(again), 0);
    await replay(again, second, second.s.tick);
    assert.equal((await stateAt(again, second.s.tick)).hash, second.s.hash(), 'the page\'s machine is in the state that Node\'s second is in');
    await context.close();
  });
});

// The setup "A DOS game in 256 colours" in the page: a check of its own, so that it runs apart from the other DOS
// setups' checks.
describe('a DOS game in 256 colours, set up in the page', () => {
  beforeEach(start);

  test('the setup "A DOS game in 256 colours" opens the IBM PC XT with a VGA, whose BIOS UGM makes; a program draws in mode 13h as it does in Node, and the page shows each mode\'s pixels in their shape in a 4:3 picture', async () => {
    const context = await browser.newContext();
    const page = await setUp(context, 'vga', vgaFolder(), 'VGA', 'A DOS game in 256 colours');
    assert.match((await page.textContent('#setup li[data-made="vga_bios"]'))!, /UGM's VGA BIOS.*UGM makes it/);
    // The canvas once the page has shown a frame `width` pixels wide.
    const shape = async (width: number) => {
      await page.waitForFunction((w) => (document.querySelector('canvas[data-name="screen"]') as HTMLCanvasElement).width === w, width);
      return page.$eval('canvas[data-name="screen"]', (c) => {
        const box = c.getBoundingClientRect();
        const canvas = c as HTMLCanvasElement;
        return { width: canvas.width, height: canvas.height, across: c.dataset.across, down: c.dataset.down, ratio: box.width / box.height };
      });
    };
    const text = 4772727 * 10; // GLaBIOS's self-test, in the VGA's 80-column text
    await step(page, text);
    const first = await shape(640);
    assert.deepEqual([first.width, first.height, first.across, first.down], [640, 200, '5', '12']);
    assert.ok(Math.abs(first.ratio - 4 / 3) < 0.02, `${first.ratio}`);
    const ticks = 4772727 * VGA_SECONDS;
    await step(page, ticks - text);
    const { hash } = await stateAt(page, ticks);
    const s = await nodeSession(vgaFolder(), 'VGA', 'A DOS game in 256 colours');
    s.run(ticks);
    assert.equal(hash, s.hash(), 'the page\'s machine is in the state that Node\'s is in');
    const then = await shape(320);
    assert.deepEqual([then.width, then.height, then.across, then.down], [320, 200, '5', '6']);
    assert.ok(Math.abs(then.ratio - 4 / 3) < 0.02, `${then.ratio}`);
    assert.equal(await canvasPixel(page, 0, 0, 0x00FF00), 0x00FF00, 'the program read back every value it wrote: colour 2');
    assert.equal(await canvasPixel(page, 200, 100, vgaColour(vgaPixel(200, 100))), vgaColour(vgaPixel(200, 100)));
    // The machine opened again opens the setup the person last chose, not the description's first; the game opened again
    // needs nothing more.
    const again = await openApp(context, '?machine=ibmpc');
    assert.equal(await again.inputValue('#setup-choice'), 'A DOS game in 256 colours');
    assert.equal(await (await openApp(context, new URL(page.url()).search)).isVisible('#needs'), false);
    await context.close();
  });
});

// The mouse in the page: the page's pointer moves and clicks the PC's serial mouse, and the machine is in the state
// that Node's is in with the same inputs at the same ticks.
describe('a DOS game with the mouse, set up in the page', () => {
  beforeEach(start);

  test('the setup "A DOS game in 256 colours" lists CuteMouse with its licence and source; a finger sliding on the screen moves the serial mouse, and the page\'s mouse, locked to the screen by a first press, clicks it, and a program reads it through INT 33h as it does in Node', async () => {
    const setup = 'A DOS game in 256 colours';
    const context = await browser.newContext();
    // A headless browser moves a locked mouse by itself (it centres it again after each press, by tens of pixels, at
    // times this check cannot see), so here the mouse's own moves count nothing; a finger gives the motion.
    await context.addInitScript(() => {
      for (const name of ['movementX', 'movementY'] as const) {
        const real = Object.getOwnPropertyDescriptor(MouseEvent.prototype, name)!.get!;
        Object.defineProperty(MouseEvent.prototype, name, { get(this: MouseEvent) { return (this as PointerEvent).pointerType === 'mouse' ? 0 : real.call(this); } });
      }
    });
    const page = await setUp(context, 'mouse', mouseFolder(), 'MOUSE', setup);
    const item = (await page.textContent('#setup li[data-served="ctmouse"]'))!;
    assert.match(item, /CuteMouse 1\.9/);
    assert.match(item, /GPL-2\.0-or-later|GNU General Public License/);
    const s = await nodeSession(mouseFolder(), 'MOUSE', setup);
    // The page's log, saved through its button: Node makes each input that the page took at the tick at which the page
    // took it, whenever the browser delivered it, and then Node's machine is in the state that the page's was in when
    // it saved the log (a view of the state shown before a late input is not compared).
    let made = 0; // the events of the page's log made in Node so far
    const follow = async (what: string) => {
      const [saved] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => document.getElementById('save-inputs')!.click())]);
      const recording = JSON.parse(readFileSync(await saved.path(), 'utf8')) as Recording;
      const log = recording.events;
      assert.equal(recording.start.tick, 0);
      if (made === 0) {
        const loads = s.log.filter((e) => e.kind === 'load').map((e) => ({ tick: e.tick, kind: e.kind, name: e.name, sha256: sha256Of(e.bytes) }));
        assert.deepEqual(log.filter((e) => e.kind === 'load'), loads, 'the page loaded the files that Node loaded');
      }
      for (const e of log.slice(made)) {
        if (e.kind !== 'input') continue;
        assert.ok(e.tick >= s.tick, `the page took ${e.name} at tick ${e.tick}, before Node's tick ${s.tick}`);
        s.run(e.tick - s.tick);
        s.setInput(e.name, BigInt(e.value));
      }
      made = log.length;
      s.run(recording.end.tick - s.tick);
      assert.equal(recording.end.hash, s.hash(), `the page's machine is in the state that Node's is in, ${what}`);
    };
    // The page's Step, pressed through the button itself: while the mouse is locked to the screen, the page's mouse
    // presses nothing else.
    const pageStep = async (ticks: number) => {
      const target = (await tickOf(page)) + Math.ceil(ticks);
      await page.evaluate((n) => {
        (document.getElementById('step-ticks') as HTMLInputElement).value = String(n);
        document.getElementById('step')!.click();
      }, Math.ceil(ticks));
      for (let at = await tickOf(page); at < target; at = await tickOf(page)) {
        await page.waitForFunction((t) => Number(document.getElementById('status')!.dataset.tick) > t, at, { polling: 100 });
      }
    };
    const both = async (ticks: number, what: string) => {
      await pageStep(ticks);
      await follow(what);
    };
    await both(4772727 * MOUSE_SECONDS, 'as the program waits for the mouse');
    const ram = s.machine.memSlot('board.ram');
    const word = (at: number) => Number(s.machine.memValue(ram, at)) | (Number(s.machine.memValue(ram, at + 1)) << 8);
    // On a desktop, the first press of the mouse locks it to the screen, and is not a click; the next is. (The state
    // view is opened first: a click while the mouse is locked goes to the screen.)
    await stateAt(page, await tickOf(page));
    await page.locator('canvas[data-name="screen"]').click({ timeout: 10_000 });
    await page.waitForFunction(() => document.pointerLockElement !== null && (document.pointerLockElement as HTMLElement).dataset.name === 'screen');
    await both(4772727 / 10, 'after the lock');
    assert.equal(s.machine.signal('mouse_buttons'), 0n, 'the press that locks the mouse is not a click');
    await page.mouse.down();
    await both(4772727 / 10, 'after the press');
    assert.equal(s.machine.signal('mouse_buttons'), 1n, 'the left button');
    assert.equal(word(MOUSE_STATE), 1, 'the program reads the left button');
    await page.mouse.up();
    await both(4772727 / 10, 'after the release');
    assert.equal(s.machine.signal('mouse_buttons'), 0n, 'the button let go');
    assert.equal(word(MOUSE_STATE), 0);
    // A finger: the page's mouse is let go first (as Escape lets it go).
    await page.evaluate(() => document.exitPointerLock());
    await page.waitForFunction(() => document.pointerLockElement === null);
    await both(4772727 / 10, 'after the lock ends');
    const from = [word(MOUSE_STATE + 2), word(MOUSE_STATE + 4)];
    // It slides on the screen, as on a touchpad: the mouse moves by the slide, in the screen's pixels.
    const cdp = await context.newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
    const now = (await page.locator('canvas[data-name="screen"]').boundingBox())!;
    const [x1, y1] = [now.x + now.width / 2, now.y + now.height / 2];
    const counted = (name: string) => BigInt.asIntN(16, s.machine.signal(name));
    const [mx, my] = [counted('mouse_x'), counted('mouse_y')];
    await touch('touchStart', x1, y1);
    await touch('touchMove', x1 + 30, y1 + 20);
    await touch('touchEnd', x1 + 30, y1 + 20);
    await both(4772727 / 2, 'after the slide');
    assert.ok(counted('mouse_x') > mx && counted('mouse_y') > my, `the slide is counted, to the right and down (from ${mx}, ${my} to ${counted('mouse_x')}, ${counted('mouse_y')})`);
    const to = [word(MOUSE_STATE + 2), word(MOUSE_STATE + 4)];
    assert.ok(to[0] > from[0] && to[1] > from[1], `the program reads the motion: from ${from} to ${to}`);
    await context.close();
  });
});

// The sound cards in the page: a program finds each card and plays a tone through it, as in Node; the page plays the
// card's sound (and, for the Sound Blaster, each of its two) as an output of its own beside the speaker's.
describe('a DOS game with a sound card, set up in the page', () => {
  beforeEach(start);

  // One setup with several sounds at several rates, as the feature's check: the page makes an audio context for each
  // of a machine's sounds, whatever the setup.
  for (const [setup, folder, command, outputs, rate] of [
    ['A DOS game in 256 colours, with a Sound Blaster', sbFolder(), 'SB', ['speaker', 'fm', 'dsp'], 'dsp'],
  ] as const) {
    test(`the setup "${setup}" runs ${command}.COM as it runs in Node, and the page plays the card\'s tone`, async () => {
      const context = await browser.newContext();
      await context.addInitScript(() => {
        const w = window as unknown as { taps: { rate: number; analyser: AnalyserNode }[] };
        w.taps = [];
        const connect = AudioNode.prototype.connect as (this: AudioNode, ...a: unknown[]) => unknown;
        AudioNode.prototype.connect = function (this: AudioNode, ...args: unknown[]) {
          if (args[0] instanceof AudioDestinationNode) {
            const analyser = this.context.createAnalyser();
            connect.call(this, analyser);
            w.taps.push({ rate: this.context.sampleRate, analyser });
          }
          return connect.apply(this, args);
        } as typeof AudioNode.prototype.connect;
      });
      const page = await setUp(context, command.toLowerCase(), [...folder], command, setup);
      const ticks = 4772727 * CARD_SECONDS;
      await step(page, ticks);
      const { hash } = await stateAt(page, ticks);
      const s = await nodeSession([...folder], command, setup);
      s.run(ticks);
      assert.equal(hash, s.hash(), 'the page\'s machine is in the state that Node\'s is in');
      assert.deepEqual(s.info.audio.map((a) => a.name), [...outputs]);
      // One audio context for each sound, made when the setup's machine opened, at each sound's rate; the card's tone
      // reaches the card's.
      const rates = s.info.audio.map((a) => Number(a.rate.num) / Number(a.rate.den));
      await page.waitForFunction((n) => (window as unknown as { taps: unknown[] }).taps.length >= n, outputs.length);
      const made = await page.evaluate((n) => (window as unknown as { taps: { rate: number }[] }).taps.slice(-n).map((t) => t.rate), outputs.length);
      assert.deepEqual(made.map(Math.round), rates.map(Math.round));
      const k = (outputs as readonly string[]).indexOf(rate);
      await page.click('#run');
      await page.waitForFunction(([n, k]) => {
        const taps = (window as unknown as { taps: { analyser: AnalyserNode }[] }).taps;
        const a = taps[taps.length - n + k].analyser;
        const data = new Float32Array(a.fftSize);
        a.getFloatTimeDomainData(data);
        return data.some((x) => Math.abs(x) > 0.1);
      }, [outputs.length, k], { timeout: 60_000 });
      await context.close();
    });
  }
});
