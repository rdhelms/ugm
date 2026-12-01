// Reading the words of a printed manual that a person's own copy holds as a PDF of scanned pages, as a player holding
// the manual reads them: the PDF's images are decoded here, and their text is recognised by Tesseract (tesseract.js
// 7.0.0, Apache-2.0, a development dependency) with its English data (@tesseract.js-data/eng 4.0.0_best_int,
// Apache-2.0), which is fetched at test time and pinned by SHA-256, never stored in this repository. A check states the
// rule by which it takes a word from that text; the word itself is never written in this repository.

import { inflateSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import { sha256 } from '../src/index.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';

const ENGLISH = 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz';
const ENGLISH_SHA256 = '45b4cb346724ac1774f1c36f42f182b887bcdb28ebe63e6fff90ac41f3fcff91';

// Each image of a PDF that is 8-bit RGB compressed with FlateDecode, in the order of the file, as a PPM (P6) image.
// Other images are left out.
export function pdfImages(pdf: Uint8Array): Uint8Array[] {
  const text = new TextDecoder('latin1').decode(pdf);
  const out: Uint8Array[] = [];
  const head = /<<([^]*?)>>\s*stream\r?\n/g;
  for (let m = head.exec(text); m; m = head.exec(text)) {
    const dict = m[1];
    if (!/\/Subtype\s*\/Image/.test(dict) || !/\/Filter\s*\/FlateDecode/.test(dict) || !/\/ColorSpace\s*\/DeviceRGB/.test(dict) || !/\/BitsPerComponent\s+8\b/.test(dict)) continue;
    const num = (key: string) => Number(new RegExp(`/${key}\\s+(\\d+)`).exec(dict)?.[1]);
    const [width, height, length] = [num('Width'), num('Height'), num('Length')];
    const start = m.index + m[0].length;
    const rgb = inflateSync(pdf.subarray(start, start + length));
    if (rgb.length !== width * height * 3) continue;
    const header = new TextEncoder().encode(`P6\n${width} ${height}\n255\n`);
    const ppm = new Uint8Array(header.length + rgb.length);
    ppm.set(header);
    ppm.set(rgb, header.length);
    out.push(ppm);
  }
  return out;
}

// The lines of text that Tesseract recognises in each image of a PDF, in order.
export async function pdfLines(pdf: Uint8Array): Promise<string[]> {
  const data = await nodeEnv.fetch(ENGLISH);
  if (sha256(data) !== ENGLISH_SHA256) throw new Error(`${ENGLISH} is not the file this check was written for`);
  const dir = join(root, '.cache', 'tesseract');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'eng.traineddata.gz'), data);
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng', 1, { langPath: dir, cachePath: dirname(dir), cacheMethod: 'none', gzip: true });
  try {
    const lines: string[] = [];
    for (const image of pdfImages(pdf)) lines.push(...(await worker.recognize(Buffer.from(image))).data.text.split('\n'));
    return lines;
  } finally {
    await worker.terminate();
  }
}
