// The check checks/pacman-mame.ts rests on what it records and does not itself make: MAME's own Pac-Man driver
// (src/mame/pacman/pacman.cpp, BSD-3-Clause) at the check's revision, built by test/mame.ts from MAME's whole source
// tree (which is fetched at test time and never stored in this repository) and run on this host with the check's
// files as the set's, gives for each of the check's runs exactly the hashes the check records.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { MAME_REVISION, MAME_SEEN, MAME_SET, MAME_SOURCE, RUNS, SET_FILES, hashes, type Run } from '../checks/pacman-mame.ts';
import { MAME_REVISION as BUILT_REVISION, boardMame, recordBoard } from './mame.ts';

// MAME's results for a run, as the check takes the board's: its pictures turned as its screen's ROT90 turns them, the
// memory, and the sound.
function mame(exe: string, run: Run) {
  const roms = Object.fromEntries(SET_FILES.map(([name, region, at, size]) => [name, run.media[region].slice(at, at + size)]));
  const got = recordBoard(exe, MAME_SET, roms, {
    frames: run.frames,
    inputs: { ':IN0': run.inputs.map((i) => i[0]), ':IN1': run.inputs.map((i) => i[1]) },
    cpu: ':maincpu', memory: [0x4000, 0x4fff], screen: ':screen', rate: 192000,
  });
  // MAME's picture is 288 x 224 (B, G, R, A); the monitor's 224 x 288 pixel (x, y) is MAME's (y, 223 - x)
  const pictures = new Uint8Array(run.frames * 224 * 288 * 3);
  got.pictures.forEach((src, f) => {
    for (let y = 0; y < 288; y++) for (let x = 0; x < 224; x++) {
      const i = ((223 - x) * 288 + y) * 4;
      const j = f * 224 * 288 * 3 + (y * 224 + x) * 3;
      pictures[j] = src[i + 2]; pictures[j + 1] = src[i + 1]; pictures[j + 2] = src[i];
    }
  });
  return hashes({ pictures, memory: got.memory, sound: got.sound.slice(0, (run.frames * 264 * 192) / 16) });
}

test('MAME\'s Pac-Man driver gives, for each run of checks/pacman-mame.ts, the hashes the check records', (t) => {
  assert.equal(MAME_REVISION, BUILT_REVISION);
  const exe = boardMame(MAME_SOURCE);
  if (!exe) return t.skip('this host cannot build MAME (it needs a C++ compiler and the SDL2 headers)');
  assert.deepEqual(RUNS.map((run) => mame(exe, run)), MAME_SEEN);
});
