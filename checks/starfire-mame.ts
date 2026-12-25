// Exidy's boards of Star Fire and Fire One (machines/starfire) against MAME's own driver for them, as checks/mame-board.ts compares a board: programs of UGM's own for
// the Z80, whose writes to the picture, its colours and its shifter come from random bytes in their ROMs.

import { BOARDS } from './arcade-boards.ts';
import { assembleZ80 } from './z80asm.ts';
import { random } from './m68k-blanks.ts';
import { checkOf, type BoardCheck, type BoardRun } from './mame-board.ts';

type Random = (below: number) => number;

// The program does `turn` in each vertical blank, whose NMI tells it of it, with HL at the next of the random bytes. It keeps nothing in the RAM that it needs, as the
// RAM is lines of the picture, to which `turn` may write.
function game(r: Random, turn: string, table: ArrayLike<number> = []): Uint8Array {
  const rom = Uint8Array.from({ length: 0x8000 }, () => r(256));
  rom.set(assembleZ80(new Map([['p.asm', `
        org 0
        ld hl, 0x200
        ld ix, 0x8100
        ld bc, 0
        ld iy, 0
wait    ld sp, 0x8020
count   inc iy
        jr count
        org 0x66
${turn}
        inc ix
        jp wait
`]]), 'p.asm').memory.slice(0, 0x200));
  rom.set(Uint8Array.from(table), 0x200);
  return rom;
}

// The picture: 60 writes in each vertical blank, to the shifter's and the picture's registers, the pixels, the colours and the RAM, and 20 reads, of which the program
// keeps a sum.
function pictureRun(name: string, seed: number, frames = 90): BoardRun {
  const r = random(seed);
  const table: number[] = [];
  for (let k = 0; k < frames; k++) {
    for (let i = 0; i < 80; i++) {
      const kind = r(8);
      const a = i < 60 && kind === 0 ? 0x9000 : i < 60 && kind === 1 ? 0x9001 : kind === 2 ? 0x8000 + r(0x400) : kind === 3 ? 0xa000 + (r(0x2000) & 0x1f1f) : kind === 4 ? 0xa000 + r(0x2000) : 0xc000 + r(0x4000);
      table.push(a & 0xff, a >> 8, r(256));
    }
  }
  const maincpu = game(r, `
        ld b, 60
write   ld e, (hl)
        inc hl
        ld d, (hl)
        inc hl
        ld a, (hl)
        inc hl
        ld (de), a
        djnz write
        ld b, 20
read    ld e, (hl)
        inc hl
        ld d, (hl)
        inc hl
        inc hl
        ld a, (de)
        xor c
        rlca
        ld c, a
        djnz read
        ld (ix+0), c
`, table);
  return { name: `the picture, ${name}`, set: name, storages: { maincpu }, frames, held: [] };
}

// The bus: in each vertical blank the program keeps, in lines of the picture that are not shown, how often it went round its loop since the last, and one of the
// controls and the DIP switches, of which it reads all 16 addresses in turn, in Fire One first the one player's and then the other's. The sticks are not turned.
function busRun(name: string, seed: number, frames = 32): BoardRun {
  const r = random(seed);
  const maincpu = game(r, `
        ld a, iyl
        ld (ix+0), a
        ld iy, 0
${name === 'fireone' ? `        ld a, ixl
        and 0x10
        rrca
        ld (0x9002), a
` : ''}        ld a, ixl
        and 15
        ld e, a
        ld d, 0x98
        ld a, (de)
        ld (0x8200), a
        ld a, ixl
        ld e, a
        ld d, 0x82
        ld a, (0x8200)
        ld (de), a
        ld d, 0x83
        ld a, ixl
        and 15
        or 0x40
        ld l, a
        ld h, 0x88
        ld a, (hl)
        ld (de), a
`);
  const held = Array.from({ length: frames }, () => (name === 'fireone' ? [r(0x10000) & 0x1030, r(0x10000) & 0x3030] : [r(0x10000) & 0x3010, 0]));
  return { name: `the bus, ${name}`, set: name, storages: { maincpu }, frames, held };
}

export const STARFIRE: BoardCheck = {
  id: 'starfire-mame',
  machine: 'starfire',
  files: ['starfire/starfire', 'z80/z80', 'i8253/i8253', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: BOARDS.find((b) => b.machine === 'starfire')!.ports,
  frameTicks: () => 42000,
  memory: () => [0, 1, 2, 3].map((column) => ({ storage: 'pixels', bytes: 1, at: 256 * column, cpu: ':maincpu', from: 0x8000 + 256 * column, to: 0x801f + 256 * column })),
  runs: () => [pictureRun('starfire', 601), pictureRun('starfire', 602), pictureRun('fireone', 603), busRun('starfire', 604), busRun('fireone', 605)],
  seen: [
    { pictures: '2ae7e1aed16403ed5014abb91c73a8ac0615c25acab0a06a2930cbe191c905d9', memory: '5e85b028a05cde4d48a613d98868b493d19494d6317690fa35d572f903c492bc' },
    { pictures: '8d7aa7ded267d2b7f3706fa169392da171058e9626f8ed3eb7207ca87683ad9a', memory: '30cfa3ce620a16dd39ad097fdc286fef28b4080b8543bbe62812ff526e23814c' },
    { pictures: '24d06e4c1ee738db231c041e80d2babfd265eff6f040a517a762c511f7f998b6', memory: '033cfa962abd584dc14fd0077bc4e8d0786f9bf8b9de1d59f31cffb563084153' },
    { pictures: 'cdfb2aeb922d6161ea0a2c4ed34e9aef508b3944bb5272738b38dc72cbb4856c', memory: 'ceb626b84e6b857f626a678f7dc8ad2dd56f58c1409a07d640b4b0b887c159d3' },
    { pictures: 'cdfb2aeb922d6161ea0a2c4ed34e9aef508b3944bb5272738b38dc72cbb4856c', memory: 'dd7055c4417e072d7db76f353e76ca073a660cc14d275b6ec37bcc2ccd5b7a2d' },
  ],
};

export const starfireMame = checkOf(STARFIRE);
