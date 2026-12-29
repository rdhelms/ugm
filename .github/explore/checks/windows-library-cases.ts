// What UGM asks both of Microsoft's Windows and of its own description of Windows about Microsoft's C library (msvcrt.dll): programs
// made by windows-program.ts, as windows-cases.ts has them for the functions of Windows itself.

import { chance, halves, joined, noise, wide, words, type Argument, type Program, type Sheet } from './windows-program.ts';

const halvesOf = (v: number): [number, number] => [...new Uint32Array(Float64Array.of(v).buffer)] as [number, number];
// What functions tell that write texts to places of n bytes: each text, without what is after its end.
const upToZero = (n: number) => (told: Uint8Array): Uint8Array => told.map((v, i) => (told.slice(i - i % n, i).includes(0) ? 0 : v));
const ALL = Uint8Array.from([...Array.from({ length: 255 }, (_, i) => i + 1), 0]);

// Calls a function that gives a real number, and tells it: `pop edi; pop eax; call eax; fstp qword [to]; jmp edi`, whose first
// argument is the function. With `held`, the function's arguments are on the stack of the floating-point unit instead.
function reals(p: Program): { of(name: string, ...args: Argument[]): void; held(name: string, ...v: number[]): void } {
  const to = p.space(8);
  const at = [0, 8, 16, 24].map((b) => (to >>> b) & 255);
  const plain = p.routine(0x5F, 0x58, 0xFF, 0xD0, 0xDD, 0x1D, ...at, 0xFF, 0xE7);
  const one = p.routine(0x5F, 0x58, 0xDD, 0x04, 0x24, 0xFF, 0xD0, 0xDD, 0x1D, ...at, 0xFF, 0xE7);
  const two = p.routine(0x5F, 0x58, 0xDD, 0x04, 0x24, 0xDD, 0x44, 0x24, 0x08, 0xFF, 0xD0, 0xDD, 0x1D, ...at, 0xFF, 0xE7);
  return {
    of(name, ...args) { p.call(plain, p.address(name), ...args); p.copy(to, 8); },
    held(name, ...v) { p.call(v.length === 1 ? one : two, p.address(name), ...v.flatMap(halvesOf)); p.copy(to, 8); },
  };
}

const strings: Sheet = {
  name: 'the C library: texts',
  make(p) {
    const pairs: [string, string][] = [['a', 'b'], ['b', 'a'], ['a', 'a'], ['', 'a'], ['abc', 'ab'], ['abc', 'ABD'], ['ABC', 'abc'], ['\xE9t\xE9', 'ete'], ['a_b', 'aBb'], ['Z', 'a'], ['co-op', 'coop'], ['10', '9'], ['\x7F', '\x80'], ['mis', 'mississippi'], ['mississippi', 'ss'], ['mississippi', 'spx']];
    for (const f of ['strcmp', '_stricmp', 'strcoll', '_stricoll', '_mbscmp', '_mbsicmp', 'strspn', 'strcspn']) {
      for (const [a, b] of pairs) p.value(f, a, b);
      p.end(f);
    }
    for (const f of ['strncmp', '_strnicmp', 'memcmp', '_memicmp']) {
      for (const [a, b] of pairs) for (const n of [0, 1, 2]) p.value(f, a, b, n);
      p.end(f);
    }
    for (const f of ['wcscmp', '_wcsicmp', 'wcsspn', 'wcscspn']) {
      for (const [a, b] of pairs) p.value(f, wide(a), wide(b));
      p.end(f);
    }
    for (const f of ['strstr', 'strpbrk', '_mbsstr']) {
      for (const [a, b] of pairs) { p.differs(p.call('strstr', a, a), f, a, b); p.string(p.call(f, a, b), 16); }
      p.end(f);
    }
    for (const f of ['strchr', 'strrchr', '_mbschr', '_mbsrchr']) {
      for (const [a, c] of [['mississippi', 0x73], ['mississippi', 0x6D], ['mississippi', 0x71], ['mississippi', 0], ['\xE9t\xE9', 0xE9]] as [string, number][]) p.string(p.call(f, a, c), 16);
      p.end(f);
    }
    const to = p.space(256);
    const from = (text: string): number => { p.put(to, joined(Uint8Array.from({ length: 64 }, () => 0x2E), new Uint8Array(1))); p.put(to, Uint8Array.from([...text, '\0'], (c) => c.charCodeAt(0))); return to; };
    for (const n of [0, 2, 3, 5]) { from('abc'); p.differs(p.call('strcpy', to + 128, ''), 'strncpy', to, 'xyz', n); p.copy(to, 16); from('abc'); p.call('strncat', to, 'xyz', n); p.copy(to, 16); }
    from('abc'); p.call('strcpy', to, 'wx'); p.call('strcat', to, 'yz'); p.copy(to, 16);
    p.end('strcpy, strcat, strncpy and strncat');
    for (const f of ['_strlwr', '_strupr', '_strrev', '_mbslwr', '_mbsupr']) { p.put(to, f === '_strrev' ? Uint8Array.from([0x61, 0xE9, 0x62, 0x63, 0]) : ALL); p.call(f, to); p.copy(to, 256); p.end(f); }
    p.put(to, wide('Wide and \u00C9')); p.call('_wcsupr', to); p.copy(to, 24); p.call('_wcslwr', to); p.copy(to, 24); p.call('_wcsrev', to); p.copy(to, 24);
    p.end('_wcsupr, _wcslwr and _wcsrev');
    from('words'); p.call('_strset', to, 0x78); p.copy(to, 8); from('words'); p.call('_strnset', to, 0x78, 3); p.copy(to, 8); from('words'); p.call('_strnset', to, 0x78, 9); p.copy(to, 12);
    p.end('_strset and _strnset');
    from(',one, two,,three;');
    for (let i = 0; i < 6; i++) p.string(p.call('strtok', i === 0 ? to : 0, i < 4 ? ', ' : ';'), 12);
    p.copy(to, 20);
    p.end('strtok');
    p.string(p.call('_strdup', 'again'), 12); p.value('strlen', 'seven..'); p.value('wcslen', wide('four')); p.value('_mbslen', 'five5');
    p.end('_strdup and lengths');
    for (const f of ['isalpha', 'isupper', 'islower', 'isdigit', 'isxdigit', 'isspace', 'ispunct', 'isalnum', 'isprint', 'isgraph', 'iscntrl', 'toupper', 'tolower']) { for (let i = -1; i < 256; i += 3) p.value(f, i >>> 0); p.end(f); }
    for (const f of ['iswalpha', 'iswupper', 'iswlower', 'iswdigit', 'iswspace', 'iswpunct', 'iswprint', 'towupper', 'towlower']) { for (let i = 0; i < 256; i++) p.value(f, i); p.end(f); }
    p.copy(p.address('_ctype'), 514); p.end('_ctype');
    p.value('mbstowcs', p.tell(32), 'a\xE9\x80z', 16); p.value('mbstowcs', 0, 'four', 0); p.value('wcstombs', p.tell(16), halves(0x41, 0xE9, 0x42, 0), 16); p.value('wcstombs', p.tell(16), wide('longer'), 3);
    p.value('mbtowc', p.tell(4), '\xE9x', 2); p.value('wctomb', p.tell(4), 0xE9); p.value('wctomb', p.tell(4), 0x20AC); p.value('mblen', 'x', 2); p.value('mblen', '', 2);
    p.end('wide characters made of others and back');
    for (const a of [0, 'C', '']) p.string(p.call('setlocale', 0, a), 64);
    p.value('setlocale', 0, 'nowhere');
    p.end('setlocale');
    for (const n of [0, 1, 2, 3, 9, 13, 17, 22, 28, 33, 36, 41, 42, 43, 200]) p.string(p.call('strerror', n), 48);
    p.end('strerror');
  },
};

const REALS = [0, -0, 1, -1, 0.5, 1.5, 2.5, 3.14159265358979, -2.71828182845905, 100, 12345.678, 99999.95, 0.001, 0.00001234, 1e10, 1.7976931348623157e308, 5e-324, 1e100, 123456789012345680, 1e-10, 0.1, 1 / 3];

const numbers: Sheet = {
  name: 'the C library: numbers and their texts',
  make(p) {
    const print = (form: string, ...args: Argument[]): void => { p.value('sprintf', p.tell(400), form, ...args); };
    const whole: [string, ...Argument[]][] = [
      ['%d', -5 >>> 0], ['%5d|%-5d|%05d', 42, 42, 42], ['%u', 0xFFFFFFFF], ['%x %X %08x %#x %#X', 0xBEEF, 0xBEEF, 0xBEEF, 0xBEEF, 0xBEEF], ['%o %#o', 64, 64], ['%s', 'word'], ['%10s|%-10s|%010s|', 'ab', 'cd', 'ef'], ['%.2s', 'abcdef'], ['%c%c', 65, 0xE9],
      ['%ld %lu %lx', 1, 2, 3], ['%i', 7], ['100%%'], ['%hd %hu', 0x12345, 0x1FFFF], ['%.3d|%.0d|%8.3d', 7, 0, 7], ['%S', wide('wide')], ['%p', 0x1234], ['%3c|%-3c|', 65, 66], ['%+d % d %+d', 5, 5, -5 >>> 0], ['%*d|%-*d|%*d', 6, 42, 6, 42, -6 >>> 0, 42], ['%.*s', 2, 'abc'], ['%s', 0], ['%q'],
      ['%I64d %I64u %I64x', 0xFFFFFFFF, 0xFFFFFFFF, 0xFFFFFFFF, 0xFFFFFFFF, 0x89ABCDEF, 0x1234567], ['%I64d', 0, 0x80000000], ['%ls', wide('wide')], ['%hs', 'thin'], ['%#o', 0], ['%#x', 0], ['%+.2d', 3], ['%05s', 'a'], ['%-05d|', 3], ['%0-5d|', 3], ['%'], ['%5%'], ['%lc', 0x41], ['%C', 0x41],
    ];
    for (const [form, ...args] of whole) { print(form, ...args); p.end(`sprintf ${form} of ${args.length ? String(args[0]) : 'nothing'}`); }
    for (const form of ['%f', '%e', '%g', '%G', '%.0f', '%.1f', '%.10f', '%.0e', '%.15g', '%.17g', '%.3E', '%#.0f', '%#g', '%+f', '% f', '%012.3f', '%-12.2f|', '%12.4e', '%.20f']) {
      for (const v of REALS) print(form, ...halvesOf(v));
      p.end(`sprintf ${form}`);
    }
    for (const form of ['%f', '%g', '%e', '%.1f', '%10f', '%.4f', '%-12f|', '%010f']) { for (const v of [Infinity, -Infinity, NaN]) print(form, ...halvesOf(v)); p.end(`sprintf ${form} of what is no number`); }
    for (const n of [0, 3, 4, 5, 10]) { p.value('_snprintf', p.tell(12), n, '%s', 'four'); }
    p.value('_scprintf', '%d and %s', 12, 'more');
    p.value('swprintf', p.tell(64), wide('%s %S %d'), wide('wide'), 'thin', 5);
    p.end('_snprintf, _scprintf and swprintf');

    const TEXTS = ['0', '42', '-17', '+9', '  12abc', '', 'abc', '0x1F', '077', '2147483647', '2147483648', '-2147483649', '99999999999', '4294967296', '- 5', '\t\n 8', '1e3', 'zz', '9223372036854775807', '99999999999999999999'];
    for (const f of ['atoi', 'atol', '_atoi64']) { for (const t of TEXTS) p.value(f, t); p.end(f); }
    for (const f of ['strtol', 'strtoul']) {
      for (const t of TEXTS) for (const base of [0, 10, 16, 36]) { const e = p.space(4); p.value(f, t, e, base); p.string({ at: e }, 20); }
      p.end(f);
    }
    const r = reals(p);
    const FORMS = ['0', '1.5', '-2.25', '  3.125xyz', '1e10', '1E-5', '.5', '5.', '.', '-.5e+2', '1e', '1e+', '0.1', '123456789.987654321', '1.7976931348623157e308', '1e400', '-1e400', '4.9e-324', '1e-400', '3.14159265358979323846', '1d5', 'inf', 'nan', '', '0x10', '2.2250738585072014e-308', '9007199254740993', '0.000000000000000000000000123'];
    for (const t of FORMS) r.of('atof', t);
    p.end('atof');
    for (const t of FORMS) { const e = p.space(4); r.of('strtod', t, e); p.string({ at: e }, 24); }
    p.end('strtod');
    for (const [v, base] of [[0, 10], [255, 16], [-255 >>> 0, 16], [-255 >>> 0, 10], [-1 >>> 0, 2], [35, 36], [0x80000000, 10], [8, 8]]) { for (const f of ['_itoa', '_ltoa', '_ultoa']) { const at = p.tell(36); p.differs({ at: p.space(4) }, f, v, at, base); } }
        for (const [lo, hi, base] of [[0xFFFFFFFE, 0xFFFFFFFF, 10], [0, 0x80000000, 10], [5, 1, 16]]) { p.call('_i64toa', lo, hi, p.tell(68), base); p.call('_ui64toa', lo, hi, p.tell(68), base); }
    p.end('_itoa and the others like it');
    for (const v of REALS) { for (const n of [0, 3, 17]) for (const f of ['_ecvt', '_fcvt']) if (Math.abs(v) < 1e20) { const [d, s] = [p.tell(4), p.tell(4)]; p.string(p.call(f, ...halvesOf(v), n, d, s), 48); } }
    p.end('_ecvt and _fcvt');
    for (const v of REALS) for (const n of [1, 5, 10, 17]) p.call('_gcvt', ...halvesOf(v), n, p.tell(40));
    p.end('_gcvt', upToZero(40));
    const scans: [string, string][] = [
      ['12 -34', '%d %d'], ['0x1f 077', '%i %i'], ['1f 17', '%x %o'], ['word another', '%s %s'], ['abcdef', '%3s%c'], ['a b', '%c %c'], ['12,34', '%d,%d'], ['12;34', '%d,%d'], ['1 2 3', '%d %*d %d'], ['', '%d'], ['x', '%d'], ['abc123', '%[a-z]%d'], ['abc]d', '%[^]]%n'], ['1234', '%2d%n'], ['99999 7', '%hd %d'],
      ['4000000000', '%u'], ['a%b', 'a%%%c'], ['  9', '%n%d'], ['5 five', '%d%s'], ['-', '%d'], ['1e5', '%d%s'], ['12345678901', '%I64d'], ['z-a', '%[a-]%s'],
    ];
    for (const [text, form] of scans) { const to = [p.tell(16), p.tell(16)]; p.value('sscanf', text, form, ...to); p.end(`sscanf ${form} of ${text}`); }
    p.value('sscanf', '1.5 -2e3 .25', '%lf %f %lg', p.tell(8), p.tell(4), p.tell(8)); p.value('sscanf', '1.5e', '%lf', p.tell(8)); p.value('sscanf', 'x', '%lf', p.tell(8));
    p.end('sscanf of real numbers');
  },
};

const values: Sheet = {
  name: 'the C library: memory and numbers',
  make(p) {
    const [a, b] = [p.space(4096), p.space(4096)];
    p.put(a, noise(5, 300));
    p.call('memcpy', b, a, 300); p.copy(b, 300); p.call('memmove', b + 3, b, 200); p.copy(b, 300); p.call('memmove', b, b + 5, 200); p.copy(b, 300); p.call('memset', b + 1, 0x1A5, 77); p.copy(b, 100);
    p.differs(p.call('memchr', a, noise(5, 300)[100], 300), 'memchr', a, noise(5, 300)[200], 300); p.value('memchr', a, 7, 0);
    p.differs(p.call('memmove', b + 3, 'x', 0), '_memccpy', b, 'abcdef', 0x63, 6); p.copy(b, 8); p.value('_memccpy', b, 'abcdef', 0x71, 6); p.copy(b, 8); p.call('_swab', 'abcdef', b, 6); p.copy(b, 8);
    p.end('memory copied and filled');
    p.call('srand', 1); for (let i = 0; i < 40; i++) p.value('rand'); p.call('srand', 0xDEADBEEF); for (let i = 0; i < 20; i++) p.value('rand');
    p.end('rand');
    const c = chance(77);
    for (let i = 0; i < 40; i++) {
      const [x, y] = [c.below(2 ** 32), c.one([1, 3, 7, 10, 1000, -3 >>> 0, c.below(2 ** 32) | 1])];
      p.value('div', x, y >>> 0); p.value('abs', x); p.value('labs', x); p.value('_rotl', x, i); p.value('_rotr', x, i); p.value('_lrotl', x, i & 31); p.value('_lrotr', x, i & 31);
    }
    p.end('div, abs and _rotl');
    for (const [n, seed] of [[1, 1], [7, 2], [8, 3], [9, 4], [40, 5], [200, 6]]) {
      const [k, at] = [chance(seed), p.tell(n * 4)];
      p.put(at, Uint8Array.from({ length: n * 4 }, (_, i) => (i % 4 === 3 ? 0 : 97 + k.below(n < 20 ? 26 : 4))));
      p.call('qsort', at, n, 4, p.address('strcmp'));
    }
    p.end('qsort');
    const row = Uint8Array.from('abcabdbcdeeefghxyz'.replace(/.../g, '$&\0'), (x) => x.charCodeAt(0));
    p.put(a, row); for (const key of ['abc', 'eee', 'xyz', 'zzz', 'bcc']) p.differs(p.call('memmove', a, a, 0), 'bsearch', key, a, 6, 4, p.address('strcmp'));
    for (const key of ['abc', 'eee', 'xyz']) p.string(p.call('bsearch', key, a, 6, 4, p.address('strcmp')), 8);
    p.end('bsearch');
    const m = p.call('malloc', 100); p.truth('malloc', 0); p.value('_msize', m); p.put(m, noise(8, 100)); const grown = p.call('realloc', m, 5000); p.value('_msize', grown); p.copy(grown, 100); const few = p.call('realloc', grown, 10); p.copy(few, 10); p.value('realloc', few, 0);
    p.copy(p.call('calloc', 10, 8), 80); p.truth('??2@YAPAXI@Z', 5); p.value('_heapchk'); p.value('_msize', p.call('calloc', 7, 3));
    p.end('malloc and the others like it');
    const r = reals(p);
    const odd = [...REALS, -1.5, -2.5, -0.5, 1e-310, 4503599627370497.5, -99.99, Infinity, -Infinity, NaN];
    for (const f of ['floor', 'ceil', 'fabs']) { for (const v of odd) if (!Number.isNaN(v)) r.of(f, ...halvesOf(v)); p.end(f); }
    for (const v of odd) if (Number.isFinite(v)) { r.of('modf', ...halvesOf(v), p.tell(8)); r.of('frexp', ...halvesOf(v), p.tell(4)); for (const n of [0, 5, -5 >>> 0]) if (Math.abs(v) > 1e-300 && Math.abs(v) < 1e300) r.of('ldexp', ...halvesOf(v), n); }
    p.end('modf, frexp and ldexp');
    for (const [x, y] of [[5, 3], [-5, 3], [5, -3], [5.5, 0.25], [1e10, 7], [1e300, 3], [0.3, 0.1], [0, 5], [3, 1e10], [7, 7]]) { r.of('fmod', ...halvesOf(x), ...halvesOf(y)); r.held('_CIfmod', x, y); }
    p.end('fmod');
    for (const v of odd) { p.value('_finite', ...halvesOf(v)); p.value('_isnan', ...halvesOf(v)); p.value('_fpclass', ...halvesOf(v)); if (!Number.isNaN(v)) { r.of('_copysign', ...halvesOf(v), ...halvesOf(-1)); r.of('_chgsign', ...halvesOf(v)); } }
    p.end('_finite, _isnan, _fpclass, _copysign and _chgsign');
    const cut = p.routine(0x5F, 0x58, 0xDD, 0x04, 0x24, 0xFF, 0xD0, 0xFF, 0xE7); // pop edi; pop eax; fld qword [esp]; call eax; jmp edi
    for (const v of [0, 1.5, -1.5, 2.999999, -0.1, 1e9, 4e9, -2147483648, 0.99999999999]) p.value(cut, p.address('_ftol'), ...halvesOf(v));
    p.end('_ftol');
    p.value('_controlfp', 0, 0); p.value('_controlfp', 0x300, 0x300); p.value('_controlfp', 0x9001F, 0xFFFFFFFF); p.value('_control87', 0x20000, 0x30000); p.value('_controlfp', 0, 0); p.call('_controlfp', 0x9001F, 0xFFFFFFFF);
    p.end('_controlfp');
  },
};

// These functions of real numbers are compared to 12 digits: msvcrt.dll has other ways to work them out on
// newer processors, whose last bits differ from those of its older ways.
const rough = (told: Uint8Array): Uint8Array => new TextEncoder().encode([...new Float64Array(told.slice().buffer)].map((v) => (Number.isFinite(v) ? v.toPrecision(12) : Number.isNaN(v) ? 'none' : String(v))).join(' '));
const mathematics: Sheet = {
  name: 'the C library: mathematics',
  make(p) {
    const r = reals(p);
    const c = chance(99);
    const some = (n: number, from: number, to: number): number[] => Array.from({ length: n }, () => from + (to - from) * c.below(1 << 30) / (1 << 30));
    const over: [string, number[]][] = [
      ['sin', some(30, -10, 10)], ['cos', some(30, -10, 10)], ['tan', some(30, -10, 10)], ['asin', [-1, 1, 0, ...some(20, -1, 1)]], ['acos', [-1, 1, 0, ...some(20, -1, 1)]], ['atan', [0, 1e10, ...some(20, -20, 20)]],
      ['sinh', some(20, -20, 20)], ['cosh', some(20, -20, 20)], ['tanh', [0, 50, -50, ...some(20, -3, 3)]], ['exp', [0, 1, -800, 700, ...some(20, -30, 30)]], ['log', [1, 1e-300, 1e300, ...some(20, 0.01, 50)]], ['log10', [1, 10, 1000, ...some(20, 0.01, 50)]], ['sqrt', [0, 1, 2, 144, ...some(20, 0, 1e6)]],
    ];
    for (const [f, on] of over) { for (const v of on) { r.of(f, ...halvesOf(v)); r.held(`_CI${f}`, v); } p.end(f, rough); }
    const two: [number, number][] = [[2, 10], [2, 0.5], [0, 3], [5, 0], [-2, 3], [-2, 4], [1.5, -7.25], [10, -5], [0, 0], [1, 1e300], ...some(20, 0.1, 30).map((x): [number, number] => [x, x / 7 - 2])];
    for (const f of ['pow', 'atan2']) { for (const [x, y] of two) { r.of(f, ...halvesOf(x), ...halvesOf(y)); r.held(`_CI${f}`, x, y); } p.end(f, rough); }
    for (const [x, y] of two) if (Math.abs(y) < 1e200) r.of('_hypot', ...halvesOf(x), ...halvesOf(y));
    p.end('_hypot', rough);
    r.of('exp', ...halvesOf(1000));
    for (const v of [0, -1]) { r.of('log', ...halvesOf(v)); r.of('sqrt', ...halvesOf(v)); } r.of('asin', ...halvesOf(2)); r.of('pow', ...halvesOf(-2), ...halvesOf(0.5)); r.of('pow', ...halvesOf(0), ...halvesOf(-1));
    p.end('what has no answer', rough);
  },
};

const libraryFiles: Sheet = {
  name: 'the C library: files',
  make(p) {
    const failed = (what: () => void): void => { p.call('_errno'); what(); p.copy(p.call('_errno'), 4); };
    failed(() => p.value('fopen', 'none.txt', 'r')); failed(() => p.value('fopen', 'nowhere\\none.txt', 'w'));
    p.end('files that are not there');
    let f = p.call('fopen', 'a.txt', 'w');
    p.value('fputs', 'line one\nline two\n', f); p.value('fprintf', f, '%d %s\n', 12, 'words'); p.value('fputc', 0x21, f); p.value('ftell', f); p.value('fwrite', 'abcdefgh', 2, 3, f); p.value('fflush', f); p.value('fclose', f);
    f = p.call('fopen', 'a.txt', 'rb'); p.value('fread', p.tell(64), 1, 64, f); p.value('feof', f); p.value('ferror', f); p.value('fclose', f);
    p.end('a file written as text and read as bytes');
    f = p.call('fopen', 'a.txt', 'r');
    p.truth('fgets', p.tell(32), 32, f); p.value('ftell', f); p.truth('fgets', p.tell(4), 4, f); p.value('fgetc', f); p.value('ungetc', 0x51, f); p.value('fgetc', f); p.value('ftell', f); p.value('fseek', f, -5 >>> 0, 2); p.value('fread', p.tell(8), 1, 8, f); p.value('feof', f); p.value('fgetc', f); p.value('fgets', p.tell(4), 4, f);
    p.call('rewind', f); p.value('feof', f); p.value('fscanf', f, '%s %s', p.tell(16), p.tell(16)); p.value('fseek', f, 0, 5); p.value('fgetpos', f, p.tell(8)); p.value('fclose', f);
    p.end('a file read as text');
    f = p.call('fopen', 'b.bin', 'w+b'); p.value('fwrite', noise(3, 5000), 1, 5000, f); p.value('fseek', f, 4090, 0); p.value('fread', p.tell(12), 4, 3, f); p.value('fseek', f, 10, 0); p.value('fwrite', 'middle', 1, 6, f); p.value('fseek', f, 0, 1); p.value('fread', p.tell(8), 1, 8, f); p.value('fseek', f, 0, 2); p.value('ftell', f); p.value('fclose', f);
    f = p.call('fopen', 'b.bin', 'ab'); p.value('fwrite', 'end', 1, 3, f); p.value('ftell', f); p.value('fclose', f); f = p.call('fopen', 'b.bin', 'r+b'); p.value('fseek', f, 4998, 0); p.value('fread', p.tell(8), 1, 8, f); p.value('feof', f); p.value('_filelength', p.call('_fileno', f)); p.value('fclose', f);
    p.end('a file of bytes');
    const h = p.call('_open', 'c.txt', 0x4302, 0x180); // read and write, make, empty, text
    p.value('_write', h, 'one\ntwo\n', 8); p.value('_tell', h); p.value('_lseek', h, 0, 0); const read = p.space(32); p.value('_read', h, read, 32); p.copy(read, 8); p.value('_eof', h); p.value('_setmode', h, 0x8000); p.value('_lseek', h, 0, 0); p.value('_read', h, p.tell(32), 32); p.value('_filelength', h); p.value('_chsize', h, 4); p.value('_filelength', h); p.value('_isatty', h); p.value('_close', h); failed(() => p.value('_close', h));
    failed(() => p.value('_open', 'none', 0)); failed(() => p.value('_open', 'c.txt', 0x501, 0x180)); failed(() => p.value('_read', 77, p.space(4), 4));
    p.end('_open and the others like it');
    p.value('_access', 'c.txt', 0); failed(() => p.value('_access', 'none', 0)); p.value('rename', 'c.txt', 'd.txt'); failed(() => p.value('rename', 'c.txt', 'e.txt')); failed(() => p.value('rename', 'd.txt', 'a.txt')); p.value('remove', 'd.txt'); failed(() => p.value('remove', 'd.txt')); failed(() => p.value('_unlink', 'd.txt'));
    p.value('_mkdir', 'dir'); failed(() => p.value('_mkdir', 'dir')); p.value('_chdir', 'dir'); p.value('_access', '..\\a.txt', 0); p.value('_chdir', '..'); p.value('_rmdir', 'dir'); failed(() => p.value('_rmdir', 'dir')); failed(() => p.value('_chdir', 'dir'));
    p.end('files and folders named, moved and taken away');
    const st = p.space(64); failed(() => p.value('_stat', 'none', st)); p.value('_stat', 'b.bin', st); p.copy(st + 6, 2); p.copy(st + 20, 4); p.value('_stat', '.', st); p.copy(st + 6, 2);
    const fd = p.space(300); const found = p.call('_findfirst', '*.bin', fd); p.copy(fd + 16, 20); failed(() => p.value('_findnext', found, fd)); p.value('_findclose', found); failed(() => p.value('_findfirst', '*.none', fd));
    p.end('_stat and _findfirst');
    for (const t of ['c:\\one\\two\\three.txt', 'three.txt', 'c:three', '\\one\\', 'a/b/c.d.e', '.hidden', '', 'c:\\', '\\\\server\\share\\f.x']) { p.call('_splitpath', t, p.tell(4), p.tell(20), p.tell(12), p.tell(8)); }
    p.end('_splitpath');
    for (const [d, dir, n, e] of [['c', 'one\\two', 'three', 'txt'], ['c:', '\\one\\', 'three', '.txt'], ['', '', 'three', ''], ['', 'a/b/', 'c', 'd'], ['', '', '', '']]) p.call('_makepath', p.tell(32), d, dir, n, e);
    p.end('_makepath');
    for (const t of ['c:\\one\\..\\two\\.\\three.txt', 'c:\\one\\two\\..\\..\\..\\x', 'c:/a//b', 'c:\\']) { const at = p.space(260); p.truth('_fullpath', at, t, 260); p.string(at, 40); }
    p.end('_fullpath');
    p.value('_putenv', 'UGM_ONE=first'); p.string(p.call('getenv', 'UGM_ONE'), 12); p.string(p.call('getenv', 'ugm_one'), 12); p.value('_putenv', 'UGM_ONE='); p.value('getenv', 'UGM_ONE'); p.value('_putenv', 'UGM');
    p.end('getenv and _putenv');
  },
};

const times: Sheet = {
  name: 'the C library: time',
  make(p) {
    const at = p.space(4);
    const FORMS = ['%a %A %b %B', '%c', '%d %H %I %j %m %M %p', '%S %U %w %W', '%x %X', '%y %Y %%', '%#c', '%#x', '%#d %#H %#m', ''];
    for (const t of [0, 1, 86399, 951782400, 1078012800, 1234567890, 2147483647, 1800000000, 946684799]) {
      p.put(at, words(t));
      const tm = p.call('gmtime', at);
      p.copy(tm, 36); p.string(p.call('asctime', tm), 32);
      for (const f of FORMS) p.value('strftime', p.tell(64), 64, f, tm);
      p.end(`the time ${t}`);
    }
    const tm = p.space(36);
    for (const v of [[30, 20, 10, 5, 3, 100, 0, 0, 0], [70, 0, 0, 1, 0, 101, 0, 0, 0], [0, 0, 0, 0, 0, 105, 0, 0, 0], [0, 0, 0, 1, 14, 99, 0, 0, 0], [-1, 0, 0, 1, 0, 100, 0, 0, 0], [0, 0, 0, 1, 0, 60, 0, 0, 0]]) { p.put(tm, words(...v)); p.value('mktime', tm); p.copy(tm, 36); }
    p.end('mktime');
    const r = reals(p);
    r.of('difftime', 1000, 400); r.of('difftime', 400, 1000); p.end('difftime');
  },
};

// The instructions that programs for Windows XP may take for granted since the Pentium Pro has them, on the processor itself: routines
// that take numbers as a function does.
const processor: Sheet = {
  name: 'instructions of the Pentium Pro',
  make(p) {
    const c = chance(41);
    for (let when = 0; when < 16; when++) {
      // mov eax, [esp + 12]; mov ecx, 0x12345678; mov edx, [esp + 4]; cmp edx, [esp + 8]; cmovcc eax, ecx, or its lower half; ret
      const compare = [0x8B, 0x44, 0x24, 0x0C, 0xB9, 0x78, 0x56, 0x34, 0x12, 0x8B, 0x54, 0x24, 0x04, 0x3B, 0x54, 0x24, 0x08];
      const [whole, half] = [[], [0x66]].map((size) => p.routine(...compare, ...size, 0x0F, 0x40 + when, 0xC1, 0xC3));
      for (const [a, b] of [[1, 1], [1, 2], [2, 1], [-1, 1], [1, -1], [0x7FFFFFFF, -2], [-0x80000000, 1], [c.below(1 << 30), c.below(1 << 30)]]) {
        p.value(whole, a >>> 0, b >>> 0, 0xCAFEF00D);
        p.value(half, a >>> 0, b >>> 0, 0xCAFEF00D);
      }
      p.end(`CMOVcc, condition ${when}`);
    }
    // fninit; fld qword [esp + 4]; fld qword [esp + 12]; an instruction of ST(0) and ST(1), after `before`; `after`; ret
    const two = (before: number[], code: number[], after: number[]): number => p.routine(0xDB, 0xE3, 0xDD, 0x44, 0x24, 0x04, 0xDD, 0x44, 0x24, 0x0C, ...before, ...code, ...after, 0xC3);
    for (const [name, code] of [['FCMOVB', [0xDA, 0xC1]], ['FCMOVE', [0xDA, 0xC9]], ['FCMOVBE', [0xDA, 0xD1]], ['FCMOVU', [0xDA, 0xD9]], ['FCMOVNB', [0xDB, 0xC1]], ['FCMOVNE', [0xDB, 0xC9]], ['FCMOVNBE', [0xDB, 0xD1]], ['FCMOVNU', [0xDB, 0xD9]]] as const) {
      // mov eax, [esp + 20]; push eax; popfd; ...; mov edx, [esp + 24]; fstp qword [edx]
      const choose = two([0x8B, 0x44, 0x24, 0x14, 0x50, 0x9D], [...code], [0x8B, 0x54, 0x24, 0x18, 0xDD, 0x1A]);
      for (const flags of [0, 1, 4, 0x40, 0x41, 0x45]) p.call(choose, ...halvesOf(1.5), ...halvesOf(-2.25), flags | 0x202, p.tell(8));
      p.end(name);
    }
    for (const [name, code] of [['FCOMI', [0xDB, 0xF1]], ['FUCOMI', [0xDB, 0xE9]], ['FCOMIP', [0xDF, 0xF1]], ['FUCOMIP', [0xDF, 0xE9]]] as const) {
      // pushfd; pop ecx; and ecx, 0x45; fnstsw ax; shl eax, 16; or eax, ecx
      const compare = two([], [...code], [0x9C, 0x59, 0x83, 0xE1, 0x45, 0xDF, 0xE0, 0xC1, 0xE0, 0x10, 0x09, 0xC8]);
      const values = [0, -0, 1, -1, 1.5, Infinity, -Infinity, NaN, 5e-324];
      for (const a of values) for (const b of values) p.value(compare, ...halvesOf(a), ...halvesOf(b));
      p.end(name);
    }
    p.value(p.routine(0x31, 0xC0, 0x0F, 0x1F, 0x00, 0x40, 0x0F, 0x1F, 0x44, 0x00, 0x00, 0x40, 0x66, 0x0F, 0x1F, 0x84, 0x00, 0x00, 0x00, 0x00, 0x00, 0x40, 0xC3)); // xor eax, eax and three inc eax, with NOPs of 3, 5 and 9 bytes between
    p.end('long NOPs');
  },
};

// MMX and CMPXCHG8B, which programs may use when CPUID tells of them.
const packed: Sheet = {
  name: 'instructions of the Pentium II',
  make(p) {
    const c = chance(43);
    const [corners, any] = [[0, 0xFFFFFFFF, 0x80008000, 0x7FFF7FFF, 0x80808080, 0x7F7F7F7F, 0x00010001, 0x80000000, 0x01020304], () => c.below(0x10000) * 0x10000 + c.below(0x10000)];
    const numbers = Array.from({ length: 24 }, (_, i) => Array.from({ length: 4 }, () => (i < 12 ? c.one(corners) : any())));
    const tellOf = (at: number, a: number[], b: number[]): void => { p.call(at, a[0], a[1], b[0], b[1], p.tell(8)); };
    // movq mm0, [esp + 4]; movq mm1, [esp + 12]; the instruction; mov eax, [esp + 20]; movq [eax], mm0; emms; ret
    const two = (...code: number[]): number => p.routine(0x0F, 0x6F, 0x44, 0x24, 0x04, 0x0F, 0x6F, 0x4C, 0x24, 0x0C, ...code, 0x8B, 0x44, 0x24, 0x14, 0x0F, 0x7F, 0x00, 0x0F, 0x77, 0xC3);
    const OPS = [0x60, 0x61, 0x62, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69, 0x6A, 0x6B, 0x6F, 0x74, 0x75, 0x76, 0xD5, 0xD8, 0xD9, 0xDB, 0xDC, 0xDD, 0xDF, 0xE5, 0xE8, 0xE9, 0xEB, 0xEC, 0xED, 0xEF, 0xF5, 0xF8, 0xF9, 0xFA, 0xFC, 0xFD, 0xFE];
    for (const op of OPS) {
      const [plain, near] = [two(0x0F, op, 0xC1), two(0x0F, op, 0x44, 0x24, 0x0C)];  // the second from a register, and from memory
      for (const v of numbers) { tellOf(plain, v, v.slice(2)); tellOf(near, v.slice(2), v); }
      p.end(`0F ${op.toString(16).toUpperCase()}`);
    }
    for (const op of [0xD1, 0xD2, 0xD3, 0xE1, 0xE2, 0xF1, 0xF2, 0xF3]) {
      const shift = two(0x0F, op, 0xC1);
      for (const [i, v] of numbers.entries()) tellOf(shift, v, i < 20 ? [i * 4 % 67, 0] : [1, i]);
      p.end(`0F ${op.toString(16).toUpperCase()}, by a register`);
    }
    for (const [op, kinds] of [[0x71, [2, 4, 6]], [0x72, [2, 4, 6]], [0x73, [2, 6]]] as const) for (const kind of kinds) {
      for (const n of [0, 1, 7, 15, 16, 31, 32, 33, 63, 64, 255]) { const shift = two(0x0F, op, 0xC0 + kind * 8, n); for (const v of numbers.slice(9, 15)) tellOf(shift, v, v.slice(2)); }
      p.end(`0F ${op.toString(16).toUpperCase()} /${kind}, by a number`);
    }
    // mov ecx, [esp + 4]; movd mm3, ecx; movq mm2, mm3; movd eax, mm2; ret, with the 32 bits above those it moves
    p.value(p.routine(0x8B, 0x4C, 0x24, 0x04, 0x0F, 0x6E, 0xD9, 0x0F, 0x6F, 0xD3, 0x0F, 0x7E, 0xD0, 0x0F, 0x77, 0xC3), 0x89ABCDEF);
    p.call(two(0x0F, 0x6E, 0x44, 0x24, 0x0C), 1, 2, 0x89ABCDEF, 4, p.tell(8));
    p.end('MOVD');
    // The registers are those of the floating-point unit: fninit; fld1; fld1; movq mm3, [esp + 4]; fnstenv [mem]; the words of its
    // state and its tags; emms; again; and MM0 as a number of 80 bits.
    const env = p.space(32);
    const at = [0, 8, 16, 24].map((b) => (env >>> b) & 255);
    const state = (...code: number[]): number => p.routine(0xDB, 0xE3, 0xD9, 0xE8, 0xD9, 0xE8, 0x0F, 0x6F, 0x44, 0x24, 0x04, ...code, 0xC3);
    p.call(state(0xD9, 0x35, ...at, 0x0F, 0x77), 5, 6);
    p.copy(env + 4, 2);
    p.copy(env + 8, 2);
    p.call(state(0x0F, 0x77, 0xD9, 0x35, ...at), 5, 6);
    p.copy(env + 4, 2);
    p.copy(env + 8, 2);
    p.call(state(0xDB, 0x3D, ...at, 0x0F, 0x77), 0x12345678, 0x9ABCDEF0);
    p.copy(env, 10);
    p.end('EMMS and the floating-point unit');
    // push ebx; push esi; xor esi, esi; mov esi, [esp + 12]; mov eax, edx, ebx and ecx, [esp + 16] to [esp + 28]; cmpxchg8b [esi];
    // pushfd; pop ecx; mov esi, [esp + 32]; mov [esi], eax; mov [esi + 4], edx; and ecx, 0x8D5; mov [esi + 8], ecx; pop esi; pop ebx; ret
    const exchange = p.routine(0x53, 0x56, 0x31, 0xF6, 0x8B, 0x74, 0x24, 0x0C, 0x8B, 0x44, 0x24, 0x10, 0x8B, 0x54, 0x24, 0x14, 0x8B, 0x5C, 0x24, 0x18, 0x8B, 0x4C, 0x24, 0x1C, 0x0F, 0xC7, 0x0E,
      0x9C, 0x59, 0x8B, 0x74, 0x24, 0x20, 0x89, 0x06, 0x89, 0x56, 0x04, 0x81, 0xE1, 0xD5, 0x08, 0x00, 0x00, 0x89, 0x4E, 0x08, 0x5E, 0x5B, 0xC3);
    for (const [low, high] of [[1, 2], [1, 3], [0, 2], [7, 7]]) {
      const there = p.space(8);
      p.put(there, words(1, 2));
      p.call(exchange, there, low, high, 0x11111111, 0x22222222, p.tell(12));
      p.copy(there, 8);
    }
    p.end('CMPXCHG8B');
  },
};

export const LIBRARY: Sheet[] = [strings, numbers, values, mathematics, libraryFiles, times, processor, packed];
