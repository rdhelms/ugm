// What UGM asks both of Microsoft's Windows and of its own description of Windows about OpenGL (opengl32.dll and glu32.dll): programs
// made by windows-program.ts, as windows-cases.ts has them for the functions of Windows itself. On a computer without a graphics
// card, as GitHub's is, Windows draws with a renderer of its own, "GDI Generic", which is what these programs are drawn by; they draw
// on bitmaps in memory, whose dots they read.

import { chance, halves, joined, noise, words, type Argument, type Chance, type Program, type Sheet, type There } from './windows-program.ts';

const floats = (...v: number[]): Uint8Array => new Uint8Array(Float32Array.from(v).buffer);
const f = (v: number): number => new Uint32Array(Float32Array.of(v).buffer)[0];
const d = (v: number): [number, number] => [...new Uint32Array(Float64Array.of(v).buffer)] as [number, number];

// OpenGL's numbers, by the names that its specification has for them, without GL_.
const GL = {
  POINTS: 0, LINES: 1, LINE_LOOP: 2, LINE_STRIP: 3, TRIANGLES: 4, TRIANGLE_STRIP: 5, TRIANGLE_FAN: 6, QUADS: 7, QUAD_STRIP: 8, POLYGON: 9,
  DEPTH_BUFFER_BIT: 0x100, ACCUM_BUFFER_BIT: 0x200, STENCIL_BUFFER_BIT: 0x400, COLOR_BUFFER_BIT: 0x4000,
  NEVER: 0x200, LESS: 0x201, EQUAL: 0x202, LEQUAL: 0x203, GREATER: 0x204, NOTEQUAL: 0x205, GEQUAL: 0x206, ALWAYS: 0x207,
  ZERO: 0, ONE: 1, SRC_COLOR: 0x300, ONE_MINUS_SRC_COLOR: 0x301, SRC_ALPHA: 0x302, ONE_MINUS_SRC_ALPHA: 0x303, DST_ALPHA: 0x304, ONE_MINUS_DST_ALPHA: 0x305,
  DST_COLOR: 0x306, ONE_MINUS_DST_COLOR: 0x307, SRC_ALPHA_SATURATE: 0x308,
  FRONT: 0x404, BACK: 0x405, FRONT_AND_BACK: 0x408, CW: 0x900, CCW: 0x901,
  LINE_SMOOTH: 0xB20, LINE_STIPPLE: 0xB24, POLYGON_SMOOTH: 0xB41, POLYGON_STIPPLE: 0xB42, POINT_SMOOTH: 0xB10, CULL_FACE: 0xB44, LIGHTING: 0xB50, COLOR_MATERIAL: 0xB57, FOG: 0xB60, DEPTH_TEST: 0xB71,
  STENCIL_TEST: 0xB90, NORMALIZE: 0xBA1, ALPHA_TEST: 0xBC0, DITHER: 0xBD0, BLEND: 0xBE2, INDEX_LOGIC_OP: 0xBF1, COLOR_LOGIC_OP: 0xBF2, SCISSOR_TEST: 0xC11,
  TEXTURE_GEN_S: 0xC60, TEXTURE_GEN_T: 0xC61, TEXTURE_1D: 0xDE0, TEXTURE_2D: 0xDE1, LIGHT0: 0x4000, CLIP_PLANE0: 0x3000,
  POLYGON_OFFSET_POINT: 0x2A01, POLYGON_OFFSET_LINE: 0x2A02, POLYGON_OFFSET_FILL: 0x8037,
  LIGHT_MODEL_LOCAL_VIEWER: 0xB51, LIGHT_MODEL_TWO_SIDE: 0xB52, LIGHT_MODEL_AMBIENT: 0xB53,
  FOG_INDEX: 0xB61, FOG_DENSITY: 0xB62, FOG_START: 0xB63, FOG_END: 0xB64, FOG_MODE: 0xB65, FOG_COLOR: 0xB66, EXP: 0x800, EXP2: 0x801, FOG_HINT: 0xC54, NICEST: 0x1102, FASTEST: 0x1101, PERSPECTIVE_CORRECTION_HINT: 0xC50,
  AMBIENT: 0x1200, DIFFUSE: 0x1201, SPECULAR: 0x1202, POSITION: 0x1203, SPOT_DIRECTION: 0x1204, SPOT_EXPONENT: 0x1205, SPOT_CUTOFF: 0x1206, CONSTANT_ATTENUATION: 0x1207, LINEAR_ATTENUATION: 0x1208, QUADRATIC_ATTENUATION: 0x1209,
  EMISSION: 0x1600, SHININESS: 0x1601, AMBIENT_AND_DIFFUSE: 0x1602,
  BYTE: 0x1400, UNSIGNED_BYTE: 0x1401, SHORT: 0x1402, UNSIGNED_SHORT: 0x1403, INT: 0x1404, UNSIGNED_INT: 0x1405, FLOAT: 0x1406, DOUBLE: 0x140A, BITMAP: 0x1A00,
  COMPILE: 0x1300, COMPILE_AND_EXECUTE: 0x1301,
  MODELVIEW: 0x1700, PROJECTION: 0x1701, TEXTURE: 0x1702,
  STENCIL_INDEX: 0x1901, DEPTH_COMPONENT: 0x1902, RED: 0x1903, ALPHA: 0x1906, RGB: 0x1907, RGBA: 0x1908, LUMINANCE: 0x1909, LUMINANCE_ALPHA: 0x190A, INTENSITY: 0x8049, BGR: 0x80E0, BGRA: 0x80E1,
  POINT: 0x1B00, LINE: 0x1B01, FILL: 0x1B02, FLAT: 0x1D00, SMOOTH: 0x1D01, KEEP: 0x1E00, REPLACE: 0x1E01, INCR: 0x1E02, DECR: 0x1E03, INVERT: 0x150A,
  S: 0x2000, T: 0x2001, MODULATE: 0x2100, DECAL: 0x2101, TEXTURE_ENV_MODE: 0x2200, TEXTURE_ENV_COLOR: 0x2201, TEXTURE_ENV: 0x2300,
  EYE_LINEAR: 0x2400, OBJECT_LINEAR: 0x2401, SPHERE_MAP: 0x2402, TEXTURE_GEN_MODE: 0x2500, OBJECT_PLANE: 0x2501, EYE_PLANE: 0x2502,
  NEAREST: 0x2600, LINEAR: 0x2601, NEAREST_MIPMAP_NEAREST: 0x2700, LINEAR_MIPMAP_NEAREST: 0x2701, NEAREST_MIPMAP_LINEAR: 0x2702, LINEAR_MIPMAP_LINEAR: 0x2703,
  TEXTURE_MAG_FILTER: 0x2800, TEXTURE_MIN_FILTER: 0x2801, TEXTURE_WRAP_S: 0x2802, TEXTURE_WRAP_T: 0x2803, CLAMP: 0x2900, REPEAT: 0x2901, TEXTURE_BORDER_COLOR: 0x1004,
  VERTEX_ARRAY: 0x8074, NORMAL_ARRAY: 0x8075, COLOR_ARRAY: 0x8076, TEXTURE_COORD_ARRAY: 0x8078,
  PACK_ROW_LENGTH: 0xD02, PACK_ALIGNMENT: 0xD05, UNPACK_ROW_LENGTH: 0xCF2, UNPACK_SKIP_ROWS: 0xCF3, UNPACK_SKIP_PIXELS: 0xCF4, UNPACK_ALIGNMENT: 0xCF5, UNPACK_SWAP_BYTES: 0xCF0, UNPACK_LSB_FIRST: 0xCF1,
} as const;

const SIDE = 48;
type On = { dc: There; bits: There; context: There };

// A bitmap in memory with SIDE dots a side and a context of OpenGL that draws there.
function begin(p: Program): On {
  const dc = p.call('CreateCompatibleDC', 0);
  const at = p.space(4);
  const bitmap = p.call('CreateDIBSection', dc, joined(words(40, SIDE, SIDE), halves(1, 32), words(0, 0, 0, 0, 0, 0)), 0, at, 0, 0);
  p.call('SelectObject', dc, bitmap);
  // To be drawn on a bitmap, with OpenGL and with GDI; 8 bits of stencil and 32 of depth.
  const form = joined(halves(40, 1), words(0x38), Uint8Array.of(0, 32, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 32, 8, 0, 0, 0), words(0, 0, 0));
  p.call('SetPixelFormat', dc, p.call('ChoosePixelFormat', dc, form), form);
  const context = p.call('wglCreateContext', dc);
  p.call('wglMakeCurrent', dc, context);
  return { dc, bits: { at }, context };
}
function finish(p: Program, on: On): void {
  p.call('wglMakeCurrent', 0, 0);
  p.call('wglDeleteContext', on.context);
  p.call('DeleteDC', on.dc);
}
// Tells every dot.
function shown(p: Program, on: On): void {
  p.call('glFinish');
  p.copy(on.bits, SIDE * SIDE * 4, 'dots');
}
// Dots as the units of the coordinates, from the lower left.
function flat(p: Program): void {
  p.call('glMatrixMode', GL.PROJECTION);
  p.call('glLoadIdentity');
  p.call('glOrtho', ...d(0), ...d(SIDE), ...d(0), ...d(SIDE), ...d(-1), ...d(1));
  p.call('glMatrixMode', GL.MODELVIEW);
  p.call('glLoadIdentity');
}
const wipe = (p: Program, r = 0, g = 0, b = 0, a = 0): void => {
  p.call('glClearColor', f(r), f(g), f(b), f(a));
  p.call('glClear', GL.COLOR_BUFFER_BIT | GL.DEPTH_BUFFER_BIT | GL.STENCIL_BUFFER_BIT);
};
const set = (p: Program, on: boolean, what: number): void => { p.call(on ? 'glEnable' : 'glDisable', what); };

// Numbers at random: multiples of 1/16 for places, of 1/255 or 1/16 for colours.
const place = (c: Chance, most = SIDE): number => c.from(-4 * 16, (most + 4) * 16) / 16;
const part = (c: Chance): number => c.one([0, 1, c.below(17) / 16, c.below(256) / 255]);
const colour = (p: Program, c: Chance): void => { p.call('glColor4f', f(part(c)), f(part(c)), f(part(c)), f(part(c))); };
const spot = (p: Program, c: Chance, z = 0): void => { p.call('glVertex3f', f(place(c)), f(place(c)), f(z)); };

type Draw = (p: Program, c: Chance, on: On) => void;
// A program that draws n pictures in each of these ways, each picture a case.
const pictures = (name: string, seed: number, n: number, ways: Record<string, Draw>): Sheet => ({
  name,
  make(p) {
    Object.entries(ways).forEach(([what, draw], w) => {
      for (let i = 0; i < n; i++) {
        const c = chance(seed * 10000 + w * 100 + i);
        const on = begin(p);
        flat(p);
        wipe(p);
        draw(p, c, on);
        p.value('glGetError');
        shown(p, on);
        finish(p, on);
        p.end(`${what} ${i + 1}`);
      }
    });
  },
});
const each = (p: Program, mode: number, n: number, corner: (i: number) => void): void => {
  p.call('glBegin', mode);
  for (let i = 0; i < n; i++) corner(i);
  p.call('glEnd');
};
const all = (r: number, g: number, b: number, a = 1): [number, number, number, number] => [f(r), f(g), f(b), f(a)];

const shapes = pictures('OpenGL: shapes', 1, 5, {
  'triangles of one colour': (p, c) => { p.call('glShadeModel', GL.FLAT); each(p, GL.TRIANGLES, 9, () => { colour(p, c); spot(p, c); }); },
  'a triangle whose corners have colours': (p, c) => { each(p, GL.TRIANGLES, 3, () => { colour(p, c); spot(p, c); }); },
  'a strip': (p, c) => { p.call('glShadeModel', c.one([GL.FLAT, GL.SMOOTH])); each(p, GL.TRIANGLE_STRIP, 6, () => { colour(p, c); spot(p, c); }); },
  'a fan': (p, c) => { p.call('glShadeModel', c.one([GL.FLAT, GL.SMOOTH])); each(p, GL.TRIANGLE_FAN, 6, () => { colour(p, c); spot(p, c); }); },
  'a quadrilateral': (p, c) => { p.call('glShadeModel', c.one([GL.FLAT, GL.SMOOTH])); const [x, y] = [c.below(20), c.below(20)]; for (const [i, j] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { if (i + j === 0) p.call('glBegin', GL.QUADS); colour(p, c); p.call('glVertex2f', f(x + i * 20 + c.below(64) / 16), f(y + j * 20 + c.below(64) / 16)); } p.call('glEnd'); },
  'a strip of quadrilaterals': (p, c) => { p.call('glShadeModel', c.one([GL.FLAT, GL.SMOOTH])); each(p, GL.QUAD_STRIP, 6, (i) => { colour(p, c); p.call('glVertex2f', f((i >> 1) * 20 + c.below(64) / 16), f((i & 1) * 20 + 5 + c.below(64) / 16)); }); },
  'a polygon': (p, c) => { p.call('glShadeModel', c.one([GL.FLAT, GL.SMOOTH])); each(p, GL.POLYGON, 7, (i) => { colour(p, c); p.call('glVertex2f', f(24 + 20 * Math.cos(i * 0.9)), f(24 + 20 * Math.sin(i * 0.9))); }); },
  'rectangles': (p, c) => { for (let i = 0; i < 3; i++) { colour(p, c); p.call('glRectf', f(place(c)), f(place(c)), f(place(c)), f(place(c))); } },
  'lines of one colour': (p, c) => { p.call('glShadeModel', GL.FLAT); each(p, GL.LINES, 12, () => { colour(p, c); spot(p, c); }); },
  'lines whose ends have colours': (p, c) => { each(p, GL.LINE_STRIP, 5, () => { colour(p, c); spot(p, c); }); },
  'a loop of lines': (p, c) => { p.call('glShadeModel', GL.FLAT); each(p, GL.LINE_LOOP, 5, () => { colour(p, c); spot(p, c); }); },
  'wide lines': (p, c) => { p.call('glLineWidth', f(c.one([1.4, 2, 3, 4.6, 7]))); each(p, GL.LINES, 6, () => { colour(p, c); spot(p, c); }); },
  'lines with gaps': (p, c) => { set(p, true, GL.LINE_STIPPLE); p.call('glLineStipple', c.from(1, 3), c.below(65536)); p.call('glLineWidth', f(c.one([1, 1, 3]))); each(p, c.one([GL.LINES, GL.LINE_STRIP]), 6, () => { colour(p, c); spot(p, c); }); },
  'points': (p, c) => { p.call('glPointSize', f(c.one([1, 1, 2, 3, 4.6, 8]))); each(p, GL.POINTS, 12, () => { colour(p, c); spot(p, c); }); },
  'smooth points and lines': (p, c) => { set(p, true, GL.BLEND); p.call('glBlendFunc', GL.SRC_ALPHA, GL.ONE_MINUS_SRC_ALPHA); set(p, true, GL.POINT_SMOOTH); set(p, true, GL.LINE_SMOOTH); p.call('glPointSize', f(c.one([1, 4, 7]))); p.call('glLineWidth', f(c.one([1, 2, 3.5]))); each(p, GL.POINTS, 4, () => { colour(p, c); spot(p, c); }); each(p, GL.LINES, 4, () => { colour(p, c); spot(p, c); }); },
  'outlines and corners of polygons': (p, c) => { p.call('glPolygonMode', GL.FRONT, c.one([GL.LINE, GL.POINT])); p.call('glPolygonMode', GL.BACK, c.one([GL.LINE, GL.FILL])); p.call('glPointSize', f(3)); const sides = c.one([3, 4, 12]); each(p, { 3: GL.TRIANGLES, 4: GL.QUADS, 12: GL.POLYGON }[sides]!, 12, (i) => { colour(p, c); p.call('glEdgeFlag', i % 4 === 1 ? 0 : 1); const turn = (c.from(-2, 2) / 10 + i) * 2 * Math.PI / sides; p.call('glVertex2f', f(18 + 4 * Math.floor(i / sides) + 18 * Math.cos(turn)), f(24 + 20 * Math.sin(turn))); }); },
  'polygons with a pattern': (p, c) => { set(p, true, GL.POLYGON_STIPPLE); p.call('glPolygonStipple', noise(c.below(1000), 128)); each(p, GL.TRIANGLES, 6, () => { colour(p, c); spot(p, c); }); },
  'one side alone': (p, c) => { set(p, true, GL.CULL_FACE); p.call('glCullFace', c.one([GL.FRONT, GL.BACK])); p.call('glFrontFace', c.one([GL.CW, GL.CCW])); each(p, GL.TRIANGLES, 12, () => { colour(p, c); spot(p, c); }); },
});

const COMPARE = [GL.LESS, GL.EQUAL, GL.LEQUAL, GL.GREATER, GL.NOTEQUAL, GL.GEQUAL, GL.ALWAYS];
const FROM = [GL.ZERO, GL.ONE, GL.DST_COLOR, GL.ONE_MINUS_DST_COLOR, GL.SRC_ALPHA, GL.ONE_MINUS_SRC_ALPHA, GL.DST_ALPHA, GL.ONE_MINUS_DST_ALPHA, GL.SRC_ALPHA_SATURATE];
const TO = [GL.ZERO, GL.ONE, GL.SRC_COLOR, GL.ONE_MINUS_SRC_COLOR, GL.SRC_ALPHA, GL.ONE_MINUS_SRC_ALPHA, GL.DST_ALPHA, GL.ONE_MINUS_DST_ALPHA];
const fragments = pictures('OpenGL: what becomes of a dot', 2, 5, {
  'depths compared': (p, c) => { set(p, true, GL.DEPTH_TEST); p.call('glClearDepth', ...d(c.one([1, 0.5]))); p.call('glClear', GL.DEPTH_BUFFER_BIT); for (let i = 0; i < 4; i++) { p.call('glDepthFunc', i === 0 ? GL.ALWAYS : c.one(COMPARE)); p.call('glDepthMask', c.one([1, 1, 0])); each(p, GL.TRIANGLES, 3, () => { colour(p, c); spot(p, c, c.from(-16, 16) / 16); }); } },
  'a range of depths and an offset': (p, c) => { set(p, true, GL.DEPTH_TEST); set(p, true, GL.POLYGON_OFFSET_FILL); p.call('glDepthRange', ...d(c.below(9) / 16), ...d(c.from(8, 16) / 16)); for (let i = 0; i < 3; i++) { p.call('glPolygonOffset', f(c.from(-2, 2)), f(c.from(-2, 2))); each(p, GL.TRIANGLES, 3, (k) => { p.call('glColor3ub', i * 80, 255 - i * 80, 99); p.call('glVertex3f', f([0, 48, 24][k]), f([0, 0, 48][k] + i), f(k / 8)); }); } },
  'colours blended': (p, c) => { wipe(p, 0.25, 0.5, 0.75, 0.5); for (let i = 0; i < 4; i++) { set(p, true, GL.BLEND); p.call('glBlendFunc', c.one(FROM), c.one(TO)); p.call('glShadeModel', GL.FLAT); each(p, GL.TRIANGLES, 3, () => { colour(p, c); spot(p, c); }); } },
  'colours blended by their alpha': (p, c) => { wipe(p, 0.25, 0.5, 0.75, 0.5); set(p, true, GL.BLEND); p.call('glBlendFunc', GL.SRC_ALPHA, c.one([GL.ONE, GL.ONE_MINUS_SRC_ALPHA])); each(p, GL.TRIANGLES, 6, () => { colour(p, c); spot(p, c); }); },
  'alphas compared': (p, c) => { set(p, true, GL.ALPHA_TEST); p.call('glAlphaFunc', c.one(COMPARE), f(part(c))); each(p, GL.TRIANGLES, 6, () => { colour(p, c); spot(p, c); }); },
  'a stencil': (p, c) => { set(p, true, GL.STENCIL_TEST); set(p, true, GL.DEPTH_TEST); const OPS = [GL.KEEP, GL.ZERO, GL.REPLACE, GL.INCR, GL.DECR, GL.INVERT]; p.call('glShadeModel', GL.FLAT); for (let i = 0; i < 5; i++) { p.call('glStencilFunc', i < 2 ? GL.ALWAYS : c.one(COMPARE), c.below(4), 255); p.call('glStencilOp', c.one(OPS), c.one(OPS), i < 2 ? GL.REPLACE : c.one(OPS)); each(p, GL.TRIANGLES, 3, () => { colour(p, c); spot(p, c, c.from(-8, 8) / 16); }); } p.call('glReadPixels', 0, 0, SIDE, SIDE, GL.STENCIL_INDEX, GL.UNSIGNED_BYTE, p.tell(SIDE * SIDE)); },
  'a part of the picture': (p, c) => { set(p, true, GL.SCISSOR_TEST); p.call('glScissor', c.below(20), c.below(20), c.below(30), c.below(30)); wipe(p, 0, 0, 1); each(p, GL.TRIANGLES, 6, () => { colour(p, c); spot(p, c); }); },
  'some of the colours': (p, c) => { wipe(p, 0.5, 0.5, 0.5); p.call('glColorMask', c.below(2), c.below(2), c.below(2), 1); each(p, GL.TRIANGLES, 6, () => { colour(p, c); spot(p, c); }); wipe(p, 0.2, 0.3, 0.4); },
  'operations on bits': (p, c) => { wipe(p, 0.3, 0.6, 0.9); set(p, true, GL.COLOR_LOGIC_OP); p.call('glShadeModel', GL.FLAT); for (let i = 0; i < 3; i++) { p.call('glLogicOp', 0x1500 + c.below(16)); each(p, GL.TRIANGLES, 3, () => { colour(p, c); spot(p, c); }); } },
  'fog': (p, c) => { set(p, true, GL.FOG); p.call('glFogi', GL.FOG_MODE, c.one([GL.LINEAR, GL.EXP, GL.EXP2])); p.call('glFogf', GL.FOG_DENSITY, f(c.from(1, 24) / 8)); p.call('glFogf', GL.FOG_START, f(-0.5)); p.call('glFogf', GL.FOG_END, f(0.75)); p.call('glFogfv', GL.FOG_COLOR, floats(0.25, 0.5, 1, 1)); p.call('glHint', GL.FOG_HINT, c.one([GL.NICEST, GL.FASTEST])); each(p, GL.TRIANGLES, 6, () => { colour(p, c); spot(p, c, c.from(-16, 16) / 16); }); },
  'another viewport': (p, c) => { p.call('glViewport', c.from(-5, 9), c.from(-5, 9), c.from(10, 60), c.from(10, 60)); each(p, GL.TRIANGLES, 6, () => { colour(p, c); spot(p, c); }); each(p, GL.LINES, 4, () => { colour(p, c); spot(p, c); }); },
  'planes that cut': (p, c) => { for (const i of [0, 1]) { p.call('glClipPlane', GL.CLIP_PLANE0 + i, new Uint8Array(Float64Array.of(c.from(-2, 2), c.from(-2, 2), 0, c.from(0, 40)).buffer)); set(p, true, GL.CLIP_PLANE0 + i); } each(p, GL.TRIANGLES, 6, () => { colour(p, c); spot(p, c); }); each(p, GL.LINES, 4, () => { colour(p, c); spot(p, c); }); },
});

const FORMS: [number, number][] = [[GL.RGBA, 4], [GL.RGB, 3], [GL.LUMINANCE, 1], [GL.LUMINANCE_ALPHA, 2], [GL.ALPHA, 1], [GL.BGRA, 4], [GL.BGR, 3]];
// A texture of w by h texels at random, with neighbours that are alike in blocks.
function texture(p: Program, c: Chance, w: number, h: number, filter = GL.NEAREST as number, form = FORMS[0], inside: number = form[0]): void {
  set(p, true, GL.TEXTURE_2D);
  p.call('glPixelStorei', GL.UNPACK_ALIGNMENT, 1);
  p.call('glTexImage2D', GL.TEXTURE_2D, 0, inside, w, h, 0, form[0], GL.UNSIGNED_BYTE, noise(c.below(100000), w * h * form[1]));
  p.call('glTexParameteri', GL.TEXTURE_2D, GL.TEXTURE_MAG_FILTER, filter);
  p.call('glTexParameteri', GL.TEXTURE_2D, GL.TEXTURE_MIN_FILTER, filter);
}
const mapped = (p: Program, c: Chance, most = 1): void => { p.call('glTexCoord2f', f(c.from(-16 * (most - 1), 16 * most) / 16), f(c.from(-16 * (most - 1), 16 * most) / 16)); };
const perspective = (p: Program): void => { p.call('glMatrixMode', GL.PROJECTION); p.call('glLoadIdentity'); p.call('gluPerspective', ...d(60), ...d(1), ...d(0.5), ...d(20)); p.call('glMatrixMode', GL.MODELVIEW); };
const far = (c: Chance): [number, number, number] => [f(c.from(-32, 32) / 16), f(c.from(-32, 32) / 16), f(-c.from(8, 80) / 16)];
const textures = pictures('OpenGL: textures', 3, 4, {
  'texels as large dots': (p, c) => { texture(p, c, 8, 8); p.call('glTexEnvi', GL.TEXTURE_ENV, GL.TEXTURE_ENV_MODE, GL.REPLACE); each(p, GL.TRIANGLES, 6, () => { mapped(p, c); spot(p, c); }); },
  'an upright picture': (p, c) => { texture(p, c, 32, 32, c.one([GL.NEAREST, GL.LINEAR])); const [x, y] = [c.below(10), c.below(10)]; for (const [i, j] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { if (i + j === 0) p.call('glBegin', GL.QUADS); p.call('glTexCoord2f', f(i), f(j)); p.call('glVertex2f', f(x + i * 32), f(y + j * 32)); } p.call('glEnd'); },
  'texels mixed': (p, c) => { texture(p, c, 8, 8, GL.LINEAR); p.call('glTexEnvi', GL.TEXTURE_ENV, GL.TEXTURE_ENV_MODE, GL.REPLACE); p.call('glTexParameteri', GL.TEXTURE_2D, GL.TEXTURE_WRAP_S, c.one([GL.CLAMP, GL.REPEAT])); p.call('glTexParameteri', GL.TEXTURE_2D, GL.TEXTURE_WRAP_T, c.one([GL.CLAMP, GL.REPEAT])); p.call('glTexParameterfv', GL.TEXTURE_2D, GL.TEXTURE_BORDER_COLOR, floats(1, 0.5, 0.25, 1)); each(p, GL.TRIANGLES, 3, () => { mapped(p, c, 2); spot(p, c); }); },
  'repeated or not': (p, c) => { texture(p, c, 8, 4); p.call('glTexParameteri', GL.TEXTURE_2D, GL.TEXTURE_WRAP_S, c.one([GL.CLAMP, GL.REPEAT])); p.call('glTexParameteri', GL.TEXTURE_2D, GL.TEXTURE_WRAP_T, c.one([GL.CLAMP, GL.REPEAT])); each(p, GL.TRIANGLES, 6, () => { mapped(p, c, 3); spot(p, c); }); },
  'forms of texels': (p, c) => { const form = c.one(FORMS); texture(p, c, 8, 8, GL.NEAREST, form, form[0] === GL.BGRA ? GL.RGBA : form[0] === GL.BGR ? GL.RGB : form[0]); p.call('glTexEnvi', GL.TEXTURE_ENV, GL.TEXTURE_ENV_MODE, c.one([GL.MODULATE, GL.REPLACE])); p.call('glShadeModel', GL.FLAT); colour(p, c); each(p, GL.TRIANGLES, 6, () => { mapped(p, c); spot(p, c); }); p.call('glGetTexImage', GL.TEXTURE_2D, 0, GL.RGBA, GL.UNSIGNED_BYTE, p.tell(256)); },
  'ways to put a texture on a colour': (p, c) => { wipe(p, 0.25, 0.5, 0.75, 0.5); texture(p, c, 8, 8, GL.NEAREST, FORMS[c.below(5)]); p.call('glTexEnvi', GL.TEXTURE_ENV, GL.TEXTURE_ENV_MODE, c.one([GL.MODULATE, GL.DECAL, GL.BLEND, GL.REPLACE])); p.call('glTexEnvfv', GL.TEXTURE_ENV, GL.TEXTURE_ENV_COLOR, floats(0.25, 0.75, 0.5, 0.125)); set(p, true, GL.BLEND); p.call('glBlendFunc', GL.SRC_ALPHA, GL.ONE_MINUS_SRC_ALPHA); each(p, GL.TRIANGLES, 6, () => { colour(p, c); mapped(p, c); spot(p, c); }); },
  'smaller levels': (p, c) => { texture(p, c, 16, 16, GL.NEAREST); for (let l = 1; l < 5; l++) p.call('glTexImage2D', GL.TEXTURE_2D, l, GL.RGBA, 16 >> l, 16 >> l, 0, GL.RGBA, GL.UNSIGNED_BYTE, noise(l, (16 >> l) ** 2 * 4)); p.call('glTexParameteri', GL.TEXTURE_2D, GL.TEXTURE_MIN_FILTER, GL.NEAREST_MIPMAP_NEAREST + c.below(4)); p.call('glTexEnvi', GL.TEXTURE_ENV, GL.TEXTURE_ENV_MODE, GL.REPLACE); each(p, GL.TRIANGLES, 6, () => { mapped(p, c, 4); spot(p, c); }); },
  'a texture seen at an angle': (p, c) => { perspective(p); texture(p, c, 8, 8, c.one([GL.NEAREST, GL.LINEAR])); p.call('glTexEnvi', GL.TEXTURE_ENV, GL.TEXTURE_ENV_MODE, GL.REPLACE); each(p, GL.TRIANGLES, 6, () => { mapped(p, c, 2); p.call('glVertex3f', ...far(c)); }); },
  'triangles seen at an angle': (p, c) => { perspective(p); set(p, true, GL.DEPTH_TEST); each(p, GL.TRIANGLES, 12, () => { colour(p, c); p.call('glVertex3f', ...far(c)); }); },
  'a texture copied from the picture': (p, c) => { each(p, GL.TRIANGLES, 9, () => { colour(p, c); spot(p, c); }); texture(p, c, 32, 32); p.call('glCopyTexImage2D', GL.TEXTURE_2D, 0, GL.RGB, 4, 4, 32, 32, 0); p.call('glTexEnvi', GL.TEXTURE_ENV, GL.TEXTURE_ENV_MODE, GL.REPLACE); each(p, GL.TRIANGLES, 3, () => { mapped(p, c); spot(p, c); }); p.call('glCopyTexSubImage2D', GL.TEXTURE_2D, 0, 5, 6, 9, 10, 11, 12); p.call('glGetTexImage', GL.TEXTURE_2D, 0, GL.RGBA, GL.UNSIGNED_BYTE, p.tell(4096)); },
  'coordinates that OpenGL counts': (p, c) => { texture(p, c, 8, 8); const mode = c.one([GL.EYE_LINEAR, GL.OBJECT_LINEAR, GL.SPHERE_MAP]); for (const [on, axis] of [[GL.TEXTURE_GEN_S, GL.S], [GL.TEXTURE_GEN_T, GL.T]]) { set(p, true, on); p.call('glTexGeni', axis, GL.TEXTURE_GEN_MODE, mode); for (const plane of [GL.OBJECT_PLANE, GL.EYE_PLANE]) p.call('glTexGenfv', axis, plane, floats(c.below(9) / 64, c.below(9) / 64, 0, c.below(9) / 16)); } each(p, GL.TRIANGLES, 6, () => { p.call('glNormal3f', f(c.from(-4, 4) / 4), f(c.from(-4, 4) / 4), f(1)); spot(p, c); }); },
});

const lights = pictures('OpenGL: light', 4, 6, {
  'light on corners': (p, c) => {
    perspective(p);
    set(p, true, GL.LIGHTING); set(p, true, GL.DEPTH_TEST);
    set(p, c.below(2) === 1, GL.NORMALIZE);
    if (c.below(3) === 0) p.call('glLightModeli', GL.LIGHT_MODEL_TWO_SIDE, 1);
    if (c.below(3) === 0) p.call('glLightModeli', GL.LIGHT_MODEL_LOCAL_VIEWER, 1);
    if (c.below(2) === 0) { set(p, true, GL.COLOR_MATERIAL); p.call('glColorMaterial', GL.FRONT_AND_BACK, c.one([GL.AMBIENT_AND_DIFFUSE, GL.DIFFUSE, GL.EMISSION])); }
    const four = (): Uint8Array => floats(part(c), part(c), part(c), 1);
    for (const l of [0, 1]) {
      set(p, true, GL.LIGHT0 + l);
      p.call('glLightfv', GL.LIGHT0 + l, GL.POSITION, floats(c.from(-4, 4), c.from(-4, 4), c.from(0, 4), c.below(2)));
      p.call('glLightfv', GL.LIGHT0 + l, GL.DIFFUSE, four());
      p.call('glLightfv', GL.LIGHT0 + l, GL.AMBIENT, floats(0.1, 0, 0.1, 1));
      p.call('glLightfv', GL.LIGHT0 + l, GL.SPECULAR, four());
      if (l === 1) { p.call('glLightf', GL.LIGHT0 + l, GL.LINEAR_ATTENUATION, f(c.below(4) / 8)); p.call('glLightf', GL.LIGHT0 + l, GL.SPOT_CUTOFF, f(c.one([180, 30, 60]))); p.call('glLightf', GL.LIGHT0 + l, GL.SPOT_EXPONENT, f(c.below(9))); }
    }
    p.call('glMaterialfv', GL.FRONT, GL.SPECULAR, four()); p.call('glMaterialf', GL.FRONT, GL.SHININESS, f(c.from(1, 40))); p.call('glMaterialfv', GL.FRONT_AND_BACK, GL.DIFFUSE, four());
    each(p, GL.TRIANGLES, 12, () => { colour(p, c); p.call('glNormal3f', f(c.from(-4, 4) / 4), f(c.from(-4, 4) / 4), f(c.from(1, 4) / 4)); p.call('glVertex3f', ...far(c)); });
  },
});

// Pictures of a fixed form copied to and from the program's memory.
const dots = pictures('OpenGL: rectangles of dots', 5, 4, {
  'dots drawn': (p, c) => { const form = c.one(FORMS); p.call('glPixelStorei', GL.UNPACK_ALIGNMENT, c.one([1, 4])); p.call('glRasterPos2f', f(place(c, 20)), f(place(c, 20))); if (c.below(2)) p.call('glPixelZoom', f(c.one([1, 2, -1, 1.5])), f(c.one([1, 2, -1, 1.5]))); p.call('glDrawPixels', 15, 11, form[0], GL.UNSIGNED_BYTE, noise(c.below(1000), 1024)); },
  'a pattern of bits': (p, c) => { for (let i = 0; i < 4; i++) { colour(p, c); p.call('glRasterPos2f', f(place(c, 30) + 4), f(place(c, 30) + 4)); p.call('glPixelStorei', GL.UNPACK_ALIGNMENT, c.one([1, 4])); p.call('glBitmap', 13, 9, f(c.below(3)), f(c.below(3)), f(14), f(0), noise(i, 64)); } p.call('glGetFloatv', 0xB07, p.tell(16, 'reals')); },
  'dots copied': (p, c) => { each(p, GL.TRIANGLES, 9, () => { colour(p, c); spot(p, c); }); p.call('glRasterPos2i', c.below(20), c.below(20)); p.call('glCopyPixels', c.below(20), c.below(20), 20, 15, 0x1800); },
  'dots read': (p, c) => { wipe(p, 0.2, 0.4, 0.6, 0.8); set(p, true, GL.DEPTH_TEST); each(p, GL.TRIANGLES, 6, () => { colour(p, c); spot(p, c, c.from(-16, 16) / 16); }); for (const [form, n] of FORMS) p.call('glReadPixels', 5, 6, 9, 7, form, GL.UNSIGNED_BYTE, p.tell(12 * 7 * n, 'bytes')); p.call('glReadPixels', 5, 6, 9, 7, GL.RGB, GL.FLOAT, p.tell(9 * 7 * 12, 'reals')); p.call('glReadPixels', 5, 6, 9, 7, GL.DEPTH_COMPONENT, GL.FLOAT, p.tell(9 * 7 * 4, 'reals')); },
});

// What a function tells in one byte.
const truth = (p: Program, name: string, ...args: Argument[]): void => { p.copy(p.call(name, ...args).at, 1); };
const read = (p: Program, what: number, n: number): void => { p.call('glGetFloatv', what, p.tell(n * 4, 'reals')); };
const state: Sheet = {
  name: 'OpenGL: what a program is told',
  make(p) {
    const on = begin(p);
    for (const s of [0x1F00, 0x1F01, 0x1F02, 0x1F03]) p.string(p.call('glGetString', s), 200);
    for (const s of [100800, 100801]) p.string(p.call('gluGetString', s), 64);
    p.string(p.call('gluErrorString', 0x500), 64);
    p.end('names');
    const n = p.value('DescribePixelFormat', on.dc, 1, 40, p.tell(40));
    p.end('the forms of dots of a bitmap');
    void n;
    for (let i = 1; i <= 40; i++) { p.value('DescribePixelFormat', on.dc, i, 40, p.tell(40)); p.end(`form ${i}`); }
    const window = p.call('GetDC', p.call('CreateWindowExA', 0, 'STATIC', 'UGM', 0x90000000, 0, 0, 64, 64, 0, 0, 0, 0));
    for (const [flags, colours, alpha, z, stencil] of [[0x25, 32, 0, 24, 8], [0x25, 16, 0, 16, 0], [0x25, 24, 8, 32, 0], [0x24, 32, 0, 24, 0], [0x25, 8, 0, 16, 0], [0x25, 32, 0, 0, 0]]) {
      const form = joined(halves(40, 1), words(flags), Uint8Array.of(0, colours, 0, 0, 0, 0, 0, 0, alpha, 0, 0, 0, 0, 0, 0, z, stencil, 0, 0, 0), words(0, 0, 0));
      const chosen = p.value('ChoosePixelFormat', window, form);
      p.value('DescribePixelFormat', window, chosen, 40, p.tell(40));
      p.end(`the form chosen for a window with ${colours} bits of colour, ${z} of depth and the flags ${flags}`);
    }
    for (const what of [0xB00, 0xB02, 0xB03, 0xB07, 0xBA2, 0xBA6, 0xBA7, 0xBA8, 0xC10, 0xC22, 0xB73, 0xB70, 0xB66, 0xB53, 0x1004, 0xB72]) read(p, what, 16);
    p.end('what a new context has');
    for (const what of [0xD33, 0xD31, 0xD32, 0xD34, 0xD35, 0xD36, 0xD37, 0xD38, 0xD39, 0xD3A, 0xB31, 0xD52, 0xD53, 0xD54, 0xD55, 0xD56, 0xD57, 0xD58, 0xC32, 0xB12, 0xB13, 0xB22, 0xB23, 0xD50, 0xC01, 0xC02, 0xB40, 0xB45, 0xB46, 0xB54, 0x8069]) p.call('glGetIntegerv', what, p.tell(16));
    p.end('its limits');
    for (const what of Object.values(GL).filter((v) => v >= 0xB20 && v < 0x9000 && ![0x1000].includes(v))) { truth(p, 'glIsEnabled', what); p.value('glGetError'); }
    p.end('what is on and what is not');
    finish(p, on);
  },
};

const matrices: Sheet = {
  name: 'OpenGL: matrices',
  make(p) {
    const on = begin(p);
    for (let i = 0; i < 12; i++) {
      const c = chance(600 + i);
      const n = (): number => c.from(-64, 64) / 16;
      p.call('glMatrixMode', GL.MODELVIEW);
      p.call('glLoadIdentity');
      for (let k = 0; k < 4; k++) {
        const x = [n(), n(), n()];
        switch (c.below(8)) {
          case 0: p.call('glTranslatef', ...x.map(f)); break;
          case 1: p.call('glScalef', ...x.map(f)); break;
          case 2: p.call('glRotatef', f(c.from(-360, 360)), ...x.map(f)); break;
          case 3: p.call('glRotatef', f(c.from(-360, 360)), ...c.one([[1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, -1]]).map(f)); break;
          case 4: p.call('glMultMatrixf', floats(...Array.from({ length: 16 }, n))); break;
          case 5: p.call('glRotated', ...d(c.from(-90, 90)), ...x.flatMap(d)); break;
          case 6: p.call('glPushMatrix'); break;
          default: p.call('glTranslated', ...x.flatMap(d));
        }
      }
      read(p, 0xBA6, 16);
      p.call('glPopMatrix');
      read(p, 0xBA6, 16);
      p.value('glGetError');
      p.call('glMatrixMode', GL.PROJECTION);
      p.call('glLoadIdentity');
      if (i % 4 === 0) p.call('glFrustum', ...d(n() - 5), ...d(n() + 5), ...d(-1), ...d(2), ...d(1), ...d(9));
      if (i % 4 === 1) p.call('glOrtho', ...d(n() - 5), ...d(n() + 5), ...d(-1), ...d(2), ...d(1), ...d(9));
      if (i % 4 === 2) p.call('gluPerspective', ...d(c.from(20, 90)), ...d(4 / 3), ...d(0.1), ...d(100));
      if (i % 4 === 3) p.call('gluOrtho2D', ...d(n() - 5), ...d(n() + 5), ...d(-1), ...d(2));
      read(p, 0xBA7, 16);
      p.call('gluLookAt', ...[n(), n(), n(), n(), n(), n(), 0, 1, 0].flatMap(d));
      read(p, 0xBA7, 16);
      p.value('glGetError');
      p.end(`matrices ${i + 1}`);
    }
    finish(p, on);
  },
};

const lists: Sheet = {
  name: 'OpenGL: lists, arrays and what is kept',
  make(p) {
    const picture = (name: string, seed: number, draw: Draw): void => {
      const on = begin(p);
      flat(p);
      wipe(p);
      draw(p, chance(seed), on);
      p.value('glGetError');
      shown(p, on);
      finish(p, on);
      p.end(name);
    };
    const triangle = (c: Chance): void => each(p, GL.TRIANGLES, 3, () => { colour(p, c); spot(p, c); });
    picture('a list that is called', 1, (_, c) => {
      const list = p.value('glGenLists', 3);
      p.call('glNewList', list, GL.COMPILE); p.call('glPushMatrix'); p.call('glTranslatef', f(5), f(6), f(0)); triangle(c); p.call('glPopMatrix'); p.call('glEndList');
      p.call('glCallList', list); p.call('glRotatef', f(30), f(0), f(0), f(1)); p.call('glScalef', f(0.5), f(0.5), f(1)); p.call('glCallList', list);
      truth(p, 'glIsList', list); truth(p, 'glIsList', 77); p.value('glGetError');
    });
    picture('lists called by lists, and by a text', 2, (_, c) => {
      p.call('glNewList', 1, GL.COMPILE); triangle(c); p.call('glEndList');
      p.call('glNewList', 2, GL.COMPILE_AND_EXECUTE); p.call('glTranslatef', f(9), f(0), f(0)); p.call('glCallList', 1); p.call('glEndList');
      p.call('glListBase', 1); p.call('glCallLists', 2, GL.UNSIGNED_BYTE, Uint8Array.of(0, 1)); p.call('glDeleteLists', 1, 1); p.call('glCallList', 1); truth(p, 'glIsList', 1); p.value('glGenLists', 2);
    });
    picture('arrays', 3, (_, c) => {
      const at = Array.from({ length: 24 }, () => f(place(c)));
      p.call('glEnableClientState', GL.VERTEX_ARRAY); p.call('glEnableClientState', GL.COLOR_ARRAY);
      p.call('glVertexPointer', 2, GL.FLOAT, 0, words(...at)); p.call('glColorPointer', 4, GL.UNSIGNED_BYTE, 0, noise(3, 48));
      p.call('glDrawArrays', GL.TRIANGLES, 0, 6); p.call('glDrawElements', GL.LINE_LOOP, 5, GL.UNSIGNED_SHORT, halves(3, 7, 8, 1, 11, 0)); each(p, GL.TRIANGLES, 3, (i) => p.call('glArrayElement', 9 + i));
      p.call('glInterleavedArrays', 0x2A25, 0, joined(floats(1, 0, 0), floats(4, 4, 0), floats(0, 1, 0), floats(20, 4, 0), floats(0, 0, 1), floats(4, 20, 0))); p.call('glDrawArrays', GL.TRIANGLES, 0, 3);
    });
    picture('numbers of other kinds', 4, () => {
      each(p, GL.TRIANGLES, 6, (i) => {
        if (i === 0) p.call('glColor3b', 127, -128 >>> 0, 0); if (i === 1) p.call('glColor4us', 65535, 32768, 0, 0); if (i === 2) p.call('glColor3dv', new Uint8Array(Float64Array.of(0.1, 0.9, 2).buffer)); if (i === 3) p.call('glColor3i', 0x7FFFFFFF, 0, 0x40000000); if (i === 4) p.call('glColor4ubv', Uint8Array.of(9, 99, 199, 255)); if (i === 5) p.call('glColor3s', 32767, 0x4000, 0);
        const [x, y] = [[2, 3], [40, 5], [6, 44], [45, 47], [20, 46], [46, 12]][i];
        if (i === 0) p.call('glVertex2i', x, y); if (i === 1) p.call('glVertex2s', x, y); if (i === 2) p.call('glVertex3d', ...d(x), ...d(y), ...d(0)); if (i === 3) p.call('glVertex4f', f(x * 2), f(y * 2), f(0), f(2)); if (i === 4) p.call('glVertex2dv', new Uint8Array(Float64Array.of(x, y).buffer)); if (i === 5) p.call('glVertex3sv', halves(x, y, 0));
      });
      read(p, 0xB00, 4);
    });
    picture('what is kept and brought back', 5, (_, c) => {
      p.call('glColor3f', ...all(1, 0, 1).slice(0, 3)); p.call('glPushAttrib', 0xFFFFF); p.call('glColor3f', ...all(0, 1, 0).slice(0, 3)); set(p, true, GL.BLEND); p.call('glLineWidth', f(4)); p.call('glPopAttrib'); truth(p, 'glIsEnabled', GL.BLEND); read(p, 0xB21, 1); triangle(c); read(p, 0xB00, 4); p.call('glPopAttrib'); p.value('glGetError'); p.call('glPushAttrib', 1); read(p, 0xBB0, 1);
    });
    picture('mistakes', 6, () => {
      for (const [name, ...args] of [['glEnable', 0x1234], ['glBegin', 77], ['glEnd'], ['glPopMatrix'], ['glBlendFunc', 5, 5], ['glDepthFunc', 1], ['glLineWidth', f(0)], ['glPointSize', f(-1)], ['glViewport', 0, 0, 0xFFFFFFFF, 1], ['glTexParameteri', GL.TEXTURE_2D, 5, 5], ['glCallList', 0], ['glNewList', 0, GL.COMPILE], ['glEndList'], ['glMatrixMode', 7], ['glShadeModel', 9], ['glClear', 0xFFFF], ['glGenTextures', 0xFFFFFFFF, 0], ['glPixelStorei', GL.UNPACK_ALIGNMENT, 3], ['glTexImage2D', GL.TEXTURE_2D, 0, 4, 5, 5, 0, GL.RGBA, GL.UNSIGNED_BYTE, 0], ['glTexImage2D', GL.TEXTURE_2D, 0, 4, 2048, 2048, 0, GL.RGBA, GL.UNSIGNED_BYTE, 0], ['glGetIntegerv', 0x9999, 0]] as [string, ...Argument[]][]) { p.call(name, ...args); p.value('glGetError'); }
      p.call('glBegin', GL.TRIANGLES); p.call('glEnable', GL.BLEND); p.value('glGetError'); p.call('glEnd'); p.value('glGetError'); p.value('glGetError');
    });
    picture('textures by name', 7, (_, c) => {
      const names = p.tell(12); p.call('glGenTextures', 3, names); truth(p, 'glIsTexture', { at: names }); p.call('glBindTexture', GL.TEXTURE_2D, { at: names }); texture(p, c, 4, 4); p.call('glBindTexture', GL.TEXTURE_2D, { at: names + 4 }); texture(p, c, 4, 4); truth(p, 'glIsTexture', { at: names }); for (const i of [1, 0]) { p.call('glBindTexture', GL.TEXTURE_2D, { at: names + 4 * i }); each(p, GL.TRIANGLES, 3, () => { mapped(p, c); spot(p, c); }); }
      p.call('glDeleteTextures', 1, names); each(p, GL.TRIANGLES, 3, () => { mapped(p, c); spot(p, c); }); p.call('glGetIntegerv', 0x8069, p.tell(4)); p.call('glTexSubImage2D', GL.TEXTURE_2D, 0, 0, 0, 1, 1, GL.RGBA, GL.UNSIGNED_BYTE, noise(1, 4)); p.value('glGetError'); for (const what of [0x1000, 0x1001, 0x1003, 0x1005]) p.call('glGetTexLevelParameteriv', GL.TEXTURE_2D, 0, what, p.tell(4));
    });
    picture('levels made by GLU', 8, (_, c) => {
      set(p, true, GL.TEXTURE_2D); p.value('gluBuild2DMipmaps', GL.TEXTURE_2D, 3, 16, 16, GL.RGB, GL.UNSIGNED_BYTE, noise(9, 768)); p.call('glTexEnvi', GL.TEXTURE_ENV, GL.TEXTURE_ENV_MODE, GL.REPLACE);
      for (const l of [1, 2, 3, 4]) p.call('glGetTexImage', GL.TEXTURE_2D, l, GL.RGBA, GL.UNSIGNED_BYTE, p.tell((16 >> l) ** 2 * 4, 'bytes')); p.value('gluBuild2DMipmaps', GL.TEXTURE_2D, 4, 13, 9, GL.RGBA, GL.UNSIGNED_BYTE, noise(9, 768)); p.call('glGetTexImage', GL.TEXTURE_2D, 0, GL.RGBA, GL.UNSIGNED_BYTE, p.tell(1024, 'bytes')); void c;
    });
    picture('a sphere, a cylinder and a disk', 9, () => {
      perspective(p); p.call('glTranslatef', f(0), f(0), f(-4)); set(p, true, GL.LIGHTING); set(p, true, GL.LIGHT0); set(p, true, GL.DEPTH_TEST);
      const q = p.call('gluNewQuadric'); p.call('gluQuadricTexture', q, 1); p.call('gluSphere', q, ...d(0.8), 10, 8); p.call('glRotatef', f(60), f(1), f(1), f(0)); p.call('gluCylinder', q, ...d(0.3), ...d(0.5), ...d(1.8), 8, 3); p.call('glTranslatef', f(-1), f(0), f(0)); p.call('gluDisk', q, ...d(0.2), ...d(0.7), 9, 2); p.call('gluDeleteQuadric', q);
    });
    picture('places on the screen', 10, (_, c) => {
      const m = p.space(128), n = p.space(128), v = p.space(16); perspective(p); p.call('glTranslatef', f(1), f(2), f(-5)); p.call('glGetDoublev', 0xBA6, m); p.call('glGetDoublev', 0xBA7, n); p.call('glGetIntegerv', 0xBA2, v);
      for (let i = 0; i < 3; i++) { const x = [c.from(-9, 9) / 8, c.from(-9, 9) / 8, c.from(-9, 9) / 8].flatMap(d); p.value('gluProject', ...x, m, n, v, p.tell(8, 'doubles'), p.tell(8, 'doubles'), p.tell(8, 'doubles')); p.value('gluUnProject', ...[c.below(40), c.below(40), 0.5].flatMap(d), m, n, v, p.tell(8, 'doubles'), p.tell(8, 'doubles'), p.tell(8, 'doubles')); }
    });
    picture('letters of a font as lists', 11, (_p, _c, on) => {
      p.value('wglUseFontBitmapsA', on.dc, 32, 96, 1000); truth(p, 'glIsList', 1000); truth(p, 'glIsList', 1095); truth(p, 'glIsList', 1096);
    });
  },
};

// Pictures whose colours say what they were made of: the place in a texture, its level, how glossy.
const plain = (p: Program, l: number, side: number, texel: (x: number, y: number) => number[]): void => {
  p.call('glTexImage2D', GL.TEXTURE_2D, l, GL.RGBA, side, side, 0, GL.RGBA, GL.UNSIGNED_BYTE, Uint8Array.from(Array.from({ length: side * side }, (_, i) => texel(i % side, Math.floor(i / side))).flat()));
};
const nearest = (p: Program): void => { set(p, true, GL.TEXTURE_2D); for (const w of [GL.TEXTURE_MAG_FILTER, GL.TEXTURE_MIN_FILTER]) p.call('glTexParameteri', GL.TEXTURE_2D, w, GL.NEAREST); };
const closer = pictures('OpenGL: textures, fog and gloss closer', 9, 6, {
  'places in a texture': (p, c) => { perspective(p); nearest(p); plain(p, 0, 64, (x, y) => [x * 4, y * 4, 255, 255]); p.call('glTexEnvi', GL.TEXTURE_ENV, GL.TEXTURE_ENV_MODE, GL.REPLACE); each(p, GL.TRIANGLES, 3, () => { mapped(p, c, 2); p.call('glVertex3f', ...far(c)); }); },
  'places in a texture on a floor': (p, c) => { perspective(p); nearest(p); plain(p, 0, 64, (x, y) => [x * 4, y * 4, 255, 255]); p.call('glTexEnvi', GL.TEXTURE_ENV, GL.TEXTURE_ENV_MODE, GL.REPLACE); const [a, b] = [c.from(1, 8) / 8, c.from(8, 40) / 8]; for (const [x, z, u, v] of [[-2, -a, 0, 0], [2, -a, 1, 0], [2, -a - b, 1, 1], [-2, -a - b, 0, 1]]) { if (u + v === 0) p.call('glBegin', GL.QUADS); p.call('glTexCoord2f', f(u), f(v)); p.call('glVertex3f', f(x), f(-0.5), f(z)); } p.call('glEnd'); },
  'fog and a texture': (p, c) => { set(p, true, GL.FOG); p.call('glFogi', GL.FOG_MODE, c.one([GL.LINEAR, GL.EXP])); p.call('glFogf', GL.FOG_START, f(-0.5)); p.call('glFogf', GL.FOG_END, f(0.75)); p.call('glFogfv', GL.FOG_COLOR, floats(0.25, 0.5, 1, 1)); p.call('glHint', GL.FOG_HINT, c.one([GL.FASTEST, GL.NICEST, 0x1100])); if (c.below(4) !== 0) { nearest(p); plain(p, 0, 2, (x, y) => [x * 100 + 100, y * 200, 50, 255]); } each(p, GL.TRIANGLES, 6, () => { mapped(p, c); colour(p, c); spot(p, c, c.from(-16, 16) / 16); }); },
  'fog without a hint': (p, c) => { set(p, true, GL.FOG); p.call('glFogi', GL.FOG_MODE, c.one([GL.LINEAR, GL.EXP])); p.call('glFogf', GL.FOG_START, f(-0.5)); p.call('glFogf', GL.FOG_END, f(0.75)); p.call('glFogfv', GL.FOG_COLOR, floats(0.25, 0.5, 1, 1)); each(p, GL.TRIANGLES, 6, () => { colour(p, c); spot(p, c, c.from(-16, 16) / 16); }); },
  'levels': (p, c) => { nearest(p); for (let l = 0; l < 7; l++) plain(p, l, 64 >> l, () => [l * 40, 255 - l * 40, 7, 255]); p.call('glTexParameteri', GL.TEXTURE_2D, GL.TEXTURE_MIN_FILTER, c.one([GL.NEAREST_MIPMAP_NEAREST, GL.NEAREST_MIPMAP_LINEAR, GL.LINEAR_MIPMAP_LINEAR])); p.call('glTexEnvi', GL.TEXTURE_ENV, GL.TEXTURE_ENV_MODE, GL.REPLACE); if (c.below(2) === 0) { perspective(p); each(p, GL.TRIANGLES, 6, () => { mapped(p, c, 2); p.call('glVertex3f', ...far(c)); }); } else each(p, GL.TRIANGLES, 12, () => { mapped(p, c, 4); spot(p, c); }); },
  'blending with a texture': (p, c) => { wipe(p, 0.25, 0.5, 0.75, 0.5); set(p, true, GL.BLEND); nearest(p); const form = c.one([GL.RGB, GL.RGBA]); p.call('glPixelStorei', GL.UNPACK_ALIGNMENT, 1); p.call('glTexImage2D', GL.TEXTURE_2D, 0, form, 8, 8, 0, form, GL.UNSIGNED_BYTE, noise(c.below(1000), 256)); if (c.below(2) === 0) p.call('glTexParameteri', GL.TEXTURE_2D, GL.TEXTURE_MAG_FILTER, GL.LINEAR); p.call('glBlendFunc', GL.SRC_ALPHA, c.one([GL.ONE, GL.ONE_MINUS_SRC_ALPHA])); each(p, GL.TRIANGLES, 6, () => { mapped(p, c); colour(p, c); spot(p, c); }); },
  'gloss': (p, c) => {
    set(p, true, GL.LIGHTING); set(p, true, GL.LIGHT0); p.call('glLightModelfv', GL.LIGHT_MODEL_AMBIENT, floats(0, 0, 0, 1)); p.call('glLightfv', GL.LIGHT0, GL.DIFFUSE, floats(0, 0, 0, 1)); p.call('glLightfv', GL.LIGHT0, GL.POSITION, floats(0, 0, 1, 0)); p.call('glMaterialfv', GL.FRONT, GL.SPECULAR, floats(1, 1, 1, 1));
    const from = c.below(100);
    for (let y = 0; y < 8; y++) { p.call('glMaterialf', GL.FRONT, GL.SHININESS, f([0.5, 1, 2, 5, 10, 30, 64, 128][y])); p.call('glBegin', GL.POINTS); for (let x = 0; x < 48; x++) { const e = (from * 7 + x * 21) / 1024 / (y < 4 ? 1 : 4); p.call('glNormal3f', f(Math.sin(e)), f(0), f(Math.cos(e))); p.call('glVertex2f', f(x + 0.5), f(y + 0.5)); } p.call('glEnd'); }
  },
  'places in a texture on a floor, with a hint': (p, c) => { perspective(p); nearest(p); p.call('glHint', GL.PERSPECTIVE_CORRECTION_HINT, c.one([GL.NICEST, GL.FASTEST])); plain(p, 0, 64, (x, y) => [x * 4, y * 4, 255, 255]); p.call('glTexEnvi', GL.TEXTURE_ENV, GL.TEXTURE_ENV_MODE, GL.REPLACE); const [a, b] = [c.from(1, 8) / 8, c.from(8, 40) / 8]; for (const [x, z, u, v] of [[-2, -a, 0, 0], [2, -a, 1, 0], [2, -a - b, 1, 1], [-2, -a - b, 0, 1]]) { if (u + v === 0) p.call('glBegin', GL.QUADS); p.call('glTexCoord2f', f(u), f(v)); p.call('glVertex3f', f(x), f(-0.5), f(z)); } p.call('glEnd'); },
});

export const OPENGL: Sheet[] = [state, matrices, shapes, fragments, textures, lights, dots, lists, closer];
