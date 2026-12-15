// The Cirrus Logic CL-GD5422 (machines/vga, root cl_gd5422: the VGA with CL_GD5422 = 1) against the rules of Cirrus
// Logic's CL-GD542X Technical Reference Manual (May 1995) that the description takes from it, each rule a run of the card
// on the compiled tier, driven through its slot as a program drives it (each port access and memory access a strobe),
// then read: its registers through its ports, its display memory (each plane 256 KiB, byte x of display memory byte
// x / 4 of plane x mod 4), and the picture it draws. The unit is a rule; the section that states it is in brackets.
//
//   SR6 locks and unlocks (9.1)        after a write of 12h, 1Ah or 92h (bits 4, 2, 1, 0 being 1, 0, 1, 0) SR6 reads 12h;
//                                      after 00h, 13h or 02h it reads 0Fh; at power-on it reads 0Fh
//   locked extensions (9.1)            while locked, a write to GR9 is lost (it reads 0 once unlocked), and GR9, SR7 and
//                                      CR27h read as the registers the card does not decode (GR0, SR0, CR0)
//   the ID (9.56)                      CR27h reads 8Ch (the CL-GD5422: 100011b in bits 7..2), and a write leaves it
//   single-page offset (9.19, D1 8.1)  with GR9 = n, a write at A0000h + k reaches display memory byte n x 4 KiB + k
//                                      (packed pixels), and a read at A0000h + k with GR9 = 0 gives it back once
//                                      n x 4 KiB + k is below 64 KiB
//   dual-page offsets (9.20, 9.21)     with GRB bit 0 set, A0000h-A7FFFh is offset by GR9 and A8000h-AFFFFh by GRA
//                                      (the CPU's bits 14..0 for each); with it clear, GR9 offsets the whole window
//   packed pixels (9.2, 9.52)          with SR7 bit 0 set, the bytes written at A0000h + k for k = 0 to 7 and at A4000h
//                                      are display memory bytes k and 4000h; without it, in chain 4, A4000h's byte is
//                                      the VGA's (plane 0, at 4001h: XMA with its bits 15..14 in bits 1..0) without CR1B
//                                      bit 1, and with it and GR9 = 10h (XMA 14000h) plane 0's at 14001h (bits 17..16)
//   8 pixels a character clock (9.2)   in the 640 x 480 mode of the BIOS's table (checks/egabios.ts, 5Fh), the picture is
//                                      640 x 480, its pixel x of line y the DAC entry of display memory byte y x 640 + x
//                                      (the attribute controller's palette not applied, no pixel two dots wide)
//   the start address's bits (9.52)    CR1B bits 0 and 2 are bits 16 and 17 of the start address: with CR1B = 03h
//                                      (bit 0 and the extended wrap) the picture begins at display memory byte 40000h
//   the offset's bit 8 (9.52)          CR1B bit 4 is bit 8 of the offset: with CR13h = 00h and CR1B = 12h, line 1 of the
//                                      picture begins at display memory byte 2048
//   the extended address wrap (9.52)   with the start address FF80h, the picture's first line runs from display memory
//                                      byte 3FE00h on, across 40000h with CR1B bit 1 set and back to byte 0 without it

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { compiled } from '../src/compile.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { SVGA_MODES } from './egabios.ts';

export const FILES = ['machines/vga/vga.ugm'];
const ROOT = 'cl_gd5422';
const PLANE = 262144;
const FRAME_TICKS = 200000; // more than two frames of 480 lines at 31.5 kHz, at the IBM PC's clock

type Card = {
  out(port: number, v: number): void;
  inp(port: number): number;
  poke(a: number, v: number): void;
  peek(a: number): number;
  reg(port: number, index: number, v: number): void;
  get(port: number, index: number): number;
  byte(x: number): number; // display memory byte x
  setByte(x: number, v: number): void;
  frame(): { columns: number; rows: number; pixel(x: number, y: number): number };
};

function card(design: ReturnType<typeof elaborate>): Card {
  const s = new Session(design, compiled);
  const m = s.machine;
  const strobe = (name: string, addr: number, data = 0): number => {
    s.setInput('addr', BigInt(addr));
    s.setInput('data', BigInt(data));
    s.setInput(name, 1n);
    s.run(1);
    m.settle();
    const v = Number(m.signal('dout'));
    s.run(1);
    s.setInput(name, 0n);
    s.run(1);
    return v;
  };
  const vram = m.memSlot('vram');
  const c: Card = {
    out: (port, v) => { strobe('iow', port, v); },
    inp: (port) => strobe('ior', port),
    poke: (a, v) => { strobe('memw', a, v); },
    peek: (a) => strobe('memr', a),
    reg: (port, index, v) => { c.out(port, index); c.out(port + 1, v); },
    get: (port, index) => { c.out(port, index); return c.inp(port + 1); },
    byte: (x) => Number(m.memValue(vram, (x & 3) * PLANE + (x >> 2))),
    setByte: (x, v) => m.setMemValue(vram, (x & 3) * PLANE + (x >> 2), BigInt(v)),
    frame: () => {
      s.run(FRAME_TICKS);
      m.settle();
      const columns = Number(m.signal('columns'));
      const rows = Number(m.signal('rows'));
      const screen = m.memSlot('screen');
      return { columns, rows, pixel: (x, y) => Number(m.memValue(screen, y * columns + x)) };
    },
  };
  return c;
}

const unlock = (c: Card) => c.reg(0x3C4, 6, 0x12);

// The CL-GD5422 in the BIOS's mode 5Fh (640 x 480, 256 colours, packed pixels), its DAC entry i = (i mod 64, i / 4,
// (i mod 4) x 21), and its attribute palette registers all 3Fh (which packed pixels do not use).
function mode5f(c: Card): void {
  const t = SVGA_MODES.find((m) => m.mode === 0x5F)!.table;
  unlock(c);
  c.reg(0x3C4, 0, 0x01);
  for (let i = 0; i < 4; i++) c.reg(0x3C4, i + 1, t[i]);
  c.out(0x3C2, t[4]);
  c.reg(0x3D4, 0x11, 0x00);
  for (let i = 0; i < 25; i++) c.reg(0x3D4, i, t[5 + i]);
  c.inp(0x3DA);
  for (let i = 0; i < 21; i++) { c.out(0x3C0, i); c.out(0x3C0, i < 16 ? 0x3F : t[30 + i]); }
  for (let i = 0; i < 9; i++) c.reg(0x3CE, i, t[51 + i]);
  c.reg(0x3C4, 7, 0x01);
  c.reg(0x3D4, 0x1B, 0x02);
  c.reg(0x3C4, 0, 0x03);
  c.out(0x3C6, 0xFF);
  c.out(0x3C8, 0);
  for (let i = 0; i < 256; i++) { c.out(0x3C9, i & 0x3F); c.out(0x3C9, i >> 2); c.out(0x3C9, (i & 3) * 21); }
  c.out(0x3C0, 0x20);
}

const six = (v: number) => (v << 2) | (v >> 4);
const dac = (i: number) => (six(i & 0x3F) << 16) | (six(i >> 2) << 8) | six((i & 3) * 21);
// Display memory byte x's pattern: distinct from its neighbours' and from those 64 KiB away.
const pattern = (x: number) => (x + (x >> 8) * 7 + (x >> 16) * 13) & 0xFF;

const RULES: [string, (c: Card) => string][] = [
  ['SR6 locks and unlocks', (c) => {
    const bad: string[] = [];
    if (c.get(0x3C4, 6) !== 0x0F) bad.push(`at power-on SR6 reads ${c.get(0x3C4, 6)}`);
    for (const [v, want] of [[0x12, 0x12], [0x00, 0x0F], [0x1A, 0x12], [0x13, 0x0F], [0x92, 0x12], [0x02, 0x0F]]) {
      c.reg(0x3C4, 6, v);
      const got = c.get(0x3C4, 6);
      if (got !== want) bad.push(`after ${v.toString(16)}h SR6 reads ${got.toString(16)}h, not ${want.toString(16)}h`);
    }
    return bad.join('; ');
  }],
  ['locked extensions', (c) => {
    const bad: string[] = [];
    c.reg(0x3CE, 0, 0x0A);
    c.reg(0x3C4, 0, 0x03);
    c.reg(0x3D4, 0, 0x5F);
    c.reg(0x3CE, 9, 0x55);
    if (c.get(0x3CE, 9) !== 0x0A) bad.push(`locked, GR9 reads ${c.get(0x3CE, 9).toString(16)}h, not GR0's 0Ah`);
    if (c.get(0x3C4, 7) !== 0x03) bad.push(`locked, SR7 reads ${c.get(0x3C4, 7).toString(16)}h, not SR0's 03h`);
    if (c.get(0x3D4, 0x27) !== 0x5F) bad.push(`locked, CR27h reads ${c.get(0x3D4, 0x27).toString(16)}h, not CR0's 5Fh`);
    unlock(c);
    if (c.get(0x3CE, 9) !== 0) bad.push(`the write to GR9 while locked was kept: ${c.get(0x3CE, 9).toString(16)}h`);
    return bad.join('; ');
  }],
  ['the ID', (c) => {
    unlock(c);
    const first = c.get(0x3D4, 0x27);
    c.reg(0x3D4, 0x27, 0x00);
    const after = c.get(0x3D4, 0x27);
    return first === 0x8C && after === 0x8C ? '' : `CR27h reads ${first.toString(16)}h, then ${after.toString(16)}h after a write of 00h`;
  }],
  ['single-page offset', (c) => {
    mode5f(c);
    const bad: string[] = [];
    for (const [n, k] of [[1, 0x10], [0x23, 0x3456], [0xFF, 0xFFF]]) {
      c.reg(0x3CE, 9, n);
      c.poke(0xA0000 + k, (0xC0 + n) & 0xFF);
      const at = n * 4096 + k;
      if (c.byte(at) !== ((0xC0 + n) & 0xFF)) bad.push(`GR9 = ${n.toString(16)}h: byte ${at.toString(16)}h is ${c.byte(at).toString(16)}h`);
    }
    c.reg(0x3CE, 9, 0);
    const back = c.peek(0xA1010);
    if (back !== 0xC1) bad.push(`read back at A1010h: ${back.toString(16)}h`);
    return bad.join('; ');
  }],
  ['dual-page offsets', (c) => {
    mode5f(c);
    const bad: string[] = [];
    c.reg(0x3CE, 9, 0x10);
    c.reg(0x3CE, 0x0A, 0x20);
    c.reg(0x3CE, 0x0B, 0x01);
    c.poke(0xA0123, 0x11);
    c.poke(0xA8123, 0x22);
    if (c.byte(0x10123) !== 0x11) bad.push(`A0123h reached ${c.byte(0x10123).toString(16)}h at 10123h`);
    if (c.byte(0x20123) !== 0x22) bad.push(`A8123h did not reach 20123h (${c.byte(0x20123).toString(16)}h)`);
    c.reg(0x3CE, 0x0B, 0x00);
    c.poke(0xA8124, 0x33);
    if (c.byte(0x18124) !== 0x33) bad.push(`single-page, A8124h did not reach 18124h (${c.byte(0x18124).toString(16)}h)`);
    return bad.join('; ');
  }],
  ['packed pixels', (c) => {
    mode5f(c);
    const bad: string[] = [];
    for (let k = 0; k < 8; k++) c.poke(0xA0000 + k, 0x40 + k);
    for (let k = 0; k < 8; k++) if (c.byte(k) !== 0x40 + k) bad.push(`byte ${k} is ${c.byte(k).toString(16)}h`);
    c.poke(0xA4000, 0x5A);
    if (c.byte(0x4000) !== 0x5A) bad.push(`A4000h did not reach byte 4000h`);
    c.reg(0x3C4, 7, 0x00); // chain 4 alone
    c.reg(0x3D4, 0x1B, 0x00); // without the extended wrap: the VGA's addressing
    c.poke(0xA4000, 0xA5);
    if (c.byte(0x4001 * 4) !== 0xA5) bad.push('in chain 4, A4000h did not reach plane 0 at 4001h');
    c.reg(0x3D4, 0x1B, 0x02); // with it: XMA's bits 17..16 in the planes' address's bits 1..0
    c.reg(0x3CE, 9, 0x10);
    c.poke(0xA4000, 0x96);
    if (c.byte(0x14001 * 4) !== 0x96) bad.push('in chain 4 with the extended wrap, A4000h with GR9 = 10h did not reach plane 0 at 14001h');
    return bad.join('; ');
  }],
  ['8 pixels a character clock', (c) => {
    mode5f(c);
    for (let x = 0; x < 640 * 480; x++) c.setByte(x, pattern(x));
    const f = c.frame();
    if (f.columns !== 640 || f.rows !== 480) return `the picture is ${f.columns} x ${f.rows}`;
    for (let y = 0; y < 480; y++) for (let x = 0; x < 640; x++) if (f.pixel(x, y) !== dac(pattern(y * 640 + x))) return `pixel ${x}, ${y} is ${f.pixel(x, y).toString(16)}`;
    return '';
  }],
  ['the start address\'s bits', (c) => {
    mode5f(c);
    for (let x = 0x40000; x < 0x40000 + 640 * 2; x++) c.setByte(x, pattern(x));
    c.reg(0x3D4, 0x1B, 0x03);
    const f = c.frame();
    for (let y = 0; y < 2; y++) for (let x = 0; x < 640; x++) if (f.pixel(x, y) !== dac(pattern(0x40000 + y * 640 + x))) return `pixel ${x}, ${y} is ${f.pixel(x, y).toString(16)}`;
    return '';
  }],
  ['the offset\'s bit 8', (c) => {
    mode5f(c);
    for (let x = 0; x < 4096; x++) c.setByte(x, pattern(x));
    c.reg(0x3D4, 0x13, 0x00);
    c.reg(0x3D4, 0x1B, 0x12);
    const f = c.frame();
    for (let x = 0; x < 640; x++) if (f.pixel(x, 1) !== dac(pattern(2048 + x))) return `pixel ${x}, 1 is ${f.pixel(x, 1).toString(16)}`;
    return '';
  }],
  ['the extended address wrap', (c) => {
    mode5f(c);
    for (let x = 0; x < 640; x++) { c.setByte(x, pattern(x)); c.setByte(0x3FE00 + x, pattern(0x3FE00 + x)); }
    c.reg(0x3D4, 0x0C, 0xFF);
    c.reg(0x3D4, 0x0D, 0x80);
    const bad: string[] = [];
    for (const [cr1b, from] of [[0x02, 0x3FE00], [0x00, -0x200]] as [number, number][]) {
      c.reg(0x3D4, 0x1B, cr1b);
      const f = c.frame();
      for (let x = 0; x < 640; x++) {
        const at = x < 512 ? 0x3FE00 + x : from + x;
        if (f.pixel(x, 0) !== dac(pattern(at))) { bad.push(`CR1B = ${cr1b.toString(16)}h: pixel ${x}, 0 is not byte ${at.toString(16)}h's`); break; }
      }
    }
    return bad.join('; ');
  }],
];

export const vgaClGd5422: Check = {
  id: 'vga-cl-gd5422',
  machine: 'vga',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const design = elaborate(sources, ROOT);
    const items: ItemResult[] = RULES.map(([id, rule]) => {
      const why = rule(card(design));
      return { id, passed: why === '' ? 1 : 0, total: 1, failures: why === '' ? [] : [why] };
    });
    return { check: this.id, unit: 'rule', items };
  },
};
