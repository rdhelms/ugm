// Evidence for the cartridge boards of machines/nes/cartridge.ugm: test programs written for this project,
// assembled at test time into iNES files built in memory, and run on the reference interpreter through the host
// boundary. Every expected value is written from the NESdev wiki pages "INES", "NES 2.0", "MMC1", "UxROM",
// "CNROM", "MMC3", "AxROM", "GxROM", "MMC5", "MMC5 audio", "Mirroring" and "Family Computer"; none is recorded from
// hardware.
//
// The ROM contents make every read reveal its bank: each byte of PRG bank n is n (except the last 4 KiB of every
// bank, which hold the program at $F000), and each byte of the n-th KiB of CHR is n. A program stores what it
// reads in the order it reads it, from $0300 on, and sets $10 to 1 when it has finished.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { Session } from '../src/index.ts';
import { assemble, image, ines } from './asm6502.ts';
import { design } from './load.ts';
import { ntscColor } from './nes-palette.ts';

const NES = design('nes', 'machines/mos6502', 'machines/ay38910', 'machines/nes');
const FRAME_TICKS = 341 * 262;

// PRG ROM of `count` banks of `size` bytes: bank n is filled with n, then the program (assembled at
// $F000..$FFFF) is copied into the last 4 KiB of every bank.
function prgBanks(size: number, count: number, program: Uint8Array): Uint8Array {
  const prg = new Uint8Array(size * count);
  for (let n = 0; n < count; n++) {
    prg.fill(n, n * size, (n + 1) * size);
    prg.set(program, (n + 1) * size - 4096);
  }
  return prg;
}

// CHR ROM of `kib` KiB: the n-th KiB is filled with n.
function chrUnits(kib: number): Uint8Array {
  const chr = new Uint8Array(kib * 1024);
  for (let n = 0; n < kib; n++) chr.fill(n, n * 1024, (n + 1) * 1024);
  return chr;
}

// The routines that every program shares; `body` runs after reset.
function program(body: string, irq = 'RTI'): Uint8Array {
  return image(assemble(`
PPUCTRL = $2000
PPUMASK = $2001
PPUSTATUS = $2002
PPUADDR = $2006
PPUDATA = $2007
n = $00     ; results stored so far
hi = $01
base = $02
ptr = $04
done = $10
stage = $11
irqs = $12
results = $0300
  .org $F000
reset:
  SEI
  CLD
  LDX #$FF
  TXS
  LDA #$40
  STA $4017   ; the APU's frame interrupt is enabled at power-up; inhibit it, so that IRQs come only from the board
  LDA #0
  STA n
${body}
  LDA #1
  STA done
forever:
  JMP forever

; stores A as the next result; keeps A and Y
put:
  LDX n
  STA results,X
  INC n
  RTS

; waits until the PPU accepts writes to $2000, $2001, $2005 and $2006: the first vertical blank, then 3840
; processor cycles more, past the first pre-render line
warm:
  BIT PPUSTATUS
  BPL warm
  LDY #3
  LDX #0
warm_delay:
  DEX
  BNE warm_delay
  DEY
  BNE warm_delay
  RTS

; stores the first byte of each 1 KiB of the pattern tables: $0000, $0400, .. $1C00
probe_chr:
  LDA #0
  STA hi
probe_chr_next:
  LDA hi
  STA PPUADDR
  LDA #0
  STA PPUADDR
  LDA PPUDATA
  LDA PPUDATA
  JSR put
  LDA hi
  CLC
  ADC #4
  STA hi
  CMP #$20
  BNE probe_chr_next
  RTS

; writes base+0 .. base+3 to $2000, $2400, $2800 and $2C00 in that order, then stores what each reads back
probe_nt:
  LDY #0
probe_nt_write:
  TYA
  ASL A
  ASL A
  ORA #$20
  STA PPUADDR
  LDA #0
  STA PPUADDR
  TYA
  CLC
  ADC base
  STA PPUDATA
  INY
  CPY #4
  BNE probe_nt_write
  LDY #0
probe_nt_read:
  TYA
  ASL A
  ASL A
  ORA #$20
  STA PPUADDR
  LDA #0
  STA PPUADDR
  LDA PPUDATA
  LDA PPUDATA
  JSR put
  INY
  CPY #4
  BNE probe_nt_read
  RTS

; stores the first byte of $8000, $A000, $C000 and $E000
probe_prg:
  LDA $8000
  JSR put
  LDA $A000
  JSR put
  LDA $C000
  JSR put
  LDA $E000
  JSR put
  RTS

zero:
  .byte $00
x7f:
  .byte $7F
five:
  .byte $05

nmi:
  RTI
irq:
  ${irq}

  .org $FFFA
  .word nmi, reset, irq
`), 0xf000, 0x10000);
}

// Sets a 5-bit MMC1 register through the serial port at `addr`: five writes, bit 0 first.
function mmc1(addr: string, value: number): string {
  const lines = [`  LDA #${value}`];
  for (let i = 0; i < 5; i++) lines.push(`  STA ${addr}`, '  LSR A');
  return lines.join('\n');
}

// Stores base+0..base+3 through the nametable probe.
function nt(baseValue: number): string {
  return `  LDA #${baseValue}\n  STA base\n  JSR probe_nt`;
}

// What probe_nt stores for each arrangement of the four nametables.
const VERTICAL = (b: number) => [b + 2, b + 3, b + 2, b + 3]; // $2000 = $2800, $2400 = $2C00
const HORIZONTAL = (b: number) => [b + 1, b + 1, b + 3, b + 3]; // $2000 = $2400, $2800 = $2C00
const ONE_SCREEN = (b: number) => [b + 3, b + 3, b + 3, b + 3];

const ramSlot = NES.mems.findIndex((m) => m.path === 'ram');
const ciramSlot = NES.mems.findIndex((m) => m.path === 'ciram');
const ram = (s: Session, at: number) => Number(s.machine.memValue(ramSlot, at));
const ciram = (s: Session, at: number) => Number(s.machine.memValue(ciramSlot, at));
const results = (s: Session) => Array.from({ length: ram(s, 0) }, (_, i) => ram(s, 0x300 + i));

function boot(file: Uint8Array): Session {
  const s = new Session(NES);
  s.load('cartridge', file);
  return s;
}

// Runs until the program sets `at` to `value`.
function runUntil(s: Session, at: number, value: number, frames = 4): void {
  const limit = s.tick + frames * FRAME_TICKS;
  while (ram(s, at) !== value) {
    assert.ok(s.tick < limit, `$${at.toString(16)} became ${value} within ${frames} frames`);
    s.run(1000);
  }
}

test('MMC1 (SKROM: 256 KiB PRG, 128 KiB CHR): PRG modes, CHR modes, nametables, PRG RAM enable, serial port', () => {
  const s = boot(ines(prgBanks(16384, 16, program(`
  JSR probe_prg            ; power-on: PRG mode 3, bank 0
${mmc1('$E000', 5)}
  JSR probe_prg            ; mode 3: bank 5 at $8000, the last bank at $C000
${mmc1('$8000', 0x08)}
  JSR probe_prg            ; mode 2: the first bank at $8000, bank 5 at $C000
${mmc1('$8000', 0x00)}
  JSR probe_prg            ; mode 0: 32 KiB, banks 4 and 5
  LDA #$80
  STA $8000                ; reset: mode 3 again
  INC zero                 ; writes $00 then $01 in consecutive cycles: only $00 reaches the serial port
  LDA #%0011
  STA $E000
  LSR A
  STA $E000
  LSR A
  STA $E000
  LSR A
  STA $E000                ; the fifth bit: the PRG bank is %00110
  LDA $8000
  JSR put
  LDA #1
  STA $E000
  STA $E000                ; two bits written
  INC x7f                  ; writes $7F (a third bit) then $80, whose bit 7 empties the serial port
${mmc1('$E000', 3)}
  LDA $8000
  JSR put
  LDA #$A5
  STA $6000
  LDA $6000
  JSR put                  ; PRG RAM enabled
${mmc1('$E000', 0x13)}
  LDA #$5A
  STA $6000
  LDA $6000
  JSR put                  ; PRG RAM disabled: nothing drives the bus, which keeps $60 from the address
${mmc1('$E000', 3)}
  LDA $6000
  JSR put                  ; enabled again: the disabled write did not store
  JSR warm
${mmc1('$8000', 0x0E)}
${mmc1('$A000', 5)}
  JSR probe_chr            ; CHR mode 0: 8 KiB bank 2 (CHR bank 0 bit 0 ignored)
${mmc1('$8000', 0x1E)}
${mmc1('$A000', 7)}
${mmc1('$C000', 20)}
  JSR probe_chr            ; CHR mode 1: 4 KiB banks 7 and 20
${mmc1('$8000', 0x1E)}
${nt(0x40)}
${mmc1('$8000', 0x1F)}
${nt(0x50)}
${mmc1('$8000', 0x1C)}
${nt(0x10)}
${mmc1('$8000', 0x1D)}
${nt(0x20)}
`)), chrUnits(128), { mapper: 1, vertical: true }));
  runUntil(s, 0x10, 1);
  const units = (first: number, count: number) => Array.from({ length: count }, (_, i) => first + i);
  assert.deepEqual(results(s), [
    0, 0, 15, 15,
    5, 5, 15, 15,
    0, 0, 5, 5,
    4, 4, 5, 5,
    6,
    3,
    0xa5, 0x60, 0xa5,
    ...units(16, 8),
    ...units(28, 4), ...units(80, 4),
    ...VERTICAL(0x40), ...HORIZONTAL(0x50), ...ONE_SCREEN(0x10), ...ONE_SCREEN(0x20),
  ]);
  assert.equal(ciram(s, 0x000), 0x13, 'one-screen with control bits 1..0 = 0 uses the first page of CIRAM');
  assert.equal(ciram(s, 0x400), 0x23, 'one-screen with control bits 1..0 = 1 uses the second page of CIRAM');
});

test('MMC1 (SUROM: 512 KiB PRG, CHR RAM): CHR bank 0 bit 4 selects the 256 KiB half, the fixed bank included', () => {
  const s = boot(ines(prgBanks(16384, 32, program(`
${mmc1('$E000', 2)}
  JSR probe_prg
${mmc1('$A000', 0x10)}
  JSR probe_prg
`)), new Uint8Array(0), { mapper: 1 }));
  runUntil(s, 0x10, 1);
  assert.deepEqual(results(s), [2, 2, 15, 15, 18, 18, 31, 31]);
});

test('MMC1 battery-backed PRG RAM: the host keeps it, and a later session reads it back', () => {
  const file = ines(prgBanks(16384, 8, program(`
  LDA $6000
  JSR put
  LDA #$C3
  STA $6000
`)), new Uint8Array(0), { mapper: 1, battery: true });
  const first = boot(file);
  runUntil(first, 0x10, 1);
  assert.deepEqual(results(first), [0]);
  const saved = first.read('battery');
  assert.equal(saved[0], 0xc3);
  const second = boot(file);
  second.load('battery', saved);
  runUntil(second, 0x10, 1);
  assert.deepEqual(results(second), [0xc3]);
});

const UXROM = program(`
  LDA #3
  STA $8000
  JSR probe_prg            ; bank 3 at $8000, the last bank at $C000
  LDA #7
  STA five                 ; $07 written where the ROM holds $05
  LDA $8000
  JSR put
  LDA #1
  STA stage
  JSR warm
${nt(0x30)}
`);

test('UxROM (128 KiB PRG): bank select, fixed last bank, mirroring from the header', () => {
  const s = boot(ines(prgBanks(16384, 8, UXROM), chrUnits(8), { mapper: 2, vertical: true }));
  runUntil(s, 0x10, 1);
  assert.deepEqual(results(s), [3, 3, 7, 7, 7, ...VERTICAL(0x30)]);
});

test('UxROM bus conflicts: NES 2.0 submapper 2 ANDs the written value with the ROM byte; submapper 1 does not', () => {
  for (const [submapper, bank] of [[2, 5], [1, 7]]) {
    const s = boot(ines(prgBanks(16384, 8, UXROM), chrUnits(8), { mapper: 2, submapper }));
    runUntil(s, 0x11, 1);
    assert.equal(results(s)[4], bank, `submapper ${submapper}`);
  }
});

test('CNROM (32 KiB CHR): CHR bank select, mirroring from the header', () => {
  const s = boot(ines(prgBanks(32768, 1, program(`
  JSR warm
  LDA #2
  STA $8000
  JSR probe_chr
  LDA #1
  STA $8000
  JSR probe_chr
${nt(0x30)}
`)), chrUnits(32), { mapper: 3 }));
  runUntil(s, 0x10, 1);
  const units = (first: number) => Array.from({ length: 8 }, (_, i) => first + i);
  assert.deepEqual(results(s), [...units(16), ...units(8), ...HORIZONTAL(0x30)]);
});

test('MMC3 (128 KiB PRG, 128 KiB CHR): PRG modes, CHR banks and A12 inversion, mirroring, PRG RAM protect', () => {
  const s = boot(ines(prgBanks(8192, 16, program(`
  LDX #6
  STX $8000
  LDA #5
  STA $8001
  INX
  STX $8000
  LDA #9
  STA $8001
  JSR probe_prg            ; mode 0: R6, R7, the second-last bank, the last bank
  LDA #$46
  STA $8000
  JSR probe_prg            ; mode 1: the second-last bank, R7, R6, the last bank
  LDA #$80
  STA $A001
  LDA #$11
  STA $6000
  LDA $6000
  JSR put                  ; PRG RAM enabled and writable
  LDA #$C0
  STA $A001
  LDA #$22
  STA $6000
  LDA $6000
  JSR put                  ; write-protected: the write did not store
  LDA #$00
  STA $A001
  LDA $6000
  JSR put                  ; disabled: nothing drives the bus, which keeps $60 from the address
  JSR warm
  LDX #0
chr_banks:
  STX $8000
  LDA chr_values,X
  STA $8001
  INX
  CPX #6
  BNE chr_banks
  JSR probe_chr            ; R0 (2 KiB), R1 (2 KiB), R2..R5 (1 KiB)
  LDA #$80
  STA $8000
  JSR probe_chr            ; A12 inverted: R2..R5 at $0000, R0 and R1 at $1000
  LDA #0
  STA $A000
${nt(0x30)}
  LDA #1
  STA $A000
${nt(0x40)}
  JMP end
chr_values:
  .byte $10, $21, 40, 41, 77, 100
end:
`)), chrUnits(128), { mapper: 4 }));
  runUntil(s, 0x10, 1);
  assert.deepEqual(results(s), [
    5, 9, 14, 15,
    14, 9, 5, 15,
    0x11, 0x11, 0x60,
    16, 17, 32, 33, 40, 41, 77, 100,
    40, 41, 77, 100, 16, 17, 32, 33,
    ...VERTICAL(0x30), ...HORIZONTAL(0x40),
  ]);
});

test('MMC3 IRQ: with the background at $0000 and sprites at $1000, the counter is clocked once per line', () => {
  const N = 30;
  // The IRQ handler acknowledges and re-enables the IRQ and counts it; after the second it sets the latch to 0.
  const s = boot(ines(prgBanks(8192, 16, program(`
  JSR warm
  LDA #%00001000
  STA PPUCTRL              ; background patterns at $0000, sprite patterns at $1000, 8x8 sprites
  LDA #%00011110
  STA PPUMASK              ; rendering on
  BIT PPUSTATUS
wait_vblank:
  BIT PPUSTATUS
  BPL wait_vblank
  LDA #${N}
  STA $C000
  STA $C001                ; the counter reloads at the next clock: on the pre-render line
  STA $E001
  LDA #1
  STA stage
  CLI
wait:
  JMP wait
`, `PHA
  STA $E000
  STA $E001
  INC irqs
  LDA irqs
  CMP #2
  BNE irq_end
  LDA #0
  STA $C000
irq_end:
  PLA
  RTI`)), chrUnits(128), { mapper: 4 }));
  runUntil(s, 0x11, 1);
  const m = s.machine;
  const irq = m.signalSlot('cart.irq');
  const ln = m.regSlot('ppu.ln');
  const dt = m.regSlot('ppu.dt');
  // Runs one tick at a time until /IRQ reaches `level`; returns the line and dot of that tick.
  const until = (level: bigint): [number, number] => {
    for (let i = 0; i < 2 * FRAME_TICKS; i++) {
      const at: [number, number] = [Number(m.regValue(ln)), Number(m.regValue(dt))];
      s.run(1);
      if (m.signalValue(irq) === level) return at;
    }
    throw new Error(`/IRQ did not become ${level}`);
  };
  const fired: [number, number][] = [];
  for (let k = 0; k < 4; k++) {
    fired.push(until(1n));
    until(0n); // the handler's write to $E000
    s.run(60);  // the rest of the handler
    assert.equal(ram(s, 0x12), k + 1, 'the IRQ handler ran and acknowledged the IRQ');
  }
  // Reloaded with N on the pre-render line, the counter reaches 0 on line N-1; reloaded on the next line, again
  // N+1 lines later. With the latch 0 (the "new" MMC3B/C behaviour) every line's clock gives an IRQ.
  assert.deepEqual(fired.map(([line]) => line), [N - 1, 2 * N, 2 * N + 1, 2 * N + 2]);
  for (const [, dot] of fired) assert.ok(dot >= 257 && dot <= 264, `the IRQ comes with the sprite fetches, near dot 260 (dot ${dot})`);
});

test('AxROM (128 KiB PRG, CHR RAM): 32 KiB PRG bank select, one-screen nametables, CHR RAM', () => {
  const s = boot(ines(prgBanks(32768, 4, program(`
  LDA #2
  STA $8000
  JSR probe_prg
  JSR warm
  LDA #$00
  STA $8000
${nt(0x10)}
  LDA #$10
  STA $8000
${nt(0x20)}
  LDA #$01
  STA PPUADDR
  LDA #$23
  STA PPUADDR
  LDA #$5A
  STA PPUDATA
  LDA #$01
  STA PPUADDR
  LDA #$23
  STA PPUADDR
  LDA PPUDATA
  LDA PPUDATA
  JSR put
`)), new Uint8Array(0), { mapper: 7 }));
  runUntil(s, 0x10, 1);
  assert.deepEqual(results(s), [2, 2, 2, 2, ...ONE_SCREEN(0x10), ...ONE_SCREEN(0x20), 0x5a]);
  assert.equal(ciram(s, 0x000), 0x13, 'bit 4 = 0 selects the first page of CIRAM');
  assert.equal(ciram(s, 0x400), 0x23, 'bit 4 = 1 selects the second page of CIRAM');
});

test('GxROM (128 KiB PRG, 32 KiB CHR): PRG and CHR bank select, mirroring from the header', () => {
  const s = boot(ines(prgBanks(32768, 4, program(`
  JSR warm
  LDA #$21
  STA $8000
  JSR probe_prg
  JSR probe_chr
  LDA #$13
  STA $8000
  JSR probe_prg
  JSR probe_chr
${nt(0x30)}
`)), chrUnits(32), { mapper: 66, vertical: true }));
  runUntil(s, 0x10, 1);
  const units = (first: number) => Array.from({ length: 8 }, (_, i) => first + i);
  assert.deepEqual(results(s), [2, 2, 2, 2, ...units(8), 1, 1, 1, 1, ...units(24), ...VERTICAL(0x30)]);
});

// The MMC5 (mapper 5). The NES 2.0 header gives two PRG RAM chips of 8 KiB, the first battery-backed (ETROM).
// The CHR ROM of 512 KiB: the n-th KiB is filled with n below 256, and with n's low 7 bits plus $80 from 256 on.
const mmc5Chr = (n: number) => (n < 256 ? n : (n & 0x7f) | 0x80);
function mmc5ChrUnits(kib: number): Uint8Array {
  const chr = new Uint8Array(kib * 1024);
  for (let n = 0; n < kib; n++) chr.fill(mmc5Chr(n), n * 1024, (n + 1) * 1024);
  return chr;
}
const put = (addr: string, value: number | string) => `  LDA #${value}\n  STA ${addr}`;

test('MMC5 (128 KiB PRG, 512 KiB CHR, two 8 KiB PRG RAM chips): PRG modes, PRG RAM banks and protection, CHR modes and register sets, nametables, ExRAM, multiplier', () => {
  const s = boot(ines(prgBanks(8192, 16, program(`
${put('$5102', 2)}
${put('$5103', 1)}
${put('$5113', 0)}
${put('$6000', '$A1')}
${put('$5113', 4)}
${put('$6000', '$B2')}
${put('$5113', 0)}
  LDA $6000
  JSR put                  ; bank 0: chip 0
${put('$5113', 4)}
  LDA $6000
  JSR put                  ; bank 4: chip 1
${put('$5113', 1)}
  LDA $6000
  JSR put                  ; bank 1: chip 0 again, which has no address line for bank bit 0
${put('$5113', 0)}
${put('$5102', 0)}
${put('$6000', '$C3')}
  LDA $6000
  JSR put                  ; $5102 not 2: the write did not store
${put('$5102', 2)}
${put('$5114', '$81')}
${put('$5115', '$82')}
${put('$5116', '$83')}
  JSR probe_prg            ; mode 3 (power-on): $5114, $5115, $5116, $5117 ($FF: the last bank)
${put('$5117', '$85')}
  JSR probe_prg
${put('$5117', '$FF')}
${put('$5100', 2)}
${put('$5115', '$84')}
${put('$5116', '$87')}
  JSR probe_prg            ; mode 2: 16 KiB at $8000, 8 KiB at $C000 and $E000
${put('$5100', 1)}
${put('$5115', '$86')}
  JSR probe_prg            ; mode 1: 16 KiB at $8000 and $C000
${put('$5100', 0)}
  JSR probe_prg            ; mode 0: 32 KiB
${put('$5100', 3)}
${put('$5114', '$00')}
  LDA $8000
  JSR put                  ; bit 7 = 0: PRG RAM bank 0 at $8000
${put('$8001', '$D4')}
  LDA $6001
  JSR put
${put('$5114', '$04')}
  LDA $8000
  JSR put                  ; PRG RAM bank 4 at $8000
${put('$5205', '$12')}
${put('$5206', '$34')}
  LDA $5205
  JSR put
  LDA $5206
  JSR put                  ; $12 * $34 = $03A8
  JSR warm
${put('$5101', 3)}
  LDX #0
chr_a:
  TXA
  CLC
  ADC #10
  STA $5120,X
  INX
  CPX #8
  BNE chr_a
${put('$5128', 20)}
${put('$5129', 21)}
${put('$512A', 22)}
${put('$512B', 23)}
  JSR probe_chr            ; 8x8 sprites: $5120..$5127 only
${put('PPUCTRL', '$20')}
  JSR probe_chr            ; 8x16 sprites, out of a frame: the set written last, $5128..$512B
${put('$5120', 10)}
  JSR probe_chr            ; now $5120..$5127
${put('$5101', 2)}
${put('$5121', 3)}
${put('$5123', 4)}
${put('$5125', 5)}
${put('$5127', 6)}
  JSR probe_chr            ; 2 KiB
${put('$5129', 7)}
${put('$512B', 8)}
  JSR probe_chr
${put('$5101', 1)}
${put('$5123', 1)}
${put('$5127', 2)}
  JSR probe_chr            ; 4 KiB
${put('$512B', 3)}
  JSR probe_chr
${put('$5101', 0)}
${put('$5127', 1)}
  JSR probe_chr            ; 8 KiB
${put('$512B', 2)}
  JSR probe_chr
${put('PPUCTRL', 0)}
${put('$5101', 3)}
${put('$5130', 1)}
${put('$5120', 2)}
${put('$5130', 0)}
  JSR probe_chr            ; 1 KiB: $5120 took $5130's bits as bits 9..8: 1 KiB bank $102
${put('$5101', 1)}
${put('$5130', 1)}
${put('$5123', 2)}
${put('$5130', 0)}
  JSR probe_chr            ; 4 KiB pages do not use bits 9..8
${put('$5104', 0)}
${put('$5105', '$E4')}
${put('$5106', '$77')}
${put('$5107', 2)}
${nt(0x30)}
  LDA #$2F
  STA PPUADDR
  LDA #$C0
  STA PPUADDR
  LDA PPUDATA
  LDA PPUDATA
  JSR put                  ; fill mode's attribute byte: $5107 bits 1..0 in all four places
${put('$5104', 2)}
  LDA $5C00
  JSR put                  ; ExRAM mode 2: the processor reads what the PPU wrote to $2800
${nt(0x40)}
  LDA $5C00
  JSR put                  ; in mode 2 the nametable of ExRAM reads 0, and the PPU's write did not store
${put('$5C01', '$99')}
  LDA $5C01
  JSR put
${put('$5104', 3)}
${put('$5C01', '$11')}
  LDA $5C01
  JSR put                  ; mode 3: read-only
${put('$5104', 0)}
${put('$5C02', '$55')}
  LDA $5C01
  JSR put                  ; mode 0: reads are open bus, which keeps $5C from the address
${put('$5104', 2)}
  LDA $5C02
  JSR put                  ; a write in mode 0 out of a frame stores 0
`)), mmc5ChrUnits(512), { mapper: 5, submapper: 0, prgRam: 0x77 }));
  runUntil(s, 0x10, 1, 6);
  const units = (...list: number[]) => list.map(mmc5Chr);
  const range = (first: number, count: number) => Array.from({ length: count }, (_, i) => first + i);
  assert.deepEqual(results(s), [
    0xa1, 0xb2, 0xa1, 0xa1,
    1, 2, 3, 15, 1, 2, 3, 5, 4, 5, 7, 15, 6, 7, 14, 15, 12, 13, 14, 15,
    0xa1, 0xd4, 0xb2,
    0xa8, 0x03,
    ...range(10, 8), ...range(20, 4), ...range(20, 4), ...range(10, 8),
    ...range(6, 8), ...range(14, 4), ...range(14, 4),
    ...range(4, 8), ...range(12, 4), ...range(12, 4),
    ...range(8, 8), ...range(16, 8),
    ...units(0x102, 3, 12, 1, 14, 5, 16, 1),
    ...range(8, 4), ...range(4, 4),
    0x30, 0x31, 0x32, 0x77, 0xaa,
    0x32,
    0x40, 0x41, 0, 0x77, 0x32,
    0x99, 0x99, 0x5c, 0,
  ]);
  const battery = s.read('battery');
  assert.deepEqual([battery[0], battery[1]], [0xa1, 0xd4], 'chip 0 has the battery: the host keeps it');
  const wram = NES.mems.findIndex((m) => m.path === 'cart.wram');
  assert.equal(Number(s.machine.memValue(wram, 0x8000)), 0xb2, 'chip 1 has no battery');
  assert.equal(ciram(s, 0x000), 0x40, '$5105 bits 1..0 = 0: the first page of CIRAM');
  assert.equal(ciram(s, 0x400), 0x41, '$5105 bits 3..2 = 1: the second page of CIRAM');
});

test('MMC5 line interrupt: with $5203 = N, line N\'s dot 4 sets pending each frame; $5204 gives pending and in a frame', () => {
  const N = 40;
  const s = boot(ines(prgBanks(8192, 16, program(`
  JSR warm
${put('PPUMASK', '%00011110')}
  BIT PPUSTATUS
wait_vblank:
  BIT PPUSTATUS
  BPL wait_vblank
${put('$5203', N)}
${put('$5204', '$80')}
  LDA #1
  STA stage
  CLI
wait:
  JMP wait
`, `PHA
  LDA $5204
  STA $13
  INC irqs
  PLA
  RTI`)), mmc5ChrUnits(128), { mapper: 5 }));
  runUntil(s, 0x11, 1);
  const m = s.machine;
  const irq = m.signalSlot('cart.irq');
  const ln = m.regSlot('ppu.ln');
  const dt = m.regSlot('ppu.dt');
  const inFrame = m.regSlot('cart.exrom.in_frame');
  const until = (level: bigint): [number, number] => {
    for (let i = 0; i < 2 * FRAME_TICKS; i++) {
      const at: [number, number] = [Number(m.regValue(ln)), Number(m.regValue(dt))];
      s.run(1);
      if (m.signalValue(irq) === level) return at;
    }
    throw new Error(`/IRQ did not become ${level}`);
  };
  const fired: [number, number][] = [];
  for (let k = 0; k < 3; k++) {
    fired.push(until(1n));
    until(0n); // the handler's read of $5204
    s.run(60);
    assert.equal(ram(s, 0x12), k + 1, 'the IRQ handler ran and acknowledged the IRQ');
    assert.equal(ram(s, 0x13), 0xc0, '$5204: pending and in a frame');
  }
  // The first line detected (line 0) sets the counter to 0; line N's detection, by the read of its dot 4, makes it N,
  // and /IRQ is low from the next dot.
  assert.deepEqual(fired, [[N, 5], [N, 5], [N, 5]]);
  const at = (line: number) => {
    while (Number(m.regValue(ln)) !== line) s.run(1);
    return Number(m.regValue(inFrame));
  };
  assert.deepEqual([at(239), at(241), at(10)], [1, 0, 1], 'in a frame from line 0 until the PPU stops reading after line 239');
});

// CHR ROM of 64 4 KiB banks in which every pixel of every tile of bank k has the value k & 3.
function solidBanks(): Uint8Array {
  const chr = new Uint8Array(64 * 4096);
  for (let k = 0; k < 64; k++) {
    for (let o = 0; o < 4096; o++) chr[k * 4096 + o] = (o & 8 ? k & 2 : k & 1) ? 0xff : 0;
  }
  return chr;
}

// A picture program: the palettes give background palette p's value c the colour $p0 + c ($0B for value 0) and
// sprite palette 0's value c the colour $13 + c; sprite 0 is at (200, 150), tile 0; the rest of OAM is off the
// screen. `setup` runs with rendering off; then the program turns rendering on at a vertical blank.
function mmc5Picture(setup: string, ctrl: number): Uint8Array {
  return ines(prgBanks(8192, 16, program(`
  JSR warm
  LDA #$3F
  STA PPUADDR
  LDA #0
  STA PPUADDR
  LDX #0
palette:
  LDA colours,X
  STA PPUDATA
  INX
  CPX #32
  BNE palette
  LDA #0
  STA $2003
  LDX #0
oam:
  LDA sprite,X
  STA $2004
  INX
  BNE oam
${put('$5101', 1)}
${setup}
${put('PPUCTRL', ctrl)}
  LDA #0
  STA $2005
  STA $2005
  BIT PPUSTATUS
vblank:
  BIT PPUSTATUS
  BPL vblank
${put('PPUMASK', '%00011110')}
  JMP end
colours:
  .byte $0B, $01, $02, $03, $0B, $11, $12, $13, $0B, $21, $22, $23, $0B, $31, $32, $33
  .byte $0B, $14, $15, $16, $0F, $0F, $0F, $0F, $0F, $0F, $0F, $0F, $0F, $0F, $0F, $0F
sprite:
  .byte 149, 0, 0, 200
  .fill 252, $FF
end:
`)), solidBanks(), { mapper: 5 });
}

// The palette index that drew each pixel at (x, y).
function pixels(s: Session, points: [number, number][]): number[] {
  const picture = NES.mems.findIndex((m) => m.path === 'tv.picture');
  const byColour = new Map<number, number>();
  for (let v = 0x3f; v >= 0; v--) byColour.set(ntscColor(v), v);
  return points.map(([x, y]) => byColour.get(Number(s.machine.memValue(picture, y * 256 + x))) ?? -1);
}

const exramWrites = (entries: [number, number][]) =>
  [put('$5104', 2), ...entries.map(([at, value]) => put(`$${(0x5c00 + at).toString(16)}`, value)), put('$5104', 0)].join('\n');

// Runs a picture program until its picture is complete: rendering starts at the third vertical blank.
function pictureOf(file: Uint8Array): Session {
  const s = boot(file);
  s.run(5 * FRAME_TICKS);
  return s;
}

test('MMC5 picture, 8x16 sprites: in a frame the background takes $5128..$512B and the sprites $5120..$5127', () => {
  // The background's 4 KiB bank is 3 ($512B), the sprites' bank 1 ($5123), though $5123 was written last.
  const s = pictureOf(mmc5Picture(`${put('$512B', 3)}\n${put('$5127', 1)}\n${put('$5123', 1)}`, 0x20));
  assert.deepEqual(pixels(s, [[128, 100], [8, 200], [203, 152]]), [0x03, 0x03, 0x14]);
});

test('MMC5 picture, extended attributes: ExRAM byte n gives the tile at nametable offset n its palette and 4 KiB bank', () => {
  // Row 10 alternates palette 2 with bank 1 and palette 3 with bank 2; the other bytes are 0. Sprites keep $5123.
  const row10 = Array.from({ length: 32 }, (_, c): [number, number] => [10 * 32 + c, c % 2 === 0 ? 0x81 : 0xc2]);
  const s = pictureOf(mmc5Picture(`${exramWrites(row10)}\n${put('$5104', 1)}\n${put('$5123', 1)}`, 0));
  assert.deepEqual(pixels(s, [[35, 84], [43, 84], [35, 44], [203, 152]]), [0x21, 0x32, 0x0b, 0x14]);
});

// The vertical split: ExRAM's attribute bytes select palette 3, $5202 bank 2; outside the split, CIRAM's tiles in
// bank 1 ($5123) with palette 0.
const splitSetup = (ctrl: number) =>
  `${exramWrites(Array.from({ length: 64 }, (_, i): [number, number] => [0x3c0 + i, 0xff]))}\n${put('$5123', 1)}\n${put('$5200', ctrl)}\n${put('$5202', 2)}`;

test('MMC5 picture, vertical split left of tile 8: tiles 0..7 from ExRAM and $5202', () => {
  const s = pictureOf(mmc5Picture(splitSetup(0x88), 0));
  assert.deepEqual(pixels(s, [[30, 100], [63, 100], [64, 100], [130, 100], [30, 230]]), [0x32, 0x32, 0x01, 0x01, 0x32]);
});

test('MMC5 picture, vertical split from tile 8 on: tiles 8.. from ExRAM and $5202', () => {
  const s = pictureOf(mmc5Picture(splitSetup(0xc8), 0));
  assert.deepEqual(pixels(s, [[30, 100], [63, 100], [64, 100], [130, 100], [250, 230]]), [0x01, 0x01, 0x32, 0x32, 0x32]);
});

// The MMC5's sound (mmc5_sound), from the NESdev wiki pages "MMC5 audio", "APU Pulse", "APU Envelope", "APU Length
// Counter" and "APU Mixer". The NES connects nothing to the cartridge's sound line, which then holds 0x20000 (the
// level 0): what the MMC5 takes from it is its own output.
const mmc5Level = (pulses: number, pcm: number) => Math.floor((pulses * 65535 * 752 + pcm * 65535 * 335) / 100000);

// What the MMC5 takes from the sound line in each of the next `cycles` processor cycles.
function mmc5Levels(s: Session, cycles: number): number[] {
  const slot = s.machine.signalSlot('cart.audio_out');
  return Array.from({ length: cycles }, () => {
    s.run(3);
    return 0x20000 - Number(s.machine.signalValue(slot));
  });
}

// The processor cycles from each start of a run of `level` to the next.
function periods(levels: number[], level: number): number[] {
  const starts = levels.flatMap((l, i) => (l === level && i > 0 && levels[i - 1] !== level ? [i] : []));
  return starts.slice(1).map((at, i) => at - starts[i]);
}

const mmc5Sound = (body: string, irq?: string) => boot(ines(prgBanks(8192, 16, program(`${body}
  LDA #1
  STA stage`, irq)), mmc5ChrUnits(128), { mapper: 5 }));

test('MMC5 sound: $5015 gives the length counters; they load when enabled, halt with bit 5, and count every 7424 cycles', () => {
  const s = mmc5Sound(`
${put('$5015', 3)}
${put('$5000', '$1F')}
${put('$5003', '$18')}
  LDA $5015
  JSR put                  ; pulse 1's length counter is 2 (index 3)
${put('$5004', '$3F')}
${put('$5007', '$08')}
  LDA $5015
  JSR put                  ; pulse 2's is 254 (index 1), halted
  LDY #16
delay:
  DEX
  BNE delay
  DEY
  BNE delay
  LDA $5015
  JSR put                  ; about 20500 cycles later: pulse 1's counter has been clocked twice; pulse 2's is halted
${put('$5015', 1)}
  LDA $5015
  JSR put                  ; disabling pulse 2 clears its counter
${put('$5007', '$08')}
  LDA $5015
  JSR put                  ; a disabled channel's counter does not load
`);
  runUntil(s, 0x11, 1);
  assert.deepEqual(results(s), [1, 3, 2, 0, 0]);
});

test('MMC5 sound: the envelope decays one step every 7424 cycles; a timer period below 8 still sounds (the 2A03 silences it)', () => {
  // Pulse 1: duty 2 (half), the envelope with period 0, timer period 3.
  const s = mmc5Sound(`
${put('$5015', 1)}
${put('$5000', '$80')}
${put('$5002', 3)}
${put('$5003', '$08')}
`);
  runUntil(s, 0x11, 1);
  const levels = mmc5Levels(s, 8 * 7424);
  assert.deepEqual([...new Set(periods(levels.map((l) => (l > 0 ? 1 : 0)), 1))], [64], '16 * (3 + 1) cycles a period');
  // The volume in each period: the level of its high half.
  const volumes: number[] = [];
  for (let at = 0; at + 64 <= levels.length; at += 64) {
    const peak = Math.max(...levels.slice(at, at + 64));
    volumes.push([...Array(16).keys()].find((v) => mmc5Level(v, 0) === peak) ?? -1);
  }
  const changes = volumes.flatMap((v, i) => (i > 0 && v !== volumes[i - 1] ? [[i * 64, volumes[i - 1], v]] : []));
  // The write to $5003 restarts the envelope, which takes volume 15 at the divider's next clock.
  assert.deepEqual(changes[0].slice(1), [0, 15], `the envelope starts: ${JSON.stringify(changes)}`);
  assert.ok(changes.length >= 7, `the envelope decays: ${JSON.stringify(changes)}`);
  for (const [, from, to] of changes.slice(1)) assert.equal(to, from - 1, 'one step down');
  for (let i = 1; i < changes.length; i++) assert.ok(Math.abs(changes[i][0] - changes[i - 1][0] - 7424) <= 64, `${changes[i][0] - changes[i - 1][0]} cycles between steps`);
});

test('MMC5 sound: pulse 2 with timer period 100 repeats every 16 * 101 cycles; duty 0 is high an eighth of them, at constant volume', () => {
  const s = mmc5Sound(`
${put('$5015', 2)}
${put('$5004', '$1F')}
${put('$5006', 100)}
${put('$5007', '$08')}
`);
  runUntil(s, 0x11, 1);
  const levels = mmc5Levels(s, 4 * 1616);
  assert.deepEqual([...new Set(levels)].sort((a, b) => a - b), [0, mmc5Level(15, 0)]);
  assert.deepEqual([...new Set(periods(levels, mmc5Level(15, 0)))], [1616]);
  const high = levels.slice(1616, 3 * 1616).filter((l) => l > 0).length;
  assert.equal(high, 2 * 202, 'one step of eight: 2 * 101 cycles a period');
});

test('MMC5 sound: $5011 sets the PCM output; a write of 0 sets the PCM interrupt flag, which $5010 gives and clears', () => {
  const s = mmc5Sound(`
${put('$5011', '$80')}
${put('$5010', '$80')}
${put('$5011', 0)}
  LDA irqs
  JSR put                  ; 0: interrupts are disabled
  CLI
  NOP
  SEI
  LDA irqs
  JSR put                  ; 1: /IRQ was low
  LDA $13
  JSR put                  ; $80: the handler's read of $5010 gave the flag (and the letterless MMC5's bit 0)
  LDA $5010
  JSR put                  ; 0: that read cleared it
${put('$5010', 1)}
${put('$5011', '$40')}
`, `PHA
  INC irqs
  LDA $5010
  STA $13
  PLA
  RTI`);
  runUntil(s, 0x11, 1);
  assert.deepEqual(results(s), [0, 1, 0x80, 0]);
  assert.deepEqual([...new Set(mmc5Levels(s, 100))], [mmc5Level(0, 0x80)], 'the output is $80; in read mode a write does nothing');
});

// The Family Computer (nes with FAMICOM = 1): its sound passes through the cartridge, and its second controller has
// no Select or Start (the NESdev wiki pages "Family Computer" and "Cartridge connector").
const FAMICOM = design('nes(FAMICOM = 1)', 'machines/mos6502', 'machines/ay38910', 'machines/nes');

test('Famicom: the speaker plays the sound line through the cartridge, with the MMC5\'s pulse; the NES\'s speaker has only the 2A03', () => {
  const file = ines(prgBanks(8192, 16, program(`
${put('$5015', 2)}
${put('$5004', '$1F')}
${put('$5006', 100)}
${put('$5007', '$08')}
  LDA #1
  STA stage`)), mmc5ChrUnits(128), { mapper: 5 });
  const samples = (d: typeof NES) => {
    const s = new Session(d);
    s.load('cartridge', file);
    runUntil(s, 0x11, 1);
    return [...s.run(30000).audio[0].channels[0]];
  };
  // A sample: the line's level less 32768 over 40 processor cycles, a quarter of it on the Famicom. The 2A03's
  // output is steady (its triangle rests at step 0); the MMC5's pulse, at constant volume 15, takes 7392 from the
  // line while it is high.
  const nes = [...new Set(samples(NES))];
  assert.equal(nes.length, 1, 'the NES plays the 2A03 alone');
  const famicom = samples(FAMICOM);
  assert.equal(Math.max(...famicom), nes[0] >> 2);
  assert.equal(Math.min(...famicom), (nes[0] - mmc5Level(15, 0)) >> 2);
});

test('Famicom: the second controller has no Select or Start; the NES\'s has', () => {
  const file = ines(prgBanks(16384, 2, program(`
${put('$4016', 1)}
${put('$4016', 0)}
  LDY #8
read:
  LDA $4017
  AND #1
  JSR put
  DEY
  BNE read
  LDA #1
  STA stage`)), chrUnits(8));
  const buttons = (d: typeof NES) => {
    const s = new Session(d);
    s.load('cartridge', file);
    s.setInput('pad2', 0xffn);
    runUntil(s, 0x11, 1);
    return results(s);
  };
  // In the order the controller gives them: A, B, Select, Start, Up, Down, Left, Right.
  assert.deepEqual(buttons(NES), [1, 1, 1, 1, 1, 1, 1, 1]);
  assert.deepEqual(buttons(FAMICOM), [1, 1, 0, 0, 1, 1, 1, 1]);
});
