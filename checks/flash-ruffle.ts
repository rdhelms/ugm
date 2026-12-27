// The tests of Ruffle (https://ruffle.rs) that compare traced lines, on machines/flash, on the WebAssembly tier: its own, of
// ActionScript 1 and 2 and of ActionScript 3 (MIT OR Apache-2.0), those that it took from Mozilla's Shumway (Apache-2.0),
// and those that it made of Adobe's own tests of ActionScript 3 (MPL-2.0). Each test is a movie, what it does being done to it
// (keys, the mouse, text, the clipboard), and the lines that Adobe's player traced for it. The unit of the result is one
// test: it passes when the machine traces the same lines, and where the test itself allows numbers to be near instead of
// equal, near ones.
//
// The movie and the files beside it are given to the machine as a person can give them, in a .zip archive. The date is the
// one that Ruffle's runner gives its tests, in a zone 5 hours and 45 minutes east of UTC.

import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { elaborate } from '../src/index.ts';
import type { Design } from '../src/ir.ts';
import { wasm, type WasmMachine } from '../src/wasm.ts';
import { inflated, zip } from '../web/zip.ts';
import { AVM1, AVM2, AVMPLUS, SHUMWAY } from './flash-ruffle-tests.ts';

const REVISION = '406411b2570d542934b45c2adad69d8db9bf4a5f';
const FILES = `https://raw.githubusercontent.com/ruffle-rs/ruffle/${REVISION}`;
const SOURCES = [
  'webassembly/float', 'webassembly/number', 'lua/elementary', 'deflate/inflate', 'lzma/lzma', 'jpeg/jpeg', 'mp3/mp3',
  ...['abc', 'as3', 'avm2', 'bitmaps', 'classes', 'compile', 'draw', 'fields', 'filters', 'flash', 'input', 'library', 'loading', 'movies', 'natives', 'player', 'shown-classes', 'sound', 'stage'].map((f) => `flash/${f}`),
];

const TICKS_MS = 256; // ticks in a millisecond of the machine
const DATE = 981_152_406; // seconds after 1970 began
const ZONE = 345; // minutes
const AFTER = 10_000; // milliseconds that a test may take beyond its frames at 1 frame a second
const MORE = 10; // frames that a test may go on beyond its own while it still lacks lines that Adobe's player traced
const NEVER = (1n << 48n) - 1n; // a time that no test comes to
const LONG_AGO = 1000n; // milliseconds since the button of the mouse was pressed before, too many for a double click

export async function flashDesign(env: CheckEnv): Promise<Design> {
  return elaborate(await Promise.all(SOURCES.map(async (s) => ({ file: `machines/${s}.ugm`, text: await env.text(`machines/${s}.ugm`) }))), 'flash');
}

// ----- what is done to a movie -------------------------------------------------------------------------------------

type Place = [x: number, y: number];
type Happening =
  | { type: 'Wait' | 'FocusLost' }
  | { type: 'MouseMove'; pos: Place }
  | { type: 'MouseDown' | 'MouseUp'; pos: Place; btn: 'Left' | 'Right' | 'Middle'; index?: number }
  | { type: 'MouseWheel'; lines?: number; pixels?: number }
  | { type: 'KeyDown' | 'KeyUp'; key: string | Record<string, string> }
  | { type: 'TextInput'; codepoint: string }
  | { type: 'TextControl'; code: string }
  | { type: 'SetClipboardText'; text: string };

// The code and the character of each key that Ruffle names; a letter or a sign is { Char } and one of the number pad { Numpad }.
const KEYS: Record<string, [code: number, character?: number]> = {
  ArrowDown: [40], ArrowLeft: [37], ArrowRight: [39], ArrowUp: [38], Backspace: [8, 8], CapsLock: [20], Delete: [46, 127], End: [35], Enter: [13, 13],
  Escape: [27, 27], F1: [112], F2: [113], F3: [114], F4: [115], F5: [116], F6: [117], F7: [118], F8: [119], F9: [120], Home: [36], Insert: [45], LeftAlt: [18],
  LeftControl: [17], LeftShift: [16], NumLock: [144], NumpadDelete: [46, 127], NumpadDown: [40], NumpadEnd: [35], NumpadHome: [36], NumpadInsert: [45],
  NumpadLeft: [37], NumpadPageDown: [34], NumpadPageUp: [33], NumpadRight: [39], NumpadUp: [38], PageDown: [34], PageUp: [33], Pause: [19],
  RightControl: [17], RightShift: [16], ScrollLock: [145], Space: [32, 32], Tab: [9, 9],
};
const SIGNS: Record<string, number> = {
  ';': 186, ':': 186, '=': 187, '+': 187, ',': 188, '<': 188, '-': 189, _: 189, '.': 190, '>': 190, '/': 191, '?': 191, '`': 192, '~': 192, '[': 219, '{': 219,
  '\\': 220, '|': 220, ']': 221, '}': 221, "'": 222, '"': 222, '!': 49, '@': 50, '#': 51, $: 52, '%': 53, '^': 54, '&': 55, '*': 56, '(': 57, ')': 48, ' ': 32,
};
const PAD: Record<string, number> = { '*': 106, '+': 107, '-': 109, '.': 110, '/': 111 };
const CONTROLS = [
  'MoveLeft', 'MoveLeftWord', 'MoveLeftLine', 'MoveLeftDocument', 'MoveRight', 'MoveRightWord', 'MoveRightLine', 'MoveRightDocument', 'SelectLeft', 'SelectLeftWord',
  'SelectLeftLine', 'SelectLeftDocument', 'SelectRight', 'SelectRightWord', 'SelectRightLine', 'SelectRightDocument', 'SelectAll', 'Copy', 'Paste', 'Cut', 'Backspace', 'Enter', 'Delete',
];
const BUTTONS = { Left: 1n, Right: 2n, Middle: 3n };

function keyOf(key: string | Record<string, string>): [code: number, character: number] {
  if (typeof key === 'string') return [KEYS[key]?.[0] ?? 0, KEYS[key]?.[1] ?? 0];
  const [[kind, sign]] = Object.entries(key);
  const character = sign.charCodeAt(0);
  if (kind === 'Numpad') return [character >= 48 && character < 58 ? character + 48 : PAD[sign] ?? 0, character];
  const upper = sign.toUpperCase();
  return [/^[A-Z0-9]$/.test(upper) ? upper.charCodeAt(0) : SIGNS[sign] ?? 0, character];
}

// What happens, as the player takes it (`happen` in machines/flash/player.ugm). `scale`: the pixels of the screen for each
// of the movie.
function words(e: Happening, scale: number): bigint[] {
  const bits = (v: number, n: number): bigint => BigInt.asUintN(n, BigInt(Math.trunc(v)));
  const twips = (v: number, n: number): bigint => BigInt.asUintN(n, BigInt(Math.round((v * 20) / scale)));
  const is = (kind: bigint, rest: bigint): bigint => (kind << 60n) | rest;
  switch (e.type) {
    case 'MouseMove': return [is(1n, (twips(e.pos[0], 30) << 30n) | twips(e.pos[1], 30))];
    case 'MouseDown': case 'MouseUp': return [is(e.type === 'MouseDown' ? 2n : 3n, (twips(e.pos[0], 28) << 32n) | (BUTTONS[e.btn] << 30n) | twips(e.pos[1], 30))];
    case 'MouseWheel': return [is(4n, bits(e.lines ?? Math.sign(e.pixels!) * Math.max(1, Math.abs(e.pixels!) / 100), 30))];
    case 'KeyDown': case 'KeyUp': {
      const [code, character] = keyOf(e.key);
      return [is(e.type === 'KeyDown' ? 5n : 6n, (BigInt(code) << 30n) | BigInt(character))];
    }
    case 'TextInput': return Array.from({ length: e.codepoint.length }, (_, i) => is(7n, BigInt(e.codepoint.charCodeAt(i))));
    case 'TextControl': return [is(8n, BigInt(CONTROLS.indexOf(e.code)))];
    case 'FocusLost': return [is(9n, 0n)];
    case 'SetClipboardText':
      return e.text === '' ? [is(10n, 3n << 30n)] : Array.from({ length: e.text.length }, (_, i) => is(10n, (i ? 0n : 1n << 30n) | BigInt(e.text.charCodeAt(i))));
    default: return [];
  }
}

// ----- one test ----------------------------------------------------------------------------------------------------

const [HALTED, IDLE, AT_MOVIE] = [12n, 10n, 8n]; // values of `doing` in machines/flash/player.ugm

type Test = { frames: number; scale: number; font: Uint8Array | null; file: Uint8Array; happenings: Happening[]; loads: boolean; tells: boolean; wants: string };

// Runs a movie from the state in which the machine waits for one, and gives the text that it traced, or why it ended.
function traced(m: WasmMachine, d: Design, test: Test): { text: string; ended: string | null } {
  const reg = (name: string): bigint => m.reg(`player.${name}`);
  const set = (name: string, v: bigint): void => m.setReg(`player.${name}`, v);
  const run = (ticks: number): void => { m.run(ticks, [], () => false); };
  if (test.font) m.writeMemory(m.memSlot('player.own_font'), Uint32Array.from(test.font), 0);
  m.writeMemory(m.memSlot('player.file'), Uint32Array.from(test.file), 0);
  set('file_size', BigInt(test.file.length));
  m.setInput('now', BigInt(DATE));
  set('clock_zone', BigInt(ZONE));
  const slot = m.memSlot('player.traced');
  const kept = new Uint32Array(d.mems[slot].size);
  let text = '';
  let at = 0;
  const take = (): void => {
    const end = Number(reg('traced_n'));
    if (end === at) return;
    m.copyMemory(slot, kept);
    for (; at < end; at++) text += String.fromCharCode(kept[at % kept.length]);
  };
  const stopped = (): boolean => reg('doing') === HALTED;
  // Whether frame `n` has been shown and nothing is left to do before the next one.
  const rests = (n: number): boolean => reg('doing') === IDLE && Number(reg('frame_done')) >= n && reg('frame_due') === 0n && reg('load_state') === 0n
    && reg('happened_from') === reg('happened_to') && !(reg('waking') === 1n && reg('wake_at') <= reg('now'));
  let left = (test.frames * 1000 + AFTER) * TICKS_MS;
  const until = (done: () => boolean, ticks: number): void => {
    for (; left > 0 && !stopped() && !done(); left -= ticks) {
      run(ticks);
      // The date stands still but for the machine's own time.
      set('clock_ms', BigInt(DATE) * 1000n - reg('now'));
      take();
    }
  };
  set('traces', test.tells ? 1n : 0n);
  // What is done to a movie that loads others comes once they are there.
  const later = test.loads && test.happenings.length ? 2 : 0;
  const lacks = (): boolean => text.length < test.wants.length && test.wants.startsWith(text.replace(/\r/g, '\n'));
  let next = 0;
  for (let n = 1; n <= test.frames + later || (n <= test.frames + MORE && lacks()); n++) {
    until(() => rests(n), TICKS_MS);
    if (n > later && next < test.happenings.length) {
      // The next frame waits until all has been done.
      const due = reg('next_frame_at');
      set('next_frame_at', NEVER);
      while (next < test.happenings.length) {
        const e = test.happenings[next++];
        if (e.type === 'Wait') break;
        if (e.type === 'MouseDown') {
          // `index`: how many times the button was pressed there just before.
          if (e.index) set('press_row', BigInt(e.index - 1));
          set('pressed_ms', e.index ? reg('now') : BigInt.asUintN(32, reg('now') - LONG_AGO));
        }
        for (const w of words(e, test.scale)) {
          set('event_in', w);
          set('event_put', 1n);
          run(1);
        }
        until(() => reg('happened_from') === reg('happened_to'), 16);
      }
      until(() => rests(n), 64);
      set('next_frame_at', due);
      take();
    }
    if (stopped()) return { text, ended: `the player stopped with fault ${reg('fault')}` };
    if (left <= 0) return { text, ended: `frame ${n} was not shown in the time that a test has` };
  }
  return { text, ended: null };
}

// ----- comparing ---------------------------------------------------------------------------------------------------

// Where a test allows it, how near the numbers must be, and which parts of a line are numbers.
type Near = { epsilon: number; relative: number; bare: boolean; patterns: RegExp[] };

function nearOf(toml: string): Near | null {
  if (!toml.includes('[approximations]')) return null;
  const number = (name: string): number => Number(new RegExp(`${name}\\s*=\\s*([\\d.e+-]+)`).exec(toml)?.[1] ?? Number.EPSILON);
  const patterns = /number_patterns\s*=([^]*?)(\n\[|$)/.exec(toml)?.[1] ?? '';
  return {
    epsilon: number('epsilon'), relative: number('max_relative'), bare: /bare_numbers\s*=\s*true/.test(toml),
    patterns: [...patterns.matchAll(/'([^']*)'|"((?:[^"\\]|\\.)*)"/g)].map((x) => new RegExp(x[1] ?? x[2].replace(/\\\\/g, '\\'), 'g')),
  };
}

function sameLine(got: string, want: string, near: Near | null): boolean {
  if (got === want) return true;
  if (!near) return false;
  const close = (x: string, y: string): boolean => {
    const [a, b] = [Number(x), Number(y)];
    return a === b || (Number.isNaN(a) && Number.isNaN(b)) || Math.abs(a - b) <= near.epsilon || Math.abs(a - b) <= near.relative * Math.max(Math.abs(a), Math.abs(b));
  };
  if (near.bare && got.trim() !== '' && want.trim() !== '' && !Number.isNaN(Number(want))) return close(got, want);
  return near.patterns.some((p) => {
    const [a, b] = [[...got.matchAll(p)], [...want.matchAll(p)]];
    return a.length > 0 && a.length === b.length && got.replace(p, '#') === want.replace(p, '#') && a.every((x, i) => close(x[1], b[i][1]));
  });
}

const linesOf = (text: string): string[] => text.replace(/\n+$/, '').split('\n');

function difference(got: string[], want: string[], near: Near | null): string | null {
  const i = want.findIndex((line, k) => k >= got.length || !sameLine(got[k], line, near));
  if (i < 0 && got.length === want.length) return null;
  const at = i < 0 ? want.length : i;
  const say = (line: string | undefined): string => (line === undefined ? 'nothing' : JSON.stringify(line.slice(0, 100)));
  return `line ${at + 1} of ${want.length}: traced ${say(got[at])}, not ${say(want[at])}`;
}

// ----- the check ---------------------------------------------------------------------------------------------------

// The files of a test, each fetched at the revision.
async function filesOf(env: CheckEnv, directory: string, name: string, files: string[]): Promise<Map<string, Uint8Array>> {
  const at = `${FILES}/tests/tests/swfs/${directory}/${name}`;
  return new Map(await Promise.all(['test.swf', 'test.toml', 'output.txt', ...files].map(
    async (f) => [f, await env.fetch(`${at}/${f.split('/').map(encodeURIComponent).join('/')}`)] as [string, Uint8Array],
  )));
}

const AT_ONCE = 8; // tests whose files are fetched at once

const ruffle = (id: string, directory: string, list: typeof AVM1): Check => ({
  id,
  machine: 'flash',
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    const text = new TextDecoder();
    const d = await flashDesign(env);
    const m = wasm(d) as WasmMachine;
    for (let i = 0; i < 4000 && m.reg('player.doing') !== AT_MOVIE; i++) m.run(1024, [], () => false);
    const waiting = m.held();
    const font = async (): Promise<Uint8Array> => {
      const packed = await env.fetch(`${FILES}/core/assets/notosans.subset.ttf.gz`); // despite its name, not in gzip's form
      return new Uint8Array(await inflated(new Blob([packed as BlobPart])).arrayBuffer());
    };
    const items: ItemResult[] = [];
    const tests = list.filter((t) => !units || units.includes(t.name));
    const fetched = tests.map(() => null as Promise<Map<string, Uint8Array>> | null);
    for (const [k, { name, files }] of tests.entries()) {
      for (let j = k; j < Math.min(k + AT_ONCE, tests.length); j++) fetched[j] ??= filesOf(env, directory, tests[j].name, tests[j].files);
      const all = (await fetched[k])!;
      fetched[k] = null;
      const toml = text.decode(all.get('test.toml'));
      const beside = files.filter((f) => f !== 'input.json');
      const near = nearOf(toml);
      const want = text.decode(all.get('output.txt')).replace(/\r/g, '').replace(/\n+$/, '');
      if (k > 0) m.hold(waiting);
      const got = traced(m, d, {
        frames: Number(/num_(?:frames|ticks)\s*=\s*(\d+)/.exec(toml)?.[1] ?? 1),
        scale: Number(/scale_factor\s*=\s*([\d.]+)/.exec(toml)?.[1] ?? 1),
        font: /with_default_font\s*=\s*true/.test(toml) ? await font() : null,
        file: zip(['test.swf', ...beside].map((f) => ({ name: f, bytes: all.get(f)! }))),
        loads: beside.some((f) => /\.(swf|png|jpg|gif)$/.test(f)),
        tells: !/mode = "Release"/.test(toml),
        wants: want,
        happenings: files.includes('input.json') ? JSON.parse(text.decode(all.get('input.json'))) : [],
      });
      const wrong = [difference(linesOf(got.text.replace(/\r/g, '\n').replace(/\0/g, '')), linesOf(want), near), got.ended].filter((x) => x !== null);
      items.push({ id: name, passed: wrong.length === 0 ? 1 : 0, total: 1, failures: wrong });
    }
    return { check: this.id, unit: 'test', items };
  },
});

export const flashRuffle = ruffle('flash-ruffle', 'avm1', AVM1);
export const flashRuffle3 = ruffle('flash-ruffle-as3', 'avm2', AVM2);
export const flashShumway = ruffle('flash-shumway', 'from_shumway', SHUMWAY);
// Adobe's tests are three checks, so that several hosts can share the work: those of the language that ActionScript 3 has in
// common with JavaScript (ECMA-262, 3rd edition), those of what it adds, and the others.
const adobes = (part: string): typeof AVMPLUS => AVMPLUS.filter(({ name }) => (/^(ecma3|as3)(?=\/)/.exec(name)?.[1] ?? 'other') === part);
export const flashAdobeEcma3 = ruffle('flash-adobe-ecma3', 'from_avmplus', adobes('ecma3'));
export const flashAdobeAs3 = ruffle('flash-adobe-as3', 'from_avmplus', adobes('as3'));
export const flashAdobeOther = ruffle('flash-adobe-other', 'from_avmplus', adobes('other'));
