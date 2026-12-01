// Checks of the AdLib card (machines/adlib) and the Sound Blaster (machines/soundblaster) against their documentation,
// driving their slot pins from here: the AdLib Music Synthesizer Card Programming Guide (Ad Lib Inc., 1987) and the
// Sound Blaster Series Hardware Programming Guide (Creative Technology, 1993). They check these descriptions' own
// behaviour; no claim rests on them.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { Session } from '../src/index.ts';
import { compiled } from '../src/compile.ts';
import { machineDesign } from './load.ts';

// A card in a slot: the processor's port reads and writes, a DMA transfer, and ticks.
function slot(root: string, dir: string) {
  const s = new Session(machineDesign(root, dir), compiled);
  const m = s.machine;
  const signal = (name: string) => {
    m.settle();
    return Number(m.signal(name));
  };
  const out = (port: number, v: number) => {
    s.setInput('addr', BigInt(port));
    s.setInput('data', BigInt(v));
    s.setInput('iow', 1n);
    s.run(2);
    s.setInput('iow', 0n);
    s.run(2);
  };
  const inp = (port: number): number | null => {
    s.setInput('addr', BigInt(port));
    s.setInput('ior', 1n);
    const v = signal('hit') === 1 ? signal('dout') : null;
    s.run(2);
    s.setInput('ior', 0n);
    s.run(2);
    return v;
  };
  return { s, signal, out, inp };
}

test('the AdLib card answers at 388h with the YM3812\'s status and takes its address there and its data at 389h; it does not answer 389h or other ports; the chip makes a sample every 96 ticks', () => {
  const { s, signal, out, inp } = slot('adlib_card', 'adlib');
  assert.equal(inp(0x388), 0x06);
  assert.equal(inp(0x389), null);
  assert.equal(inp(0x38A), null);
  assert.equal(inp(0x220), null);
  out(0x388, 0x02);
  out(0x389, 0xFF);
  out(0x388, 0x04);
  out(0x389, 0x21); // timer 1 at FFh: 4 samples
  s.run(96 * 4 + 1);
  assert.equal(inp(0x388)! & 0xE0, 0xC0, 'timer 1 overflowed after 80 us');
  // Samples: one tick in 96.
  let strobes = 0;
  for (let i = 0; i < 960; i++) {
    strobes += signal('sample');
    s.run(1);
  }
  assert.equal(strobes, 10);
});

test('the Sound Blaster\'s DSP holds AAh about 100 us after its reset is released, as the guide says, and not before; its read buffer\'s status shows it', () => {
  const { s, out, inp } = slot('sound_blaster', 'soundblaster');
  out(0x226, 1);
  out(0x226, 0);
  assert.equal(inp(0x22E)! & 0x80, 0, 'nothing to read yet');
  s.run(500);
  assert.equal(inp(0x22E)! & 0x80, 0x80);
  assert.equal(inp(0x22A), 0xAA);
  assert.equal(inp(0x22E)! & 0x80, 0, 'read');
  assert.equal(inp(0x22C)! & 0x80, 0, 'the write buffer takes a byte');
});

test('the Sound Blaster\'s DSP answers its version (2.01), E0h with the byte inverted, and D8h with the speaker\'s state; 10h plays a byte through the DAC, heard only with the speaker on', () => {
  const { s, signal, out, inp } = slot('sound_blaster', 'soundblaster');
  out(0x226, 1);
  out(0x226, 0);
  s.run(500);
  assert.equal(inp(0x22A), 0xAA);
  out(0x22C, 0xE1);
  assert.deepEqual([inp(0x22A), inp(0x22A)], [0x02, 0x01]);
  out(0x22C, 0xE0);
  out(0x22C, 0x5A);
  assert.equal(inp(0x22A), 0xA5);
  out(0x22C, 0xD8);
  assert.equal(inp(0x22A), 0x00);
  out(0x22C, 0x10);
  out(0x22C, 0xC0);
  assert.equal(signal('dsp_level'), 0, 'the speaker is off');
  out(0x22C, 0xD1);
  assert.equal(signal('dsp_level'), 0x4000);
  out(0x22C, 0xD8);
  assert.equal(inp(0x22A), 0xFF);
  out(0x22C, 0x10);
  out(0x22C, 0x00);
  assert.equal(signal('dsp_level'), 0x8000, '00h is the most negative level');
  out(0x22C, 0xD3);
  assert.equal(signal('dsp_level'), 0);
});

test('the Sound Blaster\'s DSP plays by DMA: it asks for a byte each sample period of 256 - t us, plays each byte it is given, and after the count interrupts and stops (14h), or goes on block after block until DAh (1Ch); reading 22Eh acknowledges the interrupt', () => {
  const { s, signal, out, inp } = slot('sound_blaster', 'soundblaster');
  out(0x226, 1);
  out(0x226, 0);
  s.run(500);
  inp(0x22A);
  out(0x22C, 0xD1);
  out(0x22C, 0x40);
  out(0x22C, 156); // 100 us: 477.27 ticks
  // Gives a byte whenever one is asked for, as the DMA controller does; counts the ticks between requests.
  const play = (ticks: number, bytes: number[]) => {
    const asked: number[] = [];
    let k = 0;
    for (let t = 0; t < ticks; t++) {
      if (signal('drq') === 1) {
        asked.push(t);
        s.setInput('dack', 2n);
        s.setInput('data', BigInt(bytes[k++ % bytes.length]));
        s.setInput('dma_iow', 1n);
        s.run(2);
        s.setInput('dma_iow', 0n);
        s.setInput('dack', 0n);
        t += 2;
      }
      s.run(1);
    }
    return asked;
  };
  out(0x22C, 0x14);
  out(0x22C, 2); // 3 bytes
  out(0x22C, 0);
  const asked = play(3000, [0x90, 0xA0, 0xB0]);
  assert.equal(asked.length, 3, 'three bytes, then it stops');
  for (let i = 1; i < 3; i++) assert.ok(Math.abs(asked[i] - asked[i - 1] - 477) <= 1, `${asked[i] - asked[i - 1]} ticks between requests`);
  assert.equal(signal('dsp_level'), 0x3000, 'the last byte played: B0h');
  assert.equal(signal('irq'), 1, 'interrupt 7 after the last byte');
  inp(0x22E);
  assert.equal(signal('irq'), 0, 'acknowledged');
  out(0x22C, 0x48);
  out(0x22C, 1); // blocks of 2 bytes
  out(0x22C, 0);
  out(0x22C, 0x1C);
  assert.equal(play(2400, [0x80]).length, 5);
  assert.equal(signal('irq'), 1);
  inp(0x22E);
  out(0x22C, 0xDA); // ends after this block
  assert.ok(play(5000, [0x80]).length <= 2);
  assert.equal(play(5000, [0x80]).length, 0);
});
