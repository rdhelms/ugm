// Checks of the IBM PC XT (machines/ibmpc) running GLaBIOS (https://github.com/640-KB/GLaBIOS, GPL-3.0), a freely
// licensed BIOS for the PC and XT, and booting FreeDOS 1.4 (https://www.freedos.org, GPL-2.0) from its floppy
// edition's 720 KB boot disk; both are fetched from their publishers at test time and never stored in this
// repository. The BIOS's power-on self-test exercises the board's chips as it finds them, and the boot exercises the
// floppy disk controller and DMA: these checks state what they report. They are not evidence about the original
// machine (GLaBIOS is not IBM's BIOS); no claim rests on them.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { Session, sha256 } from '../src/index.ts';
import { unzip } from '../checks/formats.ts';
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
  assert.match(text, /FDD {4}\[ 2 \]/);
  assert.doesNotMatch(text, /POST Error/);
});

const FREEDOS = 'https://www.ibiblio.org/pub/micro/pc-stuff/freedos/files/distributions/1.4/FD14-FloppyEdition.zip';
const FREEDOS_SHA256 = '45b1fa7c52dd996c3bfa5e352ffcd410781b952a6ad629f15a4c9ec4bbaefc5a';

test('the IBM PC XT boots FreeDOS 1.4 from its 720 KB boot disk in drive A, to the floppy edition\'s first menu', async () => {
  const rom = await nodeEnv.fetch(GLABIOS);
  const zip = await nodeEnv.fetch(FREEDOS);
  assert.equal(sha256(zip), FREEDOS_SHA256, 'the release this check was written for');
  const disk = (await unzip(zip)).get('720k/x86BOOT.img')!;
  const s = new Session(machineDesign('ibm_pc_xt', 'ibmpc'), compiled);
  s.load('bios', rom);
  s.load('drive_a', disk);
  s.run(4772727 * 14);
  const text = screenText(s).join('\n');
  assert.match(text, /FreeDOS 1\.4 Floppy Edition:/);
  assert.match(text, /Please select your language/);
});
