// SNK's boards of 1988 and 1989 (machines/snk68) against MAME's own driver for them, as checks/mame-board.ts compares a board: programs of UGM's own
// for the 68000 and the Z80, with pictures, colours, tones and samples that UGM makes.

import { abs, imm, type Asm68k } from './asm68k.ts';
import { blanksProgram, random, type Words, type Write } from './m68k-blanks.ts';
import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import { assembleZ80 } from './z80asm.ts';
import { CONTROL, type GameSet, type Sets } from '../web/sets.ts';

const RAM = 0x40000;
const boardOf = (set: GameSet): number => Number(/BOARD = (\d)/.exec(set.root)![1]);
const placesOf = (set: GameSet) => (boardOf(set) === 2 ? { characters: 0x200000, sprites: 0x100000 } : { characters: 0x100000, sprites: 0x200000 });
const z80 = (source: string): Uint8Array => assembleZ80(new Map([['p.asm', source]]), 'p.asm').memory;
const SILENT = z80('        org 0\n        di\nhere    jr here\n').slice(0, 0x400);
const BLACK: Words = { at: 0x400000, words: Array.from({ length: 2048 }, () => 0) }; // MAME's colours before a program writes them are its own
const program = (first: Words[], blanks: Write[][], reads?: number[], code: (a: Asm68k) => void = () => {}): Uint8Array =>
  blanksProgram({ ram: RAM, stack: RAM + 0x3ff0, level: 1 }, [BLACK, ...first], blanks, reads, { code, data: () => {} });
const IDLE = program([], []);

// Pictures of `size` bytes, half of them in each half of the ROM: some empty, some with some of the colours' bits here and there, some random.
function pictures(r: (below: number) => number, count: number, size: number): Uint8Array {
  const out = new Uint8Array(count);
  const part = size / 2;
  for (let i = 0; i < count / 2; i += part) {
    const how = r(8), one = r(256);
    if (how >= 3) for (let k = 0; k < part; k++) for (const at of [i + k, count / 2 + i + k]) out[at] = how < 5 ? (r(2) ? one : 0) : r(256);
  }
  return out;
}

// The picture: the program fills the memories of the sprites and of the characters while all is black, writes the colours in the first vertical blanks, and in
// each vertical blank places some columns of sprites anew, changes some pictures and characters, and turns the picture and
// the sprites' flip, whose way at power-on is in MAME by chance.
function pictureRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const p = placesOf(set);
  const words = (count: number): number[] => Array.from({ length: count }, () => r(65536));
  const colours = words(2048);
  colours[0] = 0; // MAME guesses what another does
  const blanks = Array.from({ length: frames }, (_, k): Write[] => {
    if (k < 1) return [[RAM + 8, 0]];
    if (k <= 4) return colours.slice(512 * (k - 1), 512 * k).map((c, i): Write => [0x400000 + 2 * (512 * (k - 1) + i), c]);
    return [
      ...Array.from({ length: 20 }, (): Write[] => { const at = p.sprites + 0x80 * r(32) + 4 * (1 + r(3)); return [[at, r(65536)], [at + 2, r(65536)]]; }).flat(),
      ...Array.from({ length: 60 }, (): Write => [p.sprites + 0x1000 + 2 * r(0x1800), r(65536)]),
      ...Array.from({ length: 40 }, (): Write => [p.characters + 2 * r(0x800), r(65536)]),
      ...Array.from({ length: 20 }, (): Write => [0x400000 + 2 * (1 + r(2047)), r(65536)]),
      [0xc0000, r(256)],
    ];
  });
  const first = [{ at: 0xc0000, words: [0] }, { at: p.sprites, words: words(0x4000) }, { at: p.characters, words: words(0x800) }];
  const storages = { maincpu: program(first, blanks), soundcpu: SILENT, characters: pictures(r, extent(set, 'characters'), 32), sprites: pictures(r, extent(set, 'sprites'), 128) };
  return { name: `pictures, ${name}`, set: name, storages, frames, held: [] };
}

// The bus: in each vertical blank the 68000 writes words to every memory and to the port of the answer that the games check for, gives the Z80 an order, and reads
// all of them and the controls. The Z80 keeps each order, with what it reads where nothing is, and answers it when the 68000 has read the answer to
// the one before.
function busRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const p = placesOf(set);
  const memories = [0x400000, p.characters, p.characters + 0x1000, p.sprites, p.sprites + 0x5000];
  const some = memories.flatMap((at) => [at + 4 * r(0x200), at + 4 * r(0x200) + 2]);
  const blanks = Array.from({ length: frames }, (): Write[] => [
    ...some.map((at): Write => [at, r(65536)]), ...(boardOf(set) === 2 ? [[0x80006, r(2) ? 7 : r(65536)] as Write] : []), [0x80000, r(65536)],
  ]);
  const reads = [
    ...some, 0x80000, 0xc0000, 0xf0000, 0xf0008, 0x5ffffe, ...(boardOf(set) === 2 ? [0x80002, 0x80004, 0xc8000, 0xd0000, 0xf8000, 0x300000, 0x300402, 0x33fffe] : []),
  ];
  const maincpu = new Uint8Array(extent(set, 'maincpu'));
  maincpu.set(program([], blanks, reads, (a) => { memories.forEach((at, k) => a.move('b', imm(0x31 * k + 7), abs(at + 0x20)).move('b', imm(0x53 * k + 9), abs(at + 0x23))); }));
  for (let i = 0x40000; i < maincpu.length; i++) maincpu[i] = r(256);
  const soundcpu = z80(`
        org 0
        di
        im 1
        ld sp, 0xf7fe
        ld hl, 0xf100
        jp begin
        org 0x38
        push af
        push bc
        ld a, (0xf080)
        cp 40
        jr z, done
        inc a
        ld (0xf080), a
${fm(4, 0x80)}
done    pop bc
        pop af
        ei
        ret
        org 0x66
        push af
        ld a, (0xf800)
        ld (hl), a
        inc hl
        xor 0x5a
        push bc
        ld bc, 1000
late    dec bc
        inc b
        djnz late
        pop bc
        ld (0xf800), a
        in a, (0x00)
        and 0xe0
        ld (0xf0f0), a
        pop af
        retn
begin
${fm(2, 0x40)}${fm(4, 0x01)}
        ei
here    jr here
`).slice(0, 0x400);
  const turns = set.data.map((i) => all.data[i]).find(([storage]) => storage === 'turns')![1];
  const turning = [0, 0];
  for (let k = 0; k < 48; k += 12) for (const w of turns.slice(k, k + 2)) if ((w & CONTROL.none) === 0) turning[(w >> 4) & 1] |= 1 << (w & 15);
  const held = Array.from({ length: frames }, (_, k) => [0, 1].map((n) => (k === 0 ? 0 : r(65536) & 0xbfff & ~turning[n]))); // MAME stretches the service button's signal
  return { name: `the bus, ${name}`, set: name, storages: { maincpu, soundcpu }, frames, held };
}
function fm(register: number, value: number): string {
  return `        ld a, ${register}\n        out (0x00), a\n        nop\n        nop\n        nop\n        ld a, ${value}\n        out (0x20), a\n        ld b, 20\n        djnz $\n`;
}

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

// The FM chip: its nine channels keyed at random with random tones, and then its rhythm instruments. Each row of a table is the port, a value, and how many
// units of time to wait before the next: 360 cycles, 5 of the chip's samples, so that every write falls at the same point between two samples.
function musicRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const rows: [number, number, number][] = [];
  const write = (at: number, value: number, wait = 1): void => { rows.push([0x00, at, 1], [0x20, value, wait]); };
  write(0x01, 0x20);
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
${'        nop\n'.repeat(6)}next    ld c, (hl)
        inc hl
        ld a, (hl)
        inc hl
        out (c), a
        ld e, (hl)
        inc hl
        ld d, (hl)
        inc hl
        ld a, (hl)
        nop
        nop
        nop
wait    dec de
        ld a, d
        or e
        nop
        jr nz, wait
        jr next
`).slice(0, 0x2000);
  rows.forEach(([port, value, wait], k) => { const n = (360 * wait - 90) / 30; soundcpu.set([port, value, n & 0xff, n >> 8], 0x400 + 4 * k); }); // a row takes 90 + 30 n cycles
  return { name: `the YM3812, ${name}`, set: name, storages: { maincpu: IDLE, soundcpu }, frames, held: [], sound: { rate: 55555, samples: Math.floor(55555 * frames * 0.016) } };
}

// The uPD7759: samples of random blocks of every kind, and one more than there are, each after a reset, which ends the one before in its midst or finds it at its
// end, and always at the same point between two of MAME's samples, of which there is one in 25 of the Z80's cycles.
function samplesRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const samples = Uint8Array.from({ length: extent(setOf(all, name), 'samples') }, () => r(256));
  const LAST = 23;
  samples[0] = LAST;
  let at = 0x40;
  for (let n = 0; n <= LAST; n++) {
    samples.set([at >> 9, (at >> 1) & 255], 5 + 2 * n);
    at++;
    for (let blocks = 1 + r(6); blocks > 0; blocks--) {
      const kind = r(5), rate = 5 + r(9); // MAME plays a byte's second nibble late where the rate is higher than with 5
      if (kind === 0) samples[at++] = 1 + r(4);
      else if (kind === 1) samples[at++] = 0xc0 | r(4);
      if (kind === 2) { samples[at] = 0x40 | rate; at += 129; } else { const nibbles = r(256); samples.set([0x80 | rate, nibbles], at); at += 2 + (nibbles >> 1) + 1; }
    }
    samples[at++] = 0;
    at += at & 1;
  }
  const soundcpu = z80(`
        org 0
        di
${QUIET}        ld hl, 0x400
        nop
        nop
next    xor a
        out (0x80), a
        ld a, 0x80
        out (0x80), a
        ld a, (hl)
        inc hl
        out (0x40), a
        ld e, (hl)
        inc hl
        ld d, (hl)
        inc hl
        inc ix
wait    dec de
        ld a, d
        or e
${'        nop\n'.repeat(6)}        jr nz, wait
        jr next
`).slice(0, 0x1000);
  for (let k = 0; k < 256; k++) { const wait = 200 + r(3000); soundcpu.set([k % 16 === 9 ? LAST + 1 + r(200) : r(LAST + 1), wait & 0xff, wait >> 8], 0x400 + 3 * k); } // a row takes 100 + 50 n cycles
  return { name: `the uPD7759, ${name}`, set: name, storages: { maincpu: IDLE, soundcpu, samples }, frames, held: [], sound: { rate: 160000, samples: Math.floor(160000 * frames * 0.016) } };
}

export const SNK68: BoardCheck = {
  id: 'snk68-mame',
  machine: 'snk68',
  files: ['snk68/snk68', 'm68000/m68000', 'z80/z80', 'ym3812/ym3812', 'upd7759/upd7759', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: [...['P1', 'P2', 'SYSTEM'].map((tag) => ({ tag, bits: 8 })), ...['DSW1', 'DSW2'].map((tag) => ({ tag, bits: 8, from: 8 })), ...['ROT1', 'ROT2'].map((tag) => ({ tag, bits: 4 }))],
  frameTicks: () => 264 * 576,
  memory: () => [{ storage: 'ram', bytes: 2, cpu: ':maincpu', from: RAM, to: RAM + 0x3eff }, { storage: 'sound_ram', bytes: 1, cpu: ':soundcpu', from: 0xf000, to: 0xf7ef }],
  sound: (rate) => (rate === 160000
    ? { first: 0, strobe: 'voice.strobe', signals: ['voice.level'], mix: ([v]) => Math.trunc(Math.max(-1, Math.min(1, ((v << 16) >> 16) / 512)) * 32767) }
    : { first: 1, strobe: 'strobe', signals: ['fm.level'], mix: ([v]) => Math.trunc((v / 32768) * 32767) }),
  runs: (all) => [
    ...['pow', 'streetsm', 'ikari3', 'searchar'].map((name, k) => pictureRun(all, name, 1 + k, 40)), ...['powj', 'streetsm', 'streetsm1', 'ikari3u', 'searcharj'].map((name, k) => busRun(all, name, 11 + k, 40)),
    musicRun(all, 'ikari3', 21, 60), samplesRun(all, 'pow', 22, 60), samplesRun(all, 'searchar', 23, 60),
  ],
  seen: [
    { pictures: '698a458fa2406352c9ebb606cc0ad015a2b3e1e9958ad738acd357871d4a9ce5', memory: 'd24ca948be508fd7e013f73f6243c0466bda051f9ce68fff358631109f2cabfb' },
    { pictures: 'd008f21612cfc2c33ab8a76320f3d1a3c0ea09ba292157f89b3888ff22f8e442', memory: 'd24ca948be508fd7e013f73f6243c0466bda051f9ce68fff358631109f2cabfb' },
    { pictures: '5e6bcf8ddb6cbbf31f4574d46de2ced99e27fbc1d313fdb307a2ef9f1aff7da1', memory: 'd24ca948be508fd7e013f73f6243c0466bda051f9ce68fff358631109f2cabfb' },
    { pictures: '2158839a51234872754d247fa5bc247cfb7792141648645784eb8666970032b3', memory: 'd24ca948be508fd7e013f73f6243c0466bda051f9ce68fff358631109f2cabfb' },
    { pictures: 'cd70213f27e94268ef20d507d89e623def8b6baf5991674f8ef6ec6b4607320f', memory: '022d4aee7dc1c0a6aa4fccde40e1b50c3b9ba3e2177daf32d1c0ea9b177a4d64' },
    { pictures: 'cd70213f27e94268ef20d507d89e623def8b6baf5991674f8ef6ec6b4607320f', memory: '3d70298fd52da32a6786104909d35d2d94471d6ab81f0e19168d20c07858d7ff' },
    { pictures: 'c8859d068ce036c83bb90e0d513e9010f24debe0b32dacfb260cdec2210efa9d', memory: '1e871f8dae7e20644c15b841b3aeefc6cb52cc526ed8bc8b5787d9452323513e' },
    { pictures: 'cb8d90e44e5132546dbe76cbbef88f23f2f1963ba361ac4c59a67d0534d44956', memory: 'e4e5e8a5e937a2dd38e67e4dcbe3c8a4b5cbb73b5ab64d2574d59a03df31af2c' },
    { pictures: '6bf8dd023babaf3d2fd5d085f29f885c60ba50fa72dd829b9b475f848130cbf6', memory: 'db5d944719f75db0d2c36a866873f67f4a71d33bc7a1a51c222a1c225827928d' },
    { pictures: '9d7fff07db9003d741aa36c2c4b7095e2697ca9f3bc900f29475a38f54217bf6', memory: 'ec41b8dcd69d216ddcb266d02a5c29fbb63d5c6133d7043e26ff26022707f3bd', sound: 'a8c60f1fa35f28bca8b9272120aade9fb0e9f1581abaf1aa6eaf7b0f6faf804a' },
    { pictures: '9d7fff07db9003d741aa36c2c4b7095e2697ca9f3bc900f29475a38f54217bf6', memory: 'ec41b8dcd69d216ddcb266d02a5c29fbb63d5c6133d7043e26ff26022707f3bd', sound: 'd089e32c73a8bc1438fc7b1001543b5a6a1597c4c35c0460cb9d14b918560878' },
    { pictures: '9d7fff07db9003d741aa36c2c4b7095e2697ca9f3bc900f29475a38f54217bf6', memory: 'ec41b8dcd69d216ddcb266d02a5c29fbb63d5c6133d7043e26ff26022707f3bd', sound: '3197b876fda7944d30b30a532a8022508653b70df543a4d78caec693b3cb2b63' },
  ],
};

export const snk68Mame = checkOf(SNK68);
