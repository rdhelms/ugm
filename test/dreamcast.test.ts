// Tests of the Dreamcast (machines/dreamcast) with UGM's own start-up program (checks/dreamcast-start-rom.ts) beside its evidence
// checks: what a game keeps on the memory card, the sound of a disc's own track, and a disc that a person changes.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { discImage } from '../checks/compact-discs.ts';
import { dreamcastDisc } from '../checks/dreamcast-disc.ts';
import { answer, fontsArchive, noise, packet, pads } from '../checks/dreamcast-flycast.ts';
import { DONE, programOf, rest, ROW, write } from '../checks/dreamcast-programs.ts';
import { startRom } from '../checks/dreamcast-start-rom.ts';
import { frequency } from '../checks/genesis-test-card.ts';
import { elaborate } from '../src/elaborate.ts';
import { CHANGE_SECONDS, Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { nodeEnv } from './corpus.ts';
import { machineSources } from './load.ts';

const SECOND = 1000000;
const TURN = 200000000 / 2; // of a program's rest(): one second takes about so many
const discOf = (steps: number[][], sound?: Uint8Array, data: Uint8Array = new Uint8Array(2048)): Uint8Array =>
  discImage({ sheet: 'disc.gdi', files: dreamcastDisc('TEST', [{ name: '1ST_READ.BIN', data: programOf(steps) }, { name: 'DATA.BIN', data }], sound) });

async function started(disc: Uint8Array): Promise<Session> {
  const session = new Session(elaborate(machineSources('dreamcast'), 'dreamcast'), wasm);
  session.load('bios', startRom(await fontsArchive(nodeEnv)));
  session.load('disc', disc);
  return session;
}
// What the program has read, once it has ended.
function rowOf(session: Session): number[] {
  const ram = session.machine.memSlot('board.ram');
  const word = (at: number): number => [3, 2, 1, 0].reduce((v, i) => v * 256 + Number(session.machine.memValue(ram, (at & 0xffffff) + i)), 0);
  assert.equal(word(DONE), 1, 'the program came to its end');
  return Array.from({ length: word(DONE + 4) }, (_, i) => word(ROW + 4 * i));
}

test('what a program keeps on the memory card is there at another start', async () => {
  const block = 0x20000000;
  const parts = [0, 1, 2, 3].map((k) => noise(40 + k, 32));
  const keeps = await started(discOf([rest(30000000), ...parts.flatMap((p, k) => pads([0x2200010c, 0x02000000, block | (k << 8), ...p], 4)), ...pads([0x0200010d, 0x02000000, block | 0x400], 4), answer(0, 1)]));
  keeps.run(3 * SECOND);
  assert.equal(rowOf(keeps).at(-1)! & 0xff, 7, 'the card says that it has kept the block');
  const finds = await started(discOf([rest(30000000), ...pads([0x0200010b, 0x02000000, block], 134), answer(3, 128)]));
  finds.load('card', keeps.content('card'));
  finds.run(3 * SECOND);
  assert.deepEqual(rowOf(finds).slice(-128), parts.flat());
});

test("the sound of a disc's own track comes on both sides, and ends with the track", async () => {
  // Three seconds of 441 Hz on the left and 882 Hz on the right.
  const music = new Int16Array(75 * 3 * 588 * 2).map((_, i) => Math.round(8000 * Math.sin((2 * Math.PI * (i >> 1)) / (i & 1 ? 50 : 100))));
  const [from, to] = [600, 600 + 75 * 3].map((s) => s + 150);
  const session = await started(discOf([write(4, 0xa0702800, 15), write(4, 0xa0702040, 0xf1f), write(4, 0xa0702044, 0xf0f),
    ...packet([0x20, 1, from >> 16, (from >> 8) & 255, from & 255, 0, 0, 0, to >> 16, (to >> 8) & 255, to & 255])], new Uint8Array(music.buffer)));
  const sides: number[][] = [[], []];
  for (let k = 0; k < 6; k++) for (const { channels } of session.run(SECOND).audio) channels.forEach((c, side) => { for (const v of c) sides[side].push(v); });
  const first = sides[0].findIndex((v) => Math.abs(v) > 100);
  assert.ok(first > 0 && first < 2.5 * 44100, 'the sound begins');
  [441, 882].forEach((hz, side) => {
    const got = frequency(Int32Array.from(sides[side].slice(first + 1000, first + 45100)), 44100);
    assert.ok(Math.abs(got.hz - hz) < 0.5 && got.span > 4000, `${hz} Hz: ${got.hz} Hz, ${got.span} high`);
    assert.ok(sides[side].slice(first + 3.2 * 44100).every((v) => v === 0), 'silent after the track');
  });
});

test('a program is told that the person has changed the disc, and reads the new one', async () => {
  const sector = 45150 + 21; // the first of the volume's first file
  const reads = packet([0x30, 0x20, sector >> 16, (sector >> 8) & 255, sector & 255, 0, 0, 0, 0, 0, 1], 4);
  const old = discOf([...reads, rest(TURN * 6), ...packet([0x00]), ...packet([0x13, 0, 0, 0, 10], 5), ...packet([0x00]), ...reads]);
  const fresh = discImage({ sheet: 'disc.gdi', files: dreamcastDisc('OTHER', [{ name: '1ST_READ.BIN', data: Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8) }]) });
  const session = await started(old);
  session.run(2 * SECOND);
  session.load('disc', new Uint8Array(0));
  session.run(SECOND * CHANGE_SECONDS);
  session.load('disc', fresh);
  session.run(10 * SECOND);
  const row = rowOf(session);
  // The row has, for each packet, what its waits said, what was read, and at the end the drive's state and its fault.
  assert.deepEqual([row[15] & 1, row[16] >> 4], [1, 6], 'the drive refuses, as something has happened');
  assert.deepEqual([row[22] & 0xff, row[26] & 0xff], [0xf0, 0x28], 'the disc may have changed');
  assert.deepEqual(row.slice(-7, -3).map((v) => v & 0xffff), [0x0201, 0x0403, 0x0605, 0x0807], 'the new disc');
});
