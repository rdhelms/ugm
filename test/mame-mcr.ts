// What the storage `board` of machines/mcr and machines/mcr3 holds for each game, as mcr.ugm and mcr3.ugm list it: the sizes of its picture ROMs, and what the
// game's own set-up in MAME's mcr.cpp or mcr3.cpp gives it.

import type { Game } from '../checks/arcade-boards.ts';

const HOW: Record<string, [right: number, turned: number, ports: number]> = { init_solarfox: [16, 0, 1], init_kick: [0, 16, 2], init_wacko: [0, 0, 3], init_kroozr: [0, 0, 4], init_demoderb: [0, 0, 5] };

export function mcrData(g: Game, regions: Map<string, number>): Record<string, Uint8Array> {
  const [right, turned, ports] = HOW[g.init] ?? [0, 0, 0];
  return { board: Uint8Array.of(Math.log2(regions.get('gfx1')! / 2), Math.log2(regions.get('gfx2')! / 4), right, turned, ports, g.machine === 'mcr_90010_tt' ? 1 : 0, 0, 0) };
}

const HOW3: Record<string, [scrolled: number, colours: number, ports: number]> = {
  init_sarge: [0, 3, 0], init_demoderm: [0, 3, 1], init_rampage: [0, 3, 2], init_powerdrv: [0, 3, 3], init_stargrds: [0, 3, 4], init_spyhunt: [16, 0, 5], init_crater: [96, 3, 6],
};

export function mcr3Data(g: Game, regions: Map<string, number>): Record<string, Uint8Array> {
  return { board: Uint8Array.of(Math.log2(regions.get('gfx1')! / 2), Math.log2(regions.get('gfx2')! / 4), ...HOW3[g.init], 0, 0, 0) };
}
