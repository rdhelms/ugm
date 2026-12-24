// The check checks/pacman-mame.ts rests on what it records and does not itself make: MAME's own Pac-Man driver
// (src/mame/pacman/pacman.cpp, BSD-3-Clause) at the check's revision, built by test/mame.ts from MAME's whole source
// tree (which is fetched at test time and never stored in this repository) and run on this host with the check's
// files as the set's, gives for each of the check's runs exactly the hashes the check records.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { MAME_REVISION, MAME_SEEN, MAME_SET, RUNS, SET_FILES, hashes, type Run } from '../checks/pacman-mame.ts';
import { MAME_REVISION as BUILT_REVISION, boardMame, recordBoard } from './mame.ts';

// MAME's results for a run, as the check takes the board's: its pictures, the memory, and the sound.
function mame(exe: string, run: Run) {
  const roms = Object.fromEntries(SET_FILES.map(([name, region, at, size]) => [name, run.media[region].slice(at, at + size)]));
  const got = recordBoard(exe, MAME_SET, roms, {
    frames: run.frames,
    inputs: { ':IN0': run.inputs.map((i) => i[0]), ':IN1': run.inputs.map((i) => i[1]) },
    memory: [{ cpu: ':maincpu', from: 0x4000, to: 0x4fff }], rate: 192000,
  });
  const pictures = Uint8Array.from(Buffer.concat(got.pictures));
  return hashes({ pictures, memory: got.memory, sound: got.sound.slice(0, (run.frames * 264 * 192) / 16) });
}

test('MAME\'s Pac-Man driver gives, for each run of checks/pacman-mame.ts, the hashes the check records', async (t) => {
  assert.equal(MAME_REVISION, BUILT_REVISION);
  const exe = await boardMame();
  if (!exe) return t.skip('this host cannot build MAME (it needs a C++ compiler and the SDL2 headers)');
  assert.deepEqual(RUNS.map((run) => mame(exe, run)), MAME_SEEN);
});
