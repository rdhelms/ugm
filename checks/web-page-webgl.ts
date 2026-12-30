// Reruns the conformance tests of WebGL 1 and 2 (https://github.com/KhronosGroup/WebGL, sdk/tests, MIT), at a fixed revision, on
// machines/web-page, which draws with machines/opengl-es and machines/glsl, on the WebAssembly tier (the other tiers agree with it by
// the machines' tier agreement checks, checks/tiers.ts). The makers of the browsers keep these tests together: a browser that has WebGL
// has to pass them. The files are fetched at test time.
//
// Each test is a page with a program that calls WebGL, looks at what it answers and at the dots that it drew, and says of each of its
// comparisons whether it is right. It is given to the machine with the files that it names, in a .zip archive. The unit of the result is
// one page: it passes when it says that it is done and that none of its comparisons was wrong.

import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm, type WasmMachine } from '../src/wasm.ts';
import { ungzipped, zip } from '../web/zip.ts';
import { unitsOfRun } from './singlestep.ts';
import { LETTERS, webPageDesign } from './web-platform-tests.ts';
import { PAGES } from './web-page-webgl-pages.ts';

const REVISION = '2b9666b8a8d14939e0f3133b6b1e74f0e41b8d4b';
const FILES = `https://raw.githubusercontent.com/KhronosGroup/WebGL/${REVISION}/sdk/tests/`;

// Files that the tests' own programs name: those that every page may need, and those that a page may need whose address the pattern is in.
const OF_ALL = ['js/js-test-pre.js', 'js/js-test-post.js', 'js/webgl-test-utils.js', ...['fragmentShader.frag', 'uniformBlockShader.frag', 'uniformBlockShader.vert', 'vertexShader.vert'].map((f) => `resources/${f}`)];
const OF_SOME: [RegExp, string[]][] = [
  [/\/offscreencanvas\//, ['js/tests/canvas-tests-utils.js']],
  [/\/state\/gl-object-get-calls/, ['boolUniformShader.vert', 'intUniformShader.vert', 'uintUniformShader.vert', 'floatUniformShader.vert', 'matUniformShader.vert', 'matForWebGL2UniformShader.vert',
    ...['samplerUniformShader.frag', 'samplerForWebGL2UniformShader.frag', 'noopUniformShader.vert', 'noopUniformShader.frag', 'noopUniformShaderES3.vert', 'noopUniformShaderES3.frag']].map((f) => `resources/${f}`)],
  [/\/svg_image\//, ['resources/red-green.svg']],
  [/\/image\/|with-image/, ['resources/red-green.png', 'resources/red-green-blue-cyan-4x4.png']],
  [/\/image_bitmap_from_(image|blob)\//, ['resources/red-green-semi-transparent.png', 'resources/red-green-128x128-linear-profile.jpg']],
  [/video/, ['resources/red-green.mp4', 'resources/red-green.webmvp8.webm', 'resources/red-green.bt601.vp9.webm']],
];
// Names in the texts of the pages that no file has.
const NO_FILES = /demos\/google|template\.[vf]s|720p\.png|^\.vp9/;

// The text of a page names files from its own directory, or files of resources/ by their names alone.
function filesOf(page: string, text: string): string[] {
  const from = page.slice(0, page.lastIndexOf('/') + 1);
  const named = [...text.matchAll(/["'(]([\w./-]+\.(?:js|css|png|jpe?g|gif|bmp|webp|svg|webm|mp4|vert|frag|vs|fs))["')?]/g)].map((m) => m[1]).filter((n) => !NO_FILES.test(n));
  const paths = named.map((n) => (n.includes('/') || !/\.(png|jpe?g|svg|webm|mp4)$/.test(n) ? new URL(n, `file:///${from}`).pathname.slice(1) : `resources/${n}`));
  return [...new Set([...OF_ALL, ...OF_SOME.filter(([where]) => where.test(page)).flatMap(([, files]) => files), ...paths])];
}

// Put at the front of a page: it takes the place of the page that holds a browser's results, and says in the page's address, as that
// page does, which version of WebGL is meant.
const harness = (version: number): string => `<script>
window.webglTestHarness = {
  reportResults(url, right, message, skipped) { if (right && !skipped) this.right++; else console.log('WRONG ' + message); },
  notifyFinished() { console.log('DONE ' + this.right); }, right: 0 };
window.onerror = message => { console.log('WRONG ' + message); };
history.replaceState(null, '', '?webglVersion=${version}&quiet=1');</script>`;

const MS = 384; // ticks in a millisecond of the machine
const AT_A_TIME = 20; // milliseconds
const MOST = 120_000; // milliseconds that a page may take
const FAILED = 8n; // `doing` in machines/javascript/javascript.ugm
const AT_ONCE = 8; // pages whose files are fetched at once

function resultOf(s: Session, m: WasmMachine, id: string, page: Uint8Array): ItemResult {
  s.load('game', page);
  const slot = m.memSlot('said');
  let text = '';
  let done: RegExpExecArray | null = null;
  for (let at = 0, ms = 0; ms < MOST && !done && m.reg('doing') !== FAILED; ms += AT_A_TIME) {
    s.run(AT_A_TIME * MS);
    for (const end = Number(m.reg('said_n')); at < end; at++) text += String.fromCharCode(Number(m.memValue(slot, at % 65536)));
    done = /^DONE (\d+)$/m.exec(text);
  }
  const failures = text.split('\n').filter((l) => /^(WRONG|Uncaught)/.test(l));
  if (!done) failures.push(`it did not say that it is done, and wrote ${JSON.stringify(text.slice(0, 300))}`);
  const right = done ? Number(done[1]) : 0;
  return { id, passed: right, total: right + failures.length, failures };
}

export const webPageWebgl: Check = {
  id: 'web-page-webgl',
  machine: 'web-page',
  divide: { slices: 8, units: async () => PAGES },
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    const wanted = new Set(unitsOfRun(PAGES, units));
    const pages = PAGES.filter((p) => wanted.has(p));
    const fetched = new Map<string, Promise<Uint8Array>>();
    const fetch = (path: string): Promise<Uint8Array> => {
      if (!fetched.has(path)) fetched.set(path, env.fetch(FILES + path));
      return fetched.get(path)!;
    };
    const archive = async (page: string): Promise<Uint8Array> => {
      const text = new TextDecoder().decode(await fetch(page));
      const files = await Promise.all(filesOf(page, text).filter((f) => f !== page).map(async (name) => ({ name, bytes: await fetch(name) })));
      const first = `<!DOCTYPE html><script>location.href = '${page}';</script>`;
      const own = text.replace(/<script/i, `${harness(page.startsWith('conformance2/') ? 2 : 1)}<script`);
      return zip([...files, { name: page, bytes: new TextEncoder().encode(own) }, { name: 'index.html', bytes: new TextEncoder().encode(first) }]);
    };
    let m: WasmMachine | null = null;
    const s = new Session(await webPageDesign(env), (d) => (m = wasm(d) as WasmMachine));
    s.load('letters', (await ungzipped({ name: 'letters.tar.gz', bytes: await env.fetch(LETTERS) })).bytes as Uint8Array);
    s.setInput('now', 1_766_800_000n);
    const fresh = m!.held();
    const archives: (Promise<Uint8Array> | null)[] = pages.map(() => null);
    const items: ItemResult[] = [];
    for (const [k, page] of pages.entries()) {
      for (let j = k; j < Math.min(k + AT_ONCE, pages.length); j++) archives[j] ??= archive(pages[j]);
      const given = (await archives[k])!;
      archives[k] = null;
      m!.hold(fresh);
      items.push(resultOf(s, m!, page, given));
    }
    return { check: this.id, unit: 'page', items };
  },
};
