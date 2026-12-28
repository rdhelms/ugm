// The boards whose game sets UGM reads out of MAME's drivers (test/mame-sets.ts), and how each is: which of the drivers'
// sets the board's description runs, with which root, which of MAME's ROM regions fill which of its storages, and which
// bits of MAME's input ports its input bits are, in their order.
//
// Never a set: a bootleg or an altered copy (test/mame-sets.ts leaves those out by MAME's own words for them), and a game
// whose program is encrypted (issue 47).

import { CONTROL } from '../web/sets.ts';

export type Game = { year: string; name: string; parent: string | null; machine: string; input: string; cls: string; init: string; monitor: string; maker: string; title: string; flags: string };
// `or`: its names in the rest of the board's drivers, of which a set has the first that it finds; `others`: the controls (web/sets.ts, below 16, the first player's) that
// close bits which MAME's driver knows by a name of the game's own only (IPT_OTHER), by the bit; `absent`: what the board reads there in a game that has not the port, 0 if this does not say
export type Port = { tag: string; or?: string[]; bits: number; from?: number; others?: Record<number, number>; absent?: number };
export type Place = { name: string; at?: number; only?: string[]; inverted?: true; used?: number; halves?: true };
export type Board = {
  machine: string;
  sources: string[]; // paths in MAME's tree, each under the BSD 3-Clause License: those that hold the sets
  macros?: string[]; // the headers whose macros those use
  devices?: { source: string; roms: string; as: string }[]; // boards of the games with ROMs of their own: the source and the name of those, whose regions are here called `as`:region
  others?: string[]; // and those that say what else differs from game to game
  wiring: string; // the storage that takes the wiring (web/sets.ts)
  // MAME's region -> the board's storage, and where in it; `only`: in these of the drivers' machine configurations. Of several, the first for the set's.
  // `inverted`: the board knows by another storage when MAME gives the region's ROMs inverted.
  // `halves`: the region's ROMs hold half bytes, and each goes into the storage as it is, one after the other in MAME's order.
  // `used`: the board reads nothing from this byte of the region on, over whose ROMs MAME puts bytes of its own.
  storages: Record<string, Place | Place[]>;
  ports: Port[]; // the board's input bits, from bit 0 on
  axes?: string | { name: string; only: string[] }; // the storage that takes the cabinet's dials, trackballs and other controls that are no switches (machines/cabinet); `only`: in these of the drivers' machine configurations
  sticks?: string[]; // ports of a stick that the root takes from the pad itself
  controls?: Record<string, number>; // MAME's types of input that are another control here (web/sets.ts) than elsewhere: below 16, the player's own
  // Bits that MAME's driver makes in a function of its own, by that function's name: a byte of the wiring (web/sets.ts), or the bits of another port, whose bit 0 is the first of them or, without `first`, that have the same places.
  made?: Record<string, number | { port: string; first?: number }>;
  named?: Record<string, Record<number, string>>; // what the buttons of a set, and of those made from it, do where MAME does not say, by the control: as the game itself calls it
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

const galaga: Board = {
  machine: 'galaga-board',
  sources: ['src/mame/namco/galaga.cpp'],
  devices: ['50', '51', '52', '53', '54'].map((n) => ({ source: `src/mame/namco/namco${n}.cpp`, roms: `namco_${n}xx`, as: `n${n}xx` })),
  wiring: 'wiring',
  storages: {
    maincpu: { name: 'maincpu' }, sub: { name: 'sub' }, sub2: { name: 'sub2' }, gfx1: { name: 'gfx1' }, gfx2: { name: 'gfx2' }, gfx3: { name: 'gfx3', used: 0x7000 }, gfx4: { name: 'gfx4' }, proms: { name: 'proms' }, namco: { name: 'namco' }, '52xx': { name: 'speech' },
    'n50xx:mcu': { name: 'n50xx', only: ['bosco', 'xevious'] }, 'n51xx:mcu': { name: 'n51xx' }, 'n52xx:mcu': { name: 'n52xx', only: ['bosco'] }, 'n53xx:mcu': { name: 'n53xx', only: ['digdug'] },
    'n54xx:mcu': { name: 'n54xx', only: ['bosco', 'galaga', 'xevious'] },
  },
  ports: ['IN0', 'IN1', 'DSWA', 'DSWB'].map((tag) => ({ tag, bits: 8 })),
  // Super Xevious, whose board is Xevious's, is left out: the owner's yes to a board whose 50XX also checks for copies names Bosconian and Xevious (issue 47).
  takes: (g) => ({ 'bosco empty_init': 'bosconian', 'galaga init_galaga': 'galaga', 'xevious init_xevious': 'xevious', 'digdug empty_init': 'dig_dug' }[g.title.startsWith('Super Xevious') || g.title.includes('hack') ? '' : `${g.machine} ${g.init}`] ?? null),
};

// Which of the driver's machine configurations each root of the board stands for, and which of its init functions change
// nothing but what the storage `logic` says (test/mame-galaxian.ts). The others change the program or the graphics.
const GALAXIAN_ROOTS: Record<string, string> = { galaxian: 'galaxian', pisces: 'galaxian', mooncrst: 'galaxian', eagle: 'galaxian', scobra: 'galaxian_konami', turtles: 'galaxian_konami', theend: 'galaxian_konami', scramble: 'galaxian_konami', frogger: 'galaxian_konami(FROGGER = 1)' };
const GALAXIAN_INITS = ['galaxian', 'nolock', 'azurian', 'mooncrsu', 'pisces', 'scobra', 'calipso', 'turtles', 'theend', 'scramble', 'atlantis', 'quaak', 'frogger'];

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

// The root of machines/capcom-8bit for each of the drivers' machine configurations.
const CAPCOM_8BIT: Record<string, string> = { gunsmoke: 'capcom_z80(BOARD = 0, TURN = 3)', gng: 'capcom_6809', lwings: 'capcom_z80(TURN = 1)', sectionz: 'capcom_z80', trojan: 'capcom_speech' };

const capcom8bit: Board = {
  machine: 'capcom-8bit',
  sources: ['src/mame/capcom/gng.cpp', 'src/mame/capcom/gunsmoke.cpp', 'src/mame/capcom/lwings.cpp'],
  wiring: 'wiring',
  storages: {
    maincpu: { name: 'maincpu' }, audiocpu: { name: 'soundcpu' }, soundcpu: { name: 'soundcpu' }, adpcmcpu: { name: 'speechcpu' },
    chars: { name: 'characters' }, gfx1: { name: 'characters' }, tiles: { name: 'tiles' }, gfx2: { name: 'tiles' }, sprites: { name: 'sprites' }, gfx3: { name: 'sprites' },
    gfx4: { name: 'far_tiles' }, bgtiles: { name: 'map' }, gfx5: { name: 'map' },
    proms: { name: 'proms', only: ['gunsmoke'] }, // the others' PROMs time and order what capcom-8bit.ugm says in words
  },
  ports: ['SYSTEM', 'P1', 'P2', 'DSW1', 'DSW2', 'SERVICE', 'DSWA', 'DSWB'].map((tag) => ({ tag, bits: 8 })),
  takes: (g) => CAPCOM_8BIT[g.machine] ?? null,
};

// The root of machines/cave-68000 for each of the driver's machine configurations whose program and sprites are not encrypted.
const CAVE: Record<string, string> = {
  donpachi: 'cave_adpcm(TURN = 3)', ddonpach: 'cave(TURN = 3)', dfeveron: 'cave(TURN = 3)', esprade: 'cave(TURN = 3)', guwange: 'cave(TURN = 3)', uopoko: 'cave',
  gaia: 'cave(HEIGHT = 224, SOUND = 16000000)', korokoro: 'cave(WIDTH = 318, HEIGHT = 239)', crusherm: 'cave(WIDTH = 318, HEIGHT = 239)',
  hotdogst: 'cave_z80_ssg(TURN = 1)', metmqstr: 'cave_z80(WIDTH = 384, LEFT = 125, ACROSS = 512, SOUND1 = 2000000, SOUND2 = 2000000, FM_GAIN = 154, OKI_GAIN = 128)',
  tekkencw: 'cave_medal', tekkenbs: 'cave_medal', tjumpman: 'cave_medal',
  jumbogod: 'cave_medal(SOUND1 = 1055000)', pacslot: 'cave_medal(SOUND1 = 1055000)', paceight: 'cave_medal(SOUND1 = 1055000)', paccarn: 'cave_medal(SOUND1 = 1055000)',
};

const cave: Board = {
  machine: 'cave-68000',
  sources: ['src/mame/atlus/cave.cpp'],
  wiring: 'wiring',
  storages: {
    maincpu: { name: 'maincpu' }, sprites0: { name: 'sprites' }, layer0: { name: 'tiles' }, layer1: { name: 'tiles', at: 0x800000 }, layer2: { name: 'tiles', at: 0x1000000 },
    ymz: { name: 'ymz' }, oki1: { name: 'oki1' }, oki2: { name: 'oki2' }, audiocpu: { name: 'audiocpu' }, eeprom: { name: 'eeprom' },
  },
  ports: ['IN0', 'IN1', 'DSW'].map((tag) => ({ tag, bits: 16 })),
  made: { paccarn_bet4_r: { port: 'BET', first: 0 }, paccarn_bet8_r: { port: 'BET', first: 1 } },
  takes: (g) => (g.init === 'init_agallet' ? 'cave_z80(TURN = 3)' : CAVE[g.machine] ?? null),
};

// The root of machines/williams-6809 for each of the driver's machine configurations.
const WILLIAMS: Record<string, string> = {
  defender: 'williams_defender', jin: 'williams_defender(TURN = 1, WIDE = 1)', williams_b0: 'williams(BOARD = 1)', williams_b1: 'williams', joust: 'williams(BOARD = 3)', alienar: 'williams(BOARD = 3)',
  splat: 'williams(BOARD = 4)', bubbles: 'williams(BOARD = 5)', sinistar_upright: 'williams_speech',
};

const williams: Board = {
  machine: 'williams-6809',
  sources: ['src/mame/midway/williams.cpp'],
  wiring: 'wiring',
  storages: { maincpu: { name: 'maincpu' }, banked: { name: 'maincpu', at: 0x3000 }, soundcpu: { name: 'soundcpu' } },
  ports: [...['IN0', 'IN1', 'IN2'].map((tag) => ({ tag, bits: 8 })), ...['INP1', 'INP1A', 'INP2', 'INP2A'].map((tag) => ({ tag, bits: 4 }))],
  sticks: ['49WAYX', '49WAYY'],
  controls: { IPT_SERVICE: 14, IPT_SERVICE1: CONTROL.none }, // the button that steps through the settings, and the switch that says which way
  takes: (g) => {
    const root = WILLIAMS[g.machine];
    if (!root || g.init !== 'empty_init' || g.cls === 'conquest_state') return null;
    return g.machine === 'defender' && g.monitor === 'ROT270' ? 'williams_defender(TURN = 3)' : root;
  },
};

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

// What BOARD is in machines/irem-m62 for each of the driver's machine configurations; Lode Runner III's Japanese set has fewer sprites, and is 12.
const IREM_M62: Record<string, number> = { kungfum: 0, battroad: 1, ldrun: 2, ldrun4: 3, lotlot: 4, kidniki: 5, spelunkr: 6, spelunk2: 7, youjyudn: 8, horizon: 9, ldrun2: 10, ldrun3: 11 };

const iremM62: Board = {
  machine: 'irem-m62',
  sources: ['src/mame/irem/m62.cpp'],
  macros: ['src/mame/irem/iremipt.h'],
  wiring: 'wiring',
  storages: {
    maincpu: { name: 'maincpu' }, 'irem_audio:iremsound': { name: 'soundcpu' }, gfx1: { name: 'tiles' }, gfx2: { name: 'sprites' }, gfx3: { name: 'characters' },
    chr_color_proms: { name: 'proms' }, spr_color_proms: { name: 'proms', at: 0x400 }, fg_color_proms: { name: 'proms', at: 0x700 }, spr_height_prom: { name: 'proms', at: 0xa00 },
  },
  ports: ['SYSTEM', 'P1', 'P2', 'DSW1', 'DSW2'].map((tag) => ({ tag, bits: 8 })),
  takes: (g) => {
    const board = g.name === 'ldrun3j' ? 12 : IREM_M62[g.machine];
    if (board === undefined) return null;
    const set = [...(board ? [`BOARD = ${board}`] : []), ...({ ROT0: [], ROT90: ['TURN = 1'], ROT270: ['TURN = 3'] }[g.monitor] ?? [])];
    return `irem_m62${set.length ? `(${set.join(', ')})` : ''}`;
  },
};

// The value of BOARD for each of the drivers' machine configurations but Son Son's.
const CAPCOM_1984: Record<string, number> = { _1942: 0, vulgus: 1, exedexes: 2, higemaru: 3 };

const capcom1984: Board = {
  machine: 'capcom-1984',
  sources: ['1942', 'vulgus', 'exedexes', 'higemaru', 'sonson'].map((name) => `src/mame/capcom/${name}.cpp`),
  wiring: 'wiring',
  storages: {
    maincpu: { name: 'maincpu' }, audiocpu: { name: 'soundcpu' }, sprites: { name: 'sprites' }, chars: { name: 'characters' }, tiles: { name: 'tiles' },
    '32x32tiles': { name: 'tiles' }, '16x16tiles': { name: 'near_tiles' }, tilerom: { name: 'maps' }, proms: { name: 'proms', only: ['vulgus', 'exedexes', 'higemaru', 'sonson'] },
    gfx1: { name: 'characters' }, gfx2: { name: 'tiles' }, gfx3: { name: 'sprites' },
    palproms: { name: 'proms' }, charprom: { name: 'proms', at: 0x300 }, sprprom: { name: 'proms', at: 0x400 }, tileprom: { name: 'proms', at: 0x500 },
  },
  ports: [...['SYSTEM', 'P1', 'P2'].map((tag) => ({ tag, bits: 8 })), { tag: 'DSWA', or: ['DSW0', 'DSW1'], bits: 8 }, { tag: 'DSWB', or: ['DSW2', 'DSW1'], bits: 8 }],
  takes: (g) => {
    if (g.machine === 'sonson') return 'son_son';
    const board = CAPCOM_1984[g.machine];
    if (board === undefined) return null;
    const set = [...(board ? [`BOARD = ${board}`] : []), ...({ ROT0: [], ROT90: ['TURN = 1'], ROT270: ['TURN = 3'] }[g.monitor] ?? [])];
    return `capcom_1984${set.length ? `(${set.join(', ')})` : ''}`;
  },
};

// The value of BOARD for each of the drivers' machine configurations.
const IREM_M52: Record<string, number> = { m52: 0, m57: 1, yard: 2, travrusa: 3 };

const iremM52: Board = {
  machine: 'irem-m52',
  sources: ['m52', 'm57', 'm58', 'travrusa'].map((name) => `src/mame/irem/${name}.cpp`),
  macros: ['src/mame/irem/iremipt.h'],
  wiring: 'wiring',
  storages: {
    maincpu: { name: 'maincpu' }, 'irem_audio:iremsound': { name: 'soundcpu' }, tiles: { name: 'tiles' }, sprites: { name: 'sprites' }, proms: { name: 'proms' },
    tx: { name: 'tiles' }, sp: { name: 'sprites' }, bg0: { name: 'scenery' }, bg1: { name: 'scenery', at: 0x1000 }, bg2: { name: 'scenery', at: 0x2000 },
    tx_pal: { name: 'proms' }, spr_pal: { name: 'proms', at: 0x200 }, spr_clut: { name: 'proms', at: 0x220 }, bg_pal: { name: 'proms', at: 0x320 },
  },
  ports: [{ tag: 'IN0', or: ['SYSTEM'], bits: 8 }, { tag: 'IN1', or: ['P1'], bits: 8 }, { tag: 'IN2', or: ['P2'], bits: 8 }, { tag: 'DSW1', bits: 8 }, { tag: 'DSW2', bits: 8 }],
  takes: (g) => {
    const board = IREM_M52[g.machine];
    if (board === undefined || g.init !== 'empty_init') return null; // MotoRace USA's program is encrypted
    const set = [...(board ? [`BOARD = ${board}`] : []), ...(g.monitor === 'ROT270' ? ['TURN = 3'] : [])];
    return `irem_m52${set.length ? `(${set.join(', ')})` : ''}`;
  },
};

// The value of BOARD for each of the driver's machine configurations.
const TECMO: Record<string, number> = { rygar: 0, gemini: 1, silkworm: 2, silkwormp: 3 };

const tecmo: Board = {
  machine: 'tecmo-board',
  sources: ['src/mame/tecmo/tecmo.cpp'],
  wiring: 'wiring',
  storages: {
    maincpu: { name: 'maincpu' }, soundcpu: { name: 'soundcpu' }, txtiles: { name: 'characters' }, sprites: { name: 'sprites' }, fgtiles: { name: 'near_tiles' }, bgtiles: { name: 'far_tiles' },
    adpcm: { name: 'adpcm' },
  },
  ports: [...['JOY1', 'BUTTONS1', 'JOY2', 'BUTTONS2', 'SYS_0', 'SYS_1', 'SYS_2', 'SYS_3'].map((tag) => ({ tag, bits: 4 })), { tag: 'DSWA', bits: 8 }, { tag: 'DSWB', bits: 8 }],
  takes: (g) => {
    const board = TECMO[g.machine];
    if (board === undefined) return null;
    const set = [...(board ? [`BOARD = ${board}`] : []), ...(g.monitor === 'ROT90' ? ['TURN = 1'] : [])];
    return `tecmo${set.length ? `(${set.join(', ')})` : ''}`;
  },
};

// The root's parameters, where they are not its own values, for each of the driver's machine configurations: those of one 68000
// and an X1-010. Left out: the games whose board has a chip that their program checks, and those with a trackball or a gun.
export const SETA: Record<string, { CLOCK?: number; WIDTH?: number; HEIGHT?: number }> = {
  atehate: {}, blandia: {}, blockcar: { CLOCK: 8000000 }, daioh: {}, drgnunit: { CLOCK: 8000000 }, stg: { CLOCK: 8000000 }, qzkklogy: { CLOCK: 8000000 }, qzkklgy2: {},
  eightfrc: { HEIGHT: 224 }, extdwnhl: { WIDTH: 320 }, gundhara: {}, jjsquawk: {}, kamenrid: {}, madshark: { HEIGHT: 224 }, magspeed: {}, msgundam: {}, oisipuzl: { WIDTH: 320, HEIGHT: 224 },
  orbs: { CLOCK: 7159090, WIDTH: 304 }, rezon: {}, umanclub: {}, wits: { CLOCK: 8000000 }, wrofaero: {}, zingzip: {},
};

const seta: Board = {
  machine: 'seta',
  sources: ['src/mame/seta/seta.cpp'],
  wiring: 'wiring',
  storages: { maincpu: { name: 'maincpu' }, gfx1: { name: 'gfx1', inverted: true }, gfx2: { name: 'gfx2' }, gfx3: { name: 'gfx3' }, x1snd: { name: 'x1snd' } },
  ports: [...['P1', 'P2', 'COINS', 'EXTRA', 'P3', 'P4'].map((tag) => ({ tag, bits: 8 })), { tag: 'DSW', bits: 16 }],
  takes: (g) => {
    const has = SETA[g.machine];
    if (!has) return null;
    const turn = { ROT90: 1, ROT270: 3 }[g.monitor];
    const set = Object.entries({ ...has, ...(turn ? { TURN: turn } : {}) }).map(([name, value]) => `${name} = ${value}`);
    return `seta${set.length ? `(${set.join(', ')})` : ''}`;
  },
};

// The value of SOUND for each of the driver's machine configurations. Left out: a set of DownTown whose program somebody changed for a common stick.
const DOWNTOWN: Record<string, number> = { tndrcade: 1, twineagl: 0, downtown: 0, metafox: 0, arbalest: 0, calibr50: 2, usclssic: 2 };

const downtown: Board = {
  machine: 'downtown',
  sources: ['src/mame/seta/downtown.cpp'],
  wiring: 'wiring',
  storages: {
    maincpu: { name: 'maincpu' }, sub: { name: 'sub' }, sprites: { name: 'gfx1' }, tiles: { name: 'gfx2' }, proms: { name: 'proms' }, x1snd: { name: 'x1snd' },
  },
  ports: [
    ...['P1', 'P2', 'COINS'].map((tag) => ({ tag, bits: 8 })), { tag: 'BUTTONS', bits: 8 }, { tag: 'nothing', bits: 16 }, { tag: 'DSW', bits: 16 },
    { tag: 'ROT1', or: ['TRACK1_X'], bits: 8 }, { tag: 'ROT2', or: ['TRACK1_Y'], bits: 8 }, { tag: 'TRACK2_X', bits: 8 }, { tag: 'TRACK2_Y', bits: 8 },
  ],
  axes: 'turns',
  takes: (g) => {
    const sound = DOWNTOWN[g.machine];
    if (sound === undefined || g.name === 'downtownj') return null;
    const set = Object.entries({ ...(sound ? { SOUND: sound } : {}), ...(['tndrcade', 'metafox', 'arbalest'].includes(g.machine) ? { HEIGHT: 224 } : {}), ...(g.monitor === 'ROT270' ? { TURN: 3 } : {}) });
    return `downtown(${set.map(([name, value]) => `${name} = ${value}`).join(', ')})`;
  },
};

// The value of CPU for each of the driver's machine configurations. Left out: the environmental Discs of Tron and NFL Football, for their
// further sound boards, and Draw Poker.
const MCR: Record<string, number> = { mcr_90009: 0, mcr_90010: 1, mcr_90010_tt: 1, mcr_91475: 2, mcr_91490: 3, mcr_91490_tcs: 3 };

const mcr: Board = {
  machine: 'mcr',
  sources: ['src/mame/midway/mcr.cpp'],
  devices: [{ source: 'src/mame/midway/midway.cpp', roms: 'midway_ssio', as: 'ssio' }],
  wiring: 'wiring',
  storages: {
    maincpu: { name: 'maincpu' }, gfx1: { name: 'tiles' }, gfx2: { name: 'sprites' }, 'ssio:cpu': { name: 'ssio' }, 'tcs:cpu': { name: 'squeak', at: -0x8000 },
    'ssio:proms': { name: 'proms', only: Object.keys(MCR).filter((x) => x !== 'mcr_91490_tcs') },
  },
  ports: [
    ...['ssio:IP0', 'ssio:IP1', 'ssio:IP2', 'ssio:IP3', 'ssio:IP4'].map((tag) => ({ tag, bits: 8 })),
    { tag: 'ssio:IP1.ALT', or: ['ssio:IP1.ALT1', 'DIAL', 'DIAL2'], bits: 8 }, { tag: 'ssio:IP2.ALT', or: ['ssio:IP2.ALT1'], bits: 8 },
    { tag: 'ssio:IP1.ALT2', bits: 8 }, { tag: 'ssio:IP2.ALT2', bits: 8 }, { tag: 'nothing', bits: 24 },
  ],
  axes: 'turns',
  takes: (g) => {
    const cpu = MCR[g.machine];
    if (cpu === undefined) return null;
    const turn = [/ROT90|SWAP_XY/, /ROT90|FLIP_X/, /FLIP_Y/].reduce((n, how, k) => n + (how.test(g.monitor) ? 1 << k : 0), 0);
    const set = [...(cpu === 1 ? [] : [`CPU = ${cpu}`]), ...(turn ? [`ORIENTATION = ${turn}`] : [])];
    return `mcr${set.length ? `(${set.join(', ')})` : ''}`;
  },
};

const astrocadeArcade: Board = {
  machine: 'astrocade-arcade',
  sources: ['src/mame/midway/astrocde.cpp'],
  wiring: 'wiring',
  storages: { maincpu: { name: 'maincpu' } },
  ports: ['P1HANDLE', 'P2HANDLE', 'P3HANDLE', 'P4HANDLE'].map((tag) => ({ tag, bits: 8 })),
  // Without the boards that speak (Wizard of Wor, Gorf), those of 16 colours, and those with trackballs or recordings of sounds.
  named: { robby: { 4: 'Magic' } },
  takes: (g) => (g.machine === 'robby' ? 'astrocade_stereo' : g.machine === 'spacezap' ? 'astrocade_mono' : null),
};

// Without Mouse Trap, whose sound board speaks. Side Trak's sprites are 16, Targ's and Spectar's 32, and the others' 64.
const EXIDY_6502: Record<string, string> = {
  sidetrac: 'exidy_tones(GAME = 0, SPRITES = 512, COLORS = 0xf8dcb8)', targ: 'exidy_tones(COLORS = 0x54ee6b, TARG = 1)', spectar: 'exidy_tones(COLORS = 0xdaee61)',
  venture: 'exidy_music(WATCHED = 4)', teetert: 'exidy_dial', pepper2: 'exidy_music(GAME = 3, WATCHED = 20)', fax: 'exidy_music(GAME = 4, ROM = 229376, WATCHED = 4)',
};
const EXIDY_1977 = ['circus', 'robotbwl', 'crash', 'ripcord'];
const exidy1977: Board = {
  machine: 'exidy-1977',
  sources: ['src/mame/exidy/circus.cpp'],
  wiring: 'wiring',
  storages: {
    maincpu: { name: 'maincpu', at: -0x1000 }, gfx1: { name: 'characters' }, gfx2: [{ name: 'sprites', only: ['robotbwl'], inverted: true }, { name: 'sprites' }],
  },
  ports: [{ tag: 'INPUTS', bits: 8, others: { 2: 7, 3: 6 } }, { tag: 'DSW', bits: 8 }, { tag: 'PADDLE', bits: 8 }], // Robot Bowl's buttons that curve the ball's way to the right and to the left
  axes: 'turns',
  named: { crash: { 4: 'Go faster' }, ripcord: { 4: 'Jump', 5: 'Pull the ring' }, robotbwl: { 4: 'Roll', 5: 'Roll' } },
  takes: (g) => (EXIDY_1977.includes(g.machine) ? `exidy_1977(GAME = ${EXIDY_1977.indexOf(g.machine)})` : null),
};

const exidy6502: Board = {
  machine: 'exidy-6502',
  sources: ['src/mame/exidy/exidy.cpp'],
  wiring: 'wiring',
  storages: {
    maincpu: [{ name: 'maincpu', only: ['sidetrac', 'targ', 'spectar'] }, { name: 'maincpu', at: -0x8000 }],
    gfx1: { name: 'gfx1' }, targ: { name: 'targ' }, 'soundbd:audiocpu': { name: 'audiocpu', at: -0x5800 },
  },
  ports: ['DSW', 'IN0', 'INTSOURCE', 'IN2', 'IN3', 'IN4'].map((tag) => ({ tag, bits: 8, ...(tag === 'IN3' ? { or: ['DIAL'] } : {}) })),
  axes: 'turns',
  made: { intsource_coins_r: CONTROL.none, spectar_coins_r: CONTROL.none, teetert_input_r: CONTROL.none },
  named: { fax: { 4: 'A', 5: 'B', 6: 'C', 7: 'D' }, sidetrac: { 4: 'Go faster' } },
  takes: (g) => EXIDY_6502[g.machine] ?? null,
};

const gridlee: Board = {
  machine: 'gridlee',
  sources: ['src/mame/midway/gridlee.cpp'],
  wiring: 'wiring',
  storages: { maincpu: { name: 'maincpu', at: -0xa000 }, gfx1: { name: 'gfx1' }, proms: { name: 'proms' } },
  ports: ['TRACK0_Y', 'TRACK0_X', 'TRACK1_Y', 'TRACK1_X', 'IN0', 'IN1', 'DSW', 'IN2'].map((tag) => ({ tag, bits: 8 })),
  axes: 'turns',
  named: { gridlee: { 4: 'Fire' } },
  takes: () => 'gridlee',
};

// Mr. Do! in the sets whose PAL MAME describes: Taito's. For the others MAME gives the answer that the program looks for, not what the PAL
// makes. Dorodon, on Lady Bug's board, is encrypted.
const ladyBug: Board = {
  machine: 'lady-bug',
  sources: ['src/mame/universal/ladybug.cpp', 'src/mame/universal/mrdo.cpp'],
  wiring: 'wiring',
  storages: {
    maincpu: { name: 'maincpu' }, gfx1: { name: 'tiles' }, gfx2: [{ name: 'sprites', only: ['ladybug'] }, { name: 'tiles', at: 0x2000 }], gfx3: { name: 'sprites' }, proms: { name: 'proms' },
  },
  ports: [
    // Lady Bug's cabinet has one stick for both players
    { tag: 'CONTP1', or: ['IN0', 'P1'], bits: 5 }, { tag: 'IN0', or: ['P1'], bits: 3, from: 5 }, { tag: 'CONTP1', or: ['IN1', 'P2'], bits: 5 }, { tag: 'IN1', or: ['P2'], bits: 3, from: 5 },
    { tag: 'DSW0', or: ['DSW1'], bits: 8 }, { tag: 'DSW2', or: ['DSW1'], bits: 8 }, { tag: 'IN2', bits: 8 }, { tag: 'COIN', bits: 2 },
  ],
  takes: (g) => {
    if (!['ladybug_state', 'mrdot_state'].includes(g.cls)) return null;
    const set = [...(g.machine === 'mrdo' ? ['BOARD = 1'] : []), ...(g.monitor === 'ROT270' ? ['TURN = 3'] : [])];
    return `lady_bug${set.length ? `(${set.join(', ')})` : ''}`;
  },
};

const MCR3: Record<string, number> = { mono_tcs: 0, mono_sg: 0, spyhunt: 1, mcrscroll: 1 };

// Left out: Max RPM, whose gear shift MAME's own words call a hack, and Turbo Tag, a prototype with a bad ROM.
const mcr3: Board = {
  machine: 'mcr3',
  sources: ['src/mame/midway/mcr3.cpp'],
  devices: [{ source: 'src/mame/midway/midway.cpp', roms: 'midway_ssio', as: 'ssio' }],
  wiring: 'wiring',
  storages: {
    maincpu: { name: 'maincpu', used: 0xe000 }, gfx1: { name: 'tiles', inverted: true }, gfx2: { name: 'sprites' }, gfx3: { name: 'characters' }, 'ssio:cpu': { name: 'ssio' }, 'tcs:cpu': { name: 'squeak', at: -0x8000 },
    'sg:cpu': { name: 'samples' }, 'csd:cpu': { name: 'samples' }, 'ssio:proms': { name: 'proms', only: ['spyhunt', 'mcrscroll'] },
  },
  ports: [
    ...[0, 1, 2, 3, 4].map((k) => ({ tag: `MONO.IP${k}`, or: [`ssio:IP${k}`], bits: 8 })),
    { tag: 'MONO.IP1.ALT1', or: ['MONO.IP0.ALT', 'ssio:IP2.ALT'], bits: 8 }, { tag: 'MONO.IP1.ALT2', bits: 8 }, { tag: 'MONO.IP2.ALT1', bits: 8 }, { tag: 'MONO.IP2.ALT2', bits: 8 }, { tag: 'nothing', bits: 24 },
  ],
  axes: 'turns',
  takes: (g) => {
    const board = MCR3[g.machine];
    if (board === undefined) return null;
    const turn = [/ROT90|SWAP_XY/, /ROT90|FLIP_X/, /FLIP_Y/].reduce((n, how, k) => n + (how.test(g.monitor) ? 1 << k : 0), 0);
    const set = [...(board ? [`BOARD = ${board}`] : []), ...(turn ? [`ORIENTATION = ${turn}`] : [])];
    return `mcr3${set.length ? `(${set.join(', ')})` : ''}`;
  },
};

const SNK68: Record<string, number> = { pow: 0, streetsm: 1, searchar: 2 };

const snk68: Board = {
  machine: 'snk68',
  sources: ['src/mame/snk/snk68.cpp'],
  wiring: 'wiring',
  storages: { maincpu: { name: 'maincpu' }, soundcpu: { name: 'soundcpu' }, tiles: { name: 'characters' }, sprites: { name: 'sprites' }, upd: { name: 'samples' } },
  ports: [...['P1', 'P2', 'SYSTEM'].map((tag) => ({ tag, bits: 8 })), ...['DSW1', 'DSW2'].map((tag) => ({ tag, bits: 8, from: 8 })), ...['ROT1', 'ROT2'].map((tag) => ({ tag, bits: 4 }))],
  axes: 'turns',
  takes: (g) => {
    const board = SNK68[g.machine];
    return board === undefined ? null : `snk68(BOARD = ${board}${g.monitor === 'ROT90' ? ', TURN = 1' : ''})`;
  },
};

// The roots' BOARD and SOUND for each of the driver's machine configurations.
const SNK_Z80: Record<string, [board: number, sound: number]> = {
  marvins: [0, 0], vangrd2: [1, 0], jcross: [2, 1], sgladiat: [3, 1], hal21: [4, 2], aso: [5, 3], tnk3: [6, 4], athena: [7, 5], fitegolf: [7, 6], countryc: [7, 6], ikari: [8, 5], victroad: [8, 7],
  bermudat: [9, 7], chopper1: [9, 8], psychos: [10, 7], gwar: [11, 7], gwara: [12, 7], choppera: [13, 8], tdfever: [14, 7], tdfever2: [14, 9],
};
const BONUS = { port: 'BONUS' };

// Left out: Mad Crusher, whose board differs, and the second set of version 2 of Fighting Golf, whose sprites MAME moves by a pixel without knowing why.
const snkZ80: Board = {
  machine: 'snk-z80',
  sources: ['src/mame/snk/snk.cpp'],
  wiring: 'wiring',
  storages: {
    maincpu: { name: 'maincpu' }, sub: { name: 'sub' }, audiocpu: { name: 'soundcpu' }, ym2: { name: 'samples' }, tx_tiles: { name: 'characters' }, fg_tiles: { name: 'front_tiles' }, bg_tiles: { name: 'tiles' },
    sp16_tiles: { name: 'small_sprites' }, sp32_tiles: { name: 'large_sprites' }, proms: { name: 'proms' },
  },
  ports: [
    ...['IN0', 'IN1', 'IN2', 'IN3', 'IN4', 'IN5'].map((tag) => ({ tag, bits: 8 })), { tag: 'IN6', or: ['TRACKBALLX1'], bits: 8 }, { tag: 'IN7', or: ['TRACKBALLY1'], bits: 8 }, { tag: 'IN8', or: ['TRACKBALLX2'], bits: 8 },
    { tag: 'IN9', or: ['TRACKBALLY2'], bits: 8 }, { tag: 'DSW1', bits: 8 }, { tag: 'DSW2', bits: 8 },
  ],
  axes: 'turns',
  made: {
    sound_busy_r: 0x50, pending_r: 0x50, 'snk_bonus_r<0xc0>': BONUS, 'snk_bonus_r<0x01>': BONUS, 'snk_bonus_r<0x04>': BONUS, 'snk_bonus_r<0x30>': BONUS, 'gwar_rotary<0>': { port: 'P1ROT', first: 0 }, 'gwar_rotary<1>': { port: 'P2ROT', first: 0 },
    countryc_trackball_x: 0x40, countryc_trackball_y: 0x40,
  },
  takes: (g) => {
    const of = SNK_Z80[g.machine];
    return of && `snk_z80(BOARD = ${of[0]}, SOUND = ${of[1]}${g.monitor === 'ROT90' ? ', TURN = 1' : g.monitor === 'ROT270' ? ', TURN = 3' : ''})` || null;
  },
};

// By the driver's init function: the key chip of the game's board, and how its controls reach the HD63701.
const NAMCO_KEYS: Record<string, string[]> = {
  shadowld: [], quester: ['CONTROLS = 1'], berabohm: ['CONTROLS = 2'], faceoff: ['CONTROLS = 3'],
  dspirit: ['KEY = 1', 'ID = 54'], wldcourt: ['KEY = 1', 'ID = 53'], blazer: ['KEY = 1', 'ID = 19'], puzlclub: ['KEY = 1', 'ID = 53'],
  pacmania: ['KEY = 2', 'ID = 18'], alice: ['KEY = 2', 'ID = 37'], galaga88: ['KEY = 2', 'ID = 49'], ws: ['KEY = 2', 'ID = 7'], bakutotu: ['KEY = 2', 'ID = 34'],
  splatter: ['KEY = 3', 'ID = 181', 'READS = 3', 'NOISE = 4'], rompers: ['KEY = 3', 'ID = 182', 'READS = 7'], blastoff: ['KEY = 3', 'ID = 183', 'READS = 0', 'NOISE = 7', 'KEEPS = 3', 'SWAPS = 5'],
  ws89: ['KEY = 3', 'ID = 184', 'READS = 2'], tankfrce: ['KEY = 3', 'ID = 185', 'READS = 5', 'KEEPS = 1', 'LOW = 2'], tankfrc4: ['KEY = 3', 'ID = 185', 'READS = 5', 'KEEPS = 1', 'LOW = 2', 'CONTROLS = 3'],
  dangseed: ['KEY = 3', 'ID = 52', 'READS = 6', 'KEEPS = 5', 'LOW = 0', 'HIGH = 4'], pistoldm: ['KEY = 3', 'ID = 53', 'READS = 1', 'NOISE = 2', 'KEEPS = 0', 'LOW = 4'],
  ws90: ['KEY = 3', 'ID = 54', 'READS = 4', 'KEEPS = 7', 'LOW = 3'], soukobdx: ['KEY = 3', 'ID = 55', 'READS = 2', 'NOISE = 3', 'KEEPS = 0', 'LOW = 4'],
};

const namcoSystem1: Board = {
  machine: 'namco-system1',
  sources: ['src/mame/namco/namcos1.cpp'],
  wiring: 'wiring',
  storages: {
    user1: { name: 'maincpu' }, audiocpu: { name: 'audiocpu' }, mcu: { name: 'mcu' }, voice: { name: 'voices' }, 'c123tmap:mask': { name: 'mask' }, c123tmap: { name: 'tiles' }, sprite: { name: 'sprites' },
  },
  ports: [...['CONTROL0', 'CONTROL1', 'COIN', 'DIPSW'].map((tag) => ({ tag, bits: 8 })), { tag: 'IN0', or: ['PADDLE0'], bits: 8 }, { tag: 'IN1', or: ['PADDLE1'], bits: 8 }, ...['IN2', 'IN3'].map((tag) => ({ tag, bits: 8 }))],
  axes: 'turns',
  takes: (g) => {
    const turn = ['ROT0', 'ROT90', 'ROT180', 'ROT270'].indexOf(g.monitor);
    const params = [...NAMCO_KEYS[g.init.replace('init_', '')], ...(turn ? [`TURN = ${turn}`] : [])];
    return `namco_system1${params.length ? `(${params.join(', ')})` : ''}`;
  },
};

const NAMCO_8BIT: Record<string, number> = { pacland: 0, skykid: 1, baraduke: 2 };

const namco8bit: Board = {
  machine: 'namco-8bit',
  sources: ['baraduke', 'namcos86', 'pacland', 'skykid'].map((f) => `src/mame/namco/${f}.cpp`),
  wiring: 'wiring',
  storages: {
    maincpu: { name: 'maincpu' }, cpu1: { name: 'maincpu' }, user1: { name: 'maincpu', at: 0x10000 }, cpu2: { name: 'sub' }, mcu: { name: 'mcu' }, mcusub: { name: 'mcusub' }, namco2: { name: 'samples' }, chars: { name: 'characters' },
    fg_chars: { name: 'characters' }, tiles: { name: 'tiles', used: 0xc000 }, bg_chars: { name: 'tiles' }, gfx1: { name: 'tiles' }, gfx2: { name: 'more_tiles' }, sprites: [{ name: 'sprites', only: ['skykid'], used: 0x8000 }, { name: 'sprites' }], gfx3: { name: 'sprites' }, proms: { name: 'proms' },
  },
  ports: [
    { tag: 'DSWA', bits: 8 }, { tag: 'DSWB', bits: 8 }, { tag: 'EDGE', or: ['BUTTON2'], bits: 8 }, { tag: 'IN0', or: ['SYSTEM'], bits: 8 }, { tag: 'IN1', or: ['P1'], bits: 8 }, { tag: 'IN2', or: ['P2'], bits: 8 }, { tag: 'nothing', bits: 16 },
  ],
  takes: (g) => {
    const turn = ['ROT0', 'ROT90', 'ROT180', 'ROT270'].indexOf(g.monitor);
    const set = [`VIDEO = ${NAMCO_8BIT[g.machine] ?? 3}`, ...(turn ? [`TURN = ${turn}`] : [])];
    return `namco_8bit(${set.join(', ')})`;
  },
};

const namcoMappy: Board = {
  machine: 'namco-mappy',
  sources: ['src/mame/namco/mappy.cpp'],
  macros: ['src/mame/namco/mappy.h'],
  wiring: 'wiring',
  storages: {
    maincpu: { name: 'maincpu' }, sub: { name: 'sub' }, sub2: { name: 'sub2' }, gfx1: { name: 'characters', inverted: true }, gfx2: { name: 'sprites' }, proms: { name: 'proms' }, namco: { name: 'waves' },
  },
  ports: [...['P1', 'P2', 'BUTTONS', 'COINS'].map((tag) => ({ tag, bits: 4 })), { tag: 'DSW1', bits: 8 }, { tag: 'DSW2', bits: 8 }, { tag: 'DSW0', bits: 4 }],
  takes: (g) => {
    const video = g.machine === 'phozon' ? 2 : ['superpac', 'pacnpal', 'grobda'].includes(g.machine) ? 0 : 1;
    return g.maker.startsWith('bootleg') ? null : `namco_mappy(VIDEO = ${video})`;
  },
};

// The root of machines/toaplan2 for each of the driver's machine configurations that it describes.
const TOAPLAN2: Record<string, string> = {
  truxton2: 'toaplan2(FM_GAIN = 256, SPEECH_GAIN = 256, TURN = 3)', snowbro2: 'toaplan2', pipibibs: 'toaplan2_opl', mahoudai: 'raizing', shippumd: 'raizing',
  bgaregga: 'raizing(FM = 4000000, SPEECH = 2000000, FM_GAIN = 90, SPEECH_GAIN = 179, FIRST = 0, TABLES = 1)', batrider: 'raizing_two', bbakraid: 'raizing_ymz',
};

const toaplan2: Board = {
  machine: 'toaplan2',
  sources: ['src/mame/toaplan/toaplan2.cpp'],
  macros: ['src/mame/toaplan/toaplipt.h'],
  wiring: 'wiring',
  storages: {
    maincpu: { name: 'maincpu' }, audiocpu: { name: 'audiocpu' }, gp9001_0: { name: 'gfx' }, text: { name: 'text' }, oki1: { name: 'oki1' }, oki2: { name: 'oki2' }, ymz: { name: 'ymz' },
    eeprom: { name: 'eeprom' },
  },
  ports: [{ tag: 'IN1', or: ['IN'], bits: 16 }, { tag: 'IN2', or: ['SYS-DSW'], bits: 16 }, { tag: 'SYS', or: ['DSW'], bits: 16 }, ...['DSWA', 'DSWB', 'JMPR', 'IN3', 'IN4'].map((tag) => ({ tag, bits: 16 }))],
  takes: (g) => (g.maker.startsWith('bootleg') ? null : TOAPLAN2[g.machine] ?? null),
};

// The root of machines/taito-x for each of the driver's machine configurations that it describes; Superman's board has a processor of its own that answers for its controls.
const TAITO_X: Record<string, string> = { daisenpu: 'taito_x_opm', gigandes: 'taito_x', kyustrkr: 'taito_x(TURN = 2)', ballbros: 'taito_x' };

const taitoX: Board = {
  machine: 'taito-x',
  sources: ['src/mame/taito/taito_x.cpp'],
  macros: ['src/mame/taito/taitoipt.h'],
  wiring: 'wiring',
  storages: { maincpu: { name: 'maincpu' }, audiocpu: { name: 'audiocpu' }, gfx1: { name: 'gfx1' }, 'ymsnd:adpcma': { name: 'adpcma' }, 'ymsnd:adpcmb': { name: 'adpcmb' } },
  ports: ['DSWA', 'DSWB', 'IN0', 'IN1', 'IN2'].map((tag) => ({ tag, bits: 8 })),
  takes: (g) => TAITO_X[g.machine] ?? null,
};

// The root of machines/tnzs for each of the driver's machine configurations, without what turns the monitor. The 8742 of Arkanoid's board has not been read out.
const TNZS: Record<string, string> = { tnzs: 'tnzs_opn', extrmatn: 'tnzs_opn', plumppop: 'tnzs_opn', arknoid2: 'tnzs_opn(CHIP = 2)', insectx: 'tnzs_opn(CHIP = 0)', kageki: 'tnzs_opn(CHIP = 0, VOICE = 1)', tnzsb: 'tnzs_sound', kabukiz: 'tnzs_sound(BANKED = 1)' };

const tnzs: Board = {
  machine: 'tnzs',
  sources: ['src/mame/taito/tnzs.cpp'],
  macros: ['src/mame/taito/taitoipt.h'],
  wiring: 'wiring',
  storages: {
    maincpu: { name: 'maincpu' }, sub: { name: 'sub' }, mcu: { name: 'mcu', only: ['tnzs', 'extrmatn', 'plumppop'] }, audiocpu: { name: 'audiocpu' }, gfx1: { name: 'gfx1' }, proms: { name: 'proms' }, samples: { name: 'samples' },
  },
  ports: [...['DSWA', 'DSWB', 'IN0', 'IN1', 'IN2'].map((tag) => ({ tag, bits: 8 })), { tag: 'COIN1', bits: 1 }, { tag: 'COIN2', bits: 1 }, { tag: 'nothing', bits: 6 }, { tag: 'AN1', bits: 8 }, { tag: 'AN2', bits: 8 }],
  axes: 'turns',
  takes: (g) => {
    const root = TNZS[g.machine];
    const turn = /ROT90/.test(g.monitor) ? 'TURN = 1' : /ROT270/.test(g.monitor) ? 'TURN = 3' : '';
    return !root ? null : !turn ? root : root.endsWith(')') ? `${root.slice(0, -1)}, ${turn})` : `${root}(${turn})`;
  },
};

// The root for each of the driver's machine configurations. Left out: the games of the Bubble System, whose memory a microcontroller reads that nobody has read out.
const NEMESIS: Record<string, string> = {
  nemesis: 'nemesis', gx400: 'nemesis', konamigt: 'nemesis', rf2_gx400: 'nemesis', salamand: 'salamander', blkpnthr: 'salamander', citybomb: 'salamander(OPL = 1, TURN = 3)', nyanpani: 'salamander(OPL = 1)',
  hcrash: 'salamander(SLOW = 1)',
};

const nemesis: Board = {
  machine: 'nemesis',
  sources: ['src/mame/konami/nemesis.cpp'],
  macros: ['src/mame/konami/konamipt.h'],
  wiring: 'wiring',
  storages: { maincpu: { name: 'maincpu' }, audiocpu: { name: 'soundcpu' }, k005289: { name: 'waves' }, k007232: { name: 'samples' }, vlm: { name: 'voices' } },
  ports: [
    ...['IN0', 'IN1', 'IN2', 'DSW0', 'DSW1', 'TEST', 'IN3', 'nothing', 'WHEEL', 'ACCEL'].map((tag) => ({ tag, bits: 8 })), { tag: 'nothing', bits: 16 },
  ],
  axes: 'turns',
  takes: (g) => (NEMESIS[g.machine] ? (g.monitor === 'ROT90' ? 'nemesis(TURN = 1)' : NEMESIS[g.machine]) : null),
};

// The driver's machine configurations whose games have no microcontroller and are not encrypted.
const IREM_M72 = ['rtype', 'm81_xmultipl', 'm81_dbreed', 'm81_hharry', 'm82', 'hharryu', 'rtype2', 'poundfor'];

const iremM72: Board = {
  machine: 'irem-m72',
  sources: ['src/mame/irem/m72.cpp'],
  macros: ['src/mame/irem/iremipt.h', 'src/mame/irem/m72.h'],
  wiring: 'wiring',
  storages: {
    maincpu: { name: 'maincpu' }, soundcpu: { name: 'soundcpu' }, sprites: { name: 'sprites' }, sprites2: { name: 'more' }, gfx2: { name: 'tiles' }, gfx3: { name: 'tiles2', only: ['rtype', 'm81_xmultipl'] }, samples: { name: 'samples' },
  },
  ports: [...['IN0', 'IN1', 'DSW', 'nothing'].map((tag) => ({ tag, bits: 16 })), ...['TRACK0_X', 'TRACK0_Y', 'TRACK1_X', 'TRACK1_Y'].map((tag) => ({ tag, bits: 8 }))],
  axes: 'turns',
  takes: (g) => (IREM_M72.includes(g.machine) ? (g.monitor === 'ROT270' ? 'irem_m72(TURN = 3)' : 'irem_m72') : null),
};

const KONAMI_TMNT: Record<string, string> = { tmnt: 'konami_tmnt', mia: 'konami_mia', cuebrick: 'cue_brick' };

const KONAMI_053251: Record<string, string> = { punkshot: 'punk_shot', lgtnfght: 'lightning_fighters', blswhstl: 'bells_and_whistles', thndrx2: 'thunder_cross_ii' };
const konami053251: Board = {
  machine: 'konami-053251',
  sources: ['src/mame/konami/tmnt2.cpp'],
  macros: ['src/mame/konami/konamipt.h'],
  wiring: 'wiring',
  storages: { maincpu: { name: 'maincpu' }, audiocpu: { name: 'soundcpu' }, k052109: { name: 'tiles' }, k051960: { name: 'sprites' }, k053245: { name: 'sprites' }, k053260: { name: 'samples' }, eeprom: { name: 'eeprom' } },
  ports: [
    { tag: 'DSW1_DSW2', or: ['P1_COINS', 'COINS'], bits: 16 }, { tag: 'COINS_DSW3', or: ['P2_EEPROM', 'P1'], bits: 16 }, { tag: 'P3_P4', or: ['P2'], bits: 16 }, { tag: 'P1_P2', or: ['DSW1'], bits: 16 },
    { tag: 'DSW2', bits: 16 }, { tag: 'DSW3', bits: 16 },
  ],
  takes: (g) => KONAMI_053251[g.machine] ?? null, // the others have a chip that works out part of what is shown, or pictures that turn, neither of which is described
};
const konamiTmnt: Board = {
  machine: 'konami-tmnt',
  sources: ['src/mame/konami/tmnt.cpp'],
  macros: ['src/mame/konami/konamipt.h'],
  wiring: 'wiring',
  storages: {
    maincpu: { name: 'maincpu' }, audiocpu: { name: 'soundcpu' }, k052109: { name: 'tiles' }, k051960: { name: 'sprites' }, proms: { name: 'prom', only: ['tmnt'] }, k007232: { name: 'samples' }, upd: { name: 'speech' }, title: { name: 'song' },
  },
  ports: ['COINS', 'P1', 'P2', 'P3', 'DSW1', 'DSW2', 'P4', 'DSW3'].map((tag) => ({ tag, bits: 8 })),
  takes: (g) => KONAMI_TMNT[g.machine] ?? null,
};

const KONAMI_052001: Record<string, string> = { aliens: 'konami_aliens', crimfght: 'crime_fighters', scontra: 'super_contra', gbusters: 'gang_busters', blockhl: 'block_hole' };

const konami052001: Board = {
  machine: 'konami-052001',
  sources: ['aliens', 'crimfght', 'thunderx', 'blockhl'].map((x) => `src/mame/konami/${x}.cpp`),
  macros: ['src/mame/konami/konamipt.h'],
  wiring: 'wiring',
  storages: { maincpu: { name: 'maincpu' }, audiocpu: { name: 'soundcpu' }, k052109: { name: 'tiles' }, k051960: { name: 'sprites' }, k007232: { name: 'samples' } },
  ports: ['SYSTEM', 'P1', 'P2', 'P3', 'P4', 'DSW1', 'DSW2', 'DSW3'].map((tag) => ({ tag, bits: 8 })),
  takes: (g) => KONAMI_052001[g.machine] ?? null, // Thunder Cross's games run a program on a 052591, which is not described
};

const starfire: Board = {
  machine: 'starfire',
  sources: ['src/mame/exidy/starfire.cpp'],
  wiring: 'wiring',
  storages: { maincpu: { name: 'maincpu' } },
  ports: [{ tag: 'DSW', bits: 8 }, { tag: 'SYSTEM', bits: 8 }, { tag: 'STICKZ', or: ['P1'], bits: 8 }, { tag: 'STICKX', or: ['P2'], bits: 8 }, { tag: 'STICKY', bits: 8 }],
  axes: 'turns',
  named: { starfire: { 4: 'Fire', 5: 'Faster', 6: 'Slower' }, fireone: { 4: 'Fire', 5: 'Dive' } },
  takes: (g) => (g.machine === 'starfire' ? 'starfire' : g.machine === 'fireone' ? 'starfire(GAME = 1)' : null),
};

const victory: Board = {
  machine: 'victory',
  sources: ['src/mame/exidy/victory.cpp'],
  wiring: 'wiring',
  storages: { maincpu: { name: 'maincpu' }, 'soundbd:audiocpu': { name: 'audiocpu', at: -0xb000 } },
  ports: ['SW2', 'SW1', 'DIAL', 'COIN', 'BUTTONS'].map((tag) => ({ tag, bits: 8 })),
  axes: 'turns',
  takes: () => 'victory',
};

// Showdown's version 4.0 is one that MAME does not run.
const exidy440: Board = {
  machine: 'exidy-440',
  sources: ['src/mame/exidy/exidy440.cpp'],
  others: ['src/mame/exidy/exidy440.cpp'],
  wiring: 'wiring',
  storages: { maincpu: { name: 'maincpu', at: -0x8000 }, '440audio:audiocpu': { name: 'audiocpu' }, '440audio:samples': { name: 'samples' } },
  ports: ['IN0', 'IN1', 'IN2', 'IN3', 'AN0', 'AN1', 'IN4'].map((tag) => ({ tag, bits: 8 })),
  axes: 'turns',
  made: { firq_beam_r: CONTROL.none, firq_vblank_r: CONTROL.none, hitnmiss_button1_r: 4 },
  takes: (g) => {
    if (g.machine === 'topsecex') return 'exidy_440_top_secret';
    const set = { init_claypign: 'ANSWER = 0x76', init_showdown: 'CHECK = 1', init_yukon: 'CHECK = 1' }[g.init] ?? (g.input === 'whodunit' ? 'BLANK_TWICE = 1' : null);
    return set ? `exidy_440(${set})` : 'exidy_440';
  },
};

const vertigo: Board = {
  machine: 'vertigo',
  sources: ['src/mame/exidy/vertigo.cpp'],
  wiring: 'wiring',
  // The region's first 16 KiB are its bytes from 800000 on once more.
  storages: { maincpu: { name: 'maincpu', at: -0x800000 }, user1: { name: 'vectorrom' }, proms: { name: 'proms', halves: true }, '440audio:audiocpu': { name: 'audiocpu' }, '440audio:samples': { name: 'samples' } },
  ports: [{ tag: 'GIO', bits: 4, from: 4 }, { tag: 'COIN', bits: 4 }, { tag: 'P1X', bits: 8 }, { tag: 'P1Y', bits: 8 }, { tag: 'PADDLE', bits: 8 }],
  axes: 'turns',
  takes: () => 'vertigo',
};

// The boards of Donkey Kong and Donkey Kong Junior as Nintendo sold them, without the alterations that others sold later. Radar Scope's have circuits that draw a background, Donkey Kong 3's other processors for the sound.
const dkong: Board = {
  machine: 'dkong-board',
  sources: ['src/mame/nintendo/dkong.cpp'],
  wiring: 'wiring',
  storages: { maincpu: { name: 'maincpu' }, soundcpu: { name: 'soundcpu' }, gfx1: { name: 'tiles' }, gfx2: { name: 'sprites' }, proms: { name: 'proms' } },
  ports: [{ tag: 'IN0', bits: 8 }, { tag: 'IN1', bits: 8 }, { tag: 'IN2', bits: 6 }, { tag: 'IN2', bits: 1, from: 7 }, { tag: 'SERVICE1', bits: 1 }, { tag: 'DSW0', bits: 8 }],
  takes: (g) => (g.cls === 'dkong_state' && g.init === 'empty_init' && !g.maker.startsWith('hack') ? (g.machine === 'dkong2b' ? 'dkong' : g.machine === 'dkongjr' ? 'dkong(JR = 1)' : null) : null),
};

// The boards of Space Invaders and of Space Invaders Part II, and the games that others sold on the same boards. A set is left out whose ROMs nobody has read out in full, or, as Galaxy Wars', whose colours MAME takes from another game; so is sicv1, which is sicv in smaller ROMs with two empty sockets.
const centipede: Board = {
  machine: 'centipede-board',
  sources: ['src/mame/atari/centiped.cpp'],
  wiring: 'wiring',
  storages: { maincpu: { name: 'maincpu' }, gfx1: { name: 'gfx1' }, proms: { name: 'proms', only: ['warlords'] } },
  ports: [...['IN0', 'IN1', 'IN2', 'IN3', 'DSW1', 'DSW2'], ...['X', 'Y'].map((way, k) => [`TRACK0_${way}`, `PADDLE${k}`]), ...['X', 'Y'].map((way, k) => [`TRACK1_${way}`, `PADDLE${k + 2}`])].map((p) => (typeof p === 'string' ? { tag: p, bits: 8 } : { tag: p[0], or: [p[1]], bits: 8 })),
  axes: 'turns',
  takes: (g) => (g.maker !== 'Atari' ? null : g.machine === 'warlords' ? 'warlords' : g.machine === 'milliped' ? 'centipede(MILLIPEDE = 1)' : ['centiped', 'centipedj'].includes(g.machine) ? 'centipede' : null),
};

const asteroids: Board = {
  machine: 'asteroids-board',
  sources: ['src/mame/atari/asteroid.cpp'],
  wiring: 'wiring',
  storages: { maincpu: { name: 'maincpu' }, 'dvg:prom': { name: 'prom' } },
  ports: ['IN0', 'IN1', 'DSW1'].map((tag) => ({ tag, bits: 8 })).concat([{ tag: 'DSW2', or: ['THRUST'], bits: 8 } as Port]),
  axes: { name: 'turns', only: ['llander'] },
  controls: { IPT_BUTTON1: 2, IPT_BUTTON2: 3, IPT_BUTTON3: 4, IPT_BUTTON4: 5, IPT_BUTTON5: 6 }, // the buttons that turn the ship are the pad's left and right
  made: { clock_r: CONTROL.none, done_r: CONTROL.none },
  takes: (g) => (g.init !== 'empty_init' ? null : ({ asteroid: 'asteroids', astdelux: 'asteroids_deluxe', llander: 'lunar_lander' } as Record<string, string>)[g.machine] ?? null),
};

const midway8080: Board = {
  machine: 'midway-8080',
  sources: ['src/mame/midw8080/mw8080bw.cpp', 'src/mame/midw8080/8080bw.cpp'],
  macros: ['src/mame/midw8080/mw8080bw.h'],
  wiring: 'wiring',
  storages: { maincpu: { name: 'maincpu' }, proms: { name: 'proms' } },
  ports: ['IN0', 'IN1', 'IN2'].map((tag) => ({ tag, bits: 8 })),
  made: {
    ...Object.fromEntries(['invaders_in0_control_r', 'invaders_in1_control_r', 'invaders_in2_control_r', 'sicv_in2_control_r', 'invadpt2_in1_control_r', 'invadpt2_in2_control_r'].map((by) => [by, { port: 'CONTP1', first: 0 }])),
    invaders_sw6_sw7_r: CONTROL.none, invaders_sw5_r: CONTROL.none,
  },
  takes: (g) => (g.init !== 'empty_init' || g.monitor !== 'ROT270' || g.name === 'sicv1' ? null
    : g.machine === 'invaders' && ['invaders_state', 'sisv_state'].includes(g.cls) ? 'space_invaders' : g.machine === 'invadpt2' && g.cls === '_8080bw_state' ? 'space_invaders(COLOUR = 1)' : null),
};

// The sets whose first 68000 is a plain one, with no FD1094 or FD1089.
const outrun: Board = {
  machine: 'outrun-board',
  sources: ['src/mame/sega/segaorun.cpp'],
  macros: ['src/mame/sega/segaipt.h'],
  wiring: 'wiring',
  storages: {
    maincpu: { name: 'maincpu' }, subcpu: { name: 'subcpu' }, gfx1: { name: 'tiles' }, sprites: { name: 'sprites' }, segaic16road: { name: 'road' }, soundcpu: { name: 'soundcpu' }, pcm: { name: 'pcm' },
  },
  ports: ['SERVICE', 'UNKNOWN', 'COINAGE', 'DSW', 'ADC.0', 'ADC.1', 'ADC.2'].map((tag) => ({ tag, bits: 8 })),
  axes: 'turns',
  takes: (g) => (({ 'outrun init_outrun': 'outrun_board', 'outrundx init_outrun': 'outrun_board', 'shangon init_shangon': 'outrun_board(SUPER = 1)' } as Record<string, string>)[`${g.machine} ${g.init}`] ?? null),
};

const hangOn: Board = {
  machine: 'hang-on-board',
  sources: ['src/mame/sega/segahang.cpp'],
  macros: ['src/mame/sega/segaipt.h'],
  wiring: 'wiring',
  storages: { ...outrun.storages, 'sprites:zoom': { name: 'zoom' }, mcu: { name: 'own' } },
  ports: ['SERVICE', 'UNKNOWN', 'COINAGE', 'DSW', 'ADC0', 'ADC1', 'ADC2'].map((tag) => ({ tag, bits: 8 })),
  axes: 'turns',
  takes: (g) => (g.maker !== 'Sega' ? null : g.machine === 'hangon' ? 'hang_on' : g.name === 'sharrier' ? 'space_harrier' : null), // the program of sharrier1's 8751 was not read out, but made after the other's
};

const xBoard: Board = {
  machine: 'sega-x-board',
  sources: ['src/mame/sega/segaxbd.cpp'],
  macros: ['src/mame/sega/segaipt.h'],
  wiring: 'wiring',
  storages: Object.fromEntries(Object.entries(outrun.storages).map(([region, to]) => [`mainpcb:${region}`, to])),
  ports: ['IO1PORTA', 'IO1PORTB', 'IO1PORTC', 'IO1PORTD', 'ADC0', 'ADC1', 'ADC2'].map((tag) => ({ tag: `mainpcb:${tag}`, bits: 8 })),
  axes: 'turns',
  takes: (g) => (g.maker !== 'Sega' ? null : g.machine === 'sega_aburner2' ? 'x_board(AFTER_BURNER = 1)' : g.machine === 'sega_xboard' ? 'x_board' : null),
};

const yBoard: Board = {
  machine: 'sega-y-board',
  sources: ['src/mame/sega/segaybd.cpp'],
  macros: ['src/mame/sega/segaipt.h'],
  wiring: 'wiring',
  storages: Object.fromEntries(Object.entries({ maincpu: 'maincpu', subx: 'subx', suby: 'suby', bsprites: 'sprites', ysprites: 'far_sprites', soundcpu: 'soundcpu', pcm: 'pcm' }).map(([region, name]) => [region, { name }])),
  ports: [...['P1', 'GENERAL', 'LIMITSW', 'DSW', 'COINAGE'].map((tag) => ({ tag, bits: 8 })), ...[0, 1, 2, 3, 4, 5].map((k) => ({ tag: `ADC.${k}`, bits: 8, absent: k < 3 ? 0xff : 0x80 }))],
  axes: 'turns',
  takes: (g) => (g.maker === 'Sega' && ['yboard', 'yboard_deluxe'].includes(g.machine) && !g.flags.includes('NOT_WORKING') ? 'y_board' : null),
};

// The sets whose 68000 and Z80 are plain ones and whose board has no controls of its own. By MAME's machine configuration, and for System 16B by what its driver starts it with, the root and its parameters.
const SYSTEM16: Record<string, string[]> = {
  'system16a init_generic': ['system16a'], 'system16a_no7751 init_generic': ['system16a', 'SPEAKS = 0'],
  'system16b init_generic_5358_small': ['system16b', 'BOARD = 0'], 'system16b init_timescan_5358_small': ['system16b', 'BOARD = 0', 'TILES = 2'], 'system16b init_generic_5358': ['system16b', 'BOARD = 1'],
  'system16b init_generic_5521': ['system16b'], 'system16b init_generic_5704': ['system16b'], 'system16c init_generic_5704': ['system16b', 'RAM = 131072'], 'system16b_5797 init_generic_5797': ['system16b', 'BOARD = 3'],
  'system16a_i8751 init_generic': ['system16a', 'OWN = 1'],
  'system16b_i8751 init_generic_5358': ['system16b', 'BOARD = 1', 'OWN = 1'], 'system16b_i8751 init_generic_5521': ['system16b', 'OWN = 1'], 'system16b_i8751 init_generic_5704': ['system16b', 'OWN = 1'],
  'system16b_i8751_5797 init_generic_5797': ['system16b', 'BOARD = 3', 'OWN = 1'],
};
const system16: Board = {
  machine: 'sega-system16',
  sources: ['src/mame/sega/segas16a.cpp', 'src/mame/sega/segas16b.cpp'],
  macros: ['src/mame/sega/segaipt.h'],
  wiring: 'wiring',
  storages: {
    maincpu: { name: 'maincpu' }, gfx1: { name: 'tiles' }, sprites: { name: 'sprites' }, soundcpu: { name: 'soundcpu' }, upd7751: { name: 'upd7751' }, upd7751data: { name: 'speech' }, mcu: { name: 'own' },
  },
  ports: ['SERVICE', 'P1', 'UNUSED', 'P2', 'DSW2', 'DSW1'].map((tag) => ({ tag, bits: 8 })),
  takes: (g) => {
    const [root, ...set] = SYSTEM16[`${g.machine} ${g.init}`] ?? [];
    if (!root || !['segas16a_state', 'segas16b_state'].includes(g.cls) || g.flags.includes('NOT_WORKING') || g.name === 'fantzonepr' || /bootleg/i.test(g.maker + g.title)) return null; // the prototype's ROMs are damaged
    if (g.monitor === 'ROT270') set.push('TURN = 1');
    return set.length ? `${root}(${set.join(', ')})` : root;
  },
};

export const BOARDS: Board[] = [pacman, asteroids, astrocadeArcade, capcom1984, capcom8bit, cave, centipede, cps1, dkong, downtown, exidy1977, exidy440, exidy6502, galaga, galaxian, gridlee, hangOn, iremM52, iremM62, iremM72, konami052001, konami053251, konamiTmnt, ladyBug, mcr, mcr3, midway8080, namco8bit, namcoMappy, namcoSystem1, nemesis, outrun, seta, snk68, snkZ80, starfire, system16, tecmo, toaplan1, toaplan2, taitoF2, taitoX, tnzs, vertigo, victory, williams, xBoard, yBoard];
