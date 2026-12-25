// Exidy's 440 boards (machines/exidy-440) against MAME's own driver for them, as checks/mame-board.ts compares a board: programs of UGM's own for the main
// MC6809E and the sound board's MC6809, whose pictures, sprites, colours, sounds and places come from random bytes in their ROMs.

import { BOARDS } from './arcade-boards.ts';
import { assemble6809 } from './asm6809.ts';
import { random } from './m68k-blanks.ts';
import { checkOf, type BoardCheck, type BoardRun } from './mame-board.ts';

type Random = (below: number) => number;
const bytes = (r: Random, count: number): Uint8Array => Uint8Array.from({ length: count }, () => r(256));

// A ROM of random bytes whose first one is at address `from`, with `source` at its addresses.
function rom(r: Random, size: number, from: number, source: string): Uint8Array {
  const out = bytes(r, size);
  for (const [a, b] of assemble6809(source)) out[a - from] = b;
  return out;
}

const vectors = (irq: string, firq: string): string => `
        .org $fff0
        .word start, start, start, ${firq}, ${irq}, start, start, start
`;
const game = (r: Random, source: string): Uint8Array => rom(r, 0x48000, 0x8000, source);
const sounds = (r: Random, source: string): Uint8Array => rom(r, 0x2000, 0xe000, source);
const IDLE = `
        .org $f000
start:  BRA start
${vectors('start', 'start')}`;

// Fills with the ROM's bytes from 8000 on: the sprites and their pictures, both palettes, of which the black one is shown until the other has its colours, and the picture.
const FILL = `
        .org $f000
start:  ORCC #$50
        LDS #$3f00
        LDU #$2c00
black:  CLR ,U+ ; MAME begins with colours of its own
        CMPU #$2e00
        BNE black
        LDX #$8000
        LDU #0
some:   LDD ,X++
        STD ,U++
        CMPU #$20a0
        BNE some
        LDA #2
        STA $2b03
        BSR colour
        CLRA
row:    STA $2b02
        LDU #$2a00
dots:   LDY ,X++
        STY ,U++
        CMPU #$2aa0
        BNE dots
        CMPX #$ef00
        BLO near
        LDX #$8001
near:   INCA
        BNE row
        STA $2b01
        BSR blank
        LDA #1
        STA $2b03
        BSR colour
        BRA ready
colour: LDU #$2c00
pair:   LDD ,X++
        ANDA #MASK
        STD ,U++
        CMPU #$2e00
        BNE pair
        RTS
blank:  STA $2b01
until:  LDB $2b03
        EORB #IDLE
        BPL until
        RTS
`;

// Pictures: in each vertical blank another palette is shown or not (but not the second while the program changes it, which MAME shows only when another is chosen next), the picture turns on the board that can, and 12 sprites, 8 colours and 16 bytes of the picture change.
function pictureRun(seed: number, set: 'crossbow' | 'topsecex'): BoardRun {
  const r = random(seed);
  const maincpu = game(r, `MASK = $ff
IDLE = ${set === 'crossbow' ? 0x80 : 0}
${FILL}
ready:  BSR blank
        LDA ,X+
        ANDA #3
        CMPA #3
        BNE fits
        LDA #2
fits:   STA $2b03
        LDA ,X+
        CMPA #240
        BLO within
        LDA #7
within: STA $2ec1
        LDB ,X+
        ANDB #$1f
        LDU #$2000
        ABX
        LEAU B,U
        LEAU B,U
        LDY #24
moves:  LDD ,X++
        STD ,U++
        LEAY -1,Y
        BNE moves
        LDB ,X+
        CLRA
        ASLB
        ROLA
        ADDD #$2c00
        TFR D,U
        LDY #8
paints: LDD ,X++
        STD ,U++
        CMPU #$2e00
        BNE inside
        LDU #$2c00
inside: LEAY -1,Y
        BNE paints
        LDD ,X++
        STB $2b02
        ANDA #$7f
        LDU #$2a00
        LEAU A,U
        LDY #8
draws:  LDD ,X++
        STD ,U++
        LEAY -1,Y
        BNE draws
        CMPX #$e000
        BLO ready
        LDX #$8003
        BRA ready
${vectors('start', 'start')}`);
  return { name: `pictures of ${set} ${seed}`, set, storages: { maincpu, audiocpu: sounds(r, IDLE), samples: bytes(r, 0x20000) }, frames: 70, held: [] };
}

// The bus: at each vertical blank the program keeps how often, in eights, it went round its loop since the last; the controls and the registers; what it reads from a
// bank, writes there and reads again; and at an interrupt for a coin a mark.
function busRun(seed: number, set: string, frames: number): BoardRun {
  const r = random(seed);
  const keep = '        STA ,U+\n';
  const maincpu = game(r, `
        .org $f000
start:  ORCC #$50
        LDS #$3f00
        LDU #$3000
        LDX #$8000
        LDY #0
        STA $2b01
        ANDCC #$af
wait:   LEAY 1,Y
        BRA wait
irq:    LDA $2e20
        LDA #$c0
        STA ,U+
        STU 8,S
        RTI
firq:   TFR Y,D
        LSRA
        RORB
        LSRA
        RORB
        LSRA
        RORB
        STB ,U+
${[0x2b00, 0x2b03, 0x2e20, 0x2e60, 0x2e80, 0x2ea0, 0x2ec0, 0x2ec5, 0x2ec6, 0x2ec7, 0x2e00, 0x2e40, 0x2f00].map((a) => `        LDA ${a}\n${keep}`).join('')}
        LDA ,X+
        ANDA #$f6
        STA $2b03
        LDD ,X++
        ANDA #$3f
        ORA #$40
        TFR D,Y
        LDA ,Y
${keep}        LDA ,X+
        STA ,Y
        LDA ,Y
${keep}        LDA ,X+
        ORA #$f0
        ANDA #$f6
        STA $2b03
        LDD ,X++
        ANDA #$1f
        ORA #$60
        TFR D,Y
        LDA ,X+
        STA ,Y
        LDA ,Y
${keep}        LDB ,X+
        LDY #$2c00
        LEAY B,Y
        LDA ,X+
        STA $80,Y
        LDA $81,Y
${keep}        LDA ,X+
        STA $2b02
        LDA $2b02
${keep}        STA $2b01
        LDY #0
        RTI
${vectors('irq', 'firq')}`);
  // the light gun, the wheel and the button that MAME reads as one stay as they are
  const held = Array.from({ length: frames }, (_, k) => [0, 1].map((p) => (k === 0 ? 0 : r(65536) & (p === 0 ? (set === 'topsecex' ? 0x3fe0 : 0x3ff0) : 0x2000))));
  return { name: `the bus of ${set}`, set, storages: { maincpu, audiocpu: sounds(r, IDLE), samples: bytes(r, 0x20000) }, frames, held };
}

// Hits: at each the program keeps the beam's line, which interrupts wait, and where across it was. Two of the 256 colours ask for a hit
// of the sprites. Every eighth frame the program puts two sprites elsewhere, and keeps nothing in that frame and the next, in which MAME gives the
// hits of the frame before; in every other four frames only the gun hits, at its rest.
function hitRun(seed: number): BoardRun {
  const r = random(seed);
  const maincpu = game(r, `MASK = $7f
IDLE = $80
${FILL}
ready:  CLR $3e00
        LDA #3
        STA $2b03
        LDA $2c4a
        ORA #$80
        STA $2c4a
        LDA $2d6e
        ORA #$80
        STA $2d6e
        LDU #$3000
        STA $2b01
        LDA $2b01
        ANDCC #$bf
wait:   BRA wait
firq:   PSHS A,B
        LDA $2b03
        BITA #$80
        BEQ frame
        LDB $2b00
        STD ,U
        LDA $2b01
        STA 2,U
        LDA $3e00
        ANDA #6
        BEQ early
        LEAU 3,U
early:  PULS A,B
        RTI
frame:  STA $2b01
        LDA $3e00
        INCA
        STA $3e00
        ANDA #7
        BNE same
        LDD ,X++
        STD $2000
        LDD ,X++
        STD $2002
        LDD ,X++
        STD $2010
        LDD ,X++
        STD $2012
same:   LDA $3e00
        ANDA #4
        ORA #9
        STA $2b03
        CMPU #$3d00
        BLO enough
        LDU #$3000
enough: PULS A,B
        RTI
${vectors('start', 'firq')}`);
  return { name: 'hits', set: 'crossbow', storages: { maincpu, audiocpu: sounds(r, IDLE), samples: bytes(r, 0x20000) }, frames: 80, held: [] };
}

// The chip that Showdown's program checks: what 1800 reads of bank 0 give, of which many are of the two addresses and the one before them.
function checkRun(seed: number, set: 'showdown' | 'yukon'): BoardRun {
  const r = random(seed);
  const maincpu = game(r, `
        .org $f000
start:  LDS #$3f00
        LDX #$8000
        LDU #$3000
next:   LDY ,X++
        LDA ,Y
        STA ,U+
        CMPU #$3708
        BNE next
done:   BRA done
${vectors('start', 'start')}`);
  for (let i = 0; i < 3600; i += 2) {
    const a = 0x4000 + (r(8) === 0 ? 0x55 : r(6) === 0 ? 0xed : r(6) === 0 ? 0x1243 : r(0x4000));
    maincpu[i] = a >> 8;
    maincpu[i + 1] = a & 0xff;
  }
  return { name: `the chip of ${set}`, set, storages: { maincpu, audiocpu: sounds(r, IDLE), samples: bytes(r, 0x20000) }, frames: 6, held: [] };
}

// Both processors: the main one gives the other a command, waits until that has read it, and goes on; the sound board keeps each, and a mark for each vertical blank, 2048 to a round.
function meetingRun(seed: number): BoardRun {
  const r = random(seed);
  const maincpu = game(r, `
        .org $f000
start:  LDS #$3f00
        LDY #0
first:  LEAY 1,Y ; until the other has begun
        BNE first
        LDX #$8000
next:   LDA ,X+
        STA $2e00
        LDY #3400
turn:   LEAY -1,Y ; MAME gives the other the command only when it is that one's turn
        BNE turn
wait:   LDA $2ea0
        BITA #8
        BNE wait
        CMPX #$8060
        BNE next
done:   BRA done
${vectors('start', 'start')}`);
  const audiocpu = sounds(r, `
        .org $f000
start:  ORCC #$50
        LDS #$bf00
        LDX #$a000
        LDU #$a400
        STA $9800
        LDA $8800
        ANDCC #$af
wait:   BRA wait
firq:   LDA $8800
        STA ,X+
        RTI
irq:    LDA #$5a
        STA ,U+
        STU 8,S
        STA $9800
        RTI
${vectors('irq', 'firq')}`);
  return { name: 'both processors', set: 'crossbow', storages: { maincpu, audiocpu, samples: bytes(r, 0x20000) }, frames: 120, held: [] };
}

const RAMP = `
        .org $f000
start:  ORCC #$50
        LDS #$bf00
        LDX #$e000
`;

// The MC6844: channels with short blocks, whose registers the program reads while they play and after.
function blocksRun(seed: number): BoardRun {
  const r = random(seed);
  const audiocpu = sounds(r, `${RAMP}
        LDU #$a000
next:   LDA #0
        STA $8014
        LDY #$8000
block:  LDD ,X++
        STD ,Y++
        CLRA
        LDB ,X+
        ANDB #$1f
        STD ,Y++
        LDA ,X+
        STA $f,Y
        CMPY #$8010
        BNE block
        LDA ,X+
        STA $8015
        STA $8016
        LDA ,X+
        STA $8014
        LDB #3
again:  LDY #200
wait:   LEAY -1,Y
        BNE wait
        LDY #$8000
reads:  LDA ,Y+
        STA ,U+
        CMPY #$8017
        BNE reads
        DECB
        BNE again
        CMPU #$b900
        BLO next
done:   BRA done
${vectors('start', 'start')}`);
  return { name: 'blocks', set: 'crossbow', storages: { maincpu: game(r, IDLE), audiocpu, samples: bytes(r, 0x20000) }, frames: 40, held: [] };
}

// Speech: every 20 ms another channel begins another block, long before its last one ends, and all are as loud as other bytes say, always at the same place of a sample.
export function speechRun(seed: number, right?: true): BoardRun {
  const r = random(seed);
  const samples = new Uint8Array(0x20000);
  let bit = 0, left = 0;
  for (let i = 0; i < samples.length * 8; i++) { // runs of like bits, as speech has them
    if (left-- === 0) { bit ^= 1; left = r(r(12) === 0 ? 14 : 4); }
    samples[i >> 3] |= bit << (i & 7);
  }
  const block = (k: number): string => `
        LDA #${15 - (1 << k)}
        STA $8014
        LDA ,X+
        ANDA #$0f
        STA $${(0x9400 + k).toString(16)}
        LDD ,X++
        ANDA #$3f
        STD $${(0x8000 + 4 * k).toString(16)}
        LDD #$0400
        STD $${(0x8002 + 4 * k).toString(16)}
        LDA #15
        STA $8014
${Array.from({ length: 8 }, (_, i) => `        LDA ,X+\n        STA $${(0x8400 + i).toString(16)}\n        NOP\nk${k}${i}:    BRN k${k}${i}\n`).join('')}        LDY #WAIT
wait${k}:  LEAY -1,Y
        BNE wait${k}
`;
  const audiocpu = sounds(r, `WAIT = 1980
${RAMP}
next:
${[0, 1, 2, 3].map(block).join('')}
        JMP next
${vectors('start', 'start')}`);
  return { name: `speech, ${right ? 'right' : 'left'}`, set: 'crossbow', storages: { maincpu: game(r, IDLE), audiocpu, samples }, frames: 60, held: [], sound: { rate: 50700, samples: 46000, skip: 1300, ...(right ? { right } : {}) } };
}

export const EXIDY_440: BoardCheck = {
  id: 'exidy-440-mame',
  machine: 'exidy-440',
  files: ['exidy-440/exidy-440', 'exidy-440/sound', 'm6809/m6809', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: BOARDS.find((b) => b.machine === 'exidy-440')!.ports,
  frameTicks: () => 260 * 104,
  memory: () => [{ storage: 'board.ram', at: 0x3000, bytes: 1, cpu: ':maincpu', from: 0x3000, to: 0x3dff }, { storage: 'board.sounds.ram', bytes: 1, cpu: ':440audio:audiocpu', from: 0xa000, to: 0xbdff }],
  // After its first 20 ms, in which MAME gives samples twice, its samples are the ones that the board has one sample earlier; the greatest is one that it has cut off.
  sound: (_, right) => ({ first: -1, strobe: 'board.strobe', signals: [right ? 'right' : 'left'], mix: ([v]) => (v === 32767 ? v : Math.trunc(Math.fround(Math.fround(v / 32768) * 32767))) }),
  runs: () => [pictureRun(801, 'crossbow'), pictureRun(802, 'topsecex'), busRun(803, 'crossbow', 60), busRun(804, 'topsecex', 60), busRun(805, 'claypign', 60), busRun(806, 'whodunit', 60),
    hitRun(808), checkRun(809, 'showdown'), checkRun(810, 'yukon'), meetingRun(811), blocksRun(812), speechRun(813), speechRun(814, true)],
  seen: [
    { pictures: '53154c0fb05999f3c8d020bdf5c19ce04c1d896293f1197c2fb6eb916c9e1952', memory: '5309e677c79cffae49a65728c61b436d3cdc2a2bab4c81bf0038415f74a56880' },
    { pictures: '5c3a9b53657fe88bfa47d94e29919ec27d87303c4ca19804e74e3a68eac717a5', memory: '5309e677c79cffae49a65728c61b436d3cdc2a2bab4c81bf0038415f74a56880' },
    { pictures: '28380975da5bff59b155d195da0b1ef2115bb61c3f1a96a50d0a23d5b277c1cc', memory: '43f599cddd5be2181b5a55dca5bd171453f4a9edc0dad424099c4bcc243f2156' },
    { pictures: '8439732cfb0d5c3f226bf10446fdb5c353899c4be3b5cb448389b6012d1ba6ea', memory: 'f1e4641753d824e816c395d65d9658a4d0f3a923f7929bcbbf9f55b064b759a3' },
    { pictures: '28380975da5bff59b155d195da0b1ef2115bb61c3f1a96a50d0a23d5b277c1cc', memory: 'ba877bb5c50a6a69beb6cf35dee62787c54191b287555488dbb7cec833ed00e7' },
    { pictures: '28380975da5bff59b155d195da0b1ef2115bb61c3f1a96a50d0a23d5b277c1cc', memory: '0970d1267872b753decd5a69d2b4091f17acd959656169d29cb09fb9320bfc2d' },
    { pictures: '26ce373c9b87e743fab3c45920269ff6742cbae2e1c3f7412d89e9afce9022cc', memory: 'ae163a5a0466bbda63a5f397b372773498007a7fa2fc629986c594dc936de1dd' },
    { pictures: 'b34860e0385c307a65c096dc0656048eecdf5d6896f6d8273faf330c06593cea', memory: 'e92f1154e35fedf2b3bf69d0681d948974c957ce7085dc59ba29412037bd3a83' },
    { pictures: 'b34860e0385c307a65c096dc0656048eecdf5d6896f6d8273faf330c06593cea', memory: '2f77adcb3c643385961db9270343c10afad9103dc5d87fa26f4ed08f0912c1be' },
    { pictures: 'f4c77051ab98f1ac6105bc3d3f284bbb9369ddaa6a64e8a333ebc1d1e2b9c76c', memory: '51bceba996313e8597da6bfd0dfa24d1e955318002d66552830fafd07c7a295b' },
    { pictures: '86e0b44db6903280534062590dc72b612ce43ff7aff5d7d1a160913971b6d994', memory: 'f49a4214d41e03f98e7ecdbf11f06ad876bc9111c5f1647b03829912e0723b8c' },
    { pictures: '28380975da5bff59b155d195da0b1ef2115bb61c3f1a96a50d0a23d5b277c1cc', memory: '5309e677c79cffae49a65728c61b436d3cdc2a2bab4c81bf0038415f74a56880', sound: '748593028419534bbf7fb2816d0dfa20d67ff632c3b8e4b6fe9623456de3e43b' },
    { pictures: '28380975da5bff59b155d195da0b1ef2115bb61c3f1a96a50d0a23d5b277c1cc', memory: '5309e677c79cffae49a65728c61b436d3cdc2a2bab4c81bf0038415f74a56880', sound: 'b1404874fd594bf2f5744204b5421df857c3937cfad65fdd4aba48759878f8ab' },
  ],
};

export const exidy440Mame = checkOf(EXIDY_440);
