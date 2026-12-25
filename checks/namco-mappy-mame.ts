// Namco's boards of Super Pac-Man, Mappy and Phozon (machines/namco-mappy) against MAME's own driver for them, as checks/mame-board.ts compares a board: programs of UGM's own for their 6809s, that take what
// they do from lists and random bytes in the ROMs.

import { assemble6809 } from './asm6809.ts';
import { random } from './m68k-blanks.ts';
import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import type { Sets } from '../web/sets.ts';

type Random = (below: number) => number;
const bytes = (count: number, one: (i: number) => number): Uint8Array => Uint8Array.from({ length: count }, (_, i) => one(i));
const word = (n: number): number[] => [n >> 8, n & 0xff];
const hex = (n: number): string => `$${n.toString(16)}`;
function put(rom: Uint8Array, code: Map<number, number>): Uint8Array {
  for (const [at, b] of code) rom[at] = b;
  return rom;
}

const videoOf = (all: Sets, name: string): number => Number(/VIDEO = (\d)/.exec(setOf(all, name).root)![1]);
// `work`: a page of RAM that nothing shows; `sprites`: the first of the three places of the sprites; `watchdog`: what keeps it from resetting the board.
const MAPS = [
  { work: 0x800, layer: 0x800, sprites: 0xf80, ram: 0x2000, watchdog: 0x8000 },
  { work: 0x1000, layer: 0x1000, sprites: 0x1780, ram: 0x2800, watchdog: 0x8000 },
  { work: 0x800, layer: 0x800, sprites: 0xf80, ram: 0x2000, watchdog: 0x7000 },
];
// The main switches, at 5000 on: twice the switch's number, and 1 more to switch it on.
const OFF = 0x5000, ON = 0x5001;
const ENDS = `        STA ${hex(OFF + 2)}
        STA ${hex(ON + 2)}`; // the processor's interrupt, by switching it off and on again

const LIST = 0xc000, SOURCE = 0xd400, PROGRAM = 0xe000; // of the game's processor; a list and random bytes

// Tiles or sprites in groups of 16 bytes: each group nothing, all one byte, or random.
function patterns(r: Random, count: number, nothing: number): Uint8Array {
  const out = new Uint8Array(count).fill(nothing);
  for (let i = 0; i < count; i += 16) {
    const how = r(8), one = r(256);
    if (how >= 3) for (let k = 0; k < 16; k++) out[i + k] = how < 5 ? one : r(256);
  }
  return out;
}

// The pictures. The list says what the 6809 does in each vertical blank: bytes for registers, and blocks of random bytes of the ROM for the video memory. At first it fills the layer's memory; then every blank changes the
// sprites, some tiles, how far the layer scrolls and, now and then, which way round the picture is.
function pictureRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const set = setOf(all, name);
  const video = videoOf(all, name);
  const b = MAPS[video];
  const r = random(seed);
  const rom = bytes(0x10000, () => r(256));
  const list: number[] = [];
  const copy = (to: number, dozens: number): void => { list.push(2, ...word(to), ...word(SOURCE + r(PROGRAM - SOURCE - 12 * dozens)), dozens); };
  let blanks = 0;
  const next = (): void => { list.push(0); blanks++; };
  for (let done = 0; done < b.layer; done += 480, next()) copy(Math.min(done, b.layer - 480), 40);
  for (let n = 0; blanks < frames; n++, next()) {
    const turned = n % 5 === 4 ? 1 : 0;
    for (const k of [0, 1, 2]) copy(b.sprites + 0x800 * k - (k === 0 ? 0 : 4), 11);
    if (n % 4 === 0) copy(r(b.layer - 48), 4);
    const writes: [number, number][] = [[[0x2000, turned], [OFF + 4 + turned, 0], [0x1f7f, turned]][video] as [number, number]];
    if (video === 1) writes.push([0x3800 + r(0x800), r(256)]);
    list.push(1, writes.length, ...writes.flatMap(([at, value]) => [...word(at), value]));
  }
  if (list.length > SOURCE - LIST) throw new Error('too long a list');
  rom.set(list, LIST);
  put(rom, assemble6809(`
        .org ${hex(PROGRAM)}
start:  ORCC #$50
        LDS #${hex(b.work + 0xf0)}
        LDA #${hex(b.work >> 8)}
        TFR A,DP
        LDX #${hex(LIST)}
        STX <0
${ENDS}
frame:  CWAI #$ef
        ORCC #$50
        STA ${hex(b.watchdog)}
        LDX <0
next:   LDA ,X+
        BEQ done
        DECA
        BEQ bytes
        LDU ,X++
        LDD ,X++
        STD <2
        LDA ,X+
        STX <6
        LDS <2
        STA <4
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
        LDS #${hex(b.work + 0xf0)}
        LDX <6
        BRA next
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
${ENDS}
        RTI
        .org $fff8
        .word irq, start, start, start
`));
  return {
    name: `pictures, ${name}`, set: name, frames, held: [],
    storages: {
      maincpu: rom, characters: patterns(r, extent(set, 'characters'), video === 1 ? 255 : 0), sprites: patterns(r, extent(set, 'sprites'), 0),
      // the colours at which a tile or a sprite is not drawn come more often than the others
      proms: bytes(extent(set, 'proms'), (i) => (r(4) === 0 && i >= (video === 2 ? 0x300 : 0x20) ? (video === 0 && i < 0x120 ? 0 : 15) : r(256))),
    },
  };
}

// The bus. One after the other, in each frame, the game's processor, the sound's and, on Phozon, the third follow a list in their ROMs of writes and reads at random addresses, of which each keeps all that it has read, and gives the
// turn to the next by a byte that both can reach. Each counts its interrupts.
const STEPS = 20, SOUND_STEPS = 10, TURNS = 42; // in a frame, and the frames of the lists
type Area = [first: number, bytes: number, writes?: 'never' | 'always'];
const steps = (r: Random, areas: Area[], count: number): number[] => Array.from({ length: count }, () => {
  const [first, size, writes] = areas[r(areas.length)];
  return [...word(first + r(size)), r(256), writes === 'never' ? 0 : writes === 'always' ? 128 : r(2) * 128];
}).flat();
// What a 6809 does with its list: `state` has where it goes on in the list, where it keeps the next byte, and how many steps are left.
const follow = (state: number, count: number): string => `
steps:  LDX ${hex(state)}
        LDU ${hex(state + 2)}
        LDA #${count}
        STA ${hex(state + 4)}
next:   LDY ,X++
        LDD ,X++
        TSTB
        BPL read
        STA ,Y
read:   LDA ,Y
        STA ,U+
        DEC ${hex(state + 4)}
        BNE next
        STX ${hex(state)}
        STU ${hex(state + 2)}
        RTS
`;
// Another processor than the game's: it waits until the byte `turn` is another than the one it saw last, follows its list, and passes the turn on.
function other(r: Random, areas: Area[], count: number, state: number, kept: number, turn: number, passes: number | null, stack: number, ends: number): Uint8Array {
  const rom = bytes(0x10000, () => r(256));
  rom.set(steps(r, areas, count * TURNS), 0xf000);
  return put(rom, assemble6809(`
        .org $f800
start:  ORCC #$50
        LDS #${hex(stack)}
        LDX #$f000
        STX ${hex(state)}
        LDX #${hex(kept)}
        STX ${hex(state + 2)}
        CLR ${hex(state + 5)}
        CLR ${hex(state + 6)}
        STA ${hex(ends + 1)}
        ANDCC #$ef
wait:   LDA ${hex(turn)}
        CMPA ${hex(state + 5)}
        BEQ wait
        STA ${hex(state + 5)}
        LBSR steps
${passes === null ? '' : `        INC ${hex(passes)}\n`}        BRA wait
irq:    STA ${hex(ends)}
        STA ${hex(ends + 1)}
        INC ${hex(state + 6)}
        RTI
${follow(state, count)}
        .org $fff8
        .word irq, start, start, start
`));
}

function busRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const video = videoOf(all, name);
  const b = MAPS[video];
  const set = setOf(all, name);
  const r = random(seed);
  const maincpu = bytes(0x10000, () => r(256));
  const kept = b.work + 0x100;
  const areas: Area[] = [
    [0, b.layer], [b.ram - 0x400, 0x400], [0x4040, 0x60], [0x4000, 0x1000, 'never'], [0x4800, 0x20], [0xc000, 0x4000, 'never'],
    ...([[[0x2000, 0x800], [0x2000, 1, 'never']], [[0x3800, 0x800], [OFF + 4, 2, 'always']], [[OFF + 14, 2, 'always']]] as Area[][])[video],
  ];
  maincpu.set(steps(r, areas, STEPS * TURNS), LIST);
  const TOKEN = 0x4100, state = b.work;
  put(maincpu, assemble6809(`
        .org ${hex(PROGRAM)}
start:  ORCC #$50
        LDS #${hex(b.work + 0xf0)}
        LDX #${hex(LIST)}
        STX ${hex(state)}
        LDX #${hex(kept)}
        STX ${hex(state + 2)}
        CLR ${hex(TOKEN)}
        CLR ${hex(TOKEN + 1)}
        STA ${hex(ON + 10)}
        STA ${hex(ON + 12)}
        STA ${hex(ON + 6)}
${ENDS}
frame:  CWAI #$ef
        ORCC #$50
        STA ${hex(b.watchdog)}
        LBSR steps
        INC ${hex(TOKEN)}
        BRA frame
irq:
${ENDS}
        INC ${hex(state + 6)}
        RTI
${follow(state, STEPS)}
        .org $fff8
        .word irq, start, start, start
`));
  // The 15XX's memory: its registers, 40 to 9F for the game's processor, A0 to FF for the sound's, 100 and 101 whose turn it is, 110 to 13F the sound processor's own, 200 on what it keeps.
  const storages: Record<string, Uint8Array> = {
    maincpu, sub: other(r, [[0xa0, 0x60], [0, 0x800, 'never'], [0xf000, 0x1000, 'never']], SOUND_STEPS, 0x110, 0x200, 0x100, 0x101, 0x140, video === 2 ? 0x3fe : 0x2000),
    proms: new Uint8Array(extent(set, 'proms')),
  };
  if (video === 2) storages.sub2 = other(r, [[0, 0x800], [0x1c00, 0x300], [0xa200, 0x200], [0x4040, 0x60], [0x4000, 0x800, 'never'], [0xe000, 0x2000, 'never']], STEPS, 0xa000, 0xa400, 0x4101, null, 0xa1f0, 0xa1fe);
  return { name: `the bus, ${name}`, set: name, frames, held: Array.from({ length: frames }, (_, k) => [0, 1].map(() => (k === 0 ? 0 : r(65536)))), storages };
}

// The chips that read the controls and count the coins. In each vertical blank the 6809 keeps what their 32 cells hold and then writes what is in the list to all of them; now and then it holds the chips in reset for a frame. The
// controls change with every frame.
function chipsRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const set = setOf(all, name);
  const video = videoOf(all, name);
  const b = MAPS[video];
  const r = random(seed);
  const maincpu = new Uint8Array(0x10000);
  const kinds = { superpac: [56, 56], pacnpal: [56, 59], grobda: [58, 56], phozon: [58, 56], mappy: [58, 58], motos: [56, 56] }[name]!;
  const orders: Record<number, number[]> = { 56: [0, 1, 2, 4, 4, 4, 4, 4, 7, 8, 9, 9, 15], 58: [0, 1, 2, 3, 3, 3, 3, 3, 4, 4, 5, 5, 5, 15], 59: [0, 3, 3, 3, 9] };
  const list: number[] = [];
  for (let k = 0; k < frames; k++) {
    list.push(k % 16 < 1 ? 0 : 1); // the chips' reset
    for (const kind of kinds) {
      const order = k % 16 === 1 && kind !== 59 ? 2 : orders[kind][r(orders[kind].length)];
      list.push(...bytes(8, () => r(256)), order);
      // coins and credits: 1 to 3 credits, and seldom one more; cell 9 in the coins' order mostly lets the start switches go, and in the switches' never has bit 2, which on two boards works the coin lock that is not described
      list.push(...(order === 2 ? [r(4) + 8 * r(2), 1 + r(3), 1 + r(3) + 8 * r(2), 1 + r(3), r(16), r(16), r(16)] : [r(3) === 0 || order !== (kind === 58 ? 3 : 4) ? (order === 1 ? r(16) & 11 : r(16)) : 0, ...bytes(6, () => r(16))]));
    }
  }
  const at = 0x10000 - 0x800 - list.length;
  if (at < LIST) throw new Error('too long a list');
  maincpu.set(list, at);
  put(maincpu, assemble6809(`
        .org $f800
start:  ORCC #$50
        LDS #${hex(b.work + 0xf0)}
        LDX #${hex(at)}
        LDU #0
        STA ${hex(ON + 8)}
${ENDS}
frame:  CWAI #$ef
        ORCC #$50
        STA ${hex(b.watchdog)}
        LDY #$4800
        LDB #16
keep:   LDA ,Y+
        ASLA
        ASLA
        ASLA
        ASLA
        STA ,U
        LDA 15,Y
        ANDA #$0f
        ORA ,U
        STA ,U+
        DECB
        BNE keep
        CMPU #${hex(b.layer - 16)}
        BLO room
        LDU #${hex(b.work + 0x100)}
room:   LDA ,X+
        BNE runs
        STA ${hex(OFF + 8)}
        BRA write
runs:   STA ${hex(ON + 8)}
write:  LDY #$4800
        LDB #32
cell:   LDA ,X+
        STA ,Y+
        DECB
        BNE cell
        BRA frame
irq:
${ENDS}
        RTI
        .org $fff8
        .word irq, start, start, start
`));
  // coins fall seldom enough for the credits to stay below 256
  const held = Array.from({ length: frames }, (_, k) => [0, 1].map(() => (k === 0 ? 0 : r(65536) & (r(3) === 0 ? 0xffff : 0xdfff))));
  return { name: `the chips, ${name}`, set: name, frames, held, storages: { maincpu, proms: new Uint8Array(extent(set, 'proms')) } };
}

// The sound. From the third vertical blank on, the 6809 follows a list of writes to the 15XX, each for the middle of a sample: the address, the byte, and how long to wait. A row takes 32 cycles, and 8 for each of its last byte.
const SECONDS = 0.0165; // a frame
function soundRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const maincpu = new Uint8Array(0x10000);
  const rows: number[] = [];
  while (rows.length < PROGRAM - LIST) {
    const k = [2, 3, 3, 4, 5, 6][r(6)];
    rows.push(...word(0x4000 + 8 * r(8) + k), k === 6 ? r(8) * 16 + r(4) * r(2) : r(256), 1 + r(80));
  }
  maincpu.set(rows, LIST);
  put(maincpu, assemble6809(`
        .org ${hex(PROGRAM)}
start:  ORCC #$50
        LDS #$10f0
        STA ${hex(ON + 6)}
${ENDS}
        LDX #2
frames: CWAI #$ef
        LEAX -1,X
        BNE frames
        ORCC #$50
        LDX #${hex(LIST)}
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
${ENDS}
        RTI
        .org $fff8
        .word irq, start, start, start
`));
  return {
    name: `the 15XX, ${name}`, set: name, frames, held: [], storages: { maincpu, waves: bytes(256, () => r(256)), proms: new Uint8Array(extent(setOf(all, name), 'proms')) },
    sound: { rate: 192000, skip: 4, samples: Math.floor(192000 * (frames - 1) * SECONDS) },
  };
}

export const NAMCO_MAPPY: BoardCheck = {
  id: 'namco-mappy-mame',
  machine: 'namco-mappy',
  files: ['namco-mappy/namco-mappy', 'namco-15xx/namco-15xx', 'namco-io/namco-io', 'm6809/m6809', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: [...['P1', 'P2', 'BUTTONS', 'COINS'].map((tag) => ({ tag, bits: 4 })), { tag: 'DSW1', bits: 8 }, { tag: 'DSW2', bits: 8 }, { tag: 'DSW0', bits: 4 }],
  frameTicks: () => 264 * 384,
  memory: (set, all) => {
    const video = videoOf(all, set.name);
    return [
      { storage: 'ram', bytes: 1, cpu: ':maincpu', from: 0, to: MAPS[video].ram - 1 }, { storage: 'voices.ram', bytes: 1, cpu: ':maincpu', from: 0x4000, to: 0x43ff },
      ...(video === 2 ? [{ storage: 'ram', at: 0x2000, bytes: 1 as const, cpu: ':sub2', from: 0xa000, to: 0xa7ff }] : []),
    ];
  },
  runs: (all) => [
    ...['pacnpal', 'grobda', 'mappy', 'todruaga', 'motos', 'phozon'].map((name, k) => pictureRun(all, name, 11 + k, 60)), ...['superpac', 'mappy', 'phozon'].map((name, k) => busRun(all, name, 31 + k, 40)),
    ...['superpac', 'pacnpal', 'grobda', 'mappy', 'motos', 'phozon'].map((name, k) => chipsRun(all, name, 41 + k, 200)), ...['todruaga', 'digdug2'].map((name, k) => soundRun(all, name, 51 + k, 30)),
  ],
  sound: () => ({ first: 2, strobe: 'step', signals: ['level'], mix: ([v]) => Math.trunc((v / 32768) * 32767) }),
  seen: [
    { pictures: '2e3668e9932b743eda9949085ce33240a7ef086bb0bae99a7dceddb082e75433', memory: '1c63845be41701dffda4eecfe16b4d62edfa78fe6e115541d8cfb3b192122f57' },
    { pictures: '771e7e969dbba64c4a9459f65d599c96d2cc76a256f39c8167be5d4bfd65529b', memory: '32da0602e1eed20a296124a64e8fd2fc95a49beb11d848d0b04aa51509343062' },
    { pictures: 'c2182941f144d8e23a61d5e613aa8efebef664d0ed73db2b7f29c38c54b9c7e1', memory: 'e207cbab6196c670d5e29227b92e999e0a5e1fbb2ae3bda3bcf326876a201b88' },
    { pictures: '546524dce6448276068cb13d3768bf51c506d590bdc97f94f3237f0e9cc67303', memory: 'f246f2a990150b7257b6e58ed582affc965a665b9cb9149beaab9805927ec6de' },
    { pictures: '271f8836f596b366c5fa59f49a8badc5fbe18cf0120728270959da7deaac8100', memory: '3c4637a6a89c52fc1119792033bf80da5c880c7bbd45cabe128e8c961353ab35' },
    { pictures: '0c015e2f38c0c6ec1dc27baf0682782580c355b2ae87df349061a83cab9f6721', memory: 'e93562f5eaec7275148fc49a9a1a0e07bbdab9f779e3b917c37caa329c45ec53' },
    { pictures: '4845f5b0aeaf0473275506754fac525ec7a4f1d788f9cd7a0604f4a51d744cf8', memory: '3c75e5f14f807fc4a64630e8e8d692f88545c58ca34bb640aa467c06f6e7af4a' },
    { pictures: '4845f5b0aeaf0473275506754fac525ec7a4f1d788f9cd7a0604f4a51d744cf8', memory: 'd0d3d5ea035fb3f78310ff4eec67bd40a52e04e479d9403c4461ceeb15e3290e' },
    { pictures: '4845f5b0aeaf0473275506754fac525ec7a4f1d788f9cd7a0604f4a51d744cf8', memory: '2a60db878ff8f47ee6d64cf19f51869717fb676ea080daaea280c20f822e6044' },
    { pictures: 'c4cf3e8a74043601916d851a0f3e0e10a2297de2b389023d133d4dd592e5d153', memory: 'da32670d873335006b84f17e058daa9f70ad442e9158b6dd751bdb8743ba97c7' },
    { pictures: 'c4cf3e8a74043601916d851a0f3e0e10a2297de2b389023d133d4dd592e5d153', memory: '73df44300557a487e8cdea1ca4c88967f83774ea04c922ac2890c7b69cf7f3be' },
    { pictures: 'c4cf3e8a74043601916d851a0f3e0e10a2297de2b389023d133d4dd592e5d153', memory: 'c08beea771fbb37972d39bed2191dfadc385988023894e19aad8b3b9525a19a0' },
    { pictures: 'c4cf3e8a74043601916d851a0f3e0e10a2297de2b389023d133d4dd592e5d153', memory: 'd80370f550312b13a51d880d4429700c9b35bf2c29d693e1fa31817740fc7474' },
    { pictures: 'c4cf3e8a74043601916d851a0f3e0e10a2297de2b389023d133d4dd592e5d153', memory: 'ee08306543615432993f746881a3586e43839bcee64f100c965fdee757842847' },
    { pictures: 'c4cf3e8a74043601916d851a0f3e0e10a2297de2b389023d133d4dd592e5d153', memory: 'c6b43d8c6ff432101de88899875f51f5b77d8caf6995c3f66208c7a908b8dccc' },
    { pictures: '447c3875ea603a963e831972727e9f0b1b99e924e728b6d2d82907f577f2cdbc', memory: '169ab7e60c8715d4af1d7ce0c4539fc8224b11d68f7690b2fcdfc76675cbf6cd', sound: 'c5fad3c48c6fd80feb4291e601d2af5737098b9e70a33b27a1196a07dc3d117f' },
    { pictures: '447c3875ea603a963e831972727e9f0b1b99e924e728b6d2d82907f577f2cdbc', memory: '2dc0b7cf322dc36e860b5a5faab3fab40760a0c5f52a6cda8f40e39866a41921', sound: '7cfb0cbe5e20e67bc1bd4c338db56d7810c288fcd8fd9f59f252b140678b82f4' },
  ],
};

export const namcoMappyMame = checkOf(NAMCO_MAPPY);
