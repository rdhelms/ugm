// The consoles that must run at full speed, with the programs that their speed checks run, written for this project:
// each keeps the processor busy and the picture processor drawing, as a game does.

import { nrom, picture } from './nes-programs.ts';
import { testCard } from '../checks/genesis-test-card.ts';
import { testCard as pcEngineTestCard } from '../checks/pc-engine-ares.ts';
import { Asm, mem } from '../checks/asm86.ts';
import { assemble65816 } from '../checks/asm65816.ts';
import { assemble900 } from '../checks/asm900.ts';
import { vectrexTestCard } from '../checks/vectrex-test-card.ts';
import { atari7800TestCard } from '../checks/atari7800-test-card.ts';
import { astrocadeStartup } from '../checks/astrocade-test-card.ts';
import { creativisionBios } from '../checks/creativision-test-card.ts';
import { intellivisionExec } from '../checks/intellivision-test-card.ts';
import { megaDuckCartridge } from '../checks/mega-duck-test-card.ts';
import { assembleS1C88 } from '../checks/s1c88-asm.ts';
import { supervisionCartridge } from '../checks/supervision-test-card.ts';
import { vc4000Cartridge } from '../checks/vc4000-test-card.ts';
import { studio2Program } from '../checks/studio2-test-card.ts';
import { myVisionCartridge } from '../checks/my-vision-test-card.ts';
import { pv1000Cartridge } from '../checks/pv-1000-test-card.ts';
import { odyssey2Bios } from '../checks/odyssey2-test-card.ts';
import { virtualBoyCard } from '../checks/virtual-boy-test-card.ts';

// The Game Boy and Game Boy Color program: a 32 KiB ROM-only cartridge that sets the background's scroll from the line
// being drawn, in a loop: at 0x100, jp 0x150; at 0x150, loop: ldh a, (LY); ldh (SCX), a; inc a; ldh (SCY), a;
// jr loop. With `color`, its header (0x143 = 0x80) chooses the Game Boy Color's colour mode.
export function gameBoyProgram(color: boolean): Uint8Array {
  const rom = new Uint8Array(0x8000);
  rom.set([0x00, 0xc3, 0x50, 0x01], 0x100);
  if (color) rom[0x143] = 0x80;
  rom.set([0xf0, 0x44, 0xe0, 0x43, 0x3c, 0xe0, 0x42, 0x18, 0xf7], 0x150);
  return rom;
}

// The Master System program (which the Game Gear runs too): a 32 KiB cartridge that sets the VDP to mode 4 with the picture on (registers 0, 1, 2, 5,
// 6, 7 and 10 by OTIR from a table at 0x20), then sets the background's horizontal scroll from the V counter, in a loop:
// di; ld sp, 0xdff0; ld hl, 0x20; ld b, 14; ld c, 0xbf; otir; loop: in a, (0x7e); out (0xbf), a; ld a, 0x88;
// out (0xbf), a; jr loop. The sprite table is all 0, so the VDP looks at all 64 sprites on each line.
export function masterSystemProgram(): Uint8Array {
  const rom = new Uint8Array(0x8000);
  rom.set([0xf3, 0x31, 0xf0, 0xdf, 0x21, 0x20, 0x00, 0x06, 0x0e, 0x0e, 0xbf, 0xed, 0xb3, 0xdb, 0x7e, 0xd3, 0xbf, 0x3e, 0x88, 0xd3, 0xbf, 0x18, 0xf6], 0);
  rom.set([0x04, 0x80, 0x40, 0x81, 0xff, 0x82, 0xff, 0x85, 0xfb, 0x86, 0x00, 0x87, 0xff, 0x8a], 0x20);
  return rom;
}

// The ColecoVision program, of this project's own, in place of the console's BIOS (which the person supplies, so a
// speed check cannot use it): it sets the VDP to graphics II with the picture on and 16 x 16 sprites (registers 0..7
// by OTIR from a table at 0x20), then writes an incrementing byte into VRAM from 0x0000 in a loop, so that the
// pattern, colour and sprite tables keep changing: di; ld sp, 0x6400; ld hl, 0x20; ld b, 16; ld c, 0xa1; otir;
// xor a; out (0xa1), a; ld a, 0x40; out (0xa1), a; loop: inc a; out (0xa0), a; jr loop.
export function colecoVisionProgram(): Uint8Array {
  const rom = new Uint8Array(0x2000);
  rom.set([0xf3, 0x31, 0x00, 0x64, 0x21, 0x20, 0x00, 0x06, 0x10, 0x0e, 0xa1, 0xed, 0xb3, 0xaf, 0xd3, 0xa1, 0x3e, 0x40, 0xd3, 0xa1, 0x3c, 0xd3, 0xa0, 0x18, 0xfb], 0);
  rom.set([0x02, 0x80, 0xc2, 0x81, 0x0e, 0x82, 0xff, 0x83, 0x03, 0x84, 0x36, 0x85, 0x07, 0x86, 0x14, 0x87], 0x20);
  return rom;
}

// The MSX program, of this project's own, in place of the firmware (so that the speed check needs no file from
// elsewhere): the ColecoVision's program, in a main ROM of 32 KiB, with the VDP's ports at 0x98 and 0x99 (its stack
// pointer names no RAM; the program uses no stack).
export function msxProgram(): Uint8Array {
  const rom = new Uint8Array(0x8000);
  rom.set(colecoVisionProgram());
  for (const at of [0x0a, 0x0f, 0x13]) rom[at] = 0x99;
  rom[0x16] = 0x98;
  return rom;
}

// The Atari 2600 program: a 4 KiB cartridge that draws frames of 262 lines (VSYNC for 3, 37 blanked, 192 shown, 30
// blanked). On each shown line it writes the line's number to the background's and the playfield's colours, and an
// incrementing byte to PF1 and to GRP0, with the player at triple size, so that the TIA draws and the processor writes
// on every line, as a game does: at $F000, sei; cld; ldx #$FF; txs; lda #$07; sta NUSIZ0; frame: lda #2; sta VSYNC;
// sta WSYNC x3; lda #0; sta VSYNC; ldx #37; vb: sta WSYNC; dex; bne vb; stx VBLANK; line: sta WSYNC; stx COLUBK;
// stx COLUPF; inc $80; lda $80; sta PF1; sta GRP0; inx; cpx #192; bne line; lda #2; sta VBLANK; ldx #30; os: sta WSYNC;
// dex; bne os; jmp frame; the reset vector at $FFFC.
export function atari2600Program(): Uint8Array {
  const rom = new Uint8Array(0x1000);
  rom.set([
    0x78, 0xd8, 0xa2, 0xff, 0x9a, 0xa9, 0x07, 0x85, 0x04, // sei; cld; ldx #$FF; txs; lda #7; sta NUSIZ0
    0xa9, 0x02, 0x85, 0x00, 0x85, 0x02, 0x85, 0x02, 0x85, 0x02, 0xa9, 0x00, 0x85, 0x00, // frame: VSYNC for 3 lines
    0xa2, 0x25, 0x85, 0x02, 0xca, 0xd0, 0xfb, 0x86, 0x01, // ldx #37; vb: sta WSYNC; dex; bne vb; stx VBLANK
    0x85, 0x02, 0x86, 0x09, 0x86, 0x08, 0xe6, 0x80, 0xa5, 0x80, 0x85, 0x0e, 0x85, 0x1b, 0xe8, 0xe0, 0xc0, 0xd0, 0xed, // line
    0xa9, 0x02, 0x85, 0x01, 0xa2, 0x1e, 0x85, 0x02, 0xca, 0xd0, 0xfb, 0x4c, 0x09, 0xf0, // overscan; jmp frame
  ], 0);
  rom.set([0x00, 0xf0, 0x00, 0xf0], 0xffc);
  return rom;
}

// The SG-1000 program: the ColecoVision's program as a cartridge at 0x0000, with the VDP's ports at 0xBE and 0xBF and
// its stack pointer in the RAM at 0xC000 (the program uses no stack).
export function sg1000Program(): Uint8Array {
  const rom = new Uint8Array(0x8000);
  rom.set(colecoVisionProgram());
  rom[0x03] = 0xc4;
  for (const at of [0x0a, 0x0f, 0x13]) rom[at] = 0xbf;
  rom[0x16] = 0xbe;
  return rom;
}

// The WonderSwan's program, in place of its start-up ROM: it fills the tiles, the maps and the sprites with bytes that
// follow a count, turns the display on, and then sets both screens' scrolls from the line being drawn, in a loop.
export function wonderswanProgram(): Uint8Array {
  const rom = new Uint8Array(4096);
  const a = new Asm();
  a.cld().xor('ax', 'ax').mov('es', 'ax').mov('ds', 'ax').mov('di', 0x0e00).mov('cx', 0x1900);
  a.label('fill').mov('ax', 'di').mov('bx', 'di').shr('bx').add('ax', 'bx').stosw().j('loop', 'fill');
  for (const [port, v] of [[0x04, 7], [0x06, 128], [0x07, 0x32], [0x1c, 0x20], [0x1d, 0x64], [0x1e, 0xa8], [0x1f, 0xec], [0x14, 1], [0x00, 7]]) a.mov('al', v).out(port, 'al');
  for (let p = 0; p < 32; p++) a.mov('al', p & 1 ? 0x76 : 0x42).out(0x20 + p, 'al');
  a.label('loop').in('al', 0x02).out(0x10, 'al').mov('ah', 'al').mov(mem('', 0x0c00), 'ax').inc('al').out(0x13, 'al').jmp('loop');
  rom.set(a.build());
  rom.set([0xea, 0, 0, 0, 0xff], rom.length - 16);
  return rom;
}

// The Neo Geo Pocket's program, in place of the console's own: it fills the characters, the maps and the sprites with
// bytes that follow a count, starts the Z80 on NOPs, and then sets both planes' scrolls from the line being drawn, in a
// loop.
export function neoGeoPocketProgram(): Uint8Array {
  const rom = new Uint8Array(65536);
  rom.set(assemble900(`
      org 0xff0000
      ld.b (0x80),0
      ld.b (0x8004),160
      ld.b (0x8005),152
      ld xhl,0x8800
      ld bc,0x1c00
fill: ld wa,bc
      srl 1,wa
      add wa,bc
      ld (xhl+),wa
      djnz bc,fill
      ld xix,shades
      ld xhl,0x8100
      ld b,24
shade: ld a,(xix+)
      ld (xhl+),a
      djnz b,shade
      ld.b (0xb8),0x55
      ld.b (0xb9),0x55
line: ld a,(0x8009)
      ld (0x8032),a
      ld (0x8035),a
      ld (0x4000),a
      ld.b (0x6f),0x4e
      jr line
shades: db 0,1,3,5,0,2,4,7,0,1,3,5,0,2,4,7,0,1,3,5,0,2,4,7`).bytes);
  rom.set([0, 0, 0xff], 0xff00);
  return rom;
}

// The Pokémon mini's: programs in the console's ROM that draw a map and an object from that ROM's own bytes, move them
// with each picture, sound a tone, and store a number that goes up all over the map.
export function pokemonMiniProgram(): Uint8Array {
  return assembleS1C88(`
      DEFW start, start, start, drawn
start: LD SP,#0x2000
      LD BR,#0x20
      LD [BR:0xFE],#0xAF
      LD [BR:0x80],#0x0E
      LD [BR:0x20],#0x40
      LD [BR:0x23],#0x80
      LD [BR:0x19],#0x30
      LD [BR:0x1C],#0x08
      LD [BR:0x49],#0x04
      LD [BR:0x4B],#0x03
      LD [BR:0x4D],#0x02
      LD [BR:0x48],#0x86
      LD [BR:0x71],#0x03
      LD HL,#0x0803
      LD [0x1302],HL
      LD SC,#0
again: LD IX,#0x1360
next: LD [IX],A
      INC A
      INC IX
      CP IX,#0x1420
      JRS NZ,next
      JRS again
drawn: LD [BR:0x27],#0x80
      INC [BR:0x85]
      LD HL,#0x1300
      INC [HL]
      INC HL
      INC [HL]
      RETE
`, 0x1000).memory;
}

// The Atari Lynx's program, in place of the console's own: it shows the RAM, starts a voice, and makes Suzy draw a block
// of four pixels over the whole picture again and again, while it counts in the RAM between the drawings.
export function lynxProgram(): Uint8Array {
  const rom = new Uint8Array(512);
  const { bytes } = assemble65816(`
      .a8
      .i8
      .org $fe00
start: SEI
      LDX #$ff
      TXS
      LDY #16
set:  LDX ports,Y
      LDA pages,Y
      STA 1
      STX 0
      LDA values,Y
      STA (0)
      DEY
      BPL set
      LDX #31
copy: LDA block,X
      STA $0200,X
      DEX
      BPL copy
again: STZ $fc10
      LDA #2
      STA $fc11
      LDA #1
      STA $fc91
      INC $020f
draw: STZ $fd91
      LDA $fc92
      LSR A
      BCS draw
      LDX #0
count: INC $0300,X
      DEX
      BNE count
      BRA again
ports: .byte $00, $01, $08, $09, $92, $95, $af, $be, $21, $24, $20, $25, $83, $28, $2a, $09, $90
pages: .byte $fd, $fd, $fd, $fd, $fd, $fd, $fd, $fd, $fd, $fd, $fd, $fd, $fc, $fc, $fc, $fc, $fc
values: .byte 158, $18, 104, $1f, $0d, $a0, $0f, $f0, 1, 100, 64, $1b, $f3, $7f, $7f, $a0, 1
block: .byte $c1, $90, $20
      .word 0, $0218, 0, 0, 40 * 256, 102 * 256
      .byte $01, $23, $45, $67, $89, $ab, $cd, $ef
      .byte 0, 3, $1e, $f0, 0, 0, 0, 0
      .org $fffa
      .word start, start, start`);
  for (const [at, b] of bytes) rom[at - 0xfe00] = b;
  return rom;
}

// A console: the root and directory of its description, the ticks of one of its frames, the program its speed checks
// load, and the media storage they load it into (`storage`, its cartridge when absent).
export type Console = { root: string; dir: string; frame: number; program: () => Uint8Array; storage?: string };

export const CONSOLES: Console[] = [
  { root: 'nes', dir: 'nes', frame: 341 * 262, program: () => nrom(picture(11, 5)) },
  { root: 'dmg', dir: 'dmg', frame: 70224, program: () => gameBoyProgram(false) },
  { root: 'cgb', dir: 'cgb', frame: 70224, program: () => gameBoyProgram(true) },
  { root: 'pokemon_mini', dir: 'pokemon-mini', frame: 3 * 65 * 214, program: pokemonMiniProgram, storage: 'programs' },
  { root: 'supervision', dir: 'supervision', frame: 78720, program: supervisionCartridge },
  { root: 'vc4000', dir: 'vc4000', frame: 227 * 312, program: vc4000Cartridge },
  { root: 'studio2', dir: 'studio2', frame: 14 * 262, program: studio2Program, storage: 'bios' },
  { root: 'mega_duck', dir: 'mega-duck', frame: 70224, program: megaDuckCartridge },
  { root: 'master_system', dir: 'master-system', frame: 59736, program: masterSystemProgram },
  { root: 'colecovision', dir: 'colecovision', frame: 59736, program: colecoVisionProgram, storage: 'bios' },
  { root: 'astrocade', dir: 'astrocade', frame: 29803, program: astrocadeStartup, storage: 'startup' },
  { root: 'creativision', dir: 'creativision', frame: 228 * 313, program: creativisionBios, storage: 'bios' },
  { root: 'msx', dir: 'msx', frame: 59736, program: msxProgram, storage: 'firmware' },
  { root: 'sg1000', dir: 'sg1000', frame: 59736, program: sg1000Program },
  { root: 'game_gear', dir: 'game-gear', frame: 59736, program: masterSystemProgram },
  { root: 'atari2600', dir: 'atari2600', frame: 262 * 456, program: atari2600Program },
  { root: 'genesis', dir: 'genesis', frame: 127840, program: testCard },
  { root: 'pc_engine', dir: 'pc-engine', frame: 262 * 1365, program: pcEngineTestCard, storage: 'hucard' },
  { root: 'wonderswan', dir: 'wonderswan', frame: 159 * 256, program: wonderswanProgram, storage: 'boot' },
  { root: 'atari7800', dir: 'atari7800', frame: 263 * 454, program: atari7800TestCard },
  { root: 'vectrex', dir: 'vectrex', frame: 30000, program: vectrexTestCard, storage: 'exec' },
  { root: 'intellivision', dir: 'intellivision', frame: 2 * 14934, program: intellivisionExec, storage: 'exec_rom' },
  { root: 'my_vision', dir: 'my-vision', frame: 59736, program: myVisionCartridge },
  { root: 'pv_1000', dir: 'pv-1000', frame: 60365, program: pv1000Cartridge },
  { root: 'odyssey2', dir: 'odyssey2', frame: 455 * 263, program: odyssey2Bios, storage: 'bios' },
  { root: 'neo_geo_pocket', dir: 'neo-geo-pocket', frame: Math.ceil((199 * 515) / 2), program: neoGeoPocketProgram, storage: 'bios' },
  { root: 'lynx', dir: 'lynx', frame: 159 * 105 * 16, program: lynxProgram, storage: 'boot' },
  { root: 'virtual_boy', dir: 'virtual-boy', frame: 100000, program: virtualBoyCard },
];

// The least speed, as a fraction of real time, that a speed check accepts on the machine that runs it, measured in
// processor time. Each console must run at full speed (1) on a phone-class processor; the checks catch a fall in
// speed, and report the speed they measured. The machines that run them differ: CI's runners measured the NES at 44%
// of real time in the browser where a 2.3 GHz Xeon measured 108%, so a check accepts a quarter of real time.
export const LEAST_SPEED = 0.25;
