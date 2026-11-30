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
import { blank720k, writeFile } from '../checks/fat12.ts';
import { egaBios } from '../checks/egabios.ts';
import type { OwnFile } from '../src/evidence.ts';
import { compiled } from '../src/compile.ts';
import { nodeEnv } from './corpus.ts';
import { machineDesign } from './load.ts';

const GLABIOS = 'https://github.com/640-KB/GLaBIOS/releases/download/v0.4.2/GLABIOS_0.4.2_8X.ROM';
const GLABIOS_SHA256 = 'c2bc9ec1893c0ea4098433c862b97e546c4877c6a21c5bc23792ea2b6639c7d4';

// The text of the CGA's screen in 80-column text mode, one string per row.
function screenText(s: Session): string[] {
  const m = (s as unknown as { machine: import('../src/executor.ts').Executor }).machine;
  const vram = m.memSlot('card.video.vram');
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

// King's Quest I as GOG's 2016 collection has it, without saved games.
const KQ1: OwnFile[] = [
  { name: 'AGI', bytes: 39424, sha256: '5ab189ebd9822739962767afe0113853e23797ef16dd4784d2dc93423934fb74' },
  { name: 'AGIDATA.OVL', bytes: 8192, sha256: 'f7ca256c1c0ab12509d695baabdd44a3c5e72a570b08118d3ead995a47f4c383' },
  { name: 'CGA_GRAF.OVL', bytes: 1024, sha256: '59f0fa637f68cb5fecbd5d0d507a911a9ead32d083f785acba8d9b5a93bdf984' },
  { name: 'EGA_GRAF.OVL', bytes: 1024, sha256: 'c0f6cf0352e66710ae04132a32cead417233dbccf2244c87f3021ba6e1ad2404' },
  { name: 'HGC_FONT', bytes: 3072, sha256: 'd670b9ad81492f6894481553a0b71d4ffb16c60dfb8868a47ae8ab5207fb06fa' },
  { name: 'HGC_GRAF.OVL', bytes: 1536, sha256: '20d1f56b2ffe573570804c7ad5c27c909302677944a9c9ec69b6b01c406ab192' },
  { name: 'HGC_OBJS.OVL', bytes: 1024, sha256: '9e95f7772e04820ecd2cdddc6b5759008e1dc1b8b96a4119e894128cf7f545b8' },
  { name: 'IBM_OBJS.OVL', bytes: 512, sha256: '4f6c7d5d67f6c86a784f7b9c55eb7992b598efd8ec625955c5efe759a0aa0525' },
  { name: 'JR_GRAF.OVL', bytes: 512, sha256: 'fb41e85e936ddef31a706f87a5097b65a676846e19c8a796b06296725ab7b05d' },
  { name: 'KQ1.COM', bytes: 3121, sha256: '1a5fef60e521d1e30498c6883c89e3cc6d72c5591117eafd8c94d9669f9bdf86' },
  { name: 'LOGDIR', bytes: 315, sha256: '18d53ac02a5457494f03352c36a4a4c2eb8251df70fff8dae6dc3d5b41d55b38' },
  { name: 'OBJECT', bytes: 331, sha256: '2d1b7a75bb443b4a340cb8d9a2842ff5c834d7d597ea2a1365b6a7a2dfb57985' },
  { name: 'PICDIR', bytes: 255, sha256: '7a2181429c473c5983547f115869c1a948249d986d0176f5fa30b605510cc3c9' },
  { name: 'SNDDIR', bytes: 144, sha256: 'fd5d50fd0eac57168e3cd070b7cf0d7040a26d303415f5318142a0695959563d' },
  { name: 'VG_GRAF.OVL', bytes: 512, sha256: 'c93b02bc3dc3f19615232103ee818a9ba6c15fa47c6f2533be8938b729dfd9d3' },
  { name: 'VIEWDIR', bytes: 432, sha256: '1b36ab1ccaa118870ee7d6d651359912e79f35f3acc71858e4b668e3b34e2a04' },
  { name: 'VOL.0', bytes: 48472, sha256: '7f10c63737b4da8cf1633ba7c317ffc84a4bbc4eca10b39d2e349b18636bb5e2' },
  { name: 'VOL.1', bytes: 200630, sha256: '7c3a0c86c8ad1b028dc3d56cafb30a925690f243d70f2e7b2ac6f0dc802b00d0' },
  { name: 'VOL.2', bytes: 90891, sha256: 'b6e321821a0d90809d985f57b279c2f155a6972482c4811c4a737987042a53cf' },
  { name: 'WORDS.TOK', bytes: 3144, sha256: '41d863172326c712c0aebadf12fc63b049ff5d892743f4ee990004c344eb3780' },
];

test('the IBM PC XT runs King\'s Quest I on Sierra\'s own interpreter, from FreeDOS, to its first room (needs a copy)', async (t) => {
  const files: [string, Uint8Array][] = [];
  for (const f of KQ1) {
    const bytes = await nodeEnv.own(f);
    if (!bytes) {
      t.skip(`this host holds no copy of King's Quest I's ${f.name}`);
      return;
    }
    files.push([f.name, bytes]);
  }
  const rom = await nodeEnv.fetch(GLABIOS);
  const zip = await nodeEnv.fetch(FREEDOS);
  assert.equal(sha256(zip), FREEDOS_SHA256);
  const enc = (text: string) => new TextEncoder().encode(text.replace(/\n/g, '\r\n'));
  // Drive A: FreeDOS's boot disk, which starts the game from drive B with the RGB monitor's colours (-r);
  // drive B: the game's files.
  let a = (await unzip(zip)).get('720k/x86BOOT.img')!;
  a = writeFile(a, 'FDCONFIG.SYS', enc('FILES=20\nBUFFERS=20\nSHELL=\\FREEDOS\\BIN\\COMMAND.COM \\FREEDOS\\BIN /E:1024 /P=\\AUTOEXEC.BAT\n'));
  a = writeFile(a, 'AUTOEXEC.BAT', enc('@echo off\nB:\nKQ1 -r\n'));
  let b = blank720k();
  for (const [name, bytes] of files) b = writeFile(b, name, bytes);
  const s = new Session(machineDesign('ibm_pc_xt', 'ibmpc'), compiled);
  s.load('bios', rom);
  s.load('drive_a', a);
  s.load('drive_b', b);
  const second = 4772727;
  const press = (bit: number) => {
    s.setInput('keys', 1n << BigInt(bit));
    s.run(second / 5);
    s.setInput('keys', 0n);
  };
  s.run(second * 20);
  press(0); // Esc, at the interpreter's first screen
  s.run(second * 15);
  press(56); // the space bar, at the title
  s.run(second * 25);
  const m = (s as unknown as { machine: import('../src/executor.ts').Executor }).machine;
  assert.equal(Number(m.reg('card.video.mode')), 0x2A, 'the CGA shows 320 x 200 graphics');
  const vram = new Uint8Array(16384).map((_, i) => Number(m.memValue(m.memSlot('card.video.vram'), i)));
  assert.equal(sha256(vram), KQ1_ROOM_1);
});

// The video memory of the first room, as Sierra's interpreter drew it when this check was written.
const KQ1_ROOM_1 = 'dbaf35f6300af4a98ed8eddd289103046494f4a4ca36de6d4cbb0738c054047e';

test('UGM\'s EGA BIOS is an option ROM: its signature, its length, and a checksum of 0', () => {
  const rom = egaBios();
  assert.deepEqual([rom[0], rom[1], rom[2] * 512], [0x55, 0xAA, rom.length]);
  assert.equal(rom.reduce((s, b) => (s + b) & 0xFF, 0), 0);
});

// The text of an EGA's 80-column screen: the characters in plane 0 (odd/even: the even bytes).
function egaText(s: Session): string[] {
  const m = (s as unknown as { machine: import('../src/executor.ts').Executor }).machine;
  const vram = m.memSlot('card.vram');
  return Array.from({ length: 25 }, (_, r) => Array.from({ length: 80 }, (_, c) => {
    const ch = Number(m.memValue(vram, (r * 80 + c) * 2));
    return ch >= 32 && ch < 127 ? String.fromCharCode(ch) : ' ';
  }).join('').trimEnd());
}

test('the IBM PC XT with an EGA and UGM\'s EGA BIOS runs GLaBIOS\'s self-test, which finds the EGA', async () => {
  const s = new Session(machineDesign('ibm_pc_xt_ega', 'ibmpc'), compiled);
  s.load('bios', await nodeEnv.fetch(GLABIOS));
  s.load('video_bios', egaBios());
  s.run(4772727 * 10);
  const text = egaText(s).join('\n');
  assert.match(text, /Video {2}\[ EGA \]/);
  assert.match(text, /RAM {4}\[ 640 KB OK \]/);
  assert.doesNotMatch(text, /POST Error/);
});

test('King\'s Quest I runs on Sierra\'s interpreter in the EGA\'s 16 colours, with UGM\'s EGA BIOS, to its first room (needs a copy)', async (t) => {
  const files: [string, Uint8Array][] = [];
  for (const f of KQ1) {
    const bytes = await nodeEnv.own(f);
    if (!bytes) {
      t.skip(`this host holds no copy of King's Quest I's ${f.name}`);
      return;
    }
    files.push([f.name, bytes]);
  }
  const zip = await nodeEnv.fetch(FREEDOS);
  const enc = (text: string) => new TextEncoder().encode(text.replace(/\n/g, '\r\n'));
  let a = (await unzip(zip)).get('720k/x86BOOT.img')!;
  a = writeFile(a, 'FDCONFIG.SYS', enc('FILES=20\nBUFFERS=20\nSHELL=\\FREEDOS\\BIN\\COMMAND.COM \\FREEDOS\\BIN /E:1024 /P=\\AUTOEXEC.BAT\n'));
  a = writeFile(a, 'AUTOEXEC.BAT', enc('@echo off\nB:\nKQ1\n'));
  let b = blank720k();
  for (const [name, bytes] of files) b = writeFile(b, name, bytes);
  const s = new Session(machineDesign('ibm_pc_xt_ega', 'ibmpc'), compiled);
  s.load('bios', await nodeEnv.fetch(GLABIOS));
  s.load('video_bios', egaBios());
  s.load('drive_a', a);
  s.load('drive_b', b);
  const second = 4772727;
  const press = (bit: number) => {
    s.setInput('keys', 1n << BigInt(bit));
    s.run(second / 5);
    s.setInput('keys', 0n);
  };
  s.run(second * 22);
  press(0);
  s.run(second * 20);
  press(56);
  s.run(second * 25);
  const m = (s as unknown as { machine: import('../src/executor.ts').Executor }).machine;
  assert.equal(Number(m.memValue(m.memSlot('card.gc'), 6)) & 1, 1, 'the EGA shows graphics');
  const planes = new Uint8Array(4 * 8000).map((_, i) => Number(m.memValue(m.memSlot('card.vram'), (i >> 13 << 16) | (i & 0x1FFF))));
  assert.equal(sha256(planes), KQ1_EGA_ROOM_1);
});

// The first 8000 bytes of each plane in the first room, as Sierra's interpreter drew them when this check was written.
const KQ1_EGA_ROOM_1 = '5a42b02af0300905126abd24967b23ab0277a73b6625104165424d804f8c78d1';
