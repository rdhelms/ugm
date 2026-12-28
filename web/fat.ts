// FAT disk images, as DOS writes them: floppy disks, and hard disks whose first partition holds the file system.
// Making a blank formatted disk, and reading and writing the files of its directories. The page uses it to put a
// person's files on a disk for a machine to read (web/setup.ts), and checks use it the same way.
//
// Only what DOS's FAT12 and FAT16 file systems use: 512-byte sectors, two copies of the FAT, a root directory of a
// fixed size, subdirectories in clusters, and names of 8 + 3 characters. Which FAT a volume has follows from its
// number of clusters, as Microsoft's FAT specification (FAT: General Overview of On-Disk Format, 1.03, 2000) has it:
// FAT12 below 4085, FAT16 from 4085 to 65524. A path names directories and a file with "/" between them, such as
// "SOUNDS/DRUM.SND". Entries are written with no date or time (0). The image of a hard disk may end before the disk does:
// after the last cluster in use, and the rest of the disk holds 0s. Those made here end so.

export type Bpb = {
  bytesPerSector: number;
  sectorsPerCluster: number;
  reserved: number;
  fats: number;
  rootEntries: number;
  totalSectors: number;
  media: number;
  sectorsPerFat: number;
  sectorsPerTrack: number;
  heads: number;
};

// The BIOS parameter block of the volume that starts at byte `at` of the image.
export function bpbOf(img: Uint8Array, at = 0): Bpb {
  const v = new DataView(img.buffer, img.byteOffset + at, Math.min(512, img.byteLength - at));
  const small = v.getUint16(19, true);
  return {
    bytesPerSector: v.getUint16(11, true), sectorsPerCluster: img[at + 13], reserved: v.getUint16(14, true), fats: img[at + 16],
    rootEntries: v.getUint16(17, true), totalSectors: small !== 0 ? small : v.getUint32(32, true), media: img[at + 21],
    sectorsPerFat: v.getUint16(22, true), sectorsPerTrack: v.getUint16(24, true), heads: v.getUint16(26, true),
  };
}

// The partition types whose partitions hold a FAT12 or FAT16 file system that DOS reads with CHS or LBA addresses.
const FAT_PARTITIONS = [0x01, 0x04, 0x06, 0x0E];

// Where an image's file system starts: at byte 0 of a disk whose first sector is a volume's boot sector (a floppy
// disk), or at the first FAT partition of the partition table of a disk whose first sector is a master boot record
// (a hard disk).
export function volumeStart(img: Uint8Array): number {
  const b = bpbOf(img);
  if (b.bytesPerSector === 512 && b.sectorsPerCluster > 0 && (b.sectorsPerCluster & (b.sectorsPerCluster - 1)) === 0 && b.fats > 0) return 0;
  if (img[510] === 0x55 && img[511] === 0xAA) {
    for (let k = 0; k < 4; k++) {
      const e = 446 + k * 16;
      if (FAT_PARTITIONS.includes(img[e + 4])) return (img[e + 8] | (img[e + 9] << 8) | (img[e + 10] << 16) | (img[e + 11] << 24)) * 512;
    }
  }
  throw new Error('the disk holds no FAT file system: neither its first sector nor a partition of its partition table');
}

type Volume = { b: Bpb; fatAt: number; rootAt: number; dataAt: number; clusterBytes: number; clusters: number; fat16: boolean; end: number };

// The layout of an image's file system, its offsets from the start of the image. `end`: the least FAT entry that ends
// a chain.
function layout(img: Uint8Array): Volume {
  const at = volumeStart(img);
  const b = bpbOf(img, at);
  const fatAt = at + b.reserved * b.bytesPerSector;
  const rootAt = at + (b.reserved + b.fats * b.sectorsPerFat) * b.bytesPerSector;
  const dataAt = rootAt + b.rootEntries * 32;
  const clusterBytes = b.sectorsPerCluster * b.bytesPerSector;
  const clusters = Math.floor((at + b.totalSectors * b.bytesPerSector - dataAt) / clusterBytes);
  const fat16 = clusters >= 4085;
  return { b, fatAt, rootAt, dataAt, clusterBytes, clusters, fat16, end: fat16 ? 0xFFF8 : 0xFF8 };
}

function getFat(img: Uint8Array, v: Volume, c: number): number {
  if (v.fat16) return img[v.fatAt + c * 2] | (img[v.fatAt + c * 2 + 1] << 8);
  const at = v.fatAt + Math.floor((c * 3) / 2);
  const x = img[at] | (img[at + 1] << 8);
  return c & 1 ? x >> 4 : x & 0xFFF;
}

// Sets FAT entry c in every copy of the FAT; `value` -1 ends the chain.
function setFat(img: Uint8Array, v: Volume, c: number, value: number): void {
  const b = v.b;
  for (let f = 0; f < b.fats; f++) {
    const fat = v.fatAt + f * b.sectorsPerFat * b.bytesPerSector;
    if (v.fat16) {
      const w = value < 0 ? 0xFFFF : value;
      img[fat + c * 2] = w & 255;
      img[fat + c * 2 + 1] = w >> 8;
      continue;
    }
    const w12 = value < 0 ? 0xFFF : value;
    const at = fat + Math.floor((c * 3) / 2);
    const x = img[at] | (img[at + 1] << 8);
    const w = c & 1 ? (x & 0x000F) | (w12 << 4) : (x & 0xF000) | w12;
    img[at] = w & 255;
    img[at + 1] = w >> 8;
  }
}

// Whether a name is a DOS name of 8 + 3 characters, such as "KQ1.COM" (in either case).
export function isDosName(name: string): boolean {
  const parts = name.toUpperCase().split('.');
  if (parts.length > 2) return false;
  const [base, ext = ''] = parts;
  return base.length > 0 && base.length <= 8 && ext.length <= 3 && /^[A-Z0-9_$~!#%&'(){}@^`-]*$/.test(base + ext);
}

// A name such as "kq1.com" as the 11 bytes of a directory entry.
function name83(name: string): number[] {
  if (!isDosName(name)) throw new Error(`"${name}" is not a DOS file name of 8 + 3 characters`);
  const [base, ext = ''] = name.toUpperCase().split('.');
  return [...base.padEnd(8), ...ext.padEnd(3)].map((ch) => ch.charCodeAt(0));
}

// A directory: the root (cluster 0) or a subdirectory by its first cluster. Its entries' offsets in the image.
function entries(img: Uint8Array, dir: number): number[] {
  const v = layout(img);
  const { rootAt, dataAt, clusterBytes } = v;
  if (dir === 0) return Array.from({ length: v.b.rootEntries }, (_, i) => rootAt + i * 32);
  const out: number[] = [];
  for (let c = dir; c >= 2 && c < v.end; c = getFat(img, v, c)) {
    for (let i = 0; i < clusterBytes; i += 32) out.push(dataAt + (c - 2) * clusterBytes + i);
  }
  return out;
}

type Entry = { name: string; attr: number; cluster: number; size: number; at: number };

function read(img: Uint8Array, at: number): Entry {
  const e = img.subarray(at, at + 32);
  const text = (from: number, to: number) => String.fromCharCode(...e.subarray(from, to)).trim();
  const ext = text(8, 11);
  return { name: ext ? `${text(0, 8)}.${ext}` : text(0, 8), attr: e[11], cluster: e[26] | (e[27] << 8), size: (e[28] | (e[29] << 8) | (e[30] << 16) | (e[31] << 24)) >>> 0, at };
}

// The files and subdirectories of a directory, without "." and "..", volume labels and long-name entries.
function list(img: Uint8Array, dir: number): Entry[] {
  const out: Entry[] = [];
  for (const at of entries(img, dir)) {
    if (img[at] === 0) break;
    if (img[at] === 0xE5 || img[at] === 0x2E || img[at + 11] === 0x0F || (img[at + 11] & 0x08) !== 0) continue;
    out.push(read(img, at));
  }
  return out;
}

// The directory that a path's directories name, by its first cluster; null when one of them does not exist.
function dirOf(img: Uint8Array, dirs: string[]): number | null {
  let dir = 0;
  for (const d of dirs) {
    const e = list(img, dir).find((x) => x.name === d.toUpperCase() && (x.attr & 0x10) !== 0);
    if (!e) return null;
    dir = e.cluster;
  }
  return dir;
}

// The files of the root directory: name, attributes, first cluster and size.
export function rootFiles(img: Uint8Array): { name: string; attr: number; cluster: number; size: number }[] {
  return list(img, 0).map(({ name, attr, cluster, size }) => ({ name, attr, cluster, size }));
}

// Every file of the disk, by its path, with its size; directories before what they hold.
export function allFiles(img: Uint8Array): { path: string; size: number }[] {
  const out: { path: string; size: number }[] = [];
  const walk = (dir: number, prefix: string) => {
    for (const e of list(img, dir)) {
      if ((e.attr & 0x10) !== 0) walk(e.cluster, `${prefix}${e.name}/`);
      else out.push({ path: prefix + e.name, size: e.size });
    }
  };
  walk(0, '');
  return out;
}

export function readFile(img: Uint8Array, path: string): Uint8Array | null {
  const v = layout(img);
  const { dataAt, clusterBytes } = v;
  const names = path.split('/');
  const dir = dirOf(img, names.slice(0, -1));
  const f = dir === null ? undefined : list(img, dir).find((x) => x.name === names.at(-1)!.toUpperCase() && (x.attr & 0x10) === 0);
  if (!f) return null;
  const out = new Uint8Array(f.size);
  let c = f.cluster;
  for (let at = 0; at < f.size; at += clusterBytes) {
    out.set(img.subarray(dataAt + (c - 2) * clusterBytes, dataAt + (c - 2) * clusterBytes + Math.min(clusterBytes, f.size - at)), at);
    c = getFat(img, v, c);
  }
  return out;
}

// The first `need` free clusters, in order, marked in the FAT as one chain; the error names `what` when they are
// not there.
function allocate(img: Uint8Array, need: number, what: string): number[] {
  const v = layout(img);
  const chain: number[] = [];
  for (let c = 2; c < v.clusters + 2 && chain.length < need; c++) if (getFat(img, v, c) === 0) chain.push(c);
  if (chain.length < need) throw new Error(`the disk has no room for ${what}`);
  chain.forEach((c, k) => setFat(img, v, c, k + 1 < chain.length ? chain[k + 1] : -1));
  return chain;
}

// A free entry of a directory, or of a cluster added to it; the root directory cannot grow.
function freeEntry(img: Uint8Array, dir: number, what: string): number {
  const all = entries(img, dir);
  const free = all.find((at) => img[at] === 0 || img[at] === 0xE5);
  if (free !== undefined) return free;
  if (dir === 0) throw new Error('the root directory is full');
  const v = layout(img);
  const { dataAt, clusterBytes } = v;
  const [c] = allocate(img, 1, what);
  let last = dir;
  while (getFat(img, v, last) < v.end) last = getFat(img, v, last);
  setFat(img, v, last, c);
  img.fill(0, dataAt + (c - 2) * clusterBytes, dataAt + (c - 1) * clusterBytes);
  return dataAt + (c - 2) * clusterBytes;
}

function entry(name: number[], attr: number, cluster: number, size: number): Uint8Array {
  const e = new Uint8Array(32);
  e.set(name, 0);
  e[11] = attr;
  e[26] = cluster & 255;
  e[27] = cluster >> 8;
  [0, 8, 16, 24].forEach((s, k) => { e[28 + k] = (size >>> s) & 255; });
  return e;
}

// The subdirectory `name` of `dir`, made when it does not exist: its first cluster.
function subdirectory(img: Uint8Array, dir: number, name: string): number {
  const found = list(img, dir).find((x) => x.name === name.toUpperCase());
  if (found) {
    if ((found.attr & 0x10) === 0) throw new Error(`${name} is a file, not a directory`);
    return found.cluster;
  }
  const want = name83(name);
  const at = freeEntry(img, dir, name);
  const { dataAt, clusterBytes } = layout(img);
  const [c] = allocate(img, 1, name);
  const from = dataAt + (c - 2) * clusterBytes;
  img.fill(0, from, from + clusterBytes);
  img.set(entry([...'.'.padEnd(11)].map((ch) => ch.charCodeAt(0)), 0x10, c, 0), from);
  img.set(entry([...'..'.padEnd(11)].map((ch) => ch.charCodeAt(0)), 0x10, dir, 0), from + 32);
  img.set(entry(want, 0x10, c, 0), at);
  return c;
}

// Writes a file at a path, in place of a file of the same path, making the directories it names: a new image.
export function writeFile(image: Uint8Array, path: string, data: Uint8Array): Uint8Array {
  return writeFiles(image, [{ path, bytes: data }]);
}

// A blank disk of `bytes` bytes (blankDisk) with the files of `image`, which may be a disk of another format; or `image`
// itself when it is a disk of that format.
export function sameFilesOn(bytes: number, image: Uint8Array): Uint8Array {
  const blank = blankDisk(bytes);
  if (JSON.stringify(bpbOf(image, volumeStart(image))) === JSON.stringify(bpbOf(blank, volumeStart(blank)))) return image;
  return writeFiles(blank, allFiles(image).map(({ path }) => ({ path, bytes: readFile(image, path)! })));
}

// Writes files, one after another, as writeFile does: a new image.
export function writeFiles(image: Uint8Array, files: { path: string; bytes: Uint8Array }[]): Uint8Array {
  const { dataAt, clusterBytes, clusters } = layout(image);
  if (image.length >= dataAt + clusters * clusterBytes) {
    const img = image.slice();
    for (const f of files) put(img, f.path, f.bytes);
    return img;
  }
  // Room for every cluster that the files can take: their own, and at most one for each directory that a path names and
  // one more for each clusterful of entries.
  const dirs = new Set(files.flatMap((f) => f.path.toUpperCase().split('/').slice(0, -1).map((_, k, names) => names.slice(0, k + 1).join('/'))));
  const most = files.reduce((n, f) => n + Math.ceil(f.bytes.length / clusterBytes), 2 * dirs.size + Math.ceil(((files.length + dirs.size) * 32) / clusterBytes));
  const img = new Uint8Array(dataAt + Math.min(clusters, usedClusters(image) + most) * clusterBytes);
  img.set(image);
  for (const f of files) put(img, f.path, f.bytes);
  return img.slice(0, dataAt + usedClusters(img) * clusterBytes);
}

// The clusters of the volume up to the last in use.
function usedClusters(img: Uint8Array): number {
  const v = layout(img);
  let c = v.clusters + 1;
  while (c >= 2 && getFat(img, v, c) === 0) c--;
  return c - 1;
}

// Writes a file into `img` itself.
function put(img: Uint8Array, path: string, data: Uint8Array): void {
  const v = layout(img);
  const { dataAt, clusterBytes } = v;
  const names = path.split('/');
  const name = names.at(-1)!;
  const want = name83(name);
  let dir = 0;
  for (const d of names.slice(0, -1)) dir = subdirectory(img, dir, d);
  let slot = -1;
  for (const at of entries(img, dir)) {
    const same = want.every((ch, k) => img[at + k] === ch) && img[at] !== 0xE5;
    if (same) {
      if ((img[at + 11] & 0x10) !== 0) throw new Error(`${path} is a directory`);
      // Free the old file's clusters.
      let c = img[at + 26] | (img[at + 27] << 8);
      while (c >= 2 && c < v.end) {
        const next = getFat(img, v, c);
        setFat(img, v, c, 0);
        c = next;
      }
      slot = at;
      break;
    }
    if (slot < 0 && (img[at] === 0 || img[at] === 0xE5)) slot = at;
  }
  if (slot < 0) slot = freeEntry(img, dir, path);
  const chain = allocate(img, Math.ceil(data.length / clusterBytes), `${path} (${data.length} bytes)`);
  chain.forEach((c, k) => {
    const block = new Uint8Array(clusterBytes);
    block.set(data.subarray(k * clusterBytes, (k + 1) * clusterBytes));
    img.set(block, dataAt + (c - 2) * clusterBytes);
  });
  img.set(entry(want, 0x20, chain[0] ?? 0, data.length), slot);
}

// The formats of the floppy disks that DOS formats, by their size in bytes: sectors per cluster, root directory
// entries, media descriptor, sectors per FAT, sectors per track, heads.
const FLOPPIES: Record<number, [number, number, number, number, number, number]> = {
  368640: [2, 112, 0xFD, 2, 9, 2], // 360 KB, 5¼-inch
  737280: [2, 112, 0xF9, 3, 9, 2], // 720 KB, 3½-inch
  1228800: [1, 224, 0xF9, 7, 15, 2], // 1.2 MB, 5¼-inch
  1474560: [1, 224, 0xF0, 9, 18, 2], // 1.44 MB, 3½-inch
};

// A blank formatted floppy disk of `bytes` bytes (one of FLOPPIES' sizes), which does not boot.
export function blankFloppy(bytes: number): Uint8Array {
  const f = FLOPPIES[bytes];
  if (!f) throw new Error(`no floppy disk format holds ${bytes} bytes; those known hold ${Object.keys(FLOPPIES).join(', ')}`);
  const [spc, root, media, spf, spt, heads] = f;
  const sectors = bytes / 512;
  const img = new Uint8Array(bytes);
  const boot = [0xEB, 0x3C, 0x90, ...'UGM 1.0 '.split('').map((c) => c.charCodeAt(0)),
    0x00, 0x02, spc, 1, 0, 2, root & 255, root >> 8, sectors & 255, sectors >> 8, media, spf, 0, spt, 0, heads, 0];
  img.set(boot, 0);
  img[0x3E] = 0xCD; // INT 18h: no system on this disk
  img[0x3F] = 0x18;
  img[510] = 0x55;
  img[511] = 0xAA;
  for (let k = 0; k < 2; k++) img.set([media, 0xFF, 0xFF], (1 + k * spf) * 512);
  return img;
}

// A blank formatted 720 KB disk (80 cylinders, 2 heads, 9 sectors), which does not boot.
export const blank720k = (): Uint8Array => blankFloppy(737280);

// The hard disks of the machines that UGM describes, by their size in bytes: cylinders, heads, sectors per track.
const HARD_DISKS: Record<number, [number, number, number]> = {
  10653696: [306, 4, 17], // the disk that AGI (machines/agi) reads a game's folder from
  21411840: [615, 4, 17], // the ATA disk of the IBM PC XT's ATA card (machines/ibmpc)
  528482304: [1024, 16, 63], // the ATA disk of the PC AT's IDE card (machines/dos-pc)
};

// The code of the master boot record of a blank hard disk: the disk holds no system, so it starts the one in drive A.
// Run at 0:7C00h, it moves itself to 0:0600h, reads drive A's first sector to 0:7C00h through INT 13h (five tries,
// with a reset of the drive after a failure) and runs it with DL = 0, as a BIOS starts a floppy disk; when drive A
// cannot be read, it calls INT 18h, the BIOS's answer to a disk without a system. Its source is in test/fat.test.ts,
// written with the assembler of checks/asm86.ts, which makes these bytes.
export const BOOT_DRIVE_A = [
  0xFA, 0x31, 0xC0, 0x8E, 0xD0, 0xBC, 0x00, 0x7C, 0x8E, 0xD8, 0x8E, 0xC0, 0xFB, 0xFC, 0xBE, 0x00, 0x7C, 0xBF, 0x00, 0x06,
  0xB9, 0x00, 0x01, 0xF3, 0xA5, 0xEA, 0x1E, 0x06, 0x00, 0x00, 0xBD, 0x05, 0x00, 0xB8, 0x01, 0x02, 0xBB, 0x00, 0x7C, 0xB9,
  0x01, 0x00, 0x31, 0xD2, 0xCD, 0x13, 0x73, 0x09, 0x31, 0xC0, 0xCD, 0x13, 0x4D, 0x75, 0xEA, 0xCD, 0x18, 0xEA, 0x00, 0x7C,
  0x00, 0x00,
];

// The code of the master boot record of a hard disk whose volume holds a system (withBootSector): run at 0:7C00h, it
// moves itself to 0:0600h, finds the active entry of the partition table, reads that partition's first sector to
// 0:7C00h through INT 13h by the entry's CHS address and runs it with DL = 80h, as a BIOS starts a hard disk's system;
// with no active entry, or a read that fails, it calls INT 18h. Its source is in test/fat.test.ts, written with the
// assembler of checks/asm86.ts, which makes these bytes.
export const BOOT_ACTIVE = [
  0xFA, 0x31, 0xC0, 0x8E, 0xD0, 0xBC, 0x00, 0x7C, 0x8E, 0xD8, 0x8E, 0xC0, 0xFB, 0xFC, 0xBE, 0x00, 0x7C, 0xBF, 0x00, 0x06,
  0xB9, 0x00, 0x01, 0xF3, 0xA5, 0xEA, 0x1E, 0x06, 0x00, 0x00, 0xBE, 0xBE, 0x07, 0xB9, 0x04, 0x00, 0x80, 0x3C, 0x80, 0x74,
  0x07, 0x83, 0xC6, 0x10, 0xE2, 0xF6, 0xCD, 0x18, 0x8B, 0x14, 0x8B, 0x4C, 0x02, 0xB2, 0x80, 0xBB, 0x00, 0x7C, 0xB8, 0x01,
  0x02, 0xCD, 0x13, 0x72, 0x05, 0xEA, 0x00, 0x7C, 0x00, 0x00, 0xCD, 0x18,
];

// The disk `image` with the code of `sector`, a FAT12 or FAT16 volume's boot sector that starts a system, in its
// volume's boot sector: the sector's jump (bytes 0-2) and its code and signature (bytes 62-511), around the volume's
// own OEM name and BIOS parameter blocks (bytes 3-61), so that the code reads this volume as its BIOS parameter block
// gives it. On a hard disk, the master boot record's code becomes BOOT_ACTIVE, which starts the active partition's
// boot sector. A new image. Throws when `sector` is not a boot sector of 512 bytes with the signature 55h AAh at its
// end, or when the file system its extended BIOS parameter block names (bytes 54-61, "FAT12   " or "FAT16   ") is not
// the volume's.
export function withBootSector(image: Uint8Array, sector: Uint8Array): Uint8Array {
  if (sector.length !== 512 || sector[510] !== 0x55 || sector[511] !== 0xAA) throw new Error('the boot sector is not 512 bytes ending in 55h AAh');
  const v = layout(image);
  const kind = (s: Uint8Array) => String.fromCharCode(...s.subarray(54, 62));
  const needed = v.fat16 ? 'FAT16   ' : 'FAT12   ';
  if (kind(sector) !== needed) throw new Error(`the boot sector's code is for "${kind(sector).trim()}", and the volume is ${needed.trim()}`);
  const img = image.slice();
  const at = volumeStart(img);
  img.set(sector.subarray(0, 3), at);
  img.set(sector.subarray(62, 512), at + 62);
  if (at > 0) {
    img.fill(0, 0, 446);
    img.set(BOOT_ACTIVE, 0);
  }
  return img;
}

// The sectors per cluster of a FAT16 volume of `sectors` sectors, from the table of Microsoft's FAT specification
// (DskTableFAT16), which is what DOS's FORMAT gives; 0 below 8401 sectors, where a volume is FAT12.
function fat16Cluster(sectors: number): number {
  for (const [most, spc] of [[8400, 0], [32680, 2], [262144, 4], [524288, 8], [1048576, 16], [2097152, 32], [4194304, 64]]) if (sectors <= most) return spc;
  throw new Error(`a FAT16 volume holds at most 4194304 sectors; this one has ${sectors}`);
}

// A CHS address as a partition table holds it: head; sector (bits 5..0) with cylinder bits 9..8 (bits 7..6);
// cylinder bits 7..0.
function chs(lba: number, heads: number, spt: number): number[] {
  const c = Math.min(1023, Math.floor(lba / (heads * spt)));
  const h = Math.floor(lba / spt) % heads;
  const s = (lba % spt) + 1;
  return [h, s | ((c >> 8) << 6), c & 255];
}

// A blank hard disk of `bytes` bytes (one of HARD_DISKS' sizes): a master boot record that starts drive A
// (BOOT_DRIVE_A), and one active primary partition from the second track to the end of the disk, formatted FAT16
// as DOS's FDISK and FORMAT make it (type 04h below 65536 sectors, else 06h; 512 root directory entries; media
// descriptor F8h), whose boot sector holds no system. The image ends where the volume's first cluster begins.
export function blankHardDisk(bytes: number): Uint8Array {
  const g = HARD_DISKS[bytes];
  if (!g) throw new Error(`no hard disk of the machines described holds ${bytes} bytes; those known hold ${Object.keys(HARD_DISKS).join(', ')}`);
  const [, heads, spt] = g;
  const start = spt;
  const sectors = bytes / 512 - start;
  const spc = fat16Cluster(sectors);
  if (spc === 0) throw new Error(`a hard disk of ${bytes} bytes is too small for FAT16`);
  const root = 512;
  const rootSectors = (root * 32) / 512;
  let spf = 1;
  while (Math.ceil((Math.floor((sectors - 1 - rootSectors - 2 * spf) / spc) + 2) * 2 / 512) > spf) spf++;
  const img = new Uint8Array((start + 1 + 2 * spf + rootSectors) * 512);
  // The master boot record.
  img.set(BOOT_DRIVE_A, 0);
  const entry = [0x80, ...chs(start, heads, spt), sectors < 65536 ? 0x04 : 0x06, ...chs(start + sectors - 1, heads, spt)];
  img.set(entry, 446);
  new DataView(img.buffer).setUint32(446 + 8, start, true);
  new DataView(img.buffer).setUint32(446 + 12, sectors, true);
  img[510] = 0x55;
  img[511] = 0xAA;
  // The partition's boot sector, with the extended BIOS parameter block.
  const at = start * 512;
  const v = new DataView(img.buffer, at, 512);
  img.set([0xEB, 0x3C, 0x90, ...'UGM 1.0 '.split('').map((c) => c.charCodeAt(0))], at);
  v.setUint16(11, 512, true);
  img[at + 13] = spc;
  v.setUint16(14, 1, true);
  img[at + 16] = 2;
  v.setUint16(17, root, true);
  v.setUint16(19, sectors < 65536 ? sectors : 0, true);
  img[at + 21] = 0xF8;
  v.setUint16(22, spf, true);
  v.setUint16(24, spt, true);
  v.setUint16(26, heads, true);
  v.setUint32(28, start, true);
  v.setUint32(32, sectors < 65536 ? 0 : sectors, true);
  img[at + 36] = 0x80;
  img[at + 38] = 0x29;
  img.set([...'NO NAME    FAT16   '].map((c) => c.charCodeAt(0)), at + 43);
  img[at + 0x3E] = 0xCD; // INT 18h: no system on this volume
  img[at + 0x3F] = 0x18;
  img[at + 510] = 0x55;
  img[at + 511] = 0xAA;
  for (let k = 0; k < 2; k++) img.set([0xF8, 0xFF, 0xFF, 0xFF], at + (1 + k * spf) * 512);
  return img;
}

// The image of the largest blank formatted disk that a storage of `bytes` bytes holds: a floppy disk of one of FLOPPIES' sizes, or
// a hard disk of one of HARD_DISKS' sizes.
export function blankDisk(bytes: number): Uint8Array {
  const size = Math.max(...[FLOPPIES, HARD_DISKS].flatMap((d) => Object.keys(d).map(Number)).filter((n) => n <= bytes));
  if (FLOPPIES[size]) return blankFloppy(size);
  if (HARD_DISKS[size]) return blankHardDisk(size);
  throw new Error(`no disk format holds ${bytes} bytes or fewer; the floppy disks known hold ${Object.keys(FLOPPIES).join(', ')}, the hard disks ${Object.keys(HARD_DISKS).join(', ')}`);
}
