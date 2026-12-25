// Checks of the Amiga 1200 (machines/amiga1200) through its setups (machines/amiga1200/setups.json), with UGM's test disk
// for it (checks/amiga1200-test-disk.ts): the disk drive loads it with UGM's start-up ROM and with AROS' ROMs, fetched at
// test time (test/fetched.ts), on PAL and NTSC machines; the mouse and its button reach it; and its tune is heard. They
// check this description's own behaviour; no claim rests on them.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { Session, type VideoFrame } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { amiga1200TestDisk } from '../checks/amiga1200-test-disk.ts';
import { machineDesign, root as repo } from './load.ts';
import { setupsOf } from '../web/build.ts';
import { makeStorages } from '../web/setup.ts';
import { AROS, fetched } from './fetched.ts';

const SECOND = 14187580; // ticks

// The computer as a setup starts it, with UGM's test disk in the place of a given one.
async function started(name: string, component = 'amiga1200'): Promise<Session> {
  const setups = setupsOf(join(repo, 'machines/amiga1200'))!;
  const setup = setups.setups.find((s) => s.name === name)!;
  const files = new Map<string, Uint8Array>();
  for (const [id, f] of Object.entries(setups.files)) {
    if (Object.values(setup.storages).some((st) => st.file === id)) files.set(id, await fetched(AROS.find((a) => a.sha256 === f.sha256)!));
  }
  const s = new Session(machineDesign(component, 'amiga1200'), wasm);
  const sizes = Object.fromEntries(s.info.media.map((m) => [m.name, m.bytes]));
  const media = await makeStorages(setups, setup, (id) => files.get(id) ?? null, async () => new Uint8Array(0), null, '', sizes, { disk: amiga1200TestDisk() });
  for (const [storage, bytes] of Object.entries(media)) s.load(storage, bytes);
  return s;
}

function picture(s: Session): VideoFrame {
  for (;;) {
    const { frames } = s.run(SECOND / 50, { untilFrame: true });
    if (frames.length > 0) return frames[0];
  }
}

const pixel = (f: VideoFrame, x: number, y: number): number => (f.rgba[(y * f.width + x) * 4] << 16) | (f.rgba[(y * f.width + x) * 4 + 1] << 8) | f.rgba[(y * f.width + x) * 4 + 2];
// How many colours one line of the picture has: the line of the display whose number is `line`, where `first` is the picture's first.
const colorsOf = (f: VideoFrame, line: number, first: number): number => new Set(Array.from({ length: f.width }, (_, x) => pixel(f, x, line - first))).size;
const PALETTE_LINE = 0x2c + 240; // a line of the test disk's 256 colours side by side
const BALLS_LINE = 0x2c + 132; // one of its picture
const [LIGHT, PRESSED] = [0xffaa33, 0x33ccff]; // the arrow, and while the mouse's button is held

for (const [name, component, seconds] of [["UGM's test disk", 'amiga1200', 6], ['A disk that loads itself', 'amiga1200', 6], ['A disk with AROS', 'amiga1200(FAST = 4)', 15]] as const) {
  test(`the setup "${name}" loads UGM's test disk for the Amiga 1200 from the drive and runs it`, async () => {
    const s = await started(name, component);
    s.run(SECOND * seconds);
    assert.ok(colorsOf(picture(s), PALETTE_LINE, 26) >= 250);
  });
}

test('an NTSC Amiga 1200 runs UGM\'s test disk with 60 pictures a second', async () => {
  const s = await started("UGM's test disk", 'amiga1200(NTSC = 1)');
  s.run(SECOND * 6);
  const { frames } = s.run(SECOND);
  assert.ok(frames.length >= 59 && frames.length <= 61, `${frames.length} pictures`);
  assert.ok(colorsOf(frames[0], BALLS_LINE, 20) > 50);
});

test('the mouse moves the arrow of the Amiga 1200\'s test disk, its left button changes the arrow\'s colour, and the tune sounds on both sides', async () => {
  const s = await started("UGM's test disk");
  s.run(SECOND * 6);
  // The arrow's first dot: the first of its colour from the top, and from the left in that line.
  const arrow = (f: VideoFrame, color: number): [number, number] | null => {
    for (let y = 0; y < f.height; y++) for (let x = 0; x < f.width; x++) if (pixel(f, x, y) === color) return [x, y];
    return null;
  };
  const before = arrow(picture(s), LIGHT)!;
  s.setInput('mouse_x', 20n);
  s.setInput('mouse_y', 10n);
  s.run(SECOND / 10);
  const f = picture(s), after = arrow(f, LIGHT)!;
  assert.deepEqual([(after[0] - before[0]) / (f.width / 358), after[1] - before[1]], [20, 10]);
  s.setInput('mouse_buttons', 1n);
  s.run(SECOND / 10);
  const pressed = picture(s);
  assert.deepEqual([arrow(pressed, LIGHT), arrow(pressed, PRESSED)], [null, after]);
  const { audio: [sound] } = s.run(SECOND / 2);
  for (const side of sound.channels) assert.ok(side.some((v) => v > 0) && side.some((v) => v < 0));
});
