// Checks of what generation 4 of the x86 family's description (machines/x86, machines/i486) adds that
// checks/i486-host.ts cannot judge on the host (its system instructions, EFLAGS' AC, CR0's bits, and WP in paging), as
// the i486 Microprocessor Programmer's Reference Manual (1990) states them, and of the 80386 (machines/i387's
// i386_387) where the two differ, so that generation 4 is seen to leave generation 3 as it was: hand-assembled programs on each model's bench (2 MiB of RAM), started at 0:1000h
// from a far jump at the reset vector, run until they halt. They check the description's own behaviour against the
// manual's text; the machine's claims rest on checks/i486-host.ts.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { elaborate, Session } from '../src/index.ts';
import { machineSources } from './load.ts';

const HALTED = 6n; // the EU state of a halted processor (machines/x86/x86.ugm, HALTED)

// Runs `code` at 0:1000h with the bytes of `more` (address, bytes) in memory, on the bench `root` of machine `dir`,
// until it halts; the memory afterwards.
function run(dir: string, root: string, code: number[], more: [number, number[]][] = []): (a: number) => number {
  const s = new Session(elaborate(machineSources(dir), root));
  const m = s.machine;
  const ram = new Uint32Array(2097152);
  ram.set([0xEA, 0x00, 0x10, 0x00, 0x00], 0x1FFFF0);
  ram.set(code, 0x1000);
  for (const [at, bytes] of more) ram.set(bytes, at);
  m.writeMemory(m.memSlot('ram'), ram);
  const es = m.regSlot('cpu.es');
  for (let k = 0; k < 200 && m.regValue(es) !== HALTED; k++) s.run(2000);
  assert.equal(m.regValue(es), HALTED, 'the program halted');
  const out = new Uint32Array(2097152);
  m.copyMemory(m.memSlot('ram'), out);
  return (a) => (out[a] | (out[a + 1] << 8) | (out[a + 2] << 16) | (out[a + 3] << 24)) >>> 0;
}
const I486: [string, string] = ['i486', 'i486_bench'];
const I386: [string, string] = ['i387', 'i387_bench'];
const dw = (v: number): number[] => [v & 0xFF, (v >>> 8) & 0xFF, (v >>> 16) & 0xFF, v >>> 24];
// A real-mode handler at 0:0C00h + 10h times its vector for each vector of `vectors`, which writes the vector at
// 0:0500h and halts.
const handlers = (vectors: number[]): [number, number[]][] => [
  ...vectors.map((v): [number, number[]] => [v * 4, [0x10 * v, 0x0C, 0, 0]]),
  ...vectors.map((v): [number, number[]] => [0x0C00 + 0x10 * v, [0xC6, 0x06, 0x00, 0x05, v, 0xF4]]),
];

// PUSHFD, OR EAX with AC, POPFD, PUSHFD, stored at 508h; CR0 stored at 50Ch; then XADD EBX, ECX (1 + 2) stored at 504h.
const FLAGS_CR0_XADD = [
  0x66, 0x9C, 0x66, 0x58, 0x66, 0x0D, ...dw(0x40000), 0x66, 0x50, 0x66, 0x9D, 0x66, 0x9C, 0x66, 0x58, 0x66, 0xA3, 0x08, 0x05,
  0x0F, 0x20, 0xC0, 0x66, 0xA3, 0x0C, 0x05,
  0x66, 0xB9, ...dw(1), 0x66, 0xBB, ...dw(2), 0x66, 0x0F, 0xC1, 0xCB, 0x66, 0x89, 0x1E, 0x04, 0x05, 0xF4,
];

test('the 80486 runs XADD, keeps EFLAGS\' AC and starts with CR0 60000010h; the 80386 holds AC at 0 and XADD is its invalid opcode', () => {
  const g4 = run(...I486, FLAGS_CR0_XADD, handlers([6]));
  assert.equal(g4(0x500) & 0xFF, 0, 'no fault');
  assert.equal(g4(0x504), 3, 'XADD\'s sum');
  assert.equal(g4(0x508) & 0x40000, 0x40000, 'AC set');
  assert.equal(g4(0x50C), 0x60000010, 'CR0 at reset: CD, NW and ET');
  const g3 = run(...I386, FLAGS_CR0_XADD, handlers([6]));
  assert.equal(g3(0x500) & 0xFF, 6, 'XADD is fault 6 on the 80386');
  assert.equal(g3(0x508) & 0x40000, 0, 'AC held at 0');
  assert.equal(g3(0x504), 0, 'no sum');
});

test('the 80486 faults 13 when CR0 is written with NW set and CD clear, and holds ET at 1', () => {
  // MOV EAX, 00000000h; MOV CR0, EAX; MOV EAX, CR0; [50Ch] = EAX; MOV EAX, 20000000h; MOV CR0, EAX (fault 13).
  const code = [0x66, 0xB8, ...dw(0), 0x0F, 0x22, 0xC0, 0x0F, 0x20, 0xC0, 0x66, 0xA3, 0x0C, 0x05,
    0x66, 0xB8, ...dw(0x20000000), 0x0F, 0x22, 0xC0, 0xF4];
  const g4 = run(...I486, code, handlers([13]));
  assert.equal(g4(0x50C), 0x00000010, 'CD and NW cleared, ET still 1');
  assert.equal(g4(0x500) & 0xFF, 13);
});

test('with CR0\'s NE set, a WAIT after an unmasked exception of the floating-point unit faults 16; with NE clear it does not', () => {
  // FNINIT; FLDCW [600h] (037Bh: ZE unmasked); FLDZ; FLD1; FDIV ST(0), ST(1); WAIT; [504h] = 1; set NE; WAIT.
  const code = [0xDB, 0xE3, 0xD9, 0x2E, 0x00, 0x06, 0xD9, 0xEE, 0xD9, 0xE8, 0xD8, 0xF1, 0x9B,
    0xC6, 0x06, 0x04, 0x05, 0x01,
    0x0F, 0x20, 0xC0, 0x66, 0x83, 0xC8, 0x20, 0x0F, 0x22, 0xC0, 0x9B, 0xC6, 0x06, 0x08, 0x05, 0x01, 0xF4];
  const g4 = run(...I486, code, [...handlers([16]), [0x600, [0x7B, 0x03]]]);
  assert.equal(g4(0x504) & 0xFF, 1, 'the first WAIT went on');
  assert.equal(g4(0x500) & 0xFF, 16, 'the second faulted 16');
  assert.equal(g4(0x508) & 0xFF, 0, 'and did not go on');
});

// Protected mode with paging: a flat code segment (8) and data segment (10h) in a GDT at 600h; an IDT at 700h whose
// entry 14 is a 32-bit interrupt gate to 3000h; a page directory at 10000h whose first entry is the table at 11000h,
// which maps the first 2 MiB to themselves, writable, but for page 20000h, read-only; then 32-bit code at 2000h.
function paged(code32: number[], more: [number, number[]][] = []): [number, number[]][] {
  const table: number[] = [];
  for (let i = 0; i < 512; i++) table.push(...dw((i << 12) | (i === 0x20 ? 1 : 3)));
  return [
    [0x600, [0, 0, 0, 0, 0, 0, 0, 0, 0xFF, 0xFF, 0, 0, 0, 0x9A, 0xCF, 0, 0xFF, 0xFF, 0, 0, 0, 0x92, 0xCF, 0]],
    [0x6F0, [0x17, 0, 0x00, 0x06, 0, 0]],
    [0x6F8, [0x7F, 0, 0x00, 0x07, 0, 0]],
    [0x700 + 14 * 8, [0x00, 0x30, 0x08, 0x00, 0x00, 0x8E, 0x00, 0x00]],
    [0x10000, dw(0x11003)],
    [0x11000, table],
    // Fault 14: its error code at 500h and CR2 at 504h, then HLT.
    [0x3000, [0x58, 0xA3, ...dw(0x500), 0x0F, 0x20, 0xD0, 0xA3, ...dw(0x504), 0xF4]],
    // DS, ES and SS 10h, ESP 8000h, then the test.
    [0x2000, [0x66, 0xB8, 0x10, 0x00, 0x8E, 0xD8, 0x8E, 0xC0, 0x8E, 0xD0, 0xBC, ...dw(0x8000), ...code32]],
    ...more,
  ];
}
// CLI; LGDT; LIDT; CR3 = 10000h; CR0 |= PG, PE; JMP 8:2000h.
const ENTER = [0xFA, 0x0F, 0x01, 0x16, 0xF0, 0x06, 0x0F, 0x01, 0x1E, 0xF8, 0x06, 0x66, 0xB8, ...dw(0x10000), 0x0F, 0x22, 0xD8,
  0x0F, 0x20, 0xC0, 0x66, 0x0D, ...dw(0x80000001), 0x0F, 0x22, 0xC0, 0x66, 0xEA, ...dw(0x2000), 0x08, 0x00];

test('with CR0\'s WP set, the 80486 faults 14 at a write at level 0 to a read-only page; with WP clear, and on the 80386, the write is made', () => {
  // [20000h] = 11111111h; CR0 |= WP; [20004h] = 22222222h; [508h] = 1; HLT.
  const code32 = [0xC7, 0x05, ...dw(0x20000), ...dw(0x11111111), 0x0F, 0x20, 0xC0, 0x0D, ...dw(0x10000), 0x0F, 0x22, 0xC0,
    0xC7, 0x05, ...dw(0x20004), ...dw(0x22222222), 0xC6, 0x05, ...dw(0x508), 0x01, 0xF4];
  const g4 = run(...I486, ENTER, paged(code32));
  assert.equal(g4(0x20000), 0x11111111, 'the write with WP clear');
  assert.equal(g4(0x500), 3, 'fault 14: present, a write, at supervisor level');
  assert.equal(g4(0x504), 0x20004, 'CR2');
  assert.equal(g4(0x20004), 0, 'not written');
  const g3 = run(...I386, ENTER, paged(code32));
  assert.equal(g3(0x20004), 0x22222222, 'the 80386 writes');
  assert.equal(g3(0x508) & 0xFF, 1);
});

test('INVLPG empties the TLB\'s entry for its page, and a page table entry changed without it is not seen', () => {
  // EAX = [21000h]; the table entry of page 21000h made 22000h's; [508h] = [21000h] (the TLB's); INVLPG [21000h];
  // [50Ch] = [21000h] (the new mapping's).
  const code32 = [0xA1, ...dw(0x21000), 0xC7, 0x05, ...dw(0x11000 + 0x21 * 4), ...dw(0x22003),
    0xA1, ...dw(0x21000), 0xA3, ...dw(0x508), 0x0F, 0x01, 0x3D, ...dw(0x21000), 0xA1, ...dw(0x21000), 0xA3, ...dw(0x50C), 0xF4];
  const g4 = run(...I486, ENTER, paged(code32, [[0x21000, dw(0xAAAAAAAA)], [0x22000, dw(0xBBBBBBBB)]]));
  assert.equal(g4(0x508), 0xAAAAAAAA, 'the TLB\'s mapping');
  assert.equal(g4(0x50C), 0xBBBBBBBB, 'after INVLPG, the table\'s');
});

// The manual's IRET looks at VM before NT: in virtual-8086 mode with IOPL 3 it pops IP, CS and the flags also when NT is
// set, and does not return to the task that the TSS names (here none, so that would be fault 10). Level 0 enters
// virtual-8086 mode by an IRETD whose flags set VM, IOPL 3 and NT; the program there returns by an IRET to its last two
// instructions, and its HLT is fault 13, which ends the run.
test('in virtual-8086 mode with NT set, IRET returns to the CS:IP on the stack', () => {
  const enter = [0xFA, 0x0F, 0x01, 0x16, 0xF0, 0x06, 0x0F, 0x01, 0x1E, 0xF8, 0x06, 0x0F, 0x20, 0xC0, 0x66, 0x0D, ...dw(1),
    0x0F, 0x22, 0xC0, 0x66, 0xEA, ...dw(0x2000), 0x08, 0x00];
  const push = (v: number): number[] => [0x68, ...dw(v)];
  // LTR 18h; GS, FS, DS, ES and SS 0, ESP 7000h, the flags, CS 0, EIP 4000h; IRETD.
  const code32 = [0x66, 0xB8, 0x18, 0x00, 0x0F, 0x00, 0xD8, ...[0, 0, 0, 0, 0, 0x7000, 0x27002, 0, 0x4000].flatMap(push), 0xCF];
  // PUSHF; PUSH CS; PUSH 4010h; IRET; then at 4010h MOV BYTE [504h], 1; HLT.
  const code86 = [0x9C, 0x0E, 0x68, 0x10, 0x40, 0xCF];
  const gate = (offset: number): number[] => [offset & 0xFF, offset >> 8, 0x08, 0x00, 0x00, 0x8E, 0x00, 0x00];
  const handler = (vector: number): number[] => [0x36, 0xC6, 0x05, ...dw(0x500), vector, 0xF4];
  for (const model of [I386, I486]) {
    const after = run(...model, enter, paged(code32, [
      [0x618, [0x67, 0, 0x00, 0x09, 0, 0x89, 0, 0]],
      [0x6F0, [0x1F, 0, 0x00, 0x06, 0, 0]],
      [0x700 + 10 * 8, gate(0x3100)],
      [0x700 + 13 * 8, gate(0x3200)],
      [0x904, [...dw(0x8000), ...dw(0x10)]],
      [0x3100, handler(10)],
      [0x3200, handler(13)],
      [0x4000, code86],
      [0x4010, [0xC6, 0x06, 0x04, 0x05, 0x01, 0xF4]],
    ]));
    assert.equal(after(0x504) & 0xFF, 1, `${model[0]}: the instruction that IRET returned to ran`);
    assert.equal(after(0x500) & 0xFF, 13, `${model[0]}: HLT at level 3 is fault 13`);
  }
});

// Generation 4 changes nothing of the 80386's: CMPXCHG and BSWAP (as XADD, above) are its invalid opcode, and CR0
// written with the 80486's bits (NE, WP, AM, NW without CD) holds none of them and is no fault.
test('on the 80386, CMPXCHG and BSWAP are fault 6, and CR0 holds none of the 80486\'s bits', () => {
  for (const instruction of [[0x0F, 0xB1, 0xCB], [0x0F, 0xB0, 0xCB], [0x66, 0x0F, 0xCB]]) {
    const g3 = run(...I386, [...instruction, 0xC6, 0x06, 0x04, 0x05, 0x01, 0xF4], handlers([6]));
    assert.equal(g3(0x500) & 0xFF, 6, `${instruction.map((b) => b.toString(16)).join(' ')}: fault 6`);
    assert.equal(g3(0x504) & 0xFF, 0, 'and nothing after it');
  }
  // MOV EAX, 20050020h (NW, AM, WP, NE); MOV CR0, EAX; MOV EAX, CR0; [50Ch] = EAX.
  const code = [0x66, 0xB8, ...dw(0x20050020), 0x0F, 0x22, 0xC0, 0x0F, 0x20, 0xC0, 0x66, 0xA3, 0x0C, 0x05, 0xF4];
  const g3 = run(...I386, code, handlers([13]));
  assert.equal(g3(0x500) & 0xFF, 0, 'no fault');
  assert.equal(g3(0x50C), 0x7FFF0000, 'the 80386\'s CR0: bits 16 to 30 read as 1, ET as written (0), the rest clear');
});
