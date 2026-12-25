// UGM's own cartridge for the Milton Bradley Microvision (machines/microvision), a program for a TMS1100, and the check
// that the console shows and sounds what it means.
//
// The program drives the display a row at a time, about 50 times a second: UGM's name, a lamp for each of the 12
// buttons, whose two middle dots are dark while the button is held, and on the right edge a dot whose row says how long
// the knob's capacitor took. While a button is held, it sounds a tone. Between two pictures it blanks the display, reads
// the buttons and the knob, and writes the picture into the RAM again.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { assembleTMS1100 } from './tms1100-asm.ts';

export const MICROVISION_FILES = ['machines/microvision/microvision.ugm', 'machines/tms1000/tms1000.ugm'];

const NAME = ['#..#.####.#...#.', '#..#.#....##.##.', '#..#.#.##.#.#.#.', '#..#.#..#.#...#.', '####.####.#...#.'];
const LAMP_ROW = [7, 9, 11, 13]; // of the buttons 1 to 3, 4 to 6, 7 to 9 and 10 to 12
// The display's 16 rows, a 1 for each dark dot, the leftmost the highest bit.
function picture(held: number, place: number): number[] {
  const rows = Array.from({ length: 16 }, (_, y) => parseInt((NAME[y - 1] ?? '').replace(/#/g, '1').replace(/\./g, '0').padEnd(16, '0'), 2));
  for (let k = 0; k < 12; k++) rows[LAMP_ROW[Math.floor(k / 3)]] |= ((held >> k) & 1 ? 15 : 9) << (12 - 4 * (k % 3));
  if (place >= 0) rows[place] |= 1;
  return rows;
}

// RAM: the files 0 to 3 are the picture, four dots of each row in each, from the left. In file 4 are 0 to 2, the levels
// of K for R8 to R10; 3, the pin that the tone goes to, R1 or R5, which is not connected; and 4, the knob's place.
// Puts A in the display's next latch; every page that does it has this.
const send = (page: string): string => `send${page}: TDO
        TCY 7
        RSTR
        SETR
        RETN
`;
const row = (y: number): string => `
        page 0,${y}
row${y}:   LDX 4
        TCY 3
        TMY
        LDX 0
        ${y % 2 ? 'SETR' : 'RSTR'}
${[0, 1, 2, 3].map((k) => `        TCY ${k === y >> 2 ? 8 >> y % 4 : 0}\n        TYA\n        CALL send${y}`).join('\n')}
${[0, 1, 2, 3].map((k) => `        LDX ${k}\n        TCY ${y}\n        TMA\n        CALL send${y}`).join('\n')}
        TCY 6
        SETR
        RSTR
        ${y === 15 ? 'COMC\n        GO blank' : `GO row${y + 1}`}
${send(`${y}`)}`;
// The buttons that K8 to K1 are while R8 + c is up, each with its lamp.
const keys = (c: number): string => `
        page 1,${3 + c}
keys${c}:  TCY ${8 + c}
        LDX 0
        SETR
        TKA
        RSTR
        LDX 4
        TCY ${c}
        TAM
${[0, 1, 2, 3].map((bit) => `        LDX 4
        TCY ${c}
        TBIT1 ${bit}
        BR on${c}${bit}
off${c}${bit}: `).join('\n')}
        ${c === 2 ? 'GO knob' : `GO keys${c + 1}`}
${[0, 1, 2, 3].map((bit) => `on${c}${bit}:  LDX 4
        TCY 3
        TCMIY 1
        LDX ${2 - c}
        TCY ${LAMP_ROW[3 - bit]}
        TCMIY 15
        BR off${c}${bit}`).join('\n')}
`;
const file = (x: number): string => `        LDX ${x}\n        TCY 0\n${picture(0, -1).map((v) => `        TCMIY ${(v >> (12 - 4 * x)) & 15}`).join('\n')}`;
const SOURCE = `${Array.from({ length: 16 }, (_, y) => row(y)).join('')}
        page 1,0
blank:  LDX 0
${'        LDX 0\n'.repeat(10)}        CLA
${'        CALL sendZ\n'.repeat(8)}        TCY 6
        SETR
        RSTR
        TCY 1
        RSTR
        LDX 4
        TCY 3
        TCMIY 5
        GO paint
${send('Z')}
        page 1,1
paint:
${file(0)}
${file(1)}
        GO more
        page 1,2
more:
${file(2)}
${file(3)}
        GO keys0
${[0, 1, 2].map(keys).join('')}
; K8 rises 42 to 167 instructions after R2: A counts nines of them, to 15 if it does not rise.
        page 1,6
knob:   LDX 0
        TCY 2
        SETR
${'        LDX 0\n'.repeat(42)}        GO wait
        page 1,7
wait:   CLA
count:  KNEZ
        BR found
        AAC 1
        BR full
        LDX 0
        LDX 0
        LDX 0
        LDX 0
        BR count
full:   CLA
        AAC 15
found:  RSTR
        TAY
        LDX 3
        SBIT 0
        COMC
        GO row0
`;

export const microvisionTestCard = (): Uint8Array => assembleTMS1100(SOURCE);

type Lit = (x: number, y: number) => number; // a dot's red, 0 to 255

export const microvisionCard: Check = {
  id: 'microvision-test-card',
  machine: 'microvision',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = await Promise.all(MICROVISION_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const items: ItemResult[] = [];
    const judge = (id: string, wrong: string[]): void => { items.push({ id, passed: wrong.length === 0 ? 1 : 0, total: 1, failures: wrong.slice(0, 3) }); };
    const start = (root: string): Session => {
      const s = new Session(elaborate(files, root), wasm);
      s.load('cartridge', microvisionTestCard());
      return s;
    };
    // Half a second later: the dots, and how often the sounder's level rises in a second.
    const seen = (s: Session): { dot: Lit; rises: number } => {
      const { frames, audio } = s.run(41_667);
      const { rgba } = frames.at(-1)!;
      const levels = Array.from(audio[0].channels[0], Number);
      return { dot: (x, y) => rgba[4 * (128 * (8 * y + 3) + 8 * x + 3)], rises: 2 * levels.filter((v, k) => k > 0 && v > levels[k - 1]).length };
    };
    const differ = (dot: Lit, rows: number[]): string[] => rows.flatMap((bits, y) => Array.from({ length: 16 }, (_, x) => x).flatMap((x) => {
      const [is, meant] = [dot(x, y), (bits >> (15 - x)) & 1 ? 0x24 : 0xb7];
      return Math.abs(is - meant) < 2 ? [] : [`the dot ${x} of row ${y} has red ${is}, not ${meant}`];
    }));
    // The knob's circuit takes 500 microseconds and 1,500 more over the knob's 128 places, and the processor makes an
    // instruction in 12; the program looks at K8 for the first time 45 instructions after R2 rises, then every 9.
    const placeOf = (knob: number): number => Math.floor(((500 + (knob * 1500) / 127) / 12 - 45) / 9) + 1;

    const s = start('microvision(PLA = 1)');
    let now = seen(s);
    judge('the picture', differ(now.dot, picture(0, placeOf(0))));
    judge('silence', now.rises === 0 ? [] : ['it sounds']);
    for (let k = 0; k < 12; k++) {
      s.setInput('pad', 1n << BigInt(k));
      now = seen(s);
      judge(`button ${k + 1}: its lamp and the tone`, [...differ(now.dot, picture(1 << k, placeOf(0))), ...(now.rises > 300 && now.rises < 500 ? [] : [`the level rises ${now.rises} times a second`])]);
    }
    s.setInput('pad', 0xfffn);
    now = seen(s);
    judge('all buttons', differ(now.dot, picture(0xfff, placeOf(0))));
    s.setInput('pad', 0n);
    seen(s);
    for (const knob of [40, 80, 127]) {
      s.setInput('knob', BigInt(knob));
      now = seen(s);
      judge(`the knob at ${knob}`, [...differ(now.dot, picture(0, placeOf(knob))), ...(now.rises === 0 ? [] : ['it sounds'])]);
    }

    // The other table for the pins O turns each four rows and each four columns around.
    now = seen(start('microvision(PLA = 0)'));
    const turned = (v: number): number => Array.from({ length: 16 }, (_, k) => ((v >> k) & 1) << (k ^ 3)).reduce((a, b) => a | b, 0);
    const usual = picture(0, placeOf(0));
    judge('the other table for O', differ(now.dot, usual.map((_, y) => turned(usual[y ^ 3]))));

    // A cartridge whose window leaves only the buttons 3, 5 and 10 free, without the knob's circuit.
    const less = start('microvision(PLA = 1, KNOB = 0, BUTTONS = 0x148)');
    less.setInput('pad', 0xfffn);
    judge('a cartridge with three buttons and no knob', differ(seen(less).dot, picture(0b10_0001_0100, 15)));
    return { check: this.id, unit: 'part', items };
  },
};
