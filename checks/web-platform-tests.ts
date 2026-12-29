// Runs pages of the web platform tests (https://github.com/web-platform-tests/wpt, BSD-3-Clause), at a fixed revision, on machines/web-page
// on the WebAssembly tier (the other tiers agree with it by the machine's tier agreement check, checks/tiers.ts). The makers of the
// browsers keep these tests together. The files are fetched at test time.
//
// Each test is a page whose program tries something and says whether what came of it is right. It is given to the machine with the files
// that it names, in a .zip archive. The unit of the result is one page: it passes when all of its tests pass.

import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { elaborate } from '../src/index.ts';
import { Session } from '../src/host.ts';
import type { Design } from '../src/ir.ts';
import { wasm, type WasmMachine } from '../src/wasm.ts';
import { ungzipped, zip } from '../web/zip.ts';
import { JAVASCRIPT } from './javascript-test262.ts';
import { unitsOfRun } from './singlestep.ts';

const REVISION = '61c600e7c9397b4b131ca7b569105c50eb7f16aa';
const FILES = `https://raw.githubusercontent.com/web-platform-tests/wpt/${REVISION}/`;
// Letters for the text that a test writes in no font of its own.
export const LETTERS = 'https://src.fedoraproject.org/repo/pkgs/liberation-fonts/liberation-fonts-ttf-2.1.5.tar.gz/sha512/b9f178fae43c9214ba6de36c6da613fcf59bd98084058afaaa9151d00f2406942bc360430be0a8f35ea6b5529146eef371c7cf75bdd7910403d449254f943fed/liberation-fonts-ttf-2.1.5.tar.gz';

const PAGE = [
  'webassembly/webassembly', 'deflate/inflate', 'png/png', 'jpeg/jpeg', 'mp3/mp3', 'fourier/fourier', 'vorbis/vorbis',
  ...['page', 'canvas', 'letters', 'sound', 'programs'].map((f) => `web-page/${f}`),
  ...['words', 'arithmetic', 'text', 'compile', 'looking', 'glsl'].map((f) => `glsl/${f}`),
  ...['opengl-es', 'objects', 'pixels', 'frames', 'programs', 'draw', 'lay'].map((f) => `opengl-es/${f}`),
  ...['values', 'canvas', 'elements', 'styles', 'places', 'painting', 'files', 'shapes', 'page', 'gl', 'sound', 'wasm', 'store', 'start'].map((f) => `web-page/library-${f}`),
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
const FAILED = 8n; // `doing` in machines/javascript/javascript.ugm

// What a page says of its tests, or what it wrote when it says nothing in its time.
function resultsOf(s: Session, m: WasmMachine, page: Uint8Array, most: number): Results | string {
  s.load('game', page);
  const slot = m.memSlot('said');
  let text = '';
  for (let at = 0, ms = 0; ms < most && m.reg('doing') !== FAILED; ms += AT_A_TIME) {
    s.run(AT_A_TIME * MS);
    for (const end = Number(m.reg('said_n')); at < end; at++) text += String.fromCharCode(Number(m.memValue(slot, at % 65536)));
    const said = /RESULTS (.*)\n/.exec(text);
    if (said) return JSON.parse(said[1]) as Results;
  }
  return text;
}

const AT_ONCE = 8; // tests whose files are fetched at once

type File = { name: string; bytes: Uint8Array };
// A page: its name in the result, and its files, taken with `fetch`, which gives the file of the tests at a path.
export type TestPage = { id: string; files: (fetch: (path: string) => Promise<Uint8Array>) => Promise<File[]> };

// The page that the tests' own server makes of a program (x.any.js), with the programs that it names in its first lines.
export const programPage = (path: string): TestPage => ({
  id: path,
  async files(fetch) {
    const program = await fetch(path);
    const named = [...new TextDecoder().decode(program).matchAll(/^\/\/ META: script=(.*)$/gm)].map((m) => new URL(m[1], `file:///${path}`).pathname.slice(1));
    const script = (f: string): string => `<script src="/${f}"></script>`;
    const page = `<!DOCTYPE html><meta charset=utf-8>${['resources/testharness.js', 'resources/testharnessreport.js', ...named].map(script).join('')}<div id=log></div>${script(path)}`;
    return [{ name: 'index.html', bytes: new TextEncoder().encode(page) }, { name: path, bytes: program }, ...await Promise.all(['resources/testharness.js', ...new Set(named)].map(async (name) => ({ name, bytes: await fetch(name) })))];
  },
});

// most: the milliseconds that a page may take on the machine.
export const webPlatformCheck = (id: string, slices: number, pages: readonly TestPage[], most: number): Check => ({
  id,
  machine: 'web-page',
  divide: { slices, units: async () => pages.map((p) => p.id) },
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    const wanted = new Set(unitsOfRun(pages.map((p) => p.id), units));
    const tests = pages.filter((p) => wanted.has(p.id));
    const fetched = new Map<string, Promise<Uint8Array>>();
    const fetch = (path: string): Promise<Uint8Array> => {
      if (!fetched.has(path)) fetched.set(path, env.fetch(FILES + path.split('/').map(encodeURIComponent).join('/')));
      return fetched.get(path)!;
    };
    const archive = async (t: TestPage): Promise<Uint8Array> => zip([...await t.files(fetch), { name: 'resources/testharnessreport.js', bytes: new TextEncoder().encode(REPORT) }]);
    let m: WasmMachine | null = null;
    const s = new Session(await webPageDesign(env), (d) => (m = wasm(d) as WasmMachine));
    s.load('letters', (await ungzipped({ name: 'letters.tar.gz', bytes: await env.fetch(LETTERS) })).bytes as Uint8Array);
    s.setInput('now', 1_766_800_000n);
    const fresh = m!.held();
    const archives: (Promise<Uint8Array> | null)[] = tests.map(() => null);
    const items: ItemResult[] = [];
    for (const [k, t] of tests.entries()) {
      for (let j = k; j < Math.min(k + AT_ONCE, tests.length); j++) archives[j] ??= archive(tests[j]);
      const page = (await archives[k])!;
      archives[k] = null;
      m!.hold(fresh);
      const got = resultsOf(s, m!, page, most);
      const failures = typeof got === 'string' ? [`it gave no result, and wrote ${JSON.stringify(got.slice(0, 300))}`]
        : [...(got[0] === null ? [] : [got[0]]), ...got[1].filter(([, status]) => status !== 0).map(([name, , message]) => `${name}: ${message}`)];
      const total = typeof got === 'string' ? 1 : Math.max(got[1].length, failures.length);
      items.push({ id: t.id, passed: total - failures.length, total, failures });
    }
    return { check: id, unit: 'page', items };
  },
});
