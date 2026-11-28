// Evidence for the cartridge boards of machines/nes/cartridge.ugm: test programs written for this project,
// assembled at test time into iNES files built in memory, and run on the reference interpreter through the host
// boundary. Every expected value is written from the NESdev wiki pages "INES", "NES 2.0", "MMC1", "UxROM",
// "CNROM", "MMC3", "AxROM", "GxROM" and "Mirroring"; none is recorded from hardware.
//
// The ROM contents make every read reveal its bank: each byte of PRG bank n is n (except the last 4 KiB of every
// bank, which hold the program at $F000), and each byte of the n-th KiB of CHR is n. A program stores what it
// reads in the order it reads it, from $0300 on, and sets $10 to 1 when it has finished.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from '../src/index.ts';
import { assemble, image, ines } from './asm6502.ts';
import { design } from './load.ts';

const NES = design('nes', 'machines/mos6502', 'machines/nes');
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
