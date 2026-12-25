// Checks of the FAT disk images of web/fat.ts: files written to a blank disk read back as written, a file written
// again replaces the old one without leaking its clusters, subdirectories grow as files go in, and a hard disk's
// partition holds a FAT16 file system, which a system's boot sector can be put on.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { allFiles, blank720k, blankDisk, blankFloppy, blankHardDisk, BOOT_ACTIVE, BOOT_DRIVE_A, bpbOf, readFile, rootFiles, sameFilesOn, volumeStart, withBootSector, writeFile, writeFiles } from '../web/fat.ts';
import { Asm, mem } from '../checks/asm86.ts';
import { masterBootRecord } from '../checks/dos-pc-freedos.ts';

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

// The source of BOOT_DRIVE_A, the code of a blank hard disk's master boot record.
function bootDriveA(): Uint8Array {
  const a = new Asm(0x600); // run at 0:7C00h, it moves itself to 0:0600h
  a.cli().xor('ax', 'ax').mov('ss', 'ax').mov('sp', 0x7C00).mov('ds', 'ax').mov('es', 'ax').sti().cld();
  a.mov('si', 0x7C00).mov('di', 0x0600).mov('cx', 256).rep().movsw();
  a.db(0xEA).dwLabel('moved').dw(0); // jmp 0000:moved
  a.label('moved').mov('bp', 5); // five tries
  a.label('read').mov('ax', 0x0201).mov('bx', 0x7C00).mov('cx', 1).xor('dx', 'dx').int(0x13).j('jnc', 'boot'); // drive A's first sector
  a.xor('ax', 'ax').int(0x13).dec('bp').j('jnz', 'read'); // reset the drive, and again
  a.int(0x18); // no system
  a.label('boot').db(0xEA).dw(0x7C00).dw(0); // jmp 0000:7C00h, with DL = 0
  return a.build();
}

test('a blank hard disk: a master boot record that starts drive A, and one active FAT16 partition from the second track', () => {
  assert.deepEqual(Uint8Array.from(BOOT_DRIVE_A), bootDriveA());
  const img = blankHardDisk(21411840); // 615 cylinders, 4 heads, 17 sectors
  assert.deepEqual([...img.subarray(0, BOOT_DRIVE_A.length)], BOOT_DRIVE_A);
  assert.deepEqual([img[510], img[511]], [0x55, 0xAA]);
  // Active; from cylinder 0, head 1, sector 1 to cylinder 614, head 3, sector 17; type 04h; LBA 17, 41,803 sectors.
  assert.deepEqual([...img.subarray(446, 462)], [0x80, 1, 1, 0, 0x04, 3, 17 | (2 << 6), 614 & 255, 17, 0, 0, 0, 0x4B, 0xA3, 0, 0]);
  assert.deepEqual([...img.subarray(462, 510)], new Array(48).fill(0));
  assert.equal(volumeStart(img), 17 * 512);
  const b = bpbOf(img, 17 * 512);
  assert.deepEqual([b.bytesPerSector, b.sectorsPerCluster, b.reserved, b.fats, b.rootEntries, b.totalSectors, b.media, b.sectorsPerTrack, b.heads],
    [512, 4, 1, 2, 512, 41803, 0xF8, 17, 4]);
  // The FATs hold every cluster: (41,803 - 1 - 32 - 2 x 41) / 4 = 10,422 clusters, 2 bytes each with the first two.
  assert.equal(b.sectorsPerFat, 41);
  assert.ok(10424 * 2 <= 41 * 512 && 10424 * 2 > 40 * 512);
  assert.equal(new TextDecoder().decode(img.subarray(17 * 512 + 54, 17 * 512 + 62)), 'FAT16   ');
  assert.deepEqual(blankDisk(21411840), img);
  assert.equal(img.length, (17 + 1 + 2 * 41 + 32) * 512, 'the image ends where the first cluster begins');
  const large = blankHardDisk(528482304); // 1024 cylinders, 16 heads, 63 sectors
  assert.deepEqual([...large.subarray(446, 462)], [0x80, 1, 1, 0, 0x06, 15, 63 | (3 << 6), 1023 & 255, 63, 0, 0, 0, 0xC1, 0xBF, 0x0F, 0]);
  const c = bpbOf(large, volumeStart(large));
  assert.deepEqual([c.sectorsPerCluster, c.totalSectors, c.sectorsPerTrack, c.heads], [16, 1024 * 16 * 63 - 63, 63, 16]);
  assert.deepEqual(blankDisk(737280), blank720k());
  assert.throws(() => blankDisk(1000), /no disk format holds 1000 bytes/);
});

test('a hard disk\'s FAT16 volume takes more files than a FAT12 volume can count clusters for, and they read back as written', () => {
  let img = blankHardDisk(21411840);
  // 5000 files of one cluster each: more than FAT12's 4084 clusters.
  img = writeFiles(img, Array.from({ length: 5000 }, (_, i) => ({ path: `D${Math.floor(i / 500)}/F${i}.DAT`, bytes: Uint8Array.of(i & 255, i >> 8) })));
  const big = new Uint8Array(3_000_000).map((_, i) => (i * 13) & 255);
  img = writeFile(img, 'GAME/RESOURCE.001', big);
  assert.equal(allFiles(img).length, 5001);
  assert.deepEqual(readFile(img, 'D9/F4999.DAT'), Uint8Array.of(4999 & 255, 4999 >> 8));
  assert.deepEqual(readFile(img, 'game/resource.001'), big);
  img = writeFile(img, 'GAME/RESOURCE.001', big.subarray(0, 10)); // its clusters are freed
  assert.throws(() => writeFile(img, 'HUGE.BIN', new Uint8Array(21_000_000)), /no room for HUGE\.BIN/);
  img = writeFile(img, 'HUGE.BIN', new Uint8Array(21_000_000 - 5000 * 2048 - 2048 * 8));
  assert.equal(readFile(img, 'GAME/RESOURCE.001')!.length, 10);
  // The same files on a larger disk, whose image takes no more room than they do.
  const few = writeFiles(blankHardDisk(21411840), [{ path: 'SAVE/A.DAT', bytes: big }, { path: 'B.DAT', bytes: Uint8Array.of(1) }]);
  const large = sameFilesOn(528482304, few);
  assert.deepEqual(allFiles(large), allFiles(few));
  assert.deepEqual(readFile(large, 'SAVE/A.DAT'), big);
  assert.ok(large.length < 3_600_000, `${large.length} bytes`);
  assert.equal(sameFilesOn(21411840, few), few);
});

// The source of BOOT_ACTIVE, the code of the master boot record of a hard disk whose volume holds a system.
function bootActive(): Uint8Array {
  const a = new Asm(0x600); // run at 0:7C00h, it moves itself to 0:0600h
  a.cli().xor('ax', 'ax').mov('ss', 'ax').mov('sp', 0x7C00).mov('ds', 'ax').mov('es', 'ax').sti().cld();
  a.mov('si', 0x7C00).mov('di', 0x0600).mov('cx', 256).rep().movsw();
  a.db(0xEA).dwLabel('moved').dw(0); // jmp 0000:moved
  a.label('moved').mov('si', 0x7BE).mov('cx', 4); // the partition table, four entries
  a.label('find').cmp(mem('si', 0, null, 1), 0x80).j('je', 'found').add('si', 16).j('loop', 'find').int(0x18); // no active entry
  // The entry's CHS address of its first sector, read to 0:7C00h from drive 80h.
  a.label('found').mov('dx', mem('si', 0)).mov('cx', mem('si', 2)).mov('dl', 0x80).mov('bx', 0x7C00).mov('ax', 0x0201).int(0x13);
  a.j('jc', 'fail').db(0xEA).dw(0x7C00).dw(0); // jmp 0000:7C00h, with DL = 80h
  a.label('fail').int(0x18);
  return a.build();
}

test('a system\'s boot sector put on a blank hard disk keeps the volume\'s parameters, and its master boot record starts the active partition', () => {
  assert.deepEqual(Uint8Array.from(BOOT_ACTIVE), bootActive());
  // The same code as the master boot record of checks/dos-pc-freedos.ts, with which FreeDOS boots on the PC AT.
  assert.deepEqual(Uint8Array.from(BOOT_ACTIVE), masterBootRecord().subarray(0, BOOT_ACTIVE.length));
  const blank = blankHardDisk(21411840);
  const at = 17 * 512;
  const sector = new Uint8Array(512);
  sector.set([0xEB, 0x3C, 0x90, ...'SYSTEM  '.split('').map((c) => c.charCodeAt(0))]);
  sector.set([...'FAT16   '].map((c) => c.charCodeAt(0)), 54);
  for (let k = 62; k < 510; k++) sector[k] = k & 255;
  sector[510] = 0x55;
  sector[511] = 0xAA;
  const img = withBootSector(blank, sector);
  assert.deepEqual([...img.subarray(0, BOOT_ACTIVE.length)], BOOT_ACTIVE);
  assert.deepEqual([...img.subarray(BOOT_ACTIVE.length, 446)], new Array(446 - BOOT_ACTIVE.length).fill(0));
  assert.deepEqual(img.subarray(446, 512), blank.subarray(446, 512)); // the partition table and signature
  assert.deepEqual(img.subarray(at, at + 3), sector.subarray(0, 3));
  assert.deepEqual(img.subarray(at + 3, at + 62), blank.subarray(at + 3, at + 62)); // the OEM name and parameters
  assert.deepEqual(img.subarray(at + 62, at + 512), sector.subarray(62));
  assert.deepEqual(img.subarray(at + 512), blank.subarray(at + 512));
  assert.deepEqual(readFile(writeFile(img, 'KERNEL.SYS', Uint8Array.of(1, 2)), 'KERNEL.SYS'), Uint8Array.of(1, 2));
  const fat12 = sector.slice();
  fat12.set([...'FAT12   '].map((c) => c.charCodeAt(0)), 54);
  assert.throws(() => withBootSector(blank, fat12), /for "FAT12", and the volume is FAT16/);
  assert.throws(() => withBootSector(blank, sector.subarray(0, 511)), /not 512 bytes/);
  // A floppy disk has no master boot record: only its boot sector takes the code.
  const floppy = blank720k();
  const f = withBootSector(floppy, fat12);
  assert.deepEqual(f.subarray(3, 62), floppy.subarray(3, 62));
  assert.deepEqual(f.subarray(62, 512), fat12.subarray(62));
});
