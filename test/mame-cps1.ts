// What the storages `mapper` and `custom` of machines/cps1 hold for each game, from the tables of MAME's cps1_v.cpp: its
// cps1_config_table names each game's model of the CPS-B and the B-board's logic, and a table for each such logic says
// which ranges of tile numbers it finds in which ROMs.
//
// Only the games with MAME's region `stars`, a copy of the first ROMs, have stars.
//
// Left out: the games whose CPS-B holds its layout in memory that a battery keeps (MAME's CPS_B_21_BT and _QS), and
// what MAME marks as differing from Capcom's boards (its bootleg_kludge and HACK_B), and cworld2ja, whose program MAME
// says was altered to run without its battery.

import type { Game } from '../checks/arcade-boards.ts';
import { expanded, initializer, string, value, type Initializer } from './c-text.ts';

const KINDS = 5; // the kinds of `mapper`; MAME's type of kind k is 1 << k
const BLOCK = 1024; // the tile numbers of a byte of it, 64 bytes of `gfx` each

export function cps1Data(source: string): (g: Game, regions: Map<string, number>) => Record<string, Uint8Array> | null {
  const left = new Set([...source.matchAll(/\{\s*"(\w+)",\s*(?:CPS_B_21_(?:BT|QS)\d|HACK_B_\d)\s*,/g)].map((m) => m[1]).concat('cworld2ja'));
  const text = expanded(source);
  const table = (declared: RegExp): Initializer[] => {
    const m = declared.exec(text);
    if (!m) throw new Error(`cps1_v.cpp has no ${declared}`);
    const from = text.indexOf('{', m.index + m[0].length);
    return initializer(text.slice(from, text.indexOf('};', from) + 1));
  };
  const number = (x: Initializer | undefined): number => (x === undefined ? 0 : value(x as string));
  const config = new Map((table(/cps1_config_table\s*\[\s*\]\s*=/) as Initializer[][]).map((row) => [string(row[0] as string), row]));
  return (g, regions) => {
    const row = config.get(g.name);
    if (!row || left.has(g.name)) return null;
    const [, idAt, id, factor1, factor2, low, high, , , , layers, priorities, palettes, enable, banks, ranges, in2, , , kludge] = row;
    if (number(kludge) !== 0) return null;
    const at = (x: Initializer): number => number(x) & 0xff; // -1: none
    const custom = [g.init === 'init_sf2ee' ? 0xc0 : 0x40, at(idAt), (number(id) >> 8) & 0xff, number(id) & 0xff, at(factor1), at(factor2), at(low), at(high), at(layers),
      ...(priorities as Initializer[]).map(at), at(palettes), ...(enable as Initializer[]).map(at), number(in2) === 0 ? 0xff : at(in2)];

    const sizes = (banks as Initializer[]).map(number);
    const blocks = regions.get('gfx')! / 64 / BLOCK;
    const mapper = new Uint8Array(KINDS * 128).fill(0xff);
    for (const range of (table(new RegExp(`gfx_range\\s+${ranges}\\s*\\[\\s*\\]\\s*=`)) as Initializer[][]).reverse()) { // the first range that has a number counts
      if (number(range[0]) === 0) continue;
      const [types, start, end, bank] = range.map(number);
      if (start % BLOCK !== 0 || (end + 1) % BLOCK !== 0 || sizes[bank] % BLOCK !== 0) throw new Error(`${g.name}: a range of tiles that is no whole number of blocks`);
      const base = sizes.slice(0, bank).reduce((a, b) => a + b, 0);
      for (let n = start; n <= end; n += BLOCK) {
        for (let k = 0; k < KINDS; k++) if (((types >> k) & 1) && (k !== 4 || regions.has('stars'))) mapper[128 * k + n / BLOCK] = ((base + (n & (sizes[bank] - 1))) / BLOCK) % blocks;
      }
    }
    return { custom: Uint8Array.from(custom), mapper };
  };
}
