// Checks of the 2A03's audio processing unit (machines/nes/apu.ugm) and of the 2A03's DMA unit and $4015 read
// (machines/nes/rp2a03.ugm). Every expected value here is written from the NESdev wiki pages "APU", "APU Frame
// Counter", "APU Length Counter", "APU Envelope", "APU Sweep", "APU Pulse", "APU Triangle", "APU Noise", "APU DMC",
// "APU Mixer" and "DMA", and from AccuracyCoin's descriptions of its APU tests (MIT licence); none is recorded from
// hardware.
//
// Most checks drive the apu component directly through a bench (one tick per CPU cycle), on the reference
// interpreter. The checks through the whole NES run this project's test programs (assembled at test time into
// NROM images) on the compiled tier, except one, which runs on the reference interpreter.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { Machine, Session, elaborate, interpreter, type Executor, type Tier } from '../src/index.ts';
import { compiled } from '../src/compile.ts';
import { design, sources } from './load.ts';
import { nrom } from './nes-programs.ts';

const BENCH = `
component apu_bench {
  in res: u1;
  in register: u5;
  in reg_din: u8;
  in reg_write: u1;
  in reg_read: u1;
  in dmc_data: u8;
  in dmc_done: u1;
  out put: u1;
  out status: u8;
  out irq: u1;
  out dmc_request: u1;
  out dmc_addr: u16;
  out audio: u16;
  inst sound: apu;
  reg parity: u1;
  comb {
    put = parity;
    sound.clock_enable = 1;
    sound.res = res;
    sound.put = parity;
    sound.register = register;
    sound.reg_din = reg_din;
    sound.reg_write = reg_write;
    sound.reg_read = reg_read;
    sound.dmc_data = dmc_data;
    sound.dmc_done = dmc_done;
    status = sound.status;
    irq = sound.irq;
    dmc_request = sound.dmc_request;
    dmc_addr = sound.dmc_addr;
    audio = sound.audio;
  }
  tick {
    parity = !parity;
  }
}`;

const APU_BENCH = elaborate([...sources('machines/nes'), { file: 'apu_bench.ugm', text: BENCH }], 'apu_bench');

// The documented mixer: 65535 * (pulse_out + tnd_out).
function mixer(pulse1: number, pulse2: number, triangle: number, noise: number, dmc: number): number {
  const p = pulse1 + pulse2;
  const pulseOut = p === 0 ? 0 : 95.88 / (8128 / p + 100);
  const x = triangle / 8227 + noise / 12241 + dmc / 22638;
  const tndOut = x === 0 ? 0 : 159.79 / (1 / x + 100);
  return 65535 * (pulseOut + tndOut);
}

function assertMixed(audio: number, expected: number, what: string): void {
  assert.ok(audio <= expected && audio > expected - 1, `${what}: audio ${audio}, formula ${expected.toFixed(3)}`);
}

type Cycle = { n: number; put: number; status: number; irq: number; request: number; addr: number; audio: number };

// One tick of the bench is one CPU cycle. The bench answers the DMC's requests as the DMA unit does: the request's
// first cycle is the halt cycle, a dummy cycle follows, and the byte is read in the next get cycle after that.
class ApuBench {
  readonly m: Executor = new Machine(APU_BENCH);
  n = 0; // cycles run
  memory: (addr: number) => number = () => 0;
  readonly fetches: { request: number; put: number; done: number; addr: number }[] = [];
  private dma: { request: number; put: number; earliest: number } | null = null;

  constructor() {
    this.m.setInput('res', 1n);
    this.run(8);
    this.m.setInput('res', 0n);
  }

  cycle(inputs: { register?: number; din?: number; write?: boolean; read?: boolean } = {}): Cycle {
    const m = this.m;
    m.setInput('register', BigInt(inputs.register ?? 0));
    m.setInput('reg_din', BigInt(inputs.din ?? 0));
    m.setInput('reg_write', inputs.write ? 1n : 0n);
    m.setInput('reg_read', inputs.read ? 1n : 0n);
    m.setInput('dmc_done', 0n);
    m.settle();
    const sig = (name: string) => Number(m.signal(name));
    const c: Cycle = { n: this.n, put: sig('put'), status: sig('status'), irq: sig('irq'), request: sig('dmc_request'), addr: sig('dmc_addr'), audio: sig('audio') };
    if (this.dma === null && c.request === 1) this.dma = { request: this.n, put: c.put, earliest: this.n + 2 };
    if (this.dma !== null && this.n >= this.dma.earliest && c.put === 0) {
      m.setInput('dmc_data', BigInt(this.memory(c.addr)));
      m.setInput('dmc_done', 1n);
      m.settle();
      this.fetches.push({ request: this.dma.request, put: this.dma.put, done: this.n, addr: c.addr });
      this.dma = null;
    }
    m.clock();
    this.n++;
    return c;
  }

  // Writes $4000 + register in one cycle and returns that cycle.
  write(register: number, value: number): Cycle {
    return this.cycle({ register, din: value, write: true });
  }

  read(): Cycle {
    return this.cycle({ register: 0x15, read: true });
  }

  run(cycles: number): Cycle[] {
    const out: Cycle[] = [];
    for (let i = 0; i < cycles; i++) out.push(this.cycle());
    return out;
  }

  // Runs until cycle n (exclusive).
  until(n: number): Cycle[] {
    return this.run(n - this.n);
  }

  // Writes $4017 and returns the cycle S in which the frame counter's sequence restarts: 3 CPU cycles after a write
  // in a put cycle, 4 after one in a get cycle. A read of $4015 in cycle S + n sees what the sequence did at its
  // step n.
  frameCounter(value: number): number {
    const w = this.write(0x17, value);
    return w.n + (w.put === 1 ? 3 : 4);
  }
}

const flag = (c: Cycle) => (c.status >> 6) & 1;

test('frame counter, 4-step mode: the interrupt flag at cycles 29828..29830, IRQ, and a read clearing it at the end of a put cycle', () => {
  const b = new ApuBench();
  const s = b.frameCounter(0x00);
  assert.equal(b.until(s + 29828).some((c) => c.irq === 1 || flag(c) === 1), false, 'no flag before cycle 29828');
  assert.deepEqual(b.run(3).map((c) => [flag(c), c.irq]), [[1, 1], [1, 1], [1, 1]], 'cycles 29828, 29829, 29830');
  // A read of $4015 clears the flag at the end of the next put cycle (the read's own cycle, if it is one).
  const parities: number[] = [];
  for (const k of [1, 2]) {
    if (k === 2) {
      b.until(s + 29830 + 29828);
      assert.equal(b.run(1)[0].irq, 1, 'the flag sets again at cycle 29828 of the next sequence');
      b.run(3);
      if (b.run(1)[0].put !== parities[0]) b.run(1); // the next read has the other parity
    } else {
      b.run(10);
    }
    const r = b.read();
    parities.push(r.put);
    assert.equal(flag(r), 1);
    assert.deepEqual(b.run(2).map(flag), r.put === 1 ? [0, 0] : [1, 0], `a read in a ${r.put ? 'put' : 'get'} cycle`);
  }
  assert.deepEqual(parities.sort(), [0, 1]);
});

test('frame counter: with interrupts inhibited the flag reads 1 only at cycles 29828 and 29829, and no IRQ; none in the 5-step mode', () => {
  const b = new ApuBench();
  const s = b.frameCounter(0x40);
  const cycles = b.until(s + 2 * 29830 + 10);
  assert.deepEqual(cycles.filter((c) => flag(c) === 1).map((c) => c.n - s), [29828, 29829, 29830 + 29828, 29830 + 29829]);
  assert.equal(cycles.some((c) => c.irq === 1), false);
  b.frameCounter(0x80);
  assert.equal(b.run(2 * 37282 + 10).some((c) => c.irq === 1 || flag(c) === 1), false, '5-step mode');
  const b2 = new ApuBench();
  const s2 = b2.frameCounter(0x00);
  b2.until(s2 + 29832);
  assert.equal(b2.run(1)[0].irq, 1);
  b2.write(0x17, 0x40);
  assert.equal(b2.run(1)[0].irq, 0, 'writing $4017 with bit 6 set clears the flag');
});

test('length counter: $4015 bits clear after the documented number of half-frame clocks; $4015 enables and clears', () => {
  const b = new ApuBench();
  b.write(0x15, 0x0f);
  b.write(0x00, 0x10); // pulse 1: halt flag clear (the length counter counts), constant volume 0
  b.write(0x0c, 0x10);
  b.write(0x08, 0x00); // triangle: length counting on
  const s = b.frameCounter(0x00);
  b.until(s);
  b.write(0x03, 0x18); // index 3: length 2
  b.write(0x07, 0x08); // index 1: length 254
  b.write(0x0b, 0x28); // index 5: length 4
  b.write(0x0f, 0x00); // index 0: length 10
  assert.equal(b.run(1)[0].status & 0x0f, 0x0f);
  // Half-frame clocks at cycles 14913 and 29829 of each 29830-cycle sequence.
  const half = (k: number) => s + 29830 * Math.floor(k / 2) + (k % 2 === 0 ? 14913 : 29829);
  b.until(half(1) - 1);
  assert.equal(b.run(1)[0].status & 0x01, 1, 'pulse 1 still counts in the cycle before its second clock');
  assert.equal(b.run(1)[0].status & 0x01, 0, 'pulse 1 (length 2) reads 0 from the cycle of its second clock');
  b.until(half(3) - 1);
  assert.equal(b.run(2).map((c) => (c.status >> 2) & 1).join(''), '10', 'the triangle (length 4) after 4 clocks');
  b.until(half(9) - 1);
  assert.equal(b.run(2).map((c) => (c.status >> 3) & 1).join(''), '10', 'noise (length 10) after 10 clocks');
  assert.equal(b.run(1)[0].status & 0x02, 2, 'pulse 2 (length 254) still counts');
  b.write(0x15, 0x00);
  assert.equal(b.run(1)[0].status & 0x0f, 0, 'clearing an enable bit clears the length counter');
  b.write(0x07, 0x08);
  assert.equal(b.run(1)[0].status & 0x0f, 0, 'a disabled channel does not load its length counter');
  // With the halt flag set, the counter holds.
  b.write(0x15, 0x01);
  b.write(0x00, 0x20);
  b.write(0x03, 0x18);
  b.run(3 * 29830);
  assert.equal(b.run(1)[0].status & 0x01, 1, 'a halted length counter holds');
});

test('frame counter, 5-step mode: writing $4017 with bit 7 set clocks the length counters at once', () => {
  const b = new ApuBench();
  b.write(0x15, 0x01);
  b.write(0x00, 0x10);
  b.write(0x03, 0x18); // length 2
  const w = b.write(0x17, 0x80);
  const s = w.n + (w.put === 1 ? 3 : 4);
  // Clocks: at the restart (cycle 0), then at 14913 (half frame).
  b.until(s + 14912);
  assert.equal(b.run(2).map((c) => c.status & 1).join(''), '10', 'two half-frame clocks: the restart and cycle 14913');
});

test('$4017 write: the sequence restarts 3 cycles after a write in a put cycle, 4 after one in a get cycle', () => {
  for (const parity of [0, 1]) {
    const b = new ApuBench();
    if (b.run(1)[0].put === parity) b.run(1); // the next cycle has this parity
    const w = b.write(0x17, 0x00);
    assert.equal(w.put, parity);
    const set = b.run(29840).find((c) => (c.status & 0x40) !== 0)!.n;
    assert.equal(set - w.n, 29828 + (parity === 1 ? 3 : 4), `a write in a ${parity ? 'put' : 'get'} cycle`);
  }
});

test('mixer: silent at power-on (a constant level: the triangle rests at step 0, output 15); a pulse channel adds its volume', () => {
  const b = new ApuBench();
  const idle = b.run(2000);
  const rest = mixer(0, 0, 15, 0, 0);
  for (const c of idle) assertMixed(c.audio, rest, 'power-on');
  b.write(0x15, 0x01);
  b.write(0x00, 0xbf); // duty 2 (50%), halt, constant volume 15
  b.write(0x01, 0x08); // sweep off, negate (no muting)
  b.write(0x02, 0x63); // period 0x063: 16 * 100 = 1600 CPU cycles per wave
  b.write(0x03, 0x08);
  const wave = b.run(1600 * 4);
  const high = mixer(15, 0, 15, 0, 0);
  const levels = new Set(wave.slice(100).map((c) => c.audio));
  assert.equal(levels.size, 2);
  for (const v of levels) assert.ok(Math.abs(v - rest) < 1 || Math.abs(v - high) < 1, `level ${v}`);
  const highs = wave.slice(0, 1600 * 3).filter((c) => Math.abs(c.audio - high) < 1).length;
  assert.equal(highs, 1600 * 3 / 2, '50% duty');
});

// The cycles between the starts of successive runs of the audio output's lowest level.
function periods(cycles: Cycle[]): number[] {
  const low = Math.min(...cycles.map((c) => c.audio));
  const starts: number[] = [];
  for (let i = 1; i < cycles.length; i++) if (cycles[i].audio === low && cycles[i - 1].audio !== low) starts.push(cycles[i].n);
  return starts.slice(1).map((r, i) => r - starts[i]);
}

test('pulse: duty cycles, and the sweep unit (pulse 1 negates with the ones\' complement, pulse 2 with the two\'s)', () => {
  const b = new ApuBench();
  b.write(0x15, 0x03);
  for (const [duty, high] of [[0, 1], [1, 2], [3, 6]]) {
    b.write(0x00, 0x3f | (duty << 6));
    b.write(0x01, 0x08);
    b.write(0x02, 0x1f); // 16 * 32 = 512 CPU cycles per wave
    b.write(0x03, 0x00);
    const wave = b.run(512 * 4);
    const on = wave.filter((c) => c.audio > mixer(0, 0, 15, 0, 0) + 1).length;
    assert.equal(on, high * 64 * 4, `duty ${duty}: ${high} of 8 steps`);
  }
  for (const [channel, after] of [[0, 0x7f], [1, 0x80]]) {
    const r = channel * 4;
    b.write(0x15, 1 << channel);
    b.write(r, 0xbf);
    b.write(r + 1, 0x08);
    b.write(r + 2, 0x00);
    b.write(r + 3, 0x01); // period 0x100
    assert.deepEqual([...new Set(periods(b.run(16 * 0x101 * 3)))], [16 * 0x101]);
    const s = b.frameCounter(0x00);
    b.until(s + 1);
    b.write(r + 1, 0x89); // sweep on, divider period 0 (each half frame), negate, shift 1
    b.until(s + 14913 + 1);
    b.write(r + 1, 0x08); // the first half-frame clock has run the sweep once; stop it
    assert.deepEqual([...new Set(periods(b.run(16 * 0x101 * 3)))], [16 * (after + 1)], `pulse ${channel + 1}`);
  }
});

test('pulse: the sweep unit mutes a period below 8 and a target above $7FF, even when the sweep is off', () => {
  const b = new ApuBench();
  b.write(0x15, 0x01);
  b.write(0x00, 0xbf);
  let previous = 0;
  const audible = (sweep: number, period: number): boolean => {
    b.write(0x01, sweep);
    b.write(0x02, period & 0xff);
    b.write(0x03, period >> 8);
    b.run(2 * (previous + 1)); // a period write does not restart the timer: it takes the new period when it reloads
    previous = period;
    return new Set(b.run(16 * (period + 1) * 2).map((c) => c.audio)).size > 1;
  };
  assert.equal(audible(0x08, 0x400), true, 'negate: the target is below the period');
  assert.equal(audible(0x00, 0x400), false, 'shift 0, add: the target 2 * $400 is above $7FF');
  assert.equal(audible(0x01, 0x500), true, 'shift 1: $500 + $280 = $780');
  assert.equal(audible(0x01, 0x600), false, 'shift 1: $600 + $300 = $900');
  assert.equal(audible(0x08, 0x008), true, 'period 8');
  assert.equal(audible(0x08, 0x007), false, 'period 7');
});

test('envelope: decay from 15 by one each (V + 1) quarter frames, holding at 0 without the loop flag', () => {
  const b = new ApuBench();
  b.write(0x15, 0x01);
  b.write(0x01, 0x08);
  b.write(0x02, 0x1f);
  const s = b.frameCounter(0x00);
  b.until(s + 10);
  b.write(0x00, 0x81); // duty 2, envelope with period 2 quarter frames, no loop
  b.write(0x03, 0x08);
  const quarter = (k: number) => s + 29830 * Math.floor(k / 4) + [7457, 14913, 22371, 29829][k % 4];
  const volumes: number[] = [];
  const base = mixer(0, 0, 15, 0, 0);
  const volumeOf = (audio: number) => [...Array(16).keys()].find((v) => Math.abs(mixer(v, 0, 15, 0, 0) - audio) < 1)!;
  for (let k = 0; k < 36; k++) {
    b.until(quarter(k) + 1);
    const peak = Math.max(...b.run(512).map((c) => c.audio));
    volumes.push(peak <= base + 1 ? 0 : volumeOf(peak));
  }
  // The first quarter frame starts the envelope at 15; then every second one decrements it.
  const expected = [15, 15, 14, 14, 13, 13, 12, 12, 11, 11, 10, 10, 9, 9, 8, 8, 7, 7, 6, 6, 5, 5, 4, 4, 3, 3, 2, 2, 1, 1, 0, 0, 0, 0, 0, 0];
  assert.deepEqual(volumes, expected);
});

test('triangle: the 32-step sequence at 32 (period + 1) CPU cycles, run by the linear and length counters', () => {
  const b = new ApuBench();
  b.write(0x15, 0x04);
  b.write(0x08, 0x81); // control on: the linear counter reloads to 1 at each quarter frame
  b.write(0x0a, 0x0f); // 32 * 16 = 512 CPU cycles per wave
  b.write(0x0b, 0x08);
  const s = b.frameCounter(0x00);
  b.until(s + 7457 + 1); // the first quarter frame loads the linear counter
  const wave = b.run(512 * 3);
  const levels = [...Array(16).keys()].map((t) => mixer(0, 0, t, 0, 0));
  const steps = wave.map((c) => levels.findIndex((l) => Math.abs(l - c.audio) < 1));
  assert.ok(steps.every((t) => t >= 0), 'every output is a triangle level');
  assert.deepEqual([...new Set(steps)].sort((x, y) => x - y), [...Array(16).keys()]);
  assert.deepEqual([...new Set(periods(wave))], [512]);
  // Control off: the linear counter counts down to 0 and the sequencer stops.
  b.write(0x08, 0x01);
  b.write(0x0b, 0x08);
  b.run(29830);
  const held = b.run(1024);
  assert.equal(new Set(held.map((c) => c.audio)).size, 1, 'the sequencer holds its step');
});

test('noise: the 15-bit shift register in both modes, at the documented periods', () => {
  // The documented shift register from its power-up value 1, in mode 0.
  const lfsr = (mode: number, start: number, n: number): number[] => {
    let r = start;
    const out: number[] = [];
    for (let i = 0; i < n; i++) {
      out.push(r & 1);
      const fb = (r ^ (r >> (mode ? 6 : 1))) & 1;
      r = (r >> 1) | (fb << 14);
    }
    return out;
  };
  const b = new ApuBench();
  b.write(0x15, 0x08);
  b.write(0x0c, 0x3f); // halt, constant volume 15
  b.write(0x0e, 0x01); // period 8 CPU cycles
  b.write(0x0f, 0x00);
  const base = mixer(0, 0, 15, 0, 0);
  const out = b.run(8 * 2000).map((c) => (c.audio > base + 1 ? 1 : 0));
  // Every change of the output is a multiple of 8 cycles after the first.
  const changes = out.flatMap((v, i) => (i > 0 && v !== out[i - 1] ? [i] : []));
  assert.ok(changes.length > 100);
  assert.ok(changes.every((i) => (i - changes[0]) % 8 === 0), 'the shift register is clocked every 8 cycles');
  const bits = out.slice(changes[0]).filter((_, i) => i % 8 === 0).map((v) => 1 - v); // output is on when bit 0 is 0
  const sequence = lfsr(0, 1, 32767 + bits.length).join('');
  assert.ok(sequence.includes(bits.join('')), 'mode 0: the documented sequence of 32767 steps');
  b.write(0x0e, 0x80); // mode 1, period 4
  const short = b.run(4 * 400).map((c) => (c.audio > base + 1 ? 1 : 0));
  const sc = short.flatMap((v, i) => (i > 0 && v !== short[i - 1] ? [i] : []));
  const sbits = short.slice(sc[1]).filter((_, i) => i % 4 === 0);
  const period = [31, 93].find((p) => sbits.slice(0, sbits.length - p).every((v, i) => v === sbits[i + p]));
  assert.ok(period !== undefined, 'mode 1: the sequence repeats every 31 or 93 steps');
});

test('DMC: sample fetches by DMA from $C000 + 64 A, the load request\'s timing, the IRQ at the end, the output unit', () => {
  const b = new ApuBench();
  const sample = [0xff, 0xff, 0x00, 0xaa];
  b.memory = (addr) => sample[(addr - 0xc040) & 3];
  b.write(0x10, 0x8f); // IRQ on, no loop, rate 54 CPU cycles
  b.write(0x11, 0x00);
  b.write(0x12, 0x01); // $C040
  b.write(0x13, 0x00); // 1 byte
  const w = b.write(0x15, 0x10);
  assert.equal((b.run(1)[0].status >> 4) & 1, 1, '$4015 bit 4: bytes remain');
  b.until(w.n + 40);
  assert.equal(b.fetches.length, 1);
  assert.equal(b.fetches[0].addr, 0xc040);
  // The load request halts in the get cycle of the second APU cycle after the write.
  assert.equal(b.fetches[0].request - w.n, w.put === 1 ? 3 : 4);
  const after = b.run(1)[0];
  assert.equal((after.status >> 4) & 1, 0, 'no bytes remain');
  assert.equal(after.irq, 1, 'the sample ended with the IRQ on');
  assert.equal(after.status >> 7, 1, '$4015 bit 7: the DMC interrupt flag');
  b.read();
  assert.equal(b.run(1)[0].irq, 1, 'a read of $4015 does not clear the DMC interrupt flag');
  b.write(0x15, 0x00);
  assert.equal(b.run(1)[0].irq, 0, 'a write to $4015 clears it');
  // A looping sample of 17 bytes: fetches go on in address order; reloads halt in put cycles.
  b.write(0x10, 0x4f);
  b.write(0x13, 0x01); // 17 bytes
  b.write(0x15, 0x10);
  b.run(54 * 8 * 40);
  const addrs = b.fetches.slice(1).map((f) => f.addr);
  assert.deepEqual(addrs.slice(0, 20), [...Array(20).keys()].map((i) => 0xc040 + (i % 17)));
  assert.ok(b.fetches.slice(2).every((f) => f.put === 1), 'a reload (the buffer emptied) asks for its byte in a put cycle');
  assert.equal(b.run(1)[0].irq, 0, 'a looping sample sets no flag');
  // The output level: $FF bytes raise it by 2 per bit, $00 bytes lower it.
  b.memory = () => 0xff;
  b.write(0x11, 0x00);
  const levels = b.run(54 * 8 * 10).map((c) => c.audio);
  const top = mixer(0, 0, 15, 0, 126);
  assert.ok(levels.some((a) => Math.abs(a - mixer(0, 0, 15, 0, 2)) < 1), 'the level rises by 2');
  assertMixed(levels[levels.length - 1], top, 'the level stops at 126');
  b.memory = () => 0x00;
  b.run(54 * 8 * 20);
  assertMixed(b.run(1)[0].audio, mixer(0, 0, 15, 0, 0), 'the level falls to 0');
  b.write(0x15, 0x00);
  b.write(0x11, 0x7f);
  assertMixed(b.run(1)[0].audio, mixer(0, 0, 15, 0, 127), '$4011 loads the level directly');
});

// ---------------------------------------------------------------------------------------------------------------
// Through the whole NES.

const NES = design('nes', 'machines/mos6502', 'machines/ay38910', 'machines/nes');

function boot(source: string, tier: Tier = compiled): Session {
  const s = new Session(NES, tier);
  s.load('cartridge', nrom(source));
  return s;
}

type BusCycle = { addr: number; rw: number; dmc: number; put: number };

// Runs `count` CPU cycles and returns each one's bus cycle; dmc is 1 in the DMA unit's DMC reads, put is the
// cycle's APU parity (1 in put cycles).
function busCycles(s: Session, count: number): BusCycle[] {
  const m = s.machine;
  const [end, addr, rw, dmc] = ['cpu_end', 'cpu.addr', 'cpu.rw', 'cpu.dmc_get'].map((p) => m.signalSlot(p));
  const put = m.regSlot('cpu.put');
  const out: BusCycle[] = [];
  while (out.length < count) {
    m.settle();
    if (m.signalNumber(end) === 1) {
      out.push({ addr: m.signalNumber(addr), rw: m.signalNumber(rw), dmc: m.signalNumber(dmc), put: Number(m.regValue(put)) });
    }
    m.clock();
  }
  return out;
}

const ram = (s: Session, at: number) => Number(s.machine.memValue(s.machine.memSlot('ram'), at));

// A program that writes `writes` (address, value) to the APU after a wait of about 5000 CPU cycles, and then
// loops. Its IRQ handler counts IRQs in $11, keeps the value that its read of $4015 returned in $10, and ORs it
// into $12.
const program = (writes: [number, number][], options: { cli?: boolean; samples?: string; main?: string } = {}) => `
  .org $8000
reset:
  SEI
  CLD
  LDX #$FF
  TXS
  LDY #4
wait:
  DEX
  BNE wait
  DEY
  BNE wait
${writes.map(([a, v]) => `  LDA #${v}\n  STA ${a}`).join('\n')}
${options.cli ? '  CLI' : ''}
${options.main ?? 'forever:\n  JMP forever'}
irq:
  PHA
  LDA $4015
  STA $10
  ORA $12
  STA $12
  INC $11
  PLA
  RTI
nmi:
  RTI
  .org $C000
${options.samples ?? ''}
  .org $FFFA
  .word nmi, reset, irq
`;

test('NES (reference interpreter): the audio output is constant until a program enables pulse 1, then a square wave', () => {
  const s = boot(program([[0x4015, 0x01], [0x4000, 0xbf], [0x4001, 0x08], [0x4002, 0x40], [0x4003, 0x00]]), interpreter);
  const samples = Array.from(s.run(3 * 30000).audio[0].channels[0]); // one sample per 40 CPU cycles
  const quiet = samples.slice(1, 100); // the first sample includes the cycle before the APU's first
  assert.equal(new Set(quiet).size, 1, 'silent before the program writes the APU');
  const tone = samples.slice(300);
  const rest = mixer(0, 0, 15, 0, 0) - 32768;
  const high = mixer(15, 0, 15, 0, 0) - 32768;
  assert.ok(Math.abs(quiet[0] - rest) <= 1, `the resting level ${quiet[0]}`);
  assert.ok(tone.some((v) => Math.abs(v - high) <= 1), 'pulse 1 at volume 15');
  assert.ok(tone.some((v) => Math.abs(v - rest) <= 1), 'and at 0');
});

test('NES: triangle and noise produce output', () => {
  const triangle = boot(program([[0x4015, 0x04], [0x4008, 0x81], [0x400a, 0x20], [0x400b, 0x00]]));
  const t = new Set(triangle.run(3 * 40000).audio[0].channels[0].slice(200));
  assert.ok(t.size >= 8, `the triangle steps through its levels (${t.size} levels)`);
  const noise = boot(program([[0x4015, 0x08], [0x400c, 0x3f], [0x400e, 0x08], [0x400f, 0x00]]));
  const n = new Set(noise.run(3 * 40000).audio[0].channels[0].slice(200));
  assert.ok(n.size >= 2, 'noise');
});

test('NES: the frame IRQ every 29830 CPU cycles in the 4-step mode, acknowledged by reading $4015; none when inhibited or in the 5-step mode', () => {
  const s = boot(program([[0x4017, 0x00]], { cli: true }));
  const cycles = busCycles(s, 4 * 29830);
  const vectors = cycles.flatMap((c, i) => (c.addr === 0xfffe && c.rw === 1 ? [i] : []));
  assert.equal(vectors.length, 3);
  for (const d of [vectors[1] - vectors[0], vectors[2] - vectors[1]]) assert.ok(Math.abs(d - 29830) <= 4, `${d} cycles between IRQs`);
  assert.equal(ram(s, 0x11), 3, 'each IRQ is acknowledged by the handler\'s read of $4015');
  assert.equal(ram(s, 0x10) & 0x40, 0x40, '$4015 bit 6: the frame interrupt');
  for (const value of [0x40, 0x80]) {
    const quiet = boot(program([[0x4017, value]], { cli: true }));
    busCycles(quiet, 3 * 37282);
    assert.equal(ram(quiet, 0x11), 0, `no IRQ after writing $${value.toString(16)} to $4017`);
  }
});

test('NES: DMC DMA reads the sample bytes in order, halting the CPU for 3 cycles to start and 4 to reload; the DMC IRQ', () => {
  const s = boot(program([[0x4010, 0x0f], [0x4012, 0x00], [0x4013, 0x01], [0x4015, 0x10]], { samples: '  .fill 17, $55' }));
  const cycles = busCycles(s, 30000);
  const gets = cycles.flatMap((c, i) => (c.dmc === 1 ? [i] : []));
  assert.deepEqual(gets.map((i) => cycles[i].addr), [...Array(17).keys()].map((k) => 0xc000 + k), '17 bytes from $C000');
  // The halted CPU repeats its read in the halt, dummy and alignment cycles, and makes it after the DMA read.
  const stalled = gets.map((g) => {
    let k = 0;
    while (cycles[g - 1 - k].addr === cycles[g + 1].addr && cycles[g - 1 - k].rw === 1) k++;
    return k + 1; // with the DMA read
  });
  assert.equal(stalled[0], 3, 'the load: halt, dummy, read');
  assert.deepEqual([...new Set(stalled.slice(1))], [4], 'each reload: halt, dummy, alignment, read');
  assert.deepEqual([...new Set(gets.slice(2).map((g, i) => g - gets[i + 1]))], [8 * 54], 'one byte per 8 output clocks of 54 cycles');
  // The IRQ at the end of a sample.
  const irq = boot(program([[0x4010, 0x8f], [0x4012, 0x00], [0x4013, 0x00], [0x4015, 0x10]], { cli: true, samples: '  .byte $55' }));
  busCycles(irq, 20000);
  assert.ok(ram(irq, 0x11) > 0, 'the DMC IRQ');
  assert.equal(ram(irq, 0x12) & 0x80, 0x80, '$4015 bit 7: the DMC interrupt');
});

test('NES: $4015 reads drive no bus; bit 5 is the data bus of the last cycle before the read (open bus)', () => {
  const s = boot(program([[0x2002, 0xff]], {
    main: `  LDX #$20
  LDA $3FF5,X ; crosses a page: first reads $3F15 (PPU $2005, the PPU's I/O latch: $FF), then $4015
  STA $20
  LDA $4015 ; the last bus value before the read is the address's high byte $40
  STA $21
forever:
  JMP forever`,
  }));
  busCycles(s, 7000);
  assert.equal(ram(s, 0x20), 0x20);
  assert.equal(ram(s, 0x21), 0x00);
});

test('NES: a DMC DMA during OAM DMA costs 2 cycles: its read, and one cycle for OAM DMA to return to a get cycle', () => {
  const s = boot(program([[0x4010, 0x40], [0x4012, 0x00], [0x4013, 0xff], [0x4015, 0x10]], { // a DMC read every 3424 cycles
    main: `loop:
  LDA #$02
  STA $4014
  JMP loop`,
  }));
  const cycles = busCycles(s, 40000);
  const writes = cycles.flatMap((c, i) => (c.addr === 0x4014 && c.rw === 0 ? [i] : []));
  let alone = 0;
  let shared = 0;
  for (const w of writes.slice(0, -1)) {
    const oam: number[] = [];
    for (let i = w + 1; oam.length < 256; i++) if (cycles[i].addr === 0x2004 && cycles[i].rw === 0) oam.push(i);
    const last = oam[255];
    const base = cycles[w].put === 0 ? 513 : 514; // halt, then alignment if the next cycle is a put cycle
    const gets = cycles.slice(w + 1, last + 4).flatMap((c, i) => (c.dmc === 1 ? [w + 1 + i] : []));
    if (gets.length === 0) {
      assert.equal(last - w, base, 'OAM DMA alone: 513 or 514 cycles');
      alone++;
    } else if (gets.length === 1 && gets[0] > oam[4] && gets[0] < oam[250]) {
      assert.equal(last - w, base + 2, 'with a DMC DMA in the middle');
      shared++;
    }
  }
  assert.ok(alone >= 5 && shared >= 5, `${alone} OAM DMAs alone, ${shared} with a DMC DMA`);
});
