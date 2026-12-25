// The drives whose disks (or tapes) a person changes while the machine runs, each as a component by itself: how it senses
// that there is none, and that it goes on with another. The machines they are in are tested with their own programs
// (test/atari8bit.test.ts, test/c64.test.ts, test/ibmpc.test.ts). No claim rests on these checks.

import { diskWith as atariStDiskWith } from '../checks/atari-st-disk.ts';
import { describe, test } from './part.ts';
import assert from 'node:assert/strict';
import { CHANGE_SECONDS, Session } from '../src/index.ts';
import { wasm } from '../src/wasm.ts';
import { machines } from '../web/build.ts';
import { allFiles, blankDisk } from '../web/fat.ts';
import { blankBytes, parseSetups } from '../web/setup.ts';
import { machineDesign } from './load.ts';
import { read, readId, recal, seek, seen, SETUP } from '../checks/upd765-mame.ts';

// Puts bytes in a drive's memory, and their number in the register that holds the length of its disk (none: no disk).
function put(s: Session, memory: string, length: string, bytes: Uint8Array): void {
  const slot = s.machine.memSlot(memory);
  const all = new Uint32Array(s.design.mems[slot].size);
  all.set(bytes);
  s.machine.writeMemory(slot, all);
  s.machine.setReg(length, BigInt(bytes.length));
}

const out = (s: Session, name: string): number => { s.machine.settle(); return Number(s.machine.signal(name)); };

describe('a disk changed in a drive', () => {
  test('the Amiga\'s drive says from when its disk is taken out until a step is made with another in it, and gives that one\'s bits', () => {
    const s = new Session(machineDesign('amiga_drive', 'amiga500'), wasm);
    const step = (): void => {
      s.setInput('step_n', 0n);
      s.run(1);
      s.setInput('step_n', 1n);
      s.run(1);
    };
    // The data of the sector that passes first after the index, from the bits that the drive gives.
    const firstLong = (): number => {
      let bits = '';
      while (out(s, 'index') === 0) s.run(1);
      while (bits.length < 5200) {
        if (out(s, 'bit_clock') === 1) bits += out(s, 'bit_out');
        s.run(1);
      }
      const at = bits.indexOf('01000100100010010100010010001001') + 32 + 28 * 16; // after the header and the checksums
      const word = (i: number): number => parseInt(bits.slice(at + 16 * i, at + 16 * i + 16), 2) & 0x5555;
      return ((word(0) << 1) | word(256)) & 0xffff;
    };
    const disk = (word: number): Uint8Array => {
      const bytes = new Uint8Array(901120);
      for (let i = 0; i < bytes.length; i += 2) bytes.set([word >> 8, word & 255], i);
      return bytes;
    };
    for (const n of ['motor_n', 'step_n']) s.setInput(n, 1n);
    s.setInput('select_n', 1n);
    s.setInput('outward', 1n);
    put(s, 'adf', 'inserted', disk(0x1234));
    s.run(2);
    s.setInput('motor_n', 0n);
    s.setInput('select_n', 0n);
    s.run(2);
    assert.equal(out(s, 'change_n'), 0);
    step();
    assert.equal(out(s, 'change_n'), 1);
    while (out(s, 'ready_n') === 1) s.run(1000);
    assert.equal(firstLong(), 0x1234);
    s.machine.setReg('inserted', 0n);
    s.run(10);
    assert.deepEqual([out(s, 'change_n'), out(s, 'ready_n'), out(s, 'protect_n')], [0, 1, 0]);
    step();
    assert.equal(out(s, 'change_n'), 0, 'a step without a disk does not end it');
    put(s, 'adf', 'inserted', disk(0xbeef));
    s.run(10);
    assert.deepEqual([out(s, 'change_n'), out(s, 'protect_n')], [0, 1]);
    step();
    assert.equal(out(s, 'change_n'), 1);
    assert.equal(firstLong(), 0xbeef);
  });

  test('the 1541\'s write protect sensor is covered while a disk slides out and while another slides in, for less than a change takes', () => {
    const s = new Session(machineDesign('c1541_mechanism', 'c1541'), wasm);
    const covered = (cycles: number): number => {
      let n = 0;
      for (let i = 0; i < cycles; i += 1000) {
        s.run(1000);
        n += 1 - out(s, 'protect_n');
      }
      return n;
    };
    const change = CHANGE_SECONDS * 1000000;
    s.machine.setReg('present', 174848n);
    assert.equal(covered(change), 0);
    s.machine.setReg('present', 0n);
    assert.equal(covered(change), 333);
    s.machine.setReg('present', 174848n);
    assert.equal(covered(change), 333);
  });

  test('a cassette put in the player starts at its beginning, and the player stands still without one', () => {
    const s = new Session(machineDesign('tape_deck', 'tape-deck'), wasm);
    s.setInput('motor', 1n);
    // The pulses until the tape's first bit, by how many T-states each lasts: a header's pilot tone has 8063, and that of
    // another block 3223.
    const pilot = (): number => {
      let n = 0;
      let level = out(s, 'signal');
      for (let since = 0; since < 3000;) {
        s.run(100);
        since += 100;
        if (out(s, 'signal') === level) continue;
        if (since > 1900) n++;
        else if (n > 0) return n;
        level = 1 - level;
        since = 0;
      }
      return n;
    };
    const play = (): void => {
      s.setInput('play', 1n);
      s.run(1);
      s.setInput('play', 0n);
      s.run(1);
    };
    const tape = (first: number): Uint8Array => Uint8Array.of(4, 0, first, 1, 2, first ^ 3);
    put(s, 'tape', 'size', tape(0));
    play();
    assert.ok(Math.abs(pilot() - 8063) <= 2);
    s.machine.setReg('size', 0n);
    s.run(10);
    const still = s.machine.regValue(s.design.regs.findIndex((r) => r.path === 'next'));
    play();
    s.run(100000);
    assert.deepEqual([out(s, 'signal'), still, s.machine.regValue(s.design.regs.findIndex((r) => r.path === 'next'))], [0, 0n, 0n]);
    put(s, 'tape', 'size', tape(255));
    s.run(100000);
    assert.equal(out(s, 'signal'), 0, 'it plays when it is told to');
    play();
    assert.ok(Math.abs(pilot() - 3223) <= 2);
  });

  test('the PC\'s controller reads each size of disk as DOS formats it, waits for a disk that is not there, and says on an AT that one was taken out', () => {
    const s = new Session(machineDesign('upd765(DOR_READS = 1)', 'upd765'), wasm);
    const changed = (): number => { s.setInput('a', 7n); return out(s, 'dout') >> 7; };
    const disk = (size: number): Uint8Array => Uint8Array.from({ length: size }, (_, i) => (i >> 9) & 0xff);
    // The numbers of the first bytes of the sectors that a read of two gives.
    const sectors = (c: number, h: number, r: number): number[] => {
      const bytes = seen(s, [...seek(0, c, h), read(0, c, h, r, r + 1, 1024)]).split('\n').filter((l) => l.startsWith('d ')).map((l) => parseInt(l.slice(2), 16));
      return bytes.length === 1024 ? [bytes[0], bytes[512]] : [];
    };
    s.run(10);
    assert.match(seen(s, [...SETUP, ...recal(0), readId(0)]), /\nx\n$/, 'it waits without a disk');
    for (const [size, heads, each] of [[163840, 1, 8], [184320, 1, 9], [327680, 2, 8], [368640, 2, 9], [737280, 2, 9]]) {
      put(s, 'disk0', 'size0', new Uint8Array(0));
      s.run(10);
      assert.equal(changed(), 1);
      put(s, 'disk0', 'size0', disk(size));
      seen(s, [...SETUP, ...recal(0)]);
      const first = (5 * heads + heads - 1) * each;
      assert.deepEqual(sectors(5, heads - 1, 3), [(first + 2) & 0xff, (first + 3) & 0xff], `a disk of ${size} bytes`);
      assert.equal(changed(), 0);
    }
  });
});

describe('a blank disk', () => {
  test('each machine\'s fits its drives, and is empty as its system formats it', () => {
    const all = machines().filter((m) => m.setups?.blank);
    assert.deepEqual(all.map((m) => m.name), ['amiga1200', 'amiga500', 'apple2', 'atari-st', 'atari8bit', 'ibmpc', 'ql']);
    for (const m of all) assert.ok(m.drives.length > 0, m.name);
    const blank = Object.fromEntries(all.map((m) => [m.name, blankBytes(m.setups!.blank!)]));
    assert.deepEqual(blank.ibmpc, blankDisk(737280));
    assert.deepEqual(allFiles(blank.ibmpc), []);
    assert.deepEqual(blank['atari-st'], atariStDiskWith({}));
    assert.deepEqual(allFiles(blank['atari-st']), []);
    // Atari DOS 2: the table of contents counts 707 free sectors, and marks as many.
    const vtoc = blank.atari8bit.subarray(16 + 359 * 128, 16 + 360 * 128);
    assert.equal(vtoc[3] | (vtoc[4] << 8), 707);
    assert.equal([...vtoc.subarray(10, 100)].reduce((n, b) => n + b.toString(2).replaceAll('0', '').length, 0), 707);
    // Apple's DOS 3.3: the table of contents, in track 17, points at a catalog of 15 sectors, and marks all but tracks 0 and 17 free.
    const sector = (s: number): Uint8Array => blank.apple2.subarray((17 * 16 + s) * 256, (17 * 16 + s + 1) * 256);
    const catalog: number[] = [];
    for (let [track, s] = sector(0).subarray(1, 3); track === 17; [track, s] = sector(s).subarray(1, 3)) catalog.push(s);
    assert.deepEqual(catalog, Array.from({ length: 15 }, (_, k) => 15 - k));
    assert.equal([...sector(0).subarray(0x38, 0x38 + 35 * 4)].reduce((n, b) => n + b.toString(2).replaceAll('0', '').length, 0), 33 * 16);
    // AmigaDOS: the 32-bit words of the root block and of the map of free blocks each add up to 0, and all blocks but the
    // two of them and the two that start the disk are free.
    assert.deepEqual(blank.amiga1200, blank.amiga500);
    const view = new DataView(blank.amiga500.buffer);
    const words = (block: number): number[] => Array.from({ length: 128 }, (_, i) => view.getUint32(block * 512 + i * 4));
    for (const b of [880, 881]) assert.equal(words(b).reduce((a, w) => (a + w) >>> 0, 0), 0);
    assert.equal(words(881).slice(1).reduce((n, w) => n + w.toString(2).replaceAll('0', '').length, 0), 1760 - 4);
  });
});

test('setups.json gives a machine\'s blank disk as its size and the bytes that are not zeros, within it', () => {
  const parse = (blank: unknown) => parseSetups({
    machine: 'm', files: { f: { name: 'a.bin', about: 'a file', from: 'https://example.org/a.bin', bytes: 1, sha256: '0'.repeat(64) } },
    blank, setups: [{ name: 's', about: 'a setup', roots: ['m'], storages: { x: { file: 'f' } } }],
  }, 'setups.json', () => Uint8Array.of(1)).blank;
  const blank = { about: 'an empty disk', bytes: 8, at: [{ offset: 6, hex: '0aff' }] };
  assert.deepEqual([...blankBytes(parse(blank)!)], [0, 0, 0, 0, 0, 0, 10, 255]);
  assert.equal(parse(undefined), null);
  assert.throws(() => parse({ ...blank, at: [{ offset: 7, hex: '0aff' }] }), /7 is past its 8 bytes/);
  assert.throws(() => parse({ ...blank, at: [{ offset: 0, hex: 'AF' }] }), /hex is not bytes in lowercase hexadecimal/);
  assert.throws(() => parse({ ...blank, bytes: 0 }), /bytes is not a positive whole number/);
  assert.throws(() => parse({ about: 'x', bytes: 8 }), /at is not a list/);
});
