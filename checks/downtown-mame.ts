// Seta's boards with two processors (machines/downtown) against MAME's own driver for them, as checks/mame-board.ts compares a board: programs of UGM's own for the
// 68000 and the 65C02, with sprites, tiles, palettes and sounds that UGM makes.

import { abs, type Asm68k, d, imm } from './asm68k.ts';
import { assemble65816 } from './asm65816.ts';
import { random, type Words, type Write } from './m68k-blanks.ts';
import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import { mapOf, pictureRun, program as programOf, soundRun, stored } from './seta-mame.ts';
import type { GameSet, Sets } from '../web/sets.ts';

const soundOf = (set: GameSet): number => Number(/SOUND = (\d)/.exec(set.root)?.[1] ?? 0);

// The palette is made black first, because MAME gives it colours at power-on.
const black = (m: ReturnType<typeof mapOf>): Words[] => [{ at: m.palette, words: Array.from({ length: 0x200 }, () => 0) }];
const program = (m: ReturnType<typeof mapOf>, blanks: Write[][] = [], reads?: number[]): Uint8Array => programOf(m, black(m), blanks, reads);

// A 65C02's program in the ROM `rom`, from E000 on, with its three vectors. (The 65C02's instructions are among the 65816's, whose assembler this is.)
function sub(rom: Uint8Array, source: string, start = 'start', nmi = 'nmi', irq = 'irq'): Uint8Array {
  const { bytes } = assemble65816(`        .a8\n        .i8\n        .org $e000\n${source}\n        .org $fffa\n        .word ${nmi}, ${start}, ${irq}\n`);
  for (const [at, b] of bytes) if (at < rom.length) rom[at] = b;
  // The last 16 KiB are also the first part of the larger ROMs.
  return rom;
}
const quiet = (set: GameSet): Uint8Array => sub(new Uint8Array(extent(set, 'sub')), `start:  SEI\nhere:   BRA here\nnmi:    RTI\nirq:    RTI`);

// Pictures: as on Seta's other boards, with the flag of the columns, the parts of tiles that move, the second half of the tiles, and, on Caliber 50's board, a layer whose
// scroll changes at three places of the picture.
function picture(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed + 1000);
  const set = setOf(all, name);
  const m = mapOf(all, set);
  const banks = m.port((x) => x >> 4 === 9), locks = m.port((x) => x >> 4 === 10);
  const writes = Array.from({ length: frames }, (): Write[] => [
    [m.flag, r(2) << 15], ...(banks < 0 ? [] : [0, 2, 4, 6].map((x): Write => [banks + x, r(256)])), ...(locks < 0 ? [] : [[locks, 0x0c | r(2) << 4] as Write]),
  ]);
  const count = (a: Asm68k): void => {
    for (const [k, by] of [[0, 0x1235], [1, 0x0a57]] as const) a.addi('w', by, abs(m.ram + 0x20 + 2 * k)).move('w', abs(m.ram + 0x20 + 2 * k), abs(m.control[0] + 2 * k));
  };
  // The wait puts the writes to the layer's scroll in the middle of a line, because MAME's 68000 writes a few cycles earlier or later within an instruction.
  const parts = (m.flags & 64) !== 0;
  const run = pictureRun(all, name, seed, frames, { before: [...black(m), ...(m.colours && m.layers === 1 ? [{ at: m.ram + 8, words: Array.from({ length: 2000 }, () => 0), stays: true }] : [])], storages: { sub: quiet(set), ...(locks < 0 ? {} : { proms: Uint8Array.from({ length: 0x400 }, () => r(256)) }) }, writes, ...(parts ? { more: { count, enter: (a: Asm68k) => { a.move('w', imm(25), d(0)).label('later').db('f', 0, 'later'); }, code: () => {}, data: () => {} } } : {}) });
  // Its last two bytes tell the ROMs of an even and an odd half that are otherwise empty apart: the Play page knows ROMs by what is in them.
  const maincpu = new Uint8Array(extent(set, 'maincpu'));
  maincpu.set(run.storages.maincpu);
  maincpu.set([1, 2], maincpu.length - 2);
  return { ...run, storages: { ...run.storages, maincpu } };
}

// Waits exactly so many cycles, with X and Y changed; its loops do not cross a page where they are put.
function wait(cycles: number, label: string): string {
  for (let inner = 256; inner > 0; inner--) {
    const each = 5 * inner + 6;
    for (let outer = Math.min(256, Math.floor((cycles - 1) / each)); outer > 0; outer--) {
      const rest = cycles - 1 - outer * each;
      if (rest === 0 || (rest >= 2 && rest < 60)) {
        const nops = rest % 2 === 0 ? rest / 2 : (rest - 3) / 2;
        return `        LDY #${outer & 255}\n${label}o:   LDX #${inner & 255}\n${label}i:   DEX\n        BNE ${label}i\n        DEY\n        BNE ${label}o\n${rest % 2 ? '        LDA $00\n' : ''}${'        NOP\n'.repeat(nops)}`;
      }
      if (rest >= 60) break;
    }
  }
  throw new Error(`no loops of ${cycles} cycles`);
}

// The YM2203 or the YM3812 by the 65C02: each row is an address, a value and how many times 576 cycles, 16 of the chips' samples, are between it and the next, but one. The NMI that
// comes with each frame takes 576 cycles too, so that every write falls at the same point between two samples.
function chipRun(all: Sets, name: string, chip: 'YM2203' | 'YM3812', seed: number, frames: number): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const at = chip === 'YM2203' ? 0x2000 : 0x3000;
  const rows: [number, number, number][] = [[at, 0, 120]];
  const write = (register: number, value: number, times = 1): void => { rows.push([at, register, 1], [at + 1, value, times]); };
  if (chip === 'YM2203') {
    write(7, 0x3f);
    for (let c = 0; c < 3; c++) {
      for (let o = c; o < c + 16; o += 4) { write(0x30 + o, r(128)); write(0x40 + o, r(40)); write(0x50 + o, 0x10 + r(16) + r(4) * 64); write(0x60 + o, r(32)); write(0x70 + o, r(32)); write(0x80 + o, r(256)); }
      write(0xa4 + c, r(64)); write(0xa0 + c, r(256)); write(0xb0 + c, r(64));
    }
    while (rows.length < 1500) write(0x28, (r(3) === 0 ? 0 : r(16) << 4) | r(3), 1 + r(12));
  } else {
    write(1, 0x20);
    for (const o of [0, 1, 2, 3, 4, 5, 8, 9, 10, 11, 12, 13, 16, 17, 18, 19, 20, 21]) {
      write(0x20 + o, r(256)); write(0x40 + o, r(4) * 64 + r(24)); write(0x60 + o, 0x40 + r(192)); write(0x80 + o, r(256)); write(0xe0 + o, r(4));
    }
    for (let c = 0; c < 9; c++) { write(0xa0 + c, r(256)); write(0xc0 + c, r(16)); }
    while (rows.length < 1500) if (rows.length > 700 && r(4) === 0) write(0xbd, 0x20 | r(256), 1 + r(12)); else write(0xb0 + r(9), r(4) === 0 ? r(32) : 0x20 | (r(6) + 1) << 2 | r(4), 1 + r(12));
  }
  const rom = new Uint8Array(extent(set, 'sub'));
  rows.forEach(([to, value, times], k) => { rom.set([to & 255, to >> 8, value, times], 0xc000 + 4 * k); });
  // A row and the wait after it are 576 cycles, and so is each time around `more`.
  sub(rom, `
nmi:    PHX
        PHY
${wait(576 - 7 - 6 - 6 - 8, 'a')}        PLY
        PLX
        RTI
        .org $e100
start:  SEI
        STZ $02
        LDA #$c0
        STA $03
${'        NOP\n'.repeat(13)}next:   LDY #0
        LDA ($02),Y
        STA $04
        INY
        LDA ($02),Y
        STA $05
        INY
        LDA ($02),Y
        STA ($04)
        INY
        LDA ($02),Y
        STA $06
        CLC
        LDA $02
        ADC #4
        STA $02
        LDA $03
        ADC #0
        STA $03
${wait(576 - 64, 'b')}more:
${wait(576 - 5 - 3, 'c')}        DEC $06
        BNE more
        NOP
        BRA next
irq:    RTI`);
  const all4 = Math.floor((4000000 / 72) * frames * 0.016);
  return {
    name: `the ${chip}, ${name}`, set: name, storages: { maincpu: program(mapOf(all, set)), sub: rom }, frames, held: [],
    sound: chip === 'YM2203' ? { of: chip, rate: 1000000, samples: all4, every: 18, at: 9 } : { of: chip, rate: 55555, samples: all4 - 10 },
  };
}

// The X1-010 by the 65C02, whose registers MAME reads once each 20 ms, for all of the samples of the 20 ms before: a voice's are written at the start of each 20 ms, before the first sample there.
function voicesRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const lines: string[] = [];
  const seconds = Math.min(16, extent(set, 'x1snd') >> 16);
  const store = (at: number, value: number): number => lines.push(`        LDA #${value}`, `        STA $${(at ^ 0x1000).toString(16)}`);
  const count = Math.min(150, Math.floor(frames / 0.6 / 2));
  for (let k = 0; k < count; k++) {
    const v = 8 * r(16), wave = r(2), slow = r(4) === 0 ? 0x80 : 0, start = r(16 * seconds - 1);
    const values = wave ? [4 + r(28), r(256), r(64), 1 + r(255), 1 + r(31)] : [r(256), r(8) === 0 ? 0 : 1 + r(48), 0, start, 0xff - start - r(4)];
    store(v, 0);
    values.forEach((x, i) => store(v + 1 + i, x));
    store(v, r(8) === 0 ? 0 : 1 | slow | (wave ? 2 | (r(2) << 2) : 0));
    lines.push('        JSR pause');
  }
  // First the waves and envelopes, but those where the 65C02 has its zero page and its stack: 7 cycles of the reset, 14 before the loop, 259 each time around it, and 3 after it.
  const rom = Uint8Array.from({ length: extent(set, 'sub') }, () => r(256));
  sub(rom, `
        .org $c000
start:  SEI
        LDX #$ff
        TXS
        LDA #$0e
        STA $4000
        LDX #0
copy:   
${Array.from({ length: 14 }, (_, p) => `        LDA $${(0xd000 + p * 0x100).toString(16)},X\n        STA $${(0x200 + p * 0x100).toString(16)},X\n`).join('')}${Array.from({ length: 14 }, (_, p) => `        LDA $${(0xd100 + p * 0x100).toString(16)},X\n        STA $${(0x1100 + p * 0x100).toString(16)},X\n`).join('')}        INX
        BEQ copied
        JMP copy
copied: 
        JMP begin
        .org $c200
pause:
${wait(40000 - 42 - 12, 'a')}        RTS
        .org $c300
begin:
${wait(2 * 40000 + 4 - 7 - 14 - (255 * 259 + 257) - 3, 'b')}${lines.join('\n')}
here:   BRA here
nmi:    RTI
irq:    RTI`);
  const x1snd = Uint8Array.from({ length: extent(set, 'x1snd') }, () => r(256));
  return { name: `the X1-010, ${name}`, set: name, storages: { maincpu: program(mapOf(all, set)), sub: rom, x1snd }, frames, held: [], sound: { rate: 31250, samples: Math.floor(31250 * frames * 0.016) } };
}

// What the 65C02 does in each vertical blank, but on the boards where it plays the X1-010: it chooses the next part of its ROM and keeps bytes of it, of the controls and orders, and of the YM2203's
// ports, and how many IRQs there were, in the shared RAM from 5100 on.
const KEEPS = (ym: boolean): string => `
start:  SEI
        LDX #$ff
        TXS
        INC $5010
        LDA $04
        BNE again
        INC $04
        STZ $02
        LDA #$51
        STA $03
again:  LDA #$0c
        STA $1000
        CLI
here:   BRA here
nmi:    PHA
        PHX
        PHY
        LDY #0
        LDX #0
each:   LDA $1000,X
        STA ($02),Y
        INY
        INX
        CPX #8
        BNE each
        CLC
        LDA $05
        ADC #$10
        STA $05
        ORA #$0c
        STA $1000
${['0800', '0801', '8123', 'bffe', 'c123', '7123', '6123', '0900', '06', ...(ym ? ['2001'] : [])].map((x, k) => `${x === '2001' ? '        LDA #14\n        STA $2000\n' : ''}        LDA $${x}\n        STA ($02),Y\n        INY\n${k < 0 ? '' : ''}`).join('')}${ym ? '        LDA #15\n        STA $2000\n        LDA $2001\n        STA ($02),Y\n        INY\n' : ''}        CLC
        TYA
        ADC $02
        STA $02
        LDA $03
        ADC #0
        STA $03
        PLY
        PLX
        PLA
        RTI
irq:    PHA
        INC $06
        LDA $05
        ORA #$0c
        STA $1000
        PLA
        RTI`;

// And on the others: it answers the 68000's order with the byte that the order names in a table, or how many IRQs there were, and chooses the next part of its ROM.
const ANSWERS = (r: (below: number) => number, answers: boolean): string => `
start:  SEI
        LDX #$ff
        TXS
        LDA #$0e
        STA $4000
        CLI
here:   BRA here
nmi:    PHA
        PHX
        PHY
        LDA $05
        CLC
        ADC #$10
        STA $05
        ORA #$06
        STA $4000
        ORA #$08
        STA $4000
        LDA $4000
        TAX
        AND #1
        BEQ counts
        LDA lows,X
        STA $08
        LDA highs,X
        STA $09
        LDA ($08)
        BRA gives
counts: LDA $06
gives:${answers ? '  STA $c000\n     ' : ''}  STA $1300,X
        PLY
        PLX
        PLA
        RTI
irq:    PHA
        INC $06
        LDA $05
        ORA #$0a
        STA $4000
        ORA #$0e
        STA $4000
        PLA
        RTI
${(() => { const at = Array.from({ length: 256 }, (_, k) => (k % 8 < 5 ? 0x8000 + r(0x4000) : k % 8 === 5 ? 0x1300 + r(256) : k % 8 === 6 ? 0x4001 + r(0x3000) : 0xc000 + r(0x1000))); return `lows:   .byte ${at.map((x) => x & 255).join(', ')}\nhighs:  .byte ${at.map((x) => x >> 8).join(', ')}`; })()}`;

// The boards' reads and writes other than pictures: in each vertical blank the 68000 writes to the chips and memories and gives the 65C02 an order, and reads them, the controls and what the 65C02
// answers; now and then it resets the 65C02. The controls change with every frame.
function busRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const m = mapOf(all, set), sound = soundOf(set), kept = stored(all, set, 'board')[22];
  const at = (does: number): number => m.port((x) => x >> 4 === does);
  const shared = m.page(12), memory = m.page(13), answers = m.page(15);
  const chips = [m.sprites, m.spritesY, m.spritesY + 0x400, m.spritesY + 0x600, m.palette, ...(m.layers ? [m.tiles[0], m.control[0]] : []), ...(sound === 0 ? [m.sound + 0x100, m.sound + 0x2000] : []), ...(shared > 0 ? [shared + 0x20, shared + 0x40] : [])];
  const keeps = [[], [0, 0x80, 0xff0], [0x100, 0x104, 0x108], [0, 0x80, 0x110]][kept];
  const blanks = Array.from({ length: frames }, (_, k): Write[] => [
    [at(6), r(256)], ...(at(8) > 0 ? [[at(8), r(256)] as Write] : []), ...(at(7) > 0 ? [[at(7), k % 10 === 8 ? 1 : 0] as Write] : []),
    ...(at(10) > 0 ? [[at(10), 0x0c | (r(2) << 6) | (r(4) === 0 ? 0x80 : 0)] as Write] : []),
    ...chips.map((x): Write => [x + 2 * r(3), r(65536)]), ...keeps.map((x): Write => [memory + x + 2 * r(3), r(65536)]), ...(kept === 3 ? [[memory + 0xf8, r(2) ? 0xa3 : r(256)] as Write] : []),
    ...Array.from({ length: 30 }, (): Write => [m.ram + 8, 0]),
  ]);
  const reads = [
    ...m.reads, ...chips.flatMap((x) => [x, x + 2, x + 4]), m.spritesY + 0x608, ...keeps.flatMap((x) => [memory + x, memory + x + 2, memory + x + 4]), ...(kept === 3 ? [0x100, 0x102, 0x104, 0x106, 0x108, 0x10a].map((x) => memory + x) : []),
    ...(answers > 0 ? [0, 2, 4, 0x1000, 0x2000, 0x1002, 0x3ffe].map((x) => answers + x) : []), m.page(1) + 0x100,
  ];
  const rom = Uint8Array.from({ length: extent(set, 'sub') }, () => r(256));
  sub(rom, sound === 2 ? ANSWERS(r, m.port((x) => (x & 15) === 11) > 0) : KEEPS(sound === 1));
  // Not the controls that turn the dials, which MAME turns by keys of its own, and no coins, whose contact MAME closes for five frames each time.
  const turning = [0, 0], turns = stored(all, set, 'turns');
  for (let k = 0; k < 48; k += 12) for (const w of turns.slice(k, k + 2)) if ((w & 0x40) === 0) turning[(w >> 4) & 1] |= 1 << (w & 15);
  return {
    name: `the bus, ${name}`, set: name, storages: { maincpu: program(m, blanks, reads), sub: rom }, frames,
    held: Array.from({ length: frames }, (_, k) => [0, 1].map((n) => (k === 0 ? 0 : r(65536) & 0xdfff & ~turning[n]))),
  };
}

const GAMES = ['tndrcade', 'twineagl', 'downtown', 'arbalest', 'metafox', 'calibr50', 'usclssic'];

export const DOWNTOWN: BoardCheck = {
  id: 'downtown-mame',
  machine: 'downtown',
  files: ['downtown/downtown', 'seta/seta', 'm68000/m68000', 'wdc65c02/wdc65c02', 'x1-001/x1-001', 'x1-010/x1-010', 'i8253/i8253', 'ym2203/ym2203', 'ym2612/ym2612', 'ay38910/ay38910', 'ym3812/ym3812', 'upd4701/upd4701', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: [
    ...['P1', 'P2', 'COINS', 'BUTTONS'].map((tag) => ({ tag, bits: 8 })), { tag: 'nothing', bits: 16 }, { tag: 'DSW', bits: 16 },
  ],
  frameTicks: () => 142858, // more than the longest
  memory: (set, all) => {
    const m = mapOf(all, set);
    return [
      { storage: 'board.ram', bytes: 2, cpu: ':maincpu', from: m.ram, to: m.ram + 0x3eff }, // the end of the first 16 KiB is the stack
      ...(soundOf(set) === 2 ? [{ storage: 'sound.regs', at: 0x300, bytes: 1 as const, cpu: ':sub', from: 0x1300, to: 0x13ff }] : [{ storage: 'shared', bytes: 1 as const, cpu: ':sub', from: 0x5000, to: 0x57ff }]),
    ];
  },
  sound: (_rate, _right, _set, of) => {
    const full = (v: number): number => Math.max(-1, Math.min(1, (v * 546) / 2 ** 23));
    return of === 'YM2203' ? { first: 1, strobe: 'fm.strobe', signals: ['fm.fm'], mix: ([v]) => Math.trunc(Math.fround(Math.fround(v / 32768) * Math.fround(0.35)) * 32767) }
      : of === 'YM3812' ? { first: 1, strobe: 'opl_strobe', signals: ['opl.level'], mix: ([v]) => Math.trunc((v / 65536) * 32767) }
      : { first: 2, strobe: 'strobe', signals: ['sound.left', 'sound.right'], mix: ([l, r]) => Math.trunc(((full(l) + full(r)) / 2) * 32767) };
  },
  runs: (all) => [
    ...GAMES.map((name, k) => picture(all, name, 1 + k, 30)), ...GAMES.map((name, k) => busRun(all, name, 21 + k, 40)),
    soundRun(all, 'twineagl', 31, 60), voicesRun(all, 'calibr50', 32, 60), chipRun(all, 'tndrcade', 'YM2203', 33, 60), chipRun(all, 'tndrcade', 'YM3812', 34, 60),
  ],
  seen: [
    { pictures: '77e6e1c826ba74353864587242ce33450f43c9efb7429cf32e05928bea2baff7', memory: '3ea7ee6dc07cddc95dfc1272c823caa8d16217856738383c6b220d4427ef446e' },
    { pictures: 'ddc219f45ba8c6d83dcdb0edcad5d8cb9dd69eeb92049968200e3a8ffdfb078c', memory: '37db9a4e5f1b91efe14f05d473dc0b293afce8263967f12b57785789739b56db' },
    { pictures: 'f48b17ecda81c7cdc913a3f7ed0078a2c8b029739013e912e36da2e968ca1abf', memory: '37db9a4e5f1b91efe14f05d473dc0b293afce8263967f12b57785789739b56db' },
    { pictures: '48338df2731f074c3efd345470e29211b405052bf757eddc32d64648f0ff251b', memory: '37db9a4e5f1b91efe14f05d473dc0b293afce8263967f12b57785789739b56db' },
    { pictures: 'ac94150607344630ce405530c6166c1c3cfa752bff59764a754e92c779091f8d', memory: '37db9a4e5f1b91efe14f05d473dc0b293afce8263967f12b57785789739b56db' },
    { pictures: 'f00a8db2386c6da01af10a6f33f62dd2a4c7fc1712d9943815268220c8f8b7d7', memory: 'f5c9481e85edac9665abdabf137573bc46d8fd89155712f8d03a4b2fa757b532' },
    { pictures: 'e750d1d3f0795b3241c345e2f20e9e344d7092a7d7aa63cd2bc323dc469e9736', memory: '3122b68a52764c556a60eb35c8c32863189d0ddddb49af0029f08251f30ad94f' },
    { pictures: '9d7fff07db9003d741aa36c2c4b7095e2697ca9f3bc900f29475a38f54217bf6', memory: '3512febb377039a85b40f8d5bf4ed02b53547457c69c52e0a5eb633f6cc50cd3' },
    { pictures: 'f96d53b2d7ebd44569037ca0b9c1498ae26813fe07c077fdc88c5ed2d98dcd09', memory: 'e07dd504ca3ceb8632ff4bd8fa069f9192063b8ac6984d5f832b8556264290cb' },
    { pictures: '3eac88616180c458a639e1e12a53398ed57e62574106d7c07d89c99c37085ede', memory: '0ea13b08abde92bd26f35f1bf2dda894978b74dca2f8e2014993a72a41ee0567' },
    { pictures: 'a007fecdbccc9c55f3faa784c2732dcfdd7db9afaa5971d906bd0057925e43dd', memory: '9bc72db2c76a348cafe500ad0096c730f427ab3b6a6a4791da645882a5558acd' },
    { pictures: '970e7a3ec6c2c2f47965c1ed82770fb53060b52f0f125dc3984742d33c40ed4f', memory: '3a90fb16555ae0e1e8c2d9c2395b051bdfe409a288608a2b1106af89648aebef' },
    { pictures: 'd6746d46644f0bc72236faa1792d57e8a4f5c9a997b7312214a4e0d160db136e', memory: '5f7ac69158ab287a6e4fc20d208aab670687e0ad2ce148db1dc19efde9b37d64' },
    { pictures: '74ce8070b69c602cb32d92ba12bfae465417a2dd886c3a7a655e12cf4ebb9d96', memory: '3a944abc7dcf46340907a191abb5e043e66cfef17e47865ec6a10b2809755750' },
    { pictures: '0c3b31bf3c9f4adec11e2b736e84b254cf3c5b4a89b9bc96f72987c48d27c7fa', memory: 'e3f081183c48e587b8a605d8991db55ba008f06fd305330486448888c9f7c0c5', sound: '6ca63eaf913f1000f582bc160ae3a79a0dcfa788417db19d146b01ab3e2d3c00' },
    { pictures: '0c3b31bf3c9f4adec11e2b736e84b254cf3c5b4a89b9bc96f72987c48d27c7fa', memory: '5338e09937d2fb29920906122997508e89ef0695cf776debd418e0b4fcdb323d', sound: '85e8cc1a40d53a5cf4d128aabd026e01cb093a67b35099ce854164a62b9cb2c0' },
    { pictures: '2b13ad472815b2317c55b6cd9070a9343919c7443f4312c0c95b53011f3fd7e8', memory: '8bdbc57290b696e5c8d1f5a78db185aeabd807d645bac3409e160d4ce997eda4', sound: '8ac25c7cb146a711f5f1c950124f76ce365cc978a4c33f45ccdfaa787149f4dd' },
    { pictures: '2b13ad472815b2317c55b6cd9070a9343919c7443f4312c0c95b53011f3fd7e8', memory: '8bdbc57290b696e5c8d1f5a78db185aeabd807d645bac3409e160d4ce997eda4', sound: '235cbd88c1d0c173ae362f93e59939f9456fe522f36e62bf0f511c5ea7192f87' },
  ],
};

export const downtownMame = checkOf(DOWNTOWN);
