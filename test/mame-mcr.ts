// What the storage `board` of machines/mcr holds for each game, as mcr.ugm lists it: the sizes of its picture ROMs, and what the
// game's own set-up in MAME's mcr.cpp gives it.

import type { Game } from '../checks/arcade-boards.ts';

const HOW: Record<string, [right: number, turned: number, ports: number]> = { init_solarfox: [16, 0, 1], init_kick: [0, 16, 2], init_wacko: [0, 0, 3], init_kroozr: [0, 0, 4], init_demoderb: [0, 0, 5] };

export function mcrData(g: Game, regions: Map<string, number>): Record<string, Uint8Array> {
  const [right, turned, ports] = HOW[g.init] ?? [0, 0, 0];
  return { board: Uint8Array.of(Math.log2(regions.get('gfx1')! / 2), Math.log2(regions.get('gfx2')! / 4), right, turned, ports, g.machine === 'mcr_90010_tt' ? 1 : 0, 0, 0) };
}
