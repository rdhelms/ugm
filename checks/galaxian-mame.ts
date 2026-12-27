// The Galaxian boards (machines/galaxian-board) against MAME's own driver for them, as checks/mame-board.ts compares a
// board: programs of UGM's own for the Z80s, with tiles, tables and colours that UGM makes.
//
// The programs change the video state only in the vertical blank. The sound is not compared: MAME computes these boards'
// analogue circuits in floating-point numbers (about.json).

import { assembleZ80 } from './z80asm.ts';
import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import type { GameSet, Sets } from '../web/sets.ts';

// xorshift32, so that every host makes the same numbers.
function random(seed: number): (below: number) => number {
  let x = seed >>> 0 || 1;
  return (below) => {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    return x % below;
  };
}

const z80 = (source: string): Uint8Array => assembleZ80(new Map([['p.asm', source]]), 'p.asm').memory.slice(0, 0x8000);
const hex = (n: number): string => `0x${n.toString(16)}`;

// Where a set's board has its things, out of its storage `logic` (galaxian.ugm).
type Places = { logic: number[]; at: (kind: number) => number; output: (f: number) => number | null };
function placesOf(all: Sets, set: string): Places {
  const logic = all.data[setOf(all, set).data.find((i) => all.data[i][0] === 'logic')!][1];
  const at = (kind: number): number => 2048 * logic.slice(0, 32).indexOf(kind);
  const output = (f: number): number | null => { // the address whose write sets a function of the latches'
    const n = logic.slice(32, 56).indexOf(f);
    if (n < 0) return null;
    const latch = n >> 3;
    return (at(6 + latch) >= 0 ? at(6 + latch) : at(9)) + ((n & 7) << logic[56]);
  };
  return { logic, at, output };
}
// A read here keeps the watchdog, which the board does not describe, from resetting MAME's: the page of the pitch, or the one after the latch's.
const watchdog = (p: Places): string => hex(p.at(10) >= 0 ? p.at(10) : p.at(14) >= 0 ? 0x8800 : p.at(9) + 0x800);
const ramOf = (p: Places): number => (p.at(3) >= 0 ? p.at(3) : p.at(2));
// Register a of PPI k, on Konami's boards; where one page has both PPIs, bit 8 + k of the address chooses it.
const hasPpis = (p: Places): boolean => p.at(11) >= 0 || p.at(13) >= 0 || p.at(14) >= 0;
const ppiOf = (p: Places, k: number, a: number): string => hex((p.at(11) >= 0 ? p.at(11 + k) : p.at(13) >= 0 ? p.at(13) + (0x100 << k) : p.at(14) + (0x2000 >> k)) + (a << p.logic[57]));
// The sound Z80's RAM and the first AY-3-8910's ports, and a program of it as its ROMs hold it: Frogger's board crosses the wires of the bits 0 and 1 of the first 2 KiB.
const frogger = (set: GameSet): boolean => set.root.includes('FROGGER = 1');
const soundPlaces = (set: GameSet): { ram: number; choose: string; data: string } => (frogger(set) ? { ram: 0x4000, choose: '0x80', data: '0x40' } : { ram: 0x8000, choose: '0x40', data: '0x80' });
const inRoms = (set: GameSet, program: Uint8Array): Uint8Array => (frogger(set) ? program.map((b, i) => (i < 0x800 ? (b & 0xfc) | ((b & 1) << 1) | ((b >> 1) & 1) : b)) : program);

// Fills the tile RAM, enables the interrupt, and in each vertical blank writes the next bytes at the next addresses, up to
// an address of 0, and copies 128 bytes from the next place of a pool to the object RAM. The writes come first, since MAME counts
// the stars' turns wrongly when they are enabled past line 255. The stars are off in the pictures in which they
// come to another state of their blinking, which MAME draws all in the new one. Every way through the program from one HALT to
// the next takes a multiple of 4 cycles, and the way to the first such that the interrupt never comes in the last cycle of a
// HALT's 4, where MAME's Z80 takes it at once and machines/z80 after 4 more.
function pictureRun(all: Sets, set: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const p = placesOf(all, set);
  const s = setOf(all, set);
  const rom = new Uint8Array(extent(s, 'maincpu'));
  const code = z80(`
        org 0
        ld sp, ${hex(ramOf(p) + 0x3f0)}
        ld hl, 0x100
        ld de, ${hex(p.at(4))}
        ld bc, 0x400
        ldir
        ld hl, 0x900
${'        ld a, 1\n'.repeat(4)}        ld (${hex(p.output(1)!)}), a
wait    halt
        jr wait
        org 0x66
        ld a, (${watchdog(p)})
        xor a
        ld (${hex(p.output(1)!)}), a
next    ld e, (hl)
        inc hl
        ld d, (hl)
        inc hl
        ld a, d
        or e
        jr z, done
        ld a, (hl)
        ld a, (hl)
        inc hl
        ld (de), a
        jr next
done    ld e, (hl)
        inc hl
        ld d, (hl)
        inc hl
        push hl
        ex de, hl
        ld de, ${hex(p.at(5))}
        ld bc, 128
        ldir
        pop hl
        ld a, (${watchdog(p)})
        ld a, 1
        ld (${hex(p.output(1)!)}), a
        ret
`);
  rom.set(code.subarray(0, 0x100));
  for (let i = 0; i < 0x400; i++) rom[0x100 + i] = r(3) === 0 ? 0 : r(256);
  for (let i = 0; i < 0x400; i++) rom[0x500 + i] = i % 4 === 1 && r(4) === 0 ? 200 : r(256);
  const gfx = new Uint8Array(extent(s, 'gfx1'));
  const plane = gfx.length / 2;
  for (let t = 0; t < plane / 8; t++) { // tile 0 empty, and of the others half in part
    const how = t === 0 ? 0 : r(2) + 1;
    for (const from of [8 * t, plane + 8 * t]) for (let k = 0; k < 8; k++) gfx[from + k] = how === 0 ? 0 : how === 1 ? r(256) & r(256) : r(256);
  }
  const blink = (k: number): number => Math.floor(((k + 1) * 264 * 192) / 2554676);
  let at = 0x900;
  let stars = 0;
  for (let k = 1; k < frames; k++) {
    const write = (address: number | null, value: number) => { if (address !== null) { rom.set([address & 0xff, address >> 8, value], at); at += 3; } };
    const shine = blink(k) !== blink(k - 1) ? 0 : k === 1 || r(8) !== 0 ? 1 : 0;
    if (shine !== stars) write(p.output(2), stars = shine);
    for (let f = 3; f <= 10; f++) if (r(4) === 0) write(p.output(f), r(2));
    for (let i = 0; i < 5; i++) write(p.at(4) + r(1024), r(256));
    const from = 0x500 + 4 * r(224);
    rom.set([0, 0, from & 0xff, from >> 8], at);
    at += 4;
  }
  if (at > rom.length) throw new Error(`${set}: the program has ${at} bytes, more than the ROM's ${rom.length}`);
  return { name: `pictures, ${set}`, set, storages: { maincpu: rom, gfx1: gfx, proms: Uint8Array.from({ length: 32 }, () => r(256)), audiocpu: inRoms(s, new Uint8Array(extent(s, 'audiocpu')).fill(0xc7, 0, 1)) }, frames, held: [] };
}

// The processors' side of the board: in each vertical blank the Z80 records what it reads at an address of every 1 KiB, as
// the players' controls change. On Konami's boards it then gives the sound Z80 a byte, which that records.
function busRun(all: Sets, set: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const p = placesOf(all, set);
  const s = setOf(all, set);
  const rom = Uint8Array.from({ length: extent(s, 'maincpu') }, () => r(256));
  const ram = ramOf(p);
  const ppi = (k: number, a: number): string => ppiOf(p, k, a);
  const konami = hasPpis(p);
  const reads = Array.from({ length: 64 }, (_, i) => (i << 10) | r(1024)).filter((a) => ![2, 3].includes(p.logic[a >> 11]));
  rom.set(z80(`
        org 0
        ld sp, ${hex(ram + 0x3f0)}
        ld hl, ${hex(ram)}
        ld bc, 0x3c0
clear   ld (hl), 0
        inc hl
        dec bc
        ld a, b
        or c
        jr nz, clear
        jp start
        org 0x66
        jp blank
        org 0x80
start
${konami ? `        ld a, 0x9b
        ld (${ppi(0, 3)}), a
        ld a, 0x88
        ld (${ppi(1, 3)}), a
        ld a, 8
        ld (${ppi(1, 1)}), a
` : ''}        ld ix, 0
        ld iy, 0
        ld a, 1
        ld (${hex(p.output(1)!)}), a
wait    halt
        jr wait
blank   ld a, (${watchdog(p)})
        xor a
        ld (${hex(p.output(1)!)}), a
        ld hl, table
        ld de, ${hex(ram)}
        ld b, ${reads.length}
next    push de
        ld e, (hl)
        inc hl
        ld d, (hl)
        inc hl
        ld a, (de)
        pop de
        ld c, a
        ld a, (de)
        rlca
        add a, c
        ld (de), a
        inc de
        djnz next
${konami ? `        inc iyl
        ld a, iyl
        ld (${ppi(1, 0)}), a
        ld a, 0
        ld (${ppi(1, 1)}), a
        ld a, 8
        ld (${ppi(1, 1)}), a
` : ''}        ld a, 1
        ld (${hex(p.output(1)!)}), a
        ret
table   dw ${reads.map(hex).join(', ')}
`).subarray(0, 0x200));
  const sound = new Uint8Array(extent(s, 'audiocpu'));
  const { ram: soundRam, choose, data } = soundPlaces(s);
  sound.set(z80(`
        org 0
        di
        ld sp, ${hex(soundRam + 0x3f0)}
        ld hl, ${hex(soundRam)}
        im 1
        ei
wait    halt
        jr wait
        org 0x38
        ld a, 14
        out (${choose}), a
        in a, (${data})
        ld (hl), a
        inc hl
        ld a, 0x55
        out (0x10), a
        ld a, 2
        out (0x50), a
        ld a, h
        out (0x20), a
        ld a, l
        out (0xa0), a
        in a, (0x80)
        ld (hl), a
        inc hl
        in a, (0x20)
        ld (hl), a
        inc hl
        in a, (0xa0)
        ld (hl), a
        inc hl
        in a, (0x00)
        ld (hl), a
        inc hl
        ei
        ret
`).subarray(0, sound.length));
  return { name: `the bus, ${set}`, set, storages: { maincpu: rom, audiocpu: inRoms(s, sound) }, frames, held: Array.from({ length: frames }, () => [0, 1].map(() => r(65536))) };
}

// The sound Z80's count of its own time: it records the first AY-3-8910's port B again and again.
function countRun(all: Sets, set: string, frames: number): BoardRun {
  const sound = new Uint8Array(extent(setOf(all, set), 'audiocpu'));
  const { ram, choose, data } = soundPlaces(setOf(all, set));
  sound.set(z80(`
        org 0
        di
        ld hl, ${hex(ram)}
        ld a, 15
        out (${choose}), a
next    in a, (${data})
        ld (hl), a
        inc hl
        ld b, 23
wait    djnz wait
        ld a, h
        cp ${hex((ram >> 8) + 4)}
        jr nz, next
stop    jr stop
`).subarray(0, sound.length));
  return { name: `the sound Z80's count, ${set}`, set, storages: { maincpu: z80(`        org 0\nstop    ld a, (${watchdog(placesOf(all, set))})\n        jr stop\n`).slice(0, extent(setOf(all, set), 'maincpu')), audiocpu: inRoms(setOf(all, set), sound) }, frames, held: [] };
}

// The check chip of The End and Scramble: gives it every three nibbles in turn, and its lowest bit once more through the PPI's
// control word, and records for each first two what sums up the chip's answers and what the input port shows of them.
function checkChipRun(all: Sets, set: string, frames: number): BoardRun {
  const p = placesOf(all, set);
  return { name: `the check chip, ${set}`, set, storages: { audiocpu: new Uint8Array(extent(setOf(all, set), 'audiocpu')).fill(0xc7, 0, 1), maincpu: z80(`
        org 0
        ld sp, ${hex(ramOf(p) + 0x7f0)}
        ld a, 0x9b
        ld (${ppiOf(p, 0, 3)}), a
        ld a, 0x88
        ld (${ppiOf(p, 1, 3)}), a
        ld ix, ${hex(ramOf(p))}
        ld iy, ${hex(ramOf(p) + 0x100)}
        ld bc, 0
        ld d, 0
next    ld a, (${watchdog(p)})
        ld hl, ${ppiOf(p, 1, 2)}
        ld (hl), b
        ld (hl), c
        ld (hl), d
        ld a, (hl)
        call add
        ld a, 1
        ld (${ppiOf(p, 1, 3)}), a
        ld a, (hl)
        call add
        inc d
        ld a, d
        cp 16
        jr nz, next
        ld d, 0
        inc ix
        inc iy
        inc c
        ld a, c
        cp 16
        jr nz, next
        ld c, 0
        inc b
        ld a, b
        cp 16
        jr nz, next
stop    ld a, (${watchdog(p)})
        jr stop
add     ld e, a
        ld a, (ix+0)
        rlca
        add a, e
        ld (ix+0), a
        ld a, (${ppiOf(p, 0, 2)})
        ld e, a
        ld a, (iy+0)
        rlca
        add a, e
        ld (iy+0), a
        ret
`).slice(0, extent(setOf(all, set), 'maincpu')) }, frames, held: [] };
}

const konami = (set: GameSet): boolean => set.root.startsWith('galaxian_konami');

export const GALAXIAN: BoardCheck = {
  id: 'galaxian-mame',
  machine: 'galaxian-board',
  files: ['galaxian-board/galaxian', 'z80/z80', 'cabinet/cabinet', 'i8255/i8255', 'ay38910/ay38910'].map((f) => `machines/${f}.ugm`),
  ports: ['IN0', 'IN1', 'IN2', 'IN3'].map((tag) => ({ tag, bits: 8 })),
  frameTicks: () => 264 * 192,
  memory: (set, all) => {
    const from = ramOf(placesOf(all, set.name));
    return [
      { storage: 'board.ram', bytes: 1, cpu: ':maincpu', from, to: from + (konami(set) ? 0x7ff : 0x3ff) },
      ...(konami(set) ? [{ storage: 'sound_ram', bytes: 1 as const, cpu: ':audiocpu', from: soundPlaces(set).ram, to: soundPlaces(set).ram + 0x3ff }] : []),
    ];
  },
  runs: (all) => [
    ...['galaxian', 'orbitron', 'azurian', 'pisces', 'mooncrstuu', 'eagle', 'turtles'].map((set, k) => pictureRun(all, set, k + 1, 60)),
    pictureRun(all, 'scobra', 8, 260), pictureRun(all, 'calipso', 9, 110),
    ...['galaxian', 'pisces', 'mooncrstuu', 'scobra', 'turtles'].map((set, k) => busRun(all, set, 10 + k, 40)),
    countRun(all, 'scobra', 10),
    ...['theend', 'scramble'].map((set, k) => pictureRun(all, set, 20 + k, 60)),
    ...['theend', 'scramble', 'amidars'].map((set, k) => busRun(all, set, 22 + k, 40)),
    checkChipRun(all, 'scramble', 30),
    ...['frogger', 'froggert'].map((set, k) => pictureRun(all, set, 26 + k, 60)),
    ...['frogger', 'froggert'].map((set, k) => busRun(all, set, 28 + k, 40)),
    countRun(all, 'frogger', 10),
  ],
  seen: [
    { pictures: '8dc6dfd52f226876a00c41c6bf3d3bb915dac75c956e20159fd945c1cc5332f0', memory: 'ce2c4925ee414949eeeb70d89e5b7f517b40e24d2c9a5b92110122f1cdf4034f' },
    { pictures: '440066c89b3575c5ed6ad2b6d60234e6c148be34a66bfea90d8f6963480ba574', memory: '46523c59693e74b219d80d3e8df346375d86a03ab324e0ed0ba6b0a453025e85' },
    { pictures: '9e8a5487eebce2d11531febe3222043a192e67c00c59c471b7977f0f20424f85', memory: 'ef037b6af927676d68d49b023c8bb1addd1aedc4930a6b6d98a91dd20a857dc6' },
    { pictures: '18c246863e5c79b061ed768c8c776e0506239fded2da1d1099c36a3c59beb9a8', memory: '2be7b8d9c318b5f66cf86b51f2fc1a844f3c6f44ff5071baa5e91c0e1c82bbe3' },
    { pictures: 'd65cf4be2c72df66a5af748db89639abd4e48d778cbe786c3bb789dea5cf2496', memory: 'c652977adf54cac051d581dd4ed0434169fa3dff991a4e82c2b413a3345c1527' },
    { pictures: '1c741dcc38de54ea6f0e0fbff4505452ad0228c27e4ae2ffb902daec4f7230ff', memory: '7cb9647b451a87a68dfd170086ad0d82438278efc8d1400a79e56417387999d4' },
    { pictures: '3fb733fb6d4e9700c4390a20ed6eee1a0c9ebf4f70b184798f92736f90185a33', memory: '13efbc11f71942ed9ff7ce185cd552eb169e64923cabf371e83aec99cf799437' },
    { pictures: '4ed538bf7d767fd6e3b57218764c1d78013dc560147d91e07d18ce64a3dcf0e2', memory: '65a737d3fccb9f8789a99d93817fda062cab334f701cff95721bb4a224108f76' },
    { pictures: '1c743ac5fefb7b718cf9193224440db91f886e5a6ed5b9a89ddf452b2447109c', memory: 'f75d5d1973054390d265d39bd5602d179886f21e3eaff2c03b1af2f2e0bff915' },
    { pictures: '64a66df5b61351caf40bbe1c7beb9bfd091d9966f26038a5543be90ad2640676', memory: '0095c84ab65663d36e009e02a894d1cc780eb71e72f053a7d0501de875ec2707' },
    { pictures: '64a66df5b61351caf40bbe1c7beb9bfd091d9966f26038a5543be90ad2640676', memory: '845d21ced366f93908b3a0a88d835ee16ae5682d6d0ba92dd012794afb91720e' },
    { pictures: '64a66df5b61351caf40bbe1c7beb9bfd091d9966f26038a5543be90ad2640676', memory: 'cc0b10d28704462a49cfde8ee836cf8314d7aeacf359b11c28db39f86da4e41d' },
    { pictures: '64a66df5b61351caf40bbe1c7beb9bfd091d9966f26038a5543be90ad2640676', memory: '10c15f7be1520ab4c403d4d6380eff85ef72bbf5324e8cd9746c7d565b32415b' },
    { pictures: '64a66df5b61351caf40bbe1c7beb9bfd091d9966f26038a5543be90ad2640676', memory: '20e453dcb843d145c3c8a180f681381312a7a6e737686a41f3c66229d9dfb01a' },
    { pictures: '6171b571f4e158b5ce3dab0e9c565caea7d77906b0dfe0b782c744a741b6c596', memory: '9c9bdafa8b6ff39a4dcfb64a20151c738a3bee56a049f8053da81cb2383b3715' },
    { pictures: '488de8c2332873f846244ec8156f1ef8436514d1ce1462fab57e177ca5f98815', memory: '9153de333762f138208f0027db8acb14e1b024bb9ae3c237bb5c55658b1ab94c' },
    { pictures: 'a6d27f27671c5298fa3cefd24523a5bfb646715e8652373379e40d50cb24f13b', memory: '33f4e27cdb3832c96ddefaec79f3fd31776aba007c6bd719c21e77b2d92bede2' },
    { pictures: '64a66df5b61351caf40bbe1c7beb9bfd091d9966f26038a5543be90ad2640676', memory: '7829cf86e7700adddaad067c52f4b6e6a5590722afd8eee711f2c03ee429ca1e' },
    { pictures: '64a66df5b61351caf40bbe1c7beb9bfd091d9966f26038a5543be90ad2640676', memory: 'd8a15c6b2ef488f3ea7d6ac8ba1a6eb97aaaee155364cae92d5b2eefe9edf301' },
    { pictures: '64a66df5b61351caf40bbe1c7beb9bfd091d9966f26038a5543be90ad2640676', memory: '4f474dfa01f781824a92744ff2aeb96a5c189e184b735f85f67446173108236c' },
    { pictures: '2b13ad472815b2317c55b6cd9070a9343919c7443f4312c0c95b53011f3fd7e8', memory: '61fead5f7cab8b4712d62a8b42232f562a45da4a0c3eefcde7f7c68831f8965d' },
    { pictures: '734e5b365557de35f36fad2ea09c06c01900bb8ce6ab26504700ae93e13a4c65', memory: '8c005651a5e1088fe3d6650f7deef6271fba7013a65c096f924d03d5d738f9ea' },
    { pictures: '52d9fd8efe07561d785fef073a8bfbc6371de8cc9dc1e548a3477ca811f368e1', memory: 'ef1d63292db60d3aef6762ebabc8da90d372a83df323c15828b21774180a6314' },
    { pictures: '0833415def6cc390b3ba0017819f065ac8bdd261a008945ccfc551f624a49e6e', memory: '7d0ae655a81bd3c640f3b08546b3cc64e89984a182ee5eeb298460eba5e5ad29' },
    { pictures: '0833415def6cc390b3ba0017819f065ac8bdd261a008945ccfc551f624a49e6e', memory: '5e5173e5e4e9178352fe490839053e29ea6006b0b92837b8949e8472542f3288' },
    { pictures: '22fe695a6e81a62405bfaa200114e0c7dacc3566bdde30e88d3e3bbef5ada0bb', memory: '393012eba72ceabcababd5835e8a13da0d7a30e2921104f6048097cf91b9d6c7' },
  ],
};

export const galaxianMame = checkOf(GALAXIAN);
