// The media that UGM's own code makes for the PC's setups (machines/dos-pc/setups.json), under UGM's licence (MIT or
// Apache 2.0): the setup memory, and the option ROM that starts an 80486's cache. Each export takes no arguments and
// returns the medium's bytes (web/setup.ts, made).

import { cacheStartRom, cmos } from './dos-pc-rombios.ts';

// The setup memory (CMOS) of checks/dos-pc-rombios.ts's cmos(), with the hard disk first in the BIOS's boot order and
// the floppy disk second (byte 3Dh = 12h), as checks/dos-pc-freedos.ts boots FreeDOS from the hard disk.
export function hardDiskFirst(): Uint8Array {
  const c = cmos();
  c[0x3D] = 0x12;
  return c;
}

// UGM's option ROM that starts the 80486's cache (checks/dos-pc-rombios.ts, cacheStartRom).
export const cacheStart = (): Uint8Array => cacheStartRom();
