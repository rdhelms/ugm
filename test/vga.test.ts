// Checks of the VGA (machines/vga) against its documentation (the IBM Personal System/2 Hardware Interface Technical
// Reference's Video Graphics Array, and FreeVGA), driving its slot from here: registers set directly, as a program (or
// a BIOS) sets them, with the register values of UGM's VGA BIOS (checks/egabios.ts), which are IBM's for those modes.
// They check this description's own behaviour; no claim rests on them.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { elaborate, Session } from '../src/index.ts';
import { compiled } from '../src/compile.ts';
import { VGA_TABLES } from '../checks/egabios.ts';
import { machineSources } from './load.ts';

// The card as the root of a machine of this check's own, which shows its picture as the PC does.
const design = elaborate([...machineSources('vga'), { file: 'slot.ugm', text: `component slot {
  in addr: u20; in data: u8; in ior: u1; in iow: u1; in memr: u1; in memw: u1; out dout: u8;
  inst card: vga;
  comb {
    card.addr = addr; card.data = data; card.ior = ior; card.iow = iow; card.memr = memr; card.memw = memw;
    dout = card.dout;
  }
  host video screen(memory = card.screen, width = 640, height = 480, frame = card.frame, shown_width = card.columns,
    shown_height = card.rows, pixel_shape = [card.across, card.down]);
}` }], 'slot');
const SECOND = 4772727;

function card() {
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
  const out = (port: number, v: number) => strobe('iow', port, v);
  const inp = (port: number) => strobe('ior', port);
  const poke = (a: number, v: number) => strobe('memw', a, v);
  const peek = (a: number) => strobe('memr', a);
  const reg = (index: number, data: number, at: number) => { out(at, index); out(at + 1, data); };
  const plane = (p: number, off: number) => Number(m.memValue(m.memSlot('card.vram'), p * 65536 + off));
  // A mode, from its table: the sequencer held in reset, its registers, the sequencer running, the display on.
  const mode = (name: string) => {
    const t = VGA_TABLES[name];
    reg(0, 0x01, 0x3C4);
    for (let i = 0; i < 4; i++) reg(i + 1, t[i], 0x3C4);
    out(0x3C2, t[4]);
    reg(0x11, 0x00, 0x3D4);
    for (let i = 0; i < 25; i++) reg(i, t[5 + i], 0x3D4);
    inp(0x3DA);
    for (let i = 0; i < 21; i++) { out(0x3C0, i); out(0x3C0, t[30 + i]); }
    for (let i = 0; i < 9; i++) reg(i, t[51 + i], 0x3CE);
    reg(0, 0x03, 0x3C4);
    out(0x3C6, 0xFF);
    out(0x3C0, 0x20);
  };
  // DAC entry i, as 6-bit red, green and blue, through its ports.
  const dac = (i: number, r: number, g: number, b: number) => { out(0x3C8, i); out(0x3C9, r); out(0x3C9, g); out(0x3C9, b); };
  // The frames of `ticks` ticks.
  const frames = (ticks: number) => s.run(ticks).frames;
  const pixel = (f: { width: number; rgba: Uint8Array }, x: number, y: number) => {
    const i = (y * f.width + x) * 4;
    return (f.rgba[i] << 16) | (f.rgba[i + 1] << 8) | f.rgba[i + 2];
  };
  return { s, out, inp, poke, peek, reg, plane, mode, dac, frames, pixel };
}

test('the VGA\'s DAC takes red, green and blue at 3C9h, moving to the next entry after blue, and gives them back from the read index at 3C7h; 3C7h reads its state', () => {
  const c = card();
  c.out(0x3C8, 10);
  for (const v of [1, 2, 3, 4, 5, 6]) c.out(0x3C9, v); // entries 10 and 11
  assert.equal(c.inp(0x3C8), 12, 'the write index has moved past both');
  assert.equal(c.inp(0x3C7) & 3, 0, 'written last: the state reads 0');
  c.out(0x3C7, 10);
  assert.equal(c.inp(0x3C7) & 3, 3, 'the read index written last: the state reads 3');
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(() => c.inp(0x3C9)), [1, 2, 3, 4, 5, 6]);
  c.out(0x3C8, 20);
  c.out(0x3C9, 0xFF);
  c.out(0x3C9, 0x40);
  c.out(0x3C9, 0x3F);
  c.out(0x3C7, 20);
  assert.deepEqual([0, 1, 2].map(() => c.inp(0x3C9)), [0x3F, 0x00, 0x3F], 'six bits of each');
});

test('the VGA in mode 13h: chain 4 puts each byte in the plane of its address\'s low bits, and the picture is 320 x 200 pixels of 5:6, a pixel a byte through the DAC', () => {
  const c = card();
  c.mode('mode13');
  c.dac(7, 63, 32, 0);
  c.dac(200, 0, 21, 42);
  c.poke(0xA0000 + 5, 7); // pixel (5, 0)
  c.poke(0xA0000 + 320 * 199 + 318, 200); // pixel (318, 199)
  c.poke(0xA0000 + 0xC123, 9);
  assert.equal(c.plane(1, 4), 7, 'plane 1 (5 AND 3), at 4 (5 with bits 1..0 clear)');
  assert.equal(c.plane(2, (320 * 199 + 316) | 3), 200, 'bits 15..14 of FA3Eh (3) in bits 1..0');
  assert.equal(c.plane(3, 0xC120 | 3), 9);
  assert.equal(c.peek(0xA0000 + 5), 7, 'read mode 0 reads the plane of the address');
  assert.equal(c.peek(0xA0000 + 320 * 199 + 318), 200);
  const f = c.frames(SECOND / 10).at(-1)!;
  assert.deepEqual([f.width, f.height, f.pixelShape], [320, 200, { across: 5, down: 6 }]);
  assert.equal(c.pixel(f, 5, 0), 0xFF8200);
  assert.equal(c.pixel(f, 318, 199), 0x0055AA);
  assert.equal(c.pixel(f, 4, 0), 0x000000);
  c.out(0x3C6, 0x07); // the pixel mask: entry 200 is shown as 200 AND 7 = 0
  assert.equal(c.pixel(c.frames(SECOND / 10).at(-1)!, 318, 199), 0x000000);
});

test('the VGA times its frames from its CRT controller and dot clock: mode 13h at 70.09 frames a second, mode 10h at 70.09 in 350 lines, mode 12h at 59.94, with vertical retrace in input status 1', () => {
  for (const [name, rate, size, shape] of [['mode13', 70.086, [320, 200], [5, 6]], ['mode10', 70.086, [640, 350], [35, 48]], ['mode12', 59.94, [640, 480], [1, 1]]] as const) {
    const c = card();
    c.mode(name);
    c.frames(SECOND / 10);
    const f = c.frames(SECOND * 2);
    assert.ok(Math.abs(f.length / 2 - rate) < 0.6, `${name}: ${f.length / 2} frames a second`);
    const ticks = (f.at(-1)!.tick - f[0].tick) / (f.length - 1);
    assert.ok(Math.abs(SECOND / ticks - rate) < 0.02, `${name}: ${SECOND / ticks} frames a second`);
    assert.deepEqual([f[0].width, f[0].height], size);
    assert.deepEqual(f[0].pixelShape, { across: shape[0], down: shape[1] });
    // Input status 1's bit 3 is set in retrace, for 2 of the frame's lines: about 300 of its ticks.
    let seen = 0;
    for (let k = 0; k < 2000; k++) {
      if (c.inp(0x3DA) & 8) seen++;
      c.s.run(Math.round(SECOND / rate / 2000) - 3);
    }
    assert.ok(seen >= 5 && seen <= 15, `${name}: in retrace in ${seen} of 2000 reads over a frame`);
  }
});

test('the VGA\'s write mode 3 writes set/reset through the rotated byte AND the bit mask; in mode 12h the 16-colour palette goes through the DAC', () => {
  const c = card();
  c.mode('mode12');
  c.dac(0x3C, 63, 21, 21); // what palette register 12 holds: light red
  c.reg(0, 0x0C, 0x3CE); // set/reset: colour 12
  c.reg(5, 0x03, 0x3CE); // write mode 3
  c.reg(8, 0xFF, 0x3CE);
  c.peek(0xA0000 + 80 * 479 + 79);
  c.poke(0xA0000 + 80 * 479 + 79, 0x0F); // the last 4 pixels of the picture
  assert.deepEqual([0, 1, 2, 3].map((p) => c.plane(p, 80 * 479 + 79)), [0x00, 0x00, 0x0F, 0x0F]);
  const f = c.frames(SECOND / 10).at(-1)!;
  assert.equal(c.pixel(f, 639, 479), 0xFF5555);
  assert.equal(c.pixel(f, 635, 479), 0x000000);
});

test('the VGA\'s CRT controller registers 0 to 7 are not written while register 11h bit 7 is set, but for register 7\'s bit 4', () => {
  const c = card();
  c.reg(1, 0x4F, 0x3D4);
  c.reg(7, 0x00, 0x3D4);
  c.reg(0x11, 0x80, 0x3D4);
  c.reg(1, 0x27, 0x3D4);
  c.reg(7, 0xFF, 0x3D4);
  c.out(0x3D4, 1);
  assert.equal(c.inp(0x3D5), 0x4F);
  c.out(0x3D4, 7);
  assert.equal(c.inp(0x3D5), 0x10);
});

test('the VGA shows text of 9-dot characters, with the 8th dot repeated for C0h-DFh, 720 pixels wide in a 4:3 picture', () => {
  const c = card();
  c.mode('text80');
  c.reg(1, 0x00, 0x3C4); // 9 dots a character
  c.inp(0x3DA);
  c.out(0x3C0, 0x10); c.out(0x3C0, 0x0C); // blink, line graphics
  c.out(0x3C0, 0x13); c.out(0x3C0, 0x08); // horizontal panning 8: none, with 9 dots a character
  c.out(0x3C0, 0x20);
  for (let i = 0; i < 16; i++) c.dac(i, (i & 4) * 10, (i & 2) * 20, (i & 1) * 40);
  c.dac(0x07, 42, 42, 42);
  // The glyphs of characters 41h and C4h in plane 2: line 0 all dots.
  c.reg(4, 0x06, 0x3C4); c.reg(2, 0x04, 0x3C4); c.reg(5, 0x00, 0x3CE); c.reg(6, 0x04, 0x3CE);
  c.poke(0xA0000 + 0x41 * 32, 0xFF);
  c.poke(0xA0000 + 0xC4 * 32, 0xFF);
  c.reg(4, 0x02, 0x3C4); c.reg(2, 0x03, 0x3C4); c.reg(5, 0x10, 0x3CE); c.reg(6, 0x0E, 0x3CE);
  c.poke(0xB8000, 0x41); c.poke(0xB8001, 0x07);
  c.poke(0xB8002, 0xC4); c.poke(0xB8003, 0x07);
  const f = c.frames(SECOND / 10).at(-1)!;
  // 200 rows of 8 x 8 characters, each line shown twice: 720 x 200 pixels of 4 x 200 : 3 x 720 = 10:27.
  assert.deepEqual([f.width, f.height, f.pixelShape], [720, 200, { across: 10, down: 27 }]);
  assert.equal(c.pixel(f, 7, 0), 0xAAAAAA);
  assert.equal(c.pixel(f, 8, 0), 0x000000, 'the 9th dot of A: the background');
  assert.equal(c.pixel(f, 17, 0), 0xAAAAAA, 'the 9th dot of C4h: the 8th again');
});
