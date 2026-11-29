// Readers, for checks, of the file formats in which test programs and their expected results are published: ZIP
// archives (stored or deflated entries) and PNG images (non-interlaced, grey or RGB(A), 1 to 8 bits per sample).
// They use only what every JavaScript host has (DecompressionStream), so that checks stay host-neutral.

async function inflate(data: Uint8Array, format: 'deflate' | 'deflate-raw'): Promise<Uint8Array> {
  const stream = new Blob([new Uint8Array(data)]).stream().pipeThrough(new DecompressionStream(format));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// The files of a ZIP archive, by their path in it (directories are left out).
export async function unzip(zip: Uint8Array): Promise<Map<string, Uint8Array>> {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  let end = zip.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('not a ZIP archive: no end of central directory');
  const count = view.getUint16(end + 10, true);
  let p = view.getUint32(end + 16, true);
  const files = new Map<string, Uint8Array>();
  for (let k = 0; k < count; k++) {
    if (view.getUint32(p, true) !== 0x02014b50) throw new Error('ZIP central directory is damaged');
    const method = view.getUint16(p + 10, true);
    const compressed = view.getUint32(p + 20, true);
    const nameLength = view.getUint16(p + 28, true);
    const extraLength = view.getUint16(p + 30, true);
    const commentLength = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const name = new TextDecoder().decode(zip.subarray(p + 46, p + 46 + nameLength));
    p += 46 + nameLength + extraLength + commentLength;
    if (name.endsWith('/')) continue;
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const body = zip.subarray(start, start + compressed);
    if (method === 0) files.set(name, body.slice());
    else if (method === 8) files.set(name, await inflate(body, 'deflate-raw'));
    else throw new Error(`${name}: ZIP compression method ${method} is not read`);
  }
  return files;
}

export type Image = { width: number; height: number; channels: number; depth: number; samples: Uint16Array };

// The samples of a PNG image, row by row, `channels` per pixel. A palette image is read as its palette's colours:
// 3 channels of depth 8.
export async function decodePng(png: Uint8Array): Promise<Image> {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  if (view.getUint32(0) !== 0x89504e47) throw new Error('not a PNG image');
  let width = 0, height = 0, depth = 0, channels = 0, indexed = false;
  let palette = new Uint8Array(0);
  const idat: Uint8Array[] = [];
  for (let p = 8; p < png.length;) {
    const length = view.getUint32(p);
    const type = new TextDecoder().decode(png.subarray(p + 4, p + 8));
    const data = png.subarray(p + 8, p + 8 + length);
    if (type === 'IHDR') {
      width = view.getUint32(p + 8);
      height = view.getUint32(p + 12);
      depth = data[8];
      const colour = data[9];
      indexed = colour === 3;
      channels = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[colour] ?? 0;
      if (channels === 0 || data[12] !== 0 || depth > 8) throw new Error(`PNG colour type ${colour}, depth ${depth} or interlacing is not read`);
    } else if (type === 'PLTE') {
      palette = data.slice();
    } else if (type === 'IDAT') {
      idat.push(data);
    }
    p += 12 + length;
  }
  const raw = await inflate(new Uint8Array(idat.flatMap((d) => [...d])), 'deflate');
  const bpp = Math.max(1, (channels * depth) >> 3); // bytes per pixel, for the filters
  const stride = Math.ceil((width * channels * depth) / 8);
  const rows = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? rows[y * stride + x - bpp] : 0;
      const b = y > 0 ? rows[(y - 1) * stride + x] : 0;
      const c = x >= bpp && y > 0 ? rows[(y - 1) * stride + x - bpp] : 0;
      const paeth = (): number => {
        const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c);
        return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      };
      const predictor = [0, a, b, (a + b) >> 1, filter === 4 ? paeth() : 0][filter];
      rows[y * stride + x] = (line[x] + predictor) & 0xff;
    }
  }
  const samples = new Uint16Array(width * height * channels);
  for (let y = 0; y < height; y++) {
    for (let k = 0; k < width * channels; k++) {
      const bit = k * depth;
      samples[y * width * channels + k] = (rows[y * stride + (bit >> 3)] >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
    }
  }
  if (!indexed) return { width, height, channels, depth, samples };
  const rgb = new Uint16Array(width * height * 3);
  for (let p = 0; p < width * height; p++) {
    if (samples[p] * 3 + 2 >= palette.length) throw new Error(`PNG palette index ${samples[p]} is not in the palette`);
    for (let c = 0; c < 3; c++) rgb[p * 3 + c] = palette[samples[p] * 3 + c];
  }
  return { width, height, channels: 3, depth: 8, samples: rgb };
}
