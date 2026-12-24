// The player of the cassettes of Acorn's computers (machines/tape-deck, uef_deck), on the WebAssembly tier (src/wasm.ts), against
// what the "UEF Chunk Specifications", version 0.10, say that each kind of chunk sounds like. The corpus is UGM's own: images made
// here, and for each the levels of the signal, written out by the case in steps of 1/4800 s: a wave of 2400 Hz is 2 of them and one of
// 1200 Hz 4. An item is one case: the player must change its signal within 4 ticks of the times that the case gives, and at no other.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';

const FILE = 'machines/tape-deck/tape-deck.ugm';
// The player, a signal that is 1 in each tick whose level is another than that of the tick before, and the bytes that its port gives.
const BOARD = `component board(CLOCK: u32 = 2000000, PRESSED: u1 = 1) {
  in play: u1;
  in motor: u1;
  in first: u1;
  in next: u1;
  in here: u1;
  inst deck: uef_deck(CLOCK = CLOCK, PRESSED = PRESSED);
  reg last: u1;
  wire changes: u1;
  host clock main(ticks = CLOCK);
  comb {
    deck.play = play;
    deck.motor = motor;
    deck.first = first;
    deck.next = next;
    deck.here = here;
    changes = last != deck.signal;
  }
  tick {
    last = deck.signal;
  }
}`;

const word = (v: number): number[] => [v & 0xff, v >> 8];
const chunk = (kind: number, data: number[]): number[] => [...word(kind), ...word(data.length), 0, 0, ...data];
const uef = (...chunks: number[][]): Uint8Array => Uint8Array.from([...'UEF File!'].map((c) => c.charCodeAt(0)).concat([0, 10, 0], chunks.flat()));

// Levels, a character for each step.
const tone = (waves: number): string => '01'.repeat(waves);
const HELD = '1'.repeat(40);
const quiet = (steps: number): string => '0'.repeat(steps);
const bits = (list: string): string => [...list].map((b) => (b === '1' ? '0101' : '0011')).join('');
const lowFirst = (byte: number, count = 8): string => Array.from({ length: count }, (_, k) => (byte >> k) & 1).join('');
const byte = (b: number): string => bits(`0${lowFirst(b)}1`);

type Event = [number, 'play' | 'motor off' | 'motor on'];
type Case = { image: Uint8Array; sound: string; clock?: number; unpressed?: boolean; events?: Event[] };
const CASES: Record<string, Case> = {
  'bytes, each between a bit 0 and a bit 1, the lowest bit first': { image: uef(chunk(0x0100, [0x2a, 0x00, 0xff, 0x81])), sound: [0x2a, 0x00, 0xff, 0x81].map(byte).join('') },
  'a tone, bytes and a tone': { image: uef(chunk(0x0110, word(300)), chunk(0x0100, [0x5c]), chunk(0x0110, word(7))), sound: tone(300) + byte(0x5c) + tone(7) },
  'a tone with a byte of its own in it': { image: uef(chunk(0x0111, [...word(20), ...word(30)])), sound: tone(20) + byte(0xaa) + tone(30) },
  'bits as they are, but for some of the last byte': { image: uef(chunk(0x0102, [3, 0b10110010, 0b11101])), sound: bits(lowFirst(0b10110010) + lowFirst(0b11101, 5)) },
  'bytes of 7 bits with an even parity and one bit 1 after them': { image: uef(chunk(0x0104, [7, 69, 1, 0x43, 0x41])), sound: bits(`0${lowFirst(0x43, 7)}11` + `0${lowFirst(0x41, 7)}01`) },
  'bytes of 8 bits with an odd parity and two bits 1 after them': { image: uef(chunk(0x0104, [8, 79, 2, 0x43, 0xc3])), sound: bits(`0${lowFirst(0x43)}011` + `0${lowFirst(0xc3)}111`) },
  'bytes of 8 bits without a parity and two bits 1 after them': { image: uef(chunk(0x0104, [8, 78, 2, 0x43])), sound: bits(`0${lowFirst(0x43)}11`) },
  'silence in waves, and in seconds': { image: uef(chunk(0x0110, word(2)), chunk(0x0112, word(50)), chunk(0x0110, word(3)), chunk(0x0116, [0, 0, 0x80, 0x3d]), chunk(0x0110, word(4)), chunk(0x0116, [0, 0, 0xc0, 0x3f]), chunk(0x0110, word(1))), sound: tone(2) + quiet(100) + tone(3) + quiet(300) + tone(4) + quiet(7200) + tone(1) },
  'chunks of other kinds, empty ones and one cut off make no sound': { image: Uint8Array.from([...uef(chunk(0x0000, [65, 66, 0]), chunk(0x0110, word(4)), chunk(0x0113, [0, 0, 0x96, 0x44]), chunk(0x0100, []), chunk(0x0117, word(300)), chunk(0x0110, word(5))), 0, 1, 9, 0]), sound: tone(9) },
  'the motor stops the tape where it is': { image: uef(chunk(0x0110, word(60))), sound: tone(10) + HELD + tone(50), events: [[20.5, 'motor off'], [60.5, 'motor on']] },
  'the key stops the tape and starts it': { image: uef(chunk(0x0110, word(60))), sound: tone(10) + HELD + tone(50), events: [[20.5, 'play'], [60.5, 'play']] },
  'at the end the key starts the tape again': { image: uef(chunk(0x0110, word(3))), sound: tone(3) + quiet(14) + tone(3), events: [[20, 'play']] },
  'a player whose key is not down waits for it': { image: uef(chunk(0x0110, word(3))), sound: quiet(20) + tone(3), unpressed: true, events: [[20, 'play']] },
  'at a clock of 3.5 MHz': { image: uef(chunk(0x0110, word(30)), chunk(0x0100, [0x99])), sound: tone(30) + byte(0x99), clock: 3500000 },
};

export const tapeDeckUef: Check = {
  id: 'tape-deck-uef',
  machine: 'tape-deck',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = [{ file: FILE, text: await env.text(FILE) }, { file: 'board.ugm', text: BOARD }];
    const start = (image: Uint8Array, clock = 2000000, unpressed = false): Session => {
      const s = new Session(elaborate(sources, `board(CLOCK = ${clock}, PRESSED = ${unpressed ? 0 : 1})`), wasm);
      s.machine.writeMemory(s.machine.memSlot('deck.tape'), Uint32Array.from(image));
      s.machine.setReg('deck.size', BigInt(image.length));
      return s;
    };
    const items = Object.entries(CASES).map(([id, { image, sound, clock = 2000000, unpressed = false, events = [] }]): ItemResult => {
      const s = start(image, clock, unpressed);
      s.setInput('motor', 1n);
      const step = clock / 4800;
      const got: number[] = [];
      let now = 0;
      const run = (to: number): void => {
        if (to > now) s.run(to - now, { taps: { signals: ['changes'], visit: (n) => { got.push(n - 1); } } });
        now = Math.max(now, to);
      };
      run(2);
      for (const [at, event] of events) {
        run(Math.round(at * step));
        if (event === 'play') {
          s.setInput('play', 1n);
          run(now + 1);
          s.setInput('play', 0n);
        } else s.setInput('motor', event === 'motor on' ? 1n : 0n);
      }
      run(Math.ceil((sound.length + 20) * step));
      const want = [...`${sound}0`].flatMap((level, k) => (level !== (k === 0 ? '0' : sound[k - 1]) ? [k * step] : []));
      // The first step sounds one step after the tape starts.
      const failures: string[] = [];
      const n = want.findIndex((t, k) => got[k] === undefined || Math.abs(got[k] - step - t) > 4);
      if (n >= 0) failures.push(`change ${n} is at ${got[n]} and not ${want[n] + step}; those before it at ${got.slice(Math.max(0, n - 3), n).join(' ')}`);
      if (got.length !== want.length) failures.push(`${got.length} changes, not ${want.length}`);
      return { id, passed: failures.length === 0 ? 1 : 0, total: 1, failures };
    });
    // The port that gives the image's bytes.
    const s = start(uef(chunk(0x0110, word(3000)), chunk(0x0110, word(3000)), chunk(0x0112, word(4)), chunk(0x0100, [0])));
    s.setInput('motor', 1n);
    s.run(3);
    const failures: string[] = [];
    const press = (name: string): void => {
      s.setInput(name, 1n);
      s.run(1);
      s.setInput(name, 0n);
    };
    const port = (): number[] => {
      s.machine.settle();
      return [Number(s.machine.signal('deck.byte')), Number(s.machine.signal('deck.more'))];
    };
    const seen: number[][] = [];
    for (let k = 0; k < 28; k++) {
      seen.push(port());
      press('next');
    }
    if (String(seen.slice(0, 14).map((p) => p[0])) !== String([...'UEF File!'].map((c) => c.charCodeAt(0)).concat([0, 10, 0, 0x10, 1]))) failures.push(`the bytes ${seen.slice(0, 14).map((p) => p[0])}`);
    press('here');
    const at = Number(s.machine.reg('deck.chunk'));
    if (at !== 36) failures.push(`after the chunk that sounds comes the one at ${at}, not 36`);
    s.run(2000);
    const levels = new Set<number>();
    for (let k = 0; k < 10; k++) {
      s.run(100);
      s.machine.settle();
      levels.add(Number(s.machine.signal('deck.signal')));
    }
    if (levels.size !== 1) failures.push('the tape does not go on where the port has read to');
    for (let k = 0; k < 100; k++) press('next');
    if (port()[1] !== 0) failures.push('the image does not end');
    press('first');
    if (String(port()) !== '85,1') failures.push(`the first byte again is ${port()}`);
    items.push({ id: 'the port gives the image byte by byte, and takes the tape to where it is', passed: failures.length === 0 ? 1 : 0, total: 1, failures });
    return { check: this.id, unit: 'case', items };
  },
};
