// Checks of the FAT12 disk images of web/fat.ts: files written to a blank disk read back as written, a
// file written again replaces the old one without leaking its clusters, and subdirectories grow as files go in.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { allFiles, blank720k, blankFloppy, bpbOf, readFile, rootFiles, writeFile } from '../web/fat.ts';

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

test('files go into subdirectories, which are made as their paths name them and grow past one cluster', () => {
  let img = blank720k();
  img = writeFile(img, 'SOUND/DRUMS/KICK.SND', new Uint8Array(3000).fill(7));
  for (let i = 0; i < 40; i++) img = writeFile(img, `SOUND/F${i}.DAT`, Uint8Array.of(i));
  img = writeFile(img, 'GAME.EXE', Uint8Array.of(1, 2));
  assert.equal(allFiles(img).length, 42);
  assert.deepEqual(allFiles(img).slice(0, 2), [{ path: 'SOUND/DRUMS/KICK.SND', size: 3000 }, { path: 'SOUND/F0.DAT', size: 1 }]);
  assert.deepEqual(readFile(img, 'sound/drums/kick.snd'), new Uint8Array(3000).fill(7));
  assert.deepEqual(readFile(img, 'SOUND/F39.DAT'), Uint8Array.of(39)); // in the directory's second cluster
  assert.deepEqual(rootFiles(img).map((f) => [f.name, f.attr]), [['SOUND', 0x10], ['GAME.EXE', 0x20]]);
  assert.throws(() => writeFile(img, 'GAME.EXE/X', Uint8Array.of(0)), /a file, not a directory/);
  assert.throws(() => writeFile(img, 'SOUND', Uint8Array.of(0)), /is a directory/);
});

test('blank floppy disks of the sizes DOS formats', () => {
  for (const [bytes, total, perCluster] of [[368640, 720, 2], [737280, 1440, 2], [1228800, 2400, 1], [1474560, 2880, 1]]) {
    const b = bpbOf(blankFloppy(bytes));
    assert.deepEqual([b.totalSectors, b.sectorsPerCluster, b.bytesPerSector * b.totalSectors], [total, perCluster, bytes]);
    assert.deepEqual(readFile(writeFile(blankFloppy(bytes), 'A.TXT', Uint8Array.of(9)), 'A.TXT'), Uint8Array.of(9));
  }
  assert.throws(() => blankFloppy(1000), /no floppy disk format/);
});
