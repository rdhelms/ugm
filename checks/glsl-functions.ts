// Programs of UGM's own in GLSL, on machines/glsl and on Mesa's llvmpipe (MIT), which computes the picture of a graphics card on the
// processor. Each program of CASES is the body of a function that is computed for 256 dots, whose number is i; x, y and z come from a uniform, so
// that no compiler can compute with them beforehand. A program passes when all four numbers of all dots have the same 32 bits, as numbersHash takes them.
// RESULTS has the first 48 bits of the SHA-256 of Mesa's numbers; test/love.test.ts has Mesa compute them, through LÖVE 11.5, and requires exactly these.

import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { elaborate } from '../src/index.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import { RESULTS } from './glsl-results.ts';
import { unitsOfRun } from './singlestep.ts';

const one = (body: string): string => `return vec4(${body});`;
// What goes before the function, if anything, and the function's body.
export const CASES: Record<string, readonly [string, string]> = Object.fromEntries(Object.entries<string | [string, string]>({
  'the four operators': one('x + y, x - y, x * y, x / y'),
  'whole numbers': one('n + 7, n * 13, n / 7, (n + 128) % 7'),
  'natural numbers': 'uint u = uint(i) * 2654435u; return vec4(u >> 3, u / 7u, u % 1000u, u & 255u);',
  'bits': one('n >> 2, n << 3, n ^ 85, (n & 60) | 3'),
  'whole numbers of numbers': one('int(x), uint(abs(y)), float(n), int(bool(n))'),
  'comparisons': one('x < y, x <= -y, x == y, n != 5'),
  'logic': one('x < 0.0 && y < 0.0, x < 0.0 || y < 0.0, x < 0.0 ^^ y < 0.0, !(x < 0.0)'),
  'choices': one('x < y ? x : y, n > 3 ? n : -n, x > 0.0 ? sqrt(x) : 0.0, 1.0'),
  'sine': one('sin(x), sin(y), sin(x * 100.0), sin(x * 0.001)'),
  'cosine': one('cos(x), cos(y), cos(x * 100.0), cos(x * 0.001)'),
  'tangent': one('tan(x), tan(y), tan(x * 0.01), 0.0'),
  'arc sine': one('asin(z), asin(-z), acos(z), acos(-z)'),
  'arc tangent': one('atan(x), atan(y, x), atan(x * 0.01), atan(x, -1.0)'),
  'hyperbolic functions': one('sinh(x), cosh(x), tanh(x), tanh(z)'),
  'arc hyperbolic functions': one('asinh(x), acosh(1.0 + z), atanh(z * 0.5), atanh(-z * 0.5)'),
  'powers': one('pow(i * 0.1, 2.2), pow(z, 1.0 / 2.2), pow(2.0, x * 0.2), pow(i * 0.01, y)'),
  'exponentials': one('exp(x), exp2(y), exp(-i), exp2(floor(x))'),
  'logarithms': one('log(i + 0.5), log2(i + 0.5), log(i * 0.001 + 0.001), log2(i + 1.0)'),
  'roots': one('sqrt(i), inversesqrt(i + 1.0), sqrt(i * 0.013), inversesqrt(i * 0.013 + 0.1)'),
  'whole parts': one('floor(x), ceil(x), fract(x), trunc(x)'),
  'rounding': one('round(x), roundEven(i * 0.5), floor(-y), fract(-y)'),
  'remainders': one('mod(x, 3.0), mod(x, y), mod(-x, 0.7), mod(i, 5.0)'),
  'sizes and signs': one('abs(x), sign(x), abs(n), sign(n)'),
  'smallest and largest': one('min(x, y), max(x, y), clamp(x, -3.0, 7.5), min(n, 7)'),
  'mixtures': 'return mix(vec4(x, y, 1.0, 0.0), vec4(y, x, 0.0, i), z);',
  'mixtures by choice': one('mix(vec2(x, y), vec2(1.0, 2.0), bvec2(n > 0, x > y)), step(x, y), step(vec2(0.0), vec2(x)).y'),
  'smooth steps': one('smoothstep(-10.0, 10.0, x), smoothstep(0.0, 1.0, z), smoothstep(5.0, 1.0, y), 0.0'),
  'lengths': one('length(vec2(x, y)), length(vec3(x, y, 1.0)), distance(vec2(x, 0.0), vec2(1.0, y)), length(vec4(x, y, i, 1.0))'),
  'directions': one('normalize(vec3(x, y, 1.0)), dot(vec3(x, y, i), vec3(0.3, 0.59, 0.11))'),
  'cross products': one('cross(vec3(x, y, 1.0), vec3(y, 2.0, x)), dot(vec2(x, y), vec2(y, x))'),
  'reflections': one('reflect(vec2(x, y), normalize(vec2(1.0, 2.0))), faceforward(vec2(x, y), vec2(1.0, 0.0), vec2(y, 1.0))'),
  'refractions': one('refract(normalize(vec3(x, y, z)), normalize(vec3(z, i, x)), z), 0.0'),
  'angles': one('radians(x), degrees(x), radians(i), degrees(y)'),
  'numbers that are none': one('isnan(given[128] / given[128]), isinf(x / given[128]), isnan(x), isinf(y)'),
  'differences between dots': one('dFdx(x * x), dFdy(x * y), fwidth(x * x), dFdx(sin(i))'),
  'differences of vectors': one('dFdx(vec2(x * y, y)), fwidth(vec2(y, x * y))'),
  'matrices by vectors': 'mat2 m = mat2(x, y, z, x); return vec4(m * vec2(y, z), vec2(i, y) * m);',
  'matrices by matrices': 'mat3 m = mat3(x, z, y, y, x, z, z, y, x); m = m * m; return vec4(m[0], m[2][1]);',
  'large matrices': 'mat4 m = mat4(1.0); m[3] = vec4(x, y, 0.0, 1.0); m[0][1] = 0.5; return m * vec4(y, x, 1.0, 1.0) + m[3];',
  'sums of matrices': 'mat2 a = mat2(x), b = mat2(i, y, z, x); a = a + b * y - b / 3.0; return vec4(a[0], a[1]);',
  'transposed matrices': 'mat3 m = transpose(mat3(x, 1.0, 2.0, y, 3.0, 0.5, 1.0, x, y)); return vec4(m[1], determinant(mat2(m)));',
  'inverse matrices': 'mat3 m = inverse(mat3(x, y, z, y, z, x, i, x, y)); return vec4(m[0], m[2][1]);',
  'products of parts': 'mat2 m = matrixCompMult(mat2(x, y, 1.0, 2.0), mat2(2.0, x, y, 3.0)); return vec4(m[0], m[1]);',
  'parts of vectors': 'vec4 v = vec4(x, y, i, 1.0); v.zx = v.xy; v.w += v.r; v.gb *= 2.0; return v.wzyx;',
  'vectors of whole numbers': 'ivec3 v = ivec3(n, n * 2, 5); v.xy /= 3; v -= ivec3(1, 2, 3); return vec4(v, v.x > v.y);',
  'comparisons of vectors': one('any(lessThan(vec2(x, y), vec2(0.0))), all(greaterThanEqual(ivec2(n), ivec2(-5, 5))), vec2(not(equal(vec2(x, y), vec2(x))))'),
  'steps up and down': 'int a = n; int b = a++ + ++a; float c = x; c--; return vec4(a, b, c--, --c);',
  'assignments': 'float a = x; a += y; a *= 1.5; a -= 0.25; int b = n; b <<= 1; b |= 1; b ^= 6; b += 300; b %= 50; float c = (a /= 3.0, a + x); return vec4(a, b, c, a == c);',
  'arrays': 'float a[8]; for (int k = 0; k < 8; k++) a[k] = x * float(k) + y; int j = (n + 128) % 8; a[j] = 0.0; return vec4(a[j], a[7 - j], a[3], a.length());',
  'arrays that never change': ['const vec2 K[3] = vec2[3](vec2(1.0, 2.0), vec2(3.0, 4.0), vec2(5.0, 6.0));', 'return vec4(K[int(i) % 3], K[1]) + x;'],
  'structures': ['struct Ball { vec2 at; float size; }; struct Two { Ball a; Ball b[2]; };',
    'Two t; t.a = Ball(vec2(x, y), 3.0); t.b[1] = t.a; t.b[0].at = t.b[1].at.yx; t.b[1].size += i; return vec4(t.b[0].at, t.b[1].size, t.a.size);'],
  'loops': 'float s = 0.0; for (int k = 0; k < 40; k++) { if (k == n) continue; if (float(k) > y + 5.0) break; s += float(k) * x; } return vec4(s, 0.0, 0.0, 1.0);',
  'loops that differ': 'int k = 0; float a = x; while (abs(a) > 1.0) { a *= 0.7; k++; } do { k += 2; } while (k < 5); return vec4(k, a, 0.0, 1.0);',
  'loops in loops': 'float s = 0.0; for (int a = 0; a < 6; a++) for (int b = a; b < 6; b++) { if ((a + b + int(i)) % 3 == 0) continue; s += float(a * b); if (s > 60.0) break; } return vec4(s);',
  'functions': ['float f(float a) { if (a > 3.0) return a * 2.0; if (a < -3.0) { return -a; } return 0.5; } float f(vec2 a) { return f(a.x) + a.y; }', 'return vec4(f(x), f(y), f(vec2(x, y)), f(f(x)));'],
  'functions that change what they are given': ['void turn(inout vec2 v, in float a, out float n) { n = v.x; v = vec2(-v.y, v.x) * a; a = 0.0; }', 'vec2 v = vec2(x, y); float m; turn(v, 2.0, m); return vec4(v, m, 1.0);'],
  'early ends': ['vec4 g(float a) { for (int k = 0; k < 9; k++) { for (int j = 0; j < 3; j++) { if (float(k * j) > a) return vec4(k, j, a, 0.0); } } return vec4(-1.0); }', 'return g(y);'],
  'switches': 'float s = 0.0; switch (int(i) % 5) { case 0: s = 1.0; break; case 1: case 2: s = 2.0; case 3: s += 5.0; break; default: s = x; } return vec4(s);',
  'switches with a default in the middle': 'float s = x; switch (n / 40) { case -2: s += 1.0; default: s += 10.0; if (y > 0.0) break; case 1: s += 100.0; break; case 2: s = y; } return vec4(s, 0.0, 0.0, 1.0);',
  'switches in loops': 'float s = 0.0; for (int k = 0; k < 9; k++) { switch ((n + k * 7) & 3) { case 0: continue; case 1: s += x; break; case 2: switch (k) { case 4: s += 0.5; break; default: s += y; } default: s += 1.0; } s *= 0.5; } return vec4(s);',
  'the preprocessor': ['#define PART(a, b) ((a) * (b) + 1.0)\n#define WITH 1\n#if defined(WITH) && WITH > 0\n#define ROOM 3.0\n#else\n#define ROOM nothing\n#endif\n#undef WITH\n#ifdef WITH\n#error it is gone\n#endif', 'return vec4(PART(x, ROOM), PART(PART(x, y), 2.0), ROOM, 0.0);'],
  'chance as programs make it': ['float chance(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }', 'return vec4(chance(vec2(x, y)), chance(vec2(i, 1.0)), chance(vec2(y, i)), chance(vec2(0.1)));'],
  'smooth noise': ['float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }\nfloat noise(vec2 p) { vec2 a = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(a), h(a + vec2(1.0, 0.0)), f.x), mix(h(a + vec2(0.0, 1.0)), h(a + 1.0), f.x), f.y); }',
    'float s = 0.0, k = 0.5; vec2 p = vec2(x, y); for (int j = 0; j < 5; j++) { s += k * noise(p); p = p * 2.0 + 1.7; k *= 0.5; } return vec4(s, noise(vec2(y, x)), 0.0, 1.0);'],
  'colours by hue': ['vec3 rgb(vec3 c) { const vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0); vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www); return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y); }', 'return vec4(rgb(vec3(x, z, y)), 1.0);'],
}).map(([name, c]) => [name, typeof c === 'string' ? ['', c] : c]));

export const DOTS = 256;
// The numbers x, y and z of each dot.
const GIVEN = Float32Array.from({ length: DOTS * 3 }, (_, k) => (k < DOTS ? (k - 128) * 0.37 : k < DOTS * 2 ? ((k * 97) % 256 - 100) * 0.11 : (k - DOTS * 2) / 255));
export const programOf = (name: string): string => `uniform float given[${DOTS * 3}];
${CASES[name][0]}
vec4 test(float i) {
  float x = given[int(i)], y = given[int(i) + ${DOTS}], z = given[int(i) + ${DOTS * 2}];
  int n = int(i) - 128;
  ${CASES[name][1]}
}`;
// The numbers are 4 for each dot. Which bits a number has that is none, and the sign of 0, are no part of the result.
export const numbersHash = (bits: Uint32Array): string =>
  sha256(new Uint8Array(Uint32Array.from(bits, (b) => ((b & 0x7fffffff) >>> 0 > 0x7f800000 ? 0x7fc00000 : b === 0x80000000 ? 0 : b)).buffer)).slice(0, 12);

// A game that has LÖVE compute every case, and prints the bytes of its numbers.
export const forLove = (): string => `love.errorhandler = function(message) print(message) end
local canvas = love.graphics.newCanvas(128, 2, {format = 'rgba32f'})
local given = {${GIVEN.join(', ')}}\nlocal function case(text)
  local shader = love.graphics.newShader('#pragma language glsl3\\n' .. text .. '\\nvec4 effect(vec4 c, Image t, vec2 tc, vec2 sc) { return test(sc.x - 0.5 + 128.0 * (sc.y - 0.5)); }')
  if shader:hasUniform('given') then shader:send('given', unpack(given)) end
  love.graphics.setCanvas(canvas)
  love.graphics.setBlendMode('replace', 'premultiplied')
  love.graphics.setShader(shader)
  love.graphics.rectangle('fill', 0, 0, 128, 2)
  love.graphics.setCanvas()
  print(love.data.encode('string', 'hex', canvas:newImageData():getString()))
end
${Object.keys(CASES).map((name) => `case([==[${programOf(name)}]==])`).join('\n')}
love.event.quit()
`;
export const hashOfLine = (line: string): string => numbersHash(new Uint32Array(Uint8Array.from(line.match(/../g) ?? [], (h) => parseInt(h, 16)).buffer));

// What machines/glsl gives for a case: the numbers, and the error if there is one.
export async function onUgm(env: Pick<CheckEnv, 'text'>): Promise<(name: string) => { bits: Uint32Array; error: string }> {
  const files = await Promise.all(['webassembly/float', ...['words', 'arithmetic', 'text', 'compile', 'looking', 'glsl'].map((f) => `glsl/${f}`)]
    .map(async (f) => ({ file: `machines/${f}.ugm`, text: await env.text(`machines/${f}.ugm`) })));
  const m = wasm(elaborate(files, 'glsl'));
  const [text, r, fixed, symbolWay, symbolAt] = ['text', 'r', 'fixed', 'symbol_way', 'symbol_at'].map((n) => m.memSlot(n));
  const start = (task: number): void => { m.setReg('task', BigInt(task)); while (m.reg('task') !== 0n) m.run(1, [], () => false); };
  const fault = (): string => (m.reg('error') === 0n ? '' : `error ${m.reg('error')} in line ${m.reg('line')}`);
  // Where the program's own uniform (2) or what it gives (8) is: the names that GLSL has itself come before.
  const findLast = (way: bigint): number => {
    let s = Number(m.reg('symbols')) - 1;
    while (m.memValue(symbolWay, s) !== way) s--;
    return Number(m.memValue(symbolAt, s));
  };
  return (name) => {
    const program = `#version 330 core\nout vec4 colour;\n#line 1\n${programOf(name)}\nvoid main() { colour = test(gl_FragCoord.x - 0.5 + 128.0 * (gl_FragCoord.y - 0.5)); }`;
    const bits = new Uint32Array(DOTS * 4);
    m.writeMemory(text, Uint32Array.from(program, (c) => c.charCodeAt(0)));
    m.setReg('text_n', BigInt(program.length));
    m.setReg('is_vertex', 0n);
    start(1);
    if (fault()) return { bits, error: fault() };
    const given = findLast(2n);
    new Uint32Array(GIVEN.buffer).forEach((v, i) => m.setMemValue(fixed, given + i, BigInt(v)));
    m.setReg('lanes', BigInt(DOTS));
    m.setReg('fetch_n', m.reg('fixed_n'));
    start(2);
    // The dots come in squares of two by two, of which two lines are 128 dots wide.
    const place = (k: number): [number, number] => [(k >> 2) * 2 + (k & 1), (k >> 1) & 1];
    for (let k = 0; k < DOTS; k++) {
      const [x, y] = place(k);
      new Uint32Array(Float32Array.of(x + 0.5, y + 0.5, 0.5, 1).buffer).forEach((v, i) => m.setMemValue(r, (1024 + i) * DOTS + k, BigInt(v)));
    }
    start(3);
    const colour = findLast(8n);
    for (let k = 0; k < DOTS; k++) {
      const [x, y] = place(k);
      for (let i = 0; i < 4; i++) bits[(y * 128 + x) * 4 + i] = Number(m.memValue(r, (colour + i) * DOTS + k));
    }
    return { bits, error: fault() };
  };
}

export const glslFunctions: Check = {
  id: 'glsl-functions',
  machine: 'glsl',
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    const compute = await onUgm(env);
    return { check: this.id, unit: 'program', items: unitsOfRun(Object.keys(CASES), units).map((id): ItemResult => {
      const { bits, error } = compute(id);
      const passed = !error && numbersHash(bits) === RESULTS[id];
      return { id, passed: passed ? 1 : 0, total: 1, failures: passed ? [] : [error || 'differs'] };
    }) };
  },
};
