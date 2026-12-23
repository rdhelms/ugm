// The NES's cartridge boards (machines/nes, root nes) against the whole NES of ares
// (https://github.com/ares-emulator/ares, ISC), at revision ARES_REVISION. The corpus is UGM's own: one test program,
// which this file builds (test/asm6502.ts) for every board of BOARDS, under UGM's licence. Each 4 KiB of its PRG ROM
// holds the whole program and starts with its own number, and each 1 KiB of its CHR ROM starts with its own number,
// so that the program runs whatever the board's registers say, and can tell what they show.
//
// The program writes numbers from a sequence to the board's registers, and after each step reads: the number of the
// bank in every 4 KiB of the processor's addresses, the PRG RAM (which it writes too), the registers that the board lets
// be read, the number of the bank in every 1 KiB of the pattern tables (and what a write there leaves), and what
// writes to each of the four nametables leave in them. All of it is added into a log in the RAM. Then it shows a
// picture of 256 tiles and 64 sprites through the banks that the last step left, and on a board with an interrupt
// counter sets that going every frame; each interrupt moves the scroll, so that the picture tells the lines they
// came at. A run is that, for FRAMES frames; it takes the last picture (the colour's number and emphasis of each dot),
// the log, the console's nametable RAM and the PRG RAM. Each run has the SHA-256 of those bytes as ares gives them, driven
// by test/nes-ares-oracle.cpp; test/nes-ares.test.ts compiles ares at that revision (fetched at test time, never stored
// here) and requires that it gives exactly these hashes. The check runs each run on the WebAssembly tier and requires
// the same bytes. The unit of the result is one run.
//
// The runs keep away from what boards.ugm says it does otherwise than ares, and from the values that ares starts with
// at random.

import { elaborate } from '../src/elaborate.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { assemble } from '../test/asm6502.ts';
import { NES_FILES } from './accuracycoin.ts';

export const ARES_REVISION = '99a40a48677075c4b6b120ef69c656fe48fbed98';
export const FRAMES = 60;
const FRAME_TICKS = 341 * 262;

type Next = (n: number) => number; // a number from 0 to n - 1
type Writes = [address: number, value: number][];

export type Board = {
  name: string;
  mapper: number;
  submapper?: number;
  ares: string; // ares's name for the board
  attributes?: Record<string, string>; // and what else its front end says of the cartridge
  prg: number; // KiB
  chr?: number; // KiB of CHR ROM
  chrRam?: number; // KiB of CHR RAM
  ram?: number; // bytes of PRG RAM
  battery?: boolean;
  eeprom?: number; // bytes of a serial EEPROM
  flash?: boolean; // the PRG ROM is a flash memory
  wiring?: 0 | 1 | 2 | 3; // the header's nametable bits: bit 0 vertical mirroring, bit 1 four-screen
  step: (next: Next, k: number) => Writes; // the writes of step k; none ends the steps
  first?: Writes; // before the first step
  last?: Writes; // before the picture
  reads?: number[]; // the registers read after each step
  ramAt?: number[]; // where the PRG RAM is written and read
  from?: number; // the first address whose bank is read, in units of $1000
  irq?: { start: string; ack: string }; // code that sets the counter going at the start of a frame, and answers it
  sprites?: 0 | 1; // which pattern table the sprites have in the picture; the background has the other
  tall?: boolean; // sprites of 8 by 16 dots
};

// A pseudo-random sequence (a 32-bit xorshift).
function sequence(seed: number): Next {
  let s = seed >>> 0 || 1;
  return (n) => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s % n;
  };
}

// ----- the boards -----

// A write to a latch that takes every address from $8000 on, of the value that the ROM holds at the address, so that a
// bus conflict changes nothing.
const latch = (mask = 0xff) => (next: Next): Writes => {
  const v = next(256) & mask;
  return [[0x8000 | (next(8) << 12) | TABLE | v, v]];
};
// A write to one of some addresses.
const ports = (addresses: number[], mask = 0xff) => (next: Next): Writes => [[addresses[next(addresses.length)], next(256) & mask]];
// Several steps' writes in one.
const both = (...steps: ((next: Next) => Writes)[]) => (next: Next): Writes => steps.flatMap((s) => s(next));
const oneOf = (...steps: ((next: Next) => Writes)[]) => (next: Next): Writes => steps[next(steps.length)](next);
const range = (from: number, count: number, by = 1): number[] => Array.from({ length: count }, (_, k) => from + k * by);
const RAM_AT = [0x6003, 0x6804, 0x7005, 0x7806, 0x7f07];

const write = (address: number, value: number): string => ` lda #${value}\n sta $${address.toString(16)}\n`;

// The MMC1's serial port.
const serial = (address: number, value: number): Writes => range(0, 5).map((k): [number, number] => [address, (value >> k) & 1]);
// Not bit 4 of the PRG bank, which takes the PRG RAM away: ares gives 0 for it.
const mmc1 = (next: Next): Writes => { const r = next(4); return serial(0x8000 | (r << 13) | next(0x1fff), next(r === 3 ? 16 : 32)); };
const MMC1_FIRST = [0, 1, 2, 3].flatMap((r) => serial(0x8000 | (r << 13), 0));
// The MMC6's bits that let half of its RAM be read and written: not written alone, which ares lets be.
const HALF = [0, 2, 3];
// The MMC3 and those whose registers it has: a register and its value, or another register.
const mmc3 = (more: number[], mask = 0xff, select = 0xc7) => oneOf(
  (next) => [[0x8000, next(256) & select], [0x8001, next(256) & mask]],
  (next) => [[0x8000, next(256) & select], [0x8001, next(256) & mask]],
  ports([0xa000, ...more]),
);
const MMC3_IRQ = {
  start: `${write(0xe000, 0)}${write(0xc000, 37)}${write(0xc001, 0)}${write(0xe001, 0)}`,
  ack: `${write(0xe000, 0)}${write(0xe001, 0)}`,
};
const vrcAt = (a0: number, a1: number) => (register: number): number => (register & 0xf000) | ((register & 1) << a0) | (((register >> 1) & 1) << a1);
const VRC4_REGISTERS = [0x8000, 0x9000, 0x9001, 0x9002, 0x9003, 0xa000, ...[0xb000, 0xc000, 0xd000, 0xe000].flatMap((a) => range(a, 4))];
const vrc4 = (a0: number, a1: number) => ({
  attributes: { 'pinout/a0': String(a0), 'pinout/a1': String(a1) },
  step: both(ports(VRC4_REGISTERS.map(vrcAt(a0, a1))), ports(VRC4_REGISTERS.map(vrcAt(a0, a1)))),
  irq: {
    start: write(vrcAt(a0, a1)(0xf000), 0x05) + write(vrcAt(a0, a1)(0xf001), 0x0d) + write(vrcAt(a0, a1)(0xf002), 0x02),
    ack: write(vrcAt(a0, a1)(0xf002), 0x02),
  },
});
const vrc2 = (a0: number, a1: number) => {
  const at = vrcAt(a0, a1);
  const registers = VRC4_REGISTERS.filter((r) => r !== 0x9002 && r !== 0x9003).map(at);
  return { attributes: { 'pinout/a0': String(a0), 'pinout/a1': String(a1) }, step: both(ports(registers), ports(registers)) };
};
const vrc6 = (a0: number, a1: number) => {
  const at = vrcAt(a0, a1);
  return {
    attributes: { 'pinout/a0': String(a0), 'pinout/a1': String(a1) },
    // $B003's bits 5..4 are left 0 and bit 5 is 1: the mode of the banks that the games use.
    step: oneOf(ports([0x8000, 0xc000].map(at)), ports([0xd000, 0xe000].flatMap((a) => range(a, 4)).map(at)), (next: Next): Writes => [[at(0xb003), 0xa0 | (next(4) << 2)]]),
    first: [[at(0xb003), 0xa0]] as Writes,
    irq: { start: write(at(0xf000), 0xd5) + write(at(0xf001), 0x02), ack: write(at(0xf001), 0x02) },
  };
};
const fme7 = (registers: number[]) => (next: Next): Writes => { const k = registers[next(registers.length)]; return [[0x8000, k], [0xa000, next(k > 8 && k < 12 ? 64 : 256)]]; };
const FME7_IRQ = {
  start: [[13, 0], [14, 0x00], [15, 0x15], [13, 0x81]].map(([r, v]) => write(0x8000, r) + write(0xa000, v)).join(''),
  ack: [[13, 0], [14, 0x20], [15, 0x07], [13, 0x81]].map(([r, v]) => write(0x8000, r) + write(0xa000, v)).join(''),
};
// Not nametables of the kind 0, which ares has otherwise than the chip.
const sachen = (next: Next): Writes => { const r = next(8); return [[0x4100, r], [0x4101, r === 7 ? 2 + next(6) : next(8)]]; };
const NAMCO_118 = both(...range(0, 2).map(() => (next: Next): Writes => [[0x8000, next(8)], [0x8001, next(64)]]));

// The serial EEPROM's lines, in $800D bits 5 (clock) and 6 (data): a bit, a start, an end.
const lines = (clock: number, data: number): Writes => [[0x800d, (clock << 5) | (data << 6)]];
const clocked = (bit: number): Writes => [...lines(0, bit), ...lines(1, bit)];
const eepromByte = (v: number): Writes => [...range(0, 8).flatMap((k) => clocked((v >> (7 - k)) & 1)), ...clocked(1)];
const eepromStart: Writes = [...clocked(1), ...lines(1, 0)];
const eepromEnd: Writes = [...clocked(0), ...lines(1, 1)];
// Three bytes stored at an address, with a step for each byte; then two of them read, with a step for each bit.
function eeprom(x24c01: boolean): Board['step'] {
  const at = 0x5e;
  const given = [0xc5, 0x3a, 0x96];
  const read = [...range(0, 8).map(() => clocked(1)), clocked(0), ...range(0, 9).map(() => clocked(1)), eepromEnd];
  const steps = x24c01
    ? [[...eepromStart, ...eepromByte(at << 1)], ...given.map(eepromByte), eepromEnd, [...eepromStart, ...eepromByte((at << 1) | 1)], ...read]
    : [[...eepromStart, ...eepromByte(0xa0)], eepromByte(at), ...given.map(eepromByte), eepromEnd, [...eepromStart, ...eepromByte(0xa0)], eepromByte(at), [...eepromStart, ...eepromByte(0xa1)], ...read];
  return (_, k) => steps[k] ?? [];
}

type Spec = Omit<Board, 'name' | 'mapper' | 'ares' | 'prg' | 'step'> & { step?: Board['step'] };
const board = (name: string, mapper: number, ares: string, prg: number, spec: Spec): Board => ({ name, mapper, ares, prg, step: latch(), ...spec });
const RAM = { ram: 8192, ramAt: RAM_AT };

// The PPU's address is moved in each vertical blank, because ares counts a line more when the first read of a frame is at
// the address of the last ones before the blank, which mmc5.ugm has the MMC5 forget (the NESdev wiki's "MMC5").
const MMC5 = {
  chr: 256, ram: 32768, ramAt: RAM_AT, attributes: { chip: 'MMC5' }, first: [[0x5101, 1], [0x5102, 2], [0x5103, 1]] as Writes,
  irq: { start: write(0x2006, 0).repeat(2) + write(0x5203, 37) + write(0x5204, 0x80), ack: ' bit $5204\n' },
};

export const BOARDS: Board[] = [
  board('NROM', 0, 'HVC-NROM-256', 32, { chr: 8, wiring: 1 }),
  board('SKROM (MMC1)', 1, 'HVC-SXROM', 256, { chr: 128, attributes: { chip: 'MMC1B2' }, ...RAM, first: MMC1_FIRST, step: mmc1 }),
  board('UOROM', 2, 'HVC-UOROM', 256, { chrRam: 8, wiring: 1 }),
  board('CNROM', 3, 'HVC-CNROM', 32, { chr: 32, wiring: 0 }),
  board('TLROM (MMC3)', 4, 'HVC-TLROM', 256, { chr: 256, attributes: { chip: 'MMC3B' }, ...RAM, step: mmc3([0xa001]), last: [[0x8000, 0]], irq: MMC3_IRQ }),
  board('HKROM (MMC6)', 4, 'HVC-HKROM', 256, { submapper: 1, chr: 256, attributes: { chip: 'MMC6' }, ram: 1024, battery: true, ramAt: [0x7003, 0x7204, 0x7405, 0x7e06], from: 8, step: oneOf(mmc3([], 0xff, 0xe7), (next) => [[0xa001, HALF[next(3)] << 6 | HALF[next(3)] << 4]]), last: [[0x8000, 0x20]], irq: MMC3_IRQ }),
  board('TLROM with the MC-ACC', 4, 'MC-ACC', 256, { submapper: 3, chr: 256, step: mmc3([]), last: [[0x8000, 0]], irq: MMC3_IRQ }),
  // Not the background's banks with sprites of 8 by 8 dots, which ares takes then too; nor the background's bank of 8 KiB,
  // which ares takes for both pattern tables; nor bit 2 of a bank of the PRG RAM, a second chip, which ares lacks.
  board('EWROM (MMC5)', 5, 'HVC-EWROM', 256, { ...MMC5, step: both(ports([0x5100, ...range(0x5113, 5)], 0xfb), ports([0x5101, 0x5130, ...range(0x5120, 8)])) }),
  board('EWROM with sprites of 8 by 16 dots', 5, 'HVC-EWROM', 256, { ...MMC5, tall: true, step: oneOf((next) => [[0x5101, 1 + next(3)]], ports([0x5130]), ports(range(0x5120, 12)), ports(range(0x5120, 12))) }),
  board('AOROM', 7, 'HVC-AOROM', 256, { chrRam: 8 }),
  board('PNROM (MMC2)', 9, 'HVC-PNROM', 128, { chr: 128, ...RAM, step: ports(range(0xa000, 6, 0x1000)), sprites: 0 }),
  board('FKROM (MMC4)', 10, 'HVC-FKROM', 256, { chr: 128, ...RAM, step: ports(range(0xa000, 6, 0x1000)) }),
  board('Color Dreams', 11, 'COLORDREAMS-74*377', 128, { chr: 128, wiring: 1 }),
  board('CPROM', 13, 'HVC-CPROM', 32, { chrRam: 16, wiring: 1 }),
  board('Bandai LZ93D50 with a 24C02', 16, 'BANDAI-LZ93D50', 256, {
    submapper: 5, chr: 256, step: ports(range(0x8000, 10)), from: 8,
    irq: { start: write(0x800a, 0) + write(0x800b, 0x40) + write(0x800c, 0x15) + write(0x800a, 1), ack: write(0x800b, 0x80) + write(0x800c, 0x07) + write(0x800a, 1) },
  }),
  board('Bandai LZ93D50, its 24C02 written and read', 16, 'BANDAI-LZ93D50', 256, { submapper: 5, chr: 256, eeprom: 256, step: eeprom(false), reads: [0x6000], from: 8 }),
  board('Jaleco SS88006', 18, 'JALECO-JF-23A', 256, {
    chr: 256, first: [...range(0x8000, 4), 0x9000, 0x9001, ...[0xa000, 0xb000, 0xc000, 0xd000].flatMap((a) => range(a, 4))].map((a) => [a, 0]),
    step: both(ports([...range(0x8000, 4), 0x9000, 0x9001, 0xf002]), ports([0xa000, 0xb000, 0xc000, 0xd000].flatMap((a) => range(a, 4)))),
    irq: { start: write(0xe000, 0) + write(0xe001, 4) + write(0xe002, 5) + write(0xe003, 1) + write(0xf000, 0) + write(0xf001, 1), ack: write(0xf001, 0) },
  }),
  board('Namco 163', 19, 'NAMCO-163', 256, {
    chr: 256, ...RAM, step: both(ports(range(0x8000, 12, 0x800)), ports([...range(0x8000, 16, 0x800)])), reads: [0x5000, 0x5800],
    irq: { start: write(0x5000, 0) + write(0x5800, 0xec), ack: write(0x5000, 0x80) + write(0x5800, 0xf6) },
  }),
  board('Konami VRC4 (mapper 21, A1 and A2)', 21, 'KONAMI-VRC-4', 256, { submapper: 1, chr: 256, ...RAM, ...vrc4(1, 2) }),
  board('Konami VRC4 (mapper 21, A6 and A7)', 21, 'KONAMI-VRC-4', 256, { submapper: 2, chr: 256, ...RAM, ...vrc4(6, 7) }),
  board('Konami VRC2 (mapper 22)', 22, 'KONAMI-VRC-2A', 128, { chr: 128, ...vrc2(1, 0), from: 8 }),
  board('Konami VRC4 (mapper 23, A0 and A1)', 23, 'KONAMI-VRC-4', 256, { submapper: 1, chr: 256, ...RAM, ...vrc4(0, 1) }),
  board('Konami VRC4 (mapper 23, A2 and A3)', 23, 'KONAMI-VRC-4', 256, { submapper: 2, chr: 256, ...RAM, ...vrc4(2, 3) }),
  board('Konami VRC2 (mapper 23)', 23, 'KONAMI-VRC-2', 128, { submapper: 3, chr: 256, ...RAM, ...vrc2(0, 1) }),
  board('Konami VRC4 (mapper 25, A1 and A0)', 25, 'KONAMI-VRC-4', 256, { submapper: 1, chr: 256, ...RAM, ...vrc4(1, 0) }),
  board('Konami VRC4 (mapper 25, A3 and A2)', 25, 'KONAMI-VRC-4', 256, { submapper: 2, chr: 256, ...RAM, ...vrc4(3, 2) }),
  board('Konami VRC2 (mapper 25)', 25, 'KONAMI-VRC-2', 128, { submapper: 3, chr: 256, ...RAM, ...vrc2(1, 0) }),
  board('Konami VRC6 (mapper 24)', 24, 'KONAMI-VRC-6', 256, { chr: 256, ...RAM, ...vrc6(0, 1) }),
  board('Konami VRC6 (mapper 26)', 26, 'KONAMI-VRC-6', 256, { chr: 256, ...RAM, ...vrc6(1, 0) }),
  board('Action 53', 28, 'ACTION53', 1024, { chrRam: 8, step: (next) => [[0x5000, [0, 1, 0x80, 0x81][next(4)]], [0x8000 | next(0x8000), next(64)]] }),
  board('UNROM 512', 30, 'UNROM-512', 512, { chrRam: 8, wiring: 1, attributes: { mirror: 'vertical' } }),
  board('UNROM 512, one page at a time', 30, 'UNROM-512', 512, { chrRam: 8, wiring: 2, attributes: { mirror: 'pcb' } }),
  board('UNROM 512, four nametables', 30, 'UNROM-512', 512, { chrRam: 8, wiring: 3, attributes: { mirror: 'external' } }),
  board('INL NSF', 31, 'INL-NSF', 1024, { chrRam: 8, wiring: 1, step: ports(range(0x5ff8, 8)) }),
  board('Irem G101', 32, 'IREM-G101', 256, { chr: 128, ...RAM, step: both(ports([0x8000, 0x9000, 0xa000]), ports(range(0xb000, 8))) }),
  board('Taito TC0190', 33, 'TAITO-TC0190', 256, { chr: 256, step: both(ports([0x8000, 0x8001]), ports([0x8002, 0x8003, ...range(0xa000, 4)])) }),
  board('BNROM', 34, 'HVC-BNROM', 128, { chrRam: 8, wiring: 1, submapper: 2 }),
  board('NINA-001', 34, 'AVE-NINA-001', 64, { submapper: 1, chr: 64, step: ports([0x7ffd, 0x7ffe, 0x7fff]), ...RAM, wiring: 1 }),
  board('PAL-ZZ', 37, 'PAL-ZZ', 256, { chr: 256, attributes: { chip: 'MMC3B' }, first: [[0xa001, 0x80]], step: both(ports([0x6000]), mmc3([])), from: 8, last: [[0x8000, 0]], irq: MMC3_IRQ }),
  board('NES-QJ', 47, 'NES-QJ', 256, { chr: 256, attributes: { chip: 'MMC3B' }, first: [[0xa001, 0x80]], step: both(ports([0x6000]), mmc3([])), from: 8, last: [[0x8000, 0]], irq: MMC3_IRQ }),
  board('Taito TC0690', 48, 'TAITO-TC0690', 256, {
    chr: 256, step: both(ports([0x8000, 0x8001, 0xe000]), ports([0x8002, 0x8003, ...range(0xa000, 4)])),
    irq: { start: write(0xc003, 0) + write(0xc000, 0xda) + write(0xc001, 0) + write(0xc002, 0), ack: write(0xc003, 0) + write(0xc002, 0) },
  }),
  board('Tengen 800032 (RAMBO-1)', 64, 'TENGEN-800032', 256, { chr: 256, step: mmc3([], 0xff, 0xef), last: [[0x8000, 0]], irq: MMC3_IRQ }),
  board('Tengen 800032, counting processor cycles', 64, 'TENGEN-800032', 256, {
    chr: 256, step: mmc3([], 0xff, 0xef), last: [[0x8000, 0]],
    irq: { start: `${write(0xe000, 0)}${write(0xc000, 211)}${write(0xc001, 1)}${write(0xe001, 0)}`, ack: MMC3_IRQ.ack },
  }),
  board('Irem H3001', 65, 'IREM-H3001', 256, {
    chr: 256, step: both(ports([0x8000, 0x9000, 0x9001, 0xa000]), ports(range(0xb000, 8))),
    irq: { start: write(0x9003, 0) + write(0x9005, 0x15) + write(0x9006, 0x40) + write(0x9004, 0) + write(0x9003, 0x80), ack: write(0x9005, 0x07) + write(0x9004, 0) },
  }),
  board('GNROM', 66, 'HVC-GNROM', 128, { chr: 32, wiring: 1 }),
  board('Sunsoft-3', 67, 'SUNSOFT-3', 256, {
    chr: 128, step: ports([0x8800, 0x9800, 0xa800, 0xb800, 0xe800, 0xf800]),
    irq: { start: write(0xd800, 0) + write(0x8000, 0) + write(0xc800, 0x15) + write(0xc800, 0x40) + write(0xd800, 0x10), ack: write(0x8000, 0) + write(0xc800, 0x07) + write(0xc800, 0x80) + write(0xd800, 0x10) },
  }),
  board('Sunsoft-4', 68, 'SUNSOFT-4', 128, { chr: 256, ...RAM, step: ports(range(0x8000, 8, 0x1000)) }),
  board('Sunsoft FME-7', 69, 'SUNSOFT-5B', 256, { chr: 256, step: both(fme7(range(0, 13)), fme7(range(0, 13))), irq: FME7_IRQ }),
  board('Sunsoft FME-7 with PRG RAM', 69, 'SUNSOFT-5B', 256, { chr: 256, ...RAM, first: [[0x8000, 8], [0xa000, 0xc0]], step: fme7([0, 3, 7, 9, 10, 11, 12]) }),
  board('Bandai 74161', 70, 'BANDAI-74161', 128, { chr: 128, wiring: 1 }),
  board('Camerica BF9093', 71, 'CAMERICA-BF9093', 256, { chrRam: 8, wiring: 1, step: ports([0xc000, 0xd123, 0xe456, 0xffff]) }),
  board('Camerica BF9097', 71, 'CAMERICA-BF9097', 256, { submapper: 1, chrRam: 8, step: ports([0xc000, 0x9000, 0xe456, 0x9fff]) }),
  board('Jaleco JF-17', 72, 'JALECO-JF-17', 128, { chr: 128, wiring: 1 }),
  board('Konami VRC3', 73, 'KONAMI-VRC-3', 128, {
    chrRam: 8, ...RAM, wiring: 0, step: ports([0xf000]),
    irq: { start: write(0xc000, 0) + write(0x8000, 0) + write(0x9000, 0xc) + write(0xa000, 0xb) + write(0xb000, 0xe) + write(0xc000, 3), ack: write(0xd000, 0) },
  }),
  board('Konami VRC1', 75, 'KONAMI-VRC-1', 128, { chr: 128, step: ports([0x8000, 0x9000, 0xa000, 0xc000, 0xe000, 0xf000]) }),
  board('Namco 3446', 76, 'NAMCO-3446', 128, { chr: 128, wiring: 1, step: NAMCO_118 }),
  board('Irem LROG017', 77, 'IREM-LROG017', 128, { chr: 32, chrRam: 8 }),
  board('Jaleco JF-16', 78, 'JALECO-JF-16', 128, { submapper: 1, chr: 128 }),
  board('Irem IF-12', 78, 'IREM-IF-12', 128, { submapper: 3, chr: 128 }),
  board('NINA-06', 79, 'AVE-NINA-06', 64, { chr: 64, wiring: 1, step: ports([0x4100, 0x4120, 0x5fff]), from: 8 }),
  board('Taito X1-005', 80, 'TAITO-X1-005', 256, { chr: 256, ram: 128, battery: true, ramAt: [0x7f03, 0x7f7c, 0x7f84], from: 8, step: oneOf(ports(range(0x7ef0, 16)), (next) => [[0x7ef8, next(2) ? 0xa3 : next(256)]]) }),
  board('Taito X1-017', 82, 'TAITO-X1-017', 256, { chr: 256, ram: 5120, battery: true, ramAt: [0x6003, 0x6904, 0x7205], from: 8, step: oneOf(ports([...range(0x7ef0, 7), 0x7efa, 0x7efb, 0x7efc]), (next) => [[[0x7ef7, 0x7ef8, 0x7ef9][next(3)], [0xca, 0x69, 0x84, 0][next(4)]]]) }),
  board('Konami VRC7', 85, 'KONAMI-VRC-7', 256, {
    submapper: 2, chr: 256, ...RAM, attributes: { 'pinout/a0': '4' },
    step: both(ports([0x8000, 0x8010, 0x9000, 0xe000]), ports([0xa000, 0xb000, 0xc000, 0xd000].flatMap((a) => [a, a | 0x10]))),
    irq: { start: write(0xe010, 0xd5) + write(0xf000, 0x02), ack: write(0xf000, 0x02) },
  }),
  board('Jaleco JF-13', 86, 'JALECO-JF-13', 128, { chr: 64, wiring: 1, step: ports([0x6000, 0x6123]), from: 8 }),
  board('Jaleco JF-05', 87, 'JALECO-JF-05', 32, { chr: 32, wiring: 1, step: ports([0x6000, 0x7123]), from: 8 }),
  board('Namco 3433', 88, 'NAMCO-3433', 128, { chr: 128, wiring: 1, step: NAMCO_118 }),
  board('Sunsoft-2 with CHR ROM', 89, 'SUNSOFT-2', 128, { chr: 128 }),
  board('Jaleco JF-19', 92, 'JALECO-JF-19', 256, { chr: 128, wiring: 0 }),
  board('Sunsoft-2 with CHR RAM', 93, 'SUNSOFT-2', 128, { chrRam: 8, wiring: 1, step: latch(0xf7), first: [[0x8001, 1]] }),
  board('UN1ROM', 94, 'HVC-UN1ROM', 128, { chrRam: 8, wiring: 1 }),
  board('Namco 3425', 95, 'NAMCO-3425', 128, { chr: 32, step: NAMCO_118 }),
  board('Bandai Oeka Kids', 96, 'BANDAI-OEKA', 128, { chrRam: 32, wiring: 1 }),
  board('Irem TAM-S1', 97, 'IREM-TAM-S1', 256, { chr: 8 }),
  board('GTROM', 111, 'GTROM', 512, { flash: true, chrRam: 16, step: ports([0x5000, 0x5abc]), from: 8 }),
  board('TKSROM', 118, 'HVC-TKSROM', 256, { chr: 128, attributes: { chip: 'MMC3B' }, ...RAM, step: mmc3([0xa001]), last: [[0x8000, 0]], irq: MMC3_IRQ }),
  board('TQROM', 119, 'HVC-TQROM', 128, { chr: 64, chrRam: 8, attributes: { chip: 'MMC3B' }, step: mmc3([], 0x7f), last: [[0x8000, 0]], irq: MMC3_IRQ }),
  board('TXC 22211A', 132, 'TXC-22211A', 64, { chr: 32, wiring: 1, step: both(ports([0x4100, 0x4101, 0x4102, 0x4103]), ports([0x8000])), reads: [0x4100], from: 8 }),
  board('Jaleco JF-11', 140, 'JALECO-JF-11', 128, { chr: 128, wiring: 1, step: ports([0x6000, 0x7123]), from: 8 }),
  board('Sachen SA-0037', 148, 'UNL-SA-0037', 64, { chr: 64, wiring: 1 }),
  board('Sachen 74LS374N', 150, 'UNL-Sachen-74LS374N', 64, { chr: 64, first: [[0x4100, 7], [0x4101, 2]], step: sachen, reads: [0x4101], from: 8 }),
  board('Bandai 74161 with one page at a time', 152, 'BANDAI-74161A', 128, { chr: 128 }),
  board('Bandai LZ93D50 with RAM', 153, 'BANDAI-LZ93D50', 512, { chrRam: 8, ram: 8192, battery: true, ramAt: RAM_AT, step: ports([...range(0x8000, 10), 0x800d]) }),
  board('Namco 3453', 154, 'NAMCO-3453', 128, { chr: 128, step: both(NAMCO_118, ports([0xc001])) }),
  board('SKROM with the MMC1A', 155, 'HVC-SXROM', 256, { chr: 128, attributes: { chip: 'MMC1A' }, ...RAM, first: MMC1_FIRST, step: mmc1 }),
  board('Tengen 800037', 158, 'TENGEN-800037', 256, { chr: 128, step: mmc3([], 0xff, 0xef), last: [[0x8000, 0]], irq: MMC3_IRQ }),
  board('Bandai LZ93D50, its X24C01 written and read', 159, 'BANDAI-LZ93D50', 256, { chr: 256, eeprom: 128, step: eeprom(true), reads: [0x6000], from: 8 }),
  board('TXC 22211B (JV001)', 172, 'TXC-22211B', 32, { chr: 32, step: both(ports([0x4100, 0x4101, 0x4102, 0x4103]), ports([0x8000])), reads: [0x4100], from: 8 }),
  board('TXC 22211C', 173, 'TXC-22211C', 32, { chr: 64, wiring: 1, step: both(ports([0x4100, 0x4101, 0x4102, 0x4103]), ports([0x8000])), reads: [0x4100], from: 8 }),
  board('UNROM with its first bank fixed', 180, 'HVC-UNROMA', 128, { chrRam: 8, wiring: 1 }),
  board('Sunsoft-1', 184, 'SUNSOFT-1', 32, { chr: 32, wiring: 1, step: ports([0x6000, 0x7123]), from: 8 }),
  board('Namco 118', 206, 'NAMCO-118', 128, { chr: 64, wiring: 1, step: NAMCO_118 }),
  board('Namco 175', 210, 'NAMCO-175', 256, { submapper: 1, chr: 256, wiring: 1, ...RAM, step: ports(range(0x8000, 16, 0x800)) }),
  board('Namco 340', 210, 'NAMCO-340', 256, { submapper: 2, chr: 256, step: ports([...range(0x8000, 8, 0x800), 0xe000, 0xe800, 0xf000]) }),
  board('Magic Floor', 218, 'MAGICFLOOR', 32, { attributes: { 'pinout/va10': '10' }, wiring: 1 }),
  board('Multicart of 74 ICs (mapper 225)', 225, 'UNL-BMC-128', 1024, { chr: 512, step: (next) => [[0x8000 | next(0x8000), 0]] }),
  board('Action 52', 228, 'MLT-ACTION52', 1536, { chr: 512, step: (next) => { const a = 0x8000 | next(0x8000); return [[(a & 0x1800) === 0x1000 ? a ^ 0x800 : a, next(4)]]; } }),
  board('Multicart (mapper 229)', 229, 'UNL-BMC-32', 512, { chr: 256, step: (next) => [[0x8000 | next(0x8000), 0]] }),
  board('Camerica BF9096', 232, 'CAMERICA-BF9096', 256, { chrRam: 8, wiring: 1, step: ports([0x8000, 0xbfff, 0xc000, 0xffff]) }),
  board('Camerica BF9096, bits swapped', 232, 'CAMERICA-BF9096A', 256, { submapper: 1, chrRam: 8, wiring: 1, step: ports([0x8000, 0xbfff, 0xc000, 0xffff]) }),
  board('Sachen 74LS374NA', 243, 'UNL-Sachen-74LS374NA', 64, { chr: 128, first: [[0x4100, 7], [0x4101, 2]], step: sachen, reads: [0x4101], from: 8 }),
];

// The voices that some boards have. A run writes to a board's registers, then takes the level of its sound for FRAMES
// frames, as the levels one after another and how long each lasts.
export type Voice = Board & {
  every: number; // the processor cycles from one of ares's samples to the next
  unit: number; // the least difference of two levels, as the 65535ths of the 2A03 mixer's 1.0
  // Whether to begin where the level first rises from its lowest after the first frame, and not after the silence before
  // the sound: the VRC6's dividers start otherwise in ares, which runs those of channels that are off.
  settled: boolean;
};
const voice = (name: string, of: string, every: number, unit: number, settled: boolean, first: Writes): Voice =>
  ({ ...BOARDS.find((b) => b.name === of)!, name, every, unit, settled, first, step: () => [], last: undefined, irq: undefined, ramAt: [] });
const vrc6Voice = (name: string, first: Writes): Voice => voice(name, 'Konami VRC6 (mapper 24)', 1, 65535 / 122, true, first);
// The 163's RAM: 8 bytes for each channel, the last first, and waves.
const namcoVoice = (name: string, channels: { frequency: number; length: number; at: number; volume: number }[]): Voice => {
  const wave = sequence(channels.length);
  const ram: number[] = Array.from({ length: 128 }, () => wave(256));
  channels.forEach((c, k) => {
    ram.splice(120 - 8 * k, 8, c.frequency & 0xff, 0, (c.frequency >> 8) & 0xff, 0, (256 - c.length) | (c.frequency >> 16), 0, c.at, ((channels.length - 1) << 4) | c.volume);
  });
  // One channel for a while, so that in ares too, whose RAM starts at $FF, the first channel has its turn next; then all
  // the RAM, in silence.
  const one: Writes = [[0xe000, 0], [0xf800, 0x7f], [0x4800, 0]];
  return voice(name, 'Namco 163', 15, 257 / 2 / channels.length, false, [...one, ...one, ...one, [0xe000, 0x40], [0xf800, 0x80], ...ram.map((v): [number, number] => [0x4800, v]), [0xe000, 0]]);
};
const psg = (writes: [number, number][]): Writes => writes.flatMap(([r, v]): Writes => [[0xc000, r], [0xe000, v]]);
export const VOICES: Voice[] = [
  vrc6Voice('VRC6, a pulse', [[0x9000, 0x7b], [0x9001, 0x35], [0x9002, 0x81]]),
  vrc6Voice('VRC6, the second pulse', [[0xa000, 0x7f], [0xa001, 0x02], [0xa002, 0x80]]),
  vrc6Voice('VRC6, the sawtooth', [[0xb000, 0x1d], [0xb001, 0x70], [0xb002, 0x80]]),
  vrc6Voice('VRC6, the sawtooth past its accumulator\'s end', [[0xb000, 0x3a], [0xb001, 0x11], [0xb002, 0x81]]),
  namcoVoice('163, one channel', [{ frequency: 0x4321, length: 32, at: 3, volume: 11 }]),
  namcoVoice('163, four channels', range(0, 4).map((k) => ({ frequency: 0x2345 * (k + 1), length: 16 + 20 * k, at: 17 * k, volume: 15 - 3 * k }))),
  namcoVoice('163, eight channels', range(0, 8).map((k) => ({ frequency: 0x1b57 * (k + 1), length: 128 - 12 * k, at: 11 * k, volume: 8 + (k % 8) }))),
  voice('5B, a tone', 'Sunsoft FME-7', 16, 1000, false, psg([[0, 0x34], [1, 0], [7, 0x3e], [8, 15]])),
  voice('5B, three tones', 'Sunsoft FME-7', 16, 1000, false, psg([[0, 0x34], [1, 0], [2, 0x81], [3, 0], [4, 0x05], [5, 1], [7, 0x38], [8, 15], [9, 15], [10, 15]])),
];

// The first LEVELS levels in units and their lengths in processor cycles. `samples` are the levels
// at every `every`-th cycle.
export function levels(v: Voice, samples: ArrayLike<number>, every: number): Uint8Array {
  const runs: [number, number][] = [];
  for (let k = 0; k < samples.length; k++) {
    const level = Math.round(samples[k] / v.unit);
    const last = runs.at(-1);
    if (last && last[0] === level) last[1] += every;
    else runs.push([level, every]);
  }
  let from = runs.reduce((last, [level, length], k) => (level === 0 && length > 5000 ? k + 1 : last), 0);
  // Past the first turn of each of the 163's channels, whose last samples are in the sum before it.
  for (let at = 0; at < 600; from++) at += runs[from][1];
  if (v.settled) {
    let at = 0;
    from = 0;
    while (at < 30000) at += runs[from++][1];
    const lowest = Math.min(...runs.map(([level]) => level));
    while (runs[from - 1][0] !== lowest) from++;
  }
  return new TextEncoder().encode(JSON.stringify(runs.slice(from, from + LEVELS)));
}
const LEVELS = 100;
export const VOICE_FRAMES = 12;

// UGM's level in every processor cycle.
export function heard(s: Session, v: Voice): Int32Array {
  s.load('cartridge', file(v));
  const slot = s.machine.signalSlot('cart.boards.sound');
  const samples: number[] = [];
  s.run(VOICE_FRAMES * FRAME_TICKS, { taps: { signals: ['cart.board_step'], visit: () => samples.push((s.machine.signalNumber(slot) << 14) >> 14) } });
  return Int32Array.from(samples);
}

// ----- the program -----

const TABLE = 0xe00; // where every 4 KiB of the PRG ROM holds the bytes 0 to 255
const SCRIPT_MOST = 1900; // the bytes that the steps may take

// The steps: how many writes, then each one's address and value; 0 ends them.
function script(b: Board): number[] {
  const next = sequence(b.mapper * 16 + (b.submapper ?? 0) + 0x1234567);
  const out: number[] = [];
  const add = (w: Writes): void => { out.push(w.length, ...w.flatMap(([a, v]) => [a & 0xff, a >> 8, v])); };
  if (b.first) add(b.first);
  for (let k = 0; k < 120; k++) {
    const w = b.step(next, k);
    if (!w.length || out.length + w.length * 3 > SCRIPT_MOST) break;
    add(w);
  }
  if (b.last) add(b.last);
  return [...out, 0];
}

const words = (v: number[]): string => (v.length ? ` .word ${v.join(',')}\n` : '');
const bytes = (v: number[]): string => Array.from({ length: Math.ceil(v.length / 32) }, (_, k) => ` .byte ${v.slice(k * 32, k * 32 + 32).join(',')}\n`).join('');

function program(b: Board): string {
  const noise = sequence(99);
  const reads = b.reads ?? [];
  const ramAt = b.ramAt ?? [];
  return ` .org $f000
 .byte 0,0
reset: sei
 cld
 ldx #$ff
 txs
 lda #$40
 sta $4017
 lda #0
 sta $2000
 sta $2001
 tax
clear: sta $00,x
 sta $0300,x
 sta $0400,x
 sta $0500,x
 sta $0600,x
 sta $0700,x
 inx
 bne clear
 bit $2002
; the instructions sta $0000 and rts at $0a: unlike sta ($0b),y, that sta does not read the address first
 lda #$8d
 sta $0a
 lda #$60
 sta $0d
warm1: bit $2002
 bpl warm1
warm2: bit $2002
 bpl warm2
 lda #${b.tall ? 0x20 : 0}
 sta $2000
 lda #3
 sta $01
 lda #<script
 sta $02
 lda #>script
 sta $03
step: jsr take
 bne more
 jmp show
more: sta $06
write: jsr take
 sta $0b
 jsr take
 sta $0c
 jsr take
 jsr $000a
 dec $06
 bne write
 jsr probe
 jmp step

; the next byte of the script
take: ldy #0
 lda ($02),y
 inc $02
 bne taken
 inc $03
taken: tay
 rts

; adds A into the log
record: ldy #0
 clc
 adc ($00),y
 rol a
 adc #1
 sta ($00),y
 inc $00
 bne recorded
 inc $01
 lda $01
 cmp #8
 bne recorded
 lda #3
 sta $01
recorded: rts

probe: inc $07
 lda #0
 sta $04
 lda #${(b.from ?? 6) << 4}
 sta $05
bank: ldy #0
 lda ($04),y
 jsr record
 ldy #1
 lda ($04),y
 jsr record
 lda $05
 clc
 adc #$10
 sta $05
 bne bank
 ldx #0
${reads.length ? `read: lda reads,x
 sta $04
 lda reads+1,x
 sta $05
 ldy #0
 lda ($04),y
 jsr record
 inx
 inx
 cpx #${reads.length * 2}
 bne read
 ldx #0
` : ''}${ramAt.length ? `ram: lda ram_at,x
 sta $04
 lda ram_at+1,x
 sta $05
 ldy #0
 lda ($04),y
 jsr record
 txa
 eor $07
 ldy #0
 sta ($04),y
 lda ($04),y
 jsr record
 inx
 inx
 cpx #${ramAt.length * 2}
 bne ram
` : ''} ldx #0
pattern: stx $2006
 lda #0
 sta $2006
 lda $2007
 lda $2007
 jsr record
 lda $2007
 jsr record
 stx $2006
 lda #2
 sta $2006
 txa
 eor $07
 sta $2007
 stx $2006
 lda #2
 sta $2006
 lda $2007
 lda $2007
 jsr record
 inx
 inx
 inx
 inx
 cpx #$20
 bne pattern
names: stx $2006
 lda #5
 sta $2006
 txa
 eor $07
 sta $2007
 inx
 inx
 inx
 inx
 cpx #$30
 bne names
 ldx #$20
name: stx $2006
 lda #5
 sta $2006
 lda $2007
 lda $2007
 jsr record
 inx
 inx
 inx
 inx
 cpx #$30
 bne name
 rts

; the picture
show: ${b.chrRam ? `lda #0
 sta $2006
 sta $2006
 ldx #0
 ldy #$20
 lda #1
dots: sta $08
 asl a
 bcc even
 eor #$1d
even: sta $2007
 inx
 bne dots
 dey
 bne dots
 ` : ''}lda #$20
 sta $2006
 lda #0
 sta $2006
 tax
 ldy #16
tiles: txa
 sta $2007
 inx
 bne tiles
 dey
 bne tiles
 lda #$3f
 sta $2006
 lda #0
 sta $2006
 tax
color: lda colors,x
 sta $2007
 inx
 cpx #32
 bne color
 ldx #0
 lda #1
sprite: asl a
 bcc plain
 eor #$1d
plain: sta $0200,x
 inx
 bne sprite
blank: bit $2002
 bpl blank
 lda #${(b.sprites === 0 ? 0x90 : 0x88) | (b.tall ? 0x20 : 0)}
 sta $2000
${b.irq ? ' cli\n' : ''}forever: jmp forever

nmi: lda #0
 sta $2003
 lda #2
 sta $4014
 bit $2002
 lda #0
 sta $09
 sta $2005
 sta $2005
 lda #$1e
 sta $2001
${b.irq?.start ?? ''} rti
irq: lda $09
 clc
 adc #8
 sta $09
 sta $2005
 lda #0
 sta $2005
${b.irq?.ack ?? ''} rti
reads: ${words(reads)}
ram_at: ${words(ramAt)}
colors: .byte ${range(0, 32).map((k) => (k & 3 ? noise(64) : 0x0f)).map((v) => ((v & 15) > 13 ? 0x0f : v)).join(',')}
script:
${bytes(script(b))}
`;
}

export function build(b: Board): { prg: Uint8Array; chr: Uint8Array } {
  const a = assemble(program(b));
  const bank = new Uint8Array(4096);
  for (const [at, v] of a.bytes) {
    if (at >= 0xf000 + TABLE) throw new Error(`the program for ${b.name} is too long`);
    bank[at - 0xf000] = v;
  }
  for (let k = 0; k < 256; k++) bank[TABLE + k] = k;
  // The vectors are at the end of the table: numbers $FA to $FF, which no board's step writes.
  for (const [k, name] of ['nmi', 'reset', 'irq'].entries()) {
    bank[0xffa + 2 * k] = a.labels.get(name)! & 0xff;
    bank[0xffb + 2 * k] = a.labels.get(name)! >> 8;
  }
  const prg = new Uint8Array(b.prg * 1024);
  for (let k = 0; k < b.prg / 4; k++) {
    prg.set(bank, k * 4096);
    prg[k * 4096] = k;
    prg[k * 4096 + 1] = (k >> 8) + 0x40;
  }
  const next = sequence(b.mapper + 77);
  const chr = Uint8Array.from({ length: (b.chr ?? 0) * 1024 }, (_, at) => ((at & 0x3ff) === 0 ? (at >> 10) & 0xff : (at & 0x3ff) === 1 ? 0x40 + (at >> 18) : next(256) & next(256)));
  return { prg, chr };
}

// The program as an NES 2.0 file.
export function file(b: Board): Uint8Array {
  const { prg, chr } = build(b);
  const field = (n: number): number => (n ? Math.log2(n / 64) : 0);
  const battery = b.battery || b.eeprom;
  const ram = field(2 ** Math.ceil(Math.log2(b.ram ?? b.eeprom ?? 64)));
  const chrRam = field((b.chrRam ?? 0) * 1024);
  const wiring = b.wiring ?? 0;
  return Uint8Array.from([
    0x4e, 0x45, 0x53, 0x1a, (prg.length / 16384) & 0xff, (chr.length / 8192) & 0xff,
    ((b.mapper & 15) << 4) | ((wiring & 2) << 2) | (battery ? 2 : 0) | (wiring & 1), (b.mapper & 0xf0) | 8, (b.submapper ?? 0) << 4,
    ((chr.length / 8192) >> 8 << 4) | ((prg.length / 16384) >> 8), battery ? ram << 4 : ram, chrRam, 0, 0, 0, 1, ...prg, ...chr,
  ]);
}

// What the driver of ares needs to know of a board, as test/nes-ares-oracle.cpp takes it.
export const aresArguments = (b: Board): string[] => [
  `program=program.${b.flash ? 'flash' : 'rom'}`,
  ...Object.entries({ board: b.ares, mirror: (b.wiring ?? 0) & 1 ? 'vertical' : 'horizontal', ...b.attributes }).map(([k, v]) => `attribute.${k}=${v}`),
  ...(b.ram ? [`memory.save.ram=${b.ram}`] : []),
  ...(b.eeprom ? [`memory.save.eeprom=${b.eeprom}`] : []),
  ...(b.chrRam ? [`memory.character.ram=${b.chrRam * 1024}`] : []),
];

// The SHA-256 of ares's bytes for each board, in the order of BOARDS.
export const ARES_SAW: string[] = [
  'f6c49b7ad947fa1a8303f75fe669e458bb030355c880764f9ad8f92f2597bae0',
  '07710e81c2e13ddc7db3c0ba0398ae8e2a50de8d8e762215e104e2426e8cb696',
  'ecd7e187f222cc94f28204ebad3c0f657478125ac6e62d0d41f82fdae1cfeac1',
  'cd4b6fd20013a491e7358a7d3fb1cf8852fa2e5de20d802b559b5e9a8c472972',
  '22577c448c92d3984f28864c738f542d7322905523b868f879b3da508d24cf42',
  'e81c9e8d89ca959cf990db4dc75e9e76a05ffe53a83c9e7c19d9607eec641ede',
  '6bda2e6541ea8772752de9aa967f9c549010050adc76b2ebb4d67e16899e4d14',
  '7f876c720765fa67276a930689b9e410b5b71667770d54e8e406b09ad58f2438',
  '5ded17eb2e63bb928e807037f79c08700fd7a6fc81adfa7c79e6bc1b4d3fb42a',
  '6291c60ceb457ec96b4f4352a260afc42b4df138b0e03957c51b7b38da135b32',
  'b54611fd88c2d3f629a88a2b38544d0ae75dc37320455ceb5c1959dda2606c28',
  '6f31c439d7ff29229ff9244b66caf98ed2c5d73f1d7510230b80280bca8db186',
  'e673129582e187c345148c87134db7e79624d87440f0d6ecd12eb04c1b2179c8',
  'cf9712d0a454eb9a30058641b1e7d679b94cf3880cfa26b0022720b61671a426',
  '0c4f39f548ecfb6f417ea8d7d4c8e7b80c558d239d6a0655403297c459937710',
  '648084b3b81d81977a062c8dfad78405210ad5c48183de41f8aeeec4384f2c8a',
  '5cfaa7e88fa0ad8baa322f8d2c2d61fdee02eccc0d36fb5dd8211e41e6a15553',
  'a74958bebe95f5b1b133a6e66348924e4c721a12c9573545a47e57470b9ecca2',
  '79f81b0cd6e4d643f5ca03ba1faef5cdecf27dbb91e94995e8d5582d6ba9326d',
  '5eb9400ac23933a0b674239bc7094fece87b7653bd05bd85324e909458e017de',
  '865defb7fdcac79953895eabb91b8cf28f213fc8b22ea3a88cdaafab008ad258',
  '31eef7053660eb2fddb54d751ecca4eff2f61172b1284c1c107aa5367c4453f1',
  'a87c0ee21ed40364b2ed63e986806b71c88778ae1e346011970be4b746f1a114',
  'ee74676603af061b1d76a30c45f8400d509bcb03ccf4541a97bfe0cd672c5b1e',
  '6950235721740740c12ee92ed1beeb42a96444042e13175a45ba21327e12c6e5',
  'ab6d8b9ee9b84d1b1854b418e8295438c337561aaf95ca103eb10322cc75770f',
  'ed52b2c51fc29faf45fce2368ed8038296a4d0558b82266ddb9ef01ac732b8c6',
  'cae7903c492b9a89979049475c765d12ad87b084034230265172bd19f6a8ea03',
  'ea5fd5ab11d1038bd36aa56ad316fb4d7a4d785fc4456eb0c2cd0f66a6361416',
  '91ec8f82d95a0744ad0000235ce04ee9d1383fdb454e214e5c245c1096ce5a3e',
  'c3919b52fead0c4281e1ee3b1b938f6034899b449e4b5601453330151d47a8d6',
  '1ad9e62aa158e50db45b98dd1674a950d4a2992f153cf49c1d5735afc2b6cf96',
  '2eba7ac3d111a56f7621ff7756a3fe51b91d69078c7e319a845168637a8988ac',
  '2ae1da07e9fbb3f8b4d5525f50fd1756a673f292c682d0fdaf4263a641819d24',
  '441a06fabe9f4b8925070005d2ae0dad7e08494344feebc8fe4983a922e79916',
  '58e962ff6f4d24ce2e362d1686c9d0655088a63ab50bb7c5df568d39660fd2ba',
  '249d70a6b21e0abada039e51831f52258d9f465f0671da5b856380be30f0bc2f',
  '5a74a3f1dea94f707caf8b2d7ef851265b6adb975c65801f405eca34378c2f08',
  '82559b448e0be9e5c256d42a9f6d7cb9c08cb000caf890b35acd99e6a4619c22',
  'da36d81be72bd611b2535aecf50f7bedaa3a512a89dffcade1a9f3e3632a99c0',
  '3b974b3890ae94d87302d516e9c1023a0025dac66066b0b883bd946d0e32c82b',
  '8773f10e97bbca79a9a0ec986d19fb208604c107d861e6e6f32c84d5d0e8e931',
  'f1389f4789365a86431ec42d4c7930e1839294675cdac7e5cd74df05c34146a2',
  'ee79176d84abcee89b7c79940f481a61a2ee38bd760fb2cf1a63d40dc28907ec',
  '0ef8d28d6143adca710271883dd8c4f4ccbe0896b8045a372bdda330412119ea',
  'dd945c9e889cabdab8856ba77d89ca2a1174f7adef6bb2935f9425b846a341dd',
  'ece4c9f6023e436f550a847a8be0855647a1ac5a9a512c8a90b8baa7a207e960',
  '76f3514f89be51f920207abdc8d7db9d5750d8b85803002a4f7f1dfb5795caf8',
  'd08465d1ed5fa4a77d1d696c23a259a14ee42386229a9a42e8b541453a4d1fbc',
  '3e7106360e4e58922a1053410d9eda2a9c3ece88fefbea7bad82bb7b42f953f6',
  'cbe949f1baa9872a92c90dac31694310de73e9cb17ca9c61faf7529b5a0295af',
  '7dc9bddee77822f292fbfd520c4ba565caf94bd0db7cd2c2d65002ff610958be',
  '5d9190cc23a3d9ee086aa77de82b525ca743863e21dbec19c0a02d16fe0b5aca',
  '4e2dfec01d25547793a88958a49f31f88773cee6838ed972cd463b404faa9a0c',
  'd7135eb18780a494c92ebd907de48e1477a71d8365b14e1b8be7dba45eb5795c',
  '39f7bb1231d253309f430a39fb239881aa533bab00644427e72b0617e3f5f6c7',
  'c3bdd3cc1e633ebbcf36a2a4daa0caf27fe051922b6fca7d7797fb30bcbd5715',
  '735d12353ebe92db6ab7d1a9ccb9b49b3d6407c58ce9dd3ba86451397aef7519',
  '594322ae37eeb7aee993b3fcd9cf5ca9ebc855a5fc286eee07ed4768182e6f73',
  '55cfce4cac4c370c272b4b59ec59df4546f2b3063d90278dbbc795762deef989',
  'bb9befc5b0cfed7a4341168df35a54197ed6552ab80974677de1cdfbe654d584',
  '1ba05880bd8195e58fad52d0e21f3f5e8e324962cda86c5bb3184af64505fc11',
  '42424a837c33583b34b6ded93248ec9fd41054fcdfafa376babe5838b628adb8',
  '958cf9a8bc83db8be8437f665e63b748c52a76c234c0552db34d15d62b5ea8aa',
  '0bab9e9c5536779553f41fd9cc0ab9e98fc60c8ae85cd8ca2bf189fefd2df6e3',
  'f31f87359a12ca3f5c148bf2d80008884d10f4d9bb38d2d76f17095bc80fd7c5',
  '99c1166497f1cb1051027d930ababf4956ba6e67ea7c3bd116ec9c0b787eafd4',
  'f6d4a0658c0ef899a9f62200f6b8f1ff8099c273fce89be4a90d8c747483ca19',
  '94c7e25bb585a46bfa5b78d54c14a6774de07978bf15c6171989d54992cee7f2',
  'dccddbead673dbf90c8323a39ec6d50cc8a1b9a6cfc113f256aed026bd304e7b',
  '76215ed2934b093d3c0916df41f90da5b4752d34a1673aab23a4943ea0ccb240',
  'f6c7b394a03003781f2eefe15587eee09739724e6eff195a4e7f47138ca5a2fd',
  '8e39fe7b5fd6c8222829d13e72b4016f0c0e210ef8dc2874574d50cbd752ce5b',
  'cd5e0d857a05c335cb5c2e41e37e1bd365c3d2f29ddc22b5e4867917c9d44b9a',
  '0a47fc8c0d0d55dd3dd280d0efccaa279f606441255060ace8ef8532b8c0b6f8',
  '8a9e686a4430762677b21d8ac4e9b5c9d6da49488779e06ee6943de96fc5e44a',
  'a29aadf970e14e9c01f1e4ac60974672440dcc269a01c07cd69c609b9e5bf06c',
  '270585f3040be191f2ed3596e771b2e499b950d45db4a66eb62989525bf698fc',
  '7a3e6ef0e2c5834cbbc4e4ab1b571ce41cefc6e8cf49fdff856316102e54b180',
  'a4f8a68cf0739dd702130524b5c912b25213a234962585182dfdc6c9d374ea22',
  '17ae1098ff4301ac5b5744b566d2d196464659d27dfae727682937574a733b94',
  '23a0e19acab6f1ea752ff66acc5d146b682edc83785c04332ec98ab1b1761aef',
  '10ff87e0ce5af0c0074656ddf7b5b6ccde471004cc544640c10f6dd2e8ffa250',
  '37bc909a1c765be85d7375cc8f8f6d7f8a3a074aa7674a704f9560c218e0a499',
  'd076f06ea6daa3d78b1bc9c9378fc82e73ebb740b4288e9bb6b9d14631fcd453',
  'a9886bcaa85d8d294b9f723e478736210516793dc6887cb4f296fd55db8cd27f',
  'f1c00c06e5448f5fc7b3d74ce665656357aaf44958c85e67bd657d3d203430e8',
  '3cd26dca472fe3d7565dbf638dcfb879835fefc50d9f78dadb8cf9f36549ae22',
  '6fa81b6c04e12fc822eb55d4f8b650a8b7a8333347e86e5445503e49f76e3b6a',
  '7840c120e3b46ef94ffd3226dc32524e97f5089d1889549ce302c2011597888a',
  'ba1466803347d1b88290c53fe7fb9f44cd388dc2dfb68f7bdc7918163247e0d1',
  'd15a4be3b2014bb07ef1d22d7a07035e8726c9a3d4f4cabef7d581951ff6d747',
  '99b600df49a15f0fad98dbaf5916ab1b5e9e0702d4d7dc45133a7e2c810bb6df',
  'd00f6fd981ad1bf77fa616d1a2eb555c5acaacfee7a38e65330354af0d7d54df',
  '7008560285464ff392011ee02a2df095e3bf7351747614fe4340dadb6546ee17',
  '8af83a9e67b9ed358efa2a7e9aead6f5d9823a0afd8ee95103e48a0e00dadedc',
  'fb6cf55597874ecaa372cf6cd4eb088a444eab9aab6a397cc8c3b5f5a31e9151',
  'f7f0ebb687d3fd3d3b320358f70d617e9899d50933a6c0956ffb905255d5e744',
  '592e5fd39e23727020173e4dcd9bfe1a57c514ba2124e87874759363682dbcc1',
  '4bc8b7f502fa68bfaec0f86c10485401a15970c9fc72b170f294ed3bbf9783a1',
];
// And of the levels of each of VOICES.
export const ARES_HEARD: string[] = [
  '59d609fb47bec050bf341c841946c6883b321f7e0793e6ddb489280d4b1e027a',
  '18d2eae1ffde421e3c2bb1a44fc9c7b3335e75697f60e6817b882a222e5c2322',
  '8627b8a7f36130cb9e363bcd97331c4ba9f913626c6119c9118a8d183bc197a1',
  'b8afa6ee9588c02b9e39be78b43f495bdb16506cec57ad2edc1e4034b14441c4',
  'e9144dc95ac840840a72a66ecd032594bb30a8b201e187598f7c97a42fe43d30',
  '338b90a7000cc6eecc47024f77f5dec3ba8a1032221a7ea0ed3d174ee4b5d43b',
  '4185b1c8ee4c86219283e50cce6f46deb3c49cc93c57b5271f4117d321ef9ca2',
  '88c5c1d9530eb63009f22cf8285cdf8bf2233d5c9e3d10cd672a6fecb527324b',
  '834764c51fade8a70e35f197d174fb3d70a288659d9e8f8eaf1926ccb28c1645',
];

// What a run compares of the bytes that the driver writes: the picture's dots as red, green and blue, by a table of
// colours; the RAM from $0300 on (the stack, the sprites and the program's own counters are below); the nametable RAM; the
// PRG RAM.
export function compared(b: Board, all: Uint8Array, rgb: (color: number) => number): Uint8Array {
  const dots = 256 * 240;
  const picture = Array.from({ length: dots }, (_, k) => rgb(all[2 * k] | (all[2 * k + 1] << 8))).flatMap((c) => [c >> 16, (c >> 8) & 0xff, c & 0xff]);
  return Uint8Array.from([...picture, ...all.subarray(2 * dots + 0x300, 2 * dots + 4096 + (b.ram ?? b.eeprom ?? 0))]);
}

// The same bytes of UGM's.
export function saw(s: Session, b: Board): Uint8Array {
  s.load('cartridge', file(b));
  s.run((FRAMES - 2) * FRAME_TICKS);
  const picture = s.run(2 * FRAME_TICKS).frames.at(-1)!.rgba;
  const memory = (path: string): number[] => {
    const slot = s.machine.memSlot(path);
    const cells = new Uint32Array(s.design.mems[slot].size);
    s.machine.copyMemory(slot, cells);
    return Array.from(cells);
  };
  // machines/nes/boards.ugm has an X24C01's bytes after a 24C02's.
  const from = b.eeprom === 128 ? 256 : 0;
  return Uint8Array.from([
    ...picture.filter((_, k) => k % 4 !== 3), ...memory('ram').slice(0x300), ...memory('ciram'),
    ...memory(b.battery || b.eeprom ? 'cart.battery_ram' : 'cart.wram').slice(from, from + (b.ram ?? b.eeprom ?? 0)),
  ]);
}

export const nesAres: Check = {
  id: 'nes-ares',
  machine: 'nes',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(NES_FILES.map(async (f) => ({ file: f, text: await env.text(f) })));
    const design = elaborate(sources, 'nes');
    const items: ItemResult[] = BOARDS.map((b, k) => {
      const ok = sha256(saw(new Session(design, wasm), b)) === ARES_SAW[k];
      return { id: b.name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['the picture or the memories differ from ares\'s'] };
    });
    VOICES.forEach((v, k) => {
      const ok = sha256(levels(v, heard(new Session(design, wasm), v), 1)) === ARES_HEARD[k];
      items.push({ id: v.name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['the levels of the sound differ from ares\'s'] });
    });
    return { check: 'nes-ares', unit: 'run', items };
  },
};
