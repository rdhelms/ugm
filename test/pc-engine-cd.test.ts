// Checks of what the PC Engine's CD-ROM unit (machines/pc-engine/cdrom.ugm) does and ares's does not: its interrupt, which
// ares never gives the processor. And that a system card sold in America finds the name of its card's RAM in the other order.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { Session } from '../src/index.ts';
import { wasm } from '../src/wasm.ts';
import { build } from '../checks/pc-engine-ares.ts';
import { DRIVE } from '../checks/pc-engine-disc.ts';
import { machineDesign } from './load.ts';

const design = machineDesign('pc_engine_cd', 'pc-engine');
const FRAME = 262 * 1365;
function runs(rom: Uint8Array, frames: number): number[] {
  const s = new Session(design, wasm);
  s.load('system_card', rom);
  s.run(frames * FRAME);
  const slot = s.machine.memSlot('board.ram');
  const ram = new Uint32Array(s.design.mems[slot].size);
  s.machine.copyMemory(slot, ram);
  return Array.from(ram);
}

test('a sampled sound past its half and at its end asks for IRQ2, each only when register 2 lets it through', () => {
  // 32,776 bytes at 32 kHz pass their half after 8 of them, in 16 samples; the shorter sound that follows ends.
  const sound = (length: number): string => ` lda #<${length}
 sta $1808
 lda #>${length}
 sta $1809
 lda #$10
 sta $180d
 lda #$60
 sta $180d
`;
  // The handler counts in 12 and keeps in 13 what register 3 says, then lets nothing more through.
  const ram = runs(build({ code: ` stz $10
 stz $11
 stz $12
 lda #6
 sta $1402
 jsr reset_drive
 lda #$0f
 sta $180e
 cli
${sound(0x8008)} jsr pause
 lda $12
 sta $10
 lda #4
 sta $1802
 nop
 nop
 lda $12
 sta $11
 stz $180d
 lda #8
 sta $1802
${sound(4)} jsr pause
 jmp forever
; About 7 milliseconds.
pause: ldy #32
more: dex
 bne more
 dey
 bne more
 rts
irq2: pha
 phx
 ldx $12
 lda $1803
 sta $13,x
 inc $12
 stz $1802
 plx
 pla
 rti
${DRIVE}` }), 4);
  assert.equal(ram[0x10], 0, 'the half asks for none while register 2 keeps it out');
  assert.equal(ram[0x11], 1, 'the half asks for one');
  assert.equal(ram[0x12], 2, 'the end asks for one');
  assert.equal(ram[0x13] & 0x0c, 4);
  assert.equal(ram[0x14] & 0x08, 8);
});

test('the two middle bytes that name the 192 KiB change places beside a third system card of America', () => {
  const names = (american: boolean): number[] => {
    const rom = build({ code: ' lda $18c5\n sta $10\n lda $18c6\n sta $11\n' });
    if (american) rom.set([...'VER. 3.'].map((c) => c.charCodeAt(0)), 0x29c4);
    return runs(rom, 2).slice(0x10, 0x12);
  };
  assert.deepEqual(names(false), [0xaa, 0x55]);
  assert.deepEqual(names(true), [0x55, 0xaa]);
});
