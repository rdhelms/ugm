// What a person sees of a picture when they ask for softer flashes or for colours that they can tell apart (web/sight.ts).

import assert from 'node:assert/strict';
import { test } from './part.ts';
import { Calmer, LIGHT, moveColours, SEEN_BY, Sight } from '../web/sight.ts';

type Colour = readonly [number, number, number];
const WIDTH = 160, HEIGHT = 144;
const BLACK: Colour = [0, 0, 0], WHITE: Colour = [255, 255, 255], GREY: Colour = [90, 90, 90];

// A picture of one colour, with another in a box of it.
function picture(all: Colour, box: { x: number; y: number; width: number; height: number; colour: Colour } | null = null): Uint8ClampedArray {
  const out = new Uint8ClampedArray(4 * WIDTH * HEIGHT);
  for (let y = 0, i = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++, i += 4) {
    const inside = box !== null && x >= box.x && x < box.x + box.width && y >= box.y && y < box.y + box.height;
    out.set([...(inside ? box.colour : all), 255], i);
  }
  return out;
}
// The mean of a measure of light over a part of a picture.
const luminance = (r: number, g: number, b: number): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const redness = (r: number, g: number, b: number): number => Math.max(0, r - g - b);
function meanOf(p: Uint8ClampedArray, measure: typeof luminance, right = WIDTH): number {
  let sum = 0;
  for (let i = 0; i < WIDTH * HEIGHT; i++) if (i % WIDTH < right) sum += measure(LIGHT[p[4 * i]], LIGHT[p[4 * i + 1]], LIGHT[p[4 * i + 2]]);
  return sum / (right * HEIGHT);
}
// When a measure turned back by `change` or more, by the WCAG's count of opposing changes: the times of its changes.
function changes(values: { at: number; v: number }[], change: number): number[] {
  const out: number[] = [];
  let far = values[0].v, way = 0;
  for (const { at, v } of values) {
    if (way !== 0 && (v - far) * way >= 0) far = v;
    else if (Math.abs(v - far) >= change) { way = v > far ? 1 : -1; far = v; out.push(at); }
  }
  return out;
}
const mostInASecond = (at: number[]): number => Math.max(0, ...at.map((t) => at.filter((u) => u >= t && u < t + 1000).length));

// Shows a flash of two pictures at `perSecond` flashes a second for four seconds, on a display of 60 pictures a second.
function flash(a: Uint8ClampedArray, b: Uint8ClampedArray, perSecond: number, measure: typeof luminance, right = WIDTH) {
  const calmer = new Calmer();
  const shown: { at: number; v: number }[] = [], made: typeof shown = [];
  for (let k = 0; k < 240; k++) {
    const at = 1000 + (k * 1000) / 60;
    const p = Math.floor((k / 60) * perSecond * 2) % 2 === 0 ? a : b;
    made.push({ at, v: meanOf(p, measure, right) });
    shown.push({ at, v: meanOf(calmer.see(p, WIDTH, HEIGHT, at), measure, right) });
  }
  return { made, shown };
}

test('the curve from bytes to light and back gives every grey as it was', () => {
  const greys = new Uint8ClampedArray(4 * 256).map((_, i) => (i % 4 === 3 ? 255 : i >> 2));
  for (const who of ['protan', 'deutan', 'tritan'] as const) assert.deepEqual(moveColours(greys, who), greys, who);
});

test('two colours that a person takes for nearly one are farther apart to them once moved', () => {
  const seen = (c: Colour, who: keyof typeof SEEN_BY): number[] => {
    const light = c.map((v) => LIGHT[v]);
    return [0, 1, 2].map((r) => light.reduce((sum, v, k) => sum + v * SEEN_BY[who][3 * r + k], 0));
  };
  const apart = (a: Colour, b: Colour, who: keyof typeof SEEN_BY): number => {
    const [x, y] = [seen(a, who), seen(b, who)];
    return Math.hypot(...x.map((v, k) => v - y[k]));
  };
  const moved = (c: Colour, who: keyof typeof SEEN_BY): Colour => [...moveColours(Uint8ClampedArray.from([...c, 255]), who)].slice(0, 3) as unknown as Colour;
  const pairs: [keyof typeof SEEN_BY, Colour, Colour][] = [
    ['deutan', [200, 60, 40], [130, 130, 40]], ['deutan', [230, 120, 60], [150, 170, 60]],
    ['protan', [200, 40, 40], [95, 95, 40]], ['protan', [220, 100, 100], [130, 130, 100]],
    ['tritan', [60, 160, 90], [60, 150, 200]], ['tritan', [230, 200, 60], [240, 190, 200]],
  ];
  for (const [who, a, b] of pairs) {
    const was = apart(a, b, who), is = apart(moved(a, who), moved(b, who), who);
    assert.ok(is > 1.25 * was, `${who}: ${a} and ${b} are ${was.toFixed(3)} apart as they are and ${is.toFixed(3)} once moved`);
  }
});

test('a flashing of the whole picture, or of a part of it, soon shows no more flash of a tenth, whether in light or in red', () => {
  const half = { x: 0, y: 0, width: WIDTH / 2, height: HEIGHT };
  const cases: [string, Uint8ClampedArray, Uint8ClampedArray, typeof luminance, number, number][] = [
    ['white and black', picture(WHITE), picture(BLACK), luminance, 0.1, WIDTH],
    ['white and grey', picture(WHITE), picture(GREY), luminance, 0.1, WIDTH],
    ['white and black in half of the picture', picture(BLACK, { ...half, colour: WHITE }), picture(BLACK), luminance, 0.1, WIDTH / 2],
    ['red and black', picture([255, 0, 0]), picture(BLACK), redness, 20 / 320, WIDTH],
    ['red and a grey as light', picture([255, 0, 0]), picture([127, 127, 127]), redness, 20 / 320, WIDTH],
  ];
  for (const [name, a, b, measure, change, right] of cases) for (const perSecond of [4, 5, 7.5, 10, 15, 30]) {
    const { made, shown } = flash(a, b, perSecond, measure, right);
    assert.ok(mostInASecond(changes(made, change)) > 6, `${name} at ${perSecond} a second flashes more than three times a second`);
    const at = changes(shown, change);
    assert.ok(mostInASecond(at) <= 4, `${name} at ${perSecond} a second is shown to change ${mostInASecond(at)} times in a second`);
    // What it shows may still wander slowly from the one to the other, which is no flash: that takes a change and one back.
    assert.ok(mostInASecond(at.filter((t) => t >= 2000)) <= 1, `${name} at ${perSecond} a second still flashes after its first second`);
  }
});

test('what does not flash is shown as it is: a scene after another, a slow blinking, and a small thing that flickers', () => {
  const small = { x: 40, y: 40, width: 10, height: 12, colour: WHITE };
  const plays: Record<string, (k: number) => Uint8ClampedArray> = {
    'a scene after another': (k) => picture(k < 30 ? BLACK : k < 90 ? WHITE : GREY),
    'a slow blinking': (k) => picture(k % 60 < 30 ? BLACK : WHITE),
    'a small thing that flickers': (k) => picture(BLACK, k % 2 === 0 ? small : null),
    'a thing that crosses': (k) => picture(GREY, { x: k % WIDTH, y: 30, width: 16, height: 16, colour: WHITE }),
  };
  for (const [name, at] of Object.entries(plays)) {
    const calmer = new Calmer();
    for (let k = 0; k < 180; k++) assert.deepEqual(calmer.see(at(k), WIDTH, HEIGHT, 1000 + (k * 1000) / 60), at(k), `${name}, picture ${k}`);
  }
});

test('once the flashing ends, the picture is the machine\'s own again', () => {
  const calmer = new Calmer();
  let now = 1000;
  for (let k = 0; k < 60; k++) calmer.see(picture(k % 4 < 2 ? WHITE : BLACK), WIDTH, HEIGHT, (now += 1000 / 60));
  const scene = picture(GREY, { x: 20, y: 20, width: 60, height: 60, colour: [200, 40, 90] });
  assert.notDeepEqual(calmer.see(scene, WIDTH, HEIGHT, (now += 1000 / 60)), scene);
  for (let k = 0; k < 62; k++) calmer.see(scene, WIDTH, HEIGHT, (now += 1000 / 60));
  assert.deepEqual(calmer.see(scene, WIDTH, HEIGHT, (now += 1000 / 60)), scene);
});

test('a person who asks for nothing sees the machine\'s own picture', () => {
  const p = picture(GREY);
  assert.equal(new Sight().see(p, WIDTH, HEIGHT, { colours: 'own', calm: false }, 0), p);
});
