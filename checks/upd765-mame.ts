// The uPD765A floppy disk controller with the IBM PC's adapter around it (machines/upd765) against MAME's: MAME's
// upd765a_device (src/devices/machine/upd765.cpp and fdc_pll.cpp) inside MAME's pc_fdc_xt_device
// (src/devices/machine/pc_fdc.cpp, the adapter's digital output register), BSD-3-Clause, at revision MAME_REVISION.
// The corpus is UGM's own: the runs below (the digital output register written, commands given and their results
// read, the main status register read, interrupts waited for, and the DMA's transfers made whenever the adapter asks
// for one), each with the SHA-256 of what MAME's code gives for it, driven by test/upd765-oracle.cpp: a line for each
// result byte, each byte moved from the controller by DMA, each read of the main status register, and each wait for
// an interrupt (whether it came). test/upd765-mame.test.ts compiles MAME's files at that revision (fetched at test
// time, never stored here) and requires that they give exactly these hashes.
//
// MAME's drive is a stand-in (test/upd765-oracle/imagedev/floppy.h) that turns a disk image into the flux of a disk
// that the IBM PC formats as 720 KiB (80 cylinders, 2 heads, 9 sectors of 512 bytes, MFM at 250 000 bits a second),
// so that MAME's controller finds its sectors by reading the disk's ID fields and data fields bit by bit; both disks
// hold the bytes that `pattern` gives. The description takes no time to find a sector and does not model the disk's
// turning, so the runs compare what is done and in what order, not when: each command's bytes are written when the
// main status register asks for them, and each wait (for a command's result, or for an interrupt) lets time pass
// until what it waits for happens. Not compared (both sides write "--" for them): the sector that READ ID names, which
// depends on where the disk has turned to, and the cylinder, head and sector numbers of FORMAT TRACK's result, which
// the data sheet leaves undefined (MAME's are 0). Nor is the head bit of ST0 after a read or write with MT: the data
// sheet makes it the head at the interrupt, and MAME's is the head the command named.
//
// The runs use what the description describes: SPECIFY (DMA mode), SENSE DRIVE STATUS, SENSE INTERRUPT STATUS,
// RECALIBRATE, SEEK, READ DATA and WRITE DATA (MFM, 512-byte sectors, with and without MT), READ ID, FORMAT TRACK,
// invalid commands, the controller reset by the digital output register, and the DMA's terminal count. The unit a
// command names is always the drive that the digital output register selects, with its motor on: MAME's adapter, as
// the IBM PC's, does not connect the controller's unit select lines, so the register alone chooses the drive. Not in
// the runs: the commands that the description does not describe, FM recording, sector sizes other than 512 bytes,
// transfers without DMA, and commands given while the controller is held in reset; a read or write that reaches the
// end of the track without the terminal count (MAME's result names the last sector transferred, and the data sheet's
// the next); and a write ended by the terminal count within a sector (MAME, with no transfer after the terminal count,
// as on the IBM PC, writes the whole sector with 0 and reports an overrun, where the data sheet fills the rest of the
// sector with 0). The check runs each run on the
// WebAssembly tier (the other tiers agree with it by the machine's tier agreement check, checks/tiers.ts). The unit
// of the result is one run.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import type { Tier } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';

export const MAME_REVISION = 'mame0270';
export const FILES = ['machines/upd765/upd765.ugm'];

// A command: the digital output register written (['o', D]); the main status register read (['m']); time let pass
// until an interrupt is asked for (['i']), or for N microseconds (['t', N]); a command given (['c', bytes, x]), its
// transfers to the controller taking the bytes x.data, or else the bytes that x.seed seeds (`written`), and its
// x.tc-th transfer made with the terminal count.
export type Command = ['o', number] | ['m'] | ['i'] | ['t', number] | ['c', number[], { tc?: number; seed?: number; data?: number[] }];

// Byte `at` of the disk in drive d (test/upd765-oracle.cpp, image_byte, gives the same bytes).
export const pattern = (d: number, at: number): number => (at * 7 + (at >>> 9) * 13 + (at >>> 3) + d * 101) & 0xFF;
// Byte k of the data that a seed gives a write (test/upd765-oracle.cpp, write_byte).
export const written = (seed: number, k: number): number => (seed * 37 + k * 11 + (k >>> 5)) & 0xFF;

const IMAGE = 737280;
const TICKS_PER_US = 4.772727;
const LIMIT = Math.round(3_000_000 * TICKS_PER_US);

const DOR = (drive: number): Command => ['o', 0x3C | drive]; // both motors on, DMA and interrupt enabled, the drive
const cmd = (bytes: number[], x: { tc?: number; seed?: number; data?: number[] } = {}): Command => ['c', bytes, x];
const sis: Command = cmd([0x08]);
const specify: Command = cmd([0x03, 0xDF, 0x02]);
const status = (d: number, h = 0): Command => cmd([0x04, (h << 2) | d]);
export const recal = (d: number): Command[] => [cmd([0x07, d]), ['i'], sis];
export const seek = (d: number, c: number, h = 0): Command[] => [cmd([0x0F, (h << 2) | d, c]), ['m'], ['i'], sis, ['m']];
// READ DATA (MFM, with MT if mt) of sectors r.. eot of cylinder c, head h of drive d.
export const read = (d: number, c: number, h: number, r: number, eot: number, tc = 0, mt = false): Command =>
  cmd([mt ? 0xC6 : 0x46, (h << 2) | d, c, h, r, 2, eot, 0x2A, 0xFF], { tc });
const write = (d: number, c: number, h: number, r: number, eot: number, tc: number, seed: number, mt = false): Command =>
  cmd([mt ? 0xC5 : 0x45, (h << 2) | d, c, h, r, 2, eot, 0x2A, 0xFF], { tc, seed });
export const readId = (d: number, h = 0): Command => cmd([0x4A, (h << 2) | d]);
// FORMAT TRACK of head h of drive d with sectors of the IDs given, each sector filled with `fill`.
const format = (d: number, h: number, ids: [number, number, number, number][], fill: number, tc = 0): Command =>
  cmd([0x4D, (h << 2) | d, 2, ids.length, 0x50, fill], { data: ids.flat(), tc });
const ids = (c: number, h: number, order = [1, 2, 3, 4, 5, 6, 7, 8, 9]): [number, number, number, number][] => order.map((r) => [c, h, r, 2]);

// Each run begins with the controller reset by the digital output register, its four interrupts (one for each
// drive's ready line) sensed, and SPECIFY.
export const SETUP: Command[] = [['o', 0x00], DOR(0), ['m'], ['i'], sis, sis, sis, sis, specify];

const SCENARIOS: [string, Command[]][] = [
  ['after the reset: the main status register, SENSE DRIVE STATUS, SENSE INTERRUPT STATUS with no interrupt owed, and invalid commands', [
    ['m'], status(0), status(0, 1), sis, ['m'], cmd([0x00]), cmd([0x1F]), cmd([0x48]), cmd([0x87]), cmd([0x10]), cmd([0x0E]), ['m'], status(0)]],
  ['RECALIBRATE and SEEK on each drive, each sensed after its interrupt, and SENSE DRIVE STATUS between', [
    ...recal(0), status(0), ...seek(0, 5), status(0), ...seek(0, 79), ...seek(0, 79), ...seek(0, 1), status(0), ...recal(0), status(0),
    DOR(1), ...recal(1), ...seek(1, 39, 1), status(1, 1), ...seek(1, 2), status(1), DOR(0), status(0)]],
  ['READ DATA: one sector, sectors to a terminal count, and to the end of the track', [
    ...recal(0), read(0, 0, 0, 1, 9, 512), read(0, 0, 0, 3, 9, 1024), read(0, 0, 0, 7, 9, 1536), ['m'],
    ...seek(0, 12), read(0, 12, 0, 9, 9, 512), read(0, 12, 0, 5, 7, 1536), read(0, 12, 1, 9, 9, 512)]],
  ['READ DATA with MT, across head 0 to head 1, and of head 1', [
    ...seek(0, 3), read(0, 3, 0, 8, 9, 2048, true), read(0, 3, 0, 9, 9, 5120, true), read(0, 3, 1, 4, 9, 512), read(0, 3, 1, 8, 9, 1024, true)]],
  ['READ DATA ended by the terminal count within a sector', [
    ...seek(0, 7), read(0, 7, 0, 2, 9, 100), read(0, 7, 0, 5, 9, 513), ['m'], read(0, 7, 0, 1, 1, 1)]],
  ['READ DATA of sectors that are not there: a sector number beyond the track, and a cylinder that is not the head\'s', [
    ...seek(0, 4), read(0, 4, 0, 10, 10, 512), read(0, 5, 0, 1, 9, 512), read(0, 4, 0, 1, 1, 512)]],
  ['WRITE DATA, read back: one sector, sectors to a terminal count, with MT, and on drive 1', [
    ...seek(0, 20), write(0, 20, 0, 2, 9, 512, 1), read(0, 20, 0, 1, 3, 1536),
    write(0, 20, 0, 4, 9, 1024, 2), read(0, 20, 0, 3, 6, 2048),
    write(0, 20, 0, 9, 9, 1024, 3, true), read(0, 20, 0, 9, 9, 1024, true),
    DOR(1), ...seek(1, 33), write(1, 33, 1, 5, 9, 512, 4), read(1, 33, 1, 4, 6, 1536), DOR(0), read(0, 20, 0, 2, 2, 512)]],
  ['WRITE DATA to the end of the track, and on head 1', [
    ...seek(0, 9), write(0, 9, 0, 8, 9, 1024, 5), read(0, 9, 0, 7, 9, 1536), write(0, 9, 1, 3, 9, 512, 6), read(0, 9, 1, 3, 4, 1024)]],
  ['READ ID on each head and drive', [
    ...seek(0, 6), readId(0), readId(0, 1), DOR(1), ...seek(1, 11), readId(1), readId(1, 1), DOR(0), readId(0)]],
  ['FORMAT TRACK, then the track read and its sectors\' IDs', [
    ...seek(0, 15), format(0, 0, ids(15, 0), 0xE5), read(0, 15, 0, 1, 9, 1024), read(0, 15, 0, 9, 9, 512), readId(0),
    format(0, 1, ids(15, 1, [1, 3, 5, 7, 9, 2, 4, 6, 8]), 0x6C), read(0, 15, 1, 4, 5, 1024), read(0, 15, 0, 3, 3, 512)]],
  ['the controller reset again: its four interrupts, the heads where they were, and a read after', [
    ...seek(0, 25), ['o', 0x38], ['t', 50], ['o', 0x3C], ['i'], sis, sis, sis, sis, sis, specify, status(0), read(0, 25, 0, 1, 1, 512)]],
  ['interrupts disabled by the digital output register: a seek\'s interrupt held until they are enabled', [
    ['o', 0x34], ...recal(0), ['o', 0x34], cmd([0x0F, 0x00, 0x08]), ['t', 100000], ['o', 0x3C], ['i'], sis, status(0)]],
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

// Random work on both drives: seeks, reads and writes of sectors within the track, with or without MT, ended by a
// terminal count at the end of a sector or by the end of the track, READ ID, SENSE DRIVE STATUS, and now and then a
// read of a cylinder the head is not on.
function fuzz(seed: number): Command[] {
  const int = random(seed);
  const out: Command[] = [];
  const cyl = [0, 0];
  let drive = 0;
  out.push(...recal(0), DOR(1), ...recal(1), DOR(0));
  for (let i = 0; i < 24; i++) {
    const d = int(4) === 0 ? 1 - drive : drive;
    if (d !== drive) { out.push(DOR(d)); drive = d; }
    const h = int(2);
    const k = int(10);
    if (k < 2) {
      cyl[d] = int(80);
      out.push(...seek(d, cyl[d], h));
    } else if (k < 5 || k === 9) {
      const r = 1 + int(9), eot = Math.max(r, 1 + int(9)), mt = int(3) === 0;
      const sectors = 1 + int(eot - r + 1);
      const c = k === 9 && int(3) === 0 ? (cyl[d] + 1) % 80 : cyl[d];
      out.push(read(d, c, h, r, eot, sectors * 512, mt));
    } else if (k < 8) {
      const r = 1 + int(9), eot = Math.max(r, 1 + int(9));
      out.push(write(d, cyl[d], h, r, eot, (1 + int(eot - r + 1)) * 512, int(256), int(4) === 0));
    } else {
      out.push(int(2) ? readId(d, h) : status(d, h));
    }
  }
  return out;
}

// Every run of the corpus, by name.
export const RUNS: [string, Command[]][] = [
  ...SCENARIOS,
  ...[1, 2, 3, 4].map((seed): [string, Command[]] => [`random work, seed ${seed}`, fuzz(seed)]),
].map(([name, commands]): [string, Command[]] => [name, [...SETUP, ...commands]]);

// The SHA-256 of MAME's lines for each run, in the order of RUNS.
export const MAME_SAW: string[] = [
  "b366a86c02ac31a4f100d68b96a530e068556e558e45626514896744bcdb0b8d",
  "ff3fc9fa5053e2c1dfc06eab53ed973a2a1df00e7d6adbafea761d62c2d072c5",
  "41144194bf79e4b7e2bd7f1bff1d4d6e4758de93bbcb909832d37b70559bb622",
  "ca8b4234ef30c3dbc9b1fe6c9711c92017dc762ffbce1eab2adc5e9870111d6c",
  "53f22ce55f84dba430f4f85b42f60cc9d1f7fe730f9562e5e1686b1a527ef753",
  "511fa1c045e0118c4dc7d853d2e3e79e340702195b0b028d8a76ddbaef98129e",
  "c8da3dc38df6cbcd54408831f4e87717c386cf6dd5f631b5e66c755cb224f61d",
  "309aa13cb70ee5187204f86a7ecdc32e27fb8ea37335d21e84e3cfe33fc29c8c",
  "e14fd74b596565e026fbae2fa8a2bfa3c0a1f20e21fe45bfbe28aae8fc85632e",
  "921f236baa4b13d71fbace9db2094e8aa358c332293933ac7af191dcf8e6e965",
  "d21f60bc1165069217301317b0daee3738df73384989d2e361770d06d600d706",
  "3a19068d3989fab66f1f612d074ea2f7a488a5ab7bcf0babe11b22e5f4501aa7",
  "a77906313428a761f58bbc639fb66020aaf44ce028069053204744839b761fa6",
  "0fa1d8c9e2011bb57f81194fed9f29c6b6595e56c151e2312c671de8cf228a03",
  "b80b84f7ff36f41c0baee5dfe46ea528f7ad7de4ed9147b81b1f74e62c4324fb",
  "0b428e0c3b7430247bf019e2b411ee357913f67efca5a50a3d7eefd0b239d9cb",
];

// The line for byte k of a command's result, as test/upd765-oracle.cpp writes it: "r --" for what is not compared
// (READ ID's sector number; FORMAT TRACK's cylinder, head and sector numbers), and ST0 without its head bit after a
// read or write with MT.
export function result(first: number, k: number, v: number): string {
  const op = first & 0x1F;
  if ((op === 0x0A && k === 5) || (op === 0x0D && k >= 3 && k <= 5)) return 'r --';
  const masked = (op === 0x05 || op === 0x06) && (first & 0x80) !== 0 && k === 0 ? v & 0xFB : v;
  return `r ${masked.toString(16).padStart(2, '0')}`;
}

// What the controller gives for a run, in the lines test/upd765-oracle.cpp writes. A register write takes two
// ticks (`wr` high, then low); a read two (`rd` high, when `dout` is taken, then low). Time passes a tick at a time,
// and whenever `drq` is high a DMA transfer is made: `dack` high for a tick (with `dma_wr` and `din` for a transfer
// to the controller, `dout` taken for one from it, and `tc` for the terminal count), then low for a tick. After the
// transfer with the terminal count no more are made, as the IBM PC's DMA controller masks its channel then.
export function seen(s: Session, commands: Command[]): string {
  const out: string[] = [];
  const m = s.machine;
  const pin = (name: string): number => { m.settle(); return Number(m.signal(name)); };
  const hex = (v: number): string => v.toString(16).padStart(2, '0');
  const reg = (a: number): number => { s.setInput('a', BigInt(a)); return pin('dout'); };
  const put = (a: number, v: number): void => {
    s.setInput('a', BigInt(a));
    s.setInput('din', BigInt(v));
    s.setInput('wr', 1n);
    s.run(1);
    s.setInput('wr', 0n);
    s.run(1);
  };
  const take = (a: number): number => {
    s.setInput('a', BigInt(a));
    s.setInput('rd', 1n);
    const v = pin('dout');
    s.run(1);
    s.setInput('rd', 0n);
    s.run(1);
    return v;
  };
  let toController = false, transfers = 0, tcAt = 0, seed = 0;
  let data: number[] = [];
  const service = (): void => {
    while (pin('drq') === 1 && (tcAt === 0 || transfers < tcAt)) {
      transfers++;
      const last = tcAt !== 0 && transfers === tcAt;
      if (last) s.setInput('tc', 1n);
      s.setInput('dack', 1n);
      if (toController) {
        s.setInput('dma_wr', 1n);
        s.setInput('din', BigInt(data.length === 0 ? written(seed, transfers - 1) : transfers <= data.length ? data[transfers - 1] : 0));
      } else {
        out.push(`d ${hex(pin('dout'))}`);
      }
      s.run(1);
      s.setInput('dack', 0n);
      s.setInput('dma_wr', 0n);
      s.setInput('tc', 0n);
      s.run(1);
    }
  };
  // Lets time pass, making transfers, until `done` or the limit; false if the limit came first.
  const wait = (done: () => boolean): boolean => {
    service();
    for (let t = 0; !done(); t++) {
      if (t >= LIMIT) return false;
      s.run(1);
      service();
    }
    return true;
  };
  for (const c of commands) {
    if (c[0] === 'o') {
      put(2, c[1]);
    } else if (c[0] === 'm') {
      out.push(`m ${hex(reg(4))}`);
    } else if (c[0] === 'i') {
      out.push(`i ${wait(() => pin('irq') === 1) ? 1 : 0}`);
    } else if (c[0] === 't') {
      for (let t = Math.round(c[1] * TICKS_PER_US); t > 0; t--) { s.run(1); service(); }
    } else {
      const [, bytes, x] = c;
      tcAt = x.tc ?? 0;
      seed = x.seed ?? 0;
      data = x.data ?? [];
      const op = bytes[0] & 0x1F;
      toController = op === 0x05 || op === 0x09 || op === 0x0D;
      transfers = 0;
      let ok = true;
      for (const b of bytes) {
        ok = wait(() => (reg(4) & 0xC0) === 0x80);
        if (!ok) break;
        put(5, b);
      }
      if (ok) ok = wait(() => { const v = reg(4); return (v & 0xC0) === 0xC0 || (v & 0x90) === 0x80; });
      if (!ok) { out.push('x'); continue; }
      for (let k = 0; (reg(4) & 0xC0) === 0xC0; k++) out.push(result(bytes[0], k, take(5)));
    }
  }
  return out.map((l) => `${l}\n`).join('');
}

// A session of the description with both disks holding the pattern.
export function session(sources: { file: string; text: string }[], tier: Tier): Session {
  const s = new Session(elaborate(sources, 'upd765'), tier);
  for (const d of [0, 1]) {
    const values = new Uint32Array(IMAGE);
    for (let i = 0; i < IMAGE; i++) values[i] = pattern(d, i);
    s.machine.writeMemory(s.machine.memSlot(`disk${d}`), values);
    s.machine.setReg(`size${d}`, BigInt(IMAGE));
  }
  return s;
}

async function runAll(env: CheckEnv, tier: Tier): Promise<ItemResult[]> {
  const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
  return RUNS.map(([name, commands], k) => {
    const ok = sha256(new TextEncoder().encode(seen(session(sources, tier), commands))) === MAME_SAW[k];
    return { id: name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['the results, the transfers, the status or the interrupts differ from MAME\'s'] };
  });
}

export const upd765Mame: Check = {
  id: 'upd765-mame',
  machine: 'upd765',
  async run(env: CheckEnv): Promise<CheckResult> {
    return { check: 'upd765-mame', unit: 'run', items: await runAll(env, wasm) };
  },
};
