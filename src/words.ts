// Finding the words of a running game, and writing others in their place. A person types words that the game shows, and
// UGM finds where the machine keeps them, whatever codes the game has for its letters: a game's own codes differ from
// ASCII, but most give the letters of an alphabet codes that follow each other, so the distances between the codes of the
// words typed are known where the codes are not. The place found tells the game's codes, and with them all the other texts
// around it can be read and written. Nothing here knows of a machine: a memory is looked through as bytes.

import type { Design } from './ir.ts';
import type { Executor } from './executor.ts';
import { readTarget } from './mod.ts';

// How a game writes characters in bytes. The bytes of a memory (as the host boundary encodes them: each element's lowest
// byte first) are read in groups of `order`, the last byte of each group first (1: as they lie); each character is one
// byte, `step` bytes after the one before it. `codes`: the code of each character that is known.
export type Alphabet = { order: number; step: number; codes: Readonly<Record<string, number>> };

// Words in the memory `path`: `at` is where their first character is, counted in bytes in the order in which they are read.
export type WordPlace = { path: string; at: number; alphabet: Alphabet };

// A text in a memory: the characters from `at` on, `length` of them. A code whose character is not known is written as its
// two hexadecimal digits in braces, such as {2D}.
export type Text = { at: number; length: number; text: string };

// The alphabets whose letters games give codes that follow each other.
const RUNS = ['ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz', '0123456789',
  'АБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ', 'абвгдежзийклмнопрстуфхцчшщъыьэюя', 'ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ',
  'あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをん',
  'アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲン'].map((s) => [...s]);
const STEPS = [1, 2, 4, 8];
const SCALES = [1, 2]; // how far apart the codes of two letters that follow each other are

const ASCII: Record<string, number> = Object.fromEntries(Array.from({ length: 95 }, (_, k) => [String.fromCharCode(32 + k), 32 + k]));
export const isAscii = (a: Alphabet): boolean => a.codes.A === 0x41 && a.codes.a === 0x61;

const runOf = (c: string): number => RUNS.findIndex((r) => r.includes(c));

// The byte of a memory that holds character k of a text at `at`.
export const byteOf = (a: Alphabet, at: number, k = 0): number => {
  const p = at + k * a.step;
  return p - (p % a.order) + (a.order - 1 - (p % a.order));
};

// ----- finding words -----

// Two characters of the words whose codes are `apart` (modulo 256), or are not the same (null).
type Pair = { i: number; j: number; apart: number | null };

// Calls `hit` with each place at which every pair is so, among the bytes in the order in which they are read.
const BLOCK = 2 ** 20;
function scan(bytes: Uint8Array, order: number, step: number, count: number, pairs: readonly Pair[], hit: (at: number) => void): void {
  const long = (count - 1) * step + 1;
  const [first, ...rest] = pairs;
  const a = first.i * step;
  const b = first.j * step;
  const turned = order === 1 ? null : new Uint8Array(BLOCK + Math.ceil(long / order) * order);
  for (let from = 0; from + long <= bytes.length; from += BLOCK) {
    let cells = bytes.subarray(from, from + BLOCK + long - 1);
    if (turned) {
      const n = Math.min(turned.length, bytes.length - from - ((bytes.length - from) % order));
      for (let i = 0; i < n; i += order) for (let j = 0; j < order; j++) turned[i + j] = bytes[from + i + order - 1 - j];
      cells = turned.subarray(0, Math.min(n, BLOCK + long - 1));
    }
    const end = cells.length - long;
    for (let p = 0; p <= end; p++) {
      if (((cells[p + a] - cells[p + b]) & 255) !== first.apart) continue;
      let so = true;
      for (let k = 0; so && k < rest.length; k++) {
        const { i, j, apart } = rest[k];
        const d = (cells[p + i * step] - cells[p + j * step]) & 255;
        so = apart === null ? d !== 0 : d === apart;
      }
      if (so) hit(from + p);
    }
  }
}

// What the words say of the distances between their codes: with a scale, that the letters of an alphabet follow each other
// that far apart, and without one, only that the same character has the same code and others have other codes.
function pairsOf(words: readonly string[], scale: number | null): Pair[] {
  const same: Pair[] = [];
  const other: Pair[] = [];
  const runs = words.map((c) => (scale === null ? -1 : runOf(c)));
  words.forEach((c, i) => {
    const j = runs[i] < 0 ? words.indexOf(c) : runs.indexOf(runs[i]);
    if (j < i) same.push({ i, j, apart: runs[i] < 0 ? 0 : ((RUNS[runs[i]].indexOf(c) - RUNS[runs[i]].indexOf(words[j])) * scale! + 256) & 255 });
    // (A capital may have the code of its small letter, in a game that shows one kind only.)
    else words.slice(0, i).forEach((_, k) => { if (words.indexOf(words[k]) === k && (runs[i] < 0 || runs[k] < 0)) other.push({ i, j: k, apart: null }); });
  });
  // Zeros and other bytes that repeat fail on a pair that is not the same.
  same.sort((a, b) => Number(b.apart !== 0) - Number(a.apart !== 0));
  return scale === null && same.length > 0 ? [same[0], ...other, ...same.slice(1)] : [...same, ...other];
}

// The alphabet that words tell with their codes.
function alphabetOf(words: readonly string[], codes: readonly number[], order: number, step: number, scale: number | null): Alphabet {
  const known: Record<string, number> = {};
  words.forEach((c, k) => {
    const run = scale === null ? undefined : RUNS[runOf(c)];
    if (!run) known[c] = codes[k];
    else run.forEach((x, i) => { known[x] = (codes[k] + (i - run.indexOf(c)) * scale! + 65536) & 255; });
  });
  // Words may be typed in other letters than the game has: in small ones for capitals, or in capitals for small ones.
  const [capitals, small] = RUNS;
  const instead = (typed: string[], kept: string[]): void => typed.forEach((c, i) => {
    known[kept[i]] ??= known[c];
    delete known[c];
  });
  if (known.a !== undefined && (known.a === known.A || (scale === 1 && known.a === ASCII.A))) instead(small, capitals);
  else if (scale === 1 && known.A === ASCII.a) instead(capitals, small);
  const ascii = scale === 1 && (known.A ?? known.a) !== undefined && (known.A ?? ASCII.A) === ASCII.A && (known.a ?? ASCII.a) === ASCII.a;
  return { order, step, codes: ascii ? { ...ASCII, ...known } : known };
}

// The fewest pairs by which words are found where the codes of an alphabet follow each other; and where they do not, as many
// as make it unlikely (about 1 in 100) that bytes without a meaning have them somewhere among so many.
const FEWEST = 2;
const fewestAlone = (bytes: number): number => Math.max(FEWEST + 1, Math.ceil(Math.log(bytes * 800) / Math.log(256)));

// The places of `words` in a memory of elements `width` bits wide, which hold `content`; `known`: an alphabet that the
// person has found already, by which words are found that say too little by themselves.
export function findIn(content: Uint8Array, width: number, words: string, known: Alphabet | null = null, most = Infinity): Omit<WordPlace, 'path'>[] {
  const chars = [...words.normalize('NFC')];
  const out: Omit<WordPlace, 'path'>[] = [];
  const per = Math.ceil(width / 8);
  // A memory is often larger than what is in it: the zeros at its end are left out, but for some that words may go on into.
  let end = content.length;
  while (end > 0 && content[end - 1] === 0) end--;
  const bytes = content.subarray(0, Math.min(content.length, Math.ceil(end / per) * per + 8 * per * chars.length));
  const taken = new Set<string>();
  const add = (at: number, alphabet: Alphabet): void => {
    const key = `${byteOf(alphabet, at)} ${alphabet.step}`;
    if (taken.has(key) || out.length >= most) return;
    taken.add(key);
    out.push({ at, alphabet });
  };
  // By an alphabet that is known, and by ASCII, which many games keep to.
  for (const a of [...(known ? [known] : []), ...[...new Set([1, per])].map((order) => ({ order, step: 1, codes: ASCII }))]) {
    const codes = chars.map((c) => codeOf(a, c));
    if (codes.length > 1 && codes.every((c) => c !== null)) scan(bytes, a.order, a.step, chars.length, codes.slice(1).map((c, k) => ({ i: k + 1, j: 0, apart: (c - codes[0]! + 256) & 255 })), (at) => {
      if (bytes[byteOf(a, at)] === codes[0]) add(at, a);
    });
  }
  const ways = [...new Set([1, 2, per])].flatMap((order) => STEPS.filter((step) => order === 1 || step === 1).map((step) => ({ order, step })));
  const look = (scale: number | null): void => {
    const pairs = pairsOf(chars, scale);
    if (pairs.filter((p) => p.apart !== null).length < (scale === null ? fewestAlone(bytes.length) : FEWEST)) return;
    for (const { order, step } of ways) {
      scan(bytes, order, step, chars.length, pairs, (at) => add(at, alphabetOf(chars, chars.map((_, k) => bytes[byteOf({ order, step, codes: {} }, at, k)]), order, step, scale)));
    }
  };
  SCALES.forEach(look);
  if (out.length === 0) look(null);
  return out;
}

// ----- an alphabet -----

// The characters and unknown codes ({2D}) of a text.
const partsOf = (text: string): string[] => text.normalize('NFC').match(/\{[0-9A-Fa-f]{2}\}|./gsu) ?? [];

function codeOf(a: Alphabet, part: string): number | null {
  if (part.length === 4 && part.startsWith('{')) return parseInt(part.slice(1, 3), 16);
  const of = (c: string): number | undefined => (Object.hasOwn(a.codes, c) ? a.codes[c] : undefined);
  return of(part) ?? of(part.toUpperCase()) ?? of(part.toLowerCase()) ?? null;
}

// The codes of a text that takes the place of one of `length` characters: a shorter one has spaces after it.
export function codesFor(a: Alphabet, text: string, length: number): number[] {
  const parts = partsOf(text);
  const missing = [...new Set(parts.filter((p) => codeOf(a, p) === null))];
  if (missing.length > 0) throw new Error(`the game’s code for ${missing.map((c) => (c === ' ' ? 'a space' : `“${c}”`)).join(', ')} is not known yet`);
  if (parts.length > length) throw new Error(`there is room for ${length} characters, and that has ${parts.length}`);
  if (parts.length < length && codeOf(a, ' ') === null) throw new Error(`the game’s code for a space is not known yet, so the new text must have ${length} characters, and that has ${parts.length}`);
  return Array.from({ length }, (_, k) => codeOf(a, parts[k] ?? ' ')!);
}

// Both alphabets as one, or null when they are not of one game's writing.
export function joinAlphabets(a: Alphabet, b: Alphabet): Alphabet | null {
  if (a.order !== b.order || a.step !== b.step) return null;
  for (const [c, code] of Object.entries(b.codes)) {
    if (Object.hasOwn(a.codes, c) && a.codes[c] !== code) return null;
  }
  return { ...a, codes: { ...a.codes, ...b.codes } };
}

// ----- reading texts -----

// What a text has that bytes without a meaning mostly do not: at least so many letters, so many different ones among them,
// and no more than so many times the same one in a row.
const LETTERS = 4;
const DIFFERENT = 3;
const REPEATS = 3;
const SPACES = 2; // the most spaces in a row inside a text

function charactersOf(a: Alphabet): (string | null)[] {
  const out = new Array<string | null>(256).fill(null);
  for (const [c, code] of Object.entries(a.codes)) out[code] ??= c;
  return out;
}

// The text of `length` characters from `at` on.
export function readText(bytes: Uint8Array, a: Alphabet, at: number, length: number): string {
  const chars = charactersOf(a);
  let out = '';
  for (let k = 0; k < length; k++) {
    const p = byteOf(a, at, k);
    if (p < 0 || p >= bytes.length) break;
    // (A brace itself is told by its code, since it starts an unknown one.)
    out += chars[bytes[p]] === null || chars[bytes[p]] === '{' ? `{${bytes[p].toString(16).toUpperCase().padStart(2, '0')}}` : chars[bytes[p]];
  }
  return out;
}

// Signs that a text starts or ends with. (The numbers beside a text, such as its place on the screen, are often the codes of
// others.)
const FIRST = '("\'-*<>[¿¡#$.@&+©';
const LAST = '.,!?:;-*%>])"\'+…';
const PAIRS: Record<string, string> = { ')': '(', ']': '[', '"': '"' }; // a text ends with one only when it has the other

// The texts in a memory's bytes that are written in an alphabet and hold `holding`, those nearest to the place `near`
// first, and of them the first `most`; and how many there are.
export function textsIn(bytes: Uint8Array, a: Alphabet, near: number, holding = '', most = 200): { count: number; texts: Text[] } {
  const chars = charactersOf(a);
  // What each code is: 0 unknown, 1 a character, 2 a letter, 3 a space.
  const kinds = Uint8Array.from(chars, (c) => (c === null ? 0 : c === ' ' ? 3 : runOf(c) >= 0 && !/\d/.test(c) ? 2 : 1));
  const spaced = kinds.includes(3);
  const signs = (of: string) => chars.map((c, code) => kinds[code] === 1 && !/\d/.test(c!) && !of.includes(c!));
  const notFirst = signs(FIRST);
  const notLast = signs(LAST);
  const all: { at: number; length: number }[] = [];
  const size = bytes.length - (bytes.length % a.order);
  for (let phase = 0; phase < a.step; phase++) {
    let start = -1;
    let last = -1; // the last character of the text that is neither a space nor unknown
    let letters = 0;
    let repeats = 0; // the most times that a letter came in a row in it
    const kindsOfLetter = new Set<number>();
    const within = new Set<string>(); // its characters
    let gap = 0; // the spaces or unknown codes since then
    let unknown = 0;
    let previous = -1;
    let row = 0;
    const end = (): void => {
      const length = (last - start) / a.step + 1;
      if (start >= 0 && letters >= LETTERS && letters * 2 >= length && kindsOfLetter.size >= DIFFERENT && repeats <= REPEATS) all.push({ at: start, length });
      start = previous = -1;
      kindsOfLetter.clear();
      within.clear();
      letters = repeats = gap = unknown = 0;
    };
    for (let p = phase; p < size; p += a.step) {
      const code = bytes[p - (p % a.order) + a.order - 1 - (p % a.order)];
      const kind = kinds[code];
      if (kind === 1 || kind === 2) {
        if (start < 0) {
          if (notFirst[code]) continue;
          start = p;
        }
        const opens = PAIRS[chars[code]!];
        if (!notLast[code] && (opens === undefined || within.has(opens))) last = p;
        within.add(chars[code]!);
        gap = unknown = 0;
        if (kind === 2) {
          letters++;
          kindsOfLetter.add(code);
          row = code === previous ? row + 1 : 1;
          repeats = Math.max(repeats, row);
        }
        previous = code;
        continue;
      }
      if (start < 0) continue;
      gap++;
      if (kind === 0) unknown++;
      // Where the code of a space is not known, one unknown code between two words may be it.
      if (gap > SPACES || (kind === 0 && (spaced || unknown > 1))) end();
    }
    end();
  }
  const text = (t: { at: number; length: number }): Text => ({ ...t, text: readText(bytes, a, t.at, t.length) });
  const wanted = holding.trim().toLowerCase();
  const kept: (Text | { at: number; length: number })[] = wanted === '' ? all : all.map(text).filter((t) => t.text.toLowerCase().includes(wanted));
  const away = (t: { at: number; length: number }): number => Math.max(0, t.at - near, near - (t.at + (t.length - 1) * a.step));
  kept.sort((x, y) => away(x) - away(y) || x.at - y.at);
  return { count: kept.length, texts: kept.slice(0, most).map((t) => ('text' in t ? t : text(t))) };
}

// ----- a running machine -----

// The bytes of a memory, as the host boundary encodes them.
export const memoryBytes = (d: Design, m: Executor, path: string): Uint8Array => readTarget(m, d, { memory: path });

// The places at which machine `m` keeps words, among the memories that `within` holds of, the likeliest first. Words are
// likelier where they are in an alphabet that is known or in ASCII, in the letters typed, one byte after another, and in
// content that a person loaded, of which what the machine wrote is mostly a copy.
export function findWords(d: Design, m: Executor, words: string, known: Alphabet | null = null, within: (path: string) => boolean = () => true, most = 1000): WordPlace[] {
  const media = new Set(d.host.media.map((x) => x.mem));
  const pixels = new Set(d.host.video.map((v) => v.mem));
  const count = [...words].length;
  const out: { place: WordPlace; doubt: number }[] = [];
  d.mems.forEach((mem, slot) => {
    if (mem.width < 5 || pixels.has(slot) || !within(mem.path)) return;
    const bytes = memoryBytes(d, m, mem.path);
    for (const { at, alphabet } of findIn(bytes, mem.width, words, known, most)) {
      const plain = alphabet === known || isAscii(alphabet) ? 0 : 2;
      const typed = readText(bytes, alphabet, at, count) === words ? 0 : 1;
      out.push({ place: { path: mem.path, at, alphabet }, doubt: plain + typed + (alphabet.step > 1 ? 2 : 0) + (media.has(slot) ? 0 : 1) });
    }
  });
  return out.sort((a, b) => a.doubt - b.doubt).map((x) => x.place);
}
