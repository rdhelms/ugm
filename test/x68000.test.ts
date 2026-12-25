// Checks of the Sharp X68000 (machines/x68000) that checks/x68000-mame.ts does not make: its setup
// (machines/x68000/setups.json) fills its storages, what its keyboard and its mouse say on their lines, and the shapes of the
// disks that it reads and writes. They check this description's own behaviour; no claim rests on them.

import { describe, partsOnlyTest, test } from './part.ts';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import { LOG, LOGGED, program, SCENE, startUpRom, type Step } from '../checks/x68000-programs.ts';
import { machineDesign, root as repo } from './load.ts';
import { servedBytes, setupsOf } from '../web/build.ts';
import { makeStorages } from '../web/setup.ts';

const CLOCK = 10_000_000;
const board = (): Session => new Session(machineDesign('x68000', 'x68000'), wasm);

const setups = setupsOf(join(repo, 'machines/x68000'))!;
const served = async (id: string): Promise<Uint8Array> => (await servedBytes(setups)).get(setups.served[id]!.file.sha256)!;
async function mediaOf(setup: string, given: Record<string, Uint8Array>): Promise<Record<string, Uint8Array>> {
  const sizes = Object.fromEntries(board().info.media.map((m) => [m.name, m.bytes]));
  return makeStorages(setups, setups.setups.find((x) => x.name === setup)!, () => null, served, null, '', sizes, given);
}

test('the setups fill the start-up ROM, the characters\' ROM and the disks with what UGM serves and the person gives', async () => {
  const rom = startUpRom(), disk = new Uint8Array(1261568);
  const own = await mediaOf('A disk and your start-up ROM', { ipl: rom, disk });
  assert.deepEqual(Object.keys(own).sort(), ['characters', 'disk', 'ipl']);
  assert.equal(sha256(own.ipl!), sha256(rom));
  assert.equal(sha256(own.characters!), setups.served.characters!.file.sha256);
  assert.equal(sha256((await mediaOf('A disk', { disk })).ipl!), setups.served.ipl_rom!.file.sha256);
  assert.deepEqual(Object.keys(await mediaOf('Human68k', {})).sort(), ['characters', 'disk', 'ipl']);
  assert.deepEqual(Object.keys(await mediaOf('Human68k', { disk_b: disk })).sort(), ['characters', 'disk', 'disk_b', 'ipl']);
  // The letter A of 8 x 16 dots, at F3A800, and the first kanji (亜, JIS 3021) of 16 x 16 dots, at F05E00, have dots.
  const dots = (at: number, bytes: number): number => own.characters!.subarray(at, at + bytes).reduce((n, b) => n + b.toString(2).replaceAll('0', '').length, 0);
  assert.ok(dots(0x3a800 + 0x41 * 16, 16) > 10);
  assert.equal(dots(0x3a800 + 0x20 * 16, 16), 0);
  assert.ok(dots(0x5e00, 32) > 30);
});

partsOnlyTest('the setup "Human68k" starts Human68k, whose command that is typed writes a file to its disk', async () => {
  const s = board();
  for (const [name, bytes] of Object.entries(await mediaOf('Human68k', {}))) s.load(name, bytes);
  s.run(25 * CLOCK); // its prompt is there after about 24 seconds
  const press = (...keys: number[]): void => {
    let held = 0n;
    for (const k of keys) { held |= 1n << BigInt(k); s.setInput('keys', held); s.run(300000); }
    s.setInput('keys', 0n);
    s.run(300000);
  };
  // echo ugm>t, where > is SHIFT and the key of the full stop.
  for (const k of [0x13, 0x2c, 0x23, 0x19, 0x35, 0x17, 0x22, 0x30]) press(k);
  press(0x70, 0x32);
  press(0x15);
  press(0x1d);
  const written = (): number => Buffer.from(s.read('disk')).indexOf('ugm\r\n');
  for (let i = 0; i < 16 && written() < 0; i++) s.run(CLOCK / 2);
  assert.ok(written() > 0);
  assert.equal(written() % 1024, 0, 'at the start of a sector');
  // The start-up ROM kept the settings that the machine had at power-on, whose size of the RAM is 2 MiB.
  const kept = new Uint32Array(16384);
  s.machine.copyMemory(s.machine.memSlot('sram'), kept);
  assert.deepEqual([...kept.subarray(8, 12)], [0x00, 0x20, 0x00, 0x00]);
});

// ----- the disks ---------------------------------------------------------------------------------------------------------

type Shape = { name: string; cylinders: number; sectors: number; code: number; low?: boolean; header?: number[]; first?: number };
const SHAPES: Shape[] = [
  { name: '77 cylinders of 8 sectors of 1024 bytes', cylinders: 77, sectors: 8, code: 3 },
  { name: '80 of 15 sectors of 512', cylinders: 80, sectors: 15, code: 2 },
  { name: '80 of 18 sectors of 512', cylinders: 80, sectors: 18, code: 2 },
  { name: '80 of 9 sectors of 512 at the lower density', cylinders: 80, sectors: 9, code: 2, low: true },
  { name: '80 of 8 sectors of 512 at the lower density', cylinders: 80, sectors: 8, code: 2, low: true },
  { name: 'a .dim image of 77 cylinders of 8 sectors of 1024', cylinders: 77, sectors: 8, code: 3, header: [0] },
];
const DMA = 0xe84000, FDC = 0xe94003, BUFFER = 0x50000;

// Commands of the disk controller: a seek, and the reading or the writing of a sector through the DMA controller.
function sector(writes: boolean, shape: Shape, cylinder: number, side: number, number: number): Step[] {
  const bytes = 128 << shape.code;
  const drive = side << 2;
  const say = (...of: number[]): Step[] => of.map((b): Step => ['p', FDC, b]);
  return [['p', 0xe94007, shape.low ? 0x90 : 0x80], ['wait', 2], ...say(3, 0xcf, 2), ...say(0x0f, drive, cylinder), ['wait', 6], ...say(8), ['t', FDC, 2],
    ['p', DMA, 0xff], ['w', DMA + 4, 0x8000 | (writes ? 0x02 : 0x82)], ['b', DMA + 6, 4], ['w', DMA + 10, bytes], ['w', DMA + 12, BUFFER >>> 16, BUFFER & 0xffff], ['w', DMA + 20, 0xe9, 0x4003], ['b', DMA + 7, 0x80],
    ...say(writes ? 0x45 : 0x46, drive, cylinder, side, number, shape.code, shape.sectors, 0x1b, 0xff), ['wait', 25], ['t', FDC, 7]];
}

const filled = (n: number, seed: number): Uint8Array => { let x = seed; return Uint8Array.from({ length: n }, () => { x = (Math.imul(x, 25173) + 13849) & 0xffff; return x >> 8; }); };

function run(disk: Uint8Array, steps: Step[]): { log: number[]; buffer: (bytes: number) => Uint8Array; disk: () => Uint8Array } {
  const s = board();
  s.load('ipl', startUpRom());
  s.load('characters', program(steps));
  s.load('disk', disk);
  const m = s.machine, ram = m.memSlot('ram');
  const words = (at: number, count: number): Uint32Array => { const out = new Uint32Array(count); m.copyMemory(ram, out, at / 2); return out; };
  for (let k = 0; k < 100 && words(SCENE, 1)[0] !== 0xffff; k++) s.run(1_000_000);
  const [high, low] = words(LOGGED, 2);
  assert.equal(words(SCENE, 1)[0], 0xffff, 'the program ends');
  return {
    log: [...words(LOG, (high! * 65536 + low! - LOG) / 2)],
    buffer: (bytes) => Uint8Array.from(words(BUFFER, bytes / 2).reduce<number[]>((all, w) => [...all, w >> 8, w & 0xff], [])),
    disk: () => { const out = new Uint32Array(disk.length); m.copyMemory(m.memSlot('disk_0'), out, 0); return Uint8Array.from(out); },
  };
}

describe('a disk drive', () => {
  for (const shape of SHAPES) {
    test(`reads and writes ${shape.name}`, () => {
      const bytes = 128 << shape.code;
      const header = shape.header ? 256 : 0;
      const image = new Uint8Array(header + shape.cylinders * 2 * shape.sectors * bytes);
      image.set(filled(image.length - header, shape.sectors), header);
      if (shape.header) { image.set(shape.header); image.set([...'DIFC HEADER  '].map((c) => c.charCodeAt(0)), 0xab); }
      const at = header + ((5 * 2 + 1) * shape.sectors + 2) * bytes;
      const want = image.slice(at, at + bytes);
      const read = run(image, sector(false, shape, 5, 1, 3));
      assert.deepEqual(read.log, [0x20, 5, 4, 0, 0, 5, 1, 4, shape.code], 'the seek ends at cylinder 5, and the reading without an error');
      assert.deepEqual(read.buffer(bytes), want);
      const to = at + bytes;
      const written = run(image, [['fill', BUFFER, bytes / 2, 7, 0xffff, 0], ...sector(true, shape, 5, 1, 4)]);
      const changed = image.slice();
      changed.set(written.buffer(bytes), to);
      assert.notDeepEqual(changed, image);
      assert.deepEqual(written.disk(), changed);
    });
  }
});

test('bit 1 of the system\'s port E8E007 divides the dot clock by 8 and 4 in place of 6 and 3, and not the 2 of 768 dots', () => {
  // 70 characters of 8 dots in each of 568 rasters.
  const ticks = (port: number, resolution: number): number => {
    const s = board();
    s.load('ipl', startUpRom());
    s.load('characters', program([['b', 0xe8e007, port], ['w', 0xe80000, 69, 6, 18, 50, 567, 5, 40, 552, 27], ['w', 0xe80028, resolution], ['r', 0xe8e006, 1]]));
    s.run(2_000_000); // the program has ended
    const read = new Uint32Array(1);
    s.machine.copyMemory(s.machine.memSlot('ram'), read, LOG / 2);
    assert.equal(read[0]! & 0xf, 8 | port, 'the bit is read, and that a keyboard is there');
    const { frames } = s.run(2_000_000);
    return (frames.at(-1)!.tick - frames[0]!.tick) / (frames.length - 1);
  };
  for (const [resolution, divisor, other] of [[0x10, 6, 8], [0x11, 3, 4], [0x16, 2, 2]]) {
    for (const [port, by] of [[0, divisor], [2, other]]) assert.ok(Math.abs(ticks(port!, resolution!) - 70 * 8 * 568 * by! / 6.955199) < 2, `${resolution} ${port}`);
  }
});

// ----- the lines ---------------------------------------------------------------------------------------------------------

const TICKS = 156250; // in a second

// The bytes that a component sends on its line `txd` at a rate until it has been idle for the time given.
function said(s: Session, rate: number, idle: number): number[] {
  const line = s.machine.signalSlot('txd');
  const level = (): number => { s.machine.settle(); return s.machine.signalNumber(line); };
  const bit = TICKS / rate;
  const out: number[] = [];
  let at = s.tick;
  const until = (to: number): void => { at = to; if (Math.round(at) > s.tick) s.run(Math.round(at) - s.tick); };
  for (let quiet = 0; quiet < idle * TICKS;) {
    if (level() === 1) { s.run(4); at = s.tick; quiet += 4; continue; }
    quiet = 0;
    until(at + 1.5 * bit);
    let byte = 0;
    for (let k = 0; k < 8; k++) { byte |= level() << k; until(at + bit); }
    assert.equal(level(), 1, 'a stop bit');
    out.push(byte);
  }
  return out;
}

describe('the keyboard', () => {
  const keyboard = (): Session => {
    const s = new Session(machineDesign('x68_keyboard', 'x68000'), wasm);
    s.setInput('rxd', 1n);
    s.setInput('ready', 1n);
    s.run(100);
    for (const bit of [0, ...Array.from({ length: 8 }, (_, k) => (0x49 >> k) & 1), 1]) { // the computer's command to send
      s.setInput('rxd', BigInt(bit));
      s.run(65);
    }
    s.run(100);
    return s;
  };
  const key = (s: Session, keys: bigint, idle = 0.1): number[] => { s.setInput('keys', keys); return said(s, 2400, idle); };

  test('sends a key\'s code as it is pressed, and with bit 7 as it is released', () => {
    const s = keyboard();
    assert.deepEqual(key(s, 1n << 0x1en), [0x1e]);
    assert.deepEqual(key(s, (1n << 0x1en) | (1n << 0x70n)), [0x70]);
    assert.deepEqual(key(s, 1n << 0x70n), [0x9e]);
    assert.deepEqual(key(s, 0n), [0xf0]);
  });

  test('sends the code of a key that is held again after 500 ms, and then every 110 ms, but not that of SHIFT', () => {
    const s = keyboard();
    s.setInput('keys', 1n << 0x1en);
    const line = s.machine.signalSlot('txd');
    const times: number[] = [];
    while (times.length < 4) {
      for (s.machine.settle(); s.machine.signalNumber(line) === 1; s.machine.settle()) s.run(8);
      times.push(s.tick / TICKS);
      assert.deepEqual(said(s, 2400, 0.005), [0x1e]);
    }
    const between = times.slice(1).map((t, i) => Math.round((t - times[i]!) * 100) / 100);
    assert.deepEqual(between, [0.5, 0.11, 0.11]);
    const shift = keyboard();
    assert.deepEqual(key(shift, 1n << 0x70n, 1), [0x70]);
  });
});

test('the mouse says its buttons and its motion when the computer asks', () => {
  const s = new Session(machineDesign('x68_mouse', 'x68000'), wasm);
  const ask = (): number[] => { s.setInput('ask', 1n); const out = said(s, 4800, 0.02); s.setInput('ask', 0n); s.run(100); return out; };
  s.run(100);
  assert.deepEqual(ask(), [0, 0, 0]);
  s.setInput('x', 5n);
  s.setInput('y', 254n);
  s.setInput('buttons', 1n);
  s.run(10);
  assert.deepEqual(ask(), [1, 5, 254]);
  s.setInput('buttons', 2n);
  s.run(10);
  assert.deepEqual(ask(), [2, 0, 0]);
});
