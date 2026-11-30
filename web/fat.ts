// FAT12 disk images, as DOS writes them on floppy disks: making a blank formatted disk, and reading and writing the
// files of its directories. The page uses it to put a person's files on a disk for a machine to read
// (web/setup.ts), and checks use it the same way.
//
// Only what FAT12 floppy disks of up to 1.44 MB use: 512-byte sectors, two copies of the FAT, a root directory of a
// fixed size, subdirectories in clusters, and names of 8 + 3 characters. A path names directories and a file with
// "/" between them, such as "SOUNDS/DRUM.SND". Entries are written with no date or time (0).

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

export function bpbOf(img: Uint8Array): Bpb {
  const v = new DataView(img.buffer, img.byteOffset, img.byteLength);
  return {
    bytesPerSector: v.getUint16(11, true), sectorsPerCluster: img[13], reserved: v.getUint16(14, true), fats: img[16],
    rootEntries: v.getUint16(17, true), totalSectors: v.getUint16(19, true), media: img[21], sectorsPerFat: v.getUint16(22, true),
    sectorsPerTrack: v.getUint16(24, true), heads: v.getUint16(26, true),
  };
}

function layout(b: Bpb) {
  const fatAt = b.reserved * b.bytesPerSector;
  const rootAt = (b.reserved + b.fats * b.sectorsPerFat) * b.bytesPerSector;
  const dataAt = rootAt + b.rootEntries * 32;
  const clusterBytes = b.sectorsPerCluster * b.bytesPerSector;
  const clusters = Math.floor((b.totalSectors * b.bytesPerSector - dataAt) / clusterBytes);
  return { fatAt, rootAt, dataAt, clusterBytes, clusters };
}

function getFat(img: Uint8Array, fatAt: number, c: number): number {
  const at = fatAt + Math.floor((c * 3) / 2);
  const v = img[at] | (img[at + 1] << 8);
  return c & 1 ? v >> 4 : v & 0xFFF;
}

function setFat(img: Uint8Array, b: Bpb, c: number, value: number): void {
  for (let f = 0; f < b.fats; f++) {
    const at = (b.reserved + f * b.sectorsPerFat) * b.bytesPerSector + Math.floor((c * 3) / 2);
    const v = img[at] | (img[at + 1] << 8);
    const w = c & 1 ? (v & 0x000F) | (value << 4) : (v & 0xF000) | value;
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
  const b = bpbOf(img);
  const { fatAt, rootAt, dataAt, clusterBytes } = layout(b);
  if (dir === 0) return Array.from({ length: b.rootEntries }, (_, i) => rootAt + i * 32);
  const out: number[] = [];
  for (let c = dir; c >= 2 && c < 0xFF8; c = getFat(img, fatAt, c)) {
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
  const b = bpbOf(img);
  const { fatAt, dataAt, clusterBytes } = layout(b);
  const names = path.split('/');
  const dir = dirOf(img, names.slice(0, -1));
  const f = dir === null ? undefined : list(img, dir).find((x) => x.name === names.at(-1)!.toUpperCase() && (x.attr & 0x10) === 0);
  if (!f) return null;
  const out = new Uint8Array(f.size);
  let c = f.cluster;
  for (let at = 0; at < f.size; at += clusterBytes) {
    out.set(img.subarray(dataAt + (c - 2) * clusterBytes, dataAt + (c - 2) * clusterBytes + Math.min(clusterBytes, f.size - at)), at);
    c = getFat(img, fatAt, c);
  }
  return out;
}

// The first `need` free clusters, in order, marked in the FAT as one chain; the error names `what` when they are
// not there.
function allocate(img: Uint8Array, need: number, what: string): number[] {
  const b = bpbOf(img);
  const { fatAt, clusters } = layout(b);
  const chain: number[] = [];
  for (let c = 2; c < clusters + 2 && chain.length < need; c++) if (getFat(img, fatAt, c) === 0) chain.push(c);
  if (chain.length < need) throw new Error(`the disk has no room for ${what}`);
  chain.forEach((c, k) => setFat(img, b, c, k + 1 < chain.length ? chain[k + 1] : 0xFFF));
  return chain;
}

// A free entry of a directory, or of a cluster added to it; the root directory cannot grow.
function freeEntry(img: Uint8Array, dir: number, what: string): number {
  const all = entries(img, dir);
  const free = all.find((at) => img[at] === 0 || img[at] === 0xE5);
  if (free !== undefined) return free;
  if (dir === 0) throw new Error('the root directory is full');
  const b = bpbOf(img);
  const { fatAt, dataAt, clusterBytes } = layout(b);
  const [c] = allocate(img, 1, what);
  let last = dir;
  while (getFat(img, fatAt, last) < 0xFF8) last = getFat(img, fatAt, last);
  setFat(img, b, last, c);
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
  const { dataAt, clusterBytes } = layout(bpbOf(img));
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
  const img = image.slice();
  const b = bpbOf(img);
  const { fatAt, dataAt, clusterBytes } = layout(b);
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
      while (c >= 2 && c < 0xFF8) {
        const next = getFat(img, fatAt, c);
        setFat(img, b, c, 0);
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
  return img;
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
