// The checks that compare a whole arcade board with MAME (checks/mame-board.ts) rest on what they record and do not
// themselves make: MAME's own drivers for the boards at the revision of test/mame.ts, built from MAME's source tree
// (which is fetched at test time and never stored in this repository) and run on this host with the checks' files as
// the sets', give for each run exactly the hashes that its check records.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { BOARDS } from '../checks/arcade-boards.ts';
import { hashesOf } from '../checks/mame-board.ts';
import { CPS1 } from '../checks/cps1-mame.ts';
import { IREM_M72 } from '../checks/irem-m72-mame.ts';
import { KONAMI_052001 } from '../checks/konami-052001-mame.ts';
import { KONAMI_053251 } from '../checks/konami-053251-mame.ts';
import { KONAMI_TMNT } from '../checks/konami-tmnt-mame.ts';
import { NAMCO_MAPPY } from '../checks/namco-mappy-mame.ts';
import { NEMESIS } from '../checks/nemesis-mame.ts';
import { CENTIPEDE_BOARD } from '../checks/centipede-mame.ts';
import { DKONG } from '../checks/dkong-mame.ts';
import { ASTEROIDS } from '../checks/asteroids-mame.ts';
import { ASTEROIDS_SOUND } from '../checks/asteroids-sound-mame.ts';
import { BOSCONIAN_XEVIOUS } from '../checks/bosconian-xevious-mame.ts';
import { GALAGA } from '../checks/galaga-mame.ts';
import { DOWNTOWN } from '../checks/downtown-mame.ts';
import { GALAXIAN } from '../checks/galaxian-mame.ts';
import { TAITO_F2 } from '../checks/taito-f2-mame.ts';
import { TAITO_X } from '../checks/taito-x-mame.ts';
import { OUTRUN } from '../checks/outrun-mame.ts';
import { SYSTEM16 } from '../checks/system16-mame.ts';
import { HANG_ON } from '../checks/hang-on-mame.ts';
import { X_BOARD } from '../checks/x-board-mame.ts';
import { Y_BOARD } from '../checks/y-board-mame.ts';
import { TNZS } from '../checks/tnzs-mame.ts';
import { CAPCOM_1984 } from '../checks/capcom-1984-mame.ts';
import { CAPCOM_8BIT } from '../checks/capcom-8bit-mame.ts';
import { IREM_M52 } from '../checks/irem-m52-mame.ts';
import { IREM_M62 } from '../checks/irem-m62-mame.ts';
import { WILLIAMS } from '../checks/williams-6809-mame.ts';
import { ASTROCADE_ARCADE } from '../checks/astrocade-arcade-mame.ts';
import { EXIDY_1977 } from '../checks/exidy-1977-mame.ts';
import { EXIDY_440 } from '../checks/exidy-440-mame.ts';
import { EXIDY_6502 } from '../checks/exidy-6502-mame.ts';
import { GRIDLEE } from '../checks/gridlee-mame.ts';
import { LADY_BUG_BOARD } from '../checks/lady-bug-mame.ts';
import { MIDWAY_8080 } from '../checks/midway-8080-mame.ts';
import { MCR3 } from '../checks/mcr3-mame.ts';
import { MCR } from '../checks/mcr-mame.ts';
import { SETA } from '../checks/seta-mame.ts';
import { CAVE_68000 } from '../checks/cave-68000-mame.ts';
import { NAMCO_8BIT_BOARD } from '../checks/namco-8bit-mame.ts';
import { NAMCO_SYSTEM1 } from '../checks/namco-system1-mame.ts';
import { SNK_Z80 } from '../checks/snk-z80-mame.ts';
import { SNK68 } from '../checks/snk68-mame.ts';
import { STARFIRE } from '../checks/starfire-mame.ts';
import { VERTIGO } from '../checks/vertigo-mame.ts';
import { VICTORY } from '../checks/victory-mame.ts';
import { TECMO_BOARD } from '../checks/tecmo-board-mame.ts';
import { TOAPLAN1 } from '../checks/toaplan1-mame.ts';
import { TOAPLAN2 } from '../checks/toaplan2-mame.ts';
import { GALAXIAN_SOUND } from '../checks/galaxian-sound-mame.ts';
import { MIDWAY_8080_SOUND } from '../checks/midway-8080-sound-mame.ts';
import { CENTIPEDE_SOUND } from '../checks/centipede-sound-mame.ts';
import { DKONG_SOUND } from '../checks/dkong-sound-mame.ts';
import { GALAGA_SOUND } from '../checks/galaga-sound-mame.ts';
import { heard } from '../checks/heard-mame.ts';
import { BOARD_SOURCES, boardMame } from './mame.ts';
import { mameGives, setsFor } from './mame-board.ts';

test('the MAME that the board checks are compared with holds every board\'s drivers', () => {
  assert.deepEqual(BOARDS.flatMap((b) => b.sources).filter((s) => !BOARD_SOURCES.includes(s)), []);
});

for (const board of [ASTEROIDS, ASTROCADE_ARCADE, CAPCOM_1984, CAPCOM_8BIT, CAVE_68000, CENTIPEDE_BOARD, CPS1, DKONG, DOWNTOWN, EXIDY_1977, EXIDY_440, EXIDY_6502, GALAGA, BOSCONIAN_XEVIOUS, GALAXIAN, GRIDLEE, IREM_M52, IREM_M62, IREM_M72, KONAMI_052001, KONAMI_053251, KONAMI_TMNT, LADY_BUG_BOARD, MCR, MCR3, MIDWAY_8080, NAMCO_8BIT_BOARD, NAMCO_MAPPY, NAMCO_SYSTEM1, NEMESIS, SETA, SNK68, SNK_Z80, STARFIRE, TECMO_BOARD, TOAPLAN1, TOAPLAN2, WILLIAMS, TAITO_F2, TAITO_X, OUTRUN, SYSTEM16, HANG_ON, X_BOARD, Y_BOARD, TNZS, VERTIGO, VICTORY]) {
  test(`MAME gives, for each run of the check ${board.id}, the hashes that it records`, async (t) => {
    const exe = await boardMame();
    if (!exe) return t.skip('this host cannot build MAME (it needs a C++ compiler and the SDL2 headers)');
    const all = setsFor(board);
    assert.deepEqual(board.runs(all).map((run) => hashesOf(mameGives(exe, board, all, run))), board.seen);
  });
}

for (const board of [ASTEROIDS_SOUND, CENTIPEDE_SOUND, DKONG_SOUND, GALAGA_SOUND, GALAXIAN_SOUND, MIDWAY_8080_SOUND]) {
  test(`MAME's sounds are, for each run of the check ${board.id}, as loud and as bright as it records`, async (t) => {
    const exe = await boardMame();
    if (!exe) return t.skip('this host cannot build MAME (it needs a C++ compiler and the SDL2 headers)');
    const all = setsFor(board);
    assert.deepEqual(board.runs(all).map((run) => heard(mameGives(exe, board, all, run).sound!, 32767, run.sound!.rate)), board.heard);
  });
}
