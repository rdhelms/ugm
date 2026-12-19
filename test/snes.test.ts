// Checks of the Super Nintendo (machines/snes) beyond the runs that checks/snes-ares.ts compares with ares.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { sha256 } from '../src/index.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { ARES_SAW, RUNS, testCard, ugmBytes } from '../checks/snes-ares.ts';
import { machineDesign } from './load.ts';

test('a cartridge\'s file with a copier\'s header of 512 bytes before its ROM runs as the ROM alone: UGM\'s test card gives ares\'s bytes', () => {
  const k = RUNS.findIndex((r) => r.name.startsWith('UGM\'s test card'));
  assert.ok(k >= 0);
  const rom = testCard();
  const file = new Uint8Array(512 + rom.length);
  file.fill(0xa5, 0, 512);
  file.set(rom, 512);
  assert.equal(sha256(ugmBytes(new Session(machineDesign('snes', 'snes'), wasm), RUNS[k], file)), ARES_SAW[k]);
});
