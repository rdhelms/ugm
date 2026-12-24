// UGM's disc for the Neo Geo CD, which Play serves, under UGM's licence; UGM's own start-up ROM (checks/neo-geo-cd-start-rom.ts) starts it.
//
// Track 1 holds the program and what it uses, as files that IPL.TXT names; track 2 is music that repeats. A picture of
// sprites shrinks and grows while its colours go round. A rings a bell, a sampled sound that the Z80's program plays; B pauses the
// music and lets it go on; C reads the other of two pictures from the disc, after which the music begins again. As many balls
// lie below as the program has been started, up to 8, which the memory card keeps.

import { abs, d, imm, ind, post, type Asm68k } from './asm68k.ts';
import { dataAndMusic, discImage, filesystem, rung, tune, type Disc } from './compact-discs.ts';
import { header, LSPC, PALETTES, program, spriteTile, swapped, WATCHDOG } from './neo-geo-cartridge.ts';
import { CD_CALL, DISC_VECTORS, neoGeoCdStartRom } from './neo-geo-cd-start-rom.ts';
import { BIOS, CALL } from './neo-geo-start-rom.ts';
import { coded, colour, FIXED, written } from './neo-geo-test-card.ts';
import { assembleZ80 } from './z80asm.ts';

const list = <T>(n: number, f: (k: number) => T): T[] => Array.from({ length: n }, (_, k) => f(k));
const letters = (text: string): number[] => [...text].map((c) => c.charCodeAt(0));

// ----- the pictures -----

const [ACROSS, DOWN] = [16, 12]; // in tiles
const COLOURS = 12; // that go round: 1 to 12; 13 to 15 stay
const FIRST = 0x40; // the picture's first tile, and the ball's before it
const BALL = 0x3f;

const round = (turns: number): number => 1 + ((Math.floor(turns * COLOURS) % COLOURS) + COLOURS) % COLOURS;
const PICTURES: ((x: number, y: number) => number)[] = [
  // Rings that wind, on a chequered ground.
  (x, y) => {
    const [r, turn] = [Math.hypot(x, y), Math.atan2(y, x) / (2 * Math.PI)];
    if (r > 92 || r < 10) return ((x + 256) >> 4) + ((y + 256) >> 4) & 1 ? 14 : 15;
    return r > 88 || r < 14 ? 13 : round(3 * turn + r / 40);
  },
  // Squares, each inside the next, with a cross over them.
  (x, y) => {
    const far = Math.max(Math.abs(x), Math.abs(y));
    if (Math.abs(Math.abs(x) - Math.abs(y)) < 3) return 13;
    return far % 16 < 2 ? 15 : round(far / 96 + (Math.abs(x) > Math.abs(y) ? 0.5 : 0));
  },
];
// Column by column.
const picture = (dot: (x: number, y: number) => number): number[] => list(ACROSS * DOWN, (k) => {
  const [left, top] = [Math.floor(k / DOWN) * 16 - 8 * ACROSS + 0.5, (k % DOWN) * 16 - 8 * DOWN + 0.5];
  return spriteTile(list(16, (y) => list(16, (x) => dot(left + x, top + y))));
}).flat();
const ball = (): number[] => spriteTile(list(16, (y) => list(16, (x) => {
  const r = Math.hypot(x - 7.5, y - 7.5);
  return r > 7.5 ? 0 : 1 + Math.min(6, Math.floor(Math.hypot(x - 5, y - 5) / 1.6));
})));
// The bytes of tiles as a file for the sprites' RAM has them: each word's bits 7..0 are the first of two bytes that lie 2 apart.
export const spriteFile = (tiles: number[]): Uint8Array => Uint8Array.from(tiles, (_, i) => tiles[(i & ~3) + [2, 0, 3, 1][i & 3]]);

const hue = (k: number): number => { const part = (third: number): number => Math.round(15.5 + 15.5 * Math.cos(2 * Math.PI * (k / COLOURS - third / 3))); return colour(part(0), part(1), part(2)); };

// ----- the sounds -----

const SAMPLES = 0x8000; // where the bell lies in the second half of the sampled sound's RAM
const BELL = 0x4000; // its bytes
const bell = (): Uint8Array => coded('a', 2 * BELL, ((wave) => (n: number): number => 1800 * wave[n])(rung(2 * BELL, 18519)));

// The 68000's command 4 has the disc's track 2 played again and again, which the start-up ROM reads at FEF8, and 5 rings the bell, whose
// place BELL.PAT writes at `bell`.
const ym = (r: number): string => ` ld d,${r}\n call part2\n`;
const PLACE = 0x100;
const SOUND = ` org 0
 di
 im 1
 ld sp,0xfffc
 jr main
 defs 0x38-$
 reti
 defs 0x66-$
 push af
 in a,(0)
 ld (0xf800),a
 out (0x0c),a
 pop af
 retn
main: xor a
 ld (0xf800),a
 out (8),a
wait: ld a,(0xf800)
 cp 4
 jr z,track
 cp 5
 jr nz,wait
 ld a,0x81
 ld e,a
${ym(0)} ld e,0x3f
${ym(1)} ld e,0xdf
${ym(8)} ld hl,bell
 ld e,(hl)
${ym(0x10)} inc hl
 ld e,(hl)
${ym(0x18)} inc hl
 ld e,(hl)
${ym(0x20)} inc hl
 ld e,(hl)
${ym(0x28)} ld e,1
${ym(0)} jr main
track: ld hl,0x0200
 ld (0xfef8),hl
 jr main
part2: ld a,d
 out (6),a
 call rest
 ld a,e
 out (7),a
rest: ld b,12
rest_1: djnz rest_1
 ret
 defs ${PLACE}-$
bell: defw 0
 defw 0
`;

// ----- the program -----

const [CHANGE, SIZE, ROUND, HELD, SHOWN, PAUSED, COUNT] = [0x100000, 0x100002, 0x100004, 0x100006, 0x100008, 0x10000a, 0x10000c]; // words, the last one 64 bytes
const TEXT = 'A RINGS   B MUSIC   C CHANGES';
const VIEWS = 128;
const BALLS = ACROSS + 1; // the first sprite of them

function code(a: Asm68k): void {
  const put = (at: number, v: number): void => { a.move('w', imm(v), abs(at)); };
  const card = (command: number): void => {
    a.move('b', imm(command), abs(BIOS.CARD_COMMAND)).move('l', imm(COUNT), abs(BIOS.CARD_START)).move('w', imm(64), abs(BIOS.CARD_SIZE)).move('w', imm(0x0cd0), abs(BIOS.CARD_FCB));
    a.clr('b', abs(BIOS.CARD_SUB)).jsr(abs(CALL.CARD));
  };
  a.label('start').tst('b', abs(BIOS.USER_REQUEST)).b('ne', 'run').jmp(abs(CALL.SYSTEM_RETURN));
  a.label('run').move('b', imm(2), abs(BIOS.USER_MODE)).jsr(abs(CALL.FIX_CLEAR)).jsr(abs(CALL.LSP_1ST));
  // How often has it been started? A card that is not formatted is.
  a.clr('w', abs(COUNT));
  card(2);
  a.cmpi('b', 0x81, abs(BIOS.CARD_ANSWER)).b('ne', 'formatted');
  card(0);
  a.label('formatted').move('w', abs(COUNT), d(0)).cmpi('w', 8, d(0)).b('cc', 'counted').addq('w', 1, d(0)).label('counted').move('w', d(0), abs(COUNT));
  card(3);
  put(PALETTES + 2, 0x7fff);
  put(PALETTES + 4, 0x0000);
  a.lea(abs('fixed_colours'), 0).lea(abs(PALETTES + 16 * 32), 1).moveq(31, 7).label('palette').move('w', post(0), post(1)).db('f', 7, 'palette');
  // The picture: a sprite for each column, each following the one before.
  put(LSPC, 64);
  put(LSPC + 4, 1);
  a.lea(abs('tiles'), 0).move('w', imm(64 * ACROSS - 1), d(7)).label('tile').move('w', post(0), abs(LSPC + 2)).db('f', 7, 'tile');
  for (let k = 0; k < 8; k++) {
    put(LSPC, 64 * (BALLS + k));
    put(LSPC + 2, BALL);
    put(LSPC + 2, 0x1100);
  }
  put(LSPC, 0x8200 + BALLS);
  a.move('w', abs(COUNT), d(1)).subq('w', 1, d(1)).label('ball').move('w', imm(((496 - 192) << 7) | 1), abs(LSPC + 2)).db('f', 1, 'ball');
  put(LSPC, 0x8400 + BALLS);
  for (let k = 0; k < 8; k++) put(LSPC + 2, (94 + 17 * k) << 7);
  put(LSPC, 0x7000 + 32 * (20 - (TEXT.length >> 1)) + 28);
  put(LSPC + 4, 32);
  for (const tile of written(TEXT)) put(LSPC + 2, tile);
  for (const at of [CHANGE, ROUND, SHOWN, PAUSED, SIZE]) a.clr('w', abs(at));
  put(HELD, 0xff);
  a.move('b', imm(4), abs(0x320000));
  put(LSPC + 12, 7);
  a.moveToSr(imm(0x2000));

  a.label('goes').tst('w', abs(CHANGE)).b('eq', 'goes').clr('w', abs(CHANGE));
  a.eori('w', 1, abs(SHOWN)).lea(abs('first_file'), 0).tst('w', abs(SHOWN)).b('eq', 'reads_it').lea(abs('second_file'), 0);
  a.label('reads_it').jsr(abs(CD_CALL.LOADFILE)).clr('w', abs(PAUSED)).move('b', imm(4), abs(0x320000)).b('ra', 'goes');

  a.label('blank').tst('b', abs(BIOS.SYSTEM_MODE)).b('mi', 'frame').jmp(abs(CALL.SYSTEM_INT1));
  a.label('frame').push();
  put(LSPC + 12, 4);
  a.move('b', d(0), abs(WATCHDOG));
  // The picture's size, from a table: how much of it is drawn down and across, its line, and its column.
  a.move('w', abs(SIZE), d(0)).addq('w', 8, d(0)).andi('w', 8 * VIEWS - 1, d(0)).move('w', d(0), abs(SIZE)).andi('l', 0xffff, d(0)).lea(abs('views'), 0).adda(d(0), 0);
  put(LSPC + 4, 1);
  put(LSPC, 0x8001);
  a.move('w', post(0), d(0)).moveq(ACROSS - 1, 1).label('shrunk').move('w', d(0), abs(LSPC + 2)).db('f', 1, 'shrunk');
  put(LSPC, 0x8201);
  a.move('w', post(0), abs(LSPC + 2)).moveq(ACROSS - 2, 1).label('follows').move('w', imm(0x40), abs(LSPC + 2)).db('f', 1, 'follows');
  put(LSPC, 0x8401);
  a.move('w', post(0), abs(LSPC + 2));
  // The colours: one further every 4 frames.
  a.move('w', abs(ROUND), d(0)).addq('w', 1, d(0)).cmpi('w', 4 * COLOURS, d(0)).b('ne', 'round').moveq(0, 0);
  a.label('round').move('w', d(0), abs(ROUND)).lsr('w', 1, 0).andi('l', 0xfffe, d(0)).lea(abs('hues'), 0).adda(d(0), 0).lea(abs(PALETTES + 16 * 32 + 2), 1).moveq(COLOURS - 1, 1);
  a.label('hue').move('w', post(0), post(1)).db('f', 1, 'hue');
  a.jsr(abs(CALL.SYSTEM_IO));
  a.move('b', abs(BIOS.P1 + 3), d(3)).btst(4, d(3)).b('eq', 'no_a').move('b', imm(5), abs(0x320000));
  a.label('no_a').btst(5, d(3)).b('eq', 'no_b').eori('w', 0x100, abs(PAUSED)).move('w', imm(0x300), d(0)).sub('w', abs(PAUSED), 0).jsr(abs(CD_CALL.CDDACMD));
  a.label('no_b').btst(6, d(3)).b('eq', 'no_c').move('w', imm(1), abs(CHANGE));
  a.label('no_c').pop().rte();
  a.label('timer').move('w', imm(2), abs(LSPC + 12)).rte();
  a.label('player').label('demo_end').label('coin').rts();

  a.label('fixed_colours').dcw(0, ...list(COLOURS, hue), 0x7fff, 0x0112, 0x0223, 0, ...list(7, (k) => colour(31 - 3 * k, 31 - 3 * k, 31 - k)), ...list(8, () => 0));
  a.label('hues').dcw(...list(2 * COLOURS, (k) => hue(k % COLOURS)));
  a.label('tiles').dcw(...list(ACROSS, (x) => list(32, (y) => [y < DOWN ? FIRST + x * DOWN + y : 0, 0x1000]).flat()).flat());
  a.label('views').dcw(...list(VIEWS, (k) => {
    const size = 0.65 + 0.35 * Math.cos((2 * Math.PI * k) / VIEWS);
    const [wide, high] = [Math.max(1, Math.round(16 * size)), Math.max(1, Math.round(256 * size))];
    return [((wide - 1) << 8) | (high - 1), ((496 - (96 - Math.round((DOWN * 8 * high) / 256))) << 7) | DOWN, (160 - (wide * ACROSS) / 2) << 7, 0];
  }).flat());
  for (const [label, name] of [['first_file', 'RINGS.SPR'], ['second_file', 'SQUARES.SPR']]) a.label(label).dcb([...letters(name), 0, 0]).dcl(FIRST * 128, 0);
}

// ----- the disc -----

export function discFiles(): Disc {
  const text = program(code, header({ player: 'player', demoEnd: 'demo_end', coin: 'coin' }), { 21: DISC_VECTORS[0], 22: DISC_VECTORS[1], 23: DISC_VECTORS[2], 25: 'timer', 26: 'blank' });
  const sound = assembleZ80(new Map([['sound', SOUND]]), 'sound');
  const names: [name: string, at: string, bytes: Uint8Array][] = [
    ['FIXED.FIX', '0,0', FIXED().slice(0, 0x4000)],
    ['PROGRAM.PRG', '0,0', text],
    ['BALL.SPR', `0,${(BALL * 128).toString(16)}`, spriteFile(ball())],
    ['RINGS.SPR', `0,${(FIRST * 128).toString(16)}`, spriteFile(picture(PICTURES[0]))],
    ['SOUND.Z80', '0,0', sound.memory.slice(0, sound.end)],
    // The places in the RAMs of bytes count double.
    ['BELL.PCM', `1,${(2 * SAMPLES).toString(16)}`, bell()],
    ['BELL.PAT', `1,${(2 * SAMPLES).toString(16)}`, Uint8Array.from([PLACE, 0, (2 * BELL) >> 8, 0, 0, 0].flatMap((v) => [v >> 8, v & 0xff]))],
  ];
  const files = new Map(names.map(([name, , bytes]) => [name, bytes]));
  files.set('SQUARES.SPR', spriteFile(picture(PICTURES[1])));
  files.set('IPL.TXT', Uint8Array.from([...letters(names.map(([name, at]) => `${name},${at.toUpperCase()}\r\n`).join('')), 0x1a]));
  return dataAndMusic(filesystem('UGM', files), tune([523, 659, 784, 988, 440, 587, 698, 880], [[262, 330, 392], [220, 294, 349]], 150));
}
export const disc = (): Uint8Array => discImage(discFiles());
// As the media that Play serves: its words have their low byte first.
export const startRomFile = (): Uint8Array => swapped(neoGeoCdStartRom());
