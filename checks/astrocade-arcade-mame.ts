// The arcade boards around the Bally Astrocade's chips (machines/astrocade-arcade) against MAME's own driver for them, as checks/mame-board.ts compares a
// board: programs of UGM's own for the Z80, whose copies, colours, tones and places come from random bytes.

import { BOARDS } from './arcade-boards.ts';
import { assembleZ80 } from './z80asm.ts';
import { random } from './m68k-blanks.ts';
import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import type { GameSet, Sets } from '../web/sets.ts';

const isMono = (set: GameSet): boolean => set.root === 'astrocade_mono';
const TABLE = 0x2000; // of every program, in the ROM

// Where the board's RAM is: the first bytes, which take only a write that port A55B opened, and what the programs keep.
type Ram = { guarded: number; length: number; log: number; stack: number };
const ramOf = (set: GameSet): Ram => (isMono(set) ? { guarded: 0xd000, length: 0x40, log: 0xd100, stack: 0xd7f0 } : { guarded: 0xe000, length: 0x200, log: 0xe800, stack: 0xfff0 });

// A ROM of random bytes with the program, whose interrupts come by the vectors 0 and 2, and its table.
function game(all: Sets, name: string, r: (below: number) => number, program: string, table: number[]): Uint8Array {
  const set = setOf(all, name);
  const rom = Uint8Array.from({ length: extent(set, 'maincpu') }, () => r(256));
  const { log, stack } = ramOf(set);
  const code = assembleZ80(new Map([['p.asm', `
        org 0
        di
        ld sp, ${stack}
        im 2
        ld a, 1
        ld i, a
        xor a
        out (0x0d), a
        ld a, 8
        out (0x0e), a
        ld ix, ${TABLE}
        ld iy, ${log}
        jp begin
        org 0x100
        dw first, second
first   ei
        ret
second  inc e
        ei
        ret
begin
${program}
`]]), 'p.asm').memory;
  rom.set(code.slice(0, 0x600), 0);
  if (table.length > 0x1000) throw new Error('the table is too long');
  rom.set(table, TABLE);
  return rom;
}

// The picture: from the interrupt of the first line that is not shown on, the program has the pattern board copy a rectangle in a random way through the
// function generator, and keeps which dots met; then it gives the picture chips two of their registers behind the end of each of four lines.
// The picture ends before the memory does, beyond which MAME reads what lies there in the host's.
// MAME shows what a line's program writes from that line's left edge on, UGM from where the beam is; so UGM's program writes a line earlier.
function pictureRun(all: Sets, name: string, seed: number): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const frames = 90;
  const lines: number[] = []; // of the table
  const table: number[] = [];
  for (let k = 0; k < frames; k++) {
    const back = r(4) === 0;
    const width = 1 + r(40), rows = 1 + r(Math.min(16, Math.floor(600 / width)));
    const taken = (): number => [r(0x18), 0x40 + r(0x30), ...(isMono(set) ? [] : [0x80 + r(0x50)])][r(isMono(set) ? 2 : 3)];
    const given = (): number => 0x10 + r(0x50);
    table.push(r(128), r(16), r(256), back ? given() : taken(), (r(64) & 0x3e) | (back ? 1 : 0), r(8) ? r(256) : 256 - width, back ? taken() : given(), width - 1, rows - 1);
    const at = Array.from({ length: 4 }, (_, i) => 2 + i * 52 + r(46));
    for (const line of at) {
      lines.push(table.length);
      const any = (): [port: number, value: number] => {
        const what = r(12);
        return what < 7 ? [r(8), r(256)] : what === 7 ? [8, r(2)] : what === 8 ? [9, r(256)] : what === 9 ? [10, 100 + r(105)] : [11, r(256)];
      };
      const [p1, v1] = any(), [p2, v2] = any();
      table.push(line, r(256), p1, v1, p2, v2);
    }
  }
  const maincpu = game(all, name, r, `
frame   ld a, 218
        out (0x0f), a
        ei
        halt
        ld a, (ix+0)
        out (0x0c), a
        ld a, (ix+1)
        out (0x19), a
${[2, 3, 4, 5, 6, 7, 8].map((k) => `        ld a, (ix+${k})\n        out (${0x76 + k}), a\n`).join('')}
        in a, (0x08)
        ld (iy+0), a
        inc iy
        ld de, 9
        add ix, de
        ld l, 4
line    ld b, (ix+1)
        ld c, (ix+2)
        ld d, (ix+3)
        ld e, (ix+4)
        ld h, (ix+5)
        ld a, (ix+0)
        out (0x0f), a
        ei
        halt
${'        nop\n'.repeat(12)}
        out (c), d
        ld c, e
        out (c), h
        ld de, 6
        add ix, de
        dec l
        jp nz, line
        jp frame
`, table);
  const earlier = maincpu.slice();
  for (const at of lines) earlier[TABLE + at]--;
  return { name: `pictures, ${name}`, set: name, storages: { maincpu }, apart: { maincpu: earlier }, frames: frames - 2, held: [] };
}

// The bus: in each frame the program keeps what the ports 10 to 1F give; writes a byte of the guarded RAM without and with leave, twice, and after a read;
// writes some bytes through the function generator, and keeps them and which dots met; and has an interrupt by either vector, and none where it is
// turned off.
function busRun(all: Sets, name: string, seed: number): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const frames = 60;
  const { guarded, length } = ramOf(set);
  const keep = '        ld (iy+0), a\n        inc iy\n';
  const next = '        ld a, (ix+0)\n        inc ix\n';
  const open = '        ld bc, 0xa55b\n        out (c), a\n';
  const place = `${next}        ld l, a\n        ld h, ${guarded >> 8}\n${length < 256 ? `        ld a, l\n        and ${length - 1}\n        ld l, a\n` : ''}`;
  const maincpu = game(all, name, r, `
        ld e, 0
frame   ld a, 218
        out (0x0f), a
${next}        and 2
        out (0x0d), a
        ei
        halt
        ld a, e
${keep}
${Array.from({ length: 16 }, (_, k) => `        in a, (${0x10 + k})\n${keep}`).join('')}
${place}${next}        ld (hl), a
        ld a, (hl)
${keep}${open}${next}        ld (hl), a
${next}        ld (hl), a
        ld a, (hl)
${keep}${open}        ld a, (hl)
${next}        ld (hl), a
        ld a, (hl)
${keep}${place}${length < 256 ? '' : '        inc h\n'}${open}${next}        ld (hl), a
${next}        out (0x0c), a
${next}        out (0x19), a
${next}        ld l, a
${next}        and 0x3f
        ld h, a
${`${next}        ld (hl), a\n        ld a, (hl)\n        set 6, h\n        ld a, (hl)\n        res 6, h\n${keep}        in a, (0x08)\n${keep}        inc hl\n`.repeat(9)}
        di
        xor a
        out (0x0e), a
        ld a, 100
        out (0x0f), a
        ei
        jp frame_on
frame_on ld a, 8
        out (0x0e), a
        jp frame
`, Array.from({ length: 0x1000 }, () => r(256)));
  const held = Array.from({ length: frames }, (_, i) => [0, 1].map(() => (i === 0 ? 0 : r(65536) & 0xbfff))); // MAME stretches the service button's signal
  return { name: `the bus, ${name}`, set: name, storages: { maincpu }, frames, held };
}

// The sound: the program gives the I/O Chips' registers random bytes, by both ways to them, with a random time before the next.
function soundRun(all: Sets, name: string, seed: number, right: boolean): BoardRun {
  const r = random(seed);
  const table: number[] = [];
  while (table.length < 0xff0) {
    const k = r(8);
    const chip = r(3) === 0 && !isMono(setOf(all, name)) ? 0x50 : 0x10;
    const value = k < 4 && r(3) ? r(64) : r(256);
    table.push(...(r(2) ? [chip + k, r(256)] : [chip + 8, (r(32) << 3) | k]), value, r(120));
  }
  // As the I/O Chips count, MAME's Z80 writes to a port 4 ticks sooner than UGM's, so that UGM's program has a NOP less.
  const [maincpu, sooner] = ['        nop\n', ''].map((nop) => game(all, name, random(seed + 1), `
        ld b, 0
quiet   djnz quiet
${nop}
next    ld c, (ix+0)
        ld b, (ix+1)
        ld a, (ix+2)
        out (c), a
        ld b, (ix+3)
        inc b
wait    ld a, (0)
        ld a, (0)
        djnz wait
        ld de, 4
        add ix, de
        jp next
`, table));
  return { name: `the sound, ${name}${right ? ', the right speaker' : ''}`, set: name, storages: { maincpu }, apart: { maincpu: sooner }, frames: 40, held: [], sound: { rate: 894886, samples: 500000, skip: 2, ...(right ? { right } : {}) } };
}

export const ASTROCADE_ARCADE: BoardCheck = {
  id: 'astrocade-arcade-mame',
  machine: 'astrocade-arcade',
  files: ['astrocade-arcade/astrocade-arcade', 'astrocade/picture', 'astrocade/sound', 'z80/z80', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: BOARDS.find((b) => b.machine === 'astrocade-arcade')!.ports,
  frameTicks: () => 29804,
  memory: (set) => (isMono(set)
    ? [{ storage: 'board.kept', bytes: 1, cpu: ':maincpu', from: 0xd000, to: 0xd7bf }, { storage: 'board.picture.ram', bytes: 1, cpu: ':maincpu', from: 0x4000, to: 0x7fff }]
    : [{ storage: 'board.kept', bytes: 1, cpu: ':maincpu', from: 0xe000, to: 0xe7ff }, { storage: 'board.ram', bytes: 1, cpu: ':maincpu', from: 0xe800, to: 0xffbf },
      { storage: 'board.picture.ram', bytes: 1, cpu: ':maincpu', from: 0x4000, to: 0x7fff }]),
  // MAME has a sample of the I/O Chip for each tick, and gives the mean of two. The clock is on in every tick of a program that copies nothing.
  sound: (_, right, set) => {
    let sum = 0;
    let odd = true;
    const gain = isMono(set) ? 0.5 : 0.35;
    return {
      first: -1, strobe: 'board.cpu.clock_enable', signals: [right ? 'board.sound2.now' : 'board.sound1.now'],
      mix: ([now]) => {
        sum += Math.fround((now & 63) * Math.fround(1 / 60));
        odd = !odd;
        if (odd) return null;
        const mean = Math.fround(sum / 2);
        sum = 0;
        return Math.trunc(Math.fround(Math.fround(mean) * Math.fround(gain)) * 32767);
      },
    };
  },
  runs: (all) => [pictureRun(all, 'robby', 301), pictureRun(all, 'spacezap', 302), busRun(all, 'robby', 303), busRun(all, 'spacezap', 304),
    soundRun(all, 'robby', 305, false), soundRun(all, 'robby', 305, true), soundRun(all, 'spacezap', 306, false)],
  seen: [
    { pictures: 'a3f1367a09726d8ffa6c63340e86836501837fbdfd456ca10fed66e6aa10d2e2', memory: 'c155078c0ce149d584bd53f4c25965e288bdd893ae0c3cce7803a2af29d90b63' },
    { pictures: '169f334271df07abbb59cec4038f84ef67720ad3572a649af864365953e65985', memory: '09e2be1b304399d956bb6f6adf3944010c2d2e2034493313bcbf5fc425a574be' },
    { pictures: '47a3ef494af89b5eb12cc54667f77d62b07ebe13f259b070b1d1ad9c8fcbf0f1', memory: 'ab4595e3b9d30721e9ac1353ab03f36ba72667350b722bf73bb991ffdfd80d15' },
    { pictures: '47a3ef494af89b5eb12cc54667f77d62b07ebe13f259b070b1d1ad9c8fcbf0f1', memory: 'b9a5760bd8958ce90b8f8953504e3de9e159f3da07c2f66da91b02a8ab9c72ad' },
    { pictures: '4d5dcc4723c543ef9cddad6545157c52fb528ca1e0e274d0cf27d33be587f5e4', memory: 'c47e2c55cb1d50c227250e834c5e15e8888f2cbf2033c6e7a8eb49b6fbe138a4', sound: 'af80038dc01d0342624d8dc4dba9426d0dc0b3431a557e9dd945462321d45750' },
    { pictures: '4d5dcc4723c543ef9cddad6545157c52fb528ca1e0e274d0cf27d33be587f5e4', memory: 'c47e2c55cb1d50c227250e834c5e15e8888f2cbf2033c6e7a8eb49b6fbe138a4', sound: 'dd91a1429074f3e6a4629d80e63d30be05153bf5ecf7db42d9ef4711502f658e' },
    { pictures: '4d5dcc4723c543ef9cddad6545157c52fb528ca1e0e274d0cf27d33be587f5e4', memory: '8593334d77736d9c2ac941780b3c1602a0b395f5bef40dd7841cba8e35b4ccf6', sound: 'be85a66ccd0f028deb22f8cb2e035bb42eb6e81c35caed09f7607da8fecfab9f' },
  ],
};

export const astrocadeArcadeMame = checkOf(ASTROCADE_ARCADE);
