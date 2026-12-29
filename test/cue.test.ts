// Discs whose tracks are files of their own (web/cue.ts): what a cue sheet says of them, and the image that they make.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { discTable, firstData, joinDiscs, readSheet, readTracks, TABLE_BYTES } from '../web/cue.ts';

const sectors = (count: number, bytes: number, fill: number): Uint8Array => new Uint8Array(count * bytes).fill(fill);
const file = (name: string, ...parts: (Uint8Array | string)[]) => ({ name, blob: new Blob(parts as BlobPart[]) });
const bytesOf = async (blob: Blob): Promise<Uint8Array> => new Uint8Array(await blob.arrayBuffer());
// The start of a WAV file with a chunk before its samples.
function wav(rate: number, samples: Uint8Array): Uint8Array {
  const head = new Uint8Array(54);
  const v = new DataView(head.buffer);
  const id = (at: number, s: string) => head.set(new TextEncoder().encode(s), at);
  id(0, 'RIFF'); v.setUint32(4, 46 + samples.length, true); id(8, 'WAVE');
  id(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true);
  id(36, 'junk'); v.setUint32(40, 1, true);
  id(46, 'data'); v.setUint32(50, samples.length, true);
  return new Uint8Array([...head, ...samples]);
}

test('a cue sheet with a file for each track: gaps in the files and out of them, and the image that holds them', async () => {
  const sheet = file('Game/Game.cue', `REM made for this test
FILE "Game (Track 1).bin" BINARY\r
  TRACK 01 MODE2/2352\r
    INDEX 01 00:00:00\r
FILE "Game (Track 2).bin" BINARY
  TRACK 02 AUDIO
    INDEX 00 00:00:00
    INDEX 01 00:00:03
FILE sound.wav WAVE
  TRACK 03 AUDIO
    PREGAP 00:00:02
    INDEX 01 00:00:00
`);
  const files = [file('Game/Game (Track 2).bin', sectors(3, 2352, 0), sectors(4, 2352, 2)), sheet, file('Game/GAME (track 1).BIN', sectors(10, 2352, 1)), file('Game/sound.wav', wav(44100, sectors(5, 2352, 3))), file('Game/readme.txt', 'x')];
  const [other, disc, ...none] = await joinDiscs(files);
  assert.equal(none.length, 0);
  assert.equal(other, files[4]);
  assert.equal(disc.name, 'Game/Game.cue');
  const tracks = [
    { number: 1, sound: false, sectorBytes: 2352 as const, gap: 0, start: 0, at: TABLE_BYTES },
    { number: 2, sound: true, sectorBytes: 2352 as const, gap: 10, start: 13, at: TABLE_BYTES + 10 * 2352 },
    { number: 3, sound: true, sectorBytes: 2352 as const, gap: 17, start: 19, at: TABLE_BYTES + 17 * 2352 }];
  const image = await bytesOf(disc.blob);
  assert.deepEqual(image.subarray(0, TABLE_BYTES), discTable({ tracks, end: 24 }));
  assert.equal(image.length, TABLE_BYTES + 24 * 2352);
  const inEach = Array.from({ length: 24 }, (_, k) => new Set(image.subarray(TABLE_BYTES + k * 2352, TABLE_BYTES + (k + 1) * 2352)));
  assert.ok(inEach.every((s) => s.size === 1));
  assert.deepEqual(inEach.map((s) => [...s][0]), [...Array(10).fill(1), 0, 0, 0, 2, 2, 2, 2, 0, 0, 3, 3, 3, 3, 3]);
});

test('a cue sheet of one file with several tracks, the first of 2,048 bytes a sector', () => {
  const text = 'FILE "a.bin" BINARY\n TRACK 01 MODE1/2048\n  INDEX 01 00:00:00\n TRACK 02 AUDIO\n  INDEX 00 00:01:00\n  INDEX 01 00:01:10\n';
  const { tracks, end, pieces } = readSheet(text, () => ({ length: 75 * 2048 + 30 * 2352, head: new Uint8Array(0) }));
  assert.equal(end, 105);
  assert.deepEqual(tracks.map((t) => [t.gap, t.start, t.at, t.sectorBytes]), [[0, 0, TABLE_BYTES, 2048], [75, 85, TABLE_BYTES + 75 * 2048, 2352]]);
  assert.deepEqual(pieces, [{ file: 'a.bin', at: 0, count: 75 * 2048 }, { file: 'a.bin', at: 75 * 2048, count: 30 * 2352 }]);
});

test('the image holds the first track of data before the others, and its sectors are found there', () => {
  const text = 'FILE "a.bin" BINARY\n TRACK 01 AUDIO\n  INDEX 01 00:00:00\n TRACK 02 MODE1/2352\n  INDEX 00 00:00:10\n  INDEX 01 00:00:12\nFILE "b.bin" BINARY\n TRACK 03 MODE1/2048\n  INDEX 01 00:00:00\n';
  const { tracks, end, pieces } = readSheet(text, (n) => ({ length: n === 'a.bin' ? 20 * 2352 : 5 * 2048, head: new Uint8Array(0) }));
  assert.deepEqual(tracks.map((t) => [t.gap, t.start, t.at]), [[0, 0, TABLE_BYTES + 10 * 2352], [10, 12, TABLE_BYTES], [20, 20, TABLE_BYTES + 20 * 2352]]);
  assert.deepEqual(pieces, [{ file: 'a.bin', at: 10 * 2352, count: 10 * 2352 }, { file: 'a.bin', at: 0, count: 10 * 2352 }, { file: 'b.bin', at: 0, count: 5 * 2048 }]);
  assert.equal(firstData(discTable({ tracks, end }))(3), TABLE_BYTES + 5 * 2352 + 16);
  assert.equal(firstData(discTable({ tracks: tracks.slice(0, 1), end: 10 }))(0), -Infinity);
  assert.equal(firstData(new Uint8Array(4096))(3), 3 * 2048);
});

test('a disc of one file with one track of data stays that file, and each sheet takes the files of its own folder', async () => {
  const text = 'FILE "game.bin" BINARY\n TRACK 01 MODE2/2352\n  INDEX 01 00:00:00\n';
  const [a, b] = [file('one/game.bin', sectors(2, 2352, 1)), file('two/game.bin', sectors(2, 2352, 2))];
  assert.deepEqual(await joinDiscs([file('two/game.cue', text), a, b, file('one/game.cue', text)]), [b, a]);
});

test('a sheet that names none of the files stays a file, unless it is alone; what cannot be read is said', async () => {
  const text = 'FILE "game.bin" BINARY\n TRACK 01 MODE2/2352\n  INDEX 01 00:00:00\n';
  const alone = [file('game.cue', text)];
  await assert.rejects(joinDiscs(alone), /names "game.bin", which is not among the files/);
  const kept = [...alone, file('other.bin', 'x')];
  assert.deepEqual(await joinDiscs(kept), kept);
  await assert.rejects(joinDiscs([file('a.cue', 'FILE "a.wav" WAVE\n TRACK 01 AUDIO\n  INDEX 01 00:00:00\n'), file('a.wav', wav(48000, sectors(1, 2352, 0)))]), /44,100 samples a second/);
  await assert.rejects(joinDiscs([file('a.cue', 'FILE "a.mp3" MP3\n TRACK 01 AUDIO\n  INDEX 01 00:00:00\n'), file('a.mp3', 'x')]), /of the kind MP3/);
  await assert.rejects(joinDiscs([file('a.cue', 'FILE "a.bin" BINARY\n TRACK 01 AUDIO\n  INDEX 01 00:00:00\n TRACK 02 AUDIO\n  INDEX 01 01:00:00\n'), file('a.bin', sectors(3, 2352, 0))]), /shorter than the cue sheet says/);
});

test("a Dreamcast's disc: the dense part begins at sector 45,000, its first track of data comes first, and the hole before it is told", async () => {
  const tracks = [
    { number: 1, sound: false, sectorBytes: 2352 as const, gap: 0, start: 0, at: TABLE_BYTES + 30 * 2352, hole: 100 },
    { number: 2, sound: true, sectorBytes: 2352 as const, gap: 400, start: 400, at: TABLE_BYTES + 330 * 2352, hole: 44500 },
    { number: 3, sound: false, sectorBytes: 2352 as const, gap: 45000, start: 45000, at: TABLE_BYTES }];
  const files = [file('a/1.bin', sectors(300, 2352, 1)), file('a/2 of 3.raw', sectors(100, 2352, 2)), file('a/3.bin', sectors(30, 2352, 3))];
  const list = file('a/disc.gdi', '3\r\n1 0 4 2352 1.bin 0\r\n2 400 0 2352 "2 of 3.raw" 0\r\n3 45000 4 2352 3.bin 0\r\n');
  const [disc, ...none] = await joinDiscs([...files, list]);
  assert.equal(none.length, 0);
  const image = await bytesOf(disc.blob);
  assert.deepEqual(image.subarray(0, TABLE_BYTES), discTable({ tracks, end: 45030 }));
  assert.deepEqual([0, 29, 30, 329, 330, 429].map((k) => image[TABLE_BYTES + k * 2352]), [3, 3, 1, 1, 2, 2]);
  assert.equal(firstData(image)(16), TABLE_BYTES + 16 * 2352 + 16);
  // A cue sheet says it with a remark, and has the tracks before it without a hole.
  const sheet = 'REM SINGLE-DENSITY AREA\nFILE "1" BINARY\n TRACK 01 MODE1/2352\n  INDEX 01 00:00:00\nREM HIGH-DENSITY AREA\nFILE "3" BINARY\n TRACK 02 MODE1/2352\n  INDEX 01 00:00:00\n';
  const read = readSheet(sheet, (n) => ({ length: (n === '1' ? 300 : 30) * 2352, head: new Uint8Array(0) }));
  assert.deepEqual(read.tracks.map((t) => [t.start, t.at, t.hole ?? 0]), [[0, TABLE_BYTES + 30 * 2352, 44700], [45000, TABLE_BYTES, 0]]);
  const at = () => ({ length: 2352, head: new Uint8Array(0) });
  assert.throws(() => readTracks('2\n1 0 4 2352 a 0\n', at), /as many as it says/);
  assert.throws(() => readTracks('1\n1 0 4 2336 a 0\n', at), /2336/);
  assert.throws(() => readTracks('1\n1 0 4 2352 a 0\n', () => null), /"a"/);
});
