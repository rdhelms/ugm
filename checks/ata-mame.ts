// The ATA disk (machines/ata) against MAME's ATA hard disk (src/devices/machine/atahle.cpp and atastorage.cpp,
// ide_hdd_device_base; BSD-3-Clause), at revision MAME_REVISION. The corpus is UGM's own: the runs below (register
// writes and reads, the data register read and written, sectors of the image filled with a pattern), each with the
// SHA-256 of what MAME's code gives for it, driven by test/ata-oracle.cpp: a line for each register read, and for each
// IDENTIFY DEVICE answer its words that give the drive's geometry and capacity. test/ata-mame.test.ts compiles MAME's files
// at that revision (fetched at test time, never stored here) and requires that they give exactly these hashes.
//
// Both drives have the description's default geometry (615 cylinders, 4 heads, 17 sectors) and are device 0 with no
// device 1. MAME's drive takes time for its commands, as a real drive does, and UGM's description does not (it is
// done in the tick after a write); so after each write the driver lets MAME's drive finish what the write started,
// and each read is made when neither drive is busy. The runs use what ATA-2 specifies and MAME's drive does: READ
// SECTORS, WRITE SECTORS and READ VERIFY SECTORS by CHS and by LBA, READ MULTIPLE and WRITE MULTIPLE in blocks of 1,
// 2, 4, 8 and 16 sectors, SEEK (70h), RECALIBRATE (10h), EXECUTE DEVICE DIAGNOSTIC, INITIALIZE DEVICE PARAMETERS,
// IDENTIFY DEVICE, SET FEATURES 01h and 81h, and a software reset. Not in the runs: sectors that are not on the disk
// (MAME's drive does not check an address, and fails only where its image ends), commands and features that the
// runs do not name, and device 1, but for selecting it while the drive asks for an interrupt (MAME's drive gives a status of 50h for an absent device 1, where ATA-2 gives 00h).
// Not compared: the index bit of the status (IDX), which MAME's drive pulses as time passes; the address registers
// after RECALIBRATE, which ATA-2 leaves unspecified; the words of IDENTIFY DEVICE other than the drive's geometry and
// capacity (words 1, 3, 6, 60 and 61: the drives give different names and features, and MAME's does not update its
// current geometry, words 54 to 58, after INITIALIZE DEVICE PARAMETERS). The interrupt request (INTRQ) is compared
// where a run asks for it (['q']): in the run that tests it and in the random runs of seeds 4 and 5. The check runs each run on the compiled tier (the other tiers
// agree with it by the machine's tier agreement check, checks/tiers.ts). The unit of the result is one run.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import type { Tier } from '../src/executor.ts';
import { compiled } from '../src/compile.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';

export const MAME_REVISION = 'mame0270';
export const FILES = ['machines/ata/ata.ugm'];

// A command: sector L of the image filled with the pattern (['f', L]), register A of the command block (C = 0) or the
// control block (C = 1) written (['w', C, A, D]) or read (['r', C, A]), IDENTIFY DEVICE's 256 words read (['i']), or
// the interrupt request seen (['q']).
export type Command = ['f', number] | ['w', number, number, number] | ['r', number, number] | ['i'] | ['q'];

// Byte k of a sector L that the pattern fills.
export const pattern = (lba: number, k: number): number => (lba * 31 + k * 7 + (k >> 3)) & 0xFF;

const w = (a: number, d: number): Command => ['w', 0, a, d];
const r = (a: number): Command => ['r', 0, a];
const status: Command = r(7);
const taskFile: Command[] = [1, 2, 3, 4, 5, 6, 7].map(r);
const command = (c: number): Command[] => [w(7, c), status];
const chs = (c: number, h: number, s: number, n: number, dev = 0): Command[] => [w(2, n), w(3, s), w(4, c & 0xFF), w(5, c >> 8), w(6, 0xA0 | (dev << 4) | h)];
const lba = (n: number, count: number, dev = 0): Command[] => [w(2, count), w(3, n & 0xFF), w(4, (n >> 8) & 0xFF), w(5, (n >> 16) & 0xFF), w(6, 0xE0 | (dev << 4) | ((n >> 24) & 15))];
const words = (n: number): Command[] => Array.from({ length: n }, () => r(0));
const put = (n: number, f: (k: number) => number): Command[] => Array.from({ length: n }, (_, k) => w(0, f(k)));
const features = (f: number): Command[] => [w(1, f), ...command(0xEF)];
const TOTAL = 615 * 4 * 17;
const q: Command = ['q'];
const alt: Command = ['r', 1, 6];
// A command without data: written, the request seen, the status read, the request seen again.
const asked = (c: number): Command[] => [w(7, c), q, alt, q, status, q];

const SCENARIOS: [string, Command[]][] = [
  ['the task file at power-on, and IDENTIFY DEVICE', [...taskFile, r(0), ...command(0xEC), ['i'], ...taskFile]],
  ['READ SECTORS by CHS: one sector, then sectors across a head and a cylinder, with the task file after each', [
    ['f', 0], ['f', 1], ['f', 16], ['f', 17], ['f', 67], ['f', 68], ['f', 69],
    ...chs(0, 0, 1, 2), ...command(0x20), ...words(256), status, ...words(256), ...taskFile,
    ...chs(0, 0, 16, 3), ...command(0x21), ...words(768), ...taskFile,
    ...chs(0, 3, 17, 3), ...command(0x20), ...words(768), ...taskFile]],
  ['READ SECTORS by LBA, up to the last sector', [
    ['f', 1000], ['f', 1001], ['f', TOTAL - 1], ['f', TOTAL - 2],
    ...lba(1000, 2), ...command(0x20), ...words(512), ...taskFile,
    ...lba(TOTAL - 2, 2), ...command(0x20), ...words(512), ...taskFile]],
  ['WRITE SECTORS, then READ SECTORS of what was written', [
    ...lba(300, 2), ...command(0x30), ...put(256, (k) => k * 0x0101), status, ...put(256, (k) => 0xFFFF - k), ...taskFile,
    ...lba(300, 2), ...command(0x20), ...words(512), ...taskFile,
    ...chs(5, 2, 9, 1), ...command(0x31), ...put(256, (k) => (k * 0x3B1) & 0xFFFF), ...taskFile,
    ...chs(5, 2, 9, 1), ...command(0x20), ...words(256), ...taskFile]],
  ['READ VERIFY SECTORS, SEEK and RECALIBRATE', [
    ...lba(50, 5), ...command(0x40), ...taskFile, ...chs(7, 1, 3, 4), ...command(0x41), ...taskFile,
    ...chs(100, 2, 5, 1), ...command(0x70), ...taskFile, ...command(0x10), r(1)]],
  ['INITIALIZE DEVICE PARAMETERS, then CHS addresses in its geometry and IDENTIFY DEVICE', [
    ['f', 0], ['f', 40], ['f', 41], ['f', 100],
    w(2, 20), w(6, 0xA7), ...command(0x91), ...taskFile,
    ...chs(0, 2, 1, 2), ...command(0x20), ...words(512), ...taskFile, ...command(0xEC), ['i'],
    ...chs(0, 5, 1, 1), ...command(0x20), ...words(256), ...taskFile]],
  ['SET MULTIPLE MODE, READ MULTIPLE and WRITE MULTIPLE', [
    ['f', 10], ['f', 11], ['f', 12], ['f', 13], ['f', 14],
    w(2, 4), ...command(0xC6), ...taskFile, ...lba(10, 5), ...command(0xC4), ...words(1024), status, ...words(256), ...taskFile,
    ...lba(400, 6), ...command(0xC5), ...put(1024, (k) => k), status, ...put(512, (k) => k ^ 0x5A5A), ...taskFile,
    ...lba(400, 6), ...command(0x20), ...words(1536), ...taskFile,
    ...[1, 2, 8, 16].flatMap((n): Command[] => [w(2, n), ...command(0xC6), ...lba(600, 17), ...command(0xC4), ...words(17 * 256), ...taskFile])]],
  ['8-bit transfers: SET FEATURES 01h, then reads and writes a byte at a time, and 81h back to words', [
    ['f', 20], ['f', 21],
    ...features(0x01), ...taskFile, ...lba(20, 1), ...command(0x20), ...words(512), ...taskFile,
    ...lba(500, 1), ...command(0x30), ...put(512, (k) => (k * 5) & 0xFF), ...taskFile,
    ...features(0x81), ...taskFile, ...lba(500, 1), ...command(0x20), ...words(256), ...taskFile]],
  ['a software reset: the task file after SRST, and a transfer cut off by it', [
    ['f', 30], ...lba(30, 2), ...command(0x20), ...words(100),
    ['w', 1, 6, 0x04], ['w', 1, 6, 0x00], ...taskFile, ['r', 1, 6], r(0),
    ...lba(30, 1), ...command(0x20), ...words(256), ...taskFile]],
  ['EXECUTE DEVICE DIAGNOSTIC', [...lba(77, 3), ...command(0x90), ...taskFile, ...command(0x90), ['r', 1, 6]]],
  ['the interrupt request: for each command, each sector and each block, withdrawn by the status, a command and a reset, released by nIEN and device 1', [
    q, ['f', 5], ['f', 6], ['f', 7], ['f', 8], ['f', 9],
    ...lba(5, 3), w(7, 0x20), q, alt, q, status, q, ...words(256), q, status, q, ...words(256), q, status, ...words(256), q, status, q,
    ...lba(700, 2), w(7, 0x30), q, ...put(256, (k) => k), q, status, q, ...put(256, (k) => ~k & 0xFFFF), q, status, q,
    w(2, 2), ...asked(0xC6), ...lba(5, 5), w(7, 0xC4), q, status, ...words(256), q, ...words(256), q, status, q,
    ...words(256), q, status, ...words(512), q, status, q,
    w(2, 4), ...asked(0xC6), ...lba(800, 6), w(7, 0xC5), q, ...put(256 * 3, (k) => k * 3), q, ...put(256, (k) => k), q, status,
    ...put(256, (k) => k ^ 0xFF), q, ...put(256, (k) => k), q, status, q,
    ...lba(5, 4), ...asked(0x40), ...chs(3, 1, 2, 1), ...asked(0x70), ...asked(0x10), w(2, 17), w(6, 0xA3), ...asked(0x91),
    ...features(0x81), q, w(7, 0xEC), q, status, q, ['i'], q,
    ...asked(0x90),
    ['w', 1, 6, 0x02], w(7, 0x10), q, ['w', 1, 6, 0x00], q, ['w', 1, 6, 0x02], q, ['w', 1, 6, 0x00], q, status, q,
    w(7, 0x10), q, w(6, 0xB0), q, w(6, 0xA0), q,
    ['w', 1, 6, 0x04], q, ['w', 1, 6, 0x00], q, ...taskFile, q,
    w(7, 0x10), q, ...lba(900, 1), w(7, 0x30), q, ...put(256, (k) => k), q, status, q]],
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

// Random use: sectors written and read back by LBA and by CHS, in single and multiple modes, in counts of 1 to 4,
// with the task file read after each command.
// With `irq`, the interrupt request is seen after each command is written and after each sector's data moves.
function fuzz(seed: number, irq = false): Command[] {
  const int = random(seed);
  const out: Command[] = [];
  for (let i = 0; i < 24; i++) {
    const count = 1 + int(4);
    const at = int(TOTAL - count);
    const address = int(2) ? lba(at, count) : chs(Math.floor(at / 68), Math.floor(at / 17) % 4, (at % 17) + 1, count);
    const multiple = int(3) === 0;
    if (multiple) out.push(w(2, [1, 2, 4][int(3)]), ...command(0xC6));
    const writing = int(2) === 0;
    if (!writing) for (let k = 0; k < count; k++) if (int(2)) out.push(['f', at + k]);
    const c = writing ? (multiple ? 0xC5 : 0x30) : (multiple ? 0xC4 : 0x20);
    out.push(...address, ...(irq ? [w(7, c), q, status, q] : command(c)));
    for (let k = 0; k < count; k++) {
      if (writing) out.push(...put(256, () => int(0x10000)));
      else out.push(...words(256));
      if (irq) out.push(q, ...(int(2) ? [status, q] : []));
    }
    out.push(...taskFile);
  }
  return out;
}

// Every run of the corpus, by name.
export const RUNS: [string, Command[]][] = [
  ...SCENARIOS,
  ...[1, 2, 3].map((seed): [string, Command[]] => [`random use, seed ${seed}`, fuzz(seed)]),
  ...[4, 5].map((seed): [string, Command[]] => [`random use with the interrupt request, seed ${seed}`, fuzz(seed, true)]),
];

// The SHA-256 of MAME's lines for each run, in the order of RUNS.
export const MAME_SAW: string[] = [
  "ae2dd68e0eb54d2d8db8b17507db24aad2a6ce77059143f54b29b9199a9211e1",
  "5292dba822d05e75c09c7016394f0ddb7d52b44da670c1da0516dba328309f7e",
  "f62148c08a691974f1071d26c051961d3643b3ac5f64dd9b75b00893b3d66fe6",
  "6d0b0c7c142c9b1c227dd11332f52d44eb3ce1ead932d89d2a1ffbb470e5d8b3",
  "027ae2caebf6779bc27e019a2204ce6d6ca16ae924201dd52ad325aaf555bbff",
  "9d8668d8548a1c9ee187d6a20399a8f0499dc734a4f0f98fd8112c02170dc2bc",
  "9889946917e38dcb9337a69c231afe169eb8a3a2aa670f54b7ec7c51ca069060",
  "e845f2a83e10f6dc129460d9e98099995b34441e2e01139e7ca65b5330b7b13d",
  "894c12d296a40694f6a31e8f07d9c6cf439cc81ab209d9e1bfb797b2126e4bfc",
  "638915d07a56f9044ebbdf27ccc29c3c0227fde9811e2be91299391251a0d134",
  "86472e54bc6894e8672f559a79ecb6e0457a48b5292434d2932ec6d415008190",
  "c0d63bd0eddefba695cc0127353354e72166481e175eee70b155eebe8964b208",
  "0721313ac85894042074cb1d9e13867b334920f64121ed7b045c16bc31fd8593",
  "801d82a0532c754317740d8c8548486ffb8ba6e3f2db143c6380340505a54adf",
  "094693836d4bcafa9733e91849434a07784bf4822f77f4341084d954c99ba127",
  "73d7115f4eda44402af35e05a72865e07bec17999113328cacbbbb475f4e5499",
];

// What the drive gives for a run, in the lines that test/ata-oracle.cpp writes. A write takes two ticks (`wr` high,
// then low) and then two more for what it starts; a read two (`rd` high, when `dout` is taken, then low).
export function seen(s: Session, commands: Command[]): string {
  const out: string[] = [];
  const m = s.machine;
  // A sector filled is one that the drive has a record of, as if it had been written (machines/ata/ata.ugm, `written`).
  const written = m.memSlot('written');
  const fill = (lba: number): void => {
    const used = Number(m.reg('used'));
    let at = 0;
    while (at < used && Number(m.memValue(written, at)) + 65536 * Number(m.memValue(written, at + 1)) !== lba) at += 258;
    const words = [lba % 65536, lba >>> 16, ...Array.from({ length: 256 }, (_, j) => pattern(lba, 2 * j) | (pattern(lba, 2 * j + 1) << 8))];
    words.forEach((x, j) => m.setMemValue(written, at + j, BigInt(x)));
    m.setReg('used', BigInt(Math.max(used, at + 258)));
  };
  const read = (cs: number, a: number): number => {
    s.setInput('cs', BigInt(cs));
    s.setInput('a', BigInt(a));
    s.setInput('rd', 1n);
    m.settle();
    const v = Number(m.signal('dout'));
    s.run(1);
    s.setInput('rd', 0n);
    s.run(1);
    return v;
  };
  for (const c of commands) {
    if (c[0] === 'f') {
      fill(c[1]);
    } else if (c[0] === 'w') {
      s.setInput('cs', BigInt(c[1]));
      s.setInput('a', BigInt(c[2]));
      s.setInput('din', BigInt(c[3]));
      s.setInput('wr', 1n);
      s.run(1);
      s.setInput('wr', 0n);
      s.run(3);
    } else if (c[0] === 'r') {
      const status = (c[1] === 0 && c[2] === 7) || (c[1] === 1 && c[2] === 6);
      const v = read(c[1], c[2]);
      out.push(`r ${(status ? v & ~0x02 : v).toString(16)}`);
    } else if (c[0] === 'q') {
      m.settle();
      out.push(`q ${Number(m.signal('irq'))}`);
    } else {
      const words = Array.from({ length: 256 }, () => read(0, 0));
      out.push(`i ${[1, 3, 6, 60, 61].map((k) => words[k].toString(16)).join(' ')}`);
    }
  }
  return out.map((l) => `${l}\n`).join('');
}

async function runAll(env: CheckEnv, tier: Tier): Promise<ItemResult[]> {
  const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
  const design = elaborate(sources, 'ata_disk');
  return RUNS.map(([name, commands], k) => {
    const ok = sha256(new TextEncoder().encode(seen(new Session(design, tier), commands))) === MAME_SAW[k];
    return { id: name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['the reads differ from MAME\'s'] };
  });
}

export const ataMame: Check = {
  id: 'ata-mame',
  machine: 'ata',
  async run(env: CheckEnv): Promise<CheckResult> {
    return { check: 'ata-mame', unit: 'run', items: await runAll(env, compiled) };
  },
};
