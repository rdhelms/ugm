// UGM's test card for the Vectrex (machines/vectrex, root vectrex): a program of 8 KiB in the place of the exec ROM that
// this file assembles (checks/asm6809.ts), under UGM's licence, which runs with no other ROM. Fifty times a second it
// draws PATHS (a frame, the letters UGM and five lines, each brighter than the one before), a row of dots that the
// shift register makes, a square that the first controller's stick moves, and a dot for each button that is held; and
// it holds a tone of the sound generator's channel A, a square wave of period TONE.
//
// The check runs the card from power-on on the WebAssembly tier (src/wasm.ts) and judges, by the way that
// machines/vectrex/beam.ugm states for a level of the converter (550/65536 of a unit of the picture a cycle), by the
// cycles that timer 1 lets the integrators run (its count and one more) and by the 6522's two cycles for each bit:
// - each path, the row of dots (dark at the middle of each 0 of its pattern), and the square in five places of the
//   stick: each of its lines is lit from one end to the other, a pixel or less from its place;
// - what is dark: no pixel is lit farther than two pixels from all of these and from the dots of the buttons held;
// - each of the eight buttons: its dot is lit while it is held, alone;
// - the tone, within 1 Hz of the clock / (16 * TONE).

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { image6809 } from './asm6809.ts';

export const VECTREX_FILES = ['machines/vectrex/vectrex.ugm', 'machines/vectrex/beam.ugm', 'machines/m6809/m6809.ugm', 'machines/mos6522/mos6522.ugm', 'machines/ay38910/ay38910.ugm'];
const CLOCK = 1500000;
const TONE = 213; // about 440 Hz
const RUN = 255; // timer 1's count for a line
const PIXELS = (1100 * (RUN + 1)) / 65536; // the way of a line for each level

// A path starts at a place, both in levels from the middle, up and to the right, and goes on by lines of the levels
// given, up and to the right.
type Path = { bright: number; from: [up: number, right: number]; lines: [up: number, right: number][] };
const PATHS: Path[] = [
  { bright: 80, from: [-85, -62], lines: [[85, 0], [85, 0], [0, 62], [0, 62], [-85, 0], [-85, 0], [0, -62], [0, -62]] },
  { bright: 100, from: [70, -45], lines: [[-30, 0], [0, 24], [30, 0]] },
  { bright: 100, from: [60, 12], lines: [[10, 0], [0, -24], [-30, 0], [0, 24], [14, 0], [0, -10]] },
  { bright: 100, from: [40, 21], lines: [[30, 0], [-15, 12], [15, 12], [-30, 0]] },
  ...[16, 32, 56, 88, 120].map((bright, k): Path => ({ bright, from: [20 - 7 * k, -50], lines: [[4, 50], [-4, 50]] })),
];
const DOTS = { from: [-30, -50] as const, pattern: 0b10101011 };
const SQUARE = 3; // the levels of a side

const PROGRAM = `
PORTB = $D000
PORTA = $D001
DDRB = $D002
DDRA = $D003
T1L = $D004
T1H = $D005
T2L = $D008
T2H = $D009
SHIFT = $D00A
ACR = $D00B
PCR = $D00C
IFR = $D00D
STICK = $C880       ; the first controller's level across, then up
HELD = $C882        ; the buttons, 0 while held
BIT = $C883
        .org $E000
start:  ORCC #$50
        LDS #$C880
        LDA #$FF
        STA DDRA
        LDA #$9F
        STA DDRB
        LDA #$01
        STA PORTB
        LDA #$98        ; timer 1 runs the integrators, the shift register goes out under phi2
        STA ACR
        LDA #$CC        ; the integrators are discharged
        STA PCR
        CLR SHIFT
        CLR PORTA       ; no offset and no level to the speaker
        LDA #$02
        STA PORTB
        LDA #$06
        STA PORTB
        LDA #$01
        STA PORTB
        LDX #tone
sounds: LDD ,X++
        BMI frame
        LBSR sound
        BRA sounds
tone:   .word $00${(TONE & 0xff).toString(16).padStart(2, '0')}, $01${(TONE >> 8).toString(16).padStart(2, '0')}, $0738, $080C, $FFFF

frame:  LDD #30000
        STB T2L
        STA T2H
        LBSR sticks
        LBSR buttons
        LDA #${RUN}
        STA T1L
        LDX #paths
paths1: LDA ,X+
        BMI dots
        LBSR bright
        LDA #$CE        ; the integrators are free
        STA PCR
        LDD ,X++
        LBSR move
lines:  LDB ,X+
        BEQ ended
        LDD ,X++
        LBSR line
        BRA lines
ended:  LDA #$CC
        STA PCR
        BRA paths1

dots:   LDA #100
        LBSR bright
        LDA #$CE
        STA PCR
        LDD #${((DOTS.from[0] & 0xff) << 8) | (DOTS.from[1] & 0xff)}
        LBSR move
        LDD #$0064      ; to the right, a bit of the pattern every two cycles
        LBSR aim
        CLR T1H
        LDB #14
row:    LDA #${DOTS.pattern}
        STA SHIFT
        LDA #0
        NOP
        NOP
        NOP
        DECB
        BNE row
        CLR SHIFT
        LBSR wait
        LDA #$CC
        STA PCR
        LDA #$CE
        STA PCR
        LDA STICK+1     ; the square, at half the stick's levels
        ASRA
        LDB STICK
        ASRB
        LBSR move
        LDX #square
        LDY #4
side:   LDD ,X++
        LBSR line
        LEAY -1,Y
        BNE side
        LDA #$CC
        STA PCR

        LDA HELD        ; the buttons' dots
        STA BIT
        LDX #places
        LDY #8
button: LSR BIT
        BCS free
        LDA #$CE
        STA PCR
        LDD ,X
        LBSR move
        LDA #$FF
        STA SHIFT
        LDB #20
glow:   DECB
        BNE glow
        CLR SHIFT
        LDA #$CC
        STA PCR
free:   LEAX 2,X
        LEAY -1,Y
        BNE button

over:   LDA IFR         ; until timer 2 ends the frame
        BITA #$20
        BEQ over
        LBRA frame

bright: STA PORTA       ; A: the beam's brightness
        LDA #$04
        STA PORTB
        LDA #$01
        STA PORTB
        RTS
aim:    STA PORTA       ; A: the levels up, B: to the right
        CLR PORTB
        LDA #$01
        STA PORTB
        STB PORTA
        RTS
move:   LBSR aim
        CLR T1H
wait:   LDA IFR
        BITA #$40
        BEQ wait
        LDB #4          ; the levels on their way
rest:   DECB
        BNE rest
        RTS
line:   LBSR aim
        LDA #$FF
        CLR T1H         ; the light comes with the integrators' delay
        NOP
        NOP
        STA SHIFT
        LBSR wait1
        CLR SHIFT
        LDB #4
        BRA rest
wait1:  LDA IFR
        BITA #$40
        BEQ wait1
        RTS

sound:  STA PORTA       ; A: the sound generator's register, B: its value
        LDA #$19
        STA PORTB
        LDA #$01
        STA PORTB
        STB PORTA
        LDA #$11
        STA PORTB
        LDA #$01
        STA PORTB
        RTS

buttons: LDA #14
        STA PORTA
        LDA #$19
        STA PORTB
        LDA #$01
        STA PORTB
        CLR DDRA
        LDA #$09
        STA PORTB
        LDA PORTA
        STA HELD
        LDA #$01
        STA PORTB
        LDA #$FF
        STA DDRA
        RTS

; An axis's level by halves: the highest of the converter's that is not above it.
sticks: LDX #STICK
        CLRB            ; PB2 to PB0: the axis, with the held levels off
axis:   PSHS B
        LDA #$80
        PSHS A          ; the level found so far
        LDA #$80
        STA BIT
half:   LSR BIT
        BEQ found
        LDA ,S
        ADDA BIT
        ADDA BIT
        STA PORTA
        PSHS A
        LDA 2,S
        ORA #$01
        STA PORTB
        LDA PORTB
        BITA #$20
        PULS A
        BEQ half
        STA ,S
        BRA half
found:  PULS A
        STA ,X+
        PULS B
        ADDB #2
        CMPB #4
        BNE axis
        LDA #$01
        STA PORTB
        RTS

paths:  ${PATHS.map((p) => `.byte ${[p.bright, ...p.from, ...p.lines.flatMap((l) => [1, ...l]), 0].join(', ')}`).join('\n        ')}
        .byte $FF
square: .byte ${[SQUARE, 0, 0, SQUARE, -SQUARE, 0, 0, -SQUARE].join(', ')}
places: .byte ${Array.from({ length: 8 }, (_, k) => [-70, -49 + 14 * k]).flat().join(', ')}
quiet:  RTI
        .org $FFF2
        .word quiet, quiet, quiet, quiet, quiet, quiet, start
`;

export function vectrexTestCard(): Uint8Array {
  return image6809(PROGRAM, 0xe000, 0x2000);
}

type Frame = ReturnType<Session['run']>['frames'][number];
type Point = { x: number; y: number };
const pixel = (up: number, right: number): Point => ({ x: 300 + right * PIXELS, y: 400 - up * PIXELS });
type Line = [Point, Point];
function linesOf(from: readonly [number, number], lines: readonly (readonly [number, number])[], scale = 1): Line[] {
  let [up, right] = from;
  return lines.map(([u, r]) => {
    const start = pixel(up, right);
    [up, right] = [up + u * scale, right + r * scale];
    return [start, pixel(up, right)];
  });
}
// The row's lit parts (1) or its dark ones (0). The integrators start in the cycle after the first bit's, a byte comes
// every 20 cycles, each bit lasts two cycles, and the last one until the next byte.
function dotLines(bit: 0 | 1): Line[] {
  const at = (cycle: number): Point => {
    const p = pixel(...DOTS.from);
    return { x: p.x + (100 * 1100 * Math.max(0, Math.min(RUN + 1, cycle))) / 65536, y: p.y };
  };
  return Array.from({ length: 13 }, (_, byte) => byte * 20 - 1).flatMap((from) => Array.from({ length: 8 }, (_, k): [number, Line] =>
    [(DOTS.pattern >> (7 - k)) & 1, [at(from + 2 * k), at(from + (k === 7 ? 20 : 2 * k + 2))]]).filter(([b]) => b === bit).map(([, l]) => l));
}
const distance = (p: Point, [a, b]: Line): number => {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
};
const lit = (f: Frame, x: number, y: number): boolean => x >= 0 && y >= 0 && x < f.width && y < f.height && f.rgba[4 * (y * f.width + x)] > 0;
const near = (f: Frame, p: Point): boolean => [0, 1, -1].some((v) => [0, 1, -1].some((h) => lit(f, Math.round(p.x) + h, Math.round(p.y) + v)));
// The first place of a line that is dark.
function gap(f: Frame, [a, b]: Line): Point | null {
  const n = Math.ceil(2 * Math.hypot(b.x - a.x, b.y - a.y)) + 1;
  for (let k = 0; k <= n; k++) {
    const p = { x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n };
    if (!near(f, p)) return p;
  }
  return null;
}
const told = (p: Point): string => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)})`;
const button = (k: number): Line => { const p = pixel(-70, -49 + 14 * k); return [p, p]; };
// What the card finds of a stick's place: the highest even level under it.
const found = (stick: number): number => Math.max(-128, 2 * Math.ceil((stick - 128) / 2) - 2);
const squareAt = (across: number, down: number): Line[] => linesOf([found(255 - down) >> 1, found(across) >> 1], [[SQUARE, 0], [0, SQUARE], [-SQUARE, 0], [0, -SQUARE]]);
const STICKS: [across: number, down: number][] = [[128, 128], [0, 0], [255, 40], [60, 255], [201, 170]];

export const vectrexTestCardCheck: Check = {
  id: 'vectrex-test-card',
  machine: 'vectrex',
  async run(env: CheckEnv): Promise<CheckResult> {
    const s = new Session(elaborate(await Promise.all(VECTREX_FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'vectrex'), wasm);
    s.load('exec', vectrexTestCard());
    const items: ItemResult[] = [];
    const judge = (id: string, failures: string[]): void => { items.push({ id, passed: failures.length === 0 ? 1 : 0, total: 1, failures }); };
    // The picture with the sticks and buttons given, once those before are gone.
    const show = (across: number, down: number, held: number): Frame => {
      for (const [port, v] of [['across_1', across], ['down_1', down], ['across_2', 128], ['down_2', 128], ['keys_1', held & 15], ['keys_2', held >> 4]] as const) s.setInput(port, BigInt(v));
      return s.run(CLOCK / 10).frames.at(-1)!;
    };
    const paths = PATHS.map((p) => linesOf(p.from, p.lines));
    const still = [...paths.flat(), ...dotLines(1)];
    const lines = (f: Frame, all: Line[]): string[] => all.flatMap((l) => { const p = gap(f, l); return p ? [`dark at ${told(p)} between ${told(l[0])} and ${told(l[1])}`] : []; });
    const strays = (f: Frame, all: Line[]): string[] => {
      const out: string[] = [];
      for (let y = 0; y < f.height; y++) for (let x = 0; x < f.width; x++) if (lit(f, x, y) && !all.some((l) => distance({ x, y }, l) <= 2)) out.push(`(${x}, ${y}) is lit`);
      return out.slice(0, 3);
    };
    const first = show(...STICKS[0], 0);
    paths.forEach((p, k) => judge(`path ${k + 1}`, lines(first, p)));
    const between = dotLines(0).map(([a, b]) => ({ x: (a.x + b.x) / 2, y: a.y })).filter((p) => lit(first, Math.round(p.x), Math.round(p.y)));
    judge('the row of dots', [...lines(first, dotLines(1)), ...between.slice(0, 3).map((p) => `lit at ${told(p)}`)]);
    for (const [across, down] of STICKS) {
      const f = show(across, down, 0);
      const square = squareAt(across, down);
      judge(`the square with the stick at ${across}, ${down}`, [...lines(f, square), ...strays(f, [...still, ...square])]);
    }
    for (let k = 0; k < 8; k++) {
      const f = show(...STICKS[0], 1 << k);
      judge(`button ${(k % 4) + 1} of controller ${k < 4 ? 1 : 2}`, [...lines(f, [button(k)]), ...strays(f, [...still, ...squareAt(...STICKS[0]), button(k)])]);
    }
    // The tone: the rising crossings of the samples' mean, over the time from the first to the last.
    const samples = s.run(CLOCK).audio[0].channels[0];
    const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
    const rises = [...samples.keys()].filter((i) => i > 0 && samples[i - 1] < mean && samples[i] >= mean);
    const hz = rises.length > 1 ? ((rises.length - 1) * CLOCK) / 8 / (rises.at(-1)! - rises[0]) : 0;
    const want = CLOCK / (16 * TONE);
    judge(`the tone: ${want.toFixed(2)} Hz`, Math.abs(hz - want) <= 1 ? [] : [`${hz.toFixed(2)} Hz`]);
    return { check: this.id, unit: 'part', items };
  },
};
