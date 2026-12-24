// What joins the Atari Jaguar's chips (machines/jaguar), judged from its sources by cartridges that this file assembles
// (checks/asm68k.ts, checks/asmjaguar.ts), on the WebAssembly tier and with UGM's own start-up ROM:
// - the pads: each of the 21 buttons of both, held alone, as a program reads it in the four rows, against the matrix in Atari's
//   Technical Reference Manual;
// - the cartridge's EEPROM: words written, erased and read as the 93C46's data sheet says, refused while it is locked, and
//   there again after the console is switched off;
// - the bus: each of the three processors writes to the RAM and to memories of Tom and of Jerry, and each reads what the
//   others wrote, the cartridge and the start-up ROM;
// - a line of pixels in each of Tom's ways to show them, CRY, 24 bits, RGB, and CRY with RGB by each pixel's lowest bit, at
//   each width of a pixel, against the manual's places of the colours' bits and its tables of CRY;
// - the timers of Tom and Jerry, by the 68000's interrupts in 60 pictures' time, against the manual's dividers, within 1.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import type { Design } from '../src/ir.ts';
import { wasm } from '../src/wasm.ts';
import { abs, Asm68k, d, imm, post } from './asm68k.ts';
import { AsmJaguar } from './asmjaguar.ts';
import { range } from './genesis-ares.ts';
import { startRom, waves } from './jaguar-start-rom.ts';
import { colours, FILES } from './jaguar-test-card.ts';

const LOG = 0x4000;
const DONE = 0x3ffc;

function cartridge(program: (a: Asm68k) => void): Uint8Array {
  const a = new Asm68k(0x800000);
  a.org(0x800400).dcl(0x04040404, 0x802000, 0).org(0x802000).move('l', imm(0), abs(DONE));
  program(a);
  a.move('l', imm(1), abs(DONE)).label('end').b('ra', 'end').org((a.here + 3) & ~3);
  return a.bytes();
}

function start(design: Design, program: (a: Asm68k) => void): Session {
  const s = new Session(design, wasm);
  s.load('cartridge', cartridge(program));
  s.load('start_rom', startRom());
  s.load('tables', waves());
  return s;
}
const long = (s: Session, at: number): number => Number(s.machine.memValue(s.machine.memSlot('ram'), at >> 2));
const word = (s: Session, at: number): number => (long(s, at) >>> (at & 2 ? 0 : 16)) & 0xffff;
function finish(s: Session): Session {
  for (let k = 0; k < 400 && !long(s, DONE); k++) s.run(1000);
  if (!long(s, DONE)) throw new Error('the program does not end');
  return s;
}
const item = (id: string, failures: string[], total: number): ItemResult => ({ id, passed: total - failures.length, total, failures });

// ----- the pads -----

// The manual's rows, 0 first: the bits B0, B1, J8, J9, J10 and J11, and for the second pad B2, B3 and J12 to J15.
const MATRIX = [['Pause', 'A', 'Up', 'Down', 'Left', 'Right'], ['', 'B', '*', '7', '4', '1'], ['', 'C', '0', '8', '5', '2'], ['', 'Option', '#', '9', '6', '3']];
const BUTTONS = ['Up', 'Down', 'Left', 'Right', 'A', 'B', 'C', 'Option', 'Pause', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '#'];
const CODES = [0xfe, 0xfd, 0xfb, 0xf7, 0x7f, 0xbf, 0xdf, 0xef]; // the rows of the first pad, and of the second

function pads(design: Design): ItemResult {
  const s = start(design, (a) => {
    a.label('again').lea(abs(LOG), 0);
    for (const code of CODES) a.move('w', imm(0x8000 | code), abs(0xf14000)).move('w', abs(0xf14000), post(0)).move('w', abs(0xf14002), post(0));
    a.b('ra', 'again');
  });
  s.run(20000);
  const failures: string[] = [];
  for (const pad of [0, 1]) for (const [k, button] of BUTTONS.entries()) {
    s.setInput(`pad${pad + 1}`, 1n << BigInt(k));
    s.run(4000);
    const down = CODES.flatMap((_, n) => MATRIX[n % 4].filter((name, bit) => {
      const second = n > 3;
      return name && !((bit < 2 ? word(s, LOG + 4 * n + 2) >> (bit + (second ? 2 : 0)) : word(s, LOG + 4 * n) >> (6 + bit + (second ? 4 : 0))) & 1);
    }).map((name) => `${n >> 2}${name}`));
    s.setInput(`pad${pad + 1}`, 0n);
    if (down.join() !== `${pad}${button}`) failures.push(`${button} of pad ${pad + 1} reads as ${down.join(', ') || 'nothing'}`);
  }
  return item('the pads: every button in its place', failures, 2 * BUTTONS.length);
}

// ----- the EEPROM -----

type Step = { read: number; words: number[] } | { write: number; word: number } | { erase: number } | { all: number } | 'lock' | 'open' | 'erase all';
const STEPS: Step[] = [
  { read: 5, words: [0xffff] }, { write: 5, word: 0x1234 }, { read: 5, words: [0xffff] }, // locked from power-on
  'open', { write: 5, word: 0x1234 }, { write: 6, word: 0xa55a }, { write: 63, word: 0x8001 }, { write: 0, word: 0x7ffe },
  { read: 5, words: [0x1234, 0xa55a, 0xffff] }, { read: 63, words: [0x8001, 0x7ffe] }, { erase: 6 }, { read: 5, words: [0x1234, 0xffff] },
  'lock', { write: 5, word: 0 }, { erase: 5 }, 'erase all', { all: 0 }, { read: 5, words: [0x1234] },
  'open', { all: 0x5aa5 }, { read: 31, words: [0x5aa5, 0x5aa5] }, 'erase all', { read: 62, words: [0xffff] }, { write: 9, word: 0xcafe }, { read: 9, words: [0xcafe] },
];
const KEPT: Step[] = [{ read: 8, words: [0xffff, 0xcafe] }];

function serial(a: Asm68k, steps: Step[]): void {
  a.lea(abs(LOG), 0);
  const send = (bits: string): void => { for (const bit of bits) a.move('w', imm(Number(bit)), abs(0xf14800)); };
  const binary = (v: number, n: number): string => v.toString(2).padStart(n, '0');
  for (const step of steps) {
    a.move('w', abs(0xf15000), d(0));
    if (step === 'open') send('100110000');
    else if (step === 'lock') send('100000000');
    else if (step === 'erase all') send('100100000');
    else if ('all' in step) send('100010000' + binary(step.all, 16));
    else if ('erase' in step) send('111' + binary(step.erase, 6));
    else if ('write' in step) send('101' + binary(step.write, 6) + binary(step.word, 16));
    else {
      send('110' + binary(step.read, 6));
      a.move('w', abs(0xf14000), post(0)); // the 0 before the words
      for (let k = 0; k < 16 * step.words.length; k++) { send('0'); a.move('w', abs(0xf14000), post(0)); }
    }
  }
}
function eeprom(design: Design): ItemResult[] {
  const judge = (id: string, s: Session, steps: Step[]): ItemResult => {
    const failures: string[] = [];
    let at = LOG;
    const bit = (): number => { at += 2; return word(s, at - 2) & 1; };
    let total = 0;
    for (const step of steps) if (typeof step === 'object' && 'read' in step) {
      total++;
      const zero = bit();
      const got = step.words.map(() => range(16).reduce((v) => (v << 1) | bit(), 0));
      if (zero || got.join() !== step.words.join()) failures.push(`from ${step.read} it reads ${got.map((v) => v.toString(16)).join(' ')} after a ${zero}`);
    }
    return item(id, failures, total);
  };
  const s = finish(start(design, (a) => serial(a, STEPS)));
  const again = start(design, (a) => serial(a, KEPT));
  again.load('cartridge_memory', s.read('cartridge_memory'));
  return [judge('the EEPROM: words written, erased, refused and read', s, STEPS), judge('the EEPROM: what it holds after the console was off', finish(again), KEPT)];
}

// ----- the bus -----

const PROCESSORS = ['the 68000', 'the graphics processor', 'the signal processor'];
const PLACES = [['the RAM', 0x5000], ['the graphics processor\'s memory', 0xf03e00], ['the signal processor\'s memory', 0xf1be00]] as const;
const ROMS = [0x800404, 0xe00004]; // the cartridge, and the start-up ROM
const mark = (who: number, place: number): number => 0x9b3d0000 + 0x1357 * (3 * who + place + 1);

function bus(design: Design): ItemResult {
  // Each processor in its turn writes a long word of its own to each place; then each reads all nine, and the two ROMs.
  const turns = 0x3f00; // whose turn it is
  const risc = (who: number, origin: number): Uint8Array => {
    const a = new AsmJaguar(origin);
    const wait = (turn: number): void => { a.set(turns, 1).label(`wait${turn}`).two('load', 1, 2).number('moveq', turn, 3).two('cmp', 3, 2).jr('ne', `wait${turn}`).nop(); };
    // The next turn is written after what was written last has been read back.
    const next = (turn: number, last: number): void => { a.set(last, 4).two('load', 4, 5).two('or', 5, 5).number('moveq', turn, 3).store('store', 3, 1); };
    wait(who);
    PLACES.forEach(([, at], k) => a.set(at + 4 * who, 4).set(mark(who, k), 5).store('store', 5, 4));
    next(who + 1, PLACES[2][1] + 4 * who);
    wait(who + 3);
    a.set(LOG + 64 * who, 6);
    const reads = [...PLACES.flatMap(([, at]) => range(3).map((w) => at + 4 * w)), ...ROMS];
    for (const at of reads) a.set(at, 4).two('load', 4, 5).store('store', 5, 6).quick('addq', 4, 6);
    next(who + 4, LOG + 64 * who + 4 * (reads.length - 1));
    a.label('stay').jr('always', 'stay').nop();
    return a.bytes();
  };
  const [gpu, dsp] = [risc(1, 0xf03000), risc(2, 0xf1b000)];
  const s = finish(start(design, (a) => {
    const load = (name: string, bytes: Uint8Array, to: number): void => { a.lea(abs(name), 0).lea(abs(to), 1).move('w', imm(bytes.length / 4 - 1), d(7)).label(`${name}s`).move('l', post(0), post(1)).db('f', 7, `${name}s`); };
    a.move('l', imm(0), abs(turns)).move('l', imm(0x00070007), abs(0xf0210c)).move('l', imm(0x00070007), abs(0xf1a10c));
    load('gpu', gpu, 0xf03000);
    load('dsp', dsp, 0xf1b000);
    a.move('l', imm(0xf03000), abs(0xf02110)).move('l', imm(1), abs(0xf02114)).move('l', imm(0xf1b000), abs(0xf1a110)).move('l', imm(1), abs(0xf1a114));
    PLACES.forEach(([, at], k) => a.move('l', imm(mark(0, k)), abs(at)));
    a.move('l', imm(1), abs(turns)).label('turn').cmpi('l', 3, abs(turns)).b('ne', 'turn').lea(abs(LOG), 0);
    for (const [, at] of PLACES) for (const w of range(3)) a.move('l', abs(at + 4 * w), post(0));
    for (const at of ROMS) a.move('l', abs(at), post(0));
    a.move('l', imm(4), abs(turns)).label('last').cmpi('l', 6, abs(turns)).b('ne', 'last').b('ra', 'over');
    a.org((a.here + 3) & ~3).label('gpu').dcb(gpu).label('dsp').dcb(dsp).label('over');
  }));
  const rom = startRom();
  const words = [...PLACES.flatMap((_, k) => range(3).map((w) => mark(w, k))), 0x802000, new DataView(rom.buffer).getUint32(4)];
  const failures = PROCESSORS.flatMap((name, who) => words.flatMap((v, k) => { const got = long(s, LOG + 64 * who + 4 * k); return got === v >>> 0 ? [] : [`${name}'s reading ${k + 1} is ${got.toString(16)}, not ${(v >>> 0).toString(16)}`]; }));
  return item('the bus: what each processor writes, the others read', failures, 3 * words.length);
}

// ----- the pixels -----

// The manual's numbers of the ways: bits 1 and 2 of VMODE, and bit 8, which lets a pixel's lowest bit choose.
const WAYS = [{ name: 'CRY', mode: 0 }, { name: '24 bits', mode: 1 << 1 }, { name: 'RGB', mode: 3 << 1 }, { name: 'CRY and RGB', mode: 1 << 8 }];
const LONGS = 360; // of a line buffer

function pixels(design: Design, cry: (v: number) => number): ItemResult {
  const values = range(LONGS).map((k) => Math.imul(k + 1, 0x9e3779b1) ^ (k << 9));
  const failures: string[] = [];
  const show = (way: typeof WAYS[number], width: number): void => {
    // One object, whose every line is the same one, since its lines lie 0 phrases apart; it has lines for 4 frames.
    const whole = way.mode === 2;
    const first = ((0x8000 >> 3) << 11) >>> 0;
    const list = [first | (0x2010 >> 11), (((0x2010 >> 3) << 24) | (1000 << 14) | (100 << 3)) >>> 0, (LONGS / 2) >> 4, (((LONGS / 2) << 28) | (1 << 15) | ((whole ? 5 : 4) << 12)) >>> 0, 0, 4];
    const s = finish(start(design, (a) => {
      a.lea(abs('values'), 0).lea(abs(0x8000), 1).move('w', imm(LONGS - 1), d(7)).label('copy').move('l', post(0), post(1)).db('f', 7, 'copy');
      a.label('list');
      list.forEach((v, k) => a.move('l', imm(v), abs(0x2000 + 4 * k)));
      a.move('w', imm(0x2000), abs(0xf00020)).move('w', imm(0), abs(0xf00022)).move('w', imm(0xc1 | way.mode | ((width - 1) << 9)), abs(0xf00028));
      a.b('ra', 'over').org((a.here + 3) & ~3).label('values').dcl(...values).label('over');
    }));
    s.run(300000, { untilFrame: true });
    const shown = s.run(300000, { untilFrame: true }).frames[0];
    const wide = (v: number): number => (v << 3) | (v >> 2);
    const rgb = (v: number, green: number): number => (wide(v >> 11) << 16) | (green << 8) | wide((v >> 6) & 31);
    const colour = (n: number): number => {
      if (whole) { const v = values[n]; return n >= LONGS ? 0 : (((v >> 16) & 0xff) << 16) | ((v >>> 24) << 8) | (v & 0xff); }
      if (n >= 2 * LONGS) return 0;
      const v = (values[n >> 1] >>> (n & 1 ? 0 : 16)) & 0xffff;
      const six = ((v & 63) << 2) | ((v & 63) >> 4);
      if (way.mode === 6) return rgb(v, six);
      return way.mode === 0 ? cry(v) : v & 1 ? rgb(v, wide((v >> 1) & 31)) : cry(v);
    };
    // A column is 2 clocks, of which the second is seen: the line begins with a clock that is not.
    let wrong = 0;
    for (let x = 0; x < shown.width; x++) {
      const at = 4 * (60 * shown.width + x);
      if (((shown.rgba[at] << 16) | (shown.rgba[at + 1] << 8) | shown.rgba[at + 2]) !== colour(Math.floor((2 * x + 1) / width))) wrong++;
    }
    if (wrong) failures.push(`${way.name}, ${width} clocks a pixel: ${wrong} of ${shown.width} columns differ`);
  };
  for (const way of WAYS) for (const width of range(8)) show(way, width + 1);
  return item('the pixels: every way and every width', failures, 8 * WAYS.length);
}

// ----- the timers -----

const TIMERS = [{ name: 'Tom\'s', at: 0xf00050, dividers: [999, 24] }, { name: 'Jerry\'s first', at: 0xf10000, dividers: [499, 99] }, { name: 'Jerry\'s second', at: 0xf10004, dividers: [1999, 9] }];

function timers(design: Design): ItemResult {
  const s = start(design, (a) => {
    a.move('l', imm('interrupt'), abs(0x100)).moveq(0, 0).lea(abs(LOG), 0);
    for (const k of range(3)) a.move('l', d(0), abs(LOG + 4 * k));
    for (const t of TIMERS) t.dividers.forEach((v, k) => a.move('w', imm(v), abs(t.at + 2 * k)));
    a.move('w', imm(0x000c), abs(0xf10020)).move('w', imm(0x0018), abs(0xf000e0)); // both of Jerry's; Tom's timer and Jerry
    a.move('l', imm(1), abs(DONE)).label('wait').stop(0x2000).b('ra', 'wait');
    a.label('interrupt').move('w', abs(0xf000e0), d(1)).btst(3, d(1)).b('eq', 'jerry').addq('l', 1, abs(LOG)).move('w', imm(0x0818), abs(0xf000e0));
    a.label('jerry').move('w', abs(0xf10020), d(1));
    for (const k of [0, 1]) a.btst(2 + k, d(1)).b('eq', `not${k}`).addq('l', 1, abs(LOG + 4 + 4 * k)).move('w', imm((0x0400 << k) | 0xc), abs(0xf10020)).label(`not${k}`);
    a.btst(3, d(1)).move('w', imm(0x1018), abs(0xf000e0)).move('w', imm(0), abs(0xf000e2)).rte();
  });
  finish(s);
  const before = range(3).map((k) => long(s, LOG + 4 * k));
  const ticks = 1000000;
  s.run(ticks);
  const failures = TIMERS.flatMap(({ name, dividers }, k) => {
    const got = long(s, LOG + 4 * k) - before[k];
    const want = (2 * ticks) / ((dividers[0] + 1) * (dividers[1] + 1));
    return Math.abs(got - want) <= 1 ? [] : [`${name} asks ${got} times, not ${want}`];
  });
  return item('the timers: how often each interrupts', failures, TIMERS.length);
}

export const jaguarBoard: Check = {
  id: 'jaguar-board',
  machine: 'jaguar',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const design = elaborate(sources, 'jaguar');
    const cry = colours(sources.find((x) => x.file.endsWith('tom.ugm'))!.text);
    return { check: this.id, unit: 'kind of case', items: [pads(design), ...eeprom(design), bus(design), pixels(design, cry), timers(design)] };
  },
};
