// Williams' boards (machines/williams-6809) against MAME's own driver for them, as checks/mame-board.ts compares a board: programs of
// UGM's own for the MC6809E and the MC6808. The picture's program takes what it draws, and where, from random bytes in its ROM.

import { assemble6800 } from './asm6800.ts';
import { assemble6809 } from './asm6809.ts';
import { random } from './m68k-blanks.ts';
import { checkOf, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import type { GameSet, Sets } from '../web/sets.ts';

const isDefender = (set: GameSet): boolean => set.root.startsWith('williams_defender');
const boardOf = (set: GameSet): number => (isDefender(set) ? 0 : set.root === 'williams_speech' ? 6 : set.root === 'williams' ? 2 : Number(/BOARD = (\d)/.exec(set.root)![1]));

// The places of the board's things in the processor's addresses.
const placesOf = (set: GameSet) => (isDefender(set)
  ? { COLOURS: 0xc000, LINE: 0xc800, SERVICE: 0xcc00, CONTROLS: 0xcc04, KEPT: 0xc400, CONTROL: 0xd000, BLITTER: 0 }
  : { COLOURS: 0xc000, LINE: 0xcb00, SERVICE: 0xc80c, CONTROLS: 0xc804, KEPT: 0xcc00, CONTROL: 0xc900, BLITTER: 0xca00 });
const named = (set: GameSet): string => Object.entries(placesOf(set)).map(([k, v]) => `${k} = ${v}\n`).join('');

// The storage `maincpu`: `code` at its addresses, and random bytes elsewhere.
function game(set: GameSet, r: (below: number) => number, source: string): Uint8Array {
  const rom = Uint8Array.from({ length: 0x10000 }, () => r(256));
  const shift = isDefender(set) ? 0xd000 : 0;
  for (const [a, b] of assemble6809(named(set) + source)) rom[a - shift] = b;
  return rom;
}

function sounds(source: string): Uint8Array {
  const rom = new Uint8Array(0x10000);
  for (const [a, b] of assemble6800(source)) rom[a] = b;
  return rom;
}
const SILENT = sounds(`
        .org $f800
start:  BRA start
        .org $fff8
        .word start, start, start, start
`);

// The picture: black while the program fills the RAM and the blitter draws large rectangles; then in each vertical blank new
// colours, bytes anywhere in the RAM, and two small rectangles, from the RAM or the ROM. Everything but the size's limits is random.
function pictureRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const set = setOf(all, name);
  const blits = boardOf(set) >= 2;
  const blit = (wide: number, high: number): string => (blits ? `
        LDA ,X+
        ANDA #5
        STA CONTROL
        LDD ,X++
        ANDA #$7f
        STD BLITTER+2
        LDD ,X++
        ANDA #$7f
        STD BLITTER+4
        LDD ,X++
        ANDA #${wide}
        ANDB #${high}
        STD BLITTER+6
        LDD ,X++
        STB BLITTER+1
        STA BLITTER
        CLR CONTROL
` : '');
  const maincpu = game(set, random(seed), `
        .org $f800
start:  ORCC #$50
        CLR CONTROL
        LDU #COLOURS
black:  CLR ,U+
        CMPU #COLOURS+16
        BNE black
        LDY #$e000
        LDU #0
block:  TFR Y,X
fill:   LDD ,X++
        STD ,U++
        LDD ,X++
        STD ,U++
        TFR U,D
        ANDA #15
        TSTA
        BNE fill
        TSTB
        BNE fill
        LEAY 273,Y
        CMPU #$c000
        BNE block
        LDX #$e000
${blit(63, 63).repeat(16)}
frame:  LDA LINE
        BMI frame
blank:  LDA LINE
        CMPA #$f8
        BLO blank
        LDU #COLOURS
${'        LDD ,X++\n        STD ,U++\n'.repeat(8)}
${'        LDD ,X++\n        ANDA #$7f\n        TFR D,U\n        LDA ,X+\n        STA ,U\n'.repeat(4)}
${blit(15, 7).repeat(2)}
        CMPX #$ef00
        BHS again
        JMP frame
again:  LDX #$e003
        JMP frame
        .org $fff8
        .word start, start, start, start
`);
  return { name: `pictures, ${name}`, set: name, storages: { maincpu, soundcpu: SILENT }, frames, held: [] };
}

// The bus: at each of the second PIA's interrupts, of which one comes at line 240 and the others at the beam's bit 5, at either of its
// edges, the program keeps the beam's line and all that the PIA's registers give. In the first it reads the controls of either player,
// writes to the battery's RAM and reads it, reads the ROM at random places, and the RAM beneath it, and gives the sound board a number.
// The sound board's program keeps each number.
function busRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const set = setOf(all, name);
  const r = random(seed);
  const board = boardOf(set);
  const keep = '        STA ,U+\n';
  const maincpu = game(set, r, `
        .org $f000
start:  ORCC #$50
        CLR CONTROL
        LDS #$bf00
        LDX #200
later:  LEAX -1,X
        BNE later
        LDU #$0100
        STU <$10
        LDX #$e000
        STX <$12
        CLR SERVICE+1
        CLR SERVICE
        CLR SERVICE+3
        LDA #$ff
        STA SERVICE+2
        LDA #7
        STA SERVICE+1
        STA SERVICE+3
        LDA SERVICE
        LDA SERVICE+2
        CLR CONTROLS+1
        CLR CONTROLS
        CLR CONTROLS+3
        CLR CONTROLS+2
        LDA #4
        STA CONTROLS+1
        ANDCC #$ef
wait:   BRA wait
irq:    LDU <$10
        LDX <$12
        LDA LINE
${keep}        LDB SERVICE+1
        STB ,U+
        LDA SERVICE+3
${keep}        LDA SERVICE
${keep}        LDA SERVICE+2
${keep}        TSTB
        LBPL done
        LDA #$ff
        STA SERVICE+2
        LDA #$34
        STA CONTROLS+3
        LDA CONTROLS
${keep}        LDA CONTROLS+2
${keep}        LDA #$3c
        STA CONTROLS+3
        LDA CONTROLS
${keep}        LDA CONTROLS+2
${keep}        LDB ,X+
        CLRA
        ADDD #KEPT
        TFR D,Y
        LDA ,X+
        STA ,Y
        LDA ,Y
${keep}        LDD ,X++
${board === 0 ? `        ANDA #$0f
        ORA #$c0
        TFR D,Y
        LDA ,X+
        ANDA #7
        BNE bank
        LDA #1
bank:   STA CONTROL
        LDA ,Y
${keep}        CLR CONTROL
        LDD ,X++
        ANDA #$2f
        ORA #$d0
        TFR D,Y
` : `        ANDA #$7f
        TFR D,Y
        LDA ,X+
        STA ,Y
        LDA #1
        STA CONTROL
        LDA ,Y
${keep}        CLR CONTROL
        LDA ,Y
${keep}        LDD ,X++
        ANDA #$0f
        ORA #$d0
        TFR D,Y
${board === 6 ? '        LDA ,X+\n        STA ,Y\n' : ''}`}        LDA ,Y
${keep}        LDA ,X+
        ANDA #2
        ORA #5
        STA SERVICE+3
        LDA ,X+
        STA SERVICE+2
done:   STU <$10
        STX <$12
        RTI
        .org $fff8
        .word irq, start, start, start
`);
  const soundcpu = sounds(`
        .org $f800
start:  SEI
        LDS #$7f
        LDX #$10
        STX <0
        CLR $0401
        LDAA #$ff
        STAA $0400
        LDAA #$3c
        STAA $0401
        CLR $0403
        CLR $0402
        LDAA #$37
        STAA $0403
        LDAA $0402
        CLI
wait:   BRA wait
irq:    LDAA $0402
        STAA $0400
        LDX <0
        STAA 0,X
        INX
        CPX #$60
        BNE more
        LDX #$10
more:   STX <0
        INC $0002
        RTI
        .org $fff8
        .word irq, start, start, start
`);
  const held = Array.from({ length: frames }, (_, k) => [0, 1].map(() => (k === 0 ? 0 : r(65536) & (board === 6 ? 0xfff0 : 0xffff)))); // MAME's stick is left in the middle
  return { name: `the bus, ${name}`, set: name, storages: { maincpu, soundcpu }, frames, held };
}

// The sound: the sound board's program writes, every 320 microseconds, a level to the converter, and to CA2 and CB2 the speech
// chip's bit and its clock.
function soundRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const set = setOf(all, name);
  const r = random(seed);
  const soundcpu = sounds(`
        .org $f800
start:  SEI
        CLR $0401
        LDAA #$ff
        STAA $0400
        LDAA #$3c
        STAA $0401
        STAA $0403
        LDX #$b000
next:   LDAA 0,X
        STAA $0400
        LDAA 1,X
        STAA $0401
        LDAA 2,X
        STAA $0403
        LDAB 3,X
        INX
        INX
        INX
        INX
wait:   DECB
        BNE wait
        BRA next
        .org $fff8
        .word start, start, start, start
`);
  const cycle = 4 / 3.579545; // microseconds
  let time = 0, bit = 0;
  for (let k = 0; k < 0x1000 - 8; k++) {
    if (r(12) === 0) bit ^= 1;
    const wait = Math.max(1, Math.round((320 * (k + 1) - time) / cycle / 6 - 55 / 6)); // a row takes 55 + 6 wait cycles
    time += (55 + 6 * wait) * cycle;
    soundcpu.set([r(256), 0x34 | (r(6) === 0 ? 1 - bit : bit) << 3, 0x34 | (k & 1) << 3, wait], 0xb000 + 4 * k);
  }
  const maincpu = game(set, r, '        .org $f000\nstart:  BRA start\n        .org $fff8\n        .word start, start, start, start\n');
  return { name: `the sound, ${name}`, set: name, storages: { maincpu, soundcpu }, frames, held: [], sound: { rate: 1000000, samples: Math.floor(frames * 0.0166 * 6250), every: 160, at: 100 } };
}

const PICTURES = ['defender', 'colony7', 'jin', 'stargate', 'robotron', 'joust', 'splat', 'bubbles', 'sinistar'];

export const WILLIAMS: BoardCheck = {
  id: 'williams-6809-mame',
  machine: 'williams-6809',
  files: ['williams-6809/williams-6809', 'm6809/m6809', 'm6800/m6800', 'mos6520/mos6520', 'hc55516/hc55516', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: [...['IN0', 'IN1', 'IN2'].map((tag) => ({ tag, bits: 8 })), ...['INP1', 'INP1A', 'INP2', 'INP2A'].map((tag) => ({ tag, bits: 4 }))],
  frameTicks: () => 260 * 64,
  memory: () => [{ storage: 'board.ram', bytes: 1, cpu: ':maincpu', from: 0, to: 0xbfff }, { storage: 'board.sound_ram', bytes: 1, cpu: ':soundcpu', from: 0, to: 0x5f }],
  sound: () => ({
    first: 1, each: 10, strobe: 'board.strobe', signals: ['board.sounds.pa_out', 'voice.level'],
    mix: ([d, v]) => Math.trunc(Math.fround(((d & 255) / 128 - 1) * 0.25 + Math.fround((v / 32768) * Math.fround(0.8))) * 32767),
  }),
  runs: (all) => [...PICTURES.map((name, k) => pictureRun(all, name, 51 + k, 90)), ...PICTURES.map((name, k) => busRun(all, name, 61 + k, 60)), soundRun(all, 'sinistar', 71, 40)],
  seen: [
    { pictures: '64c166d4ffd96ee4d05a703a6ca84e35e74ec316d6a8363713eece3d5c5c75e1', memory: '4352ade896e20588040e6397d434d63d3219566cba7ac73c464f9e0a275c221d' },
    { pictures: 'a97e17049cc9dcd15520a8efd5ee3765cd46e525a5f2bdc239ff492b95307092', memory: '6f6437484c91602924021efed0a82a4301f0c79cc4900fc4c11b85bdfbc25873' },
    { pictures: 'df5e8dd7e1864d712d5c4d81a400f3bf120e931587269085a2ddbc3451189e3a', memory: '142ddd6677d7f728bd59056d2d53b60afbc443d0fdfca26b4ebc1785fd2efcfb' },
    { pictures: '06389248becd318c86ac0a7c7ec5efe783b69b182e48eb253ae77468b2394cb9', memory: '4e3b6961c7826b22237e4ef2ec712da341710c3971311edd4a8340caab1da8d9' },
    { pictures: '4504b2f860dee9c4b495863dd8d094b1ffed24838b12e8d9062ca1836f3456c7', memory: '2febdfe18f8a1c37f02c2788d9adfc47f66e38d028b4c198c73c6c5f522bf467' },
    { pictures: '7cd69dfe76f44fd024b8f40b985e8fde2b086a2afcbd0183f2ef8ab8846bdf6c', memory: 'c11210bc25dc8a6f45fd3c7076b35ed9160ec1a4c61ea7036aefca57ea1ce04f' },
    { pictures: '3854709b79b3de6392b0369dc1aa8cc74966e4656480b9383bfa2f5a2ef579d1', memory: '24c4ed7d9e071dbbbe760499313bc450703bcd9c2004ab8dceb4e0a37517789a' },
    { pictures: '472188b9bd4bd1cdacde34a9f4540d166f39d2d588040768c6ea78982a64d531', memory: '144e457db42716465feabb278b41883907aa2a7cf742933b46a43f1c7ab61bda' },
    { pictures: 'd6f5ae2e4d236342b85f50361d54e516df1763a7b3bec0f079496f162bd25d76', memory: '855467d26160ce80fcf48891b0b94c4047f1c5db9d53577706e873475adf1390' },
    { pictures: 'b099a35b4a56e5829d290297a5e3bc1deef2b414b1abef9f7fbb9124e9b53f64', memory: 'fb44fbb7ee3ac62979969c69c41275f600c21ca416d6cb1b05753259dc41a482' },
    { pictures: 'b099a35b4a56e5829d290297a5e3bc1deef2b414b1abef9f7fbb9124e9b53f64', memory: '2ca68373de5076c44fe9011efebe01c3f786926ab61cb1a9073c34c8f2949b6b' },
    { pictures: 'e5940a1ade194b17a1a20855d42df773218548309dff52ee6230edf937d86326', memory: '056fb72ae290e42eb5cd9e78d41958377962e16dd57cf2eba012a6270737a4a3' },
    { pictures: 'b099a35b4a56e5829d290297a5e3bc1deef2b414b1abef9f7fbb9124e9b53f64', memory: 'e8d2c2e602a3991ca6327c8e1b9010e7cfd5b315947b1aae61a63e4a749e9988' },
    { pictures: 'b099a35b4a56e5829d290297a5e3bc1deef2b414b1abef9f7fbb9124e9b53f64', memory: 'e22dd215a8d28a95fa0b174e9805b3f986ed0b39254340002979e5926cd99b2d' },
    { pictures: 'b099a35b4a56e5829d290297a5e3bc1deef2b414b1abef9f7fbb9124e9b53f64', memory: '9644181309083c71151dfcf89017241c0a9c041f3355a9417ef2914bde72553d' },
    { pictures: 'b099a35b4a56e5829d290297a5e3bc1deef2b414b1abef9f7fbb9124e9b53f64', memory: '8da402c51a56e3f14e9abeb7b1b34f48058e2e41cfd6f151aedecaeca4cfc2ad' },
    { pictures: 'b099a35b4a56e5829d290297a5e3bc1deef2b414b1abef9f7fbb9124e9b53f64', memory: 'd4d30844459774e79f8ac05ab2d49fddacc3968d3f310b0032c2a51766deadbe' },
    { pictures: 'b099a35b4a56e5829d290297a5e3bc1deef2b414b1abef9f7fbb9124e9b53f64', memory: '401bfe28bba9d24817164b12a5fa4d57ebea217123b31487db1ce376b7428391' },
    { pictures: '4b8ea70829db7cae0c9715f255a85effe03c54e4930c8fdaa94ba4c91483ea98', memory: '583cdabc049064f1213f56fdff2953674323dacfca2d3a5121940b12ef2efdc9', sound: '868ee8cf33a74ec0de3af65618b06f9ba82fa2dda8d2033edc4461daaac0eb31' },
  ],
};

export const williamsMame = checkOf(WILLIAMS);
