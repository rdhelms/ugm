// UGM's test card for the Atari Lynx: a program that this file writes with UGM's assembler (asm65816.ts), under UGM's
// licence. Suzy draws all of its picture anew 60 times a second: eight bars of colour and eight of gray; the letters
// UGM, which grow, shrink and lean; eight balls that go round; the buttons' names, which light up while they are held;
// and a square that the direction keys move. Mikey plays a tune on two voices.

import { program } from './lynx-boot.ts';
import { FONT } from './neo-geo-pocket-rom.ts';

const range = (count: number): number[] => Array.from({ length: count }, (_, k) => k);

// A sprite's data, not compressed: each line's length in bytes and its pixels, and a byte more, as Suzy may read on.
function literal(rows: readonly (readonly number[])[], bits: number): number[] {
  return [...rows.flatMap((row) => {
    const text = row.map((p) => p.toString(2).padStart(bits, '0')).join('');
    const bytes = range(Math.ceil(text.length / 8)).map((k) => parseInt(text.slice(8 * k, 8 * k + 8).padEnd(8, '0'), 2));
    return [bytes.length + 2, ...bytes, 0];
  }), 0];
}

const letter = (c: string, y: number): number[] => {
  const at = 16 * (c.charCodeAt(0) - 32) + 2 * y;
  return [...parseInt(FONT.slice(at, at + 2), 16).toString(2).padStart(8, '0')].map(Number);
};
const words = (text: string): number[][] => range(8).map((y) => [...text].flatMap((c) => letter(c, y)));

// Pens 0 to 7 are black, blue, red, magenta, green, cyan, yellow and white, and 8 to 15 grays.
const GRAYS = [1, 3, 5, 7, 9, 11, 13, 15];
const COLORS: [red: number, green: number, blue: number][] = [
  ...range(8).map((k): [number, number, number] => [(k >> 1 & 1) * 15, (k >> 2) * 15, (k & 1) * 15]),
  ...GRAYS.map((v): [number, number, number] => [v, v, v]),
];

function background(): number[][] {
  const picture = range(102).map(() => new Array<number>(160).fill(0));
  words('UGM TEST CARD').forEach((row, y) => row.forEach((p, x) => { picture[2 + y][28 + x] = 7 * p; }));
  for (const x of range(160)) {
    const bar = Math.floor(x / 20);
    for (const y of range(20)) picture[13 + y][x] = 7 - bar;
    for (const y of range(9)) picture[34 + y][x] = 8 + bar;
  }
  return picture;
}

const BALL = ['00111100', '01223310', '12233331', '12333331', '13333331', '13333331', '01333310', '00111100'].map((row) => [...row].map(Number));
const LAMPS: [text: string, x: number][] = [['A', 4], ['B', 20], ['OPT1', 36], ['OPT2', 76], ['PAUSE', 116]];
const [DARK, LIT] = [0x0a, 0x06]; // pen 0, which shows nothing, and the pen of the letters

const TUNE = [72, 76, 79, 84, 83, 79, 76, 74, 72, 77, 81, 84, 83, 81, 77, 74, 71, 74, 79, 83, 81, 79, 74, 71, 72, 76, 79, 76, 72, 67, 72, 0];
const BASS = [48, 48, 53, 53, 55, 55, 48, 48];
// A voice's level changes its sign once in this many units of 8 or 32 microseconds, less one.
const half = (note: number, unit: number): number => Math.round(1e6 / (2 * unit * 440 * 2 ** ((note - 69) / 12))) - 1;

const wave = (k: number): number => Math.sin((2 * Math.PI * k) / 64);
const bytes = (list: readonly number[]): string => range(Math.ceil(list.length / 32))
  .map((k) => `      .byte ${list.slice(32 * k, 32 * k + 32).map((v) => v & 0xff).join(', ')}`).join('\n');

// A sprite's control block: 80 in the second byte says that its data are not compressed, 10 and 30 that a size, and a
// size, stretch and tilt, follow its place.
const block = (name: string, next: string, bits: number, kind: number, data: string, x: number, y: number, pens: number[], sizes = '$0100, $0100'): string => `
${name}:
      .byte ${((bits - 1) << 6) | kind}, ${sizes.split(',').length === 2 ? '$90' : '$b0'}, $20
      .word ${next}, ${data}, ${x}, ${y}, ${sizes}
${name}_pens: .byte ${[...pens, ...range(8 - pens.length).fill(0)].join(', ')}`;

const source = (frames: number): string => `
frame = $10
back  = $12                        ; the high byte of the screen that is being drawn
at    = $13
note  = $14
held  = $15
loud  = $16

      .org $0200
start:
      SEI
      CLD
      LDX #$ff
      TXS
      STZ frame
      STZ frame+1
      STZ note
      LDA #$a0
      STA back
      LDA #$f3                     ; Suzy, as Epyx says
      STA $fc83
      LDA #$08
      STA $fc92
      STZ $fc04
      STZ $fc05
      STZ $fc06
      STZ $fc07
      LDA #$7f
      STA $fc28
      STZ $fc29
      STA $fc2a
      STZ $fc2b
      LDA #1
      STA $fc90
      LDX #31
colors:
      LDA pens,X
      STA $fda0,X
      DEX
      BPL colors
      STZ $fd50                    ; both voices on both sides
      STZ $fd44
      LDA #$9f                     ; the lines' timer asks at the end of each picture
      STA $fd09
      LDX #$08
      JSR voice
      LDX #$00
      JSR voice

again:
      LDA frame                    ; the balls
      AND #63
      STA at
      LDX #0
balls:
      LDY at
      LDA ball_x,Y
      STA ball_0+7,X
      LDA ball_y,Y
      STA ball_0+9,X
      LDA at
      CLC
      ADC #8
      AND #63
      STA at
      TXA
      CLC
      ADC #23
      TAX
      CPX #184
      BNE balls

      LDA frame                    ; the letters
      LSR A
      AND #63
      TAY
      LDA size_low,Y
      STA letters+11
      STA letters+13
      LDA size_high,Y
      STA letters+12
      STA letters+14
      LDA tilt_low,Y
      STA letters+17
      LDA tilt_high,Y
      STA letters+18

      LDA $fcb0                    ; the keys
      STA held
      ASL A
      BCC no_up
      DEC square+9
no_up:
      ASL A
      BCC no_down
      INC square+9
no_down:
      ASL A
      BCC no_left
      DEC square+7
no_left:
      ASL A
      BCC no_right
      INC square+7
no_right:
${LAMPS.map((_, k) => `      LDX #${DARK}
      LDA ${k === 4 ? '$fcb1' : 'held'}
      AND #${[1, 2, 8, 4, 1][k]}
      BEQ off_${k}
      LDX #${LIT}
off_${k}:
      STX lamp_${k}_pens`).join('\n')}

      LDA frame                    ; the tune: a note in 8 pictures, and a bass note in 32
      AND #7
      BNE fade
      LDX note
      LDA tune,X
      STA $fd24
      LDA #$60
      CPX #31
      BNE rings
      LDA #0
rings:
      STA loud
      TXA
      LSR A
      LSR A
      TAX
      LDA bass,X
      STA $fd2c
      LDA #$30
      STA $fd28
      LDA note
      INC A
      AND #31
      STA note
fade: LDA loud
      BEQ faded
      SEC
      SBC #8
      STA loud
faded:
      STA $fd20

      STZ $fc08                    ; the picture
      LDA back
      STA $fc09
      LDA #<ground
      STA $fc10
      LDA #>ground
      STA $fc11
      STZ $fd90
      LDA #1
      STA $fc91
draw: STZ $fd91
      LDA $fc92
      LSR A
      BCS draw
wait: LDA $fd81
      AND #4
      BEQ wait
      STA $fd80
      STZ $fd94
      LDA back
      STA $fd95
      EOR #$60
      STA back
      INC frame
      BNE same
      INC frame+1
same:${frames === 0 ? '' : `
      LDA frame
      CMP #${frames}
      BNE on
      STZ $fd20
      STZ $fd28
stop: BRA stop
on:`}
      JMP again

; A voice whose shift register gives a square wave.
voice:
      STZ $fd25,X
      STZ $fd20,X
      LDA #1
      STA $fd21,X
      STZ $fd23,X
      STZ $fd27,X
      LDA #100
      STA $fd24,X
      LDA #$1b
      CPX #0
      BEQ high
      LDA #$1d
high: STA $fd25,X
      RTS

pens:
${bytes([...COLORS.map(([, g]) => g), ...COLORS.map(([r, , b]) => (b << 4) | r)])}
tune:
${bytes(TUNE.map((n) => (n === 0 ? 255 : half(n, 8))))}
bass:
${bytes(BASS.map((n) => half(n, 32)))}
ball_x:
${bytes(range(64).map((k) => Math.round(76 + 68 * wave(k + 16))))}
ball_y:
${bytes(range(64).map((k) => Math.round(47 + 42 * wave(k))))}
size_low:
${bytes(range(64).map((k) => Math.round(0x180 - 0xc0 * wave(k + 16)) & 0xff))}
size_high:
${bytes(range(64).map((k) => Math.round(0x180 - 0xc0 * wave(k + 16)) >> 8))}
tilt_low:
${bytes(range(64).map((k) => Math.round(0x80 * wave(k)) & 0xff))}
tilt_high:
${bytes(range(64).map((k) => Math.round(0x80 * wave(k)) >> 8))}
${block('ground', 'letters', 4, 1, 'ground_data', 0, 0, range(8).map((k) => 0x22 * k + 1))}
${block('letters', 'ball_0', 1, 4, 'letters_data', 50, 50, [0x07], '$0100, $0100, 0, 0')}
${range(8).map((k) => block(`ball_${k}`, k < 7 ? `ball_${k + 1}` : 'square', 2, 4, 'ball_data', 0, 0, [[4, 2, 1, 6, 3, 5, 12, 2][k], 0x7f - (k % 2 ? 0x02 : 0)])).join('\n')}
${block('square', 'lamp_0', 1, 4, 'square_data', 76, 70, [0x07])}
${LAMPS.map(([text, x], k) => block(`lamp_${k}`, k < 4 ? `lamp_${k + 1}` : '0', 1, 4, `lamp_${k}_data`, x, 91, [DARK])).join('\n')}
ground_data:
${bytes(literal(background(), 4))}
letters_data:
${bytes(literal(words('UGM'), 1))}
ball_data:
${bytes(literal(BALL, 2))}
square_data:
${bytes(literal(range(8).map(() => range(8).map(() => 1)), 1))}
${LAMPS.map(([text], k) => `lamp_${k}_data:\n${bytes(literal(words(text), 1))}`).join('\n')}
`;

// The card, or one that stops after `frames` pictures.
export const lynxCard = (frames = 0): Uint8Array => program(source(frames));
