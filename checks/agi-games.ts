// What the checks of AGI (machines/agi) that run Sierra's own interpreter share: the demos that Sierra published, with
// the interpreter in each; games made here, byte by byte, in AGI's file formats; and the two machines that run a game's
// folder, UGM's 486 PC with Sierra's interpreter (machines/dos-pc) and AGI itself.
//
// Sierra gave the demos away to be passed on. They are fetched at test time from the ScummVM project's archive of
// demos, each held to its SHA-256, and never stored here. A made game holds the files of a demo's interpreter and
// resources of this file's own making.

import type { CheckEnv } from '../src/evidence.ts';
import type { Design } from '../src/ir.ts';
import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import { blankDisk, readFile, writeFiles } from '../web/fat.ts';
import { makeStorages, optionRom, parseSetups, rootWith, type Setups } from '../web/setup.ts';
import { unzip } from './formats.ts';
import { cacheStart, hardDiskFirst } from './dos-pc-media.ts';
import { egaBios, svgaBios, vgaBios } from './egabios.ts';
import { machineDescription } from './tiers.ts';

export type Files = Map<string, Uint8Array>;

// version: of its interpreter. seed: where the interpreter keeps the last number of its random generator, a word, from
// the start of AGIDATA.OVL in memory.
export type Demo = { id: string; title: string; version: string; seed: number; sha256: string };
const ARCHIVE = 'https://downloads.scummvm.org/frs/demos/agi/';
export const DEMOS: Demo[] = [
  { id: 'xmascard-dos-en', title: 'A Computer Christmas (1986)', version: '2.272', seed: 4987, sha256: '212d774e69e66f7539d657d135185bf93122c5007b696404228d7d9bfb60c890' },
  { id: 'agi-dos-kq3-sp1-demo-en', title: 'King’s Quest III and Space Quest demo (1986)', version: '2.277', seed: 4987, sha256: 'b4b6237062f6fee07f6b3eb3f3f177dc954a4bf1d129b42316cdfd12732a628a' },
  { id: 'agi-dos-pack5-demo-en', title: 'Demo pack 5', version: '2.425', seed: 5917, sha256: 'f132dd9a01d3c959cd79f3615bebfdd2bcd02afdf82f358c9ae35f081132cdbf' },
  { id: 'agi-dos-pack1-demo-en', title: 'Demo pack 1', version: '2.915', seed: 5895, sha256: '0ca3527580b148a6d03fa05d855c80d8c820952ed76ad7f24e58685b58236932' },
  { id: 'agi-dos-pack2-demo-en', title: 'Demo pack 2', version: '2.915', seed: 5895, sha256: 'c955e0564989de98729c7f347b657c4f8f3f96b0275cb30cffd0e2796ae4d979' },
  { id: 'agi-dos-pack3-demo-en', title: 'Demo pack 3', version: '2.917', seed: 5895, sha256: '7ba669ecf0fd80ea56e87e9ac0bafc71bb6591e5e6234500b54702bce46c2585' },
  { id: 'agi-dos-pack4-demo-en', title: 'Demo pack 4', version: '3.002.102', seed: 6035, sha256: '4e89aa3eda1b5112daa64d1cb14fe31f140ef787a947fc6f83b5f049bee0be15' },
  { id: 'kq4-dos-ni-demo-en', title: 'King’s Quest IV demo (1988)', version: '3.002.102', seed: 6035, sha256: '99b5ad09e7198adc4b961231382ed5a8f599d2d51eb481ce34548ffca7a1d2c1' },
];
export const demoOf = (version: string): Demo => DEMOS.find((d) => d.version === version)!;

export async function demoFiles(env: CheckEnv, demo: Demo): Promise<Files> {
  const url = `${ARCHIVE}${demo.id}.zip`;
  const zip = await env.fetch(url);
  if (sha256(zip) !== demo.sha256) throw new Error(`${url} is not the file whose SHA-256 is ${demo.sha256}`);
  return new Map([...(await unzip(zip))].filter(([, b]) => b.length > 0).map(([name, b]) => [name.split('/').at(-1)!.toUpperCase(), b]));
}

// ----- AGI's files --------------------------------------------------------------------------------------------------

const lo = (n: number) => n & 255;
const hi = (n: number) => (n >> 8) & 255;
const word = (n: number) => [lo(n), hi(n)];
const chars = (s: string) => [...s].map((c) => c.charCodeAt(0));

// The word that scrambles texts: in AGIDATA.OVL, it follows this table.
export const BEFORE_WORD = [4, 4, 0, 0, 0, 4, 1, 1, 1, 0, 4, 3, 0, 0, 0, 2, 1, 1, 1, 0];
export function scrambler(files: Files): { at: number; word: number[] } {
  const data = files.get('AGIDATA.OVL')!;
  const at = data.findIndex((_, i) => BEFORE_WORD.every((v, k) => data[i + k] === v)) + BEFORE_WORD.length;
  if (at < BEFORE_WORD.length) throw new Error('AGIDATA.OVL does not hold the table before the word');
  return { at, word: [...data.subarray(at, data.indexOf(0, at))] };
}
const scramble = (bytes: number[], w: number[]) => bytes.map((c, i) => c ^ w[i % w.length]);

export type Logic = { code: number[]; messages?: string[] };
export type Picture = number[][]; // a cel: its rows of colours
export type Game = {
  logics: Record<number, Logic>;
  pictures?: Record<number, number[]>;
  views?: Record<number, number[]>;
  sounds?: Record<number, number[]>;
  things?: [string, number][];
  words?: [string, number][];
};

const logicBytes = ({ code, messages = [] }: Logic, w: number[]): number[] => {
  const text: number[] = [];
  const at = messages.map((m) => {
    const here = 2 + messages.length * 2 + text.length;
    text.push(...chars(m), 0);
    return here;
  });
  return [...word(code.length), ...code, messages.length, ...word(2 + messages.length * 2 + text.length), ...at.flatMap(word), ...scramble(text, w)];
};

// A view. A loop is its cels, or the number of the loop that it mirrors.
export function view(loops: (Picture[] | number)[], clear = 15, description = ''): number[] {
  const base = 5 + loops.length * 2;
  const at: number[] = [];
  const data: number[] = [];
  loops.forEach((loop, i) => {
    if (typeof loop === 'number') {
      at.push(at[loop]);
      return;
    }
    at.push(base + data.length);
    const mirrored = loops.includes(i as never);
    const cels = loop.map((rows) => {
      const packed = rows.flatMap((r) => {
        const out: number[] = [];
        let end = r.length;
        while (end > 0 && r[end - 1] === clear) end--;
        for (let x = 0; x < end;) {
          let n = 1;
          while (x + n < end && n < 15 && r[x + n] === r[x]) n++;
          out.push((r[x] << 4) | n);
          x += n;
        }
        return [...out, 0];
      });
      // Sierra's interpreter mirrors a cel where it lies, so a mirrored one leaves room to grow.
      return [rows[0].length, rows.length, clear | (mirrored ? 0x80 | (i << 4) : 0), ...packed, ...(mirrored ? new Array(rows.length * 3).fill(0) : [])];
    });
    let next = 1 + cels.length * 2;
    const heads = cels.flatMap((c) => {
      const here = next;
      next += c.length;
      return word(here);
    });
    data.push(cels.length, ...heads, ...cels.flat());
  });
  const text = description === '' ? [] : [...chars(description), 0];
  return [1, 1, loops.length, ...word(text.length > 0 ? base + data.length : 0), ...at.flatMap(word), ...data, ...text];
}

function wordsTok(words: [string, number][]): number[] {
  const out: number[] = new Array(52).fill(0);
  for (let letter = 0; letter < 26; letter++) {
    const list = words.filter(([s]) => s.charCodeAt(0) - 97 === letter).sort(([a], [b]) => (a < b ? -1 : 1));
    if (list.length === 0) continue;
    out[letter * 2] = hi(out.length);
    out[letter * 2 + 1] = lo(out.length);
    let before = '';
    for (const [s, n] of list) {
      let same = 0;
      while (same < before.length && same < s.length - 1 && before[same] === s[same]) same++;
      const rest = chars(s.slice(same)).map((c) => c ^ 0x7F);
      rest[rest.length - 1] |= 0x80;
      out.push(same, ...rest, hi(n), lo(n));
      before = s;
    }
  }
  return [...out, 0];
}

function objectFile(things: [string, number][]): number[] {
  const names: number[] = [];
  const entries = things.flatMap(([name, room]) => {
    const at = things.length * 3 + names.length;
    names.push(...chars(name), 0);
    return [...word(at), room];
  });
  return [...word(things.length * 3), OBJECTS, ...entries, ...names];
}
export const OBJECTS = 16; // the highest number of a made game's animated objects

const volumeId = (files: Files) => [...files.keys()].map((n) => /^(.*)VOL\.0$/.exec(n)?.[1]).find((x) => x !== undefined)!;
const DIRECTORIES = ['LOGDIR', 'PICDIR', 'VIEWDIR', 'SNDDIR'];

// A resource as a volume holds it, not packed.
const inVolume = (data: number[], version3: boolean) => [0x12, 0x34, 0, ...word(data.length), ...(version3 ? word(data.length) : []), ...data];
const entryOf = (at: number) => [(at >> 16) & 15, hi(at), lo(at)];

// The folder of a made game, with the interpreter of `demo`, whose files are `held`.
export function gameFolder(demo: Demo, held: Files, g: Game): Files {
  const w = scrambler(held).word;
  const id = volumeId(held);
  const version3 = id !== '';
  const files: Files = new Map([...held].filter(([n]) => !n.startsWith(`${id}VOL.`)));
  const volume: number[] = [];
  const directory = (r: Record<number, number[]>): number[] => {
    const out: number[] = new Array((Math.max(0, ...Object.keys(r).map(Number)) + 1) * 3).fill(255);
    for (const [n, data] of Object.entries(r)) {
      out.splice(Number(n) * 3, 3, ...entryOf(volume.length));
      volume.push(...inVolume(data, version3));
    }
    return out;
  };
  const logics = Object.fromEntries(Object.entries(g.logics).map(([n, l]) => [n, logicBytes(l, w)]));
  const dirs = [logics, g.pictures ?? {}, g.views ?? {}, g.sounds ?? {}].map(directory);
  if (version3) {
    let at = 8;
    const heads = dirs.flatMap((d) => {
      const here = at;
      at += d.length;
      return word(here);
    });
    files.set(`${id}DIR`, Uint8Array.from([...heads, ...dirs.flat()]));
  } else {
    dirs.forEach((d, i) => files.set(DIRECTORIES[i], Uint8Array.from(d)));
  }
  files.set(`${id}VOL.0`, Uint8Array.from(volume));
  // Interpreters from version 2.4 on read a scrambled OBJECT.
  const things = objectFile(g.things ?? [['?', 0]]);
  files.set('OBJECT', Uint8Array.from(parseFloat(demo.version) >= 2.4 ? scramble(things, w) : things));
  files.set('WORDS.TOK', Uint8Array.from(wordsTok(g.words ?? [['anyword', 1], ['rol', 9999], ['look', 2], ['tree', 3], ['the', 0]])));
  return files;
}

// Version 3's packing: codes of 9 to 11 bits, least significant bit first; 256 starts a new table, 257 ends.
function unpack(data: Uint8Array, length: number): number[] {
  const out: number[] = [];
  let bit = 0;
  let width = 9;
  let table: number[][] = [];
  let before: number[] | null = null;
  const restart = () => {
    table = Array.from({ length: 258 }, (_, i) => (i < 256 ? [i] : []));
    width = 9;
    before = null;
  };
  restart();
  while (out.length < length) {
    let code = 0;
    for (let i = 0; i < width; i++, bit++) code |= ((data[bit >> 3] >> (bit & 7)) & 1) << i;
    if (code === 256) restart();
    else if (code === 257) break;
    else {
      const s: number[] = code < table.length ? table[code] : [...before!, before![0]];
      out.push(...s);
      if (before && table.length < 2048) table.push([...before, s[0]]);
      before = s;
      if (table.length > (1 << width) - 1 && width < 11) width++;
    }
  }
  return out.slice(0, length);
}

// A game's folder with `code` put before the code of its logic 0, which is added to its first volume.
export function withPrefix(files: Files, code: number[]): Files {
  const id = volumeId(files);
  const version3 = id !== '';
  const dirName = version3 ? `${id}DIR` : 'LOGDIR';
  const dir = files.get(dirName)!.slice();
  const entry = version3 ? dir[0] | (dir[1] << 8) : 0;
  const from = files.get(`${id}VOL.${dir[entry] >> 4}`)!;
  const at = ((dir[entry] & 15) << 16) | (dir[entry + 1] << 8) | dir[entry + 2];
  const length = from[at + 3] | (from[at + 4] << 8);
  const packed = version3 ? from[at + 5] | (from[at + 6] << 8) : length;
  const head = version3 ? 7 : 5;
  let logic = [...from.subarray(at + head, at + head + packed)];
  if (packed !== length) {
    logic = unpack(Uint8Array.from(logic), length);
    // A packed logic's texts are not scrambled, and one that is not packed has them scrambled.
    const messages = 2 + (logic[0] | (logic[1] << 8));
    const text = messages + 3 + logic[messages] * 2;
    logic = [...logic.slice(0, text), ...scramble(logic.slice(text), scrambler(files).word)];
  }
  const own = logic[0] | (logic[1] << 8);
  const made = [...word(own + code.length), ...code, ...logic.slice(2)];
  const first = files.get(`${id}VOL.0`)!;
  dir.set(entryOf(first.length), entry);
  return new Map([...files, [`${id}VOL.0`, Uint8Array.from([...first, ...inVolume(made, version3)])], [dirName, dir]]);
}

// ----- the two machines ---------------------------------------------------------------------------------------------

// Keys of the IBM PC's 83-key keyboard, each the bit of the machines' `keys` input (its code less 1).
const KEY_ROWS: [number, string, string][] = [[1, '1234567890-=', '!@#$%^&*()_+'], [15, 'qwertyuiop[]', 'QWERTYUIOP{}'], [29, "asdfghjkl;'`", 'ASDFGHJKL:"~'], [43, 'zxcvbnm,./', 'ZXCVBNM<>?'], [56, ' ', ' ']];
const KEYS: Record<string, number> = { Escape: 0, Backspace: 13, Enter: 27, F1: 58, F2: 59, F9: 66, F10: 67, Up: 71, Left: 74, Right: 76, Down: 79 };
const LEFT_SHIFT = 41;
function keyBits(key: string): bigint {
  if (key in KEYS) return 1n << BigInt(KEYS[key]);
  for (const [first, plain, shifted] of KEY_ROWS) {
    if (plain.includes(key)) return 1n << BigInt(first + plain.indexOf(key));
    if (shifted.includes(key)) return (1n << BigInt(first + shifted.indexOf(key))) | (1n << BigInt(LEFT_SHIFT));
  }
  throw new Error(`no key ${key}`);
}

// A machine that runs a game's folder.
export class Player {
  readonly session: Session;
  private readonly second: number;
  private last: { width: number; height: number; rgba: Uint8Array } | null = null;
  constructor(session: Session) {
    this.session = session;
    this.second = Number(session.info.clock!.num) / Number(session.info.clock!.den);
  }
  run(seconds: number): void {
    const f = this.session.run(Math.round(this.second * seconds)).frames.at(-1);
    if (f) this.last = f;
  }
  press(key: string): void {
    const bits = keyBits(key);
    const shift = bits & (1n << BigInt(LEFT_SHIFT));
    if (shift) {
      this.session.setInput('keys', shift);
      this.run(0.03);
    }
    this.session.setInput('keys', bits);
    this.run(0.06);
    this.session.setInput('keys', 0n);
    this.run(0.06);
  }
  // The screen of 320 x 200, each pixel as 0xRRGGBB, a little later, when what is drawn now has been shown.
  screen(): Uint32Array {
    this.run(0.05);
    const { width, height, rgba } = this.last!;
    return Uint32Array.from({ length: 64000 }, (_, i) => {
      const p = (Math.floor((Math.floor(i / 320) * height) / 200) * width + Math.floor(((i % 320) * width) / 320)) * 4;
      return (rgba[p] << 16) | (rgba[p + 1] << 8) | rgba[p + 2];
    });
  }
}

const MADE: Record<string, Record<string, () => Uint8Array>> = { 'checks/egabios.ts': { egaBios, vgaBios, svgaBios }, 'checks/dos-pc-media.ts': { hardDiskFirst, cacheStart } };
const PC_SETUPS = 'machines/dos-pc/setups.json';
type Pc = { design: Design; setups: Setups; setup: Setups['setups'][number]; served: Map<string, Promise<Uint8Array>> };
const pcs = new WeakMap<CheckEnv, Promise<Pc>>();

async function pcOf(env: CheckEnv): Promise<Pc> {
  const setups = parseSetups(JSON.parse(await env.text(PC_SETUPS)), PC_SETUPS, (module, name) => MADE[module][name]());
  const setup = setups.setups.find((s) => s.name === 'A DOS game')!;
  const { sources } = await machineDescription(env, 'dos-pc');
  return { design: elaborate(sources, rootWith(setup, setup.roots[0], { CLOCKS: 12 })), setups, setup, served: new Map() };
}

async function served(env: CheckEnv, setups: Setups, id: string): Promise<Uint8Array> {
  const f = setups.served[id].file;
  let bytes = await env.fetch(setups.upstream[f.from].url);
  for (const s of f.steps) {
    if ('zip' in s) bytes = (await unzip(bytes)).get(s.zip)!;
    else if ('fat' in s) bytes = readFile(bytes, s.fat)!;
    else if ('range' in s) bytes = bytes.slice(s.range[0], s.range[0] + s.range[1]);
    else if ('option_rom' in s) bytes = optionRom(bytes, s.option_rom);
    else throw new Error(`served ${id}: these checks take no file out of an ISO image`);
  }
  return bytes;
}

// Sierra's interpreter, started from the game's folder on UGM's 486 PC.
export async function sierra(env: CheckEnv, files: Files): Promise<Player> {
  if (!pcs.has(env)) pcs.set(env, pcOf(env));
  const pc = await pcs.get(env)!;
  const s = new Session(pc.design, wasm);
  const command = files.has('SIERRA.COM') || files.has('SIERRA.BAT') ? 'SIERRA' : 'AGI';
  const once = (id: string) => {
    if (!pc.served.has(id)) pc.served.set(id, served(env, pc.setups, id));
    return pc.served.get(id)!;
  };
  const made = await makeStorages(pc.setups, pc.setup, () => null, once, [...files].map(([path, bytes]) => ({ path, bytes })), command, Object.fromEntries(s.info.media.map((m) => [m.name, m.bytes])));
  for (const [name, bytes] of Object.entries(made)) s.load(name, bytes);
  return new Player(s);
}

// AGI, given the same folder. With `font`, the 8 x 8 shapes of characters 32 to 126, it draws those letters in place of
// its own.
export async function agi(env: CheckEnv, files: Files, root = 'agi_game', font: Uint8Array | null = null): Promise<Player> {
  let { sources } = await machineDescription(env, 'agi');
  if (font) sources = sources.map((s) => ({ ...s, text: s.text.replace(/const FONT.*?\n\];/s, `const FONT: u8[760] = [${[...font].join(', ')}];`) }));
  const s = new Session(elaborate(sources, root), wasm);
  s.load('disk', writeFiles(blankDisk(s.info.media[0].bytes), [...files].map(([path, bytes]) => ({ path, bytes }))));
  return new Player(s);
}
