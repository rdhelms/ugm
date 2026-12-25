// Third-party data files that checks fetch at test time, each pinned by SHA-256, which the project never holds or
// serves, whole or in part: test/provenance.test.ts holds every tracked file to that, and test/legal.test.ts every
// file of the built site. A file joins NEVER_HELD when a check fetches it; the checks that fetch it take its pin from
// here.

import assert from 'node:assert/strict';
import { sha256 } from '../src/sha256.ts';
import { nodeEnv } from './corpus.ts';
import { REFERENCE } from '../checks/i386-test386.ts';
import { PROGRAMS as VIA_SR_PROGRAMS } from '../checks/mos6522-via-sr.ts';
import { DISK as VIAVARIOUS_DISK } from '../checks/mos6522-viavarious.ts';

// name: what the file is; licence: the terms under which its publisher publishes it.
export type Fetched = { name: string; url: string; sha256: string; licence: string };

const SIM2600 = 'https://raw.githubusercontent.com/gregjames/Sim2600/af3bc453e253172503967ffb826377517b95a62a';

// Sim2600's netlists of the 6502 and the TIA, which test/sim2600-console.test.ts runs. Sim2600's repository publishes
// them under CC0-1.0 (its LICENSE.md; its code's notice is MIT). They derive from the Visual 6502 project's extraction
// from die photographs.
export const SIM2600_NETLISTS: Fetched[] = [
  { name: "Sim2600's netlist of the 6502", url: `${SIM2600}/chips/net_6502.pkl`, sha256: '748c2fc76c6a56fce6744aea70353b9c81a852f7717e5e38e99dc8e33bd04059', licence: 'CC0-1.0' },
  { name: "Sim2600's netlist of the TIA", url: `${SIM2600}/chips/net_TIA.pkl`, sha256: '4dbf4f66c07119f3d2b7f1f1d444e4733fa117b34d46a0094b8925236350864f', licence: 'CC0-1.0' },
];

// test386.asm's reference of what an 80386 gives in its stage EEh, which checks/i386-test386.ts compares with. Its
// repository publishes it under GPL-3.0-or-later.
export const TEST386_REFERENCE: Fetched = { name: "test386.asm's reference results of stage EEh", url: REFERENCE.url, sha256: REFERENCE.sha256, licence: 'GPL-3.0-or-later' };

// Open ROMs' KERNAL, BASIC and character set for the Commodore 64, which the setups of machines/c64 ask the person to
// supply and checks/c64-lorenz.ts and test/c64.test.ts run. Their repository publishes them under LGPL-3.0-or-later.
const OPEN_ROMS_BIN = 'https://raw.githubusercontent.com/MEGA65/open-roms/ad178dbe4d48cd6a317737a8e0e7e662f7e33d32/bin';
export const OPEN_ROMS: Fetched[] = [
  { name: "Open ROMs' KERNAL", url: `${OPEN_ROMS_BIN}/kernal_generic.rom`, sha256: '88e86ed3d0c710edab8f90ad146faa8de1ead11f43494b176c7b54724ca721c6', licence: 'LGPL-3.0-or-later' },
  { name: "Open ROMs' BASIC", url: `${OPEN_ROMS_BIN}/basic_generic.rom`, sha256: '54a1464b4b27c9dc61bbd62a818fdd12ec99af9089111005a5add0ad0e6bd5ec', licence: 'LGPL-3.0-or-later' },
  { name: "Open ROMs' character set", url: `${OPEN_ROMS_BIN}/chargen_openroms.rom`, sha256: '5e3451466841b93df7e01e4b635b07b8d8633351bae483b1961d96b3131186e7', licence: 'LGPL-3.0-or-later' },
];

// VICE's viavarious tests for the 1541's VIAs, which checks/mos6522-viavarious.ts runs. Neither their readme.txt nor
// their sources state a licence.
export const VIAVARIOUS: Fetched = { name: "VICE's viavarious disk", url: VIAVARIOUS_DISK.url, sha256: VIAVARIOUS_DISK.sha256, licence: 'none stated' };

// VICE's tests of the 6522's shift register, which checks/mos6522-via-sr.ts runs. Neither their readme.txt nor their
// source states a licence.
export const VIA_SR: Fetched[] = VIA_SR_PROGRAMS.map((p) => ({ name: `VICE's ${p.name}`, url: p.url, sha256: p.sha256, licence: 'none stated' }));

// AROS' start-up ROM and extended ROM for the Amiga, which setups of machines/amiga500 and machines/amiga1200 ask the person to
// supply and test/amiga500.test.ts runs. Its authors publish it under the AROS Public License, whose conditions for passing on a
// build include its source; this build is the one that vAmiga's repository holds.
const AROS_AT = 'https://raw.githubusercontent.com/dirkwhoffmann/vAmiga/6691bdd8687f3762bad7cab25feca662964dfb01/Resources/Assets.xcassets/Binary';
export const AROS: Fetched[] = [
  { name: "AROS' start-up ROM", url: `${AROS_AT}/aros-20260820-rom.dataset/aros-20260820-rom.bin`, sha256: 'fe97599321ed9a665637a9f57ec7be7b21498bd17b4c7a32b8bf1a95ae9588a4', licence: 'AROS Public License' },
  { name: "AROS' extended ROM", url: `${AROS_AT}/aros-20260820-ext.dataset/aros-20260820-ext.bin`, sha256: '5f078fa9be00f395d4ab2fdfb35d3fce0fd7a0312767d611664635fd10c14901', licence: 'AROS Public License' },
];

export const NEVER_HELD: Fetched[] = [...SIM2600_NETLISTS, TEST386_REFERENCE, ...OPEN_ROMS, VIAVARIOUS, ...VIA_SR, ...AROS];

// The file's bytes, fetched (or read from .cache) and held to its pin.
export async function fetched(f: Fetched): Promise<Uint8Array> {
  const bytes = await nodeEnv.fetch(f.url);
  assert.equal(sha256(bytes), f.sha256, `${f.name} (${f.url}) is not the file pinned`);
  return bytes;
}

// A held part is a run of WINDOW + STEP - 1 bytes or more that a file has in common with a fetched file: every such
// run holds one of the fetched file's windows of WINDOW bytes that start at a multiple of STEP. A window of one byte
// value repeated (a ROM's padding) is no part of a file: every file may hold such a run.
export const WINDOW = 256;
const STEP = 64;

// The rolling hash of a window: the sum of b[i] * 31^(WINDOW-1-i), modulo 2^32.
const TOP = (() => { let p = 1; for (let i = 0; i < WINDOW - 1; i++) p = Math.imul(p, 31); return p >>> 0; })();
function windowHash(b: Uint8Array, at: number): number {
  let h = 0;
  for (let i = 0; i < WINDOW; i++) h = (Math.imul(h, 31) + b[at + i]) >>> 0;
  return h;
}

// An index of the windows of some fetched files, and the test of whether bytes hold any of them.
export function partIndex(files: { name: string; bytes: Uint8Array }[]): (bytes: Uint8Array) => string | null {
  const index = new Map<number, { name: string; bytes: Uint8Array; at: number }[]>();
  for (const f of files) {
    for (let at = 0; at + WINDOW <= f.bytes.length; at += STEP) {
      if (f.bytes.subarray(at, at + WINDOW).every((b) => b === f.bytes[at])) continue;
      const h = windowHash(f.bytes, at);
      const list = index.get(h) ?? [];
      list.push({ ...f, at });
      index.set(h, list);
    }
  }
  const same = (a: Uint8Array, i: number, b: Uint8Array, j: number) => { for (let k = 0; k < WINDOW; k++) if (a[i + k] !== b[j + k]) return false; return true; };
  return (bytes) => {
    if (bytes.length < WINDOW) return null;
    let h = windowHash(bytes, 0);
    for (let at = 0; ; at++) {
      for (const w of index.get(h) ?? []) if (same(bytes, at, w.bytes, w.at)) return `${w.name}'s bytes ${w.at} to ${w.at + WINDOW - 1}`;
      if (at + WINDOW >= bytes.length) return null;
      h = (Math.imul(h - Math.imul(bytes[at], TOP), 31) + bytes[at + WINDOW]) >>> 0;
    }
  };
}

// The index of NEVER_HELD's files, fetched once.
let made: Promise<(bytes: Uint8Array) => string | null> | null = null;
export const neverHeldIndex = () => (made ??= Promise.all(NEVER_HELD.map(async (f) => ({ name: f.name, bytes: await fetched(f) }))).then(partIndex));
