// Sound in Ogg Vorbis: the samples of a file of the web platform tests (webcodecs/sfx-vorbis.ogg, BSD-3-Clause, fetched) beside those
// that FFmpeg's decoder makes of it. And Fourier's transform beside the sum that defines it.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { wasm } from '../src/wasm.ts';
import { nodeEnv } from './corpus.ts';
import { machineDesign } from './load.ts';

const FILE = 'https://raw.githubusercontent.com/web-platform-tests/wpt/61c600e7c9397b4b131ca7b569105c50eb7f16aa/webcodecs/sfx-vorbis.ogg';
// Each 32nd sample that `ffmpeg -i sfx-vorbis.ogg -f s16le` writes.
const FFMPEG = [
  -89, 29349, -25209, -8825, 32709, -19278, -16041, 32751, -12083, -22706, 31554, -3922, -28349, 27845, 4474, -31304, 22486, 12060, -32768, 16134, 19396, -32568, 8316, 25415, -30037,
  159, 29904, -25613, -8133, 32339, -19588, -15826, 32767, -12408, -22655, 31533, -4197, -28103, 28059, 4098, -31499, 22543, 12279, -32768, 15805, 19523, -32441, 8115, 25490, -29893,
  -6, 29908, -25489, -8212, 32525, -19478, -15986, 32767, -12191, -22739, 31551, -4115, -28047, 27985, 4220, -31557, 22637, 12256, -32768, 15879, 19463, -32424, 8180, 25411, -29823,
  28, 29787, -25424, -8125, 32378, -19472, -15841, 32767, -12282, -22644, 31618, -4270, -28011, 28165, 4012, -31596, 22936, 12060, -32768, 16141, 19461, -32600, 8244, 25529, -29881,
  -210, 30133, -25412, -8573, 32767, -19403, -16262, 32767, -12027, -23100, 31576, -4110, -27860, 27697, 3905, -31070, 22391, 12033, -32768, 16011, 19272, -32530, 8264, 25705,
];

test('Vorbis: a file gives the samples that FFmpeg makes of it, each within 1', async () => {
  const m = wasm(machineDesign('vorbis', 'vorbis'));
  const file = await nodeEnv.fetch(FILE);
  m.writeMemory(m.memSlot('source'), Uint32Array.from(file));
  m.setReg('limit', BigInt(file.length));
  const got: number[] = [];
  for (let task = 1n; m.reg('over') === 0n; task = 2n) {
    m.setReg('task', task);
    for (let i = 0; m.reg('task') !== 0n; i++) {
      assert.ok(i < 100_000, 'a packet is done');
      m.run(64, [], () => false);
    }
    for (let i = 0; i < Number(m.reg('made_n')); i++) got.push(Number(BigInt.asIntN(16, m.memValue(m.memSlot('made'), i))));
  }
  assert.deepEqual([m.reg('ears'), m.reg('rate')], [1n, 48000n]);
  const far = FFMPEG.map((v, i) => Math.abs(v - got[32 * i]));
  assert.ok(Math.max(...far) <= 1, `one differs by ${Math.max(...far)}`);
});

test("Fourier's transform is the sum that defines it, in both directions", () => {
  const m = wasm(machineDesign('fourier', 'fourier'));
  const [bits, n] = [6, 64];
  const [x, y] = [m.memSlot('x'), m.memSlot('y')];
  const wordOf = (v: number): bigint => new BigUint64Array(new Float64Array([v]).buffer)[0];
  const read = (slot: number): number[] => Array.from({ length: n }, (_, i) => new Float64Array(new BigUint64Array([m.memValue(slot, i)]).buffer)[0]);
  for (const back of [0, 1]) {
    const given = Array.from({ length: n }, (_, i) => [((i * 37 + 11) % 101) / 50 - 1, ((i * 53 + 7) % 97) / 48 - 1]);
    given.forEach(([re, im], i) => { m.setMemValue(x, i, wordOf(re)); m.setMemValue(y, i, wordOf(im)); });
    m.setReg('bits', BigInt(bits));
    m.setReg('back', BigInt(back));
    m.setReg('task', 1n);
    for (let i = 0; m.reg('task') !== 0n; i++) {
      assert.ok(i < 100, 'it is done');
      m.run(1, [], () => false);
    }
    const [re, im] = [read(x), read(y)];
    for (let k = 0; k < n; k++) {
      let [a, b] = [0, 0];
      given.forEach(([p, q], i) => {
        const turn = (back ? 2 : -2) * Math.PI * i * k / n;
        a += p * Math.cos(turn) - q * Math.sin(turn);
        b += p * Math.sin(turn) + q * Math.cos(turn);
      });
      assert.ok(Math.hypot(re[k] - a, im[k] - b) < 1e-11, `number ${k}`);
    }
  }
});
