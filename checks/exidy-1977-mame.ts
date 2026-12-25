// Exidy's board of 1977 (machines/exidy-1977) against MAME's own driver for it, as checks/mame-board.ts compares a board: programs of UGM's own for the 6502,
// whose pictures, sprites and sounds come from random bytes in their ROMs.

import { assemble } from '../test/asm6502.ts';
import { random } from './m68k-blanks.ts';
import { checkOf, type BoardCheck, type BoardRun } from './mame-board.ts';

type Random = (below: number) => number;
const bytes = (r: Random, count: number): Uint8Array => Uint8Array.from({ length: count }, () => r(256));
const TABLE = 0x1200;

// The storages: the program's ROM with `source` from 1000 on, a table at 1200, and random bytes elsewhere; characters of which one in `share` is lit; and sprites.
function storages(r: Random, name: string, source: string, table: ArrayLike<number>, share = 4): Record<string, Uint8Array> {
  const robot = name === 'robotbwl';
  const maincpu = new Uint8Array(0xf000);
  const first = robot ? 0xf000 : 0x1000; // Robot Bowl's ROM is at F000 alone, and the last 512 bytes of the others' there again
  const rom = bytes(r, 0x1000);
  rom.set(Uint8Array.from(table), TABLE - 0x1000);
  for (const [a, b] of assemble(`table = ${first + TABLE - 0x1000}\n        .org ${first}\n${source}\n        .org ${first + 0xffa}\n        .word start, start, irq\n`).bytes) rom[a - first] = b;
  if (!robot) maincpu.set(rom, 0);
  maincpu.set(robot ? rom : rom.subarray(0xe00), robot ? 0xe000 : 0xee00);
  const characters = Uint8Array.from({ length: 0x800 }, (_, i) => (i < 8 || r(share) ? 0 : r(256)));
  return { maincpu, characters, sprites: bytes(r, robot ? 0x20 : 0x200) };
}

const isLow = (name: string): boolean => name === 'circus' || name === 'ripcord';

// The program waits for the vertical blank to begin, whose bit in the DIP switches' byte is 0 in it on two of the boards.
const blank = (name: string, label: string): string => {
  const [shown, begun] = isLow(name) ? ['BPL', 'BMI'] : ['BMI', 'BPL'];
  return `
${label}1: BIT $c000
        ${shown} ${label}1
${label}2: BIT $c000
        ${begun} ${label}2
`;
};

// The pictures: at the start of each vertical blank the program writes 20 bytes to where its table says: the sprite's place and number, and characters. It also keeps how
// many interrupts there have been. No sprite reaches the 8 pixels right of the picture, which MAME never clears.
function pictureRun(name: string, seed: number, share: number, frames = 40): BoardRun {
  const r = random(seed);
  const table: number[] = [];
  for (let k = 0; k < frames; k++) {
    const list = [[0x2000, r(256)], [0x3000, 8 + r(248)], [0x8000, r(128)]];
    while (list.length < 20) list.push([0x4000 + r(0x400), r(256)]);
    table.push(...list.flatMap(([a, v]) => [a & 0xff, a >> 8, v]));
  }
  const all = storages(r, name, `
at      = $10
to      = $12
start:  SEI
        LDX #$ff
        TXS
first:  BIT $c000
        ${isLow(name) ? 'BPL' : 'BMI'} first
        LDA $d000
        LDA #<table
        STA at
        LDA #>table
        STA at+1
        LDX #0
        CLI
next:   ${blank(name, 'wait')}
        LDY #0
write:  LDA (at),Y
        STA to
        INY
        LDA (at),Y
        STA to+1
        INY
        LDA (at),Y
        STY $14
        LDY #0
        STA (to),Y
        LDY $14
        INY
        CPY #60
        BNE write
        CLC
        TYA
        ADC at
        STA at
        BCC same
        INC at+1
same:   LDA $20
        STA $40,X
        INX
        JMP next
irq:    INC $20
        BIT $d000
        RTI
`, table, share);
  return { name: `the pictures, ${name}`, set: name, storages: all, frames, held: [] };
}

// The bus: at the start of each vertical blank the program keeps how often, in eights, it went round its loop since the last, the controls, the DIP switches, the paddle,
// and what is where nothing is.
function busRun(name: string, seed: number, frames = 30): BoardRun {
  const r = random(seed);
  const all = storages(r, name, `
start:  SEI
        LDX #$ff
        TXS
        LDA #0
        TAX
        STA $11
next:   LDA #0
        STA $10
        STA $11
shown:  INC $10
        BNE near
        INC $11
near:   BIT $c000
        ${isLow(name) ? 'BPL' : 'BMI'} shown
begun:  INC $10
        BNE near2
        INC $11
near2:  BIT $c000
        ${isLow(name) ? 'BMI' : 'BPL'} begun
        LDA $10
        LSR $11
        ROR A
        LSR $11
        ROR A
        LSR $11
        ROR A
        STA $40,X
        LDA $a000
        STA $60,X
        LDA $c000
        STA $80,X
        LDA $d000
        STA $a0,X
        LDA ${0x4400 + r(0x3c00)}
        ORA $8000
        ORA $a001
        ORA ${0xd001 + r(0x1fff)}
        STA $c0,X
        INX
        JMP next
irq:    RTI
`, []);
  const held = Array.from({ length: frames }, () => [r(0x4000) & (isLow(name) ? ~0x0c : ~0), r(0x4000)]); // MAME's paddle is not turned
  return { name: `the bus, ${name}`, set: name, storages: all, frames, held };
}

// The loudspeaker: random bytes to 8000, at random times, of which the first turns its level on.
function soundRun(name: string, seed: number): BoardRun {
  const r = random(seed);
  const table = [name === 'robotbwl' ? 8 : 0x10, ...Array.from({ length: 255 }, () => r(128) & (name === 'robotbwl' ? 0x7f : 0x70))]; // the others' low bits would change the sprite while MAME waits for the picture's end
  const all = storages(r, name, `
start:  SEI
        LDX #0
next:   LDA table,X
        STA $8000
        LDA table+$100,X
        TAY
wait:   DEY
        BNE wait
        INX
        JMP next
irq:    RTI
`, [...table, ...bytes(r, 256)]);
  return { name: `the loudspeaker, ${name}`, set: name, storages: all, frames: 25, held: [], sound: { rate: 705562, samples: 280000 } };
}

export const EXIDY_1977: BoardCheck = {
  id: 'exidy-1977-mame',
  machine: 'exidy-1977',
  files: ['exidy-1977/exidy-1977', 'mos6502/mos6502', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: ['INPUTS', 'DSW'].map((tag) => ({ tag, bits: 8 })),
  frameTicks: () => 12400,
  memory: () => [{ storage: 'ram', bytes: 1, cpu: ':maincpu', at: 0x40, from: 0x40, to: 0x1ef }],
  // MAME plays the level through its circuit's filters, which UGM leaves to the loudspeaker: here they are applied to UGM's level as MAME does it.
  sound: (rate, _right, set) => {
    const share = (r: number, c: number): number => 1 - Math.exp(-1 / rate / (r * c));
    const robot = set.name === 'robotbwl';
    const [low, high] = [share(10e3, 0.47e-6), robot ? share(10e3 + 22e3, 0.1e-6) : share(50e3, 0.1e-6)];
    let begun = false, smooth = 0, held = 0;
    return {
      first: 2, strobe: 'cpu.rdy', signals: ['level'],
      mix: ([v]) => {
        const on = (v & 1) === 1;
        begun ||= on;
        smooth = robot ? smooth + ((on ? 30000 : 0) - smooth) * low : on || !begun ? 0 : 20000;
        const out = smooth - held;
        held += out * high;
        return Math.trunc(Math.fround(Math.fround(out / 32768) * (robot ? 1 : 0.5)) * 32767);
      },
    };
  },
  runs: () => [pictureRun('circus', 501, 40), pictureRun('robotbwl', 502, 4), pictureRun('crash', 503, 4), pictureRun('ripcord', 504, 40),
    busRun('circus', 505), busRun('robotbwl', 506), busRun('crash', 507), busRun('ripcord', 508), soundRun('circus', 509), soundRun('robotbwl', 510)],
  seen: [
    { pictures: '83447561e873a0ca42842c7f9bb55e70dc0f76f87b622a42956f96d74a9cf72b', memory: '0731a6e5a45a181fd38948224674bc833806e331c2c2f56b64b9f8dba7240a2c' },
    { pictures: '9afb6b14016a8f15c150398bc39ec4b8f8e029bc5bbed51ec5944623ed609066', memory: '1fe2373734955e60c172999142934b52e69ba7ab9039b3c18ea54082ba32afcd' },
    { pictures: 'ca50d6b95e098e0a0fd05863d8c19d034f15778afaad66e4d46586f0d33e4dfa', memory: '7b16569947d9436dcf33fdb70a42edc3d53080fa29562d88a1f5d6ccc2d80f94' },
    { pictures: '820ab5b08d4ee77c4a6e19a6480c6fd0581d0899de3e58ca98b3e6a9751a10bd', memory: '9ac13a5ef5d818244da54d7a86bc9d09e598a3aa26883f1ae410982975b44f10' },
    { pictures: '813bba10d00c3a6f006623b00e19ee48f4ffc83f71681921809b41eefafb1cbd', memory: '5d6492d0d8b0aab6c11fa532344fb725ff1e4fca492456c20f9240074ccb57d1' },
    { pictures: '01a4003b70e980421c08a768c5628aee0c3d4b5367439589ff82517383f92819', memory: 'af67f8f997d91c5535fda89688b2c28cc5e7c017d6847589898669c02c8e65b7' },
    { pictures: '09c340eaf68628c019c7bb8fd3b8c0d395ec22f8748cedc876f0fc8e1a78bdc3', memory: '6aff301251a8a74681fe524b020cb4a313e7551b3f83ce85e8416cf03a861d64' },
    { pictures: 'c78efe4c7254430e109294a056f4b39b286fa92a16fa74a152c1f6a452478e69', memory: 'a5ada5198a30f4fb50c6dcc2334c7a118444b6463d9551238dd03f860cc22b32' },
    { pictures: '212dc747ffd9a910bf6ce3e851810ac20e53948fa67146ffdb0958c7d498d16b', memory: '1fe2373734955e60c172999142934b52e69ba7ab9039b3c18ea54082ba32afcd', sound: 'd2dd861315f41abfef19b14f1a2889bb66a7fe79d99af553b21d3c14e4cdc32c' },
    { pictures: 'b911409e337e80c6d6bad6bc258be6a2727832f036baccf22aa1c5431690d5e9', memory: '1fe2373734955e60c172999142934b52e69ba7ab9039b3c18ea54082ba32afcd', sound: '15e890fa8be823727a54cec38f621809ff145690b148f726b31146ca449be80d' },
  ],
};

export const exidy1977Mame = checkOf(EXIDY_1977);
