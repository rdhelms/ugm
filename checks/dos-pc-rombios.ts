// Runs the power-on self-test (POST) of the Bochs project's legacy ROM BIOS (rombios, LGPL-2.0-or-later: the BIOS
// for ISA PCs that Bochs builds as BIOS-bochs-legacy, at Bochs's release 2.8) on the PC (machines/dos-pc, root dos_pc)
// on the compiled tier, with UGM's own VGA BIOS (checks/egabios.ts) in the VGA card's ROM. The BIOS is fetched at
// test time, pinned by SHA-256, and never committed; its source is that release's bochs/bios/rombios.c (SOURCE).
//
// The setup memory (CMOS) is this check's own (cmos()): the clock running at 12:00:00 on 14 December 2026, two 720 KiB
// floppy drives, 640 KiB of base memory and 15,360 KiB above 1 MiB, the floppy disk first in the boot order, and the
// BIOS's "fast boot" bit (byte 3Fh bit 0), which skips its three-second wait for F12. The IDE card's hard disk is
// blank. Drive A holds a disk whose boot
// sector is this check's own (bootSector()). The BIOS's POST loads and runs that boot sector only when its POST
// ended without a panic: rombios's BX_PANIC (among them its keyboard tests' "Keyboard error", and its floppy driver's)
// writes to port 400h or 401h and halts. The boot sector asks the BIOS for the memory above 1 MiB (INT 15h AH = 88h
// and AX = E801h), copies 512 bytes to 2 MiB and back with INT 15h AH = 87h (the BIOS's own protected mode), closes
// and opens the A20 gate with INT 15h AX = 2400h and 2401h (port 92h, with the 8042's gate closed) and then through
// the 8042's output port (command D1h, with port 92h's closed), each time writing at FFFF:0530h and reading 0000:0520h,
// which is the same byte while A20 is closed. Then it resets the processor three times, each time with CMOS byte 0Fh
// set to 0Ah, which the BIOS's POST answers by jumping through 0040:0067h, back into the boot sector: with the 8042's
// command FEh, with a triple fault (LIDT with a limit of 0, then INT 3), and with port 92h's bit 0.
//
// The outcomes (the unit) are what the check reads after at most 5 seconds of the machine's time (RUN_SECONDS):
//   boot sector reached        the boot sector's first mark is in memory
//   no BIOS panic              nothing was written to port 400h or 401h
//   booting reported           the BIOS's port 402h shows "Booting from 0000:7c00"
//   hard disk identified       its port 402h shows the IDE card's disk as it reads it with IDENTIFY DEVICE (256 words
//                              of the data register, read with REP INSW: 16-bit transfers), "ata0-0: PCHS=1024/16/63"
//   INT 15h AH=88h             gives 3C00h (15,360 KiB)
//   INT 15h AX=E801h           gives AX = 3C00h, BX = 0
//   INT 15h AH=87h             both copies return AH = 0, and the 512 bytes come back equal
//   A20 through port 92h       closed, the write wraps to 0000:0520h; opened, it does not
//   A20 through the 8042       opened, the write does not wrap; closed, it does
//   reset by the 8042          the boot sector runs again after command FEh
//   reset by a triple fault    the boot sector runs again after the triple fault
//   reset by port 92h          the boot sector runs again after bit 0 is set
//   the cache started          (on a root of CACHE_STARTED alone) CR0's CD and NW are clear as the boot sector begins

import { Session } from '../src/host.ts';
import { compiled } from '../src/compile.ts';
import { elaborate, parseRoot } from '../src/elaborate.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Asm, byte, mem, word } from './asm86.ts';
import { svgaBios, vgaBios } from './egabios.ts';
import { machineDescription } from './tiers.ts';

export const REVISION = '9177c93e4e69a5c9408a1393766f882ed1313ab3'; // Bochs's tag REL_2_8_FINAL
export const ROMBIOS = `https://raw.githubusercontent.com/bochs-emu/Bochs/${REVISION}/bochs/bios/BIOS-bochs-legacy`;
export const ROMBIOS_SHA256 = '0e9e0621e168d620cd0816b238f8c6422d9c00085914399b39919be0c5c32a22';
export const SOURCE = `https://github.com/bochs-emu/Bochs/blob/${REVISION}/bochs/bios/rombios.c`;
const RUN_SECONDS = 5;

// The roots, by their components' names, whose processor is an 80486, on which the PC starts the processor's cache as a 486's power-on self-test
// does: UGM's own option ROM (cacheStartRom()) is in the board's ROM socket (machines/dos-pc, at_rom_card). rombios
// does not start the cache itself.
export const CACHE_STARTED = new Set(['dos_pc_486', 'dos_pc_486_svga', 'dos_pc_486_sb16', 'dos_pc_486_svga_sb16']);

// The roots, by their components' names, whose video card is the Cirrus Logic CL-GD5422 (machines/vga, CL_GD5422), whose ROM is UGM's VGA BIOS for
// it, with the VESA BIOS Extension (checks/egabios.ts, svgaBios); every other root's is UGM's VGA BIOS (vgaBios).
export const SVGA_ROOTS = new Set(['dos_pc_486_svga', 'dos_pc_486_svga_sb16']);

// UGM's own option ROM for the PC with an 80486 (2 KiB, at C8000h), which starts the processor's cache as a 486 BIOS's
// power-on self-test does. rombios runs it as its POST ends, just before INT 19h (its rom_scan of C8000h-DFFFFh). Its
// entry, in real mode: WBINVD, which empties the cache (after reset it holds no line, and CD and NW set kept it from
// filling, so that nothing is lost), and then CR0's CD (bit 30) and NW (bit 29) cleared, which turns on the cache's
// line fills and its write-through (the i486 Processor Programmer's Reference Manual, 1990, and the i486 data sheet's
// Table 5.1: CD 0 and NW 0 is the cache's normal mode); EAX is kept, and it returns. Its header: 55h, AAh, its length
// in blocks of 512 bytes (4), a jump to its entry, no PnP header (the word at 1Ah is 0); its last byte makes its bytes
// sum to 0.
export function cacheStartRom(): Uint8Array {
  const rom = new Uint8Array(2048);
  rom.set([0x55, 0xAA, 0x04, 0xEB, 0x1B]); // JMP SHORT 20h
  rom.set([
    0x66, 0x50, // PUSH EAX
    0x0F, 0x09, // WBINVD
    0x0F, 0x20, 0xC0, // MOV EAX, CR0
    0x66, 0x25, 0xFF, 0xFF, 0xFF, 0x9F, // AND EAX, 9FFFFFFFh
    0x0F, 0x22, 0xC0, // MOV CR0, EAX
    0x66, 0x58, // POP EAX
    0xCB, // RETF
  ], 0x20);
  rom[2047] = (256 - (rom.reduce((a, b) => a + b, 0) & 0xFF)) & 0xFF;
  return rom;
}

// The PC with an 80486DX whose processor runs whole instructions, at dos_pc_486's 33 MHz (machines/dos-pc, CLOCKS).
export const BY_INSTRUCTIONS = 'dos_pc_486(CLOCKS = 12)';

// The id of the check `id` on the PC `root`: `id` itself on dos_pc, and with an ending of its own on each other PC that
// the check runs on.
const ENDINGS = new Map([['dos_pc', ''], ['dos_pc_486', '-486'], [BY_INSTRUCTIONS, '-486-instructions']]);
export function checkOn(id: string, root: string): string {
  const ending = ENDINGS.get(root);
  if (ending === undefined) throw new Error(`no check runs on the PC ${root}`);
  return id + ending;
}

// The PC `root` with rombios (`rom`), the setup memory, UGM's VGA BIOS and, on a root of CACHE_STARTED, UGM's cache
// start-up ROM in the board's ROM socket.
export function startPc(sources: { file: string; text: string }[], root: string, rom: Uint8Array, setup: Uint8Array): Session {
  const s = new Session(elaborate(sources, root), compiled);
  s.load('bios', rom);
  s.load('cmos', setup);
  s.load('video_bios', SVGA_ROOTS.has(parseRoot(root).name) ? svgaBios() : vgaBios());
  if (CACHE_STARTED.has(parseRoot(root).name)) s.load('option_rom', cacheStartRom());
  return s;
}

// The ticks of a second on the PC that session `s` runs.
export function ticksPerSecond(s: Session): number {
  const c = s.info.clock;
  if (!c || c.den !== 1n) throw new Error('the PC has no whole number of ticks in a second');
  return Number(c.num);
}

// The setup memory: the MC146818's 64 bytes as the BIOS's setup would leave them.
export function cmos(): Uint8Array {
  const c = new Uint8Array(64);
  const time = [0x00, 0, 0x00, 0, 0x12, 0, 0x02, 0x14, 0x12, 0x26]; // 12:00:00, Monday 14 December 2026, in BCD
  c.set(time);
  c[0x0A] = 0x26; // the divider running from the 32.768 kHz crystal; the periodic rate 1,024 a second
  c[0x0B] = 0x02; // 24 hours, BCD
  c[0x0D] = 0x80;
  c[0x10] = 0x33; // drives A and B: 720 KiB
  c[0x14] = 0x41; // the equipment byte: two floppy drives, a VGA (00b), no coprocessor
  c[0x15] = 0x80; c[0x16] = 0x02; // base memory: 640 KiB
  c[0x17] = 0x00; c[0x18] = 0x3C; // memory above 1 MiB: 15,360 KiB
  c[0x30] = 0x00; c[0x31] = 0x3C;
  c[0x32] = 0x20; // the century
  c[0x3D] = 0x21; // boot from the floppy disk, then the hard disk
  c[0x3F] = 0x01; // the BIOS's fast boot
  const sum = c.slice(0x10, 0x2E).reduce((s, v) => s + v, 0);
  c[0x2E] = sum >> 8; c[0x2F] = sum & 0xFF;
  return c;
}

// The boot sector (see above). Its marks, words at 0000:0500h onwards: 500h 4755h; 502h INT 15h AH = 88h's AX; 504h
// and 506h AX = E801h's AX and BX; 508h and 509h AH = 87h's two AHs; 50Ah the bytes that came back equal; 50Ch,
// 50Eh, 510h, 512h the words read at 0000:0520h after each write at FFFF:0530h (A20Ah, B00Bh, C0DEh, D1DDh written);
// 514h 8042h, 516h 3F17h and 518h 0092h after each reset; 51Eh the reset under way.
export function bootSector(): Uint8Array {
  const a = new Asm(0x7C00);
  const w = (at: number) => word(mem('', at));
  const b = (at: number) => byte(mem('', at));
  const resumeThrough4067 = (): void => { a.mov('al', 0x0F).out(0x70, 'al').mov('al', 0x0A).out(0x71, 'al'); };
  const wrapTest = (value: number, mark: number): void => {
    a.mov(word(mem('', 0x530, 'es')), value).mov('ax', w(0x520)).mov(w(mark), 'ax');
  };
  const outputPort = (v: number): void => { a.mov('al', 0xD1).out(0x64, 'al').mov('al', v).out(0x60, 'al'); };
  a.jmp('main');
  // 7C03h: where each reset comes back to, through 0040:0067h.
  a.label('resume').cli().xor('ax', 'ax').mov('ds', 'ax').mov('es', 'ax').mov('ss', 'ax').mov('sp', 0x7C00)
    .mov('al', b(0x51E)).cmp('al', 1).j('jne', 'not1').jmp('after1').label('not1')
    .cmp('al', 2).j('jne', 'not2').jmp('after2').label('not2').jmp('after3');
  a.label('main').cli().xor('ax', 'ax').mov('ds', 'ax').mov('es', 'ax').mov('ss', 'ax').mov('sp', 0x7C00).cld();
  a.mov(w(0x500), 0x4755);
  a.db(0x0F, 0x20, 0xC0, 0x66, 0xC1, 0xE8, 0x10).mov(w(0x51A), 'ax'); // MOV EAX, CR0; SHR EAX, 16: CR0's high word
  a.mov('ah', 0x88).int(0x15).mov(w(0x502), 'ax');
  a.mov('ax', 0xE801).int(0x15).mov(w(0x504), 'ax').mov(w(0x506), 'bx');
  // INT 15h AH = 87h's table at 0600h: the source's descriptor at 0610h, the destination's at 0618h.
  a.mov('di', 0x600).mov('cx', 24).xor('ax', 'ax').rep().stosw();
  a.mov(w(0x610), 0xFFFF).mov(w(0x612), 0x7C00).mov(b(0x614), 0x00).mov(b(0x615), 0x93);
  a.mov(w(0x618), 0xFFFF).mov(w(0x61A), 0x0000).mov(b(0x61C), 0x20).mov(b(0x61D), 0x93);
  a.mov('si', 0x600).mov('cx', 256).mov('ah', 0x87).int(0x15).mov(b(0x508), 'ah');
  a.mov(w(0x612), 0x0000).mov(b(0x614), 0x20).mov(w(0x61A), 0x8000).mov(b(0x61C), 0x00);
  a.mov('si', 0x600).mov('cx', 256).mov('ah', 0x87).int(0x15).mov(b(0x509), 'ah');
  a.mov('si', 0x7C00).mov('di', 0x8000).mov('cx', 512).mov('dx', 0);
  a.label('compare').lodsb().cmp('al', byte(mem('di'))).j('jne', 'differ').inc('dx').label('differ').inc('di').j('loop', 'compare');
  a.mov(w(0x50A), 'dx');
  a.mov('ax', 0xFFFF).mov('es', 'ax');
  outputPort(0xDD); // the 8042's gate closed
  a.mov('ax', 0x2400).int(0x15);
  wrapTest(0xA20A, 0x50C);
  a.mov('ax', 0x2401).int(0x15);
  wrapTest(0xB00B, 0x50E);
  a.mov('ax', 0x2400).int(0x15);
  outputPort(0xDF);
  wrapTest(0xC0DE, 0x510);
  outputPort(0xDD);
  wrapTest(0xD1DD, 0x512);
  a.xor('ax', 'ax').mov('es', 'ax');
  a.mov(w(0x467), 0x7C03).mov(w(0x469), 0);
  resumeThrough4067();
  a.mov(b(0x51E), 1).mov('al', 0xFE).out(0x64, 'al').label('stuck1').jmp('stuck1');
  a.label('after1').mov(w(0x514), 0x8042);
  resumeThrough4067();
  a.mov(b(0x51E), 2).db(0x0F, 0x01, 0x1E).dw(0x5F0).int(3).label('stuck2').jmp('stuck2'); // LIDT [05F0h], 6 bytes of 0
  a.label('after2').mov(w(0x516), 0x3F17);
  resumeThrough4067();
  a.mov(b(0x51E), 3).in('al', 0x92).and('al', 0xFE).out(0x92, 'al').or('al', 1).out(0x92, 'al').label('stuck3').jmp('stuck3');
  a.label('after3').mov(w(0x518), 0x0092);
  a.label('halt').db(0xF4).jmp('halt');
  const code = a.build();
  if (code.length > 510) throw new Error(`the boot sector's code is ${code.length} bytes`);
  const sector = new Uint8Array(512);
  sector.set(code);
  sector.set([0x55, 0xAA], 510);
  return sector;
}

export type Post = { words: (at: number) => number; info: string; panicked: boolean; ticks: number };

// The POST and the boot sector, until the last mark or RUN_SECONDS of the machine's time.
export async function rombiosPost(env: CheckEnv, root = 'dos_pc'): Promise<Post> {
  const rom = await env.fetch(ROMBIOS);
  if (sha256(rom) !== ROMBIOS_SHA256) throw new Error('rombios: the file fetched is not the one this check was written for');
  const { sources } = await machineDescription(env, 'dos-pc');
  const s = startPc(sources, root, rom, cmos());
  const RUN = RUN_SECONDS * ticksPerSecond(s);
  const disk = new Uint8Array(737280);
  disk.set(bootSector());
  s.load('drive_a', disk);
  const m = s.machine;
  const wr = m.signalSlot('board.cpu.wr');
  const io = m.signalSlot('board.cpu.io');
  const addr = m.signalSlot('board.cpu.addr');
  const data = m.signalSlot('board.cpu.data');
  const be = m.signalSlot('board.cpu.be');
  const ram = m.memSlot('board.ram');
  const words = (at: number): number => Number(m.memValue(ram, at)) | (Number(m.memValue(ram, at + 1)) << 8);
  let info = '';
  let panicked = false;
  let ticks = 0;
  let last = -2;
  // A write holds wr through its T2, which the board lengthens while it makes the cycle on the I/O channel: each is
  // taken once, in its first tick. Each byte written is the byte of an enabled lane k of the 32-bit bus, to port
  // addr + k.
  while (ticks < RUN && words(0x518) !== 0x0092) {
    const base = ticks;
    ticks += m.run(Math.min(1_000_000, RUN - ticks), [wr], (k) => {
      const t = base + k;
      if (m.signalNumber(io) === 1 && t !== last + 1) {
        for (let lane = 0; lane < 4; lane++) {
          if (((m.signalNumber(be) >>> lane) & 1) === 0) continue;
          const port = (m.signalNumber(addr) + lane) & 0xFFFF;
          if (port === 0x400 || port === 0x401) panicked = true;
          if (port === 0x402) info += String.fromCharCode((m.signalNumber(data) >>> (8 * lane)) & 0xFF);
        }
      }
      if (m.signalNumber(io) === 1) last = t;
      return false;
    });
  }
  return { words, info, panicked, ticks };
}

const item = (id: string, ok: boolean, why: string): ItemResult => ({ id, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [why] });
const hex = (n: number): string => n.toString(16).toUpperCase();

export function a20By8042(p: Post): ItemResult {
  return item('A20 through the 8042', p.words(0x510) === 0xA20A && p.words(0x512) === 0xD1DD,
    `0000:0520h read ${hex(p.words(0x510))}h with the gate open and ${hex(p.words(0x512))}h with it closed`);
}
export function resetBy8042(p: Post): ItemResult {
  return item('reset by the 8042', p.words(0x514) === 0x8042, 'the boot sector did not run again after command FEh');
}
export function keyboardTests(p: Post): ItemResult {
  return item('keyboard tests passed', p.words(0x500) === 0x4755 && !p.panicked,
    `the POST ${p.words(0x500) === 0x4755 ? 'reached' : 'did not reach'} the boot sector${p.panicked ? ', and panicked' : ''}: ${p.info}`);
}

// The check on the PC `root`, one of those of checkOn (checks/dos-pc-rombios.ts), which ends the check's id.
export const rombiosPostCheck = (root: string): Check => ({
  id: checkOn('dos-pc-rombios-post', root),
  machine: 'dos-pc',
  async run(env: CheckEnv): Promise<CheckResult> {
    const p = await rombiosPost(env, root);
    const w = p.words;
    return {
      check: this.id, unit: 'outcome', items: [
        item('boot sector reached', w(0x500) === 0x4755, `no mark after ${p.ticks} ticks: ${p.info}`),
        item('no BIOS panic', !p.panicked, p.info),
        item('booting reported', p.info.includes('Booting from 0000:7c00'), p.info),
        item('hard disk identified', p.info.includes('ata0-0: PCHS=1024/16/63'), p.info),
        item('INT 15h AH=88h', w(0x502) === 0x3C00, `AX = ${hex(w(0x502))}h`),
        item('INT 15h AX=E801h', w(0x504) === 0x3C00 && w(0x506) === 0, `AX = ${hex(w(0x504))}h, BX = ${hex(w(0x506))}h`),
        item('INT 15h AH=87h', w(0x508) === 0 && w(0x50A) === 512, `AH = ${hex(w(0x508) & 0xFF)}h and ${hex(w(0x508) >> 8)}h, ${w(0x50A)} bytes equal`),
        item('A20 through port 92h', w(0x50C) === 0xA20A && w(0x50E) === 0xA20A,
          `0000:0520h read ${hex(w(0x50C))}h with the gate closed and ${hex(w(0x50E))}h with it open`),
        a20By8042(p),
        resetBy8042(p),
        item('reset by a triple fault', w(0x516) === 0x3F17, 'the boot sector did not run again after the triple fault'),
        item('reset by port 92h', w(0x518) === 0x0092, 'the boot sector did not run again after port 92h bit 0 was set'),
        ...(CACHE_STARTED.has(parseRoot(root).name) ? [item('the cache started', w(0x500) === 0x4755 && (w(0x51A) & 0x6000) === 0,
          `as the boot sector began, CR0's high word was ${hex(w(0x51A))}h (CD is its bit 14, NW its bit 13)`)] : []),
      ],
    };
  },
});
export const dosPcRombiosPost = rombiosPostCheck('dos_pc');
export const dosPcRombiosPost486 = rombiosPostCheck('dos_pc_486');
export const dosPcRombiosPostInstructions = rombiosPostCheck(BY_INSTRUCTIONS);

// The 8042's part of the same run: the BIOS's tests of the controller and the keyboard (its POST reaches the boot
// sector without a panic, as it does only when every one of them has passed: the controller's self-test, AAh, gives
// 55h; its interface test, ABh, 00h; the keyboard's reset, FFh, FAh and AAh; its disable, F5h, and enable, F4h, FAh;
// and the command byte written with 60h), the A20 gate through its output port, and its reset pulse.
export const i8042Rombios: Check = {
  id: 'i8042-rombios',
  machine: 'i8042',
  async run(env: CheckEnv): Promise<CheckResult> {
    const p = await rombiosPost(env);
    return { check: this.id, unit: 'outcome', items: [keyboardTests(p), a20By8042(p), resetBy8042(p)] };
  },
};
