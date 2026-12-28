// The disk that starts FreeDOS(98), the port of FreeDOS to the NEC PC-9801, for a disk of a person's that holds no system: the
// publishers' disk of 1.44 MB with only the files that this needs, each of which UGM serves with its source.

import { allFiles, blankDisk, readFile, withBootSector, writeFiles } from '../web/fat.ts';

const KEPT = ['KERNEL.SYS', 'COMMAND.COM', 'FDXMS286.SYS'];
const TEXTS: Record<string, string> = {
  'FDCONFIG.SYS': 'DOS=HIGH\r\nFILES=40\r\nBUFFERS=10\r\nLASTDRIVE=Z\r\nDEVICE=FDXMS286.SYS\r\n',
  'AUTOEXEC.BAT': '@echo off\r\nPROMPT $P$G\r\necho.\r\necho Type B: for the disk in drive 2, then DIR for a list of its files, and a file\'s name to start it.\r\necho.\r\n',
};

export function freedosDisk(published: Uint8Array): Uint8Array {
  const held = allFiles(published).map((f) => f.path);
  for (const path of KEPT) if (!held.includes(path)) throw new Error(`the disk holds no ${path}`);
  return writeFiles(withBootSector(blankDisk(published.length), published.slice(0, 512)), [
    ...KEPT.map((path) => ({ path, bytes: readFile(published, path)! })),
    ...Object.entries(TEXTS).map(([path, text]) => ({ path, bytes: new TextEncoder().encode(text) })),
  ]);
}
