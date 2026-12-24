// Every machine that is not itself an original (claims.json: original false; test/evidence.test.ts holds that this is
// the list of them), and the tier agreement check of each: every root of its description, on every fast tier. It is
// a module of its own, so that a new machine changes no module that the checks of other machines import.

import type { Check } from '../src/evidence.ts';
import { tierAgreement } from './tiers.ts';

export const MACHINES = [
  'adlib', 'agi', 'agnus', 'amiga500', 'amstrad-cpc', 'antic', 'apple2', 'arm7tdmi', 'ata', 'atari-st', 'atari2600', 'atari5200', 'atari8bit', 'ay38910', 'bbc-micro', 'c1541', 'c64', 'cabinet',
  'cga', 'cgb', 'chip8', 'coco', 'colecovision', 'compact-disc', 'cps1', 'denise', 'disk-ii', 'dmg', 'dos-pc', 'dpc', 'ega', 'electron', 'galaxian-board', 'game-gear', 'gba', 'genesis', 'gsu',
  'gtia', 'hd63450', 'huc6260', 'huc6270', 'huc6280', 'i386', 'i387', 'i486', 'i8042', 'i8088', 'i8237', 'i8253', 'i8255', 'i8259', 'i8271', 'ibmpc', 'iwm', 'k051649', 'lc8951', 'lspc2', 'lua',
  'm68000', 'm6809', 'mac', 'master-system', 'mc146818', 'mc6845', 'mc6847', 'mc6850', 'mc68901', 'mos6502', 'mos6510', 'mos6520', 'mos6522', 'mos6526', 'mos6532', 'msm6258', 'msx', 'msx2',
  'namco-wsg', 'ncr5380', 'neo-geo', 'nes', 'ns16450', 'okim6295', 'pacman-board', 'paula', 'pc-engine', 'playstation', 'pokey', 'postbot', 'psx-gpu', 'psx-spu', 'ql', 'r3000', 'rf5c164', 'rp5c01',
  'rp5c15', 'sa1', 'saa5050', 'sb16', 'sdsp', 'sega-cd', 'sega315-5124', 'sega315-5313', 'serialmouse', 'sg1000', 'sid', 'sm83', 'sn76489', 'snes', 'snes-ppu', 'soundblaster', 'spc700',
  'tabletennis', 'taito-f2', 'tape-deck', 'tia', 'tic80', 'tms9918', 'toaplan1', 'upd765', 'upd7725', 'uxn', 'v30mz', 'v9938', 'vectrex', 'vga', 'vic-ii', 'vic20', 'vic6560', 'wasm4', 'wd1772',
  'wdc65816', 'webassembly', 'wonderswan', 'x68000', 'x86', 'ym2149', 'ym2151', 'ym2610', 'ym2612', 'ym3812', 'z80', 'z8530', 'zmachine', 'zx128', 'zx48', 'zx81',
];
export const MACHINE_TIERS: Check[] = MACHINES.map(tierAgreement);
