// Atari's boards of Asteroids, Asteroids Deluxe and Lunar Lander (machines/asteroids-board) against MAME's own driver for them, as checks/mame-board.ts compares a board: programs of UGM's own for the 6502 and for the
// generator that draws the lines. checks/dvg-mame.ts compares the lines, and checks/asteroids-sound-mame.ts the sounds.

import { assemble } from '../test/asm6502.ts';
import type { Sets } from '../web/sets.ts';
import { program, STATES } from './dvg-mame.ts';
import { random } from './m68k-blanks.ts';
import { checkOf, type BoardCheck, type BoardRun } from './mame-board.ts';

// The ROMs of a board: a program for the 6502 at 7000, which sets the stack and does `start`, and `nmi` at each interrupt; at 7400 a table; and at 5000 lines for the generator.
export function romsOf(seed: number, start: string, nmi: string, table: number[] = []): { maincpu: Uint8Array; prom: Uint8Array } {
  const r = random(seed);
  const maincpu = new Uint8Array(0x8000);
  maincpu.set(program(r, 60 + r(60), 0x800, 0xa00).subarray(0x1000, 0x1800), 0x5000);
  const { bytes } = assemble(`
        .org $7000
start:  SEI
        CLD
        LDX #$ff
        TXS
${start}
nmi:    PHA
        TXA
        PHA
        TYA
        PHA
        STA $3400
${nmi}
        PLA
        TAY
        PLA
        TAX
        PLA
        RTI
        .org $7ffa
        .word nmi, start, start
`);
  for (const [a, b] of bytes) maincpu[a] = b;
  if (table.length > 0xb00) throw new Error('the table is too long');
  maincpu.set(table, 0x7400);
  return { maincpu, prom: STATES };
}

// The bus. In each interrupt the program keeps, from 4400 on, what the controls, the switches and, on Asteroids Deluxe, the ER2055 and the POKEY's pots give, while the players hold controls at random; it writes the ER2055's
// address, byte and pins at random and changes the RAM's pages. Between the interrupts it starts the generator over and over, at another place of its program each time, and keeps, from 4600 on, how long it ran. While it waits no branch is taken but the last
// and one in 256: MAME and mos6502.ugm take an interrupt that comes in a taken branch at different times. With other seeds
// one of the 250 times of a run can still be a turn of the waiting loop longer or shorter than MAME's: where the generator halts during an interrupt, the time says which instruction that interrupt came before.
function busRun(name: string, seed: number): BoardRun {
  const r = random(seed);
  const deluxe = name === 'astdelux', lander = name === 'llander';
  const frames = 40;
  const keep = (...from: number[]): string => from.map((a) => `        LDA ${a}\n        JSR keep\n`).join('');
  const eight = (from: number): number[] => Array.from({ length: 8 }, (_, k) => from + k);
  const next = '        LDA (4),Y\n        INY\n';
  const pins = `${next}        STA $3a00\n`;
  const own = deluxe ? `        STA $2c0b\n${keep(0x2c08)}${next}        TAX\n${next}        STA $3200,X\n${pins}${pins}${keep(0x2c40)}${pins}${pins}${keep(0x2c40)}` : lander ? keep(0x2c00) : '';
  const pages = lander ? '' : `${next}        STA ${deluxe ? 0x3c04 : 0x3200}\n${next}        TAX\n${next}        STA $200,X\n${next}        TAX\n${keep()}        LDA $300,X\n        JSR keep\n`;
  const table = Array.from({ length: 200 }, () => [...(deluxe ? [r(64), r(256), ...Array.from({ length: 4 }, () => r(8) | (r(6) ? 8 : 0))] : []), ...(lander ? [] : [r(2) ? r(256) : r(256) & 0x7b, r(256), r(256), r(256)])]).flat();
  const each = table.length / 200;
  const { maincpu, prom } = romsOf(seed + 100, `
        LDA #0
        STA 0
        STA 2
        STA 4
        STA 6
${deluxe ? '        LDA #7\n        STA $2c0f\n' : ''}        LDA #$44
        STA 1
        LDA #$46
        STA 3
        LDA #$74
        STA 5
draw:   LDA 6
        AND #15
        STA $4000
        INC 6
        LDA #$e8
        STA $4001
        LDX #0
        STX 8
        STA $3000
runs:   INX
        BEQ more
again:  LDA ${lander ? '$2000\n        AND #1\n        BNE ended' : '$2002\n        BPL ended'}
        JMP runs
more:   INC 8
        JMP again
ended:  TXA
        LDX #0
        STA (2,X)
        INC 2
        LDA 8
        STA (2,X)
        INC 2
        BEQ turn
        JMP draw
turn:   LDA 3
        EOR #1
        STA 3
        JMP draw
keep:   LDX #0
        STA (0,X)
        INC 0
        BNE kept
        LDA 1
        EOR #1
        STA 1
kept:   RTS
`, `
        LDY #0
${keep(...(lander ? [0x2000] : eight(0x2000)), ...eight(0x2400), 0x2800, 0x2801, 0x2802, 0x2803)}${own}${pages}
        TYA
        CLC
        ADC 4
        STA 4
        BCC done
        INC 5
done:
`, table);
  if (each * 4 * frames > table.length) throw new Error('the table is too short');
  // Not the switch for the test, without which no interrupt comes.
  const motion: [number, number][] = [];
  if (lander) for (let k = 0; k < frames; k++) motion.push([0, 0]);
  return { name: `the bus, ${name}`, set: name, frames, motion: lander ? motion : undefined, held: Array.from({ length: frames }, (_, k) => [0, 1].map(() => (k === 0 ? 0 : r(65536) & ~(1 << 14)))), storages: { maincpu, prom } };
}

export const ASTEROIDS: BoardCheck = {
  id: 'asteroids-mame',
  machine: 'asteroids-board',
  files: ['asteroids-board/asteroids-board', 'asteroids-board/sound', 'dvg/dvg', 'vector-monitor/vector-monitor', 'pokey/pokey', 'pokey/output', 'er2055/er2055', 'sound-circuit/sound-circuit', 'mos6502/mos6502', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: [{ tag: 'IN0', bits: 8 }, { tag: 'IN1', bits: 8 }, { tag: 'DSW1', bits: 8 }, { tag: 'DSW2', or: ['THRUST'], bits: 8 }],
  frameTicks: (root) => (root === 'lunar_lander' ? 36864 : 24576),
  lines: true,
  memory: (set) => [{ storage: 'board.ram', bytes: 1, cpu: ':maincpu', from: 0, to: set.root === 'lunar_lander' ? 0xff : 0x1ff }, { storage: 'board.lines', bytes: 1, cpu: ':maincpu', from: 0x4000, to: 0x47ff }],
  runs: (_all: Sets) => ['asteroid', 'astdelux', 'llander'].map((name, k) => busRun(name, 721 + k)),
  seen: [
    { memory: 'bb6a4413939385fa562ac2844967f760165dc01db2e41a0c71395a4b842a5e57' },
    { memory: 'e9a77e7da2980eb0e7380a8eae6384630953065807bfc8baa3fbe59d0422a360' },
    { memory: '5daabded224b42286a67d1cc48975868c7e2f8c0953f00184611ff34e4efed7b' },
  ],
};

export const asteroidsMame = checkOf(ASTEROIDS);
