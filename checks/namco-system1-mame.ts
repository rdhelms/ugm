// Namco System 1 (machines/namco-system1) against MAME's own driver for it, as checks/mame-board.ts compares a board: programs of UGM's
// own for its three MC6809Es and its HD63701, that take what they do from random bytes in the ROMs.

import { assemble6800 } from './asm6800.ts';
import { assemble6809 } from './asm6809.ts';
import { random } from './m68k-blanks.ts';
import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import type { GameSet, Sets } from '../web/sets.ts';

const param = (set: GameSet, name: string, otherwise = 0): number => Number(new RegExp(`\\b${name} = (\\d+)`).exec(set.root)?.[1] ?? otherwise);

type Random = (below: number) => number;
const bytes = (count: number, one: (i: number) => number): Uint8Array => Uint8Array.from({ length: count }, (_, i) => one(i));

// The game ROMs, each of whose 64 KiB blocks holds the same: at power-on either game processor runs the last of its eight pages.
function game(set: GameSet, block: Uint8Array): Uint8Array {
  const rom = new Uint8Array(extent(set, 'maincpu'));
  for (let at = 0; at < rom.length; at += block.length) rom.set(block, at);
  return rom;
}
function put(rom: Uint8Array, code: Map<number, number>, from: number, to: number): void {
  for (const [a, b] of code) rom[a - from + to] = b;
}

// Bytes in groups of `group`: each group nothing, all one byte, or random.
function patterns(r: Random, count: number, group: number, nothing: number): Uint8Array {
  const out = new Uint8Array(count).fill(nothing);
  for (let i = 0; i < count; i += group) {
    const how = r(8), one = r(256);
    if (how >= 3) for (let k = 0; k < group; k++) out[i + k] = how < 5 ? one : r(256);
  }
  return out;
}

// The picture. The program gives the colours and the tiles random bytes. Then come STATES records of its ROM. For each, the program makes the picture black in a vertical
// blank and writes all sprites, a few colours and a few tiles in the frame after it; and in each of the next two blanks it writes where the layers and the sprites'
// origin are, and what is shown. So the sprites are copied while the picture is black (machines/namco-system1/namco-system1.ugm says why).
const STATES = 21; // three in each of the seven pages of 8 KiB before the program's
const RECORD = 6 + 128 + 128 + 2048 + 2 * 44;
function pictureRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const set = setOf(all, name);
  const r = random(seed);
  const block = bytes(0x10000, () => r(256));
  for (let n = 0; n < STATES; n++) {
    const at = 0x2000 * Math.floor(n / 3) + RECORD * (n % 3);
    block.set([0x70 + r(4), 0x78 + r(4), 0x20 + 8 * r(3) + r(7), r(128) * 2, 0x20 + r(31), r(128) * 2], at);
    const sprites = at + 6 + 256;
    for (let i = 0; i < 2048; i += 16) if (r(8) === 0) block[sprites + i + 6] = 0xfe | r(2); // a shadow
    for (const next of [sprites + 2048, sprites + 2048 + 44]) {
      const [left, right, top, bottom] = r(3) === 0 ? [r(300), 200 + r(300), r(200), 60 + r(240)] : [r(80), 360 + r(60), r(20), 238 + r(30)];
      block.set([left >> 8, left, right >> 8, right, top >> 8, top, bottom >> 8, bottom], next);
      for (let k = 0; k < 6; k++) block[next + 8 + 0x10 + k] = (r(256) & 0xf7) | (r(5) === 0 ? 8 : 0);
    }
  }
  const copy = (bytes: number): string => '        LDD ,X++\n        STD ,U++\n'.repeat(bytes / 2);
  put(block, assemble6809(`
        .org $e000
start:  ORCC #$50
        LDS #$1f00
        CLR <2
        LDA #3
        STA $e600
        LDD #$0180
        STA $e400
        STB $e401
        LDA #$7e        ; MAME leaves the layers' registers as its own memory happens to be, and passes over a write of what is there:
        LBSR to         ; two different values, so that one is a change
        LDX #$3000
twice:  CLR ,X
        INC ,X+
        CMPX #$3020
        BNE twice
        LDA #$70
colour: LBSR to
        LBSR page
        LDY #$180
colours:
${copy(16)}        LEAY -1,Y
        BNE colours
        LDA <0
        INCA
        CMPA #$74
        BNE colour
        LBSR page
        LDA #$78
tiles:  LBSR to
        LDY #$200
tile:
${copy(16)}        CMPX #$8000
        BLO inside
        LBSR page
inside: LEAY -1,Y
        BNE tile
        LDA <0
        INCA
        CMPA #$7c
        BNE tiles
        CLR <2
turn:   LBSR page
        LDY #3
state:  LBSR blank
        LDA #$70
        LBSR to
        LDD #0
        STD $3802
        LDA ,X+
        LBSR to
        LDA ,X+
        STA <1
        LDU ,X++
        LDD ,X++
        STD <4
${copy(128)}        LDA <1
        LBSR to
        LDU <4
${copy(128)}        LDA #$7e
        LBSR to
        LDU #$2800
        LDA #64
        STA <3
sprite:
${copy(32)}        DEC <3
        BNE sprite
        LBSR blank
        LBSR place
        LBSR blank
        LBSR place
        LEAY -1,Y
        LBNE state
        LDA <2
        CMPA #7
        LBNE turn
        CLR <2
        LBRA turn
place:  LDA #$70
        LBSR to
        LDU #$3800
${copy(8)}        LDA #$7e
        LBSR to
        LDU #$3000
${copy(32)}        LDU #$2ff4
${copy(4)}        RTS
blank:  CWAI #$ef
        RTS
page:   LDA <2          ; shows the ROM's next page
        INC <2
        ORA #$f8
        STA $e601
        LDX #$6000
        RTS
to:     STA <0          ; shows page 100 + A of all that the processor reaches
        LDB #1
        STB $e200
        STA $e201
        LDU #$2000
        RTS
irq:    STA $f600
        RTI
        .org $fff8
        .word irq, start, start, start
`), 0, 0);
  const rom = (storage: string, group: number, nothing: number): [string, Uint8Array] => [storage, patterns(r, extent(set, storage), group, nothing)];
  return {
    name: `pictures, ${name}`, set: name, frames, held: [],
    storages: { maincpu: game(set, block), ...Object.fromEntries([rom('mask', 8, 0), rom('tiles', 64, 0), rom('sprites', 8, 255)]) },
  };
}

// The bus. One after the other, in each frame, the first game processor, the second, the sound processor and the HD63701 follow a list in their ROMs of writes and reads
// at random addresses, after which each keeps all that it has read, and gives the turn to the next: the first by the second's FIRQ, the others by a byte of the shared
// memory. A game processor first chooses what the window shows that it goes through. Each counts its interrupts of the vertical blank, and the sound processor those of
// the YM2151's timer. In one frame the first processor resets the other three. The controls change with every frame.
const TURNS = 60; // the lists' length in frames
const EACH = 48; // a game processor's, a frame
function busRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const set = setOf(all, name);
  const r = random(seed);
  const [key, noise] = [param(set, 'KEY'), param(set, 'NOISE', 8)];
  // For a processor whose own RAM is page `own`: the register's address, the page, the address, a byte, and 80h to write it.
  const step = (): number[] => {
    const window = [0, 1, 4, 5, 6][r(5)];
    const page = [() => 0x170 + r(4), () => 0x178 + r(4), () => 0x17c, () => 0x17c, () => 0x17e, () => 0x17f, () => 0x17f, () => 0x182 + r(2), () => 0x200 + r(0x200), () => r(0x400)][r(10)]();
    let at = r(0x2000), writes = r(2);
    if (page === 0x17c && r(4) > 0) at = r(key === 3 ? 0x80 : 6);
    if (page === 0x17c && key === 3 && ((at >> 4) & 7) === noise) at ^= 0x10;
    if (page >= 0x170 && page < 0x174 && (at & 0x1800) === 0x1800) at |= 4; // the picture stays black
    if (page === 0x17f && (at & 0x17f0) === 0x17f0) at ^= 0x100; // whose turn it is
    if (page === 0x180 || page === 0x181) writes = 0;
    const register = 0xe000 + 0x200 * window + 2 * r(256);
    return [register >> 8, register, (r(64) << 2) | (page >> 8), page, (0x2000 * window + at) >> 8, at, r(256), writes << 7];
  };
  const block = bytes(0x10000, () => r(256));
  for (const at of [0, 0x6000]) for (let i = 0; i < TURNS * EACH; i++) block.set(step(), at + 8 * i);
  // What both do: the list goes on at <0, from page <2 of the ROM on, and what is kept at <4.
  const list = `
steps:  LDA <2
        STA $e601
        LDX <0
        LDU <4
        LDB #${EACH}
        STB <3
next:   LDY ,X++
        LDD ,X++
        STA ,Y+
        STB ,Y
        LDY ,X++
        LDD ,X++
        TSTB
        BPL read
        STA ,Y
read:   LDA ,Y
        STA ,U+
        CMPX #$8000
        BNE on
        LDX #$6000
        INC <2
        LDA <2
        STA $e601
on:     DEC <3
        BNE next
        STX <0
        STU <4
        RTS
`;
  const begin = (own: number, first: number): string => `
start:  ORCC #$50
        LDD #$01${own.toString(16)}
        STA $e400
        STB $e401
        LDA #$03
        STA $e600
        LDA #$40
        TFR A,DP
        LDS #$4100
        LDD <0
        BNE again
        LDD #$6000
        STD <0
        LDA #${first}
        STA <2
        LDD #$4200
        STD <4
again:
`;
  put(block, assemble6809(`
        .org $e000
${begin(0x80, 0xf8)}
        LDD #$017e
        STA $e000
        STB $e001
        LDX #$1000      ; MAME leaves the layers' registers as its own memory happens to be
clear:  CLR ,X+
        CMPX #$1020
        BNE clear
        LDA #$fe
        STA $fc37
        LDA #$71
        STA $f000
wait:   CWAI #$ef
        BRA wait
irq:    STA $f7ff
        LBSR steps
        INC <6
        LDA <6
        CMPA #25
        BNE goes
        CLR $f0f0
        LDX #100
stops:  LEAX -1,X
        BNE stops
        LDA #1
        STA $f0f1
goes:   STA $fb00
        RTI
${list}
        .org $fff8
        .word irq, start, start, start
`), 0, 0);
  put(block, assemble6809(`
        .org $e000
${begin(0x81, 0xfb)}
wait:   CWAI #$af
        BRA wait
irq:    STA $f612
        INC <6
        RTI
firq:   STA $f834
        PSHS A,B,X,Y,U
        LBSR steps
        LDD #$0180
        STA $e200
        LDB #$7f
        STB $e201
        INC <7
        LDA <7
        STA $37f1
        PULS A,B,X,Y,U
        RTI
${list}
        .org $fff6
        .word firq, irq, start, start, start
`), 0x2000, 0);

  // The sound processor's list is of 6 bytes a step: the window to its ROM, the address, a byte, 80h to write it.
  const audiocpu = bytes(extent(set, 'audiocpu'), () => r(256));
  for (let i = 0; i < TURNS * 16; i++) {
    const [at, writes] = [[() => r(0x4000), 0], [() => 0x5000 + r(0x400), r(2)], [() => 0x7000 + r(0x7f0), r(2)], [() => 0x8000 + r(0x1000), r(2)], [() => 0xc000 + r(0x4000), 0]].map(([f, w]) => [(f as () => number)(), w as number])[r(5)];
    audiocpu.set([0xc0, r(2), r(256), at >> 8, at, r(256), writes << 7, 0], 8 * i);
  }
  put(audiocpu, assemble6809(`
        .org $e000
start:  ORCC #$50
        LDS #$9fff
        LDX #timer
write:  LDD ,X++
        STA $4000
        BSR rests
        STB $4001
        BSR rests
        CMPX #rests
        BNE write
        ANDCC #$af
wait:   LDA $77f1
        CMPA $9ef0
        BEQ wait
        STA $9ef0
        LDX $9ef2
        LDU $9ef4
        LDB #16
        STB $9ef1
next:   LDY $c000,X
        LDA $c002,X
        STA ,Y
        LDY $c003,X
        LDD $c005,X
        TSTB
        BPL read
        STA ,Y
read:   LDA ,Y
        STA $9000,U
        LEAU 1,U
        LEAX 8,X
        DEC $9ef1
        BNE next
        STX $9ef2
        STU $9ef4
        LDA $9ef0
        STA $77f2
        BRA wait
irq:    STA $e000
        INC $9ef6
        RTI
firq:   PSHS A,B
        INC $9ef7
        LDA #$14
        STA $4000
        BSR rests
        LDA #$15
        STA $4001
        PULS A,B
        RTI
timer:  .byte $10, $80, $11, 0, $14, $15
rests:  PSHS B
        LDB #30
rest:   DECB
        BNE rest
        PULS B
        RTS
        .org $fff6
        .word firq, irq, start, start, start
`), 0xc000, 0);

  // The HD63701's list is of 4 bytes a step: the address, a byte, 80h to write it.
  const mcu = bytes(4096, () => r(256));
  const samples = [0xf8, 0xf4, 0xec, 0xdc, 0xbc, 0x7c];
  for (let i = 0; i < TURNS * 12; i++) {
    const at = [() => 0x1400 + r(2), () => 0x1400 + r(2), () => 0x1000 + 2 * r(2), () => 2, () => 0xd800, () => 0xd800, () => 0x4000 + r(0x8000), () => 0x4000 + r(0x8000), () => 0xc000, () => 0xc000 + r(0x7f0), () => 0xc800 + r(0x400)][i % 12 === 2 ? 4 : r(11)]();
    const writes = at === 0xd800 ? 1 : at < 0xc000 ? 0 : r(2);
    mcu.set([at >> 8, at, at === 0xd800 ? samples[r(6)] | r(4) : at === 0xc000 && r(3) === 0 ? 0xa6 : r(256), writes << 7], 4 * i);
  }
  put(mcu, assemble6800(`
        .org $fc00
start:  SEI
        LDS #$ff
        CLI
wait:   LDAA $c7f2
        CMPA $cff0
        BEQ wait
        STAA $cff0
        LDAA #12
        STAA $cff1
next:   LDX $cff2
        LDAB #$f0
        STAB $80
        LDD $cff2
        ADDD #$f000
        STD <$80
        LDX <$80
        LDD 0,X
        STD <$82
        LDD 2,X
        LDX <$82
        TSTB
        BPL read
        STAA 0,X
read:   LDAB 0,X
        STAB <$84
        LDD $cff4
        ADDD #$cc00
        STD <$80
        LDX <$80
        LDAA <$84
        STAA 0,X
        LDD $cff4
        ADDD #1
        STD $cff4
        LDD $cff2
        ADDD #4
        STD $cff2
        DEC $cff1
        BNE next
        BRA wait
irq:    INC $cff6
        STAA $f000
        RTI
        .org $fff8
        .word irq, start, start, start
`), 0xf000, 0);
  const held = Array.from({ length: frames }, (_, k) => [0, 1, 2, 3].map(() => (k === 0 ? 0 : r(65536) & (param(set, 'CONTROLS') === 1 ? 0xfff0 : 0xffff)))); // MAME's dials are left as they are
  return { name: `the bus, ${name}`, set: name, frames, held, storages: { maincpu: game(set, block), audiocpu, mcu, voices: bytes(extent(set, 'voices'), () => r(256)) } };
}

// The sound. The first game processor only starts the others. The sound processor waits for the second vertical blank and then follows a list of writes, each for the middle of
// a sample, or the HD63701 does.
const STARTS = `
        .org $e000
start:  LDA #1
        STA $f000
wait:   BRA wait
        .org $fff8
        .word start, start, start, start
`;
const LEVEL = 0x80; // of the converters at rest: MAME's give their lowest until they get one
const mcuProgram = (volumes: number, after: string): Map<number, number> => assemble6800(`
        .org $f000
start:  SEI
        LDAA #${LEVEL}
        STAA $d000
        STAA $d400
        LDAA #$1d
        STAA <1
        LDAA #${volumes}
        STAA <3
        LDAA #$f8
        STAA $d800
${after}
        .org $fff8
        .word ${/^irq:/m.test(after) ? 'irq' : 'start'}, start, start, start
`);
function soundRun(all: Sets, what: string, name: string, frames: number, storages: Record<string, Uint8Array>, sound: BoardRun['sound'], volumes = 0, after = 'wait:   BRA wait'): BoardRun {
  const set = setOf(all, name);
  const block = new Uint8Array(0x10000), mcu = new Uint8Array(4096);
  put(block, assemble6809(STARTS), 0, 0);
  put(mcu, mcuProgram(volumes, after), 0xf000, 0);
  return { name: `${what}, ${name}`, set: name, frames, held: [], storages: { maincpu: game(set, block), mcu, ...storages }, sound };
}
// The sound processor's ROM: `row` is what it does for each row of its list, from X on; the list is in its second 16 KiB.
function player(set: GameSet, row: string, rows: number[][]): Uint8Array {
  const rom = new Uint8Array(extent(set, 'audiocpu'));
  put(rom, assemble6809(`
        .org $e000
start:  LDA #$10
        STA $c000
        LDS #$9fff
        LDX #2
frames: CWAI #$ef
        LEAX -1,X
        BNE frames
        ORCC #$50
        LDX #0
next:
${row}
        BRA next
irq:    STA $e000
        RTI
        .org $fff8
        .word irq, start, start, start
`), 0xc000, 0);
  rom.set(rows.flat(), 0x4000);
  return rom;
}
const ROWS = 0xff0;

function fmRun(all: Sets, name: string, seed: number, frames: number, right?: true): BoardRun {
  const r = random(seed);
  const cycles = (1536000 * 64) / 3579545; // of the sound processor in a sample
  let time = 2 * 25344 + 34; // about when the first row starts
  const rows: number[][] = [];
  const write = (at: number, value: number, samples = 1): void => {
    let n = 1; // a row takes 30 + 8 n cycles, and writes in its 18th
    const phase = (t: number): number => Math.abs((((t + 18) / cycles) % 1) - 0.5);
    while (30 + 8 * n < samples * cycles || phase(time + 30 + 8 * n) > 0.2) n++;
    rows.push([at, value, n >> 8, n & 0xff]);
    time += 30 + 8 * n;
  };
  for (let c = 0; c < 8; c++) {
    write(0x20 + c, 0x40 * (1 + r(3)) | r(64));
    write(0x28 + c, 0x30 + r(48)); write(0x30 + c, r(64) * 4); write(0x38 + c, r(8) * 16 + r(4));
    for (let s = c; s < 32; s += 8) {
      write(0x40 + s, r(128)); write(0x60 + s, r(48)); write(0x80 + s, 0x10 + r(16) + r(4) * 64);
      write(0xa0 + s, r(32)); write(0xc0 + s, r(256)); write(0xe0 + s, r(256));
    }
  }
  while (rows.length < ROWS) { write(0x08, r(8) | (r(16) << 3), 1 + r(60)); if (r(3) === 0) write(0x28 + r(8), 0x30 + r(48), 1 + r(20)); }
  const audiocpu = player(setOf(all, name), `
        LDD ,X++
        STA $4000
        STB $4001
        LDY ,X++
wait:   LEAY -1,Y
        BNE wait`, rows);
  return soundRun(all, `the YM2151, ${right ? 'right' : 'left'}`, name, frames, { audiocpu }, { rate: 55930, samples: Math.floor(55930 * frames * 0.016), ...(right ? { right } : {}) });
}

function wavesRun(all: Sets, name: string, seed: number, frames: number, right?: true): BoardRun {
  const r = random(seed);
  const rows: number[][] = Array.from({ length: 256 }, (_, i) => [0x50, i, r(256), 1]);
  while (rows.length < ROWS) {
    const k = r(8);
    rows.push([0x51, 8 * r(8) + k, k === 0 ? r(16) : k === 1 ? r(16) * 16 + r(4) * r(2) : k === 4 ? r(16) + (r(6) === 0 ? 128 : 0) : r(256), 1 + r(80)]);
  }
  const audiocpu = player(setOf(all, name), `
        LDY ,X++        ; 32 cycles, and 8 for each of the last byte: 8 cycles are a sample
        LDD ,X++
        STA ,Y
        CLRA
        TFR D,Y
wait:   LEAY -1,Y
        BNE wait`, rows);
  return soundRun(all, `the wave sound, ${right ? 'right' : 'left'}`, name, frames, { audiocpu }, { rate: 192000, skip: 4, samples: Math.floor(192000 * frames * 0.016), ...(right ? { right } : {}) });
}

// The converters, whose levels change every third sample.
const levelsRun = (all: Sets, name: string, seed: number, volumes: number, frames: number): BoardRun => {
  const r = random(seed);
  const set = setOf(all, name);
  return soundRun(all, `the converters, volumes ${volumes}`, name, frames, { audiocpu: player(set, '', []), voices: bytes(extent(set, 'voices'), () => r(256)) }, { of: 'converters', rate: 192000, skip: 4, samples: Math.floor(192000 * frames * 0.016) }, volumes, `
        LDS #$ff
        LDAA #2
        STAA $80
        CLI
wait:   BRA wait
irq:    STAA $f000
        DEC $0080
        BEQ plays
        RTI
plays:  LDX #$4000
play:   LDAA 0,X
        STAA $d000
        LDAA 1,X
        STAA $d400
        INX
        INX
        CPX #$bffe
        BNE play
        BRA plays`);
};

// The boards, each of whose key chips and whose controls differ, by one of their games.
const PICTURES = ['shadowld', 'dspirit', 'pacmania', 'pistoldm'];
const BUSES = ['shadowld', 'quester', 'berabohm', 'faceoff', 'dspirit', 'galaga88', 'splatter', 'rompers', 'blastoff', 'ws89', 'tankfrce4', 'dangseed', 'pistoldm', 'ws90', 'soukobdx'];

export const NAMCO_SYSTEM1: BoardCheck = {
  id: 'namco-system1-mame',
  machine: 'namco-system1',
  files: ['namco-system1/namco-system1', 'namco-c30/namco-c30', 'm6809/m6809', 'm6800/m6800', 'm6800/m6803', 'ym2151/ym2151', 'ym3812/ym3812', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: [...['CONTROL0', 'CONTROL1', 'COIN', 'DIPSW'].map((tag) => ({ tag, bits: 8 })), { tag: 'IN0', or: ['PADDLE0'], bits: 8 }, { tag: 'IN1', or: ['PADDLE1'], bits: 8 }, ...['IN2', 'IN3'].map((tag) => ({ tag, bits: 8 }))],
  frameTicks: () => 264 * 384,
  memory: () => [
    { storage: 'ram', bytes: 1, cpu: ':maincpu', from: 0x4000, to: 0x5fff }, { storage: 'ram', at: 0x2000, bytes: 1, cpu: ':subcpu', from: 0x4000, to: 0x5fff }, { storage: 'shared', bytes: 1, cpu: ':audiocpu', from: 0x7000, to: 0x77ff },
    { storage: 'sound_ram', bytes: 1, cpu: ':audiocpu', from: 0x8000, to: 0x9eff }, { storage: 'kept', bytes: 1, cpu: ':mcu', from: 0xc800, to: 0xcfff },
  ],
  runs: (all) => [
    ...PICTURES.map((name, k) => pictureRun(all, name, 11 + k, 100)), ...BUSES.map((name, k) => busRun(all, name, 21 + k, 60)),
    fmRun(all, 'dspirit', 41, 30), fmRun(all, 'dspirit', 42, 30, true), wavesRun(all, 'dspirit', 43, 30), wavesRun(all, 'dspirit', 44, 30, true), levelsRun(all, 'dspirit', 45, 0x11, 17), levelsRun(all, 'dspirit', 46, 0x0c, 17),
  ],
  sound: (rate, right, set, of) => (of ? { first: 0, strobe: 'waves.step', signals: ['samples'], mix: ([v]) => Math.trunc((v / 32768) * 32767) }
    : rate < 100000
    ? { first: 1, strobe: 'ym.step', signals: [right ? 'ym.right' : 'ym.left'], mix: ([v]) => Math.trunc((v / 65536) * 32767) }
    : { first: 1, strobe: 'waves.step', signals: [right ? 'waves.right' : 'waves.left'], mix: ([v]) => Math.trunc((v / 65536) * 32767) }),
  seen: [
    { pictures: 'af50fe8479a0df0c65cac180f524b966e1561f2e56e6bc9978c170d9eb71fa86', memory: 'b5451d4e2514cabf2bbea05457f62d8862c2dd24862f3967f06b694416b8b4ce' },
    { pictures: 'e92712cc2eef4b9b301669a16840a440c6a2bd8d161b727aca5147fdfeee1044', memory: '54e982e620222c1390e6912933e839a97ca75425c3e11d6547a19e80a0787ec6' },
    { pictures: 'e9bc40dc81dab88644905a29294ce67dacbf26a2e2857d309b9a4582ec4cac42', memory: '725d8f938941b1af0870bbd90d2524f485b36e314b659d4865491446947533e4' },
    { pictures: '6da6070cb3df77795c5691fcf8b1bab78f7d75bf5fe147eb3717f7d0d202f53e', memory: '1ff03cb568138ccc769124a5a65132b2a2cfdc0dd53f8e383f71c6e13545b513' },
    { pictures: 'ee8eb0720bd43b3de9f3a8e92bede1ebe97aa2a0c96dc6f504df93d2b51056a5', memory: 'c3f5f6a42f36a314a1c38a8570f0eab624437d2ba4eadc864d7d4536da1f1bf1' },
    { pictures: 'ee8eb0720bd43b3de9f3a8e92bede1ebe97aa2a0c96dc6f504df93d2b51056a5', memory: 'a90ecdc2edb82f6bbb616f4bc1fde8566b7dc5c7af1a4b2c44cffa228708cda9' },
    { pictures: 'ee8eb0720bd43b3de9f3a8e92bede1ebe97aa2a0c96dc6f504df93d2b51056a5', memory: '92439cab1bd238fce5dc8c9be7d223d7821749d8698c95d81e165cd7d3af61ae' },
    { pictures: 'ee8eb0720bd43b3de9f3a8e92bede1ebe97aa2a0c96dc6f504df93d2b51056a5', memory: '3409ff16f00a322bb7500288e50166dbe524fb07331f1fcbeafd923d4933c4f0' },
    { pictures: 'ee8eb0720bd43b3de9f3a8e92bede1ebe97aa2a0c96dc6f504df93d2b51056a5', memory: 'ebebc2176a73459857c0fe2f5f94ff048e15e1595f8376b268e4e92625db4f95' },
    { pictures: 'ee8eb0720bd43b3de9f3a8e92bede1ebe97aa2a0c96dc6f504df93d2b51056a5', memory: '616a27eba95525fb4f376c4be482257276ad4e067a9021a0c584527f9b70ecc2' },
    { pictures: 'ee8eb0720bd43b3de9f3a8e92bede1ebe97aa2a0c96dc6f504df93d2b51056a5', memory: '1a17481145dd2a7384275ece62dbaf48e2498f213ac98efb0256a9f0cb773e32' },
    { pictures: 'ee8eb0720bd43b3de9f3a8e92bede1ebe97aa2a0c96dc6f504df93d2b51056a5', memory: 'f5ad25ef98e3dfd35e0918e6bfbd0c6a64724cceb6ba781dd270266e65dd61f2' },
    { pictures: 'ee8eb0720bd43b3de9f3a8e92bede1ebe97aa2a0c96dc6f504df93d2b51056a5', memory: '2492ffae13b5a94bf6c609a99d9808f6fd20c8fde3567cc99187d005f4cf758f' },
    { pictures: 'ee8eb0720bd43b3de9f3a8e92bede1ebe97aa2a0c96dc6f504df93d2b51056a5', memory: 'a87f41b00d746b6d5602f6163a585ebc696cd99c05d733e28311b9b7a17fc420' },
    { pictures: 'ee8eb0720bd43b3de9f3a8e92bede1ebe97aa2a0c96dc6f504df93d2b51056a5', memory: 'dc9d5e0d8ed52b9e834413ee017556985bd7e6ce265758f0610b6e28c0b44ee6' },
    { pictures: 'ee8eb0720bd43b3de9f3a8e92bede1ebe97aa2a0c96dc6f504df93d2b51056a5', memory: '9821784e97e41084c005f83b7b4a43e0ccc86f47ceef6b454e40f5681d493248' },
    { pictures: 'ee8eb0720bd43b3de9f3a8e92bede1ebe97aa2a0c96dc6f504df93d2b51056a5', memory: '76f7700b2f3997b5346f5f5b8aa00de9aeb52a71eb2bdee9ff3e273053b096c5' },
    { pictures: 'ee8eb0720bd43b3de9f3a8e92bede1ebe97aa2a0c96dc6f504df93d2b51056a5', memory: 'a2fafacac726adc33c644c50c89a32e1b35514fc244ac4dff525ed3dad3a550f' },
    { pictures: 'ee8eb0720bd43b3de9f3a8e92bede1ebe97aa2a0c96dc6f504df93d2b51056a5', memory: '47c5a4f24c58560bbf909be7832b8c3f03cf06a6cfd04c9878c610240f61625b' },
    { pictures: '447c3875ea603a963e831972727e9f0b1b99e924e728b6d2d82907f577f2cdbc', memory: '6f34b469d37e6b1628c86b506afaa9f934818ebf35a2ff05b5e5eeb405a57496', sound: '1c671f5c7de44e87ec920bf552fd6bfe78060be36825051406eded8cb4274194' },
    { pictures: '447c3875ea603a963e831972727e9f0b1b99e924e728b6d2d82907f577f2cdbc', memory: '6f34b469d37e6b1628c86b506afaa9f934818ebf35a2ff05b5e5eeb405a57496', sound: 'efc6ab4339c12b99296b293592b42794b93c87e97fe7708fbea0d8895a1a4556' },
    { pictures: '447c3875ea603a963e831972727e9f0b1b99e924e728b6d2d82907f577f2cdbc', memory: '6f34b469d37e6b1628c86b506afaa9f934818ebf35a2ff05b5e5eeb405a57496', sound: '6ff22eecef0c1b479c22d1b4acfe80668c9e7238a88f6f2bb41c089244c4f4f8' },
    { pictures: '447c3875ea603a963e831972727e9f0b1b99e924e728b6d2d82907f577f2cdbc', memory: '6f34b469d37e6b1628c86b506afaa9f934818ebf35a2ff05b5e5eeb405a57496', sound: '37be6241f23e3fe1b3022bbbd31c56988ba3198ec779d7c1bca858c428e8e953' },
    { pictures: 'dd305a89009d1824a7f3c5216513b8772e1eb378ab3f365250dee208be300fd7', memory: '6f34b469d37e6b1628c86b506afaa9f934818ebf35a2ff05b5e5eeb405a57496', sound: '48c0c1099d21dd55a19a5f9c144174b3da7ff32dd7b88977e09fc281e17fe907' },
    { pictures: 'dd305a89009d1824a7f3c5216513b8772e1eb378ab3f365250dee208be300fd7', memory: '6f34b469d37e6b1628c86b506afaa9f934818ebf35a2ff05b5e5eeb405a57496', sound: '520899dfa486e630675aaa3f2ca0df8fb227729ccfcb540b454a35ab5b6ba4a0' },
  ],
};

export const namcoSystem1Mame = checkOf(NAMCO_SYSTEM1);
