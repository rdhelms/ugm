// The whole Saturn (machines/saturn) against Ymir's (checks/saturn-ymir.ts), each started by UGM's own start-up program
// (checks/saturn-start-rom.ts) with a disc of UGM's own. Each unit is a disc whose program tries one part of the console and
// keeps a log (checks/saturn-order-program.ts); what is compared is that log, after a time that every one of them has ended in.
//
// Not logged, because Ymir's differ and nothing else supports them: the lower bits of the manager's state register and three of its
// answer's bytes (the country, the console's clock and its resets); what pads answer to a program that reads them
// itself with both of their select lines low; the drive's own version numbers and where its image of a single track ends; the drive's
// state while its head moves and before it gives the list of tracks; copies of blocks inside the drive, which Ymir does not make; and
// moves that a timer or the end of a drawing starts, of which Ymir leaves out most.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { saturnDisc } from './saturn-disc.ts';
import { DONE, LOG, Orders, SHARED, START, orderProgram } from './saturn-order-program.ts';
import { startRom } from './saturn-start-rom.ts';
import { checkOf, type Comparison } from './saturn-ymir.ts';

const SCU = 0x25fe0000;
const VDP1 = 0x25c00000;
const VDP1_REGISTERS = 0x25d00000;
const VDP2 = 0x25f80000;
const SOUND = 0x25a00000;
const DATA = 0x25818000; // the drive's data
const HIRQ = 0x25890008;
const FUNCTIONS = 0x06000300; // where the addresses of the start-up program's functions are
const TURN = 0x26060000; // a part of the main RAM that no program is in
const words = (count: number, f: (i: number) => number): number[] => Array.from({ length: count }, (_, i) => f(i) >>> 0);

// ----- the programs -----

// Lets interrupts come, but for those of a mask.
const allow = (o: Orders, which: number): Orders => o.call(FUNCTIONS + 0x44, ~which, 0).mask(0);
const forbid = (o: Orders): Orders => o.mask(15).call(FUNCTIONS + 0x44, -1, 0xbfff);

function interrupts(): Orders {
  const o = new Orders().handlers().put(VDP2, 0x8000, 'w').see(0x06000348).see(SCU + 0xa0).see(SCU + 0xc8);
  o.pictures(1).put(SCU + 0x90, 100).put(SCU + 0x94, 50).put(SCU + 0x98, 1).put(SCU + 0xa4, 0);
  forbid(allow(o, 0x3fff).pictures(10)).line(0).line(1).counts(0, 2).counts(3, 1);
  // Those that come while none is taken are kept.
  o.put(SCU + 0xa4, 0).pictures(1).see(SCU + 0xa4, 'l', 0x3fff).put(SCU + 0x98, 0);
  forbid(allow(o, 1).idle(200)).counts(0, 1).see(SCU + 0xa4, 'l', 0x3fff).put(SCU + 0xa4, ~4).see(SCU + 0xa4, 'l', 0x3fff);
  // A move on each of the SCU's three channels, and the end of a drawing.
  o.put(SCU + 0xa4, 0).copy(TURN, words(64, (i) => i * 0x01010101));
  allow(o, 0xe00);
  for (let k = 0; k < 3; k++) {
    const r = SCU + 0x20 * k;
    o.put(r, TURN).put(r + 4, VDP1 + 0x10000 + k * 256).put(r + 8, 256).put(r + 12, 0x101).put(r + 0x14, 7).put(r + 0x10, 0x101).idle(6000).see(VDP1 + 0x10000 + k * 256 + 252).counts(9, 3);
  }
  allow(o, 0x2000).put(VDP1, 0x8000, 'w').put(VDP1_REGISTERS + 4, 1, 'w').idle(6000).counts(13, 1).see(VDP1_REGISTERS + 0x10, 'w');
  return forbid(o);
}

// Moves that an event starts: each picture's end and begin, and each line's end.
function events(): Orders {
  const o = new Orders().put(VDP2, 0x8000, 'w').copy(TURN, words(64, (i) => 0x01020304 + i * 0x04040404));
  [0, 1, 2].forEach((starts, i) => {
    const r = SCU + 0x20 * i;
    const to = VDP1 + 0x20000 + i * 0x1000;
    const goesOn = starts === 2 ? 0 : (1 << 16) | (1 << 8);
    o.pictures(1).put(r, TURN).put(r + 4, to).put(r + 8, 16).put(r + 12, 0x101).put(r + 0x14, goesOn | starts).put(r + 0x10, 0x100).pictures(3).put(r + 0x10, 0);
    o.see(r).see(r + 4).see(to + (goesOn ? 32 : 0));
  });
  return o;
}

function lines(): Orders {
  const o = new Orders().handlers();
  for (const mode of [0, 1]) {
    o.put(VDP2, 0x8000 | mode, 'w').put(VDP2 + 0xe, 0, 'w').pictures(2);
    for (let k = 0; k < 5; k++) {
      o.put(SCU + 0x90, k).put(SCU + 0x94, 10).put(SCU + 0x98, k === 4 ? 0x101 : 1).pictures(1).put(SCU + 0xa4, 0);
      forbid(allow(o, 0x1b).pictures(2));
      for (const i of [0, 1, 3, 4]) o.line(i);
      o.counts(0, 2).counts(3, 2);
    }
  }
  return o;
}

const [ANSWER, GIVEN] = [(i: number): number => 0x20100021 + 2 * i, (i: number): number => 0x20100001 + 2 * i];
const SMPC_STATE = 0x20100061;
const asks = (o: Orders, a: number, b: number): Orders => o.put(GIVEN(0), a, 'b').put(GIVEN(1), b, 'b').put(GIVEN(2), 0xf0, 'b').manager(0x10);
function manager(): Orders {
  const o = new Orders().handlers();
  allow(o, 0x80).pictures(1);
  asks(o, 1, 8).see(SMPC_STATE, 'b', 0xe0).see(ANSWER(8), 'b');
  for (let i = 12; i < 16; i++) o.see(ANSWER(i), 'b');
  o.see(ANSWER(31), 'b').counts(7, 1).put(GIVEN(0), 0x80, 'b').idle(200000).counts(7, 1);
  for (let i = 0; i < 8; i++) o.see(ANSWER(i), 'b');
  asks(o, 0, 8).see(SMPC_STATE, 'b', 0xe0).counts(7, 1);
  for (let i = 0; i < 8; i++) o.see(ANSWER(i), 'b');
  // The first pad, read by the program itself.
  o.put(0x2010007d, 3, 'b').put(0x20100079, 0x60, 'b');
  for (const i of [2, 3]) o.put(0x20100075, i << 5, 'b').see(0x20100075, 'b', 0x7f);
  o.put(0x2010007d, 0, 'b');
  // What the manager keeps for the person, and its clock.
  for (let i = 0; i < 4; i++) o.put(GIVEN(i), 0x11 * (i + 1), 'b');
  asks(o.manager(0x17), 1, 0);
  for (let i = 12; i < 16; i++) o.see(ANSWER(i), 'b');
  [0x20, 0x24, 0x42, 0x29, 0x23, 0x59, 0x58].forEach((v, i) => o.put(GIVEN(i), v, 'b'));
  asks(o.manager(0x16).pictures(150), 1, 0);
  for (let i = 1; i < 7; i++) o.see(ANSWER(i), 'b');
  return forbid(o);
}

function secondProcessor(): Orders {
  const o = new Orders().second().copy(SHARED, [0, 0, 0, 0]).manager(3).manager(2).idle(20000).see(SHARED);
  for (let k = 1; k < 4; k++) o.put(SHARED + 12, k * 7).put(0xfffffe11, 0, 'b').put(0x21000000, 1, 'w').await(0xfffffe11, 0x80, 0x80, 'b').see(SHARED + 4).see(SHARED + 8);
  o.manager(3).put(SHARED + 4, 0).put(0x21000000, 1, 'w').idle(2000).see(SHARED + 4);
  // The faster and the slower clock.
  for (const fast of [1, 0]) o.see(0x06000324).call(FUNCTIONS + 0x20, fast).see(0x06000324);
  // Flags that the processors share.
  o.call(FUNCTIONS + 0x30, 5).call(FUNCTIONS + 0x30, 5).call(FUNCTIONS + 0x34, 5, 0).call(FUNCTIONS + 0x30, 5);
  return o;
}

// The sound processor counts timer A's interrupts, writes what the chip monitors, and answers the main processor.
function soundProcessor(): Orders {
  const code = [
    0x46fc, 0x2700, // MOVE #2700h,SR
    0x33fc, 0x0040, 0x0010, 0x0422, // MOVE.W #40h,100422h: forgets timer A
    0x33fc, 0x0040, 0x0010, 0x0426, // the interrupt of timer A is at level 2
    0x33fc, 0x07f0, 0x0010, 0x0418,
    0x33fc, 0x0040, 0x0010, 0x041e,
    0x46fc, 0x2000,
    0x60fe, // stays here
  ];
  const handler = [
    0x33fc, 0x0040, 0x0010, 0x0422,
    0x33fc, 0x07f0, 0x0010, 0x0418,
    0x5279, 0x0000, 0x0700, // ADDQ.W #1,700h
    0x33f9, 0x0010, 0x0408, 0x0000, 0x0702, // MOVE.W 100408h,702h
    0x33fc, 0x0020, 0x0010, 0x042e, // an interrupt for the main processor: MCIRE forgets, MCIPD asks
    0x33fc, 0x0020, 0x0010, 0x042c,
    0x4e73,
  ];
  const o = new Orders().handlers().manager(7).put(0x25b00400, 0x20f, 'w');
  for (let i = 0; i < 0x100; i += 2) o.put(SOUND + i * 2, 0);
  o.put(SOUND, 0x1000).put(SOUND + 4, 0x400).put(SOUND + 26 * 4, 0x500).put(SOUND + 0x700, 0);
  code.forEach((w, i) => o.put(SOUND + 0x400 + 2 * i, w, 'w'));
  handler.forEach((w, i) => o.put(SOUND + 0x500 + 2 * i, w, 'w'));
  o.put(0x25b0042a, 0x20, 'w');
  allow(o, 0x40).manager(6).pictures(20).manager(7);
  // Timer A's 16 steps of 128 samples each: 21 interrupts a second.
  return forbid(o).see(SOUND + 0x700, 'w', 0xfffe).counts(6, 1);
}

const RESTS = 30; // pictures after which the drive has come to rest behind the program's file
const partition = (o: Orders, n: number): Orders => o.drive(0x5100, 0, n << 8, 0);
function driveCommands(): Orders {
  const o = new Orders().pictures(RESTS).drive(0x0301).drive(0x0302);
  o.put(HIRQ, 0xfffd, 'w').drive(0x0200, 0, 0, 0, 0x0fffffff).await(HIRQ, 2, 2).fold(DATA, 101).see(DATA, 'l', 0).drive(0x0600, 0, 0, 0, 0xff000000).drive(0x0600);
  o.drive(0x48fc).drive(0x5000).drive(0x3000, 0, 0x0300).drive(0x3100);
  o.drive(0x4000, 0x0100, 0x0300, 0x0020).drive(0x4100, 0, 0x0300).drive(0x4212, 0x3456, 0x0378, 0x9abc).drive(0x4300, 0, 0x0300);
  o.drive(0x4440, 0, 0x0300).drive(0x4500, 0, 0x0300).drive(0x4603, 0x0709, 0x0300).drive(0x4700, 0, 0x0300);
  for (const how of [0x04, 0x40, 0x80, 0x10, 0x20]) o.drive(0x4800 | how).drive(0x5000).drive(0x4700, 0, 0x0300).drive(0x4100, 0, 0x0300).drive(0x4500, 0, 0x0300).drive(0x3100);
  return o;
}
const LOADED = 166; // the place of a disc's sector 16, as the drive counts
function driveBlocks(): Orders {
  const o = new Orders().pictures(RESTS).drive(0x48fc).drive(0x3000, 0, 0x0300);
  // The third filter lets two sectors through to one partition, and gives the others to the ninth.
  o.drive(0x4000, LOADED, 0x0300, 2).drive(0x4440, 0, 0x0300).drive(0x4603, 0x0709, 0x0300).drive(0x4603, 0x09ff, 0x0900).drive(0x6000);
  o.put(HIRQ, ~0x10, 'w').drive(0x1080, LOADED - 2, 0x0080, 8, 0, 0).await(HIRQ, 0x10, 0x10).pictures(60);
  for (const n of [7, 9, 3]) partition(o, n);
  o.drive(0x3200).drive(0x5000).drive(0);
  o.drive(0x5200, 0, 0x0900, 6).drive(0x5300).drive(0x5400, 2, 0x0900).drive(0x5400, 9, 0x0900);
  o.put(HIRQ, ~0x82, 'w').drive(0x6100, 1, 0x0900, 2).await(HIRQ, 2, 2).fold(DATA, 1024).drive(0x0600).see(HIRQ, 'w', 0x82);
  partition(o, 9).drive(0x6300, 0, 0x0700, 1).await(HIRQ, 2, 2).fold(DATA, 512).drive(0x0600);
  partition(o, 7).drive(0x6200, 0, 0x0900, 1);
  partition(o, 9);
  // Blocks that the processor writes.
  o.drive(0x6400, 0, 0x0500, 1).await(HIRQ, 2, 2);
  for (let i = 0; i < 512; i++) o.put(DATA, i * 0x10001);
  o.drive(0x0600);
  return partition(o, 5).drive(0x6100, 0, 0x0500, 1).await(HIRQ, 2, 2).fold(DATA, 512).drive(0x0600);
}
function driveFiles(): Orders {
  const o = new Orders().pictures(RESTS).drive(0x48fc).put(HIRQ, ~0x200, 'w').drive(0x7000, 0, 0xff, 0xffff, 0, 0).await(HIRQ, 0x200, 0x200).drive(0x7200);
  for (let i = 0; i < 4; i++) o.put(HIRQ, ~2, 'w').drive(0x7300, 0, 0, i, 0xffff).await(HIRQ, 2, 2).fold(DATA, 3).drive(0x0600);
  o.put(HIRQ, ~0x200, 'w').drive(0x7400, 0, 0x0200, 3, 0, 0).await(HIRQ, 0x200, 0x200);
  partition(o, 2).drive(0x5400, 0, 0x0200).drive(0x3100);
  o.put(HIRQ, ~2, 'w').drive(0x6100, 0, 0x0200, 2).await(HIRQ, 2, 2).fold(DATA, 1024).drive(0x0600);
  return o.drive(0x7500, 0, 0, 0, 0, 0).drive(0x11ff, 0xffff, 0, 0, 0, 0).pictures(5).drive(0, 0, 0, 0, 0xf000);
}
// The start-up program's functions that have no other test here, and the moves that a list gives.
function graphics(): Orders {
  const o = new Orders().copy(TURN, words(128, (i) => i * 0x00010203 + 0x04050607));
  o.copy(TURN + 0x1000, [64, VDP1 + 0x30000, TURN & 0x0fffffff, 128, VDP1 + 0x30100, (TURN & 0x0fffffff) + 64, 32, VDP1 + 0x30200, 0x80000000 | ((TURN & 0x0fffffff) + 8)]);
  o.copy(VDP1 + 0x30200, [0, 0, 0, 0, 0, 0, 0, 0, 0]).put(SCU + 4, 0x06061000).put(SCU + 12, 0x101).put(SCU + 0x14, 0x01000007).put(SCU + 0x10, 0x101).idle(20000).fold(VDP1 + 0x3003c, 1).see(VDP1 + 0x3017c).see(VDP1 + 0x3021c).see(VDP1 + 0x30220);
  return o;
}

const PROGRAMS: [string, () => Orders, number][] = [
  ['interrupts, and moves that a program starts', interrupts, 4],
  ['moves that events start', events, 4],
  ['the lines on which interrupts come', lines, 5],
  ['the manager: pads, clock and settings', manager, 6],
  ['the second processor', secondProcessor, 4],
  ['the sound processor and its timer', soundProcessor, 4],
  ['moves that a list gives', graphics, 3],
  ["the disc drive's answers", driveCommands, 4],
  ["the disc drive's blocks", driveBlocks, 7],
  ["the disc drive's directory and files", driveFiles, 6],
];
const PICTURES = 60;
const LOGGED = 512;

export const programDisc = (unit: number): Uint8Array => saturnDisc(PROGRAMS[unit][0].toUpperCase(), START, [
  { name: 'A.BIN', data: orderProgram(PROGRAMS[unit][1]()) },
  { name: 'ONE.DAT', data: Uint8Array.from({ length: 7000 }, (_, i) => i * 3 + (i >> 9)) },
  { name: 'TWO.DAT', data: Uint8Array.from({ length: 30000 }, (_, i) => i * 5 + (i >> 9)) },
], 200);

const logged = (words: ArrayLike<number>): ArrayLike<number> => {
  const all = Array.from(words);
  const end = all.indexOf(DONE);
  return end < 0 ? [] : all.slice(0, end + 1);
};

export const SATURN_FILES = [
  'compact-disc/compact-disc', 'm68000/m68000', 'saturn/saturn', 'saturn/smpc', 'saturn-cd/saturn-cd', 'saturn-scu/dsp', 'saturn-scu/saturn-scu', 'saturn-vdp1/saturn-vdp1', 'saturn-vdp2/saturn-vdp2', 'scsp/scsp', 'sh2/sh2',
].map((f) => `machines/${f}.ugm`);

export const saturnPrograms: Comparison = {
  id: 'saturn-programs-ymir',
  machine: 'saturn',
  unit: 'program',
  units: PROGRAMS.map(([name]) => name),
  cases: 1,
  files: SATURN_FILES,
  disc: programDisc,
  orders: (unit) => [2, PROGRAMS[unit][2] * PICTURES, 4, LOG, LOGGED * 2],
  judged: (answer) => logged(Array.from({ length: LOGGED }, (_, i) => answer[2 * i] * 65536 + answer[2 * i + 1])),
  runner(sources) {
    const design = elaborate(sources, 'saturn');
    const rom = startRom();
    return (unit) => {
      const session = new Session(design, wasm);
      session.load('bios', rom);
      session.load('disc', programDisc(unit));
      for (let i = 0; i < PROGRAMS[unit][2]; i++) session.run(11289600);
      const { machine } = session;
      const ram = new Uint32Array(524288);
      machine.copyMemory(machine.memSlot('board.ram'), ram);
      const at = (LOG - 0x06000000) / 4;
      return logged(ram.subarray(at, at + LOGGED));
    };
  },
  saw: [
    'e7d88e17120a2995', 'e49ec3333fb8fd84', '02ad06b2fcd1434f', 'c0a43e59e3b6078c', 'd7d73102661c91ca',
    '56f7fd8fac2f3b2a', '8af1aa3cf6169d7b', 'cd65fa6d0e1d2b49', '05783a2de74c19e1', '6a4e3d8108b6ee65',
  ],
};
export const saturnProgramsYmir = checkOf(saturnPrograms);
