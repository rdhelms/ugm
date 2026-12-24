// The checks that compare a whole arcade board with MAME (checks/mame-board.ts) rest on what they record and do not
// themselves make: MAME's own drivers for the boards at the revision of test/mame.ts, built from MAME's source tree
// (which is fetched at test time and never stored in this repository) and run on this host with the checks' files as
// the sets', give for each run exactly the hashes that its check records.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { BOARDS } from '../checks/arcade-boards.ts';
import { hashesOf } from '../checks/mame-board.ts';
import { CPS1 } from '../checks/cps1-mame.ts';
import { GALAXIAN } from '../checks/galaxian-mame.ts';
import { TAITO_F2 } from '../checks/taito-f2-mame.ts';
import { TOAPLAN1 } from '../checks/toaplan1-mame.ts';
import { GALAXIAN_SOUND, HEARD, heard } from '../checks/galaxian-sound-mame.ts';
import { BOARD_SOURCES, boardMame } from './mame.ts';
import { mameGives, setsFor } from './mame-board.ts';

test('the MAME that the board checks are compared with holds every board\'s drivers', () => {
  assert.deepEqual(BOARDS.flatMap((b) => b.sources).filter((s) => !BOARD_SOURCES.includes(s)), []);
});

for (const board of [CPS1, GALAXIAN, TOAPLAN1, TAITO_F2]) {
  test(`MAME gives, for each run of the check ${board.id}, the hashes that it records`, async (t) => {
    const exe = await boardMame();
    if (!exe) return t.skip('this host cannot build MAME (it needs a C++ compiler and the SDL2 headers)');
    const all = setsFor(board);
    assert.deepEqual(board.runs(all).map((run) => hashesOf(mameGives(exe, board, all, run))), board.seen);
  });
}

test(`MAME's sounds are, for each run of the check ${GALAXIAN_SOUND.id}, as loud and as bright as it records`, async (t) => {
  const exe = await boardMame();
  if (!exe) return t.skip('this host cannot build MAME (it needs a C++ compiler and the SDL2 headers)');
  const all = setsFor(GALAXIAN_SOUND);
  assert.deepEqual(GALAXIAN_SOUND.runs(all).map((run) => heard(mameGives(exe, GALAXIAN_SOUND, all, run).sound!, 32767)), HEARD);
});
