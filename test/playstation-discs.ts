// Discs as large as a game's, for the checks of the PlayStation's drive and of the Play page. The program on each reads a
// sector far into the disc that is in the drive, again and again, and fills the picture with the colour that the sector
// begins with; while it can read none, the picture is black. And a small disc with a track of sound, whose program plays it
// and keeps something on the memory card.

import { wholeDisc } from '../checks/playstation-disc.ts';
import { discOf, psxExe } from '../checks/playstation-ps1-tests.ts';
import type { Medium } from '../src/index.ts';
import { assembleR3000 } from './asmr3000.ts';

const SECTORS = 46_000; // about 103 MiB of whole sectors
const FAR = 40_000;
const place = FAR + 150; // counted from the start of the disc, as minutes, seconds and sectors
const bcd = (n: number): number => Math.floor(n / 10) * 16 + (n % 10);

const PROGRAM = `
        li s0, 0x1f800000
        sw zero, 0x1074(s0)         # no interrupts: the program asks the drive
        sw zero, 0x1814(s0)         # the picture unit: reset, 320 x 240, shown
        li t0, 0x08000001
        sw t0, 0x1814(s0)
        li t0, 0x03000000
        sw t0, 0x1814(s0)
again:  li a0, 0x01                 # GetStat, after which the drive forgets that its cover was open
        jal ask
        li a1, 0
        li a0, 0x0e                 # SetMode: double speed
        la a2, mode
        jal ask
        li a1, 1
        li a0, 0x02                 # SetLoc
        la a2, far
        jal ask
        li a1, 3
        li a0, 0x06                 # ReadN
        jal ask
        li a1, 0
        li t0, 3
        bne v0, t0, none
        nop
        jal answer
        nop
        li t0, 1
        bne v0, t0, none
        nop
        li t0, 0x80                 # the sector's data
        sb t0, 0x1803(s0)
        lbu s1, 0x1802(s0)
        lbu t1, 0x1802(s0)
        lbu t2, 0x1802(s0)
        nop
        sll t1, t1, 8
        sll t2, t2, 16
        or s1, s1, t1
        or s1, s1, t2
        sb zero, 0x1803(s0)
        li a0, 0x09                 # Pause
        jal ask
        li a1, 0
        jal answer
        nop
        b show
        nop
none:   move s1, zero
show:   li t0, 0x02000000
        or t0, t0, s1
        sw t0, 0x1810(s0)
        sw zero, 0x1810(s0)
        li t0, 0x00f00140
        sw t0, 0x1810(s0)
        b again
        nop

# Gives the drive command a0 with the a1 bytes at a2, and waits for its answer.
ask:    sb zero, 0x1800(s0)
give:   beqz a1, given
        addiu a1, a1, -1
        lbu t0, 0(a2)
        addiu a2, a2, 1
        b give
        sb t0, 0x1802(s0)
given:  sb a0, 0x1801(s0)
# Waits for the drive's next interrupt, whose number goes to v0 (0: none came), and takes it.
answer: li t0, 1
        sb t0, 0x1800(s0)
        li t1, 0x200000
wait:   lbu v0, 0x1803(s0)
        addiu t1, t1, -1
        andi v0, v0, 7
        bnez v0, came
        nop
        bnez t1, wait
        nop
came:   li t0, 0x1f
        sb t0, 0x1803(s0)
        jr ra
        sb zero, 0x1800(s0)
mode:   .word 0x80
far:    .word 0x${[place % 75, Math.floor(place / 75) % 60, Math.floor(place / 4500)].map((n) => bcd(n).toString(16).padStart(2, '0')).join('')}
`;

// The disc whose far sector begins with the colour (red, green and blue, 0 to 255 each).
export function colourDisc(colour: [number, number, number]): Medium {
  const ORIGIN = 0x80010000;
  const far = new Uint8Array(2048);
  far.set(colour);
  const rest = new Uint8Array(2048);
  return wholeDisc(discOf(psxExe(assembleR3000(PROGRAM, ORIGIN).bytes, ORIGIN)), SECTORS, (n) => (n === FAR ? far : rest));
}

// Sends the t1 bytes at a2 to the memory card in the first socket, and puts what comes back at a3.
const CARD = `
card:   li t0, 0x0d
        sh t0, 0x1048(s0)
        li t0, 0x88
        sh t0, 0x104e(s0)
        li t0, 0x0003
        sh t0, 0x104a(s0)
        li t2, 1000
settle: bnez t2, settle
        addiu t2, t2, -1
send:   lbu t0, 0(a2)
        addiu a2, a2, 1
        sb t0, 0x1040(s0)
back:   lhu t0, 0x1044(s0)
        nop
        andi t0, t0, 2
        beqz t0, back
        nop
        lbu t0, 0x1040(s0)
        addiu t1, t1, -1
        sb t0, 0(a3)
        addiu a3, a3, 1
        li t2, 20000               # longer than the card takes for any answer
pause:  bnez t2, pause
        addiu t2, t2, -1
        bnez t1, send
        nop
        jr ra
        sh zero, 0x104a(s0)`;

// The program plays track 2, reads frame 64 of the first memory card, and fills the picture with green when the frame holds
// what this program writes there and otherwise with red; then it writes the frame.
const FRAME = 64;
const DATA = Array.from({ length: 128 }, (_, i) => (i * 5 + 3) & 0xff);
const words = (bytes: number[]): string => Array.from({ length: Math.ceil(bytes.length / 4) }, (_, k) =>
  `.word 0x${[3, 2, 1, 0].map((i) => (bytes[4 * k + i] ?? 0).toString(16).padStart(2, '0')).join('')}`).join('\n        ');
const SUM = [FRAME, ...DATA].reduce((a, b) => a ^ b, 0);
const MUSIC = `
        li s0, 0x1f800000
        sw zero, 0x1074(s0)
        li t0, 0x3fff               # the sound unit: its own volume, the disc's, and the disc's sound let in
        sh t0, 0x1d80(s0)
        sh t0, 0x1d82(s0)
        li t0, 0x7fff
        sh t0, 0x1db0(s0)
        sh t0, 0x1db2(s0)
        li t0, 0xc001
        sh t0, 0x1daa(s0)
        sb zero, 0x1800(s0)
        li t0, 0x02                 # Play, track 2
        sb t0, 0x1802(s0)
        li t0, 0x03
        sb t0, 0x1801(s0)
        sw zero, 0x1814(s0)
        li t0, 0x08000001
        sw t0, 0x1814(s0)
        li t0, 0x03000000
        sw t0, 0x1814(s0)
        la a2, reads
        li a3, 0x80030000
        jal card
        li t1, 140
        li a2, 0x8003000a
        la a3, data
        li t1, 128
        li s1, 0x0000ff00
match:  lbu t0, 0(a2)
        lbu t2, 0(a3)
        addiu a2, a2, 1
        addiu a3, a3, 1
        beq t0, t2, same
        addiu t1, t1, -1
        li s1, 0x000000ff
same:   bnez t1, match
        nop
        la a2, writes
        li a3, 0x80030000
        jal card
        li t1, 138
        li t0, 0x02000000
        or t0, t0, s1
        sw t0, 0x1810(s0)
        sw zero, 0x1810(s0)
        li t0, 0x00f00140
        sw t0, 0x1810(s0)
stay:   j stay
        nop
${CARD}
reads:  ${words([0x81, 0x52, 0, 0, 0, FRAME, ...Array<number>(134).fill(0)])}
writes: ${words([0x81, 0x57, 0, 0, 0, FRAME, ...DATA, SUM, 0, 0, 0])}
data:   ${words(DATA)}
`;
export const KEPT = { at: FRAME * 128, bytes: DATA };

// The disc as a cue sheet and its files: the program, and 8 seconds of a tone on the left side and one of twice its height on
// the right, after a gap of 2 seconds.
export function musicDisc(): { name: string; bytes: Uint8Array }[] {
  const ORIGIN = 0x80010000;
  const plain = discOf(psxExe(assembleR3000(MUSIC, ORIGIN).bytes, ORIGIN));
  const program = wholeDisc(plain, 200, () => new Uint8Array(2048));
  const sound = new Int16Array(8 * 75 * 588 * 2);
  for (let i = 0; i < sound.length / 2; i++) [1, 2].forEach((k) => { sound[2 * i + k - 1] = Math.round(12000 * Math.sin((2 * Math.PI * 441 * k * i) / 44100)); });
  const sheet = `FILE "Tune (Track 1).bin" BINARY
  TRACK 01 MODE2/2352
    INDEX 01 00:00:00
FILE "Tune (Track 2).bin" BINARY
  TRACK 02 AUDIO
    PREGAP 00:02:00
    INDEX 01 00:00:00
`;
  return [{ name: 'Tune.cue', bytes: new TextEncoder().encode(sheet) }, { name: 'Tune (Track 1).bin', bytes: program.read(0, program.length) }, { name: 'Tune (Track 2).bin', bytes: new Uint8Array(sound.buffer) }];
}
