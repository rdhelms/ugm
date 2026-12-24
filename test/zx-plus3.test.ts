// The ZX Spectrum +3's disk drive (machines/zx128, root zx_plus3), under the computer's own ROMs, which UGM serves: a disk that starts by
// itself, and a program saved to an empty disk, its catalogue, and the program loaded again.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { Session } from '../src/index.ts';
import { wasm } from '../src/wasm.ts';
import { assembleZ80 } from '../checks/z80asm.ts';
import { servedBytes, setupsOf } from '../web/build.ts';
import { machineDesign, root as repo } from './load.ts';

const SECOND = 3546900;
const TRACK = 256 + 9 * 512;
// A disk of the +3's own form, 40 tracks of 9 sectors, numbered from 1, all 0xE5, which is an empty one.
function blank(): Uint8Array {
  const out = new Uint8Array(256 + 40 * TRACK).fill(0xe5);
  const text = (s: string, at: number): void => out.set(new TextEncoder().encode(s), at);
  out.fill(0, 0, 256);
  text('MV - CPCEMU Disk-File\r\nDisk-Info\r\n', 0);
  out.set([40, 1, TRACK & 0xff, TRACK >> 8], 0x30);
  for (let c = 0; c < 40; c++) {
    const at = 256 + c * TRACK;
    out.fill(0, at, at + 256);
    text('Track-Info\r\n', at);
    out.set([c, 0, 0, 0, 2, 9, 0x2a, 0xe5], at + 0x10);
    for (let k = 0; k < 9; k++) out.set([c, 0, k + 1, 2, 0, 0, 0, 0], at + 0x18 + 8 * k);
  }
  return out;
}

const KEYS = [' zxcv', 'asdfg', 'qwert', '12345', '09876', 'poiuy', '\nlkjh', '  mnb'].join(''); // KEYMAP; the first is CAPS SHIFT
const [CAPS, SPACE, SIGNS] = [0, 35, 36];
class Plus3 {
  readonly s: Session;
  constructor(rom: Uint8Array, disk: Uint8Array) {
    this.s = new Session(machineDesign('zx_plus3', 'zx128'), wasm);
    this.s.load('firmware', rom);
    this.s.load('disk', disk);
    this.s.run(3 * SECOND);
  }
  press(...keys: number[]): void {
    this.s.setInput('keys', keys.reduce((n, k) => n | (1n << BigInt(k)), 0n));
    this.s.run(SECOND / 10);
    this.s.setInput('keys', 0n);
    this.s.run(SECOND / 10);
  }
  type(text: string): void {
    for (const c of text) {
      if (c === '"') this.press(SIGNS, KEYS.indexOf('p'));
      else this.press(c === ' ' ? SPACE : KEYS.indexOf(c));
      if (c === '\n') this.s.run(SECOND); // the ROM acts on the line
    }
  }
  memory(name: string, at: number, count: number): number[] {
    const slot = this.s.machine.memSlot(name);
    return Array.from({ length: count }, (_, k) => Number(this.s.machine.memValue(slot, at + k)));
  }
  // The program in the memory: from PROG to VARS, in bank 5.
  program(): number[] {
    const [a, b, c, d] = [0x5c53, 0x5c54, 0x5c4b, 0x5c4c].map((v) => this.memory('board.ram', 5 * 16384 + v - 0x4000, 1)[0]);
    return this.memory('board.ram', 5 * 16384 + a + 256 * b - 0x4000, c + 256 * d - a - 256 * b);
  }
}
const roms = async (): Promise<Uint8Array> => {
  const setups = setupsOf(join(repo, 'machines', 'zx128'))!;
  return (await servedBytes(setups)).get(setups.served.rom_of_plus2a.file.sha256)!;
};

test('the +3\'s own ROM starts a disk that starts by itself', async () => {
  // The first sector goes to 0xFE00 and is entered at 0xFE10, if its bytes add up to 3; banks 4, 7, 6 and 3 show there. It begins with
  // the disk's form.
  const sector = assembleZ80(new Map([['p.asm', `
        org 0xfe00
        defb 0, 0, 40, 9, 2, 1, 3, 2, 0x2a, 0x52, 0, 0, 0, 0, 0, 0
        di
        ld hl, 0xfe00
        ld de, 0x8000
        ld bc, 0x200
        ldir
        halt
`]]), 'p.asm').memory.slice(0xfe00, 0x10000);
  sector[15] = (3 - sector.reduce((a, b) => a + b, 0)) & 0xff;
  const disk = blank();
  disk.set(sector, 256 + 256);
  const c = new Plus3(await roms(), disk);
  c.press(KEYS.indexOf('\n'));
  c.s.run(5 * SECOND);
  assert.equal(c.s.machine.reg('board.cpu.halted'), 1n);
  assert.deepEqual(c.memory('board.ram', 6 * 16384, 512), [...sector]);
});

test('+3 BASIC saves a program to an empty disk and loads it again', async () => {
  const c = new Plus3(await roms(), blank());
  c.press(CAPS, KEYS.indexOf('6'));
  c.press(KEYS.indexOf('\n'));
  c.s.run(SECOND);
  c.type('10 rem hello\n');
  const typed = c.program();
  assert.deepEqual(typed, [0, 10, 7, 0, 0xea, ...new TextEncoder().encode('hello'), 13]);
  c.type('save "ugm"\n');
  c.s.run(8 * SECOND);
  // The directory, in the first sector of track 1: a file of user 0, whose header tells its kind and its length.
  const directory = c.memory('drive.disk', 256 + TRACK + 256, 32);
  assert.equal(String.fromCharCode(...directory.slice(1, 12)), 'UGM        ');
  assert.equal(directory[0], 0);
  c.type('\nnew\n'); // the first key only takes the report away
  c.s.run(4 * SECOND);
  c.press(CAPS, KEYS.indexOf('6'));
  c.press(KEYS.indexOf('\n'));
  c.s.run(SECOND);
  assert.deepEqual(c.program(), []);
  c.type('load "ugm"\n');
  c.s.run(8 * SECOND);
  assert.deepEqual(c.program(), typed);
});
