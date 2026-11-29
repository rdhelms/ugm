// Evidence for machines/nes/palette.ugm: the table is exactly what test/nes-palette.ts derives from the 2C02's
// measured signal levels (a derivation from published measurements, not a recording of a television).

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { ntscColor, paletteFileMatches } from './nes-palette.ts';

test('palette.ugm holds the palette derived from the measured signal levels', () => {
  assert.ok(paletteFileMatches(), 'palette.ugm differs from the derivation; run node test/nes-palette.ts');
});

test('the derivation: greys, the black column, and hue order', () => {
  assert.equal(ntscColor(0x0d), 0x000000);
  assert.equal(ntscColor(0x20), 0xffffff);
  assert.equal(ntscColor(0x30), ntscColor(0x20));
  assert.equal(ntscColor(0x0f), ntscColor(0x1d)); // $xE and $xF are the level of $1D
  const rgb = (v: number) => [(ntscColor(v) >> 16) & 255, (ntscColor(v) >> 8) & 255, ntscColor(v) & 255];
  const [r, g, b] = rgb(0x16);
  assert.ok(r > g && r > b, '$16 is red');
  const [r2, g2, b2] = rgb(0x12);
  assert.ok(b2 > r2 && b2 > g2, '$12 is blue');
  const [r3, g3, b3] = rgb(0x1a);
  assert.ok(g3 > r3 && g3 > b3, '$1A is green');
  const [r4, , b4] = rgb(0x16 | 0x100); // blue emphasis attenuates the phases away from blue
  assert.ok(r4 < r && b4 >= b);
});
