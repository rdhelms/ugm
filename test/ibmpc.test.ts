// Checks of the IBM PC XT (machines/ibmpc) running GLaBIOS (https://github.com/640-KB/GLaBIOS, GPL-3.0), a freely
// licensed BIOS for the PC and XT, fetched from its release at test time and never stored in this repository. The
// BIOS's power-on self-test exercises the board's chips as it finds them: these checks state what it reports. They
// are not evidence about the original machine (GLaBIOS is not IBM's BIOS); no claim rests on them.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { Session, sha256 } from '../src/index.ts';
import { compiled } from '../src/compile.ts';
import { nodeEnv } from './corpus.ts';
import { machineDesign } from './load.ts';

const GLABIOS = 'https://github.com/640-KB/GLaBIOS/releases/download/v0.4.2/GLABIOS_0.4.2_8X.ROM';
const GLABIOS_SHA256 = 'c2bc9ec1893c0ea4098433c862b97e546c4877c6a21c5bc23792ea2b6639c7d4';

// The text of the CGA's screen in 80-column text mode, one string per row.
function screenText(s: Session): string[] {
  const m = (s as unknown as { machine: import('../src/executor.ts').Executor }).machine;
  const vram = m.memSlot('video.vram');
  return Array.from({ length: 25 }, (_, r) => Array.from({ length: 80 }, (_, c) => {
    const ch = Number(m.memValue(vram, (r * 80 + c) * 2));
    return ch >= 32 && ch < 127 ? String.fromCharCode(ch) : ' ';
  }).join('').trimEnd());
}

test('the IBM PC XT runs GLaBIOS\'s power-on self-test to its end, which finds 640 KB, the CGA and the 8088, and no error', async () => {
  const rom = await nodeEnv.fetch(GLABIOS);
  assert.equal(sha256(rom), GLABIOS_SHA256, 'the release this check was written for');
  const s = new Session(machineDesign('ibm_pc_xt', 'ibmpc'), compiled);
  s.load('bios', rom);
  s.run(4772727 * 10);
  const text = screenText(s).join('\n');
  assert.match(text, /RAM {4}\[ 640 KB OK \]/);
  assert.match(text, /Video {2}\[ CGA \]/);
  assert.match(text, /CPU {4}\[ 8088 \]/);
  assert.doesNotMatch(text, /POST Error/);
});
