// Reruns the test programs of Hundred Rabbits' Varvara emulator uxn2 on the Varvara computer (machines/uxn, root
// varvara_computer) on the compiled tier. They are fetched at test time, at a fixed revision of a copy of uxn2's
// repository (MIT licence), and never committed:
// - etc/tests/*.tal, the programs in Uxntal source: opctest (the Uxn instruction set), system, console and file.
// - etc/utils/drifblim.rom.txt, Hundred Rabbits' Uxntal assembler drifblim as a ROM written in hexadecimal digits.
// Each program is assembled by drifblim running on this description itself, as uxn2's README assembles them: the
// assembler gets the names of the source and of the ROM as console arguments, reads the source from the file
// device, and writes the ROM through it. The ROM is then run with the console input that uxn2's makefile gives it.
// Each program writes a line "<name>: pass" or "<name>: fail" to the console for each of its tests; opctest also
// writes "Ok" for each of its 7 first parts and the number of each of its 256 instruction tests before running it,
// and stops at the first that fails. The unit of the result is one test.

import { elaborate, type Source } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { compiled } from '../src/compile.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';

export const REVISION = '4bf773ccdbcc0d958220a9b64da0b1c5b9c294fc';
const REPOSITORY = `https://codeberg.org/link2xt/uxn2/raw/commit/${REVISION}`;
export const FILES = ['machines/uxn/varvara.ugm'];
const ROOT = 'varvara_computer';
const FILE_BYTES = 65792; // a file's place in the `files` memory (varvara.ugm)
const FILE_PLACES = 8;
const SECOND = 3932160; // ticks
const LIMIT = 60 * SECOND; // the longest a program, or the assembler, may run

// A session of the machine from its first tick, with a ROM, console events ([type, byte] pairs) and files.
function start(sources: Source[], rom: Uint8Array, events: number[], files: { name: string; bytes: Uint8Array }[]): Session {
  const s = new Session(elaborate(sources, ROOT), compiled);
  s.load('rom', rom);
  const console = new Uint8Array(65536);
  console.set(events);
  s.load('console', console);
  const store = new Uint8Array(FILE_PLACES * FILE_BYTES);
  files.forEach((f, k) => {
    const at = k * FILE_BYTES;
    store.set([f.bytes.length >> 16, (f.bytes.length >> 8) & 0xff, f.bytes.length & 0xff], at);
    store.set(new TextEncoder().encode(f.name), at + 3);
    store.set(f.bytes, at + 256);
  });
  s.load('files', store);
  return s;
}

// Runs until the program exits (the system's state port is set when no vector runs), or for LIMIT ticks.
function runToExit(s: Session): boolean {
  const halted = s.machine.regSlot('v.halted');
  while (s.tick < LIMIT) {
    s.run(SECOND / 4);
    if (s.machine.regValue(halted) === 1n) return true;
  }
  return false;
}

// What the program has written to the console's output.
function stdout(s: Session): string {
  const m = s.machine;
  const slot = m.memSlot('v.stdout');
  const n = Number(m.reg('v.out_n'));
  return Array.from({ length: n }, (_, i) => String.fromCharCode(Number(m.memValue(slot, i)))).join('');
}

// The console events of command-line arguments, then of input: as uxn2 gives them.
function consoleEvents(args: string[], input: string | null): number[] {
  const out: number[] = [];
  args.forEach((a, k) => {
    for (const c of a) out.push(2, c.charCodeAt(0));
    out.push(k === args.length - 1 ? 4 : 3, 0x0a);
  });
  if (input !== null) {
    for (const c of input) out.push(1, c.charCodeAt(0));
    out.push(4, 0x0a);
  }
  return out;
}

function hexBytes(text: string): Uint8Array {
  const digits = text.replace(/[^0-9a-f]/g, '');
  return Uint8Array.from({ length: digits.length >> 1 }, (_, i) => parseInt(digits.slice(2 * i, 2 * i + 2), 16));
}

// Assembles a program's source with drifblim, on the description.
async function assemble(env: CheckEnv, sources: Source[], name: string): Promise<Uint8Array> {
  const drifblim = hexBytes(new TextDecoder().decode(await env.fetch(`${REPOSITORY}/etc/utils/drifblim.rom.txt`)));
  const source = await env.fetch(`${REPOSITORY}/etc/tests/${name}.tal`);
  const s = start(sources, drifblim, consoleEvents([`${name}.tal`, `${name}.rom`], null), [{ name: `${name}.tal`, bytes: source }]);
  if (!runToExit(s)) throw new Error(`drifblim did not finish assembling ${name}.tal`);
  const files = s.read('files');
  for (let k = 0; k < FILE_PLACES; k++) {
    const at = k * FILE_BYTES;
    const length = (files[at] << 16) | (files[at + 1] << 8) | files[at + 2];
    const end = files.indexOf(0, at + 3);
    if (new TextDecoder().decode(files.slice(at + 3, end)) === `${name}.rom`) return files.slice(at + 256, at + 256 + length);
  }
  throw new Error(`drifblim wrote no ${name}.rom: ${stdout(s)}`);
}

// The "<name>: pass" lines of a program's output, as items: each named test passes when its line says so.
function passLines(output: string, names: string[]): ItemResult[] {
  const lines = output.split('\n');
  return names.map((name) => {
    const line = lines.find((l) => l.startsWith(`${name}: `));
    const ok = line === `${name}: pass`;
    return { id: name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [line ?? 'no line for this test'] };
  });
}

type Program = { id: string; name: string; args: string[]; input: string | null; items: (output: string) => ItemResult[] };

// opctest's 7 parts that print "Ok", its 256 instruction tests (the table tests/lut of opctest.tal), and its checks of
// the stacks, memory, program counter, zero page and device page.
function opctestItems(output: string): ItemResult[] {
  const items: ItemResult[] = [];
  const oks = output.split('\n')[0].split(' ').filter((w) => w === 'Ok').length;
  for (let k = 0; k < 7; k++) {
    items.push({ id: `part ${k + 1}`, passed: k < oks ? 1 : 0, total: 1, failures: k < oks ? [] : ['no "Ok" for this part'] });
  }
  // A test has passed when the program has gone on to the next, or, for the last, has written its summary.
  const numbers = (/\n((?:[0-9a-f]{2} \n?)*)/.exec(output)?.[1] ?? '').split(/\s+/).filter((w) => w !== '').map((w) => parseInt(w, 16));
  const finished = output.includes('Opc-test: pass');
  for (let op = 0; op < 256; op++) {
    const ok = numbers.includes(op) && (numbers.includes(op + 1) || (op === 255 && finished));
    items.push({ id: `instruction test ${op.toString(16).padStart(2, '0')}`, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [numbers.includes(op) ? 'the test failed' : 'not reached'] });
  }
  items.push(...passLines(output, ['Sentinel', 'Stk-wrap', 'Ram-wrap', 'Pc1-wrap', 'Pc2-wrap', 'Zer-wrap', 'Dev-wrap']));
  return items;
}

const PROGRAMS: Program[] = [
  { id: 'uxn-opctest', name: 'opctest', args: [], input: null, items: opctestItems },
  { id: 'uxn-system-test', name: 'system', args: [], input: null,
    items: (o) => passLines(o, ['System/wst', 'System/rst', 'System/cpyl', 'System/cpyr', 'System/cpyl2', 'System/fill']) },
  // As uxn2's makefile runs it: printf "ghi" | uxn2 console.rom "abc" "def".
  { id: 'uxn-console-test', name: 'console', args: ['abc', 'def'], input: 'ghi', items: (o) => passLines(o, ['Console']) },
  { id: 'uxn-file-test', name: 'file', args: [], input: null,
    items: (o) => passLines(o, ['File/write', 'File/append', 'File/read', 'File/read(overflow)', 'File/stat', 'File/stat(oversize)',
      'File/stat(overflow)', 'File/write(overflow)', 'File/delete', 'File/success', 'File/dir(spacer)', 'File/dir(partial)']) },
];

function check(p: Program): Check {
  return {
    id: p.id,
    machine: 'uxn',
    async run(env: CheckEnv): Promise<CheckResult> {
      const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
      const rom = await assemble(env, sources, p.name);
      const s = start(sources, rom, consoleEvents(p.args, p.input), []);
      const exited = runToExit(s);
      const items = p.items(stdout(s));
      if (!exited) for (const i of items) if (i.passed === 0) i.failures.push('the program did not exit');
      return { check: p.id, unit: 'test', items };
    },
  };
}

export const [uxnOpctest, uxnSystemTest, uxnConsoleTest, uxnFileTest] = PROGRAMS.map(check);
