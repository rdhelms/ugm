// machines/pyxel beside the original Pyxel 3.0.8 (https://github.com/kitao/pyxel, MIT), which test/pyxel.test.ts fetches and runs. The
// programs are those that Pyxel's makers give as examples, small ones and whole games; they are in the package that the check fetches. Both run the same:
// BEFORE goes in front of each program and fixes its chances, and the same keys are pressed at the same pictures.
// pyxel-pictures: the pictures of the programs; the unit is a picture.
// pyxel-sounds: two seconds of each of the sounds in SOUNDS, which are UGM's own; the unit is a sound. The numbers differ a little, because Pyxel
// computes with fractions of 32 bits what machines/pyxel computes in another order. A sound passes if the difference, as root mean square, is less than
// a hundredth of the sound.
// checks/pyxel-results.ts has what the original gives: the first 48 bits of the SHA-256 of a picture, and every STRIDE-th sample of a sound.

import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import type { Design } from '../src/index.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import { unzip, zip } from '../web/zip.ts';
import { PICTURES, SOUND_SAMPLES } from './pyxel-results.ts';
import { pythonDesign } from './python-tests.ts';

export type Files = { name: string; bytes: Uint8Array }[];
export const PACKAGE = 'https://files.pythonhosted.org/packages/1f/5a/d1034ab0b4939928ce43d9c6ef6350acc038f1eed375000e2a142ce12d38/pyxel-3.0.8-cp311-abi3-manylinux_2_28_x86_64.whl';
export const PACKAGE_SHA256 = '8db5fedbe090798887127d40317d54e9c46f19de2045f4add1e17848dd508882';
const PARTS = ['png/png', 'jpeg/jpeg', 'deflate/inflate', 'mp3/mp3', 'fourier/fourier', 'vorbis/vorbis', ...['pyxel', 'drawing', 'numbers', 'sound', 'recordings', 'library'].map((f) => `pyxel/${f}`)];
export const pyxelDesign = (env: Pick<CheckEnv, 'text'>): Promise<Design> => pythonDesign(env, 'pyxel(MIB = 32)', PARTS);

// ----- the programs

const EXAMPLES = [
  '01_hello_pyxel', '02_jump_game', '03_draw_api', '04_sound_api', '05_color_palette', '06_click_game', '07_snake', '08_triangle_api', '09_shooter', '10_platformer', '11_offscreen',
  '12_perlin_noise', '13_custom_font', '14_synthesizer', '15_tiled_map_file', '16_transform', '18_audio_playback', '19_perspective', '99_flip_animation',
];
const GAMES = ['30sec_of_daylight', 'cursed_caverns', 'laser-jetman', 'mega_wing', 'megaball', 'space_rescue', 'vortexion'];
export const PROGRAMS = [...EXAMPLES, ...GAMES];
// How many pictures a program draws, and which of them are compared: each n-th.
export const lengthOf = (name: string): { pictures: number; each: number } => (GAMES.includes(name) ? { pictures: 600, each: 20 } : { pictures: 60, each: 6 });

// (The music that gen_bgm makes up is not described, so it is left out in both. The mouse stays where it is, and is not shown.)
const BEFORE = `import pyxel as _p, random as _r
_first = _p.init
def _init(*a, **k):
    _first(*a, **k)
    _p.rseed(1); _p.nseed(1); _r.seed(1)
_p.init, _p.mouse, _p.gen_bgm = _init, lambda shown: None, lambda *a, **k: ['T120 C']
`;
export async function programFiles(env: Pick<CheckEnv, 'fetch'>, name: string): Promise<{ main: string; files: Files }> {
  const examples = 'pyxel/examples/';
  const all = (await unzip(await env.fetch(PACKAGE))).files.filter((f) => f.name.startsWith(examples)).map((f) => ({ name: f.name.slice(examples.length), bytes: f.bytes }));
  let main = `${name}.py`;
  let files = all.filter((f) => f.name === main || f.name.startsWith('assets/'));
  if (GAMES.includes(name)) {
    files = (await unzip(all.find((f) => f.name === `apps/${name}.pyxapp`)!.bytes)).files;
    const start = files.find((f) => f.name.endsWith('.pyxapp_startup_script'))!;
    main = start.name.slice(0, start.name.lastIndexOf('/') + 1) + new TextDecoder().decode(start.bytes).trim();
  } else files = files.map((f) => (f.name === main ? { ...f, name: 'main.py' } : f));
  if (!GAMES.includes(name)) main = 'main.py';
  return { main, files: files.map((f) => {
    if (f.name !== main) return f;
    const text = new TextDecoder().decode(f.bytes);
    const at = text.startsWith('"""') ? text.indexOf('"""', 3) + 4 : 0; // (a text at the start is the program's description)
    return { ...f, bytes: new TextEncoder().encode(text.slice(0, at) + BEFORE + text.slice(at)) };
  }) };
}

// The keys that are pressed: after the picture `at`, the key at the place `usage` (as USB numbers them) goes down or up. They are chosen by chance, of
// the arrows, Space, Enter, X and Z.
export const KEYS: { at: number; usage: number; down: boolean }[] = [];
{
  const usages = [79, 80, 81, 82, 44, 40, 27, 29, 79, 44, 82];
  const free = new Map<number, number>();
  let seed = 7;
  const chance = (n: number): number => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 16) % n; };
  for (let at = 5; at < 600; at += 1 + chance(24)) {
    const usage = usages[chance(usages.length)];
    const until = at + 2 + chance(28);
    if ((free.get(usage) ?? 0) < at) {
      KEYS.push({ at, usage, down: true }, { at: until, usage, down: false });
      free.set(usage, until);
    }
  }
  KEYS.sort((a, b) => a.at - b.at);
}

// ----- the sounds: what is done with a Sound `s`, or with the first Music `m` and the Sounds `S`

export const SOUNDS: Record<string, string> = {
  'triangle': "s.set('c2e2g2c3', 't', '7', 'n', 30)",
  'square, volumes': "s.set('c1c2c3c4r', 's', '7531', 'n', 20)",
  'pulse': "s.set('a2b2f#3g-1', 'p', '6', 'n', 25)",
  'noise': "s.set('c2e2g2c3', 'n', '7', 'n', 30)",
  'tones and effects': "s.set('c2e2g2c3a2b2', 'tspn', '7', 'svfhqn', 25)",
  'fast': "s.set('c3c3c3g3g3c4', 's', '7', 'f', 7)",
  'high': "s.set('b4a4g4f4', 's', '7', 'n', 10)",
  'MML': "s.mml('T120 L8 O4 CDEF GAB>C')",
  'MML, more': "s.mml('T150 Q90 @1 V100 O5 L16 [C E G >C<]2 R8 @2 K-12 Y25 C4&C8 D4. E&E')",
  'MML, envelopes': "s.mml('T100 @ENV1{127,20,60,30,0} @VIB1{12,18,50} @GLI1{-300,24} O4 L4 CEG @ENV0 >C @GLI2{*,*} L8 CGCG')",
  'MML, ties': "s.mml('T160 L8 [C D&]3 D E')",
  'four voices': "S[0].set('c2e2g2c3', 't', '7', 'n', 30); S[1].set('c1c1g1g1', 'p', '5', 'f', 15); S[2].mml('T120 @3 V90 L16 C>C<C4 R8'); "
    + "S[3].set('e3d3', 's', '4', 'v', 30); S[4].set('rrc4', 's', '4', 's', 10); m.set([0, 1], [1], [2], [3, 4])",
  'recorded (Ogg Vorbis)': "s.pcm('assets/audio_bgm1.ogg')",
};
export const SECONDS = 2;
export const STRIDE = 47;
const RATE = 22050;
const setting = "import pyxel\npyxel.init(8, 8)\ns, m, S = pyxel.sounds[0], pyxel.musics[0], pyxel.sounds\n";
const played = (code: string): string => `${setting}${code}\n${code.includes('m.set') ? 'pyxel.playm(0, loop=True)' : 'pyxel.play(0, 0, loop=True)'}\npyxel.run(lambda: 0, lambda: 0)\n`;
// The same for the original, which can write a sound to a file.
export const savedAs = (code: string, file: string): string => `${setting}${code}\n${code.includes('m.set') ? 'm' : 's'}.save('${file}', ${SECONDS}.0)\n`;

// ----- the run on UGM

export interface Picture { readonly width: number; readonly height: number; readonly rgba: Uint8Array | Uint8ClampedArray }
export function pictureHash(p: Picture): string {
  const rgb = new Uint8Array(p.width * p.height * 3);
  for (let i = 0; i < p.width * p.height; i++) for (let c = 0; c < 3; c++) rgb[i * 3 + c] = p.rgba[i * 4 + c];
  return sha256(rgb).slice(0, 12);
}
const TICKS = 65536;
const MOST = 20_000; // so many times TICKS, at most

function session(design: Design, files: Files): Session {
  const s = new Session(design, wasm);
  s.setInput('now', 1_766_800_000n);
  s.load('game', zip(files));
  return s;
}
async function pictures(env: CheckEnv, design: Design, name: string): Promise<string[]> {
  const { pictures, each } = lengthOf(name);
  const s = session(design, (await programFiles(env, name)).files);
  const places = design.host.places.find((p) => p.name === 'keyboard')!.usages;
  const hashes: string[] = [];
  let [keys, n, next] = [0n, 0, 0];
  for (let i = 0; i < MOST && n < pictures; i++) {
    const { frames } = s.run(TICKS, { untilFrame: true });
    if (frames.length === 0) continue;
    n++;
    if (n % each === 0) hashes.push(pictureHash(frames[0]));
    for (; next < KEYS.length && KEYS[next].at <= n; next++) {
      const bit = 1n << BigInt(places.indexOf(KEYS[next].usage));
      keys = KEYS[next].down ? keys | bit : keys & ~bit;
    }
    s.setInput('keys', keys);
  }
  return hashes;
}
// How far the sound of UGM is from the original's, as a part of it. UGM's begins later, by as much as fits best.
function distance(got: readonly number[], want: readonly number[]): number {
  const begin = got.findIndex((v) => v !== 0);
  const loud = want.reduce((a, v) => a + v * v, 0);
  let best = Infinity;
  for (let late = Math.max(0, begin - 100); late < begin + 100; late++) {
    let sum = 0;
    for (let i = 0; i < want.length && sum < best; i++) { const d = (got[late + i * STRIDE] ?? 0) - want[i]; sum += d * d; }
    best = Math.min(best, sum);
  }
  return Math.sqrt(best / loud);
}
async function sound(env: CheckEnv, design: Design, name: string): Promise<number> {
  const assets = (await programFiles(env, '18_audio_playback')).files.filter((f) => SOUNDS[name].includes(f.name));
  const s = session(design, [{ name: 'main.py', bytes: new TextEncoder().encode(played(SOUNDS[name])) }, ...assets]);
  const got: number[] = [];
  let begun = -1;
  for (let i = 0; i < MOST && (begun < 0 || got.length < begun + RATE * SECONDS + 200); i++) {
    got.push(...s.run(TICKS).audio[0].channels[0]);
    if (begun < 0) begun = got.findIndex((v) => v !== 0);
  }
  const bytes = Uint8Array.from(atob(SOUND_SAMPLES[name]), (c) => c.charCodeAt(0));
  return distance(got, [...new Int16Array(bytes.buffer)]);
}

const LEAST = 0.01;
export const pyxelPictures: Check = {
  id: 'pyxel-pictures',
  machine: 'pyxel',
  async run(env: CheckEnv): Promise<CheckResult> {
    const design = await pyxelDesign(env);
    const items: ItemResult[] = [];
    for (const name of PROGRAMS) {
      const got = await pictures(env, design, name);
      const { each } = lengthOf(name);
      PICTURES[name].forEach((want, i) => items.push({ id: `${name}, picture ${(i + 1) * each}`, passed: got[i] === want ? 1 : 0, total: 1, failures: got[i] === want ? [] : ['differs'] }));
    }
    return { check: this.id, unit: 'picture', items };
  },
};
export const pyxelSounds: Check = {
  id: 'pyxel-sounds',
  machine: 'pyxel',
  async run(env: CheckEnv): Promise<CheckResult> {
    const design = await pyxelDesign(env);
    const items: ItemResult[] = [];
    for (const name of Object.keys(SOUNDS)) {
      const far = await sound(env, design, name);
      items.push({ id: name, passed: far < LEAST ? 1 : 0, total: 1, failures: far < LEAST ? [] : [`differs by ${(far * 100).toFixed(2)}%`] });
    }
    return { check: this.id, unit: 'sound', items };
  },
};
