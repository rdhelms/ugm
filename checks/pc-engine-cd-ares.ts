// The PC Engine's CD-ROM unit (machines/pc-engine/cdrom.ugm) and the RAM of its Arcade Card (cards.ugm) against those of
// the emulator ares (https://github.com/ares-emulator/ares, ISC), with a disc of sound and of data.
// The corpus is UGM's own: a disc with four tracks, given as a cue sheet and its files, and the runs below, each of accesses
// to the unit's addresses and of times between them. Each has the SHA-256 of what ares's unit gives for it at revision
// ARES_REVISION, driven by test/pc-engine-cd-ares-oracle.cpp: every byte read, and the samples of the disc's sound and of
// the sampled sound. test/pc-engine-cd-ares.test.ts builds ares at that revision (fetched at test time, never stored here)
// and requires that it gives exactly these hashes. The check runs each run on the WebAssembly tier and requires the same.
// The unit of the result is one run.
//
// Then UGM's disc for the console (checks/pc-engine-disc.ts) in the whole console, with the pad's buttons held from a frame on: the
// picture of the last frame and the memories, as test/pc-engine-ares-oracle.cpp writes them from ares's.
//
// Not compared: the last sector of a track of sound before a track of data, for which ares gives silence; the interrupt that the unit gives the processor, which ares does not deliver; a second sampled sound after a first, and a number of
// the Arcade Card turned by a negative count, in which UGM follows MAME (see cdrom.ugm and cards.ugm).

import { elaborate } from '../src/elaborate.ts';
import { sha256 } from '../src/sha256.ts';
import type { Content } from '../src/content.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { discImage, type Disc } from './compact-discs.ts';
import { consoleState, FILES as CONSOLE, memory, RESET_TICKS } from './pc-engine-ares.ts';
import { disc, FILLED, program } from './pc-engine-disc.ts';

export const ARES_REVISION = '99a40a48677075c4b6b120ef69c656fe48fbed98';
const UNIT = ['machines/compact-disc/compact-disc.ugm', 'machines/pc-engine/cdrom.ugm', 'machines/pc-engine/cards.ugm'];

// xorshift32, so that the disc is the same on every host.
function random(seed: number): (n: number) => number {
  let x = seed >>> 0 || 1;
  return (n) => {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    return x % n;
  };
}

// ----- the disc -----

const SECTOR = 2352;
const bcd = (n: number): number => Math.floor(n / 10) * 16 + (n % 10);
const time = (n: number): [number, number, number] => [Math.floor(n / 4500), Math.floor(n / 75) % 60, n % 75];
// Track 1 sound; track 2 data in whole sectors, after a gap that no file holds; track 3 sound, after a gap that the file
// holds; track 4 data in sectors of 2,048 bytes.
const [FIRST, GAP_2, DATA, GAP_3, THIRD, LAST] = [120, 150, 400, 150, 200, 60];
export const DATA_AT = FIRST + GAP_2;
export const SOUND_AT = DATA_AT + DATA + GAP_3;
const LAST_AT = SOUND_AT + THIRD;
export const END_AT = LAST_AT + LAST;

export function discFiles(): Disc {
  const noise = (count: number, seed: number): Uint8Array => { const int = random(seed); return Uint8Array.from({ length: count }, () => int(256)); };
  const first = noise(FIRST * SECTOR, 1);
  const data = new Uint8Array(DATA * SECTOR);
  for (let n = 0; n < DATA; n++) {
    data.fill(0xff, n * SECTOR + 1, n * SECTOR + 11);
    data.set([...time(n + DATA_AT + 150).map(bcd), 1], n * SECTOR + 12);
    data.set(noise(2048, n + 100), n * SECTOR + 16);
  }
  const third = noise((GAP_3 + THIRD) * SECTOR, 2);
  const msf = (n: number): string => time(n).map((x) => String(x).padStart(2, '0')).join(':');
  const sheet = `FILE "1.bin" BINARY
  TRACK 01 AUDIO
    INDEX 01 00:00:00
FILE "2.bin" BINARY
  TRACK 02 MODE1/2352
    PREGAP ${msf(GAP_2)}
    INDEX 01 00:00:00
FILE "3.bin" BINARY
  TRACK 03 AUDIO
    INDEX 00 00:00:00
    INDEX 01 ${msf(GAP_3)}
FILE "4.iso" BINARY
  TRACK 04 MODE1/2048
    INDEX 01 00:00:00
`;
  return { sheet, files: new Map([['1.bin', first], ['2.bin', data], ['3.bin', third], ['4.iso', noise(LAST * 2048, 3)]]) };
}

// ----- the runs -----

// w: a byte written to FF:1800 + the address. r: one read there. W, R: the same at a bank and an address. c: that many cycles of
// the unit. u: until the byte at FF:1800 + the address, ANDed with a mask, is a value, looked at every 50 cycles. d: that many bytes of
// the drive's, each as soon as it asks to send it, read at 8. x: a command's bytes. e: the status and the message that end a command, after which the bus is free.
// s: that many samples of the disc's sound; v: of the sampled sound.
export type Step = ['w' | 'r' | 'c' | 'd' | 's' | 'v' | 'u' | 'x' | 'e' | 'W' | 'R', ...number[]];

const read = (sector: number, count: number): Step[] => [['x', 0x08, sector >> 16, (sector >> 8) & 0xff, sector & 0xff, count, 0]];
const track = (n: number): number[] => [bcd(n), 0, 0, 0, 0, 0, 0, 0x80];
const at = (sector: number): number[] => [...time(sector + 150).map(bcd), 0, 0, 0, 0, 0x40];
const block = (sector: number): number[] => [0, sector >> 16, (sector >> 8) & 0xff, sector & 0xff, 0, 0, 0, 0];
const START: Step[] = [['w', 4, 2], ['c', 100], ['w', 4, 0], ['c', 100]];
const all: Step[] = Array.from({ length: 16 }, (_, k): Step => ['r', k === 10 ? 11 : k]); // not 10, whose memory ares fills with FF
const place = (n: number): Step[] => [['w', 8, n & 0xff], ['w', 9, n >> 8]];
const put = (bytes: number[]): Step[] => bytes.flatMap((b): Step[] => [['w', 10, b], ['c', 30]]);
const voice = (seed: number, count: number): number[] => { const int = random(seed); return Array.from({ length: count }, () => int(256)); };
const card = (a: number, ...bytes: number[]): Step[] => bytes.map((b, k): Step => ['W', 0xff, 0x1a00 + a + k, b]);

export const RUNS: [string, Step[]][] = [
  ['the registers after power-on and after writes of each bit', [
    ...all, ...[0x55, 0xaa, 0x00].flatMap((v): Step[] => [...[1, 3, 5, 6, 7, 9, 11, 12, 15].map((a): Step => ['w', a, v]), ...all]), ['R', 0xff, 0x1950], ['R', 0xff, 0x18c4], ['R', 0xff, 0x1bff]]],
  ['is the drive ready, and a command that it does not know', [
    ...START, ['r', 0], ['x', 0, 0, 0, 0, 0, 0], ['r', 0], ['e'], ['r', 0], ['x', 0x12], ['e'], ['r', 0]]],
  ['where the tracks are', [
    ...START, ...[[0, 0], [1, 0], [2, 1], [2, 2], [2, 3], [2, 4], [2, 5], [2, 0xaa], [3, 1], [3, 2], [3, 3], [3, 4]].flatMap(([k, t]): Step[] => [['x', 0xde, k, t, 0, 0, 0, 0, 0, 0, 0], ['d', 4], ['e']])]],
  ['sectors of data, and the interrupts that it brings', [
    ...START, ['w', 2, 0x60], ...read(DATA_AT + 3, 3), ['r', 3], ['d', 2048], ['r', 3], ['d', 2047], ['r', 3], ['d', 2049], ['r', 3], ['r', 0], ['e'], ['r', 3]]],
  ['sectors of 2,048 bytes in the image, one across the disc, and none', [
    ...START, ...read(LAST_AT + 7, 2), ['d', 4096], ['e'], ...read(DATA_AT, 1), ['d', 2048], ['e'], ...read(DATA_AT, 0), ['e']]],
  ['a read that a reset breaks off', [
    ...START, ...read(DATA_AT + 9, 4), ['d', 700], ['w', 4, 2], ['r', 0], ['r', 4], ['c', 300], ['w', 4, 0], ['r', 0], ...read(DATA_AT + 30, 1), ['d', 2048], ['e']]],
  ['sound from a track to the next, by their numbers, and what follows its end', [
    ...START, ['x', 0xd8, 0, ...track(3)], ['e'], ['x', 0xd9, 2, ...track(4)], ['e'], ['s', 30000], ['r', 3], ['x', 0xdd, 0, 0, 0, 0, 0, 0, 0, 0, 0], ['d', 10], ['e'],
    ['c', 26000000], ['r', 3], ['x', 0xdd, 0, 0, 0, 0, 0, 0, 0, 0, 0], ['d', 1], ['c', 100], ['d', 9], ['e']]],
  ['sound between two times, again and again', [
    ...START, ['x', 0xd8, 0, ...at(SOUND_AT + 5)], ['e'], ['x', 0xd9, 1, ...at(SOUND_AT + 9)], ['e'], ['s', 2400], ['s', 4000]]],
  ['sound at once, between two sectors, until it ends, and a pause', [
    ...START, ['x', 0xd8, 1, ...block(20)], ['e'], ['s', 3000], ['x', 0xda, 0, 0, 0, 0, 0, 0, 0, 0, 0], ['e'], ['x', 0xdd, 0, 0, 0, 0, 0, 0, 0, 0, 0], ['d', 10], ['e'],
    ['x', 0xd8, 0, ...block(40)], ['e'], ['x', 0xd9, 3, ...block(44)], ['e'], ['s', 2300], ['c', 700000], ['x', 0xdd, 0, 0, 0, 0, 0, 0, 0, 0, 0], ['d', 1], ['d', 9], ['e'],
    ['x', 0xd9, 0, ...block(44)], ['e'], ['x', 0xd8, 0, 0x55, 0, 0, 0, 0, 0, 0, 0x80], ['e'], ['x', 0xd9, 1, 0x55, 0, 0, 0, 0, 0, 0, 0xc0], ['e']]],
  ['a pause of a drive that plays nothing', [...START, ['x', 0xda, 0, 0, 0, 0, 0, 0, 0, 0, 0], ['e'], ['x', 0xdd, 0, 0, 0, 0, 0, 0, 0, 0, 0], ['d', 1]]],
  ['the disc\'s sound as the registers show it', [
    ...START, ['x', 0xd8, 1, ...block(30)], ['e'], ['s', 100], ...Array.from({ length: 40 }, (): Step[] => [['r', 3], ['r', 5], ['r', 6], ['c', 333]]).flat()]],
  ['the disc\'s sound fades in 2.5 seconds, and is loud again', [
    ...START, ['x', 0xd8, 1, ...block(10)], ['e'], ['s', 100], ['w', 15, 0x0c], ['s', 60000], ['w', 15, 0], ['s', 1000], ['w', 15, 0x08], ['s', 2900]]],
  ['the RAM, and the battery\'s RAM, which 7 unlocks and 3 locks', [
    ...[0x80, 0x83, 0x87].flatMap((b): Step[] => [['W', b, 0x1ffe, b + 1], ['W', b, 0, b ^ 0x55]]), ...[0x80, 0x83, 0x87].flatMap((b): Step[] => [['R', b, 0x1ffe], ['R', b, 0]]),
    ['W', 0xf7, 0x10, 0x77], ['R', 0xf7, 0x10], ['w', 7, 0x80], ...Array.from({ length: 12 }, (_, k): Step => ['R', 0xf7, k]), ['W', 0xf7, 0x7ff, 0x99], ['R', 0xf7, 0x7ff], ['R', 0xf7, 0x800], ['r', 7], ['r', 3], ['R', 0xf7, 0x7ff], ['r', 7], ['w', 7, 0], ['R', 0xf7, 0]]],
  ['the sampled sound\'s memory, written and read', [
    ...START, ...place(0x1234), ['w', 13, 0x03], ['w', 13, 0], ...put(voice(5, 50)), ...place(0x1234), ['w', 13, 0x0c], ['w', 13, 0], ['r', 10], ['r', 12], ['c', 25], ...Array.from({ length: 42 }, (): Step[] => [['r', 10], ['c', 25]]).flat(),
    ...place(0x1240), ['w', 13, 0x08], ['r', 13], ['w', 13, 0], ['r', 10], ['c', 25], ['r', 10], ['r', 10]]],
  ['a sampled sound that stops at its end, at 16 kHz', [
    ...START, ...place(0x100), ['w', 13, 0x03], ['w', 13, 0], ...put(voice(6, 600)), ...place(0x100), ['w', 13, 0x0c], ['w', 13, 0], ...place(599), ['w', 13, 0x10], ['w', 13, 0], ['w', 14, 14],
    ['w', 2, 0x0c], ['w', 13, 0x60], ['r', 3], ['r', 12], ['v', 2000], ['r', 3], ['v', 600], ['r', 3], ['r', 12], ['r', 13], ['w', 13, 0x80], ['r', 3], ['r', 12], ['r', 13]]],
  ['a sampled sound of more than half the memory, at each of the rates, that fades', [
    ...START, ...place(0), ['w', 13, 0x03], ['w', 13, 0], ...put(voice(7, 4400)), ...place(0), ['w', 13, 0x0c], ['w', 13, 0], ...place(0x8064), ['w', 13, 0x10], ['w', 13, 0], ['w', 14, 15],
    ['w', 13, 0x20], ['r', 3], ['v', 300], ['r', 3], ...Array.from({ length: 15 }, (_, k): Step[] => [['w', 14, k], ['v', 64]]).flat(), ['w', 15, 0x0a], ['w', 14, 15], ['v', 5000], ['w', 15, 0x0e], ['v', 3000]]],
  ['data that go from the drive into the sampled sound\'s memory', [
    ...START, ...place(0x4000), ['w', 13, 0x03], ['w', 13, 0], ...read(DATA_AT + 50, 2), ['w', 11, 2], ['u', 0, 0x18, 0x18], ['c', 100], ['r', 11], ['e'], ['r', 11], ...place(0x4000), ['w', 13, 0x0c], ['w', 13, 0], ['r', 10], ['c', 25],
    ...Array.from({ length: 4096 }, (): Step[] => [['r', 10], ['c', 25]]).flat()]],
  ['the Arcade Card\'s names and its 192 KiB', [
    ...[0x18c4, 0x18c5, 0x18c6, 0x18c7, 0x1afd, 0x1afe, 0x1aff, 0x1a0b, 0x1ae8].map((a): Step => ['R', 0xff, a]), ...[0x68, 0x70, 0x7f].flatMap((b): Step[] => [['W', b, 0x1abc, b ^ 0xff]]), ...[0x68, 0x70, 0x7f, 0x69].map((b): Step => ['R', b, 0x1abc])]],
  ['the Arcade Card\'s windows, each way that they move', [
    ...[0, 1, 2, 3].flatMap((n): Step[] => [...card(16 * n, 0, 0, 0x34 + n, 0x12, 0x1f, 0x10, 0, 3, 0), ['W', 0xff, 0x1a02 + 16 * n, 0x34 + n], ['W', 0xff, 0x1a03 + 16 * n, 0x12], ['W', 0xff, 0x1a04 + 16 * n, 3], ['W', 0xff, 0x1a05 + 16 * n, 0x10], ['W', 0xff, 0x1a07 + 16 * n, 3]]),
    ...[0x11, 0x03, 0x0b, 0x71].flatMap((how, n): Step[] => [['W', 0xff, 0x1a09 + 16 * n, how], ...voice(20 + n, 12).map((b, k): Step => (k % 2 ? ['W', 0x40 + n, 0x777, b] : ['W', 0xff, 0x1a00 + 16 * n + (k & 1), b])),
      ...Array.from({ length: 8 }, (_, k): Step => ['R', 0xff, 0x1a02 + 16 * n + k]), ['W', 0xff, 0x1a0a + 16 * n, 0], ['R', 0xff, 0x1a02 + 16 * n], ['R', 0xff, 0x1a04 + 16 * n]]),
    ...[0x20, 0x40, 0x28, 0x48].flatMap((how, n): Step[] => [['W', 0xff, 0x1a09 + 16 * n, how], ['W', 0xff, 0x1a05 + 16 * n, 0xf0], ['W', 0xff, 0x1a06 + 16 * n, 0x0f], ...[2, 3, 4, 5, 6].map((k): Step => ['R', 0xff, 0x1a00 + 16 * n + k])]),
    ...card(0, 0, 0, 0x34, 0x12, 3, 0, 0, 1, 0, 0x11), ...Array.from({ length: 40 }, (_, k): Step => ['R', k % 2 ? 0x40 : 0xff, 0x1a00])]],
  ['the Arcade Card\'s number, shifted and turned', [
    ...card(0xe0, 0x78, 0x56, 0x34, 0x92), ...[3, 0, 0xd, 7, 8].flatMap((by): Step[] => [['W', 0xff, 0x1ae4, by], ...[0, 1, 2, 3, 4].map((k): Step => ['R', 0xff, 0x1ae0 + k])]),
    ...card(0xe0, 0x78, 0x56, 0x34, 0x92), ...[3, 7, 1].flatMap((by): Step[] => [['W', 0xff, 0x1ae5, by], ...[0, 1, 2, 3, 5].map((k): Step => ['R', 0xff, 0x1ae0 + k])])]],
];

// The SHA-256 of what ares gives for each run, in the order of RUNS.
export const ARES_GAVE: string[] = [
  '99419e93ca104f6260244f714a419ace4d82a36942d345b4e53a0f99ddd015be',
  'd97afff1c6e67981ec56b4334bff601afac9104a25b4c4d8a0f395051f423b6e',
  '646652b9a002985269dceb35643d912e9d8c4ed6455a877dd0b23c6a2854201d',
  'e092d883d8066c10812c36d6d738942166e27453b8402821e160d4aed868480f',
  'ed2b311c9f55a4a397c61e0f8ac59a74907460b514e3424d5415699e21e1fafb',
  'fe6ba7eadb8028227ef4f4a7ef7b0fbfe61080e673150186be3faac8f8bf35f9',
  '5c02f0ad7e3336d19b038c5cf8ffc664ce6cb63542d91781d298122780f773f6',
  '7e05cb5e22366ac34530eba50a335e7164b9e97c7098419f2835a6a2cda80a54',
  'ec1344a22c26ab865a099941fd3a01db2a1fb3cdb91a2f29989654e409f0ed42',
  '83a466e03cabcfecdc2016a1af10383e095f0f26ed17de371d43face74736e02',
  'a780fc591f7afbe6bff1f97391b8685c6eaed9198c1abe6a31f77555f9fe80dd',
  '02357e50312b4d88dc1fcef7c3b1f5d55257694d37fb7e14855dd6fd30f9db8d',
  '2cdaca81c1a026c076a1497fa4f3e342ced786990a233238507351542d81b068',
  '9b3b52a7bb658028f663fc9e2e0ae7de92a862764eb1c28047ccc2a5f982797f',
  '31218b00ddefe84b14c56956c87235fcf250d9a0df43ac1b0c14b9ecdef1ede1',
  '74a6f261cd974a75c8cc718bc0d1fd98d1dfc2401a75401fb9dfa06b3024e470',
  '9135b2d5501f7e4bc4218dff663c48c8fd361084f09871b6a559fb403447c6ba',
  'f6d71046488c70c919924b4bb1a98a8dab7426555967f685898764bdf65cffd9',
  '653a67feca9068516b2ce94cf1f4a4c7e0c5f381d6b7b7b08361cf149cf2ac3e',
  '407404e1351469001e8a33131d76b13d48d7e2600ded3abb47cb45272707557f',
];

// The runs of the whole console, each with the SHA-256 of what ares gives.
export type Whole = { id: string; frames: number; buttons: number; from: number; ares: string };
export const WHOLE: Whole[] = [
  { id: 'UGM\'s disc is read, its music plays, and I rings the bell', frames: 90, buttons: 1, from: 80, ares: '520aae6929fa53bd622857d94e106e35051149fcfebfcc6ae31e11ce893dcd9b' },
  { id: 'I and II ring the bell and pause the music', frames: 200, buttons: 3, from: 110, ares: 'e694ab4be72617827640fad2a3c622b15c32ee59203548cb286c2161a5a8210f' },
];

export const oracleInput = (steps: Step[]): string => steps.map((s) => s.join(' ')).join('\n') + '\n';

// ----- the unit alone -----

const ALONE = `component alone {
  in bank: u8; in at: u13; in rd: u1; in wr: u1; in din: u8;
  out dout: u8;
  wire step: u1;
  reg passed: u10;
  inst cd: pce_cdrom clock step;
  inst card: pce_arcade_card;
  comb {
    cd.ticks = passed + 1; step = cd.ticks >= cd.due || cd.rd || cd.wr; cd.bank = bank; cd.at = at; cd.din = din; cd.rd = rd && cd.there; cd.wr = wr && cd.there;
    card.bank = bank; card.at = at; card.din = din; card.american = 0; card.rd = rd && card.there; card.wr = wr && card.there;
    dout = card.there ? card.dout : cd.there ? cd.dout : 8'hFF;
  }
  tick { passed = step ? 0 : cd.ticks; }
  host media disc(memory = cd.bytes, length = cd.disc.length, at = cd.from, fetch = cd.fetch, optional = 1, removable = 1);
  host clock main(ticks = 9216900);
  host audio sound(samples = 44100, strobe = cd.strobe, channels = [cd.left, cd.right]);
  host audio voice(samples = 32000, strobe = cd.voice_strobe, channels = [cd.voice]);
}`;

export class UnitAlone {
  readonly s: Session;
  readonly out: string[] = [];
  private readonly answer: number;
  constructor(files: { file: string; text: string }[], disc: Content) {
    this.s = new Session(elaborate([...files, { file: 'alone.ugm', text: ALONE }], 'alone'), wasm);
    this.s.load('disc', disc);
    this.s.run(10);
    this.answer = this.s.machine.signalSlot('dout');
  }
  private access(kind: 'rd' | 'wr', bank: number, address: number, value: number): number {
    const m = this.s.machine;
    for (const [k, v] of [['bank', bank], ['at', address], ['din', value], [kind, 1]] as const) m.setInput(k, BigInt(v));
    this.s.run(1);
    const v = m.signalNumber(this.answer);
    m.setInput(kind, 0n);
    return v;
  }
  write(a: number, v: number): void { this.access('wr', 0xff, 0x1800 + a, v); }
  read(a: number): number { return this.access('rd', 0xff, 0x1800 + a, 0); }
  // Whether the byte at address `a` came to be `value` within 2 seconds.
  private until(a: number, mask: number, value: number): boolean {
    for (let k = 0; k < 376200; k++) {
      if ((this.read(a) & mask) === value) return true;
      this.s.run(49);
    }
    this.out.push('never');
    return false;
  }
  do([k, ...n]: Step): void {
    const hex = (v: number): string => v.toString(16).padStart(2, '0');
    if (k === 'w') this.write(n[0], n[1]);
    else if (k === 'r') this.out.push(hex(this.read(n[0])));
    else if (k === 'W') this.access('wr', n[0], n[1], n[2]);
    else if (k === 'R') this.out.push(hex(this.access('rd', n[0], n[1], 0)));
    else if (k === 'c') this.s.run(n[0]);
    else if (k === 'u') this.until(n[0], n[1], n[2]);
    else if (k === 'd') {
      const bytes: string[] = [];
      for (let i = 0; i < n[0] && this.until(0, 0xf8, 0xc8); i++) bytes.push(hex(this.read(8)));
      this.out.push(bytes.join(''));
    } else if (k === 'x' || k === 'e') {
      if (k === 'x') this.write(0, 0x81);
      for (const b of k === 'x' ? n : [0xd8, 0xf8]) {
        if (!this.until(0, 0x40, 0x40)) break;
        if (k === 'x') this.write(1, b);
        else this.out.push(hex(this.read(0)), hex(this.read(1)));
        const held = this.read(2);
        this.write(2, held | 0x80);
        this.s.run(9);
        this.write(2, held & 0x7f);
        this.s.run(9);
      }
      if (k === 'e') this.until(0, 0x80, 0);
    } else {
      const which = k === 's' ? 0 : 1;
      const got: number[] = [];
      while (this.s.machine.reg('passed') + this.s.machine.reg(which ? 'cd.voice_clock' : 'cd.sample_clock') !== 100n) this.s.run(1);
      while (got.length < n[0] * (2 - which)) {
        const { channels } = this.s.run(which ? 288 : 209).audio[which];
        for (let i = 0; i < channels[0].length; i++) if (got.length > 0 || channels.some((c) => c[i] !== 0) || which) for (const c of channels) got.push(c[i]);
      }
      this.out.push(Buffer.from(Int16Array.from(got).buffer).toString('hex'));
    }
  }
}

export function sawWhole(s: Session, run: Whole): Uint8Array {
  const frame = 262 * 1365;
  s.load('system_card', program());
  s.load('disc', disc());
  s.run(RESET_TICKS + run.from * frame);
  s.setInput('pad', BigInt(run.buttons));
  s.run((run.frames - run.from) * frame);
  const out = Uint8Array.from([...consoleState(s), ...memory(s, 'cd.ram').slice(0, FILLED[0]), ...memory(s, 'cd.kept'), ...memory(s, 'cd.voices').slice(0, FILLED[1])]);
  return out.fill(0, PICTURE_BYTES + 0x100, PICTURE_BYTES + 0x200); // the stack
}
const PICTURE_BYTES = 1104 * 240 * 3;

export const pcEngineCdAres: Check = {
  id: 'pc-engine-cd-ares',
  machine: 'pc-engine',
  async run(env: CheckEnv, units): Promise<CheckResult> {
    const read = (files: string[]) => Promise.all(files.map(async (file) => ({ file, text: await env.text(file) })));
    const unitFiles = await read(UNIT);
    const image = discImage(discFiles());
    const items: ItemResult[] = [];
    const give = (id: string, same: boolean): void => { items.push({ id, passed: same ? 1 : 0, total: 1, failures: same ? [] : ['what the machine gives differs from ares\'s'] }); };
    for (const [k, [id, steps]] of RUNS.entries()) {
      if (units && !units.includes(id)) continue;
      const unit = new UnitAlone(unitFiles, image);
      for (const s of steps) unit.do(s);
      give(id, sha256(new TextEncoder().encode(unit.out.join('\n') + '\n')) === ARES_GAVE[k]);
    }
    const whole = WHOLE.filter((w) => !units || units.includes(w.id));
    if (whole.length) {
      const design = elaborate([...unitFiles, ...await read(CONSOLE)], 'pc_engine_cd');
      for (const run of whole) give(run.id, sha256(sawWhole(new Session(design, wasm), run)) === run.ares);
    }
    return { check: 'pc-engine-cd-ares', unit: 'run', items };
  },
};
