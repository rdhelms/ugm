// Discs that UGM makes, given as a cue sheet and the files that it names: what an emulator that UGM is compared with opens,
// and what makes the image that UGM's drives read; and what UGM's discs for Play hold.

import { discTable, readSheet, readTracks } from '../web/cue.ts';

const SECTOR = 2352;
const RATE = 44100;
const bcd = (n: number): number => Math.floor(n / 10) * 16 + (n % 10);

// `sheet`: the text of a cue sheet, or the name of the file that lists the tracks (.gdi).
export type Disc = { sheet: string; files: Map<string, Uint8Array> };

// The disc's image, as Play gives it to the machine.
export function discImage({ sheet, files }: Disc): Uint8Array {
  const file = (name: string): { length: number; head: Uint8Array } | null => { const f = files.get(name); return f ? { length: f.length, head: f } : null; };
  const read = files.has(sheet) ? readTracks(new TextDecoder().decode(files.get(sheet)), file) : readSheet(sheet, file);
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

// A track of data in ISO 9660 (ECMA-119) that holds `files`, by their paths from the root, "/" between names, each from a
// sector of its own on: the volume's descriptor in sector 16, the two tables of paths in 18 and 19, the directories from 20
// on, the root first, and then the files. A name without a version has version 1. hidden: the paths of files that a listing
// does not show.
export function filesystem(volume: string, files: Map<string, Uint8Array>, hidden: string[] = []): Uint8Array {
  const both = (v: number, bytes: number): number[] => { const low = Array.from({ length: bytes }, (_, k) => (v / 256 ** k) & 0xff); return [...low, ...[...low].reverse()]; };
  const letters = (text: string, length: number): number[] => [...text.padEnd(length)].map((c) => c.charCodeAt(0));
  const record = (name: number[], sector: number, length: number, flags: number): number[] => {
    const body = [0, ...both(sector, 4), ...both(length, 4), 100, 1, 1, 0, 0, 0, 0, flags, 0, 0, ...both(1, 2), name.length, ...name];
    if (body.length % 2 === 0) body.push(0);
    return [body.length + 1, ...body];
  };
  const above = (path: string): string => path.split('/').slice(0, -1).join('/');
  const own = (path: string): string => path.split('/').at(-1)!;
  const dirs = ['']; // each before those that it holds
  for (const path of [...files.keys()].sort()) path.split('/').slice(0, -1).forEach((_, k, names) => { const d = names.slice(0, k + 1).join('/'); if (!dirs.includes(d)) dirs.push(d); });
  dirs.sort((a, b) => (a === '' ? 0 : a.split('/').length) - (b === '' ? 0 : b.split('/').length));
  const place = new Map<string, { at: number; length: number }>();
  // A directory's records, none of which crosses the end of a sector.
  const listing = (dir: string): number[] => {
    const at = (path: string) => place.get(path) ?? { at: 0, length: 0 };
    const held = [...dirs.filter((d) => d !== '' && above(d) === dir).map((d) => ({ name: own(d), path: d, flags: 2 })),
      ...[...files.keys()].filter((f) => above(f) === dir).map((f) => ({ name: own(f).includes(';') ? own(f) : `${own(f)};1`, path: f, flags: hidden.includes(f) ? 1 : 0 }))].sort((a, b) => (a.name < b.name ? -1 : 1));
    const out: number[] = [];
    for (const r of [record([0], at(dir).at, at(dir).length, 2), record([1], at(above(dir)).at, at(above(dir)).length, 2), ...held.map((h) => record(letters(h.name, 0), at(h.path).at, at(h.path).length, h.flags))]) {
      if ((out.length % 2048) + r.length > 2048) out.push(...Array<number>(2048 - (out.length % 2048)).fill(0));
      out.push(...r);
    }
    return out;
  };
  let end = 20;
  const take = (path: string, length: number, held: number) => { place.set(path, { at: end, length }); end += Math.ceil(held / 2048); };
  for (const d of dirs) { const length = Math.ceil(listing(d).length / 2048) * 2048; take(d, length, length); }
  for (const f of [...files.keys()].sort()) take(f, files.get(f)!.length, files.get(f)!.length);
  const out = new Uint8Array(end * 2048);
  const big = (v: number, bytes: number): number[] => both(v, bytes).slice(bytes);
  const paths = [both, big].map((order) => dirs.flatMap((d) => {
    const name = d === '' ? [0] : letters(own(d), 0);
    return [name.length, 0, ...order(place.get(d)!.at, 4).slice(0, 4), ...order(dirs.indexOf(above(d)) + 1, 2).slice(0, 2), ...name, ...(name.length % 2 === 1 ? [0] : [])];
  }));
  if (paths[0].length > 2048) throw new Error('the table of paths does not fit in a sector');
  const root = record([0], 20, place.get('')!.length, 2);
  out.set([1, ...letters('CD001', 5), 1, 0, ...letters('', 32), ...letters(volume, 32), ...Array<number>(8).fill(0), ...both(end, 4), ...Array<number>(32).fill(0),
    ...both(1, 2), ...both(1, 2), ...both(2048, 2), ...both(paths[0].length, 4), 18, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 19, 0, 0, 0, 0, ...root, ...letters('', 623),
    ...Array.from({ length: 4 }, () => [...letters('0'.repeat(16), 16), 0]).flat(), 1], 16 * 2048);
  out.set([255, ...letters('CD001', 5), 1], 17 * 2048);
  paths.forEach((p, k) => out.set(p, (18 + k) * 2048));
  for (const d of dirs) out.set(listing(d), place.get(d)!.at * 2048);
  for (const [f, bytes] of files) out.set(bytes, place.get(f)!.at * 2048);
  return out;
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
