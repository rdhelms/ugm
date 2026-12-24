// The steady part of a sound output, which the page does not play (web/steady.ts).

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { Steady } from '../web/steady.ts';

const RATE = 48000;
const run = (s: Steady, seconds: number, level: (t: number) => number) => Array.from({ length: Math.round(RATE * seconds) }, (_, i) => s.without(level(i / RATE)));
const loudest = (x: number[]) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

test('a level that does not change is silent, from the first sample when it starts there, and soon after it is reached', () => {
  assert.equal(loudest(run(new Steady(RATE), 1, () => -1)), 0);
  const s = new Steady(RATE);
  run(s, 0.1, () => 0);
  assert.ok(loudest(run(s, 1, () => -1).slice(RATE / 2)) < 0.005);
});

test('a tone passes as it is, also on top of a steady level', () => {
  for (const hz of [40, 440, 6000]) for (const rests of [0, -0.75]) {
    const s = new Steady(RATE);
    run(s, 1, () => rests);
    const heard = run(s, 2, (t) => rests + 0.25 * Math.sin(2 * Math.PI * hz * t)).slice(RATE);
    assert.ok(Math.abs(loudest(heard) - 0.25) < 0.003, `${hz} Hz at ${rests}: ${loudest(heard)}`);
  }
});
