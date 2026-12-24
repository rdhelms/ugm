// Checks of web/stretch.ts: the sound of a machine that runs at its speed goes out as it came; at any other speed it goes
// out with no gap, no click and its own pitch; and it ends when the machine stops.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { Stretch } from '../web/stretch.ts';

const RATE = 44100;
const HZ = 440;
const LOUD = 0.5;
const tone = (i: number) => LOUD * Math.sin((2 * Math.PI * HZ * i) / RATE);

// Plays `seconds` of a tone that comes in lumps, `every` seconds apart, at `speed` times its rate. Returns what went out.
function played(speed: number, seconds: number, every: number, sound = tone): Float32Array {
  const s = new Stretch(RATE, 1);
  const out: number[] = [];
  let came = 0;
  for (let t = 0; out.length < seconds * RATE; t++) {
    const due = Math.floor(Math.floor((t * s.piece) / (every * RATE)) * every * RATE * speed);
    if (due > came) {
      s.push([Float32Array.from({ length: due - came }, (_, i) => sound(came + i))]);
      came = due;
    }
    const piece = new Float32Array(s.piece);
    s.next([piece]);
    out.push(...piece);
  }
  return Float32Array.from(out);
}
// The loudest sample of each hundredth of a second.
const loudness = (x: Float32Array): number[] => Array.from({ length: Math.floor(x.length / 441) }, (_, k) => Math.max(...x.subarray(k * 441, (k + 1) * 441).map(Math.abs)));
const crossings = (x: Float32Array): number => x.reduce((n, v, i) => n + (i > 0 && x[i - 1] < 0 && v >= 0 ? 1 : 0), 0);
const steepest = (x: Float32Array): number => x.reduce((most, v, i) => (i > 0 ? Math.max(most, Math.abs(v - x[i - 1])) : 0), 0);

test('at the machine\'s own speed, the samples go out as they came, each once', () => {
  const x = played(1, 3, 0.016);
  const first = x.findIndex((v) => v !== 0);
  assert.ok(first / RATE < 0.11, `the sound starts after ${first / RATE} s`);
  // After the piece that fades in, every sample is the tone's.
  const from = Math.ceil(first / 882) * 882 + 882;
  const phase = from - Math.floor(first / 882) * 882;
  for (let i = from; i < x.length; i++) assert.ok(Math.abs(x[i] - tone(phase + i - from)) < 1e-6, `sample ${i}`);
});

for (const speed of [0.25, 0.5, 0.8, 0.97, 1.03, 2, 4]) {
  test(`at ${speed} times the machine's speed, a tone goes out with no gap and no click, at its pitch`, () => {
    const x = played(speed, 4, 0.016).subarray(RATE);
    const quietest = Math.min(...loudness(x));
    assert.ok(quietest > 0.85 * LOUD, `its quietest hundredth of a second is ${quietest}`);
    const whole = (2 * Math.PI * HZ * LOUD) / RATE;
    assert.ok(steepest(x) < 1.35 * whole, `its largest step between samples is ${steepest(x) / whole} times the tone's`);
    const hz = crossings(x) / (x.length / RATE);
    assert.ok(Math.abs(hz - HZ) < 0.02 * HZ, `its pitch is ${hz} Hz`);
  });
}

test('when the machine stops, the sound fades out and stays silent, and it comes back when the machine goes on', () => {
  const s = new Stretch(RATE, 1);
  const run = (pieces: number, came: number | null): Float32Array => {
    const out: number[] = [];
    for (let k = 0; k < pieces; k++) {
      if (came !== null) { const from = came + k * s.piece; s.push([Float32Array.from({ length: s.piece }, (_, i) => tone(from + i))]); }
      const p = new Float32Array(s.piece);
      s.next([p]);
      out.push(...p);
    }
    return Float32Array.from(out);
  };
  const before = run(50, 0);
  assert.ok(loudness(before).at(-1)! > 0.45);
  const stopped = run(50, null);
  assert.deepEqual([...stopped.subarray(-30 * s.piece)].filter((v) => v !== 0), []);
  assert.ok(steepest(stopped) < 2 * (2 * Math.PI * HZ * LOUD) / RATE, 'it fades');
  assert.ok(loudness(run(50, 0)).at(-1)! > 0.45);
});

test('what waits stays short, however long the machine runs ahead', () => {
  const s = new Stretch(RATE, 2);
  for (let k = 0; k < 500; k++) {
    s.push([new Float32Array(5 * s.piece), new Float32Array(5 * s.piece)]);
    s.next([new Float32Array(s.piece), new Float32Array(s.piece)]);
  }
  assert.ok(s.waiting / RATE < 0.3, `${s.waiting / RATE} s wait`);
});
