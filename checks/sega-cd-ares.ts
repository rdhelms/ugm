// The Sega CD (machines/sega-cd, root sega_cd) against the whole Mega CD of ares (https://github.com/ares-emulator/ares,
// ISC), at revision ARES_REVISION. The corpus is UGM's own, under UGM's licence: in place of Sega's start-up ROM, programs for
// both processors that this file builds (checks/asm68k.ts), and a disc of pseudo-random data and sound. No file of Sega's is
// used. The programs try the registers, the memory that the processors hand over, the picture turner, the interrupts, the
// RF5C164, and the drive with the disc's data, sound and subcode, and log what they read.
//
// A run takes the second processor's RAM, which has its log, but for the page of its stack; the memory that is handed over; the
// battery's RAM, the LC8951's, the RF5C164's; the subcode; the Genesis's RAM, which has the other log, and the video memory; and
// the first samples of the RF5C164's sound and of the disc's from where they begin. Each run has the SHA-256 of those bytes as
// ares gives them, driven by test/genesis-ares-oracle.cpp; test/sega-cd-ares.test.ts compiles ares at that revision
// (fetched at test time, never stored here) and requires that it gives exactly these hashes. The check runs each run on the
// WebAssembly tier and requires the same bytes. The unit of the result is one run.
//
// The runs keep away from what ares has otherwise than UGM: the order of a word's two bytes in the RF5C164's RAM; the
// Genesis's reads of the disc's data; a read by the second processor of the memory that the Genesis has; the table of tracks,
// which ares's drive reads for 96 seconds after power-on unless it is told to stop, and in which ares misses a gap that a file
// holds near the disc's end; what the bus holds where nothing answers.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import { abs, an, Asm68k, d, disp, imm, ind, post } from './asm68k.ts';
import { discImage, type Disc } from './compact-discs.ts';
import { command, control, type Next, range, register, sequence, transfer } from './genesis-ares.ts';
import { FILES as GENESIS } from './genesis-wiring.ts';
import { COUNTS, discFiles, GATE, STACK, startRom, startUpRom, UNIT } from './sega-cd-disc.ts';

export const ARES_REVISION = '99a40a48677075c4b6b120ef69c656fe48fbed98';
export const FILES = [...GENESIS, 'machines/compact-disc/compact-disc.ugm', 'machines/lc8951/lc8951.ugm', 'machines/rf5c164/rf5c164.ugm', 'machines/sega-cd/drive.ugm', 'machines/sega-cd/sega-cd.ugm', 'machines/sega-cd/unit.ugm'];

type Programs = { main: (a: Asm68k, next: Next) => void; second: (a: Asm68k, next: Next) => void };
export type Run = { name: string; rom: () => Uint8Array; disc: () => Disc; frames: number; heard: number }; // heard: how many samples of each sound

// ----- the disc -----

const SECTOR = 2352;
const DATA = 260; // sectors of track 1
const SOUNDS = [180, 200]; // of tracks 2 and 3; the first 40 of track 3 are the gap before it
const GAP = 40;
const bcd = (n: number): number => Math.floor(n / 10) * 16 + (n % 10);

function disc(): Disc {
  const next = sequence(1991);
  const data = new Uint8Array(DATA * SECTOR);
  for (let n = 0; n < DATA; n++) {
    const s = data.subarray(n * SECTOR, (n + 1) * SECTOR);
    for (let k = 16; k < SECTOR; k++) s[k] = next(256);
    s.fill(0xff, 1, 11);
    const t = n + 150;
    s.set([bcd(Math.floor(t / 4500)), bcd(Math.floor(t / 75) % 60), bcd(t % 75), 1], 12);
  }
  const sound = (count: number): Uint8Array => Uint8Array.from({ length: count * SECTOR }, () => next(256));
  const sheet = `FILE "data.bin" BINARY
  TRACK 01 MODE1/2352
    INDEX 01 00:00:00
FILE "second.bin" BINARY
  TRACK 02 AUDIO
    PREGAP 00:02:00
    INDEX 01 00:00:00
FILE "third.bin" BINARY
  TRACK 03 AUDIO
    INDEX 00 00:00:00
    INDEX 01 00:00:${GAP}
`;
  return { sheet, files: new Map([['data.bin', data], ['second.bin', sound(SOUNDS[0])], ['third.bin', sound(SOUNDS[1])]]) };
}
const SECOND = DATA + 150; // where the tracks begin
const THIRD = SECOND + SOUNDS[0] + GAP;

// ----- the programs -----

const LOG = 0x40000; // in the second processor's RAM

// Both processors log at a5. The VDP is in its mode 5, whose frames the runs count.
const tried = (name: string, { main, second }: Programs, frames: number, heard = 0): Run => ({
  name, disc, frames, heard,
  rom() {
    const next = sequence(name.length * 7919);
    return startUpRom((a) => { a.lea(abs(0xff0000), 5); control(a, register(1, 4)); main(a, next); }, (a) => { a.lea(abs(LOG), 5); second(a, next); });
  },
});

// Each waits until the other has come as far: `n` counts the times.
const meet = (a: Asm68k, mine: number, n: number): void => {
  a.move('b', imm(n), disp(mine, 4)).label(`meet${n}`).cmpi('b', n, disp(mine ^ 1, 4)).b('cs', `meet${n}`);
};
const mainMeets = (a: Asm68k, n: number): void => meet(a, 0xe, n);
const secondMeets = (a: Asm68k, n: number): void => meet(a, 0xf, n);
const nothing = (): void => {};

type Access = ['w' | 'b', number, number] | ['r' | 'rb', number]; // a word or a byte written, or read and logged
function accesses(a: Asm68k, list: Access[]): void {
  for (const s of list) {
    if (s[0] === 'w') a.move('w', imm(s[2] & 0xffff), abs(s[1]));
    else if (s[0] === 'b') a.move('b', imm(s[2] & 0xff), abs(s[1]));
    else if (s[0] === 'r') a.move('w', abs(s[1]), post(5));
    else a.move('b', abs(s[1]), post(5)).move('b', imm(0), post(5));
  }
}

// ----- registers -----

const WRITTEN = [0x04, 0x0a, 0x0e, 0x20, 0x22, 0x24, 0x26, 0x28, 0x2a, 0x2c, 0x2e, 0x30, 0x32, 0x4c, 0x4e, 0x58, 0x5a, 0x5c, 0x5e, 0x60, 0x62, 0x64];
const READ = [0x00, 0x02, ...WRITTEN, 0x10, 0x12, 0x14, 0x16, 0x18, 0x1a, 0x1c, 0x1e, 0x50, 0x52, 0x54, 0x56];
const registers = (next: Next): Access[] => range(120).flatMap((): Access[] => {
  const r = UNIT + WRITTEN[next(WRITTEN.length)];
  const lane = next(4);
  return [lane > 1 ? ['w', r, next(0x10000)] : ['b', r + lane, next(256)], ['r', r], ...range(3).map((): Access => ['r', UNIT + READ[next(READ.length)]]), ['rb', UNIT + READ[next(READ.length)] + next(2)]];
});

// ----- the memory that is handed over -----

const shared = (from: number, length: number, count: number) => (next: Next): Access[] => {
  const places = range(count).map(() => from + next(length >> 1) * 2);
  return [
    ...places.flatMap((x): Access[] => [['w', x, next(0x10000)], ['b', places[next(count)] + next(2), next(256)]]),
    ...places.flatMap((x): Access[] => [['r', x], ['rb', x + next(2)]]),
  ];
};
const seconds = shared(0x80000, 0x40000, 30);
const dotsOf = shared(0x80000, 0x40000, 40);
const halfOf = shared(0xc0000, 0x20000, 20);
const mains = shared(0x200000, 0x20000, 20);
const cells = shared(0x220000, 0x20000, 60);

const HANDED: Programs = {
  main(a, next) {
    accesses(a, mains(next));
    accesses(a, [['r', GATE + 2], ['b', GATE + 3, 2], ['r', GATE + 2]]);
    mainMeets(a, 1);
    mainMeets(a, 2); // the second processor has written all of it, and given it back
    accesses(a, [...mains(next), ['r', GATE + 2]]);
    mainMeets(a, 3);
    mainMeets(a, 4); // two halves
    for (let k = 5; k < 13; k += 2) {
      accesses(a, [...mains(next), ...cells(next), ['r', GATE + 2], ['b', GATE + 3, 0], ['r', GATE + 2]]);
      mainMeets(a, k);
      mainMeets(a, k + 1);
      accesses(a, [['r', GATE + 2]]);
    }
  },
  second(a, next) {
    secondMeets(a, 1);
    accesses(a, [['r', UNIT + 2], ...seconds(next), ['b', UNIT + 3, 1], ['r', UNIT + 2]]);
    secondMeets(a, 2);
    secondMeets(a, 3);
    accesses(a, [['b', UNIT + 3, 4], ['r', UNIT + 2]]);
    secondMeets(a, 4);
    for (let k = 5; k < 13; k += 2) {
      const how = ((k - 5) >> 1) << 3;
      if (how < 24) accesses(a, [['b', UNIT + 3, 4 | how | (k >> 1 & 1 ? 0 : 1)], ...halfOf(next), ...dotsOf(next)]);
      secondMeets(a, k);
      accesses(a, [['r', UNIT + 2], ['b', UNIT + 3, 4 | (k >> 1) & 1], ['r', UNIT + 2]]);
      secondMeets(a, k + 1);
    }
  },
};

// The second processor's RAM through the Genesis's window, in each bank, with that processor stopped; and what it cannot write.
const WINDOW: Programs = {
  main(a, next) {
    mainMeets(a, 1);
    a.move('b', imm(3), disp(1, 4)).label('stopped').btst(1, disp(1, 4)).b('eq', 'stopped');
    for (let bank = 1; bank < 4; bank++) accesses(a, [['b', GATE + 3, bank << 6], ['r', GATE + 2], ...shared(0x20000, 0x20000, 20)(next)]);
    accesses(a, [['b', GATE + 2, 0xa0], ['b', GATE + 3, 0], ['b', GATE + 1, 1], ['w', GATE + 6, 0x1234], ['r', GATE + 6], ['r', 0x70], ['r', 0x72]]);
    mainMeets(a, 2);
    accesses(a, range(8).flatMap((k): Access[] => [['w', GATE + 0x10 + 2 * k, next(0x10000)], ['b', GATE + 0x10 + next(16), next(256)]]));
    mainMeets(a, 3);
    accesses(a, range(16).map((k): Access => ['r', GATE + 0x10 + 2 * k]));
  },
  second(a, next) {
    secondMeets(a, 1);
    secondMeets(a, 2);
    accesses(a, [...shared(0x13f00, 0x200, 20)(next), ...range(8).map((k): Access => ['w', UNIT + 0x20 + 2 * k, next(0x10000)]), ...range(12).flatMap((k): Access[] => [['b', 0xfe0001 + 0x202 * k, next(256)], ['rb', 0xfe0001 + 0x202 * k]])]);
    secondMeets(a, 3);
    accesses(a, range(16).map((k): Access => ['r', UNIT + 0x10 + 2 * k]));
  },
};

// ----- the picture turner -----

type Turned = { size: number; cells: number; across: number; down: number; over?: number; offset?: number; steep?: boolean };
// All of the memory is pseudo-random but for the vectors, and pictures are turned into it one after another.
const turned = (scenes: Turned[]): Programs => ({
  main(a) { a.move('b', imm(2), disp(3, 4)); mainMeets(a, 1); },
  second(a, next) {
    secondMeets(a, 1);
    a.lea(abs(0x80000), 0).move('l', imm(0x12345678), d(0)).move('w', imm(0xffff), d(1));
    a.label('fill').move('l', d(0), post(0)).addi('l', 0x9e3779b1, d(0)).swap(0).db('f', 1, 'fill');
    a.moveToSr(imm(0x2000)).move('w', imm(2), disp(0x32, 4));
    for (const [k, s] of scenes.entries()) {
      a.lea(abs(0xb0000), 0);
      for (let line = 0; line < (s.down || 256); line++) {
        const step = (): number => (s.steep ? next(0x10000) : next(0x1000) - 0x800);
        a.dcw(...[next(0x10000), next(0x10000), step(), step()].flatMap((v) => [0x30fc, v & 0xffff])); // move.w #v,(a0)+
      }
      accesses(a, [['b', UNIT + 3, (s.over ?? 0) << 3], ['w', UNIT + 0x58, s.size], ['w', UNIT + 0x5a, next(0x10000)], ['w', UNIT + 0x5c, s.cells], ['w', UNIT + 0x5e, next(0x5000)],
        ['w', UNIT + 0x60, s.offset ?? 0], ['w', UNIT + 0x62, s.across], ['w', UNIT + 0x64, s.down], ['w', UNIT + 0x66, 0xb0000 >> 2 & 0xffff], ['r', UNIT + 0x58]]);
      a.label(`turning${k}`).cmpi('w', k + 1, abs(COUNTS + 2)).b('ne', `turning${k}`);
      accesses(a, [['r', UNIT + 0x58], ['r', UNIT + 0x64]]);
    }
  },
});

// ----- the interrupts -----

const INTERRUPTS: Programs = {
  main(a) {
    for (let k = 0; k < 5; k++) {
      mainMeets(a, 2 * k + 1);
      a.move('b', imm(1), ind(4)).moveq(99, 0).label(`taken${k}`).db('f', 0, `taken${k}`);
      accesses(a, [['rb', GATE], ['b', GATE, 1]]);
      mainMeets(a, 2 * k + 2);
      accesses(a, [['rb', GATE]]);
    }
  },
  second(a) {
    const counts = (): Access[] => range(6).map((k) => ['r', COUNTS + 2 + 2 * k]);
    for (const [k, [mask, sr]] of [[0, 0x2000], [4, 0x2700], [4, 0x2000], [4, 0x2200], [4, 0x2100]].entries()) {
      a.moveToSr(imm(0x2700)).move('w', imm(mask), disp(0x32, 4)).moveToSr(imm(sr));
      secondMeets(a, 2 * k + 1);
      secondMeets(a, 2 * k + 2);
      accesses(a, counts());
    }
    // The timer: each period, by the stopwatch.
    a.moveToSr(imm(0x2000)).move('w', imm(8), disp(0x32, 4));
    for (const [k, period] of [1, 2, 7, 60, 255].entries()) {
      a.clr('w', abs(COUNTS + 6)).move('b', imm(period), disp(0x31, 4)).label(`first${k}`).tst('w', abs(COUNTS + 6)).b('eq', `first${k}`);
      a.move('w', disp(0x0c, 4), d(3)).clr('w', abs(COUNTS + 6)).label(`later${k}`).cmpi('w', 8, abs(COUNTS + 6)).b('ne', `later${k}`);
      a.move('w', disp(0x0c, 4), d(4)).sub('w', d(3), 4).andi('w', 0xffe, d(4)).move('w', d(4), post(5)).move('b', imm(0), disp(0x31, 4));
    }
  },
};

// ----- the RF5C164 -----

const PCM = 0xff0001;
const samplesPlayed: Programs = {
  main: nothing,
  second(a, next) {
    const set = (r: number, v: number): void => { a.move('b', imm(v), abs(PCM + 2 * r)).nop().nop(); };
    // Sounds of 4 KiB in each bank, with an end within them; the last bank has two ends that follow each other.
    for (let bank = 0; bank < 16; bank++) {
      set(7, bank);
      a.lea(abs(PCM + 0x2000), 0).move('w', imm(0xfff), d(0)).move('l', imm(next(0x7fffffff)), d(1));
      a.label(`wave${bank}`).move('b', d(1), ind(0)).addq('w', 2, an(0)).move('l', d(1), d(2)).lsl('l', 3, 2).add('l', d(2), 1).addi('l', 0x3571, d(1)).db('f', 0, `wave${bank}`);
      const end = 0x400 + next(0x800);
      a.move('b', imm(0xff), abs(PCM + 0x2000 + 2 * end));
      if (bank === 15) a.move('b', imm(0xff), abs(PCM + 0x2000 + 2 * (end + 1)));
      accesses(a, range(4).map((): Access => ['rb', PCM + 0x2000 + 2 * next(0x1000)]));
    }
    for (let v = 0; v < 8; v++) {
      set(7, 0xc0 | v);
      const loop = v === 7 ? 0xf400 : next(0x10000);
      for (const [r, value] of [next(256), next(256), next(256), next(16), loop & 0xff, loop >> 8, v === 7 ? 0xf0 : next(256)].entries()) set(r, value);
      accesses(a, [['rb', PCM + 0x20 + 4 * v], ['rb', PCM + 0x22 + 4 * v]]);
    }
    set(8, 0x00);
    a.move('w', imm(0x6000), d(0)).label('plays').db('f', 0, 'plays');
    set(8, 0x5a);
  },
};

// ----- the drive -----

// Sends a command of digits, waits for the interrupt after its answer, and logs the answer.
const tells = (a: Asm68k, digits: number[], log = true): void => {
  const all = [...digits, ...range(9 - digits.length).map(() => 0)];
  all.push(15 - (all.reduce((x, y) => x + y, 0) & 15) & 15);
  const l = `told${a.here}`;
  a.clr('w', abs(COUNTS + 8));
  for (let k = 0; k < 10; k += 2) a.move('w', imm(all[k] << 8 | all[k + 1]), disp(0x42 + k, 4));
  a.label(l).tst('w', abs(COUNTS + 8)).b('eq', l);
  if (log) for (let k = 0; k < 10; k += 2) a.move('w', disp(0x38 + k, 4), post(5));
};
const place = (sector: number): number[] => { const n = sector + 150; return [Math.floor(n / 4500), Math.floor(n / 75) % 60, n % 75].flatMap((v) => [Math.floor(v / 10), v % 10]); };
const speak = (a: Asm68k, more = 0): void => {
  a.moveToSr(imm(0x2000)).move('w', imm(0x10 | more), disp(0x32, 4)).move('b', imm(4), disp(0x37, 4));
  tells(a, [1], false);
  tells(a, [0], false);
  tells(a, [0], false);
  tells(a, [0], false);
};
const COMMANDS: Programs = {
  main: nothing,
  second(a) {
    speak(a);
    for (const kind of [0, 1, 2, 3, 4, 6]) tells(a, [2, 0, 0, kind]);
    for (const track of [1, 2, 3]) tells(a, [2, 0, 0, 5, 0, track]);
    for (const [sector, then] of [[100, 4], [SECOND + 30, 3], [5, 3], [SECOND + 100, 3], [THIRD + 60, 4], [DATA - 4, 3]]) {
      tells(a, [then, 0, ...place(sector)]);
      for (let k = 0; k < 18; k++) tells(a, k === 14 ? [6] : k === 16 ? [7] : k % 3 === 0 ? [0] : [2, 0, 0, k % 3 - 1]);
      a.move('w', disp(0x36, 4), post(5));
    }
    tells(a, [10, 0, 0, 0, 0, 1]);
    tells(a, [2]);
    a.move('b', imm(1), disp(0x4b, 4)); // a wrong sum
    a.move('w', disp(0x38, 4), post(5));
    tells(a, [6]);
    tells(a, [5]);
  },
};

// Data: some sectors from the disc, sent to each memory and read by the second processor.
const chip = (a: Asm68k, from: number, ...values: number[]): void => { a.move('b', imm(from), disp(5, 4)); for (const v of values) a.move('b', imm(v), disp(7, 4)); };
const chipRead = (a: Asm68k, from: number, count: number): void => { a.move('b', imm(from), disp(5, 4)); for (let k = 0; k < count; k++) a.move('b', disp(7, 4), post(5)); };
const sectors = (a: Asm68k, n: number): void => { const l = `sectors${a.here}`; a.clr('w', abs(COUNTS + 10)).label(l).cmpi('w', n, abs(COUNTS + 10)).b('ne', l).move('b', imm(15), disp(5, 4)).move('b', disp(7, 4), post(5)); };
const READS: Programs = {
  main(a) { a.move('b', imm(2), disp(3, 4)); mainMeets(a, 1); },
  second(a) {
    secondMeets(a, 1);
    speak(a, 0x20);
    chip(a, 15, 0);
    chip(a, 1, 0x20);
    chip(a, 8, 0x00, 0x00, 0x84, 0x00, 0x00, 0x20); // the write address, the controls, and the block's
    tells(a, [3, 0, ...place(40)]);
    const l = 'one';
    a.clr('w', abs(COUNTS + 10)).label(l).tst('w', abs(COUNTS + 10)).b('eq', l);
    chipRead(a, 1, 1);
    chipRead(a, 4, 12);
    for (let k = 0; k < 3; k++) {
      sectors(a, 1);
      chipRead(a, 4, 12);
    }
    chip(a, 10, 0x80); // the next ones are not kept
    // The last sector kept begins at 2000 + 4 * 2352, of which 4 bytes are its header.
    const at = 0x2000 + 4 * SECTOR + 4;
    const send = (memory: number, to: number, bytes: number): void => {
      a.move('b', imm(memory), disp(4, 4)).move('w', imm(to >> 3), disp(0x0a, 4));
      chip(a, 1, 0x62, (bytes - 1) & 0xff, (bytes - 1) >> 8, at & 0xff, at >> 8, 0);
    };
    const over = (): void => { const w = `over${a.here}`; a.label(w).btst(7, disp(4, 4)).b('eq', w).move('w', disp(4, 4), post(5)).move('w', disp(0x0a, 4), post(5)); chip(a, 7, 0); };
    send(5, 0x30000, 2048); over();
    send(7, 0x12340, 1000); over();
    send(7, 0x20008, 2335); over();
    send(3, 0, 64);
    a.move('w', disp(4, 4), post(5));
    for (let k = 0; k < 34; k++) a.move('w', disp(8, 4), post(5));
    a.move('w', disp(4, 4), post(5));
    a.move('b', imm(0x1c), disp(3, 4)); // two halves, which no transfer minds
    send(7, 0x4000, 512); over();
    chip(a, 15, 0);
    chipRead(a, 1, 14);
    tells(a, [6]);
    tells(a, [2]);
  },
};

const SOUND: Programs = {
  main: nothing,
  second(a) {
    speak(a, 0x40);
    a.move('w', imm(0x4000), disp(0x34, 4));
    tells(a, [4, 0, ...place(THIRD - 25)]);
    for (let k = 0; k < 14; k++) tells(a, [2]);
    a.clr('w', abs(COUNTS + 12));
    tells(a, [7]);
    a.label('begins').cmpi('w', 30, abs(COUNTS + 12)).b('ne', 'begins').moveq(12, 0).label('between').db('f', 0, 'between').move('w', imm(0x1000), disp(0x34, 4)).move('w', disp(0x68, 4), post(5));
    a.lea(disp(0x100, 4), 0).moveq(63, 0).label('words').move('w', post(0), post(5)).db('f', 0, 'words');
    a.label('goes').cmpi('w', 50, abs(COUNTS + 12)).b('ne', 'goes').move('w', disp(0x68, 4), post(5));
    tells(a, [6]);
  },
};

// The VDP's transfers from the memory that is handed over, in one piece and in halves.
const TRANSFERS: Programs = {
  main(a, next) {
    control(a, register(0, 4), register(1, 0x14), register(12, 0x81), register(15, 2));
    a.lea(abs(0x200000), 0).move('w', imm(0x7fff), d(0)).move('l', imm(0x89abcdef), d(1)).label('fill').move('l', d(1), post(0)).addi('l', 0x13579bd, d(1)).db('f', 0, 'fill');
    transfer(a, 0x200402, 0x400, command(1, 0));
    transfer(a, 0x20ff00 + 2 * next(100), 300, command(1, 0x2000));
    mainMeets(a, 1);
    mainMeets(a, 2);
    transfer(a, 0x201002, 0x400, command(1, 0x4000));
    transfer(a, 0x221002, 0x1000, command(1, 0x8000));
    transfer(a, 0x23c002, 0x800, command(1, 0xc000));
  },
  second(a) { secondMeets(a, 1); a.move('b', imm(4), disp(3, 4)); secondMeets(a, 2); },
};

export const RUNS: Run[] = [
  tried('the registers, by words and bytes', { main: nothing, second: (a, next) => accesses(a, registers(next)) }, 6),
  tried('the memory that is handed over, in one piece and in halves', HANDED, 8),
  tried('the second processor\'s RAM from the Genesis, and what is guarded of it', WINDOW, 6),
  tried('stamps of 16 x 16 on a small map, turned', turned([{ size: 0, cells: 9, across: 80, down: 48 }, { size: 1, cells: 5, across: 100, down: 30, offset: 13 }]), 30),
  tried('stamps of 32 x 32 on a small map, turned', turned([{ size: 2, cells: 9, across: 64, down: 40, over: 1 }, { size: 3, cells: 31, across: 120, down: 33, over: 2, offset: 5, steep: true }]), 30),
  tried('stamps of 16 x 16 on a large map, turned', turned([{ size: 4, cells: 7, across: 80, down: 48, steep: true }, { size: 5, cells: 5, across: 100, down: 30, over: 3 }]), 30),
  tried('stamps of 32 x 32 on a large map, turned', turned([{ size: 6, cells: 9, across: 88, down: 32, steep: true, offset: 63 }, { size: 7, cells: 12, across: 120, down: 33, over: 1 }]), 30),
  tried('the interrupts of the Genesis and of the timer', INTERRUPTS, 20),
  tried('the RF5C164 plays eight voices', samplesPlayed, 40, 3000),
  tried('the drive\'s commands and answers', COMMANDS, 170),
  tried('the disc\'s data, kept and sent', READS, 50),
  tried('the disc\'s sound, softer after a while, and its subcode', SOUND, 90, 29000),
  tried('the VDP\'s transfers from the memory that is handed over', TRANSFERS, 12),
  { name: 'UGM\'s disc, which Play serves', rom: startRom, disc: discFiles, frames: 110, heard: 20000 },
];

// What ares gives for each run, driven by test/genesis-ares-oracle.cpp.
export const ARES_SAW: string[] = [
  'fb05692ad21c6256f46dbae10faacd1ff8101e39bdf31e04621cd8649df69f0c',
  '833b0f5d861921b28f3a8c2817593eda096c5cb0b17816d43ef1c190ff4f44fc',
  '2eabc44adefaaae5d0c0ec55cdd220de692c456b4ea02bc971332ac447d90138',
  '8cf09e60e75f99760c19ff028107e0a2958c8b7c4258ab1378bb2fc96f8540bc',
  '57492af3672c62490235d3022a82359e1a096e208744d7daa66b4a3a5e20ffbd',
  'f02c6e4eccc802f77e445e56866987f8be307cabd09e4feb0cceab83cc717cc8',
  '89ad63698c293fc41fb6a8c254e409f167299adeaab053d7ceae65cecb703679',
  'e449254fb777bc47d3daed4344baa654b37b919b272a233b317ad7ac7d45e949',
  '5366dbcd2b84dd0a7bd41bf502c4249be05b5d725387ac6ed51e5e992755166b',
  'a19ce0db6eea423ad2561f31952f87b3447b4363d53495b96fc3e0448920c17c',
  '3580a5b27efa6843579fe1f65b9bea1317281b78a8bb588400cdecbfc12db340',
  'c14a6a8da26d284fe53e592684c6c7891fbf4c0ea66f01cfb181f26bc4567bf8',
  '7d5031d868a5dfe10183951f43a9d76b715693e5d4cde3a3eab837c058b83d5e',
  '30d3eaa6f39a09b1a5dc033eacf3c4ad88af77cea33977543d03ace0db775c63',
];

// ----- the console -----

const FRAME = 400000; // more ticks than a frame has
const LATER = 7962; // the ticks of 10 lines: ares ends a frame so much later than this Genesis

// The run's bytes, as the driver of ares lays them out.
export function saw(s: Session, run: Run): Uint8Array {
  s.load('start_rom', run.rom());
  s.load('disc', discImage(run.disc()));
  const sounds = [new Uint8Array(4 * run.heard), new Uint8Array(4 * run.heard)];
  const at = [0, 0];
  for (let frame = 0; frame <= run.frames; frame++) {
    for (const audio of (frame < run.frames ? s.run(FRAME, { untilFrame: true }) : s.run(LATER)).audio) {
      const which = audio.name === 'samples' ? 0 : audio.name === 'disc_sound' ? 1 : -1;
      if (which < 0) continue;
      const [left, right] = audio.channels;
      for (let k = 0; k < left.length; k++) {
        if ((at[which] === 0 && left[k] === 0 && right[k] === 0) || at[which] >= sounds[which].length) continue;
        for (const v of [left[k], right[k]]) { sounds[which][at[which]++] = v & 0xff; sounds[which][at[which]++] = (v >> 8) & 0xff; }
      }
    }
  }
  const memory = (path: string): Uint32Array => {
    const slot = s.machine.memSlot(path);
    const cells = new Uint32Array(s.design.mems[slot].size);
    s.machine.copyMemory(slot, cells);
    return cells;
  };
  const subcode = [...memory('unit.subcode')].flatMap((w) => [w >> 8, w & 0xff]);
  const parts = [memory('unit.ram'), memory('unit.shared'), memory('unit.kept'), memory('unit.drive.chip.buffer'), memory('unit.pcm.ram'), subcode, memory('board.ram'), memory('board.vdp.vram'), ...sounds];
  return withoutStacks(joined(parts));
}
function joined(parts: ArrayLike<number>[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
// What an interrupt finds on the stack is where a program waited, which is not compared.
export const withoutStacks = (bytes: Uint8Array): Uint8Array => bytes.fill(0, STACK, STACK + 0x100);

export const segaCdAres: Check = {
  id: 'sega-cd-ares',
  machine: 'sega-cd',
  async run(env: CheckEnv, units): Promise<CheckResult> {
    const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'sega_cd');
    const items: ItemResult[] = [];
    for (const [k, run] of RUNS.entries()) {
      if (units && !units.includes(run.name)) continue;
      const ok = sha256(saw(new Session(design, wasm), run)) === ARES_SAW[k];
      items.push({ id: run.name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['the memories or the sounds differ from ares\'s'] });
    }
    return { check: this.id, unit: 'run', items };
  },
};
