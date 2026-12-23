// UGM's test card for the Atari 8-bit computers (machines/atari8bit, root atari8bit): a start-up ROM of 16 KiB for the
// 800XL that this file assembles (test/asm6502.ts), under UGM's licence, which runs with no other ROM. Its display list
// shows three bands of 64 lines, 320 half colour clocks wide:
//   1  ANTIC's mode F in GTIA's mode of 16 luminances: 16 bars, of hue 9 (COLBK)
//   2  mode F in GTIA's mode of 16 hues: 16 bars, of luminance 6
//   3  mode E: 4 bars, of the background and the playfields 0 to 2, with the four players over them, of one, two, four and
//      one times their width
// and it holds a tone: POKEY's channel 1, a square wave of volume 8, AUDF1 = 71 on the 64 kHz clock.
//
// The check runs the card from power-on on the WebAssembly tier (src/wasm.ts) and judges two parts:
// - the picture of the 10th frame: every pixel of the 376 x 240 picture, as the card's tables give it by the rules of the
//   Altirra Hardware Reference Manual (chapters 4 and 6: the modes' bits, the places of the playfield and of the players,
//   the colour registers, and the background's place in GTIA's modes), with the colours of machines/gtia's NTSC table;
// - the tone, over 60 frames: the rate that chapter 5 gives, the clock / 28 / (2 * (71 + 1)), within 1 Hz.

import { assemble, image } from '../test/asm6502.ts';
import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { COMPUTER_FILES } from './atari8bit-acid800.ts';

const CLOCK = 19687500 / 11; // machine cycles a second
const FRAME = 114 * 262;
const WIDTH = 376;
const HEIGHT = 240;
const FIRST_CLOCK = 34; // the colour clock of the picture's first pixel
const FIELD = 48; // and of the playfield's
const AUDF = 71;
const TONE_HZ = CLOCK / 28 / (2 * (AUDF + 1));

const BAND = 64; // lines
const LUMINANCES = 0x90; // COLBK in each band
const HUES = 0x06;
const BACK = 0x00;
const FIELDS = [0x28, 0xca, 0x86]; // COLPF0 to 2
const PLAYERS = [
  { at: 0x40, size: 0, shape: 0b10111101, colour: 0x1e },
  { at: 0x58, size: 1, shape: 0b11001011, colour: 0x46 },
  { at: 0x78, size: 3, shape: 0b10100101, colour: 0x7a },
  { at: 0xb0, size: 0, shape: 0b11110001, colour: 0xe8 },
];

// A line's bytes: 80 pixels of 4 bits, or 160 of 2, the leftmost in a byte's highest bits.
const SIXTEEN = Array.from({ length: 40 }, (_, i) => (Math.floor((2 * i) / 5) << 4) | Math.floor((2 * i + 1) / 5));
const FOUR = Array.from({ length: 40 }, (_, i) => Math.floor(i / 10) * 0x55);

export function testCard(): Uint8Array {
  const lines = (mode: number, at: string) => Array.from({ length: BAND }, () => [` .byte $${(0x40 | mode).toString(16)}`, ` .word ${at}`]).flat();
  const store = (value: number, at: string) => [` LDA #${value}`, ` STA ${at}`];
  // Waits until the picture's line `line` is about to start, an even number of lines from the frame's start.
  const until = (line: number, name: string) => [`${name}: LDA $D40B`, ` CMP #${(8 + line) / 2 - 1}`, ` BNE ${name}`, ' STA $D40A', ' STA $D40A'];
  const source = [
    '.org $C000',
    // The display list, which may not cross a 1 KiB boundary.
    'list: .byte $70, $70, $70',
    ...lines(0x0f, 'sixteen'), ...lines(0x0f, 'sixteen'), ...lines(0x0e, 'four'),
    ' .byte $41',
    ' .word list',
    'sixteen:',
    `.byte ${SIXTEEN.join(', ')}`,
    'four:',
    `.byte ${FOUR.join(', ')}`,
    '.org $E000',
    'start: SEI',
    ' CLD',
    ' LDX #$FF',
    ' TXS',
    // The chips' registers, all 0.
    ' LDA #0',
    ' TAX',
    'clear: STA $D000,X',
    ' STA $D200,X',
    ' STA $D400,X',
    ' INX',
    ' CPX #$10',
    ' BNE clear',
    'more: STA $D000,X',
    ' INX',
    ' CPX #$20',
    ' BNE more',
    ...PLAYERS.flatMap((p, k) => [...store(p.size, `$D008+${k}`), ...store(p.shape, `$D00D+${k}`), ...store(p.colour, `$D012+${k}`)]),
    ...FIELDS.flatMap((c, k) => store(c, `$D016+${k}`)),
    ...store(3, '$D20F'),
    ...store(AUDF, '$D200'),
    ...store(0xa8, '$D201'),
    ' LDA #<list', ' STA $D402', ' LDA #>list', ' STA $D403',
    ...until(240, 'begin'),
    ...store(0x22, '$D400'),
    'frame:',
    ...until(24, 'first'),
    ...store(0x40, '$D01B'),
    ...store(LUMINANCES, '$D01A'),
    ...until(24 + BAND, 'second'),
    ...store(0xc0, '$D01B'),
    ...store(HUES, '$D01A'),
    ...until(24 + 2 * BAND, 'third'),
    ...store(0x01, '$D01B'),
    ...store(BACK, '$D01A'),
    ...PLAYERS.flatMap((p, k) => store(p.at, `$D000+${k}`)),
    ...until(24 + 3 * BAND, 'last'),
    ...PLAYERS.flatMap((_, k) => store(0, `$D000+${k}`)),
    ' JMP frame',
    'quiet: RTI',
    '.org $FFFA',
    '.word quiet, start, quiet',
  ];
  return image(assemble(source.join('\n')), 0xc000, 0x10000, 0);
}

// The picture that the card's tables give, as colours of the chip: the hue in bits 7..4, the luminance in bits 3..0.
export function testCardPicture(): Uint8Array {
  const out = new Uint8Array(WIDTH * HEIGHT);
  for (let y = 0; y < HEIGHT; y++) {
    const band = y < 24 ? -1 : Math.floor((y - 24) / BAND);
    for (let x = 0; x < WIDTH; x++) {
      const clock = FIRST_CLOCK + (x >> 1);
      const i = clock - FIELD;
      const inside = i >= 0 && i < 160;
      let colour = BACK;
      if (band === 0) colour = LUMINANCES | (inside ? Math.floor(i / 10) : 0);
      else if (band === 1) colour = inside && i >= 10 ? (Math.floor(i / 10) << 4) | HUES : 0; // hue 0 has no luminance
      else if (band === 2) {
        const field = inside ? Math.floor(i / 40) : 0;
        if (field > 0) colour = FIELDS[field - 1];
        const over = PLAYERS.find((p) => {
          const bit = Math.floor((clock - p.at) / (p.size + 1));
          return bit >= 0 && bit < 8 && ((p.shape >> (7 - bit)) & 1) === 1;
        });
        if (over) colour = over.colour;
      }
      out[y * WIDTH + x] = colour;
    }
  }
  return out;
}

export const atari8bitTestCard: Check = {
  id: 'atari8bit-test-card',
  machine: 'atari8bit',
  async run(env: CheckEnv): Promise<CheckResult> {
    const design = elaborate(await Promise.all(COMPUTER_FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'atari8bit');
    const table = /const GTIA_NTSC: u24\[256\] = \[([^\]]*)\]/.exec(await env.text('machines/gtia/gtia.ugm'))![1];
    const colours = [...table.matchAll(/0x([0-9A-F]{6})/g)].map((m) => parseInt(m[1], 16));
    const s = new Session(design, wasm);
    s.load('os', testCard());
    s.run(FRAME * 9);
    const shown = s.run(FRAME * 2, { untilFrame: true }).frames[0];
    const picture: ItemResult = { id: 'the picture: 16 luminances, 16 hues, and four players over the playfields', passed: 0, total: 1, failures: [] };
    if (!shown || shown.width !== WIDTH || shown.height !== HEIGHT) picture.failures.push(`the frame is ${shown ? `${shown.width} x ${shown.height}` : 'missing'}, not ${WIDTH} x ${HEIGHT}`);
    else {
      const wrong = [...testCardPicture()].flatMap((c, i) => {
        const got = (shown.rgba[i * 4] << 16) | (shown.rgba[i * 4 + 1] << 8) | shown.rgba[i * 4 + 2];
        return got === colours[c] ? [] : [`(${i % WIDTH}, ${Math.floor(i / WIDTH)}) is ${got.toString(16)}, not ${colours[c].toString(16)}`];
      });
      if (wrong.length === 0) picture.passed = 1;
      else picture.failures.push(`${wrong.length} pixels differ; the first: ${wrong[0]}`);
    }
    // The tone: the rising crossings of the samples' mean, over the time from the first to the last.
    const samples = s.run(FRAME * 60).audio.find((a) => a.name === 'sound')!.channels[0];
    const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
    const rises = [...samples.keys()].filter((i) => i > 0 && samples[i - 1] < mean && samples[i] >= mean);
    const hz = rises.length > 1 ? ((rises.length - 1) * CLOCK) / 37 / (rises[rises.length - 1] - rises[0]) : 0;
    const ok = Math.abs(hz - TONE_HZ) <= 1;
    const tone: ItemResult = { id: `POKEY's tone: ${TONE_HZ.toFixed(2)} Hz`, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [`${hz.toFixed(2)} Hz, not ${TONE_HZ.toFixed(2)} Hz`] };
    return { check: this.id, unit: 'part', items: [picture, tone] };
  },
};
