// Checks of the IBM PC XT (machines/ibmpc) running GLaBIOS (https://github.com/640-KB/GLaBIOS, GPL-3.0), a freely
// licensed BIOS for the PC and XT, and booting FreeDOS 1.4 (https://www.freedos.org, GPL-2.0) from its floppy
// edition's 720 KB boot disk, and the XTIDE Universal BIOS (https://www.xtideuniversalbios.org, GPL-2.0) driving the
// ATA card's hard disk; all are fetched from their publishers at test time and never stored in this repository. The
// BIOS's power-on self-test exercises the board's chips as it finds them, the boot exercises the floppy disk
// controller and DMA, and the XTIDE Universal BIOS exercises the ATA card and disk as it expects them: these checks
// state what they report. They are not evidence about the original machine (GLaBIOS is not IBM's BIOS); no claim
// rests on them.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { CHANGE_SECONDS, Session, sha256 } from '../src/index.ts';
import { unzip } from '../checks/formats.ts';
import { allFiles, blank720k, blankHardDisk, readFile, writeFile } from '../web/fat.ts';
import { folderFiles, makeStorages, optionRom, parseSetups } from '../web/setup.ts';
import { servedBytes, servedMedium, setupsOf } from '../web/build.ts';
import { join } from 'node:path';
import { FREEDOS, FREEDOS_SHA256, GLABIOS, GLABIOS_SHA256, HARD_DISK_SECONDS, KQ1, KQ1_EGA_ROOM_1, KQ1_ROOM_1, KQ3, KQ3_EGA_ROOM_1, KQ3_KEYS, KQ3_SECONDS, KQ4, KQ4_ASKED, KQ4_CARD, KQ4_DELAYS, KQ4_KEY_CELLS, KQ4_PAST, KQ4_PAST_AFTER, kq4Answer, kq4Key, kq4Question, withWait, SQ3, SQ3_KEYS, SQ3_ROOM_1, SQ3_SECONDS, KEEP_CREATED, KEEP_WRITTEN, WHICH_FOUND, whichDisk, keepFolder, keepHardDiskFolder, keepProgram, TONE_FILL, TONE_SECONDS, toneFolder, toneProgram, VGA_SECONDS, vgaColour, vgaFolder, vgaPixel, cgaColour, cgaFolder, cgaPixel, mode10Colour, mode10Folder, adlibFolder, sbFolder, CARD_SECONDS, FOUND, SB_IRQ_COUNT, HEARD, KQ4_FIRST_TIME, KQ4_MUSIC, SQ3_MUSIC, mouseFolder, mouseLogProgram, MOUSE_RESET, MOUSE_SECONDS, MOUSE_STATE, MOUSELOG_SEGMENT, MOUSELOG_TABLE, SQ3_MOUSE_KEYS, SQ3_MOUSE_SECONDS, KQ4_MOUSE_SECONDS } from './ibmpc.ts';
import { egaBios, svgaBios, vgaBios } from '../checks/egabios.ts';
import { Asm, mem } from '../checks/asm86.ts';
import { compiled } from '../src/compile.ts';
import { nodeEnv } from './corpus.ts';
import { machineDesign, root } from './load.ts';
import { pdfGreys, readTable } from './manual.ts';
import { sci0ScreenLines } from '../checks/sci.ts';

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

test('UGM\'s EGA BIOS and VGA BIOSes are option ROMs: their signature, their length, and a checksum of 0', () => {
  for (const rom of [egaBios(), vgaBios(), svgaBios()]) {
    assert.deepEqual([rom[0], rom[1], rom[2] * 512], [0x55, 0xAA, rom.length]);
    assert.equal(rom.reduce((s, b) => (s + b) & 0xFF, 0), 0);
  }
});

test('INT 10h, AX 1003h, of UGM\'s EGA and VGA BIOS chooses blinking or 16 backgrounds, and changes nothing else of the mode', () => {
  for (const [machine, rom, modeControl] of [['ibm_pc_xt_ega', egaBios(), 0x01], ['ibm_pc_xt_vga', vgaBios(), 0x01]] as const) {
    // A ROM in place of a BIOS: it starts the video BIOS, sets mode 0Dh (320 x 200 in 16 colours), asks for blinking or
    // for no blinking, and waits.
    const after = (blink: number): number => {
      const a = new Asm(0xE000);
      a.jmp('start').label('old').iret().label('start');
      a.xor('ax', 'ax').mov('ss', 'ax').mov('ds', 'ax').mov('sp', 0x7C00);
      a.mov('bx', 0xE003).mov(mem('', 0x40), 'bx').mov(mem('', 0x42), 'cs'); // the INT 10h of the ROM BIOS: 'old'
      a.db(0x9A, 0x03, 0x00, 0x00, 0xC0); // call C000:0003
      a.mov('ax', 0x000D).int(0x10).mov('ax', 0x1003).mov('bx', blink).int(0x10).label('wait').jmp('wait');
      const bios = new Uint8Array(8192);
      bios.set(a.build());
      bios.set([0xEA, 0x00, 0xE0, 0x00, 0xF0], 0x1FF0); // at FFFF:0000, jump to F000:E000
      const s = new Session(machineDesign(machine, 'ibmpc'), compiled);
      s.load('bios', bios);
      s.load('video_bios', rom);
      s.run(4772727);
      return Number(s.machine.memValue(s.machine.memSlot('card.attr'), 16));
    };
    assert.deepEqual([after(0), after(1)], [modeControl, modeControl | 8], machine);
  }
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

test('the IBM PC XT with a VGA and UGM\'s VGA BIOS runs GLaBIOS\'s self-test, which finds the VGA, in 80-column text that the VGA shows 640 x 200 in a 4:3 picture', async () => {
  const s = new Session(machineDesign('ibm_pc_xt_vga', 'ibmpc'), compiled);
  assert.equal(s.info.video[0].pixelShape, null, 'the shape of its pixels changes with the mode');
  s.load('bios', await nodeEnv.fetch(GLABIOS));
  s.load('video_bios', vgaBios());
  const f = s.run(4772727 * 10).frames.at(-1)!;
  const text = egaText(s).join('\n');
  assert.match(text, /Video {2}\[ VGA \]/);
  assert.match(text, /RAM {4}\[ 640 KB OK \]/);
  assert.doesNotMatch(text, /POST Error/);
  assert.deepEqual([f.width, f.height, f.pixelShape], [640, 200, { across: 5, down: 12 }]);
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

// Each setup, on its machine, with a command that starts King's Quest I: the media that a check makes by hand to run
// it (as the checks of King's Quest I on ibm_pc_xt and ibm_pc_xt_ega do), with a folder in place of the game's.
for (const [name, machine, command] of [['A DOS game', 'ibm_pc_xt', 'KQ1 -r'], ['A DOS game in 16 colours', 'ibm_pc_xt_ega', 'KQ1'], ['A DOS game in 256 colours', 'ibm_pc_xt_vga', 'KQ1']]) {
  test(`the setup "${name}" makes, from the BIOS and DOS that UGM serves and a folder, the media that a check of ${machine} makes by hand to run King's Quest I with "${command}"`, async () => {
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
    const mouse = machine === 'ibm_pc_xt_vga';
    a = writeFile(a, 'AUTOEXEC.BAT', enc(`@echo off\n${mouse ? 'CTMOUSE\n' : ''}B:\n${command}\n`));
    // The machine with the mouse: CuteMouse, from its publisher's release (its English build, unpacked).
    if (mouse) a = writeFile(a, 'CTMOUSE.EXE', (await unzip(await nodeEnv.fetch(setups.upstream.ctmouse_1_9_zip.url))).get('UNPACKED/CTM-EN.EXE')!);
    let b = blank720k();
    for (const f of folderFiles(folder).kept) b = writeFile(b, f.path, f.bytes);
    const expected: Record<string, string> = { bios: GLABIOS_SHA256, drive_a: sha256(a), drive_b: sha256(b) };
    assert.equal(sha256(await nodeEnv.fetch(GLABIOS)), GLABIOS_SHA256); // the BIOS of that check, as its publisher publishes it
    if (machine === 'ibm_pc_xt_ega') expected.video_bios = sha256(egaBios()); // UGM makes it: nothing is supplied
    if (machine === 'ibm_pc_xt_vga') expected.video_bios = sha256(vgaBios());
    assert.deepEqual(Object.fromEntries(Object.entries(made).map(([k, v]) => [k, sha256(v)])), expected);
    assert.deepEqual(folderFiles(folder).left, ['Read me first.txt']);
    assert.deepEqual(allFiles(made.drive_b), [{ path: 'DATA/FILL.BIN', size: 1 }, { path: 'TONE.COM', size: toneProgram().length }]);
    await assert.rejects(makeStorages(setups, setup, supplied, async (id) => (id === 'glabios' ? new Uint8Array(8192) : served(id)), folder, '', sizes), /not the file pinned/);
    // A folder that a floppy disk does not hold goes to the hard disk, with the ROM that drives it, and DOS runs the
    // command from C; one that the hard disk does not hold either is refused.
    const big = await makeStorages(setups, setup, supplied, served, [...folder, { path: 'BIG.DAT', bytes: new Uint8Array(800000) }], command, sizes);
    assert.deepEqual(Object.keys(big).sort(), ['bios', 'disk_bios', 'drive_a', 'drive_c', ...(machine === 'ibm_pc_xt' ? [] : ['video_bios'])].sort());
    assert.equal(sha256(big.disk_bios), setups.served.xtide.file.sha256);
    assert.deepEqual(allFiles(big.drive_c).map((f) => f.path), ['BIG.DAT', 'DATA/FILL.BIN', 'TONE.COM']);
    assert.equal(new TextDecoder().decode(readFile(big.drive_a, 'AUTOEXEC.BAT')!), `@echo off\r\n${mouse ? 'CTMOUSE\r\n' : ''}C:\r\n${command}\r\n`);
    await assert.rejects(makeStorages(setups, setup, supplied, served, [{ path: 'BIG.DAT', bytes: new Uint8Array(22_000_000) }], '', sizes), /no room for BIG\.DAT/);
  });
}

test('UGM serves the XTIDE Universal BIOS r638 for the XT as its publisher publishes it, completed as an option ROM of 8 KiB', async () => {
  const { setups } = await dosSetup();
  const published = await nodeEnv.fetch(setups.upstream.xtide_r638_ide_xt_bin.url);
  assert.equal(sha256(published), setups.upstream.xtide_r638_ide_xt_bin.sha256, 'the release this check was written for');
  const rom = servedMedium(setups, 'xtide');
  assert.deepEqual(rom, optionRom(published, 8192));
  assert.deepEqual(rom.subarray(0, published.length), Uint8Array.from(published), 'the published bytes, unchanged');
  assert.deepEqual([rom[0], rom[1], rom[2] * 512, rom.length], [0x55, 0xAA, 8192, 8192]);
  assert.equal(rom.reduce((a, b) => a + b, 0) & 255, 0, 'its bytes sum to 0');
  assert.ok(rom.subarray(published.length, 8191).every((b) => b === 0));
  assert.throws(() => optionRom(published, 4096), /not the start of an option ROM of 4096 bytes/);
  assert.throws(() => optionRom(new Uint8Array(8192).fill(0xAA, 1).fill(0x55, 0, 1).fill(16, 2, 3), 8192), /leave no byte/);
});

test('the XTIDE Universal BIOS finds the ATA disk on the XT\'s ATA card, by its name, and no second drive', async () => {
  const s = new Session(machineDesign('ibm_pc_xt', 'ibmpc'), compiled);
  const { setups } = await dosSetup();
  s.load('bios', await nodeEnv.fetch(GLABIOS));
  s.load('disk_bios', servedMedium(setups, 'xtide'));
  s.load('drive_c', blankHardDisk(21411840));
  // The screen when the ROM has looked for both drives, before the boot clears it.
  let text = '';
  for (let k = 0; k < 60 && !/Slave {2}at 300h: \S/.test(text); k++) {
    s.run(4772727 / 4);
    text = screenText(s).join('\n');
  }
  assert.match(text, /ROM {4}\[ C800 \] +Size {3}\[ 8 KB \]/, 'GLaBIOS found the option ROM, and its checksum is right');
  assert.match(text, /-=XTIDE Universal BIOS \(XT\)=- @ C800h/);
  // The ROM read the drive's IDENTIFY DEVICE words through the card, a byte at a time, after SET FEATURES 01h.
  assert.match(text, /Master at 300h: UGM ATA disk/);
  assert.match(text, /Slave {2}at 300h: not found/);
  const m = (s as unknown as { machine: import('../src/executor.ts').Executor }).machine;
  assert.equal(Number(m.memValue(m.memSlot('board.ram'), 0x475)), 1, 'the BIOS data area counts one hard disk');
});

test('a setups.json names as made media only functions of TypeScript files of this repository that return bytes', () => {
  const json = (made: unknown) => ({ machine: 'ibmpc', files: {}, made, setups: [{ name: 'x', about: 'x', roots: ['ibm_pc_xt'], storages: { video_bios: { made: 'm' } } }] });
  const entry = (module: string, name = 'egaBios') => ({ m: { name: 'm', about: 'm', module, export: name } });
  const make = (module: string, name: string) => (module === 'checks/egabios.ts' && name === 'egaBios' ? egaBios() : new Uint8Array(0));
  const ok = parseSetups(json(entry('checks/egabios.ts')), 'setups.json', make);
  assert.equal(sha256(ok.made.m.bytes as Uint8Array), sha256(egaBios()));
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

test('a DOS program reads and writes each floppy disk that a person puts in drive B while it runs', async () => {
  const { setups, setup, supplied, served } = await dosSetup('A DOS game on floppy disks');
  const second = 4772727;
  const s = new Session(machineDesign('ibm_pc_xt', 'ibmpc'), compiled);
  const made = await makeStorages(setups, setup, supplied, served, null, 'WHATDISK', Object.fromEntries(s.info.media.map((m) => [m.name, m.bytes])), { drive_b: whichDisk(0x55) });
  for (const [name, bytes] of Object.entries(made)) s.load(name, bytes);
  const m = s.machine;
  const shows = (byte: number, seconds: number): void => {
    for (let i = 0; i < seconds && Number(m.memValue(m.memSlot('card.video.vram'), 0)) !== byte; i++) s.run(second);
    s.run(second);
    assert.equal(Number(m.memValue(m.memSlot('card.video.vram'), 0)), byte);
    assert.deepEqual(readFile(s.content('drive_b'), 'DISK.DAT'), Uint8Array.of(byte, WHICH_FOUND));
    assert.equal(s.content('drive_b').length, 368640);
  };
  shows(0x55, 30);
  s.load('drive_b', new Uint8Array(0));
  s.run(second * CHANGE_SECONDS);
  s.load('drive_b', whichDisk(0xAA));
  shows(0xAA, 30);
});

test('a PC starts a disk of each size that has its own program in its first sector, which reads the last sector of the disk', async () => {
  const { setups, setup, supplied, served } = await dosSetup('A game that starts from its own disk');
  for (const [size, heads, sectors] of [[163840, 1, 8], [184320, 1, 9], [327680, 2, 8], [368640, 2, 9]]) {
    // The program reads the last sector of cylinder 39, on the last head, to 0000:8000.
    const a = new Asm(0x7C00);
    a.label('read').xor('ax', 'ax').mov('es', 'ax').mov('ds', 'ax').int(0x13);
    a.mov('ax', 0x0201).mov('bx', 0x8000).mov('cx', (39 << 8) | sectors).mov('dx', (heads - 1) << 8).int(0x13).j('jc', 'read');
    a.label('hold').jmp('hold');
    const disk = new Uint8Array(size);
    disk.set(a.build());
    disk.set([0x55, 0xAA], 510);
    disk[size - 512] = 0x12;
    disk[size - 1] = 0x34;
    const s = new Session(machineDesign('ibm_pc_xt', 'ibmpc'), compiled);
    const made = await makeStorages(setups, setup, supplied, served, null, '', Object.fromEntries(s.info.media.map((m) => [m.name, m.bytes])), { drive_a: disk });
    for (const [name, bytes] of Object.entries(made)) s.load(name, bytes);
    const ram = s.machine.memSlot('board.ram');
    const seen = () => [Number(s.machine.memValue(ram, 0x8000)), Number(s.machine.memValue(ram, 0x81FF))];
    for (let i = 0; i < 25 && (seen()[0] !== 0x12 || seen()[1] !== 0x34); i++) s.run(4772727);
    assert.deepEqual(seen(), [0x12, 0x34], `a disk of ${size} bytes`);
  }
});

test('a DOS program on the hard disk writes a file to drive C, and the machine started again with that disk reads it back', async () => {
  const { setups, setup, supplied, served } = await dosSetup();
  const second = 4772727;
  const boot = async (drive: Uint8Array | null) => {
    const s = new Session(machineDesign('ibm_pc_xt', 'ibmpc'), compiled);
    const made = await makeStorages(setups, setup, supplied, served, keepHardDiskFolder(), 'KEEP', Object.fromEntries(s.info.media.map((m) => [m.name, m.bytes])));
    assert.deepEqual(Object.keys(made).sort(), ['bios', 'disk_bios', 'drive_a', 'drive_c'], 'the folder is on the hard disk, not drive B');
    for (const [name, bytes] of Object.entries(made)) s.load(name, name === 'drive_c' && drive ? drive : bytes);
    s.run(second * HARD_DISK_SECONDS);
    const m = (s as unknown as { machine: import('../src/executor.ts').Executor }).machine;
    assert.equal(Number(m.reg('card.video.mode')), 0x2A, 'the CGA shows 320 x 200 graphics');
    return { s, fill: Number(m.memValue(m.memSlot('card.video.vram'), 0)) };
  };
  const first = await boot(null);
  assert.equal(first.fill, KEEP_CREATED, 'the first run finds no KEPT.DAT on C and creates it');
  const disk = first.s.content('drive_c');
  assert.deepEqual(allFiles(disk).map((f) => f.path).sort(), ['FILL.DAT', 'KEEP.COM', 'KEPT.DAT']);
  assert.deepEqual(readFile(disk, 'KEPT.DAT'), Uint8Array.of(KEEP_WRITTEN));
  assert.deepEqual(readFile(disk, 'KEEP.COM'), keepProgram());
  const again = await boot(disk);
  assert.equal(again.fill, KEEP_WRITTEN, 'the second run reads back the byte the first wrote');
  // The setup started with the disk as it was left makes that disk again.
  const { drive_c } = await makeStorages(setups, setup, supplied, served, keepHardDiskFolder(), 'KEEP', Object.fromEntries(first.s.info.media.map((m) => [m.name, m.bytes])), {}, { drive_c: disk });
  assert.deepEqual(drive_c, disk);
});

test('King\'s Quest III, which no floppy disk of the setup holds, runs from the hard disk on Sierra\'s interpreter in the EGA\'s 16 colours to its first room (needs a copy)', async (t) => {
  const files = [];
  for (const f of KQ3) {
    const bytes = await nodeEnv.own(f);
    if (!bytes) {
      t.skip(`this host holds no copy of King's Quest III's ${f.name}`);
      return;
    }
    files.push({ path: f.name, bytes });
  }
  const { setups, supplied, served } = await dosSetup('A DOS game in 16 colours');
  const setup = setups.setups.find((x) => x.name === 'A DOS game in 16 colours')!;
  const s = new Session(machineDesign('ibm_pc_xt_ega', 'ibmpc'), compiled);
  const made = await makeStorages(setups, setup, supplied, served, files, 'SIERRA', Object.fromEntries(s.info.media.map((m) => [m.name, m.bytes])));
  assert.equal(made.drive_b, undefined);
  assert.equal(allFiles(made.drive_c).length, KQ3.length);
  for (const [name, bytes] of Object.entries(made)) s.load(name, bytes);
  const second = 4772727;
  let at = 0;
  for (const [when, bit] of KQ3_KEYS) {
    s.run(Math.round(second * (when - at)));
    s.setInput('keys', 1n << BigInt(bit));
    s.run(second / 5);
    s.setInput('keys', 0n);
    at = when + 0.2;
  }
  s.run(Math.round(second * (KQ3_SECONDS - at)));
  const m = (s as unknown as { machine: import('../src/executor.ts').Executor }).machine;
  assert.equal(Number(m.memValue(m.memSlot('card.gc'), 6)) & 1, 1, 'the EGA shows graphics');
  const planes = new Uint8Array(4 * 8000).map((_, i) => Number(m.memValue(m.memSlot('card.vram'), (i >> 13 << 16) | (i & 0x1FFF))));
  assert.equal(sha256(planes), KQ3_EGA_ROOM_1);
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

test('a DOS program draws in the VGA\'s mode 13h through the setup "A DOS game in 256 colours" and reads back what it drew; the picture is 320 x 200 pixels of 5:6, each its DAC entry\'s colour', async () => {
  const { setups, supplied, served } = await dosSetup('A DOS game in 256 colours');
  const setup = setups.setups.find((x) => x.name === 'A DOS game in 256 colours')!;
  const s = new Session(machineDesign('ibm_pc_xt_vga', 'ibmpc'), compiled);
  const made = await makeStorages(setups, setup, supplied, served, vgaFolder(), 'VGA', Object.fromEntries(s.info.media.map((m) => [m.name, m.bytes])));
  for (const [name, bytes] of Object.entries(made)) s.load(name, bytes);
  const f = s.run(4772727 * VGA_SECONDS).frames.at(-1)!;
  assert.deepEqual([f.width, f.height, f.pixelShape], [320, 200, { across: 5, down: 6 }]);
  const colour = (x: number, y: number) => (f.rgba[(y * 320 + x) * 4] << 16) | (f.rgba[(y * 320 + x) * 4 + 1] << 8) | f.rgba[(y * 320 + x) * 4 + 2];
  assert.equal(colour(0, 0), 0x00FF00, 'the program read back every value it wrote: colour 2');
  const wrong: string[] = [];
  for (let y = 0; y < 200; y++) for (let x = 0; x < 320; x++) if (colour(x, y) !== vgaColour(vgaPixel(x, y))) wrong.push(`${x},${y}`);
  assert.deepEqual(wrong.slice(0, 5), []);
  // Chain 4: pixel (x, y) is in plane x AND 3.
  const m = s.machine;
  const at = (x: number, y: number) => { const a = y * 320 + x; return Number(m.memValue(m.memSlot('card.vram'), (a & 3) * 65536 + ((a & 0xFFFC) | (a >> 14)))); };
  assert.deepEqual([at(17, 0), at(100, 150), at(319, 199)], [vgaPixel(17, 0), vgaPixel(100, 150), 0xAB]);
});

// On the EGA the frame is the card's 640 dots a line, each of mode 4's pixels two of them; on the VGA it is mode 4's
// 320 pixels a line.
for (const [card, machine, setupName, shape] of [['ega', 'ibm_pc_xt_ega', 'A DOS game in 16 colours', [640, 200, { across: 5, down: 12 }, 2]], ['vga', 'ibm_pc_xt_vga', 'A DOS game in 256 colours', [320, 200, { across: 5, down: 6 }, 1]]] as const) {
  test(`a DOS program draws in CGA's mode 4 on the ${card.toUpperCase()}, set through UGM's ${card.toUpperCase()} BIOS, through the system BIOS and directly in both banks of lines, through mode 4's palette`, async () => {
    const { setups, supplied, served } = await dosSetup(setupName);
    const setup = setups.setups.find((x) => x.name === setupName)!;
    const s = new Session(machineDesign(machine, 'ibmpc'), compiled);
    const made = await makeStorages(setups, setup, supplied, served, cgaFolder(), 'CGA', Object.fromEntries(s.info.media.map((m) => [m.name, m.bytes])));
    for (const [name, bytes] of Object.entries(made)) s.load(name, bytes);
    const f = s.run(4772727 * VGA_SECONDS).frames.at(-1)!;
    const [width, height, pixelShape, dots] = shape;
    assert.deepEqual([f.width, f.height, f.pixelShape], [width, height, pixelShape], 'mode 4, which CGA.COM leaves when it read back its pixel');
    const colour = (x: number, y: number) => (f.rgba[(y * width + x) * 4] << 16) | (f.rgba[(y * width + x) * 4 + 1] << 8) | f.rgba[(y * width + x) * 4 + 2];
    const wrong: string[] = [];
    for (let y = 0; y < 200; y++) for (let x = 0; x < width; x++) if (colour(x, y) !== cgaColour(card, cgaPixel(Math.floor(x / dots), y))) wrong.push(`${x},${y}`);
    assert.deepEqual(wrong.slice(0, 5), []);
  });
}

// Mode 10h's palette registers make the same 16 of the EGA's 64 colours on both cards: on the Enhanced Color Display
// directly, and on the VGA through the DAC, which UGM's VGA BIOS loads with those 64.
for (const [card, machine, setupName] of [['ega', 'ibm_pc_xt_ega', 'A DOS game in 16 colours'], ['vga', 'ibm_pc_xt_vga', 'A DOS game in 256 colours']] as const) {
  test(`a DOS program draws in mode 10h on the ${card.toUpperCase()}, set through UGM's ${card.toUpperCase()} BIOS: the picture is 640 x 350 dots of 35:48, in 16 of the EGA's 64 colours`, async () => {
    const { setups, supplied, served } = await dosSetup(setupName);
    const setup = setups.setups.find((x) => x.name === setupName)!;
    const s = new Session(machineDesign(machine, 'ibmpc'), compiled);
    const made = await makeStorages(setups, setup, supplied, served, mode10Folder(), 'MODE10', Object.fromEntries(s.info.media.map((m) => [m.name, m.bytes])));
    for (const [name, bytes] of Object.entries(made)) s.load(name, bytes);
    const f = s.run(4772727 * VGA_SECONDS).frames.at(-1)!;
    assert.deepEqual([f.width, f.height, f.pixelShape], [640, 350, { across: 35, down: 48 }]);
    const colour = (x: number, y: number) => (f.rgba[(y * 640 + x) * 4] << 16) | (f.rgba[(y * 640 + x) * 4 + 1] << 8) | f.rgba[(y * 640 + x) * 4 + 2];
    const wrong: string[] = [];
    for (let y = 0; y < 350; y++) for (let x = 0; x < 640; x += 7) if (colour(x, y) !== mode10Colour(y)) wrong.push(`${x},${y}`);
    assert.deepEqual(wrong.slice(0, 5), []);
  });
}

// The files of a person's own copy that `list` names, as a folder; null when this host holds one of them not.
async function ownFolder(list: import('../src/evidence.ts').OwnFile[]): Promise<{ path: string; bytes: Uint8Array }[] | null> {
  const files = [];
  for (const f of list) {
    const bytes = await nodeEnv.own(f);
    if (!bytes) return null;
    files.push({ path: f.name, bytes });
  }
  return files;
}

const SECOND = 4772727;

// Types `text` on the PC's keyboard: each character's key held for a tenth of a second and let go for a tenth.
function typeOn(s: Session, text: string): void {
  const chars = s.info.keyboard[0].chars;
  for (const ch of text) {
    const bit = chars.indexOf(ch.charCodeAt(0));
    assert.ok(bit >= 0, `a key types ${JSON.stringify(ch)}`);
    s.setInput('keys', 1n << BigInt(bit));
    s.run(SECOND / 10);
    s.setInput('keys', 0n);
    s.run(SECOND / 10);
  }
}

const rgbaHash = (s: Session, ticks: number) => sha256(s.run(ticks).frames.at(-1)!.rgba);

test('Space Quest III, with its own RESOURCE.CFG, runs from the hard disk on Sierra\'s SCI interpreter in the VGA\'s 256 colours to its first room, the garbage freighter (needs a copy)', async (t) => {
  const files = await ownFolder(SQ3);
  if (!files) return t.skip('this host holds no copy of Space Quest III');
  const { setups, supplied, served } = await dosSetup('A DOS game in 256 colours');
  const setup = setups.setups.find((x) => x.name === 'A DOS game in 256 colours')!;
  const s = new Session(machineDesign('ibm_pc_xt_vga', 'ibmpc'), compiled);
  const made = await makeStorages(setups, setup, supplied, served, files, 'SIERRA', Object.fromEntries(s.info.media.map((m) => [m.name, m.bytes])));
  for (const [name, bytes] of Object.entries(made)) s.load(name, bytes);
  let at = 0;
  for (const [when, bit] of SQ3_KEYS) {
    s.run(Math.round(SECOND * (when - at)));
    s.setInput('keys', 1n << BigInt(bit));
    s.run(SECOND / 10);
    s.setInput('keys', 0n);
    at = when + 0.1;
  }
  assert.equal(rgbaHash(s, Math.round(SECOND * (SQ3_SECONDS - at))), SQ3_ROOM_1);
});

test('WAIT.COM waits as long as it is told before RUN.BAT goes on: VGA.COM run after a wait of 10 seconds has not shown its result when it shows it without the wait, and shows it 11 seconds later', async () => {
  const first = (s: Session, ticks: number) => {
    const f = s.run(ticks).frames.at(-1)!;
    return (f.rgba[0] << 16) | (f.rgba[1] << 8) | f.rgba[2];
  };
  const { s: now } = await dosRun('A DOS game in 256 colours', vgaFolder(), 'VGA', 0);
  assert.equal(first(now, SECOND * VGA_SECONDS), 0x00FF00, 'VGA.COM\'s result, colour 2');
  const { s: later } = await dosRun('A DOS game in 256 colours', withWait(vgaFolder(), 'VGA', 10), 'RUN', 0);
  assert.notEqual(first(later, SECOND * VGA_SECONDS), 0x00FF00);
  assert.equal(first(later, SECOND * 11), 0x00FF00);
});

// King's Quest IV's answer key, as a player reads it from the reference card's first page; read once.
let kq4KeyRead: Promise<ReturnType<typeof kq4Key>> | undefined;
const kq4KeyOf = (card: Uint8Array) => (kq4KeyRead ??= readTable(pdfGreys(card)[0], KQ4_KEY_CELLS).then(kq4Key));

// Answers King's Quest IV's copy-protection question on the screen after `ticks` more ticks, as a player holding the
// key does: reads the question exactly, in the game's own font from its files (`files`), takes the word that the key
// gives for the place it asks for, and types it and Enter. Gives that place.
async function answerKq4(s: Session, ticks: number, key: ReturnType<typeof kq4Key>, files: { path: string; bytes: Uint8Array }[]) {
  const frame = s.run(ticks).frames.at(-1)!;
  const place = kq4Question(sci0ScreenLines(frame, new Map(files.map((f) => [f.path, f.bytes]))).lines.map((l) => l.text));
  assert.ok(place, 'the screen names a section of the manual');
  typeOn(s, `${kq4Answer(key, place)}\r`);
  return place;
}

test('King\'s Quest IV, with its own RESOURCE.CFG, runs on Sierra\'s SCI interpreter in 256 colours to its copy-protection question, chosen from the clock, which a player answers from the reference card\'s key whichever place it asks for, and goes on to Sierra\'s logo; started at different times, it asks at least two different questions, each answered so (needs a copy)', async (t) => {
  const files = await ownFolder(KQ4);
  const card = await nodeEnv.own(KQ4_CARD);
  if (!files || !card) return t.skip('this host holds no copy of King\'s Quest IV and its reference card');
  const key = await kq4KeyOf(card);
  // Every start is run, and each one's outcome reported, before the check judges them.
  const asked = new Set<string>();
  const failed: string[] = [];
  for (const delay of KQ4_DELAYS) {
    const { s } = await dosRun('A DOS game in 256 colours', delay ? withWait(files, 'SIERRA', delay) : files, delay ? 'RUN' : 'SIERRA', 0);
    try {
      const place = await answerKq4(s, Math.round(SECOND * (KQ4_ASKED + delay)), key, files);
      asked.add(JSON.stringify(place));
      const past = rgbaHash(s, Math.round(SECOND * KQ4_PAST_AFTER));
      t.diagnostic(`started ${delay} s later: asked for ${JSON.stringify(place)}; ${KQ4_PAST_AFTER} s after the answer, the frame ${past === KQ4_PAST ? 'is Sierra\'s logo' : `has the SHA-256 ${past}, not Sierra's logo`}`);
      if (past !== KQ4_PAST) failed.push(`started ${delay} s later: not past the question`);
    } catch (e) {
      t.diagnostic(`started ${delay} s later: ${(e as Error).message}`);
      failed.push(`started ${delay} s later: ${(e as Error).message}`);
    }
  }
  assert.deepEqual(failed, []);
  assert.ok(asked.size >= 2, `${asked.size} different questions asked`);
});

// Upward crossings of zero in a sound's samples.
const rises = (x: Int32Array) => x.reduce((n, v, i) => n + (i > 0 && x[i - 1] < 0 && v >= 0 ? 1 : 0), 0);

// A setup's machine running a folder's command for `seconds` from power on; `shown` is the colour index of the VGA's
// first pixel in mode 13h.
async function cardRunFor(name: string, folder: import('../web/setup.ts').FolderFile[], command: string, seconds: number) {
  const { setups, supplied, served } = await dosSetup(name);
  const setup = setups.setups.find((x) => x.name === name)!;
  const s = new Session(machineDesign(setup.roots[0], 'ibmpc'), compiled);
  const made = await makeStorages(setups, setup, supplied, served, folder, command, Object.fromEntries(s.info.media.map((m) => [m.name, m.bytes])));
  for (const [n, bytes] of Object.entries(made)) s.load(n, bytes);
  s.run(SECOND * seconds);
  const shown = Number(s.machine.memValue(s.machine.memSlot('card.vram'), 0));
  return { s, shown };
}
const cardRun = (name: string, folder: import('../web/setup.ts').FolderFile[], command: string) => cardRunFor(name, folder, command, CARD_SECONDS);

test('a DOS program finds the AdLib card by its timers, as the AdLib programming guide says, and plays 440 Hz through the YM3812, a sound of the machine beside the speaker\'s', async () => {
  const { s, shown } = await cardRun('A DOS game in 256 colours, with AdLib music', adlibFolder(), 'ADLIB');
  assert.equal(shown, FOUND, 'the timer test found the card');
  assert.deepEqual(s.info.audio.map((a) => [a.name, Number(a.rate.num) / Number(a.rate.den)]), [['speaker', 4772727 / 108], ['adlib', 4772727 / 96]]);
  const out = s.run(SECOND / 2).audio.find((a) => a.name === 'adlib')!.channels[0];
  assert.ok(Math.abs(rises(out) - 220) <= 1, `${rises(out)} rises in half a second`);
  assert.ok(Math.max(...out) > 2000, 'it is not silent');
});

test('the same program finds no AdLib card on the PC that has none', async () => {
  assert.equal((await cardRun('A DOS game in 256 colours', adlibFolder(), 'ADLIB')).shown, 1);
});

test('a DOS program finds the Sound Blaster as Creative\'s guide says (the DSP\'s reset gives AAh, its version is 2.01) and plays 500 Hz by DMA on channel 1, interrupting on IRQ 7 after each block of 4000 bytes; it finds the AdLib\'s timers there too', async () => {
  const { s, shown } = await cardRun('A DOS game in 256 colours, with a Sound Blaster', sbFolder(), 'SB');
  assert.equal(shown, FOUND, 'the DSP answered as the guide says');
  assert.deepEqual(s.info.audio.map((a) => a.name), ['speaker', 'fm', 'dsp']);
  const ram = s.machine.memSlot('board.ram');
  const count = () => Number(s.machine.memValue(ram, SB_IRQ_COUNT)) | (Number(s.machine.memValue(ram, SB_IRQ_COUNT + 1)) << 8);
  const before = count();
  const out = s.run(SECOND / 2).audio.find((a) => a.name === 'dsp')!.channels[0];
  assert.ok(Math.abs(rises(out) - 250) <= 1, `${rises(out)} rises in half a second`);
  assert.deepEqual([Math.min(...out), Math.max(...out)], [-0x4000, 0x4000], 'bytes 40h and C0h through the 8-bit DAC');
  s.run(SECOND * 1.5);
  assert.equal(count() - before, 4, 'two interrupts a second');
  assert.equal((await cardRun('A DOS game in 256 colours, with a Sound Blaster', adlibFolder(), 'ADLIB')).shown, FOUND);
});

test('the same program finds no Sound Blaster on the PC with only an AdLib card', async () => {
  assert.equal((await cardRun('A DOS game in 256 colours, with AdLib music', sbFolder(), 'SB')).shown, 1);
});

// The loudest sample of a sound, from 0 to 32,768.
const loudest = (x: Int32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

test('Space Quest III, with its own RESOURCE.CFG, plays its music through the Sound Blaster\'s YM3812 with SNDBLAST.DRV (needs a copy)', async (t) => {
  const files = await ownFolder(SQ3);
  if (!files) return t.skip('this host holds no copy of Space Quest III');
  const { s } = await cardRunFor('A DOS game in 256 colours, with a Sound Blaster', files, 'SIERRA', SQ3_MUSIC[0]);
  const heard = s.run(SECOND * (SQ3_MUSIC[1] - SQ3_MUSIC[0])).audio;
  assert.ok(loudest(heard.find((a) => a.name === 'fm')!.channels[0]) > HEARD, 'the card\'s FM sound is not silent');
});

test('King\'s Quest IV, with its own RESOURCE.CFG, plays its music through the AdLib card with ADL.DRV, once its copy-protection question is answered from the reference card\'s key (needs a copy)', async (t) => {
  const files = await ownFolder(KQ4);
  const card = await nodeEnv.own(KQ4_CARD);
  if (!files || !card) return t.skip('this host holds no copy of King\'s Quest IV and its reference card');
  const { s } = await cardRunFor('A DOS game in 256 colours, with AdLib music', files, 'SIERRA', KQ4_ASKED - 1);
  await answerKq4(s, SECOND, await kq4KeyOf(card), files);
  s.run(Math.round(SECOND * KQ4_FIRST_TIME));
  typeOn(s, '\r');
  s.run(Math.round(SECOND * KQ4_MUSIC[0]));
  const heard = s.run(Math.round(SECOND * (KQ4_MUSIC[1] - KQ4_MUSIC[0]))).audio;
  assert.ok(loudest(heard.find((a) => a.name === 'adlib')!.channels[0]) > HEARD, 'the card\'s sound is not silent');
});

// The mouse. Each setup whose machine has the Microsoft serial mouse loads CuteMouse from FreeDOS's boot disk before
// the person's command; no other setup does.
test('the setups whose machine has a serial mouse, and only they, write CuteMouse onto FreeDOS\'s boot disk and load it before the command', () => {
  const setups = setupsOf(join(root, 'machines', 'ibmpc'))!;
  for (const setup of setups.setups) {
    const design = machineDesign(setup.roots[0], 'ibmpc');
    const mouse = design.instances.some((i) => i.component === 'ms_serial_mouse');
    const a = setup.storages.drive_a;
    assert.equal(a.writeServed['CTMOUSE.EXE'] === 'ctmouse', mouse, setup.name);
    assert.equal(/^@echo off\r\nCTMOUSE\r\n/.test(a.write['AUTOEXEC.BAT']), mouse, setup.name);
    assert.equal(design.host.pointers.length, mouse ? 1 : 0, `${setup.name}: the host moves the mouse`);
  }
});

// A setup's machine started with a folder and a command, run for `seconds`; its screen's text in the VGA's or EGA's
// 80-column text, and the word at an address of its memory.
async function dosRun(name: string, folder: import('../web/setup.ts').FolderFile[], command: string, seconds: number, change?: (setup: import('../web/setup.ts').Setup) => void) {
  const { setups, supplied, served } = await dosSetup(name);
  const setup = structuredClone(setups.setups.find((x) => x.name === name)!);
  change?.(setup);
  const s = new Session(machineDesign(setup.roots[0], 'ibmpc'), compiled);
  const made = await makeStorages(setups, setup, supplied, served, folder, command, Object.fromEntries(s.info.media.map((m) => [m.name, m.bytes])));
  for (const [n, bytes] of Object.entries(made)) s.load(n, bytes);
  s.run(Math.round(SECOND * seconds));
  const ram = s.machine.memSlot('board.ram');
  const word = (at: number) => Number(s.machine.memValue(ram, at)) | (Number(s.machine.memValue(ram, at + 1)) << 8);
  return { s, word };
}

test('GLaBIOS finds the serial port at 3F8h, and CuteMouse 1.9, which UGM serves, finds the Microsoft serial mouse on it by the \'M\' it sends when RTS rises, and installs at COM1 on IRQ 4', async () => {
  const { s } = await dosRun('A DOS game in 256 colours', [{ path: 'X.TXT', bytes: new Uint8Array([0x41]) }], '', 23);
  const text = egaText(s).join('\n');
  assert.match(text, /COM {4}\[ 03F8 \]/);
  assert.match(text, /CuteMouse v1\.9 \[FreeDOS\]\nInstalled at COM1 \(03F8h\/IRQ4\) in Microsoft mode/);
});

test('CuteMouse finds no mouse on the PC that has no serial port', async () => {
  const { s } = await dosRun('A DOS game in 16 colours', [{ path: 'X.TXT', bytes: new Uint8Array([0x41]) }], '', 23, (setup) => {
    setup.storages.drive_a.write['AUTOEXEC.BAT'] = setup.storages.drive_a.write['AUTOEXEC.BAT'].replace('@echo off\r\n', '@echo off\r\nCTMOUSE\r\n');
    setup.storages.drive_a.writeServed = { 'CTMOUSE.EXE': 'ctmouse' };
  });
  const text = egaText(s).join('\n');
  assert.match(text, /COM {4}\[ None \]/);
  assert.match(text, /CuteMouse v1\.9 \[FreeDOS\]\nError: device not found/);
});

// Moves the host's pointer by (dx, dy) pixels, at most 2 a step and a step every thirtieth of a second, so that each
// of the mouse's reports carries at most 2 counts, which CuteMouse moves its position by one for one (at more, its
// "auto resolution" multiplies them); `at` holds the pointer's counts so far.
function slide(s: Session, at: { x: number; y: number }, dx: number, dy: number): void {
  while (dx !== 0 || dy !== 0) {
    const sx = Math.max(-2, Math.min(2, dx));
    const sy = Math.max(-2, Math.min(2, dy));
    at.x += sx;
    at.y += sy;
    dx -= sx;
    dy -= sy;
    s.setInput('mouse_x', BigInt.asUintN(16, BigInt(at.x)));
    s.setInput('mouse_y', BigInt.asUintN(16, BigInt(at.y)));
    s.run(Math.round(SECOND / 30));
  }
}

test('a DOS program reads the mouse through CuteMouse\'s INT 33h as the host moves and clicks it: the reset finds the driver and two buttons, the position starts at the middle of the 640 x 200 screen, follows the motion (8 counts for 8 pixels across, 16 for 8 down, the driver\'s ratios), and the buttons are the host\'s', async () => {
  const { s, word } = await dosRun('A DOS game in 256 colours', mouseFolder(), 'MOUSE', MOUSE_SECONDS);
  const state = () => [word(MOUSE_STATE), word(MOUSE_STATE + 2), word(MOUSE_STATE + 4)];
  assert.deepEqual([word(MOUSE_RESET), word(MOUSE_RESET + 2)], [0xFFFF, 2], 'INT 33h AX=0: the driver, with two buttons');
  assert.deepEqual(state(), [0, 320, 100]);
  const at = { x: 0, y: 0 };
  slide(s, at, 40, 0);
  s.run(SECOND / 10);
  assert.deepEqual(state(), [0, 360, 100], '40 counts to the right');
  slide(s, at, -10, 40);
  s.run(SECOND / 10);
  assert.deepEqual(state(), [0, 350, 120], '10 counts to the left and 40 down');
  for (const [buttons, want] of [[1, 1], [3, 3], [2, 2], [0, 0]]) {
    s.setInput('mouse_buttons', BigInt(buttons));
    s.run(SECOND / 10);
    assert.equal(state()[0], want, `buttons ${buttons}`);
  }
  // A motion past the screen's edge stops at it.
  slide(s, at, -400, 0);
  s.run(SECOND / 10);
  assert.deepEqual(state(), [0, 0, 120]);
});

// A game's folder with MOUSELOG.COM, which runs before the game's own command: RUN.BAT runs both. The game's files are
// as the copy holds them.
const withMouseLog = (files: { path: string; bytes: Uint8Array }[], command: string) => [...files, { path: 'MOUSELOG.COM', bytes: mouseLogProgram() }, { path: 'RUN.BAT', bytes: new TextEncoder().encode(`MOUSELOG\r\n${command}\r\n`) }];

// What a game makes of the mouse, from where it is: the calls of INT 33h by function so far (MOUSELOG.COM); the pixels
// of the screen that change when the mouse moves (80 counts right and 50 down, slowly) and nothing else happens over
// the same time; and, from there, whether a press of the left button changes the screen 3 seconds later against the
// same 3 seconds without it.
function mouseResponse(s: Session, word: (at: number) => number) {
  const seg = word(MOUSELOG_SEGMENT);
  const calls: Record<string, number> = {};
  for (let f = 0; f < 64; f++) {
    const n = word(seg * 16 + MOUSELOG_TABLE + 2 * f);
    if (n > 0) calls[`AX=${f.toString(16).padStart(4, '0')}h`] = n;
  }
  const frame = (ticks: number) => s.run(ticks).frames.at(-1)!.rgba;
  const still = s.snapshot();
  const unmoved = frame(Math.round(SECOND / 30) * 40 + SECOND / 10);
  s.restore(still);
  slide(s, { x: 0, y: 0 }, 80, 50);
  const moved = frame(SECOND / 10);
  let cursor = 0;
  for (let i = 0; i < moved.length; i += 4) if (moved[i] !== unmoved[i] || moved[i + 1] !== unmoved[i + 1] || moved[i + 2] !== unmoved[i + 2]) cursor++;
  const before = s.snapshot();
  s.setInput('mouse_buttons', 1n);
  s.run(SECOND / 10);
  s.setInput('mouse_buttons', 0n);
  const clicked = sha256(frame(SECOND * 3));
  s.restore(before);
  const unclicked = sha256(frame(SECOND / 10 + SECOND * 3));
  return { calls, cursor, click: clicked !== unclicked };
}

test('the measure of what a game makes of the mouse, on MOUSE.COM: it counts MOUSE.COM\'s calls of INT 33h (one reset, one to show the cursor, reads), sees CuteMouse\'s cursor move, and sees no effect of a click, which MOUSE.COM only reads', async () => {
  const { s, word } = await dosRun('A DOS game in 256 colours', withMouseLog(mouseFolder(), 'MOUSE'), 'RUN', MOUSE_SECONDS + 1);
  const r = mouseResponse(s, word);
  assert.deepEqual(Object.keys(r.calls), ['AX=0000h', 'AX=0001h', 'AX=0003h']);
  assert.deepEqual([r.calls['AX=0000h'], r.calls['AX=0001h']], [1, 1]);
  assert.ok(r.cursor > 0 && r.cursor < 2000, `${r.cursor} pixels changed`);
  assert.equal(r.click, false);
});

test('Space Quest III, with its own RESOURCE.CFG (mouseDrv = STDMOUSE.DRV, which its folder lacks), on the setup with the mouse: which functions of INT 33h it calls, and whether its cursor follows the mouse and a click acts (needs a copy)', async (t) => {
  const files = await ownFolder(SQ3);
  if (!files) return t.skip('this host holds no copy of Space Quest III');
  const { s, word } = await dosRun('A DOS game in 256 colours', withMouseLog(files, 'SIERRA'), 'RUN', SQ3_MOUSE_KEYS[0][0]);
  for (const [when, bit] of SQ3_MOUSE_KEYS) {
    s.run(Math.round(SECOND * when) - s.tick);
    s.setInput('keys', 1n << BigInt(bit));
    s.run(SECOND / 10);
    s.setInput('keys', 0n);
  }
  s.run(Math.round(SECOND * SQ3_MOUSE_SECONDS) - s.tick);
  const r = mouseResponse(s, word);
  t.diagnostic(`INT 33h calls: ${JSON.stringify(r.calls)}; pixels changed by the motion: ${r.cursor}; a click acted: ${r.click}`);
  assert.ok((r.calls['AX=0000h'] ?? 0) > 0, `the interpreter resets the mouse driver (calls: ${JSON.stringify(r.calls)})`);
  assert.ok(r.cursor > 0 && r.cursor < 2000, `the cursor, and only it, moves with the mouse (${r.cursor} pixels changed)`);
  assert.ok(r.click, 'a click changes what the game does');
});

test('King\'s Quest IV, with its own RESOURCE.CFG (mouseDrv = STDMOUSE.DRV, which its folder lacks), on the setup with the mouse: which functions of INT 33h it calls, and whether its cursor follows the mouse at its copy-protection question (needs a copy)', async (t) => {
  const files = await ownFolder(KQ4);
  if (!files) return t.skip('this host holds no copy of King\'s Quest IV');
  const { s, word } = await dosRun('A DOS game in 256 colours', withMouseLog(files, 'SIERRA'), 'RUN', KQ4_MOUSE_SECONDS);
  const r = mouseResponse(s, word);
  t.diagnostic(`INT 33h calls: ${JSON.stringify(r.calls)}; pixels changed by the motion: ${r.cursor}; a click acted: ${r.click}`);
  assert.ok((r.calls['AX=0000h'] ?? 0) > 0, `the interpreter resets the mouse driver (calls: ${JSON.stringify(r.calls)})`);
  assert.ok(r.cursor > 0 && r.cursor < 2000, `the cursor, and only it, moves with the mouse (${r.cursor} pixels changed)`);
});
