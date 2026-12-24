// Mods (src/mod.ts), end to end on the square machine and its original cartridge: a mod made through lenses or from
// edited bytes holds only its maker's changes, applies only to the base content it names, composes, reverts, and
// gives the same machine on every application; and a mod of an NES game made through the NES's lenses.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  applyMod, applyUndo, BASE_RUN, checkMod, compose, decode, diffMod, elaborate, encode, fix, lensEdits, withValueAt, fingerprint, MOD_FORMAT, parseLenses, parseMod,
  readContents, Session, writeContents, type Contents, type Lens, type Mod, type Value,
} from '../src/index.ts';
import { root, sources } from './load.ts';
import { ntscColor } from './nes-palette.ts';
import { nrom, picture } from './nes-programs.ts';

const FRAME = 3072;
const design = elaborate(sources('machines/square'), 'square');
const lenses = parseLenses(JSON.parse(readFileSync(join(root, 'machines/square/lenses.json'), 'utf8')), design);
const lens = (name: string): Lens => lenses.lenses.find((l) => l.name === name)!;
const CART = 'storage:cartridge';
const original = new Uint8Array(readFileSync(join(root, 'machines/square/cartridge.bin')));
const base = (): Contents => new Map([[CART, original.slice()]]);

// A mod through the lenses: the sprite becomes a cross, and colour 0 becomes orange.
const cross = [0x18, 0x18, 0x18, 0xff, 0xff, 0x18, 0x18, 0x18].map((row) => Array.from({ length: 8 }, (_, x) => (row >> (7 - x)) & 1));
const spriteMod: Mod = { format: MOD_FORMAT, machine: 'square', base: { [CART]: fingerprint(original) }, edits: [{ lens: 'sprite', path: [], value: cross }] };
const colourMod: Mod = { format: MOD_FORMAT, machine: 'square', base: { [CART]: fingerprint(original) }, edits: [{ lens: 'palette', path: [0], value: 0xff8000 }] };

// The picture the square machine draws in its second frame, from the given cartridge.
function play(cartridge: Uint8Array): { picture: string[]; hash: string } {
  const s = new Session(design);
  writeContents(s, new Map([[CART, cartridge]]));
  const f = s.run(FRAME + 1).frames[1];
  const picture: string[] = [];
  for (let y = 20; y < 28; y++) {
    let row = '';
    for (let x = 28; x < 36; x++) {
      const i = (y * 64 + x) * 4;
      row += f.rgba[i] === 0xff && f.rgba[i + 2] === (f.rgba[i + 1] === 0x80 ? 0 : 0xff) ? '#' : '.';
    }
    picture.push(row);
  }
  return { picture, hash: s.hash() };
}

test('a mod made through lenses holds only its edits, applies to its base, and changes what the machine shows', () => {
  const mod = parseMod(JSON.parse(JSON.stringify(compose(spriteMod, colourMod))));
  assert.deepEqual(checkMod(mod, base(), lenses), []);
  const text = JSON.stringify(mod);
  assert.ok(!text.includes('3c42a581'), 'the mod file holds no base bytes'); // the original sprite, as hexadecimal
  const { contents } = applyMod(mod, base(), lenses);
  const after = contents.get(CART)!;
  assert.deepEqual(decode(lens('sprite'), after), cross);
  assert.equal((decode(lens('palette'), after) as number[])[0], 0xff8000);
  assert.deepEqual(play(after).picture, ['...##...', '...##...', '...##...', '########', '########', '...##...', '...##...', '...##...']);
  assert.deepEqual(play(original).picture, ['..####..', '.#....#.', '#.#..#.#', '#......#', '#.#..#.#', '#..##..#', '.#....#.', '..####..']);
});

test('applying a mod is deterministic, and needs the person\'s own base content', () => {
  const mod = compose(spriteMod, colourMod);
  const a = applyMod(mod, base(), lenses).contents.get(CART)!;
  const b = applyMod(mod, base(), lenses).contents.get(CART)!;
  assert.deepEqual(a, b);
  assert.equal(play(a).hash, play(b).hash);
  const other = original.slice();
  other[3] ^= 1;
  assert.throws(() => applyMod(mod, new Map([[CART, other]]), lenses), /not the content this mod was made for/);
  assert.throws(() => applyMod(mod, new Map(), lenses), /which was not given/);
});

test('mods compose in order and revert exactly', () => {
  const both = compose(spriteMod, colourMod);
  // Composing is applying the edits of one mod after the other's.
  const afterSprite = applyMod(spriteMod, base(), lenses).contents;
  const stepwise = applyMod({ ...colourMod, base: { [CART]: fingerprint(afterSprite.get(CART)!) } }, afterSprite, lenses).contents;
  assert.deepEqual(applyMod(both, base(), lenses).contents, stepwise);
  // A mod applies only to the content it was made for: not to the content another mod has changed.
  assert.throws(() => applyMod(colourMod, afterSprite, lenses), /not the content this mod was made for/);
  const { contents, undo } = applyMod(both, base(), lenses);
  assert.deepEqual(applyUndo(undo, contents).get(CART), original);
  // The second of two applied mods reverts on its own, leaving the first.
  const first = applyMod(spriteMod, base(), lenses);
  const second = applyMod({ ...colourMod, base: { [CART]: fingerprint(first.contents.get(CART)!) } }, first.contents, lenses);
  assert.deepEqual(applyUndo(second.undo, second.contents), first.contents);
  assert.throws(() => compose(spriteMod, { ...colourMod, base: { [CART]: fingerprint(new Uint8Array(32)) } }), /different contents/);
});

test('a mod made from edited bytes holds only the changed bytes', () => {
  const edited = original.slice();
  edited[24] = 0xff; // the first row of the sprite
  edited.set([0x11, 0x22, 0x33], 9); // colour 3
  const mod = diffMod('square', base(), new Map([[CART, edited]]));
  assert.deepEqual(mod.edits, [{ target: CART, offset: 9, bytes: '112233' }, { target: CART, offset: 24, bytes: 'ff' }]);
  assert.deepEqual(checkMod(mod, base(), lenses), []);
  assert.deepEqual(applyMod(mod, base(), lenses).contents.get(CART), edited);
});

test('checkMod rejects a mod that carries base content', () => {
  const fp = { [CART]: fingerprint(original) };
  // A raw edit that writes back bytes the base already holds.
  const repeat: Mod = { format: MOD_FORMAT, machine: 'square', base: fp, edits: [{ target: CART, offset: 0, bytes: 'ff0000' }] };
  assert.match(checkMod(repeat, base(), lenses)[0], /repeats the base byte at offset 0/);
  // An edit that copies BASE_RUN bytes of the base elsewhere: the palette's first colours over the sprite.
  const copied = Array.from(original.subarray(0, BASE_RUN), (b) => b.toString(16).padStart(2, '0')).join('');
  const copy: Mod = { format: MOD_FORMAT, machine: 'square', base: fp, edits: [{ target: CART, offset: 24, bytes: copied }] };
  assert.match(checkMod(copy, base(), lenses).join('\n'), new RegExp(`repeats ${BASE_RUN} bytes of base content`));
  // A mod for other content.
  assert.match(checkMod({ ...repeat, base: { [CART]: fingerprint(new Uint8Array(32)) } }, base(), lenses)[0], /not the content this mod was made for/);
});

test('a mod can edit machine state through a lens', () => {
  const s = new Session(design);
  const state = readContents(s, ['register:x']);
  const mod: Mod = { format: MOD_FORMAT, machine: 'square', base: { 'register:x': fingerprint(state.get('register:x')!) }, edits: [{ lens: 'position', path: [], value: 3 }] };
  assert.deepEqual(checkMod(mod, state, lenses), []);
  writeContents(s, applyMod(mod, state, lenses).contents);
  assert.equal(s.machine.reg('x'), 3n);
});

test('lensEdits gives one edit for each number that differs, and the mod it makes gives the edited content', () => {
  const sprite = lens('sprite');
  const before = decode(sprite, original);
  const after = withValueAt(withValueAt(before, [0, 0], 1), [7, 7], 1);
  const edits = lensEdits('sprite', before, after);
  assert.deepEqual(edits, [{ lens: 'sprite', path: [0, 0], value: 1 }, { lens: 'sprite', path: [7, 7], value: 1 }]);
  assert.deepEqual(lensEdits('sprite', before, before), []);
  const mod: Mod = { format: MOD_FORMAT, machine: 'square', base: { [CART]: fingerprint(original) }, edits };
  assert.deepEqual(checkMod(mod, base(), lenses), []);
  assert.deepEqual(applyMod(mod, base(), lenses).contents.get(CART), encode(sprite, after, original));
});

test('mod files are validated', () => {
  const good = JSON.parse(JSON.stringify(spriteMod));
  assert.deepEqual(parseMod(good), spriteMod);
  assert.throws(() => parseMod({ ...good, format: 'other' }), /format is not/);
  assert.throws(() => parseMod({ ...good, base: { [CART]: 'abc' } }), /not a SHA-256 fingerprint/);
  assert.throws(() => parseMod({ ...good, base: { 'disk:x': fingerprint(original) } }), /not a target key/);
  assert.throws(() => parseMod({ ...good, edits: [{ target: 'storage:other', offset: 0, bytes: '00' }] }), /no fingerprint in base/);
  assert.throws(() => parseMod({ ...good, edits: [{ target: CART, offset: 0, bytes: 'XY' }] }), /not lowercase hexadecimal/);
  assert.throws(() => parseMod({ ...good, extra: 1 }), /unknown field "extra"/);
});

// A mod of an NES game through the NES's lenses (machines/nes/lenses.json): the cartridge file's header places its
// CHR-ROM, a tile is repainted through the lens of it, and the console draws the repainted tile.
test('a mod made through a console lens: an NES game\'s CHR-ROM tile, repainted, applied and drawn, then reverted', () => {
  const NES = elaborate(sources('machines/mos6502', 'machines/ay38910', 'machines/nes'), 'nes');
  const nesLenses = parseLenses(JSON.parse(readFileSync(join(root, 'machines/nes/lenses.json'), 'utf8')), NES);
  const boot = (): Session => {
    const s = new Session(NES);
    s.load('cartridge', nrom(picture()));
    return s;
  };
  const before = readContents(boot(), [CART]);
  const spec = nesLenses.lenses.find((l) => l.name === 'CHR-ROM tiles')!;
  const chr = fix(spec, nesLenses, (k) => before.get(k));
  const header = decode(nesLenses.lenses.find((l) => l.name === 'iNES header')!, before.get(CART)!) as Record<string, Value>;
  assert.equal(header.identifier, 'NES\u001a');
  assert.equal(header['PRG-ROM size in 16 KiB units, low byte'], 2);
  assert.equal(chr.at, (16 + 2 * 16384) * 8); // after the header and the 32 KiB of PRG-ROM
  const tiles = decode(chr, before.get(CART)!) as number[][][][];
  assert.equal(tiles.length, 1); // one 8 KiB bank
  assert.deepEqual(tiles[0][0], Array.from({ length: 8 }, () => Array(8).fill(0))); // tile 0: colour 0 everywhere
  // Tile 0 painted as a checkerboard of colours 2 and 0, starting with 2 at its top left.
  const painted = withValueAt(tiles, [0, 0], Array.from({ length: 8 }, (_, y) => Array.from({ length: 8 }, (_, x) => ((x + y) % 2 === 0 ? 2 : 0))));
  const mod: Mod = { format: MOD_FORMAT, machine: 'nes', base: { [CART]: fingerprint(before.get(CART)!) }, edits: lensEdits('CHR-ROM tiles', tiles, painted) };
  assert.equal(mod.edits.length, 32);
  assert.deepEqual(checkMod(mod, before, nesLenses), []);
  const { contents, undo } = applyMod(mod, before, nesLenses);
  const at = 16 + 2 * 16384;
  assert.deepEqual([...contents.get(CART)!.subarray(at, at + 16)], [0, 0, 0, 0, 0, 0, 0, 0, 0xaa, 0x55, 0xaa, 0x55, 0xaa, 0x55, 0xaa, 0x55]);
  assert.deepEqual(applyUndo(undo, contents), before);
  // The picture program's leftmost column of tiles is tile 0, in background palette 0: colour 0 is $0F, colour 2 $2A.
  // Line 120 is a tile's top row, whose leftmost pixel the mod paints.
  const leftColour = (s: Session): number => {
    let f = s.run(2 * 341 * 262, { untilFrame: true }).frames[0];
    for (let n = 0; n < 3; n++) f = s.run(2 * 341 * 262, { untilFrame: true }).frames[0];
    const i = 120 * 256 * 4;
    return (f.rgba[i] << 16) | (f.rgba[i + 1] << 8) | f.rgba[i + 2];
  };
  assert.equal(leftColour(boot()), ntscColor(0x0f));
  const modded = boot();
  writeContents(modded, new Map([[CART, contents.get(CART)!]]));
  assert.equal(leftColour(modded), ntscColor(0x2a));
});

test('written into a machine that keeps the length of a storage, changed content has the length that it had, unless it goes on past it', () => {
  const d = elaborate([{ file: 'keeps.ugm', text: `component keeps {
  mem rom: u8[16];
  reg size: u8;
  reg last: u8;
  host media program(memory = rom, length = size);
  tick { last = rom[0]; }
}` }], 'keeps');
  const written = (at: number, value: number): bigint => {
    const s = new Session(d);
    s.load('program', Uint8Array.of(1, 2, 0, 0));
    const c = readContents(s, ['storage:program']);
    c.get('storage:program')![at] = value;
    writeContents(s, c);
    assert.equal(s.machine.memValue(s.machine.memSlot('rom'), at), BigInt(value));
    return s.machine.reg('size');
  };
  assert.equal(written(1, 9), 4n);
  assert.equal(written(1, 0), 4n);
  assert.equal(written(6, 5), 7n);
});
