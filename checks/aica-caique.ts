// The Dreamcast's sound chip (machines/aica) against caique's sample model of it (MIT), whose rules were measured on a console. Each unit
// is one part of the chip: its registers and its memory from pseudo-random sequences. What is compared is what registers read,
// and of each sample both sides and the first four parts of what the slots send to the processor for echoes, before anything is rounded.
//
// Left out: programs of the processor for echoes that reach the memory in even steps while slots play, and that keep a word read
// in no step; machines/aica does not describe what they give.

import { elaborate } from '../src/elaborate.ts';
import { wasm } from '../src/wasm.ts';
import { checkOf, sequence, type Comparison, type Next, type Sources } from './saturn-ymir.ts';

export const CAIQUE_REVISION = '2d9898f3ee77af8f733beab0afbb938821fc3492';
const CASES = 6;
export const RAM = 0x20000; // where the memory's pseudo-random part begins; 64 KiB

export type Voice = { on: number; form: number; loop: number; noise: number; start: number; again: number; end: number; rise: number; fall1: number; fall2: number;
  release: number; until: number; height: number; link: number; octave: number; step: number; slow: number; bus: number; send: number; loud: number; side: number;
  q: number; open: number; full: number; level: number; cut: number[]; rates: number[] };
export const PLAIN: Voice = { on: 1, form: 0, loop: 1, noise: 0, start: 0, again: 0, end: 400, rise: 31, fall1: 0, fall2: 0, release: 31, until: 0, height: 15, link: 0, octave: 0, step: 0,
  slow: 0, bus: 0, send: 15, loud: 11, side: 0, q: 0, open: 1, full: 0, level: 0, cut: [0x1fff, 0x1fff, 0x1fff, 0x1fff, 0x1fff], rates: [0, 0, 0, 0] };

export const write = (at: number, value: number): number[] => [1, at, value & 0xffff];
export function voice(k: number, v: Voice): number[] {
  const from = RAM + v.start;
  return [
    (v.on << 14) | (v.noise << 10) | (v.loop << 9) | (v.form << 7) | (from >>> 16), from & 0xffff, v.again, v.end, (v.fall2 << 11) | (v.fall1 << 6) | v.rise,
    (v.link << 14) | (v.height << 10) | (v.until << 5) | v.release, ((v.octave & 15) << 11) | v.step, v.slow, (v.send << 4) | v.bus, (v.loud << 8) | v.side,
    (v.level << 8) | (v.full << 6) | (v.open << 5) | v.q, ...v.cut, (v.rates[0] << 8) | v.rates[1], (v.rates[2] << 8) | v.rates[3],
  ].flatMap((x, i) => write(k * 128 + i * 4, x));
}
const KEYS = write(0, 0x8000); // slot 0 is left as it is after a start, so that its register is free to begin the others
export const play = (samples: number): number[] => [3, samples];
const off = (k: number, v: Voice): number[] => write(k * 128, (v.noise << 10) | (v.loop << 9) | (v.form << 7) | ((RAM + v.start) >>> 16));
const pick = <T>(n: Next, from: readonly T[]): T => from[n(from.length)];
const status = (k: number): number[] => [...write(0x280c, k << 8), 2, 0x2810, 2, 0x2814, ...write(0x280c, (k << 8) | 0x4000), 2, 0x2810];

// `count` slots of one make play, are let go after a while, and begin again.
function voices(n: Next, count: number, make: (n: Next, i: number) => Partial<Voice>, before = 700, after = 500): number[] {
  const at = Array.from({ length: count }, (_, i) => 1 + ((i * 7 + n(7)) % 63));
  const made = at.map((_, i): Voice => ({ ...PLAIN, bus: i & 3, side: n(32), start: n(0x1000) * 4, ...make(n, i) }));
  return [...at.flatMap((k, i) => voice(k, made[i])), ...play(n(40)), ...KEYS, ...play(before), ...at.flatMap(status), ...at.flatMap((k, i) => (n(4) ? off(k, made[i]) : [])), ...KEYS,
    ...play(after), ...at.flatMap(status), ...at.flatMap((k, i) => voice(k, made[i])), ...KEYS, ...play(300)];
}
const pitch = (n: Next, highest = 3): Partial<Voice> => ({ octave: n(highest + 8) - 7, step: n(1024) });
const stretch = (n: Next, least = 8): Partial<Voice> => { const again = n(200); return { again, end: again + least + n(300), loop: n(4) ? 1 : 0 }; };

// A program of the processor for echoes of `steps` steps.
function echoes(n: Next, steps: number, memory: boolean): number[] {
  const out: number[] = [];
  const reads: boolean[] = [];
  for (let i = 0; i < steps; i++) {
    const odd = i % 2 === 1;
    const reach = memory && odd ? n(3) : 2;
    reads.push(reach === 0);
    const keeps = memory && n(2) && reads[odd ? i - 2 : i - 3];
    out.push(...[
      (n(128) << 9) | (n(2) << 8) | (n(128) << 1),
      (n(2) << 15) | (n(4) << 13) | (pick(n, [n(32), 0x20 + n(4), 0x30 + n(2)]) << 7) | (Number(keeps) << 6) | (n(32) << 1),
      (n(4) ? 0 : 0x8000) | (reach === 1 ? 0x4000 : reach === 0 ? 0x2000 : 0) | (n(4) ? 0 : 0x1000) | (n(16) << 8) | (n(4) ? 0 : 0x80) | (n(4) ? 0 : 0x40) | (n(4) << 4)
        | (n(4) ? 0 : 8) | n(8),
      (n(2) << 15) | (n(64) << 9) | (n(3) ? 0 : 0x100) | (n(2) << 7),
    ].flatMap((x, w) => write(0x3400 + i * 16 + w * 4, x)));
  }
  for (let i = 0; i < 128; i++) out.push(...write(0x3000 + i * 4, n(65536)));
  for (let i = 0; i < 64; i++) out.push(...write(0x3200 + i * 4, n(65536)));
  for (let i = 0; i < 16; i++) out.push(...write(0x2000 + i * 4, (n(16) << 8) | n(32)));
  return [...out, ...write(0x2804, (n(4) << 13) | 0x40 | n(64))];
}
const results = (n: Next): number[] => Array.from({ length: 60 }, () => pick(n, [0x4000 + n(256) * 4, 0x4400 + n(64) * 4, 0x4500 + n(32) * 4, 0x4580 + n(16) * 4])).flatMap((at) => [2, at]);

const KINDS: [string, (n: Next) => number[]][] = [
  ['samples of 16 bits', (n) => voices(n, 4, (m) => ({ ...pitch(m), ...stretch(m) }))],
  ['samples of 8 bits', (n) => voices(n, 4, (m) => ({ form: 1, start: m(0x4000), ...pitch(m), ...stretch(m) }))],
  ['samples of ADPCM', (n) => voices(n, 4, (m) => ({ form: 2, start: m(0x4000), ...pitch(m, 2), ...stretch(m, 24) }))],
  ['long samples of ADPCM', (n) => voices(n, 4, (m) => ({ form: 3, start: m(0x4000), octave: m(5) - 4, step: m(1024), again: m(50) * 4, end: 260 + m(60) * 4 }))],
  ['noise', (n) => voices(n, 4, (m) => ({ noise: 1, ...pitch(m), full: m(2), level: m(64) }))],
  ['loops that begin and end anywhere', (n) => voices(n, 4, (m) => ({ form: m(2), octave: m(9), step: m(1024), again: m(600), end: m(600), loop: m(2) }))],
  ['envelopes', (n) => voices(n, 4, (m) => ({ rise: 8 + m(24), fall1: m(32), fall2: m(32), release: 10 + m(22), until: m(32), end: 3000 }), 1600, 1200)],
  ['envelopes that follow the pitch', (n) => voices(n, 4, (m) => ({ ...pitch(m, 6), rise: 6 + m(24), fall1: m(28), fall2: m(28), release: 6 + m(24), until: m(32), height: m(16), end: 3000 }), 1200, 1200)],
  ['envelopes that the loop leads on', (n) => voices(n, 4, (m) => ({ link: 1, rise: m(28), fall1: 12 + m(20), fall2: m(24), until: m(32), again: m(500), end: 700 + m(400), octave: m(3) }), 1600, 600)],
  ['filters', (n) => voices(n, 4, (m) => { const cut = 0x600 + m(0x1a00); return { ...pitch(m), open: 0, q: m(32), full: m(2), cut: [cut, cut, cut, cut, cut] }; })],
  ['envelopes of the filters', (n) => voices(n, 4, (m) => ({ ...pitch(m, 1), height: m(16), open: 0, q: m(32), full: m(3) ? 1 : 0, release: 14 + m(18), cut: Array.from({ length: 5 }, () => 0x800 + m(0x1800)),
    rates: Array.from({ length: 4 }, () => 16 + m(16)) }), 1600, 1200)],
  ['slow waves of the pitch', (n) => voices(n, 4, (m) => ({ ...pitch(m), slow: (m(8) ? 0 : 0x8000) | ((20 + m(12)) << 10) | (m(4) << 8) | (m(8) << 5) }), 1600, 300)],
  ['slow waves of the loudness', (n) => voices(n, 4, (m) => ({ ...pitch(m, 1), slow: ((18 + m(14)) << 10) | (m(4) << 3) | m(8), level: m(40) }), 1600, 300)],
  ['loudness and sides', (n) => [...write(0x2800, (n(4) ? 0 : 0x8000) | (n(4) ? 0 : 0x100) | (8 + n(8))), ...voices(n, 12, (m) => ({ ...pitch(m, 1), form: m(3), level: m(256), send: m(16), loud: m(16) }), 500, 100)]],
  ['all slots at once', (n) => voices(n, 63, (m) => ({ ...pitch(m, 1), ...stretch(m, 24), form: m(4), slow: m(65536), open: m(2), q: m(32), level: m(80), loud: m(12), rise: 20 + m(12),
    cut: Array.from({ length: 5 }, () => 0x1000 + m(0x1000)), rates: Array.from({ length: 4 }, () => 16 + m(16)) }), 300, 200)],
  ['registers written while slots play', (n) => {
    const out = [];
    for (let k = 1; k < 5; k++) out.push(...voice(k, { ...PLAIN, bus: k - 1, form: n(3), start: n(0x1000) * 4, open: n(2), cut: [0x1800, 0x1900, 0x1700, 0x1c00, 0x1000], rates: [20, 22, 24, 26], rise: 28, fall1: 20, until: 9, fall2: 14, release: 24 }));
    out.push(...KEYS, ...play(100));
    for (let i = 0; i < 40; i++) {
      const k = 1 + n(4);
      const at = pick(n, [2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 13, 14, 15, 16, 17]);
      out.push(...write(k * 128 + at * 4, at === 3 ? 300 + n(300) : at === 2 ? n(200) : n(65536)), ...play(n(40)));
      if (i % 7 === 6) out.push(...write(k * 128, (n(2) << 14) | 0x8202 | (n(2) << 7)));
    }
    return out;
  }],
  ['the processor for echoes: sums', (n) => [...voices(n, 4, () => ({ octave: 0 }), 10, 10), ...echoes(n, 4 + n(125), false), ...play(200), ...results(n)]],
  ['the processor for echoes: its memory', (n) => [...echoes(n, 4 + n(125), true), ...voices(n, 4, (m) => ({ ...pitch(m, 1), level: 20 }), 300, 100), ...results(n)]],
  ['timers and interrupts', (n) => {
    const out: number[] = [];
    for (let i = 0; i < 150; i++) {
      const at = pick(n, [0x2890, 0x2894, 0x2898, 0x289c, 0x28a0, 0x28a4, 0x28b4, 0x28b8, 0x28bc]);
      out.push(...write(at, at < 0x289c ? (n(4) << 8) | (180 + n(76)) : n(2048)), ...play(n(30)), 2, 0x28a0, 2, 0x28b8, 2, 0x289c);
    }
    return out;
  }],
  ['what registers read', (n) => {
    const at = Array.from({ length: 400 }, () => pick(n, [n(64) * 128 + n(18) * 4, 0x3000 + n(128) * 4, 0x3200 + n(64) * 4, 0x3400 + n(512) * 4, 0x4000 + n(256) * 4, 0x4400 + n(64) * 4, 0x4500 + n(32) * 4, 0x4580 + n(16) * 4, 0x2000 + n(18) * 4]));
    return [...at.flatMap((x) => write(x, n(65536) & (x < 0x2000 && x % 128 === 0 ? 0x7fff : 0xffff))), ...at.flatMap((x) => [2, x])];
  }],
];

const memory = (n: Next): number[] => [4, RAM, 0x4000, ...Array.from({ length: 0x4000 }, () => ((n(65536) * 65536) + n(65536)) >>> 0)];
const ordersOf = (unit: number, k: number): number[] => { const n = sequence(1 + unit * CASES + k); return [...memory(n), ...write(0x2800, 15), ...KINDS[unit][1](n)]; };

// What machines/aica answers to orders in the form of test/aica-caique-oracle.cpp, from a console's start.
export function chip(sources: Sources): (orders: ArrayLike<number>) => number[] {
  const design = elaborate(sources, 'aica');
  return (orders) => {
    const o = Array.from(orders);
    const m = wasm(design);
    const [go, writes, at, lanes, value, step, left, right, read] = ['go', 'write', 'at', 'lanes', 'value', 'step', 'left', 'right', 'read'].map((name) => m.signalSlot(name));
    const [ram, mixs] = ['ram', 'mixs'].map((name) => m.memSlot(name));
    const half = design.regs.findIndex((r) => r.path === 'half');
    const tick = (): void => void m.run(1, [], () => false);
    m.setSignalValue(lanes, 3n);
    const out: number[] = [];
    for (let i = 0; i < o.length;) {
      if (o[i] === 1 || o[i] === 2) {
        m.setSignalValue(go, 1n);
        m.setSignalValue(writes, BigInt(o[i] === 1));
        m.setSignalValue(at, BigInt(o[i + 1]));
        m.setSignalValue(value, BigInt(o[i] === 1 ? o[i + 2] : 0));
        if (o[i] === 2) { m.settle(); out.push(m.signalNumber(read)); }
        tick();
        m.setSignalValue(go, 0n);
        i += o[i] === 1 ? 3 : 2;
      } else if (o[i] === 3) {
        m.setSignalValue(step, 1n);
        for (let s = 0; s < o[i + 1]; s++) {
          tick();
          m.settle();
          out.push(m.signalNumber(left) * 65536 + m.signalNumber(right));
          const from = m.regValue(half) ? 0 : 16;
          for (let b = 0; b < 4; b++) out.push(Number(m.memValue(mixs, from + b)));
        }
        m.setSignalValue(step, 0n);
        i += 2;
      } else {
        m.writeMemory(ram, Uint32Array.from(o.slice(i + 3, i + 3 + o[i + 2])), o[i + 1] / 4);
        i += 3 + o[i + 2];
      }
    }
    return out;
  };
}

export const aica: Comparison = {
  id: 'aica-caique',
  machine: 'aica',
  unit: 'part',
  units: KINDS.map(([name]) => name),
  cases: CASES,
  files: ['machines/aica/aica.ugm'],
  orders: ordersOf,
  judged: (answer) => [...answer],
  runner(sources) { const answers = chip(sources); return (unit, k) => answers(ordersOf(unit, k)); },
  saw: [
    '38739932c5117726', '2ea58735090dc9d1', 'd1be74125ef97f31', 'b95b3322b77144ca', 'fad2995429aeb01c', 'fbe71e3420e18357', 'd8c22ab41acd1a60',
    '9c3eea0bdb55015e', '26d41b2aee63d607', '379f8ca3647f1b35', '71af22e05a2b6448', 'fe1afd11e5b848c0', 'eb84b50443595c3e', '9aaef5e963dbead4',
    'd1a7be9d00c6c2fa', '090ea94041514b9f', '70ca380fba0f7669', '2a8ae93f7d336462', '0acaaf40b8c68452', '915d018a473c41b4',
  ],
};
export const aicaCaique = checkOf(aica);
