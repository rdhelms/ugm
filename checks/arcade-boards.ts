// The boards whose game sets UGM reads out of MAME's drivers (test/mame-sets.ts), and how each is: which of the drivers'
// sets the board's description runs, with which root, which of MAME's ROM regions fill which of its storages, and which
// bits of MAME's input ports its input bits are, in their order.
//
// Never a set: a bootleg or an altered copy (test/mame-sets.ts leaves those out by MAME's own words for them), and a game
// whose program is encrypted (issue 47).

export type Game = { year: string; name: string; parent: string | null; machine: string; input: string; cls: string; init: string; monitor: string; maker: string; title: string; flags: string };
export type Port = { tag: string; bits: number; from?: number };
export type Board = {
  machine: string;
  sources: string[]; // paths in MAME's tree, each under the BSD 3-Clause License: those that hold the sets
  macros?: string[]; // the headers whose macros those use
  others?: string[]; // and those that say what else differs from game to game
  wiring: string; // the storage that takes the wiring (web/sets.ts)
  storages: Record<string, { name: string; at?: number }>; // MAME's region -> the board's storage, and where in it
  ports: Port[]; // the board's input bits, from bit 0 on
  takes: (g: Game) => string | null; // the root for a set; null: not a set that this board runs
};

const pacman: Board = {
  machine: 'pacman-board',
  sources: ['src/mame/pacman/pacman.cpp'],
  wiring: 'wiring',
  storages: { maincpu: { name: 'maincpu' }, gfx1: { name: 'gfx1' }, proms: { name: 'proms' }, namco: { name: 'namco' } },
  ports: ['IN0', 'IN1', 'DSW1', 'DSW2'].map((tag) => ({ tag, bits: 8 })),
  // The board as it is, and with A15 decoded for a second 16 KiB of program (MAME's woodpek).
  takes: (g) => (g.cls === 'pacman_state' && ['pacman', 'crush2', 'woodpek'].includes(g.machine) && g.init === 'empty_init' && g.monitor === 'ROT90'
    ? (g.machine === 'woodpek' ? 'pacman(A15 = 1)' : 'pacman') : null),
};

const cps1: Board = {
  machine: 'cps1',
  sources: ['src/mame/capcom/cps1.cpp'],
  others: ['src/mame/capcom/cps1_v.cpp'],
  wiring: 'wiring',
  storages: { maincpu: { name: 'maincpu' }, gfx: { name: 'gfx' }, audiocpu: { name: 'audiocpu' }, oki: { name: 'oki' } },
  ports: [...['IN0', 'DSWA', 'DSWB', 'DSWC'].map((tag) => ({ tag, bits: 8 })), { tag: 'IN1', bits: 16 }, { tag: 'IN2', bits: 16 }],
  takes: (g) => {
    const clock = /^cps1_(10|12)MHz$/.exec(g.machine)?.[1];
    if (!clock || g.cls !== 'cps_state' || !['init_cps1', 'init_sf2ee'].includes(g.init) || !['ROT0', 'ROT270'].includes(g.monitor)) return null;
    return `cps1(CLOCK = ${clock}000000${g.monitor === 'ROT270' ? ', TURNED = 1' : ''})`;
  },
};

// Which of the driver's machine configurations each root of the board stands for, and which of its init functions change
// nothing but what the storage `logic` says (test/mame-galaxian.ts). The others change the program or the graphics.
const GALAXIAN_ROOTS: Record<string, string> = { galaxian: 'galaxian', pisces: 'galaxian', mooncrst: 'galaxian', eagle: 'galaxian', scobra: 'galaxian_konami', turtles: 'galaxian_konami', theend: 'galaxian_konami', scramble: 'galaxian_konami' };
const GALAXIAN_INITS = ['galaxian', 'nolock', 'azurian', 'mooncrsu', 'pisces', 'scobra', 'calipso', 'turtles', 'theend', 'scramble', 'atlantis'];

const galaxian: Board = {
  machine: 'galaxian-board',
  sources: ['src/mame/galaxian/galaxian.cpp'],
  wiring: 'wiring',
  storages: { maincpu: { name: 'maincpu' }, gfx1: { name: 'gfx1' }, proms: { name: 'proms' }, audiocpu: { name: 'audiocpu' } },
  ports: ['IN0', 'IN1', 'IN2', 'IN3'].map((tag) => ({ tag, bits: 8 })),
  takes: (g) => {
    const root = GALAXIAN_ROOTS[g.machine];
    if (!root || !GALAXIAN_INITS.includes(g.init.replace('init_', '')) || !['ROT90', 'ROT270'].includes(g.monitor)) return null;
    return g.monitor === 'ROT270' ? `${root}(TURNED = 1)` : root;
  },
};

const toaplan1: Board = {
  machine: 'toaplan1',
  sources: ['src/mame/toaplan/toaplan1.cpp'],
  macros: ['src/mame/toaplan/toaplipt.h'],
  wiring: 'wiring',
  storages: { maincpu: { name: 'maincpu' }, audiocpu: { name: 'audiocpu' }, gfx1: { name: 'gfx1' }, gfx2: { name: 'gfx2' }, scu: { name: 'gfx2' } },
  ports: ['P1', 'P2', 'SYSTEM', 'DSWA', 'DSWB', 'TJUMP'].map((tag) => ({ tag, bits: 8 })),
  // The boards whose sound processor is a Z80, without the one that has a signal processor beside it (MAME's demonwld).
  takes: (g) => (['rallybik', 'truxton', 'hellfire', 'zerowing', 'outzone', 'outzonecv'].includes(g.machine) ? (g.monitor === 'ROT270' ? 'toaplan1(TURNED = 1)' : 'toaplan1') : null),
};

// The boards with one TC0100SCN and no processor or chip that taito-f2.ugm does not describe.
const TAITO_F2 = [
  'finalb', 'dondokod', 'qtorimon', 'liquidk', 'quizhq', 'ssi', 'gunfront', 'growl', 'koshien', 'yuyugogo', 'ninjak', 'solfigtr', 'qzquest', 'pulirula', 'qzchikyu', 'dinorex',
  'qjinsei', 'qcrayon', 'qcrayon2',
];

const taitoF2: Board = {
  machine: 'taito-f2',
  sources: ['src/mame/taito/taito_f2.cpp'],
  macros: ['src/mame/taito/taitoipt.h'],
  wiring: 'wiring',
  storages: {
    maincpu: { name: 'maincpu' }, extra: { name: 'extra' }, tc0100scn_1: { name: 'tiles' }, sprites: { name: 'sprites' }, sprites_hi: { name: 'sprites_hi' },
    tc0280grd: { name: 'turned' }, tc0430grw: { name: 'turned' }, audiocpu: { name: 'audiocpu' }, 'ymsnd:adpcma': { name: 'adpcma' }, 'ymsnd:adpcmb': { name: 'adpcmb' },
  },
  ports: [...['DSWA', 'DSWB', 'IN0', 'IN1', 'IN2'].map((tag) => ({ tag, bits: 8 })), { tag: 'IN3', bits: 16 }, { tag: 'IN4', bits: 8 }],
  takes: (g) => (TAITO_F2.includes(g.machine) ? (g.monitor === 'ROT270' ? 'taito_f2(TURNED = 1)' : 'taito_f2') : null),
};

export const BOARDS: Board[] = [pacman, cps1, galaxian, toaplan1, taitoF2];
