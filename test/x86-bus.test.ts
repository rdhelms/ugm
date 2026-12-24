// Checks of the x86 family's bus (machines/x86): its width (8, 16 or 32 bits), its byte enables, the split of an
// access into cycles, READY and the dynamic bus sizing of BS16 and BS8, each rule as the document that defines it
// states it:
//   the Intel 8086 Family User's Manual (October 1979), 4-12 to 4-14: the 8088's bus cycle of four clocks, T1 to T4,
//     with wait states (Tw) inserted after T3 while READY is low;
//   the Intel 80386 Hardware Reference Manual (1986), 3.1: the 80386's cycle of two clocks, T1 and T2, READY#
//     sampled at the end of T2, which repeats as a wait state while it is not; a misaligned transfer as two cycles,
//     the next doubleword's first (Table 3-4); BS16# (3.1.9, 3.1.10): the bytes of D31-D16 moved on D15-D0, in a
//     second cycle at the same address when the first also had bytes of D15-D0, with write data duplicated there;
//   the i486 Microprocessor data sheet (240440-002, 1989), 7.1.3: BS8# and BS16#, the byte enables of each next
//     cycle (Table 7.3), each byte on its own lanes and no duplication (Table 7.4).
// Programs run on a bench of 64 KiB (every address taken modulo 64 KiB) from the reset vector, which jumps to 0:1000h.
// The 80386EX's 16-bit bus (machines/i386's i386ex), which the SingleStepTests corpus records, is checked against the
// corpus by checks/i386-singlestep.ts; it is checked here only where the corpus has no case (READY).

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { elaborate, Session } from '../src/index.ts';
import { machineSources } from './load.ts';

// The bench of a model whose bus has `lanes` byte lanes. Inputs: `waits`, the clocks of READY withheld in each memory
// or I/O cycle; `bs16` and `bs8`, given to every such cycle; `low16`, the memory is a 16-bit device on D15-D0, as an
// 80386 with BS16# expects (its A1 decoded from the byte enables), in place of a device on every lane.
function bench(model: string, lanes: number): string {
  const byte = (k: number): string => `ram[a + ${k}]`;
  const word = lanes === 1 ? byte(0) : `cat(${[...Array(lanes).keys()].reverse().map(byte).join(', ')})`;
  const low16 = lanes === 4 ? `low16 == 1 && data_cycle == 1 ? (cpu.be[1:0] == 0 ? zext(cat(ram[a + 3], ram[a + 2]), 32) : zext(cat(ram[a + 1], ram[a]), 32)) : ` : '';
  const writes = [...Array(lanes).keys()].map((k) => {
    const bits = lanes === 4 && k >= 2 ? `(low16 == 1 ? cpu.data[${8 * k - 9}:${8 * k - 16}] : cpu.data[${8 * k + 7}:${8 * k}])` : lanes === 1 ? 'cpu.data' : `cpu.data[${8 * k + 7}:${8 * k}]`;
    return `      if ((cpu.be >> ${k}) & 1) == 1 { ram[a + ${k}] = ${bits}; }`;
  }).join('\n');
  return `
component bus_bench {
  in waits: u3;
  in bs16: u1;
  in bs8: u1;
  in low16: u1;
  inst cpu: ${model};
  mem ram: u8[65536];
  reg w: u3;
  comb {
    cpu.intr = 0;
    cpu.nmi = 0;
    cpu.hold = 0;
    cpu.reset = 0;
    cpu.busy = 0;
    cpu.error = 0;
    let data_cycle: u1 = (cpu.rd == 1 || cpu.wr == 1) && cpu.code_fetch == 0;
    cpu.ready = data_cycle == 0 || w == waits;
    // BS16# and BS8# for every cycle but a code fetch, from its T1 on (the 80486 takes them in the clock before ready,
    // its data sheet's 6.2.14).
    cpu.bs16 = cpu.code_fetch == 0 && bs16 == 1;
    cpu.bs8 = cpu.code_fetch == 0 && bs8 == 1;
    // The 80486's other pins: no memory that may be cached, no burst, no other master.
    cpu.brdy = 0;
    cpu.ken = 0;
    cpu.cache_flush = 0;
    cpu.eads = 0;
    cpu.eaddr = 0;
    cpu.a20m = 0;
    let a: u16 = cpu.addr[15:0];
    cpu.din = ${low16}${word};
  }
  tick {
    let a: u16 = cpu.addr[15:0];
    let data_cycle: u1 = (cpu.rd == 1 || cpu.wr == 1) && cpu.code_fetch == 0;
    w = data_cycle == 1 && cpu.ready == 0 ? w + 1 : 0;
    if cpu.wr == 1 && cpu.io == 0 && cpu.ready == 1 {
${writes}
    }
  }
}`;
}

// A memory or I/O cycle that is not a code fetch: its kind, its address, its byte enables, the data of a write, and
// the clocks its strobe was asserted (T2 and its wait states; on the 8088, T2, T3 and its wait states).
type Cycle = { kind: string; addr: number; be: number; data?: number; clocks: number };

function run(dir: string, model: string, lanes: number, code: number[], inputs: Record<string, bigint> = {}) {
  const s = new Session(elaborate([...machineSources(dir), { file: 'bench.ugm', text: bench(model, lanes) }], 'bus_bench'));
  const m = s.machine;
  const ram = new Uint32Array(65536);
  ram.set([0xEA, 0x00, 0x10, 0x00, 0x00], 0xFFF0);
  ram.set(code, 0x1000);
  m.writeMemory(m.memSlot('ram'), ram);
  for (const [k, v] of Object.entries(inputs)) s.setInput(k, v);
  const sig = (n: string): number => Number(m.signal(n));
  const cycles: Cycle[] = [];
  let last = false;
  for (let t = 0; t < 3000 && m.regValue(m.regSlot('cpu.es')) !== 6n; t++) {
    m.settle();
    const on = (sig('cpu.rd') === 1 || sig('cpu.wr') === 1) && sig('cpu.code_fetch') === 0;
    if (on && !last) {
      const wr = sig('cpu.wr') === 1;
      const kind = (sig('cpu.io') === 1 ? 'IO' : 'MEM') + (wr ? 'W' : 'R');
      cycles.push({ kind, addr: sig('cpu.addr') & 0xFFFF, be: sig('cpu.be'), ...(wr ? { data: sig('cpu.data') } : {}), clocks: 0 });
    }
    if (on) cycles[cycles.length - 1].clocks++;
    last = on;
    s.run(1);
  }
  const out = new Uint32Array(65536);
  m.copyMemory(m.memSlot('ram'), out);
  const reg = (i: number): number => Number(m.memValue(m.memSlot('cpu.r'), i));
  return { cycles, mem: (a: number): number => out[a], reg };
}

const dw = (v: number): number[] => [v & 0xFF, (v >>> 8) & 0xFF, (v >>> 16) & 0xFF, v >>> 24];
const MOV_EAX = (v: number): number[] => [0x66, 0xB8, ...dw(v)];
const STORE_EAX = (at: number): number[] => [0x66, 0xA3, at & 0xFF, at >> 8];
const LOAD_EAX = (at: number): number[] => [0x66, 0xA1, at & 0xFF, at >> 8];
const HLT = [0xF4];
const I386: [string, string, number] = ['i386', 'i386', 4];
const I386EX: [string, string, number] = ['i386', 'i386ex', 2];
const I486: [string, string, number] = ['i486', 'i486dx', 4];
const I8088: [string, string, number] = ['i8088', 'i8088', 1];

test('the 8088 moves a byte in each cycle, and READY low as T3 ends adds a wait state (Tw) after T3 for each clock', () => {
  const code = [0xB8, 0x34, 0x12, 0xA3, 0x00, 0x20, ...HLT]; // MOV AX, 1234h; MOV [2000h], AX
  const fast = run(...I8088, code).cycles;
  assert.deepEqual(fast, [
    { kind: 'MEMW', addr: 0x2000, be: 1, data: 0x34, clocks: 2 },
    { kind: 'MEMW', addr: 0x2001, be: 1, data: 0x12, clocks: 2 },
  ], 'T2 and T3 of each cycle');
  // READY is withheld for the cycle's first 3 clocks of rd or wr (T2, T3 and the first Tw): two wait states.
  const slow = run(...I8088, code, { waits: 3n }).cycles;
  assert.deepEqual(slow.map((c) => c.clocks), [4, 4], 'T2, T3 and two Tw');
});

test('the 80386 writes an aligned doubleword in one cycle of T1 and T2, and READY# not given repeats T2', () => {
  const code = [...MOV_EAX(0x44332211), ...STORE_EAX(0x2000), ...HLT];
  const fast = run(...I386, code);
  assert.deepEqual(fast.cycles, [{ kind: 'MEMW', addr: 0x2000, be: 0xF, data: 0x44332211, clocks: 1 }]);
  assert.equal(fast.mem(0x2003), 0x44);
  assert.deepEqual(run(...I386, code, { waits: 2n }).cycles.map((c) => c.clocks), [3], 'T2 and two wait states');
});

test('the 80386 moves a misaligned word or doubleword in two cycles, the next doubleword\'s bytes first (Table 3-4)', () => {
  const word = run(...I386, [0xB8, 0x22, 0x11, 0xA3, 0x03, 0x20, ...HLT]).cycles; // MOV AX, 1122h; MOV [2003h], AX
  assert.deepEqual(word.map(({ addr, be }) => [addr, be]), [[0x2004, 0b0001], [0x2000, 0b1000]], 'word at 4N + 3');
  assert.equal(word[0].data! & 0xFF, 0x11);
  assert.equal(word[1].data! >>> 24, 0x22);
  for (const [at, first, second] of [[0x2001, 0b0001, 0b1110], [0x2002, 0b0011, 0b1100], [0x2003, 0b0111, 0b1000]]) {
    const r = run(...I386, [...MOV_EAX(0x44332211), ...STORE_EAX(at), ...LOAD_EAX(at), 0x66, 0xA3, 0x00, 0x30, ...HLT]);
    const writes = r.cycles.filter((c) => c.kind === 'MEMW' && c.addr < 0x3000);
    assert.deepEqual(writes.map(({ addr, be }) => [addr, be]), [[0x2004, first], [0x2000, second]], `doubleword at ${at.toString(16)}h`);
    const reads = r.cycles.filter((c) => c.kind === 'MEMR');
    assert.deepEqual(reads.map(({ addr, be }) => [addr, be]), [[0x2004, first], [0x2000, second]], 'and read back the same way');
    assert.equal(r.reg(0), 0x44332211, 'the bytes assembled in order');
  }
});

test('the 80386 with BS16# moves a doubleword in two cycles at one address, the upper word on D15-D0, its write data duplicated', () => {
  const r = run(...I386, [...MOV_EAX(0x44332211), ...STORE_EAX(0x2000), ...LOAD_EAX(0x2000), 0x66, 0xA3, 0x00, 0x30, ...HLT], { bs16: 1n, low16: 1n });
  const at2000 = r.cycles.filter((c) => c.addr === 0x2000);
  assert.deepEqual(at2000.map(({ kind, be }) => [kind, be]), [['MEMW', 0xF], ['MEMW', 0xC], ['MEMR', 0xF], ['MEMR', 0xC]]);
  assert.equal(at2000[1].data! & 0xFFFF, 0x4433, 'D31-D16 duplicated on D15-D0');
  assert.deepEqual([0x2000, 0x2001, 0x2002, 0x2003].map(r.mem), [0x11, 0x22, 0x33, 0x44], 'the 16-bit device took both words');
  assert.equal(r.reg(0), 0x44332211, 'the upper word read on D15-D0');
  // BS16# changes nothing for a cycle whose byte enables are all of one half.
  const word = run(...I386, [0xB8, 0x22, 0x11, 0xA3, 0x02, 0x20, ...HLT], { bs16: 1n, low16: 1n });
  assert.deepEqual(word.cycles.map(({ addr, be }) => [addr, be]), [[0x2000, 0b1100]]);
  assert.deepEqual([word.mem(0x2002), word.mem(0x2003)], [0x22, 0x11], 'the word at 2002h written through D15-D0');
});

test('the 80486 with BS8# or BS16# runs the next cycles with the byte enables of its Table 7.3, each byte on its own lanes', () => {
  const code = [...MOV_EAX(0x44332211), ...STORE_EAX(0x2000), ...LOAD_EAX(0x2000), 0x66, 0xA3, 0x00, 0x30, ...HLT];
  const by8 = run(...I486, code, { bs8: 1n });
  const at2000 = by8.cycles.filter((c) => c.addr === 0x2000);
  assert.deepEqual(at2000.map(({ kind, be }) => [kind, be]),
    [['MEMW', 0xF], ['MEMW', 0xE], ['MEMW', 0xC], ['MEMW', 0x8], ['MEMR', 0xF], ['MEMR', 0xE], ['MEMR', 0xC], ['MEMR', 0x8]]);
  assert.equal(at2000[3].data! >>> 24, 0x44, 'the last byte on D31-D24, not duplicated');
  assert.equal(by8.reg(0), 0x44332211);
  const by16 = run(...I486, code, { bs16: 1n });
  assert.deepEqual(by16.cycles.filter((c) => c.addr === 0x2000).map(({ be }) => be), [0xF, 0xC, 0xF, 0xC]);
  assert.equal(by16.reg(0), 0x44332211, 'the upper word read on D31-D16');
  // Table 7.3's row 0001 (BE3#-BE1# asserted): with BS16#, the next cycle's are BE3# and BE2#.
  const three = run(...I486, [...MOV_EAX(0x44332211), ...STORE_EAX(0x2001), ...HLT], { bs16: 1n });
  assert.deepEqual(three.cycles.map(({ addr, be }) => [addr, be]), [[0x2004, 0b0001], [0x2000, 0b1110], [0x2000, 0b1100]]);
});

test('the 80386EX\'s 16-bit bus: a doubleword in two cycles, a misaligned word in two, and READY# not given repeats T2', () => {
  const d = run(...I386EX, [...MOV_EAX(0x44332211), ...STORE_EAX(0x2000), ...HLT]).cycles;
  assert.deepEqual(d, [
    { kind: 'MEMW', addr: 0x2000, be: 3, data: 0x2211, clocks: 1 },
    { kind: 'MEMW', addr: 0x2002, be: 3, data: 0x4433, clocks: 1 },
  ]);
  const w = run(...I386EX, [0xB8, 0x22, 0x11, 0xA3, 0x01, 0x20, ...HLT], { waits: 1n }).cycles;
  assert.deepEqual(w.map(({ addr, be, clocks }) => [addr, be, clocks]), [[0x2000, 0b10, 2], [0x2002, 0b01, 2]]);
});

// Another master that takes the bus every few ticks, for 2 to 6 ticks at a time, so that it asks at every point of the
// processor's cycles. While it has the bus, what is on the data lines is its own, and the processor's writes go nowhere.
const sharedBus = (model: string, lanes: number): string => `
component shared_bus {
  inst cpu: ${model};
  mem ram: u8[65536];
  reg asks: u1;
  reg count: u4;    // the ticks for which it has asked for the bus, or has left it alone, or has had it
  reg has: u1;      // it has the bus in this tick
  reg turns: u16;   // how often it has had the bus
  reg broken: u16;  // the ticks in which the processor used the bus that it had given away
  comb {
    cpu.intr = 0;
    cpu.nmi = 0;
    cpu.hold = asks;
    cpu.reset = 0;
    cpu.busy = 0;
    cpu.error = 0;
    cpu.ready = 1;
    cpu.bs16 = 0;
    cpu.bs8 = 0;
    cpu.brdy = 0;
    cpu.ken = 0;
    cpu.cache_flush = 0;
    cpu.eads = 0;
    cpu.eaddr = 0;
    cpu.a20m = 0;
    let a: u16 = cpu.addr[15:0];
    cpu.din = has == 1 ? ${8 * lanes}'h${'5A'.repeat(lanes)} : ${lanes === 1 ? 'ram[a]' : 'cat(ram[a + 3], ram[a + 2], ram[a + 1], ram[a])'};
  }
  tick {
    let a: u16 = cpu.addr[15:0];
    if has == 1 && (cpu.hlda == 0 || cpu.rd == 1 || cpu.wr == 1) {
      broken = broken + 1;
    }
    if cpu.wr == 1 && has == 0 {
      for k: u3 in 0..${lanes} {
        if (cpu.be >> k)[0] == 1 {
          ram[a + zext(k, 16)] = (cpu.data >> (zext(k, 6) * 8))[7:0];
        }
      }
    }
    count = count + 1;
    if asks == 0 {
      if count >= 3 + zext(turns[2:0], 4) {
        asks = 1;
        count = 0;
      }
    } else if cpu.hlda == 1 {
      if has == 0 {
        has = 1;
        turns = turns + 1;
        count = 0;
      } else if count >= 1 + zext(turns[4:3], 4) {
        has = 0;
        asks = 0;
        count = 0;
      }
    }
  }
}`;

const WHOLE = 'x86(GEN = 4, ADDR = 32, QUEUE_BITS = 5, FPU = 3, BUS = 2, TICK = 1';
for (const [name, dir, model, lanes] of [
  ['8088', ...I8088],
  ['80386', ...I386],
  ['80486', ...I486],
  ['80486 by whole instructions', 'i486', `${WHOLE})`, 4],
  ['80486 by whole instructions, 12 clocks a tick', 'i486', `${WHOLE}, CLOCKS = 12)`, 4],
] as [string, string, string, number][]) {
  test(`the ${name} that has given the bus to another master (HLDA) begins no cycle until HOLD falls`, () => {
    const s = new Session(elaborate([...machineSources(dir), { file: 'bench.ugm', text: sharedBus(model, lanes) }], 'shared_bus'));
    const m = s.machine;
    const ram = new Uint32Array(65536);
    ram.set([0xEA, 0x00, 0x10, 0x00, 0x00], 0xFFF0);
    // The 256 words from 2000h, each 3 more than the one before, added up in DX and copied to 3000h.
    ram.set([
      0x31, 0xC0, 0x8E, 0xD8, 0x8E, 0xC0, 0x31, 0xD2, // XOR AX, AX; MOV DS, AX; MOV ES, AX; XOR DX, DX
      0xBE, 0x00, 0x20, 0xBF, 0x00, 0x30, 0xB9, 0x00, 0x01, 0xFC, // MOV SI, 2000h; MOV DI, 3000h; MOV CX, 256; CLD
      0xAD, 0x01, 0xC2, 0xAB, 0xE2, 0xFA, // LODSW; ADD DX, AX; STOSW; LOOP
      ...HLT,
    ], 0x1000);
    const words = [...Array(256).keys()].map((i) => 3 * i + 7);
    words.forEach((x, i) => ram.set([x & 0xFF, x >> 8], 0x2000 + 2 * i));
    m.writeMemory(m.memSlot('ram'), ram);
    s.run(100000);
    const reg = (n: string): number => Number(m.regValue(m.regSlot(n)));
    m.copyMemory(m.memSlot('ram'), ram);
    assert.equal(reg('broken'), 0, 'ticks in which it used the bus');
    assert.ok(reg('turns') > 200, `the other master had the bus ${reg('turns')} times`);
    assert.equal(Number(m.memValue(m.memSlot('cpu.r'), 2)) & 0xFFFF, words.reduce((x, y) => x + y) & 0xFFFF, 'the sum of what it read');
    assert.deepEqual([...ram.subarray(0x3000, 0x3200)], [...ram.subarray(0x2000, 0x2200)], 'what it wrote');
  });
}
