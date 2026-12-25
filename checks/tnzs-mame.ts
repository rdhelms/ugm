// The boards of The NewZealand Story and its relatives (machines/tnzs) against MAME's own driver for them, as checks/mame-board.ts compares a board: programs of UGM's
// own for the Z80s and the 8742, with sprites, columns, colours and sounds that UGM makes. The YM2203 itself is checked by checks/ym2203-ymfm.ts and the 8742 by
// checks/i8048-mame.ts; here they are as the boards have them.

import { assemble8048 } from './asm8048.ts';
import { random } from './m68k-blanks.ts';
import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import { assembleZ80 } from './z80asm.ts';
import type { GameSet, Sets } from '../web/sets.ts';

const z80 = (source: string, length = 0x8000): Uint8Array => assembleZ80(new Map([['p.asm', source]]), 'p.asm').memory.slice(0, length);
const SILENT = z80('        org 0\n        di\nhere    jr here\n');

// What a Z80's program does in turn: writes a byte, reads one, which is kept with those before, copies bytes, waits so many times 26 cycles, or until one of the bits `mask`
// at an address is 1, or until each is 0.
type Op = { write: number; value: number } | { read: number } | { copy: number; from: number; count: number } | { wait: number } | { until: number; mask: number } | { while: number; mask: number };

const bytesOf = (op: Op): number[] => {
  const word = (n: number): number[] => [n & 255, n >> 8];
  if ('write' in op) return [1, ...word(op.write), op.value & 255];
  if ('read' in op) return [2, ...word(op.read)];
  if ('copy' in op) return [3, ...word(op.copy), ...word(op.from), ...word(op.count)];
  if ('wait' in op) return [4, ...word(op.wait)];
  return 'until' in op ? [5, ...word(op.until), op.mask] : [6, ...word(op.while), op.mask];
};

// A program that does `first`, and then in each vertical blank the next of `blanks`. It counts at `ram` how often it has started, and keeps what it reads from `kept` on. Its own bytes are at `ram` and
// after it, and its stack ends 70 further.
function program(ram: number, kept: number, first: Op[], blanks: Op[][]): Uint8Array {
  const out = z80(`
        org 0
        di
        im 1
        ld sp, ${ram + 0x70}
        jp start
        org 0x38
        push af
        ld a, 1
        ld (${ram + 1}), a
        pop af
        ei
        ret
start   ld hl, ${ram}
        inc (hl)
        xor a
        ld (${ram + 1}), a
        ld iy, ${kept}
        ld hl, 0x200
        call next
        ei
again   halt
        ld a, (${ram + 1})
        or a
        jr z, again
        xor a
        ld (${ram + 1}), a
        call next
        jr again
next    ld a, (hl)
        or a
        ret m
        inc hl
        or a
        ret z
        ld e, (hl)
        inc hl
        ld d, (hl)
        inc hl
        dec a
        jr z, write
        dec a
        jr z, read
        dec a
        jr z, copy
        dec a
        jr z, wait
        dec a
        jr z, until
clear   ld a, (de)
        and (hl)
        jr nz, clear
        inc hl
        jr next
until   ld a, (de)
        and (hl)
        jr z, until
        inc hl
        jr next
write   ld a, (hl)
        inc hl
        ld (de), a
        jr next
read    ld a, (de)
        ld (iy+0), a
        inc iy
        jr next
copy    ld c, (hl)
        inc hl
        ld b, (hl)
        inc hl
        push bc
        ld c, (hl)
        inc hl
        ld b, (hl)
        inc hl
        ex (sp), hl
        ldir
        pop hl
        jr next
wait    dec de
        ld a, d
        or e
        jr nz, wait
        jr next
`);
  const table = [first, ...blanks].flatMap((ops) => [...ops.flatMap(bytesOf), 0]);
  if (table.length > out.length - 0x201) throw new Error('a program of too many bytes');
  out.set([...table, 0xff], 0x200);
  return out;
}

const chipOf = (set: GameSet): number => (set.root.startsWith('tnzs_sound') ? 3 : Number(/CHIP = (\d)/.exec(set.root)?.[1] ?? 1));
const dataOf = (all: Sets, set: GameSet, storage: string): number[] => all.data[set.data.find((k) => all.data[k][0] === storage)!][1];

// The memory of each Z80 for its own bytes, and where it keeps what it reads.
const MAIN = [0xe780, 0xe000] as const, SUB = [0xdf80, 0xd000] as const;
const REGISTERS = 0xf300, FLAG = 0xf400, PART = 0xf600;

// The picture: sprites and columns at random, and after each picture other registers, sprites, columns and turns.
function pictureRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const [, wired, colours] = dataOf(all, set, 'board');
  const gfx1 = new Uint8Array(extent(set, 'gfx1'));
  const rows = gfx1.length / 4;
  for (let i = 0; i < rows; i++) {
    const how = r(8), part = r(256);
    for (let k = 0; k < 4; k++) if (how >= 3) gfx1[wired === 1 ? (k >> 1) * 2 * rows + 2 * i + (k & 1) : k * rows + i] = how < 5 ? part & (r(2) * 0xff) : r(256);
  }
  const blanks = Array.from({ length: frames }, (_, k): Op[] => {
    const few = Array.from({ length: 10 }, (): Op[] => { const n = r(512) + 0x800 * r(2); return [0, 0x200, 0x1000, 0x1200].map((at): Op => ({ write: 0xc000 + at + n, value: r(256) })).concat({ write: 0xf000 + (n & 511), value: r(256) }); }).flat();
    return [
      ...(k < 8 ? [{ copy: 0xc000 + 0x400 * k, from: 0x8000 + 0x400 * k, count: 0x400 }] : []), ...few,
      { write: REGISTERS, value: r(4) | (r(3) === 0 ? 0x40 : 0) }, { write: REGISTERS + 1, value: r(128) }, { write: REGISTERS + 2 + 4 * r(63), value: r(256) }, { write: REGISTERS + 3, value: r(256) },
      { write: FLAG, value: r(256) }, ...Array.from({ length: 6 }, (): Op => ({ write: 0xf200 + 16 * r(16) + 4 * r(2), value: r(256) })),
      ...(colours === 1 ? Array.from({ length: 4 }, (): Op => ({ write: 0xf800 + r(1024), value: r(256) })) : []),
    ];
  });
  const maincpu = Uint8Array.from({ length: extent(set, 'maincpu') }, () => r(256));
  const colour: Op[] = [{ copy: colours === 2 ? 0xf000 : 0xf800, from: 0x7800, count: 0x400 }];
  const some = Uint8Array.from({ length: 0x400 }, () => r(256));
  maincpu.set(program(...MAIN, [{ write: PART, value: 0x12 }, ...(colours === 1 ? colour : []), { copy: 0xf000, from: 0xa000, count: 0x300 }], blanks));
  maincpu.set(some, 0x7800);
  const sub = new Uint8Array(extent(set, 'sub'));
  sub.set(colours >= 2 ? program(...SUB, colour, []) : SILENT);
  sub.set(some, 0x7800);
  return { name: `pictures, ${name}`, set: name, storages: { maincpu, sub, mcu: IDLE, audiocpu: SILENT, gfx1, proms: Uint8Array.from({ length: 0x400 }, () => r(256)) }, frames, held: [] };
}

const IDLE = assemble8048('here:   JMP here\n', 0x800);

// The 8742's program: it takes a byte and gives one. For a byte written at the first address, that byte with some bits turned, whose upper half it puts in the status too. For one written at the other, whose upper half it gives
// to port 2, by its lower half: 0 port 2 and the two test inputs, 1 how often it has started, and any other what port 1 has when port 2 has that.
const CONTROLLER = assemble8048(`
        MOV R0, #$30
        INC @R0
loop:   JNIBF loop
        JF1 order
        IN A, DBB
        XRL A, #$5a
        MOV STS, A
        JMP give
order:  IN A, DBB
        OUTL P2, A
        ANL A, #$0f
        JZ inputs
        DEC A
        JZ starts
        IN A, P1
        JMP give
inputs: ORL P2, #$3f
        IN A, P2
        ANL A, #$3f
        JNT0 one
        ORL A, #$40
one:    JNT1 give
        ORL A, #$80
        JMP give
starts: MOV A, @R0
give:   JOBF give
        OUT DBB, A
        JMP loop
`, 0x800);

// How the second Z80 reads the controls and the switches in a vertical blank. A bit of A000 or of the 8742's port 2 locks the coins out where MAME has them locked, which is kept off.
function controlsOf(name: string, set: GameSet, r: (below: number) => number, k: number): Op[] {
  const chip = chipOf(set);
  const ym = (register: number, value: number): Op[] => [{ write: 0xb000, value: register }, { write: 0xb001, value }];
  const port = (register: number): Op[] => [{ write: 0xb000, value: register }, { read: 0xb001 }];
  if (chip === 3) return [0xc000, 0xc001, 0xc002, 0xb002, 0xb003].map((read) => ({ read }));
  const dials = [0, 1, 2, 3].map((x): Op => ({ read: 0xf000 + x }));
  if (chip === 0) {
    const four = Array.from({ length: 4 }, (_, x): Op[] => [...ym(15, 0x40 + x + 4 * r(48)), ...port(14)]).flat();
    return [...[0xc000, 0xc001, 0xc002, 0xc003].map((read) => ({ read })), ...(set.root.includes('VOICE') ? [...ym(7, 0xbf), ...four] : [...port(14), ...port(15)]), ...dials];
  }
  if (chip === 1) {
    const locks = name.startsWith('tnzs') || ['chukatai', 'chukataij'].includes(name) ? 0 : 0xc0;
    const ask = (a: number, value: number): Op[] => [{ while: 0xc001, mask: 2 }, { write: 0xc000 + a, value }, { until: 0xc001, mask: 1 }, { read: 0xc001 }, { read: 0xc000 }, { read: 0xc001 }];
    const again: Op[] = r(6) === 0 ? [{ write: 0xc001, value: locks | 3 }, { write: 0xa000, value: 4 }, { wait: 40 }] : [];
    return [...again, ...[0x0a, 0x0c, 0x0d, 0x07, 0x00, 0x01].flatMap((x) => ask(1, locks | x)), ...ask(0, r(256)), ...port(14), ...port(15), ...dials];
  }
  // Arkanoid's: after each start how many coins give how many credits, few enough to stay below 9, and the three bytes.
  const start: Op[] = k % 9 === 0 ? [{ write: 0xa000, value: 4 }, ...[1 + r(2), 1, 2, 1 + r(2)].map((value): Op => ({ write: 0xc001, value })), ...[1, 0, 0, 0, 0].map((x): Op => ({ read: 0xc000 + x }))] : [];
  return [...start, { read: 0xc001 }, { write: 0xc001, value: 0xc1 }, { read: 0xc000 }, { read: 0xc000 }, { read: 0xc000 },
    ...(r(3) === 0 ? [{ write: 0xc001, value: 0x54 }, { write: 0xc001, value: 0x41 }, { write: 0xc000, value: 0xff }, { read: 0xc000 }] : []), ...(r(3) === 0 ? [{ write: 0xc001, value: 0x15 }] : []), ...dials];
}

// The boards' reads and writes other than pictures. In each vertical blank the first Z80 writes to every memory, then waits until the second has done so too, and reads them, the parts of its
// ROM, and addresses at which there is nothing; once it stops the second, which starts anew. The second reads its ROM's parts and the controls, which change with every frame.
function busRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const [, , colours] = dataOf(all, set, 'board');
  const places = [[0xc000, 0x1000], [0xd000, 0x1000], [0xf000, 0x300], [0xe900, 0x100], ...(colours === 1 ? [[0xf800, 0x400]] : [])];
  const main = Array.from({ length: frames }, (_, k): Op[] => {
    const stops = k === 10, part = r(8);
    const wrote = places.flatMap(([at, count]) => [at + r(count), at + r(count)]);
    const banked = [0x8000 + r(0x4000), 0x8000 + r(0x4000)];
    return [
      { write: PART, value: (stops ? 0 : 0x10) | part }, ...[...wrote, ...(part < 2 ? banked : [])].map((write): Op => ({ write, value: r(256) })), { write: 0xe980, value: r(256) },
      { wait: 1000 }, ...[...wrote, ...banked, 0xbfff, 0xe800 + r(128), 0xe800 + r(128)].map((read): Op => ({ read })),
      ...(r(4) === 0 ? [REGISTERS, FLAG, 0xf500, PART, 0xfc00, ...(colours === 1 ? [] : [0xf800])].map((read): Op => ({ read })) : []), { write: PART, value: (stops ? 0 : 0x10) | (r(2) ? 0 : 1) }, ...banked.map((read): Op => ({ read })),
    ];
  });
  const free = { 0: set.root.includes('VOICE') ? 0x20 : 0x0c, 1: 0, 2: 0, 3: 0x30 }[chipOf(set)]!;
  const sub = Array.from({ length: frames }, (_, k): Op[] => {
    const at = colours === 2 ? 0xf000 + r(0x400) : 0xf800 + r(0x400);
    return [
      { write: 0xa000, value: free | r(4) }, { write: 0xe800 + r(128), value: r(256) }, { write: 0xdc00 + r(0x100), value: r(256) }, ...(colours >= 2 ? [{ write: at, value: r(256) }] : []),
      { read: 0x8000 + r(0x2000) }, { read: 0x9fff }, ...controlsOf(name, set, r, k), ...(chipOf(set) === 3 ? [{ write: 0xb004, value: r(256) }] : []),
      { wait: 900 }, { read: 0xe980 }, { read: at }, { read: 0xa000 }, { read: 0xfc00 },
    ];
  });
  const noise = (storage: string): Uint8Array => Uint8Array.from({ length: extent(set, storage) }, () => r(256));
  const maincpu = noise('maincpu'), second = noise('sub'), audiocpu = noise('audiocpu');
  maincpu.set(program(...MAIN, [{ write: PART, value: 0x12 }], main));
  second.set(program(...SUB, [], sub));
  if (audiocpu.length) audiocpu.set(orders(audioRam(set)).subarray(0, 0x400));
  // Not the controls that turn the dials, which MAME turns by keys of its own.
  const turning = [0, 0];
  const turns = dataOf(all, set, 'turns');
  for (let k = 0; k < 48; k += 12) for (const w of turns.slice(k, k + 2)) if ((w & 0x40) === 0) turning[(w >> 4) & 1] |= 1 << (w & 15);
  return {
    name: `the bus, ${name}`, set: name, storages: { maincpu, sub: second, mcu: CONTROLLER, audiocpu }, frames,
    held: Array.from({ length: frames }, (_, k) => [0, 1].map((n) => (k < 3 ? 0 : r(65536) & (chipOf(set) === 2 && r(3) ? 0xdfff : 0xffff) & ~turning[n]))),
  };
}

const audioRam = (set: GameSet): number => (set.root.includes('BANKED') ? 0xe000 : 0xc000);

// The third Z80's program: it reads a byte of each part of its ROM, keeps every order, and counts 40 of the chip's timer's interrupts.
const orders = (ram: number): Uint8Array => z80(`
        org 0
        di
        im 1
        ld sp, ${ram + 0x1ff0}
        jp start
        org 0x38
        push af
        in a, (2)
        ld (ix+0), a
        inc ix
        pop af
        ei
        ret
        org 0x66
        push af
        ld a, (${ram})
        cp 40
        jr z, done
        inc a
        ld (${ram}), a
        ld a, 0x27
        out (0), a
        ld a, 0x15
        out (1), a
done    pop af
        retn
start   ld ix, ${ram + 0x100}
        ld hl, ${ram + 0x10}
        ld a, 7
        out (0), a
        ld a, 0xff
        out (1), a
        ld a, 14
        out (0), a
        ld b, 0
parts   ld a, b
        out (1), a
        ld a, (0x8123)
        ld (hl), a
        inc hl
        ld a, 0xff
        out (1), a
        ld a, (0xbabc)
        ld (hl), a
        inc hl
        inc b
        ld a, b
        cp 12
        jr nz, parts
        in a, (3)
        ld (hl), a
        ld a, 0x24
        out (0), a
        ld a, 0x80
        out (1), a
        ld a, 0x27
        out (0), a
        ld a, 0x15
        out (1), a
        ei
here    halt
        jr here
`);

// A Z80 program that writes a table's bytes to the YM2203, at B000 or, with `ports`, at its ports 0 and 1: each row of `rows` is the address, a value, and how many units of time to wait
// before the next: 720 cycles, 5 of the chip's samples, or 6000, 7 of those of Kageki's sounds, so that every write falls at the same point between two samples.
type Row = [a: number, value: number, wait: number];
function writer(rows: Row[], ports: boolean, unit: 720 | 6000): Uint8Array {
  const out = z80(`
        org 0
        di
        ld sp, 0xdff0
        ld hl, 0x1000
        ld d, 0xb0
${'        nop\n'.repeat(8)}next    ld e, (hl)
        inc hl
        ld a, (hl)
        inc hl
${ports ? '        ld c, e\n        out (c), a\n        ld a, 0\n        ld a, 0\n        ld a, 0\n' : '        ld (de), a\n'}        ld c, (hl)
        inc hl
        ld b, (hl)
        inc hl
${'        nop\n'.repeat(6)}wait    dec bc
        ld a, b
        or c
        nop
        jr nz, wait
        jr next
`);
  rows.forEach(([a, value, wait], k) => { const n = (unit * wait - (ports ? 120 : 90)) / 30; if (0x1004 + 4 * k <= out.length) out.set([a, value, n & 0xff, n >> 8], 0x1000 + 4 * k); }); // a row takes 90 (120) + 30 n cycles
  return out;
}

// The sounds, at random: the YM2203's voices; Kageki's own sounds, of random bytes, each started while the last one plays or after its end; or the converter's levels. MAME
// gives what is between two samples of Kageki's sounds by a straight line, and the samples themselves only where they start.
function soundRun(all: Sets, name: string, part: 'YM2203' | 'sounds' | 'converter', seed: number, frames: number): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const rows: Row[] = [[0, 0, part === 'sounds' ? 26 : 150]];
  const write = (at: number, value: number, wait = 1): void => { rows.push([0, at, 1], [1, value, wait]); };
  const samples = new Uint8Array(extent(set, 'samples'));
  if (part === 'YM2203') {
    for (let c = 0; c < 3; c++) {
      for (let o = c; o < c + 16; o += 4) { write(0x30 + o, r(128)); write(0x40 + o, r(40)); write(0x50 + o, 0x10 + r(16) + r(4) * 64); write(0x60 + o, r(32)); write(0x70 + o, r(32)); write(0x80 + o, r(256)); }
      write(0xa4 + c, r(64)); write(0xa0 + c, r(256)); write(0xb0 + c, r(64));
    }
    while (rows.length < 1200) write(0x28, (r(3) === 0 ? 0 : r(16) << 4) | r(3), 1 + r(12));
  } else {
    write(7, 0xbf);
    if (part === 'sounds') samples.fill(1, 0xf0, 0x110); // what sound 5, which begins too low to be heard, is as long as
    let at = 0x200;
    for (let k = 0; k < 47 && part === 'sounds'; k++) { // the last byte but the 0 that ends a sound is silent, because MAME does not play it
      const count = 20 + r(600), place = k === 5 ? 0x60 : at;
      samples.set([place & 255, place >> 8], 0x90 + 2 * k);
      for (let i = 0; i < count; i++) samples[0x90 + at + i] = 1 + r(255);
      samples[0x90 + at + count] = 0x80;
      at += count + 2;
    }
    let now = rows.reduce((n, [, , wait]) => n + wait, 0);
    while (rows.length < 1200) {
      const wait = 1 + r(100);
      if (part === 'converter') write(15, r(256), 1 + r(20));
      // A number that ends a sound is written every 20 ms or a multiple of it, because MAME ends it where it last made its samples, which it does then.
      else if (r(6) === 0) { rows.push([0, 15, 40 - (now % 20)], [1, 47 + r(17), wait]); now += 40 - (now % 20) + wait; } else { write(15, r(7) === 0 ? 5 : r(47), wait); now += 1 + wait; }
    }
  }
  const third = chipOf(set) === 3;
  const play = writer(rows, third, part === 'sounds' ? 6000 : 720);
  return {
    name: `the ${part}, ${name}`, set: name, frames, held: [], storages: { maincpu: SILENT, sub: third ? SILENT : play, mcu: IDLE, audiocpu: third ? play : SILENT, samples },
    sound: part === 'YM2203' ? { of: part, rate: 750000, samples: Math.floor((750000 / 18) * frames * 0.016), every: 18, at: 9 }
      : part === 'sounds' ? { of: part, rate: 56000, samples: Math.floor(7000 * frames * 0.016), every: 8, at: 1 } : { of: part, rate: 125000, samples: Math.floor((125000 / 3) * frames * 0.016), every: 3, at: 1, skip: 1 },
  };
}

const PARENTS = ['plumppop', 'extrmatn', 'arknoid2', 'drtoppelj', 'kageki', 'chukatai', 'tnzs', 'kabukiz', 'insectx', 'tnzso'];

export const TNZS: BoardCheck = {
  id: 'tnzs-mame',
  machine: 'tnzs',
  files: ['tnzs/tnzs', 'x1-001/x1-001', 'upd4701/upd4701', 'i8048/i8048', 'z80/z80', 'ym2203/ym2203', 'ym2612/ym2612', 'ym3812/ym3812', 'ay38910/ay38910', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: [...['DSWA', 'DSWB', 'IN0', 'IN1', 'IN2'].map((tag) => ({ tag, bits: 8 })), { tag: 'COIN1', bits: 1 }, { tag: 'COIN2', bits: 1 }],
  frameTicks: () => 101445,
  memory: (set) => [
    { storage: 'board.shared', bytes: 1, cpu: ':maincpu', from: 0xe000, to: 0xe780 }, { storage: 'board.shared', at: 0x800, bytes: 1, cpu: ':maincpu', from: 0xe800, to: 0xefff },
    { storage: 'board.sub_ram', bytes: 1, cpu: ':sub', from: 0xd000, to: 0xdf80 }, ...(chipOf(set) === 3 ? [{ storage: 'ram', bytes: 1 as const, cpu: ':audiocpu', from: audioRam(set), to: audioRam(set) + 0x1fbf }] : []),
  ],
  sound: (_rate, _right, set, of) => (of === 'sounds' ? { first: 1, strobe: 'voice_strobe', signals: ['voice_level'], mix: ([v]) => Math.trunc((v / 32768) * 32767) }
    : of === 'converter' ? { first: 0, strobe: 'fm.strobe', signals: ['converter_level'], mix: ([v]) => Math.trunc((v / 32768) * 32767) }
    : { first: 1, strobe: 'fm.strobe', signals: ['fm.fm'], mix: ([v]) => Math.trunc(Math.max(-1, Math.min(1, Math.fround(Math.fround(v / 32768) * Math.fround(chipOf(set) === 3 ? 2 : set.root.includes('VOICE') ? 0.35 : 0.3)))) * 32767) }),
  runs: (all) => [
    ...PARENTS.slice(0, 9).map((name, k) => pictureRun(all, name, 1 + k, 30)), ...PARENTS.map((name, k) => busRun(all, name, 21 + k, 40)),
    soundRun(all, 'tnzso', 'YM2203', 41, 30), soundRun(all, 'kageki', 'YM2203', 42, 30), soundRun(all, 'tnzs', 'YM2203', 43, 30), soundRun(all, 'kageki', 'sounds', 52, 60), soundRun(all, 'kabukiz', 'converter', 45, 30),
  ],
  seen: [
    { pictures: '940b00200094df6f7e3a00728acff2bb29edce64752a3b999fd8d7302cdd02ba', memory: '0334172469ae6b54624124ded4c9dab628c571d62f5e44a3305baab0eb30a341' },
    { pictures: 'c981df2367d3baeac4e57829206dff66abbed89e332709b8c74a08cf19cc4ab6', memory: '0334172469ae6b54624124ded4c9dab628c571d62f5e44a3305baab0eb30a341' },
    { pictures: '8a11cb819cf362eeb217889f52b16f389e601d7516772605e868d3243ebbf2c2', memory: '0334172469ae6b54624124ded4c9dab628c571d62f5e44a3305baab0eb30a341' },
    { pictures: 'f32cec4b63df3b5ced9f0a30a2d5a498d57862e3ddde0c0d42b488da1eb96191', memory: '0334172469ae6b54624124ded4c9dab628c571d62f5e44a3305baab0eb30a341' },
    { pictures: '74a0e9ab8b1c0a6fc4d6ad8c7ea80b5fa42313516fb9bf44a7984a7ce0d204da', memory: '0334172469ae6b54624124ded4c9dab628c571d62f5e44a3305baab0eb30a341' },
    { pictures: '7fe29e58efdcd418c17d388b77ea9ebe2cb149ea90dd7979fe2c9ffebe04fcaa', memory: '0334172469ae6b54624124ded4c9dab628c571d62f5e44a3305baab0eb30a341' },
    { pictures: 'f25dfdb41d800c9492ef1b2ae3ba82bcea6be08794f2ad150b6066fd00a80158', memory: '97fbe710c18a01cf473c70904c9bbfb54c12173d256690e1ec4569913bc410eb' },
    { pictures: 'f4cc4e7f87b23440885f88273cee0d5d60b539b5686ff738174187d055cdf3c8', memory: '97fbe710c18a01cf473c70904c9bbfb54c12173d256690e1ec4569913bc410eb' },
    { pictures: '0b478686de5cfe3957c8b3da249e643b0b6944b6bed6517a48f87327bbdbaec8', memory: '0334172469ae6b54624124ded4c9dab628c571d62f5e44a3305baab0eb30a341' },
    { pictures: 'cd70213f27e94268ef20d507d89e623def8b6baf5991674f8ef6ec6b4607320f', memory: 'eb2ca9693576be3a13d19e8da81b33784e740af8443d5ed0daa2afee94b96734' },
    { pictures: 'cd70213f27e94268ef20d507d89e623def8b6baf5991674f8ef6ec6b4607320f', memory: '1d069537fbeb71d2f9b919080097f129f2f38494901e156e0a29abe79875883a' },
    { pictures: 'cd70213f27e94268ef20d507d89e623def8b6baf5991674f8ef6ec6b4607320f', memory: '3401b54e63d20331dc9f4d7d83af7e6b46693a592ffda6f672299cfd716b3559' },
    { pictures: 'cd70213f27e94268ef20d507d89e623def8b6baf5991674f8ef6ec6b4607320f', memory: 'cf717db26205adef98e93c4975893e410812a412590264c1d8a1dd0d7c3240ba' },
    { pictures: 'cd70213f27e94268ef20d507d89e623def8b6baf5991674f8ef6ec6b4607320f', memory: '2981ba3e83e80e548a515de90ef8e83d2b6dadc5dd9dd2bbd9cef9fff04ccaa7' },
    { pictures: 'cd70213f27e94268ef20d507d89e623def8b6baf5991674f8ef6ec6b4607320f', memory: 'fb3995fd21e50590dd1e44d8021337fac3c7b3d6b3ddb1c36b46b5cc815cfe4b' },
    { pictures: 'cd70213f27e94268ef20d507d89e623def8b6baf5991674f8ef6ec6b4607320f', memory: '399f4bc90be0340e7ca89810c61fd21860d8255de7a86f974bb0438a8c4dcd46' },
    { pictures: 'cd70213f27e94268ef20d507d89e623def8b6baf5991674f8ef6ec6b4607320f', memory: '534c95d19367c8901ec3f0edbbf69a2ba14ce4b265087917c838272654251224' },
    { pictures: 'cd70213f27e94268ef20d507d89e623def8b6baf5991674f8ef6ec6b4607320f', memory: '2a82f203d3d87246c97c62cf517773088d70b7a92249876f34a0ac76f9ed3497' },
    { pictures: 'cd70213f27e94268ef20d507d89e623def8b6baf5991674f8ef6ec6b4607320f', memory: '64161c7f6dba5e9cd6805238b7341de764de8d3592034f4f6dafac50e393cce6' },
    { pictures: '6171b571f4e158b5ce3dab0e9c565caea7d77906b0dfe0b782c744a741b6c596', memory: 'c3d47046a6fddad2cce4e490b3ed539138dcbb6c50bf4d3e31e121fe892be03d', sound: '733c5e0d2ef6a9a46b10d778cf0245453f9bd6bfd688ab54f388fd9fafbfcc96' },
    { pictures: '6171b571f4e158b5ce3dab0e9c565caea7d77906b0dfe0b782c744a741b6c596', memory: 'c3d47046a6fddad2cce4e490b3ed539138dcbb6c50bf4d3e31e121fe892be03d', sound: 'cefc71cc0ea749cc5f218107800beaf13ab8dec8df21d757095053d1f4e922ce' },
    { pictures: '6171b571f4e158b5ce3dab0e9c565caea7d77906b0dfe0b782c744a741b6c596', memory: '635a774f10cd651b58d24628e329fa4fa12e1051d755f14537546a266aa9bf62', sound: '7bd767ab35f41be04295d3f4fed953ac56a692b39d6e00cb6732fc91ef98793b' },
    { pictures: '9d7fff07db9003d741aa36c2c4b7095e2697ca9f3bc900f29475a38f54217bf6', memory: 'c3d47046a6fddad2cce4e490b3ed539138dcbb6c50bf4d3e31e121fe892be03d', sound: 'a498261eb24fca28547ac9fe5ccb104ddae88989d9846b805e8b16b00d3a9486' },
    { pictures: '6171b571f4e158b5ce3dab0e9c565caea7d77906b0dfe0b782c744a741b6c596', memory: '635a774f10cd651b58d24628e329fa4fa12e1051d755f14537546a266aa9bf62', sound: '608d7b421ee52d6acc61f3cdbf6369f93be0e9484cfa987537c61d55bfa433da' },
  ],
};

export const tnzsMame = checkOf(TNZS);
