// Sines, cosines, tangents, their arcs, the exponential and the power as FDLIBM computes them (https://www.netlib.org/fdlibm:
// k_sin.c, k_cos.c, k_tan.c, s_atan.c, e_atan2.c, e_asin.c, e_acos.c, e_exp.c and e_pow.c), in place of those of the program
// that calls fdlibm. test/scratch-original.ts calls it in the page in which Scratch's own program runs, because the last digits of a browser's own differ from one browser to another. fdlibm names
// nothing outside itself, so that a page can be given its text. What an angle leaves when it is divided by a quarter of a turn is
// computed in a way of its own, exactly.
//
// Copyright (C) 1993, 2004 by Sun Microsystems, Inc. All rights reserved. Permission to use, copy, modify, and distribute this
// software is freely granted, provided that this notice is preserved.

export function fdlibm(): void {
  const view = new DataView(new ArrayBuffer(8));
  const high = (x: number): number => { view.setFloat64(0, x); return view.getInt32(0); };
  const low = (x: number): number => { view.setFloat64(0, x); return view.getUint32(4); };
  const made = (h: number, l = 0): number => { view.setInt32(0, h); view.setUint32(4, l); return view.getFloat64(0); };
  const cut = (x: number): number => made(high(x));                    // without its lower 32 bits

  // ----- sine and cosine: of x + y, where y is what x leaves out --------------------------------------------------------
  const S = [-1.66666666666666324348e-01, 8.33333333332248946124e-03, -1.98412698298579493134e-04, 2.75573137070700676789e-06, -2.50507602534068634195e-08, 1.58969099521155010221e-10];
  const C = [4.16666666666666019037e-02, -1.38888888888741095749e-03, 2.48015872894767294178e-05, -2.75573143513906633035e-07, 2.08757232129817482790e-09, -1.13596475577881948265e-11];
  const sine = (x: number, y: number | null): number => {
    const z = x * x;
    const w = z * z;
    const r = S[1] + z * (S[2] + z * S[3]) + z * w * (S[4] + z * S[5]);
    const v = z * x;
    return y === null ? x + v * (S[0] + z * r) : x - ((z * (0.5 * y - v * r) - y) - v * S[0]);
  };
  const cosine = (x: number, y: number): number => {
    const z = x * x;
    const r = z * (C[0] + z * (C[1] + z * C[2])) + z * z * (z * z) * (C[3] + z * (C[4] + z * C[5]));
    const half = 0.5 * z;
    const w = 1 - half;
    return w + ((1 - w - half) + (z * r - x * y));
  };
  const G = [
    3.33333333333334091986e-01, 1.33333333333201242699e-01, 5.39682539762260521377e-02, 2.18694882948595424599e-02, 8.86323982359930005737e-03, 3.59207910759131235356e-03, 1.45620945432529025516e-03,
    5.88041240820264096874e-04, 2.46463134818469906812e-04, 7.81794442939557092300e-05, 7.14072491382608190305e-05, -1.85586374855275456654e-05, 2.59073051863633712884e-05,
  ];
  const tangent = (u: number, v: number, odd: number): number => {     // of u + v, or -1 divided by it
    const large = (high(u) & 0x7fffffff) >= 0x3fe59428;
    const sign = high(u) < 0 ? -1 : 1;
    let [x, y] = [u, v];
    if (large) [x, y] = [7.85398163397448278999e-01 - sign * x + (3.06161699786838301793e-17 - sign * y), 0];
    const z = x * x;
    const w = z * z;
    const s = z * x;
    const r = y + z * (s * (G[1] + w * (G[3] + w * (G[5] + w * (G[7] + w * (G[9] + w * G[11])))) + z * (G[2] + w * (G[4] + w * (G[6] + w * (G[8] + w * (G[10] + w * G[12])))))) + y) + G[0] * s;
    const t = x + r;
    if (large) { const k = odd ? -1 : 1; return sign * (k - 2 * (x - (t * t / (t + k) - r))); }
    if (!odd) return t;
    const a = cut(t);
    const b = cut(-1 / t);
    return b + -1 / t * (1 + b * a + b * (r - (a - x)));
  };
  // Pi with 1280 bits behind the point, by Machin's formula, and what a number leaves when it is divided by half of it: exactly, so
  // that a large angle is as good as a small one.
  const BITS = 1280n;
  const arctan = (n: bigint): bigint => {
    let sum = 0n;
    for (let k = 0n, term = (1n << BITS + 32n) / n; term !== 0n; k++, term /= n * n) sum += (k & 1n ? -term : term) / (2n * k + 1n);
    return sum;
  };
  const HALF_PI = (16n * arctan(5n) - 4n * arctan(239n)) >> 33n;
  const inBits = (x: number): bigint => {                              // a finite number, in 2^-BITS
    const e = high(x) >> 20 & 0x7ff;
    const m = BigInt(high(x) & 0xfffff | (e ? 0x100000 : 0)) << 32n | BigInt(low(x));
    const by = BigInt((e || 1) - 1075) + BITS;
    return (x < 0 ? -1n : 1n) * (by >= 0n ? m << by : m >> -by);
  };
  const nearest = (v: bigint): number => {                             // the number nearest to v * 2^-BITS
    const a = v < 0n ? -v : v;
    const over = Math.max(0, a.toString(2).length - 60);
    const rest = a & (1n << BigInt(over)) - 1n;
    let r = Number(a >> BigInt(over) << 1n | (rest ? 1n : 0n));
    for (let e = over - 1 - Number(BITS); e !== 0;) { const s = Math.max(-1000, Math.min(1000, e)); r *= 2 ** s; e -= s; }
    return v < 0n ? -r : r;
  };
  const divided = (x: number): [quarters: number, rest: number, more: number] => {
    const v = inBits(x);
    const n = (2n * v + HALF_PI) / (2n * HALF_PI) - (2n * v + HALF_PI < 0n ? 1n : 0n);
    const left = v - n * HALF_PI;
    const y = nearest(left);
    return [Number(n & 3n), y, nearest(left - inBits(y))];
  };
  const turned = (x: number, quarter: number): number => {
    if (!Number.isFinite(x)) return NaN;
    if ((high(x) & 0x7fffffff) < 0x3e400000) return quarter ? 1 : x;
    if ((high(x) & 0x7fffffff) <= 0x3fe921fb) return quarter ? cosine(x, 0) : sine(x, null);
    const [n, a, b] = divided(x);
    const q = n + quarter & 3;
    const r = q & 1 ? cosine(a, b) : sine(a, b);
    return q & 2 ? -r : r;
  };

  const tan = (x: number): number => {
    if (!Number.isFinite(x)) return NaN;
    if ((high(x) & 0x7fffffff) < 0x3e300000) return x;
    if ((high(x) & 0x7fffffff) <= 0x3fe921fb) return tangent(x, 0, 0);
    const [n, a, b] = divided(x);
    return tangent(a, b, n & 1);
  };

  // ----- arc tangent -------------------------------------------------------------------------------------------------------
  const PLACE = [4.63647609000806093515e-01, 7.85398163397448278999e-01, 9.82793723247329054082e-01, 1.57079632679489655800e+00];
  const REST = [2.26987774529616870924e-17, 3.06161699786838301793e-17, 1.39033110312309984516e-17, 6.12323399573676603587e-17];
  const T = [
    3.33333333333329318027e-01, -1.99999999998764832476e-01, 1.42857142725034663711e-01, -1.11111104054623557880e-01, 9.09088713343650656196e-02, -7.69187620504482999495e-02,
    6.66107313738753120669e-02, -5.83357013379057348645e-02, 4.97687799461593236017e-02, -3.65315727442169155270e-02, 1.62858201153657823623e-02,
  ];
  const atan = (v: number): number => {
    const top = high(v) & 0x7fffffff;
    if (Number.isNaN(v) || top < 0x3e400000) return v;
    if (top >= 0x44100000) return v > 0 ? PLACE[3] + REST[3] : -PLACE[3] - REST[3];
    let x = v;
    let k = -1;
    if (top >= 0x3fdc0000) {
      x = Math.abs(v);
      if (top < 0x3fe60000) [k, x] = [0, (2 * x - 1) / (2 + x)];
      else if (top < 0x3ff30000) [k, x] = [1, (x - 1) / (x + 1)];
      else if (top < 0x40038000) [k, x] = [2, (x - 1.5) / (1 + 1.5 * x)];
      else [k, x] = [3, -1 / x];
    }
    const z = x * x;
    const w = z * z;
    const odd = z * (T[0] + w * (T[2] + w * (T[4] + w * (T[6] + w * (T[8] + w * T[10])))));
    const even = w * (T[1] + w * (T[3] + w * (T[5] + w * (T[7] + w * T[9]))));
    if (k < 0) return x - x * (odd + even);
    const r = PLACE[k] - ((x * (odd + even) - REST[k]) - x);
    return v < 0 ? -r : r;
  };
  const PI_REST = 1.2246467991473531772e-16;
  const atan2 = (y: number, x: number): number => {
    if (Number.isNaN(x) || Number.isNaN(y)) return NaN;
    if (x === 1) return atan(y);
    const left = high(x) < 0;
    const down = high(y) < 0;
    const signed = (v: number): number => (down ? -v : v);
    if (y === 0) return left ? signed(Math.PI) : y;
    if (x === 0) return signed(Math.PI / 2);
    if (Math.abs(x) === Infinity) return signed(Math.abs(y) === Infinity ? (left ? 3 : 1) * (Math.PI / 4) : left ? Math.PI : 0);
    if (Math.abs(y) === Infinity) return signed(Math.PI / 2);
    const k = (high(y) & 0x7fffffff) - (high(x) & 0x7fffffff) >> 20;
    if (k > 60) return signed(Math.PI / 2 + 0.5 * PI_REST);
    const z = left && k < -60 ? 0 : atan(Math.abs(y / x));
    return !left ? signed(z) : down ? z - PI_REST - Math.PI : Math.PI - (z - PI_REST);
  };

  // ----- arc sine and arc cosine --------------------------------------------------------------------------------------------
  const U = [1.66666666666666657415e-01, -3.25565818622400915405e-01, 2.01212532134862925881e-01, -4.00555345006794114027e-02, 7.91534994289814532176e-04, 3.47933107596021167570e-05];
  const V = [-2.40339491173441421878e+00, 2.02094576023350569471e+00, -6.88283971605453293030e-01, 7.70381505559019352791e-02];
  const part = (t: number): number =>
    t * (U[0] + t * (U[1] + t * (U[2] + t * (U[3] + t * (U[4] + t * U[5]))))) / (1 + t * (V[0] + t * (V[1] + t * (V[2] + t * V[3]))));
  const asin = (x: number): number => {
    const a = Math.abs(x);
    if (!(a <= 1)) return NaN;
    if (a === 1) return x * PLACE[3] + x * REST[3];
    if (a < 0.5) return (high(x) & 0x7fffffff) < 0x3e400000 ? x : x + x * part(x * x);
    const t = (1 - a) * 0.5;
    const p = part(t);
    const s = Math.sqrt(t);
    let r = PLACE[3] - (2 * (s + s * p) - REST[3]);
    if ((high(x) & 0x7fffffff) < 0x3fef3333) {
      const w = cut(s);
      const c = (t - w * w) / (s + w);
      r = PLACE[1] - (2 * s * p - (REST[3] - 2 * c) - (PLACE[1] - 2 * w));
    }
    return x > 0 ? r : -r;
  };
  const acos = (x: number): number => {
    const a = Math.abs(x);
    if (!(a <= 1)) return NaN;
    if (a === 1) return x > 0 ? 0 : Math.PI + 2 * REST[3];
    if (a < 0.5) return (high(x) & 0x7fffffff) <= 0x3c600000 ? PLACE[3] + REST[3] : PLACE[3] - (x - (REST[3] - x * part(x * x)));
    const z = (1 - a) * 0.5;
    const s = Math.sqrt(z);
    if (x < 0) return Math.PI - 2 * (s + (part(z) * s - REST[3]));
    const d = cut(s);
    return 2 * (d + (part(z) * s + (z - d * d) / (s + d)));
  };

  // ----- exponential --------------------------------------------------------------------------------------------------------
  const P = [1.66666666666666019037e-01, -2.77777777770155933842e-03, 6.61375632143793436117e-05, -1.65339022054652515390e-06, 4.13813679705723846039e-08];
  const exp = (x: number): number => {
    const top = high(x) & 0x7fffffff;
    if (Number.isNaN(x)) return NaN;
    if (x > 7.09782712893383973096e+02) return Infinity;
    if (x < -7.45133219101941108420e+02) return 0;
    if (top < 0x3e300000) return 1 + x;
    let k = 0;
    let [hi, lo] = [x, 0];
    if (top > 0x3fd62e42) {
      k = top < 0x3ff0a2b2 ? (x < 0 ? -1 : 1) : Math.trunc(1.44269504088896338700e+00 * x + (x < 0 ? -0.5 : 0.5));
      hi = x - k * 6.93147180369123816490e-01;
      lo = k * 1.90821492927058770002e-10;
    }
    const r = hi - lo;
    const t = r * r;
    const c = r - t * (P[0] + t * (P[1] + t * (P[2] + t * (P[3] + t * P[4]))));
    if (k === 0) return 1 - (r * c / (c - 2) - r);
    const y = 1 - (lo - r * c / (2 - c) - hi);
    return k === 1024 ? y * 2 * 2 ** 1023 : k >= -1021 ? y * 2 ** k : y * 2 ** (k + 1000) * 2 ** -1000;
  };

  // ----- power --------------------------------------------------------------------------------------------------------------
  const L = [5.99999999999994648725e-01, 4.28571428578550184252e-01, 3.33333329818377432918e-01, 2.72728123808534006489e-01, 2.30660745775561754067e-01, 2.06975017800338417784e-01];
  const pow = (x: number, y: number): number => {
    if (y === 0) return 1;
    if (Number.isNaN(x) || Number.isNaN(y)) return NaN;
    let ax = Math.abs(x);
    const ay = Math.abs(y);
    const whole = ay >= 2 ** 53 ? 2 : !Number.isInteger(y) ? 0 : ay % 2 === 1 ? 1 : 2;      // 1 odd, 2 even
    if (ay === Infinity) return ax === 1 ? NaN : ax > 1 === y > 0 ? Infinity : 0;
    if (y === 1) return x;
    if (y === -1) return 1 / x;
    if (y === 2) return x * x;
    if (y === 0.5 && high(x) >= 0) return Math.sqrt(x);
    const negative = high(x) < 0;
    if (ax === 0 || ax === Infinity || ax === 1) {
      const z = y < 0 ? 1 / ax : ax;
      if (!negative) return z;
      return ax === 1 && whole === 0 ? NaN : whole === 1 ? -z : z;
    }
    if (negative && whole === 0) return NaN;
    const s = negative && whole === 1 ? -1 : 1;
    let ix = high(ax);
    const iy = high(ay);
    let [t1, t2] = [0, 0];                             // the logarithm of ax to the base 2, in two parts
    if (iy > 0x41e00000) {
      if (iy > 0x43f00000) return ix < 0x3ff00000 ? (y < 0 ? Infinity : 0) : y > 0 ? Infinity : 0;
      if (ix < 0x3fefffff) return y < 0 ? s * Infinity : s * 0;
      if (ix > 0x3ff00000) return y > 0 ? s * Infinity : s * 0;
      const t = ax - 1;
      const w = t * t * (0.5 - t * (0.3333333333333333333333 - t * 0.25));
      const u = 1.44269502162933349609e+00 * t;
      const v = t * 1.92596299112661746887e-08 - w * 1.44269504088896338700e+00;
      t1 = cut(u + v);
      t2 = v - (t1 - u);
    } else {
      let n = 0;
      if (ix < 0x00100000) { ax *= 2 ** 53; n -= 53; ix = high(ax); }
      n += (ix >> 20) - 0x3ff;
      const j = ix & 0xfffff;
      ix = j | 0x3ff00000;
      let k = 0;
      if (j > 0x3988e) { if (j < 0xbb67a) k = 1; else { n++; ix -= 0x00100000; } }
      ax = made(ix, low(ax));
      const base = [1, 1.5][k];
      const u = ax - base;
      const v = 1 / (ax + base);
      const ss = u * v;
      const sh = cut(ss);
      const th = made((ix >> 1 | 0x20000000) + 0x00080000 + (k << 18));
      const tl = ax - (th - base);
      const sl = v * (u - sh * th - sh * tl);
      let s2 = ss * ss;
      let r = s2 * s2 * (L[0] + s2 * (L[1] + s2 * (L[2] + s2 * (L[3] + s2 * (L[4] + s2 * L[5])))));
      r += sl * (sh + ss);
      s2 = sh * sh;
      const t_h = cut(3 + s2 + r);
      const t_l = r - (t_h - 3 - s2);
      const a = sh * t_h;
      const b = sl * t_h + t_l * ss;
      const ph = cut(a + b);
      const pl = b - (ph - a);
      const zh = 9.61796700954437255859e-01 * ph;
      const zl = -7.02846165095275826516e-09 * ph + pl * 9.61796693925975554329e-01 + [0, 1.35003920212974897128e-08][k];
      const dh = [0, 5.84962487220764160156e-01][k];
      t1 = cut(zh + zl + dh + n);
      t2 = zl - (t1 - n - dh - zh);
    }
    const y1 = cut(y);
    const pl = (y - y1) * t1 + y * t2;
    let ph = y1 * t1;
    let z = pl + ph;
    const j = high(z);
    const i = low(z);
    if (j >= 0x40900000) {
      if (j > 0x40900000 || i !== 0 || pl + 8.0085662595372944372e-17 > z - ph) return s * Infinity;
    } else if ((j & 0x7fffffff) >= 0x4090cc00) {
      if ((j & 0x7fffffff) > 0x4090cc00 || i !== 0 || pl <= z - ph) return s * 0;
    }
    const top = j & 0x7fffffff;
    let n = 0;
    if (top > 0x3fe00000) {
      const m = j + (0x00100000 >> (top >> 20) - 0x3ff + 1);
      const k = ((m & 0x7fffffff) >> 20) - 0x3ff;
      n = (m & 0xfffff | 0x100000) >> 20 - k;
      if (j < 0) n = -n;
      ph -= made(m & ~(0xfffff >> k));
    }
    const t = cut(pl + ph);
    const u = t * 6.93147182464599609375e-01;
    const v = (pl - (t - ph)) * 6.93147180559945286227e-01 + t * -1.90465429995776804525e-09;
    z = u + v;
    const w = v - (z - u);
    const q = z * z;
    const c = z - q * (P[0] + q * (P[1] + q * (P[2] + q * (P[3] + q * P[4]))));
    z = 1 - (z * c / (c - 2) - (w + z * w) - z);
    const last = high(z) + (n << 20);
    return s * (last >> 20 <= 0 ? z * 2 ** Math.max(n, -1000) * 2 ** Math.min(0, n + 1000) : made(last, low(z)));
  };

  Object.assign(Math, {
    sin: (x: unknown) => turned(Number(x), 0), cos: (x: unknown) => turned(Number(x), 1),
    atan: (x: unknown) => atan(Number(x)), atan2: (y: unknown, x: unknown) => atan2(Number(y), Number(x)),
    tan: (x: unknown) => tan(Number(x)), asin: (x: unknown) => asin(Number(x)), acos: (x: unknown) => acos(Number(x)),
    exp: (x: unknown) => exp(Number(x)), pow: (x: unknown, y: unknown) => pow(Number(x), Number(y)),
  });
}
