// What UGM asks both of Microsoft's Windows and of its own description of Windows about Direct3D 7 (ddraw.dll): mostly the pictures of
// windows-d3d-cases.ts, drawn by the calls of this version on a surface of DirectDraw; and what this version alone has.

import { A1R5G5B5, A4R4G4B4, A8, A8L8, A8R8G8B8, D16, D24S8, Drawing, FORMS, FRAGMENTS, L8, LIGHTS, LINES, LIT, OVER, R5G6B5, SHAPES, SIDE, STRIP, TEX1, TEXTURES, TRIANGLES, TS, WORLD, X1R5G5B5, X4R4G4B4,
  X8R8G8B8, XYZ, DIFFUSE, colour, corners, cornersOf, f, mapped, pictures, reals, some, spot, type Draw } from './windows-d3d-cases.ts';
import { joined, noise, words, type Argument, type Program, type Sheet, type There } from './windows-program.ts';

const DDRAW7 = words(0x15E65EC0, 0x11D23B9C, 0x60002FB9, 0x5BEA9797);
const DIRECT3D_7 = words(0xF5049E77, 0x11D24861, 0xA00007A4, 0xA82906C9);
const CARD = words(0x84E63DE0, 0x11CF46AA, 0x00006F81, 0x6E1520C0);

// The forms of dots as a DDPIXELFORMAT tells them: flags, bits, and the bits of red, green, blue and alpha.
const TOLD: Record<number, number[]> = {
  [A8R8G8B8]: [0x41, 32, 0xFF0000, 0xFF00, 0xFF, 0xFF000000], [X8R8G8B8]: [0x40, 32, 0xFF0000, 0xFF00, 0xFF, 0], [R5G6B5]: [0x40, 16, 0xF800, 0x7E0, 0x1F, 0],
  [X1R5G5B5]: [0x40, 16, 0x7C00, 0x3E0, 0x1F, 0], [A1R5G5B5]: [0x41, 16, 0x7C00, 0x3E0, 0x1F, 0x8000], [A4R4G4B4]: [0x41, 16, 0xF00, 0xF0, 0xF, 0xF000],
  [X4R4G4B4]: [0x40, 16, 0xF00, 0xF0, 0xF, 0], [A8]: [2, 8, 0, 0, 0, 0xFF], [L8]: [0x20000, 8, 0xFF, 0, 0, 0], [A8L8]: [0x20001, 16, 0xFF, 0, 0, 0xFF00],
  [D16]: [0x400, 16, 0, 0xFFFF, 0, 0], [D24S8]: [0x4400, 32, 8, 0xFFFFFF00, 0xFF, 0], 41: [0x60, 8, 0, 0, 0, 0],
};
const formOf = (form: number): Uint8Array => { const [flags, ...rest] = TOLD[form] ?? [4, 0, 0, 0, 0, 0]; return words(32, flags, form > 255 ? form : 0, ...rest); };
const TEXTURE = 0x1000;

export class On7 extends Drawing {
  readonly kind = 'D7Device';
  readonly ddraw: There;
  readonly direct3d: There;
  readonly device: There;
  readonly window: There;
  readonly target: There;
  readonly depths: There;
  readonly made: There;
  constructor(p: Program, form = X8R8G8B8) {
    super(p);
    this.ddraw = { at: p.space(4) };
    this.direct3d = { at: p.space(4) };
    this.device = { at: p.space(4) };
    p.call('DirectDrawCreateEx', 0, this.ddraw.at, DDRAW7, 0);
    this.window = p.call('CreateWindowExA', 0, 'STATIC', 'UGM', 0x90000000, 0, 0, 64, 64, 0, 0, 0, 0);
    this.of('DDraw', this.ddraw, 'SetCooperativeLevel', this.window, 8);
    p.call(p.methods(this.ddraw, 3), this.ddraw, DIRECT3D_7, this.direct3d.at);
    this.target = this.surface(SIDE, SIDE, form, 0x2040);
    this.depths = this.surface(SIDE, SIDE, D24S8, 0x20000);
    this.of('Surface', this.target, 'AddAttachedSurface', this.depths);
    this.made = this.of('D7', this.direct3d, 'CreateDevice', CARD, this.target, this.device.at);
    this.do('SetViewport', words(0, 0, SIDE, SIDE, 0, f(1)));
  }
  description(w: number, h: number, form: number, caps: number, levels = 0, caps2 = 0): Uint8Array {
    if (caps === 0x200) return joined(words(124, 1), new Uint8Array(96), words(caps, 0, 0, 0, 0)); // the screen
    return joined(words(124, 0x1007 | (levels ? 0x20000 : 0), h, w, 0, 0, levels, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0), formOf(form), words(caps, caps2, 0, 0, 0));
  }
  surface(w: number, h: number, form: number, caps: number, levels = 0, caps2 = 0): There {
    const at = this.p.space(4);
    this.of('DDraw', this.ddraw, 'CreateSurface', this.description(w, h, form, caps, levels, caps2), at, 0);
    return { at };
  }
  // The levels of a texture after its first.
  smaller(level: There): There {
    const at = this.p.space(4);
    this.of('Surface', level, 'GetAttachedSurface', words(0x401000, 0, 0, 0), at);
    return { at };
  }
  texture(w: number, h: number, levels: number, form: number, dots: (level: number) => Uint8Array): There {
    const first = this.surface(w, h, form, TEXTURE | (levels > 1 ? 0x400008 : 0), levels > 1 ? levels : 0, 0x10);
    let level = first;
    for (let l = 0; l < levels; l++) {
      if (l > 0) { const next = this.smaller(level); if (l > 1) this.release(level); level = next; }
      this.fill(level, dots(l), form > 255 ? 1 : Math.max(1, h >> l));
    }
    if (levels > 1) this.release(level);
    return first;
  }
  // The rows of a surface, one after another in `dots`, whatever room Windows leaves between them.
  fill(surface: There, dots: Uint8Array, rows: number): void {
    const told = this.p.space(124);
    const row = dots.length / rows;
    this.p.put(told, words(124));
    this.of('Surface', surface, 'Lock', 0, told, 1, 0);
    for (let y = 0; y < rows; y++) {
      this.p.call('RtlMoveMemory', { at: told + 36 }, dots.slice(y * row, (y + 1) * row), row);
      this.p.call('InterlockedExchangeAdd', told + 36, { at: told + 16 });
    }
    this.of('Surface', surface, 'Unlock', 0);
  }
  // This version has another number for the matrix of the world.
  override matrix(which: number, ...m: number[]): void { super.matrix(which === WORLD ? 1 : which, ...m); }
  // This version counts the ways of its smaller levels from 1.
  override stage(n: number, ...states: [keyof typeof TS, number][]): void { super.stage(n, ...states.map(([name, v]): [keyof typeof TS, number] => [name, name === 'MIPFILTER' ? v + 1 : v])); }
  draw(form: number, kind: number, n: number, dots: Uint8Array): void { this.tell('DrawPrimitive', kind, form, dots, cornersOf(kind, n), 0); }
  shown(): void {
    const [image, told] = [this.surface(SIDE, SIDE, X8R8G8B8, 0x840), this.p.space(124)];
    this.of('Surface', image, 'Blt', 0, this.target, 0, 0x1000000, 0);
    this.p.put(told, words(124));
    this.of('Surface', image, 'Lock', 0, told, 0x11, 0);
    this.p.copy({ at: told + 36 }, SIDE * SIDE * 4, 'dots');
    this.of('Surface', image, 'Unlock', 0);
    this.release(image);
  }
  finish(): void {
    for (const it of [this.device, this.direct3d, this.depths, this.target, this.ddraw]) this.release(it);
    this.p.call('DestroyWindow', this.window);
  }
}

const only = (ways: Record<string, Draw>, ...without: string[]): Record<string, Draw> => Object.fromEntries(Object.entries(ways).filter(([name]) => !without.includes(name)));
const seven = (name: string, seed: number, n: number, ways: Record<string, Draw>): Sheet => pictures(`Direct3D 7: ${name}`, seed, n, ways, (p) => new On7(p));
const upright = (x: number, y: number, side: number, light = 0xFFFFFFFF, most = 1): Uint8Array =>
  corners(4, (i) => joined(reals(x + (i & 1) * side, y + (i >> 1) * side, 0, 1), words(light), reals((i & 1) * most, (i >> 1) * most)));
type Draw7 = (on: On7, c: Parameters<Draw>[1]) => void;
const own = (ways: Record<string, Draw7>): Record<string, Draw> => ways as Record<string, Draw>;

const surfaces = seven('surfaces', 8, 3, own({
  'a colour that is left out': (on, c) => {
    const [w, form] = c.one([[4, X8R8G8B8], [2, R5G6B5], [4, A8R8G8B8]] as const);
    const picked = Array.from({ length: 256 }, () => c.below(3));
    const t = on.texture(16, 16, 1, form, () => joined(...picked.map((i) => noise(i, w))));
    const key = new DataView(noise(1, w).buffer);
    const v = w === 4 ? key.getUint32(0, true) & (form === X8R8G8B8 ? 0xFFFFFF : 0xFFFFFFFF) : key.getUint16(0, true);
    on.tells('Surface', t, 'SetColorKey', 8, words(v, v));
    on.do('SetTexture', 0, t);
    on.draw(LIT | TEX1, STRIP, 2, upright(2, 2, 20));
    on.tell('SetRenderState', 41, 1);
    on.draw(LIT | TEX1, STRIP, 2, upright(24, 24, 20));
  },
  'dots that are copied between what is drawn': (on, c) => {
    on.set(['CULLMODE', 1]);
    const t = on.texture(16, 16, 1, X8R8G8B8, () => noise(c.below(1000), 1024));
    on.draw(LIT, TRIANGLES, 2, some(c, 2));
    on.tells('Surface', on.target, 'Blt', words(5, 6, 21, 22), t, 0, 0x1000000, 0);
    on.draw(LIT, TRIANGLES, 1, some(c, 1));
    on.tells('Surface', on.target, 'Blt', words(30, 3, 40, 40), 0, 0, 0x1000400, joined(words(100), new Uint8Array(76), words(0x4080C0), new Uint8Array(16)));
    on.draw(LIT, TRIANGLES, 1, some(c, 1));
  },
  'depths that are filled': (on, c) => {
    on.set(['CULLMODE', 1]);
    on.tells('Surface', on.depths, 'Blt', words(8, 8, 40, 30), 0, 0, 0x3000000, joined(words(100), new Uint8Array(76), words(0x40000000), new Uint8Array(16)));
    on.draw(LIT, TRIANGLES, 3, some(c, 3, () => 0.5));
  },
  'textures that are loaded': (on, c) => {
    const from = on.surface(16, 16, X8R8G8B8, TEXTURE | 0x400808, 5);
    const to = on.surface(16, 16, X8R8G8B8, TEXTURE | 0x404008, 5);
    let level = from;
    for (let l = 0; l < 5; l++) { on.fill(level, noise(c.below(1000), (16 >> l) ** 2 * 4), 16 >> l); if (l < 4) level = on.smaller(level); }
    on.tell('Load', to, 0, from, 0, 0);
    on.do('SetTexture', 0, to);
    on.stage(0, ['MIPFILTER', 1]);
    on.draw(LIT | TEX1, STRIP, 2, upright(1, 1, 32, 0xFFFFFFFF, 2));
    on.draw(LIT | TEX1, STRIP, 2, upright(36, 1, 8));
    on.draw(LIT | TEX1, STRIP, 2, upright(36, 20, 4));
  },
  'a texture that is drawn on': (on, c) => {
    const t = on.surface(32, 32, c.one([X8R8G8B8, R5G6B5]), TEXTURE | 0x2000);
    on.tell('SetRenderTarget', t, 0);
    on.tell('GetViewport', on.p.tell(24));
    on.do('SetViewport', words(0, 0, 32, 32, 0, f(1)));
    on.do('Clear', 0, 0, 1, colour(c), f(1), 0);
    on.set(['CULLMODE', 1], ['ZENABLE', 0]);
    on.draw(LIT, TRIANGLES, 3, some(c, 3));
    on.do('SetRenderTarget', on.target, 0);
    on.do('SetViewport', words(0, 0, SIDE, SIDE, 0, f(1)));
    on.do('SetTexture', 0, t);
    on.draw(LIT | TEX1, STRIP, 2, upright(8, 8, 32));
  },
  'corners by their numbers': (on, c) => {
    on.set(['CULLMODE', 1]);
    const bytes = corners(8, () => joined(spot(c), words(colour(c))));
    const numbers = (n: number): Uint8Array => new Uint8Array(Uint16Array.from({ length: n }, () => c.below(8)).buffer);
    on.tell('DrawIndexedPrimitive', TRIANGLES, LIT, bytes, 8, numbers(9), 9, 0);
    const [kept, room] = [on.p.space(4), on.p.space(4)];
    on.tells('D7', on.direct3d, 'CreateVertexBuffer', words(16, 0, LIT, 8), kept, 0);
    on.tells('D7Corners', { at: kept }, 'Lock', 0x801, room, 0);
    on.p.put({ at: room }, bytes);
    on.tells('D7Corners', { at: kept }, 'Unlock');
    on.tell('DrawIndexedPrimitiveVB', TRIANGLES, { at: kept }, 1, 6, new Uint8Array(Uint16Array.from({ length: 3 }, () => c.below(6)).buffer), 3, 0);
    on.tell('DrawPrimitiveVB', LINES, { at: kept }, 2, 4, 0);
    on.release({ at: kept });
  },
  'corners whose parts lie apart': (on, c) => {
    on.set(['CULLMODE', 1]);
    const n = 6;
    const [places, colours, spots] = [joined(...Array.from({ length: n }, () => joined(reals(c.from(-20, 20) / 16, c.from(-20, 20) / 16, 0.5), new Uint8Array(4)))), joined(...Array.from({ length: n }, () => words(colour(c)))), joined(...Array.from({ length: n }, () => mapped(c)))];
    const at = on.p.space(96);
    on.do('SetTexture', 0, on.texture(8, 8, 1, X8R8G8B8, () => noise(c.below(1000), 256)));
    on.set(['LIGHTING', 0]);
    on.p.put(at, words(on.p.data(places), 16, 0, 0, on.p.data(colours), 4, 0, 0, on.p.data(spots), 8));
    on.tell('DrawPrimitiveStrided', TRIANGLES, XYZ | DIFFUSE | TEX1, at, n, 0);
    on.tell('DrawPrimitiveStrided', TRIANGLES, LIT | TEX1, at, n, 0);
  },
}));

const kept: Sheet = {
  name: 'Direct3D 7: what a program is told',
  make(p) {
    const on = new On7(p);
    p.copy(on.made.at, 4);
    p.end('a device is made');
    const states = [4, 7, 8, 9, 14, 15, 16, 19, 20, 22, 23, 24, 25, 27, 28, 29, 34, 35, 36, 37, 38, 47, 48, 52, 53, 54, 55, 56, 57, 58, 59, 60, 128, 136, 137, 139, 140, 141, 142, 143, 145, 146, 147, 148, 151, 152];
    for (const s of states) on.tell('GetRenderState', s, p.tell(4));
    p.end('the states that a new device has');
    for (const n of [0, 1, 7]) for (const s of [1, 2, 3, 4, 5, 6, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 24]) on.tell('GetTextureStageState', n, s, p.tell(4));
    p.end('the states that its stages have');
    on.do('SetTextureStageState', 0, 12, 3); for (const s of [12, 13, 14]) on.tell('GetTextureStageState', 0, s, p.tell(4));
    on.do('SetTextureStageState', 0, 14, 2); for (const s of [12, 13, 14]) on.tell('GetTextureStageState', 0, s, p.tell(4));
    p.end('one state for both directions');
    on.tell('GetViewport', p.tell(24)); on.tell('GetMaterial', p.tell(68));
    for (const m of [1, 2, 3, 16]) on.tell('GetTransform', m, p.tell(64));
    on.tell('GetLightEnable', 0, p.space(4)); on.tell('LightEnable', 3, 1); on.tell('GetLight', 3, p.tell(104)); on.tell('GetLight', 1, p.space(104));
    p.end('the rest of what it has');
    on.do('SetTransform', 1, reals(1, 2, 3, 4, 5, 6, 7, 8, 9, 1, 2, 3, 4, 5, 6, 7)); on.tell('MultiplyTransform', 1, reals(2, 0, 0, 1, 0, 1, 0, 0, 0, 3, 1, 0, 0, 0, 0, 1)); on.tell('GetTransform', 1, p.tell(64));
    p.end('a matrix times another');
    const [first, second, same] = [on.surface(16, 8, R5G6B5, TEXTURE | 0x400008, 0, 0x10), p.space(4), p.space(4)];
    const told = p.space(124);
    const describe = (s: Argument & There): void => { p.put(told, words(124)); on.tells('Surface', s, 'GetSurfaceDesc', told); p.copy(told + 4, 12); p.copy(told + 24, 4); p.copy(told + 72, 36); };
    describe(first); describe(on.smaller(first)); describe(on.depths); describe(on.target);
    p.end('surfaces described');
    on.tells('Surface', on.target, 'GetAttachedSurface', words(0x20000, 0, 0, 0), second); p.differs(on.depths, 'InterlockedExchangeAdd', second, 0); p.copy(on.release({ at: second }).at, 4);
    on.tell('SetTexture', 0, first); on.tell('GetTexture', 0, same); p.differs(first, 'InterlockedExchangeAdd', same, 0); p.copy(on.release({ at: same }).at, 4);
    on.tell('GetTexture', 1, p.tell(4)); on.tell('GetRenderTarget', same); p.differs(on.target, 'InterlockedExchangeAdd', same, 0); p.copy(on.release({ at: same }).at, 4);
    p.end('surfaces that a device has');
    on.tell('BeginScene'); on.tell('BeginScene'); on.tell('EndScene'); on.tell('EndScene'); on.tell('SetTexture', 9, 0); on.tell('DrawPrimitive', TRIANGLES, LIT, new Uint8Array(20), 0, 0);
    p.end('mistakes');
    on.finish();
  },
};

const forms: Sheet = {
  name: 'Direct3D 7: forms of texels',
  make(p) {
    for (const [i, [form, size]] of FORMS.entries()) {
      const on = new On7(p);
      on.wipe(0x203040);
      on.do('BeginScene');
      on.stage(0, ['COLOROP', 2]);
      on.set(...OVER);
      on.do('SetTexture', 0, on.texture(16, 16, 1, form, () => noise(i, 256 * size)));
      on.draw(LIT | TEX1, STRIP, 2, upright(4, 4, 32));
      on.do('EndScene');
      on.shown();
      on.finish();
      p.end(`texels of form ${form}`);
    }
  },
};

export const DIRECT3D7: Sheet[] = [
  seven('shapes', 5, 2, only(SHAPES, 'triangles from numbered corners')),
  seven('what becomes of a dot', 6, 2, only(FRAGMENTS, 'operations of blending', 'some of the colours')),
  seven('textures', 7, 2, only(TEXTURES, 'operations of a stage')),
  seven('light', 9, 3, LIGHTS),
  surfaces, forms, kept,
];
