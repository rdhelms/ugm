// The 80486's cache and burst bus, as the x86 family's description gives them to generation 4 (machines/x86,
// machines/i486): each test is one rule of Intel's text, run on a bench of 64 KiB (every address taken modulo 64 KiB)
// whose KEN#, BRDY#, BS16#, EADS#, FLUSH#, A20M# and wait states the test drives. The rules are those of the i486
// Microprocessor data sheet (240440-002, November 1989; below "DS") and of the i486 Processor Hardware Reference
// Manual (1990; below "HRM"), each test naming its section. This checks the description against Intel's text, not
// against an 80486: no recording of an 80486 is used.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { elaborate, Session } from '../src/index.ts';
import { compiled } from '../src/compile.ts';
import { machineSources } from './load.ts';

const BENCH = `
component cache_bench {
  in ken: u1;
  in burst: u1;        // a memory read is answered with BRDY# (else RDY#)
  in waits: u3;        // clocks of ready withheld in each transfer of a memory or I/O cycle
  in bs16: u1;         // BS16# for every cycle but a code fetch
  in eads: u1;
  in eaddr: u32;
  in flush: u1;
  in a20m: u1;
  inst cpu: i486dx;
  mem ram: u8[65536];
  reg w: u3;
  comb {
    cpu.intr = 0;
    cpu.nmi = 0;
    cpu.hold = 0;
    cpu.reset = 0;
    cpu.busy = 0;
    cpu.error = 0;
    let active: u1 = cpu.rd == 1 || cpu.wr == 1;
    let go: u1 = active == 1 && (cpu.code_fetch == 1 || w == waits);
    let mem_read: u1 = cpu.rd == 1 && cpu.io == 0 && cpu.inta == 0;
    cpu.ready = go == 1 && !(burst == 1 && mem_read == 1);
    cpu.brdy = go == 1 && burst == 1 && mem_read == 1;
    cpu.ken = ken;
    cpu.bs16 = cpu.code_fetch == 0 && bs16 == 1;
    cpu.bs8 = 0;
    cpu.cache_flush = flush;
    cpu.eads = eads;
    cpu.eaddr = eaddr;
    cpu.a20m = a20m;
    let a: u16 = cpu.addr[15:0];
    cpu.din = cpu.io == 1 ? 32'hFFFFFFFF : cat(ram[a + 3], ram[a + 2], ram[a + 1], ram[a]);
  }
  tick {
    let active: u1 = cpu.rd == 1 || cpu.wr == 1;
    let go: u1 = active == 1 && (cpu.code_fetch == 1 || w == waits);
    w = active == 1 && go == 0 ? w + 1 : 0;
    let a: u16 = cpu.addr[15:0];
    if cpu.wr == 1 && cpu.io == 0 && go == 1 {
      for k: u3 in 0..4 {
        if ((cpu.be >> k[1:0]) & 1) == 1 {
          ram[a + zext(k, 16)] = (cpu.data >> (zext(k, 6) * 8))[7:0];
        }
      }
    }
  }
}`;

const design = elaborate([...machineSources('i486'), { file: 'bench.ugm', text: BENCH }], 'cache_bench');

// A transfer of data (a clock in which RDY# or BRDY# ends one): its kind (CODE, MEMR, MEMW, IOR, IOW), its address
// and byte enables, BLAST#, PCD and PWT, whether it is the first of its cycle (a T1 came before it), and its clock.
type Transfer = { kind: string; addr: number; be: number; blast: number; pcd: number; pwt: number; first: boolean; at: number };

// The inputs of each clock: fixed ones, and those that a function of the clock and the machine gives.
type Inputs = Partial<Record<'ken' | 'burst' | 'waits' | 'bs16' | 'eads' | 'eaddr' | 'flush' | 'a20m', number>>;

// Clears CR0's CD and NW (the cache's normal mode, DS Table 5.1): MOV EAX, CR0; AND EAX, 9FFFFFFFh; MOV CR0, EAX.
const ENABLE = [0x0F, 0x20, 0xC0, 0x66, 0x25, 0xFF, 0xFF, 0xFF, 0x9F, 0x0F, 0x22, 0xC0];
const HLT = [0xF4];
const LOAD = (at: number): number[] => [0x66, 0xA1, at & 0xFF, at >> 8]; // MOV EAX, [at]
const LOAD8 = (at: number): number[] => [0xA0, at & 0xFF, at >> 8]; // MOV AL, [at]
const STORE = (at: number): number[] => [0x66, 0xA3, at & 0xFF, at >> 8]; // MOV [at], EAX
const MOV_EAX = (v: number): number[] => [0x66, 0xB8, v & 0xFF, (v >>> 8) & 0xFF, (v >>> 16) & 0xFF, v >>> 24];

// Runs `code` at 0:1000h (reached by a far jump from the reset vector at FFF0h) until it halts, with `memory` set
// (address to bytes) and the inputs that `inputs` gives each clock; returns its data transfers, every transfer, the
// final memory and registers.
function run(code: number[], inputs: (t: number, m: Session['machine']) => Inputs = () => ({ ken: 1, burst: 1 }), memory: Record<number, number[]> = {}) {
  const s = new Session(design, compiled);
  const m = s.machine;
  const ram = new Uint32Array(65536);
  ram.set([0xEA, 0x00, 0x10, 0x00, 0x00], 0xFFF0);
  ram.set(code, 0x1000);
  for (const [a, bytes] of Object.entries(memory)) ram.set(bytes, Number(a));
  m.writeMemory(m.memSlot('ram'), ram);
  const all: Transfer[] = [];
  const sig = (n: string): number => Number(m.signal(n));
  const reg = (n: string): number => Number(m.regValue(m.regSlot(n)));
  let t1 = false;
  let t = 0;
  // Until it halts with the bus idle and every write buffer written.
  for (; t < 20000 && !(reg('cpu.es') === 6 && reg('cpu.bt') === 0 && reg('cpu.wb_c') === 0); t++) {
    const given = { ken: 0, burst: 0, waits: 0, bs16: 0, eads: 0, eaddr: 0, flush: 0, a20m: 0, ...inputs(t, m) };
    for (const [k, v] of Object.entries(given)) s.setInput(k, BigInt(v));
    m.settle();
    const bt = reg('cpu.bt');
    if (bt === 2 && (sig('cpu.ready') === 1 || sig('cpu.brdy') === 1)) {
      const kind = sig('cpu.code_fetch') === 1 ? 'CODE' : (sig('cpu.io') === 1 ? 'IO' : 'MEM') + (sig('cpu.wr') === 1 ? 'W' : 'R');
      all.push({ kind, addr: sig('cpu.addr') & 0xFFFF, be: sig('cpu.be'), blast: sig('cpu.blast'), pcd: sig('cpu.pcd'), pwt: sig('cpu.pwt'), first: t1, at: t });
      t1 = false;
    }
    if (bt === 1) t1 = true;
    s.run(1);
  }
  assert.ok(t < 20000, 'the program halts');
  const out = new Uint32Array(65536);
  m.copyMemory(m.memSlot('ram'), out);
  return {
    all,
    data: all.filter((x) => x.kind !== 'CODE'),
    mem: (a: number): number => out[a],
    reg: (i: number): number => Number(m.memValue(m.memSlot('cpu.r'), i)),
    clocks: t,
  };
}

const addrs = (xs: Transfer[]): number[] => xs.map((x) => x.addr);

test('DS 5.3, 7.2.3: a cacheable read (KEN# 1, CD 0) fills its 16-byte line; a read of any byte of that line then makes no bus cycle', () => {
  const r = run([...ENABLE, ...LOAD(0x2004), ...LOAD(0x2004), ...LOAD(0x2008), ...LOAD8(0x200F), ...LOAD(0x2010), ...HLT]);
  assert.deepEqual(addrs(r.data), [0x2004, 0x2000, 0x200C, 0x2008, 0x2010, 0x2014, 0x2018, 0x201C]);
});

test('DS 7.2.4.2, Table 7.7: a line fill takes the line\'s doublewords in the order its first address gives (0-4-8-C, 4-0-C-8, 8-C-0-4, C-8-4-0)', () => {
  for (const [first, order] of [[0x2000, [0, 4, 8, 0xC]], [0x2014, [4, 0, 0xC, 8]], [0x2028, [8, 0xC, 0, 4]], [0x203C, [0xC, 8, 4, 0]]] as const) {
    const r = run([...ENABLE, ...LOAD(first), ...HLT]);
    assert.deepEqual(addrs(r.data), order.map((o) => (first & ~0xF) + o), `a fill from ${first.toString(16)}h`);
  }
});

test('DS 7.2.2.1, 7.2.3.3, Figure 7.12: a line fill answered with BRDY# is one cycle of four transfers, a clock each after the first; with RDY#, four cycles (Figure 7.11)', () => {
  const b = run([...ENABLE, ...LOAD(0x2000), ...HLT]).data;
  assert.deepEqual(b.map((x) => x.first), [true, false, false, false]);
  assert.deepEqual(b.slice(1).map((x, k) => x.at - b[k].at), [1, 1, 1]);
  const r = run([...ENABLE, ...LOAD(0x2000), ...HLT], () => ({ ken: 1, burst: 0 })).data;
  assert.deepEqual(r.map((x) => x.first), [true, true, true, true]);
  assert.deepEqual(r.slice(1).map((x, k) => x.at - r[k].at), [2, 2, 2]);
  assert.deepEqual(addrs(r), [0x2000, 0x2004, 0x2008, 0x200C], 'non-burst fills follow Table 7.7 too');
});

test('DS 6.2.7, 7.2.2.2, HRM 3.2.2.2: BLAST# is inactive in every transfer of a line fill but its last, and active in a single transfer', () => {
  const fill = run([...ENABLE, ...LOAD(0x2000), ...HLT]).data;
  assert.deepEqual(fill.map((x) => x.blast), [0, 0, 0, 1]);
  const single = run([...ENABLE, ...LOAD(0x2000), ...HLT], () => ({ ken: 0, burst: 1 })).data;
  assert.deepEqual(single.map((x) => x.blast), [1]);
});

test('DS 6.2.11, 7.2.3.1: the first transfer of a line fill is taken on the whole bus, whatever its byte enables: a byte read fills its doubleword\'s other bytes', () => {
  const r = run([...ENABLE, ...LOAD8(0x2001), ...LOAD(0x2000), ...HLT], () => ({ ken: 1, burst: 1 }), { 0x2000: [0x11, 0x22, 0x33, 0x44] });
  assert.deepEqual(r.data.map((x) => [x.addr, x.be]), [[0x2000, 0b0010], [0x2004, 0xF], [0x2008, 0xF], [0x200C, 0xF]]);
  assert.equal(r.reg(0) >>> 0, 0x44332211);
});

test('DS 7.2.3: KEN# inactive (a non-cacheable read) gives one transfer and nothing cached; KEN# inactive in the clock before the last ready keeps the line out of the cache', () => {
  const none = run([...ENABLE, ...LOAD(0x2000), ...LOAD(0x2000), ...HLT], () => ({ ken: 0, burst: 1 }));
  assert.deepEqual(addrs(none.data), [0x2000, 0x2000]);
  // KEN# 1 for the first transfer (in the clock before it), then 0 from the third transfer's clock on.
  const dropped = run([...ENABLE, ...LOAD(0x2000), ...LOAD(0x2000), ...HLT], (_t, m) => ({ ken: Number(m.regValue(m.regSlot('cpu.xf_k'))) >= 2 ? 0 : 1, burst: 1 }));
  assert.deepEqual(addrs(dropped.data), [0x2000, 0x2004, 0x2008, 0x200C, 0x2000, 0x2004, 0x2008, 0x200C], 'the line is read again');
});

test('DS Table 5.1, 5.2: with CD 1 (as at reset) no line is filled; lines already cached are still read from the cache', () => {
  const off = run([...LOAD(0x2000), ...LOAD(0x2000), ...HLT]);
  assert.deepEqual(addrs(off.data), [0x2000, 0x2000]);
  // Fill, then set CD (MOV EAX, CR0; OR EAX, 40000000h; MOV CR0, EAX): the cached line still hits, another line is
  // read with no fill.
  const CD = [0x0F, 0x20, 0xC0, 0x66, 0x0D, 0x00, 0x00, 0x00, 0x40, 0x0F, 0x22, 0xC0];
  const later = run([...ENABLE, ...LOAD(0x2000), ...CD, ...LOAD(0x2004), ...LOAD(0x2100), ...LOAD(0x2100), ...HLT]);
  assert.deepEqual(addrs(later.data), [0x2000, 0x2004, 0x2008, 0x200C, 0x2100, 0x2100]);
});

test('DS 5.1, 5.3: the cache is write-through: a write that hits updates the line and is written on the bus; a write that misses fills nothing', () => {
  const r = run([...ENABLE, ...LOAD(0x2000), ...MOV_EAX(0x55667788), ...STORE(0x2000), ...LOAD(0x2000), 0x66, 0x89, 0xC3, ...STORE(0x2100), ...LOAD(0x2100), ...HLT]);
  assert.deepEqual(r.data.map((x) => [x.kind, x.addr]), [
    ['MEMR', 0x2000], ['MEMR', 0x2004], ['MEMR', 0x2008], ['MEMR', 0x200C],
    ['MEMW', 0x2000], ['MEMW', 0x2100],
    ['MEMR', 0x2100], ['MEMR', 0x2104], ['MEMR', 0x2108], ['MEMR', 0x210C],
  ]);
  assert.equal(r.reg(3) >>> 0, 0x55667788, 'the write that hit is read back from the cache');
  assert.equal(r.mem(0x2003), 0x55);
});

test('DS Table 5.1: with CD 1 and NW 1, a write that hits updates the line and makes no bus cycle', () => {
  const NW = [0x0F, 0x20, 0xC0, 0x66, 0x0D, 0x00, 0x00, 0x00, 0x60, 0x0F, 0x22, 0xC0]; // OR EAX, 60000000h
  const r = run([...ENABLE, ...LOAD(0x2000), ...NW, ...MOV_EAX(0x55667788), ...STORE(0x2000), ...LOAD(0x2000), 0x66, 0x89, 0xC3, ...HLT]);
  assert.deepEqual(addrs(r.data), [0x2000, 0x2004, 0x2008, 0x200C]);
  assert.equal(r.reg(3) >>> 0, 0x55667788);
  assert.equal(r.mem(0x2000), 0, 'memory is not written');
});

test('DS 5.5, Figure 5.2: a line goes to the set\'s first line not valid, else to the one the pseudo-LRU bits choose', () => {
  // Five lines of set 0 (2 KiB apart): A, B, C and D fill lines 0 to 3; a hit on A; then E replaces C (B0 says lines
  // 2 and 3 were used less recently than A's pair, and B2 that line 2 was used less recently than line 3).
  const [A, B, C, D, E] = [0x2000, 0x2800, 0x3000, 0x3800, 0x4000];
  const r = run([...ENABLE, ...[A, B, C, D].flatMap(LOAD), ...LOAD(A), ...LOAD(E), ...[A, B, D].flatMap(LOAD), ...LOAD(C), ...HLT]);
  assert.deepEqual(r.data.filter((x) => (x.addr & 0xF) === 0).map((x) => x.addr), [A, B, C, D, E, C], 'A, B and D hit after E; C is read again');
});

test('DS 5.6, 6.2.12, 7.2.3: with paging off, CR3\'s PCD keeps reads out of the cache, and the PCD and PWT pins are CR3\'s (PCD 1 while CD is 1)', () => {
  // MOV EAX, 18h (PCD and PWT); MOV CR3, EAX.
  const r = run([...ENABLE, ...MOV_EAX(0x18), 0x0F, 0x22, 0xD8, ...LOAD(0x2000), ...LOAD(0x2000), ...HLT]);
  assert.deepEqual(r.data.map((x) => [x.addr, x.pcd, x.pwt]), [[0x2000, 1, 1], [0x2000, 1, 1]]);
  const reset = run([...LOAD(0x2000), ...HLT]);
  assert.deepEqual(reset.data.map((x) => [x.pcd, x.pwt]), [[1, 0]], 'CD 1 drives PCD high');
});

test('DS 5.7: INVD and WBINVD invalidate every line; INVLPG empties a TLB entry and leaves the cache as it is', () => {
  for (const op of [0x08, 0x09]) {
    const r = run([...ENABLE, ...LOAD(0x2000), 0x0F, op, ...LOAD(0x2000), ...HLT]);
    assert.deepEqual(addrs(r.data), [0x2000, 0x2004, 0x2008, 0x200C, 0x2000, 0x2004, 0x2008, 0x200C]);
  }
  const inv = run([...ENABLE, ...LOAD(0x2000), 0x0F, 0x01, 0x3E, 0x00, 0x20, ...LOAD(0x2000), ...HLT]);
  assert.deepEqual(addrs(inv.data), [0x2000, 0x2004, 0x2008, 0x200C]);
});

test('DS 6.2.11, 5.7: FLUSH# asserted for one clock invalidates every line', () => {
  let filled = -1;
  const r = run([...ENABLE, ...LOAD(0x2000), ...Array(20).fill(0x90), ...LOAD(0x2004), ...HLT], (t, m) => {
    if (filled < 0 && (Number(m.memValue(m.memSlot('cpu.c_valid'), 0)) & 1) === 1) filled = t;
    return { ken: 1, burst: 1, flush: filled >= 0 && t === filled + 2 ? 1 : 0 };
  });
  assert.deepEqual(addrs(r.data), [0x2000, 0x2004, 0x2008, 0x200C, 0x2004, 0x2000, 0x200C, 0x2008]);
});

test('DS 6.2.10, 7.2.8: EADS# invalidates the line that holds the external address, and no other; with CD 1 and NW 1 it invalidates nothing', () => {
  // EADS# for one clock, two clocks after both lines are in the cache (and, for `frozen`, CR0's NW is set).
  const pulse = (at: number, frozen = false) => {
    let filled = -1;
    return (t: number, m: Session['machine']): Inputs => {
      const nw = (Number(m.regValue(m.regSlot('cpu.cr0'))) >>> 29) & 1;
      if (filled < 0 && Number(m.memValue(m.memSlot('cpu.c_valid'), 0x10)) === 0b11 && (!frozen || nw === 1)) filled = t;
      return { ken: 1, burst: 1, eads: filled >= 0 && t === filled + 2 ? 1 : 0, eaddr: at };
    };
  };
  const code = [...ENABLE, ...LOAD(0x2100), ...LOAD(0x2900), ...Array(20).fill(0x90), ...LOAD(0x2108), ...LOAD(0x2908), ...HLT];
  const r = run(code, pulse(0x290C));
  assert.deepEqual(r.data.map((x) => x.addr).filter((a) => (a & 0xF) === 8), [0x2108, 0x2908, 0x2908], 'only the line of 290Ch is read again');
  const NW = [0x0F, 0x20, 0xC0, 0x66, 0x0D, 0x00, 0x00, 0x00, 0x60, 0x0F, 0x22, 0xC0];
  const frozen = run([...ENABLE, ...LOAD(0x2100), ...LOAD(0x2900), ...NW, ...Array(20).fill(0x90), ...LOAD(0x2908), ...HLT], pulse(0x290C, true));
  assert.deepEqual(frozen.data.map((x) => x.addr).filter((a) => (a & 0xF) === 8), [0x2108, 0x2908]);
});

test('DS 6.2.15: A20M# masks address bit 20 before the cache is looked up', () => {
  // DS = FFFFh; MOV EAX, [2010h] (address 102000h), with A20M# asserted: the line of 2000h, cached, answers it.
  const code = [...ENABLE, ...LOAD(0x2000), 0xB8, 0xFF, 0xFF, 0x8E, 0xD8, ...LOAD(0x2010), ...HLT];
  const masked = run(code, () => ({ ken: 1, burst: 1, a20m: 1 }));
  assert.deepEqual(addrs(masked.data), [0x2000, 0x2004, 0x2008, 0x200C]);
  const open = run(code);
  assert.deepEqual(addrs(open.data).slice(4), [0x2000, 0x2004, 0x2008, 0x200C], 'with A20M# inactive, 102000h is another line (read modulo 64 KiB here)');
});

test('HRM 3.2.2.5, DS 7.2.4.2: with BS16#, a line fill moves each doubleword in two transfers before the next (a fill from 104h: 104h, 106h, 100h, 102h, 10Ch, 10Eh, 108h, 10Ah)', () => {
  const r = run([...ENABLE, ...LOAD(0x2104), ...HLT], () => ({ ken: 1, burst: 1, bs16: 1 }));
  assert.deepEqual(r.data.map((x) => x.addr + (x.be === 0b1100 ? 2 : 0)), [0x2104, 0x2106, 0x2100, 0x2102, 0x210C, 0x210E, 0x2108, 0x210A]);
  assert.deepEqual(r.data.map((x) => x.blast), [0, 0, 0, 0, 0, 0, 0, 1]);
});

test('HRM 3.2.2.6, DS 7.2.2: a prefetch reads the aligned 16 bytes of a line as one transfer of four doublewords, cacheable or not', () => {
  // With KEN# inactive, the code at 1000h is read a line at a time, four transfers each, in burst order.
  const r = run([0x90, 0x90, ...HLT], () => ({ ken: 0, burst: 1 }));
  const code = r.all.filter((x) => x.kind === 'CODE');
  assert.deepEqual(code.slice(0, 4).map((x) => [x.addr, x.first]), [[0xFFF0, true], [0xFFF4, false], [0xFFF8, false], [0xFFFC, false]]);
  const at = code.findIndex((x) => x.addr === 0x1000);
  assert.deepEqual(code.slice(at, at + 4).map((x) => [x.addr, x.first]), [[0x1000, true], [0x1004, false], [0x1008, false], [0x100C, false]]);
});

test('DS 6.3, HRM 2.2.2: buffered writes go to the bus in order, and a read that misses goes ahead of them only when each one hits', () => {
  // Writes to a cached line (hits), then a read that misses: the read's line fill comes before the writes. With
  // 3 wait states, the writes are still buffered when the read needs the bus.
  const hits = run([...ENABLE, ...LOAD(0x2000), ...STORE(0x2000), ...STORE(0x2004), ...LOAD(0x2100), ...HLT], () => ({ ken: 1, burst: 1, waits: 3 }));
  assert.deepEqual(hits.data.map((x) => [x.kind, x.addr]).slice(4), [
    ['MEMW', 0x2000], ['MEMR', 0x2100], ['MEMR', 0x2104], ['MEMR', 0x2108], ['MEMR', 0x210C], ['MEMW', 0x2004],
  ]);
  // Writes that miss: the read waits for them.
  const misses = run([...ENABLE, ...STORE(0x3000), ...STORE(0x3004), ...LOAD(0x2100), ...HLT], () => ({ ken: 1, burst: 1, waits: 3 }));
  assert.deepEqual(misses.data.map((x) => [x.kind, x.addr]), [
    ['MEMW', 0x3000], ['MEMW', 0x3004], ['MEMR', 0x2100], ['MEMR', 0x2104], ['MEMR', 0x2108], ['MEMR', 0x210C],
  ]);
});

test('DS 6.3.1, HRM 2.2.4: an I/O write is not buffered: it waits for the buffered writes, and the instruction after it waits for its cycle', () => {
  // MOV [3000h], EAX; MOV [3004h], EAX; OUT 80h, AL; MOV [3008h], EAX, with 3 wait states.
  const r = run([...ENABLE, ...STORE(0x3000), ...STORE(0x3004), 0xE6, 0x80, ...STORE(0x3008), ...HLT], () => ({ ken: 1, burst: 1, waits: 3 }));
  assert.deepEqual(r.data.map((x) => [x.kind, x.addr]), [['MEMW', 0x3000], ['MEMW', 0x3004], ['IOW', 0x80], ['MEMW', 0x3008]]);
});

test('DS 6.3: four write buffers: the EU goes on past up to four writes that the bus has not yet written', () => {
  // Five writes with 7 wait states each: the EU finishes the fourth before the first is written, and waits on the
  // fifth until a buffer is free.
  const stores = [0x3000, 0x3004, 0x3008, 0x300C, 0x3010].flatMap(STORE);
  let done: number[] = [];
  const r = run([...ENABLE, ...stores, ...HLT], (t, m) => {
    if (m.signal('cpu.done') === 1n) done.push(t);
    return { ken: 1, burst: 1, waits: 7 };
  });
  const writes = r.data.filter((x) => x.kind === 'MEMW').map((x) => x.at);
  done = done.slice(-5); // the five stores' ends (the HLT halts, and has no end)
  assert.ok(done[3] < writes[0], `the fourth store ends (${done[3]}) before the first write is on the bus (${writes[0]})`);
  assert.ok(done[4] > writes[0], `the fifth waits for a buffer (${done[4]}, ${writes[0]})`);
});

test('i486 Programmer\'s Reference Manual (1990), chapter 26: with code and operands in the cache, instructions take the counts that assume hits', () => {
  // MOV BX, 600h; MOV CX, 2; then 12 copies of the instruction, LOOP back once; HLT. The second pass hits for every
  // byte of code and every operand: the clocks between the ends of its copies are the manual's. (A form that only
  // writes memory is left out: every write also goes to the bus, so that 12 in a row are held to the bus's rate once
  // the four write buffers are full, which the manual's counts do not include.)
  const forms: [string, number[], number][] = [
    ['MOV r16,r/m16, memory (26-211)', [0x8B, 0x07], 1],
    ['ADD r16,r/m16, memory (26-24)', [0x03, 0x07], 2],
    ['ADD r/m16,r16, memory (26-24)', [0x01, 0x07], 3],
    ['INC r/m16, memory (26-164)', [0xFF, 0x07], 3],
  ];
  for (const [form, bytes, clocks] of forms) {
    const n = 12;
    const body = Array.from({ length: n }, () => bytes).flat();
    const ends: number[] = [];
    run([...ENABLE, 0xBB, 0x00, 0x06, 0xB9, 0x02, 0x00, ...body, 0xE2, (256 - body.length - 2) & 0xFF, ...HLT], (t, m) => {
      if (m.signal('cpu.done') === 1n) ends.push(t);
      return { ken: 1, burst: 1 };
    });
    const second = ends.slice(-(n + 2), -2);
    const gaps = second.slice(2).map((e, k) => e - second[k + 1]);
    assert.deepEqual(gaps, gaps.map(() => clocks), `${form}: the clocks between the ends of the second pass's copies: ${gaps.join(' ')}`);
  }
});
