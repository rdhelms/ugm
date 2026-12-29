// The image of a compact disc, or of a Dreamcast's GD-ROM, whose tracks are files of their own, as a cue sheet (.cue) or a list of
// tracks (.gdi) names them: one content, which a machine with a disc drive reads in parts (src/content.ts) as it reads any other
// image.
//
// The image begins with a table of 2,352 bytes, and the sectors of the tracks follow: those of the disc's main track, so
// that the start of the image tells what disc it is, and then those of the others, in their order. The main track is the first
// one of data, on a GD-ROM the first one of data in its dense part, which begins at sector 45,000. Numbers are of 32
// bits, least significant byte first; sectors are counted from the disc's sector 0, the first after the gap of 150 sectors
// before the first track, which no image holds.
//   0   the 8 characters "UGM disc"
//   8   the number of the first track, a byte, and at 9 that of the last
//   12  the sector after the last track
//   16k for track k (1 to 99), 16 bytes: the sector where it begins, with the gap before it (index 0); the sector where its
//       sound or data begin (index 1); the byte of the image where the first of these sectors is; a byte that is 1 when its
//       sectors are whole, 2,352 bytes each, and 0 when they are the 2,048 bytes of data of each; a byte that is 1 for
//       a track of sound: 588 samples a sector, each 16 bits for the left and 16 for the right; and in 16 bits how many sectors
//       between its last one and the next track are of no track

export const TABLE_BYTES = 2352;
const MARK = 'UGM disc';
const DENSE = 45000;

export type Track = { number: number; sound: boolean; sectorBytes: 2048 | 2352; gap: number; start: number; at: number; hole?: number };
// A part of the image: bytes of one of the files that the sheet names, or zeros.
export type Piece = { file: string; at: number; count: number } | { zeros: number };
export type Sheet = { tracks: Track[]; end: number; pieces: Piece[] };

export function discTable({ tracks, end }: Pick<Sheet, 'tracks' | 'end'>): Uint8Array {
  const out = new Uint8Array(TABLE_BYTES);
  const v = new DataView(out.buffer);
  out.set(new TextEncoder().encode(MARK));
  out[8] = tracks[0].number;
  out[9] = tracks.at(-1)!.number;
  v.setUint32(12, end, true);
  for (const t of tracks) {
    const k = 16 * t.number;
    [t.gap, t.start, t.at].forEach((x, i) => v.setUint32(k + 4 * i, x, true));
    out[k + 12] = t.sectorBytes === 2352 ? 1 : 0;
    out[k + 13] = t.sound ? 1 : 0;
    v.setUint16(k + 14, t.hole ?? 0, true);
  }
  return out;
}

const mainOf = (tracks: { sound: boolean; start: number }[]): number => {
  const dense = tracks.findIndex((t) => !t.sound && t.start >= DENSE);
  return dense >= 0 ? dense : tracks.findIndex((t) => !t.sound);
};

// Where in the image of a disc, whose first bytes these are, the 2,048 bytes of data of a sector begin, counted from the
// first of the main track. An image without a table is one track of data, in whole sectors when it begins with the
// 12 bytes with which each of those does. (A disc without data has none: the place is before the image.)
export function firstData(head: Uint8Array): (sector: number) => number {
  const v = new DataView(head.buffer, head.byteOffset, head.length);
  const table = head.length >= TABLE_BYTES && [...MARK].every((c, i) => head[i] === c.charCodeAt(0));
  const main = table ? mainOf(Array.from({ length: head[9] - head[8] + 1 }, (_, i) => ({ sound: head[16 * (head[8] + i) + 13] === 1, start: v.getUint32(16 * (head[8] + i) + 4, true) }))) : 0;
  if (main < 0) return () => -Infinity;
  const k = table ? 16 * (head[8] + main) : 0;
  const whole = table ? head[k + 12] === 1 : [0, ...Array<number>(10).fill(255), 0].every((b, i) => head[i] === b);
  const size = whole ? 2352 : 2048;
  const first = table ? v.getUint32(k + 8, true) + (v.getUint32(k + 4, true) - v.getUint32(k, true)) * size : 0;
  return (sector) => first + sector * size + (!whole ? 0 : head[first + sector * size + 15] === 2 ? 24 : 16);
}

const KINDS: Record<string, { sound: boolean; sectorBytes: 2048 | 2352 }> = {
  AUDIO: { sound: true, sectorBytes: 2352 },
  'MODE1/2048': { sound: false, sectorBytes: 2048 },
  'MODE1/2352': { sound: false, sectorBytes: 2352 },
  'MODE2/2048': { sound: false, sectorBytes: 2048 },
  'MODE2/2352': { sound: false, sectorBytes: 2352 },
};

const sectorsOf = (time: string | undefined): number => {
  const m = /^(\d+):(\d\d):(\d\d)$/.exec(time ?? '');
  if (!m || Number(m[2]) > 59 || Number(m[3]) > 74) throw new Error(`the cue sheet gives "${time ?? ''}" for a time`);
  return (Number(m[1]) * 60 + Number(m[2])) * 75 + Number(m[3]);
};

// Where the samples of a WAV file (RIFF, 44,100 samples a second of 16 bits for two sides) are, from its first bytes.
function samplesOf(name: string, head: Uint8Array, length: number): { at: number; count: number } {
  const v = new DataView(head.buffer, head.byteOffset, head.length);
  const id = (at: number): string => String.fromCharCode(...head.subarray(at, at + 4));
  let fits = false;
  if (head.length >= 12 && id(0) === 'RIFF' && id(8) === 'WAVE') {
    for (let at = 12; at + 8 <= head.length;) {
      const size = v.getUint32(at + 4, true);
      if (id(at) === 'fmt ' && at + 24 <= head.length) fits = v.getUint16(at + 8, true) === 1 && v.getUint16(at + 10, true) === 2 && v.getUint32(at + 12, true) === 44100 && v.getUint16(at + 22, true) === 16;
      if (id(at) === 'data' && fits) return { at: at + 8, count: Math.min(size, length - at - 8) };
      at += 8 + size + (size % 2);
    }
  }
  throw new Error(`"${name}" is not a WAV file with a disc's sound: 44,100 samples a second of 16 bits, for two sides`);
}

// The disc that a cue sheet describes. file(name): the length and the first bytes of a file that the sheet names, or null
// when it is not at hand.
export function readSheet(text: string, file: (name: string) => { length: number; head: Uint8Array } | null): Sheet {
  type Listed = { number: number; kind: string; before: number; after: number; index0: number | null; index1: number | null; dense: boolean };
  const files: { name: string; type: string; tracks: Listed[] }[] = [];
  let track: Listed | null = null;
  let dense = false;
  for (const line of text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)) {
    const words = [...line.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]);
    switch (words[0]?.toUpperCase()) {
      case 'FILE':
        files.push({ name: words.slice(1, Math.max(2, words.length - 1)).join(' '), type: (words.length > 2 ? words.at(-1)! : 'BINARY').toUpperCase(), tracks: [] });
        break;
      case 'TRACK':
        if (files.length === 0) throw new Error('the cue sheet has a track before its first file');
        track = { number: Number(words[1]), kind: (words[2] ?? '').toUpperCase(), before: 0, after: 0, index0: null, index1: null, dense };
        dense = false;
        files.at(-1)!.tracks.push(track);
        break;
      case 'REM': dense ||= words[1]?.toUpperCase() === 'HIGH-DENSITY'; break;
      case 'PREGAP': if (track) track.before = sectorsOf(words[1]); break;
      case 'POSTGAP': if (track) track.after = sectorsOf(words[1]); break;
      case 'INDEX':
        if (track && Number(words[1]) === 0) track.index0 = sectorsOf(words[2]);
        if (track && Number(words[1]) === 1) track.index1 = sectorsOf(words[2]);
        break;
    }
  }

  const tracks: Track[] = [];
  const runs: Piece[][] = []; // of each track
  let sector = 0;
  for (const f of files) {
    if (f.tracks.length === 0) continue;
    const found = file(f.name);
    if (!found) throw new Error(`the cue sheet names "${f.name}", which is not among the files: give it together with all the files it names`);
    if (f.type !== 'BINARY' && f.type !== 'WAVE') throw new Error(`"${f.name}" is of the kind ${f.type}, which UGM does not read: a disc's tracks are BINARY or WAVE files`);
    const samples = f.type === 'WAVE' ? samplesOf(f.name, found.head, found.length) : { at: 0, count: found.length };
    let from = samples.at; // the byte of the file where the track begins
    f.tracks.forEach((t, k) => {
      const kind = KINDS[t.kind];
      if (!kind) throw new Error(`track ${t.number} is of the kind ${t.kind}, which UGM does not read`);
      if (t.index1 === null || !(t.number >= 1 && t.number <= 99) || (tracks.length > 0 && t.number !== tracks.at(-1)!.number + 1)) throw new Error('the cue sheet does not say where each track begins, in order');
      const first = t.index0 ?? t.index1;
      const next = f.tracks[k + 1];
      if (k === 0) from += first * kind.sectorBytes;
      const left = samples.at + samples.count - from;
      const sectors = next ? (next.index0 ?? next.index1 ?? first) - first : Math.floor(left / kind.sectorBytes);
      if (sectors < 0 || sectors * kind.sectorBytes > left || t.index1 - first > sectors) throw new Error(`"${f.name}" is shorter than the cue sheet says`);
      if (t.dense && sector < DENSE && tracks.length > 0) {
        tracks.at(-1)!.hole = DENSE - sector;
        sector = DENSE;
      }
      tracks.push({ number: t.number, ...kind, gap: sector, start: sector + t.before + t.index1 - first, at: 0 });
      runs.push([{ zeros: t.before * kind.sectorBytes }, { file: f.name, at: from, count: sectors * kind.sectorBytes }, { zeros: t.after * kind.sectorBytes }]);
      sector += t.before + sectors + t.after;
      from += sectors * kind.sectorBytes;
    });
  }
  if (tracks.length === 0) throw new Error('the cue sheet lists no track');
  return sheetOf(tracks, runs, sector);
}

// The disc with these tracks, whose pieces are in `runs`: `at` of each is said here.
function sheetOf(tracks: Track[], runs: Piece[][], end: number): Sheet {
  const data = mainOf(tracks);
  const pieces: Piece[] = [];
  let at = TABLE_BYTES;
  for (const k of [...(data < 0 ? [] : [data]), ...tracks.keys()].filter((x, i, all) => all.indexOf(x) === i)) {
    tracks[k].at = at;
    for (const piece of runs[k]) {
      const count = 'zeros' in piece ? piece.zeros : piece.count;
      if (count > 0) pieces.push(piece);
      at += count;
    }
  }
  return { tracks, end, pieces };
}

// The disc that a list of tracks (.gdi) describes: the count of them, and of each its number, its first sector, 4 for data or 0 for
// sound, the bytes of a sector, its file, and the byte of it where the track begins.
export function readTracks(text: string, file: (name: string) => { length: number; head: Uint8Array } | null): Sheet {
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/).filter((l) => l.trim());
  const tracks: Track[] = [];
  const runs: Piece[][] = [];
  let end = 0;
  for (const line of lines.slice(1)) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(?:"([^"]*)"|(\S+))\s+(\d+)\s*$/.exec(line);
    if (!m) throw new Error(`the list of the disc's tracks has the line "${line.trim()}", which UGM does not read`);
    const [number, start, control, sectorBytes, at] = [m[1], m[2], m[3], m[4], m[7]].map(Number);
    const name = m[5] ?? m[6];
    const found = file(name);
    if (!found) throw new Error(`the list of the disc's tracks names "${name}", which is not among the files: give it together with all the files it names`);
    if (sectorBytes !== 2048 && sectorBytes !== 2352) throw new Error(`track ${number} has sectors of ${sectorBytes} bytes, which UGM does not read`);
    if (!(number >= 1 && number <= 99) || (tracks.length > 0 && (number !== tracks.at(-1)!.number + 1 || start < end))) throw new Error('the list of the disc\'s tracks does not say where each begins, in order');
    const count = Math.max(0, Math.floor((found.length - at) / sectorBytes));
    if (tracks.length > 0) tracks.at(-1)!.hole = start - end;
    tracks.push({ number, sound: control !== 4, sectorBytes, gap: tracks.length > 0 ? start : 0, start, at: 0 });
    runs.push([{ zeros: tracks.length > 1 ? 0 : start * sectorBytes }, { file: name, at, count: count * sectorBytes }]);
    end = start + count;
  }
  if (tracks.length === 0 || tracks.length !== Number(lines[0])) throw new Error('the list of the disc\'s tracks does not have as many as it says');
  return sheetOf(tracks, runs, end);
}

// ----- the files that a person opens ----------------------------------------------------------------------------------

export type Named = { name: string; blob: Blob }; // name: with its folders, when it came with some
const HEAD = 2 ** 16;
const parts = (name: string): string[] => name.toLowerCase().split(/[/\\]/);

// The files, with the disc's image in the place of each cue sheet, or list of tracks, and of the files that it names. A disc that is one file
// with one track of data stays that file, which is an image already, and a sheet that names none of the files stays too,
// unless it is the only file.
export async function joinDiscs(files: Named[]): Promise<Named[]> {
  const discs: Named[] = [];
  const used = new Set<Named>();
  for (const sheet of files.filter((f) => /\.(cue|gdi)$/i.test(f.name))) {
    const text = await sheet.blob.text();
    // The file of a name that the sheet gives: the one in the sheet's own folder, or else one in any.
    const named = (name: string): Named | undefined => {
      const same = files.filter((f) => f !== sheet && parts(f.name).at(-1) === parts(name).at(-1));
      return same.find((f) => parts(f.name).slice(0, -1).join('/') === parts(sheet.name).slice(0, -1).join('/')) ?? same[0];
    };
    const list = /\.gdi$/i.test(sheet.name);
    const names = [...text.matchAll(list ? /^\s*\d+\s+\d+\s+\d+\s+\d+\s+(?:"([^"]*)"|(\S+))\s+\d+\s*$/gm : /^\s*FILE\s+(?:"([^"]*)"|(.*\S)\s+\S+\s*$)/gim)].map((m) => m[1] ?? m[2]);
    if (files.length > 1 && !names.some(named)) continue;
    const heads = new Map<string, Uint8Array>();
    for (const n of names) if (named(n)) heads.set(n, new Uint8Array(await named(n)!.blob.slice(0, HEAD).arrayBuffer()));
    const { tracks, end, pieces } = (list ? readTracks : readSheet)(text, (n) => (heads.has(n) ? { length: named(n)!.blob.size, head: heads.get(n)! } : null));
    for (const f of [sheet, ...names.map((n) => named(n)!)]) used.add(f);
    const [only] = pieces;
    discs.push(tracks.length === 1 && pieces.length === 1 && 'file' in only && !tracks[0].sound ? named(only.file)!
      : { name: sheet.name, blob: new Blob([discTable({ tracks, end }) as BlobPart, ...pieces.map((p): BlobPart => ('zeros' in p ? new Uint8Array(p.zeros) : named(p.file)!.blob.slice(p.at, p.at + p.count)))]) });
  }
  return [...files.filter((f) => !used.has(f)), ...discs];
}
