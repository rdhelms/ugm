// What the library's search and the progress page's find (web/library-search.ts), and what of the catalog the library's search has
// (web/listing.ts, cataloguedFor).

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { cataloguedFor } from '../web/listing.ts';
import { findsGame, holds, searched, wordsOf } from '../web/library-search.ts';

const found = (query: string, title: string, machine = ''): boolean => findsGame(searched(title), searched(machine), wordsOf(query));

test('a search finds a game by its name as people type it', () => {
  for (const [query, title] of [
    ['zelda', 'The Legend of Zelda'], ['pokemon', 'Pokémon Emerald'], ['links awakening', 'The Legend of Zelda: Link’s Awakening'], ['pacman', 'Pac-Man'], ['pac man', 'Pac-Man'],
    ['megaman', 'Mega Man 3'], ['qbert', 'Q*Bert'], ['q*bert', 'Q*Bert'], ['f-sub', 'F-Sub'], ['fsub', 'F-Sub'], ['et', 'E.T. the Extra-Terrestrial'], ['pac and pal', 'Pac & Pal'], ['pac & pal', 'Pac & Pal'],
    ['street fighter 2', 'Street Fighter II Turbo'], ['final fantasy vii', 'Final Fantasy 7'], ['mario 3', 'Super Mario Bros. 3'], ['19', '1942'], ['BROS', 'Super Mario Bros.'], ['craft', 'Minecraft'],
  ]) assert.ok(found(query, title), `"${query}" finds ${title}`);
  for (const [query, title] of [['et', 'Jet Set Willy'], ['mario 3', 'Super Mario Bros. 2'], ['3', 'Animals in 3D'], ['final fantasy 7', 'Final Fantasy VIII'], ['i', 'Wizardry'], ['', 'Tetris'], ['!', 'Tetris']])
    assert.ok(!found(query, title), `"${query}" does not find ${title}`);
});

test('a search finds a game by its name with its machine\'s, and not by its machine\'s alone', () => {
  assert.ok(found('sonic genesis', 'Sonic the Hedgehog', 'Sega Genesis (Mega Drive)'));
  assert.ok(!found('sonic genesis', 'Columns', 'Sega Genesis (Mega Drive)'));
  assert.ok(!found('genesis', 'Columns', 'Sega Genesis (Mega Drive)'));
  // A name is found with its spaces left out, and a sentence is not: "has on ice" holds no "sonic".
  assert.ok(holds(searched('Game Boy'), wordsOf('gameboy')));
  assert.ok(!holds(searched('A machine', 'It has on ice what others lack'), wordsOf('sonic')));
});

test('the search has every game that the catalog lists for a described machine, and of the others those that no described machine has', () => {
  const entry = (id: string, ...games: string[]) => ({ id, name: id.toUpperCase(), kind: 'console' as const, maker: 'Maker', year: null, games: games.map((title) => ({ title })) });
  assert.deepEqual(cataloguedFor([entry('here', 'A', 'B'), entry('empty'), entry('away', 'B', 'C')], new Set(['here', 'empty'])), {
    games: { here: ['A', 'B'] },
    missing: [{ name: 'AWAY', kind: 'console', maker: 'Maker', year: null, games: ['C'] }],
  });
});
