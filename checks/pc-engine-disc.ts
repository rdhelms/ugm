// UGM's disc for the PC Engine's CD-ROM unit, which Play serves: a program that stands in the place of the unit's start-up ROM (the
// system card), and the disc whose picture, music and bell it uses. It is UGM's own, under UGM's licence.
//
// The disc: track 1 has data in whole sectors, 16 of a picture as the video memory holds it (a map of 32 x 32 tiles, then
// the tiles) and 4 of a bell as the MSM5205 plays it; track 2 is music that repeats.
//
// The program asks the drive where the tracks are, moves the picture's bytes by the processor, to the unit's RAM and to the
// video memory, and the bell's by the unit itself, and lets the drive play track 2 again and again. The picture is a disc whose colours go round. As many balls lie
// below it as the program has been started, up to 8, which the battery's RAM keeps. I rings the bell; II pauses the music and lets it
// go on from its start.

import { BALL, build, bytes, hex, plane, SPRITES_AT, vdc, type Card } from './pc-engine-ares.ts';
import { discImage, type Disc } from './compact-discs.ts';

const SECTOR = 2352;
const RATE = 44100;
const PICTURE = [0, 16];    // the first sector and how many
const BELL = [16, 4];
// How many bytes of the unit's RAM and of the sampled sound's memory they fill.
export const FILLED = [PICTURE[1] * 2048, BELL[1] * 2048];
const DATA = 150;           // sectors of track 1, filled with 0s: a track has at least 2 seconds
const GAP = 150;
const MUSIC = 150;

// ----- the picture -----

const COLORS = 12;          // that go round: 1 to 12
function picture(): number[] {
  const dots = Array.from({ length: 256 * 240 }, (_, i) => {
    const [x, y] = [((i & 255) - 127.5) * (8 / 7), (i >> 8) - 111.5];
    const r = Math.hypot(x, y);
    if (r > 104 || r < 14) return 0;
    if (r > 101 || r < 17) return 13;
    if (r < 36) return r > 33 ? 13 : 14;
    return 1 + (Math.floor(((Math.atan2(y, x) / (2 * Math.PI) + 1) * 4 * COLORS) + r / 26) % COLORS);
  });
  const map = Array.from({ length: 1024 }, (_, k) => 0x40 + Math.min(k, 959));
  const tiles = Array.from({ length: 960 }, (_, t) => {
    const at = (t >> 5) * 8 * 256 + (t & 31) * 8;
    const d = Array.from({ length: 64 }, (_, i) => dots[at + (i >> 3) * 256 + (i & 7)]);
    return [0, 2].flatMap((p) => Array.from({ length: 8 }, (_, y) => plane(d, 8, y, p) | (plane(d, 8, y, p + 1) << 8)));
  }).flat();
  return [...map, ...tiles].flatMap((w) => [w & 0xff, w >> 8]);
}

// ----- the sounds -----

// Sound for the MSM5205, 4 bits a sample, the first in the byte's higher half: for each the code whose step comes nearest.
export function encodeVoice(samples: number[]): number[] {
  let [level, step] = [0, 0];
  const codes = samples.map((wanted) => {
    const size = Math.floor(16 * 1.1 ** step);
    const tried = Array.from({ length: 16 }, (_, code) => {
      const change = (code & 4 ? size : 0) + (code & 2 ? size >> 1 : 0) + (code & 1 ? size >> 2 : 0) + (size >> 3);
      return Math.max(-2048, Math.min(2047, level + (code & 8 ? -change : change)));
    });
    const code = tried.reduce((best, v, k) => (Math.abs(v - wanted) < Math.abs(tried[best] - wanted) ? k : best), 0);
    level = tried[code];
    step = Math.max(0, Math.min(48, step + (code & 4 ? 2 * (code & 3) + 2 : -1)));
    return code;
  });
  return Array.from({ length: codes.length >> 1 }, (_, k) => (codes[2 * k] << 4) | codes[2 * k + 1]);
}
const BELL_BYTES = BELL[1] * 2048;
const bell = (): number[] => encodeVoice(Array.from({ length: 2 * BELL_BYTES }, (_, k) => {
  const t = k / 16000;
  return Math.min(1, (2 * BELL_BYTES - k) / 400) * 1500 * [[880, 1, 3], [2429, 0.5, 5], [4752, 0.25, 9]].reduce((v, [hz, much, fast]) => v + (much / 1.75) * Math.exp(-fast * t) * Math.sin(2 * Math.PI * hz * t), 0);
}));

// 2 seconds: eight notes over two chords, each a sum of three overtones, the left and right sides a little apart in time.
const NOTES = [392, 494, 587, 784, 330, 392, 494, 659];
const CHORDS = [[196, 247, 294], [165, 196, 247]];
function music(): Uint8Array {
  const count = MUSIC * 588;
  const out = new DataView(new ArrayBuffer(count * 4));
  const each = count / NOTES.length;
  const tone = (hz: number, t: number): number => [1, 0.4, 0.15].reduce((v, much, k) => v + much * Math.sin(2 * Math.PI * hz * (k + 1) * t), 0);
  for (let k = 0; k < count; k++) {
    for (const side of [0, 1]) {
      const at = (k + side * 60) % count;
      const [note, t] = [Math.floor(at / each), (at % each) / RATE];
      const [half, long] = [Math.floor(note / 4), (at % (4 * each)) / RATE];
      const v = 5000 * Math.min(1, t * 200) * Math.exp(-6 * t) * tone(NOTES[note], t)
        + 1500 * Math.min(1, long * 50, (4 * each / RATE - long) * 50) * CHORDS[half].reduce((s, hz) => s + tone(hz, long), 0);
      out.setInt16(4 * k + 2 * side, Math.round(v), true);
    }
  }
  return new Uint8Array(out.buffer);
}

// ----- the disc -----

const bcd = (n: number): number => Math.floor(n / 10) * 16 + (n % 10);
export function discFiles(): Disc {
  const data = new Uint8Array(DATA * SECTOR);
  const held = new Uint8Array(DATA * 2048);
  held.set(picture(), PICTURE[0] * 2048);
  held.set(bell(), BELL[0] * 2048);
  for (let n = 0; n < DATA; n++) {
    data.fill(0xff, n * SECTOR + 1, n * SECTOR + 11);
    data.set([0, bcd(2 + Math.floor(n / 75)), bcd(n % 75), 1], n * SECTOR + 12);
    data.set(held.subarray(n * 2048, (n + 1) * 2048), n * SECTOR + 16);
  }
  const sheet = `FILE "data.bin" BINARY
  TRACK 01 MODE1/2352
    INDEX 01 00:00:00
FILE "music.bin" BINARY
  TRACK 02 AUDIO
    PREGAP 00:0${GAP / 75}:00
    INDEX 01 00:00:00
`;
  return { sheet, files: new Map([['data.bin', data], ['music.bin', music()]]) };
}
export const disc = (): Uint8Array => discImage(discFiles());

// ----- the program -----

// The unit's registers are at 1800-180F. In the zero page: 20-21 the command's place, 22-24 where a byte goes and its bank.
export const DRIVE = `
; Sends the 10 bytes at ($20) as a command; ends when the drive has taken as many as it needs.
command: lda #$81
 sta $1800
 cly
offer: lda $1800
 and #$f8
 cmp #$c8
 beq sent
 cmp #$d8
 beq sent
 cmp #$d0
 bne offer
 lda ($20),y
 iny
 sta $1801
 jsr answer
 bra offer
sent: rts
; Acknowledges a byte.
answer: lda $1802
 ora #$80
 sta $1802
asked: lda $1800
 and #$40
 bne asked
 lda $1802
 and #$7f
 sta $1802
 rts
; Takes the command's status and message, after which the bus is free.
finish: lda $1800
 and #$f8
 cmp #$d8
 bne finish
 lda $1801
 jsr answer
message: lda $1800
 and #$f8
 cmp #$f8
 bne message
 lda $1801
 jsr answer
busy: lda $1800
 bmi busy
 rts
; A byte of the drive's data, to A.
byte: lda $1800
 and #$f8
 cmp #$c8
 bne byte
 lda $1808
 rts
reset_drive: lda #2
 sta $1804
 clx
hold: dex
 bne hold
 stz $1804
 rts
`;
const ask = (name: string): string => ` lda #<${name}\n sta $20\n lda #>${name}\n sta $21\n jsr command\n`;
const readSectors = (name: string, [first, count]: number[]): string => bytes(name, [0x08, 0, first >> 8, first & 0xff, count, 0]);
const hue = (k: number): number => [0, 2, 1].reduce((v, third) => (v << 3) | Math.round(3.5 + 3.5 * Math.cos(2 * Math.PI * (k / COLORS - third / 3))), 0);
const HUES = Array.from({ length: 2 * COLORS }, (_, k) => hue(k % COLORS));

export const programParts = (): Card => ({
  vram: [[0x5000, BALL]],
  colors: [[0, [0o001]], [13, [0o666, 0o333]], [256, [0o001, 0o777, 0o676, 0o565, 0o454, 0o343, 0o232, 0o121]]],
  sprites: Array.from({ length: 256 }, (_, k) => (k >= 32 ? 0 : [64 + 222, 32 + 72 + (k >> 2) * 14, 0x5000 >> 5, 0x80][k & 3])),
  regs: [[9, 0], [5, 0xc8]],
  code: ` stz $10
 stz $11
 stz $12
 stz $13
 lda #$f7
 tam #$08
 lda #$80
 sta $1807
 lda $67ff
 cmp #8
 bcs counted
 inc A
 sta $67ff
counted: sta $14
 lda $1803
 ldx $14
none: cpx #8
 bcs shown
 txa
 asl A
 asl A
 st0 #0
 sta $0102
 st2 #${SPRITES_AT >> 8}
 st0 #2
 st1 #0
 st2 #0
 inx
 bra none
shown: lda #5
 sta $1402
 cli
 jsr reset_drive
${ask('ready')} jsr finish
 ; the picture, to the unit's RAM, through 8000-9FFF, and to the video memory
 stz $22
 lda #$80
 sta $23
 sta $24
 tam #$10
 st0 #0
 st1 #0
 st2 #0
 st0 #2
${ask('the_picture')} ldx #${(PICTURE[1] * 2048) >> 8}
 cly
pour: jsr byte
 sta ($22),y
 sta $0102
 iny
 jsr byte
 sta ($22),y
 sta $0103
 iny
 bne pour
 inc $23
 lda $23
 cmp #$a0
 bne same_bank
 lda #$80
 sta $23
 inc $24
 lda $24
 tam #$10
same_bank: dex
 bne pour
 jsr finish
 ; the bell, to the unit's own memory
 lda #$80
 sta $180d
 stz $180d
 stz $1808
 stz $1809
 lda #3
 sta $180d
 stz $180d
${ask('the_bell')} lda #2
 sta $180b
 jsr finish
 stz $180b
 ; where the music begins and ends
${ask('its_start')} clx
start_byte: jsr byte
 sta music_from,x
 inx
 cpx #4
 bne start_byte
 jsr finish
${ask('its_end')} clx
end_byte: jsr byte
 sta music_to,x
 inx
 cpx #4
 bne end_byte
 jsr finish
 jsr play_music
 ; the buttons
pressed: lda $13
 beq pressed
 trb $13
 lsr A
 bcc not_one
 pha
 jsr ring
 pla
not_one: lsr A
 bcc pressed
 lda $15
 beq pause
 jsr play_music
 bra pressed
pause: inc $15
${ask('the_pause')} jsr finish
 bra pressed

; The bell from its start, at 16 kHz.
ring: stz $180d
 stz $1808
 stz $1809
 lda #$0c
 sta $180d
 stz $180d
 lda #${(BELL_BYTES - 1) & 0xff}
 sta $1808
 lda #${(BELL_BYTES - 1) >> 8}
 sta $1809
 lda #$10
 sta $180d
 stz $180d
 lda #14
 sta $180e
 lda #$60
 sta $180d
 rts

; Sound from the music's start to its end, again and again. The commands are made in the RAM at 2300 and 230A.
play_music: stz $15
 ldx #19
clear: stz $2300,x
 dex
 bpl clear
 lda #$d8
 sta $2300
 lda #$d9
 sta $230a
 lda #1
 sta $230b
 clx
place: lda music_from,x
 sta $2303,x
 lda music_to,x
 sta $230d,x
 inx
 cpx #3
 bne place
 lda #$00
 sta $20
 lda #$23
 sta $21
 jsr command
 jsr finish
 lda #$0a
 sta $20
 jsr command
 jmp finish
${DRIVE}
; Every frame: the colours go round one place in four frames, and the pad's buttons that were not held before are noted.
irq1: pha
 phx
 phy
 lda $0100
 inc $10
 lda $10
 and #3
 bne same_colors
 ldx $11
 bne not_first
 ldx #${COLORS}
not_first: dex
 stx $11
 lda #1
 sta $0402
 stz $0403
 ldy #${COLORS}
color: lda hue_low,x
 sta $0404
 lda hue_high,x
 sta $0405
 inx
 dey
 bne color
same_colors: lda #1
 sta $1000
 lda #3
 sta $1000
 stz $1000
 nop
 nop
 lda $1000
 and #15
 eor #15
 tax
 eor $12
 stx $12
 and $12
 tsb $13
 ply
 plx
 pla
 rti
${bytes('hue_low', HUES)}${bytes('hue_high', HUES.map((v) => v >> 8))}${bytes('ready', [0, 0, 0, 0, 0, 0])}${readSectors('the_picture', PICTURE)}${readSectors('the_bell', BELL)}
${bytes('its_start', [0xde, 3, 0x02, 0, 0, 0, 0, 0, 0, 0])}${bytes('its_end', [0xde, 3, 0xaa, 0, 0, 0, 0, 0, 0, 0])}${bytes('the_pause', [0xda, 0, 0, 0, 0, 0, 0, 0, 0, 0])}
music_from = $2314
music_to = $2318
`,
});
export const program = (): Uint8Array => build(programParts());
