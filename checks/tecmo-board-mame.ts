// Tecmo's boards of 1986 to 1988 (machines/tecmo-board) against MAME's own driver for them, as checks/mame-board.ts compares a board:
// programs of UGM's own for the two Z80s, with pictures, colours, tones and samples from random bytes.

import { assembleZ80 } from './z80asm.ts';
import { random } from './m68k-blanks.ts';
import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import type { GameSet, Sets } from '../web/sets.ts';

const boardOf = (set: GameSet): number => Number(/BOARD = (\d)/.exec(set.root)?.[1] ?? 0);
const z80 = (source: string): Uint8Array => assembleZ80(new Map([['p.asm', source]]), 'p.asm').memory;
const bytes = (r: (below: number) => number, count: number): Uint8Array => Uint8Array.from({ length: count }, () => r(256));
const SILENT = z80('        org 0\n        di\nhere    jr here\n').slice(0, 0x2000);

// Where each board has what: the game's Z80's memories, and the sound Z80's RAM and registers.
const PLACES = [
  { ram: 0xc000, characters: 0xd000, near: 0xd800, far: 0xdc00, sprites: 0xe000, colours: 0xe800, soundRam: 0x4000, fm: 0x8000, end: 0xd000, volume: 0xe000, taken: 0xf000 },
  { ram: 0xc000, characters: 0xd000, near: 0xd800, far: 0xdc00, sprites: 0xe800, colours: 0xe000, soundRam: 0x8000, fm: 0xa000, end: 0xc400, volume: 0xc800, taken: 0xcc00 },
  { ram: 0xd000, characters: 0xc800, near: 0xc400, far: 0xc000, sprites: 0xe000, colours: 0xe800, soundRam: 0x8000, fm: 0xa000, end: 0xc400, volume: 0xc800, taken: 0xcc00 },
];

// `start` once, and `turn` at the start of every vertical blank but the first, whose interrupt may have waited, with HL at the next of the random bytes.
const program = (ram: number, start: string, turn: string): Uint8Array => z80(`
        org 0
        di
        im 1
        ld sp, ${ram + 0xffe}
        jp begin
        org 0x38
        ei
        ret
begin
${start}
        ld hl, 0x400
        ei
        halt
wait    halt
${turn}
        jp wait
`).slice(0, 0x400);

const next = (then: string): string => `        ld a, (hl)\n        inc hl\n${then}`;
const to = (address: number): string => next(`        ld (${address}), a\n`);
// 64 bytes to a random place of the `length` bytes from `at` on.
const copy = (at: number, length: number): string => `
${next(`        and ${(length - 1) >> 8}\n        add a, ${at >> 8}\n        ld d, a\n`)}
${next('        and 0xc0\n        ld e, a\n')}
        ld bc, 64
        ldir
`;

// The picture ROMs: of the 8 x 8 pictures some are empty, some of one colour here and there, some random.
function pictures(r: (below: number) => number, count: number): Uint8Array {
  const out = new Uint8Array(count);
  for (let i = 0; i < count; i += 32) {
    const how = r(8), one = r(256);
    if (how >= 4) for (let k = 0; k < 32; k++) out[i + k] = how < 6 ? (r(2) ? one : 0) : r(256);
  }
  return out;
}

// The picture: all is black until the colours come, a part in each vertical blank; the other memories are filled from the ROM first. In each vertical blank
// the program writes the scroll registers, now and then turns the picture around, and copies 64 bytes to each of the memories.
function pictureRun(all: Sets, name: string, seed: number): BoardRun {
  const set = setOf(all, name);
  const p = PLACES[boardOf(set)];
  const r = random(seed);
  const maincpu = bytes(r, extent(set, 'maincpu'));
  const fill = (at: number, length: number): string => `        ld hl, ${0x400 + r(0x8000)}\n        ld de, ${at}\n        ld bc, ${length}\n        ldir\n`;
  const start = `        ld hl, ${p.colours}
        ld de, ${p.colours + 1}
        ld bc, 0x7ff
        ld (hl), 0
        ldir
` + fill(p.characters, 0x800) + fill(p.near, 0x400) + fill(p.far, 0x400) + fill(p.sprites, 0x800);
  const turn = [0, 1, 2, 3, 4, 5].map((k) => to(0xf800 + k)).join('') + next('        rrca\n        rrca\n        and 1\n        ld (0xf807), a\n')
    + [[p.colours, 0x800], [p.sprites, 0x800], [p.characters, 0x800], [p.near, 0x400], [p.far, 0x400]].map(([at, length]) => copy(at, length)).join('');
  maincpu.set(program(p.ram, start, turn), 0);
  const roms = Object.fromEntries(['characters', 'sprites', 'near_tiles', 'far_tiles'].map((x) => [x, pictures(r, extent(set, x))]));
  return { name: `pictures, ${name}`, set: name, frames: 110, held: [], storages: { maincpu, soundcpu: SILENT, ...roms } };
}

// The bus: in each vertical blank the program reads the registers, chooses a bank and reads it, writes and reads each memory, and gives the
// sound Z80 two orders at once. That one, which notices only the second, keeps it, and counts its NMIs, and 40 interrupts of its FM chip's timer.
function busRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const set = setOf(all, name);
  const p = PLACES[boardOf(set)];
  const r = random(seed);
  const keep = '        ld (de), a\n        inc de\n';
  const maincpu = bytes(r, extent(set, 'maincpu'));
  maincpu.set(program(p.ram, `        ld de, ${p.ram + 0x100}\n`, `
${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 15].map((k) => `        ld a, (${0xf800 + k})\n${keep}`).join('')}
${to(0xf808)}        ld a, (${0xf000 + r(0x800)})\n${keep}
${[p.characters + r(0x800), p.near + r(0x400), p.far + r(0x400), p.sprites + r(0x800), p.colours + r(0x800)].map((at) => `${to(at)}        ld a, (${at ^ 1})\n${keep}        ld a, (${at})\n${keep}`).join('')}
${to(0xf806)}${to(0xf806)}
`), 0);
  const fm = (register: number, value: number): string => `        ld a, ${register}\n        ld (${p.fm}), a\n        nop\n        nop\n        nop\n        ld a, ${value}\n        ld (${p.fm + 1}), a\n        ld b, 20\n        djnz $\n`;
  const soundcpu = z80(`
        org 0
        di
        im 1
        ld sp, ${p.soundRam + 0x7fe}
        ld hl, ${p.soundRam + 0x100}
        jp begin
        org 0x38
        push af
        push bc
        ld a, (${p.soundRam + 0x80})
        cp 40
        jr z, done
        inc a
        ld (${p.soundRam + 0x80}), a
${fm(4, 0x80)}
done    pop bc
        pop af
        ei
        ret
        org 0x66
        push af
        push bc
        ld b, 60
        djnz $
        ld a, (0xc000)
        ld (hl), a
        inc hl
        ld (${p.taken}), a
        pop bc
        pop af
        retn
begin
${fm(2, 0x40)}${fm(4, 0x01)}
        ei
here    jr here
`).slice(0, 0x2000);
  const held = Array.from({ length: frames }, (_, k) => [0, 1].map(() => (k === 0 ? 0 : r(65536) & 0xbfff))); // MAME stretches the service button's signal
  return { name: `the bus, ${name}`, set: name, storages: { maincpu, soundcpu }, frames, held };
}

const IDLE = (ram: number): Uint8Array => program(ram, '', '');

// The runs of the sound begin after 26 ms of silence: MAME's recording gives one sample twice 20 ms after power-on.
const QUIET = `
        ld bc, 4019
quiet   dec bc
        ld a, b
        or c
        jr nz, quiet
        nop
        nop
`;

// The FM chip: its nine channels keyed at random with random tones, and then its rhythm instruments. The sound Z80 writes a table's
// bytes to it: each row is its a0, a value, and how many units of time to wait before the next. A unit is 360 cycles, 5 of the chip's
// samples, so that every write falls at the same point between two samples.
function musicRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const p = PLACES[boardOf(set)];
  const rows: [number, number, number][] = [];
  const write = (at: number, value: number, wait = 1): void => { rows.push([0, at, 1], [1, value, wait]); };
  write(0x01, 0x20); // let the YM3812 have its four waveforms; Rygar's YM3526 has one
  for (const o of [0, 1, 2, 3, 4, 5, 8, 9, 10, 11, 12, 13, 16, 17, 18, 19, 20, 21]) {
    write(0x20 + o, r(256)); write(0x40 + o, r(4) * 64 + r(24)); write(0x60 + o, 0x40 + r(192)); write(0x80 + o, r(256)); write(0xe0 + o, r(4));
  }
  for (let c = 0; c < 9; c++) { write(0xa0 + c, r(256)); write(0xc0 + c, r(16)); }
  while (rows.length < 0x700) {
    if (rows.length > 0x380 && r(4) === 0) write(0xbd, 0x20 | r(256), 1 + r(12));
    else write(0xb0 + r(9), r(4) === 0 ? r(32) : 0x20 | (r(6) + 1) << 2 | r(4), 1 + r(12));
  }
  const soundcpu = z80(`
        org 0
        di
${QUIET}        ld hl, 0x400
        ld d, ${p.fm >> 8}
${'        nop\n'.repeat(6)}next    ld e, (hl)
        inc hl
        ld a, (hl)
        inc hl
        ld (de), a
        ld c, (hl)
        inc hl
        ld b, (hl)
        inc hl
${'        nop\n'.repeat(6)}wait    dec bc
        ld a, b
        or c
        nop
        jr nz, wait
        jr next
`).slice(0, 0x2000);
  rows.forEach(([a0, value, wait], k) => { const n = (360 * wait - 90) / 30; soundcpu.set([a0, value, n & 0xff, n >> 8], 0x400 + 4 * k); }); // a row takes 90 + 30 n cycles
  return { name: `the FM chip, ${name}`, set: name, storages: { maincpu: IDLE(p.ram), soundcpu }, frames, held: [], sound: { rate: 55555, samples: Math.floor(55555 * frames * 0.016) } };
}

// The MSM5205: random samples at one volume, because MAME changes a volume only every 20 ms. Each is started while the last one plays or after its end, and always at the same point between two of the chip's samples.
function samplesRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const p = PLACES[boardOf(set)];
  const pages = extent(set, 'adpcm') >> 8;
  const volume = [15, 7, 4][boardOf(set)];
  const soundcpu = z80(`
        org 0
        di
${QUIET}        ld b, 20
        djnz $
        ld hl, 0x400
next    ld a, (hl)
        inc hl
        ld (${p.end}), a
        ld a, (hl)
        inc hl
        ld (${p.volume}), a
        ld a, (hl)
        inc hl
        ld (0xc000), a
        ld b, 28
        djnz $
        nop
        nop
        nop
        nop
        ld b, (hl)
        inc hl
long    ld de, 1107
wait    dec de
        ld a, d
        or e
        jr nz, wait
        djnz long
        jr next
`).slice(0, 0x2000);
  for (let k = 0; k < 64; k++) {
    const start = k % 8 === 5 ? pages - 1 : r(pages);
    soundcpu.set([k % 8 === 5 ? 255 : start + r(2), volume, start, 2 + r(12)], 0x400 + 4 * k);
  }
  return {
    name: `the MSM5205, ${name}`, set: name, storages: { maincpu: IDLE(p.ram), soundcpu, adpcm: bytes(r, extent(set, 'adpcm')) }, frames, held: [],
    sound: { rate: 400000, samples: Math.floor(400000 * frames * 0.016) },
  };
}

const NAMES = ['rygar', 'gemini', 'silkworm'];

export const TECMO_BOARD: BoardCheck = {
  id: 'tecmo-board-mame',
  machine: 'tecmo-board',
  files: ['tecmo-board/tecmo-board', 'z80/z80', 'ym3812/ym3812', 'msm5205/msm5205', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: [...['JOY1', 'BUTTONS1', 'JOY2', 'BUTTONS2', 'SYS_0', 'SYS_1', 'SYS_2', 'SYS_3'].map((tag) => ({ tag, bits: 4 })), { tag: 'DSWA', bits: 8 }, { tag: 'DSWB', bits: 8 }],
  frameTicks: (root) => 264 * (root === 'tecmo' ? 384 : 512),
  memory: (set) => {
    const p = PLACES[boardOf(set)];
    return [{ storage: 'ram', bytes: 1, cpu: ':maincpu', from: p.ram, to: p.ram + 0xfef }, { storage: 'sound_ram', bytes: 1, cpu: ':soundcpu', from: p.soundRam, to: p.soundRam + 0x7ef }];
  },
  sound: (rate) => (rate === 400000
    ? { first: 2, strobe: 'voice.clock', signals: ['voice.level', 'loud'], mix: ([v, volume]) => Math.trunc(Math.fround(Math.fround(v / 4096) * Math.fround(0.5 * Math.fround((volume & 15) / 15))) * 32767) }
    : { first: 1, strobe: 'strobe', signals: ['fm.level'], mix: ([v]) => Math.trunc((v / 32768) * 32767) }),
  runs: (all) => [
    ...NAMES.map((name, k) => pictureRun(all, name, 81 + k)), ...NAMES.map((name, k) => busRun(all, name, 91 + k, 60)), ...NAMES.slice(0, 2).map((name, k) => musicRun(all, name, 101 + k, 60)),
    ...NAMES.map((name, k) => samplesRun(all, name, 111 + k, 40)),
  ],
  seen: [
    { pictures: 'd58f957152a01acdc3bd1339e925b000ca9ed0d00a16cede6efb5b3ffd240517', memory: 'c8f733bfedbe68e83cd7b1a429ab3b91aa2603d5772ed5754163903795e07a9d' },
    { pictures: '857121c70f55ff3e9cbe3eddad18df67917b5ae5545922211d2a75f8cf75f2d4', memory: 'c8f733bfedbe68e83cd7b1a429ab3b91aa2603d5772ed5754163903795e07a9d' },
    { pictures: '79d32ad8d8aca95389ecfc2619836dc444b09ea9911977901bd454aab298c25f', memory: 'c8f733bfedbe68e83cd7b1a429ab3b91aa2603d5772ed5754163903795e07a9d' },
    { pictures: '9d7fff07db9003d741aa36c2c4b7095e2697ca9f3bc900f29475a38f54217bf6', memory: '770d2291f1749c12e72980b2fb69ad7b46a76d094acf6964cee1c3214bbff85a' },
    { pictures: '9d7fff07db9003d741aa36c2c4b7095e2697ca9f3bc900f29475a38f54217bf6', memory: 'b08badfe60f6c64d12c04b97c5de91a3bdc8f5211784c69aa7e6d358a270604b' },
    { pictures: '9d7fff07db9003d741aa36c2c4b7095e2697ca9f3bc900f29475a38f54217bf6', memory: '2164c3dd79fd2d2896de726c2a53afd887e1056464e1e1901a4aa04395fe7c9c' },
    { pictures: '9d7fff07db9003d741aa36c2c4b7095e2697ca9f3bc900f29475a38f54217bf6', memory: 'c8f733bfedbe68e83cd7b1a429ab3b91aa2603d5772ed5754163903795e07a9d', sound: 'ada8a2c4d942b8c276114a52d1708f7b1056c59dad040037ee15bec8b7a3c8b0' },
    { pictures: '9d7fff07db9003d741aa36c2c4b7095e2697ca9f3bc900f29475a38f54217bf6', memory: 'c8f733bfedbe68e83cd7b1a429ab3b91aa2603d5772ed5754163903795e07a9d', sound: '46de60b9b8b25a748545f465a06c34915d445963977c2069d38ebabc2114d9ac' },
    { pictures: 'cd70213f27e94268ef20d507d89e623def8b6baf5991674f8ef6ec6b4607320f', memory: 'c8f733bfedbe68e83cd7b1a429ab3b91aa2603d5772ed5754163903795e07a9d', sound: 'e3e4b3938994afbeaad58e47e5662d597ce8824ac4f301d0a921c58969736d07' },
    { pictures: 'cd70213f27e94268ef20d507d89e623def8b6baf5991674f8ef6ec6b4607320f', memory: 'c8f733bfedbe68e83cd7b1a429ab3b91aa2603d5772ed5754163903795e07a9d', sound: '6bb1f3d83d5b7c294f17b4d3a99339439b8dc5e52370356db8464eeacc50af3e' },
    { pictures: 'cd70213f27e94268ef20d507d89e623def8b6baf5991674f8ef6ec6b4607320f', memory: 'c8f733bfedbe68e83cd7b1a429ab3b91aa2603d5772ed5754163903795e07a9d', sound: 'f2c9c32d601c49cd8886dadee5f0fe5b51ec921ee826301e38772adb077fb225' },
  ],
};

export const tecmoBoardMame = checkOf(TECMO_BOARD);
