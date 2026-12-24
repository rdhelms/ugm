// The cassette player (machines/tape-deck), on the WebAssembly tier (src/wasm.ts), against what the "TZX specification", revision
// 1.20, says that each kind of block sounds like. The corpus is UGM's own: images made here, and for each the pulses that
// the specification gives it, written out by the case, not by a reader of images. A pulse is a level and how many T-states
// (1 / 3 500 000 s) it lasts; two of one level, one after the other, are one. An item is one case: the player must give each pulse at
// the T-state it begins, or, at another clock than 3.5 MHz, at the tick in which it begins.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';

const FILES = ['machines/tape-deck/tape-deck.ugm'];
// The player, and a signal that is 1 in each tick whose level is another than that of the tick before.
const BOARD = `component board(CLOCK: u32 = 3500000, PRESSED: u1 = 0, MODE_48: u1 = 0) {
  in play: u1;
  in motor: u1;
  inst deck: tape_deck(CLOCK = CLOCK, PRESSED = PRESSED, MODE_48 = MODE_48);
  reg last: u2 = 2;
  wire changes: u1;
  host clock main(ticks = CLOCK);
  comb {
    deck.play = play;
    deck.motor = motor;
    changes = last != zext(deck.signal, 2);
  }
  tick {
    last = zext(deck.signal, 2);
  }
}`;
const SECOND = 3500000;

const w = (n: number, bytes = 2): number[] => Array.from({ length: bytes }, (_, k) => Math.floor(n / 2 ** (8 * k)) & 0xff);
const text = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));
const tzx = (...blocks: number[][]): Uint8Array => Uint8Array.from([...text('ZXTape!'), 0x1a, 1, 20, ...blocks.flat()]);

// The pulses expected: `level` is the one that the next pulse has.
class Sound {
  readonly pulses: [number, number][] = [];
  level = 0;
  hold(level: number, time: number): this {
    const last = this.pulses.at(-1);
    if (last && last[0] === level) last[1] += time;
    else if (time > 0) this.pulses.push([level, time]);
    return this;
  }
  pulse(...times: number[]): this {
    for (const t of times) {
      this.hold(this.level, t);
      this.level ^= 1;
    }
    return this;
  }
  tone(count: number, time: number): this { return this.pulse(...Array<number>(count).fill(time)); }
  bits(bytes: number[], zero: number, one: number, used = 8): this {
    bytes.forEach((b, k) => {
      for (let i = 7; i >= (k === bytes.length - 1 ? 8 - used : 0); i--) this.pulse(...((b >> i) & 1 ? [one, one] : [zero, zero]));
    });
    return this;
  }
  pause(milliseconds: number): this {
    if (milliseconds === 0) return this;
    this.hold(this.level, 3500).hold(0, (milliseconds - 1) * 3500);
    this.level = 0;
    return this;
  }
  standard(bytes: number[], milliseconds: number): this {
    return this.tone(bytes[0] < 128 ? 8063 : 3223, 2168).pulse(667, 735).bits(bytes, 855, 1710).pause(milliseconds);
  }
}

const standard = (bytes: number[], pause: number): number[] => [0x10, ...w(pause), ...w(bytes.length), ...bytes];
const tone = (time: number, count: number): number[] => [0x12, ...w(time), ...w(count)];
const HEAD = [0x00, 0x03, 0x55, 0xaa, 0xf0, 0x81];
const DATA = [0xff, 0x01, 0x80, 0x7e];

// `events`: at a T-state, the key `play` pressed, or the motor off (0) or on (1).
type Case = { image: Uint8Array; sound: Sound; root?: string; clock?: number; events?: [number, 'play' | 0 | 1][]; motor?: 0 | 1; unpressed?: boolean };
const CASES: [string, () => Case][] = [
  ['a TAP image of two blocks', () => ({ image: Uint8Array.from([...w(HEAD.length), ...HEAD, ...w(DATA.length), ...DATA]), sound: new Sound().standard(HEAD, 1000).standard(DATA, 1000) })],
  ['a TAP image that a length of 0 ends', () => ({ image: Uint8Array.from([...w(DATA.length), ...DATA, 0, 0, 1, 0, 0]), sound: new Sound().standard(DATA, 1000) })],
  ['0x10, standard speed data, with a pause of 7 ms and with none', () => ({ image: tzx(standard(HEAD, 7), standard(DATA, 0), standard(DATA, 1)), sound: new Sound().standard(HEAD, 7).standard(DATA, 0).standard(DATA, 1) })],
  ['0x11, turbo speed data, of which the last byte has 3 bits', () => ({
    image: tzx([0x11, ...w(1500), ...w(400), ...w(450), ...w(300), ...w(611), ...w(77), 3, ...w(5), ...w(DATA.length, 3), ...DATA], [0x11, ...w(1500), ...w(400), ...w(450), ...w(300), ...w(611), ...w(0), 8, ...w(0), ...w(300, 3), ...Array(300).fill(0x5a)]),
    sound: new Sound().tone(77, 1500).pulse(400, 450).bits(DATA, 300, 611, 3).pause(5).pulse(400, 450).bits(Array(300).fill(0x5a), 300, 611),
  })],
  ['0x12, a tone, 0x13, pulses, and 0x14, data, one after the other without a gap', () => ({
    image: tzx(tone(1000, 5), [0x13, 4, ...w(100), ...w(2000), ...w(333), ...w(65535)], [0x14, ...w(500), ...w(1000), 6, ...w(0), ...w(DATA.length, 3), ...DATA], tone(700, 2)),
    sound: new Sound().tone(5, 1000).pulse(100, 2000, 333, 65535).bits(DATA, 500, 1000, 6).tone(2, 700),
  })],
  ['0x15, recorded bits', () => {
    const sound = new Sound().tone(3, 900);
    const bits = [0xf0, 0xcc, 0xa8].flatMap((b, k) => Array.from({ length: k === 2 ? 5 : 8 }, (_, i) => (b >> (7 - i)) & 1));
    bits.forEach((b) => sound.hold(b, 79));
    sound.level = bits.at(-1)!;
    return { image: tzx(tone(900, 3), [0x15, ...w(79), ...w(3), 5, ...w(3, 3), 0xf0, 0xcc, 0xa8], tone(600, 2)), sound: sound.pause(3).tone(2, 600) };
  }],
  ['0x20, a pause', () => ({ image: tzx(tone(800, 3), [0x20, ...w(20)], tone(800, 2)), sound: new Sound().tone(3, 800).pause(20).tone(2, 800) })],
  ['0x20 of no time, which stops the tape until the key is pressed', () => {
    const sound = new Sound().tone(3, 800);
    return { image: tzx(tone(800, 3), [0x20, 0, 0], tone(700, 2)), unpressed: true, events: [[20000, 'play']], sound: sound.hold(1, 20000 - 2400).pulse(700).pulse(700) };
  }],
  ['0x23, jumps on and back', () => ({ image: tzx([0x23, ...w(3)], tone(300, 2), [0x23, ...w(3)], tone(400, 2), [0x23, ...w(0x10000 - 3)], tone(500, 2)), sound: new Sound().tone(2, 400).tone(2, 300).tone(2, 500) })],
  ['0x24 and 0x25, a loop', () => ({ image: tzx([0x24, ...w(3)], tone(300, 2), tone(500, 1), [0x25], tone(700, 1)), sound: new Sound().tone(2, 300).tone(1, 500).tone(2, 300).tone(1, 500).tone(2, 300).tone(1, 500).tone(1, 700) })],
  ['0x26 and 0x27, a sequence of calls', () => ({ image: tzx([0x26, ...w(2), ...w(2), ...w(4)], [0x23, ...w(5)], tone(300, 2), [0x27], tone(500, 2), [0x27], tone(700, 2)), sound: new Sound().tone(2, 300).tone(2, 500).tone(2, 700) })],
  ['0x2A, which stops the tape on the 48K Spectrum alone', () => ({ image: tzx(tone(800, 2), [0x2a, 0, 0, 0, 0], tone(700, 2)), sound: new Sound().tone(2, 800).tone(2, 700) })],
  ['0x2A on the 48K Spectrum', () => ({ image: tzx(tone(800, 2), [0x2a, 0, 0, 0, 0], tone(700, 2)), root: 'board(MODE_48 = 1)', sound: new Sound().tone(2, 800) })],
  ['0x2B, the level of the signal', () => {
    const sound = new Sound();
    sound.level = 1;
    return { image: tzx([0x2b, ...w(1, 4), 1], tone(800, 2), [0x2b, ...w(1, 4), 0], tone(700, 1)), sound: Object.assign(sound.tone(2, 800), { level: 0 }).tone(1, 700) };
  }],
  ['the kinds without a sound are passed over', () => ({
    image: tzx([0x21, 3, ...text('abc')], tone(800, 1), [0x22], [0x28, ...w(6), 1, 1, 0, 2, 65, 66], [0x30, 2, 65, 66], tone(800, 1), [0x31, 5, 1, 65], [0x32, ...w(3), 1, 0, 0], [0x33, 2, 1, 2, 3, 4, 5, 6], tone(800, 1),
      [0x35, ...Array(16).fill(65), ...w(2, 4), 9, 9], [0x5a, ...Array(9).fill(0x20)], [0x18, ...w(11, 4), ...Array(11).fill(1)], [0x77, ...w(4, 4), 1, 2, 3, 4], tone(800, 1)),
    sound: new Sound().tone(4, 800),
  })],
  ['the key stops the tape and starts it again', () => {
    const sound = new Sound();
    return { image: tzx(tone(1000, 4)), unpressed: true, events: [[1500, 'play'], [9500, 'play']], sound: sound.pulse(1000).hold(1, 9000).tone(0, 0).hold(0, 1000).hold(1, 1000) };
  }],
  ['the tape moves while the motor does', () => {
    const sound = new Sound().pulse(1000);
    return { image: tzx(tone(1000, 4)), events: [[1500, 0], [9500, 1]], sound: sound.hold(1, 9000).hold(0, 1000).hold(1, 1000) };
  }],
  ['with its key down, the motor starts the tape, also after the image has stopped it', () => {
    const sound = new Sound().hold(0, 5000).pulse(1000, 1000, 1000).hold(1, 12000).pulse();
    sound.level = 1;
    return { image: tzx(tone(1000, 3), [0x20, 0, 0], tone(700, 2)), root: 'board(PRESSED = 1)', motor: 0, unpressed: true, events: [[5000, 1], [15000, 0], [20000, 1]], sound: sound.pulse(700, 700) };
  }],
  ['at the end of the tape the key starts it again', () => {
    const sound = new Sound().tone(3, 1000).hold(0, 20000 - 3000);
    sound.level = 0;
    return { image: tzx(tone(1000, 3)), events: [[20000, 'play']], sound: sound.tone(3, 1000) };
  }],
  ...[4000000, 3546900, 2000000].map((clock): [string, () => Case] => [`at a clock of ${clock} Hz`, () => ({
    image: tzx(standard(HEAD, 100), tone(1111, 33), standard(DATA, 0), tone(900, 1)), root: `board(CLOCK = ${clock})`, clock, sound: new Sound().standard(HEAD, 100).tone(33, 1111).standard(DATA, 0).tone(1, 900),
  })]),
];

export const tapeDeckPulses: Check = {
  id: 'tape-deck-pulses',
  machine: 'tape-deck',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = [...await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), { file: 'board.ugm', text: BOARD }];
    const items = CASES.map(([id, make]): ItemResult => {
      const { image, sound, root = 'board', clock = SECOND, events = [], motor = 1, unpressed = false } = make();
      const s = new Session(elaborate(sources, root), wasm);
      const m = s.machine;
      m.writeMemory(m.memSlot('deck.tape'), Uint32Array.from(image));
      m.setReg('deck.size', BigInt(image.length));
      s.setInput('motor', BigInt(motor));
      const got: [number, number][] = [];
      let t = -1;
      const run = (ticks: number): void => {
        if (ticks > 0) s.run(ticks, { taps: { signals: ['changes'], visit: (n) => { got.push([n - 1, Number(m.signal('deck.signal'))]); } } });
        t += ticks;
      };
      const press = (): void => {
        s.setInput('play', 1n);
        run(1);
        s.setInput('play', 0n);
      };
      // The first tick sees the cassette, and the key.
      if (unpressed && root.includes('PRESSED')) run(1);
      else press();
      for (const [at, event] of events) {
        run(at - t);
        if (event === 'play') press();
        else s.setInput('motor', BigInt(event));
      }
      const total = sound.pulses.reduce((n, [, time]) => n + time, 0);
      run(Math.ceil(total * (clock / SECOND)) + 3000 - t);
      // The ticks in which each pulse must begin.
      const want: [number, number][] = [];
      let begins = 0;
      for (const [level, time] of sound.pulses) {
        want.push([begins * (clock / SECOND), level]);
        begins += time;
      }
      const failures: string[] = [];
      while (got.length > 1 && got[1][0] < 10) got.shift(); // the level before the tape's
      const n = want.findIndex(([time, level], k) => !got[k] || got[k][1] !== level || (k > 0 && Math.abs(got[k][0] - time) >= 2));
      if (n >= 0) failures.push(`pulse ${n} begins at ${got[n]} and not ${want[n]}; the pulses before it at ${got.slice(Math.max(0, n - 3), n).join(' ')}`);
      if (got.length > want.length + 1) failures.push(`${got.length} pulses, not ${want.length}`);
      return { id, passed: failures.length === 0 ? 1 : 0, total: 1, failures };
    });
    return { check: this.id, unit: 'case', items };
  },
};
