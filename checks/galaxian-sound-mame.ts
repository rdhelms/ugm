// Galaxian's sound circuit (galaxian_sound of machines/galaxian-board) against MAME's: how loud and how bright each of its
// sounds is, not sample by sample, since the two compute the circuit's voltages differently (galaxian.ugm). The Z80
// starts a sound at power-on, or starts it and stops it at once, and it is measured from 0.1 s to 2 s:
// - its loudness, the root of the mean square of its samples about their mean, in volts;
// - its brightness, the same of the differences between neighbouring samples, divided by its loudness, which rises
//   with its pitch.
// The samples are 48,000 a second, each the mean of 4 that MAME, too, computes at 192,000 a second. The check records what
// MAME gives, which test/mame-board.test.ts measures again, and a sound passes when both are within TOLERANCE of it.

import { assembleZ80 } from './z80asm.ts';
import { GALAXIAN } from './galaxian-mame.ts';
import { boardGives, extent, setOf, setsPath, type BoardCheck, type BoardRun } from './mame-board.ts';
import type { Check, CheckEnv } from '../src/evidence.ts';
import { wasm } from '../src/wasm.ts';
import { parseSets, type Sets } from '../web/sets.ts';

const TOLERANCE = 0.1;
const FRAMES = 122;

export const GALAXIAN_SOUND: BoardCheck = {
  ...GALAXIAN, id: 'galaxian-sound-mame', seen: [],
  sound: () => ({ first: 0, strobe: 'voice.strobe', signals: ['voice.level'], mix: ([level]) => level }),
  runs: (all) => SOUNDS.map(([name, set, writes]) => soundRun(all, name, set, writes)),
};

// Each sound: the writes that make it, in order, each [the output, or 'pitch' or 'speed', the value].
const SOUNDS: [name: string, set: string, writes: [string | number, number][]][] = [
  ['a note', 'galaxian', [['pitch', 0x23]]],
  ['a high note, both volumes up', 'galaxian', [['pitch', 0xeb], [6, 1], [7, 1]]],
  ['a note, both volumes up, Moon Cresta', 'mooncrstuu', [['pitch', 0x92], [6, 1], [7, 1]]],
  ['the background\'s first timer', 'galaxian', [[0, 1]]],
  ['the background\'s second timer', 'galaxian', [['speed', 3], [1, 1]]],
  ['the background\'s third timer', 'galaxian', [['speed', 9], [2, 1]]],
  ['the background', 'galaxian', [['speed', 5], [0, 1], [1, 1], [2, 1]]],
  ['the background, Moon Cresta', 'mooncrstuu', [['speed', 0], [0, 1], [1, 1], [2, 1]]],
  ['a hit held', 'galaxian', [[3, 1]]],
  ['a hit', 'galaxian', [[3, 1], [3, 0]]],
  ['a hit, Moon Cresta', 'mooncrstuu', [[3, 1], [3, 0]]],
  ['a shot held', 'galaxian', [[5, 1]]],
  ['a shot', 'galaxian', [[5, 1], [5, 0]]],
  ['a shot, Moon Cresta', 'mooncrstuu', [[5, 1], [5, 0]]],
];

function soundRun(all: Sets, name: string, set: string, writes: [string | number, number][]): BoardRun {
  const base = set === 'galaxian' ? 0x6000 : 0xa000;
  const each = writes.flatMap(([to, value]): [number, number][] => (
    to === 'pitch' ? [[0x1800, value]] : to === 'speed' ? [0, 1, 2, 3].map((b) => [4 + b, (value >> b) & 1]) : [[0x800 + Number(to), value]]));
  const code = [[0x1800, 0xff], ...each].map(([at, value], k) => `
        ld a, ${value}
        ld (${base + at}), a
        ld b, 0
wait${k}  djnz wait${k}`).join('');
  const rom = new Uint8Array(extent(setOf(all, set), 'maincpu'));
  rom.set(assembleZ80(new Map([['p.asm', `        org 0${code}
stay    ld a, (${base + 0x1800})
        jr stay
`]]), 'p.asm').memory.slice(0, 0x400));
  return { name, set, storages: { maincpu: rom }, frames: FRAMES, held: [], sound: { rate: 192000, samples: 384000 } };
}

export type Heard = [loudness: number, brightness: number];

// The loudness and the brightness of samples of which `volt` is 1 V.
export function heard(samples: ArrayLike<number>, volt: number): Heard {
  const at = Array.from({ length: 91200 }, (_, i) => { const k = 4 * (4800 + i); return (samples[k] + samples[k + 1] + samples[k + 2] + samples[k + 3]) / 4 / volt; });
  const mean = at.reduce((n, x) => n + x, 0) / at.length;
  const loudness = Math.sqrt(at.reduce((n, x) => n + (x - mean) ** 2, 0) / at.length);
  const steps = Math.sqrt(at.slice(1).reduce((n, x, i) => n + (x - at[i]) ** 2, 0) / (at.length - 1));
  return [Number(loudness.toFixed(5)), Number((steps / loudness).toFixed(4))];
}

// What MAME gives for each sound.
export const HEARD: Heard[] = [
  [0.05118, 0.4465], [0.0859, 1.1141], [0.20857, 0.4548], [0.05776, 0.0363], [0.05391, 0.0454], [0.04633, 0.0603], [0.09284, 0.0456],
  [0.05032, 0.0443], [0.20953, 0.0564], [0.08153, 0.0563], [0.09078, 0.0563], [0.13448, 1.4073], [0.02797, 1.0215], [0.03625, 0.9626],
];

export const galaxianSoundMame: Check = {
  id: GALAXIAN_SOUND.id,
  machine: GALAXIAN_SOUND.machine,
  async run(env: CheckEnv) {
    const board = GALAXIAN_SOUND;
    const sources = await Promise.all(board.files.map(async (file) => ({ file, text: await env.text(file) })));
    const all = parseSets(JSON.parse(await env.text(setsPath(board))), setsPath(board));
    const items = board.runs(all).map((run, k) => {
      const got = heard(boardGives(board, sources, all, run, wasm).sound!, 16384);
      const failures = ['loudness', 'brightness'].flatMap((what, i) => {
        const ratio = got[i] / HEARD[k][i];
        return Math.abs(ratio - 1) <= TOLERANCE ? [] : [`its ${what} is ${ratio.toFixed(3)} times MAME's`];
      });
      return { id: run.name, passed: failures.length === 0 ? 1 : 0, total: 1, failures };
    });
    return { check: board.id, unit: 'sound', items };
  },
};
