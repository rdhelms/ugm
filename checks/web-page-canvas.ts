// Reruns the web platform tests of drawing on a canvas (https://github.com/web-platform-tests/wpt, html/canvas/element,
// BSD-3-Clause), at a fixed revision, on machines/web-page on the WebAssembly tier (the other tiers agree with it by the machine's
// tier agreement check, checks/tiers.ts). The makers of the browsers keep these tests together. The files are fetched at test time.
//
// Each test is a page with a program that draws, reads back what it drew, and says whether that is right. It is given to the
// machine with the files that it names, in a .zip archive. The tests that only show a picture beside another one for comparison
// are not run. The unit of the result is one page: it passes when all of its tests pass.

import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { elaborate } from '../src/index.ts';
import { Session } from '../src/host.ts';
import type { Design } from '../src/ir.ts';
import { wasm, type WasmMachine } from '../src/wasm.ts';
import { ungzipped, zip } from '../web/zip.ts';
import { JAVASCRIPT } from './javascript-test262.ts';
import { unitsOfRun } from './singlestep.ts';
import { OF_MOST, TESTS } from './web-page-canvas-tests.ts';

const REVISION = '61c600e7c9397b4b131ca7b569105c50eb7f16aa';
const FILES = `https://raw.githubusercontent.com/web-platform-tests/wpt/${REVISION}/`;
// Letters for the text that a test writes in no font of its own.
export const LETTERS = 'https://src.fedoraproject.org/repo/pkgs/liberation-fonts/liberation-fonts-ttf-2.1.5.tar.gz/sha512/b9f178fae43c9214ba6de36c6da613fcf59bd98084058afaaa9151d00f2406942bc360430be0a8f35ea6b5529146eef371c7cf75bdd7910403d449254f943fed/liberation-fonts-ttf-2.1.5.tar.gz';

const PAGE = [
  'deflate/inflate', 'png/png', 'jpeg/jpeg', 'mp3/mp3', 'fourier/fourier', 'vorbis/vorbis',
  ...['page', 'canvas', 'letters', 'sound'].map((f) => `web-page/${f}`),
  ...['words', 'arithmetic', 'text', 'compile', 'looking', 'glsl'].map((f) => `glsl/${f}`),
  ...['opengl-es', 'objects', 'pixels', 'frames', 'programs', 'draw', 'lay'].map((f) => `opengl-es/${f}`),
  ...['values', 'canvas', 'elements', 'styles', 'places', 'painting', 'files', 'shapes', 'page', 'gl', 'sound', 'start'].map((f) => `web-page/library-${f}`),
];
export async function webPageDesign(env: Pick<CheckEnv, 'text'>, window = 0): Promise<Design> {
  return elaborate(await Promise.all([...JAVASCRIPT, ...PAGE].map(async (f) => ({ file: `machines/${f}.ugm`, text: await env.text(`machines/${f}.ugm`) }))), `web_page(MIB = 64, WINDOW = ${window})`);
}

// Read in place of the suite's file for a browser's maker to fill in, which says nothing: the page writes its results to the console.
const REPORT = `setup({ output: false, explicit_timeout: true });
add_completion_callback((tests, all) => console.log('RESULTS ' + JSON.stringify([all.status === 0 ? null : 'the page: ' + all.message, tests.map(t => [t.name, t.status, t.message])])));`;
type Results = [whole: string | null, tests: [name: string, status: number, message: string | null][]];

const MS = 384; // ticks in a millisecond of the machine
const AT_A_TIME = 20; // milliseconds
const MOST = 6000; // milliseconds that a page may take
const FAILED = 8n; // `doing` in machines/javascript/javascript.ugm

// What a page says of its tests, or what it wrote when it says nothing in its time.
function resultsOf(s: Session, m: WasmMachine, page: Uint8Array): Results | string {
  s.load('game', page);
  const slot = m.memSlot('said');
  let text = '';
  for (let at = 0, ms = 0; ms < MOST && m.reg('doing') !== FAILED; ms += AT_A_TIME) {
    s.run(AT_A_TIME * MS);
    for (const end = Number(m.reg('said_n')); at < end; at++) text += String.fromCharCode(Number(m.memValue(slot, at % 65536)));
    const said = /RESULTS (.*)\n/.exec(text);
    if (said) return JSON.parse(said[1]) as Results;
  }
  return text;
}

const nameOf = (t: (typeof TESTS)[number]): string => t.directory + t.name;
const AT_ONCE = 8; // tests whose files are fetched at once

export const webPageCanvas: Check = {
  id: 'web-page-canvas',
  machine: 'web-page',
  divide: { slices: 4, units: async () => TESTS.map(nameOf) },
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    const wanted = new Set(unitsOfRun(TESTS.map(nameOf), units));
    const tests = TESTS.filter((t) => wanted.has(nameOf(t)));
    const fetched = new Map<string, Promise<Uint8Array>>();
    const fetch = (path: string): Promise<Uint8Array> => {
      if (!fetched.has(path)) fetched.set(path, env.fetch(FILES + path.split('/').map(encodeURIComponent).join('/')));
      return fetched.get(path)!;
    };
    const archive = async (t: (typeof TESTS)[number]): Promise<Uint8Array> => {
      const here = `html/canvas/element/${t.directory}`;
      const paths = [`${here}${t.name}.html`, 'resources/testharness.js', ...OF_MOST, ...t.files.map((f) => (f.includes('/') ? f : here + f))];
      const files = await Promise.all(paths.map(async (name) => ({ name, bytes: await fetch(name) })));
      return zip([...files, { name: 'resources/testharnessreport.js', bytes: new TextEncoder().encode(REPORT) }]);
    };
    let m: WasmMachine | null = null;
    const s = new Session(await webPageDesign(env), (d) => (m = wasm(d) as WasmMachine));
    s.load('letters', (await ungzipped({ name: 'letters.tar.gz', bytes: await env.fetch(LETTERS) })).bytes as Uint8Array);
    s.setInput('now', 1_766_800_000n);
    const fresh = m!.held();
    const pages: (Promise<Uint8Array> | null)[] = tests.map(() => null);
    const items: ItemResult[] = [];
    for (const [k, t] of tests.entries()) {
      for (let j = k; j < Math.min(k + AT_ONCE, tests.length); j++) pages[j] ??= archive(tests[j]);
      const page = (await pages[k])!;
      pages[k] = null;
      m!.hold(fresh);
      const got = resultsOf(s, m!, page);
      const failures = typeof got === 'string' ? [`it gave no result, and wrote ${JSON.stringify(got.slice(0, 300))}`]
        : [...(got[0] === null ? [] : [got[0]]), ...got[1].filter(([, status]) => status !== 0).map(([name, , message]) => `${name}: ${message}`)];
      const total = typeof got === 'string' ? 1 : Math.max(got[1].length, failures.length);
      items.push({ id: nameOf(t), passed: total - failures.length, total, failures });
    }
    return { check: this.id, unit: 'page', items };
  },
};
