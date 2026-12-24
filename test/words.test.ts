// Finding and changing the words of a running machine (src/words.ts): in every way in which bytes hold letters that it
// knows, and in games that people have published, which are changed and played again.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { applyMod, byteOf, codesFor, diffMod, elaborate, findIn, findWords, interpreter, isAscii, joinAlphabets, memoryBytes, readText, Rewind, Session, sha256, sourcesOf, textsIn, type Alphabet, type Design } from '../src/index.ts';
import { wasm } from '../src/wasm.ts';
import { backupOf, bios, cartridge, GAMES, type Console } from '../checks/homebrew.ts';
import { FILES as GAME_BOY_FILES } from '../checks/game-boy-test-roms.ts';
import { NES_FILES } from '../checks/accuracycoin.ts';
import { FILES as GBA_FILES, root as gbaRoot } from '../checks/gba-ares.ts';
import { nodeEnv } from './corpus.ts';

const CAPITALS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
// Bytes without a meaning, the same ones in every run: a 32-bit xorshift's.
function noise(length: number, seed = 1): Uint8Array {
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
    out[i] = seed >>> 11;
  }
  return out;
}
const write = (bytes: Uint8Array, a: Alphabet, at: number, text: string): void => codesFor(a, text, [...text].length).forEach((c, k) => { bytes[byteOf(a, at, k)] = c; });
const alphabet = (base: number, scale: number, more: Record<string, number> = {}, order = 1, step = 1): Alphabet =>
  ({ order, step, codes: { ...Object.fromEntries([...CAPITALS].map((c, i) => [c, (base + i * scale) & 255])), ...more } });

test('words are found in any codes that follow each other, in any order of bytes and any distance between letters', () => {
  for (const [width, order, step] of [[8, 1, 1], [8, 1, 2], [8, 1, 4], [8, 1, 8], [8, 2, 1], [16, 1, 1], [16, 2, 1], [16, 1, 2], [32, 4, 1], [32, 1, 4], [64, 8, 1]]) {
    for (const scale of [1, 2]) for (const base of [0x0a, 0x80, 0xf7]) {
      const kept = alphabet(base, scale, { ' ': (base + 200) & 255 }, order, step);
      const bytes = noise(16384);
      const at = 4001;
      write(bytes, kept, at, 'PRESS START BUTTON');
      const found = findIn(bytes, width, 'PRESS START BUTTON');
      const how = `width ${width}, order ${order}, step ${step}, scale ${scale}, A ${base}`;
      assert.equal(found.length, 1, how);
      assert.equal(byteOf(found[0].alphabet, found[0].at), byteOf(kept, at), how);
      assert.equal(readText(bytes, found[0].alphabet, found[0].at, 18), 'PRESS START BUTTON', how);
      for (const c of `${CAPITALS} `) assert.equal(found[0].alphabet.codes[c], kept.codes[c], how);
    }
  }
});

test('words across the blocks that a memory is looked through in, and at both its ends, are found', () => {
  const kept = alphabet(0x90, 1, {}, 2);
  const bytes = noise(2 ** 21 + 64);
  const places = [0, 2 ** 20 - 5, 2 ** 20 + 40, bytes.length - 8];
  for (const at of places) write(bytes, kept, at, 'CONTINUE');
  assert.deepEqual(findIn(bytes, 16, 'CONTINUE').filter((p) => p.alphabet.order === 2).map((p) => p.at), places);
});

test('a word that ends in the zeros after a memory\'s content is found whole', () => {
  const bytes = new Uint8Array(4096);
  write(bytes, alphabet(0xe7, 1), 100, 'BANANAZ'); // Z is 0
  assert.equal(readText(bytes, findIn(bytes, 8, 'BANANAZ')[0].alphabet, 100, 7), 'BANANAZ');
});

test('words that repeat enough characters are found in codes that follow no order', () => {
  const codes = Object.fromEntries([...'PRESTABUON '].map((c, i) => [c, (i * 73 + 5) & 255]));
  const bytes = noise(16384);
  write(bytes, { order: 1, step: 1, codes }, 700, 'PRESS START BUTTON');
  const [found] = findIn(bytes, 8, 'PRESS START BUTTON');
  assert.equal(found.at, 700);
  assert.deepEqual(found.alphabet.codes, codes);
  assert.deepEqual(findIn(bytes, 8, 'BEST PAR'), []); // says too little
});

test('ASCII is known as such, whichever letters the words are typed in, and finds words that say too little by themselves', () => {
  const bytes = noise(16384);
  bytes.set(new TextEncoder().encode('Game Over, Player 1!'), 500);
  bytes.set(new TextEncoder().encode('GO'), 900);
  for (const [words, at, shown] of [['Game Over', 500, 'Game Over'], ['PLAYER', 511, 'layer']] as const) {
    const [found] = findIn(bytes, 8, words === 'PLAYER' ? 'LAYER' : words);
    assert.equal(found.at, words === 'PLAYER' ? at + 1 : at);
    assert.ok(isAscii(found.alphabet));
    assert.equal(readText(bytes, found.alphabet, found.at, shown.length), shown);
  }
  assert.ok(findIn(bytes, 8, 'GO').some((p) => p.at === 900));
  // Capitals typed as small letters are read as the capitals that they are.
  bytes.set(new TextEncoder().encode('CONTINUE'), 1200);
  const [capitals] = findIn(bytes, 8, 'continue');
  assert.equal(readText(bytes, capitals.alphabet, 1200, 8), 'CONTINUE');
});

test('an alphabet found once finds other words, and learns the characters that they have', () => {
  const kept = alphabet(0x40, 1, { ' ': 0xfe, '!': 0x3f });
  const bytes = noise(16384);
  write(bytes, kept, 100, 'NEW GAME');
  write(bytes, kept, 200, 'GO');
  write(bytes, kept, 300, 'WELL DONE!');
  const [first] = findIn(bytes, 8, 'NEW GAME');
  assert.ok(findIn(bytes, 8, 'GO', first.alphabet).some((p) => p.at === 200 && p.alphabet === first.alphabet));
  assert.equal(readText(bytes, first.alphabet, 300, 10), 'WELL DONE{3F}');
  const [more] = findIn(bytes, 8, 'WELL DONE!', first.alphabet);
  const both = joinAlphabets(first.alphabet, more.alphabet)!;
  assert.equal(readText(bytes, both, 300, 10), 'WELL DONE!');
  assert.equal(joinAlphabets(first.alphabet, alphabet(0x41, 1)), null);
  assert.equal(joinAlphabets(first.alphabet, { ...first.alphabet, step: 2 }), null);
});

test('the texts of an alphabet are read, those nearest to a place first, and written over in place', () => {
  const kept = alphabet(0x0a, 1, { ' ': 0x24 });
  const bytes = new Uint8Array(4096).fill(0xff);
  write(bytes, kept, 100, 'PRESS START');
  write(bytes, kept, 130, 'NEW GAME');
  write(bytes, kept, 145, 'OPTIONS   SOUND');
  write(bytes, kept, 200, 'AAAAAAAA'); // no text
  write(bytes, kept, 210, 'ABA');
  const read = (holding = ''): string[] => textsIn(bytes, kept, 145, holding).texts.map((t) => t.text);
  assert.deepEqual(read(), ['OPTIONS', 'NEW GAME', 'SOUND', 'PRESS START']);
  assert.deepEqual(read('game'), ['NEW GAME']);
  assert.deepEqual(textsIn(bytes, kept, 145, '', 1), { count: 4, texts: [{ at: 145, length: 7, text: 'OPTIONS' }] });
  // Signs beside a text that none starts or ends with are no part of it, and may be other numbers of the game's.
  const signs = new TextEncoder().encode('\x00)Press Start"(\x00"(Answer "yes")!"\x00');
  const written = findIn(signs, 8, 'Press Start')[0].alphabet;
  assert.deepEqual(textsIn(signs, written, 0).texts.map((t) => t.text), ['Press Start', '"(Answer "yes")!"']);
  // Without the code of a space, one unknown code between words keeps them one text.
  const { ' ': _, ...letters } = kept.codes;
  const unspaced = { ...kept, codes: letters };
  assert.deepEqual(textsIn(bytes, unspaced, 100).texts.map((t) => t.text), ['PRESS{24}START', 'NEW{24}GAME', 'OPTIONS', 'SOUND']);
  // What is read can be written: any text of the same length gives itself back, and changes nothing else.
  const before = bytes.slice();
  codesFor(unspaced, 'PRESS{24}ENTER', 11).forEach((c, k) => { bytes[byteOf(kept, 100, k)] = c; });
  assert.equal(readText(bytes, kept, 100, 11), 'PRESS ENTER');
  assert.deepEqual([...bytes].flatMap((b, i) => (b === before[i] ? [] : [i])), [106, 107, 108, 109, 110]);
  assert.deepEqual(codesFor(kept, 'go', 4), [0x10, 0x18, 0x24, 0x24]);
  assert.throws(() => codesFor(unspaced, 'GO', 4), /space is not known yet, so the new text must have 4 characters, and that has 2/);
  assert.throws(() => codesFor(kept, 'PLAYER ONE', 4), /room for 4 characters, and that has 10/);
  assert.throws(() => codesFor(kept, 'GO!?', 4), /code for “!”, “\?” is not known yet/);
  // A brace of the game's own is told by its code, so that it is not taken for one that starts a code.
  bytes.set(new TextEncoder().encode('a{41}b'), 300);
  const ascii = findIn(new TextEncoder().encode('hello there'), 8, 'hello there')[0].alphabet;
  assert.equal(readText(bytes, ascii, 300, 6), 'a{7B}41}b');
  assert.deepEqual(codesFor(ascii, 'a{7B}41}b', 6), [...bytes.subarray(300, 306)]);
});

test('of several places that hold the same words, the one that the words shown came from is told', () => {
  // The machine copies the bytes at 0x80 of its cartridge to its screen, over and over.
  const design = elaborate([{ file: 'copy.ugm', text: `component copy {
    mem rom: u8[256];
    mem screen: u8[16];
    mem table: u8[4];
    reg at: u4;
    host clock main(ticks = 96000);
    host media cartridge(memory = rom);
    tick { screen[at] = rom[zext(at, 8) + 0x80]; at = at + 1; table[0] = rom[0]; }
  }` }], 'copy');
  const s = new Session(design);
  const bytes = noise(256);
  for (const at of [0x20, 0x80, 0xc0]) bytes.set(new TextEncoder().encode('NEW GAME'), at);
  s.load('cartridge', bytes);
  const rewind = new Rewind(s, 2 ** 24);
  s.run(1000);
  const places = findWords(design, s.machine, 'NEW GAME');
  assert.deepEqual(places.map((p) => `${p.path} ${p.at}`), ['rom 32', 'rom 128', 'rom 192', 'screen 0']);
  const cell = (k: number) => ({ slot: s.machine.memSlot(places[k].path), index: places[k].at });
  assert.deepEqual(sourcesOf(rewind, cell(3), [0, 1, 2].map(cell), interpreter), [cell(1)]);
  assert.deepEqual(sourcesOf(rewind, cell(3), [0, 2].map(cell), interpreter), []);
});

// Published games (checks/homebrew.ts), powered on and left alone for `frames` pictures. Each keeps the words in its
// cartridge and, as it shows them, in the memory `screen`, in codes that differ from the cartridge's in some of them.
const PLAYED: { on: Console; file: string; frames: number; words: string; instead: string; ascii: boolean; screen: string; rows: number }[] = [
  { on: 'nes', file: 'croom/croom.nes', frames: 110, words: 'Accident at Hombon Lab', instead: 'Unfall im Hombon-Labor', ascii: true, screen: 'ciram', rows: 8 },
  { on: 'nes', file: 'cybercoaster/cybercoaster.nes', frames: 110, words: 'CLOCKWORK CATS', instead: 'CUCKOO CLOCKS', ascii: false, screen: 'ciram', rows: 8 },
  { on: 'dmg', file: 'carazu/carazu.gb', frames: 110, words: 'NEW GAME', instead: 'NOUVEAU', ascii: true, screen: 'board.ppu.vram', rows: 8 },
];
const PICTURE_TICKS: Record<Console, number> = { nes: 341 * 262, dmg: 70224, cgb: 70224, gba: 280896 };
const SOURCES: Record<Console, readonly string[]> = { dmg: GAME_BOY_FILES, cgb: GAME_BOY_FILES, gba: GBA_FILES, nes: NES_FILES };

async function designOf(on: Console, rom: Uint8Array): Promise<Design> {
  const sources = await Promise.all(SOURCES[on].map(async (file) => ({ file, text: await nodeEnv.text(file) })));
  return elaborate(sources, on === 'gba' ? gbaRoot(backupOf(rom)) : on);
}
async function played(on: Console, design: Design, rom: Uint8Array, frames: number): Promise<{ session: Session; picture: Uint8Array; width: number }> {
  const session = new Session(design, wasm);
  if (on === 'gba') session.load('bios', await bios(nodeEnv));
  session.load('cartridge', rom);
  const shown = session.run(PICTURE_TICKS[on] * frames).frames.at(-1)!;
  return { session, picture: shown.rgba, width: shown.width };
}

for (const { on, file, frames, words, instead, ascii, screen, rows } of PLAYED) {
  test(`the words of ${file} are found, and changed in its cartridge they are what it shows`, async () => {
    const rom = await cartridge(nodeEnv, on, GAMES[on].find((g) => g.file === file)!);
    const design = await designOf(on, rom);
    const before = await played(on, design, rom, frames);
    const places = findWords(design, before.session.machine, words);
    const medium = design.mems[design.host.media.find((m) => m.name === 'cartridge')!.mem].path;
    // The likeliest place is in the cartridge, and there is one on the screen.
    const [place] = places;
    assert.equal(place.path, medium);
    assert.equal(isAscii(place.alphabet), ascii);
    const there = places.find((p) => p.path === screen)!;
    assert.ok(there);
    assert.ok(textsIn(memoryBytes(design, before.session.machine, medium), place.alphabet, place.at).texts[0].text.includes(words));
    // Changed, as a mod that holds nothing of the game.
    const edited = rom.slice();
    codesFor(place.alphabet, instead, words.length).forEach((c, k) => { edited[byteOf(place.alphabet, place.at, k)] = c; });
    const base = new Map([['storage:cartridge', rom]]);
    const mod = diffMod(on, base, new Map([['storage:cartridge', edited]]));
    const applied = applyMod(mod, base, { machine: on, root: on, content: {}, lenses: [] }).contents.get('storage:cartridge')!;
    assert.equal(sha256(applied), sha256(edited));
    const after = await played(on, design, applied, frames);
    assert.equal(readText(memoryBytes(design, after.session.machine, screen), there.alphabet, there.at, words.length), instead.padEnd(words.length));
    // The picture differs in the rows of that line alone.
    const differ = new Set<number>();
    for (let i = 0; i < before.picture.length; i++) if (before.picture[i] !== after.picture[i]) differ.add(Math.floor(i / 4 / before.width));
    assert.ok(differ.size > 0 && Math.max(...differ) - Math.min(...differ) < rows, [...differ].join(' '));
  });
}

test('of two places in a published game that hold the words of its menu, the one that the menu came from is told', async () => {
  const words = '1 Player Story';
  const rom = await cartridge(nodeEnv, 'nes', GAMES.nes.find((g) => g.file === 'croom/croom.nes')!);
  const design = await designOf('nes', rom);
  const session = new Session(design, wasm);
  session.load('cartridge', rom);
  const rewind = new Rewind(session, 2 ** 26);
  for (let k = 0; k < 11; k++) {
    session.run(PICTURE_TICKS.nes * 10);
    rewind.capture();
  }
  const m = session.machine;
  const places = findWords(design, m, words);
  const cells = places.filter((p) => p.path === 'cart.file').map((p) => ({ slot: m.memSlot(p.path), index: byteOf(p.alphabet, p.at) }));
  assert.equal(cells.length, 2);
  const screen = places.find((p) => p.path === 'ciram')!;
  const found = sourcesOf(rewind, { slot: m.memSlot('ciram'), index: screen.at }, cells, wasm);
  assert.equal(found.length, 1);
  // Changed there, and there alone, the menu of a game started anew has the other letter.
  for (const { index } of cells) {
    const edited = rom.slice();
    edited[index] = '2'.charCodeAt(0);
    const { session: s } = await played('nes', design, edited, 110);
    const shown = readText(memoryBytes(design, s.machine, 'ciram'), screen.alphabet, screen.at, words.length);
    assert.equal(shown, index === found[0].index ? '2 Player Story' : words);
  }
});
