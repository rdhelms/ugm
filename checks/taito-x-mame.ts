// Taito's X boards (machines/taito-x) against MAME's own driver for them, as checks/mame-board.ts compares a board: programs of UGM's own for the 68000 and the Z80,
// with sprites, columns, palettes and sounds that UGM makes. The sound chips themselves are checked by checks/ym2610-ymfm.ts and checks/ym2151-ymfm.ts; here they are
// as the boards mix them.

import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import { blanksProgram, random, type Words, type Write } from './m68k-blanks.ts';
import { linkProgram, SILENT, writer, ym2151Rows, ym2610Rows } from './taito-sound.ts';
import type { Sets } from '../web/sets.ts';

const RAM = 0xf00000, SPRITES = 0xe00000, HEIGHTS = 0xd00000, PALETTE = 0xb00000, INPUTS = 0x900000, LINK = 0x800000, SWITCHES = 0x500000;

const program = (first: Words[], blanks: Write[][], reads: number[] = []): Uint8Array => blanksProgram({ ram: RAM, stack: RAM + 0x3ff0, level: 2 }, first, blanks, reads);

// The picture: sprites and columns at random, and after each picture other registers, sprites and turns.
function pictureRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const gfx1 = new Uint8Array(extent(set, 'gfx1'));
  for (let i = 0; i < gfx1.length; i += 4) {
    const how = r(8), part = r(256);
    if (how >= 3) for (let k = 0; k < 4; k++) gfx1[i + k] = how < 5 ? part & (r(2) * 0xff) : r(256);
  }
  const words = (count: number): number[] => Array.from({ length: count }, () => r(65536));
  const first: Words[] = [{ at: PALETTE, words: Array.from({ length: 0x200 }, () => 0) }, { at: HEIGHTS, words: Array.from({ length: 0x300 }, () => r(256)) }, { at: SPRITES, words: words(0x2000) }];
  const blanks = Array.from({ length: frames }, (_, k): Write[] => {
    if (k < 1) return [[RAM + 8, 0]];
    const some = Array.from({ length: 8 }, (): Write[] => { const n = r(512) + 0x1000 * r(2); return [[SPRITES + 2 * n, r(65536)], [SPRITES + 2 * n + 0x400, r(65536)], [HEIGHTS + 2 * (n & 511), r(256)]]; }).flat();
    return [
      ...(k === 1 ? words(0x200).map((w, i): Write => [PALETTE + 2 * i, w]) : []), ...some,
      [HEIGHTS + 0x600, r(4) | (r(3) === 0 ? 0x40 : 0)], [HEIGHTS + 0x602, r(128)], [HEIGHTS + 0x604, r(256)], [HEIGHTS + 0x606, r(256)],
      ...Array.from({ length: 6 }, (): Write => [HEIGHTS + 0x400 + 0x20 * r(16) + 8 * r(2), r(256)]),
    ];
  });
  return { name: `pictures, ${name}`, set: name, storages: { maincpu: program(first, blanks), audiocpu: SILENT, gfx1 }, frames, held: [] };
}

// The sound chip as the board mixes it. MAME gives each of the YM2610's samples 9 times, the first of them mixed with the one before.
function soundRun(all: Sets, name: string, part: 'FM' | 'ADPCM' | 'YM2151', right: boolean, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const opm = part === 'YM2151';
  const audiocpu = opm ? writer(ym2151Rows(r), 960) : writer(ym2610Rows(r, part));
  const samples = Object.fromEntries(['adpcma', 'adpcmb'].filter((x) => extent(set, x) > 0).map((x) => [x, Uint8Array.from({ length: extent(set, x) }, () => r(256))]));
  return {
    name: `the ${opm ? part : `YM2610's ${part}`}, ${right ? 'right' : 'left'}, ${name}`, set: name, storages: { maincpu: program([], []), audiocpu, ...samples }, frames, held: [],
    sound: { ...(opm ? { of: part, rate: 62500, samples: Math.floor(62500 * frames * 0.016) } : { rate: 500000, samples: Math.floor(500000 * frames * 0.016 / 9), every: 9, at: 4 }), ...(right ? { right } : {}) },
  };
}

// The board's reads and writes other than pictures: in each vertical blank the 68000 writes words to the chips' memories, gives the Z80 four nibbles, and reads the
// chips, the inputs, the four nibbles that the Z80 gave it since the last one, and addresses at which there is nothing; and now and then it resets the Z80.
function busRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const chips = [SPRITES, SPRITES + 0x3ff0, HEIGHTS, HEIGHTS + 0x5f8, HEIGHTS + 0x600, PALETTE, PALETTE + 0xff0];
  const blanks = Array.from({ length: frames }, (_, k): Write[] => [
    ...chips.map((at): Write => [at + 2 * r(4), r(65536)]), [INPUTS + 8, r(65536) & 0xf3 | (name === 'kyustrkr' ? 0 : 0x0c)],
    ...(k % 10 === 8 ? [[LINK, 4], [LINK + 2, 1]] : k % 10 === 9 ? [[LINK, 4], [LINK + 2, 0]] : [[LINK, 0], ...[0, 1, 2, 3].map(() => [LINK + 2, r(16)]), [LINK, 0]]) as Write[],
  ]);
  const reads = [
    ...[2, 2, 2, 2, 2, 0].map((x) => LINK + x), ...chips.flatMap((at) => [at, at + 2, at + 4]), HEIGHTS + 0x608, ...[0, 2, 4, 6].map((x) => SWITCHES + x), ...[0, 2, 4].map((x) => INPUTS + x), 0x20, 0x100000,
  ];
  const audiocpu = Uint8Array.from({ length: extent(set, 'audiocpu') }, () => r(256));
  audiocpu.set(linkProgram(set.root.includes('opm') ? 'YM2151' : 'YM2610', extent(set, 'audiocpu') / 0x4000).subarray(0, 0x200));
  return { name: `the bus, ${name}`, set: name, storages: { maincpu: program([], blanks, reads), audiocpu }, frames, held: Array.from({ length: frames }, () => [0, 1].map(() => r(65536))) };
}

export const TAITO_X: BoardCheck = {
  id: 'taito-x-mame',
  machine: 'taito-x',
  files: ['taito-x/taito-x', 'x1-001/x1-001', 'taito-sound/taito-sound', 'm68000/m68000', 'z80/z80', 'ym2610/ym2610', 'ym2612/ym2612', 'y8950/y8950', 'ym3812/ym3812', 'ay38910/ay38910', 'ym2151/ym2151', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: ['DSWA', 'DSWB', 'IN0', 'IN1', 'IN2'].map((tag) => ({ tag, bits: 8 })),
  frameTicks: () => 133337,
  memory: () => [{ storage: 'board.ram', bytes: 2, cpu: ':maincpu', from: RAM, to: RAM + 0x3f7f }, { storage: 'board.sound.ram', bytes: 1, cpu: ':audiocpu', from: 0xc000, to: 0xdfbf }],
  sound: (_rate, right, _set, of) => (of === 'YM2151'
    ? { first: 2, strobe: 'fm.step', signals: [right ? 'fm.right' : 'fm.left'], mix: ([v]) => Math.trunc(Math.fround(Math.fround(v / 32768) * Math.fround(0.45)) * 32767) }
    : { first: 0, strobe: 'ym.strobe', signals: [right ? 'ym.right' : 'ym.left'], mix: ([v]) => Math.trunc((v / 32768) * 32767) }),
  runs: (all) => [
    pictureRun(all, 'twinhawk', 1, 30), pictureRun(all, 'gigandes', 2, 30), pictureRun(all, 'kyustrkr', 3, 30), pictureRun(all, 'ballbros', 4, 30),
    soundRun(all, 'twinhawk', 'YM2151', false, 11, 30), soundRun(all, 'twinhawk', 'YM2151', true, 12, 30), soundRun(all, 'gigandes', 'FM', false, 13, 30), soundRun(all, 'ballbros', 'ADPCM', true, 14, 30),
    busRun(all, 'twinhawk', 21, 30), busRun(all, 'gigandes', 22, 30), busRun(all, 'kyustrkr', 23, 30), busRun(all, 'ballbros', 24, 30),
  ],
  seen: [
    { pictures: 'b06eeedecbe9046db4eaa20afc8f27d1b2fa5fa790e2edc2183394dedf6c1dc8', memory: 'ab87d8543773847479131ef35a9c3e3e4049a6ad5be80afef03e1224c6751b49' },
    { pictures: '386e0c1b413be1a8b3534973fe45b629a56d8edf39f6973d1e38cf5c2fbd0586', memory: 'ab87d8543773847479131ef35a9c3e3e4049a6ad5be80afef03e1224c6751b49' },
    { pictures: '5c13e8699f6706a95ae72fb5004ebd2abf376bfadb5447f5ea6cb6015a717e99', memory: 'ab87d8543773847479131ef35a9c3e3e4049a6ad5be80afef03e1224c6751b49' },
    { pictures: '1bf57ca90567dc6de1f8580eb8fc8d44bfaf5ff5dd48d9311990e28e5aa3570d', memory: 'ab87d8543773847479131ef35a9c3e3e4049a6ad5be80afef03e1224c6751b49' },
    { pictures: '4845f5b0aeaf0473275506754fac525ec7a4f1d788f9cd7a0604f4a51d744cf8', memory: '934b9312ecb7192867a2db105e5613e7107c241ee8e838662e5f78c02c000c12', sound: '9a92a4a11433e243a6cec36074fcf0c50713b77e5f3798ca7f5b541802ca3726' },
    { pictures: '4845f5b0aeaf0473275506754fac525ec7a4f1d788f9cd7a0604f4a51d744cf8', memory: '934b9312ecb7192867a2db105e5613e7107c241ee8e838662e5f78c02c000c12', sound: '693b3cc758f196489ac83256a1bdf7f1b29acb958f1a56f8e983e44b3a1be0d6' },
    { pictures: '788ae0147bdf979a6575938ca2d7d4403788588f7be2010f03776c968fd1ab49', memory: '934b9312ecb7192867a2db105e5613e7107c241ee8e838662e5f78c02c000c12', sound: 'a9923e2e283a686ad8e2ee32f72c1c3cbcf66672bc958a51a3102ea4aba32c1a' },
    { pictures: '788ae0147bdf979a6575938ca2d7d4403788588f7be2010f03776c968fd1ab49', memory: '934b9312ecb7192867a2db105e5613e7107c241ee8e838662e5f78c02c000c12', sound: 'f00c85bcc60530fcf05cb8fcbd2337b7b905a47ca27e51f98954dc3f0c6788d9' },
    { pictures: '4845f5b0aeaf0473275506754fac525ec7a4f1d788f9cd7a0604f4a51d744cf8', memory: '9273fbf0cc721563c9db568b12a3f625d150e4b7719e696c6fbdef13aa1be37a' },
    { pictures: '788ae0147bdf979a6575938ca2d7d4403788588f7be2010f03776c968fd1ab49', memory: '648a3ea64025261d35a0b4e4e492fecddaf3e691b704d600cc54b1a442f9cbbc' },
    { pictures: '788ae0147bdf979a6575938ca2d7d4403788588f7be2010f03776c968fd1ab49', memory: '972c8130f37141dec8b0bdf50580d7573f5a3fb67bdeeb32cd9699edc844b5ae' },
    { pictures: '788ae0147bdf979a6575938ca2d7d4403788588f7be2010f03776c968fd1ab49', memory: '08a38ce1786e6429f4ebbedd8e42a4388c1b0b6d51799028b7366bfe9c34840b' },
  ],
};

export const taitoXMame = checkOf(TAITO_X);
