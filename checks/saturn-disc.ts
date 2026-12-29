// A disc for the Saturn with UGM's own programs: its head, whose form Sega's console asks for (what each place holds: libyaul, MIT,
// its folder of ip.bin), without the program of Sega's that belongs to the check of copies, and the files of its only directory
// (ECMA-119). The first file is loaded and started.

export const SECTOR = 2048;
const HEAD_SECTORS = 16;
const DIRECTORY = 20;

export type DiscFile = { name: string; data: Uint8Array };

export function saturnDisc(title: string, start: number, files: DiscFile[], sectorsAfter = 0): Uint8Array {
  const sectors = (bytes: number): number => Math.max(1, Math.ceil(bytes / SECTOR));
  const directory = sectors(34 * 2 + files.length * 60);
  let end = DIRECTORY + directory;
  const places = files.map((f) => { const at = end; end += sectors(f.data.length); return at; });
  end += sectorsAfter;
  const out = new Uint8Array(end * SECTOR);
  const v = new DataView(out.buffer);
  const text = (at: number, s: string, length = s.length): void => { [...s.padEnd(length)].forEach((c, i) => { out[at + i] = c.charCodeAt(0); }); };
  const both32 = (at: number, x: number): void => { v.setUint32(at, x, true); v.setUint32(at + 4, x); };
  const both16 = (at: number, x: number): void => { v.setUint16(at, x, true); v.setUint16(at + 2, x); };

  text(0, 'SEGA SEGASATURN UGM', 32);
  text(0x20, 'T-0000    V1.000');
  text(0x30, '20261229CD-1/1  ');
  text(0x40, 'JTUBKAEL', 16);
  text(0x50, 'J', 16);
  text(0x60, title, 112);
  v.setUint32(0xe0, 0x1000);
  v.setUint32(0xf0, start);
  // Where a disc's own program begins: MOV.L @(4,PC),R0; JMP @R0; NOP; NOP; the address.
  [0xd001, 0x402b, 0x0009, 0x0009].forEach((w, i) => v.setUint16(0xe00 + 2 * i, w));
  v.setUint32(0xe08, start);

  const entry = (at: number, name: string, place: number, bytes: number, folder: boolean): number => {
    const length = 33 + name.length + (name.length % 2 ? 0 : 1);
    out[at] = length;
    both32(at + 2, place);
    both32(at + 10, bytes);
    out.set([126, 12, 29, 0, 0, 0, 0], at + 18);
    out[at + 25] = folder ? 2 : 0;
    both16(at + 28, 1);
    out[at + 32] = name.length;
    text(at + 33, name);
    return length;
  };
  const volume = HEAD_SECTORS * SECTOR;
  out[volume] = 1;
  text(volume + 1, 'CD001');
  out[volume + 6] = 1;
  text(volume + 8, 'SEGASATURN', 32);
  text(volume + 40, 'UGM', 32);
  both32(volume + 80, end);
  for (const at of [120, 124]) both16(volume + at, 1);
  both16(volume + 128, SECTOR);
  both32(volume + 132, 10);
  v.setUint32(volume + 140, HEAD_SECTORS + 2, true);
  v.setUint32(volume + 148, HEAD_SECTORS + 3);
  entry(volume + 156, '\0', DIRECTORY, directory * SECTOR, true);
  out[volume + 881] = 1;
  out[volume + SECTOR] = 255;
  text(volume + SECTOR + 1, 'CD001');
  out[volume + SECTOR + 6] = 1;
  for (const [k, little] of [[2, true], [3, false]] as const) {
    const at = volume + k * SECTOR;
    out[at] = 1;
    v.setUint32(at + 2, DIRECTORY, little);
    v.setUint16(at + 6, 1, little);
  }
  let at = DIRECTORY * SECTOR;
  at += entry(at, '\0', DIRECTORY, directory * SECTOR, true);
  at += entry(at, '\x01', DIRECTORY, directory * SECTOR, true);
  files.forEach((f, i) => {
    at += entry(at, `${f.name};1`, places[i], f.data.length, false);
    out.set(f.data, places[i] * SECTOR);
  });
  return out;
}
