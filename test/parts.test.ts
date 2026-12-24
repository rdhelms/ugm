// Media that a machine reads in parts (src/ir.ts, Storage; src/content.ts): that every tier gives the machine the part
// that it asks for, however the host holds the content and however it runs the machine, and that everything that lives
// through a Session's past does too.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { elaborate, eventsOf, lastChange, partOf, Parts, recordingOf, replay, Rewind, runAhead, Session, sha256, Sha256, sha256In, type Content, type Design, type Medium, type Tier } from '../src/index.ts';
import { interpreter } from '../src/interpret.ts';
import { compiled } from '../src/compile.ts';
import { closures } from '../src/closure.ts';
import { wasm } from '../src/wasm.ts';
import { lockstep } from '../src/lockstep.ts';
import { Trace } from '../src/trace.ts';

const TIERS: [string, Tier][] = [['the interpreter', interpreter], ['the compiled tier', compiled], ['the closure tier', closures], ['the WebAssembly tier', wasm]];

// It asks for a part of `tape` at places that follow from what it has read, at times in ticks that follow each other and
// past the tape's end; and for a part of `wide`, whose elements are of 12 bits, in some of the same ticks.
const READER = `component reader {
  in key: u8;
  out loud: u1;
  out sample: u16;
  out shown: u1;
  mem picture: u24[4];
  mem part: u8[16];
  reg length: u20;
  mem wide_part: u12[3];
  reg wide_length: u8;
  reg sum: u32 = 1;
  reg n: u32;
  reg last: u32;
  wire place: u20;
  wire ask: u1;
  wire wide_place: u8;
  wire wide_ask: u1;
  comb {
    place = sum[23:4];
    ask = sum[31:29] < 3 && length != 0;
    wide_place = sum[15:8];
    wide_ask = sum[28:27] == 0;
    loud = n[2:0] == 0;
    sample = sum[15:0];
    shown = n[6:0] == 100;
  }
  tick {
    n = n + 1;
    last = zext(part[sum[3:0]], 32) + n;
    sum = (sum ^ (sum >> 15)) * 1664525 + zext(part[sum[3:0]], 32) + zext((n[0] ? wide_part[1] : wide_part[2]), 32) + zext(key, 32) + (length == 0 ? 7 : 1);
    picture[n[1:0]] = sum[23:0];
  }
  host video v(memory = picture, width = 2, height = 2, frame = shown);
  host audio a(samples = 1000, strobe = loud, channels = [sample]);
  host media tape(memory = part, length = length, at = place, fetch = ask, optional = 1, removable = 1);
  host media wide(memory = wide_part, length = wide_length, at = wide_place, fetch = wide_ask, optional = 1);
}`;
const reader = (): Design => elaborate([{ file: 'reader.ugm', text: READER }], 'reader');

const noise = (seed: number, count: number, most = 256): Uint8Array => {
  let x = seed;
  return Uint8Array.from({ length: count }, () => { x = (Math.imul(x, 1103515245) + 12345) >>> 0; return (x >>> 16) % most; });
};
// A content of 12-bit elements.
const noise12 = (seed: number, count: number): Uint8Array => noise(seed, 2 * count).map((x, i) => (i % 2 === 0 ? x : x & 15));

// The content as a host that does not hold it gives it, and how much of it was read.
function away(bytes: Uint8Array): Medium & { taken: number } {
  const m = { length: bytes.length, taken: 0, read: (at: number, count: number) => { m.taken += count; return bytes.slice(at, at + count); }, sha256: () => sha256In(m) };
  return m;
}

const TAPES = [noise(1, 700_000), noise(2, 0xfffff)];
const LOG = (hold: (b: Uint8Array) => Content) => [
  { tick: 0, kind: 'load' as const, name: 'tape', bytes: hold(TAPES[0]) },
  { tick: 0, kind: 'load' as const, name: 'wide', bytes: hold(noise12(3, 200)) },
  { tick: 1500, kind: 'input' as const, name: 'key', value: 77n },
  { tick: 2000, kind: 'load' as const, name: 'tape', bytes: hold(new Uint8Array(0)) },
  { tick: 2100, kind: 'load' as const, name: 'tape', bytes: hold(TAPES[1]) },
];

test('a machine reads a medium in parts as if it held all of it, on the interpreter', () => {
  const s = replay(reader(), LOG((b) => b), 0);
  assert.deepEqual(s.info.media.map(({ name, bytes, inParts }) => ({ name, bytes, inParts })), [{ name: 'tape', bytes: 0xfffff, inParts: true }, { name: 'wide', bytes: 510, inParts: true }]);
  assert.deepEqual(s.read('tape'), TAPES[0].slice(0, 16));
  let asked = 0;
  let past = 0;
  for (let i = 0; i < 1500; i++) {
    const before = s.read('tape');
    s.run(1);
    const at = Number(s.machine.signal('place'));
    if (s.machine.signal('ask') === 0n) { assert.deepEqual(s.read('tape'), before); continue; }
    asked++;
    if (at >= TAPES[0].length) past++;
    const want = new Uint8Array(16);
    want.set(TAPES[0].subarray(at, at + 16));
    assert.deepEqual(s.read('tape'), want);
  }
  assert.ok(asked > 300 && past > 50, `${asked} parts asked for, ${past} past the end`);
  assert.equal(s.size('tape'), TAPES[0].length);
  assert.throws(() => s.content('tape'), /in parts/);
  assert.throws(() => s.load('tape', new Uint8Array(2 ** 20)), /1048575 elements/);
});

test('every tier and every way of running gives the machine the same parts, from a content that the host does not hold', () => {
  const d = reader();
  const whole = replay(d, LOG((b) => b), 5000);
  for (const [name, tier] of TIERS) {
    assert.equal(lockstep(d, tier, LOG((b) => b), 5000, { every: 7 }), null, name);
    const media: { taken: number }[] = [];
    const s = replay(d, LOG((b) => { const m = away(b); media.push(m); return m; }), 5000, tier);
    assert.equal(s.hash(), whole.hash(), name);
    assert.ok(media[0].taken > 0 && media[0].taken < 100_000, `${media[0].taken} bytes were read of the tape`);
    // Frame by frame, in short runs and with a tap: the same frames, samples and ticks.
    const all = new Session(d, tier);
    const cut = new Session(d, tier);
    for (const x of [all, cut]) x.load('tape', TAPES[0]);
    const a = all.run(3000);
    const frames: number[] = [];
    const samples: number[] = [];
    let taps = 0;
    for (let k = 0; cut.tick < 3000; k++) {
      const out = cut.run(Math.min(3000 - cut.tick, 1 + (k * 37) % 300), { untilFrame: k % 2 === 0, ...(k % 3 === 0 ? { taps: { signals: ['shown', 'ask'], visit: () => { taps++; } } } : {}) });
      frames.push(...out.frames.map((f) => f.tick));
      samples.push(...out.audio[0].channels[0]);
    }
    assert.ok(taps > 0);
    assert.equal(cut.hash(), all.hash(), name);
    assert.deepEqual(frames, a.frames.map((f) => f.tick));
    assert.deepEqual(samples, [...a.audio[0].channels[0]]);
  }
});

test('a session goes back, runs ahead and starts from a state with the content that the machine had then', () => {
  const d = reader();
  for (const [name, tier] of TIERS) {
    const s = new Session(d, tier);
    const log = LOG((b) => away(b));
    const rewind = new Rewind(s, 2 ** 26);
    for (const e of log) {
      while (s.tick < e.tick) { s.run(Math.min(400, e.tick - s.tick)); rewind.capture(); }
      if (e.kind === 'load') s.load(e.name, e.bytes); else s.setInput(e.name, e.value);
    }
    s.run(1000);
    const ahead = s.hash();
    assert.equal(runAhead(rewind, 2, 1000).length, 1);
    assert.equal(s.hash(), ahead, name);
    // Back to the first tape, and on again without the second.
    rewind.seek(1900);
    assert.equal(s.hash(), replay(d, LOG((b) => b), 1900).hash(), name);
    assert.equal(s.contents().get('tape')!.length, TAPES[0].length);
    s.run(3000);
    const one = replay(d, LOG((b) => b).slice(0, 3), 4900);
    assert.equal(s.hash(), one.hash(), name);
    // Another Session goes on from the state, given the content, which its recording names.
    const { state } = one.snapshot();
    const next = new Session(d, tier);
    next.restore({ tick: 0, logLength: 0, state });
    assert.throws(() => next.hold('tape', TAPES[1]), /700000 bytes in this state/);
    next.hold('tape', away(TAPES[0]));
    next.hold('wide', noise12(3, 200));
    next.run(500);
    one.run(500);
    assert.equal(next.hash(), one.hash(), name);
    assert.deepEqual(recordingOf(next, { root: 'reader', sources: '' }, { tick: 0, hash: '' }).start.media, { tape: sha256(TAPES[0]), wide: sha256(noise12(3, 200)) });
  }
  const s = replay(d, LOG((b) => away(b)), 4000);
  const recording = recordingOf(s, { root: 'reader', sources: '' }, { tick: 0, hash: '' });
  const files = [...TAPES, noise12(3, 200)];
  assert.equal(replay(d, eventsOf(recording, (sha) => files.find((f) => sha256(f) === sha) ?? null), 4000).hash(), s.hash());
});

test('what changed a value is found across the parts that a machine reads', () => {
  const d = reader();
  const s = replay(d, LOG((b) => b).slice(0, 2), 0, wasm);
  const rewind = new Rewind(s, 2 ** 26);
  s.run(900);
  const from = new Session(d);
  for (const e of LOG((b) => b).slice(0, 2)) if (e.kind === 'load') from.load(e.name, e.bytes);
  const parts = new Parts(d);
  parts.contents = from.contents();
  const trace = new Trace(from.machine, parts);
  for (let i = 0; i < 900; i++) trace.step();
  const cell = { slot: s.machine.regSlot('sum'), index: -1 };
  assert.equal(BigInt(trace.at(cell).v), s.machine.reg('sum'));
  const change = lastChange(rewind, [{ slot: s.machine.regSlot('last'), index: -1 }], wasm)!;
  assert.equal(change.now[0], s.machine.reg('last'));
  assert.ok(change.writes[0].formula.some((p) => p.cell?.slot === s.machine.memSlot('part')), 'the value came from the part read');
});

test('the SHA-256 of a message in pieces is that of the whole', () => {
  const bytes = noise(9, 1000);
  for (const cut of [1, 7, 55, 63, 64, 65, 200, 1000]) {
    const h = new Sha256();
    for (let at = 0; at < bytes.length; at += cut) h.update(bytes.subarray(at, at + cut));
    assert.equal(h.digest(), sha256(bytes));
  }
  assert.equal(sha256(new Uint8Array(0)), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.deepEqual(partOf(bytes, 990, 20), bytes.slice(990));
});
