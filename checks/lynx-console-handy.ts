// The whole Atari Lynx (machines/lynx) against the emulator Handy's (checks/lynx-handy.ts says which). In each run both
// consoles start with UGM's own start-up program (checks/lynx-boot.ts), which runs a program of UGM's from a cartridge;
// it does its work and stops. The whole RAM and the picture then have the SHA-256 that the run records from Handy, which
// test/lynx-handy.test.ts requires of it. The unit is one run.
//
// A program that stops says what the console did, not when: Handy has times of its own for the accesses of the processor
// and for the sprites.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import { lynxBoot, program } from './lynx-boot.ts';
import { lynxCard } from './lynx-test-card.ts';

const FILES = ['machines/lynx/lynx.ugm', 'machines/suzy/suzy.ugm', 'machines/mikey/mikey.ugm', 'machines/wdc65c02/wdc65c02.ugm'];

const range = (count: number): number[] => Array.from({ length: count }, (_, k) => k);

type Shape = { first: number; second?: number; turn?: number; audin?: boolean }; // the bytes in a page of each ROM

// A cartridge's file with a header: `start` and, after it, a pseudo-random sequence to the end of the last ROM.
function cartridge(start: Uint8Array, { first, second = 0, turn = 0, audin = false }: Shape): Uint8Array {
  const file = new Uint8Array(64 + 256 * (first + second) * (audin ? 2 : 1));
  file.set([0x4c, 0x59, 0x4e, 0x58, first & 0xff, first >> 8, second & 0xff, second >> 8, 1]);
  file[58] = turn;
  file[59] = audin ? 1 : 0;
  for (let k = 64, s = 1; k < file.length; k++) {
    s = (s * 1103515245 + 12345) % 2 ** 31;
    file[k] = s >> 16;
  }
  file.set(start, 64);
  return file;
}

// Reads 700 bytes from each of five pages of each ROM, with AUDIN low and high.
const READS = program(`
to = $20
      .org $0200
      SEI
      STZ to
      LDA #$04
      STA to+1
      LDA #$12
      STA $fd8a
      LDX #0
each: LDA audin,X
      STA $22
      LDA pages,X
      LDY #8
bit:  ASL A
      PHA
      LDA #0
      ROL A
      ASL A
      ORA $22
      STA $fd8b
      LDA #3
      STA $fd87
      LDA #2
      STA $fd87
      PLA
      DEY
      BNE bit
      PHX
      LDA seconds,X
      TAX
      LDA #3
      STA $23
      LDY #0
read: LDA $fcb2,X
      STA (to),Y
      INY
      BNE read
      INC to+1
      DEC $23
      BNE read
      PLX
      INX
      CPX #20
      BNE each
stop: BRA stop
pages: .byte ${range(20).map((k) => [0, 1, 5, 0x80, 0xff][k % 5]).join(', ')}
audin: .byte ${range(20).map((k) => (k % 10 < 5 ? 0 : 16)).join(', ')}
seconds: .byte ${range(20).map((k) => (k < 10 ? 0 : 1)).join(', ')}
`);

// Writes and reads the addresses that MAPCTL switches, with each of its settings.
const MAP = program(`
      .org $0200
      SEI
      LDA #$08
      STA $fc92
      LDX #0
each: TXA
      STA $fff9
      LDY #7
put:  LDA low,Y
      STA $20
      LDA high,Y
      STA $21
      TXA
      ORA #$50
      STA ($20)
      DEY
      BPL put
      LDY #7
get:  LDA low,Y
      STA $20
      LDA high,Y
      STA $21
      LDA ($20)
      PHY
      PHA
      TYA
      STX $22
      ASL $22
      ASL $22
      ASL $22
      ORA $22
      TAY
      PLA
      STA $0400,Y
      PLY
      DEY
      BPL get
      LDA $fff9
      STA $0500,X
      INX
      CPX #16
      BNE each
      STZ $fff9
stop: BRA stop
; Registers that hold what is written: SPRHSIZ, a volume, a pen; the ROM's start and end; the RAM at FFF8; the vectors.
low:  .byte $18, $20, $a3, $00, $f7, $f8, $fa, $ff
high: .byte $fc, $fd, $fd, $fe, $ff, $ff, $ff, $ff
`);

// Interrupts from the display's end, a timer and a write to INTSET, taken 40, 200 and 5 times, with vectors in the RAM.
const INTERRUPTS = program(`
      .org $0200
      SEI
      LDA #$08
      STA $fff9
      LDA #<ask
      STA $fffe
      LDA #>ask
      STA $ffff
      LDX #7
zero: STZ $20,X
      DEX
      BPL zero
      LDA #$ff
      STA $fd80
      LDA #$9f
      STA $fd09
      LDA #99
      STA $fd1c
      LDA #$9a
      STA $fd1d
      CLI
      LDX #5
own:  LDA #$20
      STA $fd81
      NOP
      NOP
      DEX
      BNE own
on:   LDA $fd09
      ORA $fd1d
      AND #$80
      BNE on
      SEI
stop: BRA stop
ask:  PHA
      LDA $fd81
      STA $30
      STA $fd80
      AND #$20
      BEQ not_own
      INC $20
not_own:
      LDA $30
      AND #$04
      BEQ not_end
      INC $21
      LDA $21
      CMP #40
      BNE not_end
      LDA #$1f
      STA $fd09
not_end:
      LDA $30
      AND #$80
      BEQ not_timer
      INC $22
      LDA $22
      CMP #200
      BNE not_timer
      LDA #$1a
      STA $fd1d
not_timer:
      STZ $30
      PLA
      RTI
`);

export type ConsoleRun = { name: string; file: () => Uint8Array; keys?: number; seconds: number };
// Keys: as the input of machines/lynx has them.
export const CONSOLE_RUNS: readonly ConsoleRun[] = [
  ...[1, 2, 30, 77].map((n) => ({ name: `the test card, ${n} pictures`, file: () => lynxCard(n), seconds: 0.5 + n / 60 })),
  ...range(9).map((k) => ({ name: `the test card with key ${k} held`, file: () => lynxCard(20), keys: 1 << k, seconds: 0.8 })),
  ...[1, 2].flatMap((turn) => range(4).map((k) => ({
    name: `the test card on a cartridge for the console turned ${turn === 1 ? 'left side up' : 'right side up'}, with direction ${k} held`,
    file: () => cartridge(lynxCard(20), { first: 256, turn }), keys: 1 << k, seconds: 0.8,
  }))),
  ...([{ first: 256 }, { first: 512, second: 256 }, { first: 1024, second: 1024 }, { first: 2048 }, { first: 512, second: 1024, audin: true }] as Shape[]).map((shape) => ({
    name: `a cartridge of ${shape.first} and ${shape.second ?? 0} bytes to a page${shape.audin ? ', twice' : ''}`, file: () => cartridge(READS, shape), seconds: 0.5,
  })),
  { name: 'the addresses that MAPCTL switches', file: () => MAP, seconds: 0.2 },
  { name: 'interrupts', file: () => INTERRUPTS, seconds: 1.5 },
];

// The SHA-256 of the RAM and the picture in Handy.
export const HANDY_CONSOLE_SAW = [
  'e6d44ac2566e0c5f9389d025eabf0f92bb20ce251645a94958c1846111136fd7',
  'a639c5a45a08bd8f82efb4432426fd0036da508138ecb42a9050d495db277d29',
  'b7b47994036ee31e0f027c9f39bd6735eedb92340abb7951bab658228b5db518',
  '6501a2c38816f0a49deb04083d8e9e3787dd8062a7d53fb2d380e8f1bb8aae03',
  '38c4b7b6ff9ea858898cae72778e644b8f00fa468e83743e4d51cc1b6476a71d',
  'aeabcd755ba371b013283c05fa913fedf00131b70918c94fda9179fef8c05e45',
  '15bfb5e72f37de768ce239d728052a3fa91397f95e635370f360cbe07532b77f',
  'ba51fddd04f18cbf7ef62d5314c4210c7b18711992a96911e91d8bb3620fd1ec',
  '46d057e93b02cc964eca2ea7e0f34d236c6b240156ddf3a33140b96e6064cb9e',
  '13205c0849262dd96834510f6d2e5cae6b8a4762a4595d1d5a7534b3ac2d2c8e',
  '24b86cf189179a4003586b165ba4d1d247ca7176f9d37612da475cfba3e07d19',
  'fb6694765087a0aea493c92fedfca8997ce1accd7142783ece76a97a830d1fae',
  'be9888aa7fb8d477709406fd324a6346212f6d0f730fe7967db2c081a11dd7e1',
  'ceefb74a977da79a6782a1e2c98da70a1c7c878923126eba9cdde6a0429f606e',
  '0ccc95237e206720f7123d5d67d89c967ee13f14af2dc2a16f7cb9c73854494a',
  'f8d31ed1bdc4645e8d5c47ccf37cbaccc6e42f189b5583c70c5e6ec3e05608ff',
  '0b74e4a99f4227f19b12803f9df10f78df0ea7734df0f821bcff9a363513db6d',
  'c7d1afe5c5ca8dfab2df88d9fadf78dfe61745ca6a9d2103bd52273322501f43',
  'a8d4409a0bedb79b5d36cf01fe39478148c0d4d5d9c562f53e8b4fc0ff950db2',
  'de8e6a1cfe1432f90bea0e247b4eda5a6f69415e9ccc7c160ee63275bda1b64d',
  '2770f334058c298ee0ba0fe7c93d63529197982da3ca976c579d95e135071d89',
  'd48c4668dd4cc5b93f9fa918aaf06f546c368d65b0e7d258820cdbfd865fdc4e',
  'f7b10967e09998191fba9fa3c43fadd2b3e2bb36dffa98c451f8f1704e9d904b',
  '72c4daffc70ed2ad263ad40defd0b9e08bc8f8e293a08f3a62a8e151585e3642',
  '945c9be8e910c054e85d230d4f438268fa7a4f4570218955a298de1bc382561f',
  'a8f65bd4ab06712f274dc6f113173a48a3c7ceee5ecbbeadab40e6ad4031cc57',
  'bc3488d42255481e93a6333c47b19e5e937e15cb69e4ff54b579ad82a69a096f',
  '26873bfb68b1ef10c19c5876987fbf6d15151ada5c00b6812abc6e2496801c86',
];

const NAMES = 9;

// The run for test/lynx-handy-oracle.cpp, which has the keys as the chip's registers do, whichever way it is held.
export function forHandy(run: ConsoleRun): Uint8Array {
  const file = handyFile(run.file());
  const word = (n: number): number[] => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >> 24) & 0xff];
  const turn = file[58];
  const held = range(NAMES).filter((k) => ((run.keys ?? 0) >> k) & 1);
  // The bits of JOYSTICK for up, down, left, right, A, B, option 1 and option 2.
  const bits = [[7, 6, 5, 4], [5, 4, 6, 7], [4, 5, 7, 6]][turn].concat([0, 1, 3, 2]);
  const keys = held.filter((k) => k < 8).reduce((v, k) => v | (1 << bits[k]), 0);
  return Uint8Array.from([
    0x42, ...lynxBoot(), ...word(file.length), ...file, 0x52, ...new Uint8Array(65536), 0x4b, keys, held.includes(8) ? 1 : 0,
    0x55, ...word(run.seconds * 1e6), 0x72, 0x56,
  ]);
}

// Handy takes a program's file for one that it starts itself; with a header it is a cartridge.
function handyFile(file: Uint8Array): Uint8Array {
  if (file[0] === 0x4c) return file;
  const whole = new Uint8Array(64 + 65536).fill(0xff);
  whole.set(cartridge(new Uint8Array(0), { first: 256 }).subarray(0, 64));
  whole.set(file, 64);
  return whole;
}

// The RAM and the picture of UGM's console at the end of a run.
export function saw(s: Session, run: ConsoleRun): Uint8Array {
  const file = run.file();
  s.load('boot', lynxBoot());
  s.load('cartridge', file);
  s.setInput('keys', BigInt(run.keys ?? 0));
  s.run(run.seconds * 16e6);
  const cells = (name: string): Uint32Array => {
    const slot = s.machine.memSlot(name);
    const out = new Uint32Array(s.design.mems[slot].size);
    s.machine.copyMemory(slot, out);
    return out;
  };
  const [columns, rows] = file[0] === 0x4c && file[58] !== 0 ? [102, 160] : [160, 102];
  const picture = cells('board.chip.picture');
  const shown = range(rows).flatMap((y) => [...picture.subarray(160 * y, 160 * y + columns)]);
  return Uint8Array.from([...cells('board.ram'), ...shown.flatMap((c) => [c >> 16, (c >> 8) & 0xff, c & 0xff])]);
}

export const lynxHandy: Check = {
  id: 'lynx-handy',
  machine: 'lynx',
  async run(env: CheckEnv): Promise<CheckResult> {
    const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'lynx');
    const items = CONSOLE_RUNS.map((run, k): ItemResult => {
      const ok = sha256(saw(new Session(design, wasm), run)) === HANDY_CONSOLE_SAW[k];
      return { id: run.name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['the RAM or the picture is not the one in Handy'] };
    });
    return { check: 'lynx-handy', unit: 'run', items };
  },
};
