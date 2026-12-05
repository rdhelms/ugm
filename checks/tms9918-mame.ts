// The TMS9918A (machines/tms9918 with SEGA = 0) against MAME's TMS9918A (src/devices/video/tms9928a.cpp,
// BSD-3-Clause, at revision MAME_REVISION), whose drawing of modes 0..3 and sprites the description follows. The
// corpus is UGM's own: the runs below (port writes and reads, frames, and pictures taken), each with the SHA-256 of
// what MAME's code gives for it, driven by test/tms9918-oracle.cpp: each byte read, and each picture as 192 lines of
// 256 pixels of 3 bytes (red, green, blue). test/tms9918.test.ts compiles MAME's file at that revision (fetched at
// test time, never stored here) and requires that it gives exactly these hashes. A run takes pictures only of frames
// drawn wholly after its writes. The check runs each run on every tier and requires the same bytes. The unit of the
// result is one run.

import { elaborate, Session, sha256, interpreter, type Tier } from '../src/index.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { compiled } from '../src/compile.ts';
import { closures } from '../src/closure.ts';
import { wasm } from '../src/wasm.ts';

export const MAME_REVISION = 'mame0270';
const FILES = ['machines/tms9918/tms9918.ugm'];

// A run: a write of a byte to a port ([port, byte]; 0 data, 1 control), a read of a port (['r', port]), a read whose
// byte is not compared (['x', port]), the rest of the frame up to the end of its picture ('f'), or a picture taken
// ('s'). The frame in which a run's writes end is drawn partly while they are made, so a run reads the status after
// it without comparing the byte, which clears what that frame set.
export type Command = [number, number] | ['r' | 'x', number] | 'f' | 's';

// xorshift32, so that the runs are the same on every host.
function random(seed: number): (n: number) => number {
  let x = seed >>> 0 || 1;
  return (n) => {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    return x % n;
  };
}

const reg = (r: number, v: number): Command[] => [[1, v], [1, 0x80 | r]];
const at = (address: number, write: boolean): Command[] => [[1, address & 0xFF], [1, ((address >> 8) & 0x3F) | (write ? 0x40 : 0)]];
const fill = (address: number, bytes: number[]): Command[] => [...at(address, true), ...bytes.map((b): Command => [0, b])];

// Every byte of VRAM from the generator, then the registers, then two frames, a picture and the status.
function scene(seed: number, regs: number[], sprites?: (int: (n: number) => number) => number[]): Command[] {
  const int = random(seed);
  const vram = Array.from({ length: 0x4000 }, () => int(256));
  const out: Command[] = [...fill(0, vram)];
  if (sprites) out.push(...fill((regs[5] & 0x7F) * 0x80, sprites(int)));
  regs.forEach((v, r) => out.push(...reg(r, v)));
  out.push('f', ['x', 1], 'f', 's', ['r', 1], 'f', ['r', 1], ['r', 1]);
  return out;
}

// Sprite attributes: n entries placed on a few lines so that some lines hold more than four, then Y = 208, the
// rest of the 128 bytes 0.
function crowd(n: number) {
  return (int: (k: number) => number): number[] => {
    const out: number[] = [];
    for (let i = 0; i < n; i++) out.push((20 + 10 * (i % 5) + int(6)) & 0xFF, int(256), int(256), (int(2) << 7) | (1 + int(15)));
    out.push(208);
    while (out.length < 128) out.push(0);
    return out.slice(0, 128);
  };
}

const SCENES: [string, Command[]][] = [
  ['mode 0 (graphics I) with random tables', scene(1, [0x00, 0xC0, 0x05, 0x80, 0x01, 0x20, 0x00, 0xF4])],
  ['mode 0 with the picture blanked', scene(2, [0x00, 0x80, 0x05, 0x80, 0x01, 0x20, 0x00, 0x4C])],
  ['mode 1 (text), with the text colour 0 and then others', scene(3, [0x00, 0xD0, 0x02, 0x00, 0x00, 0x20, 0x00, 0x07])],
  ['mode 2 (graphics II) with full tables', scene(4, [0x02, 0xC0, 0x0E, 0xFF, 0x03, 0x36, 0x07, 0x01])],
  ['mode 2 with masked tables', scene(5, [0x02, 0xC0, 0x06, 0x9F, 0x00, 0x36, 0x07, 0x2D])],
  ['mode 3 (multicolour)', scene(6, [0x00, 0xC8, 0x05, 0x00, 0x01, 0x20, 0x00, 0x13])],
  ['modes 1 + 2, 2 + 3 and 1 + 3', [
    ...scene(7, [0x02, 0xD0, 0x0E, 0xFF, 0x03, 0x36, 0x07, 0x5A]).slice(0, -3), ...reg(1, 0xD8), ...reg(0, 0x02), 'f', 'f', 's',
    ...reg(1, 0xC8), 'f', 'f', 's', ...reg(0, 0x00), ...reg(1, 0xD8), 'f', 'f', 's']],
  ['8 x 8 sprites, more than four on some lines, with collisions and the early clock', scene(8, [0x00, 0xE0, 0x05, 0x80, 0x01, 0x20, 0x02, 0x01], crowd(24))],
  ['16 x 16 sprites', scene(9, [0x00, 0xE2, 0x05, 0x80, 0x01, 0x20, 0x02, 0x01], crowd(24))],
  ['magnified 8 x 8 and 16 x 16 sprites', [...scene(10, [0x00, 0xE1, 0x05, 0x80, 0x01, 0x20, 0x02, 0x01], crowd(31)), ...reg(1, 0xE3), 'f', ['x', 1], 'f', 's', ['r', 1]]],
  ['sprites over a blanked picture, and sprites ended early by Y = 208', [
    ...scene(11, [0x00, 0xA2, 0x05, 0x80, 0x01, 0x20, 0x02, 0x03], crowd(6)), ...reg(1, 0xE2), 'f', ['x', 1], 'f', 's', ['r', 1]]],
  ['VRAM reads through the read-ahead buffer, and a write between them', [
    ...fill(0x1234, [0x11, 0x22, 0x33, 0x44, 0x55]), ...at(0x1234, false), ['r', 0], ['r', 0], ['r', 0], [0, 0x99], ['r', 0], ['r', 0],
    ...at(0x3FFF, false), ['r', 0], ['r', 0], ['r', 1], ['r', 1]]],
];

// Every run of the corpus, by name.
export const RUNS: [string, Command[]][] = SCENES;

// The SHA-256 of MAME's bytes for each run, in the order of RUNS.
export const MAME_SEEN: string[] = [
  "d78630e03f573f20d02c047e27661307b8f4eb760ac98a03669b4453340d411c",
  "b11176545f3b037516fc83600296f870d86cb4336722541011001e101f823d40",
  "4d1f052e79b0c8626bf12c8acb6ea555bfaf0daad6b8ffcb8a2b7e5ecda53c47",
  "32751d073af455fecfe59436bf904905f07e86750c9d7796e34d03251915ba19",
  "485c4e72f5c181cf930b0c375010eba6a6fdd2c596a76e3698e22de92693bc03",
  "9651adf887e1c2ab63f950733df2d0ab5b9dbce6ceb17c140f92077398502ce5",
  "fe808d6e2c9c03bad50773f77ab9be3bd396f1ddc2cd3fb2e7b74399e6924fb6",
  "f97618d4dec106d89b0573de089d191ebeb1b0ff2f7c2a1a1e6aa4630107d3b7",
  "abc04c00324288939d6f81db4eb4cea18254f2f42389f0e9e2d8f673456219d4",
  "bcdd30824d7222e14fc467a78f21cdc114a7e240dfe515e4f0491fc40c9e7b36",
  "af1d701b4535a2b21ca6ae09a59623bf85abf7506962ce5779e3f51c044c46ac",
  "6d602020fe5a0df793ffd11ee7d9c5f6a68044fbee00df16abbf17218a458903",
];

// What the chip gives for a run, in the bytes test/tms9918-oracle.cpp writes: a port access takes one tick; a frame
// runs until the tick after the picture's last line (`frame` is 1).
export function seen(s: Session, commands: Command[]): Uint8Array {
  const out: number[] = [];
  const m = s.machine;
  const screen = m.memSlot('screen');
  for (const c of commands) {
    if (c === 'f') {
      let done = false;
      while (!done) {
        s.run(1);
        m.settle();
        done = Number(m.signal('frame')) === 1;
      }
      s.run(1);
    } else if (c === 's') {
      for (let i = 0; i < 256 * 192; i++) {
        const v = Number(m.memValue(screen, i));
        out.push((v >> 16) & 0xFF, (v >> 8) & 0xFF, v & 0xFF);
      }
    } else if (c[0] === 'r' || c[0] === 'x') {
      s.setInput('mode', BigInt(c[1]));
      s.setInput('rd', 1n);
      m.settle();
      if (c[0] === 'r') out.push(Number(m.signal('dout')));
      s.run(1);
      s.setInput('rd', 0n);
    } else {
      s.setInput('mode', BigInt(c[0]));
      s.setInput('din', BigInt(c[1]));
      s.setInput('wr', 1n);
      s.run(1);
      s.setInput('wr', 0n);
    }
  }
  return Uint8Array.from(out);
}

async function runAll(env: CheckEnv, tier: Tier): Promise<ItemResult[]> {
  const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'tms9918');
  return RUNS.map(([name, commands], k) => {
    const ok = sha256(seen(new Session(design, tier), commands)) === MAME_SEEN[k];
    return { id: name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['the bytes differ from MAME\'s'] };
  });
}

const tierCheck = (id: string, tier: Tier): Check => ({
  id,
  machine: 'tms9918',
  async run(env: CheckEnv): Promise<CheckResult> {
    return { check: id, unit: 'run', items: await runAll(env, tier) };
  },
});

export const tms9918Mame = tierCheck('tms9918-mame', interpreter);
export const tms9918MameCompiled = tierCheck('tms9918-mame-compiled', compiled);
export const tms9918MameClosure = tierCheck('tms9918-mame-closure', closures);
export const tms9918MameWasm = tierCheck('tms9918-mame-wasm', wasm);
