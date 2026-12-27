// How a person played a game, as a link or a file holds it (web/plays.ts).

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { hashOfPlay, holdsPlay, playFromBytes, playIn, playToBytes, pressesFromBytes, pressesToBytes, type PlayGiven, type Press } from '../web/plays.ts';
import { MOD_FORMAT, type Mod } from '../src/mod.ts';

const press = (tick: number, name: string, value: bigint): Press => ({ tick, name, value });
const presses = [press(0, 'pad', 1n), press(0, 'time', 1n << 40n), press(70_000, 'pad', 0n), press(2 ** 40, 'keys', (1n << 127n) + 5n), press(2 ** 40, 'time', (1n << 40n) + 1n), press(2 ** 40 + 1, 'keys', 0n)];
const given: PlayGiven = {
  game: 'Square – 四角', machine: 'square', files: ['cd'.repeat(32)], setup: 'A cartridge', root: 'square(pal = 1)', command: '',
  play: { loads: [{ name: 'cartridge', sha256: 'ab'.repeat(32) }, { name: 'saved', sha256: '12'.repeat(32), bytes: Uint8Array.of(10, 0, 255) }], presses: pressesToBytes(presses), end: { tick: 2 ** 41, picture: 'ef'.repeat(32) } },
};

test('the inputs of a play come back from their bytes, without those that set what was set already', () => {
  assert.deepEqual(pressesFromBytes(pressesToBytes(presses)), presses);
  assert.deepEqual(pressesFromBytes(pressesToBytes([])), []);
  assert.deepEqual(pressesFromBytes(pressesToBytes([press(1, 'pad', 0n), press(2, 'pad', 3n), press(5, 'pad', 3n), press(9, 'pad', 0n)])), [press(2, 'pad', 3n), press(9, 'pad', 0n)]);
});

test('ten minutes of play, two presses a second, are short enough for a link', async () => {
  // The ticks of a machine of 5 MHz, at which a press falls anywhere.
  let seed = 1;
  const some = (n: number): number => (seed = (seed * 48271) % 2147483647) % n;
  const long: Press[] = [];
  for (let s = 0; s < 1200; s++) {
    const at = s * 2_500_000 + some(1_000_000);
    long.push(press(at, 'pad', 1n << BigInt(some(8))), press(at + 300_000 + some(1_000_000), 'pad', 0n));
  }
  assert.ok((await hashOfPlay({ ...given, play: { ...given.play, presses: pressesToBytes(long) } })).length < 16_000);
});

test('a link gives back the play that it was made from, in letters that no address needs to escape', async () => {
  const hash = await hashOfPlay(given);
  assert.match(hash, /^#play=[\w-]+$/);
  assert.ok(holdsPlay(hash));
  assert.deepEqual(await playIn(hash), given);
  const mod: Mod = { format: MOD_FORMAT, machine: 'square', base: {}, edits: [{ lens: 'sprite', path: [0, 0], value: 1 }] };
  const changed = { name: 'Seven', mod };
  assert.deepEqual(await playIn(await hashOfPlay({ ...given, changed })), { ...given, changed: { ...changed, sent: true } });
});

test('a play that is cut, or that holds something else, is refused', async () => {
  const hash = await hashOfPlay(given);
  const bytes = playToBytes(given);
  const written = (head: unknown, rest: Uint8Array = Uint8Array.of(...given.play.loads[1].bytes!, ...given.play.presses)): Uint8Array => Uint8Array.from([...Buffer.from(`${JSON.stringify(head)}\n`), ...rest]);
  const { play: { presses, loads, end }, ...about } = given;
  const rest = Uint8Array.of(...loads[1].bytes!, ...presses);
  const head = { format: 1, ...about, end, loads: [loads[0], { name: 'saved', sha256: loads[1].sha256, length: 3 }] };
  assert.deepEqual(playFromBytes(written(head)), given);
  await assert.rejects(playIn(hash.slice(0, -20)));
  for (const bad of [bytes.subarray(0, -1), Buffer.concat([bytes, Buffer.from([0])]), Buffer.from('x'), written(null), written({ ...head, files: ['../x'] }), written({ ...head, root: 3 }), written({ ...head, loads: [3] }), written({ ...head, loads: [{ ...head.loads[1], length: -1 }] }), written({ ...head, loads: [{ ...head.loads[1], length: 9999 }] }), written({ ...head, end: null }),
    written({ ...head, end: { ...end, tick: 5 } }), written({ ...head, changed: { name: '' } }), written({ ...head, loads: [] }, Buffer.from('["pad"]\n\u0001\u0001\u0001\u0002')), written({ ...head, loads: [] }, Buffer.from('["pad"]\n\u0001\u0001\u0000\u0001')), written(head, rest.subarray(0, 15))]) {
    assert.throws(() => playFromBytes(bad), bad.toString());
  }
  assert.throws(() => playFromBytes(written({ ...head, format: 2 })), /newer UGM/);
});
