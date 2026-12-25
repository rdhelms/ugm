// Every machine that is not itself an original (claims.json: original false; test/evidence.test.ts holds that this is
// the list of them), and the tier agreement check of each: every root of its description, on every fast tier. It is
// a module of its own, so that a new machine changes no module that the checks of other machines import.

import type { Check } from '../src/evidence.ts';
import { tierAgreement } from './tiers.ts';

// One name a line, so that git can merge branches that each add a machine, except where their names are next to each other.
export const MACHINES = [
  'adlib', 'adventure-vision', 'agi', 'agnus', 'amiga500', 'amstrad-cpc', 'antic', 'apf-mp1000', 'apple2', 'arcadia-2001', 'arm7tdmi', 'astrocade', 'ata', 'atari-st', 'atari2600', 'atari5200', 'atari7800', 'atari8bit', 'ay38910', 'ay38914', 'bbc-micro', 'c1541', 'c64', 'cabinet', 'cdp1802', 'cdp1861',
  'cga', 'cgb', 'channel-f', 'chip8', 'coco', 'colecovision', 'compact-disc', 'cop410', 'cp1610', 'cps1', 'creativision', 'denise', 'disk-ii', 'dmg', 'dos-pc', 'dpc', 'ega', 'electron', 'epoch-tv1', 'f8', 'galaxian-board', 'game-com', 'game-gear', 'game-pocket', 'gba', 'genesis', 'gsu', 'gtia', 'gx4000',
  'hd44102', 'hd63450', 'huc6202', 'huc6260', 'huc6270', 'huc6280', 'i386', 'i387', 'i486', 'i8042', 'i8048', 'i8088', 'i8237', 'i8244', 'i8253', 'i8255', 'i8259', 'i8271', 'ibmpc', 'intellivision', 'iwm', 'jaguar', 'jaguar-jerry', 'jaguar-tom', 'k051649', 'lc8670', 'lc8951', 'lspc2', 'lua', 'lynx', 'm6800',
  'm68000', 'm6809', 'mac', 'maria', 'master-system', 'max-machine', 'mc146818', 'mc6845', 'mc6847', 'mc6850', 'mc68901', 'mega-duck', 'microvision', 'mikey', 'mos6502', 'mos6510', 'mos6520', 'mos6522', 'mos6526', 'mos6532', 'msm6258', 'msx', 'msx2', 'my-vision', 'namco-wsg', 'ncr5380', 'neo-geo', 'neo-geo-pocket',
  'nes', 'ns16450', 'odyssey2', 'okim6295', 'pacman-board', 'paula', 'pc-engine', 'playstation', 'pocketstation', 'pokemon-mini', 'pokey', 'postbot', 'psx-gpu', 'psx-spu', 'pv-1000', 'ql', 'r3000', 'rf5c164', 'rp5c01', 'rp5c15', 'rx-78', 's1c88', 's2636', 's2637', 's2650', 'sa1', 'saa5050', 'sb16', 'sdsp',
  'sega-32x', 'sega-cd', 'sega315-5124', 'sega315-5313', 'serialmouse', 'sg1000', 'sh2', 'sid', 'sm83', 'sm8521', 'sn76489', 'snes', 'snes-ppu', 'socrates', 'soundblaster', 'spc700', 'stic', 'studio2', 'super-cassette-vision', 'super-vision-8000', 'supergrafx', 'supervision', 'suzy', 'tabletennis', 'taito-f2',
  'tape-deck', 'tia', 'tic80', 'tlcs900h', 'tms1000', 'tms1000-games', 'tms9918', 'toaplan1', 'ucom87', 'upd1771', 'upd765', 'upd7725', 'uxn', 'v30mz', 'v810', 'v9938', 'vc4000', 'vectrex', 'vga', 'vic-ii', 'vic20', 'vic6560', 'videobrain', 'virtual-boy', 'vmu', 'wasm4', 'wd1772', 'wdc65816', 'wdc65c02',
  'webassembly', 'wonderswan', 'x68000', 'x86', 'ym2149', 'ym2151', 'ym2610', 'ym2612', 'ym3812', 'z80', 'z8530', 'zmachine', 'zx128', 'zx48', 'zx81',
];
export const MACHINE_TIERS: Check[] = MACHINES.map(tierAgreement);
