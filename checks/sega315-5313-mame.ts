// The Sega 315-5313 (machines/sega315-5313) against MAME's 315-5313 (src/devices/video/315_5313.cpp, BSD-3-Clause, at
// revision MAME_REVISION), which is not the source of its timing. The corpus is UGM's own: the runs below (word
// writes and reads of the VDP's ports, words of the 68000's memory for transfers to read, frames, and pictures taken),
// each with the SHA-256 of what MAME's code gives for it, driven by test/sega315-5313-oracle.cpp: each word read (high
// byte first, with the bits of its mask) and each picture as its lines of its pixels of 3 bytes (red, green, blue).
// test/sega315-5313.test.ts compiles MAME's files at that revision (fetched at test time, never stored here) and
// requires that they give exactly these hashes.
//
// Where MAME and ares differ, the description follows ares (checks/genesis-ares.ts), and the runs stay out of it: the
// status is compared without its sprite overflow and horizontal blanking bits, and read at a frame's end; CRAM's and
// VSRAM's words are compared in the bits that those memories hold; lines with their own horizontal scroll have
// multiples of 16 pixels where columns have their own vertical scroll; no plane has an invalid size code; sprites come
// from tables that do not start again at an entry; a fill's first word is not read back. Each transfer stays within
// its source's 128 KiB, and each run sets register 1 bit 2 (mode 5) before it accesses VRAM or runs a frame (with that
// bit 0 the chip is in mode 4, which checks/sega315-5313-mode4-mame.ts judges and MAME's sega315_5313_device does not
// have). A run takes pictures only of frames drawn wholly after its writes. MAME's accesses and transfers take no
// time; here each access takes the 4 ticks of a 68000's bus cycle, and as many more as the chip holds it, and before a
// command or a read the run waits for a transfer, fill or copy in progress to end, as a program waits on the status's
// DMA bit. The check runs each run on the WebAssembly tier (the other tiers agree with it by the machine's tier
// agreement check, checks/tiers.ts). The unit of the result is one run.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import type { Tier } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';

export const MAME_REVISION = 'mame0270';
export const FILES = ['machines/sn76489/sn76489.ugm', 'machines/sn76489/sega-psg.ugm', 'machines/sega315-5313/sega315-5313.ugm', 'machines/tms9918/tms9918.ugm'];

// A run: a write of a word at a word offset of the VDP (['w', offset, word]), a read at one whose bits of the mask
// are compared (['r', offset, mask]), a word of the 68000's memory (['m', byte address, word]), the rest of the frame
// up to the start of the line at which the V interrupt becomes pending ('f'), or a picture taken ('s').
export type Command = ['w', number, number] | ['r', number, number] | ['m', number, number] | 'f' | 's';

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

const DATA = 0;
const CONTROL = 2;
const STATUS = 0xFFBB; // but for the sprite overflow and the horizontal blanking
const CRAM_BITS = 0x0EEE, VSRAM_BITS = 0x07FF; // the bits that those memories hold
// The targets of the control port's commands: the code's bits 3..0.
const VRAM_WRITE = 1, CRAM_WRITE = 3, VSRAM_WRITE = 5, VRAM_READ = 0, VSRAM_READ = 4, CRAM_READ = 8, DMA = 0x20;

const reg = (r: number, v: number): Command => ['w', CONTROL, 0x8000 | (r << 8) | v];
// The two words of a command with the code and the address.
const at = (code: number, address: number): Command[] => [
  ['w', CONTROL, ((code & 3) << 14) | (address & 0x3FFF)], ['w', CONTROL, ((code >> 2) << 4) | (address >> 14)]];
const words = (code: number, address: number, ws: number[]): Command[] => [...at(code, address), ...ws.map((w): Command => ['w', DATA, w])];
const reads = (code: number, address: number, n: number, mask = 0xFFFF): Command[] => [
  ...at(code, address), ...Array.from({ length: n }, (): Command => ['r', DATA, mask])];

// The registers, then every word of VRAM, CRAM and 40 of VSRAM from the generator, then frames, a picture, the status,
// and a few words read back from each memory.
function scene(seed: number, regs: [number, number][], vram?: (int: (n: number) => number) => number[]): Command[] {
  const int = random(seed);
  const v = vram ? vram(int) : Array.from({ length: 0x8000 }, () => int(0x10000));
  const cram = Array.from({ length: 64 }, () => int(0x10000) & 0x0EEE);
  const vsram = Array.from({ length: 40 }, () => int(0x10000) & 0x07FF);
  return [
    ...regs.map(([r, x]) => reg(r, x)),
    reg(15, 2), ...words(VRAM_WRITE, 0, v), ...words(CRAM_WRITE, 0, cram), ...words(VSRAM_WRITE, 0, vsram),
    'f', ['r', CONTROL, 0], 'f', 's', ['r', CONTROL, STATUS],
    reg(15, 2), ...reads(VRAM_READ, 0x1234, 4), ...reads(CRAM_READ, 0x0010, 4, CRAM_BITS), ...reads(VSRAM_READ, 0x0004, 4, VSRAM_BITS),
  ];
}

// Registers of a scene: H40 (register 12 = 0x81) or H32, the picture on, plane A at 0xC000, the window at 0xB000,
// sprites at 0xA800, plane B at 0xE000, the H scroll table at 0xAC00, and those given.
function mode5(h40: boolean, more: [number, number][]): [number, number][] {
  const base: [number, number][] = [[0, 0x04], [1, 0x44], [2, 0x30], [3, 0x2C], [4, 0x07], [5, 0x54], [7, 0x00], [10, 0xFF],
    [11, 0x00], [12, h40 ? 0x81 : 0x00], [13, 0x2B], [16, 0x01], [17, 0x00], [18, 0x00]];
  const out = new Map(base);
  for (const [r, v] of more) out.set(r, v);
  return [...out];
}

// Sprite table words for n sprites linked in order from entry 0, on lines and at columns where some overlap and some
// lines hold more than the limit, the last with link 0; the rest of VRAM random.
function sprites(table: number, n: number, firstX?: number) {
  return (int: (k: number) => number): number[] => {
    const v = Array.from({ length: 0x8000 }, () => int(0x10000));
    for (let i = 0; i < n; i++) {
      const y = 128 + 20 + 30 * (i % 6) + int(16);
      const size = int(16);
      const x = i === 0 && firstX !== undefined ? firstX : 128 - 16 + int(340);
      const w = (table >> 1) + i * 4;
      v[w] = y;
      v[w + 1] = (size << 8) | (i + 1 < n ? i + 1 : 0);
      v[w + 2] = int(0x10000);
      v[w + 3] = x;
    }
    return v;
  };
}

// A transfer from the 68000's memory: its words, the length and source registers, and the command.
function transfer(code: number, address: number, source: number, ws: number[]): Command[] {
  const n = ws.length;
  return [
    ...ws.map((w, i): Command => ['m', source + 2 * i, w]),
    reg(19, n & 0xFF), reg(20, (n >> 8) & 0xFF), reg(21, (source >> 1) & 0xFF), reg(22, (source >> 9) & 0xFF), reg(23, (source >> 17) & 0x7F),
    ...at(code | DMA, address),
  ];
}

const SCENES: [string, Command[]][] = [
  ['H40, planes of 64 x 32 tiles, random tiles, colours, sprite table and scrolls', scene(1, mode5(true, []), sprites(0xA800, 40))],
  ['H32, planes of 32 x 32 tiles, the screen scrolled as a whole', scene(2, mode5(false, [[16, 0x00], [11, 0x00]]))],
  ['H40, each line scrolled by a multiple of 16 pixels, each column of 16 pixels scrolled vertically', scene(3, mode5(true, [[11, 0x07]]), (int) => sprites(0xA800, 40)(int).map((w, k) => (k >= 0x5600 && k < 0x5800 ? w & 0xFFF0 : w)))],
  ['H32, each 8 lines scrolled, planes of 128 x 32 and 32 x 128 tiles', scene(4, mode5(false, [[11, 0x02], [16, 0x03]]))],
  ['H40, planes of 32 x 128 tiles', scene(5, mode5(true, [[16, 0x30], [11, 0x03]]), sprites(0xA800, 40))],
  ['H40, the window on the left and at the top, plane A scrolled', scene(6, mode5(true, [[17, 0x05], [18, 0x07], [11, 0x00]]), sprites(0xA800, 40))],
  ['H32, the window on the right and at the bottom', scene(7, mode5(false, [[17, 0x88], [18, 0x93]]))],
  ['H40, the window on the left with plane A scrolled by amounts whose low 4 bits are not 0', scene(8, mode5(true, [[17, 0x03], [11, 0x03]]), sprites(0xA800, 40))],
  ['H40, shadow and highlight', scene(9, mode5(true, [[12, 0x89]]), sprites(0xA800, 40))],
  ['H32, shadow and highlight, sprites crowded on some lines', scene(10, mode5(false, [[12, 0x08]]), sprites(0xA800, 64))],
  ['H40, sprites crowded on some lines, overlapping, with collisions', scene(11, mode5(true, []), sprites(0xA800, 80))],
  ['H40, a sprite at X = 0 masking the sprites after it', scene(12, mode5(true, []), sprites(0xA800, 40, 0))],
  ['H40, 240 lines', scene(13, mode5(true, [[1, 0x4C]]), sprites(0xA800, 40))],
  ['H40, colours of 1 bit each (register 0 bit 2 = 0)', scene(14, mode5(true, [[0, 0x00]]), sprites(0xA800, 40))],
  ['H40, the picture off, the backdrop colour 0x2A', scene(15, mode5(true, [[1, 0x04], [7, 0x2A]]), sprites(0xA800, 1))],
  ['H40, the sprite table moved after it was written (the VDP\'s copy of it)', [...scene(16, mode5(true, []), sprites(0xA800, 30)),
    reg(5, 0x50), 'f', 'f', 's', reg(5, 0x54), 'f', 'f', 's']],
  ['transfers from the 68000\'s memory to VRAM, CRAM and VSRAM, then a fill and a copy', (() => {
    const int = random(17);
    const tiles = Array.from({ length: 0x800 }, () => int(0x10000));
    const names = Array.from({ length: 0x800 }, () => int(0x10000));
    const cram = Array.from({ length: 64 }, () => int(0x10000) & 0x0EEE);
    return [
      ...mode5(true, [[1, 0x14]]).map(([r, v]) => reg(r, v)), reg(15, 2),
      ...transfer(VRAM_WRITE, 0x0000, 0x020000, tiles),
      ...transfer(VRAM_WRITE, 0xC000, 0xFF0000, names),
      ...transfer(VRAM_WRITE, 0xE000, 0x030000, names),
      ...transfer(CRAM_WRITE, 0x0000, 0x000200, cram),
      ...transfer(VSRAM_WRITE, 0x0000, 0xFF8000, [0x0011, 0x0022, 0x0003, 0x0104]),
      reg(19, 0xFF), reg(20, 0x01), reg(23, 0x80), ...at(VRAM_WRITE | DMA, 0xC101), ['w', DATA, 0x5AA5],
      reg(15, 1), reg(19, 0x00), reg(20, 0x02), reg(21, 0x00), reg(22, 0x00), reg(23, 0xC0), ...at(0x10 | DMA, 0xE400),
      reg(15, 2), reg(1, 0x54), 'f', ['r', CONTROL, 0], 'f', 's', ['r', CONTROL, STATUS],
      ...reads(VRAM_READ, 0xC102, 5), ...reads(VRAM_READ, 0xE3FE, 6), ...reads(CRAM_READ, 0x0000, 4, CRAM_BITS), ...reads(VSRAM_READ, 0x0000, 4, VSRAM_BITS),
    ];
  })()],
  ['port accesses: commands, auto-increments, reads of each memory, writes at odd addresses, register writes', [
    reg(1, 0x04), reg(15, 2), ...words(VRAM_WRITE, 0x1000, [0x1122, 0x3344, 0x5566]), ...words(VRAM_WRITE, 0x1007, [0x7788, 0x99AA]),
    ...reads(VRAM_READ, 0x1000, 6), reg(15, 4), ...reads(VRAM_READ, 0x1000, 3), reg(15, 2),
    ...words(CRAM_WRITE, 0x007E, [0x0ACE, 0x0246]), ...reads(CRAM_READ, 0x007E, 2, CRAM_BITS), ...reads(CRAM_READ, 0x0000, 1, CRAM_BITS),
    ...words(VSRAM_WRITE, 0x004E, [0x0123]), ...reads(VSRAM_READ, 0x004E, 1, VSRAM_BITS),
    ['w', CONTROL, 0x5000], ['w', CONTROL, 0x0010], ['w', DATA, 0xBEEF], ...reads(VRAM_READ, 0x1000, 1), ...reads(VSRAM_READ, 0x0000, 2, VSRAM_BITS),
    ['w', CONTROL, 0x4000], reg(15, 2), ['w', CONTROL, 0x5000], ['w', CONTROL, 0x0000], ['w', DATA, 0xCAFE], ...reads(VRAM_READ, 0x1000, 1),
    'f', ['r', CONTROL, STATUS]]],
];

// Every run of the corpus, by name.
export const RUNS: [string, Command[]][] = SCENES;

// The SHA-256 of MAME's bytes for each run, in the order of RUNS.
export const MAME_SEEN: string[] = [
  "546928f59168a5e549cb843f122b3d3cfb4fcfb75be7eaa058b5c68c6f9fefcc",
  "0dc98d09bad07e6c01b8575fabb973f801cf230f7b3343c65c5db0182d931106",
  "072d414858be6c757546e78912149de0594ba81ef7e68e3e76c68bb37ce296b5",
  "28c4c8a5945afaace688a3920c5a7d7f473e3d55b44f6352aa466fce5e2d1e92",
  "9081b0f740fe3354ac768f878cf4b53c79f77f40d03d7407f0879f49b6313ebf",
  "d69b2d35d843a2d7f7408cd1eee3eea42f0037488ada5402eb423dbd5a948ba0",
  "5eb3c7824d63bfe4bb4de19dfa24f034f26da73513fd5edb6942b4d921074b23",
  "7d67c88169f986875de4a81d66247bff56d2ebfc4f2a283265fb52d3eb67025e",
  "51fbcf79b4a3f8a803e0e70bfc3a1b4da52ea97c56a3dccedb2f6772dfa2799f",
  "0a5269d5a824c6b7c6ba263f54f5ba262024c08642ac632dc886aa03a2d5f033",
  "0593678b54d45dbf7b7bbeb9b4c551925df0d6bb8c5ce6310c82fadb5da30711",
  "381e04d5567df32d34d7bbb81f30751490af8312f19e6883abbff5e135a2e8ba",
  "2c687532cabdfd86160b2fa48915a1784c95eef60c734d129449104210018201",
  "b6e2cfb91b83aac97812229f03bcef90b7d14f4b28f103c2fb6d03457be19811",
  "4bb04703cf1717544d2acf81ee742520cbfcc432a371756498e17589acddcf97",
  "e6bbde7f787b48fa3a54a4c86bac029ae7f0260c29ee8bef12f4c327d18a021d",
  "e54a50d521f060b1a75bf33f690161dc9bd5a4aa3033e4e81c5707597cefeb20",
  "68315a0a77d326752e795daf5fd78456c4be76ebaf49cbabbd735c75c0cb867d",
];

// What the chip gives for a run, in the bytes test/sega315-5313-oracle.cpp writes: a
// frame runs until the tick after the start of the line at which the V interrupt becomes pending (`frame` is 1).
export function seen(s: Session, commands: Command[]): Uint8Array {
  const out: number[] = [];
  const m = s.machine;
  const screen = m.memSlot('screen');
  const memory = new Map<number, number>();
  s.setInput('open', 0x3400n); // the status's bits that the chip does not drive, as MAME gives them
  // One tick, with the word at the address that a transfer reads.
  const step = () => {
    m.settle();
    if (m.signal('dma') === 1n) s.setInput('dma_din', BigInt(memory.get(Number(m.signal('dma_addr')) & 0xFFFFFE) ?? 0));
    s.run(1);
  };
  // The ticks for which the chip holds an access.
  const held = () => {
    m.settle();
    while (m.signal('stall') === 1n) {
      step();
      m.settle();
    }
  };
  // The rest of the 68000's bus cycle, of 4 ticks.
  const between = () => {
    for (let k = 0; k < 3; k++) step();
  };
  // Until the status's DMA bit is 0: looked at between ticks, and so not read.
  const busy = () => {
    s.setInput('a', BigInt(CONTROL));
    s.setInput('rd', 1n);
    m.settle();
    const status = m.signal('dout');
    s.setInput('rd', 0n);
    return (status & 2n) !== 0n;
  };
  const idle = () => {
    while (busy()) step();
  };
  for (const c of commands) {
    if (c === 'f') {
      let done = false;
      while (!done) {
        step();
        m.settle();
        done = Number(m.signal('frame')) === 1;
      }
      step();
    } else if (c === 's') {
      m.settle();
      const rows = Number(m.signal('rows'));
      const columns = Number(m.signal('columns'));
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < columns; x++) {
          const v = Number(m.memValue(screen, y * columns + x));
          out.push((v >> 16) & 0xFF, (v >> 8) & 0xFF, v & 0xFF);
        }
      }
    } else if (c[0] === 'm') {
      memory.set(c[1], c[2]);
    } else if (c[0] === 'r') {
      idle();
      s.setInput('a', BigInt(c[1]));
      s.setInput('rd', 1n);
      held();
      const v = Number(m.signal('dout')) & c[2];
      out.push(v >> 8, v & 0xFF);
      step();
      s.setInput('rd', 0n);
      between();
    } else {
      if (c[1] === CONTROL) idle(); // a fill waits for the word written after its command
      s.setInput('a', BigInt(c[1]));
      s.setInput('din', BigInt(c[2]));
      s.setInput('uds', 1n);
      s.setInput('lds', 1n);
      s.setInput('wr', 1n);
      held();
      step();
      s.setInput('wr', 0n);
      between();
    }
  }
  return Uint8Array.from(out);
}

async function runAll(env: CheckEnv, tier: Tier): Promise<ItemResult[]> {
  const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'sega315_5313');
  return RUNS.map(([name, commands], k) => {
    const ok = sha256(seen(new Session(design, tier), commands)) === MAME_SEEN[k];
    return { id: name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['the bytes differ from MAME\'s'] };
  });
}

const tierCheck = (id: string, tier: Tier): Check => ({
  id,
  machine: 'sega315-5313',
  async run(env: CheckEnv): Promise<CheckResult> {
    return { check: id, unit: 'run', items: await runAll(env, tier) };
  },
});

export const sega315_5313Mame = tierCheck('sega315-5313-mame', wasm);
