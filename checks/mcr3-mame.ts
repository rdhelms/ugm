// Bally Midway's boards of machines/mcr3 against MAME's own driver for them, as checks/mame-board.ts compares a board: programs of UGM's own for
// the Z80 and for the sound boards' Z80, 6809 and 68000, with pictures, colours and tones from random bytes.

import { assemble6809 } from './asm6809.ts';
import { abs, Asm68k, d, disp, imm, post } from './asm68k.ts';
import { random } from './m68k-blanks.ts';
import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import { bytes, copy, fill, heard, next, out, pictures, program, SOUND_BUS, soundRun, SQUEAK_BUS, to, turners, z80, type Range } from './mcr-mame.ts';
import type { GameSet, Sets } from '../web/sets.ts';

// Where each of the boards has its RAM, sprites, tiles, colours and other memory, the port that keeps it from being reset, and the bits of
// an address that its smaller memories leave out.
const PLACES: { ram: Range; sprites: Range; tiles: Range; colours: Range; more: Range; watchdog: number; mirrors: { colours: number; more: number } }[] = [
  { ram: [0xe000, 0x800], sprites: [0xe800, 0x200], tiles: [0xf000, 0x800], colours: [0xec00, 0x80], more: [0xea00, 0x200], watchdog: 7, mirrors: { colours: 0x380, more: 0 } },
  { ram: [0xf000, 0x800], sprites: [0xf800, 0x200], tiles: [0xe000, 0x800], colours: [0xfa00, 0x80], more: [0xe800, 0x400], watchdog: 0xe0, mirrors: { colours: 0x180, more: 0x400 } },
];
const boardOf = (set: GameSet): number => (/BOARD = 1/.test(set.root) ? 1 : 0);
const has = (set: GameSet, storage: string): boolean => set.loads.some((l) => l[1] === storage);

// The picture: the memories are filled from the ROM; then at the start of each the program turns the monoboard's around now and then, or scrolls the other's
// tiles, and writes the colours and 64 bytes of each of the others.
function pictureRun(all: Sets, name: string, seed: number): BoardRun {
  const set = setOf(all, name);
  const board = boardOf(set);
  const p = PLACES[board];
  const r = random(seed);
  const maincpu = bytes(r, extent(set, 'maincpu'));
  const start = [p.sprites, p.tiles, p.colours, p.more].map((x) => fill(x, 0x600 + r(0x4000))).join('');
  const moved = board ? [0x84, 0x85, 0x86].map((port) => out(port)).join('') : `${next('        ld b, a\n')}${next('        and b\n        and 0x40\n        out (5), a\n')}`;
  const turn = `${moved}${copy(p.sprites)}${copy(p.tiles)}${board ? copy(p.more) : ''}        ld de, ${p.colours[0] | p.mirrors.colours}\n        ld bc, ${p.colours[1]}\n        ldir\n`;
  maincpu.set(program(p.ram[0], start, turn, false, p.watchdog), 0);
  const roms = Object.fromEntries(['tiles', 'sprites', 'characters'].filter((x) => has(set, x)).map((x) => [x, pictures(r, extent(set, x))]));
  // The monoboard's tiles are inverted: the pictures of one colour are so too.
  if (!board) roms.tiles = roms.tiles.map((b) => b ^ 0xff);
  return { name: `pictures, ${name}`, set: name, frames: 40, held: [], storages: { maincpu, ...roms } };
}

// The 68000 of a sound board keeps the four bits that come with each edge that it asked for, and gives back two of them, and what the port reads then.
// Between, it counts in both halves of a word.
function voiceBus(small: boolean): Uint8Array {
  const pia = small ? 0x18000 : 0x60000, ram = small ? 0x1c000 : 0x70000;
  const a = new Asm68k();
  a.dcl(ram + 0xffc, 'start').org(0x70).dcl('order').org(0x100);
  a.label('start').lea(abs(ram), 0).lea(abs(pia + (small ? 0x238 : 0xe5b0)), 1);
  a.clr('b', disp(4, 1)).move('b', imm(0xff), disp(0, 1)).clr('b', disp(6, 1)).move('b', imm(0xf0), disp(2, 1));
  a.move('b', imm(7), disp(4, 1)).move('b', imm(4), disp(6, 1)).moveToSr(imm(0x2000));
  a.label('wait').addq('b', 1, abs(ram + 0xff0)).subq('b', 1, abs(ram + 0xff3)).b('ra', 'wait');
  a.label('order').move('b', disp(0, 1), d(0)).move('b', disp(small ? 3 : 2, 1), d(0)).move('b', d(0), post(0));
  a.lsl('b', 4, d(0).reg).not('b', d(0)).move('b', d(0), disp(small ? 0x1003 : 0x102, 1)).move('b', d(0), disp(0, 1)).move('w', disp(2, 1), d(1)).and('w', imm(small ? 0xff : 0xffff), 1).move('w', d(1), disp(1, 0)).addq('l', 3, { ...d(0), mode: 1 }).rte();
  return a.bytes();
}

// The bus: at each half the program reads the ports (at any of their numbers where the game has nothing of its own: MAME gives that at the first alone), a timer that counts the clock and one that counts that one's zeros, writes and
// reads each memory, at any of its addresses, and gives the sound board with a 6809 or a 68000 four bits, and the one with a Z80 four bytes; later it reads the status that comes
// of them. Now and then it stops the 68000 before that, where the board can. The picture is empty. No read of the timer falls just on a step of its count, which MAME rounds
// now up, now down.
function busRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const set = setOf(all, name);
  const board = boardOf(set);
  const p = PLACES[board];
  const how = set.data.map((i) => all.data[i]).find(([storage]) => storage === 'board')![1][4];
  const r = random(seed);
  const keep = '        ld (de), a\n        inc de\n';
  const maincpu = bytes(r, extent(set, 'maincpu'));
  const some = ([at, length]: Range, mirrors = 0): number => (at + r(length)) | (r(65536) & mirrors);
  const memories = [some(p.sprites), some(p.tiles), some(p.more, p.mirrors.more), some([p.ram[0] + 0x700, 0x80])];
  const start = `
        ld a, 0x07
        out (0xf0), a
        ld a, 0x64
        out (0xf0), a
        ld a, 0x57
        out (0xf1), a
        ld a, 0
        out (0xf1), a
        ld de, ${p.ram[0] + 0x10}
`;
  // The strobe: the bit, and whether it is 1 first; the bit that is 0 while the 68000 is stopped; and the port.
  const [strobe, runs, port] = how === 5 ? [0x10, 0, 4] : how === 4 ? [0x80, 0x40, 6] : how >= 2 ? [0x01, 0x20, 6] : [0x01, 0, 6];
  const later = (n: number): string => `        ld c, ${n}\nlate${n}  dec c\n        jr nz, late${n}\n`;
  const gives = how === 6 ? '' : `
${runs ? next(`        cp 48\n        jr nc, going\n        ld a, ${strobe}\n        out (${port}), a\n${later(20)}        ld a, ${strobe | runs}\n        out (${port}), a\n${later(200)}going   nop\n`) : ''}
${next(`        ld b, a\n        or ${strobe | runs}\n        out (${port}), a\n`)}${later(100)}        ld a, b\n        and ${0xff ^ strobe}\n${runs ? `        or ${runs}\n` : ''}        out (${port}), a\n`;
  const turn = `
${board ? '' : out(5 + 8 * r(how < 3 ? 16 : 1), 0x7f)}${gives}
${[0, 1, 2, 3, 4].map((k) => `        in a, (${k + 8 * r(board ? 4 : how ? 1 : 16)})\n${keep}`).join('')}
        in a, (${0xf0 + (board ? 0 : 4 * r(4))})
${keep}        in a, (${0xf1 + (board ? 0 : 4 * r(4))})
${keep}
${memories.map((at) => `${to(at)}        ld a, (${at ^ 1})\n${keep}        ld a, (${at})\n${keep}`).join('')}
${board ? `${[0x1d, 0x1e, 0x1f].map((q) => out(q)).join('')}        ld a, e\n        out (0x1c), a\n        ld b, 0\nlater   djnz later\nlast    djnz last\n        in a, (0x17)\n${keep}` : ''}
`;
  maincpu.set(program(p.ram[0], start, turn, true, p.watchdog), 0);
  const ssio = new Uint8Array(0x4000);
  ssio.set(z80(SOUND_BUS).slice(0, 0x200));
  const squeak = new Uint8Array(0x8000);
  for (const [at, b] of assemble6809(SQUEAK_BUS)) squeak[at - 0x8000] = b;
  const samples = new Uint8Array(extent(set, 'samples'));
  if (samples.length) samples.set(voiceBus(how === 5));
  const free = turners(all, set).map((x) => 0xbfff & ~x); // MAME stretches the service button's signal
  const held = Array.from({ length: frames }, (_, k) => free.map((mask) => (k === 0 ? 0 : r(65536) & mask)));
  return { name: `the bus, ${name}`, set: name, storages: { maincpu, ssio, squeak, samples, tiles: new Uint8Array(extent(set, 'tiles')).fill(board ? 0 : 0xff) }, frames, held };
}

const PICTURES = ['sarge', 'rampage', 'stargrds', 'spyhunt', 'crater'];
const BUSES = ['demoderm', 'sarge', 'rampage', 'powerdrv', 'stargrds', 'spyhunt', 'crater'];

export const MCR3: BoardCheck = {
  id: 'mcr3-mame',
  machine: 'mcr3',
  files: ['mcr3/mcr3', 'z80/z80', 'z80ctc/z80ctc', 'midway-ssio/midway-ssio', 'ay38910/ay38910', 'turbo-cheap-squeak/turbo-cheap-squeak', 'm6809/m6809', 'midway-sounds-good/midway-sounds-good', 'm68000/m68000', 'mos6520/mos6520', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: [
    ...[0, 1, 2, 3, 4].map((k) => ({ tag: `MONO.IP${k}`, or: [`ssio:IP${k}`], bits: 8 })),
    { tag: 'MONO.IP1.ALT1', or: ['MONO.IP0.ALT', 'ssio:IP2.ALT'], bits: 8 }, { tag: 'MONO.IP1.ALT2', bits: 8 }, { tag: 'MONO.IP2.ALT1', bits: 8 }, { tag: 'MONO.IP2.ALT2', bits: 8 },
  ],
  frameTicks: () => 266669, // at most: a half begins with a cycle of the Z80
  memory: (set) => {
    const { ram: [at] } = PLACES[boardOf(set)];
    const small = boardOf(set) === 1;
    return [{ storage: 'ram', bytes: 1, cpu: ':maincpu', from: at, to: at + 0x7ef },
      ...(small ? [{ storage: 'sound.sound_ram', bytes: 1 as const, cpu: ':ssio:cpu', from: 0x8000, to: 0x83ef }] : []),
      ...(has(set, 'squeak') ? [{ storage: 'speech.sound_ram', bytes: 1 as const, cpu: ':tcs:cpu', from: 0, to: 0x7ef }] : []),
      ...(has(set, 'samples') ? [{ storage: 'voice.sound_ram', bytes: 2 as const, cpu: small ? ':csd:cpu' : ':sg:cpu', from: small ? 0x1c000 : 0x70000, to: small ? 0x1cfcf : 0x70fcf }] : [])];
  },
  sound: heard,
  runs: (all) => [...PICTURES.map((name, k) => pictureRun(all, name, 301 + k)), ...BUSES.map((name, k) => busRun(all, name, 321 + k, 30)),
    soundRun(all, 'crater', 341, 20, false, 0xf000), soundRun(all, 'crater', 342, 20, true, 0xf000)],
  seen: [
    { pictures: 'a728b0fae9929b9f03d8d0507f5b5ac857d9404c92e6dbb1cd8f9f5bb10c765e', memory: '81ac48a9d4a78ebed4628374539dbb2fc163379c3940995e8b8f7b31614b8cde' },
    { pictures: '6e3b8f785746681f1122e70c27b597b35771100f1fb3b95a05a774c1ba0ff53b', memory: '8d540955d96dde68f45e624efe0f58bcb10d109bf66be52370dcf9067a58ed77' },
    { pictures: 'e4aca84312fef01eea43d65c45de710142515701df0a614175444d63c29864af', memory: '8d540955d96dde68f45e624efe0f58bcb10d109bf66be52370dcf9067a58ed77' },
    { pictures: '5eeff578e966f327d6aedfe9c219920f58b78c608a27623f6dc294c7802b1539', memory: '9105f58c33ac4c8ca0078c2189223fc8e7c21364294b53188deea8c9f3243a0f' },
    { pictures: 'a04ba673efa657ad1941b1478c238ea73698d529f02a093aeee9bd1510409009', memory: '26574bb8c82e7538c09b9ff1524706bd5088c740c6a080af83db4d8bf2e5255e' },
    { pictures: '6167227817a9d5fc278374597d0cf57b1edefdeb77dfde4190645c4044547376', memory: 'f31bb088eb9165e5d08c49f85803f2201bb2848f23828182afed254b4a5e7db9' },
    { pictures: '6167227817a9d5fc278374597d0cf57b1edefdeb77dfde4190645c4044547376', memory: '8600c836687857bc1754f9dedc20bcb86d78740470ecb5e998b600da87efb797' },
    { pictures: '6167227817a9d5fc278374597d0cf57b1edefdeb77dfde4190645c4044547376', memory: '3ec3194401be998a230cd1363f368e993b7be13616a89ec305c9fc6ec7fbbcba' },
    { pictures: '6167227817a9d5fc278374597d0cf57b1edefdeb77dfde4190645c4044547376', memory: 'ae93e2abce9103d31c90689ced441ebd0fc40011ee993badf2a3938f6d140ce5' },
    { pictures: '6167227817a9d5fc278374597d0cf57b1edefdeb77dfde4190645c4044547376', memory: '9a3d8ae3a5fd49269db152399bda9aed38445c67fa80013adaed3e163b366454' },
    { pictures: '1e2ffcb8a2d4d221a435eff8c516970a06d2548e9d5a67d8169c26d5de4f27d3', memory: '3f2d774885405b4b02c2798a3494bf29cdea211be895fe40ca2bda9458e2aeb6' },
    { pictures: '1e2ffcb8a2d4d221a435eff8c516970a06d2548e9d5a67d8169c26d5de4f27d3', memory: 'b0283e5b2239bc1bf1997fdcc122c1f3c663175f9abfd90d460ebcf2d7b64ced' },
    { pictures: '28380975da5bff59b155d195da0b1ef2115bb61c3f1a96a50d0a23d5b277c1cc', memory: '26574bb8c82e7538c09b9ff1524706bd5088c740c6a080af83db4d8bf2e5255e', sound: '63db460e53f0292c661e2e1e99da90cf8e2b072f029125472b8da12412e8e034' },
    { pictures: '28380975da5bff59b155d195da0b1ef2115bb61c3f1a96a50d0a23d5b277c1cc', memory: '26574bb8c82e7538c09b9ff1524706bd5088c740c6a080af83db4d8bf2e5255e', sound: '9f8cb8c5045487ca0a64ecbc698c1b11f1ea26aab7e9214e2f9dcc6b72eb1513' },
  ],
};

export const mcr3Mame = checkOf(MCR3);
