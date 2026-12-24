// UGM's own program for the RCA Studio II (machines/studio2) in place of the console's ROM, UGM's own cartridge, and the
// check that the machine shows what they mean and sounds as they mean.
//
// The program tries, as it starts, whether the picture and its interrupts stop and begin when told, and whether the memory
// is there again where it should be and the ROM keeps what it holds. Then it shows UGM's name, "OK" or "NO", the two
// keypads, whose keys fill while they are held, with a tone, and two lamps: whether a cartridge is there at 0400, and
// whether it has a block at 0A00 too.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { assembleCDP1802 } from './cdp1802-asm.ts';

export const STUDIO2_FILES = ['machines/studio2/studio2.ugm', 'machines/cdp1802/cdp1802.ugm', 'machines/cdp1861/cdp1861.ugm'];
const FRAME = 262 * 14;
const [WIDTH, HEIGHT] = [64, 128];

// The picture in memory: 32 rows of 64 pixels, of which the screen shows each four times.
const ROWS = [
  '................................................................',
  '..#..#..##..#..#................................................',
  '..#..#.#....####................................................',
  '..#..#.#.##.####................................................',
  '..#..#.#..#.#..#................................................',
  '...##...##..#..#................................................',
];
const OK = ['.####...#..#....', '.#..#...#.#.....', '.#..#...##......', '.#..#...#.#.....', '.####...#..#....'];
const NO = ['.#..#...####....', '.##.#...#..#....', '.#.##...#..#....', '.#..#...#..#....', '.#..#...####....'];
const [OK_AT, LAMPS] = [{ column: 3, row: 8 }, [{ column: 3, row: 18 }, { column: 4, row: 18 }]];
// The keys, as on a keypad: byte column and row of their upper edge.
const place = (key: number, right: boolean): { column: number; row: number } => ({
  column: (right ? 5 : 0) + (key === 0 ? 1 : (key - 1) % 3), row: 8 + 6 * (key === 0 ? 3 : Math.floor((key - 1) / 3)) });
const [EDGE, EMPTY] = [0x7e, 0x42];
const bits = (text: string): number[] => Array.from({ length: text.length / 8 }, (_, k) => parseInt(text.slice(8 * k, 8 * k + 8).replace(/\./g, '0').replace(/#/g, '1'), 2));

function memory(state: { left?: number; right?: number; blocks?: boolean[] }): number[] {
  const out = new Array<number>(256).fill(0);
  ROWS.forEach((row, y) => bits(row).forEach((v, k) => { out[8 * y + k] = v; }));
  OK.forEach((row, y) => bits(row).forEach((v, k) => { out[8 * (OK_AT.row + y) + OK_AT.column + k] = v; }));
  const box = ({ column, row }: { column: number; row: number }, full: boolean): void => {
    [EDGE, full ? EDGE : EMPTY, full ? EDGE : EMPTY, EDGE].forEach((v, y) => { out[8 * (row + y) + column] = v; });
  };
  for (let key = 0; key < 10; key++) {
    box(place(key, false), state.left === key);
    box(place(key, true), state.right === key);
  }
  LAMPS.forEach((lamp, k) => box(lamp, state.blocks?.[k] === true));
  return out;
}
const [OWN, CARTRIDGE, FURTHER] = [0x42, 0xc3, 0x5a]; // at 0400: of the program itself, of the cartridge; and at 0A00
const at = ({ column, row }: { column: number; row: number }): number => 0x0900 + 8 * row + column;
const list = (v: number[]): string => `DEFB ${v.join(',')}`;

// R0 the devices' address, R1 the interrupt's program, R2 the stack, R3 the program, R4 an address in the picture, R5 one
// in the tables, R6 one in the memory, R7 whether a key is held, R8 a count, R9 the pictures since, R10 the trials' result.
const PROGRAM = `
        LBR start
; The interrupt: in the 29 cycles before the first bytes, the picture's address; then 3 instructions between two lines.
leave:  INC 9
        LDXA
        RET
picture: NOP
        DEC 2
        SAV
        DEC 2
        STR 2
        LDI 0x09
        PHI 0
        LDI 0x00
        PLO 0
        SEX 2
        SEX 2
four:   GLO 0
        SEX 2
        SEX 2
        DEC 0
        PLO 0
        SEX 2
        DEC 0
        PLO 0
        SEX 2
        DEC 0
        PLO 0
        BN1 four
        BR leave

start:  LDI high(picture)
        PHI 1
        LDI low(picture)
        PLO 1
        LDI 0x08
        PHI 2
        PHI 6
        LDI 0xFF
        PLO 2
        LDI 0x10
        PLO 6
        LDI high(main)
        PHI 3
        LDI low(main)
        PLO 3
        SEP 3

        ORG 0x0100
main:   LDI 0
        PLO 10
        SEX 6
; The picture is off: no interrupt in two pictures' time. Then it is on,
; and as the interrupts take half of each picture's time, there are 4 or 5 while the same loop runs.
        LDI 0
        PLO 9
        LDI 6
        PHI 8
still:  DEC 8
        GHI 8
        BNZ still
        GLO 9
        BNZ bad
        INP 1
        LDI 6
        PHI 8
runs:   DEC 8
        GHI 8
        BNZ runs
        OUT 1
        DEC 6
        GLO 9
        SMI 4
        BNF bad
        SMI 2
        BDF bad
        LDI 0
        PLO 9
        LDI 6
        PHI 8
off:    DEC 8
        GHI 8
        BNZ off
        GLO 9
        BNZ bad
; The memory is there again at 0C00 and 1000, and what is stored in the ROM is lost.
        LDI 0x55
        STR 6
        LDI 0x0C
        PHI 6
        LDX
        XRI 0x55
        BNZ bad
        LDI 0x10
        PHI 6
        LDI 0xAA
        STR 6
        LDI 0x08
        PHI 6
        LDX
        XRI 0xAA
        BNZ bad
        LDI low(kept)
        PLO 6
        LDI high(kept)
        PHI 6
        LDI 0x99
        STR 6
        LDX
        XRI 0x66
        BNZ bad
        BR draw
bad:    LDI 1
        PLO 10
        BR draw
kept:   DEFB 0x66
draw:   LBR paint

        ORG 0x0200
paint:  LDI high(image)
        PHI 5
        LDI 0x09
        PHI 4
        LDI 0
        PLO 4
        PLO 5
copy:   LDA 5
        STR 4
        INC 4
        GLO 4
        BNZ copy
        LDI 0x09
        PHI 4
        GLO 10
        BZ fine
        LDI high(no)
        PHI 5
        LDI low(no)
        PLO 5
        LDI low(${at(OK_AT)})
        PLO 4
        LDI 5
        PLO 8
write:  LDA 5
        STR 4
        INC 4
        LDA 5
        STR 4
        GLO 4
        ADI 7
        PLO 4
        DEC 8
        GLO 8
        BNZ write
; Whether the bytes at 0400 and 0A00 are the cartridge's.
fine:   LDI 0x04
        PHI 5
        LDI 0
        PLO 5
        LDN 5
        XRI ${CARTRIDGE}
        BNZ first
        LDI low(${at(LAMPS[0]) + 8})
        PLO 4
        LDI ${EDGE}
        STR 4
        LDI low(${at(LAMPS[0]) + 16})
        PLO 4
        LDI ${EDGE}
        STR 4
first:  LDI 0x0A
        PHI 5
        LDN 5
        XRI ${FURTHER}
        BNZ second
        LDI low(${at(LAMPS[1]) + 8})
        PLO 4
        LDI ${EDGE}
        STR 4
        LDI low(${at(LAMPS[1]) + 16})
        PLO 4
        LDI ${EDGE}
        STR 4
second: LDI 0x08
        PHI 6
        LDI 0x10
        PLO 6
        SEX 6
        INP 1
        LBR keys

        ORG 0x0300
; Once a picture, all ten keys of both keypads.
keys:   LDI high(places)
        PHI 5
loop:   IDL
        LDI 0
        PLO 7
        STR 6
        LDI low(places)
        PLO 5
key:    OUT 2
        DEC 6
        LDA 5
        PLO 4
        LDI ${EMPTY}
        BN3 left
        LDI 1
        PLO 7
        LDI ${EDGE}
left:   STR 4
        PHI 8
        GLO 4
        ADI 8
        PLO 4
        GHI 8
        STR 4
        GLO 4
        SMI 3
        PLO 4
        LDI ${EMPTY}
        BN4 right
        LDI 1
        PLO 7
        LDI ${EDGE}
right:  STR 4
        PHI 8
        GLO 4
        ADI 8
        PLO 4
        GHI 8
        STR 4
        LDX
        ADI 1
        STR 6
        XRI 10
        BNZ key
        GLO 7
        BZ quiet
        SEQ
        BR loop
quiet:  REQ
        BR loop
places: ${list(Array.from({ length: 10 }, (_, key) => (at(place(key, false)) + 8) & 255))}
no:     ${list(NO.flatMap(bits))}
        ORG 0x0400
        DEFB ${OWN}
        ORG 0x0500
image:  ${list(memory({}))}
`;

export function studio2Program(): Uint8Array {
  return assembleCDP1802(PROGRAM, 2048).memory;
}
// A file with a table: blocks for 0400 and 0A00, which are not in the order of their addresses.
export function studio2Cartridge(): Uint8Array {
  const out = new Uint8Array(0x300).fill(0xff);
  out.fill(0, 0, 0x100);
  out.set([0x52, 0x43, 0x41, 0x32, 3]);
  out.set([0x0a, 0x04], 64);
  out[0x100] = FURTHER;
  out[0x200] = CARTRIDGE;
  return out;
}

export const studio2TestCard: Check = {
  id: 'studio2-test-card',
  machine: 'studio2',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = await Promise.all(STUDIO2_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const items: ItemResult[] = [];
    const judge = (id: string, failures: string[]): void => { items.push({ id, passed: failures.length === 0 ? 1 : 0, total: 1, failures: failures.slice(0, 3) }); };
    const design = elaborate(files, 'studio2');
    const began = (cartridge: Uint8Array | null): Session => {
      const s = new Session(design, wasm);
      s.load('bios', studio2Program());
      if (cartridge) s.load('cartridge', cartridge);
      s.run(FRAME * 14);
      return s;
    };
    const differ = (s: Session, state: Parameters<typeof memory>[0]): string[] => {
      const { rgba } = s.run(FRAME * 2).frames.at(-1)!;
      const meant = memory(state);
      const out: string[] = [];
      for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) {
        const lit = (meant[8 * (y >> 2) + (x >> 3)] >> (7 - (x & 7))) & 1;
        if ((rgba[4 * (y * WIDTH + x)] ? 1 : 0) !== lit) out.push(`(${x}, ${y}) is ${lit ? 'dark' : 'lit'}`);
      }
      return out;
    };
    const tone = (s: Session): number => {
      const samples = Array.from(s.run(FRAME * 12).audio[0].channels[0], Number);
      return samples.filter((v, k) => k > 0 && samples[k - 1] === 0 && v !== 0).length / ((FRAME * 12) / 220000);
    };
    const s = began(null);
    judge('the picture, with OK when all the program\'s trials hold', differ(s, {}));
    judge('silence', tone(s) === 0 ? [] : ['it sounds']);
    for (const side of ['left', 'right'] as const) {
      const wrong: string[] = [];
      for (const [bit, key] of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 2, 8, 4, 6].entries()) {
        s.setInput(`${side}_keys`, 1n << BigInt(bit));
        s.run(FRAME * 2);
        wrong.push(...differ(s, { [side]: key }).map((d) => `${key}: ${d}`));
        const heard = tone(s);
        if (Math.abs(heard - 300) > 8) wrong.push(`${key}: a tone of ${heard} Hz`);
        s.setInput(`${side}_keys`, 0n);
        s.run(FRAME * 2);
      }
      judge(`the keys of the ${side} keypad, each with the tone, and the pad's directions`, wrong);
    }
    s.setInput('clear', 1n);
    const dark = s.run(FRAME * 3).frames.at(-1)!.rgba.some((v, k) => k % 4 !== 3 && v !== 0) ? ['the picture stays'] : [];
    s.setInput('clear', 0n);
    s.run(FRAME * 14);
    judge('Clear, and the picture again', [...dark, ...differ(s, {})]);
    judge('a cartridge with a table of its blocks', differ(began(studio2Cartridge()), { blocks: [true, true] }));
    judge('a cartridge without one', differ(began(Uint8Array.of(CARTRIDGE)), { blocks: [true, false] }));
    return { check: this.id, unit: 'part', items };
  },
};
