// The sound of the Saturn's sound chip (machines/scsp) against Ymir's (checks/saturn-ymir.ts). Each unit is one part of the chip: its
// registers and its memory from pseudo-random sequences. What is compared is each of the samples 5 to 1,200 (of a voice that is let go 2,400) after the voices begin,
// left and right.
//
// Not compared, because Ymir has ways of its own there that nothing else supports: a voice that begins to rise while its note's
// height counts and is below the lowest; the rounding of a voice that other voices bend; a stretch played backwards from the very
// start of the memory; and echo programs of more than 100 steps. The timers and the interrupts are compared as whole programs
// use them (checks/saturn-programs-ymir.ts).

import { elaborate } from '../src/elaborate.ts';
import { wasm } from '../src/wasm.ts';
import { checkOf, sequence, type Comparison, type Next } from './saturn-ymir.ts';

const RAM = 0x05a00000;
const REGISTERS = 0x05b00000;
const FIRST = 4;
const LAST = 1200;
const LAST_LET_GO = 2400;
const SAMPLES = 1388; // in the time of two pictures, after which a voice is let go

type Voice = Partial<Record<'start' | 'again' | 'end' | 'loop' | 'bytes' | 'source' | 'signs' | 'rise' | 'fall1' | 'fall2' | 'release' | 'until' | 'height' | 'hold' | 'link' | 'level'
  | 'direct' | 'store' | 'bend' | 'byX' | 'byY' | 'octave' | 'step' | 'slow' | 'toEcho' | 'loud' | 'side' | 'echoLoud' | 'echoSide', number>>;
// Orders to write 16-bit numbers into the chip's registers, and a pause in which two pictures' time of samples goes by.
type Write = [number, number[]];
type Case = { parts: (Write | 'play')[]; ram: Write[] };

const voice = (k: number, v: Voice, on: number, starts: number): Write => [k * 32, [
  (starts << 12) | (on << 11) | ((v.signs ?? 0) << 9) | ((v.source ?? 0) << 7) | ((v.loop ?? 0) << 5) | ((v.bytes ?? 0) << 4), v.start ?? 0, v.again ?? 0, v.end ?? 0,
  ((v.fall2 ?? 0) << 11) | ((v.fall1 ?? 0) << 6) | ((v.hold ?? 0) << 5) | (v.rise ?? 31), ((v.link ?? 0) << 14) | ((v.height ?? 15) << 10) | ((v.until ?? 0) << 5) | (v.release ?? 0),
  ((v.store ?? 0) << 9) | ((v.direct ?? 0) << 8) | (v.level ?? 0), ((v.bend ?? 0) << 12) | ((v.byX ?? 0) << 6) | (v.byY ?? 0), (((v.octave ?? 0) & 15) << 11) | (v.step ?? 0),
  v.slow ?? 0, v.toEcho ?? 0, ((v.loud ?? 7) << 13) | ((v.side ?? 0) << 8) | ((v.echoLoud ?? 0) << 5) | (v.echoSide ?? 0),
]];

const simple = (n: Next): Voice => ({ start: n(0x1000) * 2, loop: 1, again: n(100), end: 120 + n(400), bytes: n(2), direct: 1, octave: n(6) - 4, step: n(1024) });
const noise = (n: Next, count: number): number[] => Array.from({ length: count }, () => n(65536));

function voices(n: Next, count: number, make: (n: Next) => Voice, thenOff = false): Case {
  const at = Array.from({ length: count }, () => n(32));
  const made = at.map(() => ({ loud: count > 1 ? 5 : 7, ...make(n) }));
  const parts: Case['parts'] = made.map((v, i) => voice(at[i], v, 1, i === count - 1 ? 1 : 0));
  parts.push('play');
  if (thenOff) parts.push(voice(at[0], made[0], 0, 1), 'play');
  return { parts, ram: [[0, Array.from({ length: 8192 }, () => (n(3) ? n(65536) : 0))]] };
}

// A step of the echo program, as its four numbers.
type Step = Partial<Record<'tra' | 'twt' | 'twa' | 'xsel' | 'ysel' | 'ira' | 'iwt' | 'iwa' | 'table' | 'mwt' | 'mrd' | 'ewt' | 'ewa' | 'adrl' | 'frcl' | 'shift' | 'yrl' | 'negb' | 'zero' | 'bsel' | 'nofl' | 'coef' | 'masa' | 'adreb' | 'nxadr', number>>;
const words = (s: Step): number[] => {
  const f = (name: keyof Step, bit: number): number => (s[name] ?? 0) << bit;
  return [f('tra', 8) | f('twt', 7) | f('twa', 0), f('xsel', 15) | f('ysel', 13) | f('ira', 6) | f('iwt', 5) | f('iwa', 0),
    f('table', 15) | f('mwt', 14) | f('mrd', 13) | f('ewt', 12) | f('ewa', 8) | f('adrl', 7) | f('frcl', 6) | f('shift', 4) | f('yrl', 3) | f('negb', 2) | f('zero', 1) | f('bsel', 0),
    f('coef', 9) | f('nofl', 8) | f('masa', 2) | f('adreb', 1) | f('nxadr', 0)];
};
const mixing = (n: Next): Step => ({ ira: 0x20 + n(16), bsel: n(2), coef: n(64), shift: n(4), ewt: n(2), ewa: n(16) });
const keeping = (n: Next): Step => ({ ...mixing(n), tra: n(128), twt: n(2), twa: n(128), xsel: n(3) ? 1 : 0, ysel: 1, zero: n(3) ? 0 : 1 });
// One step in four reads the memory, and one in four writes it.
const remembering = (n: Next, i: number): Step => ({
  ...keeping(n), ira: n(2) ? 0x20 + n(16) : n(32), iwt: i % 4 === 3 ? 1 : 0, iwa: n(32), mrd: i % 4 === 1 ? 1 : 0, mwt: i % 4 === 3 ? 1 : 0, nofl: n(2), masa: n(32), table: n(4) ? 0 : 1, nxadr: n(2),
});

function echo(n: Next, make: (n: Next, i: number) => Step): Case {
  const steps = Array.from({ length: 128 }, (_, i) => (i < 100 ? words(make(n, i)) : [0, 0, 0, 0]));
  const parts: Case['parts'] = [[0x402, [(n(4) << 7) | 0x20]], [0x700, Array.from({ length: 64 }, () => n(8192) << 3)], [0x780, noise(n, 32)]];
  for (let i = 0; i < 4; i++) parts.push([0x800 + i * 256, steps.slice(i * 32, i * 32 + 32).flat()]);
  for (let i = 0; i < 16; i++) {
    const v: Voice = { ...simple(n), bytes: 0, octave: n(4) - 2, toEcho: (n(16) << 3) | n(8), loud: 0, echoLoud: 4 + n(4), echoSide: n(32) };
    parts.push(voice(i, v, i < 6 ? 1 : 0, i === 15 ? 1 : 0));
  }
  return { parts: [...parts, 'play'], ram: [[0, noise(n, 8192)], [0x40000, noise(n, 65536)]] };
}

const KINDS: [string, (n: Next) => Case][] = [
  ['a voice', (n) => voices(n, 1, simple)],
  ["a voice's signs and sources", (n) => voices(n, 1, () => ({ ...simple(n), signs: n(4), source: n(3) }))],
  ['the four ways to go on at the end', (n) => voices(n, 1, () => ({ ...simple(n), again: 1 + n(100), loop: n(4) }))],
  ['rise, fall and release', (n) => voices(n, 1, () => ({
    ...simple(n), direct: 0, rise: n(32), fall1: n(32), fall2: n(32), until: n(32), release: n(32), height: 4 + n(12), hold: n(2), link: n(3) ? 0 : 1, level: n(64),
  }), true)],
  ['four voices, their levels and sides', (n) => voices(n, 4, () => ({ ...simple(n), direct: 0, level: n(256), loud: n(8), side: n(32) }))],
  ['slow waves on the height', (n) => voices(n, 1, () => ({ ...simple(n), slow: (n(32) << 10) | (n(3) << 8) | (n(8) << 5) }))],
  ['slow waves on the level', (n) => voices(n, 1, () => ({ ...simple(n), direct: 0, slow: (n(32) << 10) | (n(3) << 3) | n(8) }))],
  ['slow noise on both', (n) => voices(n, 1, () => ({ ...simple(n), direct: 0, slow: (n(32) << 10) | (3 << 8) | (n(8) << 5) | (3 << 3) | n(8) }))],
  ['voices that bend one another', (n) => voices(n, 4, () => ({ ...simple(n), octave: n(3), step: 0, bend: n(3) ? 5 + n(7) : 0, byX: n(64), byY: n(64), store: n(4) ? 0 : 1 }))],
  ['echo programs that mix', (n) => echo(n, () => ({ ...mixing(n), xsel: 1, ysel: 1, zero: n(2), negb: n(2) }))],
  ['echo programs that keep numbers', (n) => echo(n, () => ({ ...keeping(n), negb: n(2) }))],
  ['echo programs with all registers', (n) => echo(n, () => ({ ...keeping(n), ysel: n(4), yrl: n(2), frcl: n(2), negb: n(2) }))],
  ['echo programs with the memory', (n) => echo(n, (_, i) => remembering(n, i))],
  ['echo programs with places that they compute', (n) => echo(n, (_, i) => ({ ...remembering(n, i), ysel: n(4), yrl: n(2), frcl: n(2), adrl: n(2), adreb: n(2) }))],
];
const LET_GO = 3;
const CASES = 6;
const caseOf = (unit: number, k: number): Case => KINDS[unit][1](sequence(1 + unit * CASES + k));

export const scsp: Comparison = {
  id: 'scsp-ymir',
  machine: 'scsp',
  unit: 'part of the chip',
  units: KINDS.map(([name]) => name),
  cases: CASES,
  files: ['machines/scsp/scsp.ugm'],
  orders(unit, k) {
    const { parts, ram } = caseOf(unit, k);
    return [1, REGISTERS + 0x400, 1, 0x20f, ...ram.flatMap(([at, v]) => [1, RAM + at, v.length, ...v]),
      ...parts.flatMap((p) => (p === 'play' ? [2, 2, 6] : [1, REGISTERS + p[0], p[1].length, ...p[1].map((x) => x & 0xffff)]))];
  },
  judged(answer, unit, k) {
    const out: number[] = [];
    let at = 0;
    for (const p of caseOf(unit, k).parts) {
      if (p !== 'play') continue;
      out.push(...answer.subarray(at + 1, at + 1 + answer[at]));
      at += 1 + answer[at];
    }
    return out.slice(FIRST, unit === LET_GO ? LAST_LET_GO : LAST);
  },
  runner(sources) {
    const design = elaborate(sources, 'scsp');
    return (unit, k) => {
      const m = wasm(design);
      const { parts, ram } = caseOf(unit, k);
      const memory = new Uint32Array(262144);
      for (const [at, v] of ram) memory.set(v, at / 2);
      m.writeMemory(m.memSlot('ram'), memory);
      const put = (at: number, value: number): void => {
        for (const [name, v] of [['go', 1], ['write', 1], ['at', at], ['lanes', 3], ['value', value & 0xffff]] as const) m.setInput(name, BigInt(v));
        m.run(1, [], () => false);
        m.setInput('go', 0n);
        m.setInput('write', 0n);
      };
      put(0x400, 0x20f);
      const out: number[] = [];
      for (const p of parts) {
        if (p !== 'play') { p[1].forEach((x, i) => put(p[0] + i * 2, x)); continue; }
        m.setInput('step', 1n);
        for (let i = 0; i < SAMPLES; i++) {
          m.settle();
          out.push(((m.signalNumber(m.signalSlot('left')) & 0xffff) * 65536) + (m.signalNumber(m.signalSlot('right')) & 0xffff));
          m.run(1, [], () => false);
        }
        m.setInput('step', 0n);
      }
      return out.slice(FIRST, unit === LET_GO ? LAST_LET_GO : LAST);
    };
  },
  saw: [
    'ebf85d05ff8f28e8', 'd534bb60a35e01e2', 'b4c8d85329e23f3c', '246680c855aac2e4', 'c0c20a9c6314c66a', '574259075ee28637',
    '89fa0c70cbf545ce', 'a7dddc02ca8e4d0e', 'f3bdb71932dbed3a', '6e9a7fa90d245519', '3c94cabc9cb6642c', '215ef2842f34415d',
    '85573011ddcb1bca', '9b4d8404440a6a7b',
  ],
};
export const scspYmir = checkOf(scsp);
