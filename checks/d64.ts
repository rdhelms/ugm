// D64 disk images, as UGM's checks make them: 35 tracks of 683 sectors in all, with the BAM and the directory on track
// 18 as the 1541's DOS lays them out ("Inside Commodore DOS", Immers and Neufeld, 1984, chapter 4; the D64 format as
// VICE's manual documents it). The files are written as closed PRG files, each block's first two bytes the next
// block's track and sector (track 0 and the index of the block's last byte for the last), from track 1 on, skipping
// track 18, ten sectors apart within a track. This module is UGM's own work (MIT OR Apache-2.0).

export const SECTORS = [0, ...Array.from({ length: 35 }, (_, i) => (i < 17 ? 21 : i < 24 ? 19 : i < 30 ? 18 : 17))];
export const D64_BYTES = 683 * 256;

export function offsetOf(track: number, sector: number): number {
  let n = 0;
  for (let t = 1; t < track; t++) n += SECTORS[t];
  return (n + sector) * 256;
}

const pad = (s: string, n: number): number[] => [...s].map((c) => c.charCodeAt(0)).concat(new Array(Math.max(0, n - s.length)).fill(0xa0)).slice(0, n);

// A disk named `name` with ID `id` (two characters) holding `files`, each its name and its bytes (a .prg's bytes,
// its load address first).
export function d64(name: string, id: string, files: { name: string; bytes: Uint8Array }[]): Uint8Array {
  const disk = new Uint8Array(D64_BYTES);
  const used = SECTORS.map((n) => new Array<boolean>(n).fill(false));
  used[18][0] = true;
  used[18][1] = true;
  const entries: { name: string; track: number; sector: number; blocks: number }[] = [];
  let track = 1;
  let sector = 0;
  const next = (): [number, number] => {
    for (;;) {
      if (track === 18) { track = 19; sector = 0; }
      if (track > 35) throw new Error('the disk is full');
      for (let k = 0; k < SECTORS[track]; k++) {
        const s = (sector + k) % SECTORS[track];
        if (!used[track][s]) { used[track][s] = true; sector = (s + 10) % SECTORS[track]; return [track, s]; }
      }
      track++;
      sector = 0;
    }
  };
  for (const f of files) {
    const blocks = Math.max(1, Math.ceil(f.bytes.length / 254));
    const places = Array.from({ length: blocks }, () => next());
    places.forEach(([t, s], i) => {
      const at = offsetOf(t, s);
      const part = f.bytes.subarray(i * 254, i * 254 + 254);
      if (i + 1 < blocks) { disk[at] = places[i + 1][0]; disk[at + 1] = places[i + 1][1]; } else { disk[at] = 0; disk[at + 1] = part.length + 1; }
      disk.set(part, at + 2);
    });
    entries.push({ name: f.name, track: places[0][0], sector: places[0][1], blocks });
  }
  if (entries.length > 8) throw new Error('these disks hold at most 8 files, in one directory block');
  // The directory: track 18, sector 1.
  const dir = offsetOf(18, 1);
  disk[dir] = 0;
  disk[dir + 1] = 0xff;
  entries.forEach((e, i) => {
    const at = dir + 32 * i;
    disk[at + 2] = 0x82; // a closed PRG file
    disk[at + 3] = e.track;
    disk[at + 4] = e.sector;
    disk.set(pad(e.name, 16), at + 5);
    disk[at + 30] = e.blocks & 0xff;
    disk[at + 31] = e.blocks >> 8;
  });
  // The BAM: track 18, sector 0.
  const bam = offsetOf(18, 0);
  disk.set([18, 1, 0x41, 0], bam);
  for (let t = 1; t <= 35; t++) {
    let bits = 0;
    let free = 0;
    for (let s = 0; s < SECTORS[t]; s++) if (!used[t][s]) { bits |= 1 << s; free++; }
    disk.set([free, bits & 0xff, (bits >> 8) & 0xff, (bits >> 16) & 0xff], bam + 4 * t);
  }
  disk.set(pad(name, 16), bam + 0x90);
  disk.set([0xa0, 0xa0, id.charCodeAt(0), id.charCodeAt(1), 0xa0, 0x32, 0x41, 0xa0, 0xa0, 0xa0, 0xa0], bam + 0xa0);
  return disk;
}

// The bytes of the file named `name` on `disk` (a D64 image): its blocks along the chain of links from the directory
// entry that names it, as the 1541's DOS reads them; null when the directory names no such file.
export function fileOf(disk: Uint8Array, name: string): Uint8Array | null {
  const wanted = pad(name, 16);
  for (let [t, s] = [18, 1]; t !== 0;) {
    const at = offsetOf(t, s);
    for (let e = 0; e < 8; e++) {
      const p = at + 32 * e;
      if (disk[p + 2] === 0 || !wanted.every((c, k) => disk[p + 5 + k] === c)) continue;
      const out: number[] = [];
      for (let [ft, fs] = [disk[p + 3], disk[p + 4]]; ft !== 0;) {
        const b = offsetOf(ft, fs);
        out.push(...disk.subarray(b + 2, disk[b] === 0 ? b + disk[b + 1] + 1 : b + 256));
        [ft, fs] = [disk[b], disk[b + 1]];
      }
      return Uint8Array.from(out);
    }
    [t, s] = [disk[at], disk[at + 1]];
  }
  return null;
}
