// Reruns tests that CPython, the Python that its makers publish (https://github.com/python/cpython, PSF-2.0), has for itself, of a fixed
// version, on machines/python on the WebAssembly tier (the other tiers agree with it by the machine's tier agreement check,
// checks/tiers.ts). They are fetched at test time.
//
// CPython's tests are programs in Python that use its modules `unittest` and `test.support`. `unittest` runs here as CPython has it, except
// its parts that run whole files; `test.support` is mostly about the computer around CPython, so checks/python-tests has a small one, which
// skips the tests that are about CPython's own workings, about files and processes, or about much memory. A test
// passes when `unittest` says so. One that is skipped is not counted. One that takes more than MOST_TICKS ticks fails. The unit of the
// result is one test.
//
// One thing in the files is changed: a character that a text names (as in "\N{EM SPACE}") stands there by its number, since the machine does not
// have the names of all characters, and otherwise one such text would keep all tests of a file from running.

import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { elaborate } from '../src/index.ts';
import type { Design } from '../src/ir.ts';
import { wasm, type WasmMachine } from '../src/wasm.ts';
import { unzip } from '../web/zip.ts';

const REVISION = '627894459a84be3488a1789919679c997056a03c'; // v3.13.11
const SOURCE = `https://codeload.github.com/python/cpython/zip/${REVISION}`;
const HERE = 'checks/python-tests/';
const OWN = ['run.py', 'unittest/__init__.py', 'unittest/mock.py', ...['__init__', 'os_helper', 'import_helper', 'threading_helper', 'script_helper', 'warnings_helper'].map((f) => `test/support/${f}.py`)];
// Modules that some test files import, but which are not there: their names are missing only when a test uses them.
const MISSING = ['_ast', '_datetime', '_interpreters', '_testcapi', '_testinternalcapi', '_testlimitedcapi', 'ast', 'concurrent/futures', 'dis', 'doctest', 'opcode', 'pydoc', 'select', 'subprocess', 'sysconfig', 'tokenize', 'unicodedata'];
const CHARACTERS: Record<string, number> = {
  'AMPERSAND': 0x26, 'CEDILLA': 0xb8, 'CIRCLED NUMBER THIRTY NINE': 0x32b4, 'COPYRIGHT SIGN': 0xa9, 'CYRILLIC SMALL LETTER ZHE': 0x436,
  'DIGIT SEVEN': 0x37, 'EM SPACE': 0x2003, 'EMPTY SET': 0x2205, 'EN SPACE': 0x2002, 'FULLWIDTH DIGIT ZERO': 0xff10, 'GREATER-THAN SIGN': 0x3e,
  'GREEK CAPITAL LETTER DELTA': 0x394, 'GREEK SMALL LETTER ZETA': 0x3b6, 'HANGZHOU NUMERAL TWENTY': 0x3039,
  'LATIN SMALL LETTER A WITH DIAERESIS': 0xe4, 'LATIN SMALL LETTER O WITH HORN': 0x1a1, 'LATIN SMALL LETTER Y WITH CIRCUMFLEX': 0x177,
  'LEFT CURLY BRACKET': 0x7b, 'LESS-THAN SIGN': 0x3c, 'LONG RIGHTWARDS SQUIGGLE ARROW': 0x27ff, 'NARROW NO-BREAK SPACE': 0x202f,
  'NO-BREAK SPACE': 0xa0, 'RIGHT CURLY BRACKET': 0x7d, 'ROMAN NUMERAL SIX': 0x2165, 'SNAKE': 0x1f40d, 'SNOWMAN': 0x2603, 'SOFT HYPHEN': 0xad,
  'SUBSCRIPT TWO': 0x2082, 'THAI DIGIT SIX': 0xe56,
};

export const PYTHON = [
  'webassembly/float', 'webassembly/number', 'lua/elementary',
  ...['python', 'names', 'text', 'objects', 'lex', 'parse', 'compile', 'run', 'natives', 'library', 'modules', 'modules-taken', 'modules-taken-more', 'modules-taken-third'].map((f) => `python/${f}`),
];
export async function pythonDesign(env: Pick<CheckEnv, 'text'>, root: string, others: string[]): Promise<Design> {
  return elaborate(await Promise.all([...PYTHON, ...others].map(async (f) => ({ file: `machines/${f}.ugm`, text: await env.text(`machines/${f}.ugm`) }))), root);
}

// ----- the files ------------------------------------------------------------------------------------------------------------------------

type Files = Map<string, Uint8Array>;
let files: { env: CheckEnv; read: Promise<Files> } | null = null;
async function read(env: CheckEnv): Promise<Files> {
  const top = `cpython-${REVISION}/Lib/`;
  const text = new TextDecoder();
  const bytes = new TextEncoder();
  const out: Files = new Map();
  for (const f of (await unzip(await env.fetch(SOURCE))).files) if (f.name.startsWith(top) && /\.py$|\/(math|config)data\//.test(f.name)) out.set(f.name.slice(top.length), f.bytes);
  for (const [name, content] of out) {
    if (!/^test\/\w+\.py$/.test(name)) continue;
    out.set(name, bytes.encode(text.decode(content).replace(/(?<!\\)((?:\\\\)*)\\N\{([A-Z -]+)\}/g, (all, before: string, called: string) => CHARACTERS[called] === undefined ? all : `${before}\\U${CHARACTERS[called].toString(16).padStart(8, '0')}`)));
  }
  for (const f of OWN) out.set(f, bytes.encode(await env.text(HERE + f)));
  const missing = bytes.encode(await env.text(`${HERE}missing.py`));
  for (const f of MISSING) out.set(`${f}.py`, missing);
  return out;
}
export function pythonFiles(env: CheckEnv): Promise<Files> {
  if (files?.env !== env) files = { env, read: read(env) };
  return files.read;
}

// ----- running a program ----------------------------------------------------------------------------------------------------------------

const [ASK, REST, FAILED] = [4, 3, 8]; // `doing` in machines/python/python.ugm
const TICKS = 64; // run at a time
const MOST_TICKS = 25_000; // in which one test must end
const AT_ONCE = 100; // tests run before the machine is put back to its state before the first
const PRINTED = 1 << 20; // of its characters are kept in machines/python/bench.ugm

export class PythonBench {
  private readonly m: WasmMachine;
  private readonly fresh: ReturnType<WasmMachine['held']>;
  private readonly files: Files;
  constructor(d: Design, files: Files) {
    this.files = files;
    this.m = wasm(d) as WasmMachine;
    this.m.setInput('time', new BigUint64Array(new Float64Array([1_766_800_000]).buffer)[0]);
    for (let i = 0; i < 100_000 && this.doing() !== ASK; i++) this.m.run(1, [], () => false);
    if (this.doing() !== ASK) throw new Error('the library did not come to its end');
    this.fresh = this.m.held();
  }
  private doing(): number { return Number(this.m.reg('doing')); }
  private text(at: number): string {
    const m = this.m;
    const heap = m.memSlot('heap');
    const n = Number(m.memValue(heap, at + 1) & 0xffffffn);
    const wide = Number(m.memValue(heap, at) >> 56n) !== 1;
    let out = '';
    for (let i = 0; i < n; i++) out += String.fromCodePoint(Number((m.memValue(heap, at + 2 + (i >> (wide ? 1 : 3))) >> BigInt(wide ? 32 * (i & 1) : 8 * (i & 7))) & (wide ? 0x1fffffn : 255n)));
    return out;
  }
  // What stands in a folder, one name a line.
  private names(folder: string): Uint8Array | undefined {
    const names = new Set([...this.files.keys()].filter((f) => f.startsWith(folder)).map((f) => f.slice(folder.length).split('/')[0]));
    return names.size === 0 ? undefined : new TextEncoder().encode([...names].join('\n'));
  }
  // Runs a program. `hear` gets what it prints, as it prints it, and says how many ticks from now on it may still take.
  // The result is '' if it came to its end.
  run(program: string, hear: (printed: string) => number | null): string {
    const m = this.m;
    m.hold(this.fresh);
    const bytes = new TextEncoder().encode(program);
    m.writeMemory(m.memSlot('vm.given'), Uint32Array.from(bytes));
    m.setInput('given_n', BigInt(bytes.length));
    m.setInput('files_given', 0n);
    let read = 0;
    let given = 0;
    let left = MOST_TICKS;
    const printed = m.memSlot('printed');
    for (;;) {
      m.run(TICKS, [], () => false);
      left -= TICKS;
      const n = Number(m.reg('printed_n'));
      if (n !== read) {
        let text = '';
        for (; read < n; read++) text += String.fromCodePoint(Number(m.memValue(printed, read % PRINTED)));
        left = hear(text) ?? left;
      }
      const doing = this.doing();
      if (doing === REST || doing === FAILED) { m.setInput('given_n', 0n); return doing === REST ? '' : 'the machine has no room left'; }
      if (doing === ASK && Number(m.reg('asked')) === 3 && Number(m.reg('files_n')) === given) {
        const path = this.text(Number(m.memValue(m.memSlot('stack'), Number(m.reg('ask_at'))) & 0xffffffffn)).replace(/^\//, '');
        const file = this.files.get(path) ?? (path === '' || path.endsWith('/') ? this.names(path) : undefined);
        if (file) m.writeMemory(m.memSlot('vm.given'), Uint32Array.from(file));
        m.setInput('file_n', BigInt(file ? file.length : 0xffffffff));
        m.setInput('files_given', BigInt(++given));
      } else if (left <= 0) { m.setInput('given_n', 0n); return 'it did not end'; }
    }
  }
}

// What each test of a file gives, by its name: '' if it passes, or why not.
export function testsOf(bench: PythonBench, file: string): Map<string, string> {
  const out = new Map<string, string>();
  let begun = 0;
  for (;;) {
    const from = begun;
    let now = '';
    let line = '';
    let said = '';
    let ended = false;
    const end = bench.run(`import run\nrun.main('${file}', ${from}, ${AT_ONCE})\n`, (printed) => {
      let more: number | null = null;
      line += printed;
      said = (said + printed).slice(-2000);
      const lines = line.split('\n');
      line = lines.pop()!;
      for (const l of lines) {
        const m = /^\x01(\w+) (\S+) ?(.*)$/.exec(l);
        if (!m) continue;
        if (m[1] === 'run') { now = m[2]; begun++; more = MOST_TICKS; }
        if (m[1] === 'ok') out.set(now, '');
        if (m[1] === 'fail') out.set(now, m[3] || 'it fails');
        if (m[1] === 'end') { now = ''; ended = m[2] === 'True'; }
      }
      return more;
    });
    if (now === '' && begun === 0) throw new Error(`${file} does not run: ${end} ${said}`);
    if (ended) return out;
    if (now === '' && end !== '') throw new Error(`${file}: ${end}`);
    if (now === '') continue;
    if (!out.has(now)) out.set(now, end || said.trim().split('\n').pop()!);
    if (begun === from) throw new Error(`${file}: no test ran after ${now}`);
  }
}

// ----- the checks -----------------------------------------------------------------------------------------------------------------------

const LANGUAGE = [
  'asyncgen', 'augassign', 'baseexception', 'binop', 'builtin', 'call', 'class', 'compare', 'contains', 'coroutines',
  'decorators', 'descr', 'dictcomps', 'exceptions', 'fstring', 'funcattrs', 'generator_stop', 'generators', 'global',
  'isinstance', 'iter', 'keywordonlyarg', 'listcomps', 'named_expressions', 'patma', 'positional_only_arg', 'print', 'property',
  'raise', 'richcmp', 'scope', 'string_literals', 'super', 'syntax', 'types', 'unary', 'unpack', 'with', 'yield_from',
];
const TYPES = [
  'bool', 'bytes', 'complex', 'dict', 'dictviews', 'enumerate', 'float', 'format', 'hash', 'index', 'int', 'list', 'long',
  'numeric_tower', 'pow', 'range', 'slice', 'sort', 'str', 'tuple', 'userstring',
];
const MODULES = [
  'abc', 'base64', 'binascii', 'bisect', 'cmath', 'collections', 'colorsys', 'configparser', 'contextlib', 'copy', 'csv',
  'dataclasses', 'decimal', 'defaultdict', 'deque', 'difflib', 'enum', 'fnmatch', 'fractions', 'functools', 'graphlib', 'gzip',
  'heapq', 'hmac', 'html', 'itertools', 'json', 'math', 'operator', 'ordered_dict', 'pickle', 'posixpath', 'pprint', 'random',
  're', 'reprlib', 'sched', 'secrets', 'statistics', 'string', 'struct', 'textwrap', 'urlparse', 'userdict', 'userlist', 'uuid',
  'weakref', 'zlib',
];

const check = (id: string, names: string[]): Check => ({
  id,
  machine: 'python',
  async run(env: CheckEnv): Promise<CheckResult> {
    const bench = new PythonBench(await pythonDesign(env, 'python_bench(HEAP = 4194304)', ['python/bench']), await pythonFiles(env));
    const items = names.flatMap((file) => [...testsOf(bench, `test_${file}`)].map(([test, why]): ItemResult => ({ id: `${file} ${test}`, passed: why === '' ? 1 : 0, total: 1, failures: why === '' ? [] : [why] })));
    return { check: this.id, unit: 'test', items };
  },
});
export const pythonLanguageTests = check('python-language-tests', LANGUAGE);
export const pythonTypeTests = check('python-type-tests', TYPES);
export const pythonModuleTests = check('python-module-tests', MODULES);
