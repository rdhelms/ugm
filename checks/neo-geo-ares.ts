// The Neo Geo (machines/neo-geo, roots neogeo_aes and neogeo_mvs) against the whole Neo Geo of ares
// (https://github.com/ares-emulator/ares, ISC) at revision ARES_REVISION. The corpus is UGM's own, under UGM's licence:
// cartridges that this file builds (neo-geo-cartridge.ts) and a start-up ROM of a few instructions, which gives the console
// to the cartridge. Each run powers the console on with a cartridge and some buttons held, runs a number of frames, in
// which the cartridge comes to an end that nothing changes any more, and takes: the picture (320 x 224 pixels, red, green
// and blue), the first 0xF000 bytes of the 68000's RAM (the stack is above them), the video memory below word 0x8600 (from
// there on the chip keeps its own lists), the palettes, the first 0x700 bytes of the Z80's RAM (likewise) and the MVS's
// backup RAM. Each run has the SHA-256 of those bytes as ares gives them, driven by test/neo-geo-ares-oracle.cpp;
// test/neo-geo-ares.test.ts compiles ares at that revision (fetched at test time, never stored here) and requires that it
// gives exactly these hashes. The check runs each run on the WebAssembly tier and requires the same bytes. The unit of
// the result is one run.
//
// Not compared, because ares and MAME, which machines/neo-geo follows, differ: the line at which the picture ends (the cartridges count
// interrupts, not lines), the colours (ares's own; the picture is compared by the words of the palettes, and
// machines/lspc2 gives their colours), bits 7..0 of 320000 on the AES, bits 14..12 of 380000, which tell of the memory
// card, its reads, and the board's fixed tiles and sound program, which ares does not choose (test/neo-geo.test.ts has those). Nor the
// sound (checks/ym2610-ymfm.ts compares the chip's, and checks/neo-geo-test-card.ts listens to the console's).

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import { abs, Asm68k, d, imm, ind, post, type Size } from './asm68k.ts';
import { FILES } from './neo-geo-files.ts';
import { latchAt, LSPC, neoFile, PALETTES, program, RAM, sized, swapped, WATCHDOG, type Cartridge } from './neo-geo-cartridge.ts';
import { neoGeoStartRom } from './neo-geo-start-rom.ts';
import { neoGeoTestCard } from './neo-geo-test-card.ts';
import { assembleZ80 } from './z80asm.ts';

export const ARES_REVISION = '99a40a48677075c4b6b120ef69c656fe48fbed98';

// A pseudo-random sequence (a 32-bit xorshift), so that the cartridges' tables need no listing here.
function sequence(seed: number): (n: number) => number {
  let s = seed >>> 0 || 1;
  return (n) => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s % n;
  };
}
const list = <T>(n: number, f: (k: number) => T): T[] => Array.from({ length: n }, (_, k) => f(k));

// The start-up ROM: it puts the cartridge's vectors in place and starts it.
export function startRom(): Uint8Array {
  const a = new Asm68k(0xc00000);
  a.dcl(0x0010f300, 'start');
  a.org(0xc00400);
  a.label('start').move('b', d(0), abs(latchAt(1, 1))).move('l', abs(4), RESULT).jmp(ind(5));
  return sized(a.bytes(), 131072, (at) => (at * 7 + (at >> 8) * 3) & 0xff);
}
const RESULT = { mode: 1, reg: 5, ext: () => [] }; // A5

// ----- the programs -----

const MASK = imm(0x2700);
// Every program starts with its interrupts off and acknowledged, and A5 at the start of the RAM, where it writes what it
// finds, and ends by standing still, with the watchdog kept quiet.
function whole(code: (a: Asm68k) => void, more: (a: Asm68k) => void = () => {}): Uint8Array {
  return program((a) => {
    a.label('start').moveToSr(MASK).lea(abs(RAM), 5);
    a.move('w', imm(7), abs(LSPC + 12));
    code(a);
    a.label('hold').move('b', d(0), abs(WATCHDOG)).b('ra', 'hold');
    more(a);
    for (const level of [1, 2, 3]) if (a.value(`level${level}`) === 0) a.label(`level${level}`).rte();
  });
}
const keep = (a: Asm68k, size: Size, ...ats: number[]): void => { for (const at of ats) a.move(size, abs(at), post(5)); };
const put = (a: Asm68k, size: Size, at: number, v: number): void => { a.move(size, imm(v), abs(at)); };

// Each place in the memories that a word reaches, and what bytes written there leave.
const memories = (mvs: boolean) => (a: Asm68k): void => {
  keep(a, 'w', 0x000000, 0x000004, 0x00007e, 0x000080, 0x000200, 0x012344, 0x07fffe, 0x080000, 0x0ffffe, 0x200000, 0x2ffffe);
  for (let bank = 0; bank < 8; bank++) {
    put(a, 'w', bank & 1 ? 0x2ffff0 : 0x2ffffe, 0xfff8 | bank);
    keep(a, 'w', 0x200000, 0x234567 & ~1, 0x2fff80);
  }
  put(a, 'b', 0x2ffff1, 1);
  keep(a, 'l', 0x210000);
  // The start-up ROM, and the vectors' two places.
  keep(a, 'l', 0xc00000, 0xc00004, 0xc0007c, 0xc00080, 0xc1fffc, 0xc20000, 0xcffffc);
  put(a, 'b', latchAt(1, 0), 0);
  keep(a, 'l', 0x000000, 0x00007c, 0x000080, 0xc00000, 0xc0007c, 0xc00080);
  put(a, 'b', latchAt(1, 1), 0);
  keep(a, 'l', 0x000000);
  // RAM, away from what this keeps.
  put(a, 'l', 0x108000, 0x12345678);
  put(a, 'b', 0x118001, 0x9a);
  put(a, 'b', 0x1f8002, 0xbc);
  put(a, 'w', 0x10fffe, 0xdef0);
  keep(a, 'l', 0x108000, 0x1a8000);
  keep(a, 'w', 0x1ffffe);
  // The palettes: a byte goes to both halves of a word.
  for (const bank of [0, 1] as const) {
    put(a, 'b', latchAt(7, bank), 0);
    put(a, 'l', PALETTES + 0x100, 0x01234567 + bank * 0x11111111);
    put(a, 'b', PALETTES + 0x106, 0x89 + bank);
    put(a, 'b', PALETTES + 0x109, 0xab + bank);
    put(a, 'w', 0x7ffffe, 0x7000 + bank);
    keep(a, 'l', 0x402100, 0x7fe104);
    keep(a, 'w', 0x400108, 0x401ffe);
  }
  put(a, 'b', latchAt(7, 0), 0);
  keep(a, 'w', 0x400100);
  // The video memory by its registers.
  put(a, 'w', LSPC, 0x7ffe);
  put(a, 'w', LSPC + 4, 1);
  for (const v of [0x1111, 0x2222, 0x3333]) put(a, 'w', LSPC + 2, v);
  keep(a, 'w', LSPC + 4);
  put(a, 'w', LSPC + 4, 0xffff);
  put(a, 'w', LSPC, 0x8100);
  for (const v of [0x4444, 0x5555, 0x6666]) put(a, 'w', LSPC + 2, v);
  for (const at of [0x7ffe, 0x7fff, 0x0000, 0x8100, 0x80ff, 0x80fe]) { put(a, 'w', LSPC, at); keep(a, 'w', LSPC, LSPC + 2, LSPC + 8, LSPC + 10); }
  if (!mvs) return;
  // The backup RAM, locked, open and locked again.
  put(a, 'l', 0xd00000, 0x01020304);
  keep(a, 'l', 0xd00000);
  put(a, 'b', latchAt(6, 1), 0);
  put(a, 'l', 0xd00000, 0x05060708);
  put(a, 'b', 0xd10001, 0x99);
  put(a, 'b', 0xdf0002, 0x88);
  put(a, 'w', 0xd0fffe, 0xabcd);
  keep(a, 'l', 0xd00000);
  put(a, 'b', latchAt(6, 0), 0);
  put(a, 'w', 0xd00002, 0);
  keep(a, 'l', 0xdf0000);
  keep(a, 'w', 0xdffffe);
};

// What the console tells of its players and of itself.
const inputs = (mvs: boolean) => (a: Asm68k): void => {
  keep(a, 'w', 0x300000, 0x31ff00);
  keep(a, 'b', 0x340000, 0x35fffe);
  a.move('w', abs(0x380000), d(0)).andi('w', 0x8f00, d(0)).move('w', d(0), post(5));
  if (!mvs) return;
  a.move('b', abs(0x300081), d(0)).andi('b', 0xbf, d(0)).move('b', d(0), post(5));
  a.move('b', abs(0x320001), d(0)).andi('b', 0x3f, d(0)).move('b', d(0), post(5));
};

// Interrupts: that of power-on, five ends of the picture, eight one-shot timers, three that the picture's end starts,
// and four of one that starts itself anew. Each handler writes its level.
const interrupts = (): Uint8Array => program((a) => {
  const wait = (label: string, count: number): void => {
    a.moveq(0, 6).label(label).move('b', d(0), abs(WATCHDOG)).cmpi('w', count, d(6)).b('cs', label);
  };
  a.label('start').lea(abs(RAM), 5).moveq(0, 6).move('w', imm(6), abs(LSPC + 12));
  a.moveToSr(imm(0x2000));
  wait('ends', 5);
  put(a, 'w', LSPC + 6, 0x30);
  for (let k = 0; k < 8; k++) {
    put(a, 'w', LSPC + 8, 0);
    a.moveToSr(imm(0x2100));
    put(a, 'w', LSPC + 10, 40 + 300 * k);
    wait(`timer${k}`, 1);
    a.moveToSr(imm(0x2000));
  }
  put(a, 'w', LSPC + 6, 0x50);
  put(a, 'w', LSPC + 10, 5000);
  a.moveToSr(imm(0x2100));
  a.move('w', imm(2), abs(LSPC + 12));
  wait('ended', 3);
  put(a, 'w', LSPC + 6, 0xb0);
  put(a, 'w', LSPC + 10, 9999);
  wait('again', 4);
  a.moveToSr(MASK);
  put(a, 'w', RAM + 0x100, 0x600d);
  a.label('hold').move('b', d(0), abs(WATCHDOG)).b('ra', 'hold');
  for (const level of [1, 2, 3]) {
    a.label(`level${level}`).move('w', imm(8 >> level), abs(LSPC + 12)).move('b', imm(level), post(5)).addq('w', 1, d(6)).rte();
  }
});

// The calendar: a time set and read, and the second after the last one of a month and of a century.
const calendar = (a: Asm68k): void => {
  const at = 0x380051;
  const send = (value: string, bits: number, label: string): void => { // D3 (32 bits) or D4, lowest bit first
    a.move('w', imm(bits - 1), d(7)).label(label);
    a.move('w', d(value === 'high' ? 4 : 3), d(0)).andi('b', 1, d(0)).move('b', d(0), abs(at)).ori('b', 2, d(0)).move('b', d(0), abs(at));
    a.lsr('l', 1, value === 'high' ? 4 : 3).db('f', 7, label);
  };
  const command = (c: number): void => {
    for (let k = 0; k < 4; k++) { const v = (c >> k) & 1; put(a, 'b', at, v); put(a, 'b', at, v | 2); }
    put(a, 'b', at, 4);
    put(a, 'b', at, 0);
  };
  a.b('ra', 'times');
  // The time of D4 (its 16 highest bits) and D3 set. The bits go through those of the command to the 48.
  a.label('set');
  command(1);
  send('low', 32, 'set_low');
  send('high', 16, 'set_high');
  command(2);
  a.rts();
  // The 48 bits read into D4 and D3.
  a.label('get');
  command(3);
  command(1);
  a.moveq(0, 3).moveq(0, 4).move('w', imm(47), d(7));
  a.label('get_bit').move('b', abs(0x320001), d(0)).lsr('l', 1, 3).btst(0, d(4)).b('eq', 'get_none').ori('l', 0x80000000, d(3));
  a.label('get_none').lsr('l', 1, 4).btst(7, d(0)).b('eq', 'get_zero').ori('l', 0x8000, d(4));
  a.label('get_zero').move('b', imm(0), abs(at)).move('b', imm(2), abs(at)).move('b', d(0), abs(WATCHDOG)).db('f', 7, 'get_bit');
  a.rts();
  a.label('times');
  const times = [[0x9012, 0x31235958], [0x0021, 0x28235959], [0x9925, 0x28235959], [0x9963, 0x30235959], [0x99c4, 0x31235959], [0x2351, 0x09091959]];
  times.forEach(([high, low], k) => {
    a.move('l', imm(high), d(4)).move('l', imm(low), d(3)).jsr(abs('set')).jsr(abs('get'));
    a.move('w', d(4), post(5)).move('l', d(3), post(5));
    if (k === 0) return;
    a.label(`next${k}`).jsr(abs('get')).tst('b', d(3)).b('ne', `next${k}`);
    a.move('w', d(4), post(5)).move('l', d(3), post(5));
  });
};

// A picture: fixed tiles over the whole of it, and groups of sprites, shrunk and flipped, whose tiles and colours come
// from a sequence; the program copies its tables to the chips.
const PICTURE_WORDS = { sprites: 0x1000, fixed: 0x500 };
function picture(seed: number, shadow: 0 | 1): Uint8Array {
  const next = sequence(seed);
  const colours = list(4096, () => next(0x10000));
  const tilesOf = list(PICTURE_WORDS.sprites, (k) => (k & 1 ? (next(256) << 8) | next(4) : next(0x10000)));
  // Most of the fixed tiles are tile 0xFFF, which this file's tiles leave empty.
  const fixed = list(PICTURE_WORDS.fixed, () => (next(4) === 0 ? next(0x10000) : 0x0fff));
  const [size, down, along]: number[][] = [[], [], []];
  // Sprite 0, which only MAME draws whatever its height, is beside the picture.
  let [x, width] = [400, 0];
  for (let k = 0; k < 64; k++) {
    // None reaches over the picture's left edge: ares draws the first columns of such a sprite there, and MAME its last.
    const follows = k > 1 && next(3) === 0 && x + width <= 496;
    x = k === 0 ? 400 : follows ? x + width : next(497);
    along.push(x << 7);
    width = 1 + next(16);
    size.push(((width - 1) << 8) | (next(2) ? 255 : next(256)));
    down.push(k === 0 ? 0 : (next(512) << 7) | (follows ? 0x40 : 0) | (1 + next(32)));
  }
  return whole((a) => {
    const copy = (label: string, to: number, count: number): void => {
      put(a, 'w', LSPC, to);
      a.lea(abs(label), 0).move('w', imm(count - 1), d(7));
      a.label(`${label}_next`).move('w', post(0), abs(LSPC + 2)).move('b', d(0), abs(WATCHDOG)).db('f', 7, `${label}_next`);
    };
    put(a, 'w', LSPC + 6, 8);
    put(a, 'w', LSPC + 4, 1);
    put(a, 'b', latchAt(5, 1), 0);
    copy('tiles', 0, tilesOf.length);
    copy('fixed', 0x7000, fixed.length);
    copy('size', 0x8000, 64);
    copy('down', 0x8200, 64);
    copy('along', 0x8400, 64);
    put(a, 'b', latchAt(7, 1), 0);
    a.lea(abs('colours'), 0).lea(abs(PALETTES), 1).move('w', imm(4095), d(7));
    a.label('colour').move('w', post(0), post(1)).move('b', d(0), abs(WATCHDOG)).db('f', 7, 'colour');
    put(a, 'b', latchAt(0, shadow), 0);
  }, (a) => {
    a.label('tiles').dcw(...tilesOf).label('fixed').dcw(...fixed);
    a.label('size').dcw(...size).label('down').dcw(...down).label('along').dcw(...along).label('colours').dcw(...colours);
  });
}

// The two processors: commands, each answered, by the NMI and, while that is off, by asking; what the banks give; the YM2610's
// timer by its interrupt, its registers read back, and the ends of its sampled sounds.
const COMMANDS = [0x11, 0x80, 0xff, 0x01, 0x03, 0x42, 0x43, 0x44, 0x04, 0x55, 0x00, 0x7e];
const talk = (a: Asm68k): void => {
  const ask = (label: string): void => { a.label(label).move('b', d(0), abs(WATCHDOG)).cmp('b', abs(0x320000), 1).b('ne', label); };
  a.move('b', imm(0xc3), d(1));
  ask('ready');
  COMMANDS.forEach((c, k) => {
    put(a, 'b', 0x320000, c);
    a.move('b', imm(c ^ 0x5a), d(1));
    ask(`answer${k}`);
    keep(a, 'b', 0x320000);
  });
};
const ym = (part: number, r: number, v: number): string => ` ld a,${r}\n out (${part + 4}),a\n nop\n nop\n nop\n ld a,${v}\n out (${part + 5}),a\n call rest\n`;
const SOUND = ` org 0
 di
 im 1
 ld sp,0xfff0
 jp main
 defs 0x38-$
 push af
 ld a,0x27
 out (4),a
 nop
 nop
 nop
 ld a,0x2a
 out (5),a
 ld a,(count)
 inc a
 ld (count),a
 pop af
 ei
 reti
 defs 0x66-$
 push af
 push hl
 in a,(0)
 call reply
 cp 3
 jr nz,nmi_end
 out (0x18),a
nmi_end: pop hl
 pop af
 retn
reply: ld hl,(place)
 ld (hl),a
 inc hl
 ld (place),hl
 push af
 xor 0x5a
 out (0x0c),a
 pop af
 ret
rest: push bc
 ld b,30
rest_1: djnz rest_1
 pop bc
 ret
main: ld hl,0xf800
 ld de,0xf801
 ld bc,0x6ff
 ld (hl),0
 ldir
 ld hl,0xfc00
 ld (place),hl
 ld ix,0xf900
 ld hl,0x8123
 call look
 ld hl,0xbfff
 call look
 ld hl,0xc123
 call look
 ld hl,0xdfff
 call look
 ld hl,0xe123
 call look
 ld hl,0xf123
 call look
 ld hl,0xf7ff
 call look
 ld b,0
banks: ld a,b
 in a,(0x0b)
 ld a,(0x8123)
 ld (0xfa00),a
 ld a,b
 in a,(0x0a)
 ld a,(0xc456)
 ld (0xfa01),a
 ld a,b
 in a,(0x09)
 ld a,(0xe789)
 ld (0xfa02),a
 ld a,b
 in a,(0x08)
 ld a,(0xf0ab)
 ld (0xfa03),a
 push bc
 ld hl,0xfa00
 ld c,b
 ld b,0
 ex de,hl
 ld hl,0xfb00
 add hl,bc
 ex de,hl
 ld b,4
 xor a
sum: rlca
 add a,(hl)
 inc hl
 djnz sum
 ld (de),a
 pop bc
 inc b
 jr nz,banks
${ym(0, 0x00, 0x34)}${ym(0, 0x07, 0x3f)}${ym(0, 0x0b, 0x9c)} ld a,0
 out (4),a
 call rest
 in a,(5)
 ld (0xfd00),a
 ld a,0x0b
 out (4),a
 call rest
 in a,(5)
 ld (0xfd01),a
${ym(0, 0x24, 0xff)}${ym(0, 0x25, 3)}${ym(0, 0x26, 0xf0)}${ym(0, 0x27, 0x2a)} ei
timer: ld a,(count)
 cp 9
 jr c,timer
 di
${ym(0, 0x27, 0)}${ym(0, 0x1c, 0xff)}${ym(0, 0x1c, 0)}
${ym(2, 0x01, 0x3f)}${ym(2, 0x08, 0xdf)}${ym(2, 0x10, 1)}${ym(2, 0x18, 0)}${ym(2, 0x20, 2)}${ym(2, 0x28, 0)}${ym(2, 0, 1)}
${ym(0, 0x10, 0)}${ym(0, 0x11, 0xc0)}${ym(0, 0x12, 1)}${ym(0, 0x13, 0)}${ym(0, 0x14, 3)}${ym(0, 0x15, 0)}${ym(0, 0x19, 0)}${ym(0, 0x1a, 0x80)}${ym(0, 0x1b, 0xff)}${ym(0, 0x10, 0x80)}
ends: in a,(6)
 cp 0x81
 jr nz,ends
 ld (0xfd02),a
 out (8),a
 ld a,0xc3
 out (0x0c),a
serve: ld a,(0xfc04)
 or a
 jr z,serve
off: in a,(0)
 cp 0x42
 jr nz,off
 out (0),a
 in a,(0)
 ld (0xfd03),a
 ld a,0x42
 call reply
off2: in a,(0)
 cp 0x43
 jr nz,off2
 call reply
 out (8),a
stay: jr stay
look: ld a,(hl)
 ld (ix+0),a
 inc ix
 ret
count equ 0xf800
place equ 0xf802
`;
export const soundOf = (source: string): Uint8Array => { const s = assembleZ80(new Map([['sound', source]]), 'sound'); return s.memory.slice(0, s.end); };

// ----- the runs -----

export type Run = { name: string; mvs: boolean; cartridge: () => Cartridge; frames: number; bios?: () => Uint8Array; pads?: [number, number]; cabinet?: number };

const FILL = (at: number): number => ((at >> 16) * 37 + (at & 0xff) * 5 + (at >> 8)) & 0xff;
const MIB = 1 << 20;
const parts = (code: Uint8Array, more: Partial<Cartridge> = {}, size = MIB): Cartridge => ({
  program: sized(code, size, FILL),
  fixed: new Uint8Array(0x20000), sound: new Uint8Array(0x20000), sampleA: new Uint8Array(0x10000), sprites: new Uint8Array(0x10000),
  ...more,
});
const scene = (seed: number, shadow: 0 | 1, mib: number): Cartridge => {
  const next = sequence(seed + 77);
  return parts(picture(seed, shadow), {
    fixed: Uint8Array.from({ length: 0x20000 }, (_, at) => (at < 0x20000 - 32 ? next(256) & next(256) : 0)),
    sprites: Uint8Array.from({ length: mib * MIB }, () => next(256)),
  });
};
const both = (name: string, run: (mvs: boolean) => Omit<Run, 'name' | 'mvs'>): Run[] => [false, true].map((mvs) => ({ name: `${name}, ${mvs ? 'MVS' : 'AES'}`, mvs, ...run(mvs) }));

export const RUNS: Run[] = [
  ...[0.5, 1, 2, 3, 4, 8].map((mib): Run => ({
    name: `memories, a program of ${mib} MiB, ${mib === 2 || mib === 0.5 ? 'AES' : 'MVS'}`, mvs: !(mib === 2 || mib === 0.5), frames: 8,
    cartridge: () => parts(whole(memories(!(mib === 2 || mib === 0.5))), {}, mib * MIB),
  })),
  ...both('nothing held', (mvs) => ({ frames: 4, cartridge: () => parts(whole(inputs(mvs))) })),
  ...both('buttons held', (mvs) => ({ frames: 4, pads: [0x1a5, mvs ? 0x05a : 0x25a], cabinet: 0b1010, cartridge: () => parts(whole(inputs(mvs))) })),
  { name: 'other buttons held, MVS', mvs: true, frames: 4, pads: [0x05a, 0x1a5], cabinet: 0b0101, cartridge: () => parts(whole(inputs(true))) },
  ...both('interrupts', () => ({ frames: 30, cartridge: () => parts(interrupts()) })),
  { name: 'calendar, MVS', mvs: true, frames: 420, cartridge: () => parts(whole(calendar)) },
  ...both('two processors and the YM2610', () => ({
    frames: 40,
    cartridge: () => parts(whole(talk), { sound: sized(soundOf(SOUND), 0x40000, (at) => (at * 11 + (at >> 11) * 29 + (at >> 7)) & 0xff), sampleB: new Uint8Array(0x20000) }),
  })),
  { name: 'picture 1, AES', mvs: false, frames: 24, cartridge: () => scene(1, 0, 8) },
  { name: 'picture 2, in shadow, MVS', mvs: true, frames: 24, cartridge: () => scene(2, 1, 1) },
  { name: 'picture 3, MVS', mvs: true, frames: 24, cartridge: () => scene(3, 0, 4) },
  { name: 'UGM\'s start-up ROM and test card, AES', mvs: false, frames: 60, bios: neoGeoStartRom, cartridge: neoGeoTestCard },
];

// The SHA-256 of what ares gives for each run.
export const ARES_SAW: string[] = [
  '090c44394ef5dcfa60f2846532091cd835ff1b45ab8e6360c4e10746f58f13ff',
  '9c77eb3d8a3f52e1df9590a635a4ae020a937d5bc60425e24a9c78d3082cbe8b',
  '6017bc68de946a93ff4144310a5989fa4ad6c893ac00b767c318401a15cf8dd8',
  '3dcf2d7defa074a4cdbfb2a6c63dd45f1cad38d9a1af2f821a5bc43d81f4a8bd',
  'f4a28cc5a65f6e18369484d0690b0c639db97c2b42419a7cc19e1376e58b1131',
  '8575179f90e653d857767721d0eb7c1973febabd01ebc4af3fb66790d4075213',
  '6efa328de94e675cc27bbf4f32f48bda91458f8ebb950d2b465394883b406881',
  'a02329b2288ec6c2ac998f37e9aace6ae646e26e67f0de3cf90fd1bddd0ea188',
  '9fab14c75acdc448b89109930edb83c44fe721c81365c164aea8cc302b6d515c',
  'ea46b4de290c2bee7e0bc9c7eaaf2730b5246525c9a63f3c79c51c521152ba74',
  'f50b2c2273e73d770689763ec827571d7a5d9e7cfb1f9b10fec861253d870f0f',
  '03ed71e88eb94adbc8aa7625dd2b049c09e188f31dbf2251bb56dcba4bc27429',
  'd63bbcf4f751b01c8ce11b1a6ae1fccb2ad655927622d81d080999c47ce05297',
  '31d6caf45a78cd5d8807e60a2b79a5024a698880c820a63161e711fcce6d8f9b',
  '119ff34cdcc2ff8fbd01ec2834b8cbbca54d77c29f38146c2d6e02b6639bfbfc',
  '71d5bb49d9fedf9fc2b2840c765ff4fb7669b85284c269c1ae561f08fb94fd0e',
  'af85b683b35e05b9f53450796c4c78f665dd81c49d0885d6ef442c21302ddd9a',
  'cd68424fadf0c82035d074ed242522823e0d38409e9ac251230258e20b39bcb8',
  '7b30f2bd12c0985a6c3b1afbba98a19850ceef4fdf202990952a3a9c7616dfd5',
  'dc597d74c28ed525b6010dc5cfb8f790550a2165174c0a437d63de1622d1fa06',
];

const FRAME = 264 * 768;

// Everything that a run compares, as test/neo-geo-ares-oracle.cpp writes it.
export function saw(s: Session, run: Run): Uint8Array {
  s.load('bios', swapped((run.bios ?? startRom)()));
  s.load('cartridge', neoFile(run.cartridge()));
  const [pad1, pad2] = run.pads ?? [0, 0];
  const cabinet = run.cabinet ?? 0;
  s.setInput('pad1', BigInt(run.mvs ? pad1 | ((cabinet & 1) << 9) | ((cabinet >> 2) << 10) : pad1));
  s.setInput('pad2', BigInt(run.mvs ? pad2 | (((cabinet >> 1) & 1) << 9) : pad2));
  s.run((run.frames + 1) * FRAME);
  const memory = (path: string, count: number): Uint32Array => {
    const slot = s.machine.memSlot(path);
    const cells = new Uint32Array(s.design.mems[slot].size);
    s.machine.copyMemory(slot, cells);
    return cells.subarray(0, count);
  };
  const out: number[] = [];
  for (const c of memory('board.video.picture', 71680)) out.push(c >> 16, (c >> 8) & 0xff, c & 0xff);
  const words = (path: string, count: number): void => { for (const w of memory(path, count)) out.push(w & 0xff, w >> 8); };
  words('board.ram', 0x7800);
  words('board.video.vram', 0x8600);
  words('board.video.palettes', 0x2000);
  for (const b of memory('board.sound_ram', 0x700)) out.push(b);
  if (run.mvs) words('board.backup', 0x8000);
  return Uint8Array.from(out);
}

export const neoGeoAres: Check = {
  id: 'neo-geo-ares',
  machine: 'neo-geo',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    // 16 MiB hold each of these cartridges.
    const [aes, mvs] = ['neogeo_aes(MIB = 16)', 'neogeo_mvs(MIB = 16)'].map((root) => elaborate(sources, root));
    const items: ItemResult[] = RUNS.map((run, k) => {
      const ok = sha256(saw(new Session(run.mvs ? mvs : aes, wasm), run)) === ARES_SAW[k];
      return { id: run.name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['the picture or the memories differ from ares\'s'] };
    });
    return { check: 'neo-geo-ares', unit: 'run', items };
  },
};
