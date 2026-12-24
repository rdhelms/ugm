// A TIC-80 cartridge in each of the forms of file that machines/tic80 reads, for its checks.

// The parts of a bank: the number of its chunk in a .tic file, its name in a program's text, how many lines it has there, and of how many
// bytes, and whether the digits of a byte are exchanged there.
const PARTS = {
  palette: [12, 'PALETTE', 2, 48, false],
  waves: [10, 'WAVES', 16, 16, true],
  tiles: [1, 'TILES', 256, 32, true],
  sprites: [2, 'SPRITES', 256, 32, true],
  map: [4, 'MAP', 136, 240, true],
  effects: [9, 'SFX', 64, 66, true],
  patterns: [15, 'PATTERNS', 60, 192, true],
  tracks: [14, 'TRACKS', 8, 51, true],
  flags: [6, 'FLAGS', 2, 256, true],
  screen: [18, 'SCREEN', 136, 120, true],
} as const;
type Part = keyof typeof PARTS;
export type Bank = Partial<Record<Part, Uint8Array>>;
export interface Cartridge {
  code: string;
  banks: Bank[];
}

const chunk = (type: number, bank: number, bytes: Uint8Array, size = bytes.length): Buffer =>
  Buffer.concat([Buffer.from([type | (bank << 5), size & 255, (size >> 8) & 255, 0]), bytes]);
const withoutZeros = (b: Uint8Array): Uint8Array => {
  let n = b.length;
  while (n > 0 && b[n - 1] === 0) n--;
  return b.subarray(0, n);
};

// The chunks that TIC-80 saves. Of a program longer than 64 KiB the highest bank has the first part. `as` replaces the number of a chunk.
export const chunks = ({ code, banks }: Cartridge, as: Partial<Record<Part, number>> = {}, program = true): Buffer => {
  const bytes = Buffer.from(code, 'latin1');
  const out: Buffer[] = [];
  banks.forEach((bank, k) => {
    for (const [part, all] of Object.entries(bank)) {
      const data = withoutZeros(all);
      if (data.length !== 0) out.push(chunk(as[part as Part] ?? PARTS[part as Part][0], k, data));
    }
  });
  const last = Math.floor((bytes.length - 1) / 65536);
  if (program) for (let k = 0; k <= last; k++) out.push(chunk(5, last - k, bytes.subarray(k * 65536, (k + 1) * 65536)));
  return Buffer.concat(out);
};
// Bytes as RFC 1950 holds them: compressed, or as they are, in blocks of at most 65,535.
const compressed = async (b: Uint8Array): Promise<Uint8Array> =>
  new Uint8Array(await new Response(new Blob([new Uint8Array(b)]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
const stored = (b: Uint8Array): Uint8Array => {
  const out: Uint8Array[] = [Uint8Array.of(0x78, 0x01)];
  for (let k = 0; k < b.length; k += 65535) {
    const n = Math.min(65535, b.length - k);
    out.push(Uint8Array.of(k + n === b.length ? 1 : 0, n & 255, n >> 8, ~n & 255, (~n >> 8) & 255), b.subarray(k, k + n));
  }
  let [low, high] = [1, 0];
  for (const x of b) {
    low = (low + x) % 65521;
    high = (high + low) % 65521;
  }
  return Buffer.concat([...out, Uint8Array.of(high >> 8, high & 255, low >> 8, low & 255)]);
};
// Older files have the program compressed.
export const zipped = async (c: Cartridge): Promise<Buffer> => Buffer.concat([chunks(c, {}, false), chunk(16, 0, await compressed(Buffer.from(c.code, 'latin1')))]);
// Chunks that give the bank's first colours and waves without having them.
export const defaults = (c: Cartridge): Buffer => Buffer.concat([chunk(17, 0, Buffer.alloc(0)), chunks(c)]);

const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});
const crc = (b: Uint8Array): number => ~b.reduce((c, x) => crcTable[(c ^ x) & 255] ^ (c >>> 8), -1) >>> 0;
const pngChunk = (name: string, data: Uint8Array): Buffer => {
  const body = Buffer.concat([Buffer.from(name), data]);
  const ends = Buffer.alloc(8);
  ends.writeUInt32BE(data.length);
  ends.writeUInt32BE(crc(body), 4);
  return Buffer.concat([ends.subarray(0, 4), body, ends.subarray(4)]);
};
// A picture of 256 by 256 grey dots with the cartridge in a chunk of its own, compressed or not.
export const picture = async (c: Cartridge, small: boolean): Promise<Buffer> => {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(256, 0);
  head.writeUInt32BE(256, 4);
  head[8] = 8;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]),
    pngChunk('IHDR', head),
    pngChunk('IDAT', await compressed(Buffer.alloc(257 * 256))),
    pngChunk('caRt', small ? await compressed(chunks(c)) : stored(chunks(c))),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
};

const digits = (b: Uint8Array, exchanged: boolean): string =>
  [...b].map((x) => (exchanged ? ((x << 4) | (x >> 4)) & 255 : x).toString(16).padStart(2, '0')).join('');
// A program's text and what follows it.
export const text = ({ code, banks }: Cartridge, end = '\n'): Buffer => {
  let out = `${code}\n`;
  for (const part of ['tiles', 'sprites', 'map', 'waves', 'effects', 'patterns', 'tracks', 'flags', 'screen', 'palette'] as Part[]) {
    const [, name, lines, size, exchanged] = PARTS[part];
    banks.forEach((bank, k) => {
      const all = bank[part];
      if (!all?.some((x) => x !== 0)) return;
      const tag = `${name}${k === 0 ? '' : k}`;
      out += `-- <${tag}>\n`;
      for (let i = 0; i < lines; i++) {
        const line = all.subarray(i * size, (i + 1) * size);
        if (line.some((x) => x !== 0)) out += `-- ${String(i).padStart(3, '0')}:${digits(line, exchanged)}\n`;
      }
      out += `-- </${tag}>\n\n`;
    });
  }
  return Buffer.from(out.replaceAll('\n', end), 'latin1');
};

// A cartridge with something in every part of its 8 banks, and a program that shows them one after the other.
export const everything = (length: number): Cartridge => {
  let seed = 1;
  const noise = (n: number): number => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return (seed >>> 8) % n;
  };
  const banks = Array.from({ length: 8 }, (_, k) => {
    const bank: Bank = {};
    for (const [part, [, , lines, size]] of Object.entries(PARTS)) {
      const bytes = new Uint8Array(lines * size);
      if (noise(4) !== 0 || k === 0) for (let i = 0; i < lines; i++) if (noise(3) !== 0) for (let j = 0; j < size; j++) bytes[i * size + j] = noise(3) === 0 ? noise(256) : j & 0x55;
      bank[part as Part] = bytes;
    }
    return bank;
  });
  const start = `-- script: lua
local t = 0
function BOOT() mset(3, 4, 5) end
function TIC()
  sync(t % 3 == 0 and 0 or 1 << t % 9, t // 2 % 8)
  if t % 4 == 1 then map(t, t) end
  if t % 4 == 2 then spr(t * 7, t, 50, 0, 2) end
  if END then print(END, 9, 9) end
  t = t + 1
end
`;
  const end = `\nEND = 'the end of the program'\n`;
  const filler = '-- a line that makes the program longer\n';
  return { code: start + filler.repeat(Math.max(0, Math.ceil((length - start.length - end.length) / filler.length))) + end, banks };
};
