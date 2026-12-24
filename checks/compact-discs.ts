// Discs that checks make, given as a cue sheet and the files that it names: what an emulator that UGM is compared with
// opens, and what makes the image that UGM's drives read.

import { discTable, readSheet } from '../web/cue.ts';

export type Disc = { sheet: string; files: Map<string, Uint8Array> };

// The disc's image, as Play gives it to the machine.
export function discImage({ sheet, files }: Disc): Uint8Array {
  const read = readSheet(sheet, (name) => { const f = files.get(name); return f ? { length: f.length, head: f } : null; });
  const parts = [discTable(read), ...read.pieces.map((p) => ('zeros' in p ? new Uint8Array(p.zeros) : files.get(p.file)!.subarray(p.at, p.at + p.count)))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
