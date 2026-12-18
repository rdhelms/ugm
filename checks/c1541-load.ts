// UGM's test disk for the Commodore 64 with its 1541 (machines/c64, root c64_1541): a D64 image (checks/d64.ts) that
// holds one program of UGM's own, under UGM's licence, made here: "UGM TEST", 22 blocks, which fill track 1 (21
// sectors) and go on to track 2, so that loading it steps the head. The program is BASIC's line 10 SYS 2061 followed
// by machine code and data: the code adds up the data's bytes (as a 16-bit sum), prints "UGM'S TEST DISK" and "LOADED
// AND CHECKED" or "LOADED WITH ERRORS", sets the border green or red, and writes $00 (the sum is the one it holds) or
// $FF (it is not) to $D7FF.
//
// The check runs the disk on the WebAssembly tier (src/wasm.ts) with Open ROMs' KERNAL, BASIC and character set (as
// checks/c64-lorenz.ts fetches them) and UGM's DOS for the drive (checks/c1541-dos.ts), as the setup "UGM's test disk"
// runs it, from power-on: after 3,000,000 cycles of the drive it types each item's command and then RUN, and the item
// passes when the program writes $00 to $D7FF within LIMIT cycles. The items: LOAD"*",8,1 (the first file, to the
// address that it starts with) and LOAD"UGM TEST",8 (the file of that name, to BASIC's start).

import { assemble, image } from '../test/asm6502.ts';
import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import { C64_FILES } from './c64-test-card.ts';
import { ugmDos } from './c1541-dos.ts';
import { d64 } from './d64.ts';
import { unitsOfRun } from './singlestep.ts';

const OPEN_ROMS = 'ad178dbe4d48cd6a317737a8e0e7e662f7e33d32';
const ROMS: [string, string, string][] = [
  ['kernal', 'kernal_generic.rom', '88e86ed3d0c710edab8f90ad146faa8de1ead11f43494b176c7b54724ca721c6'],
  ['basic', 'basic_generic.rom', '54a1464b4b27c9dc61bbd62a818fdd12ec99af9089111005a5add0ad0e6bd5ec'],
  ['chargen', 'chargen_openroms.rom', '5e3451466841b93df7e01e4b635b07b8d8633351bae483b1961d96b3131186e7'],
];
const BLOCKS = 22;
const LIMIT = 60000000;
const COMMANDS = ['LOAD"*",8,1', 'LOAD"UGM TEST",8'];

const text = (s: string): string => [...s].map((c) => c.charCodeAt(0)).join(', ');

// The program file: its load address ($0801) and then its bytes.
export function testProgram(): Uint8Array {
  const source = (data: number[], sum: number): string => `
PTR = $FB
SUM = $FD
RESULT = $02
EXPECT = ${sum}
.org $07FF
.word $0801
.word basic_end
.word 10
.byte $9E, ${text('2061')}, 0
basic_end: .word 0
start: LDA #0
 STA SUM
 STA SUM+1
 LDA #<data
 STA PTR
 LDA #>data
 STA PTR+1
 LDY #0
add: LDA (PTR),Y
 CLC
 ADC SUM
 STA SUM
 LDA SUM+1
 ADC #0
 STA SUM+1
 INC PTR
 BNE next
 INC PTR+1
next: LDA PTR
 CMP #<data_end
 BNE add
 LDA PTR+1
 CMP #>data_end
 BNE add
 LDX #$FF
 LDA SUM
 CMP #<EXPECT
 BNE judged
 LDA SUM+1
 CMP #>EXPECT
 BNE judged
 LDX #0
judged: STX RESULT
 LDY #0
title: LDA said,Y
 BEQ titled
 JSR $FFD2
 INY
 BNE title
titled: LDY #0
 LDA RESULT
 BNE bad
good: LDA ok,Y
 BEQ shown
 JSR $FFD2
 INY
 BNE good
bad: LDA failed,Y
 BEQ shown
 JSR $FFD2
 INY
 BNE bad
shown: LDA RESULT
 BNE red
 LDA #5
 STA $D020
 JMP done
red: LDA #2
 STA $D020
done: LDA RESULT
 STA $D7FF
 RTS
said: .byte 13, ${text("UGM'S TEST DISK")}, 13, 0
ok: .byte ${text('LOADED AND CHECKED')}, 13, 0
failed: .byte ${text('LOADED WITH ERRORS')}, 13, 0
data: .byte ${data.join(', ')}
data_end:
`;
  // The code's length does not depend on the data's bytes or their sum: assemble once to measure it.
  const code = assemble(source([0], 0)).labels.get('data')! - 0x07ff;
  const length = BLOCKS * 254 - code;
  const data = Array.from({ length }, (_, i) => (i * 37 + (i >> 8) * 11 + 5) & 0xff);
  const sum = data.reduce((a, b) => a + b, 0) & 0xffff;
  const a = assemble(source(data, sum));
  const end = a.labels.get('data_end')!;
  return image(a, 0x07ff, end);
}

export function testDisk(): Uint8Array {
  return d64('UGM TEST DISK', 'UG', [{ name: 'UGM TEST', bytes: testProgram() }]);
}

async function pinned(env: CheckEnv, url: string, hash: string): Promise<Uint8Array> {
  const bytes = await env.fetch(url);
  if (sha256(bytes) !== hash) throw new Error(`${url} is not the file pinned (SHA-256 ${hash})`);
  return bytes;
}

async function runItems(env: CheckEnv, units?: readonly string[]): Promise<ItemResult[]> {
  const design = elaborate(await Promise.all(C64_FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'c64_1541(CART = 0)');
  const roms = await Promise.all(ROMS.map(([, file, hash]) => pinned(env, `https://raw.githubusercontent.com/MEGA65/open-roms/${OPEN_ROMS}/bin/${file}`, hash)));
  const items: ItemResult[] = [];
  for (const command of unitsOfRun(COMMANDS, units)) {
    const s = new Session(design, wasm);
    ROMS.forEach(([storage], k) => s.load(storage, roms[k]));
    s.load('dos', ugmDos());
    s.load('disk', testDisk());
    const m = s.machine;
    const ram = m.memSlot('board.ram');
    const peek = (a: number): number => Number(m.memValue(ram, a));
    const poke = (a: number, v: number): void => m.setMemValue(ram, a, BigInt(v));
    s.run(3000000);
    let ran = 3000000;
    // Types the text through the KERNAL's keyboard buffer, which holds 10 keys, 8 at a time.
    const type = (keys: string): void => {
      const codes = [...keys].map((c) => c.charCodeAt(0));
      for (let i = 0; i < codes.length; i += 8) {
        while (peek(0xc6) !== 0 && ran < LIMIT) ran += m.run(10000, [], () => false);
        codes.slice(i, i + 8).forEach((v, j) => poke(0x277 + j, v));
        poke(0xc6, Math.min(8, codes.length - i));
      }
    };
    type(`${command}\rRUN\r`);
    const [access, rw, addr, dout] = [m.signalSlot('board.sid.access'), m.signalSlot('board.cpu.rw'), m.signalSlot('board.cpu.addr'), m.signalSlot('board.cpu.dout')];
    let code = null as number | null;
    while (code === null && ran < LIMIT) {
      ran += m.run(Math.min(1000000, LIMIT - ran), [access], () => {
        if (m.signalNumber(rw) === 0 && m.signalNumber(addr) === 0xd7ff) code = m.signalNumber(dout);
        return code !== null;
      });
    }
    const failures = code === 0 ? [] : [code === null ? `the program wrote nothing to $D7FF in ${LIMIT} cycles` : `the program wrote $${code.toString(16).toUpperCase()} to $D7FF`];
    items.push({ id: command, passed: failures.length === 0 ? 1 : 0, total: 1, failures });
  }
  return items;
}

export const c1541Load: Check = {
  id: 'c1541-load',
  machine: 'c1541',
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    return { check: this.id, unit: 'command', items: await runItems(env, units) };
  },
};
