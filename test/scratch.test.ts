// Scratch's player through the host boundary, with projects made here (checks/scratch-projects.ts): the evidence of
// machines/scratch/claims.json compares what projects hold and what the stage looks like, and has no test of the speakers, of keys and
// the mouse as a host gives them, of displays and questions, of each form of PNG picture, or of what is said about a file that cannot be
// played.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { paperBoat } from '../checks/scratch-paper-boat.ts';
import { project, wav, type Block, type Monitor, type Script, type Sprite } from '../checks/scratch-projects.ts';
import { Session, type RunOutput } from '../src/index.ts';
import { wasm, type WasmMachine } from '../src/wasm.ts';
import { servedBytes, servedMedium } from '../web/build.ts';
import { parseSetups } from '../web/setup.ts';
import { crc32, zip } from '../web/zip.ts';
import { machineDesign, root } from './load.ts';

const SECOND = 240000;
const design = machineDesign('scratch', 'scratch');
const setups = parseSetups(JSON.parse(readFileSync(join(root, 'machines/scratch/setups.json'), 'utf8')), 'machines/scratch/setups.json', () => paperBoat());
let fonts: Promise<Uint8Array> | null = null;
async function playing(bytes: Uint8Array): Promise<Session> {
  const s = new Session(design, wasm);
  s.load('fonts', await (fonts ??= servedBytes(setups).then(() => servedMedium(setups, 'fonts'))));
  s.load('project', bytes);
  return s;
}
const last = (out: RunOutput) => out.frames[out.frames.length - 1];
type Picture = ReturnType<typeof last>;
// The colour of a dot of the stage, which is shown twice as large: from its upper left corner.
const colour = (f: Picture, x: number, y: number): string => [...f.rgba.subarray((y * 2 * f.width + x * 2) * 4, (y * 2 * f.width + x * 2) * 4 + 3)].map((v) => v.toString(16).padStart(2, '0')).join('');

const flat = (fill: string, w: number, h: number) =>
  ({ svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="${fill}"/></svg>`, x: w / 2, y: h / 2 });
const flag: Block = ['event_whenflagclicked'];
const stage = (more: Partial<Sprite> = {}): Sprite => ({ name: 'Stage', costumes: [flat('#a0c0e0', 480, 360)], scripts: [], ...more });
const box = (scripts: Script[], more: Partial<Sprite> = {}): Sprite => ({ name: 'Box', costumes: [flat('#c00000', 40, 40)], scripts, ...more });
const [SKY, RED] = ['a0c0e0', 'c00000'];
const point = (s: Session, x: number, y: number, pressed = 0n): void => {
  s.setInput('mouse_x', BigInt(x * 2));
  s.setInput('mouse_y', BigInt(y * 2));
  s.setInput('mouse_buttons', pressed);
};

test('Scratch: a sprite follows the mouse, and a click on it runs its script', async () => {
  const s = await playing(project([stage(), box([
    [flag, ['control_forever', { SUBSTACK: [['motion_goto', { TO: '_mouse_' }]] }]],
    [['event_whenthisspriteclicked'], ['looks_changeeffectby', { $EFFECT: 'BRIGHTNESS', CHANGE: 100 }]],
  ])]));
  s.run(SECOND);
  point(s, 100, 300);
  const f = last(s.run(SECOND / 5));
  assert.deepEqual([colour(f, 100, 300), colour(f, 115, 285), colour(f, 130, 300), colour(f, 240, 180)], [RED, RED, SKY, SKY]);
  point(s, 100, 300, 1n);
  assert.equal(colour(last(s.run(SECOND / 5)), 100, 300), 'ffffff');
});

test('Scratch: a key that is held down moves a sprite, and stops when it is let go', async () => {
  const s = await playing(project([stage(), box([[flag, ['control_forever', { SUBSTACK: [
    ['control_if', { CONDITION: ['sensing_keypressed', { KEY_OPTION: 'right arrow' }], SUBSTACK: [['motion_changexby', { DX: 4 }]] }],
  ] }]]])]));
  s.run(SECOND);
  const right = design.host.places[0].usages.indexOf(0x4f); // the arrow to the right (USB HID usage)
  s.setInput('keys', 1n << BigInt(right));
  s.run(SECOND);
  s.setInput('keys', 0n);
  const f = last(s.run(SECOND / 10));
  assert.deepEqual([colour(f, 240, 180), colour(f, 360, 180)], [SKY, RED]); // 30 frames
  const after = s.run(SECOND);
  assert.equal(after.frames.length, 0);
});

test('Scratch: a sound is heard with its frequency, its length and its side, and a script waits until it is done', async () => {
  const RATE = 22050;
  const tone = wav(Float64Array.from({ length: RATE / 2 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 441 * i) / RATE)), RATE);
  const s = await playing(project([stage(), box([[flag,
    ['sound_playuntildone', { SOUND_MENU: 'tone' }], ['sound_seteffectto', { $EFFECT: 'PAN', VALUE: -100 }], ['sound_seteffectto', { $EFFECT: 'PITCH', VALUE: 120 }],
    ['sound_playuntildone', { SOUND_MENU: 'tone' }], ['looks_hide'],
  ]], { sounds: [{ name: 'tone', wav: tone }] })]));
  const out = s.run(2 * SECOND);
  const [left, right] = [0, 1].map((c) => out.audio.flatMap((a) => [...a.channels[c]]));
  const from = left.findIndex((v) => v !== 0);
  const rises = (heard: number[]): number => heard.filter((v, i) => i > 0 && v > 0 && heard[i - 1] <= 0).length;
  const first = left.slice(from, from + 24000);       // 48000 samples in a second
  assert.ok(Math.abs(rises(first) - 220) <= 2, `${rises(first)} waves`);
  const again = left.findIndex((v, i) => i > from + 24100 && v !== 0);
  const second = left.slice(again, again + 8000);
  assert.ok(Math.abs(rises(second) - 147) <= 2, `${rises(second)} waves of the higher tone in a sixth of a second`);
  assert.ok(right.slice(again).every((v) => v === 0), 'the second tone is on the left');
  assert.equal(colour(last(out), 240, 180), SKY);
});

test('Scratch: a variable is shown, its slider is moved with the mouse, and an answer is typed', async () => {
  const slider: Monitor = {
    id: '0vn', mode: 'slider', opcode: 'data_variable', params: { VARIABLE: 'n' }, spriteName: null, value: 0, width: 0, height: 0, x: 5, y: 5, visible: true, sliderMin: 0, sliderMax: 100, isDiscrete: true,
  };
  const s = await playing(project([stage({ variables: { n: 0 } }), box([
    [flag, ['control_forever', { SUBSTACK: [['motion_setx', { X: ['data_variable', { $VARIABLE: 'n' }] }]] }]],
    [flag, ['sensing_askandwait', { QUESTION: 'What now?' }], ['control_if', { CONDITION: ['operator_equals', { OPERAND1: ['sensing_answer'], OPERAND2: 'up' }], SUBSTACK: [['motion_sety', { Y: 100 }]] }]],
  ])], { monitors: [slider] }));
  const before = last(s.run(SECOND));
  assert.deepEqual([colour(before, 240, 180), colour(before, 240, 340)], [RED, 'ffffff']); // the box for the answer is there
  let row = 5;                                         // of the slider's knob, whose colour is its own
  while (row < 60 && ![...Array(20).keys()].some((x) => colour(before, 8 + x, row) === '0075ff')) row++;
  assert.ok(row < 60, 'the slider is shown');
  point(s, 20, row, 1n);
  s.run(SECOND / 5);
  point(s, 100, row, 1n);
  s.run(SECOND / 5);
  point(s, 100, row, 0n);
  const moved = last(s.run(SECOND / 5));
  assert.equal(colour(moved, 330, 180), RED);          // to 90 or more
  const press = (usage: number): void => {
    s.setInput('keys', 1n << BigInt(design.host.places[0].usages.indexOf(usage)));
    s.run(SECOND / 20);
    s.setInput('keys', 0n);
    s.run(SECOND / 20);
  };
  for (const usage of [0x18, 0x13, 0x28]) press(usage); // u, p and the enter key
  const after = last(s.run(SECOND / 5)) ?? moved;
  assert.deepEqual([colour(after, 330, 80), colour(after, 240, 340)], [RED, SKY]);
});

test('Scratch: a file that cannot be played is answered with a sentence that says why', async () => {
  const text = (words: string): Uint8Array => new TextEncoder().encode(words);
  const pictures: string[] = [];
  for (const bytes of [text('no project'), zip([{ name: 'project.json', bytes: text('{"objName":"Stage"}') }]), zip([{ name: 'project.json', bytes: text('{"targets":[{') }])]) {
    const f = last((await playing(bytes)).run(SECOND));
    const dark = Array.from({ length: f.width * f.height }, (_, i) => i).filter((i) => f.rgba[i * 4] < 128).length;
    assert.ok(dark > 500 && dark < f.width * f.height / 20, 'a sentence is shown');
    pictures.push(Buffer.from(f.rgba).toString('latin1'));
  }
  assert.equal(new Set(pictures).size, 3);
});

test('PNG: a picture of each colour type and depth, in one pass and in seven, gives the dots that were put in it', () => {
  const m = wasm(machineDesign('png', 'png')) as WasmMachine;
  const reg = (name: string): bigint => m.reg(name) as bigint;
  const TYPES: [type: number, depths: number[], channels: number][] = [[0, [1, 2, 4, 8, 16], 1], [2, [8, 16], 3], [3, [1, 2, 4, 8], 1], [4, [8, 16], 2], [6, [8, 16], 4]];
  const PASSES = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]];
  let x = 7;
  const next = (n: number): number => (x = (x * 48271) % 2147483647) % n;
  let made = 0;
  for (const [type, depths, channels] of TYPES) for (const depth of depths) for (const seven of [false, true]) for (const [wide, high] of [[1, 1], [13, 9], [40, 33]]) for (const clear of type === 4 || type === 6 ? [false] : [false, true]) {
    made++;
    const most = 2 ** depth;
    const values = Array.from({ length: wide * high }, () => Array.from({ length: channels }, () => next(most)));
    const colours = Array.from({ length: Math.min(256, most) }, () => [next(256), next(256), next(256)]);
    const alphas = colours.slice(0, Math.ceil(colours.length / 2)).map(() => next(256));
    const gone = values[next(values.length)];          // the colour that is not seen
    const byte = (v: number): number => (depth === 16 ? v >> 8 : depth === 8 ? v : Math.round((v * 255) / (most - 1)));
    const want = values.map((v) => {
      if (type === 3) return [...colours[v[0]], clear ? alphas[v[0]] ?? 255 : 255];
      const seen = clear && v.every((c, i) => c === gone[i]) ? 0 : 255;
      if (type === 0 || type === 4) return [byte(v[0]), byte(v[0]), byte(v[0]), type === 4 ? byte(v[1]) : seen];
      return [...v.slice(0, 3).map(byte), type === 6 ? byte(v[3]) : seen];
    });
    // The rows of a pass, each with a filter of its own.
    const rows: number[] = [];
    const before = Math.max(1, (depth * channels) >> 3);
    for (const [left, top, right, down] of seven ? PASSES : [[0, 0, 1, 1]]) {
      const across = Array.from({ length: wide }, (_, c) => c).filter((c) => c >= left && (c - left) % right === 0);
      if (across.length === 0) continue;
      let above: number[] = [];
      for (let r = top; r < high; r += down) {
        const bits = across.flatMap((c) => values[r * wide + c]).map((v) => v.toString(2).padStart(depth, '0')).join('');
        const row = Array.from({ length: Math.ceil(bits.length / 8) }, (_, i) => parseInt(bits.slice(i * 8, i * 8 + 8).padEnd(8, '0'), 2));
        const filter = next(5);
        rows.push(filter, ...row.map((v, i) => {
          const [a, b, c] = [row[i - before] ?? 0, above[i] ?? 0, i < before ? 0 : above[i - before] ?? 0];
          const p = a + b - c;
          const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
          return (v - [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter]) & 255;
        }));
        above = row;
      }
    }
    const word = (v: number): number[] => [v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255];
    const part = (name: string, data: number[]): number[] => {
      const all = [...name].map((c) => c.charCodeAt(0)).concat(data);
      return [...word(data.length), ...all, ...word(crc32(Uint8Array.from(all)))];
    };
    const packed = [...deflateSync(Uint8Array.from(rows))];
    const file = [
      0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, ...part('IHDR', [...word(wide), ...word(high), depth, type, 0, 0, seven ? 1 : 0]), ...part('tEXt', [65, 0, 66]),
      ...(type === 3 ? part('PLTE', colours.flat()) : []), ...(clear ? part('tRNS', type === 3 ? alphas : gone.flatMap((v) => [v >> 8, v & 255])) : []),
      ...part('IDAT', packed.slice(0, 5)), ...part('IDAT', packed.slice(5)), ...part('IEND', []),
    ];
    m.writeMemory(m.memSlot('source'), Uint32Array.from(file), 0);
    for (const [name, v] of [['from', 0], ['limit', file.length], ['to', 0], ['task', 1]] as [string, number][]) m.setReg(name, BigInt(v));
    for (let i = 0; i < 1000 && reg('task') !== 0n; i++) m.run(500, [], () => false);
    const at = `colour type ${type}, ${depth} bits, ${wide} x ${high}${seven ? ', seven passes' : ''}${clear ? ', tRNS' : ''}`;
    assert.deepEqual([reg('task'), reg('wide'), reg('high')], [0n, BigInt(wide), BigInt(high)], at);
    const got = Array.from({ length: wide * high }, (_, i) => Number(m.memValue(m.memSlot('target'), i)));
    assert.deepEqual(got, want.map(([r, g, b, a]) => ((a << 24) | (r << 16) | (g << 8) | b) >>> 0), at);
  }
  assert.equal(made, 156);
});

test('Paper Boat: a click begins the game, and the boat follows the mouse', async () => {
  const s = await playing(paperBoat());
  const before = last(s.run(SECOND));
  assert.deepEqual([before.width, before.height], [960, 720]);
  point(s, 240, 120);
  s.run(SECOND / 10);
  point(s, 240, 120, 1n);
  s.run(SECOND / 10);
  point(s, 240, 120);
  const boat = (f: Picture): number => {               // the middle of what is white at the height of the boat
    const white = Array.from({ length: 480 }, (_, x) => x).filter((x) => parseInt(colour(f, x, 305).slice(0, 2), 16) > 190);
    return white.reduce((a, x) => a + x, 0) / white.length;
  };
  const after = last(s.run(SECOND));
  assert.notEqual(colour(after, 240, 70), colour(before, 240, 70)); // the sign is gone
  for (const x of [120, 360]) {
    point(s, x, 300);
    const f = last(s.run(2 * SECOND));
    assert.ok(Math.abs(boat(f) - x) < 25, `the boat is at ${boat(f)}, not ${x}`);
  }
});
