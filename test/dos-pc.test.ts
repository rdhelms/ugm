// Checks of the PC AT's keyboard controller (machines/i8042) with the keyboard behind it (machines/dos-pc/keyboard.ugm),
// of the 80386's reset (machines/x86), and of the word transfers of the board's second DMA controller, driving their
// pins from here, the board's EADS# for DMA writes into memory that an 80486's cache holds, the board's path from the
// 80387's ERROR# to IRQ 13, and the IDE card's from the drive's INTRQ to IRQ 14. They check these descriptions' own behaviour as the descriptions state it; the claims of
// machines/dos-pc and machines/i8042 rest on checks/dos-pc-rombios.ts and the checks beside it.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { elaborate, Session } from '../src/index.ts';
import { compiled } from '../src/compile.ts';
import { machineDesign, machineSources, root } from './load.ts';
import { Asm, mem } from '../checks/asm86.ts';
import { svgaBios, vgaBios } from '../checks/egabios.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../src/sha256.ts';
import { blankHardDisk, BOOT_ACTIVE, readFile, volumeStart } from '../web/fat.ts';
import { lighterChoice, makeStorages, parseSetups, rootWith, zipFolder } from '../web/setup.ts';
import { servedBytes, servedMedium, setupsOf } from '../web/build.ts';
import { cacheStartRom, ROMBIOS_SHA256 } from '../checks/dos-pc-rombios.ts';
import { hardDiskFirst } from '../checks/dos-pc-media.ts';
import { mouseFolder, MOUSE_RESET, MOUSE_STATE } from './ibmpc.ts';

// The controller and the keyboard, wired as the board wires them.
const BENCH = `
component kbd_bench {
  in a: u1;
  in rd: u1;
  in wr: u1;
  in din: u8;
  in keys: u84;
  out dout: u8;
  out irq: u1;
  out a20: u1;
  out rc: u1;
  inst kbc: i8042;
  inst kb: at_keyboard;
  comb {
    kbc.a = a;
    kbc.rd = rd;
    kbc.wr = wr;
    kbc.din = din;
    kbc.inport = 0xB0;
    kbc.kbd_in = kb.data;
    kbc.kbd_ready = kb.ready;
    kb.keys = keys;
    kb.byte_in = kbc.kbd_out;
    kb.send = kbc.kbd_send;
    kb.take = kbc.kbd_take;
    dout = kbc.dout;
    irq = kbc.irq;
    a20 = kbc.a20;
    rc = kbc.rc;
  }
}`;

function bench() {
  const s = new Session(elaborate([...machineSources('dos-pc'), { file: 'bench.ugm', text: BENCH }], 'kbd_bench'));
  const m = s.machine;
  const out = (name: string): number => {
    m.settle();
    return Number(m.signal(name));
  };
  const write = (a: number, x: number): void => {
    s.setInput('a', BigInt(a));
    s.setInput('din', BigInt(x));
    s.setInput('wr', 1n);
    s.run(1);
    s.setInput('wr', 0n);
    s.run(2);
  };
  const read = (a: number): number => {
    s.setInput('a', BigInt(a));
    s.setInput('rd', 1n);
    const v = out('dout');
    s.run(1);
    s.setInput('rd', 0n);
    s.run(2);
    return v;
  };
  // Every byte the controller gives, while its output buffer fills within a few ticks.
  const drain = (): number[] => {
    const got: number[] = [];
    for (let k = 0; k < 40; k++) {
      if (read(1) & 1) got.push(read(0));
      else s.run(1);
    }
    return got;
  };
  return { s, out, write, read, drain };
}

test('the 8042 answers its self-test, interface test and command byte, and passes the keyboard\'s answers to a reset and to identify', () => {
  const b = bench();
  b.write(1, 0xAA);
  assert.deepEqual(b.drain(), [0x55]);
  b.write(1, 0xAB);
  assert.deepEqual(b.drain(), [0x00]);
  b.write(1, 0x60);
  b.write(0, 0x45);
  b.write(1, 0x20);
  assert.deepEqual(b.drain(), [0x45]);
  assert.equal(b.read(1) & 0x0C, 0x0C, 'the system flag, and the last write to the command port');
  b.write(1, 0x60);
  b.write(0, 0x00); // no translation: the keyboard's own bytes
  b.write(0, 0xFF);
  assert.deepEqual(b.drain(), [0xFA, 0xAA]);
  b.write(0, 0xF2);
  assert.deepEqual(b.drain(), [0xFA, 0xAB, 0x83]);
  b.write(0, 0xEE);
  assert.deepEqual(b.drain(), [0xEE]);
});

test('the keyboard sends a key\'s set 2 code, and F0h before it when released; the 8042 translates them to set 1 when asked', () => {
  const b = bench();
  b.write(1, 0x60);
  b.write(0, 0x00);
  b.s.setInput('keys', 1n << 29n); // A (set 1: 1Eh; set 2: 1Ch)
  assert.deepEqual(b.drain(), [0x1C]);
  b.s.setInput('keys', 0n);
  assert.deepEqual(b.drain(), [0xF0, 0x1C]);
  b.write(1, 0x60);
  b.write(0, 0x41); // translation, and the interrupt
  b.s.setInput('keys', 1n << 64n); // F7 (set 1: 41h; set 2: 83h)
  b.s.run(4);
  assert.equal(b.out('irq'), 1);
  assert.deepEqual(b.drain(), [0x41]);
  b.s.setInput('keys', 0n);
  assert.deepEqual(b.drain(), [0xC1]);
  b.s.setInput('keys', 1n << 0n); // Esc
  b.s.run(4);
  b.s.setInput('keys', 0n);
  assert.deepEqual(b.drain(), [0x01, 0x81]);
});

test('the 8042\'s output port drives the A20 gate and the reset request; command FEh pulses the reset for one tick', () => {
  const b = bench();
  assert.equal(b.out('a20'), 1, 'A20 is open at power-on');
  assert.equal(b.out('rc'), 0);
  b.write(1, 0xD1);
  b.write(0, 0xDD);
  assert.equal(b.out('a20'), 0);
  b.write(1, 0xD0);
  assert.deepEqual(b.drain(), [0xDD]);
  b.s.setInput('a', 1n);
  b.s.setInput('din', 0xFEn);
  b.s.setInput('wr', 1n);
  b.s.run(1);
  b.s.setInput('wr', 0n);
  assert.equal(b.out('rc'), 1);
  b.s.run(1);
  assert.equal(b.out('rc'), 0);
});

// The 80386 of the ROM bench (machines/i386/rom-bench.ugm) with a reset input: a program that sets a register and
// shuts down, and a reset that starts it again.
const RESET_BENCH = `
component reset_bench {
  in reset: u1;
  out shut: u1;
  inst cpu: i386;
  mem rom: u8[16];
  comb {
    cpu.intr = 0;
    cpu.nmi = 0;
    cpu.hold = 0;
    cpu.reset = reset;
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
    let a: u4 = cpu.addr[3:0];
    cpu.din = cpu.io == 1 ? 32'hFFFFFFFF : cat(rom[a + 3], rom[a + 2], rom[a + 1], rom[a]);
    shut = cpu.shut;
  }
}`;

test('the 80386 shuts down at a fault while a double fault is delivered, and a reset starts it at FFFFFFF0h with its general registers kept', () => {
  const s = new Session(elaborate([...machineSources('i386'), { file: 'bench.ugm', text: RESET_BENCH }], 'reset_bench'));
  const m = s.machine;
  // At FFFFFFF0h: INC BX; LIDT CS:[0FFFAh] (6 bytes of 0 at FFFFFFFAh: a limit of 0); INT 3, whose vector is past
  // that limit.
  const rom = new Uint32Array(16);
  rom.set([0x43, 0x2E, 0x0F, 0x01, 0x1E, 0xFA, 0xFF, 0xCC, 0, 0, 0, 0, 0, 0, 0, 0]);
  m.writeMemory(m.memSlot('rom'), rom);
  const shutAfter = (): number => {
    for (let t = 0; t < 2000; t++) {
      s.run(1);
      m.settle();
      if (Number(m.signal('shut')) === 1) return t;
    }
    return -1;
  };
  assert.notEqual(shutAfter(), -1, 'INT 3 with an IDT limit of 0 shuts the processor down');
  const bx = (): number => Number(m.memValue(m.memSlot('cpu.r'), 3));
  assert.equal(bx(), 1);
  s.setInput('reset', 1n);
  s.run(3);
  m.settle();
  assert.equal(Number(m.signal('shut')), 0, 'the reset ends the shutdown');
  s.setInput('reset', 0n);
  assert.notEqual(shutAfter(), -1, 'and the program runs again from FFFFFFF0h');
  assert.equal(bx(), 2, 'BX was kept, and incremented again');
});

// The board's second 8237A moves words: channel 5, programmed by a program in the BIOS ROM, writes the word a card
// gives (`card_dout`) at its address shifted left by one, with page register 8Bh's bits 7..1 above, twice.
test('the board\'s channel 5 moves the card\'s words into memory at twice its address, with page register 8Bh above', () => {
  const s = new Session(elaborate(machineSources('dos-pc'), 'at_board'));
  const m = s.machine;
  const prog = new Asm(0xF000);
  const out = (port: number, v: number): void => { prog.mov('al', v).out(port, 'al'); };
  out(0xD8, 0); // the flip-flop cleared
  out(0xC4, 0x00); out(0xC4, 0x08); // channel 5's address: 0800h (words), byte 001000h of its page
  out(0xC6, 0x01); out(0xC6, 0x00); // its count: 1 (two words)
  out(0x8B, 0x12); // page register: bits 7..1 are A23..A17 (A16 not given): 120000h
  out(0xD6, 0x45); // channel 5: single mode, write to memory
  out(0xD4, 0x01); // channel 5 unmasked
  prog.label('wait').jmp('wait');
  const code = prog.build();
  const rom = new Uint32Array(65536);
  rom.set(code, 0xF000);
  rom.set([0xEA, 0x00, 0xF0, 0x00, 0xF0], 0xFFF0); // at FFFF0h: JMP F000:F000
  m.writeMemory(m.memSlot('bios'), rom);
  s.setInput('card_dout', 0xBEEFn);
  s.run(2000);
  s.setInput('card_drq', 1n << 5n);
  s.run(400);
  const ram = (a: number): number => Number(m.memValue(m.memSlot('ram'), a));
  assert.deepEqual([0x121000, 0x121001, 0x121002, 0x121003].map(ram), [0xEF, 0xBE, 0xEF, 0xBE]);
  assert.equal(ram(0x121004), 0, 'the count ended after two words');
});

// With an 80486 (GEN 4) the board names each DMA write's address on EADS#, so that the line of the processor's cache
// that holds it is invalidated (the i486 data sheet, 6.2.10 and 7.2.8): a program in the BIOS ROM turns the cache on
// (CR0's CD and NW cleared), reads the word at 1000h (its line is filled: the RAM there is cacheable, KEN#), and
// programs channel 5 to write the card's word there; it then reads 1000h again until the word changes (at most 3000
// times, each a hit while the line stays in the cache) and keeps what it read last at 3000h. Without the
// invalidation it would read the cached word every time.
test('with an 80486, a DMA write to memory that the cache holds invalidates the line: the program reads the DMA\'s word', () => {
  const s = new Session(elaborate(machineSources('dos-pc'), 'at_board(GEN = 4)'));
  const m = s.machine;
  const prog = new Asm(0xF000);
  prog.db(0x0F, 0x20, 0xC0, 0x66, 0x25, 0xFF, 0xFF, 0xFF, 0x9F, 0x0F, 0x22, 0xC0); // CR0's CD and NW cleared
  prog.mov('ax', 0).mov('ds', 'ax').mov('ax', mem('', 0x1000));
  const out = (port: number, v: number): void => { prog.mov('al', v).out(port, 'al'); };
  out(0xD8, 0); // the flip-flop cleared
  out(0xC4, 0x00); out(0xC4, 0x08); // channel 5's address: 0800h (words), byte 001000h of its page
  out(0xC6, 0x00); out(0xC6, 0x00); // its count: 0 (one word)
  out(0x8B, 0x00); // page register: page 0
  out(0xD6, 0x45); // channel 5: single mode, write to memory
  out(0xD4, 0x01); // channel 5 unmasked
  prog.mov('cx', 3000).label('again').mov('ax', mem('', 0x1000)).cmp('ax', 0x1111).j('jne', 'seen').j('loop', 'again');
  prog.label('seen').mov(mem('', 0x3000), 'ax').label('wait').jmp('wait');
  const rom = new Uint32Array(65536);
  rom.set(prog.build(), 0xF000);
  rom.set([0xEA, 0x00, 0xF0, 0x00, 0xF0], 0xFFF0); // at FFFF0h: JMP F000:F000
  m.writeMemory(m.memSlot('bios'), rom);
  const ram = new Uint32Array(16777216);
  ram.set([0x11, 0x11], 0x1000);
  m.writeMemory(m.memSlot('ram'), ram);
  s.setInput('card_dout', 0xBEEFn);
  s.run(1500);
  assert.equal(Number(m.memValue(m.memSlot('cpu.c_valid'), 0x00)) & 1, 1, 'the line of 1000h is in the cache');
  s.setInput('card_drq', 1n << 5n);
  s.run(30000);
  const at = (a: number): number => Number(m.memValue(m.memSlot('ram'), a));
  assert.deepEqual([at(0x1000), at(0x1001)], [0xEF, 0xBE], 'the DMA wrote the word');
  assert.deepEqual([at(0x3000), at(0x3001)], [0xEF, 0xBE], 'the program read the DMA\'s word, not the cached one');
});

// The board's coprocessor error path: an unmasked exception of the 80387 (1 / 0 with ZE unmasked) sets the latch,
// which asks for IRQ 13 (vector 75h, through the second 8259A) and holds BUSY#; the handler writes port 0F0h (clearing
// both) before its own escape instructions, and the program's WAIT after the exception then completes.
test('an unmasked 80387 exception raises IRQ 13, whose handler clears the error latch at port 0F0h, and the WAIT after it completes', () => {
  const s = new Session(elaborate(machineSources('dos-pc'), 'at_board'));
  const m = s.machine;
  const prog = new Asm(0xF000);
  const out = (port: number, v: number): void => { prog.mov('al', v).out(port, 'al'); };
  prog.db(0xFA, 0x31, 0xC0, 0x8E, 0xD8, 0x8E, 0xD0, 0xBC, 0x00, 0x70); // CLI; DS = SS = 0; SP = 7000h
  prog.db(0xC7, 0x06, 0xD4, 0x01).dw(0xF100); // INT 75h's vector: F000:F100
  prog.db(0xC7, 0x06, 0xD6, 0x01).dw(0xF000);
  out(0x20, 0x11); out(0x21, 0x08); out(0x21, 0x04); out(0x21, 0x01); out(0x21, 0xFB); // IRQ 2 only
  out(0xA0, 0x11); out(0xA1, 0x70); out(0xA1, 0x02); out(0xA1, 0x01); out(0xA1, 0xDF); // IRQ 13 only
  prog.db(0xDB, 0xE3); // FNINIT
  prog.db(0xC7, 0x06, 0x00, 0x06).dw(0x037B); // [600h] = 037Bh: ZE unmasked
  prog.db(0xD9, 0x2E, 0x00, 0x06, 0xD9, 0xEE, 0xD9, 0xE8); // FLDCW [600h]; FLDZ; FLD1
  prog.db(0xFB, 0xD8, 0xF1); // STI; FDIV ST(0), ST(1)
  prog.db(0x90, 0x90, 0x90, 0x90, 0x9B); // NOPs (IRQ 13 is taken); WAIT
  prog.db(0xDD, 0x3E, 0x02, 0x06, 0xC6, 0x06, 0x04, 0x06, 0x01); // FNSTSW [602h]; [604h] = 1
  prog.label('wait').jmp('wait');
  const handler = new Asm(0xF100);
  handler.db(0xFE, 0x06, 0x10, 0x06); // INC BYTE [610h]
  handler.mov('al', 0).out(0xF0, 'al'); // the latch cleared
  handler.db(0xDD, 0x3E, 0x12, 0x06, 0xDB, 0xE2); // FNSTSW [612h]; FNCLEX
  handler.mov('al', 0x20).out(0xA0, 'al').out(0x20, 'al'); // EOI to both
  handler.db(0xCF); // IRET
  const rom = new Uint32Array(65536);
  rom.set(prog.build(), 0xF000);
  rom.set(handler.build(), 0xF100);
  rom.set([0xEA, 0x00, 0xF0, 0x00, 0xF0], 0xFFF0); // at FFFF0h: JMP F000:F000
  m.writeMemory(m.memSlot('bios'), rom);
  s.run(20000);
  const ram = (a: number): number => Number(m.memValue(m.memSlot('ram'), a));
  const word = (a: number): number => ram(a) | (ram(a + 1) << 8);
  assert.equal(ram(0x610), 1, 'the IRQ 13 handler ran once');
  assert.equal(word(0x612) & 0x8084, 0x8084, 'in it, the status word holds ZE, ES and B');
  assert.equal(ram(0x604), 1, 'the program went on past its WAIT');
  assert.equal(word(0x602) & 0x80FF, 0, 'after the handler\'s FNCLEX no exception is pending');
  assert.equal(Number(m.reg('npx_err')), 0, 'the latch is clear');
});

// The board's chips answer at the UM82C206's ports only. A program that looks for a Cyrix processor writes an index to
// port 022h and reads port 023h (SMMU does, the engine of FreeDOS's Freedoom): at a copy of the first 8259A there, the
// index FEh would be its ICW1, after which its interrupts come with wrong vectors.
test('the ports beside those of the board\'s chips read FFh, and a write there changes no chip', () => {
  const beside = [[0x10, 0x1F], [0x22, 0x3F], [0x44, 0x5F], [0x72, 0x7F], [0x90, 0x91], [0x93, 0x9F], [0xA2, 0xBF]].flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, k) => a + k));
  const s = new Session(elaborate(machineSources('dos-pc'), 'at_board'));
  const m = s.machine;
  const prog = new Asm(0xF000);
  prog.db(0xFA, 0x31, 0xC0, 0x8E, 0xD8); // CLI; DS = 0
  prog.mov('al', 0x11).out(0x20, 'al').mov('al', 0x88).out(0x21, 'al').mov('al', 0x04).out(0x21, 'al').mov('al', 0x01).out(0x21, 'al').mov('al', 0xAC).out(0x21, 'al');
  prog.mov('al', 1).out(0x80, 'al'); // the writes begin
  for (const port of beside) prog.mov('al', 0xFE).out(port, 'al');
  beside.forEach((port, k) => prog.db(0xE4, port, 0xA2).dw(0x1000 + k)); // IN AL, port; MOV [1000h + k], AL
  prog.mov('al', 2).out(0x80, 'al');
  prog.label('end').jmp('end');
  const rom = new Uint32Array(65536);
  rom.set(prog.build(), 0xF000);
  rom.set([0xEA, 0x00, 0xF0, 0x00, 0xF0], 0xFFF0); // at FFFF0h: JMP F000:F000
  m.writeMemory(m.memSlot('bios'), rom);
  const stage = (): number => Number(m.memValue(m.memSlot('page'), 0));
  const until = (n: number): void => {
    for (let k = 0; stage() !== n; k++) {
      assert.ok(k < 1000, `the program reaches its stage ${n}`);
      s.run(100);
    }
  };
  const held = ['pic1', 'pic2'].flatMap((c) => ['icw1', 'icw2', 'icw3', 'imr', 'upm', 'init'].map((r) => `${c}.${r}`)).concat('dma1.command', 'dma1.mask', 'dma2.command', 'dma2.mask', 'rtc.index');
  until(1);
  const before = held.map((n) => m.reg(n));
  until(2);
  assert.deepEqual(held.map((n) => m.reg(n)), before);
  beside.forEach((port, k) => assert.equal(Number(m.memValue(m.memSlot('ram'), 0x1000 + k)), 0xFF, `port ${port.toString(16)}h reads FFh`));
});

// The IDE card's path from the drive's INTRQ to IRQ 14 (vector 76h, through the second 8259A): RECALIBRATE with nIEN 0
// interrupts once, and the handler's read of the status register withdraws the request; with nIEN 1 a second
// RECALIBRATE does not interrupt.
test('the IDE drive\'s interrupt request reaches the processor as IRQ 14, withdrawn by the status read and released by nIEN', () => {
  const s = new Session(elaborate(machineSources('dos-pc'), 'dos_pc'));
  const m = s.machine;
  const prog = new Asm(0xF000);
  const out = (port: number, v: number): void => {
    if (port < 0x100) prog.mov('al', v).out(port, 'al');
    else prog.mov('dx', port).mov('al', v).out('dx', 'al');
  };
  prog.db(0xFA, 0x31, 0xC0, 0x8E, 0xD8, 0x8E, 0xD0, 0xBC, 0x00, 0x70); // CLI; DS = SS = 0; SP = 7000h
  prog.db(0xC7, 0x06, 0xD8, 0x01).dw(0xF100); // INT 76h's vector: F000:F100
  prog.db(0xC7, 0x06, 0xDA, 0x01).dw(0xF000);
  out(0x20, 0x11); out(0x21, 0x08); out(0x21, 0x04); out(0x21, 0x01); out(0x21, 0xFB); // IRQ 2 only
  out(0xA0, 0x11); out(0xA1, 0x70); out(0xA1, 0x02); out(0xA1, 0x01); out(0xA1, 0xBF); // IRQ 14 only
  out(0x3F6, 0x00); // nIEN 0
  prog.sti();
  out(0x1F7, 0x10); // RECALIBRATE
  prog.label('first').db(0x80, 0x3E, 0x10, 0x06, 0x00).j('jz', 'first'); // until [610h] is not 0
  out(0x3F6, 0x02); // nIEN 1
  out(0x1F7, 0x10);
  prog.mov('cx', 0x400).label('delay').db(0xE2, 0xFE); // LOOP $: time for an interrupt that does not come
  prog.db(0xC6, 0x06, 0x04, 0x06, 0x01); // [604h] = 1
  prog.label('wait').jmp('wait');
  const handler = new Asm(0xF100);
  handler.db(0xFE, 0x06, 0x10, 0x06); // INC BYTE [610h]
  handler.mov('dx', 0x1F7).in('al', 'dx'); // the status read
  handler.mov('al', 0x20).out(0xA0, 'al').out(0x20, 'al'); // EOI to both
  handler.iret();
  const rom = new Uint32Array(65536);
  rom.set(prog.build(), 0xF000);
  rom.set(handler.build(), 0xF100);
  rom.set([0xEA, 0x00, 0xF0, 0x00, 0xF0], 0xFFF0); // at FFFF0h: JMP F000:F000
  m.writeMemory(m.memSlot('board.bios'), rom);
  s.run(200000);
  const ram = (a: number): number => Number(m.memValue(m.memSlot('board.ram'), a));
  assert.equal(ram(0x604), 1, 'the program reached its end');
  assert.equal(ram(0x610), 1, 'the IRQ 14 handler ran exactly once');
});

// Runs a program on the PC with UGM's VGA BIOS (checks/egabios.ts) and no other: a system BIOS of this test's own, whose
// INT 10h only returns, starts the VGA BIOS and then runs `program`. Gives the reader of the memory that it leaves.
function withVgaBiosAlone(program: (prog: Asm) => void): (address: number) => number {
  const s = new Session(elaborate(machineSources('dos-pc'), 'dos_pc'), compiled);
  const m = s.machine;
  const prog = new Asm(0xF000);
  prog.db(0xFA, 0x31, 0xC0, 0x8E, 0xD8, 0x8E, 0xD0, 0xBC, 0x00, 0x70); // CLI; DS = SS = 0; SP = 7000h
  prog.db(0xC7, 0x06, 0x40, 0x00).dw(0xF100).db(0xC7, 0x06, 0x42, 0x00).dw(0xF000); // INT 10h: an IRET
  prog.db(0x9A).dw(0x0003).dw(0xC000); // CALL FAR C000:0003, the VGA BIOS's start-up
  program(prog);
  prog.db(0xC6, 0x06).dw(0x620).db(1).label('wait').jmp('wait');
  const rom = new Uint32Array(65536);
  rom.set(prog.build(), 0xF000);
  rom.set([0xCF], 0xF100);
  rom.set([0xEA, 0x00, 0xF0, 0x00, 0xF0], 0xFFF0);
  m.writeMemory(m.memSlot('board.bios'), rom);
  s.load('video_bios', vgaBios());
  const ram = (a: number): number => Number(m.memValue(m.memSlot('board.ram'), a));
  for (let k = 0; k < 40 && ram(0x620) !== 1; k++) s.run(500000);
  assert.equal(ram(0x620), 1, 'the program ended');
  return ram;
}

// UGM's VGA BIOS sets the BIOS data area of CGA's graphics modes itself, as of its text modes, so that a system BIOS
// without video services (as the Bochs project's rombios is) leaves no mode unrecorded.
test('the VGA BIOS records CGA\'s graphics modes 04h and 06h in the BIOS data area itself', () => {
  const ram = withVgaBiosAlone((prog) => {
    const mode = (n: number, at: number): void => {
      prog.mov('ax', n).int(0x10);
      prog.db(0xA0).dw(0x449).db(0xA2).dw(at); // [at] = the mode
      prog.db(0xA1).dw(0x44A).db(0xA3).dw(at + 2); // the columns
      prog.db(0xA1).dw(0x44C).db(0xA3).dw(at + 4); // a page's bytes
      prog.db(0xA1).dw(0x465).db(0xA3).dw(at + 6); // the mode control and palette registers' values
    };
    mode(0x0004, 0x600);
    mode(0x0006, 0x610);
  });
  const word = (a: number): number => ram(a) | (ram(a + 1) << 8);
  assert.deepEqual([ram(0x600), word(0x602), word(0x604), ram(0x606), ram(0x607)], [0x04, 40, 0x4000, 0x2A, 0x30], 'mode 04h');
  assert.deepEqual([ram(0x610), word(0x612), word(0x614), ram(0x616), ram(0x617)], [0x06, 80, 0x4000, 0x1E, 0x3F], 'mode 06h');
});

// INT 10h AH = 05h sets the start address (CRT controller registers 0Ch, 0Dh) of a page, which counts words in text mode
// 03h, and bytes in modes 0Dh and 10h, whose tables set byte addressing (bit 6 of register 17h).
test('the VGA BIOS shows page 1 from its own offset, in the unit that the CRT controller counts in for the mode', () => {
  const modes = [0x03, 0x0D, 0x10];
  const ram = withVgaBiosAlone((prog) => modes.forEach((mode, k) => {
    prog.mov('ax', mode).int(0x10).mov('ax', 0x0501).int(0x10);
    prog.db(0xA1).dw(0x44E).db(0xA3).dw(0x600 + 8 * k); // the page's offset
    [0x0C, 0x0D, 0x17].forEach((reg, i) => {
      prog.mov('dx', 0x3D4).mov('al', reg).out('dx', 'al').mov('dx', 0x3D5).in('al', 'dx').db(0xA2).dw(0x602 + 8 * k + i);
    });
  }));
  const read = modes.map((_, k) => {
    const at = 0x600 + 8 * k;
    return { offset: ram(at) | (ram(at + 1) << 8), start: (ram(at + 2) << 8) | ram(at + 3), bytes: (ram(at + 4) >> 6) & 1 };
  });
  assert.deepEqual(read, [{ offset: 0x1000, start: 0x800, bytes: 0 }, { offset: 0x2000, start: 0x2000, bytes: 1 }, { offset: 0x8000, start: 0x8000, bytes: 1 }]);
});

// The board's I/O channel, as the processor's 32-bit cycles reach it (machines/dos-pc, at_board): a word from the IDE
// card's data register (1F0h, IOCS16) is one 16-bit cycle, and a doubleword from it that cycle and then, for the half
// that the processor's next BS16 cycle gives (1F2h, the sector count, where the card does not ask for 16 bits), two
// 8-bit cycles; a word of the board's 8-bit page registers (80h, 81h), written and read, and a word written
// to the VGA's memory (A0000h, an 8-bit card) are two 8-bit cycles each, the low byte first; a doubleword read from the
// VGA's ROM (C0000h) gives its four bytes. Both processors: the 80386, which moves the upper half of its bus on D15-D0
// with BS16#, and the 80486, whose upper half the board swaps.
for (const root of ['dos_pc', 'dos_pc_486']) {
  test(`${root}: the channel sees 16-bit cycles where the card asks for them and 8-bit cycles elsewhere, the low byte first`, () => {
    const s = new Session(elaborate(machineSources('dos-pc'), root));
    const m = s.machine;
    const prog = new Asm(0xF000);
    prog.db(0x31, 0xC0, 0x8E, 0xD8); // DS = 0
    prog.db(0xBA).dw(0x1F0).db(0xED, 0x66, 0xED); // MOV DX, 1F0h; IN AX, DX; IN EAX, DX
    prog.db(0xB8).dw(0xBBAA).db(0xE7, 0x80, 0xE5, 0x80); // MOV AX, 0BBAAh; OUT 80h, AX; IN AX, 80h
    prog.db(0xA3).dw(0x500); // MOV [500h], AX
    prog.db(0xB8).dw(0xA000).db(0x8E, 0xC0, 0x26, 0xC7, 0x06).dw(0).dw(0x1234); // ES = A000h; MOV WORD ES:[0], 1234h
    prog.db(0xB8).dw(0xC000).db(0x8E, 0xC0, 0x26, 0x66, 0xA1).dw(0).db(0x66, 0xA3).dw(0x504); // ES = C000h; [504h] = ES:[0]
    prog.label('halt').db(0xF4).jmp('halt');
    const rom = new Uint8Array(65536);
    rom.set(prog.build(), 0xF000);
    rom.set([0xEA, 0x00, 0xF0, 0x00, 0xF0], 0xFFF0); // at FFFF0h: JMP F000:F000
    s.load('bios', rom);
    s.load('video_bios', vgaBios());
    const sig = (n: string): number => Number(m.signal(`board.${n}`));
    const seen: string[] = [];
    // Each strobe's first tick and its ticks.
    const strobes: { at: number; ticks: number }[] = [];
    const last = { ior: 0, iow: 0, memw: 0 };
    for (let t = 0; t < 8000; t++) {
      m.settle();
      for (const k of ['ior', 'iow', 'memw'] as const) {
        const v = sig(`isa_${k}`);
        if (v === 1 && last[k] === 0) {
          const a = sig('isa_addr').toString(16).toUpperCase();
          seen.push(k === 'ior' ? `IOR ${a}` : `${k === 'iow' ? 'IOW' : 'MEMW'} ${a} ${sig('isa_data').toString(16).toUpperCase()}`);
          strobes.push({ at: t, ticks: 0 });
        }
        if (v === 1) strobes[strobes.length - 1].ticks++;
        last[k] = v;
      }
      s.run(1);
    }
    assert.deepEqual(seen, ['IOR 1F0', 'IOR 1F0', 'IOR 1F2', 'IOR 1F3', 'IOW 80 AA', 'IOW 81 BB', 'IOR 80', 'IOR 81', 'MEMW A0000 34', 'MEMW A0001 12']);
    // The channel's clock: dos_pc's is the processor's, and each cycle 3 of its clocks; dos_pc_486's is a quarter of
    // the processor's, each cycle begins at its edge (every 4th tick from the first), and a 16-bit cycle takes 3 of its
    // clocks and an 8-bit one 6 (the PC AT's). A strobe is held for all of a cycle's clocks but its last; the second of
    // two 8-bit cycles begins as the first ends.
    const [bclk, c16, c8] = root === 'dos_pc' ? [1, 3, 3] : [4, 3, 6];
    assert.deepEqual(strobes.map((x) => x.ticks), seen.map((x) => bclk * ((x === 'IOR 1F0' ? c16 : c8) - 1)), 'the strobes\' ticks');
    assert.ok(strobes.every((x) => x.at % bclk === 0), 'every cycle begins at an edge of the channel\'s clock');
    for (const k of [2, 4, 6, 8]) assert.equal(strobes[k + 1].at - strobes[k].at, bclk * c8, `the second of two 8-bit cycles (${seen[k + 1]})`);
    const ram = (a: number): number => Number(m.memValue(m.memSlot('board.ram'), a));
    assert.deepEqual([ram(0x500), ram(0x501)], [0xAA, 0xBB], 'the page registers read back');
    assert.deepEqual([0x504, 0x505, 0x506, 0x507].map(ram), [...vgaBios().subarray(0, 4)], 'the VGA\'s ROM read in four 8-bit cycles');
  });
}

// The PC with an 80486DX at 33 MHz keeps its other clocks their own: in 0.01 seconds of its time (330,000 ticks) the
// timer is clocked 11,932 times (4,772,727 / 4 a second: 11,931.8 in that time, the first in its first tick), the clock
// chip's crystal ticks 327 times (32,768 a second: 327.7, the first after 1,007 ticks), the refresh comes every 498 ticks (15.09 us, 662 times), and the
// speaker gives a sample every 748 ticks (44,117.6 a second, 441 times).
test('dos_pc_486 at 33 MHz keeps the timer\'s 1.193 MHz, the clock chip\'s 32.768 kHz, the refresh\'s 15.09 us and the speaker\'s 44.1 kHz', () => {
  const s = new Session(elaborate(machineSources('dos-pc'), 'dos_pc_486'), compiled);
  const m = s.machine;
  const rom = new Uint8Array(65536);
  rom.set([0xF4, 0xEB, 0xFD], 0xF000); // HLT; JMP back to it
  rom.set([0xEA, 0x00, 0xF0, 0x00, 0xF0], 0xFFF0);
  s.load('bios', rom);
  const slot = (n: string): number => m.signalSlot(`board.${n}`);
  const [clk, osc, sample] = [slot('pit.clk'), slot('rtc.osc'), slot('sample')];
  const toggle = m.regSlot('board.toggle');
  let [timer, crystal, samples, toggles, was] = [0, 0, 0, 0, 0];
  for (let t = 0; t < 330000; t++) {
    m.settle();
    if (m.signalNumber(clk) !== 0) timer++;
    if (m.signalNumber(osc) === 1) crystal++;
    if (m.signalNumber(sample) === 1) samples++;
    const now = Number(m.regValue(toggle));
    if (now !== was) toggles++;
    was = now;
    m.clock();
  }
  assert.deepEqual([timer, crystal, toggles, samples], [11932, 327, 662, 441]);
});

// The PC's setups (machines/dos-pc/setups.json), with the media that UGM serves as the build fetched them: each makes
// drive C from a folder, with FreeDOS's FAT16 boot sector on its volume (fat.ts withBootSector), and the BIOS, setup
// memory, video BIOS and cache start-up ROM of the checks that boot FreeDOS on the PC from its hard disk.
test('the PC\'s setups make, from a folder, a drive C that FreeDOS starts from, with the BIOS and ROMs of the checks that boot FreeDOS on the PC', async () => {
  const setups = setupsOf(join(root, 'machines', 'dos-pc'))!;
  await servedBytes(setups);
  const served = async (id: string) => servedMedium(setups, id);
  assert.deepEqual(setups.setups.map((x) => [x.name, x.roots]), [['A DOS game', ['dos_pc_486_sb16']], ['A DOS game with SVGA', ['dos_pc_486_svga_sb16']]]);
  const game = new Uint8Array(3000).fill(0x90);
  const folder = [{ path: 'GAME.EXE', bytes: game }, { path: 'DATA/LEVEL1.DAT', bytes: Uint8Array.of(1, 2, 3) }, { path: 'Read me first.txt', bytes: Uint8Array.of(0) }];
  for (const setup of setups.setups) {
    const s = new Session(machineDesign(rootWith(setup, setup.roots[0]), 'dos-pc'), compiled);
    const sizes = Object.fromEntries(s.info.media.map((m) => [m.name, m.bytes]));
    const made = await makeStorages(setups, setup, () => null, served, folder, 'GAME', sizes);
    assert.deepEqual(Object.keys(made).sort(), ['bios', 'cmos', 'drive_c', 'option_rom', 'sound_bank', 'video_bios']);
    assert.equal(sha256(made.bios), ROMBIOS_SHA256);
    assert.deepEqual(made.cmos, hardDiskFirst());
    assert.equal(made.cmos[0x3D], 0x12);
    assert.deepEqual(made.video_bios, setup.roots[0].includes('svga') ? svgaBios() : vgaBios());
    assert.deepEqual(made.option_rom, cacheStartRom());
    const c = made.drive_c;
    const blank = blankHardDisk(528482304); // 1024 cylinders, 16 heads, 63 sectors
    assert.ok(c.length > blank.length && c.length < 2_000_000, 'the image ends after the last cluster in use');
    const at = volumeStart(c);
    const boot = await served('freedos_boot');
    assert.deepEqual([...c.subarray(0, BOOT_ACTIVE.length)], BOOT_ACTIVE);
    assert.deepEqual(c.subarray(446, 512), blank.subarray(446, 512));
    assert.deepEqual(c.subarray(at + 3, at + 62), blank.subarray(at + 3, at + 62));
    assert.deepEqual(c.subarray(at + 62, at + 512), boot.subarray(62));
    assert.deepEqual(readFile(c, 'KERNEL.SYS'), await served('freedos_kernel'));
    assert.deepEqual(readFile(c, 'FREEDOS/COMMAND.COM'), await served('freecom'));
    assert.deepEqual(readFile(c, 'FREEDOS/JEMMEX.EXE'), await served('jemmex'));
    assert.deepEqual(readFile(c, 'GAME.EXE'), game);
    assert.deepEqual(readFile(c, 'DATA/LEVEL1.DAT'), Uint8Array.of(1, 2, 3));
    const text = (path: string) => new TextDecoder().decode(readFile(c, path)!);
    assert.match(text('FDCONFIG.SYS'), /^DEVICE=C:\\FREEDOS\\JEMMEX\.EXE\r$/m);
    assert.match(text('FREEDOS/AUTOEXEC.BAT'), /\r\nLH C:\\FREEDOS\\CTMOUSE\r\n[^]*C:\r\nGAME\r\n$/);
    assert.deepEqual(readFile(c, 'FREEDOS/CTMOUSE.EXE'), await served('ctmouse'));
    assert.deepEqual(readFile(c, 'FREEDOS/CWSDPMI.EXE'), await served('cwsdpmi'));
  }
});

// The mouse of the PC's setups: a program that DOS starts reads it by CuteMouse's INT 33h (MOUSE.COM, ibmpc.ts).
test('a DOS program on the 80486 reads the mouse on COM1 through the CuteMouse that the setup loads: it finds the driver, and the position and the buttons follow the host\'s', async () => {
  const setups = setupsOf(join(root, 'machines', 'dos-pc'))!;
  await servedBytes(setups);
  const [setup] = setups.setups;
  const s = new Session(machineDesign(rootWith(setup, setup.roots[0]), 'dos-pc'), compiled);
  const made = await makeStorages(setups, setup, () => null, async (id) => servedMedium(setups, id), mouseFolder(), 'MOUSE', Object.fromEntries(s.info.media.map((m) => [m.name, m.bytes])));
  for (const [name, bytes] of Object.entries(made)) s.load(name, bytes);
  const second = Number(s.info.clock!.num) / Number(s.info.clock!.den);
  const ram = s.machine.memSlot('board.ram');
  const words = (at: number, n: number) => Array.from({ length: n }, (_, i) => Number(s.machine.memValue(ram, at + 2 * i)) | (Number(s.machine.memValue(ram, at + 2 * i + 1)) << 8));
  for (let t = 0; t < 20 && words(MOUSE_STATE, 3)[1] !== 320; t++) s.run(Math.round(second));
  assert.deepEqual(words(MOUSE_RESET, 2), [0xFFFF, 2], 'INT 33h AX=0: the driver, with two buttons');
  assert.deepEqual(words(MOUSE_STATE, 3), [0, 320, 100], 'the middle of the 640 x 200 screen');
  for (let x = 2; x <= 40; x += 2) { // at most 2 counts a report, which CuteMouse moves its position by one for one
    s.setInput('mouse_x', BigInt(x));
    s.run(Math.round(second / 30));
  }
  s.setInput('mouse_buttons', 1n);
  s.run(Math.round(second / 5));
  assert.deepEqual(words(MOUSE_STATE, 3), [1, 360, 100], '40 counts to the right, and the primary button held');
  s.setInput('mouse_buttons', 0n);
  s.run(Math.round(second / 5));
  assert.equal(words(MOUSE_STATE, 1)[0], 0);
  // Before the command, SBLEVELS.COM (checks/dos-sound-levels.ts) set the Sound Blaster 16's volumes.
  const mixer = s.machine.memSlot('blaster.mixer.r');
  assert.deepEqual(Array.from({ length: 10 }, (_, i) => Number(s.machine.memValue(mixer, 0x30 + i))), [...Array(8).fill(0xF8), 0, 0], 'the mixer\'s registers 30h to 39h');
});

test('a setup\'s pinned file may be a file of a FAT disk or a range of a file, and a folder\'s disk may take a served boot sector', () => {
  const base = JSON.parse(readFileSync(join(root, 'machines', 'dos-pc', 'setups.json'), 'utf8'));
  const parse = (change: (x: typeof base) => void) => {
    const x = structuredClone(base);
    change(x);
    return parseSetups(x, 'setups.json', () => Uint8Array.of(1));
  };
  assert.deepEqual(parse(() => {}).served.freedos_boot.file.steps, [{ zip: 'FD14LITE.img' }, { range: [32256, 512] }]);
  assert.deepEqual(parse(() => {}).served.jemmex.file.steps[1], { fat: 'PACKAGES/BASE/JEMM.ZIP' });
  assert.equal(parse(() => {}).setups[0].storages.drive_c.boot, 'freedos_boot');
  assert.throws(() => parse((x) => { x.served.freedos_boot.file.steps[1] = { range: [32256] }; }), /range is not \[offset, length\]/);
  assert.throws(() => parse((x) => { x.served.freedos_boot.file.steps[1] = { range: [-1, 512] }; }), /range is not \[offset, length\]/);
  assert.throws(() => parse((x) => { x.served.jemmex.file.steps[1] = { fat: 'PACKAGES/BASE/A LONG NAME.ZIP' }; }), /fat is not a path of DOS names/);
  assert.deepEqual(parse((x) => { x.served.jemmex.file.steps[1] = { part: { folder: 'A', files: ['B', 'C/'] } }; }).served.jemmex.file.steps[1], { part: { folder: 'A', files: ['B', 'C/'] } });
  assert.throws(() => parse((x) => { x.served.jemmex.file.steps[1] = { part: { folder: 'A', files: [] } }; }), /part: files is not a list of names/);
  assert.throws(() => parse((x) => { x.served.jemmex.file.steps[1] = { fat: 'A.ZIP', zip: 'B' }; }), /not exactly one of zip, gzip, bzip2, iso, fat, range, c_array, append, option_rom, tar, lzh, part, pack and code/);
  assert.deepEqual(parse((x) => { x.served.jemmex.file.steps[1] = { append: x.served.jemmex.file.from }; }).served.jemmex.file.steps[1], { append: base.served.jemmex.file.from });
  assert.throws(() => parse((x) => { x.served.jemmex.file.steps[1] = { append: 'nothing' }; }), /no upstream "nothing"/);
  assert.deepEqual(parse((x) => { x.served.jemmex.file.steps[1] = { append: x.served.jemmex.file.from, steps: [{ gzip: true }] }; }).served.jemmex.file.steps[1], { append: base.served.jemmex.file.from, steps: [{ gzip: true }] });
  assert.throws(() => parse((x) => { x.served.jemmex.file.steps[1] = { gzip: true, steps: [] }; }), /only append has steps/);
  const pack = (from: string, name = 'b'): unknown => ({ pack: { name: 'a', with: [{ name, from, steps: [{ gzip: true }] }] } });
  assert.deepEqual(parse((x) => { x.served.jemmex.file.steps[1] = pack(x.served.jemmex.file.from); }).served.jemmex.file.steps[1], pack(base.served.jemmex.file.from));
  assert.throws(() => parse((x) => { x.served.jemmex.file.steps[1] = pack('nothing'); }), /pack: with 0: no upstream "nothing"/);
  assert.throws(() => parse((x) => { x.served.jemmex.file.steps[1] = pack(x.served.jemmex.file.from, 'a'); }), /pack: two files have one name/);
  assert.throws(() => parse((x) => { x.served.jemmex.file.steps[1] = { code: { module: 'node_modules/a.ts', export: 'b' } }; }), /code: module is not a path of a TypeScript file of this repository/);
  assert.throws(() => parse((x) => { x.setups[0].storages.bios.boot = 'freedos_boot'; }), /storage bios: boot without folder/);
  assert.throws(() => parse((x) => { x.setups[0].storages.drive_c.boot = 'nothing'; }), /no served medium "nothing"/);
  assert.throws(() => parse((x) => { x.setups[0].parameters.CLOCKS.lighter = [5]; }), /lighter: 5 is not the value of a choice after the first/);
  assert.throws(() => parse((x) => { x.yields_to = 'ibmpc'; }), /yields_to is not a list/);
  const offered = { name: 'A game', about: 'What it is.', terms: 'Free', from: 'https://example.org/game' };
  assert.deepEqual(parse((x) => { x.offered = [offered]; }).offered, [offered]);
  assert.throws(() => parse((x) => { x.offered = [{ ...offered, from: 'http://example.org/game' }]; }), /offered 0: from is not an https address/);
  assert.throws(() => parse((x) => { x.offered = [{ ...offered, terms: '' }]; }), /offered 0: terms is not a non-empty string/);
});

test('a computer too slow for the PC is offered its lighter processors, one after the other, and none for the most accurate one, which the person chose', () => {
  const [setup] = setupsOf(join(root, 'machines', 'dos-pc'))!.setups;
  const next = (values: Record<string, number>) => lighterChoice(setup, rootWith(setup, setup.roots[0], values))?.value ?? null;
  assert.deepEqual([next({}), next({ CLOCKS: 12 }), next({ CLOCKS: 6 }), next({ CLOCKS: 4 }), next({ CLOCKS: 0 })], [6, 6, 4, null, null]);
});

test('a .zip of a game\'s files stands for its folder, named by the one directory that holds them all, or by the archive', () => {
  const f = (name: string) => ({ name, bytes: Uint8Array.of(name.length) });
  assert.deepEqual(zipFolder('rap12.zip', [f('RAPTOR/RAP.EXE'), f('RAPTOR/FILE0000.GLB')]),
    { folder: 'RAPTOR', files: [{ path: 'RAP.EXE', bytes: Uint8Array.of(14) }, { path: 'FILE0000.GLB', bytes: Uint8Array.of(19) }] });
  assert.deepEqual(zipFolder('tv.zip', [f('TV.EXE'), f('DATA/A.DAT')]),
    { folder: 'tv.zip', files: [{ path: 'TV.EXE', bytes: Uint8Array.of(6) }, { path: 'DATA/A.DAT', bytes: Uint8Array.of(10) }] });
  assert.deepEqual(zipFolder('two.zip', [f('A/X.EXE'), f('B/Y.EXE')]).files.map((x) => x.path), ['A/X.EXE', 'B/Y.EXE']);
});
