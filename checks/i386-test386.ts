// Runs test386.asm (https://github.com/barotto/test386.asm, GPL-3.0-or-later), an 80386 tester that runs as a PC's
// BIOS, on the 80386 ROM bench (machines/i386/rom-bench.ugm, root i386_rom_bench) on the WebAssembly tier.
//
// test386.asm is assembled by NASM (NASM_DEB) from its own sources at REVISION, configured as CONFIGURATION says (its 128 KiB
// ROM, which adds the tests of task switches, and its ASCII results written to port E9h), on the host that runs the
// check; the ROM is read as a person's own files are, named by its SHA-256 (ROM), and is never committed. CI builds it
// (.github/workflows/ci.yml). The ROM fills the bench's ROM, which the processor reads at E0000h to FFFFFh and at
// FFFE0000h to FFFFFFFFh, so that it starts at the reset vector.
//
// test386.asm runs its tests in stages, in the order of STAGES, writing each stage's code to its POST port (190h) as
// the stage begins; a stage that finds an error halts there, and the last code, FFh, says that every stage has ended.
// Stage EEh writes the results of its arithmetic and logical operations, which it does not check itself, to port E9h:
// its publisher's reference (test386-EE-reference.txt at REVISION, fetched and pinned by SHA-256) holds what an 80386
// gives.
//
// The units: each stage of STAGES, which passes when the program has written the codes of STAGES in order up to the
// stage's and then the next stage's code (the stage FFh: then halted), within RUN ticks; and "EEh results", which
// passes when the bytes written to port E9h equal the reference's. What a stage tests is what test386.asm's source
// at REVISION tests in it (its README lists the stages); a stage that passes proves no more than that.

import { elaborate } from '../src/elaborate.ts';
import { wasm } from '../src/wasm.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult, OwnFile } from '../src/evidence.ts';

export const REVISION = 'cfd052d1e64d5375dea5a681c1eadeed64ceda2c';
export const FILES = ['machines/x86/x86.ugm', 'machines/i386/i386.ugm', 'machines/i386/rom-bench.ugm'];

// The equates of test386.asm's src/configuration.asm that the build sets; every other keeps its value at REVISION.
export const CONFIGURATION: Record<string, string> = { ROM128: '1', OUT_PORT: '0xE9' };

// The NASM that assembles it: Ubuntu 24.04's package of NASM 2.16.01, fetched and pinned by SHA-256 (another NASM, such
// as 3.01, assembles other bytes).
export const NASM_DEB = 'http://archive.ubuntu.com/ubuntu/pool/universe/n/nasm/nasm_2.16.01-1build1_amd64.deb';
export const NASM_DEB_SHA256 = '22eede0f2dd62343b0298182f62f7485704fe02f166395b02c92a8883377e0b3';

export const ROM_SHA256 = '163f390043ed4e78a3b3cc37a689cb45d4b4ea7ad13e3be1bed0a94bc6bede52';
export const ROM: OwnFile = { name: 'test386.bin (test386.asm at cfd052d1, ROM128 equ 1, OUT_PORT equ 0xE9)', bytes: 131072, sha256: ROM_SHA256 };
export const REFERENCE = { url: `https://raw.githubusercontent.com/barotto/test386.asm/${REVISION}/test386-EE-reference.txt`, sha256: '2adb13adf0931c7c2f4e71e620d1390f1f333ff12adc1dc000e4903060c2867c' };

// The stages, in the order in which the 128 KiB ROM runs them (test386.asm's README).
export const STAGES = [0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x08, 0x09, 0x20, 0x21, 0x22, 0x0B, 0x0C, 0x0D, 0x0E, 0x0F, 0x10, 0x11, 0x12,
  0x13, 0x14, 0x15, 0x16, 0x17, 0x18, 0x19, 0x1A, 0x1B, 0x1C, 0xE0, 0xEE, 0xFF];

const POST_PORT = 0x190;
const OUT_PORT = 0xE9;
const ROM_BYTES = 0x20000; // the bench's ROM (machines/i386/rom-bench.ugm)
const RUN = 3_000_000_000;
const HALTED = 6n; // the EU state of a halted processor (machines/x86/x86.ugm, HALTED)

const hex = (n: number): string => n.toString(16).toUpperCase().padStart(2, '0');
export const stageName = (code: number): string => `stage ${hex(code)}h`;

// The POST codes and the port E9h bytes that the ROM writes, and whether the processor halted, within RUN ticks.
export async function runTest386(env: CheckEnv, rom: Uint8Array): Promise<{ posts: number[]; out: Uint8Array; halted: boolean }> {
  const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'i386_rom_bench');
  const m = wasm(design);
  const romSlot = m.memSlot('rom');
  const words = new Uint32Array(ROM_BYTES);
  words.set(rom, ROM_BYTES - rom.length);
  m.writeMemory(romSlot, words);
  const wr = m.signalSlot('cpu.wr');
  const io = m.signalSlot('cpu.io');
  const addr = m.signalSlot('cpu.addr');
  const data = m.signalSlot('cpu.data');
  const be = m.signalSlot('cpu.be');
  const es = m.regSlot('cpu.es');
  const posts: number[] = [];
  const out: number[] = [];
  let ticks = 0;
  let last = -2;
  // A write holds wr through its T2: each write is taken once, in its first tick. Each byte written is the byte of an
  // enabled lane k of the 32-bit bus, to port addr + k.
  while (ticks < RUN && m.regValue(es) !== HALTED) {
    const base = ticks;
    ticks += m.run(Math.min(10_000_000, RUN - ticks), [wr], (k) => {
      const t = base + k;
      if (m.signalNumber(io) === 1 && t !== last + 1) {
        for (let lane = 0; lane < 4; lane++) {
          if (((m.signalNumber(be) >>> lane) & 1) === 0) continue;
          const port = (m.signalNumber(addr) + lane) & 0xFFFF;
          const byte = (m.signalNumber(data) >>> (8 * lane)) & 0xFF;
          if (port === POST_PORT) posts.push(byte);
          if (port === OUT_PORT) out.push(byte);
        }
      }
      if (m.signalNumber(io) === 1) last = t;
      return false;
    });
  }
  return { posts, out: new Uint8Array(out), halted: m.regValue(es) === HALTED };
}

export const i386Test386: Check = {
  id: 'i386-test386',
  machine: 'i386',
  own: [ROM],
  async run(env: CheckEnv): Promise<CheckResult> {
    const rom = await env.own(ROM);
    if (rom === null) throw new Error(`no copy of ${ROM.name}`);
    const reference = await env.fetch(REFERENCE.url);
    if (sha256(reference) !== REFERENCE.sha256) throw new Error(`${REFERENCE.url} is not the file pinned`);
    const { posts, out, halted } = await runTest386(env, rom);
    const items: ItemResult[] = STAGES.map((code, k) => {
      const ok = STAGES.slice(0, k + 1).every((c, j) => posts[j] === c) &&
        (k + 1 < STAGES.length ? posts[k + 1] === STAGES[k + 1] : halted && posts.length === STAGES.length);
      const failure = `the POST codes written were ${posts.map(hex).join(' ')}${halted ? ', then the processor halted' : ''}`;
      return { id: stageName(code), passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [failure] };
    });
    const text = new TextDecoder().decode(out).split('\n');
    const want = new TextDecoder().decode(reference).split('\n');
    const same = out.length === reference.length && out.every((b, i) => b === reference[i]);
    const line = text.findIndex((l, i) => l !== want[i]);
    items.push({ id: 'EEh results', passed: same ? 1 : 0, total: 1,
      failures: same ? [] : [`line ${line + 1} is "${text[line] ?? ''}", the reference's "${want[line] ?? ''}" (${text.length} lines written, ${want.length} in the reference)`] });
    return { check: this.id, unit: 'outcome', items };
  },
};
