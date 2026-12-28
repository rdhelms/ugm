// What Sega's 16-bit boards (machines/sega-16bit) have to know of a game's ROMs, by the sizes of MAME's regions for them.

import type { Game } from '../checks/arcade-boards.ts';

// The storage `facts` of sega_picture: how many tiles there are, as a power of two, and how many banks of sprites.
export const segaFacts = (tiles: string, bank: number, more: number[] = []) => (_: Game, regions: Map<string, number>): Record<string, Uint8Array> =>
  ({ facts: Uint8Array.from([Math.log2(regions.get(tiles)! / 24), regions.get('sprites')! / bank, ...more]) });

export const outrunData = (g: Game, regions: Map<string, number>) => segaFacts('gfx1', g.machine === 'shangon' ? 0x20000 : 0x40000)(g, regions);
