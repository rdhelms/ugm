// Checks of the sound bank module (machines/sound-bank) beside the evidence check checks/sound-bank-fluidsynth.ts: that
// FluidSynth (https://github.com/FluidSynth/fluidsynth, LGPL-2.1-or-later), built at test time from its published sources,
// gives the numbers that the check records, of which only the sound is used; and what the module does that FluidSynth does
// not show.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { elaborate, Session, sha256 } from '../src/index.ts';
import { wasm } from '../src/wasm.ts';
import { FLUIDSYNTH_REVISION, NOTES, bankOf, lengthOf, places } from '../checks/sound-bank-fluidsynth.ts';
import { FLUIDSYNTH_HEARD } from '../checks/sound-bank-heard.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';

const has = (tool: string) => spawnSync(tool, ['--version']).status === 0;

// test/sound-bank-oracle.cpp with FluidSynth at the revision, built into .cache once; null when the host lacks what that needs.
function fluidsynth(): string | null {
  const driver = join(root, 'test', 'sound-bank-oracle.cpp');
  const dir = join(root, '.cache', 'fluidsynth', FLUIDSYNTH_REVISION);
  const exe = join(dir, `oracle-${sha256(readFileSync(driver)).slice(0, 16)}`);
  if (existsSync(exe)) return exe;
  if (!['git', 'cmake', 'make', 'c++'].every(has)) return null;
  const run = (tool: string, ...args: string[]) => execFileSync(tool, args, { cwd: dir, stdio: 'pipe', maxBuffer: 1 << 28, encoding: 'utf8' });
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  run('git', 'init', '-q', 'src');
  run('git', '-C', 'src', 'fetch', '-q', '--depth', '1', 'https://github.com/FluidSynth/fluidsynth.git', FLUIDSYNTH_REVISION);
  run('git', '-C', 'src', 'checkout', '-q', 'FETCH_HEAD');
  assert.equal(run('git', '-C', 'src', 'rev-parse', 'HEAD').trim(), FLUIDSYNTH_REVISION);
  // With nothing that a synthesizer does not need, so that every host builds the same one.
  const without = ['alsa', 'aufile', 'dbus', 'ipv6', 'jack', 'ladspa', 'libinstpatch', 'libsndfile', 'midishare', 'network', 'openmp', 'oss', 'pipewire', 'portaudio', 'pulseaudio', 'readline', 'sdl2', 'sdl3', 'systemd', 'threads'];
  run('cmake', '-S', 'src', '-B', 'build', '-DCMAKE_BUILD_TYPE=Release', '-Dosal=cpp11', ...without.map((w) => `-Denable-${w}=0`));
  run('cmake', '--build', 'build', '--target', 'libfluidsynth', '-j', String(availableParallelism()));
  run('c++', '-O2', '-o', exe, driver, '-Isrc/include', '-Ibuild/include', '-Lbuild/src', '-lfluidsynth', `-Wl,-rpath,${join(dir, 'build', 'src')}`);
  return exe;
}

test('FluidSynth gives, for each note of checks/sound-bank-fluidsynth.ts, the numbers that the check records', async (t) => {
  const exe = fluidsynth();
  if (!exe) return t.skip('this host has no git, CMake, make or C++ compiler');
  const bank = join(root, '.cache', 'fluidsynth', 'bank.sf2');
  writeFileSync(bank, await bankOf(nodeEnv));
  const lines = NOTES.flatMap(([, steps]) => ['n', ...steps.map((s) => (typeof s === 'number' ? `s ${s}` : `m ${s[0]} ${s[1]} ${s[2] ?? 0}`))]);
  const bytes = execFileSync(exe, [bank], { input: `${lines.join('\n')}\n`, maxBuffer: 1 << 30, stdio: ['pipe', 'pipe', 'ignore'] });
  let at = 0;
  const gives = Int16Array.from(NOTES.flatMap(([, steps]) => {
    const here = places(lengthOf(steps)).flatMap((p) => [0, 4].map((side) => Math.round(32768 * bytes.readFloatLE(at + 8 * p + side))));
    at += 8 * lengthOf(steps);
    return here;
  }));
  assert.equal(at, bytes.length);
  if (process.env.UGM_RECORD) { writeFileSync(process.env.UGM_RECORD, Buffer.from(gives.buffer).toString('base64')); return; }
  const recorded = new Int16Array(Uint8Array.from(Buffer.from(FLUIDSYNTH_HEARD, 'base64')).buffer);
  assert.equal(recorded.length, gives.length);
  // Floating-point sums differ a little between processors and compilers.
  gives.forEach((v, i) => assert.ok(Math.abs(v - recorded[i]) <= 1, `number ${i} is ${v}, recorded as ${recorded[i]}`));
});

// A MIDI board (machines/sound-bank/midi-board.ugm) that is sent a byte in each of its samples, from the 1000th on.
const BOARD = `component board_test {
  inst board: midi_board(TICKS = 2750000);
  mem bytes: u8[4096];
  reg length: u32;
  reg samples: u32;
  comb { board.sent = board.sample == 1 && samples >= 1000 && samples < 1000 + length; board.midi = bytes[(samples - 1000)[11:0]]; }
  tick { if board.sample == 1 { samples = samples + 1; } }
  host media bank(memory = board.bank, length = board.size);
  host media bytes(memory = bytes, length = length);
  host audio sound(samples = 44100, seconds = 1, strobe = board.sample, channels = [board.left, board.right]);
}`;
const described = ['midi-board', 'sound-bank'].map((f) => `machines/sound-bank/${f}.ugm`).map((file) => ({ file, text: readFileSync(join(root, file), 'utf8') }));

// So many samples of the board's left side when it is sent these bytes.
async function board(bytes: number[], samples = 30000): Promise<number[]> {
  const session = new Session(elaborate([{ file: 'board-test.ugm', text: BOARD }, ...described], 'board_test'), wasm);
  session.load('bank', await bankOf(nodeEnv));
  session.load('bytes', Uint8Array.from(bytes));
  const left: number[] = [];
  while (left.length < samples) for (const v of session.run(50000).audio[0].channels[0]) left.push(v);
  return left.slice(0, samples);
}
const loudness = (sound: number[]) => Math.sqrt(sound.reduce((n, v) => n + v * v, 0) / sound.length);
const silence = (n: number): number[] => Array(n).fill(0xFE); // active sensing: a message of one byte that says nothing

test('a MIDI board hears the same music with and without running status, among messages in real time, and after others that it does not know', async () => {
  const plain = await board([...silence(9), 0xC0, 19, 0x90, 60, 100, 0x90, 64, 100, 0x90, 67, 90, 0x80, 60, 0]);
  assert.ok(loudness(plain) > 300, `it is silent: ${loudness(plain)}`);
  assert.deepEqual(await board([0xF0, 0x7D, 1, 2, 3, 4, 0xF7, 0xF1, 5, 0xC0, 19, 0x90, 60, 0xF8, 100, 64, 100, 0xFE, 67, 90, 60, 0]), plain);
});

test('a MIDI board begins again at the messages of General MIDI, GS and XG, and is as loud as it is told', async () => {
  const note = [0x91, 60, 100];
  const before = [0xC1, 56, 0xB1, 7, 20];
  const plain = await board([...silence(20), ...note]);
  for (const reset of [[0xF0, 0x7E, 0x7F, 0x09, 0x01, 0xF7], [0xF0, 0x41, 0x10, 0x42, 0x12, 0x40, 0x00, 0x7F, 0x00, 0x41, 0xF7], [0xF0, 0x43, 0x10, 0x4C, 0x00, 0x00, 0x7E, 0x00, 0xF7]]) {
    assert.deepEqual(await board([...before, ...reset, ...silence(20 - before.length - reset.length), ...note]), plain);
  }
  assert.notDeepEqual(await board([...before, ...silence(20 - before.length), ...note]), plain);
  const half = loudness(await board([0xF0, 0x7F, 0x7F, 0x04, 0x01, 0x00, 0x40, 0xF7, ...silence(12), ...note]));
  assert.ok(Math.abs(half / loudness(plain) - 0.5) < 0.01, `at half its volume it is ${half}, where it was ${loudness(plain)}`);
});

test('a bend of the pitch is as far as MIDI says: 2 half tones each way, or as many as registered parameter 0 gives', async () => {
  // The frequency near `about` that is the strongest in the sound.
  const pitch = (sound: number[], about: number): number => {
    const strength = (f: number) => {
      let re = 0, im = 0;
      sound.forEach((v, i) => { re += v * Math.cos(2 * Math.PI * f * i / 44100); im += v * Math.sin(2 * Math.PI * f * i / 44100); });
      return re * re + im * im;
    };
    const near = Array.from({ length: 61 }, (_, i) => about * 2 ** ((i - 30) / 600)); // 2 cents apart
    return near.map((f): [number, number] => [strength(f), f]).sort((a, b) => b[0] - a[0])[0][1];
  };
  for (const [bytes, tones] of [[[0xE0, 0x00, 0x00], -2], [[0xE0, 0x7F, 0x7F], 2], [[0xB0, 101, 0, 100, 0, 6, 12, 0xE0, 0x7F, 0x7F], 12]] as [number[], number][]) {
    const about = 440 * 2 ** ((60 - 69 + tones) / 12);
    const heard = pitch((await board([0xC0, 80, ...bytes, 0x90, 60, 100], 50000)).slice(6000), about);
    assert.ok(Math.abs(1200 * Math.log2(heard / about)) <= 5, `key 60 bent by ${tones} half tones is heard at ${heard.toFixed(2)} Hz, not ${about.toFixed(2)}`);
  }
});
