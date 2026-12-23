// Checks of the Game Boys, the Game Boy Advance and the NES that the evidence checks of checks/homebrew.ts rest on and do not
// themselves make: SameBoy and ares, built at test time (test/homebrew-oracles.ts), show of each game exactly the pictures
// whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { GAMES, bios, cartridge, resultOf, type Console } from '../checks/homebrew.ts';
import { nodeEnv } from './corpus.ts';
import { oracle } from './homebrew-oracles.ts';

for (const [on, emulator] of [['dmg', 'SameBoy'], ['cgb', 'SameBoy'], ['gba', 'ares'], ['nes', 'ares']] as [Console, string][]) {
  partsOnlyTest(`${emulator} shows, of each game of checks/homebrew.ts for ${on}, the pictures whose SHA-256 the check records`, async (t) => {
    const pictures = await oracle(on, await bios(nodeEnv));
    if (!pictures) return t.skip('this host has no git, C compiler or C++ compiler');
    for (const game of GAMES[on]) {
      assert.equal(resultOf(on, await pictures(await cartridge(nodeEnv, on, game))), game.seen, game.file);
    }
  });
}
