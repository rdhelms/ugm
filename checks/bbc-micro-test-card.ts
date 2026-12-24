// UGM's test card for the BBC Micro (machines/bbc-micro, root bbc_micro): a start-up ROM of 16 KiB that this file assembles
// (test/asm6502.ts), under UGM's licence, which runs with no other ROM. It sets the 6845 to 80 characters of 32 rows at
// 0x3000, as the computer's own ROM does for its modes 0 to 2 but for the interlace, and changes the video ULA twice in each
// picture, in a black row, to show three bands:
//   1  rows 0 to 14, 2 dots a byte: 16 bars, of the 8 colours steady, then flashing with their opposites
//   2  rows 16 to 22, 4 dots a byte: 4 bars, black, red, yellow and white
//   3  rows 24 to 31, 8 dots a byte: 8 bars, in turn of black, green, and lines of the two
// The colours flash every 25 pictures. And it holds a tone: the sound generator's channel 0, of period 284.
//
// The check runs the card from power-on on the WebAssembly tier (src/wasm.ts) and judges three parts:
// - the picture before the first change of the flashing colours, and that after it: every dot of 704 x 288, as the card's
//   tables give it by the rules of the Advanced User Guide (chapter 19: the bits of each dot, the palette, the flashing
//   colours);
// - the tone, over 50 pictures: 4 MHz / (32 * 284), within 1 Hz.

import { assemble, image } from '../test/asm6502.ts';
import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';

export const BBC_FILES = [
  'machines/bbc-micro/bbc-micro.ugm', 'machines/mos6502/mos6502.ugm', 'machines/mc6845/mc6845.ugm', 'machines/saa5050/saa5050.ugm',
  'machines/mos6522/mos6522.ugm', 'machines/sn76489/sn76489.ugm', 'machines/i8271/i8271.ugm',
];
const FRAME = 128 * 312; // the ticks of a picture
const WIDTH = 704;
const HEIGHT = 288;
const PERIOD = 284;
const TONE_HZ = 4000000 / 32 / PERIOD;
const FLASH = 25;

const bit = (x: number, k: number): number => (x >> k) & 1;
// The bytes of a line of each band.
const BANDS: number[][] = [
  Array.from({ length: 80 }, (_, i) => Math.floor(i / 5)).map((c) => bit(c, 3) * 0xc0 + bit(c, 2) * 0x30 + bit(c, 1) * 0x0c + bit(c, 0) * 0x03),
  Array.from({ length: 80 }, (_, i) => Math.floor(i / 20)).map((c) => bit(c, 1) * 0xf0 + bit(c, 0) * 0x0f),
  Array.from({ length: 80 }, (_, i) => [0x00, 0xff, 0xaa, 0x00, 0xff, 0xcc, 0x00, 0xf0][Math.floor(i / 10)]),
];
const FOUR = [0, 1, 3, 7];
// The video ULA in each band: its control register, and the 16 bytes of its palette (the number in bits 7..4, and the opposite of
// the colour in bits 2..0; bit 3 a flashing one). A dot takes its number from bits 7, 5, 3 and 1 of the byte as it moves.
const CONTROL = [0x14, 0x18, 0x1c];
const PALETTES: number[][] = [
  Array.from({ length: 16 }, (_, n) => (n << 4) | (n & 8) | ((n & 7) ^ 7)),
  Array.from({ length: 16 }, (_, n) => (n << 4) | (FOUR[bit(n, 3) * 2 + bit(n, 1)] ^ 7)),
  Array.from({ length: 16 }, (_, n) => (n << 4) | (bit(n, 3) * 2 ^ 7)),
];
const CRTC = [127, 80, 98, 0x28, 38, 0, 32, 34, 0, 7, 0x20, 0, 0x06, 0, 0, 0];
const bandOf = (row: number): number => (row < 15 ? 0 : row >= 16 && row < 23 ? 1 : row >= 24 && row < 32 ? 2 : -1);

// A byte to the sound generator, over the system 6522's port A.
const sound = (byte: number): string[] => [` LDA #${byte}`, ' JSR sound'];

export function testCard(): Uint8Array {
  const source = [
    'dest = $70',
    'fields = $72',
    'flash = $73',
    '.org $C000',
    'start: SEI',
    ' CLD',
    ' LDX #$FF',
    ' TXS',
    ' STX $FE43', // the system 6522: port A an output, port B's bits 3..0 too
    ' LDA #$0F',
    ' STA $FE42',
    ' LDA #$0B', // the keyboard's scan runs, and nothing is written to the sound generator
    ' STA $FE40',
    ' LDA #$08',
    ' STA $FE40',
    ' LDA #0',
    ' STA $FE4B',
    ' STA flash',
    ' STA $FE4C',
    ' LDA #$7F',
    ' STA $FE4E',
    ` LDA #${FLASH}`,
    ' STA fields',
    ...sound(0x80 | (PERIOD & 15)), ...sound(PERIOD >> 4), ...sound(0x94), ...sound(0xbf), ...sound(0xdf), ...sound(0xff),
    ' LDX #15',
    'crtc: STX $FE00',
    ' LDA registers,X',
    ' STA $FE01',
    ' DEX',
    ' BPL crtc',
    // The picture's memory: each row 80 bytes, 8 times each.
    ' LDA #0',
    ' STA dest',
    ' LDA #$30',
    ' STA dest+1',
    ...[0, 1, 2].flatMap((b) => [` LDX #${[15, 7, 8][b]}`, `rows${b}: TXA`, ' PHA', ' LDX #0', `bytes${b}: LDA band${b},X`, ' JSR eight', ' INX', ' CPX #80', ` BNE bytes${b}`, ' PLA', ' TAX', ' DEX', ` BNE rows${b}`,
      ...(b === 2 ? [] : [' LDX #80', `blank${b}: LDA #0`, ' JSR eight', ' DEX', ` BNE blank${b}`])]),
    // A picture: vsync comes 40 lines of 64 us before row 0.
    'frame: LDA #$02',
    ' STA $FE4D',
    'sync: BIT $FE4D',
    ' BEQ sync',
    ` LDA #<${(40 + 122) * 64}`,
    ' STA $FE44',
    ` LDA #>${(40 + 122) * 64}`,
    ' STA $FE45',
    ' DEC fields',
    ' BNE steady',
    ` LDA #${FLASH}`,
    ' STA fields',
    ' LDA flash',
    ' EOR #1',
    ' STA flash',
    'steady:',
    ...[0, 1, 2].flatMap((b) => [
      ...(b === 0 ? [] : [`wait${b}: BIT $FE4D`, ` BVC wait${b}`, ...(b === 1 ? [` LDA #<${64 * 64}`, ' STA $FE44', ` LDA #>${64 * 64}`, ' STA $FE45'] : [])]),
      // The palette first: a byte of 0 shows black with both while the control register is still the last band's.
      ' LDX #15', `colour${b}: LDA palette${b},X`, ' STA $FE21', ' DEX', ` BPL colour${b}`, ` LDA #${CONTROL[b]}`, ' ORA flash', ' STA $FE20']),
    ' JMP frame',
    'eight: LDY #7',
    'one: STA (dest),Y',
    ' DEY',
    ' BPL one',
    ' PHA',
    ' LDA dest',
    ' CLC',
    ' ADC #8',
    ' STA dest',
    ' BCC same',
    ' INC dest+1',
    'same: PLA',
    ' RTS',
    'sound: STA $FE4F',
    ' LDA #$00',
    ' STA $FE40',
    ' LDA #$08',
    ' LDX #4', // the sound generator takes 8 us
    'taken: DEX',
    ' BNE taken',
    ' STA $FE40',
    ' RTS',
    'registers:',
    `.byte ${CRTC.join(', ')}`,
    ...BANDS.flatMap((band, b) => [`band${b}:`, `.byte ${band.join(', ')}`]),
    ...PALETTES.flatMap((p, b) => [`palette${b}:`, `.byte ${p.join(', ')}`]),
    'quiet: RTI',
    '.org $FFFA',
    '.word quiet, start, quiet',
  ];
  return image(assemble(source.join('\n')), 0xc000, 0x10000, 0xff);
}

// The picture that the card's tables give, as 0xRRGGBB.
export function testCardPicture(flash: number): Uint32Array {
  const out = new Uint32Array(WIDTH * HEIGHT);
  for (let y = 0; y < 256; y++) {
    const band = bandOf(y >> 3);
    if (band < 0) continue;
    const wide = [4, 2, 1][band]; // the dots of 16 MHz that one of the band's takes
    for (let x = 0; x < 640; x++) {
      const moved = (((BANDS[band][x >> 3] << 8) | 0xff) << Math.floor((x & 7) / wide)) >> 8;
      const p = PALETTES[band][bit(moved, 7) * 8 + bit(moved, 5) * 4 + bit(moved, 3) * 2 + bit(moved, 1)];
      const c = (p & 7) ^ (bit(p, 3) === 1 && flash === 1 ? 0 : 7);
      out[(y + 16) * WIDTH + x + 32] = bit(c, 0) * 0xff0000 + bit(c, 1) * 0xff00 + bit(c, 2) * 0xff;
    }
  }
  return out;
}

export const bbcMicroTestCard: Check = {
  id: 'bbc-micro-test-card',
  machine: 'bbc-micro',
  async run(env: CheckEnv): Promise<CheckResult> {
    const design = elaborate(await Promise.all(BBC_FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'bbc_micro');
    const s = new Session(design, wasm);
    s.load('os', testCard());
    s.run(FRAME * 30); // the card takes 21 to fill the picture's memory
    const pictures = [0, 1].map((flash): ItemResult => {
      if (flash === 1) s.run(FRAME * FLASH);
      const shown = s.run(FRAME * 2, { untilFrame: true }).frames[0];
      const id = `the picture, ${flash === 1 ? 'the flashing colours changed' : 'the flashing colours as they are'}`;
      if (!shown || shown.width !== WIDTH || shown.height !== HEIGHT) return { id, passed: 0, total: 1, failures: [`the frame is ${shown ? `${shown.width} x ${shown.height}` : 'missing'}, not ${WIDTH} x ${HEIGHT}`] };
      const wrong = [...testCardPicture(flash)].flatMap((c, i) => {
        const got = (shown.rgba[i * 4] << 16) | (shown.rgba[i * 4 + 1] << 8) | shown.rgba[i * 4 + 2];
        return got === c ? [] : [`(${i % WIDTH}, ${Math.floor(i / WIDTH)}) is ${got.toString(16)}, not ${c.toString(16)}`];
      });
      return { id, passed: wrong.length === 0 ? 1 : 0, total: 1, failures: wrong.length === 0 ? [] : [`${wrong.length} dots differ; the first: ${wrong[0]}`] };
    });
    // The tone: the rising crossings of the samples' mean, over the time from the first to the last.
    const samples = s.run(FRAME * 50).audio.find((a) => a.name === 'sound')!.channels[0];
    const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
    const rises = [...samples.keys()].filter((i) => i > 0 && samples[i - 1] < mean && samples[i] >= mean);
    const hz = rises.length > 1 ? ((rises.length - 1) * 250000) / (rises[rises.length - 1] - rises[0]) : 0;
    const ok = Math.abs(hz - TONE_HZ) <= 1;
    const tone: ItemResult = { id: `the tone: ${TONE_HZ.toFixed(2)} Hz`, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [`${hz.toFixed(2)} Hz, not ${TONE_HZ.toFixed(2)} Hz`] };
    return { check: this.id, unit: 'part', items: [...pictures, tone] };
  },
};
