// Atari's boards of Centipede, Millipede and Warlords (machines/centipede-board) against MAME's own driver for them, as checks/mame-board.ts compares a board: programs of UGM's own for the 6502, with
// pictures and colours from random bytes. checks/centipede-sound-mame.ts compares the sounds.

import { assemble } from '../test/asm6502.ts';
import { CONTROL, type Sets } from '../web/sets.ts';
import { random } from './m68k-blanks.ts';
import { checkOf, dataOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';

// Where each board has what its program reaches: RAM is at 0 on all.
type Places = { rom: number; tiles: number; colours: number; outputs: number; end: number; watchdog: number; in0: number; pokey: number; reads: number[]; scores?: { at: number; pins: number; read: number } };
const CENTIPEDE: Places = { rom: 0x2000, tiles: 0x400, colours: 0x1400, outputs: 0x1c00, end: 0x1800, watchdog: 0x2000, in0: 0xc00, pokey: 0x1000, reads: [0xc01, 0xc02, 0xc03, 0x800, 0x801], scores: { at: 0x1600, pins: 0x1680, read: 0x1700 } };
const MILLIPEDE: Places = { rom: 0x4000, tiles: 0x1000, colours: 0x2480, outputs: 0x2500, end: 0x2600, watchdog: 0x2680, in0: 0x2000, pokey: 0x400, reads: [0x2001, 0x2010, 0x2011], scores: { at: 0x2780, pins: 0x2700, read: 0x2030 } };
const WARLORDS: Places = { rom: 0x5000, tiles: 0x400, colours: 0, outputs: 0x1c00, end: 0x1800, watchdog: 0x4000, in0: 0xc00, pokey: 0x1000, reads: [0xc01, 0x800, 0x801] };
export const placesOf = (name: string): Places => (name === 'milliped' ? MILLIPEDE : name === 'warlords' ? WARLORDS : CENTIPEDE);

// A program at the start of the board's ROM: `start` once, then `picture` in the interrupt at the start of each vertical blank and `each` in every interrupt. The rest of the ROM is `table`, and then random.
export function programOf(all: Sets, name: string, seed: number, start: string, each: string, picture: string, table: number[] = []): Uint8Array {
  const r = random(seed);
  const p = placesOf(name);
  const rom = Uint8Array.from({ length: extent(setOf(all, name), 'maincpu') }, () => r(256));
  const { bytes } = assemble(`
at      = $10
to      = $12
keeps   = $14
table   = ${p.rom + 0x200}
        .org ${p.rom}
start:  SEI
        CLD
        LDX #$ff
        TXS
        LDA #<table
        STA at
        LDA #>table
        STA at+1
        LDA #0
        STA keeps
        LDA #2
        STA keeps+1
        LDA #3
        STA ${p.pokey + 15}
        LDY #0
${start}
        CLI
wait:   JMP wait
keep:   LDX #0
        STA (keeps,X)
        INC keeps
        BNE kept
        INC keeps+1
kept:   RTS
irq:    STA ${p.end}
        LDY #0
${each}
        LDA ${p.in0}
        AND #$40
        BNE blank
        RTI
blank:  STA ${p.watchdog}
${picture}
        RTI
        .org ${p.rom === 0x2000 ? 0x3ffa : 0x7ffa}
        .word irq, start, irq
`);
  for (const [a, b] of bytes) if (a >= p.rom + 0x200 && a < p.rom + 0x200 + table.length) throw new Error('the program is too long');
  rom.set(Uint8Array.from(table), p.rom + 0x200);
  for (const [a, b] of bytes) rom[a] = b;
  return rom;
}

// The pictures: in each vertical blank the program writes three times 18 bytes in a row somewhere: the tiles, the sprites, the colours or the outputs, one of which
// turns the picture around. MAME draws Millipede's tiles again after that only where they change, so that its picture is turned around from power-on or not at all.
function pictureRun(all: Sets, name: string, seed: number, around = false): BoardRun {
  const r = random(seed);
  const p = placesOf(name);
  const frames = 110;
  const table = Array.from({ length: frames * 3 }, () => {
    const what = r(20);
    const to = what < 11 ? p.tiles + r(0x3ae) : what < 17 || !p.colours ? p.tiles + 0x3c0 + r(0x2e) : what < 19 || name === 'milliped' ? p.colours + r(16) : p.outputs;
    return [to & 255, to >> 8, ...Array.from({ length: 18 }, () => r(256))];
  }).flat();
  const run = `
        LDA (at),Y
        STA to
        INY
        LDA (at),Y
        STA to+1
        LDA at
        CLC
        ADC #2
        STA at
        BCC same@
        INC at+1
same@:  LDY #17
byte@:  LDA (at),Y
        STA (to),Y
        DEY
        BPL byte@
        LDA at
        CLC
        ADC #18
        STA at
        BCC next@
        INC at+1
next@:  LDY #0`;
  const colours = p.colours ? `        LDX #31\ncolour: LDA table+${table.length - 40},X\n        STA ${p.colours},X\n        DEX\n        BPL colour\n` : '';
  const maincpu = programOf(all, name, seed + 100, `${colours}${around ? `        LDA #255\n        STA ${p.outputs + 6}\n` : ''}`, '', [0, 1, 2].map((k) => run.replaceAll('@', String(k))).join(''), table);
  const bytes = (storage: string) => Uint8Array.from({ length: extent(setOf(all, name), storage) }, () => r(256));
  return { name: `pictures, ${name}${around ? ', turned around' : ''}`, set: name, frames, held: [], storages: { maincpu, gfx1: bytes('gfx1'), ...(p.colours ? {} : { proms: bytes('proms') }) } };
}

// The bus: in each interrupt the program keeps what the trackballs' ports give, for both players, and in each vertical blank what the other controls, the switches, the pots and the ER2055 give, while the players hold
// controls and the mouse turns the first trackball or dial at random, and it writes the ER2055's address, byte and pins at random.
function busRun(all: Sets, name: string, seed: number): BoardRun {
  const r = random(seed);
  const p = placesOf(name);
  const frames = 15;
  const next = '        LDA (at),Y\n        INY\n';
  const keep = (...from: number[]) => from.map((a) => `        LDA ${a}\n        JSR keep\n`).join('');
  const output = (n: number, on: boolean) => `        LDA #${on ? 255 : 0}\n        STA ${p.outputs + n}\n`;
  const pins = p.scores && `${next}        STA ${p.scores.pins}\n`;
  const scores = p.scores ? `${next}        TAX\n${next}        STA ${p.scores.at},X\n${pins}${pins}${keep(p.scores.read)}${pins}${pins}${keep(p.scores.read)}` : '';
  const row = () => [r(64), r(256), ...Array.from({ length: 4 }, () => r(8) | (r(6) ? 8 : 0))];
  const table = p.scores ? Array.from({ length: frames }, () => [...row(), ...row()]).flat() : [];
  // Millipede's dials' ports also hold switches, by output 5, and its third port either player's stick, by output 7.
  const each = name === 'warlords' ? keep(p.in0)
    : [true, false].map((second) => (name === 'milliped' ? `${output(6, second)}${output(5, true)}${keep(0x2000, 0x2001)}${output(5, false)}${keep(0x2000, 0x2001)}` : `${output(7, second)}${keep(0xc00, 0xc02)}`)).join('');
  // Warlords' pots take more than a frame, so they are read every second time.
  const others = name === 'milliped' ? `${keep(0x2011)}${output(7, true)}${keep(0x2010)}${output(7, false)}${keep(0x2010)}${[0x400, 0x800].map((a) => `        STA ${a + 11}\n${keep(a + 8)}`).join('')}`
    : name === 'warlords' ? `${keep(0xc01, 0x800, 0x801)}        INC $16\n        LDA $16\n        AND #1\n        BNE start@\n${keep(0x1000, 0x1001, 0x1002, 0x1003)}        JMP read@\nstart@: STA $100b\nread@:\n`.replaceAll('@', 's')
      : keep(0xc01, 0xc03, 0x800, 0x801);
  const maincpu = programOf(all, name, seed + 100, name === 'milliped' ? '        LDA #3\n        STA $80f\n' : '', each, `${others}${scores}${scores}
        TYA
        CLC
        ADC at
        STA at
        BCC same
        INC at+1
same:`, table);
  const motion: [number, number][] = [];
  for (let k = 0; k < frames; k++) motion.push([0, 1].map((i) => (motion[k - 1]?.[i] ?? 0) + (r(3) ? r(81) - 40 : 0)) as [number, number]);
  // Not the controls that turn the trackballs and dials, which MAME turns by keys of its own.
  const turning = [0, 0, 0, 0], turns = dataOf(all, setOf(all, name), 'turns');
  for (let k = 0; k < 48; k += 12) for (const w of turns.slice(k, k + 2)) if ((w & CONTROL.none) === 0) turning[(w >> 4) & 3] |= 1 << (w & 15);
  return { name: `the bus, ${name}`, set: name, frames, motion, held: Array.from({ length: frames }, (_, k) => [0, 1, 2, 3].map((i) => (k === 0 ? 0 : r(65536) & ~turning[i]))), storages: { maincpu } };
}

export const CENTIPEDE_BOARD: BoardCheck = {
  id: 'centipede-mame',
  machine: 'centipede-board',
  files: ['centipede-board/centipede-board', 'pokey/pokey', 'pokey/output', 'er2055/er2055', 'sound-circuit/sound-circuit', 'mos6502/mos6502', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: ['IN0', 'IN1', 'IN2', 'IN3', 'DSW1', 'DSW2', 'TRACK0_X', 'TRACK0_Y', 'TRACK1_X', 'TRACK1_Y'].map((tag) => ({ tag, bits: 8, ...(tag.startsWith('TRACK') ? { or: [`PADDLE${['0_X', '0_Y', '1_X', '1_Y'].indexOf(tag.slice(5))}`] } : {}) })),
  frameTicks: () => 25200,
  memory: () => [{ storage: 'board.ram', bytes: 1, cpu: ':maincpu', from: 0, to: 0x3ff }],
  runs: (all) => [...['centiped', 'milliped', 'warlords'].map((name, k) => pictureRun(all, name, 301 + k)), pictureRun(all, 'milliped', 304, true), ...['centiped', 'centiped3', 'centipedj', 'milliped', 'warlords'].map((name, k) => busRun(all, name, 311 + k))],
  seen: [
    { pictures: 'a3e781385c7b218d8ba9a8c5e5be2fb84581c4681c1181d28f557fa27db5a273', memory: 'd846a57ed566051f5438405d1aab579607847b94a09d452923e6e41c44689423' },
    { pictures: '38bbbc19740a1b2ee1112dfbeef258bf1fc3c94d263e0524bca2ae237594773f', memory: 'ff8c76fd78956415276f861bbdc89c2dca77f76770136f0a34e62117c61701ae' },
    { pictures: 'fb0c1b3f9cc74a6edd5fdefc7b78975c28c17a527dc40350c117114105d919fe', memory: '50e4c331cdcec34e0740640bfb52f21adc3d936e58689c52ebdf41877c2bc06d' },
    { pictures: 'bb6d525c653c88ed3b29ee09d2930cd59996a12819890e9e340e552e0f6cb9ff', memory: '0bf2155e50c1663eaee1bedb381029557cb8f5d202ca9eed9427d020ba13ecd7' },
    { pictures: '822e3a311bc34185394aeb709bb83310f1243089b95cdadc218eee179b1d6f78', memory: 'a4f0a4520a7bd2547ddda1c0493f002323a90e68b69d59f106e13baeb1f63f2a' },
    { pictures: '822e3a311bc34185394aeb709bb83310f1243089b95cdadc218eee179b1d6f78', memory: 'ddfff48ee4809d9af949cbc66ec206f94e2ecde7d01188757fd567d5984b345d' },
    { pictures: '822e3a311bc34185394aeb709bb83310f1243089b95cdadc218eee179b1d6f78', memory: '7f142111a490abfa568e3636fdd08d020d58abd0d346cdc4334bd82c43a8863c' },
    { pictures: '822e3a311bc34185394aeb709bb83310f1243089b95cdadc218eee179b1d6f78', memory: '38295b5a39aaeaa208da5979ff4278c1560e803f81989736da29a1c6dfed2ac4' },
    { pictures: '822e3a311bc34185394aeb709bb83310f1243089b95cdadc218eee179b1d6f78', memory: '07f62ed7b2de260a97a047f47bc3eb75302c8957d80048c23a7d41480dd69fd7' },
  ],
};

export const centipedeMame = checkOf(CENTIPEDE_BOARD);
