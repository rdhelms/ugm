// Checks of the PlayStation (machines/playstation) through its setups (machines/playstation/setups.json): UGM's test
// card (checks/playstation-test-card.ts), and a given program, which Play puts on a disc. They check this
// description's own behaviour; no claim rests on them.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { elaborate, Session, sha256, type Content } from '../src/index.ts';
import { wasm } from '../src/wasm.ts';
import { readFileSync } from 'node:fs';
import { machineDesign, root as repo } from './load.ts';
import { wholeDisc } from '../checks/playstation-disc.ts';
import { servedBytes, servedMedium, setupsOf } from '../web/build.ts';
import { makeStorages } from '../web/setup.ts';
import { testCard } from '../checks/playstation-test-card.ts';
import { DriveAlone } from '../checks/playstation-drive-ares.ts';
import { discOf, psxExe } from '../checks/playstation-ps1-tests.ts';
import { assembleR3000 } from './asmr3000.ts';
import { KEPT, musicDisc } from './playstation-discs.ts';
import { joinDiscs } from '../web/cue.ts';

const FRAME = 70765; // ticks
const PAL_FRAME = 71416; // on the PAL console, whose picture unit's clock is slower by 6530 of 715909 parts

test('the PlayStation\'s test card draws cubes that turn, plays a tune, and turns the cubes otherwise while the pad\'s right is held', () => {
  const card = testCard();
  const show = (keys: bigint) => {
    const s = new Session(machineDesign('playstation', 'playstation'), wasm);
    s.load('bios', card);
    s.run(30 * FRAME);
    s.setInput('keys_1', keys);
    const pictures: string[] = [];
    let peak = 0;
    for (let i = 0; i < 30; i++) {
      const r = s.run(FRAME);
      for (const f of r.frames) pictures.push(sha256(f.rgba));
      for (const a of r.audio) for (const c of a.channels) for (const v of c) peak = Math.max(peak, Math.abs(v));
    }
    return { pictures, peak };
  };
  const [alone, held] = [show(0n), show(1n << 5n)];
  assert.ok(new Set(alone.pictures).size > 10, 'the picture does not change');
  assert.ok(alone.peak > 1000, `the loudest sample is ${alone.peak}`);
  assert.notEqual(held.pictures.at(-1), alone.pictures.at(-1));
});

test('the PlayStation\'s setup "A program" starts the given program with the OpenBIOS that UGM serves, from the disc that UGM\'s checks make', async () => {
  const setups = setupsOf(join(repo, 'machines/playstation'))!;
  const setup = setups.setups.find((s) => s.name === 'A program')!;
  const { bytes } = assembleR3000(`
        li t0, 0x80020000
        li t1, 0x55474d
        sw t1, 0(t0)
stay:   j stay
        nop`, 0x80010000);
  const exe = psxExe(bytes, 0x80010000);
  await servedBytes(setups);
  const s = new Session(machineDesign('playstation', 'playstation'), wasm);
  const media = Object.fromEntries(s.info.media.map((m) => [m.name, m.bytes]));
  const made = await makeStorages(setups, setup, () => null, async (id) => servedMedium(setups, id), null, '', media, { disc: exe });
  assert.deepEqual(made.disc, discOf(exe));
  for (const [name, content] of Object.entries(made)) s.load(name, content);
  const written = () => Number(s.machine.memValue(s.machine.memSlot('board.ram'), 0x20000 / 4));
  for (let i = 0; i < 40 && written() !== 0x55474d; i++) s.run(15 * FRAME);
  assert.equal(written(), 0x55474d);
});

test('the PlayStation sold where television is PAL makes its picture by a clock of its own', () => {
  for (const [root, ticks] of [['playstation', FRAME], ['playstation(PAL = 1)', PAL_FRAME]] as const) {
    const s = new Session(machineDesign(root, 'playstation'), wasm);
    s.load('bios', testCard());
    s.run(20 * FRAME);
    const at = s.run(11 * PAL_FRAME).frames.map((f) => f.tick);
    assert.ok(Math.abs((at[10] - at[0]) / 10 - ticks) < 1, `${root}: a picture takes ${(at[10] - at[0]) / 10} ticks`);
  }
});

test('a disc given as a cue sheet and its files starts, its sound track is heard, and what its program writes on the memory card is there the next time', async () => {
  const setups = setupsOf(join(repo, 'machines/playstation'))!;
  await servedBytes(setups);
  const [disc, ...none] = await joinDiscs(musicDisc().map(({ name, bytes }) => ({ name, blob: new Blob([bytes as BlobPart]) })));
  assert.equal(none.length, 0);
  const image = new Uint8Array(await disc.blob.arrayBuffer());
  let card: Uint8Array | null = null;
  for (const colour of [[255, 0, 0], [0, 255, 0]]) {
    const s = new Session(machineDesign('playstation', 'playstation'), wasm);
    const bios = await servedMedium(setups, 'openbios');
    s.load('bios', bios);
    s.load('disc', image);
    if (card) s.load('card_1', card);
    let shown = '';
    let heard: Int32Array[] = [];
    for (let i = 0; i < 60 && (shown !== colour.map((c) => c & 0xf8).join(' ') || heard.length === 0); i++) {
      const r = s.run(15 * FRAME);
      const f = r.frames.at(-1)!;
      shown = [...f.rgba.subarray(4 * (100 * f.width + 100), 4 * (100 * f.width + 100) + 3)].map((c) => c & 0xf8).join(' ');
      if (r.audio[0].channels[0].some((v) => Math.abs(v) > 2000)) heard = r.audio[0].channels;
    }
    assert.equal(shown, colour.map((c) => c & 0xf8).join(' '));
    // The tone's height, by how often it passes 0 upwards: 441 times a second on the left, and twice as often on the right.
    const rises = heard.map((c) => c.filter((v, i) => i > 0 && c[i - 1] < 0 && v >= 0).length * 44100 / c.length);
    assert.ok(Math.abs(rises[0] - 441) < 10 && Math.abs(rises[1] - 882) < 15, `the tones pass 0 ${rises.map(Math.round).join(' and ')} times a second`);
    s.run(30 * FRAME);
    card = s.read('card_1');
    assert.deepEqual([...card.subarray(KEPT.at, KEPT.at + 128)], KEPT.bytes);
  }
});

// The drive alone, with its registers at the root's ports.
const DRIVE = (pal: number) => `component alone {
  in read: u1; in write: u1; in address: u2; in size: u2; in wdata: u32;
  out rdata: u32;
  inst drive: psx_cdrom(CLOCKS = 200, PAL = ${pal});
  comb { drive.read = read; drive.write = write; drive.address = address; drive.size = size; drive.wdata = wdata; drive.take = 0; rdata = drive.rdata; }
  host media disc(memory = drive.disc, length = drive.disc_length, at = drive.disc_at, fetch = drive.disc_fetch, optional = 1, removable = 1);
}`;
const driveDesign = (pal: number) => elaborate([['machines/playstation/cdrom.ugm', readFileSync(join(repo, 'machines/playstation/cdrom.ugm'), 'utf8')], ['alone.ugm', DRIVE(pal)]].map(([file, text]) => ({ file, text })), 'alone');

class Drive {
  readonly s: Session;
  constructor(disc: Content, pal = 0) {
    this.s = new Session(driveDesign(pal), wasm);
    this.s.load('disc', disc);
  }
  write(address: number, value: number): void {
    for (const [k, v] of [['address', address], ['wdata', value * 2 ** (8 * address)], ['write', 1]] as const) this.s.setInput(k, BigInt(v));
    this.s.run(1);
    this.s.setInput('write', 0n);
  }
  read(address: number): number {
    this.s.setInput('address', BigInt(address));
    this.s.setInput('read', 1n);
    this.s.run(1);
    this.s.setInput('read', 0n);
    return Number((this.s.output('rdata') >> BigInt(8 * address)) & 0xffn);
  }
  // Waits for the next interrupt, for at most about 5 seconds, and gives its number and the bytes of the answer.
  answer(): number[] {
    const { machine } = this.s;
    for (let i = 0; i < 8000 && machine.reg('drive.flag') === 0n; i++) this.s.run(100);
    const out = [Number(machine.reg('drive.flag')), ...Array.from({ length: Number(machine.reg('drive.answer_length')) }, () => this.read(1))];
    this.write(0, 1);
    this.write(3, 0x1f);
    this.write(0, 0);
    return out;
  }
  command(c: number, ...parameters: number[]): number[] {
    for (const p of parameters) this.write(2, p);
    this.write(1, c);
    return this.answer();
  }
  // The next `n` bytes of the sector's data, two at a time.
  data(n: number): number[] {
    this.write(3, 0x80);
    this.s.setInput('size', 1n);
    const out = Array.from({ length: Math.ceil(n / 2) }, () => {
      const low = this.read(2);
      return [low, Number(this.s.output('rdata') >> 24n)];
    });
    this.s.setInput('size', 0n);
    this.write(3, 0);
    return out.flat().slice(0, n);
  }
}
const bcd = (n: number): number => Math.floor(n / 10) * 16 + (n % 10);
const placeOf = (sector: number): [number, number, number] => [bcd(Math.floor((sector + 150) / 4500)), bcd(Math.floor((sector + 150) / 75) % 60), bcd((sector + 150) % 75)];
const [SETLOC, READ, PAUSE, SETMODE, SETFILTER, GETLOC, SEEK, STATUS] = [0x02, 0x06, 0x09, 0x0e, 0x0d, 0x10, 0x15, 0x01];

test('the PlayStation\'s drive reads sectors all over a disc of 74 minutes, from an image of whole sectors and from one of their data', () => {
  const SECTORS = 74 * 60 * 75;
  const dataOf = (n: number) => { const b = new Uint8Array(2048); for (let i = 0; i < 2048; i++) b[i] = (n * 31 + i * 7 + (i >> 8)) & 0xff; return b; };
  const whole = wholeDisc(new Uint8Array(0), SECTORS, dataOf);
  const data = { length: SECTORS * 2048, read: (at: number, count: number) => dataOf(at / 2048).slice(0, count), sha256: () => '' };
  for (const disc of [whole, data]) {
    const d = new Drive(disc);
    assert.deepEqual(d.command(0x14, 1), [3, 2, 0x00, 0x02]);
    assert.deepEqual(d.command(0x14, 0), [3, 2, 0x74, 0x02]);
    for (const n of [0, 16, 2047, 2048, 200_000, SECTORS - 2]) {
      assert.deepEqual(d.command(SETLOC, ...placeOf(n)), [3, 2]);
      assert.equal(d.command(READ)[0], 3);
      for (const k of [n, n + 1]) {
        assert.deepEqual(d.answer(), [1, 0x22], `sector ${k}`);
        assert.deepEqual(d.data(2048), [...dataOf(k)]);
        assert.deepEqual(d.command(GETLOC), [3, ...placeOf(k), 2, 0, 0, 8, 0]);
      }
      assert.equal(d.command(PAUSE)[0], 3);
      d.answer();
    }
    // The header of a sector that the head has only sought.
    d.command(SETLOC, ...placeOf(123_456));
    assert.equal(d.command(SEEK)[0], 3);
    assert.deepEqual(d.answer(), [2, 2]);
    assert.deepEqual(d.command(GETLOC), [3, ...placeOf(123_456), 2, 0, 0, 8, 0]);
  }
});

test('the PlayStation\'s drive gives the program no sector of sound that goes to the sound unit or that the filter leaves out', () => {
  // Of each four sectors, one of data and three of sound, of channels 1, 2 and 3 of file 1.
  const plain = wholeDisc(new Uint8Array(0), 1000, (n) => new Uint8Array(2048).fill(n & 0xff));
  const read = (at: number, count: number): Uint8Array => {
    const out = plain.read(at, count);
    const n = at / 2352;
    if (count === 2352 && n % 4 !== 0) out.set([1, n % 4, 0x64, 0, 1, n % 4, 0x64, 0], 16);
    return out;
  };
  const got = (mode: number): number[] => {
    const d = new Drive({ length: plain.length, read, sha256: plain.sha256 });
    d.command(SETFILTER, 1, 2);
    d.command(SETMODE, mode);
    d.command(SETLOC, ...placeOf(100));
    d.command(READ);
    return Array.from({ length: 4 }, () => { assert.equal(d.answer()[0], 1); return d.data(1)[0]; });
  };
  assert.deepEqual(got(0x80), [100, 101, 102, 103]);
  assert.deepEqual(got(0xc0), [100, 104, 108, 112]); // to the sound unit
  assert.deepEqual(got(0x88), [100, 104, 108, 112]); // left out by the filter
  assert.deepEqual(got(0xc8), [100, 104, 108, 112]); // one channel to the sound unit, and the others left out
});

test('the PlayStation\'s drive says that its cover is open while there is no disc, and reads the other disc after a change', () => {
  const disc = (fill: number) => new Uint8Array(500 * 2048).fill(fill);
  const d = new Drive(disc(1));
  d.command(SETLOC, ...placeOf(20));
  d.command(READ);
  d.answer();
  d.s.load('disc', new Uint8Array(0));
  assert.deepEqual(d.answer(), [5, 1, 8]);
  assert.equal(d.command(STATUS)[1] & 0x30, 0x10);
  assert.equal(d.command(STATUS)[1] & 0x30, 0x10);
  d.s.load('disc', wholeDisc(new Uint8Array(0), 500, () => new Uint8Array(2048).fill(2)));
  assert.equal(d.command(STATUS)[1] & 0x10, 0x10, 'the first answer still says that it was');
  assert.equal(d.command(STATUS)[1] & 0x10, 0);
  d.command(SETLOC, ...placeOf(20));
  d.command(READ);
  assert.deepEqual(d.answer(), [1, 0x22]);
  assert.deepEqual(d.data(3), [2, 2, 2]);
});

test('the PlayStation\'s drive says where the console was sold', () => {
  const says = (pal: number) => String.fromCharCode(...new Drive(new Uint8Array(500 * 2048), pal).command(0x19, 0x22).slice(1));
  assert.deepEqual([says(0), says(1)], ['for U/C', 'for Europe']);
});

test('the PlayStation\'s drive keeps the sides of XA-ADPCM sound apart at half the rate', () => {
  // Every sector is of sound for two sides at 18,900 samples a second, with nothing on the left. A byte holds a sample of
  // 4 bits of each side, the left one's lower.
  const plain = wholeDisc(new Uint8Array(0), 1000, () => new Uint8Array(2048));
  const read = (at: number, count: number): Uint8Array => {
    const out = plain.read(at, count);
    if (count < 2352) return out;
    out.set([1, 1, 0x64, 5, 1, 1, 0x64, 5], 16);
    for (let g = 0; g < 18; g++) out.fill(0, 24 + 128 * g, 40 + 128 * g).fill(0x50, 40 + 128 * g, 152 + 128 * g);
    return out;
  };
  const file = 'machines/playstation/cdrom.ugm';
  const d = new DriveAlone([{ file, text: readFileSync(join(repo, file), 'utf8') }], { length: plain.length, read, sha256: plain.sha256 });
  d.do(['c', SETMODE, 0xc0]);
  d.do(['c', SETLOC, ...placeOf(100)]);
  d.do(['c', READ]);
  d.do(['s', 5000]);
  const samples = new Int16Array(Uint8Array.from(Buffer.from(d.lines.at(-1)!.split(' ')[2], 'hex')).buffer);
  assert.equal(samples.length, 10000);
  assert.ok(samples.every((v, i) => (i % 2 === 0 ? v === 0 : i < 200 || v > 15000)), 'the left is silent and the right is not');
});
