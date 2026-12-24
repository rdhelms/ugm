// The files of an Atari ST's 3.5-inch disk of 720 KiB (a .ST file: its sectors' bytes), in GEMDOS's file system, a FAT of
// 12-bit entries: a disk that holds given files, and the content of a file of a disk. The layout is the one that the
// disk's own first sector gives: 80 cylinders, 2 sides, 9 sectors of 512 bytes, clusters of 1024 bytes.

const BYTES = 737280;
const FAT = 512; // two of 3 sectors
const ROOT = 3584; // 7 sectors
const DATA = 7168;
const CLUSTER = 1024;

const entryName = (name: string): string => {
  const [base, extension = ''] = name.split('.');
  return base.padEnd(8).slice(0, 8) + extension.padEnd(3).slice(0, 3);
};

// A disk with files in its root directory, or, for names that begin with "AUTO/", in the folder whose programs the
// computer runs as it starts.
export function diskWith(files: Record<string, Uint8Array>): Uint8Array {
  const disk = new Uint8Array(BYTES);
  const view = new DataView(disk.buffer);
  disk.set([0xe9, 0, 0]);
  for (const [at, value] of [[11, 512], [14, 1], [17, 112], [19, 1440], [22, 3], [24, 9], [26, 2]]) view.setUint16(at, value, true);
  disk[13] = 2;
  disk[16] = 2;
  disk[21] = 0xf9;
  const chain = [0xff9, 0xfff];
  const store = (bytes: Uint8Array): number => {
    const first = chain.length;
    disk.set(bytes, DATA + (first - 2) * CLUSTER);
    const clusters = Math.max(1, Math.ceil(bytes.length / CLUSTER));
    for (let k = 1; k < clusters; k++) chain.push(first + k);
    chain.push(0xfff);
    return first;
  };
  const directory = (entries: [name: string, attributes: number, first: number, length: number][]): Uint8Array => {
    const out = new Uint8Array(32 * entries.length);
    entries.forEach(([name, attributes, first, length], k) => {
      out.set(new TextEncoder().encode(entryName(name)), 32 * k);
      out[32 * k + 11] = attributes;
      new DataView(out.buffer).setUint16(32 * k + 26, first, true);
      new DataView(out.buffer).setUint32(32 * k + 28, length, true);
    });
    return out;
  };
  const entries = (folder: string): Parameters<typeof directory>[0] => Object.entries(files)
    .filter(([name]) => name.includes('/') === (folder !== '') && name.startsWith(folder))
    .map(([name, bytes]) => [name.slice(folder.length), 0, store(bytes), bytes.length]);
  const auto = entries('AUTO/');
  const root = entries('');
  if (auto.length > 0) root.push(['AUTO', 0x10, store(directory(auto)), 0]);
  disk.set(directory(root), ROOT);
  chain.forEach((next, k) => {
    for (const fat of [FAT, FAT + 1536]) {
      const at = fat + ((k * 3) >> 1);
      if (k & 1) {
        disk[at] |= (next << 4) & 0xf0;
        disk[at + 1] = next >> 4;
      } else {
        disk[at] = next & 0xff;
        disk[at + 1] |= next >> 8;
      }
    }
  });
  return disk;
}

// The content of a file in the root directory, or null when the disk has none of that name.
export function fileOf(disk: Uint8Array, name: string): Uint8Array | null {
  const view = new DataView(disk.buffer, disk.byteOffset, disk.byteLength);
  for (let entry = ROOT; entry < DATA; entry += 32) {
    if (new TextDecoder('latin1').decode(disk.subarray(entry, entry + 11)) !== entryName(name)) continue;
    const out = new Uint8Array(view.getUint32(entry + 28, true));
    let cluster = view.getUint16(entry + 26, true);
    for (let at = 0; at < out.length; at += CLUSTER) {
      if (cluster < 2 || cluster >= 0xff0) return null;
      const from = DATA + (cluster - 2) * CLUSTER;
      out.set(disk.subarray(from, from + Math.min(CLUSTER, out.length - at)), at);
      const next = view.getUint16(FAT + ((cluster * 3) >> 1), true);
      cluster = cluster & 1 ? next >> 4 : next & 0xfff;
    }
    return out;
  }
  return null;
}
