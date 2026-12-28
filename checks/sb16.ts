// The Sound Blaster 16 (machines/sb16, root sound_blaster_16, clocked at 33 MHz) against the rules that the description
// takes from its documentation, each rule a run of the card on the compiled tier, driven through its slot as a program
// and the board's DMA controllers drive it: each port access a strobe of the slot's I/O read or write, and each DMA
// transfer, when the card asks for one (`drq`), an acknowledge of the channel asked for (`dack`) with the slot's DMA
// write (a byte, or a word on a 16-bit channel, on `data`) or read (the card's `dout`). The unit is a rule; where in
// its source the rule is stated is in brackets. These rules are checked against the description, not against a card:
// no recording of a Sound Blaster 16 backs them.
//
// The Sound Blaster Series Hardware Programming Guide (Creative Technology, 1993; sbGuide), by chapter:
//   reset and version (2; 6, E1h)     after 1 then 0 at 226h the DSP reads AAh at 22Ah, and E1h reads 04h, 05h
//   the rate commands (6, 41h, 42h)   41h ACh 44h (44,100 samples a second) asks for a sample every CLOCK / 44,100
//                                     ticks; 42h sets the same; a rate below 5,000 is taken as 5,000
//   8-bit single-cycle (3; 6, Cxh)    C0h 00h with a length of 3 asks for 4 bytes on DMA channel 1 and then for no
//                                     more, plays each unsigned byte b as (b - 128) x 256 on both channels, and then
//                                     raises interrupt 5 with bit 0 of mixer register 82h, until 22Eh is read
//   16-bit auto-init (2; 6, Bxh, D9h) B6h 10h with a length of 3 asks for words on DMA channel 5, plays each signed
//                                     word, raises interrupt 5 with bit 1 of register 82h after every 4 (a read of
//                                     22Fh, not 22Eh, acknowledges it) and goes on, until D9h ends it after its block
//   stereo (6, Bxh)                   B4h 30h with 41h's rate asks for two words in each sample period, the first the
//                                     left channel's and the second the right's
//   pause and continue (6, D0h-D6h)   D5h stops a 16-bit transfer's requests and D6h resumes them; D0h does not stop
//                                     them
//   16 bits by the 8-bit channel (2)  with register 81h 02h (no 16-bit channel), B0h 10h asks for each word as two
//                                     bytes on channel 1, the low byte first
//   the speaker on 4.xx (6, D1h, D3h) after D3h a transfer still plays; D8h reads 00h after D3h and FFh after D1h
//   the interrupt and DMA select (2)  registers 80h and 81h read 02h and 22h at power-on; with 80h 08h the interrupt
//                                     is IRQ 10, and with 81h 28h 8-bit transfers ask on channel 3
//   the CT1745 (4)                    30h reads C0h and 22h CCh at power-on; 22h FFh sets 30h and 31h to F8h; 3Ch,
//                                     3Dh, 3Eh and 44h read 1Fh, 15h, 0Bh and 80h; a write to 00h restores them all
//   the volumes (4)                   each step of 30h-37h (their bits 7-3) is 2 dB, from -62 dB to 0 dB: a sample of the
//                                     DSP follows 32h and 33h, one of the MIDI connector's board 34h and 35h, one of the
//                                     CD's 36h and 37h, and all of them 30h and 31h, left and right by themselves; bits
//                                     2 and 1 of 3Ch switch the CD's left and right off
//   the MPU-401 in UART mode (5)      FFh (outside UART mode) puts FEh at 330h, with interrupt 5 and bit 2 of register
//                                     82h until 330h is read; 3Fh too; in UART mode a byte written to 330h is sent,
//                                     outside it it is not
//   the FM chip's status (Introduction; A) 388h, 228h and 220h read 00h, a YMF262's status, where a YM3812's reads 06h
//   the FM chip's second bank (A)     with its NEW bit set through 38Ah and 38Bh, a channel of its second bank sounds, at
//                                     the right alone when its register C0 says so
//
// Roland's MPU-401 Technical Reference Manual (version 1.5A, 1985; mpuRoland), whose interface the card's MPU-401 has:
//   the status port (host interface)  bit 7 (DSR) and bit 6 (DRR) are active low: 331h reads bit 7 1 with nothing to
//                                     read and 0 while a byte waits, and bit 6 0 (the interface takes a byte)
//   no acknowledgement out of UART mode (4.1, 5.3)  FFh sent in UART mode leaves it and puts nothing at 330h; a byte
//                                     written to 330h then is not sent
//   UART mode takes only FFh (5.3)    in UART mode, 3Fh at 331h puts nothing at 330h
//
// The IBM Game Control Adapter's technical reference (in IBM's Options and Adapters Technical Reference; gameIbm):
//   the one-shots (Interface)         a write to 201h starts them: bits 3..0 read 1, and bits 0 and 1 (joystick A's
//                                     axes) fall after 24.2 us + 0.011 us x r: r 0 O at the stick's up or left end,
//                                     50 kO at its centre, 100 kO at its down or right end
//   the buttons (Trigger Buttons)     bits 7..4 read 1 while open and 0 while pressed
//   the open axes (Interface)         joystick B is not attached: bits 2 and 3, with no resistance to time them, stay 1

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { compiled } from '../src/compile.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';

export const FILES = ['machines/sb16/sb16.ugm', 'machines/soundblaster/soundblaster.ugm', 'machines/ymf262/ymf262.ugm', 'machines/ym3812/ym3812.ugm'];
const ROOT = 'sound_blaster_16';
const CLOCK = 33000000;

type Card = {
  s: Session;
  sig(name: string): number;
  out(port: number, v: number): void;
  inp(port: number): number | null;
  reset(): number | null; // reads 22Ah after the reset
  dsp(...bytes: number[]): void;
  mixer(index: number, v?: number): number;
  // Runs `ticks` ticks, serving each DMA request with the next of `give` (a byte or a word, by channel); returns each
  // request's tick and channel.
  serve(ticks: number, give: (channel: number) => number): { at: number; channel: number }[];
};

function card(design: ReturnType<typeof elaborate>): Card {
  const s = new Session(design, compiled);
  const m = s.machine;
  const sig = (name: string): number => { m.settle(); return Number(m.signal(name)); };
  const strobe = (name: string, port: number, v = 0): number | null => {
    s.setInput('addr', BigInt(port));
    s.setInput('data', BigInt(v));
    s.setInput(name, 1n);
    s.run(1);
    const got = sig('hit') === 1 ? sig('dout') : null;
    s.run(1);
    s.setInput(name, 0n);
    s.run(2);
    return got;
  };
  const c: Card = {
    s,
    sig,
    out: (port, v) => { strobe('iow', port, v); },
    inp: (port) => strobe('ior', port),
    reset: () => {
      c.out(0x226, 1);
      c.out(0x226, 0);
      s.run(CLOCK / 10000 + 10);
      return c.inp(0x22A);
    },
    dsp: (...bytes) => { for (const b of bytes) c.out(0x22C, b); },
    mixer: (index, v) => {
      c.out(0x224, index);
      if (v !== undefined) c.out(0x225, v);
      return c.inp(0x225) ?? -1;
    },
    serve: (ticks, give) => {
      const asked: { at: number; channel: number }[] = [];
      for (let t = 0; t < ticks; t++) {
        const drq = sig('drq');
        if (drq !== 0) {
          const channel = 31 - Math.clz32(drq & -drq);
          asked.push({ at: t, channel });
          s.setInput('dack', BigInt(1 << channel));
          s.setInput('data', BigInt(give(channel)));
          s.setInput('dma_iow', 1n);
          s.run(2);
          s.setInput('dma_iow', 0n);
          s.setInput('dack', 0n);
          s.run(1);
          t += 2;
          continue;
        }
        s.run(1);
      }
      return asked;
    },
  };
  return c;
}

const hex = (n: number | null): string => (n === null ? 'nothing' : `${n.toString(16).toUpperCase().padStart(2, '0')}h`);
const signed16 = (v: number): number => (v << 16) >> 16;
const PERIOD_44100 = CLOCK / 44100;

type Rule = [string, (c: Card) => string];

const GUIDE: Rule[] = [
  ['reset and version', (c) => {
    const got = [c.reset()];
    c.dsp(0xE1);
    got.push(c.inp(0x22A), c.inp(0x22A));
    return got.join() === [0xAA, 0x04, 0x05].join() ? '' : `read ${got.map(hex).join(', ')}`;
  }],
  ['the rate commands', (c) => {
    c.reset();
    const bad: string[] = [];
    const gaps = (cmd: number, hi: number, lo: number): number[] => {
      c.dsp(cmd, hi, lo, 0xC0, 0x00, 7, 0);
      const at = c.serve(Math.ceil(CLOCK / 1000), () => 0x80).filter((r) => r.channel === 1).map((r) => r.at);
      c.reset();
      return at.slice(1).map((t, i) => t - at[i]);
    };
    for (const [cmd, rate] of [[0x41, 44100], [0x42, 44100], [0x41, 1000]]) {
      const want = CLOCK / Math.max(5000, rate);
      const g = gaps(cmd, rate >> 8, rate & 0xFF);
      if (g.length < 3 || g.some((x) => Math.abs(x - want) > 1)) bad.push(`${hex(cmd)} ${rate}: ${g.length + 1} requests, ${g.join(' ')} ticks apart, not ${want.toFixed(1)}`);
    }
    return bad.join('; ');
  }],
  ['8-bit single-cycle', (c) => {
    c.reset();
    const bad: string[] = [];
    c.dsp(0x41, 0xAC, 0x44, 0xC0, 0x00, 3, 0);
    const bytes = [0x90, 0xA0, 0x40, 0xF0];
    let k = 0;
    const levels: number[] = [];
    const asked = c.serve(Math.ceil(PERIOD_44100 * 8), () => {
      const b = bytes[k++];
      return b;
    });
    if (asked.length !== 4 || asked.some((r) => r.channel !== 1)) bad.push(`${asked.length} requests on channels ${[...new Set(asked.map((r) => r.channel))].join()}`);
    levels.push(signed16(c.sig('left')), signed16(c.sig('right')));
    if (levels[0] !== (0xF0 - 128) * 256 || levels[1] !== levels[0]) bad.push(`the last byte plays as ${levels.join(', ')}`);
    if ((c.sig('irq') & 0x20) === 0) bad.push('no interrupt 5');
    if ((c.mixer(0x82) & 7) !== 1) bad.push(`register 82h reads ${hex(c.mixer(0x82))}`);
    c.inp(0x22E);
    if (c.sig('irq') !== 0) bad.push('22Eh did not acknowledge it');
    return bad.join('; ');
  }],
  ['16-bit auto-init', (c) => {
    c.reset();
    const bad: string[] = [];
    c.dsp(0x41, 0xAC, 0x44, 0xB6, 0x10, 3, 0);
    const words = [0x1234, 0xF000, 0x7FFF, 0x8001];
    let k = 0;
    let irqs = 0;
    for (let block = 0; block < 3; block++) {
      const asked = c.serve(Math.ceil(PERIOD_44100 * 4.5), () => words[k++ % 4]);
      if (asked.some((r) => r.channel !== 5)) bad.push(`a request on channel ${asked.find((r) => r.channel !== 5)!.channel}`);
      if (c.sig('irq') & 0x20) {
        irqs++;
        if ((c.mixer(0x82) & 7) !== 2) bad.push(`register 82h reads ${hex(c.mixer(0x82))}`);
        c.inp(0x22E);
        if (c.sig('irq') === 0) bad.push('22Eh acknowledged a 16-bit transfer\'s interrupt');
        c.inp(0x22F);
        if (c.sig('irq') !== 0) bad.push('22Fh did not acknowledge it');
      }
    }
    if (irqs < 2) bad.push(`${irqs} interrupts in ${k} words`);
    if (signed16(c.sig('left')) !== signed16(words[(k - 1) % 4])) bad.push(`the last word plays as ${signed16(c.sig('left'))}`);
    c.dsp(0xD9);
    c.serve(Math.ceil(PERIOD_44100 * 9), () => 0);
    if (c.serve(Math.ceil(PERIOD_44100 * 6), () => 0).length !== 0) bad.push('D9h did not end it');
    return bad.join('; ');
  }],
  ['stereo', (c) => {
    c.reset();
    const bad: string[] = [];
    c.dsp(0x41, 0x56, 0x22, 0xB4, 0x30, 0xFF, 0xFF); // 22,050 samples a second
    let k = 0;
    const asked = c.serve(Math.ceil(CLOCK / 22050 * 10), () => (k++ % 2 === 0 ? 0x1000 : 0x2000));
    const per = asked.length / 10;
    if (Math.abs(per - 2) > 0.21) bad.push(`${asked.length} words in 10 sample periods`);
    if (c.sig('left') !== 0x1000 || c.sig('right') !== 0x2000) bad.push(`left ${hex(c.sig('left'))}, right ${hex(c.sig('right'))}`);
    return bad.join('; ');
  }],
  ['pause and continue', (c) => {
    c.reset();
    const bad: string[] = [];
    c.dsp(0x41, 0xAC, 0x44, 0xB4, 0x10, 0xFF, 0xFF);
    const n = () => c.serve(Math.ceil(PERIOD_44100 * 10), () => 0).length;
    if (n() < 9) bad.push('no transfer');
    c.dsp(0xD0);
    if (n() < 9) bad.push('D0h stopped a 16-bit transfer');
    c.dsp(0xD5);
    if (n() > 1) bad.push('D5h did not stop it');
    c.dsp(0xD6);
    if (n() < 9) bad.push('D6h did not resume it');
    return bad.join('; ');
  }],
  ['16 bits by the 8-bit channel', (c) => {
    c.reset();
    const bad: string[] = [];
    c.mixer(0x81, 0x02);
    c.dsp(0x41, 0xAC, 0x44, 0xB0, 0x10, 1, 0);
    const bytes = [0x34, 0x12, 0x78, 0x56];
    let k = 0;
    const asked = c.serve(Math.ceil(PERIOD_44100 * 4), () => bytes[k++]);
    if (asked.length !== 4 || asked.some((r) => r.channel !== 1)) bad.push(`${asked.length} requests on channels ${[...new Set(asked.map((r) => r.channel))].join()}`);
    if (c.sig('left') !== 0x5678) bad.push(`the last word plays as ${hex(c.sig('left'))}`);
    return bad.join('; ');
  }],
  ['the speaker on 4.xx', (c) => {
    c.reset();
    const bad: string[] = [];
    c.dsp(0xD3, 0xD8);
    if (c.inp(0x22A) !== 0x00) bad.push('D8h after D3h did not read 00h');
    c.dsp(0x41, 0xAC, 0x44, 0xC0, 0x00, 0, 0);
    c.serve(Math.ceil(PERIOD_44100 * 2), () => 0xC0);
    if (c.sig('left') !== 0x4000) bad.push(`after D3h, C0h plays as ${hex(c.sig('left'))}`);
    c.dsp(0xD1, 0xD8);
    if (c.inp(0x22A) !== 0xFF) bad.push('D8h after D1h did not read FFh');
    return bad.join('; ');
  }],
  ['the interrupt and DMA select', (c) => {
    const bad: string[] = [];
    if (c.mixer(0x80) !== 0x02 || c.mixer(0x81) !== 0x22) bad.push(`80h and 81h read ${hex(c.mixer(0x80))} and ${hex(c.mixer(0x81))}`);
    c.reset();
    c.mixer(0x80, 0x08);
    c.mixer(0x81, 0x28);
    c.dsp(0xF2);
    if (c.sig('irq') !== 0x0400) bad.push(`F2h's interrupt is ${hex(c.sig('irq'))}, not IRQ 10`);
    c.inp(0x22E);
    c.dsp(0x41, 0xAC, 0x44, 0xC0, 0x00, 0, 0);
    const asked = c.serve(Math.ceil(PERIOD_44100 * 2), () => 0x80);
    if (asked.length !== 1 || asked[0].channel !== 3) bad.push(`requests on channels ${asked.map((r) => r.channel).join()}`);
    return bad.join('; ');
  }],
  ['the CT1745', (c) => {
    const bad: string[] = [];
    const want = (index: number, v: number) => { const got = c.mixer(index); if (got !== v) bad.push(`${hex(index)} reads ${hex(got)}, not ${hex(v)}`); };
    want(0x30, 0xC0);
    want(0x22, 0xCC);
    want(0x3C, 0x1F);
    want(0x3D, 0x15);
    want(0x3E, 0x0B);
    want(0x44, 0x80);
    c.mixer(0x22, 0xFF);
    want(0x30, 0xF8);
    want(0x31, 0xF8);
    c.mixer(0x3C, 0x00);
    c.mixer(0x00, 0x00);
    want(0x30, 0xC0);
    want(0x3C, 0x1F);
    return bad.join('; ');
  }],
  ['the volumes', (c) => {
    const bad: string[] = [];
    c.reset();
    c.dsp(0x10, 0xFF);
    c.s.run(CLOCK / 5000);
    c.s.setInput('board_left', BigInt(-20000 & 0xFFFF));
    c.s.setInput('board_right', 20000n);
    c.s.setInput('disc_left', 30000n);
    c.s.setInput('disc_right', BigInt(-30000 & 0xFFFF));
    const sources: [string, string, number, number][] = [
      ['the DSP', 'voice', 0x32, 32512], ['the DSP', 'voice', 0x33, 32512], ['the board', 'board_out', 0x34, -20000], ['the board', 'board_out', 0x35, 20000],
      ['the CD', 'disc_out', 0x36, 30000], ['the CD', 'disc_out', 0x37, -30000]];
    for (const [master, own] of [[31, 31], [31, 24], [24, 31], [24, 24], [31, 0], [16, 28], [5, 30]]) {
      for (const [name, output, register, sample] of sources) {
        const side = register & 1;
        // The other side's volumes are at their lowest, so that a side that follows the other's is found out.
        for (const [index, v] of [[0x30 + side, master], [0x31 - side, 0], [register, own], [register ^ 1, 0]]) c.mixer(index, v << 3);
        const got = signed16(c.sig(`${output}_${side === 0 ? 'left' : 'right'}`));
        const want = sample * 10 ** ((2 * (master + own) - 124) / 20);
        if (Math.abs(got - want) > 2 + Math.abs(want) / 100) bad.push(`${name}'s ${sample} with ${hex(register)} at ${own} and the master at ${master} is ${got}, not ${want.toFixed(0)}`);
      }
    }
    for (const r of [0x30, 0x31, 0x36, 0x37]) c.mixer(r, 0xF8);
    for (const [v, left, right] of [[0x04, true, false], [0x02, false, true], [0x00, false, false]] as [number, boolean, boolean][]) {
      c.mixer(0x3C, v);
      if ((c.sig('disc_out_left') !== 0) !== left || (c.sig('disc_out_right') !== 0) !== right) bad.push(`3Ch ${hex(v)} does not switch the CD so`);
    }
    return bad.join('; ');
  }],
  ['the MPU-401 in UART mode', (c) => {
    const bad: string[] = [];
    const status = () => c.inp(0x331) ?? -1;
    const sent: number[] = [];
    const write = (v: number) => {
      c.s.setInput('addr', 0x330n);
      c.s.setInput('data', BigInt(v));
      c.s.setInput('iow', 1n);
      for (let t = 0; t < 5; t++) {
        if (t === 2) c.s.setInput('iow', 0n);
        c.s.run(1);
        if (c.sig('midi_sent') === 1) sent.push(c.sig('midi'));
      }
    };
    write(0x90);
    if (sent.length !== 0) bad.push('a byte was sent outside UART mode');
    for (const cmd of [0xFF, 0x3F]) {
      c.out(0x331, cmd);
      if ((status() & 0x80) !== 0) bad.push(`after ${hex(cmd)} nothing waits`);
      if ((c.sig('irq') & 0x20) === 0 || (c.mixer(0x82) & 4) === 0) bad.push(`after ${hex(cmd)} no interrupt 5 with bit 2 of 82h`);
      const ack = c.inp(0x330);
      if (ack !== 0xFE) bad.push(`after ${hex(cmd)} 330h reads ${hex(ack)}`);
      if (c.sig('irq') !== 0 || (status() & 0x80) === 0) bad.push(`reading ${hex(cmd)}'s acknowledgement did not take it`);
    }
    write(0x90);
    write(0x3C);
    if (sent.join() !== [0x90, 0x3C].join()) bad.push(`in UART mode, sent ${sent.map(hex).join(', ')}`);
    return bad.join('; ');
  }],
  ['the FM chip\'s status', (c) => {
    const got = [0x388, 0x228, 0x220].map((p) => c.inp(p));
    return got.every((v) => v === 0x00) ? '' : `388h, 228h and 220h read ${got.map(hex).join(', ')}`;
  }],
  ['the FM chip\'s second bank', (c) => {
    for (const [reg, v] of [[0x05, 0x01], [0x20, 0x21], [0x23, 0x21], [0x40, 0x3F], [0x43, 0x00], [0x60, 0xF0], [0x63, 0xF0], [0x80, 0x0F], [0x83, 0x0F], [0xC0, 0x20], [0xA0, 0x44], [0xB0, 0x32]]) {
      c.out(0x38A, reg);
      c.out(0x38B, v);
    }
    let left = 0;
    let right = 0;
    for (let i = 0; i < 400; i++) {
      c.s.run(Math.ceil(CLOCK / 49716));
      left = Math.max(left, Math.abs(signed16(c.sig('fm_left'))));
      right = Math.max(right, Math.abs(signed16(c.sig('fm_right'))));
    }
    return left === 0 && right > 8000 ? '' : `the loudest samples are ${left} at the left and ${right} at the right`;
  }],
];

// The ticks of a one-shot at r ohms: 24.2 us + 0.011 us x r.
const shot = (r: number): number => CLOCK * (24.2 + 0.011 * r) / 1e6;

// Sends a byte to the MPU-401's data port and gives the bytes it sent as MIDI.
function mpuWrite(c: Card, v: number): number[] {
  const sent: number[] = [];
  c.s.setInput('addr', 0x330n);
  c.s.setInput('data', BigInt(v));
  c.s.setInput('iow', 1n);
  for (let t = 0; t < 5; t++) {
    if (t === 2) c.s.setInput('iow', 0n);
    c.s.run(1);
    if (c.sig('midi_sent') === 1) sent.push(c.sig('midi'));
  }
  return sent;
}

const MPU_ROLAND: Rule[] = [
  ['the status port', (c) => {
    const bad: string[] = [];
    const status = () => c.inp(0x331) ?? -1;
    if ((status() & 0xC0) !== 0x80) bad.push(`with nothing to read 331h reads ${hex(status())}`);
    c.out(0x331, 0xFF);
    if ((status() & 0xC0) !== 0x00) bad.push(`with FEh waiting 331h reads ${hex(status())}`);
    c.inp(0x330);
    if ((status() & 0xC0) !== 0x80) bad.push(`after the read 331h reads ${hex(status())}`);
    return bad.join('; ');
  }],
  ['no acknowledgement out of UART mode', (c) => {
    const bad: string[] = [];
    c.out(0x331, 0x3F);
    c.inp(0x330);
    if (mpuWrite(c, 0x90).length !== 1) bad.push('in UART mode a byte was not sent');
    c.out(0x331, 0xFF);
    if (((c.inp(0x331) ?? 0) & 0x80) === 0 || c.sig('irq') !== 0) bad.push('FFh in UART mode put a byte at 330h');
    if (mpuWrite(c, 0x90).length !== 0) bad.push('after FFh a byte was still sent: UART mode was not left');
    return bad.join('; ');
  }],
  ['UART mode takes only FFh', (c) => {
    c.out(0x331, 0x3F);
    c.inp(0x330);
    c.out(0x331, 0x3F);
    const v = c.inp(0x331) ?? 0;
    return (v & 0x80) === 0 ? '3Fh in UART mode put a byte at 330h' : (mpuWrite(c, 0x80).length === 1 ? '' : 'UART mode was left');
  }],
];

const GAME_PORT: Rule[] = [
  ['the one-shots', (c) => {
    const bad: string[] = [];
    // [stick bits, resistance of x, resistance of y]
    for (const [stick, rx, ry] of [[0, 50000, 50000], [0b0101, 0, 0], [0b1010, 100000, 100000], [0b1001, 100000, 0]]) {
      c.s.setInput('stick', BigInt(stick));
      c.out(0x201, 0);
      const fell = [-1, -1];
      if ((c.inp(0x201)! & 0x0F) !== 0x0F) bad.push(`stick ${stick}: bits 3..0 are not all 1 after the write`);
      // The write and the read have taken 8 ticks since the timers started.
      for (let t = 8; t < shot(100000) + 100 && fell.includes(-1); t++) {
        const v = c.sig('joy.dout');
        for (const b of [0, 1]) if (fell[b] < 0 && ((v >> b) & 1) === 0) fell[b] = t;
        c.s.run(1);
      }
      for (const [b, r] of [[0, rx], [1, ry]]) if (Math.abs(fell[b] - shot(r)) > 3) bad.push(`stick ${stick}: bit ${b} fell after ${fell[b]} ticks, not ${shot(r).toFixed(0)}`);
    }
    return bad.join('; ');
  }],
  ['the buttons', (c) => {
    const bad: string[] = [];
    for (const [stick, bits] of [[0, 0xF0], [0x10, 0xE0], [0x20, 0xD0], [0x30, 0xC0]]) {
      c.s.setInput('stick', BigInt(stick));
      const v = c.inp(0x201)! & 0xF0;
      if (v !== bits) bad.push(`buttons ${stick >> 4}: bits 7..4 read ${hex(v)}`);
    }
    return bad.join('; ');
  }],
  ['the open axes', (c) => {
    c.out(0x201, 0);
    c.s.run(Math.ceil(shot(100000) * 3));
    const v = c.inp(0x201)! & 0x0F;
    return v === 0x0C ? '' : `bits 3..0 read ${hex(v)} long after the write`;
  }],
];

function rulesCheck(id: string, rules: Rule[]): Check {
  return {
    id,
    machine: 'sb16',
    async run(env: CheckEnv): Promise<CheckResult> {
      const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
      const design = elaborate(sources, ROOT);
      const items: ItemResult[] = rules.map(([rid, rule]) => {
        const why = rule(card(design));
        return { id: rid, passed: why === '' ? 1 : 0, total: 1, failures: why === '' ? [] : [why] };
      });
      return { check: this.id, unit: 'rule', items };
    },
  };
}

export const sb16Guide = rulesCheck('sb16-guide', GUIDE);
export const sb16GamePort = rulesCheck('sb16-game-port', GAME_PORT);
export const sb16MpuRoland = rulesCheck('sb16-mpu401-roland', MPU_ROLAND);
