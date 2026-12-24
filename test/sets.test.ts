// The game sets of arcade boards (web/sets.ts): a set is known by its ROMs' SHA-1, its ROMs go where it says, and each
// machine's sets.json is what test/mame-sets.ts reads out of MAME's drivers.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { BOARDS } from '../checks/arcade-boards.ts';
import { CONTROL, contentOf, controlOf, formatSets, holding, nearestSet, parseSets, setsIn, sha1, type Sets } from '../web/sets.ts';
import { waysToPlay } from '../web/ways.ts';
import { setupsOf } from '../web/build.ts';
import { root } from './load.ts';
import { boardSets, LISTS, listSets, portsOf, readDriver } from './mame-sets.ts';
import { value } from './c-text.ts';

const bytes = (n: number, seed: number) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + seed * 17 + (i >> 8) * seed) & 0xff);

test('SHA-1 is that of Node\'s crypto for every length about a block\'s', () => {
  for (const n of [0, 1, 54, 55, 56, 57, 63, 64, 65, 119, 120, 128, 5000]) assert.equal(sha1(bytes(n, n)), createHash('sha1').update(bytes(n, n)).digest('hex'), `${n} bytes`);
});

// Two games: `clone` has one ROM of its own, and shares the other with `first`.
const A = bytes(8, 1), B = bytes(8, 2), C = bytes(8, 3);
const made: Sets = {
  machine: 'pacman-board', wiring: 'wiring', roms: [['a', 8, sha1(A)], ['b', 8, sha1(B)], ['c', 8, sha1(C)]], data: [['logic', [...bytes(4, 4)]]],
  sets: [
    { name: 'first', title: 'First', year: '1980', maker: 'M', parent: null, root: 'pacman', wiring: [0x80, 0x9c, 0x40], data: [], fill: { gfx1: [255, 12] }, loads: [[0, 'maincpu', 0, 0, 8, 1, 1, 0], [1, 'maincpu', 1, 0, 8, 1, 1, 0], [1, 'gfx1', 4, 2, 4, 2, 2, 1]] },
    { name: 'clone', title: 'Clone', year: '1981', maker: 'M', parent: 'first', root: 'pacman(A15 = 1)', wiring: [], data: [0], fill: {}, loads: [[2, 'maincpu', 0, 0, 8, 1, 0, 0], [1, 'gfx1', 0, 0, 8, 1, 0, 0]] },
  ],
};
const file = (name: string, bytes: Uint8Array, archive?: string) => ({ name, bytes, ...(archive ? { archive } : {}) });

test('a set is found by its ROMs whatever their names are, and by its archive\'s name among several', () => {
  const names = (...f: Parameters<typeof setsIn>[1]) => setsIn(made, f).map((x) => x.set.name);
  assert.deepEqual(names(file('x', A), file('y', B)), ['first']);
  assert.deepEqual(names(file('x', A), file('y', B), file('z', C)), ['first', 'clone']);
  assert.deepEqual(names(file('x', A, 'first.zip'), file('y', B, 'first.zip'), file('z', C, 'roms/Clone.zip')), ['first', 'clone']);
  assert.deepEqual(names(file('x', A, 'clone.zip'), file('y', B, 'clone.zip'), file('z', C, 'clone.zip')), ['clone']);
  assert.deepEqual(names(file('z', C)), []);
  assert.deepEqual(nearestSet(made, [file('c', C, 'clone.zip')]), { set: made.sets[1], lacks: ['b'], inParent: true });
  assert.deepEqual(nearestSet(made, [file('b', B, 'clone.zip')])!.lacks, ['c']);
  assert.equal(nearestSet(made, [file('c', bytes(8, 9))]), null);
});

test('a set\'s ROMs go where its loads say', () => {
  const [first] = setsIn(made, [file('x', A), file('y', B)]);
  const got = contentOf(made, first);
  assert.deepEqual([...got.maincpu], [...A].flatMap((a, i) => [a, B[i]]));
  assert.deepEqual([...got.gfx1], [255, 255, 255, 255, B[3], B[2], 255, 255, B[5], B[4], 255, 255]);
  assert.deepEqual([...got.wiring], [0x80, 0x9c, 0x40]);
  assert.deepEqual(holding(made.sets[0].wiring, 0b111), [1, 1 << 12, 0, 0]);
  assert.deepEqual(parseSets(JSON.parse(formatSets(made)), 'made'), made);
});

test('the files of a set are a way to play them on its board', () => {
  const setups = { ...setupsOf(join(root, 'machines', 'pacman-board'))!, sets: made };
  const ways = waysToPlay([file('x', A), file('y', B), file('z', C)], [{ name: 'pacman-board', setups, drives: [] }]);
  assert.deepEqual(ways.map((w) => w.set?.found.set.name), ['first', 'clone']);
  // A file that a rule of another machine knows is that machine's, unless its archive bears the set's name.
  const machines = [{ name: 'pacman-board', setups, drives: [] }, { name: 'atari2600', setups: setupsOf(join(root, 'machines', 'atari2600'))!, drives: [] }];
  const opened = (archive: string) => waysToPlay([file('x', A, archive), file('y', B, archive), file('other.bin', bytes(4096, 5), archive)], machines).map((w) => w.set?.found.set.name ?? w.machine);
  assert.deepEqual(opened('mine.zip').sort(), ['atari2600', 'first']);
  assert.deepEqual(opened('first.zip'), ['first']);
});

test('a driver\'s text is read as the C preprocessor and MAME\'s macros give it', () => {
  assert.equal(value('0x10 + 2*(3-1) | 1<<8'), 0x114);
  const d = readDriver([`
#include "emu.h"
#define COINS PORT_BIT( 0x03, IP_ACTIVE_LOW, IPT_COIN2 )
static INPUT_PORTS_START( a )
  PORT_START("IN0") COINS
  PORT_BIT( 0x04, IP_ACTIVE_HIGH, IPT_BUTTON2 ) PORT_PLAYER(2) PORT_NAME("Fire, (all)")
  PORT_DIPNAME( 0x18, 0x10, "Lives" ) PORT_DIPSETTING( 0x10, "3" )
INPUT_PORTS_END
static INPUT_PORTS_START( b )
  PORT_INCLUDE( a )
  PORT_MODIFY("IN0") PORT_BIT( 0x04, IP_ACTIVE_LOW, IPT_START1 )
INPUT_PORTS_END
ROM_START( g )
  ROM_REGION( 0x20, "maincpu", ROMREGION_ERASEFF )
  ROM_LOAD16_BYTE( "p.1", 0x01, 0x08, CRC(00000000) SHA1(0123456789012345678901234567890123456789) )
  ROM_CONTINUE( 0x11, 0x08 )
ROM_END
GAME( 1984, g, 0, m, b, s_state, empty_init, ROT0, "Maker", "Title, (World)", MACHINE_SUPPORTS_SAVE )`]);
  assert.deepEqual([d.games[0].title, d.games[0].machine, d.games[0].input], ['Title, (World)', 'm', 'b']);
  assert.deepEqual(d.roms.get('g')!.roms[0].loads.map((l) => [l.at, l.from, l.count, l.group, l.skip]), [[1, 0, 8, 1, 1], [0x11, 8, 8, 1, 1]]);
  assert.equal(d.roms.get('g')!.roms[0].bytes, 16);
  assert.deepEqual(portsOf(d, 'b').get('IN0')!.map((b) => [controlOf(b!.type, b!.player), b!.idle]), [[29, 1], [29, 1], [12, 1], [null, 0], [null, 1]]);
  assert.deepEqual([controlOf('IPT_BUTTON2', 2), controlOf('IPT_UNKNOWN', null), CONTROL.none], [21, null, 0x40]);
});

for (const board of BOARDS) {
  test(`machines/${board.machine}/sets.json is what MAME's drivers give`, async () => {
    assert.equal(readFileSync(join(root, 'machines', board.machine, 'sets.json'), 'utf8'), formatSets(await boardSets(board)), `run node test/mame-sets.ts ${board.machine}`);
  });
}

for (const machine of Object.keys(LISTS)) {
  test(`machines/${machine}/sets.json is what MAME's software list gives`, async () => {
    assert.equal(readFileSync(join(root, 'machines', machine, 'sets.json'), 'utf8'), formatSets(await listSets(machine)), `run node test/mame-sets.ts ${machine}`);
  });
}

test('every sets.json is that of a board or of a software list', () => {
  assert.deepEqual(readdirSync(join(root, 'machines')).filter((d) => existsSync(join(root, 'machines', d, 'sets.json'))), [...BOARDS.map((b) => b.machine), ...Object.keys(LISTS)].sort());
});
