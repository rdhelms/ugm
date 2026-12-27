// The changes to a game that a link holds (web/changed.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashOf, holdsChanges, parseChanged, sameChanges, sentIn, type Sent } from '../web/changed.ts';
import { MOD_FORMAT, type Mod } from '../src/mod.ts';

const mod: Mod = { format: MOD_FORMAT, machine: 'square', base: { 'storage:cartridge': 'ab'.repeat(32) }, edits: [{ lens: 'sprite', path: [0, 0], value: 1 }, { target: 'storage:cartridge', offset: 3, bytes: 'ff' }] };
const sent: Sent = { game: 'Square – 四角', machine: 'square', files: ['cd'.repeat(32)], changed: { name: 'Red “hats” 🎩', mod } };
const packed = async (x: unknown): Promise<string> => `#changes=${Buffer.from(await new Response(new Blob([JSON.stringify(x)]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()).toString('base64url')}`;

test('a link gives back what it was made from, as changes that were sent, in letters that no address needs to escape', async () => {
  const hash = await hashOf(sent);
  assert.match(hash, /^#changes=[\w-]+$/);
  assert.ok(holdsChanges(hash));
  assert.deepEqual(await sentIn(hash), { ...sent, changed: { ...sent.changed, sent: true } });
});

test('a link that is cut, holds something else, or inflates to more than a mod is refused', async () => {
  const hash = await hashOf(sent);
  const whole = { format: 1, game: 'x', machine: 'square', files: [], name: 'n', mod };
  assert.equal((await sentIn(await packed(whole))).changed.name, 'n');
  for (const bad of [hash.slice(0, -20), '#changes=', '#changes=*', await packed(null), await packed([]), await packed({ ...whole, files: ['../x'] }), await packed({ ...whole, machine: 3 }),
    await packed({ ...whole, name: '' }), await packed({ ...whole, name: 'n'.repeat(81) }), await packed({ ...whole, mod: { ...mod, edits: [{ target: 'storage:other', offset: 0, bytes: '00' }] } }),
    await packed({ ...whole, more: 'x'.repeat(2 ** 23) })]) await assert.rejects(sentIn(bad), bad.slice(0, 60));
  await assert.rejects(sentIn(await packed({ ...whole, format: 2 })), /newer UGM/);
});

test('changes are the same by what they change, and need a name', () => {
  assert.ok(sameChanges(mod, { ...mod, base: {} }));
  assert.ok(sameChanges(null, { ...mod, edits: [] }));
  assert.ok(!sameChanges(mod, { ...mod, rules: 'rules a { machine square; tick {} }' }));
  assert.throws(() => parseChanged({ mod }), /no name/);
});
