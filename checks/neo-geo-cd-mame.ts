// The unit of the Neo Geo CD (machines/neo-geo/cd.ugm, neogeo_cd_unit) against MAME's (src/mame/neogeo/neogeocd.cpp and
// src/mame/shared/megacdcd.cpp, BSD-3-Clause, at revision MAME_REVISION), whose behaviour the description follows. The corpus is UGM's
// own: the runs below, each with the SHA-256 of what MAME's code gives for it, driven by test/neo-geo-cd-mame-oracle.cpp: each
// word read, each interrupt looked at, what programs have set for the board, and the memory that the copying circuit has
// written. test/neo-geo-cd-mame.test.ts compiles MAME's files at that revision (fetched at test time, never stored here)
// and requires that they give exactly these hashes. The unit of the result is one run.
//
// The unit is on RIG: a memory of 64 KiB words that the circuit copies in, and a tick between any two accesses.
//
// The runs keep to what MAME and the description both have. Where cd.ugm and machines/lc8951 differ on purpose, they do not look: MAME counts
// on from the LC8951's register 0; it leaves bit 1 of its register 1 alone while data are sent, does not tell of
// their end there, and leaves the count of bytes; it does not count the sectors that pass while the LC8951 does not take them or
// takes them with no RAM, counts on in its RAM and gives an interrupt for each sector of sound; it gives the header of the sector that a
// command names before that sector has come; and it tells the disc's end without the 150 sectors before the first.
// Of a word that the circuit copies by the byte, bits 15..8 are not looked at: the memories of 8 bits do not have them.
// MAME's change of a letter in some discs' sectors, which passes a test for copies, is not in a run, and not in the description.

import { elaborate } from '../src/elaborate.ts';
import type { Design } from '../src/ir.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { wasm } from '../src/wasm.ts';
import { discImage, type Disc } from './compact-discs.ts';
import { CD_FILES } from './neo-geo-files.ts';

export const MAME_REVISION = 'mame0270';

// A command: ['w', register, word] writes a word and ['b', register, byte] the byte at an odd address of FF0000-FF01FF, ['r', register] reads a
// word; ['m', place, word] puts a word in the memory and ['d', place, count, bits] looks at words of it, through `bits`; ['n', n] lets the
// time of n sectors pass; 'i' looks at the interrupt that waits and its vector, 'a' takes it when there is one; 's' looks at what is set for the board.
export type Command = ['w' | 'b' | 'm', number, number] | ['r' | 'n', number] | ['d', number, number, number] | 'i' | 'a' | 's';

// ----- the disc: a track of data and two of sound, whose bytes are functions of their places -----

export const TRACKS: { sectors: number; data: boolean }[] = [{ sectors: 400, data: true }, { sectors: 160, data: false }, { sectors: 230, data: false }];
const time = (n: number): string => [Math.floor(n / 4500), Math.floor(n / 75) % 60, n % 75].map((v) => String(v).padStart(2, '0')).join(':');

export function dataByte(sector: number, i: number): number {
  const x = Math.imul(sector * 2048 + i + 1, 0x9E3779B1) >>> 0;
  return (x ^ (x >>> 13)) >>> 24;
}

function disc(): Disc {
  const files = new Map<string, Uint8Array>();
  let sheet = '';
  let at = 0;
  TRACKS.forEach(({ sectors, data }, k) => {
    const name = `${k + 1}.bin`;
    const bytes = new Uint8Array(sectors * (data ? 2048 : 2352));
    for (let i = 0; data && i < bytes.length; i++) bytes[i] = dataByte(at + (i >> 11), i & 2047);
    files.set(name, bytes);
    sheet += `FILE "${name}" BINARY\n  TRACK 0${k + 1} ${data ? 'MODE1/2048' : 'AUDIO'}\n    INDEX 01 ${time(0)}\n`;
    at += sectors;
  });
  return { sheet, files };
}

// ----- the runs -----

const list = <T>(n: number, f: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => f(i));
const long = (at: number, v: number): Command[] => [['w', at, v >>> 16], ['w', at + 2, v & 0xffff]];
const chip = (register: number, ...values: number[]): Command[] => [['b', 0x101, register], ...values.map((v): Command => ['b', 0x103, v])];
const readChip = (register: number, count = 1): Command[] => [['b', 0x101, register], ...list(count, (): Command => ['r', 0x102])];

// The ten digits of a command, or of an answer, over the drive's four wires.
function command(...digits: number[]): Command[] {
  const all = [...digits, ...Array<number>(9 - digits.length).fill(0)];
  all.push((10 + 160 - all.reduce((a, b) => a + b, 0)) % 16);
  return all.flatMap((v): Command[] => [['b', 0x163, v], ['b', 0x165, 2], ['b', 0x165, 3]]);
}
const answer: Command[] = list(10, (): Command[] => [['r', 0x160], ['b', 0x165, 0], ['b', 0x165, 1]]).flat();
const place = (sector: number): number[] => [...time(sector + 150).replaceAll(':', '')].map(Number);
const play = (sector: number): Command[] => command(3, 0, ...place(sector));
const ask = (...digits: number[]): Command[] => [...command(2, 0, 0, ...digits), ...answer];

// The LC8951 takes the sectors, and interrupts for each.
const takes: Command[] = [...chip(1, 0x22), ...chip(8, 0, 0), ...chip(10, 0x84, 0, 0, 0)];
const programs: Record<string, number[]> = {
  fill: [0xffdd, 0xfcf5, 0x92f6, 0x2602, 0xfdff, 0xffff, 0xfcf5, 0x8af0, 0x1609], fill2: [0xffcd, 0xfcf5, 0x92f6, 0x2602, 0xfdff, 0x7006, 0x6100, 0x2412, 0x13fc],
  words: [0xfe3d, 0xfcf5, 0x82bf, 0x93bf, 0xf629, 0x02fd, 0xffff, 0xf17d, 0xfcf5], words2: [0xfe6d, 0xfcf5, 0x82bf, 0xf693, 0xbf29, 0x02fd, 0xffff, 0xc515, 0xfcf5],
  bytes: [0xe2dd, 0xfcf5, 0x82be, 0x93da, 0xbe93, 0xdabe, 0xf62d, 0x02fd, 0xffff], addresses: [0xfef5, 0xfcf5, 0x92e8, 0xbe96, 0xf629, 0x02fd, 0xffff, 0xfc3d, 0xfcf5],
  addressBytes: [0xcffd, 0xfcf5, 0xe8da, 0x92da, 0x92db, 0x96db, 0x96f6, 0x2e02, 0xfdff], discWords: [0xffc5, 0xfcf5, 0xa6f6, 0x2602, 0xfdff, 0xfc2d, 0xfcf5, 0x8492, 0xda92],
  discBytes: [0xfc2d, 0xfcf5, 0x8492, 0xda92, 0xdaf6, 0x2a02, 0xfdff, 0x48e7, 0xfffe], unknown: [0x1234, 0xfcf5, 0, 0, 0, 0, 0, 0, 0],
};
const copy = (program: string, first: number, second: number, count: number, filler = 0): Command[] => [
  ['b', 0x61, 0], ...programs[program].map((v, k): Command => ['w', 0x7e + 2 * k, v]), ...long(0x64, first), ...long(0x68, second), ['w', 0x6c, filler], ...long(0x70, count), ['b', 0x61, 0x40]];
const marks = (at: number, count: number, seed: number): Command[] => list(count, (i): Command => ['m', at + 2 * i, (Math.imul(seed + i, 0x9E37) ^ (i << 3)) & 0xffff]);

function random(seed: number): (n: number) => number {
  let x = seed >>> 0;
  return (n) => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % n; };
}

export const RUNS: { name: string; commands: Command[] }[] = [
  { name: 'every register of a word read at power-on', commands: ['i', 's', ...list(256, (k): Command => ['r', 2 * k]).filter((c) => c[1] !== 0x102)] },
  { name: 'the copying circuit fills words, with each of the two programs for it', commands: [
    ...copy('fill', 0x1000, 0, 100, 0x1234), ['d', 0xff0, 120, 0xffff], ...copy('fill2', 0x1080, 0, 3, 0xabcd), ['d', 0xff0, 120, 0xffff], ...copy('fill', 0x3000, 0, 0, 0x5555), ['d', 0x3000, 4, 0xffff]] },
  { name: 'it copies words, forwards into themselves too, and begins again where it ended', commands: [
    ...marks(0x2000, 64, 7), ...copy('words', 0x2000, 0x4000, 64), ['d', 0x3ff0, 80, 0xffff], ...long(0x70, 5), ['b', 0x61, 0x40], ['d', 0x4000, 80, 0xffff],
    ...copy('words2', 0x2000, 0x2002, 20), ['d', 0x1ff0, 40, 0xffff]] },
  { name: 'it copies words to the low bytes of twice as many', commands: [...marks(0x2000, 40, 99), ...copy('bytes', 0x2000, 0x6000, 40), ['d', 0x5ff0, 100, 0xff]] },
  { name: 'it writes addresses, whole and by the byte, and does nothing for a program that is not known', commands: [
    ...copy('addresses', 0x1100, 0, 50), ['d', 0x10f0, 120, 0xffff], ...copy('addressBytes', 0x7000, 0, 30), ['d', 0x6ff0, 140, 0xffff], ...copy('unknown', 0x100, 0x200, 9, 0x77), ['d', 0x100, 200, 0xffff]] },
  { name: 'sectors in the LC8951\'s RAM: their headers, their places, and an interrupt for each', commands: [
    ...takes, ...play(16), ...answer, 'i', ...list(6, (): Command[] => [['n', 1], 'i', ...readChip(1), ...readChip(4, 6), ...readChip(12, 4), ...readChip(1), 'a', 'i', ['b', 0x0f, 0x20], 'i']).flat()] },
  { name: 'the data of sectors by the word and by the byte', commands: [
    ...takes, ...play(200), ...['discWords', 'discBytes', 'discWords'].flatMap((program, k): Command[] => [
      ['n', 1], 'i', 'a', ...readChip(8, 2), ...readChip(15), ...chip(2, 0xff, 7, 4 + ((0x930 * (k + 1)) & 0xff), (0x930 * (k + 1)) >> 8, 0),
      ...copy(program, program === 'discBytes' ? 0x4001 : 0x8000, 0, 1024), ...chip(7, 0), ...readChip(1), ['b', 0x0f, 0x20], 'i',
      ['d', program === 'discBytes' ? 0x4000 : 0x8000, program === 'discBytes' ? 2048 : 1024, program === 'discBytes' ? 0xff : 0xffff]]),
    ...chip(1, 0x20), ...copy('discWords', 0x100, 0, 16), ['d', 0x100, 16, 0xffff]] },
  { name: 'the drive\'s interrupts, by its mask, held back, taken and acknowledged', commands: [
    ['n', 3], 'i', ['w', 2, 0x0050], ['n', 1], 'i', 'a', 'i', ['n', 1], 'i', 'a', ['b', 0x0f, 0x10], 'i', ['b', 0x181, 0], ['n', 2], 'i', ['b', 0x181, 0xff], 'i', ['b', 0x0f, 0], 'i', 'a',
    ['b', 0x0f, 0x38], 'i', ['w', 2, 0x0010], ['n', 1], 'i', 'a', ['b', 0x0f, 0x10], ['w', 2, 0x0f0f], ['n', 1], 'i', ['w', 2, 0x0040], ['n', 1], 'i'] },
  { name: 'both kinds of interrupt at once: the drive\'s first, and the data\'s when that is acknowledged', commands: [
    ['w', 2, 0x0550], ...takes, ...play(30), ...list(4, (): Command[] => [['n', 1], 'i', 'a', 'i', ['b', 0x0f, 0x10], 'i', 'a', ...readChip(15), ['b', 0x0f, 0x20], 'i']).flat(),
    ['n', 1], ['b', 0x0f, 0x20], 'i', 'a', 'i'] },
  { name: 'what the drive tells of the disc, before anything else', commands: [
    ...answer, ...ask(4), ...ask(0), ...ask(1), ...ask(2), ...[1, 2, 3, 4, 99].flatMap((t) => [...ask(5, Math.floor(t / 10), t % 10), ...ask(6, Math.floor(t / 10), t % 10)]), ...ask(7), ...ask(9), ...ask(5, 0, 0)] },
  { name: 'the drive plays data and sound, pauses, plays on, stops, and tells where it is', commands: [
    ...takes, ...play(390), ...answer, ['n', 3], ...ask(0), ...ask(1), ...ask(2), ...command(6), ...answer, ...ask(0), ['n', 2], ...ask(0), ...chip(10, 0),
    ...play(450), ...answer, ['n', 4], ...ask(0), ...ask(1), ...ask(2), ...command(6), ...answer, ['n', 3], ...ask(0), ...command(7), ...answer, ['n', 1], ...ask(0),
    ...play(556), ...answer, ['n', 9], ...ask(0), ...ask(1), ...ask(2), ...command(1), ...answer, ['n', 2], ...ask(0), ...ask(2)] },
  { name: 'commands to go to a place, to begin, that nobody knows, and that say nothing', commands: [
    ...command(4, 0, ...place(120)), ...answer, ...ask(0), ['n', 2], ...ask(0), ...command(10), ...answer, ...command(5), ...answer, ...command(0), ...answer, ...command(15), ...answer,
    ...command(6), ...answer, ...command(0, 1, 2, 3), ...answer] },
  { name: 'what programs set for the board', commands: [
    ...[0x121, 0x123, 0x127, 0x129, 0x141, 0x143, 0x147, 0x149].flatMap((at): Command[] => [['b', at, 0], 's']), ...[1, 4, 5, 0].flatMap((v): Command[] => [['b', 0x105, v], 's']),
    ...[1, 2, 3, 0].flatMap((v): Command[] => [['b', 0x1a1, v], 's', ['b', 0x1a3, v & 1], 's']), ['b', 0x16d, 1], 's', ['b', 0x16d, 0xff], 's', ['b', 0x16d, 0], 's',
    ['b', 0x183, 0xff], 's', ['b', 0x183, 0], 's', ['b', 0x17, 1], ['r', 0x16], ['b', 0x17, 0], ['r', 0x16], ['b', 0x101, 9], ['r', 0x100]] },
  ...list(4, (k) => ({ name: `accesses at random, seed ${k + 1}`, commands: anything(k + 1) })),
];

function anything(seed: number): Command[] {
  const int = random(seed * 0x2545F491);
  const out: Command[] = [...marks(0, 4096, seed), ...takes, ['w', 2, 0x50]];
  let sound = false;
  let playing = false;
  let took = 0;
  let fresh = false; // a sector was taken since the last command
  for (let n = 0; n < 120; n++) {
    const k = int(12);
    if (k === 0) {
      sound = int(3) === 0;
      const at = sound ? 400 + int(300) : int(330);
      out.push(...chip(8, 0, 0), ...chip(12, 0, 0), ...chip(10, sound ? 0 : 0x84), ...play(at), ...answer);
      playing = true;
      took = 0;
      fresh = false;
    } else if (k <= 3) {
      const count = 1 + int(3);
      for (let i = 0; i < count; i++) {
        out.push(['n', 1], 'i');
        if (!sound && playing) { took++; fresh = true; }
      }
    } else if (k === 4) out.push(...copy(['fill', 'words', 'addresses', 'addressBytes', 'words2'][int(5)], int(0x3000) * 2, 0x8000 + int(0x3000) * 2, 1 + int(200), int(0x10000)));
    else if (k === 5) out.push('a', 'i');
    else if (k === 6) out.push(['b', 0x0f, [0x08, 0x10, 0x20, 0x38, 0][int(5)]], 'i');
    else if (k === 7) out.push(...ask([0, 1, 2, 4, 5, 6][int(6)], int(1), int(5)));
    else if (k === 8) out.push(['b', 0x181, int(4)], 'i', ['b', 0x181, 1]);
    else if (k === 9 && int(2)) { out.push(...command([1, 6, 10, 4][int(4)], 0, ...place(int(300))), ...answer); playing = fresh = false; }
    else if (k === 10) out.push(['b', [0x105, 0x121, 0x141, 0x123, 0x143, 0x127, 0x147, 0x129, 0x149, 0x16d, 0x1a1, 0x1a3, 0x183][int(13)], int(2)], 's');
    else if (fresh && took < 13) out.push(...readChip(4, 6));
    if (took >= 13) { out.push(...chip(8, 0, 0), ...chip(12, 0, 0)); took = 0; }
  }
  return [...out, ['d', 0, 0x8000, 0xffff]];
}

// The SHA-256 of what MAME gives for each run, in the order of RUNS.
export const MAME_SAW: string[] = [
  '64f4f0b55b9d0548ad23b0c85dccc47483b7dd8b6ace710bba01aacc136722a3',
  '7859960fd6420a4bd61876317ca895ce872dbc5d22ebc2e6d5c75addc57e5c8c',
  'e825870d89c5db60c4c07a91fb4fc35dcc425436b739cd5d2ea733c4e79fd273',
  'c3e0f4d825d45ec32da66309b6fd79eb6683e94497906a6c084e014cd5b6b466',
  '89038cad0260227a56fa285e5e23d2ea5de440a2ff1ab4b3e10072fd644a90be',
  '8aa2531ecfdb31c06f16f3bbd545a791c2948784d2093a972ef7f81a313a4fcc',
  '014ccc92a37fc5598a1e0517ba3c75c18f03cbeff3e606a11220126772ce5330',
  '3d5aedc60f3bce5e9ad04f2adc3b21e1550d4a27590c86630ecdde106bace5d1',
  'c05f8e0514b41ac0f536bad4cc8c534dd6697b860354ec0782266a5e9f6c1a2e',
  '9a5ff62f9c049011223ed79de68b7753ed6fb3069b918bd466bf3625ffa3216f',
  '57d2a93c5ba772ec2b8149ee9dd620b39141d298e72433a1e6582832bfdee52c',
  '5cdbef68cbde14dd2fac71dc780624628994f59856707aa87aaa3c4dfadf95cc',
  '9821daade9707b301a36dce2da6caa85d313abbaf191eade74258eb93a46ff0a',
  '5ca846e55dcc689c995e1cddfcc329ce31c2ab45714c5cfbb666ebcc5938e44a',
  '7ee1eb485d4776e6ee54f5f066c88d9010c7b001caf649dbb05bddb9511a4630',
  '2b1ea03b76f0170a708b348fdb1be44df37a4a3f616b59058ba21b2d060220d4',
  '5ef557b0cbb2b6e8b63d40c760e52dec3959513d262cb2e1198c68f8525f37bd',
];

const RIG = `component rig {
  in at: u8;
  in rd: u1;
  in wr: u1;
  in upper: u1;
  in lower: u1;
  in din: u16;
  in told: u1;
  in passes: u1;         // time passes, a sample's in every 4 ticks
  out dout: u16;
  out waits: u1;
  out vector: u8;
  out busy: u1;
  out set: u16;
  inst unit: neogeo_cd_unit;
  mem memory: u16[32768];
  reg quarter: u2;
  host clock main(ticks = 176400);
  host media disc(memory = unit.bytes, length = unit.disc.length, at = unit.disc.from, fetch = unit.disc.fetch, optional = 1, removable = 1);
  host save kept(memory = memory);
  comb {
    unit.at = at;
    unit.rd = rd;
    unit.wr = wr;
    unit.upper = upper;
    unit.lower = lower;
    unit.din = din;
    unit.told = told;
    unit.owns = unit.copies;
    unit.read = memory[unit.copy_at[15:1]];
    unit.sampling = passes && quarter == 3;
    dout = unit.dout;
    waits = unit.waits;
    vector = unit.vector;
    busy = unit.busy;
    set = cat(3'd0, unit.no_sprites, unit.no_fixed, unit.z80_waits, unit.z80_reset, unit.ram_vectors, 2'd0, unit.area, unit.sprite_bank, unit.sample_bank);
  }
  tick {
    if passes { quarter = quarter + 1; }
    if unit.copy_strobe && unit.copy_writes { memory[unit.copy_at[15:1]] = unit.copy_data; }
  }
}
`;

export function seen(design: Design, image: Uint8Array, commands: Command[]): Uint8Array {
  const s = new Session(design, wasm);
  s.load('disc', image);
  s.run(400); // the disc's table is read
  const out: number[] = [];
  const put = (v: number): void => { out.push(v >> 8, v & 0xff); };
  const set = (name: string, v: number): void => s.setInput(name, BigInt(v));
  const get = (name: string): number => { s.machine.settle(); return Number(s.output(name)); };
  const memory = s.machine.memSlot('memory');
  const cells = new Uint32Array(32768);
  for (const c of commands) {
    if (c === 'i') { put(get('waits') ? get('vector') : 0); continue; }
    if (c === 's') { put(get('set')); continue; }
    if (c === 'a') {
      if (!get('waits')) { put(0); continue; }
      put(get('vector'));
      set('told', 1); s.run(1); set('told', 0);
      continue;
    }
    const [kind, a] = c;
    if (kind === 'n') { set('passes', 1); s.run(4 * 588 * a); set('passes', 0); s.run(8); }
    else if (kind === 'm') s.machine.writeMemory(memory, Uint32Array.of(c[2]), a >> 1);
    else if (kind === 'd') {
      s.machine.copyMemory(memory, cells);
      for (let i = 0; i < c[2]; i++) put(cells[(a >> 1) + i] & c[3]);
    } else {
      set('at', a >> 1);
      if (kind === 'r') { set('rd', 1); set('upper', 1); set('lower', 1); put(get('dout')); }
      else { set('wr', 1); set('upper', kind === 'w' ? 1 : 0); set('lower', 1); set('din', (c[2] ?? 0) * (kind === 'w' ? 1 : 0x101)); }
      s.run(1);
      set('rd', 0);
      set('wr', 0);
      s.run(1);
      while (get('busy')) s.run(64);
    }
  }
  return Uint8Array.from(out);
}

export const neoGeoCdMame: Check = {
  id: 'neo-geo-cd-mame',
  machine: 'neo-geo',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(CD_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const design = elaborate([...sources, { file: 'checks/neo-geo-cd-mame.ts (RIG)', text: RIG }], 'rig');
    const image = discImage(disc());
    const items: ItemResult[] = RUNS.map(({ name, commands }, k) => {
      const got = sha256(seen(design, image, commands));
      const ok = got === MAME_SAW[k];
      return { id: name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [`SHA-256 ${got}; MAME's ${MAME_SAW[k]}`] };
    });
    return { check: 'neo-geo-cd-mame', unit: 'run', items };
  },
};
