// The VESA BIOS Extension of UGM's VGA BIOS for the Cirrus Logic CL-GD5422 (checks/egabios.ts, svgaBios), on the PC
// with an 80486DX and that card (machines/dos-pc, root dos_pc_486_svga), on the compiled tier, against the VESA Super
// VGA Standard VS911022 (VBE 1.2) as Appendix E1 of Cirrus Logic's CL-GD542X Technical Reference Manual (May 1995)
// reproduces it.
//
// The PC runs the Bochs project's legacy ROM BIOS (rombios, as checks/dos-pc-rombios.ts fetches it) with this check's
// setup memory (cmos()), and boots from drive A a disk of this check's own (vbeDisk()): its boot sector reads the
// program that follows it (sectors 2 to 9 of the first track, INT 13h AH = 02h) to 0000:7E00h and runs it. The program
// fills 0000:0800h-0BFFh with EEh, then calls INT 10h:
//   AX = 4F00h  with ES:DI = 0000:0800h;
//   AX = 4F01h  with CX = 101h and ES:DI = 0000:0A00h, CX = 100h and ES:DI = 0000:0B00h, and CX = 105h (a mode the BIOS
//               does not list) and ES:DI = 0000:0C00h;
//   AX = 4F04h  (DL = 0);
//   AX = 4F02h  with BX = 101h; then AX = 4F03h;
// loads the DAC (3C8h, 3C9h) with entry i = (i mod 64, i / 4, (i mod 4) x 21), and writes the 5 window positions of 64
// KiB from 0 (DX = 0, 16, 32, 48, 64 in units of 4 KiB, by AX = 4F05h with BX = 0), each by writing A000:0000h-FFFFh
// with byte (p + k) mod 256 at offset k of position p; then calls
//   AX = 4F05h  BX = 0, DX = 7, then BH = 1 (get); and through the far pointer WinFuncPtr of the ModeInfoBlock of 101h
//               with BX = 0, DX = 9, then AX = 4F05h BH = 1;
//   AX = 4F06h  BL = 1 (get);
//   AX = 4F07h  BL = 0, CX = 4, DX = 1, then BL = 1 (get);
//   AX = 4F08h  BL = 1 (get);
// recording each AX and what each returns, as words from 0000:0600h (below), and 4B4Fh at 062Eh when it is done.
// After that mark, the machine runs on to the end of the next frame (at most RUN_SECONDS of its time in all).
//
// The outcomes (the unit), each a rule of the standard:
//   VgaInfoBlock             4F00h gives AX = 004Fh (supported and successful, 4.4.1) and fills 256 bytes: 'VESA',
//                            version 0102h, an OEM string (its far pointer to a string that ends in 0), capabilities 0,
//                            a far pointer to the list of modes 0100h, 0101h, FFFFh, and 16 blocks of 64 KiB
//   ModeInfoBlock of 101h    4F01h gives 004Fh and its 256 bytes: attributes with bits 0 (supported), 1 (extended
//                            information), 3 (colour) and 4 (graphics) set; window A readable and writable (07h) at
//                            A000h, 64 KiB, its granularity 4 KiB, a WinFuncPtr; 640 bytes a line; 640 x 480; 1
//                            plane of 8 bits a pixel, 1 bank, the packed-pixel model (04h), and Reserved 1; the bytes
//                            after them 0 (Version 1.1 and later zero the unused fields)
//   ModeInfoBlock of 100h    likewise, 640 x 400
//   an unlisted mode fails   4F01h with CX = 105h gives AH = 01h (failed), AL = 4Fh
//   set mode 101h            4F02h gives 004Fh, 4F03h gives BX = 0101h, and the frame after the program is 640 x 480
//   window A by INT 10h      4F05h set gives 004Fh, and its get gives DX = 7
//   window A by far call     after the far call with DX = 9, 4F05h's get gives DX = 9
//   the window's positions   every pixel of the frame is the colour of the DAC entry that the program wrote through
//                            the window at its byte of display memory: byte y x 640 + x + 644 (the start of 4F07h below)
//   logical scanline         4F06h's get gives 004Fh, BX = 640 bytes, CX = 640 pixels, DX = 1,638 lines (1 MiB / 640)
//   display start            4F07h's set gives 004Fh and its get gives BH = 0, CX = 4, DX = 1
//   DAC width                4F08h's get gives 004Fh and BH = 6
// Not judged: 4F04h (save and restore the state), which the BIOS does not give (it fails it), and the functions'
// timing.

import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Asm, byte, mem, word } from './asm86.ts';
import { cmos, ROMBIOS, ROMBIOS_SHA256, startPc, ticksPerSecond } from './dos-pc-rombios.ts';
import { machineDescription } from './tiers.ts';

const RUN_SECONDS = 10;
const DONE = 0x4B4F;

// The disk: its boot sector, which reads the rest of the program from sectors 2 to 9 to 0000:7E00h, then the program.
export function vbeDisk(): Uint8Array {
  const a = new Asm(0x7C00);
  const w = (at: number) => word(mem('', at));
  const mark = (at: number, reg: string) => { a.mov(w(at), reg); };
  a.cli().xor('ax', 'ax').mov('ds', 'ax').mov('es', 'ax').mov('ss', 'ax').mov('sp', 0x7C00).sti();
  a.mov('ax', 0x0208).mov('cx', 0x0002).mov('dx', 0x0000).mov('bx', 0x7E00).int(0x13);
  a.jmp('main');
  while (a.here < 510) a.db(0);
  a.db(0x55, 0xAA);
  a.label('main').cld();
  a.mov('di', 0x800).mov('cx', 0x400).mov('al', 0xEE).rep().stosb();
  a.mov('ax', 0x4F00).mov('di', 0x800).int(0x10);
  mark(0x602, 'ax');
  a.mov('ax', 0x4F01).mov('cx', 0x101).mov('di', 0xA00).int(0x10);
  mark(0x604, 'ax');
  a.mov('ax', 0x4F01).mov('cx', 0x100).mov('di', 0xB00).int(0x10);
  mark(0x606, 'ax');
  a.mov('ax', 0x4F01).mov('cx', 0x105).mov('di', 0xC00).int(0x10);
  mark(0x608, 'ax');
  a.mov('ax', 0x4F04).mov('dl', 0).int(0x10);
  mark(0x62C, 'ax');
  a.mov('ax', 0x4F02).mov('bx', 0x101).int(0x10);
  mark(0x60A, 'ax');
  a.mov('ax', 0x4F03).int(0x10);
  mark(0x60C, 'ax');
  mark(0x60E, 'bx');
  // The DAC: entry i is (i mod 64, i / 4, (i mod 4) x 21).
  a.mov('dx', 0x3C8).mov('al', 0).out('dx', 'al').inc('dx').mov('cx', 256).xor('bx', 'bx');
  a.label('dac');
  a.mov('al', 'bl').and('al', 0x3F).out('dx', 'al');
  a.mov('al', 'bl').shr('al').shr('al').out('dx', 'al');
  a.mov('al', 'bl').and('al', 3).mov('ah', 21).mul('ah').out('dx', 'al');
  a.inc('bx').j('loop', 'dac');
  // The window's 5 positions of 64 KiB: byte (p + k) mod 256 at offset k of position p.
  a.xor('bx', 'bx').mov('si', 0);
  a.label('bank');
  a.push('si').mov('ax', 0x4F05).xor('bx', 'bx').mov('dx', 'si').shl('dx').shl('dx').shl('dx').shl('dx').int(0x10).pop('si');
  a.mov('ax', 0xA000).mov('es', 'ax').xor('di', 'di').mov('ax', 'si').xor('cx', 'cx');
  a.label('fill').stosb().inc('al').j('loop', 'fill');
  a.inc('si').cmp('si', 5).j('jb', 'bank');
  a.xor('ax', 'ax').mov('es', 'ax');
  // Window A through INT 10h, then through the far call.
  a.mov('ax', 0x4F05).xor('bx', 'bx').mov('dx', 7).int(0x10);
  mark(0x610, 'ax');
  a.mov('ax', 0x4F05).mov('bx', 0x0100).xor('dx', 'dx').int(0x10);
  mark(0x612, 'dx');
  a.xor('bx', 'bx').mov('dx', 9);
  a.db(0xFF, 0x1E, 0x0C, 0x0A); // CALL FAR [0A0Ch]: the ModeInfoBlock of 101h's WinFuncPtr
  a.mov('ax', 0x4F05).mov('bx', 0x0100).xor('dx', 'dx').int(0x10);
  mark(0x614, 'dx');
  // The logical scanline, the display start, the DAC's width.
  a.mov('ax', 0x4F06).mov('bl', 1).int(0x10);
  mark(0x616, 'ax'); mark(0x618, 'bx'); mark(0x61A, 'cx'); mark(0x61C, 'dx');
  a.mov('ax', 0x4F07).mov('bx', 0).mov('cx', 4).mov('dx', 1).int(0x10);
  mark(0x61E, 'ax');
  a.mov('ax', 0x4F07).mov('bx', 1).xor('cx', 'cx').xor('dx', 'dx').int(0x10);
  mark(0x620, 'ax'); mark(0x622, 'bx'); mark(0x624, 'cx'); mark(0x626, 'dx');
  a.mov('ax', 0x4F08).mov('bx', 0x0001).int(0x10);
  mark(0x628, 'ax'); mark(0x62A, 'bx');
  a.mov(w(0x62E), DONE);
  a.label('halt').db(0xF4).jmp('halt');
  const code = a.build();
  if (code.length > 512 + 8 * 512) throw new Error(`the program is ${code.length} bytes`);
  const disk = new Uint8Array(737280);
  disk.set(code);
  return disk;
}

// The colour (0xRRGGBB) of DAC entry i as the program loads it, each 6-bit value shown as 8 bits.
const dacColour = (i: number): number => {
  const e = (v: number) => (v << 2) | (v >> 4);
  return (e(i & 0x3F) << 16) | (e(i >> 2) << 8) | e((i & 3) * 21);
};

// The check on the PC `root`, dos_pc_486_svga or that PC with CLOCKS (machines/dos-pc).
const vbeCheckOn = (id: string, root: string): Check => ({
  id,
  machine: 'dos-pc',
  async run(env: CheckEnv): Promise<CheckResult> {
    const rom = await env.fetch(ROMBIOS);
    if (sha256(rom) !== ROMBIOS_SHA256) throw new Error('rombios: the file fetched is not the one this check was written for');
    const { sources } = await machineDescription(env, 'dos-pc');
    const s = startPc(sources, root, rom, cmos());
    s.load('drive_a', vbeDisk());
    const m = s.machine;
    const ram = m.memSlot('board.ram');
    const cardRom = m.memSlot('card.rom');
    // A byte as the processor reads it: the card's ROM at C0000h-C7FFFh, the board's memory below A0000h.
    const b = (at: number): number => Number(at >= 0xC0000 && at < 0xC8000 ? m.memValue(cardRom, at - 0xC0000) : m.memValue(ram, at));
    const w = (at: number): number => b(at) | (b(at + 1) << 8);
    const far = (at: number): number => w(at + 2) * 16 + w(at);
    const clock = ticksPerSecond(s);
    let ticks = 0;
    while (ticks < RUN_SECONDS * clock && w(0x62E) !== DONE) ticks += s.run(clock / 10).ticks;
    let frame: { width: number; height: number; rgba: Uint8Array } | null = null;
    while (ticks < RUN_SECONDS * clock && frame === null) {
      const out = s.run(clock / 100, { untilFrame: true });
      ticks += out.ticks;
      frame = out.frames.at(-1) ?? null;
    }
    const hex = (n: number): string => `${n.toString(16).toUpperCase().padStart(4, '0')}h`;
    const item = (id: string, ok: boolean, why: string): ItemResult => ({ id, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [why] });
    const zeros = (from: number, to: number): boolean => Array.from({ length: to - from }, (_, k) => b(from + k)).every((v) => v === 0);
    const text = (at: number): string => { let t = ''; for (let k = 0; k < 256 && b(at + k) !== 0; k++) t += String.fromCharCode(b(at + k)); return t; };
    const modes = (at: number): number[] => { const out: number[] = []; for (let k = 0; k < 16; k++) { out.push(w(at + 2 * k)); if (out.at(-1) === 0xFFFF) break; } return out; };
    const modeBlock = (at: number, lines: number): string[] => {
      const bad: string[] = [];
      const want: [number, number, string][] = [[w(at) & 0x1B, 0x1B, 'attributes'], [b(at + 2), 0x07, 'window A'], [w(at + 4), 4, 'granularity'],
        [w(at + 6), 64, 'window size'], [w(at + 8), 0xA000, 'window A segment'], [w(at + 0x10), 640, 'bytes a line'], [w(at + 0x12), 640, 'width'],
        [w(at + 0x14), lines, 'height'], [b(at + 0x18), 1, 'planes'], [b(at + 0x19), 8, 'bits a pixel'], [b(at + 0x1A), 1, 'banks'],
        [b(at + 0x1B), 4, 'memory model'], [b(at + 0x1E), 1, 'Reserved']];
      for (const [got, exp, what] of want) if (got !== exp) bad.push(`${what} ${got}, not ${exp}`);
      if (w(at + 0x0C) === 0 && w(at + 0x0E) === 0) bad.push('no WinFuncPtr');
      if (!zeros(at + 0x1F, at + 256)) bad.push('the unused bytes are not 0');
      return bad;
    };
    const info: string[] = [];
    if (text(0x800).slice(0, 4) !== 'VESA') info.push(`signature "${text(0x800).slice(0, 4)}"`);
    if (w(0x804) !== 0x0102) info.push(`version ${hex(w(0x804))}`);
    if (text(far(0x806)).length === 0) info.push('no OEM string');
    if (b(0x80A) | b(0x80B) | b(0x80C) | b(0x80D)) info.push('capabilities not 0');
    if (JSON.stringify(modes(far(0x80E))) !== JSON.stringify([0x100, 0x101, 0xFFFF])) info.push(`modes ${modes(far(0x80E)).map(hex).join(' ')}`);
    if (w(0x812) !== 16) info.push(`${w(0x812)} blocks of 64 KiB`);
    const m101 = modeBlock(0xA00, 480);
    const m100 = modeBlock(0xB00, 400);
    // Every pixel of the frame, against the byte of display memory that the program wrote there.
    let pixels = 'no frame';
    if (frame) {
      pixels = '';
      if (frame.width !== 640 || frame.height !== 480) pixels = `the frame is ${frame.width} x ${frame.height}`;
      for (let y = 0; y < frame.height && pixels === ''; y++) {
        for (let x = 0; x < frame.width; x++) {
          const at = y * 640 + x + 644;
          const want = dacColour(((at >> 16) + (at & 0xFFFF)) & 0xFF);
          const k = (y * frame.width + x) * 4;
          const got = (frame.rgba[k] << 16) | (frame.rgba[k + 1] << 8) | frame.rgba[k + 2];
          if (got !== want) { pixels = `pixel ${x}, ${y} is ${got.toString(16)}, not ${want.toString(16)}`; break; }
        }
      }
    }
    const ok = (at: number) => w(at) === 0x004F;
    return {
      check: this.id, unit: 'outcome', items: [
        item('VgaInfoBlock', ok(0x602) && info.length === 0, `AX = ${hex(w(0x602))}; ${info.join('; ')}`),
        item('ModeInfoBlock of 101h', ok(0x604) && m101.length === 0, `AX = ${hex(w(0x604))}; ${m101.join('; ')}`),
        item('ModeInfoBlock of 100h', ok(0x606) && m100.length === 0, `AX = ${hex(w(0x606))}; ${m100.join('; ')}`),
        item('an unlisted mode fails', w(0x608) === 0x014F, `AX = ${hex(w(0x608))}`),
        item('set mode 101h', ok(0x60A) && ok(0x60C) && w(0x60E) === 0x101 && frame?.width === 640 && frame?.height === 480,
          `AX = ${hex(w(0x60A))}, 4F03h's AX = ${hex(w(0x60C))} and BX = ${hex(w(0x60E))}, the frame ${frame ? `${frame.width} x ${frame.height}` : 'not drawn'}`),
        item('window A by INT 10h', ok(0x610) && w(0x612) === 7, `AX = ${hex(w(0x610))}, DX = ${w(0x612)}`),
        item('window A by far call', w(0x614) === 9, `DX = ${w(0x614)}`),
        item('the window\'s positions', pixels === '', pixels),
        item('logical scanline', ok(0x616) && w(0x618) === 640 && w(0x61A) === 640 && w(0x61C) === 1638,
          `AX = ${hex(w(0x616))}, BX = ${w(0x618)}, CX = ${w(0x61A)}, DX = ${w(0x61C)}`),
        item('display start', ok(0x61E) && ok(0x620) && (w(0x622) >> 8) === 0 && w(0x624) === 4 && w(0x626) === 1,
          `AX = ${hex(w(0x61E))} and ${hex(w(0x620))}, BH = ${w(0x622) >> 8}, CX = ${w(0x624)}, DX = ${w(0x626)}`),
        item('DAC width', ok(0x628) && (w(0x62A) >> 8) === 6, `AX = ${hex(w(0x628))}, BH = ${w(0x62A) >> 8}`),
      ],
    };
  },
});
export const vbeCheck = vbeCheckOn('dos-pc-vbe', 'dos_pc_486_svga');
export const vbeInstructions = vbeCheckOn('dos-pc-vbe-instructions', 'dos_pc_486_svga(CLOCKS = 12)');
