// Discs that UGM makes, given as a cue sheet and the files that it names: what an emulator that UGM is compared with opens,
// and what makes the image that UGM's drives read; and what UGM's discs for Play hold.

import { discTable, readSheet } from '../web/cue.ts';

const SECTOR = 2352;
const RATE = 44100;
const bcd = (n: number): number => Math.floor(n / 10) * 16 + (n % 10);

export type Disc = { sheet: string; files: Map<string, Uint8Array> };

// The disc's image, as Play gives it to the machine.
export function discImage({ sheet, files }: Disc): Uint8Array {
  const read = readSheet(sheet, (name) => { const f = files.get(name); return f ? { length: f.length, head: f } : null; });
  const parts = [discTable(read), ...read.pieces.map((p) => ('zeros' in p ? new Uint8Array(p.zeros) : files.get(p.file)!.subarray(p.at, p.at + p.count)))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

// A disc whose track 1 holds 2,048 bytes of `held` in each sector, and whose track 2 is music.
export function dataAndMusic(held: Uint8Array, music: Uint8Array): Disc {
  const count = Math.ceil(held.length / 2048);
  const data = new Uint8Array(count * SECTOR);
  for (let n = 0; n < count; n++) {
    data.fill(0xff, n * SECTOR + 1, n * SECTOR + 11);
    data.set([0, bcd(2 + Math.floor(n / 75)), bcd(n % 75), 1], n * SECTOR + 12);
    data.set(held.subarray(n * 2048, (n + 1) * 2048), n * SECTOR + 16);
  }
  const sheet = `FILE "data.bin" BINARY
  TRACK 01 MODE1/2352
    INDEX 01 00:00:00
FILE "music.bin" BINARY
  TRACK 02 AUDIO
    INDEX 01 00:00:00
`;
  return { sheet, files: new Map([['data.bin', data], ['music.bin', music]]) };
}

// ----- sounds -----

// Eight notes over two chords in `sectors` sectors of a disc's sound, each a sum of three overtones, the left and right sides a
// little apart in time. Played again and again it goes on without a break.
export function tune(notes: number[], chords: number[][], sectors: number): Uint8Array {
  const count = sectors * 588;
  const out = new DataView(new ArrayBuffer(count * 4));
  const each = count / notes.length;
  const tone = (hz: number, t: number): number => [1, 0.4, 0.15].reduce((v, much, k) => v + much * Math.sin(2 * Math.PI * hz * (k + 1) * t), 0);
  for (let k = 0; k < count; k++) {
    for (const side of [0, 1]) {
      const at = (k + side * 60) % count;
      const [note, t] = [Math.floor(at / each), (at % each) / RATE];
      const [half, long] = [Math.floor(note / 4), (at % (4 * each)) / RATE];
      const v = 5000 * Math.min(1, t * 200) * Math.exp(-6 * t) * tone(notes[note], t)
        + 1500 * Math.min(1, long * 50, (4 * each / RATE - long) * 50) * chords[half].reduce((s, hz) => s + tone(hz, long), 0);
      out.setInt16(4 * k + 2 * side, Math.round(v), true);
    }
  }
  return new Uint8Array(out.buffer);
}

// A bell's sound of `count` samples from -1 to 1, `rate` a second.
export const rung = (count: number, rate: number): number[] => Array.from({ length: count }, (_, k) => {
  const t = k / rate;
  return Math.min(1, (count - k) / 400) * [[880, 1, 3], [2429, 0.5, 5], [4752, 0.25, 9]].reduce((v, [hz, much, fast]) => v + (much / 1.75) * Math.exp(-fast * t) * Math.sin(2 * Math.PI * hz * t), 0);
});
