// Discs as large as a game's, for the checks of the PlayStation's drive and of the Play page. The program on each reads a
// sector far into the disc that is in the drive, again and again, and fills the picture with the colour that the sector
// begins with; while it can read none, the picture is black.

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
