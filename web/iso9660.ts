// Finding a file of an ISO 9660 CD-ROM by its path: for the build, which takes a file that UGM may serve out of a published disc image
// (setup.ts, "served"), and for the rules by which a disc is known ("disc_holds"); and listing the files of one. Only what such discs use: the primary volume descriptor, directory
// records, and file identifiers with their ";1" version; names compare without letter case, as ISO 9660 names are
// upper case.

const SECTOR = 2048;

// A directory record: its extent's first sector and length, its flags, and its identifier without the version.
type Entry = { sector: number; bytes: number; directory: boolean; name: string };
const text = (b: Uint8Array, at: number, n: number): string => String.fromCharCode(...b.subarray(at, at + n));
function record(b: Uint8Array, at: number): Entry {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return { sector: v.getUint32(at + 2, true), bytes: v.getUint32(at + 10, true), directory: (b[at + 25] & 2) !== 0, name: text(b, at + 33, b[at + 32]).replace(/;\d+$/, '').replace(/\.$/, '') };
}

// The record of the root directory, which the volume's descriptor holds.
function rootOf(pvd: Uint8Array): Entry {
  if (pvd.length < SECTOR || pvd[0] !== 1 || text(pvd, 1, 5) !== 'CD001') throw new Error('not an ISO 9660 image');
  return record(pvd, 156);
}

// The records of one sector of a directory, which they do not cross.
function recordsIn(b: Uint8Array): Entry[] {
  if (b.length < SECTOR) throw new Error('the image ends within a directory');
  const out: Entry[] = [];
  for (let at = 0; at < SECTOR && b[at] !== 0; at += b[at]) {
    if (at + b[at] > SECTOR) throw new Error('a directory record crosses sectors');
    out.push(record(b, at));
  }
  return out;
}

// The paths of the files on the disc whose sectors `read` gives, "/" between names. Throws when it is not an ISO 9660 image.
export async function isoFiles(read: (sector: number) => Promise<Uint8Array>): Promise<string[]> {
  const out: string[] = [];
  const seen = new Set<number>(); // the directories read, so that a disc whose directories hold each other ends
  const walk = async (dir: Entry, prefix: string): Promise<void> => {
    if (seen.has(dir.sector)) return;
    seen.add(dir.sector);
    for (let n = 0; n * SECTOR < dir.bytes; n++) for (const r of recordsIn(await read(dir.sector + n))) {
      if (r.name === '\0' || r.name === '\x01') continue; // the directory itself and the one above it
      if (r.directory) await walk(r, `${prefix}${r.name}/`);
      else out.push(prefix + r.name);
    }
  };
  await walk(rootOf(await read(16)), '');
  return out;
}

// Where the file at `path` ("/" between names, e.g. "/PACKAGES/BASE/KERNEL.ZIP") lies on the disc whose sectors `read` gives, each
// its 2,048 bytes of data: its first sector and its length. Throws when there is none.
export function isoPlace(read: (sector: number) => Uint8Array, path: string): { sector: number; bytes: number } {
  let dir = rootOf(read(16));
  const names = path.split('/').filter((n) => n !== '');
  for (const [i, want] of names.entries()) {
    let found: Entry | undefined;
    for (let n = 0; n * SECTOR < dir.bytes && !found; n++) found = recordsIn(read(dir.sector + n)).find((r) => r.name.toUpperCase() === want.toUpperCase());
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
