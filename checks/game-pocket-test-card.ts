// UGM's own program for the Epoch Game Pocket Computer (machines/game-pocket) in place of the ROM inside its processor,
// UGM's own cartridge, and the check that the machine shows what they mean and sounds as they mean.
//
// The program starts a cartridge that begins with 55. The cartridge tries whether the memory is there twice, whether its
// own ROM comes again after its 8 KiB, and whether the timer's interrupt ends the processor's HALT; only if so does it go
// on. It shows UGM's name and a lamp for each direction and button, which fills while that is held, with a tone.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { assembleUCOM87 } from './ucom87-asm.ts';

export const GAME_POCKET_FILES = ['machines/game-pocket/game_pocket.ugm', 'machines/ucom87/ucom87.ugm', 'machines/hd44102/hd44102.ugm'];
const FRAME = 25000;
const [WIDTH, HEIGHT] = [75, 64];
// The bits of the pad, and the lamps from left to right.
const HELD = ['up', 'left', 'Select', 'upper left', 'lower left', 'down', 'right', 'Start', 'upper right', 'lower right'];

const LETTERS: Record<string, string[]> = {
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'], G: ['.###.', '#...#', '#....', '#.###', '#...#', '#...#', '.###.'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'], T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'], S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'], A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'], D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'], ' ': [],
};
const LAMP = { page: 5, x: 3, step: 7 }; // 5 wide, in the lines 1 to 6 of 8
function drawing(held: number): boolean[][] {
  const rows = Array.from({ length: HEIGHT }, (_, y) => Array.from({ length: WIDTH }, (_, x) => x === 0 || y === 0 || x === WIDTH - 1 || y === HEIGHT - 1));
  const write = (text: string, x: number, y: number): void => {
    [...text].forEach((c, k) => LETTERS[c].forEach((row, dy) => [...row].forEach((v, dx) => { if (v === '#') rows[y + dy][x + 6 * k + dx] = true; })));
  };
  write('UGM', 29, 9);
  write('TEST CARD', 11, 22);
  for (let k = 0; k < HELD.length; k++) for (let y = 1; y < 7; y++) for (let x = 0; x < 5; x++) {
    if (k === held || x % 4 === 0 || y === 1 || y === 6) rows[8 * LAMP.page + y][LAMP.x + LAMP.step * k + x] = true;
  }
  return rows;
}
// 8 pages of 75 columns, the uppermost of a byte's 8 dots in bit 0.
const BYTES = ((): number[] => {
  const rows = drawing(-1);
  return Array.from({ length: 8 * WIDTH }, (_, k) => [0, 1, 2, 3, 4, 5, 6, 7].reduce((v, bit) => v + (rows[8 * Math.floor(k / WIDTH) + bit][k % WIDTH] ? 1 << bit : 0), 0));
})();
const toneOf = (k: number): number => 90 + 12 * k; // the timer's register

const FIRMWARE = `
        JMP begin
        .org 8
        JMP $4010            ; the timer's interrupt is the cartridge's
begin:  LXI SP,$FFF0
        LXI H,$4000
        LDAX H
        EQI A,$55
stop:   JR stop
        JMP $4001
`;
const CARTRIDGE = `
        .byte $55
        JMP start
        .org $4010
        INRW $80
        EI
        RETI
bad:    JR bad
start:  MVI A,0
        MOV MB,A
        LXI H,$C7FF
        LXI D,$CFFF
        MVI A,$A5
        STAX H
        LDAX D
        EQI A,$A5
        JMP bad
        MVI A,$3C
        STAX D
        LDAX H
        EQI A,$3C
        JMP bad
        LXI H,$6000
        LDAX H
        EQI A,$55
        JMP bad
; The processor halts until the timer's request, once.
        MVI A,0
        STAW $80
        MOV TMM,A
        MVI A,99
        MOV TM0,A
        MVI A,$FD
        MOV MK,A
        STM
        SKNIT FT
        NOP
        EI
        NOP
        MVI A,$07
        MOV SC,A
        DI
        LDAW $80
        EQI A,1
        JMP bad
; The picture goes to memory, where the lamps change it.
        LXI H,picture
        LXI D,$C100
        LXI B,${BYTES.length}
copy:   LDAX H+
        STAX D+
        DCX B
        MOV A,B
        ORA A,C
        EQI A,0
        JR copy
; The drivers: on, from the first page; the address counts up, but down in the first.
        MVI A,$38
        MOV PA,A
        MVI A,$39
        CALL put
        MVI A,$3E
        CALL put
        MVI A,$3B
        CALL put
        MVI A,$08
        MOV PA,A
        MVI A,$3A
        CALL put
        MVI A,$FF
        STAW $81
; Once a picture: the keys, each lamp with the number of the last that is lit in C, the tone, and the display.
loop:   MVI A,$80
        MOV PA,A
        MOV A,PC
        XRI A,$FF
        ANI A,$1F
        STAW $82
        MVI A,$40
        MOV PA,A
        MOV A,PC
        XRI A,$FF
        ANI A,$1F
        STAW $83
        LXI H,$C100+${LAMP.page * WIDTH + LAMP.x + 1}
        MVI B,0
        MVI C,10
        LDAW $82
        MOV D,A
lamp:   MVI E,$42
        MOV A,D
        CLC
        RAR
        MOV D,A
        SKNC
        JR lit
        JR go
lit:    MVI E,$7E
        MOV A,B
        MOV C,A
go:     MOV A,E
        STAX H+
        STAX H+
        STAX H+
        INX H
        INX H
        INX H
        INX H
        INR B
        MOV A,B
        NEI A,5
        JR second
        EQI A,10
        JR lamp
        JR sound
second: LDAW $83
        MOV D,A
        JRE lamp
sound:  MOV A,C
        MOV E,A
        LDAW $81
        EQA A,E
        JR change
        JR show
change: MOV A,E
        STAW $81
        EQI A,10
        JR tone
        MVI A,3
        MOV TMM,A
        JR show
tone:   MOV B,A
        MVI A,${toneOf(0) - 12}
add:    ADI A,12
        DCR B
        JR add
        MOV TM0,A
        MVI A,0
        MOV TMM,A
        STM
show:   LXI H,$C100
        MVI B,0
page:   MOV A,B
        ANI A,3
        CLC
        RAR
        RAR
        RAR
        MOV C,A
        MOV A,B
        LTI A,4
        JR lower
        MVI A,$08
        MOV PA,A
        MOV A,C
        ORI A,49
        JR first
lower:  MVI A,$10
        MOV PA,A
        MOV A,C
first:  CALL put
        ORI PA,4
        MVI A,49
        STAW $84
wide:   LDAX H+
        CALL put
        DCRW $84
        JR wide
        MVI A,$20
        MOV PA,A
        MOV A,B
        LTI A,4
        JR below
        MOV A,C
        JR third
below:  MOV A,C
        ORI A,25
third:  CALL put
        ORI PA,4
        MVI A,24
        STAW $84
narrow: LDAX H+
        CALL put
        DCRW $84
        JR narrow
        INR B
        MOV A,B
        EQI A,8
        JRE page
        JMP loop
; A to the drivers that port A chooses.
put:    MOV PB,A
        ORI PA,2
        ANI PA,$FD
        RET
picture: .byte ${BYTES.join(',')}
`;
export const gamePocketFirmware = (): Uint8Array => assembleUCOM87(FIRMWARE, 4096, 1);
export const gamePocketCartridge = (): Uint8Array => assembleUCOM87(CARTRIDGE, 8192, 1, 0x4000);

export const gamePocketTestCard: Check = {
  id: 'game-pocket-test-card',
  machine: 'game-pocket',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = await Promise.all(GAME_POCKET_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const design = elaborate(files, 'game_pocket');
    const items: ItemResult[] = [];
    const judge = (id: string, failures: string[]): void => { items.push({ id, passed: failures.length === 0 ? 1 : 0, total: 1, failures: failures.slice(0, 3) }); };
    const differ = (s: Session, rows: boolean[][]): string[] => {
      const { frames } = s.run(4 * FRAME);
      if (frames.length !== 4) return [`${frames.length} pictures in 4 of the display's times`];
      const { rgba } = frames[3];
      const light = Math.max(...rgba.filter((_, k) => k % 4 === 0));
      return rows.flatMap((row, y) => row.flatMap((dark, x) => (rgba[4 * (y * WIDTH + x)] < light === dark ? [] : [`dot ${x} of line ${y} is ${dark ? 'light' : 'dark'}`])));
    };
    const heard = (s: Session): { hertz: number; peak: number } => {
      const samples = Array.from(s.run(12 * FRAME).audio[0].channels[0], Number);
      const middle = 6400;
      const rises = samples.filter((v, k) => k > 0 && samples[k - 1] < middle && v >= middle).length;
      return { hertz: rises / 0.2, peak: Math.max(...samples) };
    };
    const s = new Session(design, wasm);
    s.load('firmware', gamePocketFirmware());
    s.load('cartridge', gamePocketCartridge());
    s.run(4 * FRAME);
    judge('the picture', differ(s, drawing(-1)));
    judge('silence', heard(s).peak === 0 ? [] : ['it sounds']);
    HELD.forEach((what, k) => {
      s.setInput('pad', 1n << BigInt(k));
      s.run(2 * FRAME);
      const wrong = differ(s, drawing(k));
      const { hertz } = heard(s);
      const meant = 1.5e6 / (16 * (toneOf(k) + 1));
      if (Math.abs(hertz - meant) > 6) wrong.push(`${hertz.toFixed(1)} Hz, not ${meant.toFixed(1)}`);
      judge(`${what}: its lamp, and its tone`, wrong);
    });
    s.setInput('pad', 0n);
    s.run(2 * FRAME);
    judge('all let go: the picture and silence again', [...differ(s, drawing(-1)), ...(heard(s).peak === 0 ? [] : ['it sounds'])]);
    const alone = new Session(design, wasm);
    alone.load('firmware', gamePocketFirmware());
    judge('no cartridge: an empty display', differ(alone, drawing(-1).map((row) => row.map(() => false))));
    return { check: this.id, unit: 'part', items };
  },
};
