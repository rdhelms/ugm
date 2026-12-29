// What the Saturn's sprite chip draws (machines/saturn-vdp1) against Ymir's (checks/saturn-ymir.ts). Each unit is a kind of
// drawing: lists of 12 pseudo-random commands of it, over a memory of noise in which every ninth stretch holds one number. What is
// compared is the whole picture of 512 x 256 dots of 16 bits that the chip has drawn, over an empty one or one of a single colour.
//
// Not compared: how long the drawing takes, and pictures of 8 bits a dot.

import { elaborate } from '../src/elaborate.ts';
import { wasm } from '../src/wasm.ts';
import { checkOf, sequence, type Comparison, type Next } from './saturn-ymir.ts';

const VRAM = 0x05c00000;
const FRAME = 0x05c80000;
const REGISTERS = 0x05d00000;
const DOTS = 131072;
const SHADES = 0x10000;

type Command = { control: number; mode?: number; colour?: number; picture?: number; size?: number; points: number[]; shades?: number };
const FRONT: Command[] = [{ control: 9, points: [0, 0, 0, 0, 511, 255] }, { control: 10, points: [0, 0] }];
const SCREEN: Command = { control: 9, points: [0, 0, 0, 0, 319, 223] };

const corners = (n: Next): number[] => {
  const [x, y] = [20 + n(220), 20 + n(140)];
  return Array.from({ length: 8 }, (_, i) => (i & 1 ? y : x) + n(60) - 30 + (i & 1 ? 20 : 30));
};
const anywhere = (n: Next): number[] => Array.from({ length: 8 }, () => n(700) - 200);
// A command that draws a picture from the memory, in one of the six forms of its colours.
const pictured = (n: Next, control: number, mode: number, points: number[]): Command => {
  const form = n(6);
  return { control: control | (n(4) << 4), mode: mode | (form << 3), colour: n(65536), picture: 0x400 + n(form === 5 ? 0x1800 : 0x2000) * 4, size: ((1 + n(8)) << 8) | (1 + n(60)), points };
};
const plain = (n: Next, control: number, mode: number, points = corners(n)): Command => ({ control, mode, colour: n(65536), points });
const shaded = (n: Next, control: number, mode: number): Command => ({ ...plain(n, control, mode), shades: SHADES / 8 });

const KINDS: [string, (n: Next) => Command[]][] = [
  ['sprites', (n) => [pictured(n, 0, 0xc0, [n(280), n(180)])]],
  ['sprites with empty dots and ends of lines', (n) => [pictured(n, 0, n(4) << 6, [n(280), n(180)])]],
  ['sprites of another size', (n) => [pictured(n, 1 | ((n(3) ? 1 + n(3) + 4 * (1 + n(3)) : 0) << 8), 0xc0, [60 + n(180), 60 + n(80), n(120), n(80), 60 + n(180), 60 + n(80)])]],
  ['sprites of four corners', (n) => [pictured(n, 2, 0xc0, corners(n))]],
  ['sprites of four corners with empty dots, ends of lines and halves', (n) => [pictured(n, 2, (n(4) << 6) | (n(2) << 12), corners(n))]],
  ['shaded polygons', (n) => [shaded(n, 4, 0xc4)]],
  ['shaded lines', (n) => [shaded(n, 5 + n(2), 0xc4)]],
  ['polygons mixed with what they cover', (n) => [shaded(n, 4, 0xc0 | [0, 1, 2, 3, 4, 6, 7][n(7)])]],
  ['nets and marks', (n) => [plain(n, 4 + n(3), 0xc0 | (n(2) << 8) | (n(2) << 15) | n(4))]],
  ['windows', (n) => [
    { control: 9, points: [0, 0, 0, 0, n(300), n(200)] }, { control: 8, points: [n(100), n(80), 0, 0, 100 + n(200), 80 + n(100)] },
    { control: 10, points: [n(40) - 20, n(40) - 20] }, plain(n, 4 + n(3), 0xc0 | (n(8) << 9)),
  ]],
  ['shapes that leave the screen', (n) => [SCREEN, plain(n, 4 + n(3), 0xc0 | (n(2) << 11), anywhere(n))]],
  ['sprites of four corners that leave the screen', (n) => [SCREEN, pictured(n, 2, 0xc0 | (n(2) << 11), anywhere(n))]],
  ['sprites that leave the screen', (n) => [SCREEN, pictured(n, 0, (n(4) << 6) | (n(2) << 11), [n(380) - 40, n(280) - 40])]],
];
const CASES = 4;

function caseOf(unit: number, k: number): { memory: Uint32Array; fill: number } {
  const n = sequence(1 + unit * CASES + k);
  const commands = [...FRONT, ...Array.from({ length: 12 }, () => KINDS[unit][1](n)).flat(), { control: 0x8000, points: [] }];
  const memory = Uint32Array.from({ length: 0x40000 }, (_, i) => ((i >> 5) % 9 === 0 ? [0, 0xffff, 0x7fff, 0x0f0f, 0xf000][n(5)] : n(65536)));
  commands.forEach((c, i) => memory.set([
    c.control, 0, c.mode ?? 0, c.colour ?? 0, c.picture ?? 0, c.size ?? 0, ...Array.from({ length: 8 }, (_, p) => (c.points[p] ?? 0) & 0xffff), c.shades ?? 0, 0,
  ], i * 16));
  return { memory, fill: n(2) ? n(65536) : 0 };
}

export const saturnVdp1: Comparison = {
  id: 'saturn-vdp1-ymir',
  machine: 'saturn-vdp1',
  unit: 'kind of drawing',
  units: KINDS.map(([name]) => name),
  cases: CASES,
  files: ['machines/saturn-vdp1/saturn-vdp1.ugm'],
  orders(unit, k) {
    const { memory, fill } = caseOf(unit, k);
    return [1, REGISTERS, 5, 0, 2, 0, 0, 0, 2, 2, 1, VRAM, memory.length, ...memory, 1, FRAME, DOTS, ...Array<number>(DOTS).fill(fill), 1, REGISTERS + 4, 1, 1, 2, 2, 5];
  },
  runner(sources) {
    const m = wasm(elaborate(sources, 'saturn_vdp1'));
    m.setInput('clocks', 16n);
    const order = (at: number, value: number, half: 0 | 2): void => {
      for (const [name, v] of [['go', 1], ['write', 1], ['at', 0x100000 + at], ['lanes', 3 << half], ['value', half ? value * 65536 : value]] as const) m.setInput(name, BigInt(v));
      m.run(1, [], () => false);
      m.setInput('go', 0n);
      m.setInput('write', 0n);
    };
    return (unit, k) => {
      const { memory, fill } = caseOf(unit, k);
      m.writeMemory(m.memSlot('vram'), memory);
      const frames = new Uint32Array(2 * DOTS);
      frames.fill(fill, DOTS);
      m.writeMemory(m.memSlot('frames'), frames);
      order(0x0c, 0, 2);
      order(0, 0, 2);
      order(0, 2, 0);
      order(4, 1, 2);
      m.setInput('at', 0x100010n);
      for (let t = 0; t < 200; t++) {
        m.run(20000, [], () => false);
        m.settle();
        if ((m.signalNumber(m.signalSlot('read')) >>> 17) & 1) break;
      }
      m.copyMemory(m.memSlot('frames'), frames);
      return frames.subarray(DOTS);
    };
  },
  saw: [
    '734b469305dddbde', '1de7d08540305b0d', '1991b4948dca84a3', 'eb9c95b938e9673d', 'bda2c30d2019c08a', 'a278ba2e7b4d5f61',
    '816e82f158e5a94c', '82601b3c651f7a18', 'ef7d949f875d3c63', '3c438545e8568cc0', 'ebaa71d505128e80', 'd7ca2c63526f9917',
    '7d0486e76dc688ee',
  ],
};
export const saturnVdp1Ymir = checkOf(saturnVdp1);
