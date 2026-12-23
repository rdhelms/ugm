// Checks of the Amiga 500 (machines/amiga500) through its setups (machines/amiga500/setups.json), with UGM's test disk
// (checks/amiga-test-disk.ts): the disk drive loads it with UGM's start-up ROM and with AROS' ROMs, fetched at test time
// (test/fetched.ts); the mouse and its button reach it; and its tune is heard. They check this description's own
// behaviour; no claim rests on them.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { Session, type VideoFrame } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { ARROW, testDisk } from '../checks/amiga-test-disk.ts';
import { machineDesign, root as repo } from './load.ts';
import { setupsOf } from '../web/build.ts';
import { makeStorages } from '../web/setup.ts';
import { AROS, fetched } from './fetched.ts';

const FRAME = 313 * 227 * 2; // ticks

// The computer as a setup starts it, with UGM's test disk in the place of a given one.
async function started(name: string): Promise<Session> {
  const setups = setupsOf(join(repo, 'machines/amiga500'))!;
  const setup = setups.setups.find((s) => s.name === name)!;
  const files = new Map<string, Uint8Array>();
  for (const [id, f] of Object.entries(setups.files)) {
    if (Object.values(setup.storages).some((st) => st.file === id)) files.set(id, await fetched(AROS.find((a) => a.sha256 === f.sha256)!));
  }
  const s = new Session(machineDesign('amiga500', 'amiga500'), wasm);
  const sizes = Object.fromEntries(s.info.media.map((m) => [m.name, m.bytes]));
  const media = await makeStorages(setups, setup, (id) => files.get(id) ?? null, async () => new Uint8Array(0), null, '', sizes, { disk: testDisk() });
  for (const [storage, bytes] of Object.entries(media)) s.load(storage, bytes);
  return s;
}

function picture(s: Session): VideoFrame {
  for (;;) {
    const { frames } = s.run(FRAME, { untilFrame: true });
    if (frames.length > 0) return frames[0];
  }
}

const pixel = (f: VideoFrame, x: number, y: number): number => (f.rgba[(y * f.width + x) * 4] << 16) | (f.rgba[(y * f.width + x) * 4 + 1] << 8) | f.rgba[(y * f.width + x) * 4 + 2];
const bars = (f: VideoFrame): number[] => Array.from({ length: 7 }, (_, k) => pixel(f, 180 + 80 * k, 250));
const BARS = [0xffff00, 0x00ffff, 0x00ff00, 0xff00ff, 0xff0000, 0x0000ff, 0xffffff];
const count = (f: VideoFrame, color: number): number => {
  let n = 0;
  for (let y = 0; y < f.height; y++) for (let x = 0; x < f.width; x++) if (pixel(f, x, y) === color) n++;
  return n;
};

for (const [name, seconds] of [["UGM's test disk", 6], ['A disk that loads itself', 6], ['A disk with AROS', 15]] as const) {
  test(`the setup "${name}" loads UGM's test disk from the drive and runs it`, async () => {
    const s = await started(name);
    s.run(FRAME * 50 * seconds);
    assert.deepEqual(bars(picture(s)), BARS);
  });
}

test('the mouse moves the test disk\'s arrow, its left button changes the cube\'s colour, and the tune sounds on both sides', async () => {
  const s = await started("UGM's test disk");
  s.run(FRAME * 300);
  // The arrow is sprite 0, whose first word holds its first line and half its first column.
  const arrow = (): number => Number(s.machine.memValue(s.machine.memSlot('board.chip'), ARROW / 2));
  const before = arrow();
  s.setInput('mouse_x', 20n);
  s.setInput('mouse_y', 10n);
  s.run(FRAME * 3);
  assert.deepEqual([(arrow() >> 8) - (before >> 8), (arrow() & 255) - (before & 255)], [10, 10]);
  const orange = 0xff8800;
  assert.equal(count(picture(s), orange), 0);
  s.setInput('mouse_buttons', 1n);
  s.run(FRAME * 3);
  assert.ok(count(picture(s), orange) > 300);
  const { audio: [sound] } = s.run(FRAME * 25);
  for (const side of sound.channels) assert.ok(side.some((v) => v > 0) && side.some((v) => v < 0));
});
