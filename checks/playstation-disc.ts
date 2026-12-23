// The disc on which Play and UGM's checks give the PlayStation one program: an ISO 9660 image, sectors of 2,048 bytes,
// whose root directory holds only PSX.EXE, the file that a start-up ROM runs from a disc that names no other. This
// module makes what comes before the program: the volume's descriptors, its path tables and its directory; the program
// (a PS-X EXE file) follows at PROGRAM_AT, and its length goes to LENGTH_AT.

const SECTOR = 2048;
const [DESCRIPTOR, END, PATHS_LITTLE, PATHS_BIG, DIRECTORY, PROGRAM] = [16, 17, 18, 20, 22, 24]; // sectors
export const PROGRAM_AT = PROGRAM * SECTOR;
export const LENGTH_AT = DIRECTORY * SECTOR + 2 * 34 + 10; // in the directory's third record

export function programDisc(): Uint8Array {
  const out = new Uint8Array(PROGRAM_AT);
  const v = new DataView(out.buffer);
  const text = (at: number, s: string, length: number): void => {
    for (let i = 0; i < length; i++) out[at + i] = i < s.length ? s.charCodeAt(i) : 32;
  };
  const both = (at: number, bytes: 2 | 4, x: number): void => { // least significant byte first, then most
    if (bytes === 2) [v.setUint16(at, x, true), v.setUint16(at + 2, x, false)];
    else [v.setUint32(at, x, true), v.setUint32(at + 4, x, false)];
  };
  const record = (at: number, sector: number, length: number, directory: boolean, name: string): number => {
    const size = 33 + name.length + (name.length % 2 === 0 ? 1 : 0);
    out[at] = size;
    both(at + 2, 4, sector);
    both(at + 10, 4, length);
    out.set([126, 1, 1], at + 18); // 1 January 2026
    out[at + 25] = directory ? 2 : 0;
    both(at + 28, 2, 1);
    out[at + 32] = name.length;
    for (let i = 0; i < name.length; i++) out[at + 33 + i] = name.charCodeAt(i);
    return at + size;
  };

  const d = DESCRIPTOR * SECTOR;
  out[d] = 1;
  text(d + 1, 'CD001', 5);
  out[d + 6] = 1;
  text(d + 8, 'PLAYSTATION', 32);
  text(d + 40, 'UGM', 32);
  both(d + 80, 4, 2048); // the volume's sectors: the 4 MiB that machines/playstation's disc holds
  both(d + 120, 2, 1);
  both(d + 124, 2, 1);
  both(d + 128, 2, SECTOR);
  both(d + 132, 4, 10);
  v.setUint32(d + 140, PATHS_LITTLE, true);
  v.setUint32(d + 148, PATHS_BIG, false);
  record(d + 156, DIRECTORY, SECTOR, true, '\0');
  text(d + 190, '', 623);
  out[d + 881] = 1;
  const e = END * SECTOR;
  out[e] = 255;
  text(e + 1, 'CD001', 5);
  out[e + 6] = 1;
  out.set([1, 0, DIRECTORY, 0, 0, 0, 1, 0], PATHS_LITTLE * SECTOR);
  out.set([1, 0, 0, 0, 0, DIRECTORY, 0, 1], PATHS_BIG * SECTOR);
  let at = record(DIRECTORY * SECTOR, DIRECTORY, SECTOR, true, '\0');
  at = record(at, DIRECTORY, SECTOR, true, '\x01');
  record(at, PROGRAM, 0, false, 'PSX.EXE;1');
  return out;
}
