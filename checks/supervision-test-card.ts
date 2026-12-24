// UGM's own cartridge for the Supervision (machines/supervision), and the check that the machine shows what the
// cartridge means and sounds as it means.
//
// The cartridge tries the timer, the interrupts, the copier of sound and the banks of the ROM as it starts, and shows
// "OK" or the number of the first trial that fails. The copier of pictures brings the picture, 192 by 170 dots, of which
// the display shows 160 by 160 from (5, 3) on. Each button has a lamp. A plays a tone on the right, B one on the left,
// Select a noise and Start samples from the ROM.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { assemble, image } from '../test/asm6502.ts';
import { FONT } from './neo-geo-pocket-rom.ts';

export const SUPERVISION_FILES = ['machines/supervision/supervision.ugm', 'machines/wdc65c02/wdc65c02.ugm'];
const FRAME = 78720;
const [WIDTH, HEIGHT] = [160, 160];
const [WIDE, TALL] = [192, 170]; // the picture in memory
const [LEFT, TOP] = [5, 3];
const COLOURS = [0xe3ebc8, 0xa6b58c, 0x5f7358, 0x1c2b24];

const BUTTONS = ['right', 'left', 'down', 'up', 'B', 'A', 'Select', 'Start'] as const;
const lamp = (k: number): { x: number; y: number } => ({ x: k < 4 ? 16 : 96, y: 68 + 14 * (k % 4) });
const RESULT = { x: 80, y: 52 };
// The colours of a lamp that is on: a square, all its bytes alike.
const [DIM, LIT] = [0x55, 0xff];

// What each sound's samples repeat after and span. 80 clocks are one sample, and the loudest of a side is 15 for all 80.
const SOUNDS: Record<string, { side: (0 | 1)[]; repeats: number; height: number }> = {
  A: { side: [1], repeats: 50, height: 15 * 80 * 27 },        // 1000 Hz
  B: { side: [0], repeats: 100, height: 8 * 80 * 27 },        // 500 Hz, a quarter of the time loud
  Select: { side: [0, 1], repeats: 508, height: 5 * 80 * 27 }, // 127 steps of 64 clocks, 5 times
  Start: { side: [0, 1], repeats: 160, height: 12 * 80 * 27 }, // 25 samples of 512 clocks
};

const TEXTS: { x: number; y: number; text: string }[] = [
  { x: 16, y: 10, text: 'UGM  SUPERVISION' }, { x: 16, y: RESULT.y, text: 'TRIALS  OK' },
  ...BUTTONS.map((name, k) => ({ x: lamp(k).x + 12, y: lamp(k).y, text: name.toUpperCase() })),
];
const dot = (code: number, x: number, y: number): boolean => ((parseInt(FONT.slice(16 * (code - 32) + 2 * y, 16 * (code - 32) + 2 * y + 2), 16) >> (7 - x)) & 1) === 1;

// The picture in memory, a shade a dot.
function painting(held: number | null): Uint8Array {
  const out = new Uint8Array(WIDE * TALL);
  for (let y = 0; y < TALL; y++) for (let x = 0; x < WIDE; x++) {
    out[y * WIDE + x] = y >= 128 || y < 6 || x < 7 || x > 162 ? ((x >> 1) + (y >> 1)) & 3 : y >= 26 && y < 44 ? Math.min(3, Math.floor((x - 7) / 39)) : 0;
  }
  for (const { x, y, text } of TEXTS) [...text].forEach((c, k) => {
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) if (dot(c.charCodeAt(0), i, j)) out[(y + j) * WIDE + x + 8 * k + i] = 3;
  });
  BUTTONS.forEach((_, k) => {
    const { x, y } = lamp(k);
    for (let j = 0; j < 8; j++) out.fill((k === held ? LIT : DIM) & 3, (y + j) * WIDE + x, (y + j) * WIDE + x + 8);
  });
  return out;
}
function memory(): Uint8Array {
  const dots = painting(null);
  return Uint8Array.from({ length: 0x2000 }, (_, k) => [0, 1, 2, 3].reduce((v, i) => v | ((dots[4 * k + i] ?? 0) << (2 * i)), 0));
}
const at = ({ x, y }: { x: number; y: number }): number => 0x4000 + y * 48 + x / 4;

// Each trial leaves its number in "trial" and goes to "failed" if it fails. The loop "until" counts passes of 15 clocks.
const PROGRAM = `
trial = $00
passes = $01
passes_high = $02
interrupts = $03
frames = $04
held = $05
before = $06
pointer = $07
        .org $c000
reset:  sei
        cld
        ldx #$ff
        txs
        lda #$a0
        sta $2000
        sta $2001
        lda #${LEFT}
        sta $2002
        lda #${TOP}
        sta $2003
        lda #0
        sta interrupts
        sta frames
        sta before
        sta $2026

; Trial 1: the timer from 100, a count each 256 clocks.
        lda #1
        sta trial
        lda $2024
        lda #100
        sta $2023
        lda #$01
        jsr until
        lda passes_high
        cmp #6                  ; 25600 clocks are 1706 passes
        bne fail
; Trial 2: a write of 0 asks for an interrupt at once, and reading 2024 takes that back.
        inc trial
        lda $2024
        lda #$02
        sta $2026
        cli
        lda #0
        sta $2023
        nop
        nop
        sei
        lda interrupts
        cmp #1
        bne fail
        lda $2027
        and #1
        bne fail
; Trial 3: 65536 clocks between two non-maskable interrupts, 4681 passes.
        inc trial
        lda #$01
        sta $2026
        lda frames
first:  cmp frames
        beq first
        ldx #0
        ldy #0
        lda frames
        sta before
next:   inx                     ; 2
        bne same                ; 3
        iny
same:   lda frames              ; 3
        cmp before              ; 3
        beq next                ; 3
        cpy #$12
        bne fail
        jmp four
fail:   jmp failed
; Trial 4: 32 bytes of sound, 64 samples of 2048 clocks: 8738 passes of 15, and up to 137 more.
four:   inc trial
        lda #0
        sta $2026
        sta before
        lda $2025
        lda #0
        sta $2018
        lda #$c0
        sta $2019
        lda #2
        sta $201a
        lda #$03                ; to neither side
        sta $201b
        lda #$80
        sta $201c
        lda #$02
        jsr until
        lda passes_high
        cmp #$22
        bne fail
; Trial 5: the banks. Each has its number at 3FF0; of 64 KiB, bank 4 is bank 0 again.
five:   inc trial
        ldx #0
bank:   txa
        asl a
        asl a
        asl a
        asl a
        asl a
        sta $2026
        txa
        and #3
        ora #$40
        cmp $bff0
        bne fail
        inx
        cpx #8
        bne bank
        lda $fff0
        cmp #$43
        bne fail
        lda #0
        sta trial

failed: lda #$08                ; bank 0, and the display on
        sta $2026
        lda #0                  ; the picture, all 8192 bytes: 4096, and the 4096 that follow
        sta $2008
        sta $200a
        sta $200c
        lda #$80
        sta $2009
        lda #$40
        sta $200b
        lda #$80
        sta $200d
        ldx #0                  ; meanwhile the processor has a sixth of the clocks, 820
copies: dex
        bne copies
        sta $200d
        lda trial
        bne wrong
        jmp passed
wrong:  asl a                   ; the digit, 16 bytes each
        asl a
        asl a
        asl a
        tax
${Array.from({ length: 8 }, (_, y) => `        lda digits+${2 * y},x\n        sta ${at(RESULT) + 48 * y}\n        lda digits+${2 * y + 1},x\n        sta ${at(RESULT) + 48 * y + 1}\n        lda #0\n        sta ${at(RESULT) + 48 * y + 2}\n        sta ${at(RESULT) + 48 * y + 3}`).join('\n')}
passed: lda #$0b                ; the display, the picture's bank, and both interrupts
        sta $2026
stay:   jmp stay

; Until 2027 has a bit of A.
until:  sta held
        lda #0
        sta passes_high
        ldx #0
pass:   inx                     ; 2
        bne counted             ; 3
        inc passes_high
counted: lda $2027              ; 4
        bit held                ; 3, and 3 to go on: 15
        beq pass
        rts

irq:    pha
        lda $2024
        inc interrupts
        pla
        rti

nmi:    inc frames
        pha
        txa
        pha
        tya
        pha
        lda $2026
        and #$08
        bne lamps
        jmp leave
lamps:  lda $2020
        eor #$ff
        sta held
${BUTTONS.map((_, k) => `        lda #${DIM}
        lsr held
        bcc dim${k}
        lda #${LIT}
dim${k}:
${Array.from({ length: 8 }, (__, y) => `        sta ${at(lamp(k)) + 48 * y}\n        sta ${at(lamp(k)) + 48 * y + 1}`).join('\n')}`).join('\n')}
        lda $2020
        eor #$ff
        cmp before
        beq leave
        sta before
        lda #0                  ; silence
        sta $2012
        sta $2016
        sta $202a
        sta $201b
        lda before
        and #$20
        beq not_a
        lda #124                ; 125000 / 125 Hz, half of the time loud
        sta $2010
        lda #0
        sta $2011
        lda #$6f
        sta $2012
not_a:  lda before
        and #$10
        beq not_b
        lda #249
        sta $2014
        lda #0
        sta $2015
        lda #$58
        sta $2016
not_b:  lda before
        and #$40
        beq not_select
        lda #$25
        sta $2028
        lda #$1e
        sta $202a
not_select: lda before
        and #$80
        beq leave
        lda #$1d                ; bank 1, both sides, each 512 clocks
        sta $201b
        lda #0
        sta $2018
        sta $201a
        lda #$80
        sta $2019
        sta $201c
leave:  pla
        tay
        pla
        tax
        pla
        rti

digits:
${Array.from({ length: 6 }, (_, d) => `        .byte ${Array.from({ length: 16 }, (__, k) => [0, 1, 2, 3].reduce((v, i) => v | (dot(0x30 + d, 4 * (k & 1) + i, k >> 1) ? 3 << (2 * i) : 0), 0)).join(', ')}`).join('\n')}
        .org $fffa
        .word nmi, reset, irq
`;

export function supervisionCartridge(): Uint8Array {
  const rom = new Uint8Array(0x10000).fill(0xff);
  rom.set(memory(), 0);
  // 25 samples, over and over, the upper half of a byte first.
  const sample = (k: number): number => (k % 25) >> 1;
  for (let k = 0; k < 0x3f00; k++) rom[0x4000 + k] = sample(2 * k) * 16 + sample(2 * k + 1);
  rom.set(image(assemble(PROGRAM), 0xc000, 0x10000, 0xff), 0xc000);
  for (let bank = 0; bank < 4; bank++) rom[bank * 0x4000 + 0x3ff0] = 0x40 + bank;
  return rom;
}

// What the display shows of the picture in memory.
function drawing(held: number | null): Uint8Array {
  const dots = painting(held);
  return Uint8Array.from({ length: WIDTH * HEIGHT }, (_, k) => dots[(Math.floor(k / WIDTH) + TOP) * WIDE + (k % WIDTH) + LEFT]);
}

export const supervisionTestCard: Check = {
  id: 'supervision-test-card',
  machine: 'supervision',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = await Promise.all(SUPERVISION_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const items: ItemResult[] = [];
    const judge = (id: string, failures: string[]): void => { items.push({ id, passed: failures.length === 0 ? 1 : 0, total: 1, failures: failures.slice(0, 3) }); };
    const s = new Session(elaborate(files, 'supervision'), wasm);
    s.load('cartridge', supervisionCartridge());
    const picture = (): Uint8Array => {
      const { rgba } = s.run(3 * FRAME).frames.at(-1)!;
      return Uint8Array.from({ length: WIDTH * HEIGHT }, (_, k) => COLOURS.indexOf((rgba[4 * k] << 16) | (rgba[4 * k + 1] << 8) | rgba[4 * k + 2]));
    };
    const differ = (got: Uint8Array, want: Uint8Array, first = 0, end = HEIGHT): string[] => {
      const out: string[] = [];
      for (let k = first * WIDTH; k < end * WIDTH; k++) if (got[k] !== want[k]) out.push(`(${k % WIDTH}, ${Math.floor(k / WIDTH)}) has shade ${got[k]}, not ${want[k]}`);
      return out;
    };
    s.run(600000);
    const untouched = picture();
    const meant = drawing(null);
    judge('the title', differ(untouched, meant, 0, 20));
    judge('the four shades', differ(untouched, meant, 20, 44));
    judge('the timer, the interrupts, the copier of sound and the banks, tried by the card', differ(untouched, meant, 44, 62));
    judge('the buttons, untouched', differ(untouched, meant, 62, 124));
    judge('the pattern below, to the last line', differ(untouched, meant, 124));

    BUTTONS.forEach((name, bit) => {
      s.setInput('keys', 1n << BigInt(bit));
      s.run(3 * FRAME);
      const sound = s.run(3 * FRAME).audio[0].channels.map((channel) => Array.from(channel, Number));
      const wrong = differ(picture(), drawing(bit));
      sound.forEach((samples, side) => {
        const { repeats: want, height: high } = SOUNDS[name]?.side.includes(side as 0 | 1) ? SOUNDS[name] : { repeats: 1, height: 0 };
        const height = Math.max(...samples) - Math.min(...samples);
        if (height !== high) wrong.push(`the ${side ? 'right' : 'left'} side's samples span ${height}, not ${high}`);
        // The least shift at which the samples are the same again.
        let repeats = 1;
        while (repeats < 1000 && samples.some((v, k) => k + repeats < samples.length && samples[k + repeats] !== v)) repeats++;
        if (repeats !== want) wrong.push(`the ${side ? 'right' : 'left'} side repeats after ${repeats} samples, not ${want}`);
      });
      s.setInput('keys', 0n);
      s.run(2 * FRAME);
      wrong.push(...differ(picture(), meant).map((d) => `after it: ${d}`));
      judge(`the button ${name}`, wrong);
    });
    return { check: this.id, unit: 'part', items };
  },
};
