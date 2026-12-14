// The whole Atari 2600 (machines/atari2600, root atari2600) against Sim2600's simulated console, on test cartridges
// that this project writes so that what the 6507 reads from the TIA decides what it does next: which address it
// writes, when, and what the picture and the sound pads then show. tia-fpga's cartridges (checks/atari2600-sim2600.ts)
// read the TIA but never use what they read, so they show the die's drive of D7 and D6 and not what the 6507 takes
// from the bus.
//
// Sim2600 (github.com/gregjames/Sim2600, MIT) simulates the 6507 and the TIA transistor by transistor; its console
// (sim2600Console.py) joins them in Python and puts a byte on the 6507's data bus for each read: for an address of the
// TIA, D7 and D6 as the TIA's drivers drive them and the other bits 0. It puts that byte there when the 6507 shows the
// read's address, before the TIA has seen it, so that the 6507 would take D7 and D6 as the TIA drove them in the cycle
// before; test/sim2600-console.py puts the byte there again in the half clock in which the 6507 takes it (Φ2 falls),
// with D7 and D6 as the TIA then drives them. That is the one change to Sim2600's console. Its RIOT is not simulated
// from a netlist but emulated in Python (emuPIA.py), so these cartridges read only the TIA, and the claim says nothing
// of the RIOT's reads. test/sim2600-console.test.ts runs Sim2600 (with tia-fpga's MIT patches sim2600-py3 and
// sim2600-phi2, which port it to Python 3 and wire the TIA's CLK2 to the 6507's Φ2 as the console does) on each
// cartridge, through test/sim2600-console.py, and requires that it gives exactly the SHA-256 digests recorded here (SIM2600_SEEN); this
// check runs the description on the compiled tier and requires the same digests.
//
// The comparison is that of checks/atari2600-sim2600.ts: the console runs from power-on in step with the record, makes
// the record's writes to the TIA and no others, each to the same address and LAG half clocks after the record's first
// record of it, and drives the record's value on each of the nine pins at every record from the first write to the
// end. The writes' digest is of their list (record, address); each pin's digest is of its values at those records.
//
// What the 6507 reads: only D7 and D6 of a read of the TIA reach it from the die; the other bits are the bus as the
// console last held it, which Sim2600's console makes 0, so every cartridge uses D7 and D6 alone (a branch on them, or
// the byte masked to them). The input pads: Sim2600's console pulls each of I0-I5 high; test/sim2600-console.py
// pulls I4 and I5 low over the record's spans in INPUTS, as the console's joysticks' buttons do while pressed, and
// the description's buttons are pressed over the same spans. I0-I3 stay high: the description's paddle is at turn 0
// (its capacitor charged at once, a choice of the description's that no claim rests on) and I1-I3 have nothing
// plugged in, so each reads 1 except while VBLANK's D7 grounds it.
//
// The units are each pin of each cartridge (such as "collisions lum"): a unit passes when its digest is Sim2600's and
// the console's writes are the record's.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { compiled } from '../src/compile.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { assemble, image } from '../test/asm6502.ts';
import { PINS } from './tia-sim2600.ts';
import { FILES } from './atari2600-sim2600.ts';

const LAG = 1;

const TIA = `
VSYNC = $00
VBLANK = $01
WSYNC = $02
RSYNC = $03
NUSIZ0 = $04
NUSIZ1 = $05
COLUP0 = $06
COLUP1 = $07
COLUPF = $08
COLUBK = $09
CTRLPF = $0A
PF0 = $0D
PF1 = $0E
PF2 = $0F
AUDC0 = $15
AUDC1 = $16
AUDV0 = $19
AUDV1 = $1A
GRP0 = $1B
GRP1 = $1C
ENAM0 = $1D
ENAM1 = $1E
ENABL = $1F
HMP0 = $20
HMP1 = $21
HMM0 = $22
HMM1 = $23
HMBL = $24
HMOVE = $2A
CXCLR = $2C
`;

// Power-on: clear the decimal flag, then write 0 to each address of the TIA from $7F down, so to each register twice
// (the TIA decodes A5..A0): RSYNC among them, which sets the die's horizontal phase from the bus, and WSYNC, which waits
// for a line's end. AUDC0 and AUDC1 are then 0, a tone's constant level, so that each sound pad shows its AUDVx.
const START = `
  .org $F000
start:
  SEI
  CLD
  LDX #$7F
  LDA #0
clear:
  STA 0,X
  DEX
  BPL clear
`;

const END = `
  .org $FFFC
  .word start
  .word start
`;

// A block that reads `at` (an address of the TIA) twice: the byte masked to `mask` (D7 and D6, or D7 alone) becomes
// the background's colour, and a branch on D7 (and on D6, when the mask holds it) chooses which of the sound's
// volumes a value goes to, the time of that write and of all that follow.
function readBlock(id: string, at: number, mask: number, value: number): string {
  const lines = [
    `  LDA $${at.toString(16)}`,
    `  AND #$${mask.toString(16)}`,
    '  STA COLUBK',
    `  BIT $${at.toString(16)}`,
    `  BPL ${id}n`,
    `  LDX #${value & 15}`,
    '  STX AUDV0',
    `${id}n:`,
  ];
  if (mask & 0x40) lines.push(`  BVC ${id}v`, `  LDX #${(value * 7 + 3) & 15}`, '  STX AUDV1', `${id}v:`);
  return lines.join('\n');
}

// The collision latches: the players, missiles, ball and playfield drawn on every line, each moved by HMOVE at each
// line's start at its own speed so that they pass over one another; on each line two of the eight registers read (at
// one of the addresses where each shows: A5 and A4 are ignored), after 0 to 3 NOPs so that the reads fall at
// different times; every 6th line CXCLR, so that the latches clear and fill again; and the lines repeat.
function collisions(): string {
  const out = [TIA, START, `
  LDA #$46
  STA COLUP0
  LDA #$86
  STA COLUP1
  LDA #$C6
  STA COLUPF
  LDA #$01
  STA CTRLPF
  LDA #$F0
  STA PF0
  LDA #$0F
  STA PF1
  LDA #$A5
  STA PF2
  LDA #$F7
  STA GRP0
  LDA #$BD
  STA GRP1
  LDA #$02
  STA ENAM0
  STA ENAM1
  STA ENABL
  LDA #$10
  STA HMP0
  LDA #$F0
  STA HMP1
  LDA #$20
  STA HMM0
  LDA #$E0
  STA HMM1
  LDA #$70
  STA HMBL
  LDA #$05
  STA NUSIZ1
lines:`];
  for (let k = 0; k < 48; k++) {
    out.push('  STA WSYNC', '  STA HMOVE');
    if (k % 6 === 5) out.push('  STA CXCLR');
    if (k % 8 === 3) out.push(`  LDA #$${[0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07][(k >> 3) % 8].toString(16)}`, '  STA NUSIZ0');
    for (let n = 0; n < k % 4; n++) out.push('  NOP');
    for (const [j, r] of [k % 8, (k * 3 + 5) % 8].entries()) out.push(readBlock(`c${k}r${j}`, r | (((k + j) % 4) << 4), 0xC0, k + j));
  }
  out.push('  JMP lines', END);
  return out.join('\n');
}

// The input ports: each line sets VBLANK's D7 (the chip grounds I0-I3) and D6 (I4 and I5 latch a low level until D6 is
// cleared) from a sequence that takes every change of the two, then reads three of INPT0-INPT5 (at one of the
// addresses where each shows), the first by the instruction after the write. The cartridge's inputs press the buttons
// on I4 and I5 for spans both longer than a line and shorter, which only the latch holds until a read.
function inputs(): string {
  const VBLANK = [0x00, 0x80, 0x00, 0x40, 0x40, 0xC0, 0x40, 0x00, 0x80, 0xC0, 0x00, 0x40];
  const out = [TIA, START, `
  LDA #$46
  STA COLUPF
lines:`];
  for (let k = 0; k < 72; k++) {
    out.push('  STA WSYNC', `  LDA #$${VBLANK[k % VBLANK.length].toString(16)}`, '  STA VBLANK');
    for (const [j, r] of [k % 6, (k + 2) % 6, (k * 5 + 1) % 6].entries()) out.push(readBlock(`i${k}r${j}`, (8 + r) | (((k + j) % 4) << 4), 0x80, k + j));
  }
  out.push('  JMP lines', END);
  return out.join('\n');
}

// Each cartridge: its source, its record's length in half clocks, and the spans of half clocks [from, to) in which
// I4 (player 1's button) or I5 (player 2's) is low.
export type Cartridge = { source: string; records: number; inputs: [pad: 4 | 5, from: number, to: number][] };
export const CARTRIDGES: Record<string, Cartridge> = {
  collisions: { source: collisions(), records: 40000, inputs: [] },
  inputs: {
    source: inputs(),
    records: 40000,
    inputs: [[4, 9000, 15000], [5, 12000, 12300], [4, 19500, 19700], [5, 22000, 30000], [4, 26000, 26150], [4, 33000, 33060], [5, 35500, 36500]],
  },
};

export function cartridge(name: string): Uint8Array {
  return image(assemble(CARTRIDGES[name].source), 0xF000, 0x10000);
}

// What a record digests to: the writes' digest and each pin's.
export type Digest = { writes: string; pins: string[] };
export type Seen = Record<string, Digest>;

// The digest of a run whose writes (each its first record and address) and pins (each pin's value at each record)
// are given: the pins from the first write's record on.
export function digest(writes: [number, number][], pins: Uint8Array[]): Digest {
  const text = new TextEncoder();
  const start = writes.length === 0 ? pins[0].length : writes[0][0];
  return { writes: sha256(text.encode(writes.map(([t, a]) => `${t} ${a}`).join('\n'))), pins: pins.map((p) => sha256(p.subarray(start))) };
}

// The first record of each write strobe: its record (or tick) and its address.
export function writes(selected: (i: number) => boolean, count: number, address: (i: number) => number): [number, number][] {
  const out: [number, number][] = [];
  let before = false;
  for (let i = 0; i < count; i++) {
    const now = selected(i);
    if (now && !before) out.push([i, address(i)]);
    before = now;
  }
  return out;
}

// Sim2600's digest of a record (records as checks/tia-sim2600.ts parses them).
export function recordDigest(records: Uint8Array[]): Digest {
  const traced = writes((i) => records[i][3] === 0 && records[i][4] === 0 && records[i][2] === 0, records.length, (i) => records[i][5] & 0x3F);
  return digest(traced, PINS.map((_, n) => Uint8Array.from(records, (r) => r[8 + n])));
}

// The description's run of a cartridge: its writes, moved back by LAG to the records they answer, and its pins.
export function consoleRun(design: ReturnType<typeof elaborate>, name: string): { writes: [number, number][]; pins: Uint8Array[] } {
  const c = CARTRIDGES[name];
  const s = new Session(design, compiled);
  s.load('cartridge', cartridge(name));
  const m = s.machine;
  const v = (n: string): number => Number(m.signal(n));
  const ticks = c.records + LAG;
  const pins = PINS.map(() => new Uint8Array(c.records));
  const sel = new Uint8Array(ticks);
  const addr = new Uint8Array(ticks);
  const pressed = (pad: number, t: number): boolean => c.inputs.some(([p, from, to]) => p === pad && t >= from && t < to);
  for (let t = 0; t < ticks; t++) {
    s.setInput('pad1', pressed(4, t) ? 16n : 0n);
    s.setInput('pad2', pressed(5, t) ? 16n : 0n);
    m.settle();
    sel[t] = v('video.cs') === 1 && v('video.rw') === 0 ? 1 : 0;
    addr[t] = v('video.addr');
    const drive = v('video.db_drive');
    const out = v('video.db_out');
    s.run(1);
    m.settle();
    if (t >= c.records) continue;
    const pair = (bit: number): number => ((drive >> bit) & 1) === 0 ? 0 : ((out >> bit) & 1) === 1 ? 2 : 1;
    const got = [v('video.phi0'), v('video.rdy_pull'), v('video.sync_pull'), v('video.lum'), v('video.col'), v('video.blk_pull'), v('video.aud0'), v('video.aud1'), (pair(1) << 2) | pair(0)];
    got.forEach((x, p) => { pins[p][t] = x; });
  }
  const made = writes((t) => sel[t] === 1, ticks, (t) => addr[t]).map(([t, a]): [number, number] => [t - LAG, a]);
  return { writes: made, pins };
}

// Sim2600's digests of each cartridge's record, as test/sim2600-console.test.ts requires them.
export const SIM2600_SEEN: Seen = {
  collisions: {
    writes: 'cba6771c8ca783add331d365e7e86f6828b88ee07373e4ab4f5ed4237c5e55f3',
    pins: [
      '941ca582d57a594d40d5001c0ad7b6c7846d58302ca1c87a2960ff1d1d6e1a31',
      '8a383c40eb70d3c0af468834464e13445fa2b7af789fd20c0193381b2a11760b',
      '281f6e3b7f9f62ad70381652e99ed51587f0b5994871f204db5a7b570bfd55bd',
      '4c3e18d420b3289f2d24444b39302d4770aa21635967b4f621cf79d3e9a14e73',
      '535361d6167d06fa67d1797a64a71824a602a81098c42a23f8c705468d0d9ff9',
      'd037b0f1a59c4c38c1b5cade099f4ebfaf15335aeb29a4eb18867356d213fd1c',
      '74af7a9af3030d5f80597f657bae5b64abc85846957ad0c017fedc1398ab70c0',
      '314b336e8a722b722287928133df9168a59e713e4adf67bcc58881154cef9518',
      '40720d6ce5f2df65266af0f23e47294f08f91059fc4c559befe6d26691006049',
    ],
  },
  inputs: {
    writes: '80e827e7bfe039963531de178e4df66f3325c83ca4004fff261e72400cb7b58f',
    pins: [
      '941ca582d57a594d40d5001c0ad7b6c7846d58302ca1c87a2960ff1d1d6e1a31',
      'dd1c5edda7fffa91ba060d0fbcdb5c3a3bdac0e52b66ea1c87d287b8b6223877',
      '281f6e3b7f9f62ad70381652e99ed51587f0b5994871f204db5a7b570bfd55bd',
      '82d0dcc1d5b1c73b8575a24be4611ca89e37883615091c9cac120692978aafc1',
      '9f3f49ed6e5b3fce07ffb22c43ff49d13e440ff9661834e46a13823ea15d3b94',
      '040c1d56f2547469de17948b4c1e81286122c6a762b3a1d0c63bbb54c3262c49',
      '77326c7323e2b9871a863becaa4e801c6239df8c96b155617ebd37dd17066a9e',
      '82d0dcc1d5b1c73b8575a24be4611ca89e37883615091c9cac120692978aafc1',
      '98d4d247d803b19d0487782368a04474997d3a4873ac588a14971d209d79471a',
    ],
  },
};

export const atari2600Sim2600Reads: Check = {
  id: 'atari2600-sim2600-reads',
  machine: 'atari2600',
  async run(env: CheckEnv): Promise<CheckResult> {
    const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'atari2600');
    const items: ItemResult[] = [];
    for (const name of Object.keys(CARTRIDGES)) {
      const run = consoleRun(design, name);
      const got = digest(run.writes, run.pins);
      const seen = SIM2600_SEEN[name];
      PINS.forEach((p, n) => {
        const failures: string[] = [];
        if (got.writes !== seen.writes) failures.push('the console\'s writes to the TIA are not those of Sim2600\'s record');
        else if (got.pins[n] !== seen.pins[n]) failures.push('the pin\'s values from the first write on are not those of Sim2600\'s record');
        items.push({ id: `${name} ${p}`, passed: failures.length === 0 ? 1 : 0, total: 1, failures });
      });
    }
    return { check: this.id, unit: 'pin', items };
  },
};
