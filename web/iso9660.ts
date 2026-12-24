// Finding a file of an ISO 9660 CD-ROM by its path: for the build, which takes a file that UGM may serve out of a published disc image
// (setup.ts, "served"), and for the rules by which a disc is known ("disc_holds"). Only what such discs use: the primary volume descriptor, directory
// records, and file identifiers with their ";1" version; names compare without letter case, as ISO 9660 names are
// upper case.

const SECTOR = 2048;

// Where the file at `path` ("/" between names, e.g. "/PACKAGES/BASE/KERNEL.ZIP") lies on the disc whose sectors `read` gives, each
// its 2,048 bytes of data: its first sector and its length. Throws when there is none.
export function isoPlace(read: (sector: number) => Uint8Array, path: string): { sector: number; bytes: number } {
  const text = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));
  // A directory record: its extent's first sector and length, its flags, and its identifier.
  const record = (b: Uint8Array, at: number) => {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    return { length: b[at], sector: v.getUint32(at + 2, true), bytes: v.getUint32(at + 10, true), directory: (b[at + 25] & 2) !== 0, name: text(b, at + 33, b[at + 32]) };
  };
  const pvd = read(16);
  if (pvd.length < SECTOR || pvd[0] !== 1 || text(pvd, 1, 5) !== 'CD001') throw new Error('not an ISO 9660 image');
  let dir = record(pvd, 156);
  const names = path.split('/').filter((n) => n !== '');
  for (const [i, want] of names.entries()) {
    let found: ReturnType<typeof record> | null = null;
    for (let n = 0; n * SECTOR < dir.bytes && !found; n++) {
      const b = read(dir.sector + n);
      if (b.length < SECTOR) throw new Error('the image ends within a directory');
      for (let at = 0; at < SECTOR && b[at] !== 0 && !found; at += b[at]) { // records do not cross sectors
        if (at + b[at] > SECTOR) throw new Error('a directory record crosses sectors');
        const r = record(b, at);
        if (r.name.replace(/;\d+$/, '').replace(/\.$/, '').toUpperCase() === want.toUpperCase()) found = r;
      }
    }
    if (!found || found.directory !== (i < names.length - 1)) throw new Error(`the image holds no ${path}`);
    dir = found;
  }
  return { sector: dir.sector, bytes: dir.bytes };
}

// The bytes of the file at `path`.
export function isoFile(image: Uint8Array, path: string): Uint8Array {
  const { sector, bytes } = isoPlace((n) => image.subarray(n * SECTOR, (n + 1) * SECTOR), path);
  return image.slice(sector * SECTOR, sector * SECTOR + bytes);
}
