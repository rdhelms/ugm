// Exidy's board of Victory (machines/victory) against MAME's own driver for it, as checks/mame-board.ts compares a board: programs of UGM's own for the Z80 and the
// sound board's 6502, whose pictures, drawings and speech come from random bytes in their ROMs.

import { assemble } from '../test/asm6502.ts';
import { BOARDS } from './arcade-boards.ts';
import { assembleZ80 } from './z80asm.ts';
import { random } from './m68k-blanks.ts';
import { checkOf, type BoardCheck, type BoardRun } from './mame-board.ts';

type Random = (below: number) => number;
const TABLE = 0x1000;

// The Z80's program: `source`, whose IRQ goes to `irq`, and `table` after it.
function game(r: Random, source: string, table: ArrayLike<number> = []): Uint8Array {
  const rom = Uint8Array.from({ length: 0xc000 }, () => r(256));
  rom.set(assembleZ80(new Map([['p.asm', `
        org 0
        di
        im 1
        ld sp, 0xeff0
        jp begin
        org 0x38
        jp irq
        org 0x100
${source}
`]]), 'p.asm').memory.slice(0, TABLE));
  if (table.length > 0xc000 - TABLE) throw new Error(`a table of ${table.length} bytes`);
  rom.set(Uint8Array.from(table), TABLE);
  return rom;
}
// The sound board's, with its table at C000.
function talks(r: Random, source: string, table: ArrayLike<number> = []): Uint8Array {
  const rom = Uint8Array.from({ length: 0x5000 }, (_, i) => (i < 0x1000 ? 0 : r(256)));
  rom.set(Uint8Array.from(table), 0x1000);
  for (const [a, b] of assemble(`        .org $f000\nstart:  SEI\n        LDX #$ff\n        TXS\n${source}\n        .org $fffa\n        .word start, start, irq\n`).bytes) rom[a - 0xb000] = b;
  return rom;
}
const SILENT = 'stop:   JMP stop\nirq:    RTI\n';

// Fills the characters and their pictures, and with the drawing machine's command 2 the memories from 2000 on, from the ROM at 4000 on.
const FILL = `
        ld hl, 0xc200       ; the colours, which MAME has as its host's memory happens to be
dark    ld (hl), 0
        inc l
        bit 6, l
        jr z, dark
        ld hl, 0x4000
        ld de, 0xc400
        ld bc, 0x1c00
        ldir
        xor a
        ld (0xc100), a
        ld a, 0x20
        ld (0xc101), a
        ld a, 0x72
        ld (0xc102), a
        ld bc, 0x2000
fill    ld a, (hl)
        ld (0xc103), a
        inc hl
        ld a, (hl)
        ld (0xc106), a
        inc hl
        ld a, (hl)
        ld (0xc107), a
        inc hl
        dec bc
        ld a, b
        or c
        jp nz, fill
`;
const frameIrq = (work: string): string => `
irq     push af
        ld a, (0xc004)
        and 0x20
        jr nz, other
        ld (0xc10b), a
${work}
        pop af
        ei
        ret
other   ld a, (0xc001)
        ld a, (0xc003)
        pop af
        ei
        ret
`;

// The picture: in each vertical blank up to 28 writes, from a table: colours, characters and their pictures, how far the background is moved, and commands for the drawing
// machine, of all kinds, for which the program waits until the one before is done. They take less time than the blank, as MAME draws the whole picture at its start.
function pictureRun(seed: number, frames = 80): BoardRun {
  const r = random(seed);
  const programs: number[] = []; // where each begins, as Y
  const store = Array.from({ length: 256 * 2 }, () => [0, 0, 0]); // of green, blue and red from 2000 on
  const command = (kind: number, last: boolean): number => (last ? 0 : 0x80) | (kind === 5 || r(3) ? r(8) << 4 : 0x70) | r(2) << 3 | kind;
  for (let at = 0; at < 200;) {
    programs.push(at);
    const steps = 1 + r(4);
    for (let i = 0; i < steps; i++) {
      const kind = [3, 3, 5, 7][r(4)];
      const [x, y] = [r(256), r(256)];
      const place = kind === 5 ? r(0x100) << 8 | 0x100 - 1 - r(60) : r(0x4000);
      store[2 * at] = [command(kind, i === steps - 1), place >> 8, place & 255];
      store[2 * at + 1] = [(6 + r(2)) << 5 | 16 + r(16), y, x];
      at++;
    }
  }
  const table: number[] = [];
  const list: [number, number][] = [];
  const put = (a: number, v: number): void => { list.push([a, v]); };
  for (let k = 0; k < frames; k++) {
    list.length = 0;
    let states = 0;
    if (k === 0) for (let i = 0; i < 12; i++) put(0xc200 + 64 * 2 * r(2) + 8 * r(8) + 1 + r(7), r(256));
    while (list.length < 22) {
      const kind = states > 400 ? 9 : r(12);
      if (kind === 0) { // a sprite
        const size = (5 + r(3)) << 5 | r(32);
        states += 3 + (2 + 2 * (64 - 2 * (size & 31))) * (8 - (size >> 5));
        const from = r(0x4000);
        for (const [i, v] of [[2, command(3, r(2) === 0)], [0, from & 255], [1, from >> 8], [6, size], [5, r(256)], [4, r(256)]]) put(0xc100 + i, v);
      } else if (kind === 1 || kind === 2) { // a line
        const count = 1 + r(kind === 1 ? 256 : 40);
        states += 3 + 2 * count;
        for (const [i, v] of [[2, command(5, r(2) === 0)], [3, r(4) ? 0x80 : r(256)], [6, r(256) & r(256)], [7, r(256) & r(256)], [4, r(256)], [5, r(256)], [0, 256 - count], [1, r(256)]]) put(0xc100 + i, v);
      } else if (kind === 3) { // dots
        states += 4;
        for (const [i, v] of [[2, command(7, r(2) === 0)], [3, r(256)], [6, r(256)], [4, r(256)], [5, r(256)], [7, r(256)]]) put(0xc100 + i, v);
      } else if (kind === 4 || kind === 5) { // a program
        states += 4 + 4 * 150;
        for (const [i, v] of [[2, 4], [5, programs[r(programs.length)]]]) put(0xc100 + i, v);
      } else if (kind === 6) { // copies some of the memories to where no program is, as a further sprite
        const [from, size] = [r(0x4000), r(32)];
        states += 3 + 2 * (64 - 2 * size);
        for (const [i, v] of [[5, 224 + r(20)], [6, size], [0, from & 255], [1, from >> 8], [2, command(6, r(2) === 0)]]) put(0xc100 + i, v);
      } else if (kind < 9) put(0xc108 + r(2), r(256));
      else if (kind === 9) put(0xc200 + r(0x200), r(256));
      else put(0xc400 + r(0x1c00), r(256));
    }
    while (list.length < 30) put(0xc200 + r(0x200), r(256));
    table.push(...list.slice(0, 30).flatMap(([a, v]) => [a & 255, a >> 8, v]));
  }
  const maincpu = game(r, `
begin
${FILL}
        ld hl, ${TABLE}
        ld (0xc10b), a
        ei
wait    jr wait
${frameIrq(`
        push bc
        push de
        ld b, 30
one     ld e, (hl)
        inc hl
        ld d, (hl)
        inc hl
        ld a, d
        cp 0xc1
        jr nz, now
busy    ld a, (0xc004)
        rla
        jr c, busy
now     ld a, (hl)
        inc hl
        ld (de), a
        djnz one
        pop de
        pop bc
`)}`, table);
  store.forEach((bytes, i) => [bytes[0], bytes[2], bytes[1]].forEach((b, k) => { maincpu[0x4000 + 0x1c00 + 3 * i + k] = b; }));
  return { name: `the picture, ${seed}`, set: 'victory', storages: { maincpu, audiocpu: talks(r, SILENT) }, frames: frames + 20, held: [] };
}

// What the drawing machine draws onto: the program has it draw sprites, lines and dots, and after each keeps whether something was there, and where. All colours are black.
function drawingRun(seed: number): BoardRun {
  const r = random(seed);
  const table: number[] = [];
  const count = 1300;
  for (let i = 0; i < count; i++) {
    const kind = [3, 5, 7, 7][r(4)];
    const which = r(7) + 1;
    const command = (kind === 5 ? r(8) : which) << 4 | (r(5) ? 8 : 0) | kind;
    // command, G, R, B, X, Y, and I, low and high: written in this order, so that B, X, Y or the last starts it
    table.push(command, r(256) & r(256), kind === 3 ? 7 << 5 | r(32) : r(256) & r(256), r(256) & r(256), r(256), r(256), kind === 5 ? 200 + r(56) : r(256), kind === 5 ? r(256) : 0x20 + r(0x18));
  }
  const maincpu = game(r, `
begin
${FILL}
        ld hl, ${TABLE}
        ld ix, 0xe000
        ld bc, ${count}
one     push bc
        ld a, (hl)
        and 7
        ld e, a
        xor a               ; no command while the registers are written
        ld (0xc102), a
        push hl
        inc hl
        ld a, (hl)
        ld (0xc103), a
        inc hl
        ld a, (hl)
        ld (0xc106), a
        inc hl
        ld a, (hl)
        ld (0xc107), a
        inc hl
        ld a, (hl)
        ld (0xc104), a
        inc hl
        ld a, (hl)
        ld (0xc105), a
        inc hl
        ld a, (hl)
        ld (0xc100), a
        inc hl
        ld a, (hl)
        ld (0xc101), a
        pop hl
        ld a, (hl)
        ld (0xc102), a      ; and now the one that starts it once more
        push hl
        inc hl
        inc hl
        inc hl
        ld a, e
        cp 7
        jr nz, not7
        ld a, (hl)
        ld (0xc107), a
        jr busy
not7    inc hl
        cp 3
        jr nz, not3
        ld a, (hl)
        ld (0xc104), a
        jr busy
not3    inc hl
        inc hl
        inc hl
        ld a, (hl)
        ld (0xc101), a
busy    ld a, (0xc004)
        rla
        jr c, busy
        ld a, (0xc004)
        and 0x40
        ld (ix+0), a
        ld a, (0xc000)
        ld (ix+1), a
        ld a, (0xc001)
        ld (ix+2), a
        ld bc, 3
        add ix, bc
        pop hl
        ld bc, 8
        add hl, bc
        pop bc
        dec bc
        ld a, b
        or c
        jp nz, one
stop    jr stop
irq     ret
`, table);
  return { name: 'what is drawn onto something', set: 'victory', storages: { maincpu, audiocpu: talks(r, SILENT) }, frames: 80, held: [] };
}

// Where the foreground meets the background: in each vertical blank of three the program has a sprite drawn, after the last was drawn a second time and so went; then lets
// a frame pass and keeps where the last pixel was that met the background, and in the next the line of the first, of which the interrupt tells. The pictures have so few
// pixels that no more than 128 meet in a frame, as MAME looks at no more.
function meetingRun(seed: number, scenes = 40): BoardRun {
  const r = random(seed);
  const few = (): number => r(256) & r(256) & r(256);
  const sprites = Array.from({ length: scenes }, () => [r(8) << 4 & 0x70 | 3, r(0x400), 0x20 + r(0x1c), 6 << 5 | 20 + r(12), r(240), r(224)]);
  const table = sprites.flatMap(([command, low, high, size, x, y]) => [command, low & 255, high, size, y, x, r(256), r(256), 0x20 | 4 * r(2)]);
  const maincpu = game(r, `
begin
${FILL}
        ld iy, ${TABLE}
        ld ix, 0xe000
        ld b, ${scenes}
one     ld de, -9
        call blank
        push iy
        add iy, de
        ld a, b
        cp ${scenes}
        call nz, sprite     ; it goes
        pop iy
        call sprite
        ld a, (iy+6)
        ld (0xc108), a
        ld a, (iy+7)
        ld (0xc109), a
        ld a, (iy+8)
        ld (0xc10a), a
        ld de, 9
        add iy, de
        call blank
        ld a, (0xc003)
        call blank
        ld a, (0xc004)
        and 0x10
        ld (ix+0), a
        ld a, (0xc002)
        ld (ix+1), a
        ld a, (0xc003)
        ld (ix+2), a
        ld (ix+3), 0xee
        ei
passes  bit 5, c
        jr nz, passes
        di
        ld de, 4
        add ix, de
        djnz one
stop    jr stop
blank   ld a, (0xc004)
        ld c, a
        and 0x20
        jr nz, blank
        ld (0xc10b), a
        ld c, 0xff
        ret
sprite  ld a, (iy+0)
        ld (0xc102), a
        ld a, (iy+1)
        ld (0xc100), a
        ld a, (iy+2)
        ld (0xc101), a
        ld a, (iy+3)
        ld (0xc106), a
        ld a, (iy+4)
        ld (0xc105), a
        ld a, (iy+5)
        ld (0xc104), a
busy    ld a, (0xc004)
        rla
        jr c, busy
        ret
irq     push af
        ld a, (0xc004)
        bit 5, a
        jr nz, met
        ld c, 0
        pop af
        ret
met     ld a, (0xc003)
        ld (ix+3), a
        ld a, (iy-1)
        and 4
        ld (0xc10a), a
        pop af
        ei
        ret
`, table);
  for (let i = 0x4000; i < 0x4000 + 0x1c00 + 3 * 0x2000; i++) maincpu[i] = few();
  return { name: 'where the foreground meets the background', set: 'victory', storages: { maincpu, audiocpu: talks(r, SILENT) }, frames: 3 * scenes + 22, held: [] };
}

// The bus: in each vertical blank the program keeps, in the battery's RAM, how often, in twos, it went round its loop since the last, one of the inputs, after it wrote one of the
// PIOs' registers, and what is at some address.
function busRun(seed: number, frames = 60): BoardRun {
  const r = random(seed);
  const table = Array.from({ length: frames + 1 }, () => {
    const place = [0xc005 + r(0xfb), 0xc200 + r(0x200), 0xf801 + 4 * r(0x1ff), 0xf802 + r(2), 0xc400 + r(0x1c00), 0xe100 + r(0xd00)][r(6)];
    const side = r(4);
    return [r(3) ? 8 + 2 * r(4) : r(256), 8 + 2 * side + r(2), [r(256), r(4) << 6 & 0xc0 | 0x0f, r(256) | 1, r(256) & 0xe0 | 7][r(4)], place & 255, place >> 8, 0];
  }).flatMap((x) => (x[1] & 1 && (x[2] & 0xcf) === 0x8f ? [x[0], x[1], x[2] ^ 0x40, x[3], x[4], x[5]] : x)); // no side goes both ways
  const maincpu = game(r, `
begin
${FILL}
        ld hl, ${TABLE}
        ld ix, 0xf000
        ld iy, 0
        ld (0xc10b), a
        ei
wait    inc iy
        jr wait
${frameIrq(`
        push bc
        push de
        ld a, iyl
        srl a
        ld (ix+0), a
        ld c, (hl)
        inc hl
        ld e, (hl)
        inc hl
        ld a, (hl)
        inc hl
        ld d, c
        ld c, e
        out (c), a
        ld c, d
        in a, (c)
        ld (ix+1), a
        ld e, (hl)
        inc hl
        ld d, (hl)
        inc hl
        inc hl
        ld a, (de)
        ld (ix+2), a
        ld de, 3
        add ix, de
        ld iy, 0
        pop de
        pop bc
`)}`, table);
  const held = Array.from({ length: frames + 16 }, () => [r(0x10000) & 0x30f0, r(0x10000) & 0x3000]);
  return { name: 'the bus', set: 'victory', storages: { maincpu, audiocpu: talks(r, SILENT) }, frames: frames + 16, held };
}

// The two processors: the Z80 gives the sound board 200 bytes, one after the other, and keeps the answer to each, which the sound board makes with its two RAMs, a table, and
// the 6532's timer.
function talkRun(seed: number): BoardRun {
  const r = random(seed);
  const maincpu = game(r, `
begin
${FILL}
        ld hl, ${TABLE}
        ld de, 0xe000
        ld bc, 200
        ld a, (0xf800)
one     ld a, (hl)
        inc hl
        ld (0xf800), a
wait    ld a, (0xf801)
        and 0x40
        jr z, wait
        ld a, (0xf800)
        ld (de), a
        inc de
        dec bc
        ld a, b
        or c
        jr nz, one
stop    jr stop
irq     ret
`);
  const sound = `
        LDA #0
        STA $2001
        STA $2003
        STA $2000
        LDA #$ff
        STA $2002
        LDA #$2d
        STA $2001
        LDA #$2c
        STA $2003
        LDA $2000
        LDX #0
        TXA
clear:  STA $00,X
        INX
        CPX #$f0
        BNE clear
        CLI
wait:   JMP wait
irq:    LDA $2000
        STA $41
        AND #$3f
        TAX
        LDA $C000,X
        EOR $00,X
        STA $00,X
        EOR $80,X
        STA $80,X
        LDA $41
        ORA #$20
        STA $1016           ; the timer, 64 cycles a step: it does not end before it is read
        LDY #100
pause:  DEY
        BNE pause
        LDA $1004
        CLC
        ADC $80,X
        EOR $40
        STA $40
        STA $2002
        RTI
`;
  return { name: 'the two processors', set: 'victory', storages: { maincpu, audiocpu: talks(r, sound, Array.from({ length: 256 }, () => r(256))) }, frames: 90, held: [] };
}

// The speech: phrases of random frames, noise, voices, silence, and ones that keep the coefficients. One ends with its last frame, one because there is no more of it, and one
// because the program resets the chip. The program keeps the chip's status after the 8th and the 9th byte, after the last, and at the end.
function speechRun(seed: number): BoardRun {
  const r = random(seed);
  const phrase = (frames: number, ends: boolean): number[] => {
    const bits: number[] = [];
    const put = (value: number, count: number): void => { for (let i = count - 1; i >= 0; i--) bits.push(value >> i & 1); };
    for (let k = 0; k < frames; k++) {
      const loud = r(8) ? 1 + r(14) : 0;
      put(loud, 4);
      if (loud === 0) continue;
      const [same, pitch] = [r(4) === 0 ? 1 : 0, r(3) ? 1 + r(63) : 0];
      put(same, 1);
      put(pitch, 6);
      if (!same) [5, 5, 4, 4, 4, 4, 4, 3, 3, 3].forEach((n, i) => { if (i < 4 || pitch) put(r(1 << n), n); });
    }
    if (ends) put(15, 4);
    return Array.from({ length: Math.ceil(bits.length / 8) }, (_, i) => bits.slice(8 * i, 8 * i + 8).reduce((v, b, k) => v | b << k, 0));
  };
  const phrases = [phrase(16, true), phrase(12, false), phrase(8, true), phrase(12, true)];
  const table = phrases.flatMap((x, i) => [x.length, i === 2 ? 1 : 0, ...x]);
  const sound = `
at      = $10
left    = $12
log     = $13
resets  = $14
sent    = $15
        LDA #3
        STA $1002
        STA $1003
        LDA #$ff
        STA $1001
        LDX #0
        TXA
clear:  STA $80,X
        INX
        CPX #$70
        BNE clear
        LDA #0
        STA at
        STA log
        LDA #$c0
        STA at+1
        LDA #$70            ; reset
        JSR send
next:   JSR byte
        STA left
        JSR byte
        STA resets
        LDA #0
        STA sent
        LDA #$60            ; speak from the queue
        JSR send
more:   JSR byte
        JSR send
        INC sent
        LDA sent
        CMP #8
        BEQ keep
        CMP #9
        BNE on
keep:   JSR status
        JSR keeps
on:     DEC left
        BNE more
        JSR status
        JSR keeps
        LDA resets
        BEQ talks
        LDA #$ff            ; so many bytes that the chip has all of the phrase, and then a reset, which it takes once it has stopped
        LDY #200
pause:  JSR waits
        DEY
        BNE pause
talks:  JSR waits
        JSR status
        BMI talks
        JSR keeps
        LDA resets
        BEQ no
        LDA #$70
        JSR send
        JSR status
        JSR keeps
no:     LDA log
        CMP #${phrases.length * 4 + 1}
        BNE next
        LDA #$50            ; speak from the speech ROM that is not there
        JSR send
        JSR status
        JSR keeps
none:   JSR waits
        JSR status
        BMI none
        JSR keeps
stop:   JMP stop
waits:  LDX #180
wait1:  DEX
        BNE wait1
        RTS
byte:   LDY #0
        LDA (at),Y
        INC at
        BNE same
        INC at+1
same:   RTS
send:   STA $1000
        LDA #1
        STA $1002
        LDX #10
send1:  DEX
        BNE send1
send2:  LDA $1002
        AND #4
        BNE send2
        LDA #3
        STA $1002
        RTS
status: LDA #0
        STA $1001
        LDA #2
        STA $1002
        LDX #10
stat1:  DEX
        BNE stat1
        LDA $1002
        ORA $1000
        AND #$ec
        TAY
        LDA #3
        STA $1002
        LDA #$ff
        STA $1001
        TYA
        RTS
keeps:  LDX log
        STA $80,X
        INC log
        RTS
irq:    RTI
`;
  const maincpu = game(r, 'begin\nstop    jr stop\nirq     ret\n');
  return { name: 'the speech', set: 'victory', storages: { maincpu, audiocpu: talks(r, sound, table) }, frames: 120, held: [], sound: { rate: 8000, samples: 15600 } };
}

// The sound board's music: three notes, whose counts are powers of 2, because MAME steps through their waves in 2 ^ 24ths. One begins after the other.
function musicRun(seed: number): BoardRun {
  const r = random(seed);
  const sound = `${[[0, 2048], [1, 256], [2, 1024]].map(([k, count]) => `
        LDA #${k << 6 | 0x36}
        STA $3003
        LDA #${count & 255}
        STA ${0x3000 + k}
        LDA #${count >> 8}
        STA ${0x3000 + k}
        LDY #40
        LDX #${r(200)}
wait${k}:  DEX
        BNE wait${k}
        DEY
        BNE wait${k}
`).join('')}
${SILENT}`;
  const maincpu = game(r, 'begin\nstop    jr stop\nirq     ret\n');
  return { name: 'the music', set: 'victory', storages: { maincpu, audiocpu: talks(r, sound) }, frames: 12, held: [], sound: { rate: 894886, samples: 150000 } };
}

export const VICTORY: BoardCheck = {
  id: 'victory-mame',
  machine: 'victory',
  files: ['victory/victory', 'exidy-6502/sound', 'tms5220/tms5220', 'z80/z80', 'mc6840/mc6840', 'mos6502/mos6502', 'mos6520/mos6520', 'mos6532/mos6532', 'i8253/i8253', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: BOARDS.find((b) => b.machine === 'victory')!.ports,
  frameTicks: () => 66671,
  memory: () => [{ storage: 'ram', bytes: 1, cpu: ':maincpu', from: 0xe000, to: 0xefbf }, { storage: 'kept', bytes: 1, cpu: ':maincpu', from: 0xf000, to: 0xf7ff },
    { storage: 'speaker.more', bytes: 1, cpu: ':soundbd:audiocpu', from: 0x80, to: 0xef }],
  // Of the speech chip each sample; of the sound board, of which MAME has a sample for each of its ticks, the mean of two.
  sound: (rate) => {
    if (rate === 8000) return { first: 1, each: 80, strobe: 'voice.clock_enable', signals: ['voice.level'], mix: ([level]) => Math.trunc(Math.fround(Math.fround(level / 32768) * 32767)) };
    let last: number | null = null;
    return {
      first: 1, strobe: 'speaker_runs', signals: ['speaker.level', 'voice.level'],
      mix: ([level, voice]) => {
        if (last === null) { last = level; return null; }
        const mean = Math.fround((Math.fround(last / 32768) + Math.fround(level / 32768)) / 2);
        last = null;
        return Math.trunc(Math.fround(mean + Math.fround(voice / 32768)) * 32767);
      },
    };
  },
  runs: () => [pictureRun(701), pictureRun(702), drawingRun(703), meetingRun(704), busRun(705), talkRun(706), speechRun(707), speechRun(708), musicRun(709)],
  seen: [
    { pictures: '5d4bb1211573ebf97c04d899157a3bbb48b49ab8b5037b9c4e44ab3e630dcf50', memory: 'bff988bdd45debb48253a5571c61bf95768a06e1bad955c7bb91c9ae20ff03db' },
    { pictures: '7abafef8ea76fe24e4f98514e5523b2122291ee6182df6e491fb63590fc475d3', memory: '502594cd54245d6fa1292f6c3f39ec47e72119c754f261d600584a9fe4dab23f' },
    { pictures: '167b76d3a8d20df15c421d48877c330597f6309d6b55c7b5327df5d89a51423f', memory: '8100bb006d7fcea751c3b546ccf66020791f9e6749063324cb0dd0df408db48f' },
    { pictures: '64c84c233768e8fb7d6deac32ca524d26ea20c267a3c54b4c3c85357b71691a4', memory: '4982ff81b0fa6ab03e90d6d14596d27bfc564eff4f836755a6ea6bde5d7882ca' },
    { pictures: '0e2f5dafeb4ef8e655df2202810fbdfee7db465153874f8324ff8c701900f9a6', memory: '2eb7f4b2436d48672da2279665b418874629d5e9a11a1f731cec00cee173dbc3' },
    { pictures: '83cc7e118710afa856a9f10f58d1cc6d6344050c6c1a977d8c2457b51556afc8', memory: '7b4808ab7096826cdb759130245e78dfae82ef1f533b21a4d1f550581e78ba88' },
    { pictures: '50db8c8bb0c8d1e33eac07b2e1bfe3b5a46e22dd37628deb8b78bc2dcaa89bfd', memory: '558f25a8f6e7e24f564e7b3e48d8f50742aead427464fd06b4b01e428825c470', sound: 'db29b0aff55fa4a68a1483aeb0a81d8811eaa807e6d8854056e98372a8007f6e' },
    { pictures: '50db8c8bb0c8d1e33eac07b2e1bfe3b5a46e22dd37628deb8b78bc2dcaa89bfd', memory: '558f25a8f6e7e24f564e7b3e48d8f50742aead427464fd06b4b01e428825c470', sound: 'e7954e6e5f1781df97e09e43e7666fd29711b19a802fca0e4b7c9b53a047f784' },
    { pictures: '96a12deebdc8a3421e923d2fc00a649326f0b5167b48ffd231941a415777308c', memory: '3496a9837c1b63d092271e6a1a0ec47fb40889dc056b4bcdd94e5174aabb8e24', sound: 'e44b81396a40efad78e4b0e4b1752bf14671081f88f6b605e44a63281928b8c9' },
  ],
};

export const victoryMame = checkOf(VICTORY);
