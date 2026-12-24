// Every machine that is not itself an original (claims.json: original false; test/evidence.test.ts holds that this is
// the list of them), and the tier agreement check of each: every root of its description, on every fast tier. It is
// a module of its own, so that a new machine changes no module that the checks of other machines import.

import type { Check } from '../src/evidence.ts';
import { tierAgreement } from './tiers.ts';

export const MACHINES = [
  'adlib', 'agi', 'agnus', 'amiga500', 'antic', 'arm7tdmi', 'ata', 'atari-st', 'atari2600', 'atari5200', 'atari8bit', 'ay38910', 'c1541', 'c64', 'cabinet', 'capcom-1984', 'capcom-8bit', 'cave-68000', 'cga', 'cgb', 'chip8', 'colecovision', 'compact-disc', 'cps1', 'denise', 'dmg', 'dos-pc', 'dpc', 'eeprom93c46', 'ega', 'galaxian-board', 'game-gear', 'gba', 'genesis', 'gsu', 'gtia', 'hc55516', 'huc6260', 'huc6270', 'huc6280',
  'i386', 'i387', 'i486', 'i8042', 'i8088', 'i8237', 'i8253', 'i8255', 'i8259', 'ibmpc', 'irem-m52', 'irem-m62', 'lady-bug', 'lc8951', 'lspc2', 'lua', 'm6800', 'm68000', 'm6809', 'master-system', 'mc146818', 'mc6850', 'mc68901', 'mcr', 'mcr3', 'midway-sounds-good', 'midway-ssio', 'mos6502', 'mos6510', 'mos6520', 'mos6522', 'mos6526', 'mos6532', 'msm5205', 'msx',
  'namco-c30', 'namco-system1', 'namco-wsg', 'neo-geo', 'nes', 'ns16450', 'okim6295', 'pacman-board', 'paula', 'pc-engine', 'playstation', 'pokey', 'postbot', 'psx-gpu', 'psx-spu', 'r3000', 'rf5c164', 'sa1', 'sb16', 'sdsp', 'sega-cd', 'sega315-5124', 'sega315-5313', 'serialmouse', 'seta', 'sg1000', 'sid', 'sm83', 'sn76489', 'snes', 'snes-ppu', 'snk-z80', 'snk68', 'soundblaster', 'spc700',
  'tabletennis', 'taito-f2', 'tecmo-board', 'tia', 'tic80', 'tms9918', 'toaplan1', 'turbo-cheap-squeak', 'upd765', 'upd7725', 'upd7759', 'uxn', 'v30mz', 'vectrex', 'vga', 'vic-ii', 'wasm4', 'wd1772', 'wdc65816', 'webassembly', 'williams-6809', 'wonderswan', 'x1-010', 'x86', 'y8950', 'ym2149', 'ym2151', 'ym2203', 'ym2610', 'ym2612', 'ym3812', 'ymz280b', 'z80', 'z80ctc', 'zmachine', 'zx48',
];
export const MACHINE_TIERS: Check[] = MACHINES.map(tierAgreement);
