// UGM's start-up ROM for the Neo Geo CD (checks/neo-geo-cd-start-rom.ts) against the descriptions of SNK's in the NeoGeo
// Development Wiki (https://wiki.neogeodev.org, in the public domain; the pages that the ROM's file names). The corpus is UGM's own,
// under UGM's licence: the disc that this file builds, whose program uses each of the calls for discs. The check runs it on machines/neo-geo's
// neogeo_cd on the WebAssembly tier, and requires in the console's memories, and in the disc's sound, what the pages say. The unit
// of the result is one of the things that they say.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { abs, d, imm, type Asm68k } from './asm68k.ts';
import { dataAndMusic, discImage, filesystem } from './compact-discs.ts';
import { header, LSPC, program, swapped } from './neo-geo-cartridge.ts';
import { spriteFile } from './neo-geo-cd-disc.ts';
import { CD, CD_CALL, DISC_VECTORS, neoGeoCdStartRom, ZONE } from './neo-geo-cd-start-rom.ts';
import { CD_FILES } from './neo-geo-files.ts';
import { BIOS, CALL } from './neo-geo-start-rom.ts';

const FRAME = 264 * 768;
const list = <T>(n: number, f: (k: number) => T): T[] => Array.from({ length: n }, (_, k) => f(k));
const letters = (text: string): number[] => [...text].map((c) => c.charCodeAt(0));
const noise = (seed: number, size: number): Uint8Array => Uint8Array.from({ length: size }, (_, k) => Math.imul(k + 1 + seed * 7919, 0x9E3779B1) >>> 24);
const words = (...vs: number[]): Uint8Array => Uint8Array.from(vs.flatMap((v) => [(v >> 8) & 0xff, v & 0xff]));

// ----- the disc's files -----

const FILES = {
  odd: noise(1, 4097), archive: noise(2, 3000), fixed: noise(3, 5000), sprites: noise(4, 0x3000), sound: Uint8Array.of(0x18, 0xfe, ...noise(5, 2046)), // the Z80 goes round in its first instruction
  later: noise(6, 100), samples: noise(7, 0x2800),
  more: noise(8, 6000), sprites2: noise(9, 2560), named: noise(10, 64),
};
// Two places to change, of which the second has no second pair; and another two, 0 where a pair is left out.
const PATCHES = words(0x1234, 0x0010, 0x0040, 0x0000, 0xffff, 0x2000, 0x1000, 0x2000, 0x3000, 0x4000, 0);
// The words of an OBJ file: how many longs less 1, then longs, each 0 with the count of the zeros that follow it.
const OBJECT = words(0, 8, 0x1111, 0x2222, 0, 0, 0, 3, 0x3333, 0x4444, 0, 0, 0, 0, 0x5555, 0x6666, 0, 0, 0, 1, 0x7777, 0x8888, 0x9999, 0xaaaa, 0xbbbb, 0xcccc);
const UNPACKED = words(0x1111, 0x2222, ...list(8, () => 0), 0x3333, 0x4444, 0, 0, 0x5555, 0x6666, 0, 0, 0, 0, 0x7777, 0x8888, 0x9999, 0xaaaa, 0xbbbb, 0xcccc);
const patched = (offset: number): [at: number, v: number][] => {
  const half = (v: number, less: number): number => (((v + offset) >> 1) - less) & 0xffff;
  const pair = (at: number, v: number): [number, number][] => [[at, v & 0xff], [at + 1, v >> 8]];
  return [...pair(0x1234, half(0x10, 0)), ...pair(0x1236, half(0x40, 1)), ...pair(0x2000, half(0x1000, 0)), ...pair(0x2002, half(0x2000, 1)), ...pair(0x2005, half(0x3000, 0)), ...pair(0x2007, half(0x4000, 1))];
};

// ----- its program -----

const DONE = 0x10d000; // a word: how far the program is
const COMMAND = 0x10d002; // a word that the check writes: CDDACMD is called with it
const SEEN = 0x10d004; // a word: the bits of READY that a call leaves, and that come after it
const LAYERS = 0x10d006;

function code(a: Asm68k): void {
  const upload = (zone: number, bank: number, dest: number, from: string, size: number): void => {
    a.move('b', imm(zone), abs(CD.UPZONE)).move('b', imm(bank), abs(CD.UPBANK)).move('l', imm(dest), abs(CD.UPDEST)).move('l', imm(from), abs(CD.UPSRC)).move('l', imm(size), abs(CD.UPSIZE)).jsr(abs(CD_CALL.UPLOAD));
  };
  a.label('start').tst('b', abs(BIOS.USER_REQUEST)).b('ne', 'run').jmp(abs(CALL.SYSTEM_RETURN));
  a.label('run').addq('w', 1, abs(DONE - 2)).move('w', imm(7), abs(LSPC + 12)).moveToSr(imm(0x2000));
  a.move('l', imm(0x12345678), d(5)).lea(abs('files'), 0).jsr(abs(CD_CALL.LOADFILE)).move('l', d(5), abs(DONE + 0x10));
  a.lea(abs('files_x'), 0).jsr(abs(CD_CALL.LOADFILEX));
  a.move('w', imm(1), abs(DONE));
  upload(ZONE.PRG, 0, 0x1a0000, 'data', 256);
  upload(ZONE.FIX, 0, 0x3000 * 2, 'data', 256);
  a.move('l', abs(CD.UPDEST), abs(DONE + 0x14)).move('l', imm('data'), abs(CD.UPSRC)).jsr(abs(CD_CALL.UPLOAD)); // goes on after the last
  upload(ZONE.SPR, 0, 0x100000 - 128, 'data', 256);
  upload(ZONE.Z80, 0, 0x7000 * 2, 'data', 256);
  upload(ZONE.PCM, 0, 0x100000 - 256, 'data', 256);
  upload(ZONE.PAT, 1, 0x4000, 'patches', 0);
  upload(ZONE.PALETTES, 0, 0x200, 'data', 256);
  upload(ZONE.OBJ, 1, 0x40000, 'object', 0);
  upload(0x12, 1, 0x50000, 'data', 256);
  upload(0x13, 0, 0x7200 * 2, 'data', 256);
  upload(8, 0, 0x1a0200, 'data', 256);
  a.move('w', imm(2), abs(DONE));
  for (const [k, v] of [5, 6, 3, 7].entries()) a.moveq(v, 0).jsr(abs(CD_CALL.VIDEOEN)).move('b', d(0), abs(LAYERS + k)).clr('w', abs(DONE + 0x18)).label(`waits${k}`).cmpi('w', 3, abs(DONE + 0x18)).b('ne', `waits${k}`).move('w', imm(3 + k), abs(DONE));
  a.label('goes').move('w', abs(COMMAND), d(0)).b('eq', 'goes').clr('w', abs(COMMAND)).andi('w', 0x0fff, d(0)).jsr(abs(CD_CALL.CDDACMD)).move('b', abs(CD.READY), abs(SEEN));
  a.label('ready').tst('b', abs(CD.READY)).b('eq', 'ready').move('b', abs(CD.READY), abs(SEEN + 1)).b('ra', 'goes');
  a.label('blank').tst('b', abs(BIOS.SYSTEM_MODE)).b('mi', 'frame').jmp(abs(CALL.SYSTEM_INT1));
  a.label('frame').push().move('w', imm(4), abs(LSPC + 12)).jsr(abs(CALL.SYSTEM_IO)).addq('w', 1, abs(DONE + 0x18)).pop().rte();
  a.label('timer').move('w', imm(2), abs(LSPC + 12)).rte();
  a.label('player').label('demo_end').label('coin').rts();
  const file = (name: string, bank: number, dest: number): void => { a.dcb([...letters(name), 0, bank]).dcl(dest); };
  a.label('files');
  file('MORE.PRG', 0, 0x1b0000);
  file('MORE.SPR', 2, 0x9600);
  a.dcw(0).label('files_x');
  file('A.PCM', 1, 0x20000);
  a.dcw(0);
  a.label('data').dcb(FILES.sound.subarray(0, 256)).label('patches').dcb(PATCHES).label('object').dcb(OBJECT);
}

// Each sector of the disc's sound holds one value: 128 for each track before, and its place in the track.
const TRACKS = [40, 30, 20]; // the sectors of tracks 2 to 4
const disc = (): Uint8Array => {
  const text = program(code, header({ player: 'player', demoEnd: 'demo_end', coin: 'coin' }), { 21: DISC_VECTORS[0], 22: DISC_VECTORS[1], 23: DISC_VECTORS[2], 25: 'timer', 26: 'blank' });
  const lines: [name: string, at: string, bytes: Uint8Array][] = [
    ['test.prg', '0,0', text], ['ODD.PRG', '0,123456', FILES.odd], ['ARCHIVE.ABJ', '0,00140000', FILES.archive], ['TILES.FIX', '0,2000', FILES.fixed], ['TILES.SPR', '1,FF000', FILES.sprites],
    ['SOUND.Z80', '0,0', FILES.sound], ['LATER.Z80', '0,8000', FILES.later], ['A.PCM', '0,ff000', FILES.samples], ['A.PAT', '1,20000', PATCHES], ['A.OBJ', '3,100', OBJECT],
  ];
  const files = new Map(lines.map(([name, , bytes]) => [name.toUpperCase(), bytes]));
  files.set('MORE.PRG', FILES.more).set('MORE.SPR', FILES.sprites2).set('MORE', FILES.named);
  files.set('IPL.TXT', Uint8Array.from([...letters(lines.map(([name, at]) => `${name},${at}\r\n`).join('')), 0x1a]));
  const { sheet, files: made } = dataAndMusic(filesystem('UGM', files), new Uint8Array(0));
  made.delete('music.bin');
  TRACKS.forEach((sectors, t) => {
    const out = new DataView(new ArrayBuffer(sectors * 2352));
    for (let n = 0; n < sectors * 1176; n++) out.setInt16(2 * n, 2 * (128 * (t + 1) + Math.floor(n / 1176)), true);
    made.set(`${t}.bin`, new Uint8Array(out.buffer));
  });
  return discImage({ sheet: sheet.split('FILE "music.bin"')[0] + TRACKS.map((_, t) => `FILE "${t}.bin" BINARY\n  TRACK 0${t + 2} AUDIO\n    INDEX 01 00:00:00\n`).join(''), files: made });
};

// ----- the check -----

export const neoGeoCdStartRomCalls: Check = {
  id: 'neo-geo-cd-start-rom-calls',
  machine: 'neo-geo',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(CD_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const design = elaborate(sources, 'neogeo_cd');
    const s = new Session(design, wasm);
    s.load('bios', swapped(neoGeoCdStartRom()));
    s.load('disc', disc());
    const items: ItemResult[] = [];
    const item = (id: string, failures: string[]): void => { items.push({ id, passed: failures.length ? 0 : 1, total: 1, failures }); };
    const ramSlot = s.machine.memSlot('board.ram');
    const memory = (name: string, size: number): Uint32Array => { const cells = new Uint32Array(size); s.machine.copyMemory(s.machine.memSlot(name), cells); return cells; };
    const word = (at: number): number => memory('board.ram', 0x100000)[at >> 1];
    const until = (done: number, frames: number): boolean => { for (let k = 0; k < frames && word(DONE) < done; k++) s.run(FRAME); return word(DONE) >= done; };
    // What the parts of the RAM hold, against what they should; a file that ends in the middle of a word leaves its other byte open.
    const holds = (what: string, cells: Uint32Array, at: number, want: Uint8Array): string[] => {
      const bad = [...want].findIndex((v, k) => (cells.length === 0x100000 ? (cells[(at + k) >> 1] >> ((at + k) & 1 ? 0 : 8)) & 0xff : cells[at + k]) !== v);
      return bad < 0 ? [] : [`${what}: byte ${bad} of ${want.length} is not the file's`];
    };
    const [SAMPLES, FIXED, SOUND] = [0x400000, 0x500000, 0x520000];
    // A sprites' file in the order of the picture chip's memory: the opposite of what spriteFile does.
    const tiles = (bytes: Uint8Array): Uint8Array => bytes.map((_, i) => bytes[(i & ~3) + [1, 3, 0, 2][i & 3]]);
    const check = Uint8Array.from(list(8, (k) => k));
    if (tiles(spriteFile([...check])).some((v, k) => v !== k)) throw new Error('the two orders do not fit each other');

    const started = until(1, 400);
    let [ram, rom] = [memory('board.ram', 0x100000), memory('board.rom', 0x600000)];
    item('IPL.TXT: files for the 68000, by names in small letters and capitals, one of an odd length, and one that begins with A', [
      ...(started ? [] : ['the program did not start']), ...holds('ODD.PRG', ram, 0x123456, FILES.odd), ...holds('ARCHIVE.ABJ', ram, 0x140000, FILES.archive)]);
    item('IPL.TXT: tiles for the fixed layer, at half the place that the line has', holds('TILES.FIX', rom, FIXED + 0x1000, FILES.fixed));
    item('IPL.TXT: tiles for the sprites, on into the next bank', holds('TILES.SPR', rom, 0x1ff000, tiles(FILES.sprites)));
    const sound = Uint8Array.from(FILES.sound);
    for (const [at, v] of patched((0x100000 | 0x20000) >> 8)) if (at < sound.length) sound[at] = v;
    item('IPL.TXT: programs for the Z80', [...holds('SOUND.Z80', rom, SOUND, sound), ...holds('LATER.Z80', rom, SOUND + 0x4000, FILES.later)]);
    item('IPL.TXT: sampled sound, on into the next bank', holds('A.PCM', rom, SAMPLES + 0x7f800, FILES.samples));
    item('IPL.TXT: a PAT file changes the Z80\'s program by its place and its bank', patched((0x100000 | 0x20000) >> 8).filter(([at, v]) => rom[SOUND + at] !== v).map(([at]) => `byte ${at.toString(16)} is ${rom[SOUND + at]}`));
    item('IPL.TXT: an OBJ file is unpacked', holds('A.OBJ', rom, 0x300100, tiles(UNPACKED)));
    item('LOADFILE and LOADFILEX load the files of a list, and leave the registers as they were', [
      ...holds('MORE.PRG', ram, 0x1b0000, FILES.more), ...holds('MORE.SPR', rom, 0x209600, tiles(FILES.sprites2)), ...holds('A.PCM', rom, SAMPLES + 0x90000, FILES.samples),
      ...(ram[(DONE + 0x10) >> 1] === 0x1234 && ram[(DONE + 0x12) >> 1] === 0x5678 ? [] : ['D5 is not what it was'])]);

    const uploaded = until(2, 60);
    [ram, rom] = [memory('board.ram', 0x100000), memory('board.rom', 0x600000)];
    const data = FILES.sound.subarray(0, 256);
    const place = ram[(DONE + 0x14) >> 1] * 65536 + ram[(DONE + 0x16) >> 1];
    item('UPLOAD to the RAMs of the 68000, the fixed layer and the Z80, by each of the numbers for them', [...(uploaded ? [] : ['the calls did not end']),
      ...holds('zone 0', ram, 0x1a0000, data), ...holds('zone 8', ram, 0x1a0200, data), ...holds('zone 1', rom, FIXED + 0x3000, data), ...holds('zone 3', rom, SOUND + 0x7000, data), ...holds('zone 13', rom, SOUND + 0x7200, data)]);
    item('UPLOAD leaves the place after what it has copied', [...(place === 0x6200 ? [] : [`${place.toString(16)}, not 6200`]), ...holds('the next', rom, FIXED + 0x3100, data)]);
    item('UPLOAD of sprites and of sampled sound, on into the next bank', [...holds('zone 2', rom, 0xfff80, tiles(data)), ...holds('zone 12', rom, 0x150000, tiles(data)), ...holds('zone 4', rom, SAMPLES + 0x7ff80, data)]);
    item('UPLOAD of a PAT and of an OBJ file', [...patched((0x100000 | 0x4000) >> 8).filter(([at, v]) => rom[SOUND + at] !== v).map(([at]) => `byte ${at.toString(16)} is ${rom[SOUND + at]}`), ...holds('zone 7', rom, 0x140000, tiles(UNPACKED))]);
    const colours = memory('board.video.palettes', 8192);
    item('UPLOAD of palettes', list(128, (k) => k).filter((k) => colours[0x100 + k] !== data[2 * k] * 256 + data[2 * k + 1]).slice(0, 1).map((k) => `colour ${k} is ${colours[0x100 + k].toString(16)}`));

    // VIDEOEN, by what the unit then has set: dark, no sprites, no fixed layer.
    const flags = (): string => ['dark_set', 'no_sprites_set', 'no_fixed_set'].map((name) => Number(s.machine.reg(`unit.${name}`))).join('');
    const layers = list(4, (k) => { until(2 + k, 20); s.run(FRAME); return flags(); });
    until(6, 20);
    item('VIDEOEN takes the sprites, the fixed layer or the whole picture away, and gives them back', [...(layers.join() === '010,001,100,000' ? [] : [layers.join()]),
      ...(word(LAYERS) === 0x0506 && word(LAYERS + 2) === 0x0307 ? [] : ['D0 is not what it was'])]);

    // The disc's sound for so many sectors after a command, as [value, how many sectors in a row], with the silence before and after it.
    const heard = (command: number | null, sectors: number): string => {
      if (command !== null) s.machine.writeMemory(ramSlot, Uint32Array.of(command), COMMAND >> 1);
      const track = s.info.audio.findIndex((x) => x.name === 'disc_sound');
      const wave = s.run(sectors * 160000).audio[track].channels[0];
      const runs: [number, number][] = [];
      for (const v of wave) { const x = Number(v); if (runs.length && runs.at(-1)![0] === x) runs.at(-1)![1]++; else runs.push([x, 1]); }
      // Neighbours that go up by 1 are one stretch.
      const out: string[] = [];
      for (let k = 0; k < runs.length;) {
        let n = k;
        while (n + 1 < runs.length && runs[k][0] !== 0 && runs[n + 1][0] === runs[n][0] + 1) n++;
        if (runs[k][0] !== 0) out.push(`${(runs[k][0] >> 7) + 1}:${runs[k][0] & 127}-${runs[n][0] & 127}`);
        else if (runs[k][1] > 588) out.push('-');
        k = n + 1;
      }
      return out.join(' ');
    };
    const like = (got: string, want: RegExp): string[] => (want.test(got) ? [] : [got]);
    item('CDDACMD 1 plays a track once, and tells when it can take the next command', [...like(heard(0x1102, 60), /^- 2:0-39 -$/), ...(word(SEEN) >> 8 === 0 && (word(SEEN) & 0xff) !== 0 ? [] : [`READY ${word(SEEN).toString(16)}`])]);
    item('CDDACMD 0 plays it again and again', like(heard(0x1003, 100), /^- 3:0-29 3:0-29 3:0-29 3:0-\d$/));
    const [paused, on] = [heard(0x1200, 30), heard(0x1300, 60)];
    item('CDDACMD 2 pauses, and 3 goes on', [...like(paused, /^3:\d+-\d+ -$/), ...like(on, new RegExp(`^- 3:${Number(/-(\d+) -$/.exec(paused)?.[1]) + 1}-29 3:0-29 3:0-\\d$`))]);
    item('CDDACMD 4 plays the last track again and again', like(heard(0x1404, 60), /^(3:\d+-\d+ )?(- )?4:0-19 4:0-19 4:0-\d+$/));
    item('CDDACMD of a track that the disc has not leaves the sound as it is', like(heard(0x1005, 30), /^4:\d+-19 4:0-\d+/));
    s.machine.writeMemory(s.machine.memSlot('board.rom'), Uint32Array.of(1, 2), SOUND + 0xfef8);
    item('SYSTEM_IO takes the command that the Z80 has left', [...like(heard(null, 60), /2:0-39 -$/), ...(memory('board.rom', 0x600000).subarray(SOUND + 0xfef8, SOUND + 0xfefa).every((v) => v === 0) ? [] : ['the command is still there'])]);
    return { check: 'neo-geo-cd-start-rom-calls', unit: 'subject', items };
  },
};
