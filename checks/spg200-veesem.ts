// The chip SPG200 (machines/spg200) against veesem's (src/core/spg200, ISC) at VEESEM_REVISION (checks/unsp-veesem.ts): its picture, sound, timers, interrupts, copies,
// converter, serial port and pins. The corpus is UGM's own: this file makes each unit's program, tiles and sounds from a pseudo-random sequence.
// A unit sets registers, waits for a picture or two, sets others, and so on; its interrupts count themselves. After FRAMES pictures are
// compared: every picture, every sample of the sound (281,250 a second on each side), and the chip's memory, where the program has
// also put what it read of the registers.
//
// Each unit has the hashes of these as veesem gives them, driven by test/spg200-oracle.cpp; test/vsmile.test.ts compiles veesem's at
// that revision (fetched at test time, never stored here), and requires that it gives exactly these. The check runs the corpus on the
// WebAssembly tier.
//
// Two things of veesem's differ from the chip that UGM describes, and the corpus or the driver goes round them: veesem counts the cycles of
// an instruction twice in which its clock of 32768 Hz ticks, which the driver corrects; and its FIQ stays when 3D22 ends the interrupt behind
// it, so the programs end those by the timers' and the serial port's own registers.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { wasm } from '../src/wasm.ts';

const FILES = ['machines/unsp/unsp.ugm', 'machines/spg200/spg200.ugm'];
export const FRAMES = 20;
export const WORDS = 0x40000;
export const PINS = [0x5A3C, 0xC691, 0x7E0F];
export const VOLTS = [0x123, 0x3FF, 0x2A5, 0x05A];

function sequence(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s;
  };
}

const UNITS = ['tiles', 'tiles of single attributes, wallpaper and lines moved', 'dots in rows', 'sprites', 'sprites and tiles that blend', 'voices of 8 and 16 bits',
  'voices of ADPCM', 'envelopes', 'bends and releases', 'timers and interrupts', 'converter, serial port and pins', 'copies and enables', 'registers'] as const;
type Unit = (typeof UNITS)[number];

// A program of straight writes, with waits between them.
export function program(name: Unit): Uint16Array {
  const next = sequence((UNITS.indexOf(name) + 1) * 0x9e3779b1);
  const below = (n: number) => (next() >>> 4) % n;
  const one = <T>(...of: T[]): T => of[below(of.length)]!;
  const rom = new Uint16Array(WORDS);
  let pc = 0x8000;
  const code = (...words: number[]) => { for (const w of words) rom[pc++] = w; };
  const put = (address: number, value: number) => code(0x9000 | 1 << 9 | 4 << 6 | 1 << 3, value & 0xffff, 0xd000 | 1 << 9 | 4 << 6 | 3 << 3 | 1, address); // R1 = value; [address] = R1
  const take = (address: number, to: number) => code(0x9000 | 1 << 9 | 4 << 6 | 2 << 3, address, 0xd000 | 1 << 9 | 4 << 6 | 3 << 3 | 1, to);
  const until = (line: number) => code(0x9000 | 1 << 9 | 4 << 6 | 2 << 3, 0x3d1c, 0x4000 | 1 << 9 | 4 << 6 | 1 << 3 | 1, line, 0x4000 | 7 << 9 | 1 << 6 | 5); // while [3D1C] != line
  const frames = (n: number) => { for (let i = 0; i < n; i++) { until(245); until(1); } };

  // Random words, among them tiles, sounds and tables of envelopes.
  for (let a = 0x10000; a < WORDS; a++) rom[a] = next() >>> 8;
  // Where maps are taken from: some tiles are 0, which is none.
  for (let a = 0x10000; a < 0x14000; a++) rom[a] = below(6) === 0 ? 0 : 0x100 + below(0x700);
  // Colours, of which one of four lets see what is behind.
  for (let a = 0x14000; a < 0x14400; a++) rom[a] = below(4) === 0 ? 0x8000 | below(0x8000) : below(0x8000);
  // Envelopes: a goal, a step up or down; how long, and repeats; and for those the next place.
  for (let a = 0x18000; a < 0x1a000; a += 2) { rom[a] = below(128) << 8 | next() & 0x80 | 1 + below(20); rom[a + 1] = below(4) << 9 | (below(3) === 0 ? 0x100 : 0) | below(4); }
  // The ends of sounds.
  for (let a = 0x20000; a < WORDS; a += 0x100 + below(0x400)) rom[a] = 0xffff;

  code(0x9000 | 4 << 6 | 1 << 3, 0x27ff); // SP
  put(0x3d20, 0);
  const copy = (from: number, to: number, n: number) => { put(0x3e00, from); put(0x3e01, from >> 16); put(0x3e03, to); put(0x3e02, n); };
  copy(0x10000 + below(0x1000), 0, 0x1800);
  const colours = () => copy(0x14000 + below(0x300), 0x2b00, 256);
  colours();

  const layer = (b: number, way: number) => {
    const at = 0x2810 + 6 * b;
    put(at, next());
    put(at + 1, next());
    put(at + 2, next());
    put(at + 3, way);
    put(at + 4, below(0x800));
    put(at + 5, 0x800 + below(0x800));
    put(0x2820 + b, 0x400 + below(0x600));
  };
  const moves = () => { for (let i = 0; i < 40; i++) put(0x2900 + below(256), next()); };
  const squeeze = () => { put(0x281c, 0x10 + below(0x40)); put(0x281d, below(64) - 32); };
  const sprites = (n: number, blends: boolean) => {
    put(0x2822, 0x400 + below(0x600));
    for (let i = 0; i < n; i++) {
      const at = 0x2c00 + 4 * below(256);
      put(at, below(8) === 0 ? 0 : below(0x600));
      put(at + 1, below(360) - 180);
      put(at + 2, below(280) - 140);
      put(at + 3, next() & (blends ? 0x7fff : 0x3fff));
    }
    put(0x2842, 1);
  };
  const voice = (c: number, way: number, fast = false) => {
    const at = 0x3000 + 16 * c;
    const from = 0x20000 + below(0x1f000);
    const again = 0x20000 + below(0x1f000);
    put(at, from);
    put(at + 1, way << 12 | (again >> 16) << 6 | from >> 16);
    put(at + 2, again);
    put(at + 3, next());
    put(at + 4, below(128) << 8 | next() & 0x80 | below(16));
    put(at + 5, below(4) << 8 | below(128));
    put(at + 6, below(4) << 9 | next() & 0x100 | below(4));
    const table = 0x18000 + below(0x1800);
    put(at + 7, below(64) << 7 | next() & 0x40 | table >> 16);
    put(at + 8, table);
    put(at + 10, below(32) << 9 | below(32));
    put(at + 9, next());
    put(at + 11, next());
    put(at + 0x200, fast ? below(8) : below(2));
    put(at + 0x204, next());
    put(at + 0x201, next());
    put(at + 0x205, next());
    put(at + 0x202, below(8));
    put(at + 0x206, next());
    put(at + 0x203, below(4));
    put(at + 0x207, next() & 0x31ff);
  };
  const loud = () => { put(0x3401, next()); put(0x340d, next()); };

  const scenes = (n: number, each: (i: number) => void) => { for (let i = 0; i < n; i++) { each(i); frames(1); } };
  const pad = () => { put(0x3406 + below(4), next()); };
  switch (name) {
    case 'tiles': scenes(9, () => { layer(0, 8 | next() & 0x100); layer(1, 8); put(0x282a, next()); if (below(3) === 0) colours(); }); break;
    case 'tiles of single attributes, wallpaper and lines moved':
      scenes(9, (i) => { moves(); squeeze(); layer(0, 8 | 2 | next() & 0x150); layer(1, 8 | (i % 3 === 0 ? 4 : 0) | next() & 0x52); });
      break;
    case 'dots in rows': scenes(9, () => { moves(); layer(0, 9 | next() & 0x110); layer(1, 9 | next() & 0x1d0); }); break;
    case 'sprites': scenes(7, () => { sprites(60, false); if (below(2)) colours(); }); break;
    case 'sprites and tiles that blend': scenes(7, (i) => { layer(i & 1, 8 | next() & 0x150); sprites(60, true); put(0x282a, next()); }); break;
    case 'voices of 8 and 16 bits':
      loud(); put(0x3415, 0xffff); put(0x3400, 0xffff);
      scenes(8, () => { for (let i = 0; i < 5; i++) voice(below(16), below(8), true); put(0x3410, next()); put(0x3411, next()); put(0x340b, next()); loud(); });
      break;
    case 'voices of ADPCM':
      loud(); put(0x3415, 0xffff); put(0x3400, 0xffff);
      scenes(8, () => { for (let i = 0; i < 5; i++) voice(below(16), 8 | below(8), true); put(0x340b, 0xffff); loud(); });
      break;
    case 'envelopes':
      loud(); put(0x3402, 0x1111); put(0x3404, 0x40); put(0x3405, 0x8003);
      scenes(8, () => { pad(); for (let i = 0; i < 6; i++) voice(below(16), one(6, 2)); put(0x3400, next()); put(0x340b, 0xffff); take(0x340f, 0x2100 + below(64)); });
      break;
    case 'bends and releases':
      loud(); put(0x3400, 0xffff);
      scenes(8, () => { pad(); for (let i = 0; i < 6; i++) voice(below(16), one(6, 2)); put(0x3418, next()); put(0x340b, 0xffff); put(0x340a, next()); put(0x3416, next()); });
      break;
    case 'timers and interrupts':
      put(0x2862, 3); put(0x2836, 100);
      scenes(9, (i) => {
        put(0x3d21, 0); put(0x3d2e, i % 8);
        put(0x3d10, next()); put(0x3d12, 0xff00 | next()); put(0x3d16, 0xffc0 | next());
        put(0x3d13, one(0x32, 0x33, 0x34, 0x05, 0x0d, 0x15, 0x1d, 0x25, 0x2d)); put(0x3d17, below(8));
        put(0x3d14, 1); put(0x3d18, 1); put(0x3d11, 0);
        put(0x3d15, 0); put(0x3d19, 0); put(0x3d22, 0xffff);
        put(0x3d21, 0x0c7b);
      });
      break;
    case 'converter, serial port and pins':
      put(0x3d34, 0xf8);
      scenes(8, (i) => {
        put(0x3d25, 0x2000); put(0x3d25, 0x1201 | next() & 0x3c);
        put(0x3d22, 0x3300); put(0x3d21, i & 1 ? 0x3300 : 0); put(0x3d33, next()); put(0x3d30, 0xc0 | next() & 0x23); put(0x3d35, next());
        for (let p = 0; p < 3; p++) for (let k = 0; k < 4; k++) put(0x3d02 + 5 * p + k, next());
        for (let p = 0; p < 3; p++) take(0x3d01 + 5 * p, 0x2100 + below(256));
        until(120);
        for (const a of [0x3d27, 0x3d25, 0x3d31, 0x3d36, 0x3d31, 0x3d22]) take(a, 0x2200 + below(256));
      });
      break;
    case 'copies and enables':
      put(0x2862, 4);
      scenes(6, (i) => {
        put(0x3d23, next() & 0xf3f | i % 4 << 6);
        for (let k = 0; k < 6; k++) { const from = next() & 0x3fffff | 0x4000; copy(from, 0x1800 + below(0x700), 0x40 + below(0x40)); }
        put(0x2870, below(0x1f00)); put(0x2871, next()); put(0x2872, below(0x300));
        put(0x3d23, 0x28);
      });
      break;
    case 'registers': {
      // Every register but those that begin something, that veesem gives by chance, or that end the program.
      const not = [0x2862, 0x2872, 0x3d13, 0x3d20, 0x3d23, 0x3d24, 0x3d25, 0x3d2c, 0x3d2d, 0x3d2e, 0x3d21, 0x3d2f, 0x3d35, 0x3e02, 0x340b];
      for (let round = 0; round < 2; round++) {
        for (const [from, to] of [[0x2800, 0x2880], [0x3000, 0x3010], [0x3200, 0x3210], [0x3400, 0x3420], [0x3d00, 0x3d38], [0x3e00, 0x3e04]] as const) {
          for (let a = from; a < to; a++) if (!not.includes(a) && (a !== 0x3400 || round === 1)) put(a, next());
        }
        for (const [from, to] of [[0x2800, 0x2880], [0x2c00, 0x2c20], [0x3000, 0x3010], [0x3200, 0x3210], [0x3400, 0x3420], [0x3d00, 0x3d2c], [0x3d2e, 0x3d38], [0x3e00, 0x3e04]] as const) {
          for (let a = from; a < to; a++) take(a, 0x1800 + (a * 7 + round * 0x611) % 0xe00);
        }
        frames(1);
      }
      break;
    }
  }
  code(0xee00 | 1 << 6 | 1); // stay

  // The interrupts: each counts itself from 2000 on, and ends what asked for it.
  const enders: [number, number][][] = [
    [[0x2863, 7]], [[0x3403, 0xffff]], [[0x3d15, 0], [0x3d19, 0]], [[0x3d31, 3], [0x3d25, 0x2000]], [[0x3417, 0xffff], [0x3405, 0xc002]], [[0x3d22, 0x1200]], [[0x3d22, 0x70]],
    [[0x3d22, 0x8b]],
  ];
  const handler = (place: number, k: number, ends: [number, number][]) => {
    rom[place] = pc;
    code(0xd288); // push R1
    code(0x9000 | 1 << 9 | 4 << 6 | 2 << 3, 0x2000 + k, 0x0000 | 1 << 9 | 4 << 6 | 1 << 3 | 1, 1, 0xd000 | 1 << 9 | 4 << 6 | 3 << 3 | 1, 0x2000 + k);
    take(0x3d1c, 0x2010 + k);
    for (const [a, v] of ends) put(a, v);
    code(0x9088, 0x9a98); // pop R1, RETI
  };
  rom[0xfff7] = 0x8000;
  enders.forEach((ends, k) => handler(0xfff8 + k, k, ends));
  handler(0xfff6, 8, enders.slice(0, 5).flat());
  return rom;
}

// What is around the chip, and the sum of its sounds. The serial port gets back each byte increased by 1; an odd byte also asks for the
// first external interrupt, and one that 4 divides for the second. After FRAMES pictures everything waits.
const BENCH = `
component spg200_bench {
  in pal: u1;
  inst chip: spg200;
  reg count: u8;
  reg sounds: u32 = 0x811C9DC5;
  reg samples: u32;
  wire over: u1;
  fn mix(sum: u32, v: u32) -> u32 { return (sum ^ v) * 0x01000193; }
  comb {
    over = count + zext(chip.frame, 8) >= ${FRAMES};
    chip.held = over;
    chip.pal = pal;
    chip.third_ram = 1;
    chip.pins_a = ${PINS[0]};
    chip.pins_b = ${PINS[1]};
    chip.pins_c = ${PINS[2]};
    chip.volts_0 = ${VOLTS[0]};
    chip.volts_1 = ${VOLTS[1]};
    chip.volts_2 = ${VOLTS[2]};
    chip.volts_3 = ${VOLTS[3]};
    chip.sent = chip.gives;
    chip.sent_byte = chip.gives_byte + 1;
    chip.asks_1 = chip.gives & chip.gives_byte[0];
    chip.asks_2 = chip.gives == 1 && chip.gives_byte[1:0] == 0;
  }
  tick {
    if chip.strobe == 1 {
      sounds = mix(sounds, cat(chip.left_sound, chip.right_sound));
      samples = samples + 1;
    }
    count = count + zext(chip.frame, 8);
  }
}`;

// What veesem gives for each unit: the sums of the pictures, of the sounds and of the memory, and how many samples there were.
export const VEESEM_SAW: readonly string[] = [
  'f0972e74 f95ee2e7 1f692658 16c57',
  '463dcb75 f95ee2e7 1dd931c4 16c57',
  'e2498618 b0720d85 44c3943b 1b1b0',
  '3220e064 f95ee2e7 6f9efd9 16c57',
  'e889cbb0 f95ee2e7 c488390 16c57',
  'a98f5dc5 8a5eb28f 58d07cb4 1b1b0',
  'a98f5dc5 d685bc02 f443448d 16c57',
  'a98f5dc5 92f73aff 9eba0802 16c57',
  'a98f5dc5 e3e7dc42 b4072615 1b1b0',
  'a98f5dc5 f95ee2e7 5d07e6af 16c57',
  'a98f5dc5 f95ee2e7 6ba126f5 16c57',
  'a98f5dc5 b0720d85 db34e795 1b1b0',
  'a98f5dc5 b303b9bc 8b1eae26 16c57',
];

export const pal = (unit: number): boolean => unit % 3 === 2;
// The word outside the chip at an address: the unit's own, and from WORDS on others made from them.
export const image = (rom: Uint16Array, words: number, change: number): Uint32Array =>
  Uint32Array.from({ length: words }, (_, a) => rom[a % WORDS]! ^ (a < WORDS && change === 0 ? 0 : a >> 18 ^ change));
export const SYSTEM = 0x5555;

export async function resultsOf(env: Pick<CheckEnv, 'text'>, name: Unit, seen: (m: ReturnType<ReturnType<typeof bench>>) => void = () => {}): Promise<string> {
  const m = bench(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))))();
  const rom = program(name);
  m.writeMemory(m.memSlot('chip.rom'), image(rom, 0x400000, 0));
  m.writeMemory(m.memSlot('chip.system_rom'), image(rom, 0x100000, SYSTEM));
  m.setInput('pal', BigInt(pal(UNITS.indexOf(name))));
  m.settle();
  let pictures = 0x811c9dc5;
  const dots = new Uint32Array(320 * 240);
  const picture = m.memSlot('chip.picture');
  while (m.signal('over') === 0n) {
    m.run(100_000, [m.signalSlot('chip.frame')], () => {
      m.copyMemory(picture, dots);
      for (const v of dots) pictures = Math.imul(pictures ^ v, 0x01000193);
      return true;
    });
    m.settle();
  }
  const ram = new Uint32Array(0x4000);
  m.copyMemory(m.memSlot('chip.ram'), ram);
  seen(m);
  const sum = ram.subarray(0, 0x2800).reduce((h, v) => Math.imul(h ^ v, 0x01000193) >>> 0, 0x811c9dc5);
  return [BigInt(pictures >>> 0), m.reg('sounds'), BigInt(sum), m.reg('samples')].map((v) => v.toString(16)).join(' ');
}
const bench = (files: { file: string; text: string }[]) => () => wasm(elaborate([...files, { file: 'spg200_bench', text: BENCH }], 'spg200_bench'));
export const units = UNITS;

export const spg200Veesem: Check = {
  id: 'spg200-veesem',
  machine: 'spg200',
  async run(env: CheckEnv): Promise<CheckResult> {
    const items: ItemResult[] = [];
    for (const [k, name] of UNITS.entries()) {
      const ok = (await resultsOf(env, name)) === VEESEM_SAW[k];
      items.push({ id: name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['its pictures, sounds or memory differ from what veesem gives'] });
    }
    return { check: this.id, unit: 'group of programs', items };
  },
};
