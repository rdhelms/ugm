// Exidy's Vertigo board (machines/vertigo) against MAME's own driver for it, as checks/mame-board.ts compares a board: programs of UGM's own for the 68000
// and the sound board's MC6809. The lines are compared by checks/vertigo-vectors-mame.ts, and here the board runs with one of that check's programs.

import { BOARDS } from './arcade-boards.ts';
import { abs, an, Asm68k, d, imm, ind, post } from './asm68k.ts';
import { assemble6809 } from './asm6809.ts';
import { speechRun } from './exidy-440-mame.ts';
import { random } from './m68k-blanks.ts';
import { checkOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import { lines, promsOf } from './vertigo-vectors-mame.ts';

type Random = (below: number) => number;

const ROM = 0x800000, STACK = 0x1ffc, TIMER = 0x6000;
const KEPT = 0x3000; // where a program keeps what it read, 4 KiB in a circle

// A program from the ROM's start on: its first 8 bytes are also at 0, and the other vectors, from 8 on in the RAM, are what it puts there itself.
function program(handlers: Partial<Record<number, string>>, code: (a: Asm68k) => void): Uint8Array {
  const a = new Asm68k(ROM);
  a.dcl(STACK, 'start');
  a.label('stuck').b('ra', 'stuck');
  a.label('start').moveToSr(imm(0x2700)).lea(abs(8), 0).move('w', imm(61), d(0));
  a.label('vector').move('l', imm('stuck'), post(0)).db('f', 0, 'vector');
  a.lea(abs(0x100), 0).move('w', imm(0xfbf), d(0)); // the rest of the RAM, and the one of the lines
  a.label('clear').clr('l', post(0)).db('f', 0, 'clear');
  for (const [level, label] of Object.entries(handlers)) a.move('l', imm(label!), abs(4 * (24 + Number(level))));
  code(a);
  return a.bytes();
}

const IDLE = (a: Asm68k): void => { a.label('idle').b('ra', 'idle'); };
const STILL = Uint8Array.from({ length: 0x2000 }, (_, i) => (i < 0x1ff0 ? 0x20 : i % 2 === 0 ? 0xe0 : 0)); // BRA to itself is 20 FE
STILL[1] = 0xfe;

const bytes = (r: Random, count: number, first: Uint8Array = new Uint8Array(0)): Uint8Array => Uint8Array.from({ length: count }, (_, i) => first[i] ?? r(256));
const storages = (r: Random, maincpu: Uint8Array, more: Record<string, Uint8Array> = {}): Record<string, Uint8Array> => ({
  maincpu: bytes(r, 0x14000, maincpu), vectorrom: bytes(r, 0x10000), proms: promsOf(lines(1 + r(1000)).program), audiocpu: STILL, samples: bytes(r, 0x14000), ...more,
});

const word = (a: Asm68k, value: number, at: number): void => { a.move('w', imm(value), abs(at)); };
// A control word, and a count, low byte first.
const count = (a: Asm68k, counter: number, mode: number, value: number): void => {
  word(a, (counter << 6) | 0x30 | (mode << 1), TIMER + 6);
  word(a, value & 0xff, TIMER + 2 * counter);
  word(a, value >> 8, TIMER + 2 * counter);
};

// The bus: at each end of the counter 0, whose interrupt it is, the program writes words and bytes at random places, then reads places of every kind. A coin's interrupt keeps the coins, and that of
// a conversion's end what it gave. MAME does not turn the yoke and the throttle, so no control that does is held.
function busRun(seed: number, frames: number): BoardRun {
  const r = random(seed);
  const WRITES = [0x0400, 0x0600, 0x2100, 0x2fe0, 0x7000, 0x73e0, 0x10800, 0x11000, 0x7400, 0x12000, 0x8000, 0x820000];
  const WORDS = [0, 2, 4, 6, 0x10000, 0x10006, 0x400, 0x600, 0x10400, 0x10800, 0x800, 0x11000, 0x12100, 0x2100, 0x2fe0, 0x6008, 0x7000, 0x73e0, 0x7400, 0x8000, 0x4030, 0x4032, 0x5030, 0x4040, 0x504e, 0x4050, 0x4060, 0x4070, 0x4080,
    0x4090, 0x4130, 0x4430, 0x800000, 0x800100, 0x81fffe, 0x820000, 0x900000, 0x12340, 0x1000000 - 2];
  const BYTES = [1, 0x400, 0x401, 0x2101, 0x4030, 0x4031, 0x4040, 0x4041, 0x7000, 0x7001, 0x800101];
  const maincpu = program({ 2: 'converted', 4: 'timer', 6: 'coin' }, (a) => {
    a.lea(abs('list'), 5).lea(abs(KEPT), 4).lea(abs(0x0800), 3).lea(abs(0x0c00), 2);
    count(a, 0, 0, 3700);
    a.label('wait').stop(0x2000).b('ra', 'wait');
    a.label('timer').move('w', imm(0x30), abs(TIMER + 6)).move('w', imm(3700 & 0xff), abs(TIMER)).move('w', imm(3700 >> 8), abs(TIMER));
    a.move('w', imm(11), d(1));
    a.label('writes').move('l', post(5), an(0)).move('w', post(5), ind(0)).move('l', post(5), an(0)).move('b', post(5), ind(0)).move('b', post(5), d(0)).db('f', 1, 'writes');
    for (const at of WORDS) a.move('w', abs(at), post(4));
    for (const at of BYTES) a.move('b', abs(at), post(4)).move('b', imm(0), post(4));
    a.move('w', post(5), d(0)).lea(abs(0x4000), 0).adda(d(0), 0).move('w', ind(0), post(4)); // starts a conversion
    a.move('l', an(4), d(0)).andi('l', 0x3fff, d(0)).ori('l', KEPT, d(0)).move('l', d(0), an(4));
    a.rte();
    a.label('converted').move('w', abs(0x4010), post(3)).rte(); // fewer than 200
    a.label('coin').move('w', abs(0x4020), post(2)).rte();
    a.label('list');
    for (let k = 0; k < 12 * frames; k++) {
      a.dcl(WRITES[r(WRITES.length)] + 2 * r(16)).dcw(r(65536));
      a.dcl(WRITES[r(WRITES.length)] + r(32)).dcw(r(65536));
      if (k % 12 === 11) a.dcw(2 * r(3));
    }
  });
  return { name: `the bus ${seed}`, set: 'topgunnr', storages: storages(r, maincpu), frames, held: Array.from({ length: frames }, (_, k) => (k === 0 ? [0, 0] : [r(65536) & 0xff30, r(65536)])) };
}

// The three counters, with no interrupt: 300 times a control word and a count for one of them, a while, and how far it counts in another while. MAME begins to count one of its clocks later than
// machines/i8253, which follows the data sheet, so no value itself is kept.
function timerRun(seed: number): BoardRun {
  const r = random(seed);
  const maincpu = program({}, (a) => {
    a.lea(abs(KEPT - 0x1000), 4);
    const value = (i: number, n: number): void => {
      word(a, i << 6, TIMER + 6);
      a.move('b', abs(TIMER + 2 * i + 1), d(n)).move('b', abs(TIMER + 2 * i + 1), d(4)).lsl('w', 0, 4).andi('w', 0xff, d(n)).or('w', d(4), n);
    };
    for (let k = 0; k < 300; k++) {
      const i = r(3);
      count(a, i, 2 + r(2), 20000 + r(40000));
      const wait = (name: string): void => { a.move('w', imm(20 + r(r(4) === 0 ? 4000 : 200)), d(0)).label(`${name}${k}`).db('f', 0, `${name}${k}`); };
      wait('first');
      value(i, 1);
      wait('second');
      value(i, 2);
      a.sub('w', d(2), 1).move('w', d(1), post(4));
    }
    IDLE(a);
  });
  return { name: `the counters ${seed}`, set: 'topgunnr', storages: storages(r, maincpu), frames: 60, held: [] };
}

// Both processors: the counter 1 gives the sound board an interrupt, whose program marks each; the 68000 gives it a command, waits until that was read, and keeps how it went; now and then it holds the
// other's RESET for a while.
function meetingRun(seed: number): BoardRun {
  const r = random(seed);
  const maincpu = program({}, (a) => {
    count(a, 1, 2, 1000);
    a.lea(abs(KEPT), 4);
    a.move('w', imm(20000), d(0)).label('first').db('f', 0, 'first');
    for (let k = 0; k < 90; k++) {
      if (k % 30 === 20) {
        word(a, r(65536) & ~2, 0x4070);
        a.move('w', imm(3000), d(0)).label(`held${k}`).db('f', 0, `held${k}`);
        word(a, r(65536) | 2, 0x4070);
        a.move('w', imm(9000), d(0)).label(`begun${k}`).db('f', 0, `begun${k}`);
      }
      if (r(4) === 0) a.move('b', imm(r(256)), abs(0x4050)); // not a command: the high byte
      word(a, r(65536), 0x4050);
      a.move('w', abs(0x4040), post(4));
      a.move('w', imm(1500 + r(2000)), d(0)).label(`turn${k}`).db('f', 0, `turn${k}`);
      a.move('w', abs(0x5040), post(4));
    }
    IDLE(a);
  });
  const audiocpu = new Uint8Array(0x2000);
  for (const [at, b] of assemble6809(`
        .org $f000
start:  ORCC #$50
        LDS #$bf00
        LDX $b000
        BNE again
        LDX #$a000
again:  LDU $b002
        BNE marks
        LDU #$a400
marks:  STA $9800
        LDA $8800
        LDD #$1234
        STD ,X++
        STX $b000
        STU $b002
        ANDCC #$af
wait:   BRA wait
firq:   PSHS A,X ; may come while the other interrupt's program runs
        LDX $b000
        LDA $8800
        STA ,X+
        STX $b000
        PULS A,X
        RTI
irq:    LDA #$5a
        LDU $b002
        STA ,U+
        STU $b002
        STA $9800
        RTI
        .org $fff0
        .word start, start, start, firq, irq, start, start, start
`)) audiocpu[at - 0xe000] = b;
  return { name: 'both processors', set: 'topgunnr', storages: storages(r, maincpu, { audiocpu }), frames: 100, held: [] };
}

// The sound board's voices, as checks/exidy-440-mame.ts plays them.
function soundRun(seed: number, right?: true): BoardRun {
  const r = random(seed);
  const { storages: { audiocpu, samples }, ...rest } = speechRun(seed, right);
  return { ...rest, set: 'topgunnr', storages: storages(r, program({}, IDLE), { audiocpu, samples }) };
}

export const VERTIGO: BoardCheck = {
  id: 'vertigo-mame',
  machine: 'vertigo',
  files: ['vertigo/vertigo', 'vertigo/vector', 'vector-monitor/vector-monitor', 'exidy-440/sound', 'm6809/m6809', 'm68000/m68000', 'i8253/i8253', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: BOARDS.find((b) => b.machine === 'vertigo')!.ports,
  frameTicks: () => 133334,
  lines: true,
  memory: () => [
    { storage: 'board.ram', at: 8, bytes: 2, cpu: ':maincpu', from: 8, to: 0x1eff }, { storage: 'board.lines', bytes: 2, cpu: ':maincpu', from: 0x2000, to: 0x3fff },
    { storage: 'board.kept', bytes: 2, cpu: ':maincpu', from: 0x7000, to: 0x73ff }, { storage: 'board.sounds.ram', bytes: 1, cpu: ':440audio:audiocpu', from: 0xa000, to: 0xbdff },
  ],
  sound: (_, right) => ({ first: -1, strobe: 'board.strobe', signals: [right ? 'right' : 'left'], mix: ([v]) => (v === 32767 ? v : Math.trunc(Math.fround(Math.fround(v / 32768) * 32767))) }),
  runs: () => [busRun(901, 90), busRun(902, 90), timerRun(903), timerRun(904), meetingRun(905), soundRun(906), soundRun(908, true)],
  seen: [
    { memory: 'a6329cf7f01a3278eda2a0db5ee34934b4ba4c4d62b8b20bfaf33049c21e5b9f' },
    { memory: '1eee261c47395081e1e5ff42eb5e30003903a4929d71fee1550551924b0b501c' },
    { memory: '6e8b6eceff694b698fa023760cb2a0012b9f9305f0985e066c62dcef8fe4ad3a' },
    { memory: '38e2f7767186604bbc7c8c53756ed5b087e66fd35847d97f73b6176bba280a71' },
    { memory: '3b398de993db6ba73f72c0c4bb6b0acdbcbba8ddc696e0a0e5c459df8b5859f3' },
    { memory: '6e1e565457fe58e2a5c4b92790fd77747c3ad2188be3c6f808f76d99e9467bb5', sound: '88d06d52b6dae14ed2d51d55d5093cd1a5222682106cf07c357c490418c7d49e' },
    { memory: '6e1e565457fe58e2a5c4b92790fd77747c3ad2188be3c6f808f76d99e9467bb5', sound: '77fb1f72976916c8fa739709db2e25560b09e9b5da43378e6985413a1a18664e' },
  ],
};

export const vertigoMame = checkOf(VERTIGO);
