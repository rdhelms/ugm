// Reruns a sample of test262, the test suite of the ECMAScript standard (https://github.com/tc39/test262, BSD-3-Clause), at a
// fixed revision, on machines/javascript on the WebAssembly tier (the other tiers agree with it by the machine's tier agreement
// check, checks/tiers.ts). The suite is fetched at test time.
//
// The sample is each fourth of the suite's tests of the language, of its standard library and of its Annex B (what web
// browsers have besides), in the order of their paths, without those that LEFT_OUT and `needsMore` name. A test runs as the
// suite's INTERPRETING.md says: after the suite's own harness, in strict mode and outside of it unless it asks for one of them, and as
// a module if it says so. It passes when it ends without an error, or with the error that it asks for, in every mode that it runs in.
// The unit of the result is one test.

import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { elaborate } from '../src/index.ts';
import type { Design } from '../src/ir.ts';
import { wasm, type WasmMachine } from '../src/wasm.ts';
import { unzip } from '../web/zip.ts';
import { unitsOfRun } from './singlestep.ts';

const REVISION = '3bdf15a6e251c469fea90cc613486b84272785a7';
const SUITE = `https://codeload.github.com/tc39/test262/zip/${REVISION}`;
const EVERY = 4;

export const JAVASCRIPT = [
  'webassembly/float', 'webassembly/number', 'lua/elementary',
  ...['javascript', 'names', 'text', 'objects', 'lex', 'parse', 'compile', 'run', 'natives', 'match', 'library'].map((f) => `javascript/${f}`),
];
export async function javascriptDesign(env: Pick<CheckEnv, 'text'>, root: string, others: string[]): Promise<Design> {
  return elaborate(await Promise.all([...JAVASCRIPT, ...others].map(async (f) => ({ file: `machines/${f}.ugm`, text: await env.text(`machines/${f}.ugm`) }))), root);
}

// The features, as the tests name them, that machines/javascript does not have: later than the standard of 2024 or not yet in it
// (among them Temporal), threads that share memory, and the standard library for languages and countries (ECMA-402), whose
// features' names begin with "Intl".
const LEFT_OUT = new Set([
  'Temporal', 'SharedArrayBuffer', 'Atomics', 'Atomics.waitAsync', 'Atomics.pause', 'Array.fromAsync', 'Float16Array', 'Math.sumPrecise', 'RegExp.escape', 'ShadowRealm',
  'arraybuffer-transfer', 'await-dictionary', 'canonical-tz', 'decorators', 'error-stack-accessor', 'explicit-resource-management', 'immutable-arraybuffer', 'import-bytes',
  'import-defer', 'import-text', 'iterator-sequencing', 'joint-iteration', 'json-parse-with-source', 'legacy-regexp', 'nonextensible-applies-to-private',
  'iterator-chunking', 'iterator-includes', 'Iterator.prototype.join', 'regexp-buffer-boundaries', 'regexp-duplicate-named-groups', 'regexp-modifiers', 'regexp-v-flag', 'resizable-arraybuffer', 'source-phase-imports', 'source-phase-imports-module-source',
  'tail-call-optimization', 'uint8array-base64', 'upsert',
  // What the suite's host must give a test: another global object beside the first, and a value like document.all.
  'cross-realm', 'IsHTMLDDA', 'caller',
]);
// Whether a test needs more of the suite's host than the names below: other global objects, threads, or a buffer's memory taken away.
const needsMore = (text: string): boolean => /\$262\.(createRealm|agent|detach|AbstractModule)|detachArrayBuffer/.test(text);
const HOST = "var $262 = { global: globalThis, evalScript(s) { return (0, eval)(s); }, gc() {} };\n";

// ----- what a test says of itself -----------------------------------------------------------------------------------------------------

type Asks = { flags: string[]; features: string[]; includes: string[]; error: string | null; atRun: boolean };
function asksOf(text: string): Asks {
  const said = /\/\*---([\s\S]*?)---\*\//.exec(text)?.[1] ?? '';
  const list = (key: string): string[] => {
    const inline = new RegExp(`^${key}:\\s*\\[([^\\]]*)\\]`, 'm').exec(said);
    if (inline) return inline[1].split(',').map((x) => x.trim()).filter(Boolean);
    const lines = new RegExp(`^${key}:\\s*\\n((?:\\s+- .*\\n?)+)`, 'm').exec(said);
    return lines ? lines[1].split('\n').map((x) => x.replace(/^\s*- /, '').trim()).filter(Boolean) : [];
  };
  return {
    flags: list('flags'), features: list('features'), includes: list('includes'),
    error: /negative:\s*\n(?:\s+.*\n)*?\s+type:\s*(\w+)/.exec(said)?.[1] ?? null, atRun: /phase:\s*runtime/.test(said),
  };
}

// ----- the suite's files ----------------------------------------------------------------------------------------------------------------

type Suite = { files: Map<string, string>; tests: string[] };
let suite: { env: CheckEnv; read: Promise<Suite> } | null = null;
async function read(env: CheckEnv): Promise<Suite> {
  const text = new TextDecoder();
  const top = `test262-${REVISION}/`;
  const files = new Map((await unzip(await env.fetch(SUITE))).files.map((f) => [f.name.slice(top.length), text.decode(f.bytes)]));
  const all = [...files.keys()].filter((f) => /^test\/(language|built-ins|annexB)\/.*\.js$/.test(f) && !f.includes('_FIXTURE')).sort();
  const taken = all.filter((f) => {
    const { features, flags } = asksOf(files.get(f)!);
    return !features.some((x) => LEFT_OUT.has(x) || x.startsWith('Intl')) && !flags.includes('CanBlockIsFalse') && !needsMore(files.get(f)!);
  });
  return { files, tests: taken.filter((_, i) => i % EVERY === 0) };
}
function suiteOf(env: CheckEnv): Promise<Suite> {
  if (suite?.env !== env) suite = { env, read: read(env) };
  return suite.read;
}

// ----- running a program ----------------------------------------------------------------------------------------------------------------

const [ASK, REST, FAILED] = [4, 3, 8]; // `doing` in machines/javascript/javascript.ugm
const TICKS = 64; // run at a time
const MOST_TICKS = 500_000; // in which a program must end
const UNITS = 2000; // of what it prints that are read

class Bench {
  private readonly m: WasmMachine;
  private readonly fresh: ReturnType<WasmMachine['held']>;
  constructor(d: Design) {
    this.m = wasm(d) as WasmMachine;
    this.m.setInput('time', new BigUint64Array(new Float64Array([1_766_800_000_000]).buffer)[0]);
    for (let i = 0; i < 100_000 && this.doing() !== ASK; i++) this.m.run(1, [], () => false);
    if (this.doing() !== ASK) throw new Error('the library did not come to its end');
    this.fresh = this.m.held();
  }
  private doing(): number { return Number(this.m.reg('doing')); }
  // What a program prints, or a part of the library that gets the library's own functions (`part`).
  prints(program: string, part: boolean): string {
    const m = this.m;
    m.hold(this.fresh);
    const bytes = new TextEncoder().encode(program);
    m.writeMemory(m.memSlot('vm.given'), Uint32Array.from(bytes));
    m.setInput('given_n', BigInt(part ? 2 ** 32 - bytes.length : bytes.length));
    let end = 'it did not end';
    for (let ran = 0; ran < MOST_TICKS; ran += TICKS) {
      m.run(TICKS, [], () => false);
      if (this.doing() === REST) { end = ''; break; }
      if (this.doing() === FAILED) { end = 'the machine failed'; break; }
    }
    m.setInput('given_n', 0n);
    let text = '';
    for (let i = 0, n = Math.min(Number(m.reg('printed_n')), UNITS); i < n; i++) text += String.fromCharCode(Number(m.memValue(m.memSlot('printed'), i)));
    return end === '' ? text : `${text}Uncaught ${end}`;
  }
}

// The text of a string of JavaScript, in the characters that the library may have.
const quoted = (x: unknown): string => JSON.stringify(x).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

// The path that `name` has, seen from the file `from`.
function beside(from: string, name: string): string {
  const path = from.split('/').slice(0, -1);
  for (const part of name.split('/')) if (part === '..') path.pop(); else if (part !== '.') path.push(part);
  return path.join('/');
}

// A test that is a module or imports some: a part of the library that finds modules among the suite's files, runs `before` as a
// program, and then the test.
function hosted(files: Map<string, string>, test: string, text: string, before: string, module: boolean): string {
  const texts: Record<string, string> = {};
  const look = (path: string, content: string): void => {
    if (path in texts) return;
    texts[path] = content;
    for (const m of content.matchAll(/['"`](\.{1,2}\/[^'"`\s]+)['"`]/g)) if (files.has(beside(path, m[1]))) look(beside(path, m[1]), files.get(beside(path, m[1]))!);
  };
  look(test, text);
  for (const m of text.matchAll(/[\w-]+_FIXTURE\.\w+/g)) if (files.has(beside(test, m[0]))) look(beside(test, m[0]), files.get(beside(test, m[0]))!);
  return `(({ world, print, moduleHost, runModule, errorReport }) => {
    const texts = ${quoted(texts)};
    moduleHost.find = (name, from) => { const p = (from || ${quoted(test)}).split('/'); p.pop(); for (const x of name.split('/')) if (x === '..') p.pop(); else if (x !== '.') p.push(x); return p.join('/'); };
    moduleHost.load = k => { if (texts[k] === undefined) throw new world.TypeError('no file ' + k); return texts[k]; };
    %apply(%compile(${quoted(before)}, 0), world, []);
    const uncaught = e => print('Uncaught ' + errorReport(e) + '\\n');
    ${module ? `runModule(${quoted(test)}).then(() => {}, uncaught);` : `try { %apply(%compile(${quoted(text)}, 0), world, []); } catch (e) { uncaught(e); }`}
  })`;
}

// Why a test fails in one of its modes, or null.
function fails(bench: Bench, { files }: Suite, test: string, strict: boolean): string | null {
  const text = files.get(test)!;
  const { flags, includes, error, atRun } = asksOf(text);
  const raw = flags.includes('raw');
  const module = flags.includes('module');
  const own = strict ? `"use strict";\n${text}` : text;
  const harness = ['assert.js', 'sta.js', ...(flags.includes('async') ? ['doneprintHandle.js'] : []), ...includes].map((f) => files.get(`harness/${f}`)!);
  const before = raw ? '' : `${strict ? '"use strict";\n' : ''}${HOST}${harness.join('\n')}\n`;
  const printed = module || /import\s*(\.\w+)?\(/.test(text) ? bench.prints(hosted(files, test, own, before, module), true) : bench.prints(before + text, false);
  const uncaught = /Uncaught (?!\(in promise\))/.test(printed);
  if (error !== null) return new RegExp(`Uncaught ${error}\\b`).test(printed) && (atRun || !printed.includes('This statement should not be evaluated')) ? null : `it asks for ${error}, and printed ${quoted(printed.slice(0, 200))}`;
  if (uncaught || (flags.includes('async') && !printed.includes('Test262:AsyncTestComplete'))) return `it printed ${quoted(printed.slice(0, 200))}`;
  return null;
}

// ----- the check ------------------------------------------------------------------------------------------------------------------------

export const javascriptTest262: Check = {
  id: 'javascript-test262',
  machine: 'javascript',
  divide: { slices: 5, units: async (env) => (await suiteOf(env)).tests },
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    const s = await suiteOf(env);
    const bench = new Bench(await javascriptDesign(env, 'javascript_bench', ['javascript/bench']));
    const items = unitsOfRun(s.tests, units).map((test): ItemResult => {
      const { flags } = asksOf(s.files.get(test)!);
      const modes = flags.some((f) => ['raw', 'noStrict', 'module'].includes(f)) ? [false] : flags.includes('onlyStrict') ? [true] : [false, true];
      const failures = modes.map((strict) => [strict, fails(bench, s, test, strict)] as const).filter(([, why]) => why !== null).map(([strict, why]) => `${strict ? 'in strict mode ' : ''}${why}`);
      return { id: test, passed: failures.length === 0 ? 1 : 0, total: 1, failures };
    });
    return { check: this.id, unit: 'test', items };
  },
};
