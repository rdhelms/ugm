// Checks of what machines/amstrad-cpc and the drive and controller of machines/upd765 (upd765a, disk_drive) do and the
// evidence check checks/amstrad-cpc-chips.ts does not judge: sectors read, written and formatted on a DSK image, its
// errors, and the pitch and the sides of the sound.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { Session } from '../src/index.ts';
import { wasm } from '../src/wasm.ts';
import { testCard } from '../checks/amstrad-cpc-test-card.ts';
import { assembleZ80 } from '../checks/z80asm.ts';
import { machineDesign } from './load.ts';

const SECOND = 4000000;
const ORDER = [1, 6, 2, 7, 3, 8, 4, 9, 5]; // the sectors C1 to C9 as they pass
const TRACK = 256 + 9 * 512;
const place = (cylinder: number, sector: number): number => 256 + cylinder * TRACK + 256 + 512 * ORDER.indexOf(sector);
const content = (cylinder: number, sector: number): Uint8Array => Uint8Array.from({ length: 512 }, (_, k) => (k * 7 + cylinder * 31 + sector + (k >> 8)) & 0xff);

// An image of 10 cylinders, whose sector C4 of cylinder 5 has a wrong CRC and is marked as deleted.
function image(extended: boolean): Uint8Array {
  const out = new Uint8Array(256 + 10 * TRACK);
  const text = (s: string, at: number): void => out.set(new TextEncoder().encode(s), at);
  text(extended ? 'EXTENDED CPC DSK File\r\nDisk-Info\r\n' : 'MV - CPCEMU Disk-File\r\nDisk-Info\r\n', 0);
  out[0x30] = 10;
  out[0x31] = 1;
  if (extended) out.fill(TRACK >> 8, 0x34, 0x34 + 10);
  else out.set([TRACK & 0xff, TRACK >> 8], 0x32);
  for (let c = 0; c < 10; c++) {
    const at = 256 + c * TRACK;
    text('Track-Info\r\n', at);
    out.set([c, 0, 0, 0, 2, 9, 0x4e, 0xe5], at + 0x10);
    ORDER.forEach((r, k) => {
      const wrong = c === 5 && r === 4;
      out.set([c, 0, 0xc0 + r, 2, wrong ? 0x20 : 0, wrong ? 0x60 : 0, 0, extended ? 2 : 0], at + 0x18 + 8 * k);
      out.set(content(c, r), place(c, r));
    });
  }
  return out;
}

// Runs the controller's commands one after another. Each reads to, or writes from, the RAM at `at`; its result is put
// at 0x9000 + 8 * its number. Gives the RAM and the image after them.
type Command = { bytes: number[]; at?: number; seeks?: boolean };
function run(disk: Uint8Array, commands: Command[], ram: [number, Uint8Array][] = []): { ram: Uint32Array; disk: Uint32Array } {
  const program = `
        org 0
        di
        ld sp, 0xbff0
${ram.map(([to], k) => `
        ld hl, data${k}
        ld de, ${to}
        ld bc, ${ram[k][1].length}
        ldir`).join('')}
        ld bc, 0xfa7e
        ld a, 1
        out (c), a
        ld ix, 0x9000
${commands.map(({ bytes, at = 0x8000, seeks }, k) => `
        ld hl, command${k}
        ld d, ${bytes.length}
        call send
        ld hl, ${at}
        ${seeks ? 'call ended' : bytes[0] === 3 ? '' : 'call move'}
        ld de, 8
        add ix, de`).join('')}
        ld a, 0x5a
        ld (0x9fff), a
        halt
; D bytes at HL to the controller
send    ld bc, 0xfb7e
send1   in a, (c)
        and 0xc0
        cp 0x80
        jr nz, send1
        inc c
        ld a, (hl)
        out (c), a
        dec c
        inc hl
        dec d
        jr nz, send
        ret
; the bytes of the execution, whichever way they go, and then the result
move    ld bc, 0xfb7e
move1   in a, (c)
        jp p, move1
        bit 5, a
        jr z, result
        inc c
        bit 6, a
        jr z, move2
        in a, (c)
        ld (hl), a
        jr move3
move2   ld a, (hl)
        out (c), a
move3   inc hl
        dec c
        jr move1
result  push ix
result1 in a, (c)
        jp p, result1
        bit 4, a
        jr z, result2
        inc c
        in a, (c)
        ld (ix+0), a
        inc ix
        dec c
        jr result1
result2 pop ix
        ret
; SENSE INTERRUPT STATUS until a seek has ended
ended   ld hl, sense
        ld d, 1
        call send
        call result
        bit 5, (ix+0)
        jr z, ended
        ret
sense   defb 8
${commands.map(({ bytes }, k) => `command${k} defb ${bytes.join(', ')}`).join('\n')}
${ram.map(([, bytes], k) => `data${k} defb ${bytes.join(', ')}`).join('\n')}
`;
  const s = new Session(machineDesign('amstrad_cpc', 'amstrad-cpc'), wasm);
  const firmware = new Uint8Array(32768);
  firmware.set(assembleZ80(new Map([['p.asm', program]]), 'p.asm').memory.subarray(0, 0x4000));
  s.load('firmware', firmware);
  s.load('disk', disk);
  s.run(commands.length * SECOND);
  const memory = (name: string): Uint32Array => {
    const slot = s.machine.memSlot(name);
    const out = new Uint32Array(s.design.mems[slot].size);
    s.machine.copyMemory(slot, out);
    return out;
  };
  const after = memory('ram');
  assert.equal(after[0x9fff], 0x5a, 'the program has ended');
  return { ram: after, disk: memory('drive.disk') };
}
const SPECIFY = { bytes: [3, 0xa1, 3] };
const RECALIBRATE = { bytes: [7, 0], seeks: true };
const seek = (cylinder: number): Command => ({ bytes: [0xf, 0, cylinder], seeks: true });
const sectors = (command: number, cylinder: number, first: number, last: number, at?: number): Command => ({ bytes: [command, 0, cylinder, 0, 0xc0 + first, 2, 0xc0 + last, 0x2a, 0xff], at });
const result = (ram: Uint32Array, k: number, length = 3): number[] => [...ram.subarray(0x9000 + 8 * k, 0x9000 + 8 * k + length)];

for (const extended of [false, true]) {
  test(`the CPC reads and writes the sectors of ${extended ? 'an extended' : 'a'} DSK image, and tells of a wrong CRC, a deleted sector and one that is not there`, () => {
    const before = image(extended);
    const written = Uint8Array.from({ length: 512 }, (_, k) => (k * 13 + 5) & 0xff);
    const { ram, disk } = run(before, [
      SPECIFY, RECALIBRATE, seek(5),
      sectors(0x46, 5, 2, 3), // READ DATA of two sectors
      sectors(0x45, 5, 9, 9, 0x8800), // WRITE DATA
      sectors(0x46, 5, 4, 4, 0x8c00),
      { bytes: [0x46, 0, 5, 0, 0xca, 2, 0xca, 0x2a, 0xff] },
      seek(7), { bytes: [0x4a, 0] }, // READ ID
    ], [[0x8800, written]]);
    assert.deepEqual(result(ram, 1, 2), [0x20, 0]);
    assert.deepEqual(result(ram, 2, 2), [0x20, 5]);
    // Without a terminal count each ends abnormally, at the end of the cylinder.
    assert.deepEqual(result(ram, 3), [0x40, 0x80, 0]);
    assert.deepEqual([...ram.subarray(0x8000, 0x8400)], [...content(5, 2), ...content(5, 3)]);
    assert.deepEqual(result(ram, 4), [0x40, 0x80, 0]);
    assert.deepEqual(result(ram, 5), [0x40, 0x20, 0x60]);
    assert.deepEqual([...ram.subarray(0x8c00, 0x8e00)], [...content(5, 4)]);
    assert.deepEqual(result(ram, 6), [0x40, 4, 0]);
    assert.deepEqual([...result(ram, 8, 7).slice(0, 5)], [0, 0, 0, 7, 0]);
    const expected = before.slice();
    expected.set(written, place(5, 9));
    assert.deepEqual(Uint8Array.from(disk.subarray(0, expected.length)), expected);
  });
}

test('the CPC formats a track of a disk, and reads the new sectors', () => {
  const before = image(false);
  const ids = Uint8Array.from(ORDER.flatMap((r) => [3, 0, 0x40 + r, 2]));
  const { ram, disk } = run(before, [
    SPECIFY, RECALIBRATE, seek(3),
    { bytes: [0x4d, 0, 2, 9, 0x52, 0xe5], at: 0x8800 },
    { bytes: [0x46, 0, 3, 0, 0x45, 2, 0x45, 0x2a, 0xff] },
  ], [[0x8800, ids]]);
  assert.deepEqual(result(ram, 3), [0, 0, 0]);
  assert.deepEqual(result(ram, 4), [0x40, 0x80, 0]);
  assert.deepEqual([...ram.subarray(0x8000, 0x8200)], new Array(512).fill(0xe5));
  const track = disk.subarray(256 + 3 * TRACK, 256 + 4 * TRACK);
  assert.deepEqual(ORDER.map((_, k) => [...track.subarray(0x18 + 8 * k, 0x1c + 8 * k)]), ORDER.map((r) => [3, 0, 0x40 + r, 2]));
  assert.ok(track.subarray(256).every((x) => x === 0xe5));
  assert.deepEqual(Uint8Array.from(disk.subarray(0, 256 + 3 * TRACK)), before.slice(0, 256 + 3 * TRACK));
  assert.deepEqual(Uint8Array.from(disk.subarray(256 + 4 * TRACK, before.length)), before.slice(256 + 4 * TRACK));
});

test('the test card holds a tone of 440 Hz, alike on both sides', () => {
  const s = new Session(machineDesign('amstrad_cpc', 'amstrad-cpc'), wasm);
  s.load('firmware', testCard());
  s.run(SECOND);
  const { channels: [left, right] } = s.run(SECOND).audio[0];
  assert.deepEqual(left, right);
  const middle = left.reduce((m, v) => m + v, 0) / left.length;
  let rises = 0;
  for (let k = 1; k < left.length; k++) if (left[k - 1] < middle && left[k] >= middle) rises++;
  assert.ok(Math.abs(rises - 1000000 / 16 / 142) <= 1, `${rises} periods in a second`);
});
