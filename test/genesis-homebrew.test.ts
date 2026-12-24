// Checks of the Genesis (machines/genesis) that the evidence check checks/genesis-homebrew.ts rests on and does not
// itself make: ares's whole Mega Drive, built at test time (test/genesis-ares.ts, test/genesis-ares-oracle.cpp), shows of
// each game exactly the pictures whose SHA-256s the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FRAMES } from '../checks/homebrew.ts';
import { GAMES, PAD, cartridge, secondsOf } from '../checks/genesis-homebrew.ts';
import { aresFolder, aresOracle } from './ares.ts';
import { nodeEnv } from './corpus.ts';
import { GENESIS } from './genesis-ares.ts';

partsOnlyTest('ares\'s whole Mega Drive shows, of each game of checks/genesis-homebrew.ts, the pictures whose SHA-256s the check records', async (t) => {
  const exe = await aresOracle(GENESIS);
  if (!exe) return t.skip('this host has no git, C compiler or C++ compiler');
  const dir = join(aresFolder(GENESIS), 'games');
  mkdirSync(dir, { recursive: true });
  const pad = join(dir, 'pad');
  // ares's first frame is of a single line, and is not compared.
  writeFileSync(pad, Uint8Array.from([0, ...PAD]));
  for (const game of GAMES) {
    const file = join(dir, `${game.sha256}.md`);
    writeFileSync(file, await cartridge(nodeEnv, game));
    const hashes: Buffer = execFileSync(exe, [file, String(FRAMES + 1), 'pads=Fighting Pad', `pad=${pad}`], { maxBuffer: 1 << 20, stdio: ['ignore', 'pipe', 'ignore'] });
    assert.deepEqual(secondsOf(Array.from({ length: FRAMES }, (_, k) => hashes.toString('hex', 32 * (k + 1), 32 * (k + 2)))), game.seen, game.name);
  }
});
