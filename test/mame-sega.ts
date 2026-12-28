// What Sega's 16-bit boards (machines/sega-16bit) have to know of a game's ROMs, by the sizes of MAME's regions for them.

import type { Game } from '../checks/arcade-boards.ts';

// The storage `facts` of sega_picture: how many tiles there are, as a power of two, and how many banks of sprites.
export const segaFacts = (tiles: string, bank: number, more: number[] = [], sprites = 'sprites') => (_: Game, regions: Map<string, number>): Record<string, Uint8Array> =>
  ({ facts: Uint8Array.from([Math.log2(regions.get(tiles)! / 24), regions.get(sprites)! / bank, ...more]) });

export const hangOnData = segaFacts('gfx1', 0x10000);

export const outrunData = (g: Game, regions: Map<string, number>) => segaFacts('gfx1', g.machine === 'shangon' ? 0x20000 : 0x40000)(g, regions);

export const xBoardData = segaFacts('mainpcb:gfx1', 0x40000, [], 'mainpcb:sprites');

export const system16Data = (g: Game, regions: Map<string, number>) => (g.cls === 'segas16a_state' ? segaFacts('gfx1', 0x10000, [0, (regions.get('upd7751data') ?? 0) / 0x8000])
  : segaFacts('gfx1', 0x20000, [g.init.includes('5358') ? 1 : 0, (regions.get('soundcpu')! - 0x10000) / 0x4000]))(g, regions);

// No tiles; and how many banks of the other sprites.
export const yBoardData = (_: Game, regions: Map<string, number>) => ({ facts: Uint8Array.from([0, regions.get('bsprites')! / 0x20000, 0, regions.get('ysprites')! / 0x80000]) });
