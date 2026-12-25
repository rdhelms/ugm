// The ATAPI CD-ROM drive (machines/atapi) against MAME's (src/devices/bus/ata/atapicdr.cpp and atapihle.cpp,
// src/devices/machine/atahle.cpp, t10mmc.cpp and t10spc.cpp, src/devices/sound/cdda.cpp: atapi_cdrom_device;
// BSD-3-Clause), at revision MAME_REVISION. The corpus is UGM's own: the runs below (register writes and reads, words of
// the data register, samples of the disc's sound, the disc taken out and put in), each with the SHA-256 of what MAME's code
// gives for it, driven by test/atapi-oracle.cpp. test/atapi-mame.test.ts compiles MAME's files at that revision (fetched at
// test time, never stored here) and requires that they give exactly these hashes.
//
// The disc is UGM's own too: its tracks and their bytes follow from DISCS (test/atapi-oracle.cpp makes the same ones in
// place of MAME's disc images, so where a track starts, and what kind it is, is not MAME's to say).
//
// Both drives are device 0 with no device 1. MAME's drive takes time for its commands and UGM's description does not, so
// after each write the driver lets MAME's drive finish what the write started. A sample of the sound is due only where a
// run asks for samples, for both.
//
// The runs use what SFF-8020i specifies and MAME's drive does. Not in the runs, because MAME's drive does otherwise than
// SFF-8020i has it, or leaves it out: an address that the disc does not have; READ(10) of a sector of sound, and READ CD of
// one, which MAME's drive refuses; PLAY AUDIO from sector 0; a time of PLAY AUDIO MSF whose frames or seconds are more at
// its start than at its end; READ SUB-CHANNEL when the sound was stopped; READ TOC and START UNIT while a sound plays; READ
// TOC's session, for which MAME's drive names the last track; the place in the gap before a track; device 1 selected while
// a block waits; MODE SENSE, whose header MAME's drive leaves out, and what MODE SELECT changes; TEST UNIT READY without a
// disc; blocks of fewer bytes than a sector. (test/atapi.test.ts tries the description's own behaviour there.) Not compared:
// DRDY, bit 4 and IDX of the status, which MAME's drive leaves 0 or uses for a seek; the error register after a packet that
// failed, where MAME's drive leaves out the sense key; the drives' names, and the words of IDENTIFY PACKET DEVICE; the last 8
// bytes of READ CD of a sector of mode 1 with its error correction codes, where MAME's drive gives others. The check runs
// each run on the compiled tier (the other tiers agree with it by the machine's tier agreement check, checks/tiers.ts). The
// unit of the result is one run.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import type { Tier } from '../src/executor.ts';
import { compiled } from '../src/compile.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { discImage } from './compact-discs.ts';

export const MAME_REVISION = 'mame0270';
export const FILES = ['machines/compact-disc/compact-disc.ugm', 'machines/atapi/atapi.ugm'];

// The drive with nothing else, and its disc as a machine gives it to the host.
export const ALONE = { file: 'checks/atapi-mame.ts', text: `component alone {
  in a: u3; in cs: u1; in rd: u1; in wr: u1; in din: u16; in due: u1;
  out dout: u16; out irq: u1; out strobe: u1; out left: u16; out right: u16;
  inst drive: atapi_cdrom;
  comb {
    drive.a = a; drive.cs = cs; drive.rd = rd; drive.wr = wr; drive.din = din; drive.due = due;
    dout = drive.dout; irq = drive.irq; strobe = drive.strobe; left = drive.left; right = drive.right;
  }
  host media disc(memory = drive.bytes, length = drive.disc.length, at = drive.from, fetch = drive.fetch, optional = 1, removable = 1);
}` };

// A track: its kind (1 data of mode 1; 2 data of mode 2, of form 2 in every fourth sector and of form 1 in the others; 0
// sound), the sectors of its gap that the disc holds, and the sectors after them.
export type Track = [kind: 0 | 1 | 2, gap: number, sectors: number];
export const DISCS: Track[][] = [
  [[1, 0, 200], [0, 0, 40], [0, 20, 30]],
  [[2, 0, 60], [0, 0, 20]],
  [[0, 0, 30], [0, 0, 30]],
];

const bcd = (n: number): number => Math.floor(n / 10) * 16 + (n % 10);

// Sector n of a disc, in a track of this kind.
export function sectorOf(kind: 0 | 1 | 2, n: number): Uint8Array {
  const out = Uint8Array.from({ length: 2352 }, (_, k) => (n * 31 + k * 7 + (k >> 3)) & 0xff);
  if (kind === 0) return out;
  const t = n + 150;
  out.set([0, ...Array<number>(10).fill(0xff), 0, bcd(Math.floor(t / 4500)), bcd(Math.floor(t / 75) % 60), bcd(t % 75), kind]);
  if (kind === 2) {
    const submode = n % 4 === 3 ? 0x20 : 0x08;
    out.set([0, 0, submode, 0, 0, 0, submode, 0], 16);
  }
  return out;
}

export function imageOf(tracks: Track[]): Uint8Array {
  const files = new Map<string, Uint8Array>();
  let sheet = '';
  let n = 0;
  tracks.forEach(([kind, gap, sectors], k) => {
    const bytes = new Uint8Array((gap + sectors) * 2352);
    for (let i = 0; i < gap + sectors; i++) bytes.set(sectorOf(kind, n++), i * 2352);
    files.set(`${k}.bin`, bytes);
    const time = `00:${String(Math.floor(gap / 75)).padStart(2, '0')}:${String(gap % 75).padStart(2, '0')}`;
    sheet += `FILE "${k}.bin" BINARY\n  TRACK ${String(k + 1).padStart(2, '0')} ${['AUDIO', 'MODE1/2352', 'MODE2/2352'][kind]}\n${gap ? '    INDEX 00 00:00:00\n' : ''}    INDEX 01 ${time}\n`;
  });
  return discImage({ sheet, files });
}

// A command: register A of the command block (C = 0) or the control block (C = 1) written (['w', C, A, D]) or read (['r',
// C, A]); N words of the data register read, and compared (['d', N]) or not (['k', N]); the interrupt request seen (['q']);
// N samples of the disc's sound (['s', N]); a disc of DISCS put in, after the one before is taken out (['x', K]), or none (['x', -1]).
export type Command = ['w', number, number, number] | ['r', number, number] | ['d' | 'k' | 's' | 'x', number] | ['q'];

const w = (a: number, d: number): Command => ['w', 0, a, d];
const r = (a: number): Command => ['r', 0, a];
const q: Command = ['q'];
const status = r(7);
// The interrupt reason, the byte count and the status, as a driver reads them at an interrupt.
const at: Command[] = [q, ['r', 1, 6], r(2), r(4), r(5), status, q];
const ended: Command[] = [q, ['r', 1, 6], r(2), status, q];
const words = (n: number): Command => ['d', n];
const packet = (bytes: number[], limit = 2048): Command[] => [
  w(6, 0xa0), w(1, 0), w(4, limit & 0xff), w(5, limit >> 8), w(7, 0xa0), q, ['r', 1, 6], r(2), status,
  ...Array.from({ length: 6 }, (_, k) => w(0, (bytes[2 * k] ?? 0) | ((bytes[2 * k + 1] ?? 0) << 8)))];
const plain = (...bytes: number[]): Command[] => [...packet(bytes), ...ended];
// A packet whose answer has n bytes in one block.
const answered = (n: number, bytes: number[]): Command[] => [...packet(bytes), ...at, words(Math.ceil(n / 2)), ...ended];
const sense = answered(18, [0x03, 0, 0, 0, 18]);
const ready = [...plain(0x00), ...sense, ...plain(0x00)];
const b4 = (n: number): number[] => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
const b2 = (n: number): number[] => [n >> 8, n & 0xff];
const msf = (n: number): number[] => [Math.floor((n + 150) / 4500), Math.floor((n + 150) / 75) % 60, (n + 150) % 75];
const read10 = (lba: number, n: number, limit = 2048): Command[] => [...packet([0x28, 0, ...b4(lba), 0, ...b2(n)], limit),
  ...Array.from({ length: n }, () => [...at, words(1024)]).flat(), ...ended];
// READ CD of a sector, of whose answer the last bytes are not compared (`unseen`).
const readCD = (lba: number, flags: number, bytes: number, kind = 0, unseen = 0): Command[] => [...packet([0xbe, kind << 2, ...b4(lba), 0, 0, 1, flags], 4000),
  ...(bytes ? [...at, words((bytes - unseen) / 2), ['k', unseen / 2] as Command] : []), ...ended];
const toc = (n: number, first: number, inTime: boolean, format = 0, alloc = 804): Command[] => answered(n, [0x43, inTime ? 2 : 0, format, 0, 0, 0, first, ...b2(alloc)]);
const where = (inTime: boolean): Command[] => answered(16, [0x42, inTime ? 2 : 0, 0x40, 1, 0, 0, 0, 0, 16]);
const how: Command[] = answered(4, [0x42, 0, 0, 1, 0, 0, 0, 0, 4]);

const SCENARIOS: [string, Command[]][] = [
  ['the signature at power-on, after a software reset, DEVICE RESET, EXECUTE DEVICE DIAGNOSTIC and IDENTIFY DEVICE', [
    ...[1, 2, 3, 4, 5, 6, 7].map(r), w(4, 1), w(5, 2), ['w', 1, 6, 4], q, ['w', 1, 6, 0], q, ...[1, 2, 3, 4, 5, 6, 7].map(r),
    w(4, 1), w(5, 2), w(7, 0x08), q, ...[1, 2, 3, 4, 5, 6, 7].map(r), w(4, 1), w(5, 2), w(7, 0x90), q, ...[1, 2, 3, 4, 5, 6, 7].map(r), q,
    w(4, 1), w(5, 2), w(7, 0xec), q, ...[1, 2, 3, 4, 5, 6, 7].map(r), q, w(7, 0xa1), ...at, ['k', 256], w(7, 0xff), q, r(1), status, q]],
  ['another disc, or none: UNIT ATTENTION and its sense, a packet without a disc, and the disc put in again', [
    ...plain(0x00), ...sense, ...sense, ...plain(0x00), ['x', -1], ...plain(0x28, 0, 0, 0, 0, 1, 0, 0, 1), ...sense, ...plain(0x25), ...sense,
    ['x', 1], ...plain(0x00), ...sense, ...plain(0x00), ...answered(8, [0x25])]],
  ['INQUIRY, READ CAPACITY, PREVENT/ALLOW MEDIUM REMOVAL, START/STOP UNIT, SEEK and SET CD SPEED', [
    ...packet([0x12, 0, 0, 0, 36]), ...at, words(1), ['k', 1], words(2), ['k', 14], ...ended,
    ...ready, ...answered(8, [0x25]), ...plain(0x1e, 0, 0, 0, 1), ...plain(0x1e), ...plain(0x1b, 0, 0, 0, 1), ...plain(0x1b),
    ...plain(0x2b, 0, ...b4(77)), ...plain(0xbb, 0, 0xff, 0xff)]],
  ['READ(10) and READ(12), a sector and several, and the drive\'s place after them', [
    ...ready, ...read10(16, 1), ...read10(0, 3), ...read10(197, 3), ...read10(5, 0),
    ...packet([0xa8, 0, ...b4(100), ...b4(2)]), ...at, words(1024), ...at, words(1024), ...ended,
    ...read10(30, 2, 3000), ...answered(8, [0xbd, 0, 0, 0, 0, 0, 0, 0, 0, 8])]],
  ['READ TOC: the tracks from the first, from another and the end, by sector and by time, cut short, and the whole table', [
    ...ready, ...[false, true].flatMap((t) => [...toc(36, 0, t), ...toc(36, 1, t), ...toc(20, 3, t), ...toc(12, 0xaa, t), ...toc(70, 0, t, 2), ...toc(12, 0, t, 0, 12), ...toc(4, 0, t, 0, 4)])]],
  ['READ TOC, READ(10) and READ CD of a disc of mode 2', [
    ['x', 1], ...ready, ...toc(28, 0, true), ...read10(4, 2), ...[0x10, 0x18, 0x40, 0x50, 0x58, 0x78, 0xf8, 0xf0, 0x20, 0x60, 0x80, 0xa0, 0xe0].flatMap((f) => {
      const n = (f & 0x80 ? 12 : 0) + (f & 0x20 ? 4 : 0) + (f & 0x40 ? 8 : 0) + (f & 0x10 ? 2048 : 0) + (f & 0x08 ? 280 : 0);
      return readCD(9, f, n);
    }), ...[0x10, 0x40, 0x50, 0x70, 0xf0, 0xf8].flatMap((f) => readCD(11, f, (f & 0x80 ? 12 : 0) + (f & 0x20 ? 4 : 0) + (f & 0x40 ? 8 : 0) + (f & 0x10 ? 2328 : 0))),
    ...readCD(9, 0x30, 0), ...sense, ...readCD(9, 0x10, 2048, 4), ...readCD(9, 0x10, 0, 5), ...sense, ...readCD(11, 0x10, 2328, 5), ...readCD(9, 0x10, 0, 2), ...sense]],
  ['READ CD of mode 1: each field of a sector and those together, what may not be asked for, and the kind of sector', [
    ...ready, ...([[0x10, 2048], [0x18, 2336], [0x20, 4], [0x30, 2052], [0x38, 2340], [0x80, 12], [0xa0, 16], [0xb0, 2064], [0xb8, 2352], [0xf8, 2352], [0x50, 2048], [0x00, 0], [0x40, 0]] as const)
      .flatMap(([f, n]) => readCD(20, f, n, 0, f & 8)), ...readCD(20, 0x28, 0), ...sense, ...readCD(20, 0x90, 0), ...sense, ...readCD(20, 0x88, 0), ...sense,
    ...readCD(20, 0x10, 2048, 2), ...readCD(20, 0x10, 0, 1), ...sense, ...readCD(20, 0x10, 0, 4), ...sense,
    ...readCD(210, 0x10, 0, 2), ...sense]],
  ['PLAY AUDIO MSF: its samples, READ SUB-CHANNEL and REQUEST SENSE as it plays, pauses, goes on and ends', [
    ...ready, ...how, ...plain(0x47, 0, 0, ...msf(205), ...msf(209)), ...where(false), ...where(true), ['s', 700], ...where(false), ...where(true), ...how, ...sense,
    ...plain(0x4b), ['s', 50], ...how, ...where(true), ...plain(0x4b, 0, 0, 0, 0, 0, 0, 0, 1), ['s', 588], ...where(false), ...how,
    ['s', 1100], ...how, ...sense, ...sense, ...how, ['s', 20]]],
  ['PLAY AUDIO(10) and (12) across tracks and a gap, STOP PLAY, and what cannot be played', [
    ...ready, ...plain(0x45, 0, ...b4(238), 0, ...b2(24)), ['s', 100], ...where(false), ['s', 588 * 3], ...how, ['s', 588 * 20], ...where(false), ...where(true), ['s', 588 * 2], ...how, ...sense,
    ...plain(0xa5, 0, ...b4(262), ...b4(3)), ['s', 600], ...where(false), ...plain(0x4e), ['s', 30],
    ...plain(0x47, 0, 0, ...msf(10), ...msf(40)), ...sense, ...plain(0x47, 0, 0, ...msf(230), ...msf(220)), ...sense, ...plain(0x47, 0, 0, ...msf(230), ...msf(230)), ['s', 10],
    ...plain(0x47, 0, 0, ...msf(210), ...msf(220)), ['s', 10], ...read10(3, 1), ['s', 10]]],
  ['a disc of sound alone, and MODE SELECT\'s parameters', [
    ['x', 2], ['s', 1], ...ready, ...toc(28, 0, false), ...plain(0x47, 0, 0, ...msf(2), ...msf(32)), ['s', 2000], ...where(true),
    ...packet([0x55, 0x10, 0, 0, 0, 0, 0, 0, 24]), ...at, ...[0, 0, 0, 0, 0x0e0e, 4, 0, 0, 0xff01, 0xff02, 0, 0].map((d) => w(0, d)), ...ended, ['s', 100], ...where(false)]],
  ['the interrupt request, released by nIEN and by device 1, and withdrawn by the status and the next command', [
    ...ready, ...packet([0x00]), q, ['w', 1, 6, 2], q, ['w', 1, 6, 0], q, w(6, 0xb0), q, status, ['r', 1, 6], w(6, 0xa0), q, ['r', 1, 6], q, status, q,
    ...packet([0x00]), q, w(7, 0xa0), q, ['r', 1, 6], r(2), ...Array.from({ length: 6 }, () => w(0, 0)), q, ['w', 1, 6, 4], q, ['w', 1, 6, 0], q]],
];

// xorshift32, so that the random runs are the same on every host.
function random(seed: number): (n: number) => number {
  let x = seed >>> 0 || 1;
  return (n) => {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    return x % n;
  };
}

// Random use: reads, the table of contents, and sounds played, paused and asked about.
function fuzz(seed: number): Command[] {
  const int = random(seed);
  const out: Command[] = [...ready];
  for (let i = 0; i < 40; i++) {
    const kind = int(5);
    if (kind === 0) out.push(...read10(int(196), 1 + int(4), 2048 + int(2000)));
    else if (kind === 1) out.push(...plain(0x4e), ...toc(36, int(2), int(2) === 1));
    else if (kind === 2) { const [f, n] = [[0x10, 2048], [0xf8, 2352], [0x20, 4], [0xb0, 2064]][int(4)]; out.push(...readCD(int(200), f, n, 0, f & 8)); }
    else {
      const n = 1 + int(4);
      out.push(...plain(0x45, 0, ...b4(int(2) ? 200 + int(36) : 260 + int(26)), 0, ...b2(n)), ['s', 1 + int(588 * n - 1)], ...where(int(2) === 1));
      if (int(2)) out.push(...plain(0x4b), ['s', int(300) + 1], ...where(false), ...plain(0x4b, 0, 0, 0, 0, 0, 0, 0, 1));
      if (int(2)) out.push(['s', 588 * n + 10], ...how, ...sense);
    }
  }
  return out;
}

// Every run of the corpus, by name.
export const RUNS: [string, Command[]][] = [
  ...SCENARIOS,
  ...[1, 2, 3].map((seed): [string, Command[]] => [`random use, seed ${seed}`, fuzz(seed)]),
];

// The SHA-256 of MAME's lines for each run, in the order of RUNS.
export const MAME_SAW: string[] = [
  'acf83905ba6f2ef2d82c7909f8a0f9e37fae01ef1fc20b8bb5f137e8c60ee676',
  '221806d5e5389ad88dd536cd287f61aec49170b93995357e109fd413dd1ce26c',
  '8a33e2207530fbd27b7b435cce07bee43cb50585b10e69d177bd2d6ce0f2fe55',
  'f8e65779026e1ea686c70c95258d131450135f2d63d851890028c21a794b41ce',
  '8f5705f93dcdd72d7d6ecd14d4d13c8cfb69d7ed7948abab8f62d6d31dd87b02',
  'ac4ea12fca29a9aec9269a68b39e3ee91ad0b0600a7f5eadc3d7cd7794de8449',
  '93095c997ca5dc5812e39503898635c47c11a5f0b242371d4f2d1f9fdc2b3d28',
  '65c263835964fcf2fe77c430eff2c8104f0cebe56928d3e3a78a8edf68bdf256',
  '101ab9d6fa7d96df152ad9826b120e224fe56846611a92da7923f82967604335',
  'c74093f44cb51fce7261d1d2baf4a5c09f129877decbe25f2ea976ae61c50913',
  '290dc493782f1876b0a29179d2da493239aa879b70e690da1ffb9fce6342bd51',
  '7be8caa7cc69e6ceea7ec610f7fd3ba20de19ff7a85417620f3e57363db2f4a7',
  'f99229bffb9ab7817ee276454aa49ff804dbe6b450259c4907b93c73cb2c370f',
  '757321f3359e1f13c95ab46794c486c4d4a1478977c4dd520d99c215136d7adc',
];

// The bits of the status that are compared.
const COMPARED = 0xad;

// What the drive gives for a run, in the lines that test/atapi-oracle.cpp writes. A write takes two ticks (`wr` high, then
// low), and then as many as the drive is busy for; a read two (`rd` high, when `dout` is taken, then low).
export function seen(s: Session, commands: Command[]): string {
  const out: string[] = [];
  const m = s.machine;
  const value = (name: string): number => { m.settle(); return Number(m.signal(name)); };
  const settle = (): void => {
    s.setInput('cs', 1n);
    s.setInput('a', 6n);
    s.run(2);
    for (let k = 0; k < 400 && value('dout') & 0x80; k++) s.run(1);
  };
  const read = (cs: number, a: number): number => {
    s.setInput('cs', BigInt(cs));
    s.setInput('a', BigInt(a));
    s.setInput('rd', 1n);
    const v = value('dout');
    s.run(1);
    s.setInput('rd', 0n);
    s.run(1);
    return v;
  };
  const put = (k: number): void => {
    s.load('disc', k < 0 ? new Uint8Array(0) : imageOf(DISCS[k]));
    s.run(4);
  };
  put(0);
  for (const c of commands) {
    if (c[0] === 'x') {
      put(-1);
      if (c[1] >= 0) put(c[1]);
    } else if (c[0] === 'w') {
      s.setInput('cs', BigInt(c[1]));
      s.setInput('a', BigInt(c[2]));
      s.setInput('din', BigInt(c[3]));
      s.setInput('wr', 1n);
      s.run(1);
      s.setInput('wr', 0n);
      s.run(1);
      if (c[1] !== 1 || !(c[3] & 4)) settle(); // it is busy for as long as a software reset lasts
    } else if (c[0] === 'r') {
      const v = read(c[1], c[2]);
      out.push(`r ${((c[1] === 0 && c[2] === 7) || c[1] === 1 ? v & COMPARED : v).toString(16)}`);
    } else if (c[0] === 'q') {
      out.push(`q ${value('irq')}`);
    } else if (c[0] === 's') {
      const samples: number[] = [];
      for (let k = 0; k < c[1]; k++) {
        s.setInput('due', 1n);
        s.run(1);
        s.setInput('due', 0n);
        samples.push(value('left'), value('right'));
        s.run(3);
      }
      out.push(`s ${samples.map((v) => (v << 16) >> 16).join(' ')}`);
    } else {
      const got = Array.from({ length: c[1] }, () => read(0, 0));
      if (c[0] === 'd') out.push(`d ${got.map((v) => v.toString(16)).join(' ')}`);
      settle();
    }
  }
  return out.map((l) => `${l}\n`).join('');
}

async function runAll(env: CheckEnv, tier: Tier): Promise<ItemResult[]> {
  const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
  const design = elaborate([...sources, ALONE], 'alone');
  return RUNS.map(([name, commands], k) => {
    const ok = sha256(new TextEncoder().encode(seen(new Session(design, tier), commands))) === MAME_SAW[k];
    return { id: name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['the reads differ from MAME\'s'] };
  });
}

export const atapiMame: Check = {
  id: 'atapi-mame',
  machine: 'atapi',
  async run(env: CheckEnv): Promise<CheckResult> {
    return { check: 'atapi-mame', unit: 'run', items: await runAll(env, compiled) };
  },
};
