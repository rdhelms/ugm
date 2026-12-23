// Checks of the PlayStation (machines/playstation) through its setups (machines/playstation/setups.json): UGM's test
// card (checks/playstation-test-card.ts), and the disc that Play makes for a given program. They check this
// description's own behaviour; no claim rests on them.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { Session, sha256 } from '../src/index.ts';
import { wasm } from '../src/wasm.ts';
import { machineDesign, root as repo } from './load.ts';
import { setupsOf } from '../web/build.ts';
import { makeStorages } from '../web/setup.ts';
import { testCard } from '../checks/playstation-test-card.ts';
import { discOf, psxExe } from '../checks/playstation-ps1-tests.ts';

const FRAME = 70765; // ticks

test('the PlayStation\'s test card draws cubes that turn, plays a tune, and turns the cubes otherwise while the pad\'s right is held', () => {
  const card = testCard();
  const show = (keys: bigint) => {
    const s = new Session(machineDesign('playstation', 'playstation'), wasm);
    s.load('bios', card);
    s.run(30 * FRAME);
    s.setInput('keys_1', keys);
    const pictures: string[] = [];
    let peak = 0;
    for (let i = 0; i < 30; i++) {
      const r = s.run(FRAME);
      for (const f of r.frames) pictures.push(sha256(f.rgba));
      for (const a of r.audio) for (const c of a.channels) for (const v of c) peak = Math.max(peak, Math.abs(v));
    }
    return { pictures, peak };
  };
  const [alone, held] = [show(0n), show(1n << 5n)];
  assert.ok(new Set(alone.pictures).size > 10, 'the picture does not change');
  assert.ok(alone.peak > 1000, `the loudest sample is ${alone.peak}`);
  assert.notEqual(held.pictures.at(-1), alone.pictures.at(-1));
});

test('the disc of the PlayStation\'s setup "A program" is the one that UGM\'s checks run programs from', async () => {
  const setups = setupsOf(join(repo, 'machines/playstation'))!;
  const setup = setups.setups.find((s) => s.name === 'A program')!;
  const exe = psxExe(new Uint8Array(4096).map((_, i) => i), 0x80010000);
  const s = new Session(machineDesign('playstation', 'playstation'), wasm);
  const media = Object.fromEntries(s.info.media.map((m) => [m.name, m.bytes]));
  const made = await makeStorages(setups, { ...setup, storages: { disc: setup.storages.disc } }, () => null, async () => new Uint8Array(0), null, '', media, { disc: exe });
  assert.deepEqual(made.disc, discOf(exe));
});
