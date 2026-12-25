// Exidy's 6502 boards (machines/exidy-6502) against MAME's own driver for them, as checks/mame-board.ts compares a board: programs of UGM's own for the
// 6502s, whose pictures, sprites, colours and sounds come from random bytes in their ROMs.

import { assemble } from '../test/asm6502.ts';
import type { GameSet, Sets } from '../web/sets.ts';
import { BOARDS } from './arcade-boards.ts';
import { random } from './m68k-blanks.ts';
import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';

type Random = (below: number) => number;
const bytes = (r: Random, count: number): Uint8Array => Uint8Array.from({ length: count }, () => r(256));

const EARLY = ['sidetrac', 'targ', 'spectar'];
const isEarly = (name: string): boolean => EARLY.includes(name);
const isTwoBit = (name: string): boolean => ['pepper2', 'hardhat', 'fax'].includes(name);
const program = (name: string): number => (isEarly(name) ? 0x3000 : 0xf000); // where a set's program is, and before it the table that it reads
const TABLE = 0x800;

// The program's ROM: `source` at its addresses, a table before it, and random bytes elsewhere.
function game(r: Random, name: string, source: string, table: ArrayLike<number> = []): Uint8Array {
  const first = isEarly(name) ? 0 : 0x8000;
  const rom = bytes(r, isEarly(name) ? 0x5000 : name === 'fax' ? 0x38000 : 0x8000);
  if (name === 'sidetrac') rom.fill(0, 0x4800, 0x4808); // the character that the whole picture has at power-on
  rom.set(Uint8Array.from(table), program(name) - TABLE - first);
  const end = isEarly(name) ? 0x3ffa : 0xfffa;
  for (const [a, b] of assemble(`table = ${program(name) - TABLE}\n        .org ${program(name)}\n${source}\n        nmi:    INC $80\n        RTI\n        .org ${end}\n        .word nmi, start, irq\n`).bytes) rom[a - first] = b;
  return rom;
}
// The sound board's, with its table at 5800.
const talks = (r: Random, source: string, table: ArrayLike<number>): Uint8Array => {
  const rom = bytes(r, 0x2800);
  rom.set(Uint8Array.from(table));
  for (const [a, b] of assemble(`        .org $7000\n${source}\n        .org $7ffa\n        .word start, start, irq\n`).bytes) rom[a - 0x5800] = b;
  return rom;
};
const SILENT = `start:  JMP start\nirq:    RTI\n`;

const storages = (r: Random, name: string, maincpu: Uint8Array, sound = SILENT, gfx1 = bytes(r, 2048), table: ArrayLike<number> = []): Record<string, Uint8Array> => ({
  maincpu, gfx1: gfx1.slice(0, name === 'sidetrac' ? 512 : isEarly(name) ? 1024 : 2048), ...(isEarly(name) ? {} : { audiocpu: talks(r, sound, table) }),
});

const word = (a: number): number[] => [a & 255, a >> 8];

// The pictures: at the start of each vertical blank the program writes 20 bytes to where its table says: the sprites' places, numbers and banks, a colour, and
// characters and their pictures.
function pictureRun(name: string, seed: number): BoardRun {
  const r = random(seed);
  const cells = isTwoBit(name) ? [0x6000, 0x1000] : [0x4800, name === 'sidetrac' ? 0 : 0x800];
  const [across, down] = isEarly(name) ? [256, 256] : [233, 241]; // MAME looks for the collisions of a sprite beyond the picture's left or upper edge outside its memory
  const frames = 32;
  const table: number[] = [];
  for (let k = 0; k < frames; k++) {
    const list: [number, number][] = [[0x5000, r(across)], [0x5040, r(241)], [0x5080, r(across)], [0x50c0, r(down)], [0x5100 + 4 * r(64), r(256)], [0x5101 + 4 * r(64), r(256)]];
    if (!isEarly(name)) list.push([0x5210 + r(3), r(256)]);
    while (list.length < 20) list.push(cells[1] && r(3) ? [cells[0] + r(cells[1]), r(256)] : [0x4000 + r(0x800), r(256)]);
    table.push(...list.flatMap(([a, v]) => [...word(a), v]));
  }
  const maincpu = game(r, name, `
at      = $10
to      = $12
start:  SEI
        LDX #$ff
        TXS
        LDA $5103
        LDA #<table
        STA at
        LDA #>table
        STA at+1
        LDX #0
fill:   ${name === 'sidetrac' ? 'NOP' : `LDA ${program(name) - 0x7ff + 0x900},X
        STA $4000,X
        LDA ${program(name) + 0x200},X
        STA $4100,X
        STA $4200,X
        EOR #$55
        STA $4300,X`}
        INX
        BNE fill
        CLI
wait:   JMP wait
irq:    LDA $5103
        BMI done
        LDA $80             ; how many NMIs there were
        STA $14
        LDY #0
        LDX #0
next:   LDA (at),Y
        STA to
        INY
        LDA (at),Y
        STA to+1
        INY
        LDA (at),Y
        INY
        STA (to,X)
        CPY #60
        BNE next
        CLC
        LDA at
        ADC #60
        STA at
        BCC done
        INC at+1
done:   RTI
`, table);
  return { name: `the pictures, ${name}`, set: name, storages: storages(r, name, maincpu), frames, held: [] };
}

// What the sprites meet: every 4th vertical blank the program moves the sprites and writes 14 bytes of the characters and their pictures; in the last of the 4 frames it
// keeps whether 5103 gave reasons in the frame, and all of them ORed and ANDed. Not when: MAME takes a pixel's x for its y, and its y for its x, in working out the time.
function meetingRun(name: string, seed: number): BoardRun {
  const r = random(seed);
  const frames = 101;
  const [cells, size] = isTwoBit(name) ? [0x6000, 0x1000] : [0x4800, 0x800];
  const table: number[] = [];
  for (let k = 0; k < 25; k++) {
    // Teeter Torture's sprites stay apart: at a pixel at which both are over a character's, MAME gives two reasons one after the other.
    const [x, y] = [30 + r(180), 30 + r(180)];
    const near = name === 'teetert' ? [(x + 20 + r(150)) % 220, 30 + r(180)] : [x + r(29) - 14, y + r(29) - 14];
    const list = [[0x5000, x], [0x5040, y], [0x5080, near[0]], [0x50c0, near[1]], [0x5100, r(256)], [0x5101, r(256) | (r(4) ? 0x10 : 0x80)]];
    while (list.length < 20) list.push(r(2) ? [cells + r(size), r(256) & r(256)] : [0x4000 + r(0x400), r(256)]);
    table.push(...list.flatMap(([a, v]) => [...word(a), v]));
  }
  const maincpu = game(r, name, `
at      = $10
to      = $12
phase   = $14
got     = $15               ; whether there was a reason, and all ORed and ANDed
all     = $16
each    = $17
now     = $18
log     = $19
start:  SEI
        LDX #$ff
        TXS
        LDA $5103
        LDA #<table
        STA at
        LDA #>table
        STA at+1
        LDA #2
        STA phase
        LDX #0
        STX log
fill:   LDA ${program(name) + 0x200},X
        STA $4000,X
        STA $4200,X
        LDA ${program(name) + 0x300},X
        AND ${program(name) + 0x180},X
        AND ${program(name) + 0x280},X
        STA ${cells + 0x100},X
        STA ${cells + 0x500},X
        INX
        BNE fill
        CLI
wait:   JMP wait
irq:    LDA $5103
        BPL frame
        STA now
        ORA all
        STA all
        LDA now
        AND each
        STA each
        LDA #1
        STA got
        RTI
frame:  INC phase
        LDA phase
        AND #3
        BNE other
        LDX log
        LDY #0
keep:   LDA got,Y
        STA $200,X
        INX
        INY
        CPY #3
        BNE keep
        STX log
        LDY #0
        LDX #0
next:   LDA (at),Y
        STA to
        INY
        LDA (at),Y
        STA to+1
        INY
        LDA (at),Y
        INY
        STA (to,X)
        CPY #60
        BNE next
        CLC
        LDA at
        ADC #60
        STA at
        BCC out
        INC at+1
        JMP out
other:  CMP #3
        BNE out
        LDA #0
        STA got
        STA all
        LDA #$ff
        STA each
out:    RTI
`, table);
  const gfx1 = Uint8Array.from({ length: 2048 }, () => r(256) & r(256));
  return { name: `what the sprites meet, ${name}`, set: name, storages: storages(r, name, maincpu, SILENT, gfx1), frames, held: [] };
}

// The bus: at the start of each vertical blank the program keeps how often, in eights, it went round its loop since the last, what 5103 gives, the controls and the DIP
// switches at one of their addresses, and what is where nothing is; in FAX also a byte of a bank of questions.
function busRun(name: string, seed: number): BoardRun {
  const r = random(seed);
  const frames = 40;
  const table = Array.from({ length: 2 * TABLE }, (_, i) => (i % 2 ? r(256) : r(24)));
  const reads = [0x5100 + 4 * r(64), 0x5101 + 4 * r(64), 0x5102, 0x5213, 0x5300, 0x5000, 0x4400 + 0x300 * r(2) + r(48), isEarly(name) ? 0xff00 + r(0xf0) : 0x7000, 0x1a00, 0x1c00];
  const maincpu = game(r, name, `
log     = $10
start:  SEI
        LDX #$ff
        TXS
        LDA $5103
        LDX #0
        STX log
        LDY #0
fill:   TXA             ; within the vertical blank
        STA $4000,X
        STA $4300,X
        INX
        CPX #48
        BNE fill
        LDA #$80            ; no sprite 1, which would meet sprite 2
        STA $5101
        CLI
wait:   INX
        BNE wait
        INY
        JMP wait
irq:    STX $11
        STY $12
        LDX log
        LDA $5103
        STA $200,X
        LSR $12
        ROR $11
        LSR $12
        ROR $11
        LSR $12
        ROR $11
        LDA $11
        STA $201,X
${reads.map((a, k) => `        LDA ${a}
        STA ${0x202 + k},X
`).join('')}
${name === 'fax' ? `        LDY log
        LDA table,Y
        STA $2000
        LDA table+1,Y
        TAY
        LDA $2100,Y
        STA $20c,X
` : ''}        TXA
        CLC
        ADC #13
        STA log
        LDX #0
        LDY #0
        RTI
`, table.slice(0, TABLE));
  const held = Array.from({ length: frames }, (_, k) => [0, 1].map(() => (k === 0 ? 0 : r(65536) & 0xbfff))); // MAME stretches the service button's signal
  return { name: `the bus, ${name}`, set: name, storages: storages(r, name, maincpu), frames, held };
}

// The two processors: the program gives the sound board 512 bytes, one after the other, and keeps the answer to each, which the sound board makes with its RAM, a
// table, and the 6532's timer.
function talkRun(name: string, seed: number): BoardRun {
  const r = random(seed);
  const pia = (at: number): string => `
        LDA #0
        STA ${at + 1}
        STA ${at + 3}
        STA ${at}            ; port A takes the other's bytes, and port B gives this one's
        LDA #$ff
        STA ${at + 2}
`;
  const maincpu = game(r, name, `
start:  SEI
        LDX #$ff
        TXS
${pia(0x5200)}
        LDA #$2c
        STA $5201
        STA $5203
        LDX #0
        LDY #0
slow:   INX
        BNE slow
        INY
        CPY #8
        BNE slow
        LDA $5200
        LDX #0
one:    LDA table,X
        STA $5202
one1:   LDA $5201
        BPL one1
        LDA $5200
        STA $200,X
        INX
        BNE one
two:    LDA table+$100,X
        STA $5202
two1:   LDA $5201
        BPL two1
        LDA $5200
        STA $300,X
        INX
        BNE two
stop:   JMP stop
irq:    RTI
`, Array.from({ length: TABLE }, () => r(256)));
  const sound = `
start:  SEI
        LDX #$ff
        TXS
${pia(0x1000)}
        LDA #$2d
        STA $1001
        LDA #$2c
        STA $1003
        LDA $1000
        LDA #0
        STA $40
        CLI
wait:   JMP wait
irq:    LDA $1000
        STA $41
        AND #$3f
        TAX
        LDA $6000,X
        EOR $00,X
        STA $00,X
        LDA $41
        ORA #$20
        STA $0816           ; the timer, 64 cycles a step: it does not end before it is read
        LDY #100
pause:  DEY
        BNE pause
        LDA $0804
        CLC
        ADC $00,X
        EOR $40
        STA $40
        STA $1002
        RTI
`;
  return { name: `the two processors, ${name}`, set: name, storages: storages(r, name, maincpu, sound), frames: 90, held: [] };
}

// The sound board's effects: its program gives the MC6840 and the effects' registers random bytes, with a random time before the next.
function effectRun(name: string, seed: number): BoardRun {
  const r = random(seed);
  const control = [0x82, 0x80, 0x82]; // of timers 1, 2 and 3
  const table: number[] = [];
  const write = (at: number, value: number, wait = r(160)): void => { table.push(at, value, 1 + wait); };
  // A control register without interrupts, single pulses and comparisons; one timer always counts the noise, as MAME makes none otherwise.
  const register = (k: number): number => { const v = (r(8) ? 0x80 : 0) | (r(3) ? 0x10 : 0) | r(4) << 1 & 6 | (k === 2 ? r(2) : 0); return control.every((c, i) => i === k || c & 2) ? v & ~2 : v; };
  while (table.length < 3 * 0x7f0) {
    const k = r(3);
    if (r(3) === 0) {
      control[k] = register(k);
      write(1, control[1] | (k === 0 ? 1 : 0), 0);
      if (k !== 1) write(0, control[k]);
    } else if (r(2)) {
      const wide = control[k] & 4 ? r(10) << 8 | r(60) : r(4) ? r(900) : r(4000);
      write(2 + 2 * r(3), wide >> 8, 0);
      write(3 + 2 * k, wide & 255);
    } else {
      const at = r(4);
      write(0x10 + at, r(256) & (at === 0 && r(2) ? 0xfd : 0xff));
    }
  }
  // The noise counts E's cycles from power-on until the program has it wait for timer 1, and MAME's 6502 begins 2 cycles sooner than UGM's: so UGM's program does that as much sooner.
  const [sound, sooner] = [['NOP', ''], ['', 'NOP']].map(([before, after]) => `
at      = $10
start:  SEI
        LDX #$ff
        TXS
        LDA #1
        ${before}
        STA $3000
        ${after}
        LDA #7
        STA $3001
        LDA #3
        STA $3002
        LDA #5
        STA $3003
        LDA #$40            ; all timers' latches
        STA $2802
        STA $2803
        STA $2805
        STA $2807
        LDA #$82
        STA $2800           ; timer 3
        LDA #$81
        STA $2801           ; timer 2, by the noise
        LDA #$82
        STA $2800           ; timer 1
        LDA #0
        STA at
        LDA #$58
        STA at+1
        LDX #0
        LDY #$40
        STY $2802
        STY $2805
        STY $2807
        STY $2803
next:   LDY #0
        LDA (at),Y
        TAX
        INY
        LDA (at),Y
        STA $2ff0,X
        INY
        LDA (at),Y
        TAY
wait:   DEY
        BNE wait
        CLC
        LDA at
        ADC #3
        STA at
        BCC next
        INC at+1
        BNE next
irq:    RTI
`);
  const all = storages(r, name, game(r, name, 'start:  SEI\nstop:   JMP stop\nirq:    RTI\n'), sound, new Uint8Array(2048), table);
  return { name: `the effects, ${name}`, set: name, storages: all, apart: { audiocpu: talks(random(seed + 1), sooner, table) }, frames: 30, held: [], sound: { of: 'board', rate: 894886, samples: 440000 } };
}

// The sound board's music: three notes, whose counts are powers of 2, because MAME steps through their waves in 2 ^ 24ths. One begins after the other.
function musicRun(name: string, seed: number): BoardRun {
  const r = random(seed);
  const sound = `
start:  SEI
        LDX #$ff
        TXS
${[[0, 2048], [1, 256], [2, 1024]].map(([k, count]) => `
        LDA #${k << 6 | 0x36}
        STA $1803
        LDA #${count & 255}
        STA ${0x1800 + k}
        LDA #${count >> 8}
        STA ${0x1800 + k}
        LDY #40
        LDX #${r(200)}
wait${k}:  DEX
        BNE wait${k}
        DEY
        BNE wait${k}
`).join('')}
stop:   JMP stop
irq:    RTI
`;
  const all = storages(r, name, game(r, name, 'start:  SEI\nstop:   JMP stop\nirq:    RTI\n'), sound);
  return { name: `the music, ${name}`, set: name, storages: all, frames: 12, held: [], sound: { of: 'music', rate: 894886, samples: 150000 } };
}

// The sounds of the boards without a sound board: the loudspeaker's level and the tone, turned on and off at random. MAME makes a tone heard or not for each 20 ms as a
// whole, by what the program wrote last before their end, so the program writes just after their beginning; the tone's length it writes at once, as in MAME the tone has
// another until then. MAME also puts further levels between a tone's 32, so the tone has the same length throughout, and only samples at which one of the 32 begins are
// compared: of 25 of them one, which is never at the beginning of 20 ms. In Targ the PROM has silence at some addresses.
function toneRun(name: string, seed: number, length: number, at: number): BoardRun {
  const r = random(seed);
  const [number, every] = [255 - length, 25 * length];
  const targ = Uint8Array.from({ length: 32 }, (_, i) => (i === 1 || r(3) ? number : r(2) * 255));
  const table = Array.from({ length: 256 }, (_, i) => r(256) & 1 | (i < 2 || r(4) ? 0x80 : 0));
  // So many cycles: 30 more than a loop's, at most.
  const wait = (cycles: number, label: string): string => {
    const [n, m] = [Math.floor((cycles - 31) / 1281), 255];
    let left = cycles - 1 - n * (5 * m + 6);
    const k = Math.floor((left - 5) / 5);
    left -= 1 + 5 * k;
    return `
        LDY #${n}
${label}1: LDX #${m}
${label}2: DEX
        BNE ${label}2
        DEY
        BNE ${label}1
        LDY #${k}
${label}3: DEY
        BNE ${label}3
${left % 2 ? '        STA $20\n' : ''}${'        NOP\n'.repeat((left - 3 * (left % 2)) / 2)}`;
  };
  const maincpu = game(r, name, `
start:  SEI
        LDX #$ff
        TXS
        LDA #0
        STA $5200
        STA $10
        LDA #${name === 'targ' ? 1 : number}
${'        NOP\n'.repeat(6)}        STA $5201
${wait(14068, 'first')}
next:   LDX $10
        LDY table,X
        LDA #0
        STA $5201
        STY $5200
${name === 'targ' ? `        LDA table+$100,X
        AND #$02
        ORA #$01` : `        LDA #${number}
        NOP
        NOP`}
        STA $5201
        INC $10
${wait(14111 - 35, 'then')}
        JMP next
irq:    RTI
`, [...table, ...bytes(r, 0x300)]);
  const all = { ...storages(r, name, maincpu), ...(name === 'targ' ? { targ } : {}) };
  const rate = name === 'targ' ? 125000 : 525000;
  return { name: `the sounds, ${name}`, set: name, storages: all, frames: 30, held: [], sound: { rate, samples: Math.floor(rate * 0.45 / every), every, at } };
}

export const EXIDY_6502: BoardCheck = {
  id: 'exidy-6502-mame',
  machine: 'exidy-6502',
  files: ['exidy-6502/exidy-6502', 'exidy-6502/sound', 'mc6840/mc6840', 'mos6502/mos6502', 'mos6520/mos6520', 'mos6532/mos6532', 'i8253/i8253', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: BOARDS.find((b) => b.machine === 'exidy-6502')!.ports,
  frameTicks: (root) => (root.startsWith('exidy_tones') ? 11760 : 29833),
  memory: (set) => {
    const board = isEarly(set.name) ? 'board' : 'pair.board';
    return [{ storage: `${board}.ram`, bytes: 1, cpu: ':maincpu', from: 0, to: 0x7f }, { storage: `${board}.ram`, at: 0x200, bytes: 1, cpu: ':maincpu', from: 0x200, to: 0x3ff },
      { storage: `${board}.picture.characters`, bytes: 1, cpu: ':maincpu', from: 0x4000, to: 0x43ff },
      ...(set.name === 'sidetrac' ? [] : [{ storage: `${board}.cells`, bytes: 1 as const, cpu: ':maincpu', ...(isTwoBit(set.name) ? { from: 0x6000, to: 0x6fff } : { from: 0x4800, to: 0x4fff }) }])];
  },
  // MAME has a sample of the sound board for each tick, and gives the mean of two: of the one after a step of the MC6840, and of the next, in which what the 6502 wrote
  // to let an output out, or for its loudness, is heard.
  sound: (rate, _right, _set, of) => {
    if (of === undefined) {
      return {
        first: 1, each: rate === 125000 ? 100 : 200, strobe: 'clocked', signals: ['tone', 'level'],
        mix: ([tone, level]) => Math.min(32767, Math.trunc(Math.fround(Math.fround((level & 1) * Math.fround(0.99)) + Math.fround(Math.fround(tone / 32768) * 0.25)) * 32767)),
      };
    }
    if (of === 'music') {
      let last: number | null = null;
      return {
        first: 1, strobe: 'pair.speaker.cpu.rdy', signals: ['pair.speaker.level'],
        mix: ([level]) => {
          if (last === null) { last = level; return null; }
          const mean = Math.fround((Math.fround(last / 32768) + Math.fround(level / 32768)) / 2);
          last = null;
          return Math.trunc(Math.fround(mean * Math.fround(0.5)) * 32767);
        },
      };
    }
    let [odd, open, loud] = [true, 0, 0];
    return {
      first: 1, strobe: 'pair.speaker.cpu.rdy', signals: ['timers.now', 'timers.open', 'mix'].map((x) => `pair.speaker.${x}`),
      mix: (values) => {
        odd = !odd;
        if (!odd) return null;
        const [level, ...now] = values.map((v, i) => v & [7, 7, 1023][i]);
        const sample = (): number => Math.fround([0, 1, 2].reduce((sum, k) => sum + ((level & open) >> k & 1 && !(k === 0 && loud >> 9) ? Math.trunc((loud >> (3 * k) & 7) * 5461 / 7) : 0), 0) / 32768);
        const before = sample();
        [open, loud] = now;
        return Math.trunc(Math.fround(Math.fround(Math.fround(before + sample()) / 2) * Math.fround(0.5)) * 32767);
      },
    };
  },
  runs: () => [pictureRun('sidetrac', 401), pictureRun('targ', 402), pictureRun('spectar', 403), pictureRun('venture', 404), pictureRun('teetert', 405), pictureRun('pepper2', 406), pictureRun('fax', 407),
    meetingRun('venture', 408), meetingRun('teetert', 409), meetingRun('pepper2', 410), meetingRun('fax', 411),
    busRun('sidetrac', 412), busRun('targ', 413), busRun('spectar', 414), busRun('venture', 415), busRun('pepper2', 416), busRun('fax', 417), talkRun('venture', 418), effectRun('venture', 419), musicRun('venture', 420), toneRun('spectar', 421, 8, 198), toneRun('targ', 422, 4, 98)],
  seen: [
    { pictures: '71d7040286dab0d4c71961390b548c2580e873504bd38424a9179c81e6be197a', memory: '4de8687821c0903f215605f08e83eec70d83faa45d5ed689906ad1f9508e5a87' },
    { pictures: '2ead2100a52cf1e686314c4c9ef8f335fdbba538581048909beb0d99e33d6faf', memory: 'b747080b4c03fe0a3ca15295e38f5083317fb44b6b2aeab2740167ffe1d20dfa' },
    { pictures: '4fef760739576dc8975bf70d6234acc2381641c1cf6b9f673468317ff1f426cb', memory: '50459eba8cf8931509b0ae4461530318c5495a2905d233c49a3ce27efc25c561' },
    { pictures: '2a4e5d45913829eacf5e7a13b99cb3bc52a34e479640e9eea2d2a1a7e8cde6eb', memory: '25b9bc9680a0266a8394a6fd9900e1d81049c3b88b7a2165aece3eb9360e4b3a' },
    { pictures: '07ce55d1fd55f22494b9736d35c3a5b623168a8711a741e962eeba7f3aaf89a1', memory: 'fd44d1674025e0be53a482e8ca1c60a910bb3d0a5f0b0670bd0aaaf8f0ac1901' },
    { pictures: '29fc23a965c77eddfc14c2287f0ec68bf81b92d63113f06848be2d5f06d8eea3', memory: '1ce2743904151313ee98aead8036c1e9f806923bef0ec732abc884ca91d0b418' },
    { pictures: 'fdddc583991d7fb67b14f85d2b2c30d588a6b3892c06f4f82be35f7af55d53b2', memory: '308671a0ac34bd1dbf131826c8abe42f27480f9bcd3b83132d79c846a20ce5e0' },
    { pictures: 'b46769617831ba3d245b42639d456b7411250c677c31037364d545a59898c139', memory: 'ef47df6efec36055fc6b4ff43313373000c8ea676276e7806b6de1122911c8b8' },
    { pictures: 'b46769617831ba3d245b42639d456b7411250c677c31037364d545a59898c139', memory: 'f4d0791578a0feaeae3bee6d7a261187bd846a8b0492275565c8c05b50169654' },
    { pictures: 'b46769617831ba3d245b42639d456b7411250c677c31037364d545a59898c139', memory: '83e6dde35449e5f83bdb4d5ab65c929cd9ed35b0f6f288a78a39128d49b37173' },
    { pictures: 'b46769617831ba3d245b42639d456b7411250c677c31037364d545a59898c139', memory: '5d7e0131a330866d10d2dc649d52c072dc97ea9d4d74ba0c38b05d57c44a748c' },
    { pictures: '2929aca0dcd081f78b76a97bad1fcde8d67f02fbce7f82a76a75a5401fb879f1', memory: '4fe56e36624d6fa3161d1faa45bcd0c103e4b6c4114d80b9c420acb49a225372' },
    { pictures: '11d63ff17fd59842a1e89dcf1058940be5b004239e50cebac4a5992d6bd8b8a0', memory: '1dd36f8db5928589356afd6ca398ea35f03077c7b862186d19acaeca4d14ac3f' },
    { pictures: 'bc3ef96f63590b24a8952de9d581ca6b75fa6379fe342619ce744e5489e95e86', memory: 'af60279b112e1065c35e444f85ef6d29b65334c004a0ba8b0ceab04104b749be' },
    { pictures: 'cfe7e95fb512ea6557868829533c57f2a0899202a7c1e29da5df271fdb6e668e', memory: '9f12c8e618c72cb941f8cbb3bf3b786970f00f48e2013c30812f4722c3489d80' },
    { pictures: 'cfe7e95fb512ea6557868829533c57f2a0899202a7c1e29da5df271fdb6e668e', memory: 'b11a47a61a0647517876046e82e6cc0524d4adbf7816eaad5a200d99297a3bab' },
    { pictures: 'cfe7e95fb512ea6557868829533c57f2a0899202a7c1e29da5df271fdb6e668e', memory: '133998bdf0d10f530e0a39c4bc27a1ac806a80241e2aafc7546a99ed1a180d5a' },
    { pictures: '83cc7e118710afa856a9f10f58d1cc6d6344050c6c1a977d8c2457b51556afc8', memory: '4512c7c93eaa3f102fd3ebedf30b3a96c6a63e076850b76a7e57a70a386554cd' },
    { pictures: '91e0c31eb2d6776a903dc5456c5e72e1e447c2d835cebbcde87581738cac735b', memory: '70a7834e098e8d81833e84c7e1cdc0f45a075d86a919542beea3f9503a2ee6d1', sound: 'e863273f2ee85379011d85558a0f337beecdcf6ddc4252ee562985eccce2e8da' },
    { pictures: '96a12deebdc8a3421e923d2fc00a649326f0b5167b48ffd231941a415777308c', memory: '70a7834e098e8d81833e84c7e1cdc0f45a075d86a919542beea3f9503a2ee6d1', sound: '9d399a745fcf3d66e5eebbe16d6a0cdbb0009e86db5f53ca90725e09f5d46dae' },
    { pictures: '6ecad2d53f032b9adfed9aeef56e6be86fcc506e0d5a7e0ee0a374a9cc9668bd', memory: 'f5a6578e879e063e9288c105a733f8929a2e499c1a6f2fde403f4d2b9840aece', sound: '704e76c8be59d74d8f890582083d1dc3991250ddec2dd4cc90ab0921d7a79af0' },
    { pictures: 'e518f7b438f96939d62185a9e520b8efd650142883b13147e97220be0e5788d1', memory: 'f5a6578e879e063e9288c105a733f8929a2e499c1a6f2fde403f4d2b9840aece', sound: '626c3d1f22b9a84652f5305455d95f087764b709b3ef8007724f501a50813335' },
  ],
};

export const exidy6502Mame = checkOf(EXIDY_6502);
