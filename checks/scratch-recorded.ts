// Scratch's player (machines/scratch) against Scratch's own program: projects made at random (scratch-random.ts) are played by both
// while the same is done to them with the mouse and the keys, and what each project holds after every frame is compared: of every
// sprite and clone, from the back to the front, its place, direction, size, costume, whether it is seen, its effects, volume,
// variables and lists.
//
// RESULTS (scratch-results.ts) has for each project the first 128 bits of the SHA-256 of all this, and what it looks like after the last
// frame, as Scratch's own program gives them: test/scratch-original.test.ts runs that program and requires that it gives
// these. The unit of the result is one project.
//
// Pictures are compared by the mean colour of each of TILES tiles, and may differ by NEAR, because Scratch leaves it to the browser and
// to the graphics processor how much of a dot an edge covers and how a picture is made smaller. FARTHER names the projects whose
// pictures are not compared, because they hang on more of the graphics processor's arithmetic.

import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { elaborate, type Design } from '../src/index.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm, type WasmMachine } from '../src/wasm.ts';
import { parseSetups } from '../web/setup.ts';
import { randomProject, type Deed, type Kind } from './scratch-random.ts';
import { RESULTS } from './scratch-results.ts';
import { takeFile } from './take-file.ts';

const SOURCES = [
  'webassembly/float', 'lua/elementary', 'deflate/inflate', 'jpeg/jpeg', 'png/png', 'svg/svg', 'adpcm/adpcm', 'mp3/mp3', 'webassembly/number', 'scratch/words', 'scratch/sound', 'scratch/player',
  'scratch/scratch',
];
// The kinds of projects of scratch-random.ts, how many of each are made, and how many frames of each are played. A project of the first
// kind goes on until something stops it; one of the others does all that it does in its first frame.
const KINDS: [kind: Kind, projects: number, frames: number][] = [['all', 150, 45], ['steps', 40, 2], ['values', 40, 2]];
export type Project = { name: string; bytes: Uint8Array; deeds: Deed[]; frames: number };
export const PROJECTS: { name: string; make: () => Project }[] = KINDS.flatMap(([kind, projects, frames]) => Array.from({ length: projects }, (_, k) => {
  const name = `${kind} ${k}`;
  return { name, make: () => ({ name, frames, ...randomProject(kind, k) }) };
}));

// ----- what is compared --------------------------------------------------------------------------------------------------------------

export const [WIDE, HIGH] = [960, 720];                // dots of the screen
const TILE = 80;                                       // dots, to each side
export type Result = { held: string; seen: string };
const NEAR = 4;                                        // of 255
const FARTHER = [
  'all 88',                                            // the colour of a sprite whose colour effect is infinite
  'all 95',                                            // which dots are at the edges of the small pictures of a mosaic
];

// `held`: what the project holds after each frame, as the text of `written`; `dot`: the colour of a dot, 0xRRGGBB.
export function resultOf(held: string[], dot: (at: number) => number): Result {
  const seen: number[] = [];
  for (let top = 0; top < HIGH; top += TILE) for (let left = 0; left < WIDE; left += TILE) {
    const sum = [0, 0, 0];
    for (let y = top; y < top + TILE; y++) for (let x = left; x < left + TILE; x++) {
      const c = dot(y * WIDE + x);
      sum[0] += c >> 16 & 255;
      sum[1] += c >> 8 & 255;
      sum[2] += c & 255;
    }
    seen.push(...sum.map((v) => Math.round(v / (TILE * TILE))));
  }
  return { held: sha256(new TextEncoder().encode(held.join('\n'))).slice(0, 32), seen: btoa(String.fromCharCode(...seen)) };
}
// By how much the mean colours of the tile where two pictures differ most do so, of 255.
export function farthest(a: string, b: string): number {
  const [p, q] = [a, b].map((seen) => [...atob(seen)].map((c) => c.charCodeAt(0)));
  return Math.max(...p.map((v, i) => Math.abs(v - q[i])));
}

// One target (Scratch's word for a sprite, a clone or the stage) as JSON writes it, with the numbers that JSON does not write as texts.
export type Target = [
  name: string, original: boolean, x: number, y: number, direction: number, size: number, costume: number, visible: boolean, draggable: boolean, volume: number,
  turns: string, effects: number[], variables: [name: string, value: unknown][],
];
export const written = (targets: Target[]): string =>
  JSON.stringify(targets, (_, v: unknown) => (typeof v === 'number' && (!Number.isFinite(v) || Object.is(v, -0)) ? `#${Object.is(v, -0) ? '-0' : v}` : v === undefined ? null : v));

// ----- UGM's player ----------------------------------------------------------------------------------------------------------------

const AT_REST = 18n;
const [MOVED, PRESSED, LET_GO, KEY_DOWN, KEY_UP] = [1, 2, 3, 4, 5];
// The keys that are pressed, as player.ugm numbers them, and what they type.
const KEYS: Record<string, [key: number, character: number]> = { ' ': [32, 32], a: [65, 97], ArrowLeft: [256, 0], 1: [49, 49], Enter: [260, 13] };
const TURNS = ['all around', 'left-right', "don't rotate"];
const EFFECTS = 7;

export type Player = { play(project: Project): Result };

export async function player(env: CheckEnv): Promise<Player> {
  const design: Design = elaborate(await Promise.all(SOURCES.map(async (s) => ({ file: `machines/${s}.ugm`, text: await env.text(`machines/${s}.ugm`) }))), 'scratch');
  const m = wasm(design) as WasmMachine;
  const reg = (name: string): bigint => m.reg(`player.${name}`) as bigint;
  const slots = new Map<string, number>();
  const slot = (name: string): number => slots.get(name) ?? slots.set(name, m.memSlot(`player.${name}`)).get(name)!;
  const cell = (name: string, at: number): bigint => m.memValue(slot(name), at) as bigint;
  const count = (name: string, at: number): number => Number(cell(name, at));
  const bits = new DataView(new ArrayBuffer(8));
  const real = (v: bigint): number => { bits.setBigUint64(0, v); return bits.getFloat64(0); };
  const text = (h: number): string => {
    const at = count('text_at', count('text_in', h));
    return String.fromCharCode(...Array.from({ length: count('text_n', h) }, (_, i) => count('chars', at + i)));
  };
  const value = (v: bigint): unknown => {              // as player.ugm writes values
    const what = Number(v & 0xFFFFFFFFn);
    switch (v >> 48n) {
      case 0xFFF9n: return what === 1;
      case 0xFFFAn: return what === 1 ? null : undefined;
      case 0xFFFBn: return text(what);
      case 0xFFFCn: return Array.from({ length: count('list_n', what) }, (_, i) => value(cell('cell', count('list_at', what) + i)));
      default: return real(v);
    }
  };
  const target = (t: number): Target => {
    const sprite = count('t_sprite', t);
    const places = Array.from({ length: count('s_places_n', sprite) }, (_, i) => i).filter((i) => cell('p_list', count('s_places', sprite) + i) !== 2n);
    const number = (name: string): number => real(cell(name, t));
    return [
      text(count('s_name', sprite)), cell('t_clone', t) === 0n, number('t_x'), number('t_y'), number('t_direction'), number('t_size'), count('t_costume', t), cell('t_visible', t) === 1n,
      cell('t_drags', t) === 1n, number('t_volume'), TURNS[count('t_turns', t)], Array.from({ length: EFFECTS }, (_, k) => real(cell('t_effect', t * 8 + k))),
      places.map((i) => [text(count('p_name', count('s_places', sprite) + i)), value(cell('cell', count('t_cells', t) + i))]),
    ];
  };
  const targets = (): Target[] => {
    const stage = Number(reg('the_stage'));
    const others = Array.from({ length: Number(reg('by_layer_n')) }, (_, i) => count('by_layer', i)).filter((t) => t !== stage && t < design.mems[slot('t_used')].size && cell('t_used', t) !== 0n);
    return [stage, ...others].map(target);
  };
  const run = (ticks: number): void => void m.run(ticks, [], () => false);
  // Until `done`, for no more than ten seconds of the player's time.
  const until = (done: () => boolean, ticks: number): void => {
    for (let t = 0; !done(); t += ticks) {
      if (reg('fault') !== 0n) throw new Error(`the player stops with fault ${reg('fault')}`);
      if (t > 2_400_000) throw new Error('the player does not go on');
      run(ticks);
    }
  };
  const happens = (what: number, a: number, b: number): void => {
    m.setReg('event', BigInt(what) << 60n | BigInt(a) << 32n | BigInt(b));
    m.setReg('event_on', 1n);
    run(1);
  };

  const setups = parseSetups(JSON.parse(await env.text('machines/scratch/setups.json')), 'machines/scratch/setups.json', () => new Uint8Array(1));
  const { from, steps, sha256: digest } = setups.served.fonts.file;
  const fonts = await takeFile(env, setups, from, steps);
  if (sha256(fonts) !== digest) throw new Error('the fonts are not those that machines/scratch/setups.json pins');
  m.writeMemory(slot('fonts'), Uint32Array.from(fonts), 0);
  const waiting = m.held();
  return {
    play({ bytes, deeds, frames }) {
      m.hold(waiting);
      m.writeMemory(slot('file'), Uint32Array.from(bytes), 0);
      m.setReg('player.file_size', BigInt(bytes.length));
      until(() => reg('playing') !== 0n && reg('doing') === AT_REST, 1);
      let next = 0;
      let down = false;
      const held: string[] = [];
      for (let frame = 1; frame <= frames; frame++) {
        for (; next < deeds.length && deeds[next].frame <= frame; next++) {
          const { mouse, key } = deeds[next];
          if (mouse) {
            const [x, y, pressed] = mouse;
            happens(pressed === down ? MOVED : pressed ? PRESSED : LET_GO, x * 2, y * 2);
            down = pressed;
          }
          if (key) happens(key[1] ? KEY_DOWN : KEY_UP, ...KEYS[key[0]]);
        }
        const before = reg('frames');
        until(() => reg('frames') !== before, 500);
        until(() => reg('doing') === AT_REST, 1);
        held.push(written(targets()));
      }
      const view = m.heldMemory(slot('view'))!;
      return resultOf(held, (at) => Number(view[at]));
    },
  };
}

// ----- the check ---------------------------------------------------------------------------------------------------------------------

export const scratchRecorded: Check = {
  id: 'scratch-recorded',
  machine: 'scratch',
  divide: { slices: 2, units: async () => PROJECTS.map((p) => p.name) },
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    const { play } = await player(env);
    const items = PROJECTS.filter((p) => !units || units.includes(p.name)).map(({ name, make }): ItemResult => {
      const failures: string[] = [];
      const want = RESULTS[name];
      try {
        const got = play(make());
        if (got.held !== want.held) failures.push('what the project holds is not the same after every frame');
        const far = farthest(got.seen, want.seen);
        if (far > NEAR && !FARTHER.includes(name)) failures.push(`the mean colour of a part of the picture differs by ${far} of 255`);
      } catch (e) {
        failures.push((e as Error).message);
      }
      return { id: name, passed: failures.length === 0 ? 1 : 0, total: 1, failures };
    });
    return { check: this.id, unit: 'project', items };
  },
};
