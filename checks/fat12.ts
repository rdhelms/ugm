// FAT12 disk images, as DOS writes them on floppy disks: reading and replacing the files of the root directory, and
// making a blank formatted disk. For checks and hosts that put a person's files on a disk for a machine to read.
//
// Only what FAT12 floppy disks of up to 1.44 MB use: 512-byte sectors, two copies of the FAT, a root directory of a
// fixed size, and names of 8 + 3 characters. Subdirectories are left as they are; files go in the root directory.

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

// A name such as "kq1.com" as the 11 bytes of a directory entry.
function name83(name: string): number[] {
  const [base, ext = ''] = name.toUpperCase().split('.');
  if (base.length === 0 || base.length > 8 || ext.length > 3 || !/^[A-Z0-9_$~!#%&'(){}@^`-]*$/.test(base + ext)) {
    throw new Error(`"${name}" is not a DOS file name of 8 + 3 characters`);
  }
  return [...base.padEnd(8), ...ext.padEnd(3)].map((ch) => ch.charCodeAt(0));
}

// The files of the root directory: name, attributes, first cluster and size.
export function rootFiles(img: Uint8Array): { name: string; attr: number; cluster: number; size: number }[] {
  const b = bpbOf(img);
  const { rootAt } = layout(b);
  const out = [];
  for (let i = 0; i < b.rootEntries; i++) {
    const e = img.subarray(rootAt + i * 32, rootAt + i * 32 + 32);
    if (e[0] === 0) break;
    if (e[0] === 0xE5 || e[11] === 0x0F || (e[11] & 0x08) !== 0) continue;
    const text = (from: number, to: number) => String.fromCharCode(...e.subarray(from, to)).trim();
    const ext = text(8, 11);
    out.push({ name: ext ? `${text(0, 8)}.${ext}` : text(0, 8), attr: e[11], cluster: e[26] | (e[27] << 8), size: e[28] | (e[29] << 8) | (e[30] << 16) | (e[31] << 24) });
  }
  return out;
}

export function readFile(img: Uint8Array, name: string): Uint8Array | null {
  const b = bpbOf(img);
  const { fatAt, dataAt, clusterBytes } = layout(b);
  const f = rootFiles(img).find((x) => x.name === name.toUpperCase());
  if (!f) return null;
  const out = new Uint8Array(f.size);
  let c = f.cluster;
  for (let at = 0; at < f.size; at += clusterBytes) {
    out.set(img.subarray(dataAt + (c - 2) * clusterBytes, dataAt + (c - 2) * clusterBytes + Math.min(clusterBytes, f.size - at)), at);
    c = getFat(img, fatAt, c);
  }
  return out;
}

// Writes a file into the root directory, in place of a file of the same name: a new image.
export function writeFile(image: Uint8Array, name: string, data: Uint8Array): Uint8Array {
  const img = image.slice();
  const b = bpbOf(img);
  const { fatAt, rootAt, dataAt, clusterBytes, clusters } = layout(b);
  const want = name83(name);
  let slot = -1;
  for (let i = 0; i < b.rootEntries; i++) {
    const at = rootAt + i * 32;
    const same = want.every((ch, k) => img[at + k] === ch) && img[at] !== 0xE5;
    if (same) {
      // Free the old file's clusters.
      let c = img[at + 26] | (img[at + 27] << 8);
      while (c >= 2 && c < 0xFF8) {
        const next = getFat(img, fatAt, c);
        setFat(img, b, c, 0);
        c = next;
      }
      slot = i;
      break;
    }
    if (slot < 0 && (img[at] === 0 || img[at] === 0xE5)) slot = i;
  }
  if (slot < 0) throw new Error('the root directory is full');
  const need = Math.ceil(data.length / clusterBytes);
  const chain: number[] = [];
  for (let c = 2; c < clusters + 2 && chain.length < need; c++) if (getFat(img, fatAt, c) === 0) chain.push(c);
  if (chain.length < need) throw new Error(`the disk has no room for ${name} (${data.length} bytes)`);
  chain.forEach((c, k) => {
    setFat(img, b, c, k + 1 < chain.length ? chain[k + 1] : 0xFFF);
    const from = k * clusterBytes;
    const block = new Uint8Array(clusterBytes);
    block.set(data.subarray(from, from + clusterBytes));
    img.set(block, dataAt + (c - 2) * clusterBytes);
  });
  const at = rootAt + slot * 32;
  const entry = new Uint8Array(32);
  entry.set(want, 0);
  entry[11] = 0x20;
  const first = chain[0] ?? 0;
  entry[26] = first & 255;
  entry[27] = first >> 8;
  [0, 8, 16, 24].forEach((s, k) => { entry[28 + k] = (data.length >> s) & 255; });
  img.set(entry, at);
  return img;
}

// A blank formatted 720 KB disk (80 cylinders, 2 heads, 9 sectors), which does not boot.
export function blank720k(): Uint8Array {
  const img = new Uint8Array(737280);
  const boot = [0xEB, 0x3C, 0x90, ...'UGM 1.0 '.split('').map((c) => c.charCodeAt(0)),
    0x00, 0x02, 2, 1, 0, 2, 112, 0, 0xA0, 0x05, 0xF9, 3, 0, 9, 0, 2, 0];
  img.set(boot, 0);
  img[0x3E] = 0xCD; // INT 18h: no system on this disk
  img[0x3F] = 0x18;
  img[510] = 0x55;
  img[511] = 0xAA;
  for (const fat of [1, 4]) img.set([0xF9, 0xFF, 0xFF], fat * 512);
  return img;
}
