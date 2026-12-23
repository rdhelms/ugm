// Checks of the Super Nintendo (machines/snes) beyond the runs that checks/snes-ares.ts compares with ares.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { ARES_SAW, build, RUNS, testCard, ugmBytes } from '../checks/snes-ares.ts';
import { setupsOf } from '../web/build.ts';
import { makeStorages } from '../web/setup.ts';
import { machineDesign, root as repo } from './load.ts';

test('a cartridge\'s file with a copier\'s header of 512 bytes before its ROM runs as the ROM alone: UGM\'s test card gives ares\'s bytes', () => {
  const k = RUNS.findIndex((r) => r.name.startsWith('UGM\'s test card'));
  assert.ok(k >= 0);
  const rom = testCard();
  const file = new Uint8Array(512 + rom.length);
  file.fill(0xa5, 0, 512);
  file.set(rom, 512);
  assert.equal(sha256(ugmBytes(new Session(machineDesign('snes', 'snes'), wasm), RUNS[k], file)), ARES_SAW[k]);
});

test('the setup "A cartridge with a DSP" takes the chip\'s program as a file of its own, and the console runs as with that program at the end of the cartridge\'s file', async () => {
  const k = RUNS.findIndex((r) => r.name.startsWith('the uPD7725 with HiROM and 8 KiB of RAM'));
  assert.ok(k >= 0);
  const file = build(RUNS[k].cartridge());
  const [rom, program] = [file.subarray(0, -8192), file.subarray(-8192)];
  const setups = setupsOf(join(repo, 'machines/snes'))!;
  const setup = setups.setups.find((s) => s.name === 'A cartridge with a DSP')!;
  const session = new Session(machineDesign('snes', 'snes'), wasm);
  const sizes = Object.fromEntries(session.info.media.map((m) => [m.name, m.bytes]));
  const make = (given: Record<string, Uint8Array>) => makeStorages(setups, setup, () => null, async () => new Uint8Array(0), null, '', sizes, given);
  await assert.rejects(make({ cartridge: rom }), /the DSP's program .* is not given/);
  const made = await make({ cartridge: rom, coprocessor: program });
  session.load('coprocessor', made.coprocessor);
  assert.equal(sha256(ugmBytes(session, RUNS[k], made.cartridge)), ARES_SAW[k]);
});
