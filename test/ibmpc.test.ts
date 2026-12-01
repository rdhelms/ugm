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
import { allFiles, blank720k, writeFile } from '../web/fat.ts';
import { folderFiles, makeStorages, parseSetups } from '../web/setup.ts';
import { servedBytes, servedMedium, setupsOf } from '../web/build.ts';
import { join } from 'node:path';
import { FREEDOS, FREEDOS_SHA256, GLABIOS, GLABIOS_SHA256, KQ1, KQ1_EGA_ROOM_1, KQ1_ROOM_1, KEEP_CREATED, KEEP_WRITTEN, keepFolder, TONE_FILL, TONE_SECONDS, toneFolder, toneProgram } from './ibmpc.ts';
import { egaBios } from '../checks/egabios.ts';
import { Asm } from '../checks/asm86.ts';
import { compiled } from '../src/compile.ts';
import { nodeEnv } from './corpus.ts';
import { machineDesign, root } from './load.ts';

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


test('the speaker sounds counter 2 of the timer where port B lets it through: a program\'s 1000 Hz tone, as the host hears it', () => {
  // A ROM in place of a BIOS: it sets the 8255's ports (A and C in, B out), counter 2 to a square wave of
  // 1,193,182 / 1193 = 1000.2 Hz, and port B's bits 0 (the counter's gate) and 1 (the speaker's data), then waits.
  const a = new Asm(0xE000);
  a.mov('al', 0x99).out(0x63, 'al').mov('al', 0xB6).out(0x43, 'al').mov('ax', 1193).out(0x42, 'al').mov('al', 'ah').out(0x42, 'al');
  a.mov('al', 3).out(0x61, 'al').label('wait').jmp('wait');
  const rom = new Uint8Array(8192);
  rom.set(a.build());
  rom.set([0xEA, 0x00, 0xE0, 0x00, 0xF0], 0x1FF0); // at FFFF:0000, jump to F000:E000
  const s = new Session(machineDesign('ibm_pc_xt', 'ibmpc'), compiled);
  s.load('bios', rom);
  assert.deepEqual(s.info.audio, [{ name: 'speaker', rate: { num: 4772727n, den: 108n }, channels: [{ name: 'board.level', bits: 16 }] }]);
  const second = 4772727;
  const out = s.run(second / 10).audio[0].channels[0];
  assert.equal(out.length, Math.floor(second / 10 / 108));
  assert.equal(out[0], 0, 'silent before the program opens port B');
  assert.equal(Math.max(...out), 108 * 76);
  assert.equal(Math.min(...out.subarray(100)), 0);
  // Rises through the middle level, in the last 0.09 s: 90 periods of the tone.
  let rises = 0;
  for (let i = Math.round(out.length / 10); i < out.length; i++) if (out[i - 1] < 4104 && out[i] >= 4104) rises++;
  assert.ok(Math.abs(rises - 90) <= 1, `${rises} rises`);
});

// A setup of machines/ibmpc/setups.json, by its name, with the media that UGM serves as the build fetched them.
async function dosSetup(name = 'A DOS game') {
  const setups = setupsOf(join(root, 'machines', 'ibmpc'))!;
  const setup = setups.setups.find((s) => s.name === name)!;
  await servedBytes(setups);
  return { setups, setup, supplied: () => null, served: async (id: string) => servedMedium(setups, id) };
}

// Each setup, on its machine, with the command of that machine's check of King's Quest I: the media that check makes
// by hand, with a folder in place of the game's.
for (const [name, machine, command] of [['A DOS game', 'ibm_pc_xt', 'KQ1 -r'], ['A DOS game in 16 colours', 'ibm_pc_xt_ega', 'KQ1']]) {
  test(`the setup "${name}" makes the media that the check of King's Quest I on ${machine} makes, from the BIOS and DOS that UGM serves and a folder`, async () => {
    const { setups, setup, supplied, served } = await dosSetup(name);
    assert.deepEqual(setup.roots, [machine]);
    const s = new Session(machineDesign(machine, 'ibmpc'), compiled);
    const sizes = Object.fromEntries(s.info.media.map((m) => [m.name, m.bytes]));
    const folder = toneFolder();
    const made = await makeStorages(setups, setup, supplied, served, folder, command, sizes);
    const enc = (text: string) => new TextEncoder().encode(text.replace(/\n/g, '\r\n'));
    // The disk that the check of King's Quest I makes, from FreeDOS's archive as its publisher publishes it.
    let a = (await unzip(await nodeEnv.fetch(FREEDOS))).get('720k/x86BOOT.img')!;
    a = writeFile(a, 'FDCONFIG.SYS', enc('FILES=20\nBUFFERS=20\nSHELL=\\FREEDOS\\BIN\\COMMAND.COM \\FREEDOS\\BIN /E:1024 /P=\\AUTOEXEC.BAT\n'));
    a = writeFile(a, 'AUTOEXEC.BAT', enc(`@echo off\nB:\n${command}\n`));
    let b = blank720k();
    for (const f of folderFiles(folder).kept) b = writeFile(b, f.path, f.bytes);
    const expected: Record<string, string> = { bios: GLABIOS_SHA256, drive_a: sha256(a), drive_b: sha256(b) };
    assert.equal(sha256(await nodeEnv.fetch(GLABIOS)), GLABIOS_SHA256); // the BIOS of that check, as its publisher publishes it
    if (machine === 'ibm_pc_xt_ega') expected.video_bios = sha256(egaBios()); // UGM makes it: nothing is supplied
    assert.deepEqual(Object.fromEntries(Object.entries(made).map(([k, v]) => [k, sha256(v)])), expected);
    assert.deepEqual(folderFiles(folder).left, ['Read me first.txt']);
    assert.deepEqual(allFiles(made.drive_b), [{ path: 'DATA/FILL.BIN', size: 1 }, { path: 'TONE.COM', size: toneProgram().length }]);
    await assert.rejects(makeStorages(setups, setup, supplied, async (id) => (id === 'glabios' ? new Uint8Array(8192) : served(id)), folder, '', sizes), /not the file pinned/);
    await assert.rejects(makeStorages(setups, setup, supplied, served, [{ path: 'BIG.DAT', bytes: new Uint8Array(800000) }], '', sizes), /no room for BIG\.DAT/);
  });
}

test('a setups.json names as made media only functions of TypeScript files of this repository that return bytes', () => {
  const json = (made: unknown) => ({ machine: 'ibmpc', files: {}, made, setups: [{ name: 'x', about: 'x', roots: ['ibm_pc_xt'], storages: { video_bios: { made: 'm' } } }] });
  const entry = (module: string, name = 'egaBios') => ({ m: { name: 'm', about: 'm', module, export: name } });
  const make = (module: string, name: string) => (module === 'checks/egabios.ts' && name === 'egaBios' ? egaBios() : new Uint8Array(0));
  const ok = parseSetups(json(entry('checks/egabios.ts')), 'setups.json', make);
  assert.equal(sha256(Uint8Array.from(atob(ok.made.m.base64), (c) => c.charCodeAt(0))), sha256(egaBios()));
  for (const module of ['../x.ts', 'node_modules/x/index.ts', '/etc/x.ts', 'checks/egabios.js']) {
    assert.throws(() => parseSetups(json(entry(module)), 'setups.json', make), /not a path of a TypeScript file of this repository/);
  }
  assert.throws(() => parseSetups(json(entry('checks/egabios.ts', 'other')), 'setups.json', make), /returns no bytes/);
  assert.throws(() => parseSetups(json({}), 'setups.json', make), /no made medium "m"/);
});

test('a DOS program writes a file to its disk, and the machine started again with that disk reads it back', async () => {
  const { setups, setup, supplied, served } = await dosSetup();
  const second = 4772727;
  const boot = async (drive: Uint8Array | null) => {
    const s = new Session(machineDesign('ibm_pc_xt', 'ibmpc'), compiled);
    const made = await makeStorages(setups, setup, supplied, served, keepFolder(), 'KEEP', Object.fromEntries(s.info.media.map((m) => [m.name, m.bytes])));
    for (const [name, bytes] of Object.entries(made)) s.load(name, name === 'drive_b' && drive ? drive : bytes);
    s.run(second * TONE_SECONDS);
    const m = (s as unknown as { machine: import('../src/executor.ts').Executor }).machine;
    assert.equal(Number(m.reg('card.video.mode')), 0x2A, 'the CGA shows 320 x 200 graphics');
    return { s, fill: Number(m.memValue(m.memSlot('card.video.vram'), 0)) };
  };
  const first = await boot(null);
  assert.equal(first.fill, KEEP_CREATED, 'the first run finds no KEPT.DAT and creates it');
  const disk = first.s.read('drive_b');
  assert.deepEqual(allFiles(disk).map((f) => f.path).sort(), ['KEEP.COM', 'KEPT.DAT']);
  const again = await boot(disk);
  assert.equal(again.fill, KEEP_WRITTEN, 'the second run reads back the byte the first wrote');
});

test('a DOS program in a folder runs on the IBM PC XT through the setup "A DOS game": it reads its data file from a directory, draws, and sounds 440 Hz', async () => {
  const { setups, setup, supplied, served } = await dosSetup();
  const s = new Session(machineDesign('ibm_pc_xt', 'ibmpc'), compiled);
  const made = await makeStorages(setups, setup, supplied, served, toneFolder(), 'TONE', Object.fromEntries(s.info.media.map((m) => [m.name, m.bytes])));
  for (const [name, bytes] of Object.entries(made)) s.load(name, bytes);
  const second = 4772727;
  s.run(second * TONE_SECONDS);
  const m = (s as unknown as { machine: import('../src/executor.ts').Executor }).machine;
  assert.equal(Number(m.reg('card.video.mode')), 0x2A, 'the CGA shows 320 x 200 graphics');
  const vram = m.memSlot('card.video.vram');
  for (let i = 0; i < 8000; i += 997) assert.equal(Number(m.memValue(vram, i)), TONE_FILL);
  const out = s.run(second / 2).audio[0].channels[0];
  let rises = 0;
  for (let i = 1; i < out.length; i++) if (out[i - 1] < 4104 && out[i] >= 4104) rises++;
  assert.ok(Math.abs(rises - 220) <= 1, `${rises} rises in half a second`);
});
