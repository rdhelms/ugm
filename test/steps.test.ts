// Checks of web/steps.ts: however unevenly a machine's frames reach the page, each refresh of the display shows the next
// one, as nearly as the rates of the two allow, and soon after it came.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { Steps } from '../web/steps.ts';

const SECONDS = 60;

// Runs a machine of `fps` frames a second on a display of `hz` refreshes a second. Each frame comes up to `uneven` ms
// late, by a rule with no pattern. Returns, for each refresh, how many frames on it is from the one before (0: the same
// frame), once the first second has passed, and how long the frames waited (ms).
function shown(fps: number, hz: number, uneven: number, direct = false): { steps: number[]; waited: number[] } {
  const s = new Steps<number>();
  let seed = 1;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const came: number[] = [];
  for (let i = 0; i < SECONDS * fps; i++) came.push(Math.max(came.at(-1) ?? 0, (i * 1000) / fps + random() * uneven));
  const steps: number[] = [];
  const waited: number[] = [];
  let next = 0;
  let on = 0;
  for (let r = 0; r < SECONDS * hz; r++) {
    const now = (r * 1000) / hz;
    let frame: number | null = null;
    for (; next < came.length && came[next] <= now; next++) {
      s.push(next, (next * 1000) / fps, came[next]);
      if (direct) frame = next;
    }
    if (!direct) frame = s.next(now);
    if (now >= 1000) steps.push(frame === null ? 0 : frame - on);
    if (now >= 1000 && frame !== null) waited.push(now - came[frame]);
    on = frame ?? on;
  }
  return { steps, waited };
}
// How many refreshes differ in their step from what an even display would show: `usual` lists the steps it takes.
const uneven = (steps: number[], ...usual: number[]) => steps.filter((s) => !usual.includes(s)).length;

test('frames that come unevenly are shown one at each refresh, but for the few that the two rates differ by', () => {
  for (const fps of [59.7275, 60, 60.0988]) {
    const { steps, waited } = shown(fps, 60, 9);
    const differ = Math.abs(fps - 60) * SECONDS;
    assert.ok(uneven(steps, 1) <= 2 * differ + 2, `${fps} frames a second: ${uneven(steps, 1)} refreshes of ${steps.length} are uneven, and the rates differ by ${differ.toFixed(1)} frames`);
    assert.ok(Math.max(...waited) <= 9 + 4 + 1000 / 60, `${fps} frames a second: a frame waited ${Math.max(...waited).toFixed(1)} ms`);
  }
});

test('drawn as they come, the same frames are uneven at many refreshes', () => {
  assert.ok(uneven(shown(59.7275, 60, 9, true).steps, 1) > 300);
});

test('a display of a higher rate passes over no frame, and shows far fewer for a time unlike their neighbours\' than when they are drawn as they come', () => {
  for (const hz of [90, 120, 144]) {
    const even = hz / 59.7275;
    // How many frames are shown for a number of refreshes that is not one of the two nearest to `even`.
    const odd = (steps: number[]) => {
      const held: number[] = [];
      let h = 0;
      for (const s of steps) {
        if (s > 0) held.push(h), (h = 0);
        h++;
      }
      return held.slice(1).filter((n) => n < Math.floor(even) || n > Math.ceil(even)).length;
    };
    const { steps } = shown(59.7275, hz, 9);
    const drawn = shown(59.7275, hz, 9, true).steps;
    assert.equal(uneven(steps, 0, 1), 0, `${hz} Hz: no frame is passed over`);
    assert.ok(odd(steps) < odd(drawn) / 2, `${hz} Hz: ${odd(steps)} frames, and ${odd(drawn)} drawn as they come`);
  }
});

test('a machine faster than the display moves on evenly, and one slower than its speed shows each frame as it comes', () => {
  assert.equal(uneven(shown(240, 60, 9).steps, 3, 4, 5), 0);
  const s = new Steps<number>();
  let on = -1;
  // The frames' times are those of 60 a second, and 40 a second come.
  for (let r = 0, next = 0; r < 600; r++) {
    const now = (r * 1000) / 60;
    for (; next * 25 <= now; next++) s.push(next, (next * 1000) / 60, next * 25);
    on = s.next(now) ?? on;
    if (r > 60) assert.equal(on, next - 1);
  }
});

test('a frame without a time is shown at the next refresh, a run begun anew does not wait, and the newest is given at once', () => {
  const s = new Steps<string>();
  s.push('a', 0, 100);
  s.push('b', 16, 116);
  s.push('c', null, 117);
  assert.equal(s.next(118), 'c');
  assert.equal(s.next(135), null);
  s.push('d', 32, 5000);
  assert.equal(s.next(5001), 'd');
  s.push('e', 48, 5016);
  s.push('f', 64, 5016);
  assert.equal(s.newest(), 'f');
  assert.equal(s.next(5100), null);
});
