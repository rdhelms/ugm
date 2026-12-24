// Every machine that is not itself an original (claims.json: original false; test/evidence.test.ts holds that this is
// the list of them), and the tier agreement check of each: every root of its description, on every fast tier. It is
// a module of its own, so that a new machine changes no module that the checks of other machines import.

import type { Check } from '../src/evidence.ts';
import { tierAgreement } from './tiers.ts';

export const MACHINES = [
  'adlib', 'adventure-vision', 'agi', 'agnus', 'amiga500', 'amstrad-cpc', 'antic', 'apple2', 'arm7tdmi', 'astrocade', 'ata', 'atari-st', 'atari2600', 'atari5200', 'atari7800', 'atari8bit', 'ay38910', 'ay38914', 'bbc-micro',
  'c1541', 'c64', 'cabinet', 'capcom-1984', 'capcom-8bit', 'cave-68000', 'cdp1802', 'cdp1861', 'cga', 'cgb', 'chip8', 'coco', 'colecovision', 'compact-disc', 'cop410', 'cp1610', 'cps1', 'creativision', 'denise', 'disk-ii', 'dmg',
  'dos-pc', 'dpc', 'eeprom93c46', 'ega', 'electron', 'galaxian-board', 'game-gear', 'gba', 'genesis', 'gsu', 'gtia', 'hc55516', 'huc6260', 'huc6270', 'huc6280', 'i386', 'i387', 'i486', 'i8042', 'i8048', 'i8088', 'i8237', 'i8244',
  'i8253', 'i8255', 'i8259', 'i8271', 'ibmpc', 'intellivision', 'irem-m52', 'irem-m62', 'jaguar', 'jaguar-jerry', 'jaguar-tom', 'k051649', 'lady-bug', 'lc8951', 'lspc2', 'lua', 'lynx', 'm6800', 'm68000', 'm6809', 'maria',
  'master-system', 'mc146818', 'mc6845', 'mc6847', 'mc6850', 'mc68901', 'mcr', 'mcr3', 'mega-duck', 'midway-sounds-good', 'midway-ssio', 'mikey', 'mos6502', 'mos6510', 'mos6520', 'mos6522', 'mos6526', 'mos6532', 'msm5205', 'msx',
  'msx2', 'my-vision', 'namco-c30', 'namco-system1', 'namco-wsg', 'neo-geo', 'neo-geo-pocket', 'nes', 'ns16450', 'odyssey2', 'okim6295', 'pacman-board', 'paula', 'pc-engine', 'playstation', 'pokemon-mini', 'pokey', 'postbot',
  'psx-gpu', 'psx-spu', 'pv-1000', 'r3000', 'rf5c164', 'rp5c01', 's1c88', 's2636', 's2650', 'sa1', 'saa5050', 'sb16', 'sdsp', 'sega-32x', 'sega-cd', 'sega315-5124', 'sega315-5313', 'serialmouse', 'seta', 'sg1000', 'sh2', 'sid',
  'sm83', 'sn76489', 'snes', 'snes-ppu', 'snk-z80', 'snk68', 'soundblaster', 'spc700', 'stic', 'studio2', 'supervision', 'suzy', 'tabletennis', 'taito-f2', 'tape-deck', 'tecmo-board', 'tia', 'tic80', 'tlcs900h', 'tms9918',
  'toaplan1', 'turbo-cheap-squeak', 'upd765', 'upd7725', 'upd7759', 'uxn', 'v30mz', 'v810', 'v9938', 'vc4000', 'vectrex', 'vga', 'vic-ii', 'vic20', 'vic6560', 'virtual-boy', 'wasm4', 'wd1772', 'wdc65816', 'wdc65c02',
  'webassembly', 'williams-6809', 'wonderswan', 'x1-010', 'x86', 'y8950', 'ym2149', 'ym2151', 'ym2203', 'ym2610', 'ym2612', 'ym3812', 'ymz280b', 'z80', 'z80ctc', 'zmachine', 'zx128', 'zx48', 'zx81',
];
export const MACHINE_TIERS: Check[] = MACHINES.map(tierAgreement);
