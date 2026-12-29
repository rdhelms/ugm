// Programs written for UGM (checks/java-programs), on machines/java and on OpenJDK's virtual machine. They print what the
// instructions do with numbers at their limits and with pseudo-random ones, numbers as text and text as numbers, arrays, fields and
// methods of classes and interfaces, exceptions, threads that wait for each other, and what UGM's class library
// does where Java's own does the same. RESULTS has the first 128 bits of the SHA-256 of what OpenJDK prints; test/java-original.test.ts
// requires exactly these. The unit of the result is one program.

import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { elaborate, type Design } from '../src/index.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import { archive, compiled, library, librarySource, programSource, type Files } from './java-library.ts';
import type { ClassFile } from './java-compiler.ts';

const MACHINE = ['webassembly/float', 'webassembly/number', 'lua/elementary', 'deflate/inflate', 'java/java', 'java/classes', 'java/code', 'java/run', 'java/dex', 'java/natives', 'java/reflect'];
export async function javaDesign(env: Pick<CheckEnv, 'text'>, root: string, others: string[]): Promise<Design> {
  return elaborate(await Promise.all([...MACHINE, ...others].map(async (f) => ({ file: `machines/${f}.ugm`, text: await env.text(`machines/${f}.ugm`) }))), root);
}

const PRINTED = 65536; // the machine keeps so many of the characters printed last

// What a program prints until it ends or, for a device around the machine, prints a line `END`: whole, since it is read often enough.
export function printedBy(design: Design, set: { archive: Uint8Array; library: Uint8Array; lengths: (name: 'archive_n' | 'library_n', n: bigint) => [kind: 'reg' | 'input', name: string, value: bigint] }, slices: number): string | null {
  const m = wasm(design);
  for (const name of ['archive', 'library'] as const) {
    m.writeMemory(m.memSlot(`vm.${name}`), Uint32Array.from(set[name]));
    const [kind, where, value] = set.lengths(`${name}_n`, BigInt(set[name].length));
    if (kind === 'reg') m.setReg(where, value); else m.setInput(where, value);
  }
  m.setInput('now', 1766800000n);
  const text = m.memSlot('vm.printed');
  let out = '';
  for (let i = 0, n = 0; i < slices; i++) {
    m.run(1024, [], () => false);
    const end = Number(m.reg('vm.printed_n'));
    if (end - n > PRINTED) throw new Error('it prints more at a time than this check reads');
    for (; n < end; n++) out += String.fromCharCode(Number(m.memValue(text, n % PRINTED)));
    if (m.reg('doing') === ENDED || out.endsWith('\nEND\n')) return out;
  }
  return null;
}
const ENDED = 6n;

export const PROGRAMS = ['Arrays', 'Collections', 'Memory', 'Numbers', 'Objects', 'Texts', 'Threads', 'Throws'];
export const RESULTS: Record<string, string> = {
  Arrays: 'd21c93a0e98a0f6e735c97a04c0ef2dc',
  Collections: 'ec4cea7e04e617656d70ddaf275da48d',
  Memory: '5df450025a5bdf5f4c678ca6a6adfa60',
  Numbers: '93f42517c710e92b675557f78594f08e',
  Objects: '9e0f44a56f48fc8060e4ed5ff0b18fb2',
  Texts: '14fcd6aa3f7fd5d7e064fc6e9c6a0f66',
  Threads: '66be53f2f21e99f4fcba8834f51fdacb',
  Throws: 'c7f39392a17a060d0a39560c1a388f48',
};
export const resultOf = (printed: string): string => sha256(new TextEncoder().encode(printed)).slice(0, 32);
export const program = async (env: Pick<CheckEnv, 'text' | 'list'>, source: Files, name: string): Promise<ClassFile[]> =>
  compiled(source, await programSource(env, 'checks/java-programs', name));

export const javaPrograms: Check = {
  id: 'java-programs',
  machine: 'java',
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    const design = await javaDesign(env, 'java_bench', ['java/bench']);
    const source = await librarySource(env);
    const made = library(source);
    const items: ItemResult[] = [];
    for (const name of PROGRAMS) {
      if (units && !units.includes(name)) continue;
      const set = { archive: archive(await program(env, source, name), `Main-Class: ${name}\n`), library: made, lengths: (at: string, n: bigint): ['input', string, bigint] => ['input', at, n] };
      const printed = printedBy(design, set, 100_000);
      const failures = printed === null ? ['no end'] : resultOf(printed) !== RESULTS[name] ? ['it prints other text than OpenJDK'] : [];
      items.push({ id: name, passed: failures.length ? 0 : 1, total: 1, failures });
    }
    return { check: this.id, unit: 'program', items };
  },
};
