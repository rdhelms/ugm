// The Neo Geo Pocket and the Neo Geo Pocket Color (machines/neo-geo-pocket, roots neo_geo_pocket and
// neo_geo_pocket(COLOR = 1)) against the whole Neo Geo Pocket of ares (https://github.com/ares-emulator/ares, ISC), at
// revision ARES_REVISION. The corpus is UGM's own: UGM's programs in the place of SNK's ROM (neo-geo-pocket-rom.ts) and
// cartridges that this file and neo-geo-pocket-test-card.ts build (asm900.ts), under UGM's licence. Each run powers the
// console on with one of them, runs a number of frames, and takes the last picture, the RAM, the Z80's RAM, the
// cartridge's flash memories, each voice's two levels and output, and the noise's bits. Each run has the SHA-256 of those
// bytes as ares gives them, driven by test/neo-geo-pocket-ares-oracle.cpp; test/neo-geo-pocket-ares.test.ts compiles ares
// at that revision (fetched at test time, never stored here) and requires that it gives exactly these hashes. The check
// runs each run on the WebAssembly tier and requires the same bytes. The unit of the result is one run.
//
// Not compared, as the description differs from ares there:
// - An interrupt that arrives while the processor enters another: ares then takes its level for the mask, where Toshiba
//   says that the mask follows the interrupt that is entered. The programs whose interrupts can meet give all of them
//   one level.
// - The first 32 clocks of the Z80, which ares starts late by up to that many, and a Z80 interrupt that is accepted just
//   when an NMI comes, after which ares runs an instruction first. The sequences of the Z80's runs are ones whose end
//   depends on neither: of those tried, 81 to 88, three ended otherwise (83, 85 and 87).
// - The watchdog's time, the clock at the end of a month, the busy status of the flash memories, which ares does not
//   have, and the pattern generators, which neither has.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import { assemble900 } from './asm900.ts';
import { assembleZ80 } from './z80asm.ts';
import { systemRom } from './neo-geo-pocket-rom.ts';
import { neoGeoPocketCard, neoGeoPocketColorCard } from './neo-geo-pocket-test-card.ts';

export const ARES_REVISION = '99a40a48677075c4b6b120ef69c656fe48fbed98';
export const FILES = [
  ...['chip', 'clock', 'flash', 'neo-geo-pocket', 'sound', 'video'].map((n) => `machines/neo-geo-pocket/${n}.ugm`),
  'machines/tlcs900h/tlcs900h.ugm', 'machines/z80/z80.ugm',
];

type Next = (n: number) => number; // a number from 0 to n - 1

// A pseudo-random sequence (a 32-bit xorshift).
function sequence(seed: number): Next {
  let s = seed >>> 0 || 1;
  return (n) => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s % n;
  };
}

const range = (count: number): number[] => Array.from({ length: count }, (_, k) => k);
const words = (list: number[]): number[] => list.flatMap((w) => [w & 0xff, w >> 8]);

// ----- cartridges -----

const DATA = 0x210000;

// A cartridge of `size` bytes: its header, the program, and at DATA the data, of which each piece that has an address
// goes there before the program starts.
export function cartridge(color: boolean, code: string, data: [number | null, number[]][] = [], size = 0x80000): Uint8Array {
  const image = new Uint8Array(size).fill(0xff);
  let at = DATA;
  let copies = '';
  for (const [to, bytes] of data) {
    image.set(bytes, at - 0x200000);
    if (to !== null) copies += `      ld xhl,${at}\n      ld xde,${to}\n      ld bc,${bytes.length}\n      ldir.b\n`;
    at += (bytes.length + 1) & ~1;
  }
  const program = assemble900(`
      org 0x200000
      db "UGM'S OWN TEST CARTRIDGE    "
      dl start
      dw 0
      db 0,${color ? 0x10 : 0}
      db "UGM         "
      ds 16
start: di
      ld xsp,0x6c00
${copies}${code}`);
  if (program.bytes.length > DATA - 0x200000) throw new Error('the program is too long');
  image.set(program.bytes, 0);
  return image;
}

// What a program does once it has nothing left to do but answer interrupts.
const REST = `
rest: ld.b (0x6f),0x4e
      jr rest
`;

// ----- pictures -----

// Characters, maps, sprites and colours from a sequence, and the registers of the display.
function sceneData(next: Next): [number, number[]][] {
  let v = 0;
  const characters = range(8192).map((k) => {
    if (k % 16 === 0) v = next(4) === 0 ? 0 : next(256);
    else if (next(3) === 0) v = next(256);
    return next(5) === 0 ? 0 : v;
  });
  const map = (): number[] => range(1024).flatMap(() => (next(3) === 0 ? [0, 0] : [next(256), next(256)]));
  const sprites = range(64).flatMap(() => (next(8) === 0 ? [next(256), next(256), next(256), next(256)]
    : [next(256), next(2) === 0 ? next(256) & 0xf9 : next(256), next(170), next(160)]));
  const shades = range(24).map(() => next(8));
  return [
    [0xa000, characters], [0x9000, map()], [0x9800, map()], [0x8800, sprites], [0x8c00, range(64).map(() => next(16))],
    [0x8200, range(256).flatMap(() => [next(256), next(16)])], [0x8100, shades],
    [0x8002, [next(20), next(20), 100 + next(80), 100 + next(80)]], [0x8012, [next(2) * 0x80 + next(8)]],
    [0x8020, [next(256), next(256)]], [0x8030, [next(2) * 0x80]], [0x8032, range(4).map(() => next(256))], [0x8118, [next(4) * 0x40 + next(8)]],
  ];
}

const scene = (seed: number, color: boolean) => (): Uint8Array => cartridge(color, REST, sceneData(sequence(seed)));

// Registers of the display changed in each line, by the interrupt of timer 0, which counts the lines' blanks.
const changing = (seed: number, color: boolean) => (): Uint8Array => {
  const next = sequence(seed);
  const places = [0x8002, 0x8003, 0x8004, 0x8005, 0x8012, 0x8020, 0x8021, 0x8030, 0x8032, 0x8033, 0x8034, 0x8035, 0x8101, 0x8106, 0x810a, 0x8112,
    0x8118, ...(color ? [0x8286, 0x83f0, 0x8345] : [])];
  const table = range(200).flatMap(() => [...words([places[next(places.length)]]), next(256), 0]);
  return cartridge(color, `
      ld xwa,line
      ld (0x6fd4),xwa
      ld xwa,blank
      ld (0x6fcc),xwa
      ld.b (0x24),0
      ld.b (0x22),${1 + next(3)}
      ld.b (0x73),0x8d
      ld.b (0x20),0x81
      ei 0
${REST}
blank: push xwa
      ld xwa,${DATA}
      ld (0x4000),xwa
      pop xwa
      reti
line: push xwa
      push xhl
      push xix
      ld xhl,(0x4000)
      ld xix,0
      ld ix,(xhl+)
      ld wa,(xhl+)
      ld (xix),a
      ld (0x4000),xhl
      pop xix
      pop xhl
      pop xwa
      reti`, [[null, table], ...sceneData(next)]);
};

// The same by the micro DMA, a byte or a word a line, whose end asks for an interrupt.
const moved = (seed: number, wide: boolean) => (): Uint8Array => {
  const next = sequence(seed);
  const table = range(400).map(() => next(256));
  return cartridge(true, `
      ld xwa,over
      ld (0x6ff0),xwa
      calr again
      ld.b (0x24),0
      ld.b (0x22),1
      ld.b (0x79),0x8d
      ld.b (0x20),0x81
      ei 0
${REST}
again: ld xwa,${DATA}
      ldc 0x00,xwa
      ld xwa,0x8032
      ldc 0x10,xwa
      ld wa,${97 + next(100)}
      ldc 0x20,wa
      ld a,${wide ? 9 : 8}
      ldc 0x22,a
      ld.b (0x7c),0x10
      ret
over: push xwa
      calr again
      inc.w 1,(0x4000)
      pop xwa
      reti`, [[null, table], ...sceneData(next)]);
};

// Timers of random settings. What they ask for is read from the interrupts' registers, and logged with the display's
// line; and the processor's clock changes now and then.
const timers = (seed: number): (() => Uint8Array) => () => {
  const next = sequence(seed);
  const set = (list: [number, number][]): string => list.map(([port, v]) => `      ld.b (${port}),${v}\n`).join('');
  const first = next(4);
  const second = [0, 1, 3][next(3)];
  return cartridge(false, `
      ld xwa,line
      ld (0x6fd4),xwa
      ld (0x6fd8),xwa
      ld (0x6fdc),xwa
      ld (0x6fe0),xwa
      ld.b (0x20),0
${set([[0x24, first * 64 + next(4) * 16 + (1 + next(3)) * 4 * next(2) + next(4)], [0x28, second * 64 + next(4) * 16 + (1 + next(3)) * 4 * next(2) + 1 + next(3)], [0x25, next(256)],
    [0x29, 0], [0x22, next(60)], [0x23, next(256)], [0x26, next(60)], [0x27, next(256)], [0x29, next(4)], [0x22, next(60)], [0x26, next(60)],
    [0x3a, 0], [0x30, next(256)], [0x31, next(2)], [0x32, next(256)], [0x33, 1 + next(2)], [0x40, next(256)], [0x41, 0], [0x42, next(256)], [0x43, next(2)], [0x3a, next(4)],
    [0x30, next(256)], [0x31, 0], [0x38, 0x30 + next(2) * 4 + 1 + next(3)], [0x48, 0x20 + next(2) * 4 + 1 + next(2)],
    [0x71, 0xcc], [0x73, 0xcc], [0x74, 0xcc], [0x75, 0], [0x76, 0], [0x7b, 4], [0x6d, 0x24 + next(2) * 8]])}
      ld xiy,0x4100
      ld.b (0x20),0xbf
      ei 0
look: ld.b (0x6f),0x4e
      ld a,(0x75)
      ld (0x75),a
      ld w,(0x76)
      ld (0x76),w
      cp wa,0
      jr z,look
      cp iy,0x5000
      jr nc,look
      ld (xiy+),wa
      ld a,(0x8009)
      ld (xiy+),a
      ld a,(0x34)
      ld (xiy+),a
      ld.b (0x38),0x${(0x15).toString(16)}
      ld a,l
      and a,3
      ld (0x80),a
      jr look
line: inc 1,l
      reti`);
};

// The Z80: it writes random notes to the T6W28, answers messages, each of which comes with an NMI, and counts the
// interrupts of timer 3. The main processor sends the messages, hears of the answers by INT5, and writes notes too.
const sounds = (seed: number, converters: boolean) => (): Uint8Array => {
  const next = sequence(seed);
  const notes = range(256).flatMap(() => [next(2), next(256)]);
  const z80 = assembleZ80(new Map([['main', `
  org 0
  di
  ld sp,1000h
  im 1
  jp start
  org 38h
  push af
  push hl
  ld hl,(900h)
  inc hl
  ld (900h),hl
  out (0ffh),a
  pop hl
  pop af
  ei
  reti
  org 66h
  push af
  push hl
  ld a,(8000h)
  or a
  jr z,over
  ld hl,902h
  add a,(hl)
  ld (hl),a
  xor 5ah
  ld (8000h),a
  ld (0c000h),a
  pop hl
  pop af
  retn
over: di
  halt
start: halt
  ei
  ld hl,400h
again: ld e,(hl)
  inc hl
  ld a,(hl)
  inc hl
  ld d,40h
  ld (de),a
  ld b,40
wait: djnz wait
  ld a,h
  cp 6
  jr nz,again
  ld hl,400h
  jr again
  end`]]), 'main');
  return cartridge(false, `
      ld.b (0xb9),0xaa
      ld xhl,${DATA}
      ld xde,0x7000
      ld bc,0x600
      ldir.b
      ld xwa,answer
      ld (0x6fd0),xwa
      ld.b (0x71),0xcc
      ld.b (0x28),0x04
      ld.b (0x27),${20 + next(100)}
      ld.b (0x25),0xbb
      ld.b (0xb8),${converters ? '0xaa' : '0x55'}
look: ld a,(0x8009)
      cp a,40
      jr nz,look
      ld.b (0xb9),0x55
      ld.b (0x20),0x88
      ld xiy,0x4000
      ei 0
      ld b,200
send: ld.b (0x6f),0x4e
      ld a,b
      ld (0xbc),a
      ld.b (0xba),0
      ld c,${50 + next(200)}
pause: djnz c,pause
      ld a,b
      or a,0x90
      ld (0xa0),a
      ld (0xa1),a
      ld (0xa2),a
      djnz b,send
      ld.b (0xbc),0
      ld.b (0xba),0
      ${REST}
answer: push xwa
      ld a,(0xbc)
      ld (xiy+),a
      pop xwa
      reti`, [[null, [...z80.memory.slice(0, 0x400), ...notes]]]);
};

// The calls of the console's ROM that erase and write the flash memory, and commands given to it by the program.
const saving = (size: number, seed: number) => (): Uint8Array => {
  const next = sequence(seed);
  const last = Math.min(size, 0x200000) / 0x10000 - 1;
  const two = size > 0x200000;
  const call = (name: number, chip: number, more: string): string => `      ld a,${chip}\n${more}      ld w,${name}\n      swi 1\n      ld (xiy+),a\n`;
  const erase = (chip: number, block: number): string => call(8, chip, `      ld b,${block}\n`);
  const write = (chip: number, to: number, pages: number): string => call(6, chip, `      ld bc,${pages}\n      ld xhl,${DATA + 256 * next(8)}\n      ld xde,${to}\n`);
  const command = (base: number, v: number): string => `      ld.b (${base + 0x5555}),0xaa\n      ld.b (${base + 0x2aaa}),0x55\n      ld.b (${base + 0x5555}),${v}\n`;
  const top = Math.min(size, 0x200000) - 0x10000;
  return cartridge(true, `
      ldf 3
      ld xiy,0x4000
      ld a,(0x6c58)
      ld (xiy+),a
      ld a,(0x6c59)
      ld (xiy+),a
${write(0, top + 0x2000, 2)}${erase(0, last + 2)}${write(0, top + 0xa000, 3)}${write(0, top + 0xa100, 1)}${erase(0, last + 1)}${erase(0, last - 1)}${write(0, 0x7f00, 1)}
${two ? `${erase(1, 5)}${write(1, 0x50000, 2)}${erase(1, 34)}` : ''}
      ; Tells the kind, and protects a block, which then stays as it is.
      calr far
      ld (xiy+),a
      ld (xiy+),w
${write(0, top + 0xc000, 1)}${erase(0, last)}
${REST}
far:  ld xhl,near
      ld xde,0x5000
      ld bc,0x200
      ldir.b
      call 0x5000
      ret
near: ; runs in the RAM, as the memory does not answer with programs meanwhile
${command(0x200000, 0x90)}
      ld wa,(0x200000)
      ld.b (0x200000),0xf0
${command(0x200000, 0x9a)}
      ld.b (0x205555),0xaa
      ld.b (0x202aaa),0x55
      ld.b (${0x200000 + top + 0xc000}),0x9a
${command(0x200000, 0xa0)}
      ld.b (${0x200000 + top + 0x9000}),0x81
      ret
`, [[null, range(0x1000).map(() => next(256))]], size);
};

// The other calls: the levels of the interrupts, the clock over the end of a year, the font, and the keys.
const calls = (): Uint8Array => cartridge(true, `
      ld xhl,0x90
      ld xix,when
      ld b,8
set:  ld a,(xix+)
      ld (xhl+),a
      djnz b,set
      ldf 3
${range(10).map((k) => `      ld wa,0x400\n      ld bc,${(k % 7) * 256 + k}\n      swi 1\n`).join('')}
      ld wa,0x0532
      swi 1
      ld wa,0x0100
      ld bc,0x0100
      swi 1
      ldf 0
      ei 0
again: ld.b (0x6f),0x4e
      ld a,(0x6f82)
      ld (0x4100),a
      ld a,(0xb1)
      ld (0x4101),a
      di
      ldf 3
      ld wa,0x200
      ld xhl,0x4000
      ld xix,0xfffe00
      ld xix,(xix+8)
      call (xix)
      ldf 0
      ei 0
      jr again
when: db 1,0x24,0x12,0x31,0x23,0x59,0x58,2`);

export type Run = { name: string; color: boolean; cartridge: () => Uint8Array; frames: number; keys?: number };

export const RUNS: Run[] = [
  ...range(3).map((k): Run => ({ name: `planes, sprites and window of the Neo Geo Pocket from sequence ${k + 1}`, color: false, cartridge: scene(k + 1, false), frames: 12 })),
  ...range(3).map((k): Run => ({ name: `planes, sprites and window of the Color from sequence ${k + 1}`, color: true, cartridge: scene(k + 11, true), frames: 12 })),
  ...range(3).map((k): Run => ({ name: `the Color with a game for the older console, from sequence ${k + 1}`, color: true, cartridge: scene(k + 21, false), frames: 12 })),
  ...range(3).map((k): Run => ({ name: `registers of the display changed in every line, on the Neo Geo Pocket, from sequence ${k + 1}`, color: false, cartridge: changing(k + 31, false), frames: 14 })),
  ...range(3).map((k): Run => ({ name: `registers of the display changed in every line, on the Color, from sequence ${k + 1}`, color: true, cartridge: changing(k + 41, true), frames: 14 })),
  { name: 'the micro DMA, a byte in every line', color: true, cartridge: moved(51, false), frames: 14 },
  { name: 'the micro DMA, a word in every line', color: true, cartridge: moved(52, true), frames: 14 },
  ...range(12).map((k): Run => ({ name: `timers from sequence ${k + 1}`, color: false, cartridge: timers(k + 61), frames: 20 })),
  ...[81, 82, 86, 84].map((seed, k): Run => ({ name: `the Z80 and the ${k === 3 ? 'converters' : 'sound'} from sequence ${k + 1}`, color: false, cartridge: sounds(seed, k === 3), frames: 40 })),
  { name: 'a flash memory of 4 Mbit', color: true, cartridge: saving(0x80000, 91), frames: 30 },
  { name: 'a flash memory of 8 Mbit', color: true, cartridge: saving(0x100000, 92), frames: 30 },
  { name: 'a flash memory of 16 Mbit', color: true, cartridge: saving(0x200000, 93), frames: 30 },
  { name: 'two flash memories, of 16 Mbit each', color: true, cartridge: saving(0x400000, 94), frames: 40 },
  { name: 'the calls of the console\'s ROM, with up, A and option held', color: true, cartridge: calls, frames: 140, keys: 0x51 },
  { name: 'UGM\'s test card for the Neo Geo Pocket, with right and A held', color: false, cartridge: neoGeoPocketCard, frames: 60, keys: 0x18 },
  { name: 'UGM\'s test card for the Neo Geo Pocket Color, with up and Option held', color: true, cartridge: neoGeoPocketColorCard, frames: 60, keys: 0x41 },
];

export const ARES_SAW: readonly string[] = [
  '1242193b25347f884389772919df3d062c179f0cffb0e1efc3f122ea7de041e9',
  '69eb7b6b6661baa7505eb0e61545cd9f0908e2f4828d175758cf5dc451f5efeb',
  'd425846d0ae5fa5d5c376477a87a08e1b9762b8f2a0a5b70a94dd87238821bd5',
  '6630c47cb9c9f0bc362d68cf9dcdb887cd0f7070fe79c333ab0f7bb4e7e0d3ad',
  'd1f9d51794442ce5c95ca3f21c24205b9984bf161eae90c42365e4323d6a3c50',
  '9af6776fd55f99a4332f50ef1508a8546f300ade8cd5f9a64670250e70773cd3',
  'bde52114572ff6406d43854d8a87f09481da2b008e0bb3f362947571f9d85c12',
  '48d44a6ecdb0a63fb4a090041c62e0cc6b52ce76b4231fc8926ed81d72d45211',
  'c4c9bea4efdfbaf9eded100e27484ca933c03917baf2cbb9441dcd9cd41e84db',
  'e7a505bb27aeb773161ecab13f80c06855e9cb056de9875b99145659f6383dec',
  'af7aaf478c33a8facd64102cc9933c9d9e3537245585e1bde14999c3b73d1764',
  'e70f3424580cf0d013750c9fd00cabc923ae117b3755bb7d15e63f32ea3955f1',
  'f798948a0f4f2139b3da01574e5d30f6db8f4b6739baa97f16f59f67a26aa83b',
  '3bdf8a1e9ae6663829321905a87597380c2a23524acc118d8027102ad053fe5a',
  'e7ec0f83256629c242fd9bfdf813cabf9ea0a8774bad7a67e5a6fa9299bd07c6',
  'dbbe853d7481e8f9abcc770268d3d935b1e72acaed3aaa18c388ab764e42e85f',
  '0d2c53566307fea8b137029bb311302adb4851d248212ec39d5aea6c2f64fa1f',
  'c7cb539983245fd53c5cb0708c3f76ad009ba718001f2e78a3db42c89fce6094',
  '7d768c07f84ab0ecf9cc9fb22a7f3673df1342c0a4eed273c46f37b7b63ccd1d',
  'a4c65f57e230a8b957d8d0c9e0592f3fd2458c785ac4ec55538ae2de6b12eeb7',
  '78d0fc3ebb29835e3fcc71df57b6a4e66a62ffe0c0906709ce3f57315fe8b58b',
  '107f17f2be38a30d986cb4d441028c4807435de202beee6999abd8912217a0d9',
  '013eebc827d66d9f3530c1b3ddce99d73359c9299319e085f0e1a9bdadd2250f',
  '5ecd30cdd0d7a794167d207b091b68d6ed9b9dbfd9c59f974ba1f9d3664cafe3',
  '4ca3def15b188f421473a5f79faaa236cc97eac96c2f230d6b2b8d8d6979b1bf',
  'ca9b12d38aa65ca65ec319603adff70502dd3db7facad7cc2273bb95c01dbd58',
  'ba58995ac7ae96169f1e013afb7e19afd878be31bb34a54d3bdf72df1b742de0',
  '8789c2b48539353cb53ce8888946a6b3529a67c7033156ca5b417016fdb8cb58',
  'bcd1d24a3f8094ed2b4871a7070ce4ea7716f6e84c64fa6e5b03b177b75a8172',
  '7e6a40e28fb11c8eab694f745f9c435b657c28438e19964334b820f5cfd6c751',
  '08a54e3b3979fdf648f4d32cb51b979666d2820fe189a632e23c45bbec7797a5',
  '931007b079c16d27a9c9352c8b3e358944c7c2c6c421e94755dc573346c92f18',
  'bbe9e03d786de2c24786fe08f444662443ab0cb74f90cce0e5d162b08f21c5c6',
  '11ba7ab1f0d60d99517fd3402faef11a79de9c2c9fe5c17fa5a4865e0c99b420',
  '7a16287fa19efbaa2b6ad17620d4fec5e50445daa8d3f9d1371ace5b6459b9c2',
  '6487eb268d26d85bfb080cc6cca5a2c2b81565e911f679bcf87fa080c2e5ed7a',
  '7ef9cc11a87962e3a3ccc8a142efe91f4bea760e5de3f73446964ea78410d3a7',
  'c7d65c165706def41fcb66bed6e4d6e35148d25eceade754abfe7b2d691fa452',
  'a8c7e6b06faa8ed1f56e6aa6e48b2082e5129344c64a6bad36150cb8a8e93056',
  'da55ca633cfca6964bc4ea27a296404cf1ca5207df590c9f2604894b52d2d781',
];

const FRAME = 51242.5; // ticks

// Everything that a run compares, as test/neo-geo-pocket-ares-oracle.cpp writes it.
export function saw(s: Session, run: Run, rom = run.cartridge()): Uint8Array {
  s.load('bios', systemRom(run.color));
  s.load('cartridge', rom);
  s.setInput('keys', BigInt(run.keys ?? 0));
  s.run(Math.ceil(39140 + (run.frames - 1) * FRAME) + 1);
  const memory = (path: string): number[] => {
    const slot = s.machine.memSlot(`board.${path}`);
    const cells = new Uint32Array(s.design.mems[slot].size);
    s.machine.copyMemory(slot, cells);
    return Array.from(cells);
  };
  const [left, right] = [memory('sound.volume_left'), memory('sound.volume_right')];
  const high = Number(s.machine.reg('board.sound.high'));
  const noise = Number(s.machine.reg('board.sound.noise'));
  return Uint8Array.from([
    ...memory('video.picture').flatMap((c) => [c >> 16, (c >> 8) & 0xff, c & 0xff]),
    ...memory('ram'), ...memory('sound_ram'), ...memory('rom').slice(0, rom.length),
    ...range(4).flatMap((n) => [left[n], right[n], (high >> n) & 1]), noise & 0xff, noise >> 8,
  ]);
}

export const neoGeoPocketAres: Check = {
  id: 'neo-geo-pocket-ares',
  machine: 'neo-geo-pocket',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const [plain, color] = ['neo_geo_pocket', 'neo_geo_pocket(COLOR = 1)'].map((root) => elaborate(sources, root));
    const items: ItemResult[] = [];
    for (const [k, run] of RUNS.entries()) {
      const ok = sha256(saw(new Session(run.color ? color : plain, wasm), run)) === ARES_SAW[k];
      items.push({ id: run.name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['the picture, a memory or the sound differs from ares\'s'] });
    }
    return { check: 'neo-geo-pocket-ares', unit: 'run', items };
  },
};
