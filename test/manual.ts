// Reading the words of printed matter that a person's own copy holds as a PDF of scanned pages, and the words that a
// game shows on its screen, as a player reads them. A PDF's images are decoded here, and their text is recognised by
// Tesseract (tesseract.js 7.0.0, Apache-2.0, a development dependency) with its English data (@tesseract.js-data/eng,
// Apache-2.0): 4.0.0_best_int for its LSTM engine, and 4.0.0, which also holds the data of its legacy engine, which
// matches characters by their shapes and reads the small figures of a scanned table more faithfully than the LSTM
// engine. Both are fetched at test time and pinned by SHA-256, never stored in this repository. A check states the
// rule by which it takes a word from what is read; the word itself is never written in this repository.

import { inflateSync } from 'node:zlib';
import { join } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import { sha256 } from '../src/index.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';

// Tesseract's English data, by engine.
const ENGLISH = {
  lstm: { url: 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', sha256: '45b4cb346724ac1774f1c36f42f182b887bcdb28ebe63e6fff90ac41f3fcff91' },
  legacy: { url: 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng/4.0.0/eng.traineddata.gz', sha256: 'ed350f3752f81ee8f38769edc14d92d997dababe23b565c59879372cc46a2468' },
};

type Worker = Awaited<ReturnType<typeof import('tesseract.js').createWorker>>;

// A Tesseract worker for English on one engine, its data fetched and checked.
async function englishWorker(engine: keyof typeof ENGLISH): Promise<Worker> {
  const { url, sha256: pinned } = ENGLISH[engine];
  const data = await nodeEnv.fetch(url);
  if (sha256(data) !== pinned) throw new Error(`${url} is not the file this check was written for`);
  const dir = join(root, '.cache', 'tesseract', pinned);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'eng.traineddata.gz'), data);
  const { createWorker } = await import('tesseract.js');
  const legacy = engine === 'legacy';
  return createWorker('eng', legacy ? 0 : 1, { langPath: dir, cachePath: dir, cacheMethod: 'none', gzip: true, legacyCore: legacy, legacyLang: legacy });
}

// A picture as grey levels, 0 black to 255 white, row by row.
export type Grey = { width: number; height: number; grey: Uint8Array };

// Each image of a PDF that is 8-bit RGB compressed with FlateDecode, in the order of the file, as its RGB bytes. Other
// images are left out.
function pdfRgb(pdf: Uint8Array): { width: number; height: number; rgb: Uint8Array }[] {
  const text = new TextDecoder('latin1').decode(pdf);
  const out: { width: number; height: number; rgb: Uint8Array }[] = [];
  const head = /<<([^]*?)>>\s*stream\r?\n/g;
  for (let m = head.exec(text); m; m = head.exec(text)) {
    const dict = m[1];
    if (!/\/Subtype\s*\/Image/.test(dict) || !/\/Filter\s*\/FlateDecode/.test(dict) || !/\/ColorSpace\s*\/DeviceRGB/.test(dict) || !/\/BitsPerComponent\s+8\b/.test(dict)) continue;
    const num = (key: string) => Number(new RegExp(`/${key}\\s+(\\d+)`).exec(dict)?.[1]);
    const [width, height, length] = [num('Width'), num('Height'), num('Length')];
    const start = m.index + m[0].length;
    const rgb = inflateSync(pdf.subarray(start, start + length));
    if (rgb.length !== width * height * 3) continue;
    out.push({ width, height, rgb });
  }
  return out;
}

// Grey level of RGB by the luma weights of ITU-R BT.601.
const luma = (r: number, g: number, b: number) => Math.round(0.299 * r + 0.587 * g + 0.114 * b);

// Each image of a PDF that pdfRgb finds, in grey.
export function pdfGreys(pdf: Uint8Array): Grey[] {
  return pdfRgb(pdf).map(({ width, height, rgb }) => {
    const grey = new Uint8Array(width * height);
    for (let i = 0; i < grey.length; i++) grey[i] = luma(rgb[3 * i], rgb[3 * i + 1], rgb[3 * i + 2]);
    return { width, height, grey };
  });
}

// A frame of RGBA pixels in grey.
export function rgbaGrey(width: number, height: number, rgba: Uint8Array): Grey {
  const grey = new Uint8Array(width * height);
  for (let i = 0; i < grey.length; i++) grey[i] = luma(rgba[4 * i], rgba[4 * i + 1], rgba[4 * i + 2]);
  return { width, height, grey };
}

// A picture made `k` times as wide and `down` times as high (`k` times when not given) by Catmull-Rom cubic
// interpolation, one direction after the other; Tesseract reads small print better so.
export function enlarge(p: Grey, k: number, down = k): Grey {
  const cubic = (a: number, b: number, c: number, d: number, t: number) =>
    b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  const pass = (src: Float32Array, w: number, h: number, alongX: boolean): Float32Array => {
    const f = alongX ? k : down;
    const [ow, oh] = alongX ? [w * f, h] : [w, h * f];
    const out = new Float32Array(ow * oh);
    const n = alongX ? w : h;
    for (let o = 0; o < (alongX ? ow : oh); o++) {
      const u = (o + 0.5) / f - 0.5;
      const i = Math.floor(u);
      const t = u - i;
      const at = (j: number) => Math.min(n - 1, Math.max(0, j));
      const [i0, i1, i2, i3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
      for (let q = 0; q < (alongX ? h : w); q++) {
        const v = alongX
          ? cubic(src[q * w + i0], src[q * w + i1], src[q * w + i2], src[q * w + i3], t)
          : cubic(src[i0 * w + q], src[i1 * w + q], src[i2 * w + q], src[i3 * w + q], t);
        out[alongX ? q * ow + o : o * ow + q] = v;
      }
    }
    return out;
  };
  const wide = pass(Float32Array.from(p.grey), p.width, p.height, true);
  const both = pass(wide, p.width * k, p.height, false);
  return { width: p.width * k, height: p.height * down, grey: Uint8Array.from(both, (v) => Math.min(255, Math.max(0, Math.round(v)))) };
}

// A picture as a PGM (P5) image, which Tesseract reads.
function pgm(p: Grey): Buffer {
  const header = Buffer.from(`P5\n${p.width} ${p.height}\n255\n`, 'latin1');
  return Buffer.concat([header, Buffer.from(p.grey)]);
}

// A box on a picture, in its pixels.
export type Box = { x0: number; y0: number; x1: number; y1: number };
// A word that Tesseract read, and where.
export type Word = { text: string; box: Box };
type Line = { text: string; box: Box };

// The lines that a worker reads in a rectangle of a picture (all of it when none), each with its box and its words.
async function readLines(w: Worker, image: Buffer, rectangle?: { left: number; top: number; width: number; height: number }): Promise<(Line & { words: Word[] })[]> {
  const r = await w.recognize(image, rectangle ? { rectangle } : {}, { blocks: true });
  const out: (Line & { words: Word[] })[] = [];
  const box = (b: { x0: number; y0: number; x1: number; y1: number }): Box => ({ x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 });
  for (const block of r.data.blocks ?? []) for (const p of block.paragraphs) for (const l of p.lines) {
    out.push({ text: l.text.trim(), box: box(l.bbox), words: l.words.map((x) => ({ text: x.text, box: box(x.bbox) })) });
  }
  return out;
}

// The lines of text on a game's screen, as Tesseract's LSTM engine reads a frame enlarged in the shape in which the
// machine's display showed each pixel (`shape`, across : down, in lowest terms): each pixel becomes across x n by
// down x n pixels, n the least whole number that makes the narrower side at least 4.
export async function screenLines(frame: { width: number; height: number; rgba: Uint8Array; pixelShape: { across: number; down: number } }): Promise<string[]> {
  const { across, down } = frame.pixelShape;
  const n = Math.ceil(4 / Math.min(across, down));
  const worker = await englishWorker('lstm');
  try {
    const picture = enlarge(rgbaGrey(frame.width, frame.height, frame.rgba), across * n, down * n);
    return (await worker.recognize(pgm(picture))).data.text.split('\n').map((l) => l.trim()).filter((l) => l);
  } finally {
    await worker.terminate();
  }
}

// One row of a table: its block (the tables side by side on the page, from the left), where it is on the enlarged
// page (the middle of its line), the text of each of its cells left of the last column, from the left (empty where a
// cell is empty), and the word of its last column.
export type TableRow = { block: number; y: number; cells: string[]; last: string };

// A table printed in blocks side by side on a scanned page, each block a column of words in capitals at its right
// (the column read for) with columns of short cells left of it, as a reader finds it:
// - The page is made four times as large (enlarge), and Tesseract's LSTM engine reads all its words (`words`).
// - The words in capitals of three or more letters fall into groups of nearly equal left edge (within a capital's
//   height); each group of at least five is the last column of a block. A block's cells lie between the right edge of
//   the block on its left (the page's left edge for the first) and its last column.
// - A block's columns of cells are the stretches across it where at least three of its rows' words in capitals have
//   ink (grey below 128) beside them, stretches less than a capital's height apart being one.
// - Each column of cells is read whole (from half a capital's height left of its ink to halfway to the next column),
//   as one block of text, by the legacy engine, knowing only the characters `alphabet`; the last column by the LSTM
//   engine, knowing only capitals. A line read belongs to the row whose middle is within half a capital's height of
//   its own; the rows are the lines of the last column.
// It gives the rows, the words, each block's stretch across the enlarged page, and the height of a capital (`em`).
export async function readTable(page: Grey, alphabet: string): Promise<{ rows: TableRow[]; words: Word[]; blocks: { left: number; right: number }[]; em: number }> {
  const big = enlarge(page, 4);
  const image = pgm(big);
  const lstm = await englishWorker('lstm');
  const legacy = await englishWorker('legacy');
  try {
    const words = (await readLines(lstm, image)).flatMap((l) => l.words);
    const caps = words.filter((w) => /^[A-Z]{3,}$/.test(w.text));
    const em = median(caps.map((w) => w.box.y1 - w.box.y0));
    const groups: Word[][] = [];
    for (const w of [...caps].sort((a, b) => a.box.x0 - b.box.x0)) {
      const g = groups.at(-1);
      if (g && w.box.x0 - g.at(-1)!.box.x0 < em) g.push(w);
      else groups.push([w]);
    }
    const lasts = groups.filter((g) => g.length >= 5);
    const rows: TableRow[] = [];
    const blocks: { left: number; right: number }[] = [];
    for (const [b, group] of lasts.entries()) {
      const left = b === 0 ? 0 : Math.max(...lasts[b - 1].map((w) => w.box.x1)) + em / 2;
      const lastLeft = Math.min(...group.map((w) => w.box.x0)) - em / 2;
      const right = Math.min(big.width, Math.max(...group.map((w) => w.box.x1)) + em / 2);
      const top = Math.max(0, Math.min(...group.map((w) => w.box.y0)) - em);
      const bottom = Math.min(big.height, Math.max(...group.map((w) => w.box.y1)) + em);
      blocks.push({ left, right });
      // The columns of cells.
      const inked = new Array<number>(big.width).fill(0);
      for (const w of group) for (let x = Math.ceil(left); x < lastLeft; x++) {
        for (let y = w.box.y0; y <= w.box.y1; y++) if (big.grey[y * big.width + x] < 128) { inked[x]++; break; }
      }
      const columns: [number, number][] = [];
      for (let x = Math.ceil(left), from = -1; x <= lastLeft; x++) {
        const on = x < lastLeft && inked[x] >= 3;
        if (on && from < 0) from = x;
        if (!on && from >= 0) {
          if (columns.length && from - columns.at(-1)![1] < em) columns.at(-1)![1] = x;
          else columns.push([from, x]);
          from = -1;
        }
      }
      // Each column's lines, then the rows.
      const read = async (w: Worker, chars: string, x0: number, x1: number) => {
        await w.setParameters({ tessedit_char_whitelist: chars, tessedit_pageseg_mode: '6' as never });
        return readLines(w, image, { left: Math.round(x0), top: Math.round(top), width: Math.round(x1 - x0), height: Math.round(bottom - top) });
      };
      const lastLines = await read(lstm, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', lastLeft, right);
      const blockRows = lastLines.map((l) => ({ block: b, y: (l.box.y0 + l.box.y1) / 2, cells: columns.map(() => ''), last: l.text.replace(/\s+/g, '') }));
      for (const [c, [x0, x1]] of columns.entries()) {
        // A column's reading reaches halfway to the next column (or to the last column), for cells wider than most.
        const reach = c + 1 < columns.length ? (x1 + columns[c + 1][0]) / 2 : lastLeft;
        for (const l of await read(legacy, alphabet, Math.max(left, x0 - em / 2), reach)) {
          const y = (l.box.y0 + l.box.y1) / 2;
          const row = blockRows.find((r) => Math.abs(r.y - y) <= em / 2);
          if (row) row.cells[c] = `${row.cells[c]} ${l.text}`.trim();
        }
      }
      rows.push(...blockRows);
    }
    return { rows, words, blocks, em };
  } finally {
    await lstm.terminate();
    await legacy.terminate();
  }
}

const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
