// sourcesFor (sources.ts): the sources a description needs from directories that use each other's declarations.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sourcesFor, type SourceDirectory } from '../src/sources.ts';
import { machineSources } from './load.ts';

const dir = (name: string, ...texts: string[]): SourceDirectory => ({ name, sources: texts.map((text, i) => ({ file: `${name}/${i}.ugm`, text })) });
const files = (dirs: SourceDirectory[], name: string) => sourcesFor(dirs, name).map((s) => s.file);

test('a directory takes the directories that declare what it uses, and what those use in turn', () => {
  const dirs = [
    dir('game', 'component game { inst v: screen; out y: u8; comb { y = f(SIZE.N); } }'),
    dir('screen', 'component screen { inst c: clock; }'),
    dir('clock', 'component clock { reg t: u8; tick { t = t + 1; } }'),
    dir('math', 'fn f(x: u8) -> u8 { return x; }'),
    dir('sizes', 'component SIZE { const N: u8 = 3; }'),
    dir('unused', 'component other { }'),
  ];
  assert.deepEqual(files(dirs, 'game'), ['game/0.ugm', 'sizes/0.ugm', 'math/0.ugm', 'screen/0.ugm', 'clock/0.ugm']);
  assert.deepEqual(files(dirs, 'clock'), ['clock/0.ugm']);
});

test('names declared inside a description do not take another directory', () => {
  const dirs = [
    dir('game', 'component game { const PALETTE: u8 = 1; reg x: u8; tick { let t: u8 = PALETTE; x = t; } }'),
    dir('other', 'const PALETTE: u8 = 2; const t: u8 = 3; const x: u8 = 4;'),
  ];
  assert.deepEqual(files(dirs, 'game'), ['game/0.ugm']);
});

test('a needed name that two directories declare is an error', () => {
  const dirs = [dir('game', 'component game { inst v: screen; }'), dir('a', 'component screen { }'), dir('b', 'component screen { }')];
  assert.throws(() => sourcesFor(dirs, 'game'), /"screen" is declared in a and b/);
  assert.throws(() => sourcesFor(dirs, 'nothing'), /no directory named "nothing"/);
});

test('the games made in UGM take the kit, and the kit takes nothing else', () => {
  for (const game of ['sparkfall', 'glide', 'hollow']) {
    assert.deepEqual([...new Set(machineSources(game).map((s) => s.file.split('/')[1]))], [game, 'kit']);
  }
  assert.deepEqual([...new Set(machineSources('kit').map((s) => s.file.split('/')[1]))], ['kit']);
});
