// The WonderSwan and the WonderSwan Color (machines/wonderswan, roots wonderswan and wonderswan(COLOR = 1)) against the whole
// WonderSwan of ares (https://github.com/ares-emulator/ares, ISC), at revision ARES_REVISION. The corpus is UGM's own:
// UGM's start-up ROM and cartridges that this file builds (checks/asm86.ts), under UGM's licence. Each run powers the
// console on with one of them, runs a number of frames, and takes the last picture, the RAM (which has the programs'
// logs), the cartridge's RAM or EEPROM, the console's EEPROM, the sound generator's sums, the voices' levels and the
// noise's bits. Each run has the SHA-256 of those bytes as ares gives them, driven by test/wonderswan-ares-oracle.cpp;
// test/wonderswan-ares.test.ts compiles ares at that revision (fetched at test time, never stored here), changed where
// WSTimingTest and WSHWTest show the console to be otherwise (its list of changes), and requires that it gives exactly
// these hashes. The check runs each run on the WebAssembly tier and requires the same bytes. The unit of the result is
// one run.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import { Asm, mem, word } from './asm86.ts';

export const ARES_REVISION = '99a40a48677075c4b6b120ef69c656fe48fbed98';
export const FILES = [
  'machines/v30mz/bench.ugm', 'machines/v30mz/v30mz.ugm', 'machines/wonderswan/clock.ugm', 'machines/wonderswan/eeprom.ugm', 'machines/wonderswan/sound.ugm',
  'machines/wonderswan/video.ugm', 'machines/wonderswan/wonderswan.ugm',
];

type Next = (n: number) => number; // a number from 0 to n - 1

// A pseudo-random sequence (a 32-bit xorshift).
function sequence(seed: number): Next {
  let s = seed >>> 0 || 1;
  return (n) => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s % n;
  };
}

const range = (count: number): number[] => Array.from({ length: count }, (_, k) => k);

// ----- the start-up ROM -----

// UGM's own start-up ROM, in place of Bandai's: it reads the cartridge's data lines and speed from the ROM's last bytes,
// and starts the cartridge at once, leaving the registers and ports as WSdev Wiki says that Bandai's leaves them.
export function bootRom(color: boolean): Uint8Array {
  const image = new Uint8Array(color ? 8192 : 4096).fill(0xff);
  const a = new Asm();
  a.cli().cld().xor('ax', 'ax').mov('ss', 'ax').mov('es', 'ax').mov('sp', 0x2000);
  const out = (port: number, v: number): Asm => a.mov('al', v).out(port, 'al');
  out(0x14, color ? 0x03 : 0x01);
  if (color) out(0x60, 0x0a);
  if (color) out(0x9e, 0x03);
  out(0xb5, 0x40);
  out(0xbe, 0x80);
  for (const port of [0xb6, 0xc2, 0xc3]) out(port, 0xff);
  // The last step is in RAM, as it takes this ROM away: OUT A0, AL and a jump to FFFF:0000.
  [0xa0e6, 0x00ea, 0xff00, 0x00ff].forEach((v, k) => a.mov(word(mem('', 0x400 + 2 * k, 'es')), v));
  a.mov('ax', 0x2000).mov('ds', 'ax').mov('ah', mem('', 0xfffc)).and('ah', 0x0c).in('al', 0xa0).or('al', 0x01).or('al', 'ah').mov('ah', 0xff);
  const [bx, si, di, ds] = color ? [0x0043, 0x0457, 0x040b, 0xfe00] : [0x0040, 0x023d, 0x040d, 0xff00];
  a.mov('bx', ds).mov('ds', 'bx').mov('bx', bx).mov('cx', 0).mov('dx', color ? 1 : 5).mov('si', si).mov('di', di).mov('bp', 0);
  a.db(0xea).dw(0x0400, 0x0000);
  image.set(a.build(), 0);
  image.set([0xea, 0, 0, 0, color ? 0xfe : 0xff], image.length - 16);
  return image;
}

// ----- cartridges -----

export type Card = {
  color?: boolean; // for the WonderSwan Color
  mode?: number; // what port 60 is given first
  wide?: boolean; // 16 data lines (true unless told)
  slow?: boolean;
  upright?: boolean;
  ram?: number; // bytes of RAM
  eeprom?: number; // bytes of EEPROM
  clock?: boolean;
  size?: number; // the ROM's KiB, 128 unless told
  fill?: (at: number) => number; // the ROM's bytes that hold nothing else
  data?: [number, ArrayLike<number>][]; // bytes that the RAM gets, from an address on (-1: only the ROM has them)
  ports?: [number, number][]; // then written to the ports
  code?: (a: Asm) => void; // then done, with DS and ES 0
};

const RAM_TYPES: Record<number, number> = { 0x8000: 1, 0x20000: 3, 0x40000: 4, 0x80000: 5 };
const EEPROM_TYPES: Record<number, number> = { 128: 0x10, 2048: 0x20, 1024: 0x50 };

export function cartridge(card: Card): Uint8Array {
  const image = new Uint8Array((card.size ?? 128) * 1024);
  if (card.fill) for (let k = 0; k < image.length; k++) image[k] = card.fill(k);
  const a = new Asm();
  a.cli().cld().xor('ax', 'ax').mov('es', 'ax');
  if (card.mode !== undefined) a.mov('al', card.mode).out(0x60, 'al');
  a.mov('ax', 0xe000).mov('ds', 'ax');
  let free = image.length - 0x20000;
  for (const [to, bytes] of card.data ?? []) {
    image.set(Array.from(bytes), free);
    if (to < 0) { // not for the RAM
      free += bytes.length;
      continue;
    }
    a.mov('si', free & 0xffff).mov('di', to).mov('cx', bytes.length).rep().movsb();
    free += bytes.length;
  }
  if (free > image.length - 0x10000) throw new Error('too much data');
  a.xor('ax', 'ax').mov('ds', 'ax');
  for (const [port, v] of card.ports ?? []) a.mov('al', v).out(port, 'al');
  card.code?.(a);
  a.label('forever').jmp('forever');
  const code = a.build();
  if (code.length > 0xfff0) throw new Error('the code is too long');
  image.set(code, image.length - 0x10000);
  const type = card.ram ? RAM_TYPES[card.ram] : card.eeprom ? EEPROM_TYPES[card.eeprom] : 0;
  const flags = (card.upright ? 1 : 0) | (card.wide === false ? 0 : 4) | (card.slow ? 8 : 0);
  image.set([0xea, 0, 0, 0, 0xf0, 0, 0, card.color ? 1 : 0, 0, 0, 0, type, flags, card.clock ? 1 : 0], image.length - 16);
  const sum = image.subarray(0, image.length - 2).reduce((s, b) => (s + b) & 0xffff, 0);
  image.set([sum & 0xff, sum >> 8], image.length - 2);
  if (image.length > 0x100000) image.copyWithin(image.length - 0x120000, image.length - 0x20000); // in both megabytes
  return image;
}

// ----- pictures -----

// A picture of tables, colours and registers from a sequence. `mode` is port 60's: 0 the WonderSwan's grays, 80 four
// colours a tile, C0 sixteen in four planes, E0 sixteen in dots of 4 bits.
function scene(seed: number, mode: number, more: Partial<Card> = {}, ports: [number, number][] = []): Card {
  const next = sequence(seed);
  const deep = mode >= 0xc0;
  // Dots of tiles in runs, so that shapes and empty places show.
  const patterns = (bytes: number): number[] => {
    let v = 0;
    return range(bytes).map((k) => {
      if (k % 32 === 0 && next(4) === 0) v = 0;
      else if (next(3) === 0) v = next(256);
      return next(5) === 0 ? 0 : v;
    });
  };
  const map = range(1024).flatMap(() => [next(256), next(256) & (mode === 0 ? 0xdf : 0xff)]);
  const map2 = range(1024).flatMap(() => (next(3) === 0 ? [0, 0x08] : [next(256), next(256)]));
  const sprites = range(128).flatMap(() => [next(256), next(256), next(150), next(232)]);
  const data: [number, number[]][] = [
    [0x1000, map], [0x1800, map2], [0x0e00, sprites],
    ...(deep ? [[0x4000, patterns(0x8000)] as [number, number[]]] : [[0x2000, patterns(mode === 0 ? 0x2000 : 0x4000)] as [number, number[]]]),
    ...(mode ? [[0xfe00, range(512).map(() => next(256))] as [number, number[]]] : []),
  ];
  return {
    color: mode !== 0,
    mode,
    data,
    ports: [
      [0x01, next(256)], [0x04, 0x07], [0x05, next(128)], [0x06, 1 + next(128)], [0x07, 0x32],
      ...range(8).map((k): [number, number] => [0x08 + k, k % 2 ? next(144) : next(224)]),
      ...range(4).map((k): [number, number] => [0x10 + k, next(256)]),
      ...range(4).map((k): [number, number] => [0x1c + k, next(256)]),
      ...range(32).map((k): [number, number] => [0x20 + k, next(256)]),
      ...ports,
      [0x00, 0x07 | (next(8) << 3)], [0x14, 1],
    ],
    ...more,
  };
}

// ----- scripts of accesses -----

// A script's steps, four words each: what to do, then its operands. Ports and memory that are read go to a log.
type Step = [op: number, x?: number, y?: number, z?: number];
const OUT = 1; // port, byte
const OUT_WORD = 2;
const IN = 3; // port
const IN_WORD = 4;
const WAIT = 5; // turns of LOOP
const READ = 6; // segment, offset
const WRITE = 7; // segment, offset, word
const WRITE_BYTE = 8;

const LOG = 0x0400;

// The program that does a script which the ROM holds at E000:0000, with its log from LOG on.
function script(steps: Step[], card: Card = {}): Card {
  const words = [...steps, [0] as Step].flatMap(([op, x = 0, y = 0, z = 0]) => [op, x, y, z]);
  const content = words.flatMap((w) => [w & 0xff, (w >> 8) & 0xff]);
  return {
    ...card,
    data: [[-1, content], ...(card.data ?? [])],
    code: (a) => {
      a.mov('sp', LOG).mov('di', LOG).mov('si', 0).mov('ax', 0xe000).mov('ds', 'ax');
      a.label('step').lodsw().mov('bx', 'ax').lodsw().mov('dx', 'ax').lodsw().mov('cx', 'ax').lodsw().xchg('ax', 'cx');
      const steps: [number, (a: Asm) => void][] = [
        [OUT, (b) => b.out('dx', 'al')],
        [OUT_WORD, (b) => b.out('dx', 'ax')],
        [IN, (b) => b.in('al', 'dx').stosb()],
        [IN_WORD, (b) => b.in('ax', 'dx').stosw()],
        [WAIT, (b) => b.mov('cx', 'dx').label('wait').j('loop', 'wait')],
        [READ, (b) => b.push('ds').mov('ds', 'dx').mov('bx', 'ax').mov('ax', mem('bx')).pop('ds').stosw()],
        [WRITE, (b) => b.push('ds').mov('ds', 'dx').mov('bx', 'ax').mov(mem('bx'), 'cx').pop('ds')],
        [WRITE_BYTE, (b) => b.push('ds').mov('ds', 'dx').mov('bx', 'ax').mov(mem('bx'), 'cl').pop('ds')],
      ];
      for (const [op, act] of steps) {
        a.cmp('bx', op).j('jnz', `not${op}`);
        act(a);
        a.jmp('step').label(`not${op}`);
      }
    },
  };
}

const many = (count: number, step: (k: number) => Step[]): Step[] => range(count).flatMap(step);

// Sound: waves, pitches, volumes, sweep and noise, changed at pseudo-random times, and the ports that tell the
// generator's sums and noise read after each change.
function sounds(seed: number, color: boolean, dma: boolean, voices: boolean): Card {
  const next = sequence(seed);
  const change = (): Step => {
    const port = [0x80, 0x82, 0x84, 0x86, 0x88, 0x89, 0x8a, 0x8b, 0x8c, 0x8d, 0x8e, 0x90, 0x91][next(13)];
    if (port < 0x88) return [OUT_WORD, port, next(4) ? 0x600 + next(0x200) : next(0x800)];
    if (port === 0x8d) return [OUT, port, next(3)];
    if (port === 0x8e) return [OUT, port, next(256) & 0x1f];
    if (port === 0x90) return [OUT, port, (next(256) & (dma ? 0xef : 0xff)) | 0x0f];
    if (port === 0x91) return [OUT, port, 0x08 | (next(4) << 1)];
    return [OUT, port, next(256)];
  };
  const steps: Step[] = [
    [OUT, 0x8f, 0x3000 >> 6], [OUT, 0x91, 0x08], [OUT, 0x94, 0x0f],
    ...many(4, (k) => [[OUT_WORD, 0x80 + 2 * k, 0x700 + next(0xf0)], [OUT, 0x88 + k, next(256)]]),
    [OUT, 0x8e, 0x18 | next(8)], [OUT, 0x90, 0x8f],
    ...(voices ? [[OUT, 0x6a, 0x80 | next(128)], [OUT, 0x6b, next(256) & 0x70]] as Step[] : []),
    ...(dma ? [
      [OUT_WORD, 0x4a, next(0x4000)], [OUT, 0x4c, 0], [OUT_WORD, 0x4e, 40 + next(100)], [OUT, 0x50, 0],
      [OUT, 0x52, 0x88 | next(4) | (voices ? 0x10 : 0)],
    ] as Step[] : []),
    ...many(280, (k) => [
      ...(next(3) ? [] : [change()]),
      ...(voices && next(5) === 0 ? [next(4) ? [OUT_WORD, 0x64 + 2 * next(2), next(65536)] : [OUT, 0x6a, 0x80 | next(128)]] as Step[] : []),
      ...(dma && next(9) === 0 ? [[OUT, 0x52, (next(5) ? 0x80 : 0) | (next(256) & 0x4f) | (voices ? 0x10 : 0)]] as Step[] : []),
      [WAIT, 1 + next(90)], [IN_WORD, 0x96], [IN_WORD, 0x98], [IN_WORD, 0x9a], [IN_WORD, 0x92],
      ...(k % 8 === 0 && color ? [[IN_WORD, 0x4a], [IN_WORD, 0x4e], [IN, 0x52]] as Step[] : []),
    ]),
    ...many(16, (k) => [[IN, 0x80 + k]]), [IN, 0x90], [IN, 0x91], [IN, 0x94], ...(color ? [[IN, 0x9e]] as Step[] : []),
  ];
  return script(steps, { color, mode: color ? 0x80 : 0, data: [[0x3000, range(64).map(() => next(256))]] });
}

// A cartridge's banks: which are chosen, and what is read and written there, in a ROM whose bytes tell where they are.
function banks(seed: number, card: Card): Card {
  const next = sequence(seed);
  const place = (): [number, number] => {
    const area = [1, 2, 3, 4, 0xa][next(5)];
    return [area << 12, area === 1 ? next(64) * 2 + (next(4) << 13) : next(0x8000) * 2 + (card.wide === false ? next(2) : 0)];
  };
  return script([
    [OUT, 0xc1, 0], [OUT, 0xa0, 1 | (card.wide === false ? 0 : 4) | (card.slow ? 8 : 0)],
    ...many(420, () => {
      const pick = next(8);
      if (pick < 2) return [[next(2) ? OUT : OUT_WORD, 0xc1 + next(2), next(65536)]] as Step[];
      if (pick === 2) return [[OUT, 0xc0, card.size && card.size > 1024 ? next(256) : 0xff]] as Step[];
      if (pick < 5) return [[next(2) ? WRITE : WRITE_BYTE, 0x1000, next(64) * 2 + (next(4) << 13), next(65536)]] as Step[];
      if (pick === 5) return [[IN_WORD, 0xc0 + 2 * next(2)]] as Step[];
      return [[READ, ...place()]] as Step[];
    }),
    [IN, 0x02], [IN_WORD, 0xa0],
  ], { fill: (k) => (k ^ (k >> 7) ^ (k >> 15)) & 0xff, ...card });
}

// A serial EEPROM behind the ports from `ports` on, whose words have addresses of `bits` bits.
function serialMemory(seed: number, ports: number, bits: number, card: Card): Card {
  const next = sequence(seed);
  const command = (what: number, at: number): number => (4 | what) << bits | at;
  const near = (): number => next(3) ? next(16) : next(1 << bits);
  return script([
    [READ, 0x2000, 0], [OUT_WORD, ports + 2, command(0, 3 << (bits - 2))], [OUT, ports + 4, 0x40],
    ...many(260, (): Step[] => {
      const pick = next(12);
      if (pick === 0) return [[OUT_WORD, ports + 2, command(0, next(4) << (bits - 2))], [OUT, ports + 4, next(3) ? 0x40 : 0x20]];
      if (pick < 6) return [[OUT_WORD, ports, next(65536)], [OUT_WORD, ports + 2, command(1, near())], [OUT, ports + 4, 0x20], [WAIT, 40]];
      if (pick === 6) return [[OUT_WORD, ports + 2, command(3, near())], [OUT, ports + 4, 0x40], [WAIT, 40]];
      return [[OUT_WORD, ports + 2, command(2, near())], [OUT, ports + 4, 0x10], [WAIT, 40], [IN_WORD, ports], [IN, ports + 4]];
    }),
    [IN_WORD, ports + 2],
  ], card);
}

// The cartridge's clock, set to a date and time shortly before a change of day, then read for some seconds.
function clockRun(time: number[], state: number): Card {
  const read = (command: number, bytes: number): Step[] => [
    [OUT, 0xca, 0x10 | command], ...many(bytes, () => [[IN, 0xca], [IN, 0xcb]]), [IN, 0xca],
  ];
  return script([
    [OUT, 0xca, 0x10], [OUT, 0xcb, state], [OUT, 0xca, 0x12],
    [OUT, 0xcb, time[0]], [OUT, 0xca, 0x14], ...time.slice(1).map((v): Step => [OUT, 0xcb, v]),
    ...many(24, () => [...read(5, 7), ...read(7, 3), ...read(3, 1), [WAIT, 0x8000]] as Step[]),
  ], { clock: true });
}

// The Color's DMA, from the RAM and the ROM, up and down, and the display's line after each transfer.
function transfers(seed: number): Card {
  const next = sequence(seed);
  return script([
    ...many(60, (): Step[] => {
      const from = [0, 0, 2, 3, 0xf][next(5)];
      return [
        [OUT_WORD, 0x40, from ? next(65536) : 0x8000 + next(0x4000)], [OUT, 0x42, from], [OUT_WORD, 0x44, 0x8000 + next(0x7000)],
        [OUT_WORD, 0x46, next(4) ? next(256) : next(2048)], [OUT, 0x48, next(3) ? 0x80 : 0xc0],
        [IN_WORD, 0x40], [IN_WORD, 0x44], [IN_WORD, 0x46], [IN, 0x48], [IN, 0x02],
      ];
    }),
  ], { color: true, mode: 0x80, fill: (k) => (k * 7 ^ (k >> 8)) & 0xff, data: [[0x8000, range(0x4000).map(() => next(256))]] });
}

// Every port but those that later chips have, the serial port, the sound generator's test port, those that act, and on
// the WonderSwan those that only the Color has, which ares gives it too: read, written with a pseudo-random byte, and
// read again.
function ports(seed: number, color: boolean, mode: number): Card {
  const next = sequence(seed);
  const apart = [0x02, 0x03, 0x14, 0x16, 0x17, 0x48, 0x52, 0x60, 0x62, 0x6a, 0x6b, 0x95, 0xa0, 0xa2, 0xa3, 0xb1, 0xb3, 0xba, 0xbb, 0xbc, 0xbd, 0xbe, 0xc0];
  const read = range(256).filter((p) => p !== 0x02 && p !== 0x95 && (p < 0xd6 || p > 0xd9) && (color || !(p === 0x1b || (p >= 0x4a && p < 0x6c) || p === 0x60 || p === 0x9e || p === 0xa3)));
  const list = read.filter((p) => !apart.includes(p));
  const both = list.filter((p) => list.includes(p + 1));
  return script([
    ...read.map((p): Step => [IN, p]),
    ...list.flatMap((p): Step[] => [[OUT, p, next(256)], [IN, p]]),
    ...list.filter((p) => p % 2 === 0 && list.includes(p + 1)).map((p): Step => [IN_WORD, p]),
    ...range(16).map((): Step => [IN_WORD, (1 + next(255)) << 8 | both[next(both.length)]]),
  ], { color, mode });
}

// The keys, by every choice of rows, with the console held level or upright.
const keysRead = (upright: boolean): Card => script([
  [WAIT, 0xffff], [OUT, 0x15, upright ? 0x02 : 0x04], ...many(8, (k) => [[OUT, 0xb5, k << 4], [IN, 0xb5]]),
]);

// ----- interrupts -----

// Each interrupt logs its number, the line and the timers' counts, and acknowledges itself. The program's own loop
// waits by HLT, or counts. `line` also changes registers of the display: it writes the next few of `changes`.
function interrupts(card: Card, enabled: number, first: [number, number][], halts: boolean, log: number, changes: [number, number][] = []): Card {
  return {
    ...card,
    data: [...(card.data ?? []), ...(changes.length ? [[0x0600, changes.flat()] as [number, number[]]] : [])],
    code: (a) => {
      const size = changes.length * 2;
      a.mov('sp', LOG).mov('di', log).mov('si', 0x0600).mov('al', 0x40).out(0xb0, 'al').mov('al', 0xff).out(0xb6, 'al');
      for (const n of range(8)) {
        a.db(0xc7, 0x06).dw(0x100 + 4 * n).dwLabel(`int${n}`);
        a.mov(word(mem('', 0x102 + 4 * n)), 0xf000);
      }
      for (const [port, v] of first) a.mov('al', v).out(port, 'al');
      a.mov('al', enabled).out(0xb2, 'al').sti().xor('bp', 'bp');
      a.label('main');
      if (halts) a.db(0xf4);
      else a.inc('bp').mov(mem('', log - 2), 'bp');
      a.jmp('main');
      for (const n of range(8)) {
        a.label(`int${n}`).push('ax').push('cx').push('dx');
        a.in('al', 0xb0).stosb().in('al', 0x02).stosb().in('ax', 0xa8).stosw().in('ax', 0xaa).stosw();
        if (size && (n === 4 || n === 7)) {
          a.mov('cx', 3).xor('dx', 'dx').label(`more${n}`).lodsw().mov('dl', 'al').mov('al', 'ah').out('dx', 'al');
          a.cmp('si', 0x0600 + size).j('jnz', `same${n}`).mov('si', 0x0600).label(`same${n}`).j('loop', `more${n}`);
        }
        a.cmp('di', log + 0x0a00).j('jc', `room${n}`).mov('di', log).label(`room${n}`);
        a.mov('al', 1 << n).out(0xb6, 'al').pop('dx').pop('cx').pop('ax').iret();
      }
    },
  };
}

// Registers of the display that change while it draws.
function changing(seed: number, mode: number): Card {
  const next = sequence(seed);
  const card = scene(seed + 100, mode);
  card.ports = card.ports?.filter(([p]) => p !== 0x04 && p !== 0x05 && p !== 0x06);
  const changes = range(60).map((): [number, number] => {
    const port = [0x00, 0x01, 0x08, 0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x0e, 0x0f, 0x10, 0x11, 0x12, 0x13, 0x1c, 0x1d, 0x1e, 0x1f, 0x20 + next(32), 0x14][next(20)];
    return [port, port === 0x14 ? (next(4) ? 1 : 0) : port === 0 ? next(64) | (next(3) ? 3 : 0) : next(256)];
  });
  return interrupts(card, 0x90, [[0x04, 0x07], [0x05, 0], [0x06, 128], [0x03, 72], [0xa4, 5], [0xa5, 0], [0xa2, 3]], true, 0x0700, changes);
}

// ----- the test card -----

const SQUARE = 32; // the first of the square's four sprites, after the eight balls' 32

// UGM's test card: eight bars (colours on the Color, grays on the WonderSwan), ramps, eight balls that go round over
// them, a square that the keys X1 to X4 move, and a tune on two channels.
function card(color: boolean): Card {
  const pixels: number[][] = []; // the tiles' 64 dots
  const tile = (dot: (x: number, y: number) => number): number => pixels.push(range(64).map((k) => dot(k % 8, k >> 3))) - 1;
  const map = new Array<number>(1024).fill(0);
  const palettes: number[] = []; // the Color's, 16 of 16
  tile(() => 0);
  const put = (x: number, y: number, t: number, palette: number): void => { map[y * 32 + x] = (t & 0x1ff) | (palette << 9); };
  const flat = color ? [tile(() => 15)] : range(4).map((k) => tile(() => k));
  // The WonderSwan's four palettes behind the sprites hold four neighbours each of its eight grays, 0 white to 7 black.
  const low = [0, 2, 4, 4];
  for (const bar of range(8)) {
    const palette = color ? bar : bar >> 1;
    for (const x of range(3)) for (const y of range(7)) put(2 + 3 * bar + x, 1 + y, color ? flat[0] : flat[bar - low[palette]], palette);
  }
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  for (const x of range(24)) {
    const from = (x * 7) / 24;
    const palette = Math.min(3, Math.floor(from) >> 1);
    const t = tile((dx, dy) => {
      const dot = x * 8 + dx;
      if (color) return Math.floor(dot / 12);
      return Math.floor((dot * 7) / 192 + (BAYER[(dy % 4) * 4 + (dx % 4)] + 0.5) / 16) - low[palette];
    });
    for (const y of range(8)) put(2 + x, 9 + y, t, color ? y : palette);
  }
  // A ball of 16 x 16, lit from its upper left, and the square, with a palette of a sprite's: 0 lets the back through.
  const shades = color ? 14 : 3;
  const quarters = (dot: (x: number, y: number) => number): number[] => range(4).map((q) => tile((x, y) => dot(x + (q & 1) * 8, y + (q >> 1) * 8)));
  const ball = quarters((x, y) => {
    if (Math.hypot(x - 7.5, y - 7.5) > 7.8) return 0;
    return 1 + Math.min(shades - 1, Math.floor((Math.hypot(x - 5, y - 5) / 11) * shades));
  });
  const square = quarters((x, y) => (Math.min(x, y, 15 - x, 15 - y) < 2 ? shades : 1));
  const HUES = [0xfff, 0xff0, 0x0ff, 0x0f0, 0xf0f, 0xf00, 0x00f, 0x888];
  const faded = (hue: number, part: number): number => [8, 4, 0].reduce((v, s) => v | (Math.round(((hue >> s) & 15) * part) << s), 0);
  for (const p of range(8)) palettes.push(...range(16).map((k) => (p === 0 && k === 0 ? 0 : faded(HUES[p], k / 15))));
  for (const p of range(8)) palettes.push(...range(16).map((k) => faded(HUES[p], 1 - k / 18)));
  const sprites = range(36).flatMap((k): number[] => {
    const t = k < SQUARE ? ball[k & 3] : square[k & 3];
    const about = t | ((k < SQUARE ? (color ? 0 : 4) + (k >> 2 & (color ? 7 : 3)) : color ? 0 : 4) << 9) | 0x2000;
    return [about & 0xff, about >> 8, 64 + (k >> 1 & 1) * 8, 104 + (k & 1) * 8];
  });
  const planes = pixels.flatMap((dots) => range(color ? 32 : 16).map((k) => (color
    ? (dots[2 * k] << 4) | dots[2 * k + 1] // two dots in a byte
    : dots.slice((k >> 1) * 8, (k >> 1) * 8 + 8).reduce((v, d) => (v << 1) | ((d >> (k & 1)) & 1), 0))));
  const words = (list: number[]): number[] => list.flatMap((w) => [w & 0xff, w >> 8]);
  const [FRAME, NOTE, WAITED, ROUND, TUNE, WAVES, SPRITES] = [0x0500, 0x0502, 0x0504, 0x0540, 0x0600, 0x0700, 0x0e00];
  // The balls' ways round, 64 steps; and the tune, a low and a high note for each of 32 steps.
  const round = range(64).flatMap((k) => [64 + Math.round(48 * Math.sin((k * Math.PI) / 32)), 104 + Math.round(80 * Math.cos((k * Math.PI) / 32))]);
  const pitch = (semitone: number): number => 2048 - Math.round(96000 / (220 * 2 ** (semitone / 12)));
  const CHORDS = [[0, 3, 7, 12], [-4, 3, 8, 12], [-2, 5, 10, 14], [-5, 2, 7, 11]];
  const tune = range(32).flatMap((k) => [pitch(CHORDS[k >> 3][0]), pitch(12 + CHORDS[k >> 3][[0, 1, 2, 3, 2, 1, 2, 1][k & 7]])]);
  const waves = [...range(32).map((k) => (k < 16 ? k : 31 - k)), ...range(32).map((k) => Math.round(7.5 + 7.5 * Math.sin((k * Math.PI) / 16)))];
  return {
    color,
    mode: color ? 0xe0 : 0,
    data: [
      [ROUND, round], [TUNE, words(tune)], [WAVES, range(32).map((k) => waves[2 * k] | (waves[2 * k + 1] << 4))],
      [SPRITES, sprites], [0x1000, words(map)], [color ? 0x4000 : 0x2000, planes], ...(color ? [[0xfe00, words(palettes)] as [number, number[]]] : []),
    ],
    ports: [
      [0x01, 0], [0x04, SPRITES >> 9], [0x05, 0], [0x06, 36], [0x07, 0x02], [0x10, 0], [0x11, 0],
      ...[0x20, 0x64, 0xb9, 0xfd].map((v, k): [number, number] => [0x1c + k, v]),
      ...range(4).flatMap((p): [number, number][] => [[0x20 + 2 * p, low[p] | (low[p] + 1) << 4], [0x21 + 2 * p, (low[p] + 2) | (low[p] + 3) << 4]]),
      ...range(4).flatMap((p): [number, number][] => [[0x38 + 2 * p, p << 4], [0x39 + 2 * p, (p + 2) | 0x70]]),
      [0x8f, WAVES >> 6], [0x88, 0x55], [0x89, 0x44], [0x90, 0x03], [0x91, 0x09], [0xb0, 0x40], [0xb2, 0x40], [0xb6, 0xff], [0xb5, 0x20],
      [0x14, 0x01], [0x00, 0x05],
    ],
    code: (a) => {
      a.mov('sp', LOG);
      a.db(0xc7, 0x06).dw(0x118).dwLabel('blank').mov(word(mem('', 0x11a)), 0xf000);
      a.xor('ax', 'ax').mov(mem('', FRAME), 'ax').mov(mem('', NOTE), 'ax').mov(mem('', WAITED), 'ax').sti();
      a.label('main').db(0xf4); // HLT, until the next vertical blank
      // The eight balls, whose sprites' second words are the line and the column.
      a.mov('di', SPRITES + 2).mov('bx', mem('', FRAME)).mov('cx', 8);
      a.label('ball').and('bx', 63).shl('bx').mov('ax', mem('bx', ROUND)).shr('bx').add('bx', 8);
      a.mov(mem('di'), 'ax').add('ah', 8).mov(mem('di', 4), 'ax').add('al', 8).mov(mem('di', 12), 'ax').sub('ah', 8).mov(mem('di', 8), 'ax');
      a.add('di', 16).j('loop', 'ball');
      // The square: X1 up, X2 right, X3 down, X4 left.
      a.in('al', 0xb5).mov('bl', 'al').xor('dx', 'dx');
      const step = (bit: number, name: string, act: () => void): void => {
        a.mov('al', 'bl').test('al', bit).j('jz', name);
        act();
        a.label(name);
      };
      step(1, 'up', () => a.dec('dl'));
      step(2, 'right', () => a.inc('dh'));
      step(4, 'down', () => a.inc('dl'));
      step(8, 'left', () => a.dec('dh'));
      a.mov('cx', 4).label('move').add(mem('di'), 'dl').add(mem('di', 1), 'dh').add('di', 4).j('loop', 'move');
      // A step of the tune every 10 frames.
      a.inc(word(mem('', FRAME))).mov('ax', mem('', WAITED)).inc('ax').cmp('ax', 10).j('jz', 'next').mov(mem('', WAITED), 'ax').jmp('main');
      a.label('next').xor('ax', 'ax').mov(mem('', WAITED), 'ax');
      a.mov('bx', mem('', NOTE)).mov('ax', mem('bx', TUNE)).out(0x80, 'ax').mov('ax', mem('bx', TUNE + 2)).out(0x82, 'ax');
      a.add('bx', 4).and('bx', 127).mov(mem('', NOTE), 'bx').jmp('main');
      a.label('blank').push('ax').mov('al', 0x40).out(0xb6, 'al').pop('ax').iret();
    },
  };
}

export const testCard = (): Uint8Array => cartridge(card(false));
export const testCardColor = (): Uint8Array => cartridge(card(true));
export const boot = (): Uint8Array => bootRom(false);
export const bootColor = (): Uint8Array => bootRom(true);

export type Run = { name: string; card: Card; frames: number; keys?: number; lines?: number };
// `keys`: those held all the time; `lines`: a frame's (their mean), 159 unless told.

export const RUNS: Run[] = [
  ...[0, 0x80, 0xc0, 0xe0].flatMap((mode) => range(4).map((k): Run => ({
    name: `mode ${mode.toString(16)}: screens, windows and sprites from sequence ${k + 1}`, card: scene(mode * 16 + k + 1, mode), frames: 9,
  }))),
  ...[0, 0x80, 0xc0, 0xe0].flatMap((mode) => range(2).map((k): Run => ({
    name: `mode ${mode.toString(16)}: registers changed while a picture is drawn, from sequence ${k + 1}`, card: changing(mode + k + 1, mode), frames: 11,
  }))),
  { name: 'timers that repeat', card: interrupts({}, 0xf0, [[0x03, 100], [0xa4, 7], [0xa5, 0], [0xa6, 2], [0xa7, 0], [0xa2, 15]], false, 0x1000), frames: 8 },
  { name: 'timers that stop', card: interrupts({}, 0xf0, [[0x03, 0], [0xa4, 44], [0xa5, 1], [0xa6, 3], [0xa7, 0], [0xa2, 5]], true, 0x1000), frames: 8 },
  { name: 'a display of 200 lines', card: interrupts({}, 0xd0, [[0x03, 180], [0x16, 199], [0x17, 190], [0xa4, 50], [0xa5, 0], [0xa2, 3]], true, 0x1000), frames: 5, lines: 200 },
  { name: 'a display of 140 lines', card: interrupts({}, 0x50, [[0x03, 148], [0xa4, 50], [0xa5, 0], [0xa2, 3]], true, 0x1000, [[0x16, 139], [0x17, 130], [0x03, 120]]), frames: 5, lines: 145 },
  ...range(3).map((k): Run => ({ name: `sound from sequence ${k + 1}`, card: sounds(k + 1, false, false, false), frames: 12 })),
  ...range(3).map((k): Run => ({ name: `sound with the DMA from sequence ${k + 1}`, card: sounds(k + 11, true, true, false), frames: 12 })),
  ...range(4).map((k): Run => ({ name: `sound with voices from sequence ${k + 1}`, card: sounds(k + 21, true, k > 1, true), frames: 12 })),
  { name: 'banks: 128 KiB, RAM of 32 KiB', card: banks(1, { ram: 0x8000 }), frames: 4 },
  { name: 'banks: 512 KiB, 8 data lines, RAM of 128 KiB', card: banks(2, { size: 512, wide: false, ram: 0x20000 }), frames: 4 },
  { name: 'banks: 1 MiB, slow, RAM of 256 KiB', card: banks(3, { size: 1024, slow: true, ram: 0x40000 }), frames: 4 },
  { name: 'banks: 2 MiB, Color, RAM of 512 KiB', card: banks(4, { size: 2048, color: true, mode: 0x80, ram: 0x80000 }), frames: 4 },
  { name: 'banks: 384 KiB, Color, no RAM', card: banks(5, { size: 384, color: true, mode: 0x0a }), frames: 4 },
  { name: 'EEPROM of 128 bytes', card: serialMemory(1, 0xc4, 6, { eeprom: 128 }), frames: 12 },
  { name: 'EEPROM of 1 KiB', card: serialMemory(2, 0xc4, 10, { eeprom: 1024 }), frames: 12 },
  { name: 'EEPROM of 2 KiB', card: serialMemory(3, 0xc4, 10, { eeprom: 2048, color: true }), frames: 12 },
  { name: 'the WonderSwan\'s own EEPROM', card: serialMemory(4, 0xba, 6, {}), frames: 12 },
  { name: 'the Color\'s own EEPROM', card: serialMemory(5, 0xba, 10, { color: true, mode: 0x80 }), frames: 12 },
  { name: 'the Color\'s own EEPROM outside the colour mode', card: serialMemory(6, 0xba, 6, { color: true }), frames: 12 },
  { name: 'the clock at the end of July', card: clockRun([0x24, 0x07, 0x31, 0x03, 0x23, 0x59, 0x59], 0x40), frames: 200 },
  { name: 'the clock of 12 hours', card: clockRun([0x99, 0x12, 0x31, 0x06, 0x90, 0x59, 0x59], 0x00), frames: 200 },
  ...range(2).map((k): Run => ({ name: `the Color's DMA from sequence ${k + 1}`, card: transfers(k + 1), frames: 6 })),
  { name: 'ports of the WonderSwan', card: ports(1, false, 0), frames: 3 },
  { name: 'ports of the Color outside the colour mode', card: ports(2, true, 0), frames: 3 },
  { name: 'ports of the Color', card: ports(3, true, 0x80), frames: 3 },
  { name: 'UGM\'s test card on the WonderSwan', card: card(false), frames: 40 },
  { name: 'UGM\'s test card on the Color', card: card(true), frames: 40 },
  { name: 'UGM\'s test card on the Color, with X2 and X3 held', card: card(true), frames: 20, keys: 0x006 },
  ...[0x2a5, 0x55a].flatMap((keys) => [false, true].map((upright): Run => ({
    name: `keys ${keys.toString(16)}, held ${upright ? 'upright' : 'level'}`, card: keysRead(upright), frames: 3, keys,
  }))),
];

export const ARES_SAW: readonly string[] = [
  '9cd982126d224420757fce297ffbc387104d2e83a7eac046092a866a6d9d4ed3',
  'f3e9036d3c588439efd47a6cb76d38cc53eed10233206f502cfc2a4132f76d36',
  'fa140bc09347528e1f5a399b0e2f1ca85877d6248821624d69b71d5092288ac3',
  'b0e03307c9d211b2c2d3e78db61e19e8e12c4db4b69fbb231b754c7e49bbc3e1',
  '6e50fb7393a86e64c071da3de224c45d11ee7c2fa02a6c9c06c68f5061855d64',
  'df92d35a95eb2650d4cf9919bc439b35f0452ad4e3a7958a3e4db154204993e8',
  '8a610cc77179548919a24d0dd37ae4a364a3e99f0869b742bd7e4c6f9fb7961a',
  'a928a2566f35e2225562163e268783afea219546f724986db570a5d1fbce7e3d',
  '0a83844ef01c354187f35c5b81dcd9ae820f9d35fc99af0c30744a981e4c0886',
  'b4c5caafaf6f874ffc83c5f653f657511eb8a002501f4c9b9f64f5b1e7c827ba',
  'c886eda05e88842eac3feaa7d810665803b971a4c1523d5e18dfafb7c3c7f057',
  '66dfc3f3868604510cde7b46edafd5b7e49210b01bb9d475822b601c7513a18c',
  '85b30df1b1cb1306c5ef890971919925e66911df063d8c7a45f259e04307e808',
  '78afe83b3d6713623afad6159b04f6d52e74dd452647b2e6036d4d97e2d26245',
  '6824d771bff5d05b550ae95faa9379d3cdbb2c0bc27a594e293081fdbbef7e94',
  '3b99e59091d922be3a2b22fc388593c6821a08424f2acacd728efa3fe2afd7cd',
  '86405cab398edb16052968a615a0c6b427b6cf6c4e854b813d1dc5a9ac70165a',
  '2460f2cf66139f5f660f45ea96aa623f4231ae5ce44b1652dbacf2bb975f0981',
  '73083c47c0d2e172cf7ca9431a17a006f4b10d7da4c85a4d89579bb0148d9176',
  '6593ef675cba82fe292d42b9806075305aead898c5ed0f97aea057252b79e61f',
  'c383f28acbeee9ed3732b1c690209ed187b9115d65d9a1922feeff70f49e5964',
  'e56ca62e262ef13a812b38b35ec335d1c8782a5d1dbbbb9f3b9554b9ea25551c',
  '50627b6985a56b09ef656e68444dbc17f433ca1c0f1d5ad7b9dc26ddc2965591',
  '7806f1048e9704b399bda111ffa69f9bc1b16771fcaace8e66c28b862517a6a4',
  '9e14bfdd2ff2c068251b20b4fc7507cdf0a09ba63a9814b524e4378dfa9580b7',
  '89195b1f3c835ef7154cc1b8ee688169917ac8330656db427fe29915db387204',
  '8df6d3195320cb5e744ba3fc657b6499bbc00b6037c151976b3170918dc89a97',
  'dc2f344a88d94cf038cb6ca9b7c87c983453f25621443cbc16f68f6714f82db8',
  '8e86cff20cd83ed5e9ebbdfbdaac3037ed6f6f01486b8300c2095e6f179d38c1',
  'aa51c4d10ba59fa44750b49d6ec47a7eddcf04e8bc59e7ede126155036aa279f',
  '792daeb716b8228bbbbe624f5e0d4f3bb74d46a6aee118dc748d3a6314d335ab',
  'c27c647ec6d3f05ad60b352752377070a32a4a52a4ae72b20ca9be7a8cf71926',
  '47649e5d56718c250c40b20a219ec654eb28d540693505fcabc3342311d31d8a',
  'c0b4b519e681f8fa758184ae3c28edf0fa510623b8837c8cecaa18f9d0af3260',
  '9d088ae299ac9e0a395cb74e471afcc186149a961ac37410cf24189f816f1e48',
  '9da92e43ceebebfc97fe16cad869b8d9c37242455c6e45574c9d257b5bf84bf5',
  '396b43a5ba8d925673dd3f3d845a1d6d662df5597e8ccead41f35d7adaac3b6c',
  'f7067f42199cdc6c2e61c7430facb35d016dc53ad3462359cadd836c83ae1b3b',
  '1386892c70e6f57129ad352d7e2b6d05ccc8f4e9c9c8aa50765e5903959a1e3f',
  '68486de9b1f7e889e1ff29a440ae54ad8b0bfe8483f0742c8f14f791616fd351',
  'd95edac31a2ba7f30a39d89245a1618f27cca46ff08a1ca8d419845221da41a1',
  'a8fe6f6583d6e1e128d6322130ab7c941e01d3d416963bced71a0ea8d63681bd',
  'c2102bd0e516ca3015dd82dcd3ee4c9b24729b45630ad2d4242e6e8c967c3a73',
  '4659e8ac1bf4775e760dc4c80abee6a07353b9194fdf28cf7df19160f732ed2c',
  'c9c7aa7e769e2a53ff5966e3beba8a134451cd5c4f5fd43486e48f3f94a55632',
  '8d9387ffb52e760e29e17c7c165052781003b7048e6acc4f50e67e00519b6328',
  'c21fe757db3a0e0209b4b10c516346ececa1db37df7fd9d3eced8015e922f125',
  'f50b82b57252e8922b35befe013a7784dede0ffce15269b2f7662e7fcaf382cb',
  '01ed87cf96f7f36beae75e849f0547d260e217328a194d396b18408aa692b1d5',
  'd9639031bcd409e3e17d1a490289351872ea3e85201b1c40a09b0e64e5138bc1',
  'd9328e7fccc48dafe9f172ea23ca65e9245977ad46f12af7ab87ade70d4d3e66',
  'bce823474948b1aacffc0eac77d574a36f475184437c323da4ecc33860b0af12',
  'f45694d3b1cdb62aecd01af5794dfb78709c07ad2004a9318f57efed1a726ba4',
  'd44f847927ec67aad98bb36730d5c679dc7c80252cd1b0fe17ebe463462367ba',
  '4b046f0916060156cf0384ce5704f67546bef776f47822694aac20abccf084f7',
  'ea913185c81799efb7507dbbeff6b331dcf7f15335707c42dbc6a8fe97eba847',
  '7305d313b8460ca837d9180f75738a7b8c16eb6ad48fbc9c5579d1a21e51b4cb',
  'ede0d9f6f251be3bbe1be65c2258fa6bebecfb1da4c20f317516558b1392cbae',
  '292bd9fb1ce598c8a768c23bc721f5a258aa26c1423e6d1a7bcf629138eb9cee',
  'c6119f094e12f75ab5fdc6d825fbb0e494956820f263e62ac13cc70c0706bcb6',
  'c6119f094e12f75ab5fdc6d825fbb0e494956820f263e62ac13cc70c0706bcb6',
  'c6119f094e12f75ab5fdc6d825fbb0e494956820f263e62ac13cc70c0706bcb6',
  'c6119f094e12f75ab5fdc6d825fbb0e494956820f263e62ac13cc70c0706bcb6',
];

// Everything that a run compares, as test/wonderswan-ares-oracle.cpp writes it.
export function saw(s: Session, run: Run, rom = cartridge(run.card)): Uint8Array {
  s.load('boot', bootRom(run.card.color ?? false));
  s.load('cartridge', rom);
  s.setInput('keys', BigInt(run.keys ?? 0));
  s.run(run.frames * (run.lines ?? 159) * 256);
  const memory = (path: string): number[] => {
    const slot = s.machine.memSlot(path);
    const cells = new Uint32Array(s.design.mems[slot].size);
    s.machine.copyMemory(slot, cells);
    return Array.from(cells);
  };
  const half = (v: number[]): number[] => v.flatMap((x) => [x & 0xff, x >> 8]);
  const reg = (path: string): number => Number(s.machine.reg(`board.${path}`));
  // A picture held upright is 144 columns of 224 rows, turned left.
  const upright = reg('video.turned') === 1;
  const picture = memory('board.video.picture');
  return Uint8Array.from([
    ...range(224 * 144).map((k) => (upright ? picture[(223 - (k % 224)) * 144 + Math.floor(k / 224)] : picture[k])).flatMap((c) => [c >> 16, (c >> 8) & 0xff, c & 0xff]),
    ...half(memory('board.ram')).slice(0, run.card.color ? 0x10000 : 0x4000),
    ...memory('board.sram').slice(0, run.card.ram ?? 0),
    ...half(memory('board.eeprom_data')).slice(0, run.card.eeprom ?? 0),
    ...half(memory('board.own_data')).slice(0, run.card.color ? 2048 : 128),
    ...half([reg('sound.sum_left'), reg('sound.sum_right'), ...memory('board.sound.played'), reg('sound.random')]),
  ]);
}

export const wonderswanAres: Check = {
  id: 'wonderswan-ares',
  machine: 'wonderswan',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const [plain, color] = ['wonderswan', 'wonderswan(COLOR = 1)'].map((root) => elaborate(sources, root));
    const items: ItemResult[] = [];
    for (const [k, run] of RUNS.entries()) {
      const ok = sha256(saw(new Session(run.card.color ? color : plain, wasm), run)) === ARES_SAW[k];
      items.push({ id: run.name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['the picture, a memory or the sound differs from ares\'s'] });
    }
    return { check: 'wonderswan-ares', unit: 'run', items };
  },
};
