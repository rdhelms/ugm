// Checks of the ATA disk (machines/ata) against what ATA-2 (ANSI X3.279-1996) says, driving its registers from here as
// a host does. They check this description's own behaviour; no claim rests on them.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { changesFrom, elaborate, Session, withChanges, type Design } from '../src/index.ts';
import { compiled } from '../src/compile.ts';
import { machineSources } from './load.ts';

// The drive with nothing else, and its disk as a machine gives it to the host; it has room for `written` sectors.
const alone = (written: number): Design => elaborate([...machineSources('ata'), { file: 'alone.ugm', text: `component alone {
  in a: u3; in cs: u1; in rd: u1; in wr: u1; in din: u16;
  out dout: u16;
  inst disk: ata_disk(WRITTEN = ${written});
  comb {
    disk.a = a; disk.cs = cs; disk.rd = rd; disk.wr = wr; disk.din = din;
    dout = disk.dout;
  }
  host media drive(memory = disk.part, length = disk.length, at = disk.from, fetch = disk.fetch, most = 615 * 4 * 17 * 256, optional = 1);
  host save drive_changes(memory = disk.written, length = disk.used, changes = drive);
}` }], 'alone');
const TOTAL = 615 * 4 * 17; // 615 cylinders, 4 heads, 17 sectors
const design = alone(TOTAL);

function drive(s = new Session(design, compiled)) {
  const m = s.machine;
  const write = (cs: number, a: number, x: number): void => {
    s.setInput('cs', BigInt(cs));
    s.setInput('a', BigInt(a));
    s.setInput('din', BigInt(x));
    s.setInput('wr', 1n);
    s.run(1);
    s.setInput('wr', 0n);
    s.run(1);
  };
  // A read: the value while rd is 1, then the drive acts as rd falls.
  const read = (cs: number, a: number): number => {
    s.setInput('cs', BigInt(cs));
    s.setInput('a', BigInt(a));
    s.setInput('rd', 1n);
    s.run(1);
    m.settle();
    const v = Number(m.signal('dout'));
    s.setInput('rd', 0n);
    s.run(1);
    return v;
  };
  const status = () => read(0, 7);
  const command = (c: number) => write(0, 7, c);
  const chs = (c: number, h: number, sec: number, n: number) => {
    write(0, 2, n);
    write(0, 3, sec);
    write(0, 4, c & 255);
    write(0, 5, c >> 8);
    write(0, 6, 0xA0 | h);
  };
  const lba = (n: number, count: number) => {
    write(0, 2, count);
    write(0, 3, n & 255);
    write(0, 4, (n >> 8) & 255);
    write(0, 5, (n >> 16) & 255);
    write(0, 6, 0xE0 | ((n >> 24) & 15));
  };
  const words = (n: number) => Array.from({ length: n }, () => read(0, 0));
  // Byte i of the medium: the low byte of word i / 2 first.
  const byte = (i: number) => s.content('drive')[i];
  return { s, write, read, status, command, chs, lba, words, byte };
}

test('at power-on the ATA disk is ready, with device 0\'s signature in its task file', () => {
  const d = drive();
  assert.equal(d.status(), 0x50, 'DRDY and DSC');
  // ATA-2 9.1: error 01h (no error), sector count 01h, sector number 01h, cylinder 0000h, device/head 00h.
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((a) => d.read(0, a)), [0x01, 0x01, 0x01, 0x00, 0x00, 0x00]);
  assert.equal(d.read(1, 6), 0x50, 'the alternate status is the status');
});

test('IDENTIFY DEVICE gives 256 words: the geometry, the name, LBA, and the number of sectors', () => {
  const d = drive();
  d.write(0, 6, 0xA0);
  d.command(0xEC);
  assert.equal(d.status(), 0x58, 'DRQ: the words are ready');
  const w = d.words(256);
  assert.equal(d.status(), 0x50, 'done');
  assert.deepEqual([w[0], w[1], w[3], w[6]], [0x0040, 615, 4, 17]);
  const text = (from: number, to: number) => w.slice(from, to).map((x) => String.fromCharCode(x >> 8, x & 255)).join('');
  assert.equal(text(27, 47).trimEnd(), 'UGM ATA disk');
  assert.equal(w[49] & 0x0200, 0x0200, 'LBA supported');
  assert.equal(w[47] & 255, 16, 'READ/WRITE MULTIPLE: up to 16 sectors a block');
  assert.equal(w[60] | (w[61] << 16), TOTAL);
  assert.equal(w[57] | (w[58] << 16), TOTAL, 'the current geometry holds every sector');
});

test('WRITE SECTORS and READ SECTORS move 16-bit words, by CHS address and by LBA, the same sectors', () => {
  const d = drive();
  // Cylinder 1, head 2, sector 3: LBA (1 x 4 + 2) x 17 + 2 = 104. Two sectors.
  d.chs(1, 2, 3, 2);
  d.command(0x30);
  assert.equal(d.status() & 0x08, 0x08);
  for (let i = 0; i < 512; i++) d.write(0, 0, (i * 0x0101 + 7) & 0xFFFF);
  assert.equal(d.status(), 0x50);
  // The registers name the last sector reached; the count is the sectors not reached.
  assert.deepEqual([d.read(0, 2), d.read(0, 3), d.read(0, 4), d.read(0, 6) & 15], [0, 4, 1, 2]);
  assert.equal(d.byte(104 * 512), 7);
  assert.equal(d.byte(104 * 512 + 1), 0);
  assert.equal(d.byte(105 * 512 + 2), (257 * 257 + 7) & 255);
  d.lba(104, 2);
  d.command(0x20);
  const back = d.words(512);
  assert.deepEqual(back, Array.from({ length: 512 }, (_, i) => (i * 0x0101 + 7) & 0xFFFF));
  assert.equal(d.status(), 0x50);
});

test('with 8-bit transfers (SET FEATURES 01h) the data register moves a byte at a time, each word\'s low byte first', () => {
  const d = drive();
  d.write(0, 6, 0xA0);
  d.write(0, 1, 0x01);
  d.command(0xEF);
  assert.equal(d.status(), 0x50);
  d.lba(5, 1);
  d.command(0x30);
  for (let i = 0; i < 512; i++) d.write(0, 0, i & 255);
  assert.equal(d.status(), 0x50);
  assert.deepEqual([0, 1, 2, 3].map((i) => d.byte(5 * 512 + i)), [0, 1, 2, 3]);
  d.lba(5, 1);
  d.command(0x20);
  assert.deepEqual(d.words(512), Array.from({ length: 512 }, (_, i) => i & 255));
  d.write(0, 1, 0x81); // 8-bit transfers off
  d.command(0xEF);
  d.lba(5, 1);
  d.command(0x20);
  assert.equal(d.read(0, 0), 0x0100);
});

test('a sector that is not on the disk is IDNF; an unknown command or feature is ABRT; device 1 is absent', () => {
  const d = drive();
  d.lba(TOTAL, 1);
  d.command(0x20);
  assert.deepEqual([d.status(), d.read(0, 1)], [0x51, 0x10], 'ERR, IDNF');
  d.chs(0, 0, 18, 1); // sector 18 of a track of 17
  d.command(0x20);
  assert.deepEqual([d.status(), d.read(0, 1)], [0x51, 0x10]);
  d.write(0, 6, 0xA0);
  d.command(0x50); // FORMAT TRACK: not described
  assert.deepEqual([d.status(), d.read(0, 1)], [0x51, 0x04], 'ERR, ABRT');
  d.write(0, 1, 0x55);
  d.command(0xEF);
  assert.deepEqual([d.status(), d.read(0, 1)], [0x51, 0x04]);
  d.write(0, 6, 0xB0); // device 1
  assert.equal(d.status(), 0x00, 'device 0 answers 00h for an absent device 1');
  d.command(0xEC);
  assert.equal(d.status(), 0x00, 'and does not take its commands');
  d.write(0, 6, 0xA0);
  assert.equal(d.status() & 0x08, 0, 'no transfer was started');
});

test('a software reset (SRST) holds the drive busy, then gives the power-on state and ends 8-bit transfers', () => {
  const d = drive();
  d.write(0, 1, 0x01);
  d.command(0xEF);
  d.write(0, 3, 0x33);
  d.write(1, 6, 0x06); // SRST, nIEN
  assert.equal(d.read(1, 6) & 0x80, 0x80, 'BSY');
  d.write(1, 6, 0x02);
  assert.equal(d.status(), 0x50);
  assert.deepEqual([1, 2, 3].map((a) => d.read(0, a)), [0x01, 0x01, 0x01]);
  d.lba(0, 1);
  d.command(0x20);
  assert.ok(d.read(0, 0) <= 0xFFFF);
  d.write(1, 6, 0x06);
  d.write(1, 6, 0x02);
  d.lba(0, 1);
  d.command(0xEC);
  assert.equal(d.read(0, 0), 0x0040, 'a whole word: 8-bit transfers ended with the reset');
});

test('INITIALIZE DEVICE PARAMETERS sets the geometry of CHS addresses; READ MULTIPLE needs SET MULTIPLE MODE; READ VERIFY reads nothing out', () => {
  const d = drive();
  d.lba(40, 1);
  d.command(0x30);
  for (let i = 0; i < 256; i++) d.write(0, 0, 0xBEEF);
  // 8 heads of 10 sectors: LBA 40 is cylinder 0, head 4, sector 1.
  d.write(0, 2, 10);
  d.write(0, 6, 0xA7);
  d.command(0x91);
  assert.equal(d.status(), 0x50);
  d.chs(0, 4, 1, 1);
  d.command(0x20);
  assert.equal(d.read(0, 0), 0xBEEF);
  d.chs(0, 4, 1, 1);
  d.command(0xC4);
  assert.deepEqual([d.status(), d.read(0, 1)], [0x51, 0x04], 'no block size set');
  d.write(0, 2, 3);
  d.command(0xC6);
  assert.equal(d.status(), 0x51, 'a block of 3 sectors is not one the drive takes');
  d.write(0, 2, 4);
  d.command(0xC6);
  assert.equal(d.status(), 0x50);
  d.chs(0, 4, 1, 1);
  d.command(0xC4);
  assert.equal(d.read(0, 0), 0xBEEF);
  d.lba(TOTAL - 2, 4);
  d.command(0x40);
  assert.deepEqual([d.status(), d.read(0, 1), d.read(0, 2)], [0x51, 0x10, 2], 'the last two sectors verified, two not on the disk');
});

const RECORDS = { elements: 256, bytes: 2 }; // the records of a drive's changes
// The words of a sector whose every word follows from its number.
const sector = (n: number): number[] => Array.from({ length: 256 }, (_, i) => (n * 509 + i * 3 + 1) & 0xFFFF);
const contentOf = (sectors: number): Uint8Array => new Uint8Array(Uint16Array.from(Array.from({ length: sectors }, (_, n) => sector(n)).flat()).buffer);

test('the drive reads its disk a sector at a time, each there when its first word is read, and holds 0s past the content\'s end', () => {
  const d = drive();
  d.s.load('drive', contentOf(40));
  d.lba(36, 6);
  d.command(0x20);
  assert.deepEqual(d.words(6 * 256), [36, 37, 38, 39].flatMap(sector).concat(new Array(512).fill(0)));
  assert.equal(d.status(), 0x50);
  // Another sector's words after a transfer that was not read to its end, and byte by byte.
  d.lba(3, 2);
  d.command(0x20);
  assert.deepEqual(d.words(100), sector(3).slice(0, 100));
  d.write(0, 1, 0x01);
  d.command(0xEF);
  d.lba(7, 2);
  d.command(0x20);
  assert.deepEqual(d.words(1024), [7, 8].flatMap(sector).flatMap((w) => [w & 255, w >> 8]));
});

test('what is written is kept beside the content, a record a sector, and is there again in a drive given both', () => {
  const content = contentOf(40);
  const d = drive();
  d.s.load('drive', content);
  const put = (n: number, words: number[]) => { d.lba(n, 1); d.command(0x30); for (const w of words) d.write(0, 0, w); };
  const get = (x: ReturnType<typeof drive>, n: number, count = 1) => { x.lba(n, count); x.command(0x20); return x.words(256 * count); };
  put(5, sector(100));
  put(9, sector(101));
  put(TOTAL - 1, sector(102));
  put(9, sector(103)); // the same sector again: no other record
  assert.deepEqual(get(d, 4, 6), [4, 100, 6, 7, 8, 103].flatMap(sector));
  // A sector reaches the disk whole: one whose words do not all come leaves it as it was.
  d.lba(20, 1);
  d.command(0x30);
  for (let i = 0; i < 255; i++) d.write(0, 0, 0xFFFF);
  d.write(1, 6, 0x04);
  d.write(1, 6, 0x00);
  assert.deepEqual(get(d, 20), sector(20));
  assert.equal(d.s.size('drive_changes'), 3 * 258 * 2);
  assert.deepEqual(d.s.contents().get('drive'), content);
  const now = d.s.content('drive');
  assert.equal(now.length, TOTAL * 512);
  assert.deepEqual([...new Uint16Array(now.slice(5 * 512, 6 * 512).buffer)], sector(100));
  // The changes that make it of the content are the same, but for the order of the records.
  assert.deepEqual(withChanges(content, changesFrom(content, now, RECORDS), RECORDS), now);
  assert.equal(changesFrom(content, now, RECORDS).length, 3 * 258 * 2);
  assert.equal(changesFrom(now, now, RECORDS).length, 0);
  const next = drive();
  next.s.load('drive', content);
  next.s.load('drive_changes', d.s.content('drive_changes'));
  assert.deepEqual(get(next, 4, 6), [4, 100, 6, 7, 8, 103].flatMap(sector));
  assert.deepEqual(get(next, TOTAL - 1), sector(102));
});

// The DOS PC gives its disk no tick in which it has nothing to do (machines/dos-pc, at_ata_card).
test('a tick in which the ATA disk is not busy changes none of its registers', () => {
  const d = drive();
  const m = d.s.machine;
  const run = d.s.run.bind(d.s);
  let rested = 0;
  const one = (): ReturnType<typeof run> => {
    run(0); // what the host gave is there
    m.settle();
    const rests = Number(m.signal('disk.busy')) === 0;
    const before = rests ? design.regs.map((_, slot) => m.regValue(slot)) : [];
    const out = run(1);
    if (rests) rested++;
    before.forEach((v, slot) => assert.equal(m.regValue(slot), v, design.regs[slot].path));
    return out;
  };
  d.s.run = (n) => {
    for (let k = 1; k < n; k++) one();
    return one();
  };
  d.s.load('drive', new Uint8Array(TOTAL * 512).fill(7));
  d.lba(5, 2);
  d.command(0x20);
  assert.equal(d.words(512).every((w) => w === 0x0707), true);
  d.s.run(5);
  d.lba(5, 1);
  d.command(0x30);
  for (let k = 0; k < 256; k++) d.write(0, 0, k);
  d.s.run(5);
  const changes = d.s.content('drive_changes');
  d.s.load('drive_changes', new Uint8Array(0));
  d.s.run(5);
  d.s.load('drive_changes', changes);
  d.s.run(5);
  d.lba(5, 1);
  d.command(0x20);
  assert.deepEqual(d.words(256), Array.from({ length: 256 }, (_, k) => k));
  assert.ok(rested > 10, `it rested in ${rested} ticks`);
});

test('a drive without room for another written sector ends the write with a device fault, and still writes those it has', () => {
  const d = drive(new Session(alone(2), compiled));
  d.lba(10, 3);
  d.command(0x30);
  for (let i = 0; i < 3 * 256; i++) d.write(0, 0, i);
  assert.deepEqual([d.status(), d.read(0, 1), d.read(0, 2), d.read(0, 3)], [0x71, 0x04, 1, 12], 'DF, ERR; ABRT; one sector left, sector 12');
  d.lba(11, 1);
  d.command(0x30);
  for (let i = 0; i < 256; i++) d.write(0, 0, 7);
  assert.equal(d.status(), 0x50);
  d.lba(10, 3);
  d.command(0x20);
  assert.deepEqual(d.words(768), [...Array.from({ length: 256 }, (_, i) => i), ...new Array(256).fill(7), ...new Array(256).fill(0)]);
});
