// Namco's 8-bit boards of 1984 to 1987 (machines/namco-8bit) against MAME's own drivers for them, as checks/mame-board.ts compares a board: programs of UGM's own for
// their 6809s and their HD63701, that take what they do from lists and random bytes in the ROMs.

import { assemble6800 } from './asm6800.ts';
import { assemble6809 } from './asm6809.ts';
import { random } from './m68k-blanks.ts';
import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import type { GameSet, Sets } from '../web/sets.ts';

type Random = (below: number) => number;
const bytes = (count: number, one: (i: number) => number): Uint8Array => Uint8Array.from({ length: count }, (_, i) => one(i));
const word = (n: number): number[] => [n >> 8, n & 0xff];
const hex = (n: number): string => `$${n.toString(16)}`;
function put(rom: Uint8Array, code: Map<number, number>): void {
  for (const [at, b] of code) rom[at] = b;
}

// What the programs need to know of a game's board. `work`: a page of the first 6809's RAM that nothing shows; `waves`: where it has the C30; `layers`: the layers' and the characters' memory; `ack`: what it does at the
// start of an interrupt; `first`: at power-on, for what MAME's drivers leave as its own memory happens to be; `sub`: where the second 6809 has the layers and the sprites, and ends its interrupt.
type Board = { video: number; work: number; waves: number; layers: [at: number, bytes: number][]; ack: string; first?: string; sub?: { ack: number; layers?: number; sprites?: number }; mcu: { rom: number; io?: number; acks?: true; controls: 'port' | 'chosen' } };
const system86 = (sub: Board['sub'], rom: number, io: number): Board => ({
  video: 3, work: 0x4400, waves: 0x4000, layers: [[0, 0x4000]], ack: '        STA $8400', first: `        CLRA
${[0x9000, 0x9004, 0x9400, 0x9404].flatMap((at) => [0, 1, 2].map((k) => `        STA ${hex(at + k)}\n`)).join('')}`, sub, mcu: { rom, io, controls: 'port' },
});
const LETS = '        STA $7800\n        STA $7000';
const BARADUKE: Board = { video: 2, work: 0, waves: 0x4000, layers: [[0x2000, 0x2000], [0x4800, 0x800]], ack: '        STA $8800', mcu: { rom: 0x8000, controls: 'chosen' } };
const SKY_KID: Board = { video: 1, work: 0x4800, waves: 0x6800, layers: [[0x2000, 0x1000], [0x4000, 0x800]], ack: LETS, mcu: { rom: 0x8000, acks: true, controls: 'chosen' } };
const GAMES: Record<string, Board> = {
  pacland: { video: 0, work: 0x2000, waves: 0x6800, layers: [[0, 0x2000]], ack: LETS, mcu: { rom: 0x8000, acks: true, controls: 'port' } },
  skykid: SKY_KID, drgnbstr: SKY_KID, aliensec: BARADUKE, metrocrs: BARADUKE,
  hopmappy: system86({ ack: 0x9400 }, 0x8000, 0x2000), skykiddx: system86({ ack: 0x9400 }, 0x8000, 0x2000), roishtar: system86({ ack: 0xb000, layers: 0x4000, sprites: 0 }, 0x8000, 0x6000),
  genpeitd: system86({ ack: 0x8800, layers: 0, sprites: 0x4000 }, 0x4000, 0x2800), rthunder: system86({ ack: 0x8800, layers: 0x2000, sprites: 0 }, 0x4000, 0x2000), wndrmomo: system86({ ack: 0xc800, layers: 0x4000, sprites: 0x2000 }, 0x4000, 0x3800),
};
const has = (set: GameSet, storage: string): boolean => extent(set, storage) > 0;

const IDLE_6809 = assemble6809(`
        .org $ff00
start:  BRA start
        .org $fff8
        .word start, start, start, start
`);
const IDLE_MCU = assemble6800(`
        .org $f000
start:  SEI
wait:   BRA wait
        .org $fff8
        .word start, start, start, start
`);
const internal = (code: Map<number, number>): Uint8Array => {
  const rom = new Uint8Array(4096);
  for (const [at, b] of code) rom[at - 0xf000] = b;
  return rom;
};

// Tiles or sprites in groups of `group` bytes: each group nothing, all one byte, or random.
function patterns(r: Random, count: number, group: number, nothing: number): Uint8Array {
  const out = new Uint8Array(count).fill(nothing);
  for (let i = 0; i < count; i += group) {
    const how = r(8), one = r(256);
    if (how >= 3) for (let k = 0; k < group; k++) out[i + k] = how < 5 ? one : r(256);
  }
  return out;
}

// The pictures. A list says what the first 6809 does in each vertical blank: bytes for registers, and blocks of random bytes of the ROM for the video memories. At first it fills the layers' memory; then
// every blank changes the sprites and the registers. The sprites of VIDEO 2 and 3 are written where the drawing finds them, and not copied there (machines/namco-8bit/namco-8bit.ugm says why).
const LIST = 0xc000, PROGRAM = 0xe000;
function pictureRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const set = setOf(all, name);
  const b = GAMES[name];
  const r = random(seed);
  const rom = bytes(0x10000, () => r(256));
  const list: number[] = [];
  const source = (count: number): number[] => word(0x8000 + r(LIST - 0x8000 - count));
  const copy = (to: number, dozens: number): void => { list.push(2, ...word(to), ...source(12 * dozens), dozens); };
  const registers = (writes: [at: number, value: number][]): void => { list.push(1, writes.length, ...writes.flatMap(([at, value]) => [...word(at), value])); };
  let blanks = 0;
  const next = (): void => { list.push(0); blanks++; };
  for (const [at, count] of b.layers) for (let done = 0; done < count; done += 480, next()) copy(at + Math.min(done, count - 480), 40);
  for (let n = 0; blanks < frames; n++, next()) {
    const turned = n % 5 === 4 ? 1 : 0;
    if (b.video === 0) {
      registers([[0x3800 + r(2), r(256)], [0x3a00 + r(2), r(256)], [0x3c00, r(256)], [0x9000 + 0x800 * (1 - turned), 0]]);
      for (const at of [0x277c, 0x2f7c, 0x377c]) copy(at, 11);
    } else if (b.video === 1) {
      registers([[0x6000 + r(256), 0], [0x6200 + r(512), 0], [0xa000 + turned, r(256)]]);
      for (const at of [0x4f7c, 0x577c, 0x5f7c]) copy(at, 11);
    } else {
      const sprites = b.video === 3 ? 0x5800 : 0x1800;
      const scroll = (at: number): [number, number][] => [[at, r(4) === 0 ? 0x0c | r(2) : r(256)], [at + 1, r(256)], [at + 2, r(256)]];
      registers([
        ...(b.video === 3 ? [...scroll(0x9000), ...scroll(0x9004), ...scroll(0x9400), ...scroll(0x9404), [0x8800 + 0x400 * r(2), 0], [0xa000, r(256)]] as [number, number][] : [...scroll(0xb000), ...scroll(0xb004)]),
        [sprites + 0x7f4, r(256)], [sprites + 0x7f5, r(256)], [sprites + 0x7f6, turned], [sprites + 0x7f7, r(256)],
      ]);
      list.push(3, ...word(sprites + 16 * (n % 3 === 0 ? r(3) : 42 * (n % 3) + 1 - r(2)) + 10), ...source(6 * 42), 42);
    }
  }
  if (list.length > PROGRAM - LIST) throw new Error('too long a list');
  rom.fill(0, LIST, PROGRAM);
  rom.set(list, LIST);
  put(rom, assemble6809(`
        .org ${hex(PROGRAM)}
start:  ORCC #$50
        LDS #${hex(b.work + 0xf0)}
        LDA #${hex(b.work >> 8)}
        TFR A,DP
        LDX #${hex(LIST)}
        STX <0
${b.first ?? ''}${b.ack}
frame:  CWAI #$ef
        ORCC #$50
        LDX <0
next:   LDA ,X+
        BEQ done
        DECA
        BEQ bytes
        STA <4
        LDU ,X++
        LDD ,X++
        STD <2
        LDA ,X+
        STX <6
        LDS <2
        DEC <4
        BEQ copy
        LBRA sprites
copy:   STA <4
dozen:  PULS A,B,X,Y
        STD ,U
        STX 2,U
        STY 4,U
        PULS A,B,X,Y
        STD 6,U
        STX 8,U
        STY 10,U
        LEAU 12,U
        DEC <4
        BNE dozen
copied: LDS #${hex(b.work + 0xf0)}
        LDX <6
        BRA next
sprites:
        STA <4
sprite: PULS A,B,X,Y
        STD ,U
        STX 2,U
        STY 4,U
        LEAU 16,U
        DEC <4
        BNE sprite
        BRA copied
bytes:  LDB ,X+
byte:   LDU ,X++
        LDA ,X+
        STA ,U
        DECB
        BNE byte
        BRA next
done:   STX <0
        BRA frame
irq:
${b.ack}
        RTI
        .org $fff8
        .word irq, start, start, start
`));
  const storages: Record<string, Uint8Array> = { maincpu: rom, mcu: internal(IDLE_MCU) };
  if (b.sub) { storages.sub = new Uint8Array(0x10000); put(storages.sub, IDLE_6809); }
  const drawn = (storage: string, group: number, nothing: number): void => { if (has(set, storage)) storages[storage] = patterns(r, extent(set, storage), group, nothing); };
  drawn('characters', 16, b.video === 2 ? 255 : 0);
  // of a third of the tiles no pixel is drawn
  const clear = (storage: string, tiles: number, first: number, third: number, one: (tile: number, y: number) => [at: number, value: number]): void => {
    for (let n = 0; n < tiles; n++) if (r(3) === 0) {
      storages[storage].fill(255, first + 16 * n, first + 16 * n + 16);
      if (third >= 0) for (let y = 0; y < 8; y++) { const [at, value] = one(n, y); storages[storage][at] = value; }
    }
  };
  drawn('tiles', 16, 0);
  drawn('more_tiles', 16, 0);
  if (b.video === 2) { storages.tiles.fill(255, 0x8000); clear('tiles', 2048, 0, -1, () => [0, 0]); }
  if (b.video === 3) for (const storage of ['tiles', 'more_tiles']) { const count = extent(set, storage) / 24; clear(storage, count, 0, 0, (n, y) => [16 * count + 8 * n + y, 0]); }
  drawn('sprites', b.video >= 2 ? 8 : 4, b.video >= 2 ? 255 : 0);
  storages.proms = bytes(extent(set, 'proms'), (i) => (b.video < 2 && i >= (b.video === 0 ? 0x800 : 0x300) && r(4) === 0 ? 0x7f | (r(2) << 7) : r(256)));
  return { name: `pictures, ${name}`, set: name, frames, held: [], storages };
}

// The bus. One after the other, in each frame, the first 6809, the second, where a game has RAM for it, and the HD63701 follow a list in their ROMs of writes and reads at random addresses, of which each keeps all that it has read, and
// gives the turn to the next by a byte that both can reach. The controls change with every frame, and the HD63701 keeps them too. Each counts its interrupts. In one frame of the boards that can, the first 6809 holds the HD63701 in reset.
const STEPS = 24, TURNS = 42; // a 6809's in a frame, and the frames of the lists
const MCU_STEPS = 12;
type Area = [first: number, bytes: number, writes?: 'never' | 'always'];
function steps(r: Random, areas: Area[], count: number): number[] {
  return Array.from({ length: count }, () => {
    const [first, size, writes] = areas[r(areas.length)];
    return [...word(first + r(size)), r(256), writes === 'never' ? 0 : writes === 'always' ? 128 : r(2) * 128];
  }).flat();
}
// What a 6809 does with the list from its `list` on, with `work` its page of RAM: the list goes on at <0, and what is kept at <2.
const follow = `
steps:  LDX <0
        LDU <2
        LDA #${STEPS}
        STA <4
next:   LDY ,X++
        LDD ,X++
        TSTB
        BPL read
        STA ,Y
read:   LDA ,Y
        STA ,U+
        DEC <4
        BNE next
        STX <0
        STU <2
        RTS
`;
function busRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const set = setOf(all, name);
  const b = GAMES[name];
  const r = random(seed);
  const maincpu = bytes(extent(set, 'maincpu'), () => r(256));
  const layers: Area[] = b.layers.map(([at, count]): Area => [at, count]);
  const areas: Area[] = [...layers, ...layers, [b.waves, 0x3f0], [0x8000, 0x8000, 'never'], ...[
    [[0x2100, 0x700], [0x2c00, 0xc00], [0x4000, 0x2000, 'never'], [0x4000, 0x2000, 'never'], [0x3800, 2, 'always'], [0x3a00, 2, 'always'], [0x3c00, 1, 'always'], [0x9000, 0x1000, 'always'], [0x7000, 0x1000, 'always']],
    [[0x4900, 0x700], [0x5400, 0xc00], [0, 0x2000, 'never'], [0, 0x2000, 'never'], [0x6000, 0x100, 'always'], [0x6200, 0x200, 'always'], [0xa000, 2, 'always'], [0x9000, 0x1000, 'always'], [0x7000, 0x1000, 'always']],
    [[0x100, 0x700], [0xc00, 0x1400], [0x1ff0, 8], [0x6000, 0x2000, 'never'], [0xb000, 3, 'always'], [0xb004, 3, 'always']],
    [[0x5500, 0xb00], [0x5ff0, 8], [0x6000, 0x2000, 'never'], [0x6000, 0x2000, 'never'], [0x6000, 0x800, 'always'], [0x6800, 0x200, 'always'], [0x9003, 1, 'always'], [0x8800, 0x800, 'always'], [0xa000, 1, 'always'],
      ...[0x9000, 0x9004, 0x9400, 0x9404].map((at): Area => [at, 3, 'always'])],
  ][b.video] as Area[]];
  maincpu.set(steps(r, areas, STEPS * TURNS), LIST);
  const kept = b.work + 0x800, token = b.waves + 0x3f0;
  put(maincpu, assemble6809(`
        .org ${hex(PROGRAM + 0x1000)}
start:  ORCC #$50
        LDS #${hex(b.work + 0xf0)}
        LDA #${hex(b.work >> 8)}
        TFR A,DP
        LDX #${hex(LIST)}
        STX <0
        LDX #${hex(kept)}
        STX <2
${b.first ?? ''}        LDA #1
${b.video === 0 ? '        STA $3c00' : b.video === 1 ? '        STA $9000' : '        STA $9003\n        STA $6800'}
${b.ack}
frame:  CWAI #$ef
        ORCC #$50
${b.video < 2 ? `        LDA <5
        CMPA #25
        BNE goes
        STA $8800
        LDX #20
stops:  LEAX -1,X
        BNE stops
        STA $8000` : ''}
goes:   LBSR steps
${b.video < 2 ? '        STA $7000' : ''}
        INC <$f8
        INC ${hex(token)}
        BRA frame
irq:
${b.ack}
        INC <5
        RTI
${follow}
        .org $fff8
        .word irq, start, start, start
`));
  const storages: Record<string, Uint8Array> = { maincpu };
  if (b.sub) {
    const { ack, layers: at, sprites } = b.sub;
    storages.sub = bytes(0x10000, () => r(256));
    if (at === undefined || sprites === undefined) put(storages.sub, IDLE_6809);
    else {
      const window: Area[] = name === 'rthunder' ? [[0x6000, 0x2000, 'never'], [0x6000, 0x2000, 'never'], [0xd803, 1, 'always']] : [];
      storages.sub.set(steps(r, [[at, 0x4000], [at, 0x4000], [sprites + 0x1500, 0xb00], [0x8000, 0x8000, 'never'], ...window], STEPS * TURNS), LIST);
      put(storages.sub, assemble6809(`
        .org ${hex(PROGRAM + 0x1000)}
start:  ORCC #$50
        LDS #${hex(sprites + 0x10f0)}
        LDA #${hex((sprites + 0x1000) >> 8)}
        TFR A,DP
        LDX #${hex(LIST)}
        STX <0
        LDX #${hex(sprites + 0x1100)}
        STX <2
        LDA #1
${name === 'rthunder' ? '        STA $d803' : ''}
        STA ${hex(ack)}
        ANDCC #$ef
wait:   LDA ${hex(sprites + 0x4f8)}
        CMPA <6
        BEQ wait
        STA <6
        LBSR steps
        BRA wait
irq:    STA ${hex(ack)}
        INC <5
        RTI
${follow}
        .org $fff8
        .word irq, start, start, start
`));
    }
  }
  // The HD63701's RAM: what it keeps from `log` on, its own page `own`.
  const [own, log, free] = b.video === 3 ? [0x1f00, 0x1800, 0x1400] : [0xc700, 0xc000, 0xc600];
  const { rom, io, acks, controls } = b.mcu;
  const inputs: Area[] = b.video === 0 ? [[0xd000, 4, 'never'], [0xd000, 4, 'never']] : io ? [0x20, 0x20, 0x30, 0x30].map((k): Area => [io + k, 2, 'never']) : b.video === 2 ? [[0x1105, 1, 'never']] : [];
  const mcu = bytes(4096, () => r(256));
  const roms: Area = b.video < 2 ? [rom, 0x2000, 'never'] : name === 'roishtar' ? [0x2000, 0x2000, 'never'] : [rom, rom === 0x4000 ? 0x8000 : 0x4000, 'never'];
  mcu.set(steps(r, [...inputs, [0x1000, 0x3f0], [free, b.video === 3 ? 0x400 : 0x100], roms, ...(name === 'roishtar' ? [[0x8000, 0x4000, 'never'] as Area] : [])], MCU_STEPS * TURNS), 0);
  const keep = `
        LDX <$84
        STAA 0,X
        INX
        STX <$84
`;
  for (const [at, value] of assemble6800(`
        .org $fa00
start:  SEI
        LDS #$ff
        LDAA #${b.video === 1 || b.video === 2 ? '$ff\n        STAA <0\n        LDAA #$c1\n        STAA <2' : '7\n        STAA <0\n        CLR $0002'}
        LDX ${hex(own)}
        STX <$80
        LDX ${hex(own + 2)}
        STX <$84
        BNE again
        LDX #$f000
        STX <$80
        LDX #${hex(log)}
        STX <$84
again:
${acks ? '        STAA $4000' : ''}
        CLI
wait:   LDAA $13f0
        CMPA ${hex(own + 6)}
        BEQ wait
        STAA ${hex(own + 6)}
        LDAA #${MCU_STEPS}
        STAA <$86
next:   LDX <$80
        LDD 2,X
        LDX 0,X
        TSTB
        BPL read
        STAA 0,X
read:   LDAA 0,X
${keep}
        LDD <$80
        ADDD #4
        STD <$80
        DEC $0086
        BNE next
${controls === 'port' ? `        LDAA <2\n${keep}` : `        LDAA #$60
        STAA <$87
choose: LDAA #$ff
        STAA <0
        LDAA <$87
        STAA <2
        CLR $0000
        LDAA <2
${keep}
        INC $0087
        LDAA <$87
        CMPA #$68
        BNE choose
        LDAA #$ff
        STAA <0
        LDAA #$c1
        STAA <2`}
        LDX <$80
        STX ${hex(own)}
        LDX <$84
        STX ${hex(own + 2)}
        JMP wait
irq:    INC ${hex(own + 5)}
${acks ? '        STAA $6000\n        STAA $4000' : ''}
        RTI
        .org $fff8
        .word irq, start, start, start
`)) mcu[at - 0xf000] = value;
  storages.mcu = mcu;
  for (const storage of ['mcusub', 'characters', 'tiles', 'more_tiles', 'proms']) if (has(set, storage)) storages[storage] = bytes(extent(set, storage), () => r(256));
  storages.sprites = bytes(extent(set, 'sprites'), () => (b.video < 2 ? r(256) : 255));
  const held = Array.from({ length: frames }, (_, k) => [0, 1].map(() => (k === 0 ? 0 : r(65536))));
  return { name: `the bus, ${name}`, set: name, frames, held, storages };
}

// The sound. From the third vertical blank on, the first 6809 follows a list of writes to the C30 or the 63701X, or the HD63701 one to the YM2151, each for the middle of a sample. A row of the first 6809's list is the address, the byte, and
// how long to wait: it takes 32 cycles, and 8 for each of the last byte.
const SECONDS = 0.0165; // a frame
function playedRun(all: Sets, what: string, name: string, frames: number, rows: number[][], more: Record<string, Uint8Array>, sound: BoardRun['sound'], first = 0): BoardRun {
  const set = setOf(all, name);
  const b = GAMES[name];
  const maincpu = new Uint8Array(0x10000);
  maincpu.set(rows.flat(), 0x8000);
  put(maincpu, assemble6809(`
        .org ${hex(PROGRAM)}
start:  ORCC #$50
        LDS #${hex(b.work + 0xf0)}
${b.first ?? ''}
${b.ack}
        LDX #2
frames: CWAI #$ef
        LEAX -1,X
        BNE frames
        ORCC #$50
        LDA #${first + 1}
late:   DECA
        BNE late
        LDX #$8000
next:
        LDY ,X++
        LDD ,X++
        STA ,Y
        CLRA
        TFR D,Y
wait:   LEAY -1,Y
        BNE wait
        BRA next
irq:
${b.ack}
        RTI
        .org $fff8
        .word irq, start, start, start
`));
  const sub = new Uint8Array(0x10000);
  put(sub, IDLE_6809);
  return { name: `${what}, ${name}`, set: name, frames, held: [], storages: { maincpu, ...(b.sub ? { sub } : {}), mcu: internal(IDLE_MCU), ...more }, sound };
}
const ROWS = 0x1000;

function wavesRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const at = GAMES[name].waves;
  const rows: number[][] = Array.from({ length: 256 }, (_, i) => [...word(at + i), r(256), 1]);
  while (rows.length < ROWS) {
    const k = r(8);
    rows.push([...word(at + 0x100 + 8 * r(8) + k), k === 0 ? r(16) : k === 1 ? r(16) * 16 + r(4) * r(2) : k === 4 ? r(16) + (r(6) === 0 ? 128 : 0) : r(256), 1 + r(80)]);
  }
  return playedRun(all, 'the C30', name, frames, rows, {}, { of: 'waves', rate: 192000, skip: 4, samples: Math.floor(192000 * (frames - 1) * SECONDS) });
}

function voiceRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const set = setOf(all, name);
  const r = random(seed);
  const rows: number[][] = [];
  while (rows.length < ROWS) {
    const v = 4 * r(2);
    rows.push([0x62 + v, 0, (r(name === 'wndrmomo' ? 4 : 2) << 6) | (r(20) === 0 ? 0 : 1 + r(31)), 28], [0x60 + v, 0, r(256), 28 + 32 * r(7)]);
    for (let k = r(3) * r(8); k > 0; k--) rows.push([0x64, 0, 0, 220]); // nothing there
  }
  const samples = bytes(extent(set, 'samples'), () => r(256));
  return playedRun(all, 'the 63701X', name, frames, rows, { samples }, { of: 'voice', rate: 6000, samples: Math.floor(6000 * (frames - 1) * SECONDS) }, 18);
}

function fmRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const { rom, io } = GAMES[name].mcu;
  const r = random(seed);
  const cycles = (1536000 * 64) / 3579545; // of the HD63701 in a sample
  let time = 2 * 25344 + FIRST_ROW;
  const rows: number[][] = [];
  const write = (at: number, value: number, samples = 1): void => {
    let n = 1; // a row takes 27 + 6 n cycles, and writes in its 16th
    const off = (t: number): number => Math.abs((((t + 16) / cycles) % 1) - 0.5);
    while (27 + 6 * n < samples * cycles || off(time + 27 + 6 * n) > 0.12) n++;
    rows.push([at, value, ...word(n)]);
    time += 27 + 6 * n;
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
  const mcu = internal(assemble6800(`
        .org $f000
start:  SEI
        LDS #$ff
        LDAA #2
        STAA <$80
        CLI
frames: LDAA <$80
        BNE frames
        SEI
        LDX #${hex(rom)}
next:   LDAA 0,X
        STAA ${hex(io!)}
        LDAA 1,X
        STAA ${hex(io! + 1)}
        LDD 2,X
wait:   SUBD #1
        BNE wait
        LDAB #4
        ABX
        BRA next
irq:    DEC $0080
        RTI
        .org $fff8
        .word irq, start, start, start
`));
  return playedRun(all, 'the YM2151', name, frames, [], { mcu, mcusub: Uint8Array.from(rows.slice(0, ROWS).flat()) }, { of: 'fm', rate: 55930, samples: Math.floor(55930 * (frames - 1) * SECONDS) });
}
const FIRST_ROW = 65; // about how many cycles after the vertical blank the HD63701's first row begins
const sample = (v: number): number => Math.trunc(Math.min(1, Math.max(-1, Math.fround(v))) * 32767);

const PICTURES = ['pacland', 'skykid', 'drgnbstr', 'aliensec', 'metrocrs', 'hopmappy', 'skykiddx', 'roishtar', 'genpeitd', 'rthunder', 'wndrmomo'];
const BUSES = ['pacland', 'skykid', 'drgnbstr', 'aliensec', 'metrocrs', 'hopmappy', 'roishtar', 'genpeitd', 'rthunder', 'wndrmomo'];

export const NAMCO_8BIT_BOARD: BoardCheck = {
  id: 'namco-8bit-mame',
  machine: 'namco-8bit',
  files: ['namco-8bit/namco-8bit', 'namco-63701x/namco-63701x', 'namco-c30/namco-c30', 'm6809/m6809', 'm6800/m6800', 'm6800/m6803', 'ym2151/ym2151', 'ym3812/ym3812', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: [
    { tag: 'DSWA', bits: 8 }, { tag: 'DSWB', bits: 8 }, { tag: 'EDGE', or: ['BUTTON2'], bits: 8 }, { tag: 'IN0', or: ['SYSTEM'], bits: 8 }, { tag: 'IN1', or: ['P1'], bits: 8 }, { tag: 'IN2', or: ['P2'], bits: 8 }, { tag: 'nothing', bits: 16 },
  ],
  frameTicks: () => 264 * 384,
  memory: (set) => {
    const b = GAMES[set.name];
    const main = b.video === 3 ? ':cpu1' : ':maincpu';
    const of = (at: number, from: number, count: number, cpu = main) => ({ storage: 'ram', at, bytes: 1 as const, cpu, from, to: from + count - 1 });
    const waves = { storage: 'waves.ram', bytes: 1 as const, cpu: main, from: b.waves, to: b.waves + 0x3ff };
    if (b.video === 0) return [of(0, 0, 0x2000), of(0x4000, 0x2000, 0x1800), waves, of(0x6800, 0xc000, 0x800, ':mcu')];
    if (b.video === 1) return [of(0, 0x2000, 0x1000), of(0x6000, 0x4000, 0x800), of(0x4000, 0x4800, 0x1800), waves, of(0x6800, 0xc000, 0x800, ':mcu')];
    if (b.video === 2) return [of(0x4000, 0, 0x2000), of(0, 0x2000, 0x2000), waves, of(0x6000, 0x4800, 0x800), of(0x6800, 0xc000, 0x800, ':mcu')];
    return [of(0, 0, 0x4000), waves, of(0x4400, 0x4400, 0x1c00), of(0x6c00, 0x1400, 0xc00, ':mcu')];
  },
  runs: (all) => [
    ...PICTURES.map((name, k) => pictureRun(all, name, 11 + k, 90)), ...BUSES.map((name, k) => busRun(all, name, 31 + k, 40)),
    wavesRun(all, 'pacland', 51, 30), wavesRun(all, 'aliensec', 52, 30), wavesRun(all, 'hopmappy', 53, 30), fmRun(all, 'hopmappy', 54, 30), voiceRun(all, 'rthunder', 55, 40), voiceRun(all, 'wndrmomo', 56, 40),
  ],
  sound: (_rate, _right, set, of) => (of === 'waves' ? { first: 1, strobe: 'waves.step', signals: ['waves.left'], mix: ([v]) => sample((v / 32768) * (GAMES[set.name].video === 3 ? 0.5 : 1)) }
    : of === 'fm' ? { first: 1, strobe: 'ym.step', signals: ['ym.right'], mix: ([v]) => sample((v / 32768) * Math.fround(0.6)) }
    : { first: 1, strobe: 'voice.step', signals: ['voice.left', 'voice.right'], mix: ([l, r]) => sample((l + r) / 32768) }),
  seen: [
    { pictures: 'be54f3f066b8fc25080d7373354df5654aab1e5eec3a34054c56aab58d0a1312', memory: '1fd2f78d7cc6e43df791914f9cb6bc592fd7382664bfd730ba90fca56d1885f4' },
    { pictures: 'b0e486484b8d7663c84ee41e19131d897bf84de08810c5fabe9c0465da339b56', memory: '79c3a3bd0eefa55da9f4c6e185a1240f1e9c13c6b0d8edc8b9c1f72e0b0b9082' },
    { pictures: '06fb33462145cf8e7136f3cd2a470727f34df775db48fccdb04730d31279d7ce', memory: '719e92a2f2dad98fbddac6a90aef7092ef436094c945027835f7c0550fa82084' },
    { pictures: '54c058fc46eb038c66f799a4aeb180f33e948e8fd66aa949cd9b100f5319ea30', memory: '5e4d86676f10c5fcfc792ebe835d4134371ea1a4cbbdb651af11b5e0e10d82e6' },
    { pictures: 'c0e329de9268aace819ad342534ccf24c2dcbd2660e11752f165fd63041e2fc5', memory: 'ae6b23c822be1a2e2f25724d6715c6f672250b6ad958fdd7fcc263370366d79a' },
    { pictures: '80452bd617a98f930acc7c68ebcd2bfb50f9c32551c119d18a156c367d77e93b', memory: '80eb48e08cb397ccc3a185d4f57402bc1b6c695a7d2f94dc5996380266b04275' },
    { pictures: 'c4ea346fb15836bd79182a5f072d6e9e0cc544487b06aa289f078fca48b70dbe', memory: 'b285c1103ebb09e379b6889f28a8512fa35a95e7466e86f80d23143e68f8850b' },
    { pictures: 'c29b0cfe70802d60c5387381877af7cd9ec6f4d607ce71db394947ff4baae9e1', memory: 'fe8150d434c01fb507119283f2577482b336f9bf28a6276ab22a17d883ac24a0' },
    { pictures: 'bd552d54204f82c079881552fe0c23eb7ff9b2731e305b661ce3c961212e5643', memory: '111ec4721356f180f8eaf6048696ccd7fcede65d1297786753653163182ba5ce' },
    { pictures: '82ca46f61ba0188092c13f1e70f72fdf577395bd35125d8db52c12ebf58af4cf', memory: 'f8122a7307f1be1ce09a1672f911d8cdb2068e551395d6bb7ce5baa05a1e9608' },
    { pictures: '7670fd389d04b0c4c94be65a242a2aff0863762db60c726bc42c186785f3c26a', memory: 'f0e6ee785032e3912d4df315a97adfe5efdc3c13e2c1ab40e34fcdbc947a4d5d' },
    { pictures: 'c6dcbad86153fec46e31584cbd336c0d14da0a3aae8629e0f5738f6b352a60bc', memory: 'f15f8021f6ebe8ed847f97808e02d88661368ca1267060b7a4971887295fa0e9' },
    { pictures: 'ca13af3e028bb10029c724cfb7447c59250f2f242a22b0cc4ad1497da760a502', memory: 'c64f0f27687d79302bbab63ca8ce46866f109b859a62513618b58c18c6948281' },
    { pictures: '8d1f503f781b9e245c6ea00a42eaf093f682e33497559a69c80e79757933832f', memory: '203a27680cc9174bc58fb4711d806b7d6e323d9f7b3b7d620df73931b8227ec9' },
    { pictures: 'f73348a1559a44be9e00220cdaeecb911600159088c018adb343f4fa61f1598a', memory: '544cbe67c81d6f25ab064abb9df2ed54d34fd132ab6386a89e7e596ea190d727' },
    { pictures: 'a03bd01940e491418a0d0cf9936006a5fe65d54deb6358b1d2b9e642ef433a05', memory: 'bb10b37add686cd14de962140e06fcc2b1d0c235352c778d96ae6ce909bf1b6e' },
    { pictures: 'ceb08ae450980a7a91707612bb95344d14ba545c2fcf9c410d8a2a532b64686a', memory: 'cd2dd05be6bcdbf5cdf256802f86e40b40f76e6c5bfd8e4e6ee1fdb0a4745fc7' },
    { pictures: 'fcecb3b48e463e915bebcbf2677434a1118d5586f39572bbff398862e9097fb2', memory: '45a4269de6647dbb2c4b7af4683951d349991e2ec990c4d28d203f8fb9c8c454' },
    { pictures: 'eff792bb9bee85305099a40c135d622c9f4a79fa7df06d717286fe79b5fad04a', memory: 'ddf492651560d4847671af942464194b507606f12b80d62ac33bb412b5d758ac' },
    { pictures: '28ffd7bf405ade69a953a412bccd888e70e5424ca325dc2e6cee16f69304bca1', memory: '99d6776e35408d8df409b494da2a962f8d51e1e68134384f328ab25267ac1217' },
    { pictures: '64146b0440bf5fbddc6ea65e4d04dddbf8584df92739083ce44b792768a2b957', memory: '5ef83f6dd597847ccb671a5828ca0bc22ff2babd76e160500ceaa0a928ed6d1a' },
    { pictures: '447c3875ea603a963e831972727e9f0b1b99e924e728b6d2d82907f577f2cdbc', memory: '9cd5357fa58ab9cb40aa794df48974a84bc366266a2da97c6500a78b069778e4', sound: '1f508c6bbc70d1fb096d8db8d421770aecdfa68dd4b48e4bf68c72f98ab293b5' },
    { pictures: '447c3875ea603a963e831972727e9f0b1b99e924e728b6d2d82907f577f2cdbc', memory: '3d4e5a3491ce2e4b93e9b39169c79e080dd9a6eeb4a1038541de254aa2a2567e', sound: 'ec201c18642e6833521aae38a0c573b431afe476e1eefae59db923c57b4781e5' },
    { pictures: '447c3875ea603a963e831972727e9f0b1b99e924e728b6d2d82907f577f2cdbc', memory: '87730033512b69c343535751714ad8255e8c34e07a0277666ee543c349b12f53', sound: 'bf80b04c85f3cb03fc1d61468719de7c7d633090ccd8861cda82f9281c2fb3ab' },
    { pictures: '447c3875ea603a963e831972727e9f0b1b99e924e728b6d2d82907f577f2cdbc', memory: 'f9c8f6d7f6bb546b19bb54ddeea12a4c24a5741796025db92c87999741ce60c4', sound: '3e50bb49541982002a76bfb217343d309a9e80f036e8f3c6c6f7b28e1e908f9d' },
    { pictures: '4845f5b0aeaf0473275506754fac525ec7a4f1d788f9cd7a0604f4a51d744cf8', memory: 'f9c8f6d7f6bb546b19bb54ddeea12a4c24a5741796025db92c87999741ce60c4', sound: 'af577cac848a2061d7c604460ada5aa4c6762b927fc2678866a439177b743fdd' },
    { pictures: '4845f5b0aeaf0473275506754fac525ec7a4f1d788f9cd7a0604f4a51d744cf8', memory: 'f9c8f6d7f6bb546b19bb54ddeea12a4c24a5741796025db92c87999741ce60c4', sound: 'fb51f2a39794c4b058f7a1f318178740c7dae656e64a4c1c39ddffc123eb4983' },
  ],
};

export const namco8bitMame = checkOf(NAMCO_8BIT_BOARD);
