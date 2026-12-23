// UGM's test card for the PlayStation, under UGM's licence: a start-up ROM of UGM's own, in the place of the console's,
// so that it needs no file from anywhere. Two textured cubes, one of them see-through, turn before a shaded sky over
// eight colour bars: the geometry unit places their corners, a DMA channel clears the ordering table and another sends
// the picture unit its list, one voice of the sound unit plays a tune, and player 1's direction buttons turn the cubes.

import { assembleR3000 } from '../test/asmr3000.ts';

const ROM = 0xbfc00000;
const RAM = 0x80010000;
const BODY = 0x1000; // where the ROM holds the program that runs from RAM

const halves = (v: number[]): string => ` .half ${v.map((x) => x & 0xffff).join(',')}\n`;
const words = (v: number[]): string => ` .word ${v.map((x) => x >>> 0).join(',')}\n`;

// The texture, 64 x 64 dots of 15 bits: tiles of 8 x 8 whose lightness is the exclusive or of their place, in frames.
const TEXTURE = Array.from({ length: 4096 }, (_, i) => {
  const [x, y] = [i & 63, i >> 6];
  const v = x % 16 === 0 || y % 16 === 0 ? 31 : 12 + 2 * ((x >> 3) ^ (y >> 3));
  return 0x8000 | (v << 10) | (v << 5) | v;
});

// The cube's six faces: each a corner, and the two sides that leave it, so that their product points out of the cube.
// For each of the four corners (first, the one along the first side, the one along the second, the last) its x and y,
// its z, and its colour, which its place gives.
const S = 150;
const FACES = [
  [[-1, -1, -1], [2, 0, 0], [0, 2, 0]], [[1, -1, 1], [-2, 0, 0], [0, 2, 0]], [[1, -1, -1], [0, 0, 2], [0, 2, 0]],
  [[-1, -1, 1], [0, 0, -2], [0, 2, 0]], [[-1, -1, 1], [2, 0, 0], [0, 0, -2]], [[-1, 1, -1], [2, 0, 0], [0, 0, 2]],
].flatMap(([c, u, v]) => [[0, 0], [1, 0], [0, 1], [1, 1]].flatMap(([p, q]) => {
  const [x, y, z] = c.map((w, k) => w + p * u[k] + q * v[k]);
  const light = (w: number): number => (w > 0 ? 0xc0 : 0x50);
  return [((x * S) & 0xffff) | ((y * S) << 16), z * S, light(x) | (light(y) << 8) | (light(z) << 16)];
}));

const SINES = Array.from({ length: 256 }, (_, i) => Math.round(4096 * Math.sin((2 * Math.PI * i) / 256)));

// One period of the voice's wave in 28 samples, which it repeats, and the tune: a pitch for every 16 frames.
const WAVE = Array.from({ length: 28 }, (_, i) => Math.round(7 * Math.sin((2 * Math.PI * i) / 28) * (i % 14 < 7 ? 1 : 0.7)) & 15);
const SAMPLE = [0x01, 0x07, ...Array.from({ length: 14 }, (_, i) => WAVE[2 * i] | (WAVE[2 * i + 1] << 4))];
const TUNE = [0, 4, 7, 12, 7, 4, 0, 7, -3, 0, 4, 9, 4, 0, 5, 7].map((n) => Math.round(0x400 * (262 / 393.75) * 2 ** (n / 12)));

const BARS = [0xffffff, 0x00ffff, 0xffff00, 0x00ff00, 0xff00ff, 0x0000ff, 0xff0000, 0x404040];

// Runs from the ROM: sets the bus controller's times, clears the instruction cache, and copies the program to RAM.
const LOADER = `
        li t0, 0x1f801000
        li t1, 0x13243f
        sw t1, 0x10(t0)
        li t1, 0x31125
        sw t1, 0x20(t0)
        li t1, 0xb88
        sw t1, 0x60(t0)
        li t1, 0x1f000000
        sw t1, 0(t0)
        li t1, 0x1f802000
        sw t1, 4(t0)
        li t1, 0x200931e1
        sw t1, 0x14(t0)
        li t0, 0xfffe0130
        li t1, 0x804
        sw t1, 0(t0)
        lui t2, 1
        mtc0 t2, $12
        nop
        nop
        move t3, zero
tags:   sw zero, 0(t3)
        addiu t3, t3, 16
        sltiu t4, t3, 0x1000
        bnez t4, tags
        nop
        mtc0 zero, $12
        nop
        nop
        li t1, 0x1e988
        sw t1, 0(t0)
        la t0, ${ROM + BODY}
        la t1, ${RAM}
        la t2, ${RAM}+LENGTH
copy:   lw t3, 0(t0)
        addiu t0, t0, 4
        sw t3, 0(t1)
        addiu t1, t1, 4
        bne t1, t2, copy
        nop
        la t0, ${RAM}
        jr t0
        nop
`;

// s0: 1F800000h; s1, s2: the angles; s3: the y of the half of the picture memory that is drawn to; s4: the next free
// word of the list; s5: the ordering table, 64 words; s6: the frame's number.
export const PROGRAM = `
        li sp, 0x801fff00
        lui s0, 0x1f80
        lui t0, 0x4000
        mtc0 t0, $12             # the geometry unit is there
        sw zero, 0x1814(s0)      # the picture unit: reset, 320 x 240, its place on the screen, orders by DMA, on
        li t0, 0x08000001
        sw t0, 0x1814(s0)
        li t0, 0x06c60260
        sw t0, 0x1814(s0)
        li t0, 0x07040010
        sw t0, 0x1814(s0)
        li t0, 0x04000002
        sw t0, 0x1814(s0)
        lui t0, 0x0300
        sw t0, 0x1814(s0)
        li t0, 0x0f654b21
        sw t0, 0x10f0(s0)
        lui t0, 0xa000           # the texture goes to (640, 0)
        sw t0, 0x1810(s0)
        li t0, 640
        sw t0, 0x1810(s0)
        li t0, 0x00400040
        sw t0, 0x1810(s0)
        la t0, texture
        sw t0, 0x10a0(s0)
        li t0, 0x00800010
        sw t0, 0x10a4(s0)
        li t0, 0x01000201
        sw t0, 0x10a8(s0)

        li t0, 0x3fff            # the sound unit
        sh t0, 0x1d80(s0)
        sh t0, 0x1d82(s0)
        li t0, 0xc000
        sh t0, 0x1daa(s0)
        li t0, 0x200
        sh t0, 0x1da6(s0)
        li t0, 4                 # every halfword as it is written
        sh t0, 0x1dac(s0)
        la t1, sample
        addiu t2, t1, 16
wave:   lhu t0, 0(t1)
        addiu t1, t1, 2
        sh t0, 0x1da8(s0)
        bne t1, t2, wave
        nop
        li t0, 0xc010
        sh t0, 0x1daa(s0)
        li t0, 0x3000
        sh t0, 0x1c00(s0)
        sh t0, 0x1c02(s0)
        li t0, 0x200
        sh t0, 0x1c06(s0)
        sh t0, 0x1c0e(s0)
        li t0, 0x00ff
        sh t0, 0x1c08(s0)
        li t0, 0xcf0a
        sh t0, 0x1c0a(s0)

        li t0, 0xa00000          # the geometry unit: the middle of the picture, the distance of the screen, 1/4
        ctc2 t0, $24
        li t0, 0x780000
        ctc2 t0, $25
        li t0, 512
        ctc2 t0, $26
        li t0, 0x100
        ctc2 t0, $30
        li s1, 20
        li s2, 30
        li s3, 240
        li s5, 0x80030000
        li s6, 0

frame:  jal pad
        addiu s1, s1, 1
        addiu s2, s2, 1
        li s4, 0x80031000
        addiu t0, s5, 252        # the ordering table: each word names the one before it
        sw t0, 0x10e0(s0)
        li t0, 64
        sw t0, 0x10e4(s0)
        li t0, 0x11000002
        sw t0, 0x10e8(s0)
clear:  lw t0, 0x10e8(s0)
        lui t1, 0x0100
        and t0, t0, t1
        bnez t0, clear
        nop

        la t9, bars              # colour bars, 40 dots wide
        li t8, 0
bar:    lw t0, 0(t9)
        lui t1, 0x6000
        or t0, t0, t1
        sw t0, 4(s4)
        lui t1, 212
        or t1, t1, t8
        sw t1, 8(s4)
        li t1, 0x001c0028
        sw t1, 12(s4)
        li a0, 62
        jal link
        li a1, 3
        addiu t8, t8, 40
        addiu t9, t9, 4
        sltiu t0, t8, 320
        bnez t0, bar
        nop
        li t0, 0x38601008        # the sky
        sw t0, 4(s4)
        sw zero, 8(s4)
        li t0, 0x00601008
        sw t0, 12(s4)
        li t0, 320
        sw t0, 16(s4)
        li t0, 0x00a08020
        sw t0, 20(s4)
        lui t0, 240
        sw t0, 24(s4)
        li t0, 0x00a08020
        sw t0, 28(s4)
        li t0, 0x00f00140
        sw t0, 32(s4)
        li a0, 63
        jal link
        li a1, 8
        lui t0, 0xe300           # where to draw: the half that is not shown
        sll t1, s3, 10
        or t0, t0, t1
        sw t0, 4(s4)
        li t0, 0xe403bd3f
        addu t0, t0, t1
        sw t0, 8(s4)
        lui t0, 0xe500
        sll t1, s3, 11
        or t0, t0, t1
        sw t0, 12(s4)
        li t0, 0xe100060a
        sw t0, 16(s4)
        li a0, 63
        jal link
        li a1, 4

        move a0, s1              # the first cube
        jal turn
        move a1, s2
        ctc2 zero, $5
        li t0, -30
        ctc2 t0, $6
        li t0, 1200
        ctc2 t0, $7
        jal cube
        lui a2, 0x3c00
        sll a0, s2, 1            # the second goes round it
        jal turn
        sll a1, s1, 1
        move a0, s6
        jal sine
        nop
        sra t0, v0, 3
        sra t1, v0, 4
        ctc2 t0, $5
        ctc2 t1, $6
        jal sine
        addiu a0, s6, 64
        sra t0, v0, 3
        addiu t0, t0, 1600
        ctc2 t0, $7
        jal cube
        lui a2, 0x3e00

        andi t0, s6, 15          # the tune
        bnez t0, drawn
        srl t0, s6, 3
        andi t0, t0, 30
        la t1, tune
        addu t0, t0, t1
        lhu t0, 0(t0)
        li t1, 1
        sh t0, 0x1c04(s0)
        sh t1, 0x1d88(s0)
drawn:  addiu t0, s5, 252        # sends the list, and waits until it is drawn
        sw t0, 0x10a0(s0)
        sw zero, 0x10a4(s0)
        li t0, 0x01000401
        sw t0, 0x10a8(s0)
sent:   lw t0, 0x10a8(s0)
        lui t1, 0x0100
        and t0, t0, t1
        bnez t0, sent
        nop
idle:   lw t0, 0x1814(s0)
        lui t1, 0x0400
        and t0, t0, t1
        beqz t0, idle
        nop
        li t0, -2                # until the next vertical blank
        sw t0, 0x1070(s0)
blank:  lw t0, 0x1070(s0)
        nop
        andi t0, t0, 1
        beqz t0, blank
        nop
        lui t0, 0x0500           # shows this picture, and draws the next in the other half
        sll t1, s3, 10
        or t0, t0, t1
        sw t0, 0x1814(s0)
        xori s3, s3, 240
        b frame
        addiu s6, s6, 1

# Puts the packet at s4, of a1 words after its first, in the ordering table at a0.
link:   sll a0, a0, 2
        addu a0, a0, s5
        lw t0, 0(a0)
        sll t1, a1, 24
        li t2, 0xffffff
        and t0, t0, t2
        or t0, t0, t1
        sw t0, 0(s4)
        and t0, s4, t2
        sw t0, 0(a0)
        sll a1, a1, 2
        addu s4, s4, a1
        jr ra
        addiu s4, s4, 4

# v0: 4096 times the sine of a0, of which 256 make a turn.
sine:   andi v0, a0, 255
        sll v0, v0, 1
        la at, sines
        addu v0, v0, at
        lh v0, 0(v0)
        jr ra
        nop

# Gives the geometry unit the turn by a1 about the vertical and then by a0 about the horizontal.
turn:   move t9, ra
        jal sine
        move t8, a0
        move t0, v0              # sin a
        jal sine
        addiu a0, t8, 64
        move t1, v0              # cos a
        jal sine
        move a0, a1
        move t2, v0              # sin b
        jal sine
        addiu a0, a1, 64
        move t3, v0              # cos b
        andi t4, t3, 0xffff
        ctc2 t4, $0
        mult t0, t2
        mflo t4
        sra t4, t4, 12
        sll t4, t4, 16
        andi t5, t2, 0xffff
        or t4, t4, t5
        ctc2 t4, $1
        mult t0, t3
        mflo t4
        sra t4, t4, 12
        subu t4, zero, t4
        sll t4, t4, 16
        andi t5, t1, 0xffff
        or t4, t4, t5
        ctc2 t4, $2
        mult t1, t2
        mflo t4
        sra t4, t4, 12
        subu t4, zero, t4
        andi t4, t4, 0xffff
        sll t5, t0, 16
        or t4, t4, t5
        ctc2 t4, $3
        mult t1, t3
        mflo t4
        sra t4, t4, 12
        ctc2 t4, $4
        jr t9
        nop

# Draws the cube's faces that show, each as a shaded and textured quadrilateral by the command in a2.
cube:   move t9, ra
        la t8, faces
        addiu t7, t8, 288
face:   lwc2 $0, 0(t8)
        lwc2 $1, 4(t8)
        lwc2 $2, 12(t8)
        lwc2 $3, 16(t8)
        lwc2 $4, 24(t8)
        lwc2 $5, 28(t8)
        nop
        nop
        cop2 0x280030            # RTPT
        nop
        nop
        cop2 0x1400006           # NCLIP
        nop
        nop
        mfc2 t0, $24
        nop
        blez t0, hidden
        nop
        swc2 $12, 8(s4)
        swc2 $13, 20(s4)
        swc2 $14, 32(s4)
        lwc2 $0, 36(t8)
        lwc2 $1, 40(t8)
        nop
        nop
        cop2 0x180001            # RTPS
        nop
        nop
        cop2 0x168002e           # AVSZ4
        swc2 $14, 44(s4)
        lw t0, 8(t8)
        lw t1, 20(t8)
        or t0, t0, a2
        sw t0, 4(s4)
        sw t1, 16(s4)
        lw t0, 32(t8)
        lw t1, 44(t8)
        sw t0, 28(s4)
        sw t1, 40(s4)
        sw zero, 12(s4)          # the texture's corners, and its page: (640, 0), 15 bits a dot
        li t0, 0x010a003f
        sw t0, 24(s4)
        li t0, 0x3f00
        sw t0, 36(s4)
        li t0, 0x3f3f
        sw t0, 48(s4)
        mfc2 a0, $7
        nop
        srl a0, a0, 3
        sltiu t0, a0, 61
        bnez t0, near
        nop
        li a0, 61
near:   jal link
        li a1, 12
hidden: addiu t8, t8, 48
        bne t8, t7, face
        nop
        jr t9
        nop

# Asks player 1's pad for its buttons, and turns the cubes by its directions.
pad:    move t9, ra
        li t0, 0x0d
        sh t0, 0x1048(s0)
        li t0, 0x88
        sh t0, 0x104e(s0)
        li t0, 0x1003
        sh t0, 0x104a(s0)
        jal pause
        nop
        jal send
        li a0, 1
        jal send
        li a0, 0x42
        jal send
        li a0, 0
        jal send
        li a0, 0
        move t8, v0
        jal send
        li a0, 0
        sh zero, 0x104a(s0)
        andi t0, t8, 0x10
        bnez t0, up
        nop
        addiu s1, s1, -4
up:     andi t0, t8, 0x40
        bnez t0, down
        nop
        addiu s1, s1, 4
down:   andi t0, t8, 0x80
        bnez t0, left
        nop
        addiu s2, s2, -4
left:   andi t0, t8, 0x20
        bnez t0, right
        nop
        addiu s2, s2, 4
right:  jr t9
        nop
send:   sb a0, 0x1040(s0)
        li t1, 1000
taken:  lhu t0, 0x1044(s0)
        addiu t1, t1, -1
        andi t0, t0, 2
        bnez t0, came
        nop
        bnez t1, taken
        nop
came:   lbu v0, 0x1040(s0)
pause:  li t1, 100
wait:   bnez t1, wait
        addiu t1, t1, -1
        jr ra
        nop

faces:
${words(FACES)}
bars:
${words(BARS)}
texture:
${halves(TEXTURE)}
sines:
${halves(SINES)}
sample:
 .half ${Array.from({ length: 8 }, (_, i) => SAMPLE[2 * i] | (SAMPLE[2 * i + 1] << 8)).join(',')}
tune:
${halves(TUNE)}
 .word 0
`;

export function testCard(): Uint8Array {
  const program = assembleR3000(PROGRAM, RAM).bytes;
  const rom = new Uint8Array(524288);
  rom.set(assembleR3000(`LENGTH = ${program.length}\n${LOADER}`, ROM).bytes);
  rom.set(program, BODY);
  return rom;
}
