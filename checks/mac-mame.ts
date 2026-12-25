// The Apple Macintosh 128K, 512K and Plus (machines/mac) against MAME's own driver for them, compiled: MAME's
// mac128.cpp (BSD-3-Clause, revision MAME_REVISION), sets "mac128k", "mac512k" and "macplus", built by test/mame.ts. The
// corpus is UGM's own: programs of checks/mac-programs.ts, which take the place of the ROM in both, and disks that
// are made here.
//
// Each run's result is two hashes, each of which MAME's run gives as test/mac-mame.test.ts requires:
// - the pictures: for each picture that the program shows, once it has been shown for HELD frames, its 512 x 342 pixels, a
//   byte each, 1 for black;
// - the log: the words that the program read (16-bit little-endian each). Of a track of a disk, whose first byte depends on
//   when it is read, the log has its sectors in the order of their numbers: the bytes of the first address field and of the
//   first data field of each, as they are recorded.
//
// What MAME does otherwise than Apple's "Inside Macintosh", Volume III, says is left out of the programs, and nothing here
// shows which of the two is right: the level of the VIA's bit PB6, and when in the blank lines the VIA is told of them.
// So is a write of the Plus's 256 bytes in the clock chip while they are protected, which MAME makes.
// So are the SCSI bus's data after the last byte that a transfer of data to the disk gives, unless that byte is 0: MAME leaves
// it on the bus.
// Also left out: the keyboard, whose own program MAME needs; the sound; and how long the video makes the processor wait
// for the RAM, which MAME does not describe.

import { elaborate } from '../src/elaborate.ts';
import { Session, type VideoFrame } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import type { Tier } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { iwm, LOG, LOGGED, logged, rom, SCC_READ, SCC_WRITE, SCENE, type Step, via } from './mac-programs.ts';

export const MAME_REVISION = 'mame0270';
export const HELD = 5;

// ----- the programs ------------------------------------------------------------------------------------------------------

export type Model = 'mac_128k' | 'mac_512k' | 'mac_plus' | 'mac_plus_hard_disk';
export const MAME_SETS: Record<Model, string> = { mac_128k: 'mac128k', mac_512k: 'mac512k', mac_plus: 'macplus', mac_plus_hard_disk: 'macplus' };
// moves: how far the mouse goes to the right and down, one after the other, from the ninth frame of the first picture on,
// with MOVE_FRAMES frames between them.
export type Run = { name: string; model: Model; steps: Step[]; disk?: Uint8Array; hard?: Uint8Array; moves?: [number, number][] };
export const MOVE_FRAMES = 12;

const RAM = { mac_128k: 0x20000, mac_512k: 0x80000, mac_plus: 0x100000, mac_plus_hard_disk: 0x100000 };
const screenOf = (m: Model, alternate = false): number => RAM[m] - (alternate ? 0xd900 : 0x5900);
const PA = 0x0f; // port A's outputs: sound at its most would be 7, the overlay is bit 4 and stays off, bit 6 the screen
const pictures = (m: Model): Step[] => [['fill', screenOf(m), 0x2ac0, 77, 0xffff, 0], ['fill', screenOf(m, true), 0x2ac0, 99, 0xffff, 0x0101],
  ['p', via(15), PA | 0x40], 'show', ['p', via(15), PA], 'show', ['fill', screenOf(m), 0x40, 5, 0xffff, 0], ['p', via(15), PA | 0x40], 'show'];

// The clock chip: a command and what follows it, each bit with a rise of its clock line, PB1.
const bits = (b: number): number[] => [7, 6, 5, 4, 3, 2, 1, 0].flatMap((i) => { const d = 0x80 | ((b >> i) & 1); return [d, d | 2, d]; });
const tell = (...bytes: number[]): Step[] => [['p', via(2), 0x87], ['p', via(0), ...bytes.flatMap(bits), 0x84]];
const askClock = (...bytes: number[]): Step[] => [['p', via(2), 0x87], ['p', via(0), ...bytes.flatMap(bits)], ['p', via(2), 0x86],
  ...Array.from({ length: 8 }, (): Step[] => [['p', via(0), 0x82, 0x80], ['t', via(0), 1, 1]]).flat(), ['p', via(0), 0x84]];

// The disk drive: its lines CA2..0 and SEL choose what is sensed or commanded.
const sel = (n: number): Step => ['p', via(15), 0x4f | (n << 5)];
const lines = (r: number): Step[] => [['x', ...[0, 1, 2].map((i) => iwm(2 * i + ((r >> i) & 1)))], sel(r >> 3)];
const command = (r: number): Step[] => [...lines(r), ['x', iwm(7), iwm(6)]];
const sense = (r: number): Step[] => [...lines(r), ['x', iwm(13)], ['t', iwm(14), 1, 0x80], ['x', iwm(12)]];
const until = (r: number, v: number): Step[] => [...lines(r), ['x', iwm(13)], ['until', iwm(14), 0x80, v], ['x', iwm(12)]];
const START: Step[] = [['x', iwm(8), iwm(13)], ['p', iwm(15), 0x1f], ['t', iwm(14), 1, 0xff], ['x', iwm(12), iwm(10), iwm(9)]];
const SPIN: Step[] = [...START, ...command(2), ...until(14, 0)];
const step = (n: number): Step[] => Array.from({ length: n }, () => [...command(1), ...until(1, 0x80)]).flat();
const track = (side: number): Step[] => [...lines(4 | (side << 3)), ['track', TRACK]];
const TRACK = 11000;

// Apple's code of 6 bits to a byte of the disk, and a sector's data field: 12 bytes of its tag and 512 bytes.
const CODES = [0x96, 0x97, 0x9a, 0x9b, 0x9d, 0x9e, 0x9f, 0xa6, 0xa7, 0xab, 0xac, 0xad, 0xae, 0xaf, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb9, 0xba, 0xbb, 0xbc, 0xbd, 0xbe, 0xbf, 0xcb, 0xcd, 0xce, 0xcf, 0xd3,
  0xd6, 0xd7, 0xd9, 0xda, 0xdb, 0xdc, 0xdd, 0xde, 0xdf, 0xe5, 0xe6, 0xe7, 0xe9, 0xea, 0xeb, 0xec, 0xed, 0xee, 0xef, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf9, 0xfa, 0xfb, 0xfc, 0xfd, 0xfe, 0xff];
function field(sector: number, bytes: readonly number[]): number[] {
  const out = [0xd5, 0xaa, 0xad, CODES[sector]!];
  const put = (x: number, y: number, z: number, n: number): void => {
    out.push(...[CODES[((x >> 6) << 4) | ((y >> 6) << 2) | (z >> 6)]!, CODES[x & 63]!, CODES[y & 63]!, CODES[z & 63]!].slice(0, n));
  };
  let [a, b, c] = [0, 0, 0];
  for (let i = 0; i < 524; i += 3) {
    c = ((c << 1) | (c >> 7)) & 255;
    const first = a + bytes[i]! + (c & 1);
    a = first & 255;
    const second = b + bytes[i + 1]! + (first >> 8);
    const x = bytes[i]! ^ c, y = bytes[i + 1]! ^ a;
    b = second & 255;
    if (i < 522) {
      put(x, y, bytes[i + 2]! ^ b, 4);
      c = (c + bytes[i + 2]! + (second >> 8)) & 255;
    } else {
      put(x, y, b, 3);
    }
  }
  put(a, b, c, 4);
  return [...out, 0xde, 0xaa, 0xff];
}
const SYNC = [0xff, 0x3f, 0xcf, 0xf3, 0xfc, 0xff]; // bits by which the controller finds the bytes' starts
const WRITTEN = [...new Array(12).fill(0), ...Array.from({ length: 512 }, (_, i) => (i * 77 + 5) & 255)];
const write = (side: number, sector: number): Step[] => [...lines(4 | (side << 3)), ['sector', CODES[sector]!, ...SYNC, ...field(sector, WRITTEN)]];
// The word of each line that gives the motor's speed: numbers for about 394.7, 426.3 and 594.8 turns a minute.
const motor = (word: number): Step[] => [['fill', RAM.mac_128k - 0x300, 370, 1, 0, word], ['wait', 5]];
const diskOf = (bytes: number): Uint8Array => new Uint8Array(bytes).map((_, i) => (i * 31 + (i >> 9)) & 255);
// A file of Apple's Disk Copy 4.2: its head, the sectors and their tags.
function diskCopy(): Uint8Array {
  const out = new Uint8Array(84 + 819200 + 19200);
  out.set([3, 0x55, 0x47, 0x4d]);
  out.set([0, 0x0c, 0x80, 0, 0, 0, 0x4b, 0], 0x40);
  out.set([1, 0x22, 1, 0], 0x50);
  return out.map((b, i) => (i < 84 ? b : (i * 53 + (i >> 8)) & 255));
}

// The SCSI port: a command to the hard disk with the number 0, and what it answers.
const SCSI = 0x580000;
const set = (r: number, v: number): Step => ['p', SCSI + 1 + 16 * r, v];
const get = (r: number): Step => ['t', SCSI + 16 * r, 1, 0xff];
const wait = (r: number, mask: number, value: number): Step => ['until', SCSI + 16 * r, mask, value];
const phase = (n: number): Step[] => [set(3, n), wait(4, 0x3c, 0x20 | (n << 2))];
const give = (b: number): Step[] => [wait(4, 0x20, 0x20), set(0, b), set(1, 0x01), set(1, 0x11), wait(4, 0x20, 0), set(1, 0x01)];
const take = (n: number): Step[] => Array.from({ length: n }, () => [wait(4, 0x20, 0x20), get(0), set(1, 0x10), wait(4, 0x20, 0), set(1, 0)]).flat();
const skip = (n: number): Step[] => Array.from({ length: n }, () => [wait(4, 0x20, 0x20), set(1, 0x10), wait(4, 0x20, 0), set(1, 0)]).flat();
const scsi = (bytes: number[], data: Step[]): Step[] => [set(3, 0), set(0, 0x80), set(2, 1), wait(1, 0x40, 0x40), ['wait', 1], get(1), set(1, 0x0c), set(0, 0x81), set(1, 0x0d), set(2, 0), set(1, 0x05),
  wait(4, 0x40, 0x40), set(1, 0), ...phase(2), ...bytes.flatMap(give), set(1, 0), ...data, ...phase(3), ...take(1), ...phase(7), ...take(1), wait(4, 0x40, 0)];
// The same by the controller's transfers: it asks for each byte in its register 5, and takes or gives it at SCSI + 0x200.
const MOVES: Step[] = [set(2, 2)], MOVED: Step[] = [set(2, 0), set(1, 0)];
const asked = wait(5, 0x40, 0x40);
const receive = (n: number, kept: number): Step[] => [...phase(1), ...MOVES, set(7, 0), ...Array.from({ length: n }, (_, i): Step[] => [asked, i < kept ? ['t', SCSI + 0x260, 1, 0xff] : ['x', SCSI + 0x260]]).flat(), ...MOVED];
const send = (bytes: number[]): Step[] => [...phase(0), ...MOVES, set(1, 1), set(5, 0), ...bytes.flatMap((b): Step[] => [asked, ['p', SCSI + 0x201, b]]), asked, ...MOVED];
const HARD_SECTORS = 40960;

const QUIET: Step[] = [0, 2].map((side) => ['p', SCC_WRITE + side, 15, 0, 0x10, 0x10]); // the serial chip shows its lines as they are

const models: Model[] = ['mac_128k', 'mac_512k', 'mac_plus'];
export const RUNS: Run[] = [
  ...models.map((model): Run => ({ name: `pictures of ${model}`, model, steps: pictures(model) })),
  ...models.map((model): Run => ({ name: `memories of ${model}`, model, steps: [['w', 0x3000, 0x1234, 0x5678], ['p', 0x3001, 0xab], ['p', 0x3002, 0xcd], ['r', 0x3000, 2], ['r', RAM[model] + 0x3000, 2],
    ['r', 0x400000, 16], ['w', 0x400000, 0xdead], ['r', 0x400000, 1], ['p', via(15), PA | 0x50], ['r', 0, 16], ['r', 0x603000, 2], ['p', via(15), PA | 0x40], ['r', 0x3000, 2]] })),
  { name: 'the clock chip of mac_512k', model: 'mac_512k', steps: [...tell(0x35, 0), ...tell(0x41, 0xa8), ...tell(0x45, 0x5c), ...tell(0x21, 0x33), ...tell(0x5d, 0x71), ...askClock(0xc1), ...askClock(0xc5), ...askClock(0xa1),
    ...askClock(0xdd), ...tell(0x35, 0x80), ...tell(0x41, 1), ...askClock(0xc1), ...tell(0x35, 0), ...tell(0x05, 0x12), ...tell(0x09, 0x34), ...tell(0x0d, 0x56), ...askClock(0x85), ...askClock(0x89), ...askClock(0x8d)] },
  { name: 'the clock chip of mac_plus', model: 'mac_plus', steps: [...tell(0x35, 0), ...tell(0x38, 0x04, 0x77), ...tell(0x3a, 0x7c, 0x99), ...tell(0x38, 0x40, 0x12), ...askClock(0xb8, 0x04), ...askClock(0xba, 0x7c), ...askClock(0xb8, 0x40),
    ...askClock(0xc1), ...tell(0x35, 0x80), ...tell(0x41, 0x55), ...askClock(0xc1)] },
  { name: 'the mouse', model: 'mac_plus', steps: [...QUIET, 'show', ['mouse', 24]], moves: [[10, 0], [-5, 0], [0, 5], [0, -4]] },
  { name: 'the drive of 400 KB', model: 'mac_128k', disk: diskOf(409600), steps: [...START, ...[0, 3, 8, 9, 15].flatMap(sense), ...command(2), ...sense(2)] },
  { name: 'the drive of 800 KB', model: 'mac_plus', disk: diskOf(819200), steps: [...START, ...[0, 1, 2, 3, 8, 9, 10, 15].flatMap(sense), ...command(2), ...until(14, 0), ...sense(2), ...sense(10), ...step(1), ...sense(10), ...command(5), ...command(1), ...until(1, 0x80), ...sense(10)] },
  ...[[0, 17], [40, 79]].map((cylinders, i): Run => ({ name: `tracks of 800 KB, part ${i + 1}`, model: 'mac_plus', disk: diskOf(819200),
    steps: [...SPIN, ...cylinders.flatMap((c, k) => [...step(c - (k > 0 ? cylinders[k - 1]! : 0)), ...track(0), ...track(1)])] })),
  { name: 'tracks of 400 KB at the speeds that the computer sets', model: 'mac_128k', disk: diskOf(409600), steps: [...motor(53), ...START, ...command(2), ['wait', 60], ...track(0), ...step(20), ...motor(43), ['wait', 10], ...track(0),
    ...step(50), ...motor(41), ['wait', 10], ...track(0)] },
  { name: 'tracks of a Disk Copy file with tags', model: 'mac_plus', disk: diskCopy(), steps: [...SPIN, ...track(0), ...track(1), ...step(50), ...track(1)] },
  { name: 'a sector written', model: 'mac_plus', disk: diskOf(819200), steps: [...SPIN, ...step(33), ...write(1, 5), ...track(1), ...track(0)] },
  { name: 'the SCSI hard disk', model: 'mac_plus_hard_disk', hard: diskOf(HARD_SECTORS * 512), steps: [...scsi([0x25, 0, 0, 0, 0, 0, 0, 0, 0, 0], [...phase(1), ...take(8)]), ...scsi([8, 0, 0, 3, 1, 0], [...phase(1), ...take(20), ...skip(488), ...take(4)]),
    ...scsi([0x0a, 0, 0, 5, 1, 0], [...phase(0), ...Array.from({ length: 512 }, (_, i) => give((i + 1) & 255)).flat(), set(1, 0)]), ...scsi([0x28, 0, 0, 0, 0, 5, 0, 0, 1, 0], [...phase(1), ...take(20), ...skip(488), ...take(4)])] },
  { name: 'the SCSI hard disk by transfers', model: 'mac_plus_hard_disk', hard: diskOf(HARD_SECTORS * 512), steps: [...scsi([8, 0, 0, 3, 1, 0], receive(512, 40)),
    ...scsi([0x0a, 0, 0, 5, 1, 0], send(Array.from({ length: 512 }, (_, i) => (i * 3 + 3) & 255))), ...scsi([8, 0, 0, 5, 1, 0], receive(512, 200))] },
];

// ----- what they give ----------------------------------------------------------------------------------------------------

export type Result = { pictures: string; log: string };

// The sectors of a track as its bytes were read, in the order of their numbers.
function sectors(bytes: number[]): number[] {
  const addresses = new Map<number, number[]>(), fields = new Map<number, number[]>();
  for (let i = 0; i + 709 <= bytes.length; i++) {
    if (bytes[i] !== 0xd5 || bytes[i + 1] !== 0xaa) continue;
    const [to, length] = bytes[i + 2] === 0x96 ? [addresses, 10] : [fields, 709];
    const sector = bytes[i + (to === addresses ? 4 : 3)]!;
    if (!to.has(sector)) to.set(sector, bytes.slice(i, i + length));
  }
  return CODES.flatMap((c) => [...addresses.get(c) ?? [], ...fields.get(c) ?? []]);
}

export function hashesOf({ steps }: Run, pictures: Uint8Array[], log: ArrayLike<number>): Result {
  let at = 0;
  const words = steps.flatMap((s) => {
    const got = Array.from({ length: logged(s) }, () => log[at++] ?? -1);
    return s !== 'show' && s[0] === 'track' ? sectors(got.map((w) => w & 255)) : got;
  });
  if (at !== log.length) words.push(-1, log.length);
  return { pictures: sha256(Uint8Array.from(pictures.flatMap((p) => [...p]))), log: sha256(new Uint8Array(Uint16Array.from(words).buffer)) };
}

const pictureOf = ({ rgba }: VideoFrame): Uint8Array => Uint8Array.from({ length: rgba.length / 4 }, (_, i) => (rgba[4 * i] === 0 ? 1 : 0));

const SECOND = 7_833_600; // ticks
const FRAME = 352 * 370;

// What UGM gives for a run.
export function played(s: Session, run: Run): { pictures: Uint8Array[]; log: Uint32Array } {
  s.load('rom', rom(run.steps));
  if (run.disk) s.load('disk', run.disk);
  if (run.hard) s.load('hard_disk', run.hard);
  const slot = s.machine.memSlot('board.ram');
  const read = (at: number, words: number): Uint32Array => { const out = new Uint32Array(words); s.machine.copyMemory(slot, out, at / 2); return out; };
  const pictures: Uint8Array[] = [];
  for (let shown = 0, frames = 0; s.tick < 20 * SECOND;) {
    const out = s.run(600_000, { untilFrame: true }).frames;
    const [now] = read(SCENE, 1);
    if (now === 0xffff) break;
    if (now !== shown) { shown = now!; frames = 0; } else if (out.length > 0 && ++frames === HELD && shown > 0) pictures.push(pictureOf(out[0]!));
    if (run.moves && shown === 1 && frames === 9) {
      let [x, y] = [0, 0];
      for (const [right, down] of run.moves) {
        s.setInput('mouse_x', BigInt((x += right) & 255));
        s.setInput('mouse_y', BigInt((y += down) & 255));
        s.run(MOVE_FRAMES * FRAME);
      }
    }
  }
  const [high, low] = read(LOGGED, 2);
  return { pictures, log: read(LOG, Math.max(0, high! * 65536 + low! - LOG) / 2) };
}

// The hashes of what MAME gives for each run, in the order of RUNS.
export const MAME_SEEN: Result[] = [
  { pictures: '050656d15426ae6523baf69d5f2ca9ab5b5cb8d37308509cb135b591f8f46758', log: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' },
  { pictures: '050656d15426ae6523baf69d5f2ca9ab5b5cb8d37308509cb135b591f8f46758', log: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' },
  { pictures: '050656d15426ae6523baf69d5f2ca9ab5b5cb8d37308509cb135b591f8f46758', log: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' },
  { pictures: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', log: '86d92f46c029a74bf9f1991d363943c559916f5c9dc9b15b53098a4af07fb57f' },
  { pictures: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', log: '86d92f46c029a74bf9f1991d363943c559916f5c9dc9b15b53098a4af07fb57f' },
  { pictures: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', log: '86d92f46c029a74bf9f1991d363943c559916f5c9dc9b15b53098a4af07fb57f' },
  { pictures: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', log: 'fc27ceae8048729b0dc9366d8aef3a0a6e5bf4cfb434b4719a81a66ccce6f961' },
  { pictures: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', log: '02d8b94d776336f5337119a9b81e8db2247e75803c34c9d9b5cbb870d0efb264' },
  { pictures: 'caec4719eef5202dc820f9fc5f4c25562019f365fed3ade5ffb081fbc712d6eb', log: '520cc0adba6476f9e6feea400edefa97b05473599ee6a6f1084bc4233819b189' },
  { pictures: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', log: '546b01db9c2af0ddf9e48bb5fecd44eff0bb4dc9dea3df61975af7c90d1daae8' },
  { pictures: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', log: '7563af07dbce952970ab4f560e40b863748728ac319d79a04b03405b6f7b890f' },
  { pictures: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', log: 'bc0ae6190cd5698da928a8dbde15c33c878bbc73475dea0d4a57c0a39bdfcbfc' },
  { pictures: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', log: 'f4ac66851b0dde2291c0b58419dcd63f005d5ce553a96cb027b10c89e9b38843' },
  { pictures: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', log: '68e70a0576304056a552b11bf1bdba0478003d89a78662a9632cf422870b2b91' },
  { pictures: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', log: 'ebcbd74d0bf8a6e58653e6ba57514b6b0eb09d4fa585331c16808d03691dea84' },
  { pictures: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', log: '1642e1848d668b2aeeec0ee70f33d86e0585fca7e83e968eab674b9b6dda793e' },
  { pictures: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', log: '9656bd300dbc2feefae03592b1b7f2399f0a6bd0bab2539f0363fecc52d9fa95' },
  { pictures: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', log: 'b16eb5d52b8abfc74d1e5462ed1e0d0f628ac673bb190b13e1acae8b70813c3f' },
];

const FILES = ['machines/mac/mac.ugm', 'machines/mac/video.ugm', 'machines/mac/clock.ugm', 'machines/mac/keyboard.ugm', 'machines/mac/drive.ugm', 'machines/m68000/m68000.ugm',
  'machines/mos6522/mos6522.ugm', 'machines/iwm/iwm.ugm', 'machines/z8530/z8530.ugm', 'machines/ncr5380/ncr5380.ugm', 'machines/ncr5380/disk.ugm'];

async function runAll(env: CheckEnv, tier: Tier, units: readonly string[]): Promise<ItemResult[]> {
  const files = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
  return RUNS.filter((r) => units.includes(r.name)).map((r) => {
    const { pictures, log } = played(new Session(elaborate(files, r.model), tier), r);
    const got = hashesOf(r, pictures, log);
    const want = MAME_SEEN[RUNS.indexOf(r)];
    const failures = (['pictures', 'log'] as const).filter((p) => got[p] !== want?.[p]).map((p) => `the ${p} differ from MAME's`);
    return { id: r.name, passed: failures.length === 0 ? 1 : 0, total: 1, failures };
  });
}

const NAMES = RUNS.map((r) => r.name);
export const macMame: Check = {
  id: 'mac-mame',
  machine: 'mac',
  divide: { slices: 6, units: async () => NAMES },
  async run(env: CheckEnv, units: readonly string[] = NAMES): Promise<CheckResult> {
    return { check: 'mac-mame', unit: 'run', items: await runAll(env, wasm, units) };
  },
};
