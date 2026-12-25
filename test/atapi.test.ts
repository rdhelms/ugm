// Checks of the ATAPI CD-ROM drive (machines/atapi) against what SFF-8020i says, driving its registers from here as a host
// does, where checks/atapi-mame.ts cannot ask MAME's drive. They check this description's own behaviour; no claim rests on
// them.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { elaborate, Session } from '../src/index.ts';
import { compiled } from '../src/compile.ts';
import { ALONE, DISCS, imageOf, sectorOf } from '../checks/atapi-mame.ts';
import { machineSources } from './load.ts';

const design = elaborate([...machineSources('atapi'), ALONE], 'alone');

function drive(image: Uint8Array | null = imageOf(DISCS[0])) {
  const s = new Session(design, compiled);
  const m = s.machine;
  const value = (name: string): number => { m.settle(); return Number(m.signal(name)); };
  const write = (a: number, x: number): void => {
    s.setInput('a', BigInt(a));
    s.setInput('din', BigInt(x));
    s.setInput('wr', 1n);
    s.run(1);
    s.setInput('wr', 0n);
    s.run(1);
  };
  const read = (a: number): number => {
    s.setInput('a', BigInt(a));
    s.setInput('rd', 1n);
    const v = value('dout');
    s.run(1);
    s.setInput('rd', 0n);
    s.run(1);
    return v;
  };
  const status = (): number => {
    let v = read(7);
    for (let k = 0; k < 400 && v & 0x80; k++) v = read(7);
    return v;
  };
  // A packet sent: the bytes that it gives, as `blocks` of them, and its status and error at the end. `parameters` are what it takes.
  const send = (packet: number[], { limit = 0xfffe, parameters = [] as number[] } = {}) => {
    write(1, 0);
    write(4, limit & 0xff);
    write(5, limit >> 8);
    write(7, 0xa0);
    assert.equal(status() & 0x89, 0x08, 'the drive waits for the packet');
    for (let k = 0; k < 6; k++) write(0, (packet[2 * k] ?? 0) | ((packet[2 * k + 1] ?? 0) << 8));
    const blocks: number[] = [];
    const bytes: number[] = [];
    let sent = 0;
    for (let v = status(); v & 0x08; v = status()) {
      const n = read(4) | (read(5) << 8);
      blocks.push(n);
      if (read(2) === 2) for (let k = 0; k < n; k += 2) { const x = read(0); bytes.push(x & 0xff, ...(k + 1 < n ? [x >> 8] : [])); }
      else for (let k = 0; k < n; k += 2) { write(0, (parameters[sent] ?? 0) | ((parameters[sent + 1] ?? 0) << 8)); sent += 2; }
    }
    return { blocks, bytes, status: read(7), error: read(1), reason: read(2) };
  };
  const sense = (): number[] => { const { bytes } = send([3, 0, 0, 0, 18]); return [bytes[2], bytes[12], bytes[13]]; };
  // The next n samples of the sound, the left side and the right.
  const samples = (n: number): number[][] => Array.from({ length: n }, () => {
    s.setInput('due', 1n);
    s.run(1);
    s.setInput('due', 0n);
    const at = [value('left'), value('right')].map((v) => (v << 16) >> 16);
    s.run(3);
    return at;
  });
  const put = (x: Uint8Array | null): void => { s.load('disc', x ?? new Uint8Array(0)); s.run(4); };
  if (image) { put(image); sense(); }
  return { s, write, read, status, send, sense, samples, put };
}

const b4 = (n: number): number[] => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
const sampleOf = (n: number, k: number): number[] => { const b = sectorOf(0, n); return [0, 2].map((i) => ((b[4 * k + i] | (b[4 * k + i + 1] << 8)) << 16) >> 16); };

test('the ATAPI drive says that it was turned on, that no disc is in it, and that one was put in', () => {
  const d = drive(null);
  assert.equal(d.read(7), 0, 'DRDY is 0 until a command');
  assert.deepEqual([d.send([0]).error, d.sense()], [0x60, [6, 0x29, 0]]);
  const none = d.send([0]);
  assert.deepEqual([none.status, none.error, none.reason, d.sense()], [0x41, 0x20, 3, [2, 0x3a, 0]]);
  assert.equal(d.send([0x12, 0, 0, 0, 36]).bytes.length, 36, 'INQUIRY needs no disc');
  d.put(imageOf(DISCS[0]));
  assert.deepEqual([d.send([0]).error, d.sense(), d.send([0]).status], [0x60, [6, 0x28, 0], 0x40]);
});

test('the ATAPI drive refuses what the disc or the drive does not have, with its sense key in the error register', () => {
  const d = drive();
  const refused = (packet: number[]): number[] => { const r = d.send(packet); assert.deepEqual([r.status, r.error, r.bytes.length], [0x41, 0x54, 0]); return d.sense(); };
  assert.deepEqual(refused([0x28, 0, ...b4(289), 0, 0, 2]), [5, 0x21, 0], 'past the end');
  assert.deepEqual(refused([0x28, 0, ...b4(0xffffffff), 0, 0, 1]), [5, 0x21, 0]);
  assert.deepEqual(refused([0x28, 0, ...b4(200), 0, 0, 1]), [5, 0x64, 0], 'a sector of sound');
  assert.deepEqual(refused([0x04]), [5, 0x20, 0], 'no such packet');
  assert.deepEqual(refused([0x5a, 0, 0x08, 0, 0, 0, 0, 0, 64]), [5, 0x24, 0], 'no such page');
  assert.deepEqual(refused([0x1b, 0, 0, 0, 2]), [5, 0x24, 0], 'the tray');
  assert.deepEqual(d.sense(), [0, 0, 0]);
  const r = d.send([0x28, 0, ...b4(199), 0, 0, 2]);
  assert.deepEqual([r.bytes.length, r.status, r.error], [2048, 0x41, 0x54], 'the sectors before the one that cannot be read are given');
});

// The DOS PC gives its drives no tick in which they have nothing to do (machines/dos-pc, at_cd_card).
test('a tick in which the ATAPI drive is not busy and no sample is due changes none of its registers', () => {
  const d = drive();
  const run = d.s.run.bind(d.s);
  const m = d.s.machine;
  const registers = design.regs.map((_, slot) => slot);
  const idle = { ticks: 0, plays: 0 };
  d.s.run = (n) => {
    for (let k = 1; k < n; k++) one();
    return one();
  };
  const one = (): ReturnType<typeof run> => {
    run(0); // what the host put in is there
    m.settle();
    const rests = Number(m.signal('drive.busy')) === 0 && Number(m.signal('due')) === 0;
    const before = rests ? registers.map((slot) => m.regValue(slot)) : [];
    const out = run(1);
    if (rests) {
      idle.ticks++;
      idle.plays += Number(m.signal('drive.plays'));
      registers.forEach((slot, k) => assert.equal(m.regValue(slot), before[k], design.regs[slot].path));
    }
    return out;
  };
  d.send([0x28, 0, ...b4(7), 0, 0, 2]);
  d.send([0x43, 0, 0, 0, 0, 0, 0, 0, 40]);
  d.send([0x04]);
  d.sense();
  d.send([0x45, 0, ...b4(200), 0, 0, 1]);
  assert.equal(Number(m.signal('drive.plays')), 1);
  d.samples(700);
  assert.equal(Number(m.signal('drive.plays')), 0, 'the sound has ended');
  d.put(null);
  d.put(imageOf(DISCS[0]));
  assert.ok(idle.ticks > 1000 && idle.plays > 100, `it rested in ${idle.ticks} ticks, ${idle.plays} of them while it played`);
});

test('a host that takes fewer bytes at once gets a sector in several blocks', () => {
  const d = drive();
  const r = d.send([0x28, 0, ...b4(7), 0, 0, 2], { limit: 0x301 });
  assert.deepEqual(r.blocks, [0x300, 0x300, 0x200, 0x300, 0x300, 0x200]);
  assert.deepEqual(Uint8Array.from(r.bytes), Uint8Array.from([...sectorOf(1, 7).subarray(16, 2064), ...sectorOf(1, 8).subarray(16, 2064)]));
  assert.deepEqual(d.send([0x12, 0, 0, 0, 5]).blocks, [5], 'an odd number of bytes');
});

test('an image that holds only the data of its sectors: READ CD gives the sync and the header that the sector had', () => {
  const d = drive(Uint8Array.from({ length: 5 * 2048 }, (_, k) => (k * 3 + (k >> 11)) & 0xff));
  const data = Array.from({ length: 2048 }, (_, k) => ((k + 2 * 2048) * 3 + 2) & 0xff);
  assert.deepEqual(d.send([0x28, 0, ...b4(2), 0, 0, 1]).bytes, data);
  const whole = d.send([0xbe, 0, ...b4(2), 0, 0, 1, 0xf8]).bytes;
  assert.deepEqual([whole.length, whole.slice(0, 16), whole.slice(16, 2064)], [2352, [0, ...Array<number>(10).fill(255), 0, 0, 2, 2, 1], data]);
  assert.deepEqual(d.send([0x25]).bytes, [0, 0, 0, 4, 0, 0, 8, 0]);
});

test('READ CD and READ CD MSF of sound, READ HEADER, and the disc\'s one session', () => {
  const d = drive();
  assert.deepEqual(Uint8Array.from(d.send([0xbe, 4, ...b4(205), 0, 0, 2, 0x10]).bytes), Uint8Array.from([...sectorOf(0, 205), ...sectorOf(0, 206)]));
  assert.deepEqual(Uint8Array.from(d.send([0xb9, 0, 0, 0, 4, 55, 0, 4, 56, 0xf8]).bytes), sectorOf(0, 205));
  assert.deepEqual(d.send([0x44, 0, ...b4(100), 0, 0, 8]).bytes, [1, 0, 0, 0, 0, 0, 0, 100]);
  assert.deepEqual(d.send([0x44, 2, ...b4(100), 0, 0, 8]).bytes, [1, 0, 0, 0, 0, 0, 3, 25]);
  assert.deepEqual(d.send([0x43, 2, 1, 0, 0, 0, 0, 0, 12]).bytes, [0, 10, 1, 1, 0, 0x14, 1, 0, 0, 0, 2, 0]);
  assert.deepEqual(d.send([0x43, 2, 0, 0, 0, 0, 0, 0, 12, 0x40]).bytes, [0, 10, 1, 1, 0, 0x14, 1, 0, 0, 0, 2, 0], 'the format where older packets have it');
});

test('MODE SELECT sets the volume and the channels of each side, and MODE SENSE tells them', () => {
  const d = drive();
  const page = [0x0e, 0x0e, 4, 0, 0, 0, 0, 0, 1, 255, 2, 255, 0, 0, 0, 0];
  assert.deepEqual(d.send([0x5a, 0, 0x0e, 0, 0, 0, 0, 0, 24]).bytes, [0, 22, 0, 0, 0, 0, 0, 0, ...page]);
  const all = d.send([0x5a, 0, 0x3f, 0, 0, 0, 0, 1, 0]).bytes;
  assert.equal(all.length, all[0] * 256 + all[1] + 2);
  const pages: number[] = [];
  for (let k = 8; k < all.length; k += 2 + all[k + 1]) pages.push(all[k]);
  assert.deepEqual(pages, [0x01, 0x0d, 0x0e, 0x2a]);
  const select = (p: number[]): void => { assert.equal(d.send([0x55, 0x10, 0, 0, 0, 0, 0, 0, 24], { parameters: [0, 0, 0, 0, 0, 0, 0, 0, ...p] }).status, 0x40); };
  const heard = (): number[][] => { d.send([0x47, 0, 0, 0, 4, 55, 0, 4, 60]); return d.samples(40).slice(0, 40); };
  const plain = Array.from({ length: 40 }, (_, k) => sampleOf(205, k));
  assert.deepEqual(heard(), plain);
  const quiet = [...page.slice(0, 8), 2, 255, 1, 128, 0, 0, 0, 0];
  select(quiet);
  assert.deepEqual(d.send([0x5a, 0, 0x0e, 0, 0, 0, 0, 0, 24]).bytes.slice(8), quiet);
  assert.deepEqual(heard(), plain.map(([l, r]) => [r, l >> 1]), 'the sides changed over, and one of them half as loud');
  select([...page.slice(0, 8), 3, 255, 0, 255, 0, 0, 0, 0]);
  assert.deepEqual(heard(), plain.map(([l, r]) => [(l + r) >> 1, 0]), 'both channels on one side, none on the other');
});

test('the disc\'s sound: from the disc\'s first sector, in the gap before a track, up to the disc\'s end, and stopped by a read or by taking the disc out', () => {
  const how = (d: ReturnType<typeof drive>): number[] => d.send([0x42, 0, 0x40, 1, 0, 0, 0, 0, 16]).bytes;
  const sound = drive(imageOf(DISCS[2]));
  sound.send([0x45, 0, ...b4(0), 0, 0, 1]);
  assert.deepEqual(sound.samples(3), [0, 1, 2].map((k) => sampleOf(0, k)));
  const d = drive();
  d.send([0x45, 0, ...b4(245), 0, 0, 2]);
  assert.deepEqual(how(d), [0, 0x11, 0, 12, 1, 0x10, 3, 0, 0, 0, 0, 245, 0, 0, 0, 15], 'track 3, index 0, 15 sectors before its start');
  d.send([0xa5, 0, ...b4(289), ...b4(1000)]);
  assert.deepEqual(d.samples(589).slice(587), [sampleOf(289, 587), [0, 0]]);
  assert.equal(how(d)[1], 0x13);
  d.send([0x45, 0, ...b4(210), 0, 0, 9]);
  d.samples(600);
  d.send([0x28, 0, ...b4(0), 0, 0, 1]);
  assert.deepEqual([how(d)[1], d.samples(1)], [0x15, [[0, 0]]]);
  d.send([0x45, 0, ...b4(210), 0, 0, 9]);
  d.put(null);
  assert.deepEqual([d.samples(1), d.send([0]).error], [[[0, 0]], 0x20]);
});
