// What UGM asks both of Microsoft's Windows and of its own description of Windows about Direct3D 8 (d3d8.dll): programs made by
// windows-program.ts, as windows-gl-cases.ts has them for OpenGL. On a computer without a graphics card, as GitHub's is, Windows draws
// with a renderer of its own (WARP). The programs draw on the picture of a device, which they copy to the computer's memory and read.

import { chance, joined, noise, words, type Argument, type Chance, type Program, type Sheet, type There } from './windows-program.ts';

export const f = (v: number): number => new Uint32Array(Float32Array.of(v).buffer)[0];
export const reals = (...v: number[]): Uint8Array => new Uint8Array(Float32Array.from(v).buffer);

// The render states, the states of a stage of textures, and the forms of dots and corners, by the names of d3d8types.h.
export const RS = {
  ZENABLE: 7, FILLMODE: 8, SHADEMODE: 9, LINEPATTERN: 10, ZWRITEENABLE: 14, ALPHATESTENABLE: 15, LASTPIXEL: 16, SRCBLEND: 19, DESTBLEND: 20, CULLMODE: 22, ZFUNC: 23, ALPHAREF: 24, ALPHAFUNC: 25,
  DITHERENABLE: 26, ALPHABLENDENABLE: 27, FOGENABLE: 28, SPECULARENABLE: 29, FOGCOLOR: 34, FOGTABLEMODE: 35, FOGSTART: 36, FOGEND: 37, FOGDENSITY: 38, ZBIAS: 47, RANGEFOGENABLE: 48, STENCILENABLE: 52,
  STENCILFAIL: 53, STENCILZFAIL: 54, STENCILPASS: 55, STENCILFUNC: 56, STENCILREF: 57, STENCILMASK: 58, STENCILWRITEMASK: 59, TEXTUREFACTOR: 60, CLIPPING: 136, LIGHTING: 137, AMBIENT: 139, FOGVERTEXMODE: 140,
  COLORVERTEX: 141, LOCALVIEWER: 142, NORMALIZENORMALS: 143, DIFFUSESOURCE: 145, SPECULARSOURCE: 146, AMBIENTSOURCE: 147, EMISSIVESOURCE: 148, CLIPPLANEENABLE: 152, COLORWRITEENABLE: 168, BLENDOP: 171,
} as const;
export const TS = {
  COLOROP: 1, COLORARG1: 2, COLORARG2: 3, ALPHAOP: 4, ALPHAARG1: 5, ALPHAARG2: 6, TEXCOORDINDEX: 11, ADDRESSU: 13, ADDRESSV: 14, BORDERCOLOR: 15, MAGFILTER: 16, MINFILTER: 17, MIPFILTER: 18, MIPMAPLODBIAS: 19,
  MAXMIPLEVEL: 20, TEXTURETRANSFORMFLAGS: 24, COLORARG0: 26, ALPHAARG0: 27, RESULTARG: 28,
} as const;
export const [A8R8G8B8, X8R8G8B8, R5G6B5, X1R5G5B5, A1R5G5B5, A4R4G4B4, R3G3B2, A8, A8R3G3B2, X4R4G4B4, L8, A8L8, A4L4, D24S8, D16] = [21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 50, 51, 52, 75, 80];
export const [POINTS, LINES, LINE_STRIP, TRIANGLES, STRIP, FAN] = [1, 2, 3, 4, 5, 6];
export const [XYZ, XYZRHW, NORMAL, DIFFUSE, SPECULAR, TEX1, TEX2] = [2, 4, 0x10, 0x40, 0x80, 0x100, 0x200];
export const [VIEW, PROJECTION, TEXTURE0, WORLD] = [2, 3, 16, 256];
const MANAGED = 1;

export const SIDE = 48;
// A program with a device of a version of Direct3D and a picture that it draws on.
export abstract class Drawing {
  readonly p: Program;
  abstract readonly device: There;
  abstract readonly kind: string;                          // the name that api.ugm has for the device
  private readonly methods = new Map<string, number>();
  constructor(p: Program) { this.p = p; }
  // A call of a method of an object of a kind that api.ugm names.
  of(kind: string, object: There, name: string, ...args: Argument[]): There { return this.p.call(this.method(kind, object, name), object, ...args); }
  tells(kind: string, object: There, name: string, ...args: Argument[]): There { return this.p.value(this.method(kind, object, name), object, ...args); }
  private method(kind: string, object: There, name: string): number {
    const key = `${kind} ${object.at}`;
    if (!this.methods.has(key)) this.methods.set(key, this.p.methods(object, this.p.methodsOf(kind)));
    return this.methods.get(key)! + 4 * this.p.placeOf(`${kind}_${name}`);
  }
  do(name: string, ...args: Argument[]): There { return this.of(this.kind, this.device, name, ...args); }
  tell(name: string, ...args: Argument[]): There { return this.tells(this.kind, this.device, name, ...args); }
  set(...states: [keyof typeof RS, number][]): void { for (const [name, v] of states) this.do('SetRenderState', RS[name], v); }
  stage(n: number, ...states: [keyof typeof TS, number][]): void { for (const [name, v] of states) this.do('SetTextureStageState', n, TS[name], v); }
  wipe(colour: number, z = 1, stencil = 0): void { this.do('Clear', 0, 0, 7, colour, f(z), stencil); }
  matrix(which: number, ...m: number[]): void { this.do('SetTransform', which, reals(...m)); }
  release(object: There): There { return this.p.call(this.p.methods(object, 3) + 8, object); }
  // n figures of a kind, from corners of a form.
  abstract draw(form: number, kind: number, n: number, corners: Uint8Array): void;
  abstract texture(w: number, h: number, levels: number, form: number, dots: (level: number) => Uint8Array): There;
  abstract shown(): void;                                  // tells every dot of the picture
  abstract finish(): void;
}
export const cornersOf = (kind: number, n: number): number => [0, n, 2 * n, n + 1, 3 * n, n + 2, n + 2][kind];

export class On extends Drawing {
  readonly kind = 'D3Device';
  readonly direct3d: There;
  readonly device: There;
  readonly window: There;
  readonly made: There;
  constructor(p: Program) {
    super(p);
    this.direct3d = p.call('Direct3DCreate8', 220);
    this.window = p.call('CreateWindowExA', 0, 'STATIC', 'UGM', 0x90000000, 0, 0, 64, 64, 0, 0, 0, 0);
    const at = p.space(4);
    this.made = this.of('D3', this.direct3d, 'CreateDevice', 0, 1, this.window, 0x20, words(SIDE, SIDE, X8R8G8B8, 1, 0, 1, 0, 1, 1, D24S8, 0, 0, 0), at);
    this.device = { at };
  }
  draw(form: number, kind: number, n: number, corners: Uint8Array): void {
    this.do('SetVertexShader', form);
    this.tell('DrawPrimitiveUP', kind, n, corners, corners.length / cornersOf(kind, n));
  }
  texture(w: number, h: number, levels: number, form: number, dots: (level: number) => Uint8Array): There {
    const at = this.p.space(4);
    this.do('CreateTexture', w, h, levels, 0, form, MANAGED, at);
    for (let l = 0; l < levels; l++) this.fill({ at }, l, dots(l), form > 255 ? h / 4 : Math.max(1, h >> l));
    return { at };
  }
  // The rows of a level, one after another in `dots`, whatever room Windows leaves between them.
  private fill(texture: There, level: number, dots: Uint8Array, rows: number): void {
    const locked = this.p.space(8);
    const row = dots.length / rows;
    this.of('D3Texture', texture, 'LockRect', level, locked, 0, 0);
    for (let y = 0; y < rows; y++) {
      this.p.call('RtlMoveMemory', { at: locked + 4 }, dots.slice(y * row, (y + 1) * row), row);
      this.p.call('InterlockedExchangeAdd', locked + 4, { at: locked });
    }
    this.of('D3Texture', texture, 'UnlockRect', level);
  }
  shown(): void {
    const [target, image, locked] = [this.p.space(4), this.p.space(4), this.p.space(8)];
    this.do('GetRenderTarget', target);
    this.do('CreateImageSurface', SIDE, SIDE, X8R8G8B8, image);
    this.tell('CopyRects', { at: target }, 0, 0, { at: image }, 0);
    this.of('D3Surface', { at: image }, 'LockRect', locked, 0, 0x10);
    this.p.copy({ at: locked + 4 }, SIDE * SIDE * 4, 'dots');
    this.of('D3Surface', { at: image }, 'UnlockRect');
    this.release({ at: image });
    this.release({ at: target });
  }
  finish(): void {
    this.release(this.device);
    this.release(this.direct3d);
    this.p.call('DestroyWindow', this.window);
  }
}

// Numbers at random: multiples of 1/16 for places.
const place = (c: Chance, most = SIDE): number => c.from(-4 * 16, (most + 4) * 16) / 16;
const byte = (c: Chance): number => c.one([0, 255, c.below(256)]);
export const colour = (c: Chance): number => ((byte(c) << 24) | (byte(c) << 16) | (byte(c) << 8) | byte(c)) >>> 0;
export const corners = (n: number, corner: (i: number) => Uint8Array): Uint8Array => joined(...Array.from({ length: n }, (_, i) => corner(i)));
export const spot = (c: Chance, z = 0): Uint8Array => reals(place(c), place(c), z, 1);
// Places at which no point lies between two dots; and whole ones, which programs mostly use.
const aside = (c: Chance): Uint8Array => reals(place(c) + 1 / 32, place(c) + 1 / 64, 0, 1);
const whole = (c: Chance): Uint8Array => reals(c.below(SIDE), c.below(SIDE), 0, 1);
// The two ends of a line in the picture, which nowhere goes between two dots.
const ends = (c: Chance, part: () => number): Uint8Array[] => {
  const [x, y, along, by] = [c.from(4, 43) + part(), c.from(4, 43) + part(), 2 * c.below(20) + 1, c.below(20)];
  const [w, h] = c.one([[along, Math.min(by, along)], [Math.min(by, along), along]]);
  return [reals(x, y, 0, 1), reals(x < 24 ? x + w : x - w, y < 24 ? y + h : y - h, 0, 1)];
};
export const LIT = XYZRHW | DIFFUSE;

export type Draw = (on: Drawing, c: Chance) => void;
export const pictures = (name: string, seed: number, n: number, ways: Record<string, Draw>, begin: (p: Program) => Drawing = (p) => new On(p)): Sheet => ({
  name,
  make(p) {
    Object.entries(ways).forEach(([what, draw], w) => {
      for (let i = 0; i < n; i++) {
        const on = begin(p);
        on.wipe(0x203040);
        on.do('BeginScene');
        draw(on, chance(seed * 10000 + w * 100 + i));
        on.do('EndScene');
        on.shown();
        on.finish();
        p.end(`${what} ${i + 1}`);
      }
    });
  },
});

export const SHAPES: Record<string, Draw> = {
  'triangles of one colour': (on, c) => { on.set(['SHADEMODE', 1], ['CULLMODE', 1]); on.draw(LIT, TRIANGLES, 3, corners(9, () => joined(spot(c), words(colour(c))))); },
  'a triangle whose corners have colours': (on, c) => { on.set(['CULLMODE', 1]); on.draw(LIT, TRIANGLES, 1, corners(3, () => joined(spot(c), words(colour(c))))); },
  'a strip': (on, c) => { on.set(['SHADEMODE', c.from(1, 2)], ['CULLMODE', c.from(1, 3)]); on.draw(LIT, STRIP, 4, corners(6, () => joined(spot(c), words(colour(c))))); },
  'a fan': (on, c) => { on.set(['SHADEMODE', c.from(1, 2)], ['CULLMODE', c.from(1, 3)]); on.draw(LIT, FAN, 4, corners(6, () => joined(spot(c), words(colour(c))))); },
  'an upright rectangle': (on, c) => { const [x, y, w, h] = [c.below(200) / 8, c.below(200) / 8, c.below(200) / 8, c.below(200) / 8]; on.draw(LIT, STRIP, 2, corners(4, (i) => joined(reals(x + (i & 1) * w, y + (i >> 1) * h, 0, 1), words(colour(c))))); },
  'one side alone': (on, c) => { on.set(['CULLMODE', c.from(2, 3)]); on.draw(LIT, TRIANGLES, 6, corners(18, () => joined(spot(c), words(colour(c))))); },
  'lines': (on, c) => { on.set(['SHADEMODE', c.from(1, 2)]); for (let i = 0; i < 6; i++) { const at = ends(c, () => c.from(-7, 7) / 16 + 1 / 32); on.draw(LIT, LINES, 1, corners(2, (k) => joined(at[k], words(colour(c))))); } },
  'lines between whole places': (on, c) => { for (let i = 0; i < 6; i++) { const at = ends(c, () => 0); on.draw(LIT, LINE_STRIP, 2, corners(3, (k) => joined(at[k & 1], words(colour(c))))); } },
  'points': (on, c) => { for (const at of [aside, whole]) on.draw(LIT, POINTS, 10, corners(10, () => joined(at(c), words(colour(c))))); },
  'outlines and corners': (on, c) => { on.set(['CULLMODE', 1], ['SHADEMODE', 1], ['FILLMODE', c.from(1, 2)]); on.draw(LIT, TRIANGLES, 3, corners(9, () => joined(aside(c), words(colour(c))))); },
  'triangles from numbered corners': (on, c) => {
    on.set(['CULLMODE', 1]);
    const [data, room, numbers] = [on.p.space(4), on.p.space(4), on.p.space(4)];
    const bytes = corners(8, () => joined(spot(c), words(colour(c))));
    on.tell('CreateVertexBuffer', bytes.length, 8, LIT, MANAGED, data);
    on.tells('D3Buffer', { at: data }, 'Lock', 0, 0, room, 0); on.p.put({ at: room }, bytes); on.tells('D3Buffer', { at: data }, 'Unlock');
    on.tell('CreateIndexBuffer', 24, 8, 101, MANAGED, numbers);
    on.of('D3Buffer', { at: numbers }, 'Lock', 0, 0, room, 0); on.p.put({ at: room }, new Uint8Array(Uint16Array.from({ length: 12 }, () => c.below(7)).buffer)); on.of('D3Buffer', { at: numbers }, 'Unlock');
    on.do('SetVertexShader', LIT); on.tell('SetStreamSource', 0, { at: data }, 20); on.tell('SetIndices', { at: numbers }, 1);
    on.tell('DrawIndexedPrimitive', TRIANGLES, 0, 7, 3, 3); on.tell('DrawPrimitive', TRIANGLES, 2, 1);
  },
};
const shapes = pictures('Direct3D: shapes', 1, 4, SHAPES);

const BLENDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
export const OVER: [keyof typeof RS, number][] = [['ALPHABLENDENABLE', 1], ['SRCBLEND', 5], ['DESTBLEND', 6]];
export const some = (c: Chance, n: number, z = (): number => 0): Uint8Array => corners(3 * n, () => joined(spot(c, z()), words(colour(c))));
export const FRAGMENTS: Record<string, Draw> = {
  'depths compared': (on, c) => { on.set(['CULLMODE', 1]); on.wipe(0x203040, 0.5); for (let i = 0; i < 4; i++) { on.set(['ZFUNC', i === 0 ? 8 : c.from(1, 8)], ['ZWRITEENABLE', c.one([0, 1, 1])]); on.draw(LIT, TRIANGLES, 1, some(c, 1, () => c.below(17) / 16)); } },
  'colours blended': (on, c) => { on.set(['CULLMODE', 1], ['ALPHABLENDENABLE', 1], ['SHADEMODE', 1]); for (let i = 0; i < 4; i++) { on.set(['SRCBLEND', c.one(BLENDS)], ['DESTBLEND', c.one(BLENDS.slice(0, 10))]); on.draw(LIT, TRIANGLES, 1, some(c, 1)); } },
  'operations of blending': (on, c) => { on.set(['CULLMODE', 1], ['ALPHABLENDENABLE', 1]); for (let i = 0; i < 4; i++) { on.set(['SRCBLEND', c.one([2, 5])], ['DESTBLEND', c.one([2, 6])], ['BLENDOP', c.from(1, 5)]); on.draw(LIT, TRIANGLES, 1, some(c, 1)); } },
  'colours blended by their alpha': (on, c) => { on.set(['CULLMODE', 1], ...OVER, ['DESTBLEND', c.one([2, 6])]); on.draw(LIT, TRIANGLES, 3, some(c, 3)); },
  'alphas compared': (on, c) => { on.set(['CULLMODE', 1], ['ALPHATESTENABLE', 1], ['ALPHAFUNC', c.from(1, 8)], ['ALPHAREF', c.below(256)]); on.draw(LIT, TRIANGLES, 3, some(c, 3)); },
  'a stencil': (on, c) => { on.set(['CULLMODE', 1], ['SHADEMODE', 1], ['STENCILENABLE', 1]); for (let i = 0; i < 5; i++) { on.set(['STENCILFUNC', i < 2 ? 8 : c.from(1, 8)], ['STENCILREF', c.below(4)], ['STENCILFAIL', c.from(1, 8)], ['STENCILZFAIL', c.from(1, 8)], ['STENCILPASS', i < 2 ? 3 : c.from(1, 8)], ['STENCILWRITEMASK', c.one([255, 3])]); on.draw(LIT, TRIANGLES, 1, some(c, 1, () => c.below(17) / 16)); } },
  'some of the colours': (on, c) => { on.set(['CULLMODE', 1], ['COLORWRITEENABLE', c.below(16)]); on.draw(LIT, TRIANGLES, 2, some(c, 2)); },
  'parts wiped': (on, c) => { on.draw(LIT, TRIANGLES, 2, some(c, 2)); const at = (): number => c.below(SIDE); const [a, b] = [[at(), at()], [at(), at()]]; on.tell('Clear', 2, words(a[0], a[1], a[0] + 9, a[1] + 20, b[0], b[1], b[0] + 20, b[1] + 9), 1, colour(c), f(1), 0); },
  'another viewport': (on, c) => { on.set(['CULLMODE', 1], ['LIGHTING', 0]); on.tell('SetViewport', words(c.below(12), c.below(12), c.from(9, 30), c.from(9, 30), f(0.25), f(0.75))); on.draw(XYZ | DIFFUSE, TRIANGLES, 3, corners(9, () => joined(reals(c.from(-20, 20) / 16, c.from(-20, 20) / 16, c.from(-4, 20) / 16), words(colour(c))))); on.wipe(0x808080); on.draw(XYZ | DIFFUSE, TRIANGLES, 1, corners(3, () => joined(reals(c.from(-20, 20) / 16, c.from(-20, 20) / 16, 0.5), words(colour(c))))); on.draw(LIT, TRIANGLES, 2, some(c, 2)); },
  'planes that cut': (on, c) => { on.set(['CULLMODE', 1], ['LIGHTING', 0], ['CLIPPLANEENABLE', 3]); for (const i of [0, 1]) on.do('SetClipPlane', i, reals(c.from(-2, 2), c.from(-2, 2), 0, c.below(9) / 8)); on.draw(XYZ | DIFFUSE, TRIANGLES, 3, corners(9, () => joined(reals(c.from(-20, 20) / 16, c.from(-20, 20) / 16, 0.5), words(colour(c))))); },
  'fog that corners have': (on, c) => { on.set(['CULLMODE', 1], ['FOGENABLE', 1], ['FOGCOLOR', 0xFF8000]); on.draw(LIT | SPECULAR, TRIANGLES, 3, corners(9, () => joined(spot(c), words(colour(c), colour(c))))); },
  'fog by the depth of each dot': (on, c) => { on.set(['CULLMODE', 1], ['FOGENABLE', 1], ['FOGCOLOR', 0xFF8000], ['FOGTABLEMODE', c.from(1, 3)], ['FOGSTART', f(0.125)], ['FOGEND', f(0.75)], ['FOGDENSITY', f(c.from(4, 24) / 8)]); on.draw(LIT, TRIANGLES, 3, some(c, 3, () => c.below(17) / 16)); },
  'states kept together': (on, c) => {
    const block = on.p.space(4);
    let y = 0;
    const show = (): void => { y += 6; on.draw(LIT, STRIP, 2, corners(4, (i) => joined(reals((i & 1) * SIDE, y + (i >> 1) * 5, 0, 1), words(0)))); };
    const use = (v = colour(c)): void => on.set(['TEXTUREFACTOR', v]);
    on.stage(0, ['COLOROP', 2], ['COLORARG1', 3]);
    use(); on.do('BeginStateBlock'); use(); on.do('EndStateBlock', block); show();
    use(); show(); on.do('ApplyStateBlock', { at: block }); show();
    use(); on.do('CreateStateBlock', 1, block); use(); on.do('CaptureStateBlock', { at: block }); show();
    use(); show(); on.do('ApplyStateBlock', { at: block }); show();
  },
  'the second colour': (on, c) => { on.set(['CULLMODE', 1], ['SPECULARENABLE', 1]); on.draw(LIT | SPECULAR, TRIANGLES, 3, corners(9, () => joined(spot(c), words(colour(c), colour(c))))); },
};
const fragments = pictures('Direct3D: what becomes of a dot', 2, 5, FRAGMENTS);

// A projection that makes what is far away small: 60 degrees, from 1/2 to 20.
export const FAR = [1.7320508, 0, 0, 0, 0, 1.7320508, 0, 0, 0, 0, 20 / 19.5, 1, 0, 0, -10 / 19.5, 0];
const distant = (c: Chance): Uint8Array => reals(c.from(-32, 32) / 16, c.from(-32, 32) / 16, c.from(8, 80) / 16);
export const FORMS: [number, number][] = [[A8R8G8B8, 4], [X8R8G8B8, 4], [R5G6B5, 2], [X1R5G5B5, 2], [A1R5G5B5, 2], [A4R4G4B4, 2], [A8, 1], [L8, 1], [A8L8, 2], [X4R4G4B4, 2], [0x31545844, 0.5], [0x33545844, 1], [0x35545844, 1]];
// Places in a texture, none of which lies between two texels.
export const mapped = (c: Chance, most = 1): Uint8Array => reals(c.from(-16 * (most - 1), 16 * most) / 16 + 0.013, c.from(-16 * (most - 1), 16 * most) / 16 + 0.017);
export const sheet = (c: Chance, n: number, most = 1, w = (): number => 1): Uint8Array => corners(3 * n, () => joined(reals(place(c), place(c), 0, w()), words(colour(c)), mapped(c, most)));
const square = (on: Drawing, c: Chance, side = 8, form = FORMS[0]): There => { const t = on.texture(side, side, 1, form[0], () => noise(c.below(100000), side * side * form[1])); on.do('SetTexture', 0, t); return t; };
const OPS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 18, 19, 20, 21, 24, 25, 26];
const argument = (c: Chance): number => c.from(0, 3) | c.one([0, 0, 0x10, 0x20]);
export const TEXTURES: Record<string, Draw> = {
  'texels as large dots': (on, c) => { on.set(['CULLMODE', 1]); on.stage(0, ['COLOROP', 2]); square(on, c); on.draw(LIT | TEX1, TRIANGLES, 2, sheet(c, 2)); },
  'an upright picture': (on, c) => { square(on, c, 32); if (c.below(2)) on.stage(0, ['MAGFILTER', 2], ['MINFILTER', 2]); on.set(...OVER); const [x, y] = [c.below(10) - c.one([0, 0.5]), c.below(10) - c.one([0, 0.5])]; on.draw(LIT | TEX1, FAN, 2, corners(4, (i) => { const [u, v] = [[0, 0], [1, 0], [1, 1], [0, 1]][i]; return joined(reals(x + u * 32, y + v * 32, 0, 1), words(0xFFFFFFFF), reals(u, v)); })); },
  'a picture turned and made larger': (on, c) => { square(on, c, 16); on.set(['CULLMODE', 1], ...OVER); const [turn, size] = [c.below(64) / 10, c.from(8, 48) / 32]; on.draw(LIT | TEX1, STRIP, 2, corners(4, (i) => { const [u, v] = [i & 1, i >> 1]; const [x, y] = [(u * 16 - 8) * size, (v * 16 - 8) * size]; return joined(reals(24 + x * Math.cos(turn) - y * Math.sin(turn), 24 + x * Math.sin(turn) + y * Math.cos(turn), 0, 1), words(0x80FFFFFF), reals(u, v)); })); },
  'texels mixed': (on, c) => { on.set(['CULLMODE', 1]); on.stage(0, ['COLOROP', 2], ['MAGFILTER', 2], ['MINFILTER', 2], ['ADDRESSU', c.from(1, 4)], ['ADDRESSV', c.from(1, 4)], ['BORDERCOLOR', 0xFFFF8040]); square(on, c); on.draw(LIT | TEX1, TRIANGLES, 1, sheet(c, 1, 2)); },
  'repeated or not': (on, c) => { on.set(['CULLMODE', 1]); on.stage(0, ['ADDRESSU', c.from(1, 4)], ['ADDRESSV', c.from(1, 4)], ['BORDERCOLOR', 0xFFFF8040]); square(on, c); on.draw(LIT | TEX1, TRIANGLES, 2, sheet(c, 2, 3)); },
  'operations of a stage': (on, c) => { on.set(['CULLMODE', 1], ...OVER, ['TEXTUREFACTOR', colour(c)]); on.stage(0, ['COLOROP', c.one(OPS)], ['COLORARG1', argument(c)], ['COLORARG2', argument(c)], ['COLORARG0', argument(c)], ['ALPHAOP', c.one(OPS.slice(0, 15))], ['ALPHAARG1', argument(c)], ['ALPHAARG2', argument(c)], ['ALPHAARG0', argument(c)]); square(on, c); on.draw(LIT | SPECULAR | TEX1, TRIANGLES, 2, corners(6, () => joined(spot(c), words(colour(c), colour(c)), mapped(c)))); },
  'two stages': (on, c) => { on.set(['CULLMODE', 1], ['TEXTUREFACTOR', colour(c)]); square(on, c); const t = on.texture(4, 4, 1, A8R8G8B8, () => noise(c.below(1000), 64)); on.do('SetTexture', 1, t); on.stage(1, ['COLOROP', c.one(OPS)], ['COLORARG1', c.one([2, 1])], ['COLORARG2', c.one([1, 2, 3])], ['ALPHAOP', 4], ['TEXCOORDINDEX', c.below(2)]); on.draw(LIT | TEX2, TRIANGLES, 2, corners(6, () => joined(spot(c), words(colour(c)), mapped(c), mapped(c)))); },
  'a stage without a texture': (on, c) => { on.set(['CULLMODE', 1], ...OVER); on.stage(0, ['COLOROP', c.one([2, 4, 7])], ['ALPHAOP', c.one([2, 4])]); on.draw(LIT | TEX1, TRIANGLES, 2, sheet(c, 2)); },
  'an alpha from a texture that is not there': (on, c) => { on.set(['CULLMODE', 1], ...OVER, ['TEXTUREFACTOR', colour(c)]); on.stage(0, ['COLOROP', 2], ['COLORARG1', c.one([0, 3])], ['ALPHAOP', c.one([2, 4])]); on.draw(LIT | TEX1, TRIANGLES, 2, sheet(c, 2)); },
  'smaller levels': (on, c) => { on.set(['CULLMODE', 1]); on.stage(0, ['COLOROP', 2], ['MIPFILTER', c.from(1, 2)], ['MAXMIPLEVEL', c.one([0, 0, 1])], ['MIPMAPLODBIAS', f(c.one([0, 0, 1, -1]))]); on.do('SetTexture', 0, on.texture(16, 16, 5, X8R8G8B8, (l) => noise(l, (16 >> l) ** 2 * 4))); on.draw(LIT | TEX1, TRIANGLES, 2, sheet(c, 2, 4)); },
  'a texture seen at an angle': (on, c) => { on.set(['CULLMODE', 1], ['LIGHTING', 0]); on.matrix(PROJECTION, ...FAR); on.stage(0, ['COLOROP', c.one([2, 4])], ['MAGFILTER', c.from(1, 2)]); square(on, c); on.draw(XYZ | DIFFUSE | TEX1, TRIANGLES, 2, corners(6, () => joined(distant(c), words(colour(c)), mapped(c, 2)))); },
  'triangles seen at an angle': (on, c) => { on.set(['CULLMODE', 1], ['LIGHTING', 0]); on.matrix(PROJECTION, ...FAR); on.matrix(VIEW, 0.8, 0, 0.6, 0, 0, 1, 0, 0, -0.6, 0, 0.8, 0, 0, 0.25, 1, 1); on.matrix(WORLD, 1, 0, 0, 0, 0, 0.6, 0.8, 0, 0, -0.8, 0.6, 0, 0.5, 0, 0, 1); on.draw(XYZ | DIFFUSE, TRIANGLES, 4, corners(12, () => joined(distant(c), words(colour(c))))); },
  'places in a texture that a matrix moves': (on, c) => { on.set(['CULLMODE', 1], ['LIGHTING', 0]); on.stage(0, ['COLOROP', 2], ['TEXTURETRANSFORMFLAGS', 2]); on.matrix(TEXTURE0, 0.5, 0.25, 0, 0, -0.5, 1, 0, 0, c.below(9) / 8, 0.25, 1, 0, 0, 0, 0, 1); square(on, c); on.draw(XYZ | DIFFUSE | TEX1, TRIANGLES, 2, corners(6, () => joined(reals(c.from(-16, 16) / 16, c.from(-16, 16) / 16, 0.5), words(colour(c)), mapped(c)))); },
  'places in a texture that Direct3D counts': (on, c) => { on.set(['CULLMODE', 1], ['LIGHTING', 0], ['NORMALIZENORMALS', 1]); on.matrix(PROJECTION, ...FAR); on.stage(0, ['COLOROP', 2], ['TEXCOORDINDEX', c.from(1, 3) << 16], ['TEXTURETRANSFORMFLAGS', 2]); on.matrix(TEXTURE0, 0.5, 0, 0, 0, 0, 0.5, 0, 0, 0.125, 0, 1, 0, 0.5, 0.5, 0, 1); square(on, c); on.draw(XYZ | NORMAL, TRIANGLES, 2, corners(6, () => joined(distant(c), reals(c.from(-4, 4) / 4, c.from(-4, 4) / 4, -1)))); },
};
const textures = pictures('Direct3D: textures', 3, 5, TEXTURES);
const forms: Sheet = {
  name: 'Direct3D: forms of texels',
  make(p) {
    for (const [i, form] of FORMS.entries()) {
      const on = new On(p);
      on.wipe(0x203040);
      on.do('BeginScene');
      on.stage(0, ['COLOROP', 2]);
      on.set(...OVER);
      on.do('SetTexture', 0, on.texture(16, 16, 1, form[0], () => noise(i, 256 * form[1])));
      on.draw(LIT | TEX1, STRIP, 2, corners(4, (k) => joined(reals(4 + (k & 1) * 32, 4 + (k >> 1) * 32, 0, 1), words(0xFFFFFFFF), reals(k & 1, k >> 1))));
      on.do('EndScene');
      on.shown();
      on.finish();
      p.end(`texels of form ${form[0]}`);
    }
  },
};

export const LIGHTS: Record<string, Draw> = {
  'light on corners': (on, c) => {
    const four = (): number[] => [c.below(256) / 255, c.below(256) / 255, c.below(256) / 255, 1];
    on.matrix(PROJECTION, ...FAR);
    on.set(['CULLMODE', 1], ['SPECULARENABLE', c.below(2)], ['NORMALIZENORMALS', 1], ['LOCALVIEWER', c.below(2)], ['AMBIENT', 0x102030], ['COLORVERTEX', c.below(2)], ['DIFFUSESOURCE', c.below(3)], ['AMBIENTSOURCE', c.below(3)], ['EMISSIVESOURCE', c.one([0, 0, 1])]);
    on.do('SetMaterial', reals(...four(), ...four(), ...four(), 0.1, 0, 0.1, 0, c.from(1, 20)));
    for (const l of [0, 1]) {
      const kind = c.from(1, 3);
      on.tell('SetLight', l, joined(words(kind), reals(...four(), ...four(), 0.1, 0.2, 0, 0, c.from(-4, 4), c.from(-4, 4), c.from(-4, 4), c.from(-4, 4) / 4, c.from(-4, 4) / 4, 1, c.from(4, 20), c.one([1, 1, 2]), 1, c.below(4) / 8, 0, 0.5, 1.5)));
      on.tell('LightEnable', l, 1);
    }
    on.draw(XYZ | NORMAL | DIFFUSE | SPECULAR, TRIANGLES, 4, corners(12, () => joined(distant(c), reals(c.from(-4, 4) / 4, c.from(-4, 4) / 4, -c.from(1, 4) / 4), words(colour(c), colour(c)))));
  },
  'fog by the distance of corners': (on, c) => { on.matrix(PROJECTION, ...FAR); on.set(['CULLMODE', 1], ['LIGHTING', 0], ['FOGENABLE', 1], ['FOGCOLOR', 0x80FF], [c.one(['FOGVERTEXMODE', 'FOGTABLEMODE'] as const), c.from(1, 3)], ['FOGSTART', f(1)], ['FOGEND', f(5)], ['FOGDENSITY', f(0.25)], ['RANGEFOGENABLE', c.below(2)]); on.draw(XYZ | DIFFUSE, TRIANGLES, 3, corners(9, () => joined(distant(c), words(colour(c))))); },
};
const lights = pictures('Direct3D: light', 4, 8, LIGHTS);

const kept: Sheet = {
  name: 'Direct3D: what a program is told',
  make(p) {
    const on = new On(p);
    p.copy(on.made.at, 4);
    p.end('a device is made');
    const known = Object.values(RS).filter((s) => s !== RS.DITHERENABLE && s !== RS.LASTPIXEL);
    for (const s of known) on.tell('GetRenderState', s, p.tell(4));
    p.end('the states that a new device has');
    for (const n of [0, 1, 7]) for (const s of Object.values(TS)) on.tell('GetTextureStageState', n, s, p.tell(4));
    p.end('the states that its stages have');
    on.tell('GetViewport', p.tell(24));
    on.tell('GetMaterial', p.tell(68));
    for (const m of [VIEW, PROJECTION, TEXTURE0, WORLD]) on.tell('GetTransform', m, p.tell(64));
    on.tell('GetLightEnable', 0, p.space(4)); on.tell('LightEnable', 3, 1); on.tell('GetLight', 3, p.tell(104)); on.tell('GetLight', 1, p.space(104));
    p.end('the rest of what it has');
    on.do('SetTransform', WORLD, reals(1, 2, 3, 4, 5, 6, 7, 8, 9, 1, 2, 3, 4, 5, 6, 7)); on.tell('MultiplyTransform', WORLD, reals(2, 0, 0, 1, 0, 1, 0, 0, 0, 3, 1, 0, 0, 0, 0, 1)); on.tell('GetTransform', WORLD, p.tell(64, 'reals'));
    p.end('a matrix times another');
    for (const [form, use, kind, wanted] of [[X8R8G8B8, 0, 3, A8R8G8B8], [X8R8G8B8, 0, 3, R5G6B5], [X8R8G8B8, 0, 3, A4R4G4B4], [X8R8G8B8, 0, 3, L8], [X8R8G8B8, 0, 3, 0x31545844], [X8R8G8B8, 0, 3, 20], [X8R8G8B8, 1, 3, A8R8G8B8], [X8R8G8B8, 2, 1, D16], [X8R8G8B8, 2, 1, D24S8], [X8R8G8B8, 2, 1, X8R8G8B8]]) on.tells('D3', on.direct3d, 'CheckDeviceFormat', 0, 1, form, use, kind, wanted);
    p.end('the forms that can be used');
    for (const [form] of [...FORMS, [R3G3B2], [A8R3G3B2], [A4L4]]) on.tells('D3', on.direct3d, 'CheckDeviceFormat', 0, 1, X8R8G8B8, 0, 3, form);
    p.end('the forms that a texture can have');
    const block = p.space(4);
    on.set(['FOGCOLOR', 5]); on.tell('BeginStateBlock'); on.tell('BeginStateBlock'); on.set(['FOGCOLOR', 9]); on.stage(1, ['COLOROP', 7]); on.tell('EndStateBlock', block); on.tell('EndStateBlock', block); on.tell('GetRenderState', RS.FOGCOLOR, p.tell(4)); on.tell('ApplyStateBlock', { at: block }); on.tell('GetRenderState', RS.FOGCOLOR, p.tell(4)); on.tell('GetTextureStageState', 1, TS.COLOROP, p.tell(4));
    on.tell('CreateStateBlock', 1, block); on.set(['FOGCOLOR', 11]); on.tell('CaptureStateBlock', { at: block }); on.set(['FOGCOLOR', 12]); on.tell('ApplyStateBlock', { at: block }); on.tell('GetRenderState', RS.FOGCOLOR, p.tell(4)); on.tell('DeleteStateBlock', { at: block });
    p.end('states kept together');
    for (const kind of [1, 2, 3]) {
      for (const s of known) on.do('SetRenderState', s, 1);
      on.tell('CreateStateBlock', kind, block);
      for (const s of known) on.do('SetRenderState', s, 0);
      on.do('ApplyStateBlock', { at: block });
      for (const s of known) on.do('GetRenderState', s, p.tell(4));
      p.end(`the states that a block of kind ${kind} has`);
    }
    const [texture, level, same] = [p.space(4), p.space(4), p.space(4)];
    on.tell('CreateTexture', 20, 12, 0, 0, A8R8G8B8, MANAGED, texture); on.tells('D3Texture', { at: texture }, 'GetLevelCount'); on.tells('D3Texture', { at: texture }, 'GetType'); on.tells('D3Texture', { at: texture }, 'GetLevelDesc', 1, p.tell(32)); on.tells('D3Texture', { at: texture }, 'GetLevelDesc', 5, p.space(32));
    on.tells('D3Texture', { at: texture }, 'GetSurfaceLevel', 1, level); on.tells('D3Texture', { at: texture }, 'GetSurfaceLevel', 1, same); p.differs({ at: level }, 'InterlockedExchangeAdd', same, 0); on.tells('D3Surface', { at: level }, 'GetDesc', p.tell(32));
    p.copy(on.release({ at: level }).at, 4); p.copy(on.release({ at: level }).at, 4); p.copy(on.release({ at: texture }).at, 4);
    p.end('a texture and its levels');
    const [back, data] = [p.space(4), p.space(4)];
    on.tell('GetBackBuffer', 0, 0, back); on.tells('D3Surface', { at: back }, 'GetDesc', p.tell(32)); on.release({ at: back }); on.tell('GetBackBuffer', 3, 0, back); on.tell('GetDepthStencilSurface', back); on.tells('D3Surface', { at: back }, 'GetDesc', p.tell(32)); on.release({ at: back });
    on.tell('CreateVertexBuffer', 100, 8, LIT, 0, data); on.tells('D3Buffer', { at: data }, 'GetDesc', p.tell(24)); on.tells('D3Buffer', { at: data }, 'GetType'); on.release({ at: data });
    on.tell('CreateTexture', 0, 5, 1, 0, A8R8G8B8, MANAGED, data); on.tell('CreateTexture', 5, 5, 1, 0, 0x31545844, MANAGED, data); on.tell('CreateTexture', 8, 8, 1, 0, 999, MANAGED, data);
    p.end('surfaces and buffers');
    on.tell('TestCooperativeLevel'); on.tell('BeginScene'); on.tell('BeginScene'); on.tell('EndScene'); on.tell('EndScene'); on.tell('SetRenderTarget', 0, 0); on.tell('Present', 0, 0, 0, 0);
    on.tell('SetViewport', words(0, 0, 99, 99, 0, f(1))); on.do('SetVertexShader', LIT); on.tell('DrawPrimitiveUP', TRIANGLES, 0, 'abc', 20); on.tell('DrawPrimitiveUP', 9, 1, 'abc', 20); on.tell('ValidateDevice', p.tell(4));
    p.end('mistakes');
    on.finish();
  },
};

const moved: Sheet = {
  name: 'Direct3D: dots moved',
  make(p) {
    for (const [i, form] of FORMS.slice(0, 6).entries()) {
      const on = new On(p);
      const [image, all, locked, back, target] = [p.space(4), p.space(4), p.space(8), p.space(4), p.space(4)];
      on.wipe(0x64C89632);
      on.draw(LIT, TRIANGLES, 2, some(chance(i), 2));
      // A part of a surface is written, and the whole read.
      on.do('CreateImageSurface', SIDE, SIDE, X8R8G8B8, image);
      on.tells('D3Surface', { at: image }, 'LockRect', locked, words(3, 4, 13, 5), 0);
      p.put({ at: locked + 4 }, noise(i, 40));
      on.tells('D3Surface', { at: image }, 'UnlockRect');
      on.do('GetBackBuffer', 0, 0, back);
      on.tell('CopyRects', { at: image }, words(3, 4, 13, 5), 1, { at: back }, words(20, 21));
      on.do('CreateTexture', 32, 32, 1, 1, form[0] === A8R8G8B8 || form[0] === X8R8G8B8 || form[0] === R5G6B5 ? form[0] : A8R8G8B8, 0, all);
      on.tells('D3Texture', { at: all }, 'GetSurfaceLevel', 0, target);
      on.tell('SetRenderTarget', { at: target }, 0);
      on.tell('GetViewport', p.tell(24));
      on.do('Clear', 0, 0, 1, 0x80402010, f(1), 0);
      on.do('BeginScene');
      on.set(...OVER);
      on.draw(LIT, TRIANGLES, 2, some(chance(50 + i), 2));
      on.do('EndScene');
      on.tell('SetRenderTarget', { at: back }, 0);
      on.do('SetTexture', 0, { at: all });
      on.do('BeginScene');
      on.draw(LIT | TEX1, STRIP, 2, corners(4, (k) => joined(reals(8 + (k & 1) * 32, 8 + (k >> 1) * 32, 0, 1), words(0xFFFFFFFF), reals(k & 1, k >> 1))));
      on.do('EndScene');
      on.shown();
      on.finish();
      p.end(`dots copied, and a texture that is drawn on ${i + 1}`);
    }
  },
};

export const DIRECT3D: Sheet[] = [shapes, fragments, textures, forms, lights, kept, moved];
