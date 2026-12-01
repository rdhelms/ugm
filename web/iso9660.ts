// Reading one file of an ISO 9660 CD-ROM image by its path, as the build does to take a file that UGM may serve out
// of a published disc image (setup.ts, "served"). Only what such images use: the primary volume descriptor, directory
// records, and file identifiers with their ";1" version; names compare without letter case, as ISO 9660 names are
// upper case.

const SECTOR = 2048;

// The bytes of the file at `path` ("/" between names, e.g. "/PACKAGES/BASE/KERNEL.ZIP"); throws when there is none.
export function isoFile(image: Uint8Array, path: string): Uint8Array {
  const v = new DataView(image.buffer, image.byteOffset, image.byteLength);
  const text = (at: number, n: number) => String.fromCharCode(...image.subarray(at, at + n));
  const pvd = 16 * SECTOR;
  if (image.length < pvd + SECTOR || image[pvd] !== 1 || text(pvd + 1, 5) !== 'CD001') throw new Error('not an ISO 9660 image');
  // A directory record: its extent's first sector and length, its flags, and its identifier.
  const record = (at: number) => ({
    length: image[at],
    sector: v.getUint32(at + 2, true),
    bytes: v.getUint32(at + 10, true),
    directory: (image[at + 25] & 2) !== 0,
    name: text(at + 33, image[at + 32]),
  });
  let dir = record(pvd + 156);
  const names = path.split('/').filter((n) => n !== '');
  for (const [i, want] of names.entries()) {
    let found: ReturnType<typeof record> | null = null;
    for (let at = dir.sector * SECTOR, end = at + dir.bytes; at < end && !found;) {
      const r = record(at);
      if (r.length === 0) { at = (Math.floor(at / SECTOR) + 1) * SECTOR; continue; } // records do not cross sectors
      if (r.name.replace(/;\d+$/, '').replace(/\.$/, '').toUpperCase() === want.toUpperCase()) found = r;
      at += r.length;
    }
    if (!found || found.directory !== (i < names.length - 1)) throw new Error(`the image holds no ${path}`);
    dir = found;
  }
  return image.slice(dir.sector * SECTOR, dir.sector * SECTOR + dir.bytes);
}
