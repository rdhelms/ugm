// The Z-machine's input, dictionary, status line and saved games, on story files of version 3 assembled here (czech,
// the evidence of machines/zmachine/claims.json, types nothing and saves nothing).

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Session } from '../src/index.ts';
import { screenReader } from '../checks/zmachine-czech.ts';
import { machineDesign, root } from './load.ts';

const design = machineDesign('zmachine_v3', 'zmachine');
const read = screenReader(readFileSync(join(root, 'machines/kit/font.ugm'), 'utf8'));
const FRAME = 4096;

// Z-characters of lowercase letters and spaces, packed three to a word, the last word marked (S3.2).
function zstring(text: string): number[] {
  const z = [...text].map((c) => (c === ' ' ? 0 : c.charCodeAt(0) - 0x61 + 6));
  while (z.length % 3 !== 0 || z.length === 0) z.push(5);
  const out: number[] = [];
  for (let k = 0; k < z.length; k += 3) {
    const w = (k + 3 === z.length ? 0x8000 : 0) | (z[k] << 10) | (z[k + 1] << 5) | z[k + 2];
    out.push(w >> 8, w & 0xff);
  }
  return out;
}

const DICTIONARY = 0x300;
const TEXT = 0x380;
const PARSE = 0x3a0;
const CODE = 0x400;
const WORDS = ['look', 'take']; // in the order of their encoded forms

// A story of version 3: no objects but one, 240 globals at 0x100, a dictionary of WORDS with "." as a separator, a
// text buffer of 20 characters and a parse table of 4 words, and `code` from 0x400 (where it starts).
function story(code: number[]): Uint8Array {
  const s = new Uint8Array(0x800);
  const word = (at: number, v: number) => { s[at] = v >> 8; s[at + 1] = v & 0xff; };
  s[0] = 3;
  word(0x04, CODE); // high memory
  word(0x06, CODE); // the first instruction
  word(0x08, DICTIONARY);
  word(0x0a, 0x40); // objects: 31 default properties, then object 1, whose properties are at 0xa0
  word(0x0c, 0x100); // globals
  word(0x0e, CODE); // static memory
  word(0x18, 0x2f0); // abbreviations, of which there is one, "look"
  word(0x2f0, 0x2f4 / 2);
  s.set(zstring('look'), 0x2f4);
  word(0x1a, s.length / 2);
  word(0x40 + 62 + 7, 0xa0);
  s.set([1, 0x2e, 7], DICTIONARY);
  word(DICTIONARY + 3, WORDS.length);
  WORDS.forEach((w, k) => s.set(zstring(w), DICTIONARY + 5 + k * 7));
  s[TEXT] = 20;
  s[PARSE] = 4;
  s.set(code, CODE);
  let sum = 0;
  for (let k = 0x40; k < s.length; k++) sum += s[k];
  word(0x1c, sum & 0xffff);
  return s;
}

const G = 0x10; // global variable 0
const print = (text: string) => [0xb2, ...zstring(text)];
const printNum = (v: number) => [0xe6, 0xbf, v];
const quit = [0xba];

function run(s: Session, frames: number): string[] {
  const out = s.run(FRAME * frames);
  return read(out.frames[out.frames.length - 1].rgba);
}

function type(s: Session, text: string): void {
  const KEYS = 'abcdefghijklmnopqrstuvwxyz0123456789 \r';
  for (const c of text) {
    s.setInput('keys', 1n << BigInt(KEYS.indexOf(c)));
    s.run(FRAME);
    s.setInput('keys', 0n);
    s.run(FRAME);
  }
}

test('zmachine: read takes a typed line, shows the status line, and looks its words up in the dictionary', () => {
  const s = new Session(design);
  s.load('story', story([
    ...print('say'),
    0xe4, 0x0f, TEXT >> 8, TEXT & 0xff, PARSE >> 8, PARSE & 0xff, // read TEXT PARSE
    0xd0, 0x1f, PARSE >> 8, PARSE & 0xff, 1, G, // loadb PARSE 1 -> G: the count of words
    ...printNum(G),
    ...print(' '),
    0xcf, 0x1f, PARSE >> 8, PARSE & 0xff, 1, G, // loadw PARSE 1 -> G: the dictionary entry of the first word
    ...printNum(G),
    ...print(' '),
    0xcf, 0x1f, PARSE >> 8, PARSE & 0xff, 3, G, // loadw PARSE 3 -> G: that of the second
    ...printNum(G),
    ...quit,
  ]));
  const waiting = run(s, 10);
  assert.equal(waiting[0].trim(), 'Score: 0  Moves: 0');
  assert.equal(waiting[24], 'say_');
  type(s, 'take lamp\r');
  const screen = run(s, 10);
  assert.equal(screen[23], 'saytake lamp');
  assert.equal(screen[24], `2 ${DICTIONARY + 5 + 7} 0`);
});

test('zmachine: after a text whose last Z-character picks an abbreviation, the instruction that follows it runs', () => {
  const s = new Session(design);
  s.load('story', story([0xb2, 0x80, 0x20, 0xe5, 0x7f, 0x2e, ...quit])); // a space, abbreviation 0; print_char "."
  assert.match(run(s, 2).join('\n'), / look\./);
});

test('zmachine: a saved game crosses the host boundary in the save memory, and restore continues from it', () => {
  // restore; print "no"; store G 7; save; print_num G; quit. Without a saved game, restore fails and the story goes
  // on to save; with one, the story continues after the save instruction with G restored.
  const code = [0xb6, 0xc2, ...print('no'), 0x0d, G, 7, 0xb5, 0xc2, ...printNum(G), ...quit];
  const first = new Session(design);
  first.load('story', story(code));
  assert.equal(run(first, 30)[24], 'no7');
  const saved = first.read('saved');
  assert.equal(saved[10], 1);
  const second = new Session(design);
  second.load('story', story(code));
  second.load('saved', saved);
  assert.equal(run(second, 30)[24], '7');
});
