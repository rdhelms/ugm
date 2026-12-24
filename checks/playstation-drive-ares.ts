// The PlayStation's disc drive (machines/playstation/cdrom.ugm) against that of the emulator ares
// (https://github.com/ares-emulator/ares, ISC), with a disc of data and of sound.
// The corpus is UGM's own: a disc with a track of data, some of whose sectors hold XA-ADPCM sound, and three tracks of
// sound, given as a cue sheet and its files; and the runs below, each of commands, writes of registers, and spans of
// sound. Each has the SHA-256 of what ares's drive gives for it at revision ARES_REVISION, driven by
// test/psx-disc-ares-oracle.cpp: the number and the bytes of each of its answers, the data of the sectors that a run
// reads, and the samples that it gives the sound unit. test/psx-disc.test.ts builds ares at that revision (fetched at test
// time, never stored here) and requires that it gives exactly these hashes. The check runs each run on the WebAssembly
// tier and requires the same bytes. The times of the answers are not compared. The unit of the result is one run.

import { elaborate } from '../src/elaborate.ts';
import { sha256 } from '../src/sha256.ts';
import type { Content } from '../src/content.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { discTable, readSheet } from '../web/cue.ts';
import { wholeDisc } from './playstation-disc.ts';

export const ARES_REVISION = '99a40a48677075c4b6b120ef69c656fe48fbed98';
const FILES = ['machines/playstation/cdrom.ugm'];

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
const DATA_SECTORS = 1600;
const TRACK_SECTORS = [460, 300, 225];
// The runs of sectors that hold XA-ADPCM sound: every `every`-th from `from` on, `count` of them, of file 1 and `channel`,
// with the coding `coding` (bit 0 two sides, 2 half the rate, 4 units of 8 bits).
const VOICES = [
  { from: 200, every: 8, count: 12, channel: 1, coding: 0x01 },
  { from: 201, every: 8, count: 12, channel: 2, coding: 0x00 },
  { from: 400, every: 4, count: 12, channel: 3, coding: 0x11 },
  { from: 401, every: 8, count: 8, channel: 4, coding: 0x10 },
  { from: 500, every: 32, count: 4, channel: 5, coding: 0x04 },
  { from: 502, every: 16, count: 6, channel: 6, coding: 0x14 },
];

function xaSector(out: Uint8Array, channel: number, coding: number, last: boolean, int: (n: number) => number): void {
  out.set([1, channel, last ? 0xe4 : 0x64, coding, 1, channel, last ? 0xe4 : 0x64, coding], 16);
  const eight = (coding & 0x10) !== 0;
  for (let g = 0; g < 18; g++) {
    const at = 24 + 128 * g;
    for (let i = 16; i < 128; i++) out[at + i] = int(256);
    for (let u = 0; u < 4; u++) {
      const [a, b] = [0, 0].map(() => (int(4) << 4) | (eight ? int(9) : int(14)));
      // Units of 4 bits: 8 headers, the first four twice and the last four twice; units of 8 bits: 4, each four times over.
      if (eight) for (let k = 0; k < 4; k++) out[at + 4 * k + u] = a;
      else for (const k of [0, 4]) { out[at + k + u] = k === 0 ? a : a; out[at + 8 + k + u] = b; }
    }
  }
}

// The cue sheet and its two files. The second track begins 150 sectors before its sound, the third with a gap that no file
// holds, and the fourth at once.
export function discFiles(): { sheet: string; files: Map<string, Uint8Array> } {
  const plain = wholeDisc(new Uint8Array(0), DATA_SECTORS, (n) => {
    const int = random(n + 1);
    return Uint8Array.from({ length: 2048 }, () => int(256));
  });
  const data = plain.read(0, plain.length);
  for (const v of VOICES) {
    for (let k = 0; k < v.count; k++) {
      const n = v.from + k * v.every;
      xaSector(data.subarray(n * SECTOR, (n + 1) * SECTOR), v.channel, v.coding, k === v.count - 1, random(n * 7919));
    }
  }
  const sound = new Uint8Array(TRACK_SECTORS.reduce((a, b) => a + b, 0) * SECTOR);
  const samples = new Int16Array(sound.buffer);
  const int = random(99);
  let at = 0;
  for (const [k, sectors] of TRACK_SECTORS.entries()) {
    const quiet = k === 0 ? 150 : 0;
    // As loud in every sector, whatever sector: the drive's reports tell the loudest sample since the last.
    const loud = [30000, 12000, 32767][k];
    for (let i = quiet * 588; i < sectors * 588; i++) for (const side of [0, 1]) samples[2 * (at + i) + side] = i % 3 === 0 ? (i % 2 === side ? loud : -loud) : int(2 * loud) - loud;
    at += sectors * 588;
  }
  const time = (n: number): string => [Math.floor(n / 4500), Math.floor(n / 75) % 60, n % 75].map((x) => String(x).padStart(2, '0')).join(':');
  const sheet = `FILE "disc 1.bin" BINARY
  TRACK 01 MODE2/2352
    INDEX 01 00:00:00
FILE "disc 2.bin" BINARY
  TRACK 02 AUDIO
    INDEX 00 00:00:00
    INDEX 01 ${time(150)}
  TRACK 03 AUDIO
    PREGAP 00:01:00
    INDEX 01 ${time(TRACK_SECTORS[0])}
  TRACK 04 AUDIO
    INDEX 01 ${time(TRACK_SECTORS[0] + TRACK_SECTORS[1])}
`;
  return { sheet, files: new Map([['disc 1.bin', data], ['disc 2.bin', sound]]) };
}

// The disc's image, as Play gives it to the machine.
export function discImage({ sheet, files }: ReturnType<typeof discFiles>): Uint8Array {
  const read = readSheet(sheet, (name) => { const f = files.get(name); return f ? { length: f.length, head: f } : null; });
  const parts = [discTable(read), ...read.pieces.map((p) => ('zeros' in p ? new Uint8Array(p.zeros) : files.get(p.file)!.subarray(p.at, p.at + p.count)))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

// ----- the runs -----

// c: a command with its parameters, whose answer is waited for. i: that many further answers. d: that many further
// answers, each with that many bytes of the sector's data. r: a byte written to a register, at an index and an address.
// w: a number of samples' time. s: that many samples of sound, from the first that is not silent.
export type Step = ['c', number, ...number[]] | ['i', number] | ['d', number, number] | ['r', number, number, number] | ['w', number] | ['s', number];

const [STATUS, SETLOC, PLAY, FORWARD, BACKWARD, READ, STOP, PAUSE, INIT, MUTE, DEMUTE, FILTER, MODE, WHERE, HEADER, TRACKS, TRACK, SEEK_DATA, SEEK] =
  [0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x08, 0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x0e, 0x11, 0x10, 0x13, 0x14, 0x15, 0x16];
const bcd = (n: number): number => Math.floor(n / 10) * 16 + (n % 10);
const placeOf = (sector: number): [number, number, number] => [bcd(Math.floor((sector + 150) / 4500)), bcd(Math.floor((sector + 150) / 75) % 60), bcd((sector + 150) % 75)];
const to = (sector: number): Step => ['c', SETLOC, ...placeOf(sector)];
const volumes = (ll: number, lr: number, rl: number, rr: number): Step[] => [['r', 2, 2, ll], ['r', 2, 3, lr], ['r', 3, 2, rl], ['r', 3, 1, rr], ['r', 3, 3, 0x20]];
// The sound of the sectors of one channel, from a sector on.
const heard = (channel: number, sector: number, speed: number, samples: number): Step[] => [['c', FILTER, 1, channel], ['c', MODE, 0x48 | speed], to(sector), ['c', READ], ['s', samples]];
const [SOUND_2, SOUND_3, SOUND_4] = [DATA_SECTORS + 150, DATA_SECTORS + TRACK_SECTORS[0] + 75, DATA_SECTORS + TRACK_SECTORS[0] + 75 + TRACK_SECTORS[1]];

export const RUNS: [string, Step[]][] = [
  ['the numbers of the tracks, where each begins, and the end of the disc', [
    ['c', TRACKS], ...[0, 1, 2, 3, 4, 5, 0x10, 0x1a].map((t): Step => ['c', TRACK, t]), ['c', TRACK], ['c', TRACKS, 1]]],
  ['a track of sound, then another, each named by its number', [
    ['c', MODE, 0], ['c', PLAY, 2], ['s', 20000], ['c', STATUS], ['c', PLAY, 4], ['s', 5000], ['c', PAUSE], ['i', 1], ['c', STATUS]]],
  ['sound from a place that SetLoc gives, and again after a pause', [
    ['c', MODE, 0], to(SOUND_3 + 20), ['c', PLAY], ['s', 6000], ['c', PAUSE], ['i', 1], to(SOUND_3 + 40), ['c', PLAY, 0], ['s', 3000], ['c', STOP], ['i', 1], ['c', STATUS]]],
  ['commands to play that the drive refuses', [
    ['c', PLAY, 5], ['c', PLAY, 0x20], ['c', PLAY, 1, 2], ['c', FORWARD], ['c', BACKWARD], ['c', STATUS]]],
  ['the disc\'s volumes, from each of its sides to each of the sound unit\'s, and mute', [
    ['c', MODE, 0], ...volumes(0x40, 0x20, 0x10, 0x60), ['c', PLAY, 3], ['s', 4000], ...volumes(0xff, 0xff, 0xff, 0xff), ['w', 2], ['s', 2000],
    ['c', MUTE], ['w', 600], ['c', DEMUTE], ...volumes(0x80, 0, 0, 0x80), ['c', PAUSE], ['i', 1], to(SOUND_4 + 30), ['c', PLAY], ['s', 1000]]],
  ['the end of a track, where the drive stops by itself, and the end of the disc', [
    ['c', MODE, 0x02], to(SOUND_4 - 30), ['c', PLAY], ['i', 1], ['c', STATUS], ['c', MODE, 0], to(SOUND_4 + TRACK_SECTORS[2] - 30), ['c', PLAY], ['i', 1], ['c', STATUS]]],
  ['reports while a track plays, on the disc and in the track in turn', [
    ['c', MODE, 0x04], to(SOUND_3), ['c', PLAY], ['i', 12]]],
  ['data: each sector\'s 2,048 bytes, and all but the first 12 of the whole', [
    ['c', MODE, 0x80], to(17), ['c', READ], ['d', 5, 2048], ['c', HEADER], ['c', PAUSE], ['i', 1], ['c', MODE, 0xa0], to(1200), ['c', READ], ['d', 3, 2340], ['c', PAUSE], ['i', 1]]],
  ['a seek for data and one for a place in a track of sound, and where the head is then', [
    to(900), ['c', SEEK_DATA], ['i', 1], ['w', 2000], ['c', HEADER], ['c', WHERE], to(SOUND_2 + 100), ['c', SEEK], ['i', 1], ['w', 2000], ['c', HEADER]]],
  ['a seek for data in a track of sound, which fails', [
    ['c', MODE, 0x80], to(SOUND_4 + 10), ['c', SEEK_DATA], ['i', 1], ['c', STATUS]]],
  ['a place after the end of the disc', [
    ['c', MODE, 0x80], ['c', SETLOC, 0x70, 0, 0], ['c', READ], ['i', 1], ['c', STATUS]]],
  ['XA-ADPCM sound of 4 bits for two sides', heard(1, 200, 0x80, 25000)],
  ['XA-ADPCM sound of 4 bits for one side', heard(2, 200, 0x80, 45000)],
  ['XA-ADPCM sound of 8 bits for two sides', heard(3, 400, 0x80, 13000)],
  ['XA-ADPCM sound of 8 bits for one side', heard(4, 400, 0x80, 17000)],
  ['XA-ADPCM sound of 4 bits for one side, at half the rate', heard(5, 500, 0x80, 35000)],
  ['XA-ADPCM sound of 8 bits for one side, at half the rate', heard(6, 500, 0x80, 25000)],
  ['XA-ADPCM sound at volumes that cross its sides, and at the drive\'s single speed', [
    ...volumes(0x30, 0x70, 0x90, 0x20), ...heard(1, 200, 0, 8000)]],
  ['the sectors of data between those of sound, with and without the filter', [
    ['c', FILTER, 1, 1], ['c', MODE, 0xc8], to(199), ['c', READ], ['d', 6, 2048], ['c', PAUSE], ['i', 1], ['c', MODE, 0x88], to(199), ['c', READ], ['d', 6, 2048], ['c', PAUSE],
    ['i', 1], ['c', MODE, 0x80], to(199), ['c', READ], ['d', 4, 2048], ['c', INIT], ['i', 1], ['c', STATUS]]],
];

// The SHA-256 of what ares gives for each run, in the order of RUNS.
export const ARES_GAVE: string[] = [
  '522c8dc81fa2f54afd0d70f5ba7f393d9bb8e7798efae425140e4636aef9682a',
  '63a06618a7d4a3244ba54cee965f02282cd6480e7c50cffed05cc071e52e57e4',
  '0c175fa43dd770d1b3898d148c7b6d56591471d5066769d96c53c6f8ba3354a4',
  'd95fbe51e4511f8222006f663b878a2b170fedb157f0ccc94cdad7470712ee54',
  'ceff7acb8452a52b11f1cf5b02af0326f70cde243e56aecb12573e8b43c2c860',
  'c3c06de8fdc88a8d8f921108567f6598bede7bb3302c44458112627dfe8ef371',
  '466702f0fa38b36c00eee7ad618d33b533861e7308f070429f6e43360916edb5',
  '5c41b4439269b45e8d9d5b641a0e1bd71af3f71545605d643b2d885d7d784833',
  'f307ad904c50c9c24da3a1ed0c3528116a2146bc35b5d09c06debb627aff8b1c',
  '4aefc9bc32ad43722aade8d11079b5bdcfa946b4bc7ad00b1f388ebbbf90bbbf',
  '2816d7fd07a26de82d74c89c59b2b6ad79d4685124c2a75687efc6dce23791e3',
  'b4fcb5c703b08af2a87e4fbe9dd11bf00ae39185a35c8618d448320f7b4ef05b',
  '8baf7ea62a0d9bc6845312e3e6365dd25fb426706b2282b81f60fd4388049137',
  '27a946d259294b7d102dd35f23c83f210b9f00be2b2f466e5c34e22be1a0f4bc',
  'a9122b870244a4472f6d8d5f2650b5260f9610c4bc9bbe976d1205e51beadbdb',
  'b022c777be4e260164c60f264fbfa7c42ee9ea3ac9f1c6023b42291991807366',
  'e793462086c16bf39618044adbadbc222da6b995e362b621b200e807e1622011',
  'ec542351c7102e296f75ad9fc5c9f5cb30fe122067d428e77a7e5d214678978d',
  'f402e530c5878e6cfc272799fa0d4adda5bec9071834618f980201a09587f998',
];

export const oracleInput = (steps: Step[]): string => steps.map((s) => s.join(' ')).join('\n') + '\n';

// ----- the drive alone -----

// Its registers are at the root's ports, and every 96th tick shows a sample of its sound.
const ALONE = `component alone {
  in read: u1; in write: u1; in address: u2; in wdata: u32;
  out rdata: u32; out strobe: u1; out left: u16; out right: u16;
  reg count: u7;
  inst drive: psx_cdrom(CLOCKS = 8);
  comb {
    drive.read = read; drive.write = write; drive.address = address; drive.size = 0; drive.wdata = wdata; drive.take = 0;
    rdata = drive.rdata; strobe = count == 95; left = drive.left; right = drive.right;
  }
  tick { count = count == 95 ? 7'd0 : count + 1; }
  host media disc(memory = drive.disc, length = drive.disc_length, at = drive.disc_at, fetch = drive.disc_fetch, optional = 1, removable = 1);
  host clock main(ticks = 4233600);
  host audio speaker(samples = 44100, strobe = strobe, channels = [left, right]);
}`;
const PATIENCE = 6 * 44100; // samples' time

export class DriveAlone {
  readonly s: Session;
  lines: string[] = [];
  constructor(drive: { file: string; text: string }[], disc: Content) {
    this.s = new Session(elaborate([...drive, { file: 'alone.ugm', text: ALONE }], 'alone'), wasm);
    this.s.load('disc', disc);
    this.s.run(960);
  }
  write(address: number, value: number): void {
    for (const [k, v] of [['address', address], ['wdata', value * 2 ** (8 * address)], ['write', 1]] as const) this.s.setInput(k, BigInt(v));
    this.s.run(1);
    this.s.setInput('write', 0n);
  }
  read(address: number): number {
    this.s.setInput('address', BigInt(address));
    this.s.setInput('read', 1n);
    const { machine } = this.s;
    let v = 0;
    machine.run(1, [], () => false);
    v = Number((machine.signalValue(machine.signalSlot('rdata')) >> BigInt(8 * address)) & 0xffn);
    this.s.setInput('read', 0n);
    return v;
  }
  private flag(): number { return Number(this.s.machine.reg('drive.flag')); }
  private answer(bytes: number): void {
    for (let i = 0; i < PATIENCE && this.flag() === 0; i++) this.s.run(96);
    const flag = this.flag();
    if (flag === 0) { this.lines.push('i none'); return; }
    const said = Array.from({ length: Number(this.s.machine.reg('drive.answer_length')) }, () => this.read(1));
    let data = '';
    if (bytes > 0) {
      this.write(3, 0x80);
      data = ` ${Buffer.from(Array.from({ length: bytes }, () => this.read(2))).toString('hex')}`;
      this.write(3, 0);
    }
    this.lines.push(`i ${flag} ${Buffer.from(said).toString('hex')}${data}`);
    this.write(0, 1);
    this.write(3, 0x1f);
    this.write(0, 0);
  }
  do([k, ...n]: Step): void {
    if (k === 'c') {
      const [command, ...parameters] = n;
      for (const p of parameters) this.write(2, p);
      this.write(1, command!);
      this.answer(0);
    } else if (k === 'i' || k === 'd') for (let i = 0; i < n[0]; i++) this.answer(n[1] ?? 0);
    else if (k === 'r') {
      const [index, address, value] = n as [number, number, number];
      this.write(0, index);
      this.write(address, value);
      this.write(0, 0);
    } else if (k === 'w') this.s.run(96 * n[0]);
    else {
      const out = new Int16Array(2 * n[0]);
      let count = 0;
      for (let i = 0; i < PATIENCE && count < n[0]; i++) {
        for (const a of this.s.run(96 * (count === 0 ? 1 : n[0] - count)).audio) {
          for (let j = 0; j < a.channels[0].length && count < n[0]; j++) {
            const [l, r] = [a.channels[0][j], a.channels[1][j]];
            if (count === 0 && l === 0 && r === 0) continue;
            out.set([l, r], 2 * count++);
          }
        }
      }
      this.lines.push(`s ${count} ${Buffer.from(out.buffer).toString('hex')}`);
    }
  }
}

export const playstationDriveAres: Check = {
  id: 'playstation-drive-ares',
  machine: 'playstation',
  async run(env: CheckEnv, units): Promise<CheckResult> {
    const drive = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const disc = discImage(discFiles());
    const items: ItemResult[] = [];
    for (const [k, [id, steps]] of RUNS.entries()) {
      if (units && !units.includes(id)) continue;
      const d = new DriveAlone(drive, disc);
      for (const s of steps) d.do(s);
      const same = sha256(new TextEncoder().encode(d.lines.join('\n') + '\n')) === ARES_GAVE[k];
      items.push({ id, passed: same ? 1 : 0, total: 1, failures: same ? [] : ['what the drive gives differs from ares\'s'] });
    }
    return { check: 'playstation-drive-ares', unit: 'run', items };
  },
};
