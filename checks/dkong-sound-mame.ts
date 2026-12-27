// The sounds of Donkey Kong's boards (dkong_sound and dkongjr_sound of machines/dkong-board) against MAME's, as checks/heard-mame.ts compares sounds. The Z80 gives the sound signals over and over, and the sound
// processor gives its converter nothing or a sawtooth.

import { DKONG } from './dkong-mame.ts';
import { assemble8048 } from './asm8048.ts';
import { assembleZ80 } from './z80asm.ts';
import { heardCheckOf, type Heard, type HeardBoard } from './heard-mame.ts';
import type { BoardRun } from './mame-board.ts';

const FRAMES = 124;

// Each sound: the writes that make it, over and over, each [address, value, the ms until the next], and the sawtooth: how many times 5 machine cycles a step takes, and how often it changes whether it fades (0: it never does).
type Saw = { step: number; turns: number };
const JUNIOR = 'dkongjr';
const SOUNDS: [name: string, set: string, writes: [at: number, value: number, ms: number][], saw?: Saw][] = [
  ['steps', 'dkong', [[0x7d00, 1, 50], [0x7d00, 0, 150]]],
  ['a step held', 'dkong', [[0x7d00, 1, 100]]],
  ['jumps', 'dkong', [[0x7d01, 1, 50], [0x7d01, 0, 550]]],
  ['stomps', 'dkong', [[0x7d02, 1, 50], [0x7d02, 0, 350]]],
  ['a low sawtooth', 'dkong', [], { step: 10, turns: 0 }],
  ['a high sawtooth', 'dkong', [], { step: 2, turns: 0 }],
  ['a sawtooth that fades', 'dkong', [], { step: 4, turns: 60 }],
  ['steps, Junior', JUNIOR, [[0x7d00, 1, 20], [0x7d00, 0, 180]]],
  ['steps of the other kind, Junior', JUNIOR, [[0x7d07, 1, 1], [0x7d00, 1, 20], [0x7d00, 0, 180]]],
  ['jumps, Junior', JUNIOR, [[0x7d01, 1, 50], [0x7d01, 0, 550]]],
  ['climbing, Junior', JUNIOR, [[0x7d02, 1, 50], [0x7d02, 0, 350]]],
  ['a fall, Junior', JUNIOR, [[0x7d81, 1, 600], [0x7d81, 0, 200]]],
  ['a low sawtooth, Junior', JUNIOR, [], { step: 10, turns: 0 }],
  ['a sawtooth that fades, Junior', JUNIOR, [], { step: 4, turns: 60 }],
];

function soundRun([name, set, writes, saw]: (typeof SOUNDS)[number]): BoardRun {
  const main = assembleZ80(new Map([['p.asm', `
        org 0
        di
again   ld a, (0x7d00)
${writes.map(([at, value, ms], k) => `        ld a, ${value}
        ld (${at}), a
        ld de, ${ms}
wait${k}   ld b, 236
part${k}   djnz part${k}
        dec de
        ld a, d
        or e
        jr nz, wait${k}
`).join('')}        jr again
`]]), 'p.asm').memory;
  const sound = assemble8048(saw ? `
        MOV A, #$ff
        OUTL P2, A
        MOV R5, #0
turn:   MOV R4, #${saw.turns}
wave:   MOV R3, #32
step:   MOV A, R5
        ADD A, #8
        MOV R5, A
        OUTL P1, A
        MOV R2, #${saw.step}
hold:   NOP
        NOP
        NOP
        DJNZ R2, hold
        DJNZ R3, step
${saw.turns ? `        DJNZ R4, wave
        IN A, P2
        XRL A, #$80
        ORL A, #$7f
        OUTL P2, A
        JMP turn
` : '        JMP wave\n'}` : `
        CLR A
        OUTL P1, A
here:   JMP here
`, 0x800);
  const soundcpu = new Uint8Array(0x2000);
  for (const at of [0, 0x800]) soundcpu.set(sound, at);
  return { name, set, storages: { maincpu: main.slice(0, 0x4000), soundcpu }, frames: FRAMES, held: [], sound: { rate: 48000, samples: 96000 } };
}

const HEARD: Heard[] = [
  [0.11395, 0.0325], [0.10392, 0.0228], [0.11192, 0.0286], [0.21173, 0.0189], [0.51151, 0.0348], [0.24606, 0.0787], [0.29366, 0.0562],
  [0.03908, 0.2561], [0.05693, 0.065], [0.06621, 0.1073], [0.11563, 0.0481], [0.0573, 0.1082], [0.11784, 0.0591], [0.09235, 0.082],
];

export const DKONG_SOUND: HeardBoard = {
  ...DKONG, id: 'dkong-sound-mame', seen: [], volt: 32767, heard: HEARD,
  sound: () => ({ first: 0, strobe: 'step', signals: ['sound'], mix: ([level]) => level }),
  runs: () => SOUNDS.map(soundRun),
};

export const dkongSoundMame = heardCheckOf(DKONG_SOUND);
