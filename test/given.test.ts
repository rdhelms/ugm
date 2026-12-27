// A game made in UGM, in the link that gives it to someone (web/given.ts).

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { gameIn, hashOfGame, holdsGame } from '../web/given.ts';
import { linkText } from '../web/links.ts';

const bytes = (n: number, seed: number): Uint8Array => Uint8Array.from({ length: n }, (_, i) => (Math.imul(i + seed, 0x9e3779b1) >>> 13) & 255);
const sources = [bytes(5000, 1), bytes(3000, 90_000)];
const archive = Uint8Array.from([...bytes(40, 7), ...sources[0].subarray(0, 2000), 1, 2, 3, ...sources[0].subarray(2003), ...sources[1]]);

test('a link gives back the archive that it was made from, and holds little of what the reader has already', async () => {
  const hash = await hashOfGame(archive, 'hop', sources);
  assert.match(hash, /^#game=[\w-]+$/);
  assert.ok(holdsGame(hash));
  assert.ok(hash.length < 400, String(hash.length));
  const { from, archive: made } = await gameIn(hash);
  assert.equal(from, 'hop');
  assert.deepEqual(made(sources), archive);
  const alone = await gameIn(await hashOfGame(archive, null, []));
  assert.equal(alone.from, null);
  assert.deepEqual(alone.archive([]), archive);
});

test('a link whose game was made from something else than the reader has says so, and makes nothing', async () => {
  const { archive: made } = await gameIn(await hashOfGame(archive, 'hop', sources));
  assert.throws(() => made([sources[0], bytes(3000, 90_001)]), /Ask whoever gave it to you/);
});

test('a link that is cut, holds something else, or makes more than a game may hold is refused', async () => {
  const hash = await hashOfGame(archive, null, []);
  const packed = async (head: unknown, rest: number[] = []): Promise<string> => `#game=${await linkText(Uint8Array.from([...new TextEncoder().encode(`${JSON.stringify(head)}\n`), ...rest]))}`;
  for (const bad of [hash.slice(0, -20), '#game=', '#game=*', await packed(null), await packed(3), await packed({ format: 1, from: 3, basis: '' }), await packed({ format: 1, from: null })]) await assert.rejects(gameIn(bad), bad.slice(0, 60));
  await assert.rejects(gameIn(await packed({ format: 2 })), /newer UGM/);
  // A few bytes that say to repeat a source until there are 20 MB of it.
  const large = [bytes(2 ** 20, 5)];
  const basis = /"basis":"(\w+)"/.exec(Buffer.from(await new Response(new Blob([Buffer.from((await hashOfGame(large[0], 'x', large)).slice(6), 'base64url')]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()).toString('latin1'))![1];
  const number = (n: number): number[] => (n < 128 ? [n] : [128 + (n % 128), ...number(Math.floor(n / 128))]);
  const run = [0, 1, 0, ...number(2 ** 20)];
  const huge = await gameIn(await packed({ format: 1, from: 'x', basis }, [...number(20 * 2 ** 20), ...Array.from({ length: 20 }, () => run).flat(), 0, 0]));
  assert.throws(() => huge.archive(large), /damaged/);
});
