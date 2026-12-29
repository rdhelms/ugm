// What UGM asks both of Microsoft's Windows and of its own description of Windows (machines/windows-pc): programs made by
// windows-program.ts, whose calls are written here or made at random from fixed sequences.

import { JAPANESE } from './windows-japanese-cases.ts';
import { LIBRARY } from './windows-library-cases.ts';
import { MODELS } from './windows-model-cases.ts';
import { SOUND } from './windows-sound-cases.ts';
import { chance, halves, joined, noise, Program, wide, words, type Argument, type Chance, type Sheet, type There } from './windows-program.ts';

const signed = (v: number): number => v >>> 0;

// ----- drawing ----------------------------------------------------------------------------------------------------------------------

const [WIDE, HIGH] = [48, 32];
type Paper = { dc: There; bitmap: There; bits: There; size: number; depth: number };

// Colours for the bitmaps that have a table of them: the first and the last are black and white.
const COLOURS = (depth: number): Uint8Array => {
  const n = 1 << depth;
  const c = chance(depth);
  return words(...Array.from({ length: n }, (_, i) => (i === 0 ? 0 : i === n - 1 ? 0xFFFFFF : c.below(0x1000000))));
};
const header = (w: number, h: number, depth: number, masks: number[] = []): Uint8Array =>
  joined(words(40, w, signed(h)), halves(1, depth), words(masks.length ? 3 : 0, 0, 0, 0, 0, 0, ...masks), depth <= 8 ? COLOURS(depth) : new Uint8Array(0));
const rowBytes = (w: number, depth: number): number => Math.ceil(w * depth / 32) * 4;

// A bitmap in memory whose dots the program can read, with a device context to draw on it.
function paper(p: Program, depth: number, seed: number, w = WIDE, h = HIGH, down = true): Paper {
  const dc = p.call('CreateCompatibleDC', 0);
  const at = p.space(4);
  const bitmap = p.call('CreateDIBSection', dc, header(w, down ? -h : h, depth), 0, at, 0, 0);
  p.call('SelectObject', dc, bitmap);
  const size = rowBytes(w, depth) * h;
  // Areas of a few colours with some dots of any colour among them. A byte of the 32 that belongs to no colour is 0.
  const c = chance(seed);
  const some = noise(seed + 1000, 16);
  const dots = Uint8Array.from({ length: size }, (_, i) => (depth === 32 && i % 4 === 3 ? 0 : c.below(9) === 0 ? c.below(256) : some[(Math.floor(i / rowBytes(w, depth) / 7) * 4 + i % (depth === 24 ? 3 : 4)) % 16]));
  p.put({ at }, dots);
  return { dc, bitmap, bits: { at }, size, depth };
}
function shown(p: Program, paper: Paper): void {
  p.call('GdiFlush');
  p.copy(paper.bits, paper.size);
}
function done(p: Program, ...papers: Paper[]): void {
  for (const { dc, bitmap } of papers) {
    p.call('DeleteDC', dc);
    p.call('DeleteObject', bitmap);
  }
}

const DEPTHS = [32, 32, 24, 16, 8, 8, 1];
const ROPS = [0xCC0020, 0x8800C6, 0xEE0086, 0x660046, 0x440328, 0x330008, 0x1100A6, 0xC000CA, 0xBB0226, 0xF00021, 0xFB0A09, 0x5A0049, 0x550009, 0x000042, 0xFF0062, 0xB8074A, 0xE20746, 0xAC0744];
const PAT_ROPS = [0xF00021, 0x5A0049, 0x550009, 0x000042, 0xFF0062, 0xA000C9, 0x0F0001];

// A pen, a brush and the ways of mixing colours, any of them at random.
function tools(p: Program, c: Chance, dc: There): void {
  const colour = (): number => c.one([0, 0xFFFFFF, 0xFF, 0xFF00, 0xFF0000, c.below(0x1000000), c.below(0x1000000)]);
  p.call('SelectObject', dc, c.below(8) === 0 ? p.call('GetStockObject', 8) : p.call('CreatePen', c.below(5) === 0 ? c.from(1, 4) : 0, c.one([0, 1, 1, 1]), colour()));
  p.call('SelectObject', dc, c.below(5) === 0 ? p.call('GetStockObject', 5) : c.below(4) === 0 ? p.call('CreateHatchBrush', c.below(6), colour()) : p.call('CreateSolidBrush', colour()));
  p.call('SetBkColor', dc, colour());
  p.call('SetTextColor', dc, colour());
  if (c.below(3) === 0) p.call('SetBkMode', dc, 1);
  if (c.below(4) === 0) p.call('SetROP2', dc, c.from(1, 16));
}
const SHAPES = ['Rectangle', 'Ellipse', 'RoundRect', 'Lines', 'Polyline', 'Polygon', 'PatBlt', 'FillRect', 'FrameRect', 'InvertRect', 'Flood', 'SetPixel', 'DrawEdge'] as const;
function shape(p: Program, c: Chance, dc: There, what: (typeof SHAPES)[number]): void {
  const x = (): number => signed(c.from(-8, WIDE + 8));
  const y = (): number => signed(c.from(-8, HIGH + 8));
  const box = (): number[] => {
    const [a, b] = [c.from(-6, WIDE - 4), c.from(-6, HIGH - 4)];
    return [signed(a), signed(b), signed(a + c.from(0, 40)), signed(b + c.from(0, 28))];
  };
  const points = (n: number): Uint8Array => words(...Array.from({ length: n * 2 }, (_, i) => (i % 2 ? y() : x())));
  switch (what) {
    case 'Rectangle': case 'Ellipse': p.value(what, dc, ...box()); break;
    case 'RoundRect': p.value(what, dc, ...box(), c.from(1, 20), c.from(1, 20)); break;
    case 'Lines':
      p.call('MoveToEx', dc, x(), y(), p.tell(8));
      for (let i = 0; i < 3; i++) p.value('LineTo', dc, x(), y());
      p.value('GetCurrentPositionEx', dc, p.tell(8));
      break;
    case 'Polyline': case 'Polygon': {
      const n = c.from(3, 6);
      if (what === 'Polygon') p.value('SetPolyFillMode', dc, c.from(1, 2));
      p.value(what, dc, points(n), n);
      break;
    }
    case 'PatBlt': p.value(what, dc, x(), y(), c.from(0, 40), c.from(0, 28), c.one(PAT_ROPS)); break;
    case 'FillRect': case 'FrameRect': p.value(what, dc, words(...box()), p.call('CreateSolidBrush', c.below(0x1000000))); break;
    case 'InvertRect': p.value(what, dc, words(...box())); break;
    case 'Flood': {
      const [a, b] = [c.below(WIDE), c.below(HIGH)];
      p.value('ExtFloodFill', dc, a, b, p.value('GetPixel', dc, a, b), 1);
      break;
    }
    case 'SetPixel': for (let i = 0; i < 6; i++) p.value(what, dc, x(), y(), c.below(0x1000000)); break;
    case 'DrawEdge': p.value(what, dc, words(...box()), c.one([5, 10, 6, 9, 2, 4, 1, 8]), c.one([15, 15, 1, 2, 4, 8])); break;
  }
}
// Leaves only a part of the paper to draw on.
function clip(p: Program, c: Chance, dc: There): void {
  const box = (): number[] => [c.below(20), c.below(12), c.from(20, WIDE), c.from(12, HIGH)];
  switch (c.below(8)) {
    case 0: p.value('IntersectClipRect', dc, ...box()); break;
    case 1: p.value('ExcludeClipRect', dc, ...box()); break;
    case 2: {
      const a = p.call('CreateRectRgn', ...box());
      p.value('CombineRgn', a, a, p.call('CreateRectRgn', ...box()), c.from(2, 4));
      p.value('SelectClipRgn', dc, a);
      break;
    }
  }
}
const drawing = (part: number): Sheet => ({
  name: `drawing ${part}`,
  make(p) {
    SHAPES.forEach((what, s) => {
      for (let k = 0; k < 5; k++) {
        const c = chance(part * 1000 + s * 10 + k);
        const depth = c.one(DEPTHS);
        const on = paper(p, depth, part * 1000 + s * 10 + k);
        tools(p, c, on.dc);
        clip(p, c, on.dc);
        shape(p, c, on.dc, what);
        shown(p, on);
        done(p, on);
        p.end(`${what} ${k + 1} on ${depth} bits`);
      }
    });
  },
});

const COPIES = ['BitBlt', 'StretchBlt', 'SetDIBitsToDevice', 'StretchDIBits', 'TransparentBlt', 'AlphaBlend', 'MaskBlt', 'SetDIBits', 'GetDIBits', 'Pattern', 'Within'] as const;
const copying = (part: number): Sheet => ({
  name: `copying ${part}`,
  make(p) {
    COPIES.forEach((what, s) => {
      for (let k = 0; k < 6; k++) {
        const seed = 50000 + part * 1000 + s * 10 + k;
        const c = chance(seed);
        const [to, from] = [c.one(DEPTHS), c.one(DEPTHS)];
        const on = paper(p, to, seed);
        const of = paper(p, from, seed + 1, WIDE, HIGH, c.below(2) === 0);
        p.call('SetTextColor', on.dc, c.one([0, 0, c.below(0x1000000)]));
        p.call('SetBkColor', on.dc, c.one([0xFFFFFF, 0xFFFFFF, c.below(0x1000000)]));
        p.call('SetBkColor', of.dc, c.one([0xFFFFFF, c.below(0x1000000)]));
        p.call('SelectObject', on.dc, p.call('CreateSolidBrush', c.below(0x1000000)));
        clip(p, c, on.dc);
        const [x, y, w, h] = [c.from(-6, 20), c.from(-6, 12), c.from(1, 40), c.from(1, 28)];
        const [sx, sy] = [c.from(0, WIDE - 24), c.from(0, HIGH - 16)];
        const rop = c.one(ROPS);
        const at = [signed(x), signed(y)];
        const dots = noise(seed, rowBytes(24, from) * 16).map((v, i) => (from === 32 && i % 4 === 3 ? 0 : v));
        switch (what) {
          case 'BitBlt': p.value(what, on.dc, ...at, w, h, of.dc, signed(c.from(-4, 20)), signed(c.from(-4, 12)), rop); break;
          case 'Within': p.value('BitBlt', on.dc, ...at, w, h, on.dc, c.from(0, 12), c.from(0, 8), 0xCC0020); break;
          case 'StretchBlt':
            p.call('SetStretchBltMode', on.dc, c.from(1, 3));
            p.value(what, on.dc, ...at, c.below(5) === 0 ? signed(-w) : w, h, of.dc, sx, sy, c.from(1, 24), c.from(1, 16), k < 4 ? 0xCC0020 : rop);
            break;
          case 'SetDIBitsToDevice': p.value(what, on.dc, ...at, 24, 16, 0, 0, 0, 16, dots, header(24, c.below(2) ? 16 : -16, from), 0); break;
          case 'StretchDIBits':
            p.call('SetStretchBltMode', on.dc, 3);
            p.value(what, on.dc, ...at, w, h, 0, 0, 24, 16, dots, header(24, c.below(2) ? 16 : -16, from), 0, k < 4 ? 0xCC0020 : rop);
            break;
          case 'TransparentBlt': p.value(what, on.dc, c.from(0, 20), c.from(0, 12), 24, 16, of.dc, sx, sy, 24, 16, p.call('GetPixel', of.dc, sx, sy)); break;
          case 'AlphaBlend': p.value(what, on.dc, c.from(0, 20), c.from(0, 12), 24, 16, of.dc, sx, sy, 24, 16, c.below(256) << 16); break;
          case 'MaskBlt': p.value(what, on.dc, c.from(0, 12), c.from(0, 8), 24, 16, of.dc, sx, sy, p.call('CreateBitmap', 24, 16, 1, 1, noise(seed, 64)), 0, 0, 0xAACC0020); break;
          case 'SetDIBits':
            p.call('SelectObject', on.dc, p.call('GetStockObject', 21));
            p.value(what, on.dc, on.bitmap, c.below(8), 16, joined(dots, noise(seed, 2048)), header(WIDE, 16, from), 0);
            break;
          case 'GetDIBits': {
            p.call('SelectObject', of.dc, p.call('GetStockObject', 21));
            const about = p.space(40 + 1024);
            p.put(about, header(WIDE, HIGH, c.one([32, 24])));
            p.value(what, of.dc, of.bitmap, 0, HIGH, p.tell(WIDE * HIGH * 4), about, 0);
            break;
          }
          case 'Pattern': {
            const small = p.call('CreateBitmap', 8, 8, 1, 1, noise(seed, 16));
            p.call('SelectObject', on.dc, p.call('CreatePatternBrush', small));
            if (k % 2) p.call('SetBrushOrgEx', on.dc, c.below(8), c.below(8), 0);
            p.value('PatBlt', on.dc, ...at, w, h, c.one(PAT_ROPS));
            break;
          }
        }
        shown(p, on);
        done(p, on, of);
        p.end(`${what} ${k + 1} from ${from} bits to ${to}`);
      }
    });
  },
});

const regions: Sheet = {
  name: 'regions',
  make(p) {
    for (let k = 0; k < 24; k++) {
      const c = chance(900 + k);
      const some = (): There => {
        const [x, y] = [c.from(-10, 30), c.from(-10, 30)];
        return p.call(c.below(6) ? 'CreateRectRgn' : 'CreateEllipticRgn', signed(x), signed(y), signed(x + c.from(0, 30)), signed(y + c.from(0, 30)));
      };
      let all = some();
      for (let i = 0; i < c.from(1, 4); i++) {
        const to = p.call('CreateRectRgn', 0, 0, 0, 0);
        p.value('CombineRgn', to, all, some(), c.from(1, 4));
        all = to;
      }
      if (c.below(3) === 0) p.value('OffsetRgn', all, c.from(1, 9), c.from(1, 9));
      p.value('GetRgnBox', all, p.tell(16));
      for (let i = 0; i < 10; i++) p.truth('PtInRegion', all, c.below(40), c.below(40));
      p.value('RectInRegion', all, words(c.below(20), c.below(20), c.from(20, 30), c.from(20, 30)));
      p.end(`region ${k + 1}`);
    }
  },
};

const places: Sheet = {
  name: 'places and what a context holds',
  make(p) {
    for (let k = 0; k < 16; k++) {
      const c = chance(1200 + k);
      const on = paper(p, 32, 1200 + k);
      const mode = c.one([1, 1, 7, 8]);
      p.value('SetMapMode', on.dc, mode);
      p.value('SetWindowOrgEx', on.dc, signed(c.from(-20, 20)), signed(c.from(-20, 20)), p.tell(8));
      p.value('SetViewportOrgEx', on.dc, signed(c.from(-10, 10)), signed(c.from(-10, 10)), p.tell(8));
      if (mode > 1) {
        p.value('SetWindowExtEx', on.dc, c.from(10, 200), c.from(10, 200), p.tell(8));
        p.value('SetViewportExtEx', on.dc, c.from(10, 200), c.from(10, 200), p.tell(8));
      }
      p.value('OffsetViewportOrgEx', on.dc, 3, signed(-2), p.tell(8));
      for (const name of ['LPtoDP', 'DPtoLP']) {
        const at = p.tell(32);
        p.put(at, words(0, 0, 10, 20, signed(-15), 33, 100, signed(-71)));
        p.value(name, on.dc, at, 4);
      }
      p.value('SaveDC', on.dc);
      p.value('SetTextColor', on.dc, 0x123456);
      p.value('SetBkColor', on.dc, 0x654321);
      p.value('SetBkMode', on.dc, 1);
      p.value('SetROP2', on.dc, 7);
      p.value('SetStretchBltMode', on.dc, 3);
      p.value('SetTextAlign', on.dc, 6);
      p.value('SetPolyFillMode', on.dc, 2);
      p.value('IntersectClipRect', on.dc, 2, 2, 30, 20);
      p.value('GetClipBox', on.dc, p.tell(16));
      p.truth('PtVisible', on.dc, 5, 5);
      p.value('RestoreDC', on.dc, signed(-1));
      for (const name of ['GetTextColor', 'GetBkColor', 'GetBkMode', 'GetROP2', 'GetStretchBltMode', 'GetTextAlign', 'GetPolyFillMode', 'GetMapMode']) p.value(name, on.dc);
      p.value('GetClipBox', on.dc, p.tell(16));
      p.call('SelectObject', on.dc, p.call('CreateSolidBrush', 0x3377FF));
      p.value('Rectangle', on.dc, 2, 3, 20, 25);
      shown(p, on);
      done(p, on);
      p.end(`context ${k + 1}`);
    }
    const described = (name: string, h: There, n: number): void => {
      p.value('GetObjectA', h, n, p.tell(n));
      p.value('GetObjectType', h);
      p.truth('DeleteObject', h);
      p.end(name);
    };
    described('a pen described', p.call('CreatePen', 2, 3, 0x112233), 16);
    described('a brush described', p.call('CreateSolidBrush', 0x445566), 12);
    described('a hatched brush described', p.call('CreateHatchBrush', 3, 0x445566), 12);
    described('a bitmap described', p.call('CreateBitmap', 13, 7, 1, 1, 0), 24);
    described('a font described', p.call('CreateFontA', signed(-13), 5, 0, 0, 700, 1, 0, 0, 0, 0, 0, 0, 0x22, 'Arial'), 60);
    described('a palette described', p.call('CreatePalette', joined(halves(0x300, 3), words(1, 2, 3))), 2);
    for (const i of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 14, 15, 16, 17, 19, 21]) {
      const h = p.call('GetStockObject', i);
      p.truth('GetStockObject', i);
      p.value('GetObjectType', h);
      if (i < 9 && i !== 5) p.value('GetObjectA', h, i < 6 ? 12 : 16, p.tell(16));
      p.end(`stock object ${i}`);
    }
    for (const [name, h] of [['nothing', 0], ['a number that no object has', 0x7777]] as const) {
      p.value('DeleteObject', h);
      p.value('GetObjectType', h);
      p.value('GetObjectA', h, 24, p.tell(24));
      p.end(`${name} described`);
    }
  },
};

const palettes: Sheet = {
  name: 'palettes',
  make(p) {
    const colours = (n: number, seed: number): Uint8Array => { const c = chance(seed); return words(...Array.from({ length: n }, () => c.below(0x1000000))); };
    const palette = p.call('CreatePalette', joined(halves(0x300, 16), colours(16, 5)));
    p.value('GetPaletteEntries', palette, 0, 16, p.tell(64));
    p.value('GetPaletteEntries', palette, 12, 16, p.tell(64));
    p.value('GetPaletteEntries', palette, 0, 0, 0);
    p.end('the colours of a palette');
    p.value('SetPaletteEntries', palette, 4, 4, colours(4, 6));
    for (let i = 0; i < 12; i++) p.value('GetNearestPaletteIndex', palette, chance(70 + i).below(0x1000000));
    p.end('the nearest colours of a palette');
    p.value('ResizePalette', palette, 20);
    p.value('GetPaletteEntries', palette, 0, 20, p.tell(80));
    p.end('a palette made longer');
    for (const depth of [1, 4, 8]) {
      const on = paper(p, depth, 400 + depth);
      p.value('GetDIBColorTable', on.dc, 0, 256, p.tell(1024));
      p.value('SetDIBColorTable', on.dc, 1, 3, colours(3, 7));
      p.value('GetDIBColorTable', on.dc, 0, 4, p.tell(16));
      for (let i = 0; i < 8; i++) p.value('GetPixel', on.dc, i * 5, i * 3);
      for (let i = 0; i < 12; i++) p.value('GetNearestColor', on.dc, chance(90 + i).below(0x1000000));
      p.call('SelectObject', on.dc, p.call('CreateSolidBrush', 0x4080C0));
      p.value('PatBlt', on.dc, 3, 3, 20, 20, 0xF00021);
      shown(p, on);
      done(p, on);
      p.end(`the colours of a bitmap of ${depth} bits`);
    }
    for (const [name, masks, bits] of [['5, 6 and 5', [0xF800, 0x7E0, 0x1F], 16], ['5, 5 and 5', [0x7C00, 0x3E0, 0x1F], 16], ['8, 8 and 8 with red last', [0xFF, 0xFF00, 0xFF0000], 32]] as const) {
      const dc = p.call('CreateCompatibleDC', 0);
      const at = p.space(4);
      p.call('SelectObject', dc, p.call('CreateDIBSection', dc, header(32, -8, bits, [...masks]), 0, at, 0, 0));
      for (let i = 0; i < 32; i++) p.call('SetPixel', dc, i, i % 8, chance(i + 1).below(0x1000000));
      const from = paper(p, 32, 777);
      p.value('BitBlt', dc, 0, 2, 32, 3, from.dc, 0, 0, 0xCC0020);
      for (let i = 0; i < 32; i++) p.value('GetPixel', dc, i, i % 8);
      p.call('GdiFlush');
      p.copy({ at }, rowBytes(32, bits) * 8);
      p.end(`a bitmap whose colours have ${name} bits`);
    }
  },
};

// ----- the kernel ---------------------------------------------------------------------------------------------------------------------

const texts: Sheet = {
  name: 'texts',
  make(p) {
    const written: [string, ...Argument[]][] = [
      ['%d', signed(-5)], ['%5d|%-5d|%05d', 42, 42, 42], ['%u', signed(-1)], ['%x %X %08x %#x', 0xBEEF, 0xBEEF, 0xBEEF, 0xBEEF], ['%s', 'word'], ['%10s|%-10s|', 'ab', 'cd'], ['%.2s', 'abcdef'], ['%c%c', 65, 66],
      ['%ld %lu %lx', 1, 2, 3], ['%i', 7], ['100%%'], ['%hd', 0x12345], ['%.3d', 7], ['%S', wide('wide')], ['%p', 0x1234], ['%3c|', 65], ['%+d', 5], ['%*d', 6, 42], ['%s', 0], ['%q'],
    ];
    for (const [form, ...args] of written) {
      p.value('wsprintfA', p.tell(64), form, ...args);
      p.end(`wsprintfA ${form} of ${args.length ? String(args[0]) : 'nothing'}`);
    }
    p.value('wsprintfW', p.tell(64), wide('%s %d %S'), wide('word'), 9, 'thin');
    p.end('wsprintfW');
    const to = p.tell(32);
    p.value('lstrlenA', 'seven..');
    p.value('lstrlenA', 0);
    p.value('lstrlenW', wide('four'));
    p.call('lstrcpyA', to, 'abc');
    p.call('lstrcatA', to, 'def');
    p.call('lstrcpynA', p.tell(8), 'a long text', 5);
    p.end('lstrlen, lstrcpy, lstrcat and lstrcpyn');
    for (const [a, b] of [['a', 'b'], ['b', 'a'], ['a', 'A'], ['A', 'b'], ['co-op', 'coop'], ['same', 'same'], ['a', 'ab'], ['', 'a'], ['a_b', 'aab'], ['10', '9']]) {
      for (const f of ['lstrcmpA', 'lstrcmpiA']) p.value(f, a, b);
      p.value('CompareStringA', 0x409, 1, a, signed(-1), b, signed(-1));
      p.end(`"${a}" compared with "${b}"`);
    }
    const all = Uint8Array.from([...Array.from({ length: 255 }, (_, i) => i + 1), 0]);
    for (const f of ['CharUpperBuffA', 'CharLowerBuffA']) {
      const at = p.tell(256);
      p.put(at, all);
      p.value(f, at, 255);
      p.end(`${f} of every character`);
    }
    for (const f of ['IsCharAlphaA', 'IsCharAlphaNumericA', 'IsCharUpperA', 'IsCharLowerA']) {
      for (let i = 0; i < 256; i += 5) p.truth(f, i);
      p.end(f);
    }
    p.value('GetStringTypeA', 0x409, 1, all, 255, p.tell(512));
    p.end('GetStringTypeA of every character');
    for (const how of [0x100, 0x200, 0x400]) {
      p.value('LCMapStringA', 0x409, how, all, 255, how === 0x400 ? 0 : p.tell(256), how === 0x400 ? 0 : 256);
      if (how === 0x400) p.drop();
      else p.end(`LCMapStringA ${how}`);
    }
    p.value('MultiByteToWideChar', 1252, 0, all, 255, p.tell(512), 256);
    p.end('every character of code page 1252 as Unicode');
    p.value('MultiByteToWideChar', 65001, 0, Uint8Array.from([0x41, 0xC3, 0xA9, 0xE2, 0x82, 0xAC, 0]), signed(-1), p.tell(32), 16);
    p.value('MultiByteToWideChar', 1252, 0, 'four', signed(-1), 0, 0);
    p.value('MultiByteToWideChar', 1252, 0, 'four', signed(-1), p.tell(8), 2);
    p.value('GetLastError');
    p.end('MultiByteToWideChar');
    p.value('WideCharToMultiByte', 1252, 0, halves(0x41, 0xE9, 0x20AC, 0x4E00, 0x2019, 0), signed(-1), p.tell(32), 32, 0, p.tell(4));
    p.value('WideCharToMultiByte', 65001, 0, halves(0x41, 0xE9, 0x20AC, 0x4E00, 0), signed(-1), p.tell(32), 32, 0, 0);
    p.value('WideCharToMultiByte', 1252, 0, wide('four'), 3, 0, 0, 0, 0);
    p.end('WideCharToMultiByte');
    for (const [a, b, c] of [[7, 9, 2], [signed(-7), 9, 2], [7, 9, signed(-2)], [0x7FFFFFFF, 2, 4], [0x7FFFFFFF, 4, 2], [1, 1, 0], [5, 3, 6], [signed(-5), 3, 6]]) p.value('MulDiv', a, b, c);
    p.end('MulDiv');
  },
};

const files: Sheet = {
  name: 'files',
  make(p) {
    const [READ, WRITE, BOTH] = [0x80000000, 0x40000000, 0xC0000000];
    const open = (name: string, access: number, what: number, attributes = 0x80): There => p.call('CreateFileA', name, access, 0, 0, what, attributes, 0);
    const failed = (what: () => void): void => {
      p.call('SetLastError', 0);
      what();
      p.value('GetLastError');
    };
    failed(() => p.value('CreateFileA', 'none.txt', READ, 0, 0, 3, 0, 0));
    failed(() => p.value('CreateFileA', 'nowhere\\none.txt', READ, 0, 0, 3, 0, 0));
    failed(() => p.value('CreateFileA', 'none.txt', READ, 0, 0, 5, 0, 0));
    p.end('files that are not there');
    let f = open('one.txt', BOTH, 2);
    failed(() => p.value('WriteFile', f, 'Hello, world', 12, p.tell(4), 0));
    p.value('GetFileSize', f, p.tell(4));
    p.value('SetFilePointer', f, 7, 0, 0);
    p.value('ReadFile', f, p.tell(16), 16, p.tell(4), 0);
    p.value('ReadFile', f, p.tell(16), 16, p.tell(4), 0);
    p.value('SetFilePointer', f, signed(-3), 0, 2);
    p.value('SetFilePointer', f, 1, 0, 1);
    failed(() => p.value('SetFilePointer', f, signed(-100), 0, 0));
    p.value('SetFilePointer', f, 20, 0, 0);
    p.value('WriteFile', f, 'far', 3, p.tell(4), 0);
    p.value('GetFileSize', f, 0);
    p.value('SetFilePointer', f, 5, 0, 0);
    p.value('SetEndOfFile', f);
    p.value('GetFileSize', f, 0);
    p.value('GetFileType', f);
    p.value('CloseHandle', f);
    p.end('a file written and read');
    failed(() => p.truth('CreateFileA', 'one.txt', READ, 0, 0, 1, 0, 0));
    failed(() => p.differs({ at: p.space(4) }, 'CreateFileA', 'ONE.TXT', READ, 7, 0, 4, 0, 0));
    p.end('a file that is there already');
    f = open('two.txt', WRITE, 1);
    p.call('WriteFile', f, 'second', 6, p.space(4), 0);
    failed(() => p.value('ReadFile', f, p.space(16), 4, p.tell(4), 0));
    p.value('CloseHandle', f);
    p.value('CopyFileA', 'two.txt', 'three.txt', 1);
    failed(() => p.value('CopyFileA', 'two.txt', 'three.txt', 1));
    p.value('MoveFileA', 'three.txt', 'four.txt');
    failed(() => p.value('MoveFileA', 'three.txt', 'five.txt'));
    failed(() => p.value('MoveFileA', 'four.txt', 'two.txt'));
    p.value('GetFileAttributesA', 'four.txt');
    p.value('SetFileAttributesA', 'four.txt', 1);
    p.value('GetFileAttributesA', 'four.txt');
    failed(() => p.value('DeleteFileA', 'four.txt'));
    failed(() => p.value('CreateFileA', 'four.txt', WRITE, 0, 0, 3, 0, 0));
    p.value('SetFileAttributesA', 'four.txt', 0x80);
    p.value('DeleteFileA', 'four.txt');
    failed(() => p.value('DeleteFileA', 'four.txt'));
    failed(() => p.value('GetFileAttributesA', 'four.txt'));
    p.end('files copied, moved and deleted');
    p.value('CreateDirectoryA', 'folder', 0);
    failed(() => p.value('CreateDirectoryA', 'folder', 0));
    failed(() => p.value('CreateDirectoryA', 'nowhere\\folder', 0));
    p.value('GetFileAttributesA', 'folder');
    for (const name of ['b.dat', 'a.txt', 'c.dat', 'long name.data']) {
      f = open(`folder\\${name}`, WRITE, 2);
      p.call('WriteFile', f, name, name.length, p.space(4), 0);
      p.call('CloseHandle', f);
    }
    failed(() => p.value('RemoveDirectoryA', 'folder'));
    p.end('a folder');
    for (const like of ['*', '*.*', '*.dat', '?.dat', 'A.TXT', '*.da?', 'b*', 'long*', '*.txt*', 'none*']) {
      const data = p.space(320);
      const h = p.call('FindFirstFileA', `folder\\${like}`, data);
      const tell = (): void => {
        p.copy(data, 4);
        p.copy(data + 28, 8);
        p.string(data + 44, 32);
      };
      tell();
      for (let i = 0; i < 6; i++) {
        p.put(data, new Uint8Array(320));
        failed(() => p.value('FindNextFileA', h, data));
        tell();
      }
      p.call('FindClose', h);
      p.end(`the files like ${like}`);
    }
    p.value('SetCurrentDirectoryA', 'folder');
    p.value('GetFileAttributesA', 'a.txt');
    p.value('GetFileAttributesA', '..\\two.txt');
    p.value('GetFileAttributesA', '.\\..\\folder\\.\\b.dat');
    p.value('SetCurrentDirectoryA', '..');
    p.value('GetFileAttributesA', 'folder/a.txt');
    failed(() => p.value('SetCurrentDirectoryA', 'nowhere'));
    p.end('the folder that the program is in');
    for (const path of ['C:\\one\\two\\..\\three.txt', 'C:\\one\\.\\two\\', 'C:\\', 'C:\\..\\one', 'C:/one/two', 'C:\\one\\two...', 'C:\\one.\\two']) {
      const name = p.space(4);
      const to = p.tell(64);
      p.value('GetFullPathNameA', path, 64, to, name);
      p.value('lstrlenA', { at: name });
      p.end(`the full name of ${path}`);
    }
    for (const [section, key, value] of [['Game', 'Level', '12'], ['Game', 'Name', ' "a name" '], ['Other', 'Level', '-3'], ['Game', 'Level', '13'], ['Game', 'Empty', '']]) p.value('WritePrivateProfileStringA', section, key, value, '.\\set.ini');
    p.value('GetPrivateProfileIntA', 'game', 'LEVEL', 5, '.\\set.ini');
    p.value('GetPrivateProfileIntA', 'Other', 'Level', 5, '.\\set.ini');
    p.value('GetPrivateProfileIntA', 'Other', 'None', 5, '.\\set.ini');
    p.value('GetPrivateProfileIntA', 'Game', 'Name', 5, '.\\set.ini');
    for (const key of ['Name', 'Empty', 'None']) p.value('GetPrivateProfileStringA', 'Game', key, 'other', p.tell(32), 32, '.\\set.ini');
    p.value('GetPrivateProfileStringA', 'Game', 'Name', '', p.tell(8), 4, '.\\set.ini');
    p.value('GetPrivateProfileStringA', 'Game', 0, '', p.tell(64), 64, '.\\set.ini');
    p.value('GetPrivateProfileStringA', 0, 0, '', p.tell(64), 64, '.\\set.ini');
    p.value('WritePrivateProfileStringA', 'Game', 'Name', 0, '.\\set.ini');
    p.value('GetPrivateProfileStringA', 'Game', 'Name', 'gone', p.tell(32), 32, '.\\set.ini');
    p.end('a file of settings');
    f = open('set.ini', READ, 3);
    p.call('ReadFile', f, p.tell(128), 128, p.tell(4), 0);
    p.end('what a file of settings holds');
    f = open('map.dat', BOTH, 2);
    p.call('WriteFile', f, 'mapped file', 11, p.space(4), 0);
    const m = p.call('CreateFileMappingA', f, 0, 4, 0, 32, 0);
    const v = p.call('MapViewOfFile', m, 2, 0, 0, 0);
    p.copy(v, 32);
    p.put(v, Uint8Array.from([77]));
    p.truth('UnmapViewOfFile', v);
    p.value('CloseHandle', m);
    p.value('GetFileSize', f, 0);
    p.value('SetFilePointer', f, 0, 0, 0);
    p.value('ReadFile', f, p.tell(32), 32, p.tell(4), 0);
    p.end('a file seen as memory');
    f = p.call('_lcreat', 'old.dat', 0);
    p.value('_lwrite', f, 'old way', 7);
    p.value('_llseek', f, 2, 0);
    p.value('_lread', f, p.tell(8), 8);
    p.value('_lclose', f);
    p.value('_lopen', 'none.dat', 0);
    p.end('files as Windows 3 has them');
  },
};

const memory: Sheet = {
  name: 'memory, time and threads',
  make(p) {
    const failed = (what: () => void): void => {
      p.call('SetLastError', 0);
      what();
      p.value('GetLastError');
    };
    const h = p.call('GlobalAlloc', 0x42, 100);
    p.value('GlobalFlags', h);
    const at = p.call('GlobalLock', h);
    p.copy(at, 16);
    p.value('GlobalFlags', h);
    p.value('GlobalSize', h);
    p.differs(h, 'GlobalHandle', at);
    failed(() => p.value('GlobalUnlock', h));
    failed(() => p.value('GlobalUnlock', h));
    p.value('GlobalFree', h);
    p.end('GlobalAlloc of memory that can move');
    const fixed = p.call('GlobalAlloc', 0x40, 64);
    p.differs(fixed, 'GlobalLock', fixed);
    p.value('GlobalSize', fixed);
    p.copy(fixed, 64);
    p.value('LocalSize', p.call('LocalAlloc', 0x40, 10));
    p.end('GlobalAlloc of memory that stays');
    const heap = p.call('HeapCreate', 0, 0x1000, 0);
    const block = p.call('HeapAlloc', heap, 8, 50);
    p.value('HeapSize', heap, 0, block);
    p.copy(block, 50);
    p.put(block, noise(5, 50));
    const longer = p.call('HeapReAlloc', heap, 8, block, 500);
    p.value('HeapSize', heap, 0, longer);
    p.copy(longer, 500);
    p.value('HeapFree', heap, 0, longer);
    p.value('HeapDestroy', heap);
    p.end('a heap');
    const pages = p.call('VirtualAlloc', 0, 0x10000, 0x2000, 1);
    const query = (): void => {
      const about = p.space(28);
      p.value('VirtualQuery', pages, about, 28);
      p.copy(about + 8, 20);
    };
    query();
    p.differs(pages, 'VirtualAlloc', pages, 0x1800, 0x1000, 4);
    query();
    p.copy(pages, 16);
    p.value('VirtualProtect', pages, 0x1000, 2, p.tell(4));
    query();
    p.value('VirtualFree', pages, 0, 0x8000);
    query();
    // How far the memory that nothing holds goes on, which the last answer tells, depends on what else Windows put there.
    p.end('pages of memory', (told) => told.map((b, i) => (i >= told.length - 16 && i < told.length - 12 ? 0 : b)));
    p.truth('IsBadReadPtr', 0, 1);
    p.truth('IsBadReadPtr', 'here', 4);
    p.truth('IsBadWritePtr', p.space(4), 4);
    p.truth('IsBadStringPtrA', 'here', 4);
    p.end('whether memory can be used');
    for (const [y, m, d, hh, mm, s] of [[1999, 12, 31, 23, 59, 58], [2000, 2, 29, 0, 0, 0], [2001, 2, 29, 1, 2, 3], [1601, 1, 1, 0, 0, 0], [2024, 7, 4, 12, 30, 15]]) {
      const time = p.space(8);
      p.value('SystemTimeToFileTime', halves(y, m, 0, d, hh, mm, s, 250), time);
      p.copy(time, 8);
      p.value('FileTimeToSystemTime', time, p.tell(16));
      p.value('FileTimeToDosDateTime', time, p.tell(4), p.tell(4));
      p.end(`the time ${y}-${m}-${d}`);
    }
    p.value('DosDateTimeToFileTime', 0x2C5D, 0x6B2A, p.tell(8));
    p.value('CompareFileTime', words(5, 1), words(6, 1));
    p.value('CompareFileTime', words(5, 2), words(6, 1));
    for (const form of ['yyyy-MM-dd', 'd/M/yy', "dddd, d MMMM yyyy", "ddd MMM 'of' gg"]) p.value('GetDateFormatA', 0x409, 0, halves(1999, 12, 5, 31, 23, 59, 58, 0), form, p.tell(64), 64);
    for (const form of ['HH:mm:ss', 'h:mm tt', 'hh.m.s t', 'H']) p.value('GetTimeFormatA', 0x409, 0, halves(1999, 12, 5, 31, 13, 5, 8, 0), form, p.tell(32), 32);
    p.end('dates and times as texts');
    const [auto, manual] = [0, 1].map((m) => p.call('CreateEventA', 0, m, 0, 0));
    for (const e of [auto, manual]) {
      p.value('WaitForSingleObject', e, 0);
      p.value('SetEvent', e);
      p.value('WaitForSingleObject', e, 0);
      p.value('WaitForSingleObject', e, 0);
      p.value('ResetEvent', e);
      p.value('WaitForSingleObject', e, 5);
    }
    const semaphore = p.call('CreateSemaphoreA', 0, 1, 3, 0);
    p.value('ReleaseSemaphore', semaphore, 2, p.tell(4));
    failed(() => p.value('ReleaseSemaphore', semaphore, 1, p.tell(4)));
    for (let i = 0; i < 4; i++) p.value('WaitForSingleObject', semaphore, 0);
    const mutex = p.call('CreateMutexA', 0, 1, 'a name');
    failed(() => p.truth('CreateMutexA', 0, 1, 'a name'));
    p.value('WaitForSingleObject', mutex, 0);
    for (let i = 0; i < 3; i++) failed(() => p.value('ReleaseMutex', mutex));
    p.call('SetEvent', manual);
    const both = p.space(8);
    p.call('RtlMoveMemory', both, p.call('GlobalLock', p.call('GlobalAlloc', 0x40, 8)), 8);
    p.call('InterlockedExchange', both, auto);
    p.call('InterlockedExchange', both + 4, manual);
    p.value('WaitForMultipleObjects', 2, both, 0, 0);
    p.value('WaitForMultipleObjects', 2, both, 1, 0);
    p.call('SetEvent', auto);
    p.value('WaitForMultipleObjects', 2, both, 1, 0);
    p.end('events, semaphores and mutexes');
    const slot = p.call('TlsAlloc');
    p.value('TlsGetValue', slot);
    p.value('TlsSetValue', slot, 1234);
    p.value('TlsGetValue', slot);
    p.value('TlsFree', slot);
    const count = p.space(4);
    p.value('InterlockedIncrement', count);
    p.value('InterlockedIncrement', count);
    p.value('InterlockedDecrement', count);
    p.value('InterlockedExchange', count, 9);
    p.value('InterlockedExchangeAdd', count, 3);
    p.value('InterlockedCompareExchange', count, 5, 12);
    p.value('InterlockedCompareExchange', count, 6, 12);
    p.copy(count, 4);
    p.end('values of a thread, and counting');
    p.value('SetEnvironmentVariableA', 'UGM_NAME', 'some value');
    p.value('GetEnvironmentVariableA', 'ugm_name', p.tell(32), 32);
    p.value('GetEnvironmentVariableA', 'UGM_NAME', p.tell(8), 4);
    failed(() => p.value('GetEnvironmentVariableA', 'UGM_NONE', p.tell(8), 4));
    const atom = p.call('GlobalAddAtomA', 'UGM atom');
    p.differs(atom, 'GlobalAddAtomA', 'ugm ATOM');
    p.differs(atom, 'GlobalFindAtomA', 'UGM atom');
    failed(() => p.value('CloseHandle', 0x7770));
    failed(() => p.value('GetModuleHandleA', 'none.dll'));
    failed(() => p.value('GetProcAddress', p.call('GetModuleHandleA', 'KERNEL32'), 'NoSuchFunction'));
    failed(() => p.value('LoadLibraryA', 'none.dll'));
    p.end('names, and things that are not there');
  },
};

// ----- windows ------------------------------------------------------------------------------------------------------------------------

// The messages from before Windows Vista, which the documentation of Windows XP lists: later Windows sends more. Where a message says
// an address, that is left out.
const SINCE = new Set([0x31E, 0x31F, 0x320, 0x321, 0x31A, 0x281, 0x282, 0x7F, 0x90, 0x91, 0x92, 0x93, 0x94, 0x95, 0xAE, 0xAF, 0x60, 0x2E0]);
const SAYS_ADDRESS = new Set([0x46, 0x47, 0x83]);
function known(told: Uint8Array): Uint8Array {
  const v = new Uint32Array(told.slice().buffer);
  const kept: number[] = [];
  for (let i = 0; i + 2 < v.length; i += 3) if (v[i] !== 0 && v[i] < 0x400 && !SINCE.has(v[i])) kept.push(v[i], v[i + 1], SAYS_ADDRESS.has(v[i]) ? 0 : v[i + 2]);
  return words(...kept);
}
// A class of windows whose procedure notes its messages, or that has Windows' own procedure.
const kind = (p: Program, name: string, notes: boolean, style = 0): void => {
  const at = p.space(48);
  const own = p.call('GetModuleHandleA', 0);
  const procedure = p.call('GetProcAddress', p.call('GetModuleHandleA', 'USER32'), 'DefWindowProcA');
  p.put(at, words(style, notes ? p.notes : 0, 0, 0, 0, 0, 0, 6, 0, p.text(name)));
  if (!notes) p.call('RtlMoveMemory', at + 4, procedure.at, 4);
  p.call('RtlMoveMemory', at + 16, own.at, 4);
  p.truth('RegisterClassA', at);
};
const [POPUP, CHILD, VISIBLE, OVERLAPPED] = [0x80000000, 0x40000000, 0x10000000, 0xCF0000];
const window = (p: Program, cls: string, title: string, style: number, x: number, y: number, w: number, h: number, parent: Argument = 0, id: Argument = 0, extended = 0): There =>
  p.call('CreateWindowExA', extended, cls, title, style >>> 0, x, y, w, h, parent, id, 0, 0);

const windows: Sheet = {
  name: 'windows',
  make(p) {
    kind(p, 'plain', false);
    p.drop();
    const top = window(p, 'plain', 'the title', POPUP | VISIBLE, 100, 80, 300, 200);
    const boxes = (h: There): void => {
      p.value('GetWindowRect', h, p.tell(16));
      p.value('GetClientRect', h, p.tell(16));
    };
    boxes(top);
    p.value('MoveWindow', top, 120, 90, 320, 220, 0);
    boxes(top);
    p.value('SetWindowPos', top, 0, 10, 20, 30, 40, 0x15);
    boxes(top);
    p.value('SetWindowPos', top, 0, 10, 20, 200, 150, 0x16);
    boxes(top);
    for (const f of ['ClientToScreen', 'ScreenToClient']) {
      const at = p.tell(8);
      p.put(at, words(7, 9));
      p.value(f, top, at);
    }
    p.end('the place of a window');
    p.value('GetWindowTextA', top, p.tell(32), 32);
    p.value('GetWindowTextLengthA', top);
    p.value('SetWindowTextA', top, 'another title');
    p.value('GetWindowTextA', top, p.tell(8), 8);
    p.value('GetClassNameA', top, p.tell(16), 16);
    p.value('GetWindowLongA', top, signed(-16));
    p.value('GetWindowLongA', top, signed(-20));
    p.value('SetWindowLongA', top, signed(-21), 99);
    p.value('GetWindowLongA', top, signed(-21));
    p.value('IsWindow', top);
    p.value('IsWindowVisible', top);
    p.value('IsWindowEnabled', top);
    p.value('EnableWindow', top, 0);
    p.value('IsWindowEnabled', top);
    p.value('EnableWindow', top, 1);
    p.value('ShowWindow', top, 0);
    p.value('ShowWindow', top, 0);
    p.value('IsWindowVisible', top);
    p.end('what a window holds');
    const inner = [1, 2, 3].map((i) => window(p, 'plain', `child ${i}`, CHILD | (i === 2 ? 0 : VISIBLE), i * 10, i * 5, 40, 30, top, i));
    for (const [i, h] of inner.entries()) {
      p.differs(top, 'GetParent', h);
      p.value('GetDlgCtrlID', h);
      p.differs(h, 'GetDlgItem', top, i + 1);
      p.value('IsChild', top, h);
      p.value('IsWindowVisible', h);
      p.differs(top, 'GetAncestor', h, 2);
      boxes(h);
    }
    p.differs(inner[0], 'GetTopWindow', top);
    p.differs(inner[0], 'GetWindow', top, 5);
    p.differs(inner[1], 'GetWindow', inner[0], 2);
    p.differs(inner[0], 'GetWindow', inner[1], 3);
    p.differs(inner[2], 'GetWindow', inner[0], 1);
    p.value('GetWindow', inner[2], 2);
    p.differs(inner[2], 'ChildWindowFromPoint', top, 60, 40);
    p.differs(top, 'ChildWindowFromPoint', top, 5, 100);
    p.value('BringWindowToTop', inner[2]);
    p.differs(inner[2], 'GetTopWindow', top);
    p.differs(inner[2], 'FindWindowExA', top, 0, 'plain', 'child 3');
    const at = p.tell(8);
    p.put(at, words(3, 4));
    p.value('MapWindowPoints', inner[0], top, at, 1);
    p.end('windows in a window');
    p.value('InvalidateRect', top, 0, 0);
    p.value('ValidateRect', top, 0);
    p.value('GetUpdateRect', top, p.tell(16), 0);
    p.value('DestroyWindow', top);
    for (const h of [top, ...inner]) p.value('IsWindow', h);
    p.value('DestroyWindow', top);
    p.value('GetLastError');
    p.end('a window that ends');
    for (const [style, menu, extended] of [[POPUP, 0, 0], [0x800000, 0, 0], [CHILD, 0, 0]]) {
      const box = p.tell(16);
      p.put(box, words(10, 10, 110, 60));
      p.value('AdjustWindowRectEx', box, style >>> 0, menu, extended);
    }
    p.end('the frame around a window');
    const rects: [string, number[], number[]][] = [
      ['IntersectRect', [0, 0, 10, 10], [5, 5, 20, 20]], ['IntersectRect', [0, 0, 5, 5], [5, 5, 9, 9]], ['UnionRect', [0, 0, 5, 5], [7, 8, 9, 10]], ['UnionRect', [0, 0, 0, 5], [7, 8, 9, 10]],
      ['SubtractRect', [0, 0, 10, 10], [0, 0, 10, 4]], ['SubtractRect', [0, 0, 10, 10], [2, 2, 4, 4]], ['SubtractRect', [0, 0, 10, 10], [5, signed(-1), 20, 20]],
    ];
    for (const [f, a, b] of rects) p.value(f, p.tell(16), words(...a), words(...b));
    p.value('IsRectEmpty', words(5, 5, 5, 9));
    p.value('EqualRect', words(1, 2, 3, 4), words(1, 2, 3, 4));
    for (const [x, y] of [[0, 0], [9, 9], [10, 5], [5, 10]]) p.value('PtInRect', words(0, 0, 10, 10), x, y);
    for (const [f, x, y] of [['InflateRect', 3, signed(-2)], ['OffsetRect', signed(-4), 6]] as const) {
      const box = p.tell(16);
      p.put(box, words(1, 2, 30, 40));
      p.value(f, box, x, y);
    }
    p.end('rectangles');
    for (const f of ['MapVirtualKeyA']) for (const how of [0, 1, 2]) { for (let i = 1; i < 0x60; i += 3) p.value(f, i, how); p.end(`${f} ${how}`); }
    for (const ch of 'aA1!zZ;: /?~|') p.value('VkKeyScanA', ch.charCodeAt(0));
    p.end('VkKeyScanA');
    for (const scan of [0x1E, 0x39, 0x1C, 0x3B, 0x2A, 0x148, 0x14B]) p.value('GetKeyNameTextA', scan << 16, p.tell(24), 24);
    p.end('the names of keys');
  },
};

const messages: Sheet = {
  name: 'messages',
  make(p) {
    kind(p, 'noting', true);
    kind(p, 'noting two', true, 8);
    p.drop();
    p.messages(40);
    const top = window(p, 'noting', 'title', POPUP, 100, 80, 300, 200);
    p.end('the messages of a window that is made', known);
    p.messages(40);
    p.call('ShowWindow', top, 4);
    p.end('the messages of a window that is shown', known);
    p.messages(40, 0xFFFF);
    p.call('MoveWindow', top, 120, 90, 320, 220, 0);
    p.end('the messages of a window that is moved', (t) => known(known(t)));
    p.messages(40);
    const child = window(p, 'noting two', 'child', CHILD | VISIBLE, 5, 6, 70, 80, top, 7);
    p.end('the messages of a window in a window', known);
    p.messages(40);
    p.call('UpdateWindow', top);
    p.end('the messages of a window that is painted', known);
    p.messages(40);
    p.value('SendMessageA', top, 0xD, 32, p.tell(32));
    p.value('SendMessageA', top, 0xC, 0, 'new');
    p.value('SendMessageA', top, 0xE, 0, 0);
    p.value('SendMessageA', child, 0x84, 0, 0);
    p.value('SendMessageA', top, 0x20, top, 1);
    p.value('SendMessageA', top, 0x400, 1, 2);
    p.drop();
    const queue = (n: number): void => {
      for (let i = 0; i < n; i++) {
        const m = p.space(28);
        p.value('PeekMessageA', m, child, 0x400, 0x4FF, 1);
        p.copy(m + 4, 12);
      }
    };
    p.value('PostMessageA', child, 0x401, 5, 6);
    p.value('PostMessageA', child, 0x402, 7, 8);
    p.value('PostMessageA', child, 0x403, 9, 10);
    const m = p.space(28);
    p.value('PeekMessageA', m, child, 0x402, 0x402, 1);
    p.copy(m + 4, 12);
    queue(3);
    p.end('messages that wait');
    p.messages(40);
    p.call('EnableWindow', child, 0);
    p.end('the messages of a window that is disabled', known);
    p.messages(40);
    p.call('ShowWindow', child, 0);
    p.end('the messages of a window that is hidden', known);
    p.messages(40);
    p.call('DestroyWindow', top);
    p.end('the messages of a window that ends', known);
  },
};

const controls: Sheet = {
  name: 'menus and controls',
  make(p) {
    const menu = p.call('CreateMenu');
    const under = p.call('CreatePopupMenu');
    p.value('AppendMenuA', under, 0, 101, 'First\tF1');
    p.value('AppendMenuA', under, 0x800, 0, 0);
    p.value('AppendMenuA', under, 8, 102, '&Second');
    p.value('InsertMenuA', under, 1, 0x400, 103, 'Between');
    p.value('AppendMenuA', menu, 0x10, under, 'Under');
    p.value('AppendMenuA', menu, 1, 104, 'Grey');
    p.value('GetMenuItemCount', menu);
    p.value('GetMenuItemCount', under);
    for (let i = 0; i < 5; i++) {
      p.value('GetMenuItemID', under, i);
      p.value('GetMenuState', under, i, 0x400);
      p.value('GetMenuStringA', under, i, p.tell(32), 32, 0x400);
    }
    p.value('GetMenuItemID', menu, 0);
    p.value('CheckMenuItem', menu, 101, 8);
    p.value('CheckMenuItem', menu, 101, 0);
    p.value('CheckMenuItem', menu, 999, 0);
    p.value('EnableMenuItem', menu, 104, 0);
    p.value('GetMenuState', menu, 104, 0);
    p.differs(under, 'GetSubMenu', menu, 0);
    p.value('ModifyMenuA', menu, 102, 0, 105, 'Other');
    p.value('GetMenuStringA', menu, 105, p.tell(32), 32, 0);
    p.value('CheckMenuRadioItem', under, 101, 105, 105, 0);
    p.value('GetMenuState', under, 105, 0);
    p.value('DeleteMenu', menu, 101, 0);
    p.value('RemoveMenu', menu, 0, 0x400);
    p.value('GetMenuItemCount', menu);
    p.value('DestroyMenu', menu);
    p.value('IsMenu', menu);
    p.end('menus');
    kind(p, 'plain', false);
    const top = window(p, 'plain', 'title', POPUP, 100, 80, 300, 200);
    const say = (h: There, message: number, a: Argument = 0, b: Argument = 0): There => p.value('SendMessageA', h, message, a, b);
    const button = window(p, 'BUTTON', 'press', CHILD | 3, 0, 0, 50, 20, top, 11);
    const radios = [12, 13, 14].map((id) => window(p, 'BUTTON', `radio ${id}`, CHILD | 9, 0, 0, 50, 20, top, id));
    say(button, 0xF0);
    say(button, 0xF1, 1);
    say(button, 0xF0);
    say(button, 0xF5);
    say(button, 0xF0);
    say(button, 0x87);
    p.value('CheckRadioButton', top, 12, 14, 13);
    for (const r of radios) say(r, 0xF0);
    p.value('IsDlgButtonChecked', top, 13);
    p.value('CheckDlgButton', top, 11, 1);
    p.value('IsDlgButtonChecked', top, 11);
    p.end('buttons');
    const edit = window(p, 'EDIT', 'words here', CHILD | 0x80, 0, 0, 100, 20, top, 21);
    p.value('GetDlgItemTextA', top, 21, p.tell(32), 32);
    p.value('SetDlgItemInt', top, 21, signed(-45), 1);
    p.value('GetDlgItemInt', top, 21, p.tell(4), 1);
    p.value('GetDlgItemInt', top, 21, p.tell(4), 0);
    say(edit, 0xC, 0, 'one two');
    say(edit, 0xB1, 4, 7);
    say(edit, 0xB0);
    say(edit, 0xC2, 0, 'three');
    say(edit, 0xD, 32, p.tell(32));
    say(edit, 0xE);
    say(edit, 0xB1, 0, signed(-1));
    say(edit, 0x102, 65);
    say(edit, 0x102, 66);
    say(edit, 0x102, 8);
    say(edit, 0xD, 32, p.tell(32));
    say(edit, 0xB8);
    say(edit, 0xC5, 3);
    say(edit, 0x102, 67);
    say(edit, 0x102, 68);
    say(edit, 0x102, 69);
    say(edit, 0xD, 32, p.tell(32));
    p.end('a box to write in');
    const list = window(p, 'LISTBOX', '', CHILD | 0x40, 0, 0, 100, 100, top, 31);
    const sorted = window(p, 'LISTBOX', '', CHILD | 0x42, 0, 0, 100, 100, top, 32);
    for (const l of [list, sorted]) {
      for (const t of ['pear', 'Apple', 'fig', 'apple pie']) say(l, 0x180, 0, t);
      say(l, 0x18B);
      for (let i = 0; i < 4; i++) say(l, 0x189, i, p.tell(16));
      say(l, 0x188);
      say(l, 0x186, 2);
      say(l, 0x188);
      say(l, 0x18F, signed(-1), 'app');
      say(l, 0x18C, signed(-1), 'FIG');
      say(l, 0x1A2, signed(-1), 'APPLE');
      say(l, 0x19A, 1, 777);
      say(l, 0x199, 1);
      say(l, 0x181, 1, 'plum');
      say(l, 0x182, 0);
      say(l, 0x188);
      say(l, 0x18A, 0);
      say(l, 0x18A, 9);
      say(l, 0x184);
      say(l, 0x18B);
    }
    p.end('lists');
    const combo = window(p, 'COMBOBOX', '', CHILD | 3, 0, 0, 100, 100, top, 41);
    for (const t of ['x', 'yy', 'zzz']) say(combo, 0x143, 0, t);
    say(combo, 0x146);
    say(combo, 0x147);
    say(combo, 0x14E, 1);
    say(combo, 0x147);
    say(combo, 0x148, 2, p.tell(8));
    say(combo, 0x149, 2);
    say(combo, 0x14D, signed(-1), 'z');
    say(combo, 0x147);
    say(combo, 0xD, 8, p.tell(8));
    say(combo, 0x144, 0);
    say(combo, 0x146);
    p.end('a box with a list');
    const bar = window(p, 'SCROLLBAR', '', CHILD, 0, 0, 100, 16, top, 51);
    p.value('SetScrollRange', bar, 2, 5, 50, 0);
    p.value('SetScrollPos', bar, 2, 70, 0);
    p.value('GetScrollPos', bar, 2);
    p.value('GetScrollRange', bar, 2, p.tell(4), p.tell(4));
    p.value('SetScrollInfo', bar, 2, words(28, 7, 0, 100, 10, 95, 0), 0);
    const info = p.tell(28);
    p.put(info, words(28, 23));
    p.value('GetScrollInfo', bar, 2, info);
    p.end('a bar to scroll with');
    const timer = p.call('SetTimer', top, 5, 1000, 0);
    p.copy(timer.at, 4);
    p.value('KillTimer', top, 5);
    p.value('KillTimer', top, 5);
    p.truth('SetPropA', top, 'a property', 55);
    p.value('GetPropA', top, 'A Property');
    p.value('RemovePropA', top, 'a property');
    p.value('GetPropA', top, 'a property');
    p.value('GetCapture');
    p.value('SetCapture', top);
    p.differs(top, 'GetCapture');
    p.value('ReleaseCapture');
    p.end('timers, properties and the capture');
  },
};

const pictures: Sheet = {
  name: 'icons and DirectDraw',
  make(p) {
    for (const [name, size, how] of [['as it is', 0, 3], ['as an image', 0, 2], ['as a mask', 0, 1], ['at another size', 20, 3]] as const) {
      const on = paper(p, 32, 3100);
      const bits = noise(3, 32 * 32 * 4).map((v, i) => (i % 4 === 3 ? 0 : v));
      const mask = noise(4, 128);
      for (let i = 0; i < 32 * 32; i++) if (mask[i >> 3] & 0x80 >> (i & 7)) bits.fill(0, i * 4, i * 4 + 3);
      const colour = p.call('CreateDIBitmap', p.call('GetDC', 0), header(32, -32, 32), 4, bits, header(32, -32, 32), 0);
      const icon = p.space(20);
      p.put(icon, words(1, 0, 0));
      p.call('InterlockedExchange', icon + 12, p.call('CreateBitmap', 32, 32, 1, 1, mask));
      p.call('InterlockedExchange', icon + 16, colour);
      p.value('DrawIconEx', on.dc, 4, 2, p.call('CreateIconIndirect', icon), size, size, 0, 0, how);
      shown(p, on);
      done(p, on);
      p.end(`an icon drawn ${name}`);
    }
    // DirectDraw's surfaces in the computer's own memory, as a program for a window has them.
    const made = p.space(4);
    p.value('DirectDrawCreate', 0, made, 0);
    const draw = p.methods({ at: made }, 23);
    p.value(draw + 20 * 4, { at: made }, p.call('GetDesktopWindow'), 8);
    p.end('DirectDraw is there');
    const surface = (w: number, h: number): { at: There; of: number } => {
      const about = p.space(108);
      // DDSURFACEDESC: its height, width and capabilities, and dots of 32 bits.
      const v = new Array<number>(27).fill(0);
      [v[0], v[1], v[2], v[3]] = [108, 0x1007, h, w];
      [v[18], v[19], v[21], v[22], v[23], v[24], v[26]] = [32, 0x40, 32, 0xFF0000, 0xFF00, 0xFF, 0x840];
      p.put(about, words(...v));
      const at = p.space(4);
      p.value(draw + 6 * 4, { at: made }, about, at, 0);
      return { at: { at }, of: p.methods({ at }, 36) };
    };
    type Surface = ReturnType<typeof surface>;
    const locked = (s: Surface, what: (at: There, about: number) => void): void => {
      const about = p.space(108);
      p.put(about, words(108));
      p.value(s.of + 25 * 4, s.at, 0, about, 1, 0);
      what({ at: about + 36 }, about);
      p.value(s.of + 32 * 4, s.at, 0);
    };
    const [a, b] = [surface(WIDE, HIGH), surface(WIDE, HIGH)];
    p.end('surfaces');
    const bits = (seed: number): Uint8Array => noise(seed, WIDE * HIGH * 4).map((v, i, all) => (i % 4 === 3 ? 0 : all[Math.floor(i / 32) * 32 + i % 4]));
    locked(a, (at, about) => { p.copy(about + 4, 16); p.put(at, bits(21)); });
    p.end('a surface that is locked');
    const effects = (colour: number): Uint8Array => { const v = new Array<number>(25).fill(0); v[0] = 100; v[20] = colour; return words(...v); };
    const blits: [string, () => void][] = [
      ['filled', () => p.value(b.of + 5 * 4, b.at, 0, 0, 0, 0x1000400, effects(0x336699))],
      ['filled in part', () => p.value(b.of + 5 * 4, b.at, words(5, 6, 20, 25), 0, 0, 0x1000400, effects(0xFFEEDD))],
      ['copied', () => p.value(b.of + 5 * 4, b.at, words(3, 4, 23, 24), a.at, words(10, 8, 30, 28), 0x1000000, 0)],
      ['copied larger', () => p.value(b.of + 5 * 4, b.at, words(0, 0, 48, 32), a.at, words(10, 8, 22, 16), 0x1000000, 0)],
      ['copied without a colour', () => { p.value(a.of + 29 * 4, a.at, 8, bits(21).slice(0, 4).length ? joined(bits(21).slice(0, 4), bits(21).slice(0, 4)) : 0); p.value(b.of + 5 * 4, b.at, words(0, 0, 40, 30), a.at, words(0, 0, 40, 30), 0x1008000, 0); }],
      ['copied fast', () => p.value(b.of + 7 * 4, b.at, 7, 9, a.at, words(4, 4, 30, 20), 0x10)],
      ['copied fast without a colour', () => p.value(b.of + 7 * 4, b.at, 2, 1, a.at, words(0, 0, 30, 20), 0x11)],
      ['copied fast over its edge', () => p.value(b.of + 7 * 4, b.at, 40, 9, a.at, words(4, 4, 30, 20), 0x10)],
      ['copied from outside', () => p.value(b.of + 5 * 4, b.at, words(0, 0, 20, 20), a.at, words(40, 0, 60, 20), 0x1000000, 0)],
      ['drawn on by GDI', () => { const dc = p.space(4); p.value(b.of + 17 * 4, b.at, dc); p.call('SelectObject', { at: dc }, p.call('CreateSolidBrush', 0x1188FF)); p.value('PatBlt', { at: dc }, 10, 10, 9, 9, 0xF00021); p.value(b.of + 26 * 4, b.at, { at: dc }); }],
    ];
    blits.forEach(([name, blit], i) => {
      locked(b, (at) => p.put(at, bits(30 + i)));
      blit();
      locked(b, (at) => p.copy(at, WIDE * HIGH * 4));
      p.end(`a surface ${name}`);
    });
  },
};

const hooks: Sheet = {
  name: 'functions that Windows asks',
  make(p) {
    kind(p, 'plain', false);
    const asked = p.hook();
    const thread = p.call('GetCurrentThreadId');
    const hook = p.call('SetWindowsHookExA', 5, asked, 0, thread);
    // What it is asked about, without what later Windows asks for windows of its own.
    const about = (told: Uint8Array): Uint8Array => {
      const v = new Uint32Array(told.slice().buffer);
      return words(...Array.from({ length: Math.floor(v.length / 3) }, (_, i) => v[i * 3]).filter((x) => [0x10003, 0x10004, 0x10005, 0x10009].includes(x)));
    };
    p.messages(20);
    const top = window(p, 'plain', 'title', POPUP, 100, 80, 300, 200);
    p.end('what is asked about a window that is made', about);
    p.messages(20);
    p.call('ShowWindow', top, 5);
    // Later Windows makes windows of its own when one gets the keys.
    p.end('what is asked about a window that is shown', (t) => words(...new Uint32Array(about(t).buffer).filter((x) => x === 0x10005 || x === 0x10009)));
    p.messages(20);
    const child = window(p, 'BUTTON', 'press', CHILD | VISIBLE, 0, 0, 50, 20, top, 11);
    p.call('SetFocus', child);
    p.call('SetFocus', child);
    p.end('what is asked about a window that gets the keys', about);
    p.messages(20);
    p.call('DestroyWindow', child);
    p.end('what is asked about a window that ends', about);
    p.truth('GetFocus');
    p.differs(top, 'GetFocus');
    p.end('the keys after their window ended');
    p.value('UnhookWindowsHookEx', hook);
    p.value('UnhookWindowsHookEx', hook);
    p.end('a function that is asked no more');
    p.call('SetWindowsHookExA', 3, asked, 0, thread);
    p.messages(4);
    p.value('PostMessageA', top, 0x401, 5, 6);
    p.value('PeekMessageA', p.space(28), top, 0x401, 0x401, 0);
    p.value('PeekMessageA', p.space(28), top, 0x401, 0x401, 1);
    p.end('what is asked about a message', (t) => joined(...[0, 12, 24, 36].map((i) => t.slice(i, i + 8)), t.slice(48)));
  },
};

const languages: Sheet = {
  name: 'the language and its forms',
  make(p) {
    // Windows Server 2022 has other values than Windows XP for these: the long date, the names of the language, what its characters are, and what came later.
    const LATER = new Set([2, 0x20, 0x58, 0x59, 0x1001, 0x1006, 0x1007]);
    const ALL_OF_IT = [...Array.from({ length: 0x2A }, (_, i) => i + 1), ...Array.from({ length: 10 }, (_, i) => 0x50 + i), 0x5A, ...Array.from({ length: 0x14 }, (_, i) => 0x1001 + i)];
    for (const what of ALL_OF_IT.filter((w) => !LATER.has(w))) { p.value('GetLocaleInfoA', 0x409, what, p.tell(64), 64); p.end(`GetLocaleInfoA ${what}`); }
    p.value('GetLocaleInfoW', 0x409, 0x2A, p.tell(32), 16);
    p.value('GetLocaleInfoA', 0x409, 0x2A, 0, 0);
    p.value('GetLocaleInfoA', 0x409, 0x2A, p.space(4), 2);
    p.value('GetLastError');
    p.value('GetLocaleInfoA', 0x409, 0xFFFF, p.space(4), 2);
    p.value('GetLastError');
    p.end('GetLocaleInfo');
  },
};

const lists: Sheet = {
  name: 'lists of pictures',
  make(p) {
    // Two colours and black and white, so that the colours a screen can show do not matter.
    const dots = (seed: number, w: number, h: number): Uint8Array => { const c = chance(seed); return words(...Array.from({ length: w * h }, () => c.one([0, 0xFFFFFF, 0xFF0000, 0xFF00FF]))); };
    const strip = (seed: number, w: number, h: number): There => {
      const at = p.space(4);
      const b = p.call('CreateDIBSection', 0, header(w, -h, 32), 0, at, 0, 0);
      p.put({ at }, dots(seed, w, h));
      return b;
    };
    const list = p.call('ImageList_Create', 8, 6, 0x21, 2, 3);
    p.value('ImageList_GetImageCount', list);
    p.value('ImageList_AddMasked', list, strip(1, 24, 6), 0xFF00FF);
    p.value('ImageList_GetImageCount', list);
    p.value('ImageList_Add', list, strip(2, 16, 6), p.call('CreateBitmap', 16, 6, 1, 1, noise(4, 12)));
    p.value('ImageList_Add', list, strip(3, 8, 6), 0);
    p.value('ImageList_GetImageCount', list);
    p.value('ImageList_GetIconSize', list, p.tell(4), p.tell(4));
    p.value('ImageList_GetBkColor', list);
    p.end('a list of pictures');
    const show = (what: (dc: There) => void): void => {
      const on = paper(p, 32, 5);
      p.put(on.bits, words(...Array.from({ length: WIDE * HIGH }, (_, i) => (i % 5 ? 0xFF00 : 0xFFFF))));
      what(on.dc);
      shown(p, on);
      done(p, on);
    };
    for (let i = 0; i < 6; i++) { show((dc) => p.value('ImageList_Draw', list, i, dc, 3 + i, 4, 0)); p.end(`picture ${i} drawn as its colour behind says`); }
    for (const how of [1, 0x10]) { show((dc) => p.value('ImageList_Draw', list, 1, dc, 3, 4, how)); p.end(`a picture drawn in the way ${how}`); }
    show((dc) => p.value('ImageList_DrawEx', list, 1, dc, 3, 4, 5, 3, 0xFF, 0xFFFFFFFF, 0));
    show((dc) => p.value('ImageList_DrawEx', list, 3, dc, 3, 4, 0, 0, 0xFFFFFFFF, 0xFFFFFFFF, 0));
    p.end('ImageList_DrawEx');
    p.value('ImageList_SetBkColor', list, 0xFF0000);
    p.value('ImageList_GetBkColor', list);
    show((dc) => p.value('ImageList_Draw', list, 1, dc, 3, 4, 0));
    show((dc) => p.value('ImageList_Draw', list, 1, dc, 3, 4, 1));
    p.end('a colour behind the pictures');
    p.value('ImageList_SetBkColor', list, 0xFFFFFFFF);
    p.value('ImageList_Remove', list, 1);
    p.value('ImageList_GetImageCount', list);
    show((dc) => p.value('ImageList_Draw', list, 1, dc, 3, 4, 1));
    p.value('ImageList_Remove', list, 77);
    p.value('ImageList_Replace', list, 0, strip(9, 8, 6), 0);
    show((dc) => p.value('ImageList_Draw', list, 0, dc, 3, 4, 1));
    p.value('ImageList_Draw', list, 77, p.call('GetDC', 0), 0, 0, 0);
    p.value('ImageList_Remove', list, 0xFFFFFFFF);
    p.value('ImageList_GetImageCount', list);
    p.value('ImageList_Destroy', list);
    p.end('pictures taken out and changed');
  },
};

const more: Sheet = {
  name: 'more of files, texts and lines',
  make(p) {
    const write = (name: string, bytes: Uint8Array): void => { const f = p.call('CreateFileA', name, 0x40000000, 0, 0, 2, 0x80, 0); p.call('WriteFile', f, bytes, bytes.length, p.space(4), 0); p.call('CloseHandle', f); };
    const text = (t: string): Uint8Array => Uint8Array.from(t, (c) => c.charCodeAt(0));
    const part = (id: string, ...inside: Uint8Array[]): Uint8Array => { const all = joined(...inside); return joined(text(id), words(all.length), all, new Uint8Array(all.length % 2)); };
    write('a.wav', part('RIFF', text('WAVE'), part('fmt ', halves(1, 1), words(8000, 8000), halves(1, 8)), part('note', text('odd')), part('data', noise(6, 100))));
    const m = p.call('mmioOpenA', 'a.wav', 0, 0);
    p.truth('mmioOpenA', 'none.wav', 0, 0);
    const riff = p.tell(20);
    p.value('mmioDescend', m, riff, 0, 0);
    p.value('mmioSeek', m, 0, 1);
    p.value('mmioSeek', m, 0, 0);
    const again = p.tell(20); p.put(again + 8, text('WAVE')); p.value('mmioDescend', m, again, 0, 0x20); p.value('mmioSeek', m, 0, 1);
    p.end('a RIFF file opened with mmio functions');
    const fmt = p.tell(20);
    p.put(fmt, text('fmt ')); p.value('mmioDescend', m, fmt, riff, 0x10); p.value('mmioRead', m, p.tell(16), 16); p.value('mmioAscend', m, fmt, 0); p.value('mmioSeek', m, 0, 1);
    const inner = p.tell(20); p.put(inner, text('data')); p.value('mmioDescend', m, inner, riff, 0x10); p.value('mmioRead', m, p.tell(100), 200); p.value('mmioSeek', m, 0, 2);
    p.end('the parts of a RIFF file');
    const last = p.tell(20); p.put(last, text('none')); p.value('mmioSeek', m, 12, 0); p.value('mmioDescend', m, last, riff, 0x10); p.value('mmioSeek', m, 0, 1);
    const none = p.tell(20); p.put(none + 8, text('AVI ')); p.value('mmioSeek', m, 0, 0); p.value('mmioDescend', m, none, 0, 0x20); p.value('mmioSeek', m, 0, 1);
    p.end('parts that a RIFF file does not have');
    p.value('mmioStringToFOURCCA', 'abcd', 0); p.value('mmioClose', m, 0);
    p.end('mmioStringToFOURCC and mmioClose');
    for (const n of ['one.txt', 'two.txt', 'three.txt']) write(n, text(n));
    const here = p.space(260); p.call('GetCurrentDirectoryA', 260, here);
    const from = p.text('one.txt\0two.txt\0'), into = p.text('four.txt\0');
    const ask = (what: number, a: number, b: number): void => { p.value('SHFileOperationA', joined(words(0, what, a, b), halves(0x614), new Uint8Array(12))); };
    ask(1, p.text('three.txt\0'), into); p.value('GetFileAttributesA', 'three.txt'); p.value('GetFileAttributesA', 'four.txt'); ask(2, into, p.text('five.txt\0')); p.value('GetFileAttributesA', 'five.txt'); ask(3, from, 0); p.value('GetFileAttributesA', 'one.txt'); p.value('GetFileAttributesA', 'two.txt');
    p.end('SHFileOperationA');
    kind(p, 'plain', false);
    const top = window(p, 'plain', 'title', POPUP, 100, 80, 300, 200);
    const edit = window(p, 'EDIT', '', CHILD | 0x44, 0, 0, 200, 100, top, 21);
    const say = (message: number, a: Argument = 0, b: Argument = 0): There => p.value('SendMessageA', edit, message, a, b);
    say(0xC, 0, 'one\r\ntwo three\r\n\r\nlast'); say(0xBA);
    for (const i of [0, 1, 2, 3, 9]) { say(0xBB, i); const at = p.tell(16); p.put(at, halves(12)); say(0xC4, i, at); }
    for (const i of [0, 3, 4, 5, 14, 16, 18, 22, 99]) { say(0xC1, i); say(0xC9, i); }
    say(0xB1, 6, 8); say(0xC9, 0xFFFFFFFF); say(0xBB, 0xFFFFFFFF); say(0xC1, 0xFFFFFFFF);
    p.end('the lines of a box to write in');
    for (const [style, width] of [[0, 1], [0x10200, 1], [0x10000, 3], [0x12200, 5], [0x11100, 5]]) {
      const on = paper(p, 32, 8);
      p.put(on.bits, new Uint8Array(on.size));
      p.call('SelectObject', on.dc, p.call('ExtCreatePen', style, width, words(0, 0x33CC66, 0), 0, 0));
      p.value('MoveToEx', on.dc, 6, 8, 0); p.value('PolylineTo', on.dc, words(30, 8, 30, 22), 2); p.value('GetCurrentPositionEx', on.dc, p.tell(8)); p.value('GetDCOrgEx', on.dc, p.tell(8));
      shown(p, on); done(p, on);
      p.end(`lines of a pen of the style ${style} and the width ${width}`);
    }
  },
};

export const SHEETS: Sheet[] = [
  ...[1, 2, 3, 4].map(drawing), ...[1, 2, 3, 4].map(copying), regions, places, palettes, texts, files, memory, windows, messages, controls, pictures, hooks, languages, lists, more, ...LIBRARY, MODELS, ...JAPANESE, ...SOUND,
];
export function program(sheet: Sheet, libraries: Map<string, string>): Program {
  const p = new Program(libraries);
  sheet.make(p);
  return p;
}
