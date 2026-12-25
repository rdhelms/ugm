// Checks of the Amiga 500 (machines/amiga500) through its setups (machines/amiga500/setups.json), with UGM's test disk
// (checks/amiga-test-disk.ts): the disk drive loads it with UGM's start-up ROM and with AROS' ROMs, fetched at test time
// (test/fetched.ts); the mouse and its button reach it; and its tune is heard. They check this description's own
// behaviour; no claim rests on them.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { Session, type VideoFrame } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { amigaBootRom } from '../checks/amiga-boot.ts';
import { ARROW, testDisk } from '../checks/amiga-test-disk.ts';
import { Asm68k, abs, an, d, imm, ind, post } from '../checks/asm68k.ts';
import { machineDesign, root as repo } from './load.ts';
import { setupsOf } from '../web/build.ts';
import { makeStorages } from '../web/setup.ts';
import { AROS, fetched } from './fetched.ts';
import { Random } from './random.ts';

const FRAME = 313 * 227 * 2; // ticks

// The computer as a setup starts it, with UGM's test disk in the place of a given one.
async function started(name: string): Promise<Session> {
  const setups = setupsOf(join(repo, 'machines/amiga500'))!;
  const setup = setups.setups.find((s) => s.name === name)!;
  const files = new Map<string, Uint8Array>();
  for (const [id, f] of Object.entries(setups.files)) {
    if (Object.values(setup.storages).some((st) => st.file === id)) files.set(id, await fetched(AROS.find((a) => a.sha256 === f.sha256)!));
  }
  const s = new Session(machineDesign('amiga500', 'amiga500'), wasm);
  const sizes = Object.fromEntries(s.info.media.map((m) => [m.name, m.bytes]));
  const media = await makeStorages(setups, setup, (id) => files.get(id) ?? null, async () => new Uint8Array(0), null, '', sizes, { disk: testDisk() });
  for (const [storage, bytes] of Object.entries(media)) s.load(storage, bytes);
  return s;
}

function picture(s: Session): VideoFrame {
  for (;;) {
    const { frames } = s.run(FRAME, { untilFrame: true });
    if (frames.length > 0) return frames[0];
  }
}

const pixel = (f: VideoFrame, x: number, y: number): number => (f.rgba[(y * f.width + x) * 4] << 16) | (f.rgba[(y * f.width + x) * 4 + 1] << 8) | f.rgba[(y * f.width + x) * 4 + 2];
const bars = (f: VideoFrame): number[] => Array.from({ length: 7 }, (_, k) => pixel(f, 180 + 80 * k, 250));
const BARS = [0xffff00, 0x00ffff, 0x00ff00, 0xff00ff, 0xff0000, 0x0000ff, 0xffffff];
const count = (f: VideoFrame, color: number): number => {
  let n = 0;
  for (let y = 0; y < f.height; y++) for (let x = 0; x < f.width; x++) if (pixel(f, x, y) === color) n++;
  return n;
};

for (const [name, seconds] of [["UGM's test disk", 6], ['A disk that loads itself', 6], ['A disk with AROS', 15]] as const) {
  test(`the setup "${name}" loads UGM's test disk from the drive and runs it`, async () => {
    const s = await started(name);
    s.run(FRAME * 50 * seconds);
    assert.deepEqual(bars(picture(s)), BARS);
  });
}

test('the mouse moves the test disk\'s arrow, its left button changes the cube\'s colour, and the tune sounds on both sides', async () => {
  const s = await started("UGM's test disk");
  s.run(FRAME * 300);
  // The arrow is sprite 0, whose first word holds its first line and half its first column.
  const arrow = (): number => Number(s.machine.memValue(s.machine.memSlot('board.chip'), ARROW / 2));
  const before = arrow();
  s.setInput('mouse_x', 20n);
  s.setInput('mouse_y', 10n);
  s.run(FRAME * 3);
  assert.deepEqual([(arrow() >> 8) - (before >> 8), (arrow() & 255) - (before & 255)], [10, 10]);
  const orange = 0xff8800;
  assert.equal(count(picture(s), orange), 0);
  s.setInput('mouse_buttons', 1n);
  s.run(FRAME * 3);
  assert.ok(count(picture(s), orange) > 300);
  const { audio: [sound] } = s.run(FRAME * 25);
  for (const side of sound.channels) assert.ok(side.some((v) => v > 0) && side.some((v) => v < 0));
});

test("UGM's start-up ROM gives programs the chip RAM and the slow RAM, and takes them back", () => {
  // The disk's boot block makes a list of calls, each 4 longs: the function's place below the exec library's base (0 to
  // write D0 at A1 and read it, 4 to read it), D0, D1 and A1. It keeps what each gives in D0.
  const CALLS = 0xfd0400, RESULTS = 0x4800;
  const calls: { call: [number, number, number, number]; gives: number | null }[] = [];
  // What the ROM must do, told from which groups of 8 bytes are free.
  const free = new Set<number>();
  for (const [from, to] of [[0x6400, 0x80000], [0xc10000, 0xc80000]]) for (let at = from; at < to; at += 8) free.add(at);
  const fits = (at: number, bytes: number): boolean => { for (let k = 0; k < bytes; k += 8) if (!free.has(at + k)) return false; return true; };
  const lowest = (from: number, to: number, bytes: number): number => {
    for (let at = from, start = from; at < to; at += 8) {
      if (!free.has(at)) start = at + 8;
      else if (at + 8 - start === bytes) return start;
    }
    return 0;
  };
  const take = (at: number, bytes: number): number => { if (at !== 0) for (let k = 0; k < bytes; k += 8) free.delete(at + k); return at; };
  const whole = (bytes: number): number => (bytes + 7) & ~7;
  const CHIP = 2, FAST = 4, CLEAR = 0x10000;
  const alloc = (bytes: number, kind: number): number => {
    const chip = () => lowest(0x6400, 0x80000, whole(bytes)), slow = () => lowest(0xc10000, 0xc80000, whole(bytes));
    const at = bytes === 0 ? 0 : kind & CHIP ? chip() : kind & FAST ? slow() : slow() || chip();
    calls.push({ call: [198, bytes, kind, 0], gives: take(at, whole(bytes)) });
    return at;
  };
  const reserve = (at: number, bytes: number): number => {
    const start = at & ~7, size = whole(at - start + bytes);
    const given = fits(start, size) ? take(start, size) : 0;
    calls.push({ call: [204, bytes, 0, at], gives: given });
    return given;
  };
  const giveBack = (at: number, bytes: number): void => {
    calls.push({ call: [210, bytes, 0, at], gives: null });
    for (let k = 0; k < whole(bytes); k += 8) free.add(at + k);
  };

  // The memory is dirty when it comes back, and MEMF_CLEAR clears it.
  const dirty = alloc(100, CHIP);
  for (const k of [0, 48, 100]) calls.push({ call: [0, 0xdeadbeef, 0, dirty + k], gives: 0xdeadbeef });
  giveBack(dirty, 100);
  alloc(100, CHIP);
  calls.push({ call: [4, 0, 0, dirty + 48], gives: 0xdeadbeef });
  giveBack(dirty, 100);
  alloc(100, CHIP | CLEAR);
  for (const k of [0, 48, 100]) calls.push({ call: [4, 0, 0, dirty + k], gives: 0 });
  alloc(0, 0);
  alloc(0x100000, 0);
  reserve(0x20000, 0x50000);
  reserve(0x6fffc, 8);
  const random = new Random(500);
  const held: [number, number][] = [];
  while (calls.length < 900) {
    const bytes = 1 + random.int(random.int(4) === 0 ? 0x30000 : 0x4000);
    const which = random.int(8);
    if (which < 3 && held.length > 0) giveBack(...held.splice(random.int(held.length), 1)[0]);
    else if (which === 3) {
      const at = (random.int(2) ? 0xc00000 : 0) + random.int(0x80000), given = reserve(at, bytes);
      if (given) held.push([given, whole(at - given + bytes)]);
    } else {
      const given = alloc(bytes, [0, CHIP, FAST][random.int(3)]);
      if (given) held.push([given, bytes]);
    }
  }
  const block = new Asm68k(0x600c);
  block.lea(abs(CALLS), 4).lea(abs(RESULTS), 5);
  block.label('call').move('l', post(4), d(4)).b('mi', 'end').move('l', post(4), d(0)).move('l', post(4), d(1)).move('l', post(4), an(1));
  block.tst('l', d(4)).b('ne', 'read').move('l', d(0), ind(1)).b('ra', 'kept');
  block.label('read').cmpi('l', 4, d(4)).b('ne', 'function').move('l', ind(1), d(0)).b('ra', 'kept');
  block.label('function').move('l', an(6), d(2)).sub('l', d(4), 2).move('l', d(2), an(0)).jsr(ind(0));
  block.label('kept').move('l', d(0), post(5)).b('ra', 'call');
  block.label('end').move('l', imm(0x656e6421), ind(5)).label('stay').b('ra', 'stay');
  const list = new Asm68k(CALLS);
  for (const { call } of calls) list.dcl(...call);
  list.dcl(0xffffffff);
  const disk = new Uint8Array(901120);
  disk.set(block.bytes(), 12);
  disk.set(list.bytes(), 1024);

  const s = new Session(machineDesign('amiga500', 'amiga500'), wasm);
  s.load('kickstart', amigaBootRom(disk));
  s.run(FRAME * 100);
  const chip = s.machine.memSlot('board.chip');
  const result = (n: number): number => Number(s.machine.memValue(chip, RESULTS / 2 + n * 2)) * 0x10000 + Number(s.machine.memValue(chip, RESULTS / 2 + n * 2 + 1));
  assert.equal(result(calls.length), 0x656e6421);
  assert.deepEqual(calls.map((c, k) => (c.gives === null ? null : result(k))), calls.map((c) => c.gives));
});

test('a program that answers the keyboard by turning the serial line round, and writes no byte, gets every key', () => {
  // The program keeps each byte that the keyboard sends, and answers it as Linux does (drivers/input/keyboard/amikbd.c).
  const KEPT = 0x5000;
  const CRA = abs(0xbfee01);
  const block = new Asm68k(0x600c);
  block.lea(abs(KEPT), 2);
  block.label('wait').btst(3, abs(0xbfed01)).b('eq', 'wait').move('b', abs(0xbfec01), post(2));
  block.bset(6, CRA).move('w', imm(100), d(0)).label('hold').db('f', 0, 'hold').bclr(6, CRA).b('ra', 'wait');
  const disk = new Uint8Array(901120);
  disk.set(block.bytes(), 12);
  const s = new Session(machineDesign('amiga500', 'amiga500'), wasm);
  s.load('kickstart', amigaBootRom(disk));
  s.run(FRAME * 60);
  const kept = (): number[] => {
    const words = Array.from({ length: 8 }, (_, k) => Number(s.machine.memValue(s.machine.memSlot('board.chip'), KEPT / 2 + k)));
    // A byte is sent inverted, its bits 6 to 0 before bit 7; bit 7 is 1 as the key is released.
    return words.flatMap((w) => [w >> 8, w & 255]).filter((b) => b !== 0).map((b) => (~((b >> 1) | (b << 7)) & 255));
  };
  const before = kept();
  assert.deepEqual(before, [0xfd, 0xfe], 'the codes with which the keyboard says that it starts');
  for (const held of [1n << 0x21n, (1n << 0x21n) | (1n << 0x45n), 1n << 0x45n, 0n]) {
    s.setInput('keys', held);
    s.run(FRAME);
  }
  assert.deepEqual(kept().slice(before.length), [0x21, 0x45, 0xa1, 0xc5]);
});

test('the memory expansion says what it is, takes the address that it is given, and holds that many MiB', () => {
  for (const [mib, type] of [[1, 0xe5], [2, 0xe6], [4, 0xe7], [8, 0xe0]]) {
    const s = new Session(machineDesign(`amiga_fast_ram(MIB = ${mib})`, 'amiga500'), wasm);
    const get = (at: number): number | null => {
      s.setInput('addr', BigInt(at >> 1));
      s.machine.settle();
      return Number(s.machine.signal('mine')) ? Number(s.machine.signal('dout')) : null;
    };
    const put = (at: number, value: number, lines = 3): void => {
      for (const [name, v] of [['addr', at >> 1], ['din', value], ['uds', lines >> 1], ['lds', lines & 1], ['write', 1]] as const) s.setInput(name, BigInt(v));
      s.run(1);
      s.setInput('write', 0n);
    };
    // A byte of what it says: its halves at two even addresses, inverted but for the first byte.
    const says = (at: number): number => {
      const byte = ((get(0xe80000 + at)! >> 12) << 4) | (get(0xe80002 + at)! >> 12);
      return at === 0 ? byte : ~byte & 255;
    };
    assert.equal(get(0x200000), null);
    assert.equal(says(0), type, `a board of RAM of ${mib} MiB, for the system's list of memory`);
    assert.equal((says(0x10) << 8) | says(0x14), 2011);
    put(0xe8004a, 0x0000);
    put(0xe80048, 0x2000);
    assert.equal(get(0xe80000), null, 'it answers at its own address alone');
    const end = 0x200000 + mib * 0x100000;
    for (let at = 0x200000; at < end; at += 0x80000) put(at, at >> 16);
    put(end - 2, 0x1234);
    put(end - 2, 0x5678, 1);
    for (let at = 0x200000; at < end; at += 0x80000) assert.equal(get(at), at >> 16);
    assert.deepEqual([get(end - 2), get(end), get(0x1ffffe)], [0x1278, null, null]);
    s.setInput('reset', 1n);
    s.run(1);
    s.setInput('reset', 0n);
    assert.deepEqual([get(0x200000), says(0)], [null, type]);
  }
  const none = new Session(machineDesign('amiga_fast_ram', 'amiga500'), wasm);
  none.setInput('addr', 0xe80000n >> 1n);
  none.machine.settle();
  assert.equal(none.machine.signal('mine'), 0n);
});
