// Checks of the EGA (machines/ega) against IBM's technical reference, driving its slot from here: registers set
// directly, as a program (or a BIOS) sets them. They check this description's own behaviour; no claim rests on them.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { elaborate, Session } from '../src/index.ts';
import { compiled } from '../src/compile.ts';
import { TABLES } from '../checks/egabios.ts';
import { machineDesign, machineSources } from './load.ts';

const design = machineDesign('ega', 'ega');
const FRAME = 304 * 262;

function card() {
  const s = new Session(design);
  const m = (s as unknown as { machine: import('../src/executor.ts').Executor }).machine;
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
  const out = (port: number, v: number) => strobe('iow', port, v);
  const inp = (port: number) => strobe('ior', port);
  const poke = (a: number, v: number) => strobe('memw', a, v);
  const peek = (a: number) => strobe('memr', a);
  const pixel = (x: number, y: number) => Number(m.memValue(m.memSlot('screen'), y * 640 + x));
  const reg = (index: number, data: number, at: number) => { out(at, index); out(at + 1, data); };
  // The CRT controller's 25 registers, from register 0.
  const crtc = (values: number[]) => values.forEach((v, i) => reg(i, v, 0x3D4));
  // Mode 0Dh, 320 x 200 in 16 colours, as IBM's BIOS sets it for the Color Display.
  const mode0d = () => {
    reg(1, 0x0B, 0x3C4); reg(2, 0x0F, 0x3C4); reg(4, 0x06, 0x3C4);
    reg(5, 0x00, 0x3CE); reg(6, 0x05, 0x3CE); reg(7, 0x0F, 0x3CE); reg(8, 0xFF, 0x3CE);
    crtc([0x37, 0x27, 0x2D, 0x37, 0x30, 0x14, 0x04, 0x11, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xE1, 0x24, 0xC7, 0x14, 0x00, 0xE0, 0xF0, 0xE3, 0xFF]);
    inp(0x3DA);
    [0, 1, 2, 3, 4, 5, 6, 7, 0x10, 0x11, 0x12, 0x13, 0x14, 0x15, 0x16, 0x17].forEach((v, i) => { out(0x3C0, i); out(0x3C0, v); });
    out(0x3C0, 0x10); out(0x3C0, 0x01);
    out(0x3C0, 0x12); out(0x3C0, 0x0F);
    out(0x3C0, 0x20); // the display on
  };
  return { s, out, inp, poke, peek, pixel, reg, crtc, mode0d };
}

test('the EGA in mode 0Dh draws a pixel that write mode 2 sets through the bit mask, two dots wide', () => {
  const c = card();
  c.mode0d();
  c.reg(5, 0x02, 0x3CE); // write mode 2
  c.reg(8, 0x80, 0x3CE); // only the leftmost pixel
  c.peek(0xA0000); // load the latches
  c.poke(0xA0000, 12); // colour 12: light red
  c.s.run(FRAME);
  assert.equal(c.pixel(0, 0), 0xFF5555);
  assert.equal(c.pixel(1, 0), 0xFF5555, 'two dots a pixel');
  assert.equal(c.pixel(2, 0), 0x000000, 'the next pixel is colour 0');
});

test('the EGA\'s write mode 0 applies set/reset and the logical operation with the latches; read mode 1 compares colours', () => {
  const c = card();
  c.mode0d();
  c.reg(0, 0x09, 0x3CE); // set/reset: colour 9
  c.reg(1, 0x0F, 0x3CE); // enabled on every plane
  c.reg(8, 0xF0, 0x3CE);
  c.peek(0xA0001);
  c.poke(0xA0001, 0); // pixels 8..11 become colour 9
  c.reg(1, 0x00, 0x3CE);
  c.reg(3, 0x10, 0x3CE); // OR with the latches
  c.reg(8, 0xFF, 0x3CE);
  c.reg(2, 0x0F, 0x3C4);
  c.peek(0xA0001);
  c.reg(2, 0x02, 0x3C4); // plane 1 only
  c.poke(0xA0001, 0x0F); // pixels 12..15 gain plane 1: colour 2
  c.reg(2, 0x0F, 0x3C4);
  c.reg(3, 0x00, 0x3CE);
  c.s.run(FRAME);
  assert.deepEqual([16, 22, 24, 30].map((x) => c.pixel(x, 0)), [0x5555FF, 0x5555FF, 0x00AA00, 0x00AA00]);
  c.reg(5, 0x08, 0x3CE); // read mode 1
  c.reg(2, 0x09, 0x3CE); // colour 9
  c.reg(7, 0x0F, 0x3CE);
  assert.equal(c.peek(0xA0001), 0xF0, 'pixels 8..11 are colour 9');
});

test('the EGA shows 80-column text from planes 0 and 1 with the font in plane 2', () => {
  const c = card();
  c.reg(1, 0x01, 0x3C4); c.reg(4, 0x02, 0x3C4); // odd/even
  c.reg(5, 0x10, 0x3CE); c.reg(6, 0x0E, 0x3CE); // text, B8000h
  // Mode 3's: 80 characters of 8 lines a row, word mode without CGA's banks, and the line compare past the picture.
  c.crtc([0x70, 0x4F, 0x5C, 0x2F, 0x5F, 0x07, 0x04, 0x11, 0x00, 0x07, 0x06, 0x07, 0x00, 0x00, 0x00, 0x00, 0xE1, 0x24, 0xC7, 0x28, 0x08, 0xE0, 0xF0, 0xA3, 0xFF]);
  c.inp(0x3DA);
  for (let i = 0; i < 16; i++) { c.out(0x3C0, i); c.out(0x3C0, i < 8 ? i : i + 8); }
  c.out(0x3C0, 0x10); c.out(0x3C0, 0x00);
  c.out(0x3C0, 0x12); c.out(0x3C0, 0x0F);
  c.out(0x3C0, 0x20);
  // A glyph for character 1 in plane 2: a full row of dots on line 0.
  c.reg(4, 0x06, 0x3C4); c.reg(2, 0x04, 0x3C4); c.reg(5, 0x00, 0x3CE); c.reg(6, 0x0E, 0x3CE); c.reg(8, 0xFF, 0x3CE);
  c.poke(0xB8000 + 32, 0xFF);
  c.reg(4, 0x02, 0x3C4); c.reg(2, 0x03, 0x3C4); c.reg(5, 0x10, 0x3CE);
  c.poke(0xB8000, 1); // character 1
  c.poke(0xB8001, 0x1E); // yellow on blue
  c.s.run(2 * FRAME); // a whole frame from its start, whose row counters began with these registers
  assert.equal(c.pixel(0, 0), 0xFFFF55);
  assert.equal(c.pixel(7, 0), 0xFFFF55);
  assert.equal(c.pixel(0, 1), 0x0000AA, 'line 1 of the glyph is empty: the background');
});

// The card as the root of a machine of this check's own, which shows its picture as the PC does.
const slot = elaborate([...machineSources('ega'), { file: 'slot.ugm', text: `component slot {
  in addr: u20; in data: u8; in ior: u1; in iow: u1; in memr: u1; in memw: u1; out dout: u8;
  inst card: ega;
  comb {
    card.addr = addr; card.data = data; card.ior = ior; card.iow = iow; card.memr = memr; card.memw = memw;
    dout = card.dout;
  }
  host video screen(memory = card.screen, width = 640, height = 350, frame = card.frame, shown_width = card.columns,
    shown_height = card.rows, pixel_shape = [card.across, card.down]);
}` }], 'slot');

test('the EGA times its frames from its CRT controller and dot clock: mode 0Dh at 59.92 frames a second in 200 lines, mode 10h at 59.70 in 350, with vertical retrace in input status 1 for the lines of registers 10h and 11h', () => {
  const SECOND = 4772727;
  // Each mode's frame rate, shown lines, dots' shape, and lines of vertical retrace among its lines (from register 10h
  // to the line whose low 4 bits are register 11h's: E1h to E4h of 262, and 15Eh to 16Bh of 366).
  for (const [name, rate, height, shape, retrace, lines] of [['mode0d', 59.92, 200, [5, 12], 3, 262], ['mode10', 59.70, 350, [35, 48], 13, 366]] as const) {
    const s = new Session(slot, compiled);
    const io = (name: string, addr: number, data = 0): number => {
      s.setInput('addr', BigInt(addr));
      s.setInput('data', BigInt(data));
      s.setInput(name, 1n);
      s.run(1);
      s.machine.settle();
      const v = Number(s.machine.signal('dout'));
      s.setInput(name, 0n);
      s.run(1);
      return v;
    };
    const reg = (at: number, index: number, v: number) => { io('iow', at, index); io('iow', at + 1, v); };
    // The mode's table, as UGM's EGA BIOS writes it (checks/egabios.ts), then the display on.
    const t = TABLES[name];
    for (let i = 0; i < 4; i++) reg(0x3C4, i + 1, t[i]);
    io('iow', 0x3C2, t[4]);
    for (let i = 0; i < 25; i++) reg(0x3D4, i, t[5 + i]);
    io('ior', 0x3DA);
    for (let i = 0; i < 20; i++) { io('iow', 0x3C0, i); io('iow', 0x3C0, t[30 + i]); }
    for (let i = 0; i < 9; i++) reg(0x3CE, i, t[50 + i]);
    io('iow', 0x3C0, 0x20);
    s.run(SECOND / 10);
    const f = s.run(SECOND * 2).frames;
    const ticks = (f.at(-1)!.tick - f[0].tick) / (f.length - 1);
    assert.ok(Math.abs(SECOND / ticks - rate) < 0.02, `${name}: ${SECOND / ticks} frames a second`);
    assert.deepEqual([f[0].width, f[0].height, f[0].pixelShape], [640, height, { across: shape[0], down: shape[1] }]);
    // Input status 1's bit 3 is set in retrace.
    let seen = 0;
    for (let k = 0; k < 2000; k++) {
      if (io('ior', 0x3DA) & 8) seen++;
      s.run(Math.round(SECOND / rate / 2000) - 2);
    }
    assert.ok(Math.abs(seen - 2000 * retrace / lines) < 8, `${name}: in retrace in ${seen} of 2000 reads over a frame`);
  }
});
