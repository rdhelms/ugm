// Checks of the FAT12 disk images of checks/fat12.ts: files written to a blank disk read back as written, and a
// file written again replaces the old one without leaking its clusters.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { blank720k, bpbOf, readFile, rootFiles, writeFile } from '../checks/fat12.ts';

test('a blank 720 KB disk takes files in its root directory, which read back as written', () => {
  let img = blank720k();
  const b = bpbOf(img);
  assert.deepEqual([b.bytesPerSector, b.sectorsPerCluster, b.totalSectors, b.sectorsPerTrack, b.heads, b.media], [512, 2, 1440, 9, 2, 0xF9]);
  const big = new Uint8Array(300000).map((_, i) => (i * 7) & 255);
  img = writeFile(img, 'game.dat', big);
  img = writeFile(img, 'AUTOEXEC.BAT', new TextEncoder().encode('@echo off\r\n'));
  assert.deepEqual(rootFiles(img).map((f) => [f.name, f.size]), [['GAME.DAT', 300000], ['AUTOEXEC.BAT', 11]]);
  assert.deepEqual(readFile(img, 'GAME.DAT'), big);
  assert.equal(new TextDecoder().decode(readFile(img, 'autoexec.bat')!), '@echo off\r\n');
  assert.equal(readFile(img, 'NONE.TXT'), null);
});

test('writing a file again replaces it and frees its clusters; names must be DOS names', () => {
  let img = blank720k();
  const half = new Uint8Array(360000).fill(1);
  img = writeFile(img, 'A.BIN', half);
  img = writeFile(img, 'A.BIN', half.fill(2)); // fits only if the first copy's clusters were freed
  assert.equal(rootFiles(img).length, 1);
  assert.equal(readFile(img, 'A.BIN')![359999], 2);
  assert.throws(() => writeFile(img, 'TOOLONGNAME.TXT', new Uint8Array(1)), /not a DOS file name/);
  assert.throws(() => writeFile(img, 'B.BIN', new Uint8Array(800000)), /no room/);
});
