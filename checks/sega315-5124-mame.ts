// The Sega 315-5124 (machines/sega315-5124: machines/tms9918 with SEGA = 1) against MAME's 315-5124
// (src/devices/video/315_5124.cpp, BSD-3-Clause, at revision MAME_REVISION), whose behaviour the description follows.
// The corpus is UGM's own: the runs below (port writes and reads, frames, and pictures taken), each with the SHA-256 of
// what MAME's code gives for it, driven by test/sega315-5124-oracle.cpp: each byte read, and each picture as 192 lines
// of 256 pixels of 3 bytes (red, green, blue). test/sega315-5124.test.ts compiles MAME's file at that revision (fetched
// at test time, never stored here) and requires that it gives exactly these hashes. A run takes pictures only of frames
// drawn wholly after its writes. The check runs each run on the WebAssembly tier, the fastest tier on it as measured
// (the other tiers agree with it by the machine's tier agreement check, checks/tiers.ts). The unit of the result is one
// run.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import type { Tier } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';

export const MAME_REVISION = 'mame0270';
export const FILES = ['machines/tms9918/tms9918.ugm', 'machines/sn76489/sn76489.ugm', 'machines/sega315-5124/sega315-5124.ugm', 'machines/sn76489/sega-psg.ugm'];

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

// Every byte of VRAM and of CRAM from the generator, then the registers, then frames, a picture and the status.
function scene(seed: number, regs: number[], sprites?: (int: (n: number) => number) => number[]): Command[] {
  const int = random(seed);
  const vram = Array.from({ length: 0x4000 }, () => int(256));
  const cram = Array.from({ length: 32 }, () => int(64));
  const out: Command[] = [...fill(0, vram), [1, 0x00], [1, 0xC0], ...cram.map((c): Command => [0, c])];
  if (sprites) out.push(...fill((regs[5] & 0x7E) << 7, sprites(int)));
  regs.forEach((v, r) => out.push(...reg(r, v)));
  out.push('f', ['x', 1], 'f', 's', ['r', 1], 'f', ['r', 1], ['r', 1]);
  return out;
}

// Mode 4 sprite attributes: n entries placed on a few lines so that some lines hold more than eight, then Y = 0xD0;
// the 64 Y bytes, 64 unused bytes, then X and tile for each entry.
function crowd(n: number) {
  return (int: (k: number) => number): number[] => {
    const y = Array.from({ length: 64 }, (_, i) => (i < n ? (20 + 12 * (i % 4) + int(8)) & 0xFF : i === n ? 0xD0 : int(256)));
    const xt = Array.from({ length: 64 }, () => [int(256), int(256)]).flat();
    return [...y, ...Array.from({ length: 64 }, () => 0), ...xt];
  };
}

// Registers 0..10 of mode 4: M4 in register 0, the picture on in register 1, the name table at 0x3800, the sprite
// table at 0x3F00 and sprite tiles at 0x2000 unless a scene says otherwise.
const mode4 = (r0: number, r1: number, r6: number, r7: number, r8: number, r9: number): number[] => [0x04 | r0, 0x80 | r1, 0xFF, 0xFF, 0xFF, 0xFF, r6, r7, r8, r9, 0xFF];

const SCENES: [string, Command[]][] = [
  ['mode 4 with random tiles and colours', scene(1, mode4(0x00, 0x40, 0xFB, 0x03, 0x00, 0x00))],
  ['mode 4 scrolled both ways', scene(2, mode4(0x00, 0x40, 0xFB, 0x15, 0x2D, 0x63))],
  ['mode 4 scrolled, with the top rows and the right columns locked and the left column blanked', scene(3, mode4(0xE0, 0x40, 0xFB, 0x0A, 0x93, 0xD9))],
  ['mode 4 with the picture blanked', scene(4, mode4(0x00, 0x00, 0xFB, 0x0C, 0x00, 0x00))],
  ['8 x 8 sprites, more than eight on some lines, with collisions', scene(5, mode4(0x00, 0x40, 0xFB, 0x01, 0x00, 0x00), crowd(40))],
  ['8 x 16 sprites, shifted left, from the second sprite tiles', scene(6, mode4(0x08, 0x42, 0xFF, 0x01, 0x11, 0x05), crowd(40))],
  ['zoomed 8 x 8 and 8 x 16 sprites', [...scene(7, mode4(0x00, 0x41, 0xFB, 0x01, 0x00, 0x00), crowd(24)), ...reg(1, 0xC3), 'f', ['x', 1], 'f', 's', ['r', 1]]],
  ['sprites ended early by Y = 0xD0, with background priority', scene(8, mode4(0x20, 0x40, 0xFB, 0x06, 0x07, 0x00), crowd(5))],
  ['mode 0 (graphics I) in Sega\'s palette, with sprites', scene(9, [0x00, 0xE0, 0x05, 0x80, 0x01, 0x20, 0x02, 0xF4, 0, 0, 0xFF])],
  ['VRAM and CRAM accesses through the ports, and reads through the read-ahead buffer', [
    ...fill(0x1234, [0x11, 0x22, 0x33, 0x44, 0x55]), ...at(0x1234, false), ['r', 0], ['r', 0], ['r', 0], [0, 0x99], ['r', 0], ['r', 0],
    [1, 0x05], [1, 0xC0], [0, 0x3F], [0, 0x2A], ...at(0x3FFF, false), ['r', 0], ['r', 0], ['r', 1], ['r', 1]]],
];

// Every run of the corpus, by name.
export const RUNS: [string, Command[]][] = SCENES;

// The SHA-256 of MAME's bytes for each run, in the order of RUNS.
export const MAME_SEEN: string[] = [
  "7ca36e45f8ef2551bec218117cdc16252511fd80eda10a8b9fd4163faf334bf2",
  "6d9d57759a601ab1f3595ece04fc23a87e2802ef0f09e910e577f189ae60255a",
  "160a06d263d78e89cc6da883d620c1dae71cd683dd8136b38da63579c05916d1",
  "3c3ac3b280c3ec0dbe5a7e4cec19dfbffc43903c540eb0404f3952d38f9516b9",
  "210a04ef5f3810d0556208971fb3401c3630e8f482f556bdd2fa30a55a48ac08",
  "5f9d8d5f6d6cd5335a3d49e2157472a8a1fe5aae4cfa831b2de87697666d89c9",
  "40a785c3df12002ab3e6475bf88d67619a816c997aa91d4c199d766f63b2879f",
  "aabb3bd6ee3ae2667fab24342927d785cdf50164a0ae5b2d08f06641380fcc14",
  "3d0634ef0eb0b3df1028fbc58b4e3c217c3020556d7a96de06b0bc308e56cca4",
  "f6321a5437ab80f7bf2c6f57833c9a6321b13c60383301a823e47748e8d91280",
];

// The names of a root's port signals and of the memory that holds its picture, 256 pixels a line from element 0.
export type Ports = { addr: string; rd: string; wr: string; din: string; dout: string; screen: string };
const PORTS: Ports = { addr: 'io_addr', rd: 'io_rd', wr: 'io_wr', din: 'din', dout: 'dout', screen: 'core.screen' };

// What the chip gives for a run, in the bytes test/sega315-5124-oracle.cpp writes: a port access takes one tick; a
// frame runs until the tick after the picture's last line (`frame` is 1).
export function seen(s: Session, commands: Command[], ports: Ports = PORTS): Uint8Array {
  const out: number[] = [];
  const m = s.machine;
  const screen = m.memSlot(ports.screen);
  const port = (p: number): bigint => BigInt(p === 0 ? 0xBE : 0xBF);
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
      s.setInput(ports.addr, port(c[1]));
      s.setInput(ports.rd, 1n);
      m.settle();
      if (c[0] === 'r') out.push(Number(m.signal(ports.dout)));
      s.run(1);
      s.setInput(ports.rd, 0n);
    } else {
      s.setInput(ports.addr, port(c[0]));
      s.setInput(ports.din, BigInt(c[1]));
      s.setInput(ports.wr, 1n);
      s.run(1);
      s.setInput(ports.wr, 0n);
    }
  }
  return Uint8Array.from(out);
}

async function runAll(env: CheckEnv, tier: Tier): Promise<ItemResult[]> {
  const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'sega315_5124');
  return RUNS.map(([name, commands], k) => {
    const ok = sha256(seen(new Session(design, tier), commands)) === MAME_SEEN[k];
    return { id: name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['the bytes differ from MAME\'s'] };
  });
}

const tierCheck = (id: string, tier: Tier): Check => ({
  id,
  machine: 'sega315-5124',
  async run(env: CheckEnv): Promise<CheckResult> {
    return { check: id, unit: 'run', items: await runAll(env, tier) };
  },
});

export const sega315_5124Mame = tierCheck('sega315-5124-mame', wasm);
