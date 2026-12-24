// Checks of the Jaguar's Blitter and object processor (machines/jaguar-tom) that the evidence check checks/jaguar-tom-mame.ts
// rests on and does not itself make: MAME's give for each of its units exactly the words whose SHA-256 the check records.
// And the colours that Tom shows for each CRY pixel, those that checks/jaguar-test-card.ts expects, are MAME's.

import { partsOnlyTest, test } from './part.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { colours } from '../checks/jaguar-test-card.ts';
import { MAME_SAW, digest } from '../checks/jaguar-tom-mame.ts';
import { mameGives, oracle } from './jaguar-tom-mame.ts';
import { gated } from './mame.ts';

partsOnlyTest('MAME\'s give, for each unit of checks/jaguar-tom-mame.ts, the words whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  assert.deepEqual(mameGives(exe).map(digest), MAME_SAW);
});

test('the colours of all 65,536 CRY pixels are MAME\'s, but for six greens for which its table is not the manual\'s', async () => {
  const { text } = await gated('src/mame/atari/jaguar_v.cpp');
  assert.ok(text, 'MAME\'s file states another licence');
  const [red, green, blue] = ['red', 'grn', 'blu'].map((name) => new RegExp(`${name}_lookup\\[256\\] =\\s*{([^}]*)}`).exec(text)![1].split(',').filter((v) => v.trim()).map(Number));
  assert.deepEqual([red.length, green.length, blue.length], [256, 256, 256]);
  const colour = colours(readFileSync(new URL('../machines/jaguar-tom/tom.ugm', import.meta.url), 'utf8'));
  const others = new Set<number>();
  for (let v = 0; v < 65536; v++) {
    const mame = [red, green, blue].reduce((c, table) => (c << 8) | Math.floor((table[v >> 8] * (v & 0xff)) / 255), 0);
    if (((mame ^ colour(v)) & 0xff00ff) !== 0) assert.fail(`red or blue of ${v.toString(16)}`);
    if (mame !== colour(v)) others.add(v >> 8);
  }
  assert.equal(others.size, 6);
});
