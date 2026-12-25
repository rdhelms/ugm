// The Commodore MAX Machine (machines/max-machine, root max_machine), on the WebAssembly tier (src/wasm.ts) from power-on.
// - The two parts of the Commodore 64's test card (checks/c64-test-card.ts), as a .crt file: its Ultimax memory is the
//   MAX Machine's own, so the same card must draw the same picture and hold the same tone.
// - Further parts from a cartridge that this file assembles (test/asm6502.ts), under UGM's licence: the addresses that
//   keep what is written there, without the cartridge's RAM and with it; the one CIA at every address from $DC00 to
//   $DFFF; and each key, both joysticks and RESTORE, as the ports of that CIA and the NMI give them.
// What the board is comes from MAME's vic10.cpp (machines/max-machine/about.json). No original was compared.

import { assemble, image } from '../test/asm6502.ts';
import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { C64_FILES, crtFile, judgeCard, testCardFile } from './c64-test-card.ts';

// Results: $0200 on, whether each of PLACES kept two bytes; $0210 what $DF00 reads after writes of $DD02 and $DE00;
// $0220 on, port B with each column of the keyboard low; $0228 port A with no output; $0230 the count of NMIs.
const PLACES = [0x07ff, 0x0800, 0x0fff, 0x1000, 0x7fff, 0xa000, 0xcfff];
const keeps = (a: number, k: number): string => ` LDY #0
 LDA #$5A
 STA ${a}
 CMP ${a}
 BNE not${k}
 LDA #$A5
 STA ${a}
 CMP ${a}
 BNE not${k}
 INY
not${k}: STY ${0x200 + k}
`;
const BOARD = image(assemble(`.org $E000
start: SEI
 LDX #$FF
 TXS
 LDA #0
 STA $0230
${PLACES.map(keeps).join('')} LDA #$FF
 STA $DD02
 LDA #$3C
 STA $DE00
 LDA $DF00
 STA $0210
scan: LDA #$FF
 STA $DC02
 LDX #0
 LDA #$FE
column: STA $DC00
 TAY
 LDA $DC01
 STA $0220,X
 TYA
 SEC
 ROL A
 INX
 CPX #8
 BNE column
 LDA #0
 STA $DC02
 LDA $DC00
 STA $0228
 JMP scan
nmi: INC $0230
 RTI
.org $FFFA
.word nmi, start, start`), 0xe000, 0x10000, 0);

const SCAN = 1500; // more ticks than two scans of the keyboard take

export const maxMachineTestCard: Check = {
  id: 'max-machine-test-card',
  machine: 'max-machine',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = await Promise.all([...C64_FILES, 'machines/max-machine/max_machine.ugm'].map(async (file) => ({ file, text: await env.text(file) })));
    const card = new Session(elaborate(files, 'max_machine'), wasm);
    card.load('cartridge', testCardFile());
    const items: ItemResult[] = judgeCard(card, 1, '');
    const part = (id: string, wrong: string[]): void => {
      items.push({ id, passed: wrong.length === 0 ? 1 : 0, total: 1, failures: wrong.slice(0, 5) });
    };
    const start = (root: string) => {
      const m = wasm(elaborate(files, root));
      m.writeMemory(m.memSlot('board.cart.rom'), Uint32Array.from(crtFile(0, 1, 0, [[0xe000, BOARD]])));
      m.run(4000, [], () => false);
      return { m, at: (a: number): number => Number(m.memValue(m.memSlot('board.ram'), a)) };
    };
    for (const ram of [0, 1]) {
      const { at } = start(`max_machine(RAM = ${ram})`);
      part(`the addresses that keep a byte, ${ram === 1 ? 'with' : 'without'} the cartridge's RAM`, PLACES.flatMap((a, k) =>
        at(0x200 + k) === (a < 0x800 + 0x800 * ram ? 1 : 0) ? [] : [`$${a.toString(16)}: ${at(0x200 + k)}`]));
    }
    const { m, at } = start('max_machine');
    part('the one CIA at $DD00, $DE00 and $DF00', at(0x210) === 0x3c ? [] : [`$${at(0x210).toString(16)}, not $3c`]);
    const judge = (what: string, expected: number[]): string[] => {
      m.run(SCAN, [], () => false);
      const got = Array.from({ length: 9 }, (_, k) => at(0x220 + k));
      return got.join() === expected.join() ? [] : [`${what}: ${got.join()}, not ${expected.join()}`];
    };
    const none = new Array<number>(9).fill(255);
    const key = (k: number): string[] => {
      m.setInput('keys', 1n << BigInt(k));
      return judge(`key ${k}`, none.map((v, c) => (c === k >> 3 ? v & ~(1 << (k & 7)) : v)));
    };
    part('each of the 64 keys on its column and row', [...judge('no key', none), ...Array.from({ length: 64 }, (_, k) => key(k)).flat()]);
    m.setInput('keys', 0n);
    const stick = (k: number): string[] => {
      const [one, two] = k < 5 ? [1 << k, 0] : [0, 1 << (k - 5)];
      m.setInput('joy1', BigInt(one));
      m.setInput('joy2', BigInt(two));
      return judge(`joystick bit ${k}`, none.map((v, c) => (c < 8 ? v & ~one : v & ~two)));
    };
    part('each direction and the fire button of both joysticks', Array.from({ length: 10 }, (_, k) => stick(k)).flat());
    m.setInput('joy2', 0n);
    const before = at(0x230);
    m.setInput('restore', 1n);
    m.run(SCAN, [], () => false);
    part('RESTORE: one NMI', before === 0 && at(0x230) === 1 ? [] : [`${before} before it, ${at(0x230)} after`]);
    return { check: this.id, unit: 'part', items };
  },
};
