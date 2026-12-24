// Every machine that is not itself an original (claims.json: original false; test/evidence.test.ts holds that this is
// the list of them), and the tier agreement check of each: every root of its description, on every fast tier. It is
// a module of its own, so that a new machine changes no module that the checks of other machines import.

import type { Check } from '../src/evidence.ts';
import { tierAgreement } from './tiers.ts';

export const MACHINES = [
  'adlib', 'agi', 'agnus', 'amiga500', 'antic', 'arm7tdmi', 'ata', 'atari-st', 'atari2600', 'atari5200', 'atari8bit', 'ay38910', 'c1541', 'c64', 'cabinet', 'cga', 'cgb', 'chip8', 'colecovision', 'compact-disc', 'cps1', 'denise', 'dmg', 'dos-pc', 'dpc', 'ega', 'galaxian-board', 'game-gear', 'gba', 'genesis', 'gsu', 'gtia', 'huc6260', 'huc6270', 'huc6280',
  'i386', 'i387', 'i486', 'i8042', 'i8088', 'i8237', 'i8253', 'i8255', 'i8259', 'ibmpc', 'jaguar', 'jaguar-jerry', 'jaguar-tom', 'lc8951', 'lspc2', 'lua', 'm68000', 'm6809', 'master-system', 'mc146818', 'mc6850', 'mc68901', 'mos6502', 'mos6510', 'mos6520', 'mos6522', 'mos6526', 'mos6532', 'msx',
  'namco-wsg', 'neo-geo', 'nes', 'ns16450', 'okim6295', 'pacman-board', 'paula', 'pc-engine', 'playstation', 'pokey', 'postbot', 'psx-gpu', 'psx-spu', 'r3000', 'rf5c164', 'sa1', 'sb16', 'sdsp', 'sega-32x', 'sega-cd', 'sega315-5124', 'sega315-5313', 'serialmouse', 'sg1000', 'sh2', 'sid', 'sm83', 'sn76489', 'snes', 'snes-ppu', 'soundblaster', 'spc700',
  'tabletennis', 'taito-f2', 'tia', 'tic80', 'tms9918', 'toaplan1', 'upd765', 'upd7725', 'uxn', 'v30mz', 'vectrex', 'vga', 'vic-ii', 'wasm4', 'wd1772', 'wdc65816', 'webassembly', 'wonderswan', 'x86', 'ym2149', 'ym2151', 'ym2610', 'ym2612', 'ym3812', 'z80', 'zmachine', 'zx48',
];
export const MACHINE_TIERS: Check[] = MACHINES.map(tierAgreement);
