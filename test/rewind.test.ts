// Checks that a Rewind (src/rewind.ts) returns a Session to exactly the state, tick and log it had at a tick, on every
// tier, and that run-ahead leaves the Session's run as it would be without it; and reports what both cost on each
// console of test/consoles.ts.
//
// Generated descriptions (test/random.ts) stand for every Design: they use every construct of the language, memories
// wider than 32 bits among them, and log inputs as they run. The consoles stand for machines that people play, whose
// memories are large and whose pictures change.

import { test, measuredTest } from './part.ts';
import assert from 'node:assert/strict';
import { elaborate, replay, Rewind, runAhead, Session, type Design, type InputEvent, type Tier } from '../src/index.ts';
import { compiled } from '../src/compile.ts';
import { closures } from '../src/closure.ts';
import { prepareWasm, wasm, wasmSupport, wasmWithPaths } from '../src/wasm.ts';
import { WRITTEN_BLOCK } from '../src/executor.ts';
import { interpreter } from '../src/interpret.ts';
import { randomDescription, Random } from './random.ts';
import { machineDesign, root } from './load.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONSOLES } from './consoles.ts';

const TIERS: [string, Tier][] = [['reference', interpreter], ['compiled', compiled], ['closure', closures], ['wasm', wasm]];
const runs = (tier: Tier, d: Design): boolean => tier !== wasm || wasmSupport(d) === null;

// Runs the Session to `ticks`, making each event of `log` at its tick, and calls each(tick) after every `every` ticks
// and after each event.
function drive(s: Session, log: readonly InputEvent[], ticks: number, every: number, each: () => void): void {
  let next = 0;
  while (s.tick < ticks) {
    while (next < log.length && log[next].tick === s.tick) {
      const e = log[next++];
      if (e.kind === 'input') s.setInput(e.name, e.value);
      else s.load(e.name, e.bytes);
      each();
    }
    const until = Math.min(ticks, s.tick + every, next < log.length ? log[next].tick : ticks);
    s.run(until - s.tick);
    each();
  }
}

// A machine with a large memory: each step of its loop writes a value of two bytes at a place that a register gives, which
// for some steps is the last byte of a block (executor.ts, WRITTEN_BLOCK), and each tick writes a byte of its own.
const LARGE = `component large {
  in jump: u19;
  mem cells: u8[524288];
  reg at: u19;
  reg v: u16;
  tick {
    for k: u4 in 0..8 same_path(at[1:0]) {
      cells[at] = v[7:0];
      cells[at + 1] = v[15:8];
      v = v * 5 + 257;
      at = at + 4095 + zext(v[2:2], 19) * 2;
    }
    cells[jump] = cells[jump] + 1;
  }
}`;

test('the WebAssembly tier tells every block of a large memory that the machine or the host has written, and a rewind that compares only those returns to each state', () => {
  const d = elaborate([{ file: 'large.ugm', text: LARGE }], 'large');
  const m = wasmWithPaths(2)(d);
  const s = new Session(d, () => m);
  const cells = m.memSlot('cells');
  const size = d.mems[cells].size;
  const copy = (): Uint32Array => { const c = new Uint32Array(size); m.copyMemory(cells, c); return c; };
  const rewind = new Rewind(s, 1 << 30);
  const hashes = new Map([[0, s.hash()]]);
  let least = Infinity;
  for (let i = 0; i < 60; i++) {
    const before = copy();
    const mark = m.mark();
    s.setInput('jump', BigInt((i * 77_777) % size));
    if (i % 10 === 9) m.setMemValue(cells, i * 5000, 77n);
    s.run(1 + (i % 3));
    const after = copy();
    const changed = new Set<number>();
    for (let k = 0; k < size; k++) if (before[k] !== after[k]) changed.add(Math.floor(k / WRITTEN_BLOCK));
    const told = m.writtenSince(cells, mark)!;
    least = Math.min(least, told.length);
    for (const b of changed) assert.ok(told.includes(b), `block ${b} changed in run ${i} and was not told`);
    if (i % 10 !== 9) rewind.capture();
    hashes.set(s.tick, s.hash());
  }
  assert.ok(m.pathsMade > 0, 'no path was made');
  assert.ok(least < size / WRITTEN_BLOCK / 4, 'most blocks are told in every run');
  rewind.capture();
  assert.deepEqual(m.writtenSince(cells, m.mark()), []);
  for (const { tick } of [...rewind.kept].reverse()) {
    rewind.seek(tick);
    assert.equal(s.hash(), hashes.get(tick), `tick ${tick}`);
  }
});

for (const [name, tier] of TIERS) {
  test(`rewind on the ${name} tier: generated descriptions return to the state, tick and log of every tick sought, and run on as before`, async () => {
    let ran = 0;
    for (let seed = 1; seed <= 120; seed++) {
      const g = randomDescription(seed, seed % 3 === 1, seed % 3 === 2);
      const d = elaborate([{ file: 'random.ugm', text: g.text }], g.root);
      if (!runs(tier, d)) continue;
      if (tier === wasm) await prepareWasm(d);
      ran++;
      const r = new Random(seed);
      const s = new Session(d, tier);
      // A budget large enough for every capture, and captures joined now and then.
      const rewind = new Rewind(s, 1 << 30, seed % 4);
      const hashes = new Map<number, string>();
      hashes.set(0, s.hash());
      drive(s, g.log, g.ticks, 1 + (seed % 5), () => {
        if (!hashes.has(s.tick)) hashes.set(s.tick, s.hash());
        if (r.int(3) === 0) rewind.capture();
      });
      const end = { tick: s.tick, hash: s.hash(), log: [...s.log] };
      // Seek to ticks from the newest to the oldest; at each, the state is the one the run had there, and the log is the
      // events before it.
      const ticks = [...hashes.keys()].filter((t) => t >= rewind.earliest).sort((a, b) => b - a);
      for (const t of ticks.filter((_, i) => i % 3 === 0)) {
        rewind.seek(t);
        assert.equal(s.tick, t);
        assert.equal(s.hash(), replay(d, end.log.filter((e) => e.tick < t), t, tier).hash(), `seed ${seed}: the state at tick ${t}`);
        assert.deepEqual(s.log, end.log.filter((e) => e.tick < t), `seed ${seed}: the log at tick ${t}`);
      }
      // Running on with the same events reaches the same end.
      drive(s, end.log.filter((e) => e.tick >= s.tick), end.tick, 3, () => rewind.capture());
      assert.equal(s.hash(), end.hash, `seed ${seed}: the end state after rewinding and running on`);
      assert.deepEqual(s.log, end.log);
    }
    assert.ok(ran >= 60, `${ran} generated descriptions ran`);
  });
}

// A console's Session, its program loaded and started up.
function started(root: string, dir: string, tier: Tier, storage: string, program: Uint8Array, frame: number): Session {
  const s = new Session(machineDesign(root, dir), tier);
  s.load(storage, program);
  s.run(frame * 3);
  return s;
}

for (const [name, tier] of [['compiled', compiled], ['wasm', wasm]] as [string, Tier][]) {
  test(`rewind and run-ahead on the ${name} tier: on each console, seeking gives the state and frame the run had, and run-ahead leaves the run as it was`, async () => {
    for (const c of CONSOLES) {
      const d = machineDesign(c.root, c.dir);
      if (!runs(tier, d)) continue;
      if (tier === wasm) await prepareWasm(d);
      const storage = c.storage ?? 'cartridge';
      const pad = d.host.pads[0] ? d.signals[d.host.pads[0].input].path : null;
      const program = c.program();
      // The run without run-ahead: three frames, a pad pressed in the second.
      const plain = started(c.root, c.dir, tier, storage, program, c.frame);
      const shown: { tick: number; rgba: Uint8Array }[] = [];
      const hashes: string[] = [];
      for (let k = 0; k < 4; k++) {
        if (k === 1 && pad) plain.setInput(pad, 1n);
        const out = plain.run(2 * c.frame, { untilFrame: true });
        assert.equal(out.frames.length, 1, `${c.root}: a frame within two frame times`);
        shown.push({ tick: out.frames[0].tick, rgba: out.frames[0].rgba });
        hashes.push(plain.hash());
      }
      // The same run with run-ahead of one frame after each frame: its frames are those the plain run made one frame
      // later, while the pad holds, and its log and state are those of the plain run.
      const s = started(c.root, c.dir, tier, storage, program, c.frame);
      const rewind = new Rewind(s, 64 << 20, c.frame);
      for (let k = 0; k < 4; k++) {
        if (k === 1 && pad) s.setInput(pad, 1n);
        s.run(2 * c.frame, { untilFrame: true });
        assert.equal(s.hash(), hashes[k], `${c.root}: the state after frame ${k}, running ahead`);
        const ahead = runAhead(rewind, 1, 2 * c.frame);
        assert.equal(s.hash(), hashes[k], `${c.root}: run-ahead returns to the state it started from`);
        if (k >= 1 && k < 3) assert.deepEqual(ahead[0].rgba, shown[k + 1].rgba, `${c.root}: the frame run ahead from frame ${k} is frame ${k + 1}`);
      }
      assert.deepEqual(s.log, plain.log, `${c.root}: run-ahead logs nothing`);
      // Seeking to the tick after the second frame's tick, from the tick of that frame, makes that frame again.
      const frames = rewind.seek(shown[1].tick + 1, shown[1].tick);
      assert.deepEqual(frames.at(-1)!.rgba, shown[1].rgba, `${c.root}: the frame sought`);
      assert.equal(s.hash(), hashes[1], `${c.root}: the state after the frame sought`);
    }
  });
}

test('a rewind returns a medium loaded while it runs to the content it had before', () => {
  const d = machineDesign('square', 'square');
  for (const tier of [interpreter, compiled]) {
    const s = new Session(d, tier);
    const cartridge = new Uint8Array(readFileSync(join(root, 'machines/square/cartridge.bin')));
    s.load('cartridge', cartridge);
    const rewind = new Rewind(s, 1 << 30);
    s.setInput('buttons', 0b01000n);
    s.run(3 * 3072);
    rewind.capture();
    s.run(1000);
    const before = s.hash();
    const at = s.tick;
    s.load('cartridge', cartridge.map((b, i) => (i % 7 === 0 ? b ^ 1 : b)));
    s.run(4 * 3072);
    rewind.capture();
    s.run(500);
    assert.notEqual(s.hash(), before);
    rewind.seek(at);
    assert.equal(s.hash(), before, 'the state just before the load');
    assert.deepEqual(s.read('cartridge'), cartridge);
  }
});

test('a rewind keeps its differences within its budget by dropping the oldest captures', () => {
  const d = machineDesign('nes', 'nes');
  const s = started('nes', 'nes', compiled, 'cartridge', CONSOLES[0].program(), CONSOLES[0].frame);
  const rewind = new Rewind(s, 1 << 30);
  const first = rewind.earliest;
  for (let k = 0; k < 6; k++) {
    if (k === 2) s.setInput('pad1', 0b1000_0000n);
    s.run(CONSOLES[0].frame);
    rewind.capture();
  }
  // Half the bytes that six captures keep: the oldest captures drop as the next is made.
  const budget = Math.floor(rewind.bytes / 2);
  rewind.budget = budget;
  for (let k = 0; k < 6; k++) {
    s.run(CONSOLES[0].frame);
    rewind.capture();
    assert.ok(rewind.bytes <= budget, `${rewind.bytes} bytes kept`);
  }
  assert.ok(rewind.earliest > first, 'the oldest captures were dropped');
  assert.ok(rewind.count >= 2, 'captures within the budget are kept');
  assert.throws(() => rewind.seek(first), /cannot go to tick/);
  assert.equal(d.root, s.design.root);
});

// What rewind and run-ahead cost on each console, on the WebAssembly tier (the compiled tier where the WebAssembly tier
// does not run it): the bytes of its state that a rewind holds whole; how long a capture takes; how many bytes of
// differences a second of its run keeps, with a capture each sixth of a second; how long stepping back one frame takes,
// without the frames that the step before made; and how long a frame takes to run, alone and with one frame of run-ahead.
for (const c of CONSOLES) {
  measuredTest(`what rewind and run-ahead cost on ${c.root}`, async (t) => {
    const d = machineDesign(c.root, c.dir);
    const tier = wasmSupport(d) === null ? wasm : compiled;
    if (tier === wasm) await prepareWasm(d);
    const s = started(c.root, c.dir, tier, c.storage ?? 'cartridge', c.program(), c.frame);
    const second = Math.round(Number(d.host.clock!.num) / Number(d.host.clock!.den));
    const rewind = new Rewind(s, 1 << 30, Math.floor(second / 6));
    const frame = () => s.run(2 * c.frame, { untilFrame: true }).frames[0].tick;
    let captureMs = 0;
    const ticks: number[] = [];
    for (let k = 0; k < 12; k++) {
      const end = s.tick + Math.floor(second / 6);
      while (s.tick < end) ticks.push(frame());
      rewind.capture();
      captureMs += rewind.lastCaptureMs;
    }
    const perSecond = rewind.bytes / ((12 * Math.floor(second / 6)) / second);
    const b0 = performance.now();
    for (let k = 2; k <= 11; k++) rewind.seek(ticks[ticks.length - k] + 1, ticks[ticks.length - k]);
    const backMs = (performance.now() - b0) / 10;
    const f0 = performance.now();
    for (let k = 0; k < 10; k++) frame();
    const frameMs = (performance.now() - f0) / 10;
    const a0 = performance.now();
    for (let k = 0; k < 10; k++) {
      frame();
      runAhead(rewind, 1, 2 * c.frame);
    }
    const aheadMs = (performance.now() - a0) / 10;
    t.diagnostic(`${c.root} (${tier === wasm ? 'WebAssembly' : 'compiled'}): state ${(rewind.shadowBytes / 1024).toFixed(0)} KiB; a capture ${(captureMs / 12).toFixed(2)} ms; ${(perSecond / 1024).toFixed(0)} KiB of differences a second, so 64 MiB keeps ${((64 << 20) / perSecond / 60).toFixed(1)} minutes; a step back ${backMs.toFixed(1)} ms; a frame ${frameMs.toFixed(1)} ms, ${aheadMs.toFixed(1)} ms with one frame of run-ahead`);
  });
}
