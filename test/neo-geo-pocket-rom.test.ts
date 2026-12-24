// The letters that UGM's programs for the Neo Geo Pocket draw (checks/neo-geo-pocket-rom.ts) are those of machines/kit/font.ugm.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from './part.ts';
import { FONT } from '../checks/neo-geo-pocket-rom.ts';

test('the font of UGM\'s Neo Geo Pocket programs is the kit\'s', () => {
  const bytes = [...readFileSync(new URL('../machines/kit/font.ugm', import.meta.url), 'utf8').replace(/\/\/.*/g, '').matchAll(/0b([01]{8})/g)].map((m) => parseInt(m[1], 2).toString(16).padStart(2, '0'));
  assert.equal(FONT.toLowerCase(), bytes.slice(-760).join(''));
});
