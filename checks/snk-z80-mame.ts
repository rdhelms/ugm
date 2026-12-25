// SNK's boards with three Z80s (machines/snk-z80) against MAME's own driver for them, as checks/mame-board.ts compares a board:
// programs of UGM's own for the three Z80s, with pictures, colours, tones and samples from random bytes.

import { assembleZ80 } from './z80asm.ts';
import { random } from './m68k-blanks.ts';
import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import { CONTROL, type GameSet, type Sets } from '../web/sets.ts';

const boardOf = (set: GameSet): number => Number(/BOARD = (\d+)/.exec(set.root)![1]);
const soundOf = (set: GameSet): number => Number(/SOUND = (\d+)/.exec(set.root)![1]);
const z80 = (source: string): Uint8Array => assembleZ80(new Map([['p.asm', source]]), 'p.asm').memory;
const SILENT = z80('        org 0\n        di\nhere    jr here\n').slice(0, 0x400);

// By BOARD: the memories of the first Z80 and of the second in their eight blocks of 2 KiB from C000 on (0 to B; D nothing or the inputs, E and F registers), and the second's NMI register.
const PLACES: [first: string, second: string, nmi: number][] = [
  ['01793A8F', '01793A8F', 0x8700], ['0E397A8F', '7A8F0D39', 0x8700], ['DDF0348D', '034D8DDD', 0xa700], ['DDF03B8D', '03DF8DDD', 0xa000], ['DDFD0348', '0D34D8DD', 0xa000], ['DFD90348', 'D9034DD8', 0xc000],
  ['DF034568', 'D03456B8', 0xc000], ['DF034568', 'D03456B8', 0xc700], ['DF330128', 'DF330128', 0xc000], ['DF390128', 'DF390128', 0xc700], ['DF390128', 'DF390128', 0xc700], ['DF390128', 'DF390128', 0xc000],
  ['D839012F', 'D839012F', 0xc000], ['DF390128', 'DF390128', 0xc000], ['DF390128', 'DF390128', 0xc000],
];
const block = (pages: string, memory: string): number => 0xc000 + 0x800 * pages.indexOf(memory);
const second = (set: GameSet): boolean => set.root.includes('SOUND = 8'); // Chopper I's second Z80 has its NMI register elsewhere

// Where the first Z80 has its inputs, the latch for the sound's Z80 and its own NMI register.
function inputsOf(board: number): { inputs: number[]; latch: number; nmi: number } {
  const base = board <= 1 ? 0x8000 : board <= 3 ? 0xa000 : 0xc000;
  const [inputs, latch, nmi] = board === 14 ? [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12], 10, 14] : board <= 4 ? [[0, 1, 2, 4, 5], 3, 7] : [board === 5 ? [0, 1, 2, 5, 6] : [0, 1, 2, 3, 5, 6], 4, 7];
  const step = board === 14 ? 0x80 : 0x100;
  return { inputs: inputs.map((n) => base + n * step), latch: base + latch * step, nmi: base + nmi * step };
}

// The picture's registers, for the first Z80.
function registersOf(board: number): number[] {
  const [first] = PLACES[board];
  const base = block(first, 'F');
  const every = board <= 7 ? 0x100 : board === 8 ? 0x80 : 0x40;
  return [
    ...(board === 0 ? [0x6000, 0x8600] : board === 1 ? [0xc800, 0x8600] : board <= 3 ? [0xa600] : board === 4 ? [0xc600] : []),
    ...Array.from({ length: board <= 7 ? 8 : board === 8 ? 12 : 19 }, (_, k) => base + every * k),
  ];
}

// `turn` at the start of every vertical blank but the first, whose interrupt may have waited. The byte at 7C0 of the sprites' memory for the first Z80, 7C1 for the other, says that the blank came. An NMI, too, ends a `halt`.
const program = (pages: string, n: 0 | 1, start: string, turn: string, before = '', nmi = ''): Uint8Array => {
  const ram = block(pages, '0');
  const code = z80(`
        org 0
        di
        im 1
        ld sp, ${ram + (n ? 0x7de : 0x7fe)}
        jp begin
        org 0x38
        push af
        ld a, 1
        ld (${ram + 0x7c0 + n}), a
        pop af
        ei
        ret
        org 0x66
        push af
${nmi}
        pop af
        retn
begin
${start}
        ei
again   halt
        ld a, (${ram + 0x7c0 + n})
        or a
        jr z, again
        xor a
        ld (${ram + 0x7c0 + n}), a
${before}
wait    halt
        ld a, (${ram + 0x7c0 + n})
        or a
        jr z, wait
        xor a
        ld (${ram + 0x7c0 + n}), a
${turn}
        jp wait
`);
  return code.slice(0, 0x800);
};

const next = (then: string): string => `        ld a, (hl)\n        inc hl\n${then}`;
const to = (address: number): string => next(`        ld (${address}), a\n`);
// 64 bytes to a random place of the `length` bytes from `at` on.
const copy = (at: number, length: number): string => `
${next(`        and ${(length - 1) >> 8}\n        add a, ${at >> 8}\n        ld d, a\n`)}
${next('        and 0xc0\n        ld e, a\n')}
        ld bc, 64
        ldir
`;

const bytes = (r: (below: number) => number, count: number): Uint8Array => Uint8Array.from({ length: count }, () => r(256));

// Characters and tiles: of the 8 x 8 pictures some are empty, some of one colour here and there, some random.
function pictures(r: (below: number) => number, count: number): Uint8Array {
  const out = new Uint8Array(count);
  for (let i = 0; i < count; i += 32) {
    const how = r(8), one = r(256);
    for (let k = 0; k < 32; k++) out[i + k] = how < 4 ? 255 : how < 6 ? (r(2) ? one : 255) : r(256);
  }
  return out;
}

// The sprites, whose pixels have a bit in each of `planes` parts: many of them of the value that is not drawn.
function sprites(r: (below: number) => number, count: number, planes: number): Uint8Array {
  const out = bytes(r, count);
  const part = Math.floor(count / planes);
  for (let i = 0; i < part; i++) {
    const empty = [0, 0xff, r(256)][r(3)];
    for (let k = 0; k < planes; k++) out[i + k * part] |= empty;
  }
  return out;
}

// The picture: in each vertical blank the first Z80 writes all its registers and 64 bytes to a place of the sprites, the characters and the tiles in front, and
// the second Z80 five times 64 bytes to the scrolling tiles, and to those of the registers that are not its own.
// MAME has TouchDown Fever's picture drawn up to the beam when a sprite changes, so there two sprites change, and at once.
function pictureRun(all: Sets, name: string, seed: number): BoardRun {
  const set = setOf(all, name);
  const board = boardOf(set);
  const [first, other] = PLACES[board];
  const r = random(seed);
  const frames = 110;
  const at = (memory: string): number => block(first, memory);
  // Ikari Warriors' board has a register that MAME knows only these values of.
  const write = (register: number): string => (board === 8 && register === 0xc980 ? next(`        and 0x11\n        jr z, plain\n        ld a, 0x31\n        jr known\nplain   ld a, 0x20\nknown   ld (0xc980), a\n`) : to(register));
  const tiles = '3456'.split('').filter((m) => other.includes(m)).length * 0x800;
  const from = `        ld l, (iy+0)\n        inc iy\n        ld h, (iy+0)\n        inc iy\n`;
  const few = next(`        and 0x7c\n        ld e, a\n        ld d, ${at('0') >> 8}\n`);
  const maincpu = bytes(r, extent(set, 'maincpu'));
  const sub = bytes(r, extent(set, 'sub'));
  for (const rom of [maincpu, sub]) for (let k = 0; k < 2 * frames + 2; k++) { const a = 0x600 + r(Math.min(rom.length, 0x8000) - 0x900); rom[0x400 + 2 * k] = a & 0xff; rom[0x401 + 2 * k] = a >> 8; }
  maincpu.set(program(first, 0, '        ld iy, 0x400\n', `
${board === 14 ? '        ldi\n'.repeat(8) : ''}${from}
${registersOf(board).map(write).join('')}
${(board === 14 ? [] : [at('0'), ...(board >= 8 ? [at('1')] : [])]).map((a) => copy(a, 0x100)).join('')}${copy(at('8'), 0x800)}${first.includes('7') ? copy(at('7'), 0x800) : ''}
${board === 14 ? from + few : ''}`, board === 14 ? from + few : '').slice(0, 0x400));
  const own = block(other, 'F');
  sub.set(program(other, 1, '        ld iy, 0x400\n', `${from}${copy(block(other, '3'), tiles).repeat(5)}
${board === 8 ? '' : board >= 11 || second(set) ? registersOf(board).filter((a) => a !== own + 0xc0).map(to).join('') : board >= 9 ? [0xcac0, 0xca00, 0xca40, 0xcc00, 0xcc40, 0xcc80].map(to).join('') : ''}`).slice(0, 0x400));
  return {
    name: `pictures, ${name}`, set: name, frames, held: [], storages: {
      maincpu, sub, soundcpu: SILENT, proms: bytes(r, extent(set, 'proms')).map((b) => b & 15),
      ...Object.fromEntries(['characters', 'front_tiles', 'tiles'].map((x) => [x, pictures(r, extent(set, x))])),
      ...Object.fromEntries(['small_sprites', 'large_sprites'].map((x) => [x, sprites(r, extent(set, x), board >= 9 ? 4 : 3)])),
    },
  };
}

// What the sound's Z80 has, by SOUND.
type Sound = { ram: number; latch: number; chips: { address: number; data: number }[] };
function placesOf(sound: number): Sound {
  if (sound === 0) return { ram: 0xe000, latch: 0x4000, chips: [{ address: 0x8000, data: 0x8001 }, { address: 0x8008, data: 0x8009 }] };
  if (sound <= 2) return { ram: 0x8000, latch: 0xa000, chips: [{ address: 0xe000, data: 0xe001 }, sound === 1 ? { address: 0xe004, data: 0xe005 } : { address: 0xe008, data: 0xe009 }] };
  if (sound === 3) return { ram: 0xc000, latch: 0xd000, chips: [{ address: 0xf000, data: 0xf001 }] };
  if (sound === 4) return { ram: 0x8000, latch: 0xa000, chips: [{ address: 0xe000, data: 0xe001 }] };
  const chips = [{ address: 0xe800, data: 0xec00 }, { address: 0xf000, data: 0xf400 }];
  return { ram: 0xc000, latch: 0xe000, chips: sound === 6 ? chips.slice(0, 1) : sound === 9 ? chips.slice(1) : chips };
}

// The sound Z80's program for the bus: it keeps each order, and counts 40 interrupts of its timer, or of the timer of each of its chips.
function soundBus(sound: number): Uint8Array {
  const { ram, latch, chips } = placesOf(sound);
  const keep = `        ld a, (${latch})\n        ld (hl), a\n        inc hl\n`;
  const counted = (at: number, last = ''): string => `        ld a, (${at})\n        cp 40\n        jr z, $+${last ? 7 : 6}\n        inc a\n        ld (${at}), a\n`;
  const fm = (k: number, register: number, value: number): string => `        ld a, ${register}\n        ld (${chips[k].address}), a\n        nop\n        nop\n        nop\n        ld a, ${value}\n        ld (${chips[k].data}), a\n        ld b, 20\n        djnz $\n`;
  // the chip's timer: 64 x 80 microseconds; after 40 of its interrupts it is not heard any more
  const timer = (k: number, end: string): string => `${fm(k, 4, 0x80)}        ld a, (${ram + 0x80 + k})\n        inc a\n        ld (${ram + 0x80 + k}), a\n        cp 40\n        jr nz, more${k}\n${fm(k, 4, 0x78)}more${k}\n${end}`;
  const parts = sound === 0 ? { int: keep, nmi: `        ld a, (0xa000)\n${counted(ram + 0x80)}`, start: '' }
    : sound <= 2 ? { int: `${sound === 1 ? '        in a, (0)\n' : ''}${counted(ram + 0x80)}`, nmi: `        ld a, (0xc000)\n${keep}`, start: '' }
    : sound <= 4 ? {
      int: `        ld a, (${chips[0].address})\n        rlca\n        jr nc, order\n${timer(0, `        ld a, (${sound === 3 ? 0xf006 : 0xe006})\n        jr done\n`)}order\n${keep}        ld a, (${sound === 3 ? 0xe000 : 0xc000})\n        ld a, (${sound === 3 ? 0xf004 : 0xe004})\ndone\n`,
      nmi: '', start: fm(0, 2, 0xc0) + fm(0, 4, 0x19),
    } : {
      int: chips.map(({ address }, k) => { const bit = address === 0xe800 ? 0 : 1; return `        ld a, (0xf800)\n        bit ${bit}, a\n        jr z, not${k}\n${timer(k, `        ld a, ${bit ? 0xd0 : 0xe0}\n        ld (0xf800), a\n`)}not${k}\n`; }).join('')
        + `        ld a, (0xf800)\n        bit 3, a\n        jr z, done\n${keep}        ld a, 0x30\n        ld (0xf800), a\ndone\n`,
      nmi: '', start: chips.map((_, k) => fm(k, 2, 0xc0) + fm(k, 4, 0x19)).join(''),
    };
  return z80(`
        org 0
        di
        im 1
        ld sp, ${ram + 0x7fe}
        ld hl, ${ram + 0x100}
        jp begin
        org 0x38
        jp taken
        org 0x66
        push af
${parts.nmi}
        pop af
        retn
taken   push af
        push bc
${parts.int}
        pop bc
        pop af
        ei
        ret
begin
${parts.start}
        ei
here    jr here
`).slice(0, 0x400);
}

// The bus: in each vertical blank the first Z80 reads its inputs, what the other Z80 wrote to each memory in the last one, and, on the boards that have them, the flags of the sprites that are near a
// place, writes to each memory and to the registers of that place, gives an order, sees the sound Z80 busy and then not, and raises the other's NMI. The second Z80 does the same later.
function busRun(all: Sets, name: string, seed: number): BoardRun {
  const set = setOf(all, name);
  const board = boardOf(set);
  const [first, other] = PLACES[board];
  const r = random(seed);
  const { inputs, latch, nmi } = inputsOf(board);
  const keep = '        ld (de), a\n        inc de\n';
  const see = (address: number): string => `        ld a, (${address})\n${keep}`;
  const memories = '0123456789A'.split('').filter((m) => first.includes(m) && other.includes(m));
  const places = memories.map((m): [string, number] => [m, m === '0' ? r(0x100) : r(0x7c0)]);
  const near = board === 8 ? [0, 1, 2, 3, 4, 5, 7].map((k) => 0xce00 + 0x20 * k) : board === 9 || board === 10 ? [...Array.from({ length: 8 }, (_, k) => 0xcb00 + 16 * k), 0xccc0, 0xccd0, 0xcce0, 0xccf0] : [];
  const around = board === 8 ? [0xcc00, 0xcc80, 0xcd80] : near.length ? [0xca00, 0xca40, 0xcc00, 0xcc40, 0xcc80] : [];
  const each = Math.max(inputs.length + places.length + near.length + 2, places.length + (board === 8 ? near.length : 0));
  const frames = Math.floor(0x2f0 / each) + 2;
  const other_nmi = second(set) ? 0xc000 : PLACES[board][2];
  const answers = board !== 1 && board !== 4; // the second Z80 can raise the first's NMI
  const maincpu = bytes(r, extent(set, 'maincpu'));
  const sub = bytes(r, extent(set, 'sub'));
  const wait = (count: number, label: string): string => `        ld bc, ${count}\n${label}   dec bc\n        ld a, b\n        or c\n        jr nz, ${label}\n`;
  const counts = (pages: string, n: number): string => { const at = block(pages, '0') + 0x7a0 + n; return `        ld a, (${at})\n        inc a\n        ld (${at}), a\n`; };
  const fill = near.length ? `        ld hl, 0x800\n        ld de, ${block(first, '0')}\n        ld bc, 0x80\n        ldir\n        ld de, ${block(first, '1')}\n        ld bc, 0x100\n        ldir\n` : '';
  maincpu.set(program(first, 0, `${fill}        ld hl, 0x1000\n        ld de, ${block(first, '0') + 0x100}\n`, `
${inputs.map(see).join('')}${places.map(([m, at]) => see(block(first, m) + (at ^ 1))).join('')}${near.map(see).join('')}
${places.filter(([m]) => m !== '0' || !near.length).map(([m, at]) => to(block(first, m) + at)).join('')}${around.map(to).join('')}
${board === 7 ? to(inputs[3]) : ''}${to(latch)}${see(inputs[0])}${wait(80, 'later')}${see(inputs[0])}
        ld a, (${nmi})
`, '', `        ld (${nmi}), a\n${counts(first, 0)}`).slice(0, 0x800));
  sub.set(program(other, 1, `        ld hl, 0x1000\n        ld de, ${block(other, '0') + 0x400}\n`, `
${wait(170, 'later')}${places.map(([m, at]) => see(block(other, m) + at)).join('')}${board === 8 ? near.map(see).join('') : ''}
${places.filter(([m]) => m !== '0' || !near.length).map(([m, at]) => to(block(other, m) + (at ^ 1))).join('')}
${answers ? `        ld a, (${other_nmi})\n` : ''}`, '', `        ld (${other_nmi}), a\n${counts(other, 1)}`).slice(0, 0x800));
  const turning = [0, 0, 0, 0];
  const turns = set.data.map((i) => all.data[i]).find(([storage]) => storage === 'turns')![1];
  for (let k = 0; k < 48; k += 12) for (const w of turns.slice(k, k + 2)) if ((w & CONTROL.none) === 0) turning[(w >> 4) & 3] |= 1 << (w & 15);
  const held = Array.from({ length: frames }, (_, k) => [0, 1, 2, 3].map((n) => (k === 0 ? 0 : r(65536) & 0xbfff & ~turning[n]))); // MAME stretches the service button's signal
  return { name: `the bus, ${name}`, set: name, storages: { maincpu, sub, soundcpu: soundBus(soundOf(set)) }, frames, held };
}

// The sound: random writes to the chips, for as many frames, on a board whose other Z80s rest. Each is a row of a table: an address, a value and how many times 288 cycles to wait before the next, so that each falls at the
// same point between two samples of a chip. MAME's recording repeats a sample at its first update, after 20 ms, so the program waits 26 ms; first, with SNK's wave generator, for the NMI that comes 244 times a second, and which it never ends.
type Row = [address: number, value: number, wait: number];
function soundRun(all: Sets, name: string, seed: number, frames: number, what: 'tones' | 'wave' | 'music', phase: number): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const { chips } = placesOf(soundOf(set));
  const rows: Row[] = [];
  const write = (chip: number, register: number, value: number, wait = 1): void => { rows.push([chips[chip].address, register, 1], [chips[chip].data, value, wait]); };
  const room = Math.floor((extent(set, 'soundcpu') - 0x200) / 5);
  const most = Math.min(room, 3000) - 2;
  if (what === 'tones') {
    const value = (k: number): number => (k === 7 ? 0xc0 | r(64) : k >= 8 ? r(16) : k % 2 ? r(4) : r(256));
    for (const chip of [0, 1]) for (let k = 0; k < 14; k++) write(chip, k, k === 13 ? 0 : k >= 11 ? r(256) : value(k));
    while (rows.length < most) { const k = r(11); write(r(2), k, value(k), 1 + r(12)); }
  } else if (what === 'wave') {
    write(0, 7, 0x3f); write(0, 8, 6); // a constant sound besides
    for (let k = 2; k < 8; k++) rows.push([0x8000 + k, r(64), 4]);
    while (rows.length < most) rows.push([0x8002 + r(6), r(4) === 0 ? 63 : r(64), 16 * (1 + r(6))]);
  } else {
    const sampled = soundOf(set) >= 7 ? chips.length - 1 : -1;
    chips.forEach((_, chip) => {
      write(chip, 0x01, 0x20); // lets a YM3812 have its four waveforms
      for (const o of [0, 1, 2, 3, 4, 5, 8, 9, 10, 11, 12, 13, 16, 17, 18, 19, 20, 21]) {
        write(chip, 0x20 + o, r(256)); write(chip, 0x40 + o, r(4) * 64 + 8 + r(24)); write(chip, 0x60 + o, 0x40 + r(192)); write(chip, 0x80 + o, r(256)); write(chip, 0xe0 + o, r(4));
      }
      for (let c = 0; c < 9; c++) { write(chip, 0xa0 + c, r(256)); write(chip, 0xc0 + c, r(16)); }
    });
    while (rows.length < most - 20) {
      const chip = r(chips.length);
      if (chip === sampled && r(3) === 0) {
        const from = r(extent(set, 'samples') >> 2), to = from + 4 + r(60), rate = 0x2000 + r(0xc000);
        for (const [k, v] of [[7, 1], [8, 0], [9, from & 255], [10, from >> 8], [11, to & 255], [12, to >> 8], [16, rate & 255], [17, rate >> 8], [18, r(256)], [7, r(2) ? 0xa0 : 0xb0]]) write(chip, k, v, 1 + r(3));
      } else if (rows.length > most / 2 && r(4) === 0) write(chip, 0xbd, 0x20 | r(256), 1 + r(12));
      else write(chip, 0xb0 + r(9), r(4) === 0 ? r(32) : 0x20 | (r(6) + 1) << 2 | r(4), 1 + r(12));
    }
  }
  const soundcpu = new Uint8Array(extent(set, 'soundcpu'));
  soundcpu.set(z80(`
        org 0
        di
        ld sp, ${placesOf(soundOf(set)).ram + 0x7fe}
        jp begin
        org 0x66
        retn
begin
${soundOf(set) === 0 ? '        halt\n' : ''}        ld bc, 4003
quiet   dec bc
        ld a, b
        or c
        jr nz, quiet
        ld hl, 0x200
${'        nop\n'.repeat(phase)}next    ld e, (hl)
        inc hl
        ld d, (hl)
        inc hl
        ld a, (hl)
        inc hl
        ld (de), a
        ld c, (hl)
        inc hl
        ld b, (hl)
        inc hl
        ld a, 0
        ld a, 0
wait    dec bc
        ld a, b
        or c
        jp nz, wait
        jp next
`).slice(0, 0x200));
  rows.forEach(([address, value, wait], k) => { const n = 12 * wait - 4; soundcpu.set([address & 255, address >> 8, value, n & 255, n >> 8], 0x200 + 5 * k); }); // a row takes 96 + 24 n cycles
  const rate = { tones: 125000, wave: 31250, music: 55555 }[what];
  return {
    name: `the ${what}, ${name}`, set: name, frames, held: [], sound: { rate, samples: Math.floor(rate * frames * 0.016), ...{ tones: { skip: 2 }, wave: { skip: 1100, samples: 18900 }, music: {} }[what] }, // MAME's first two are 0, and its wave generator's steps are all 0 until the program writes them
    storages: { maincpu: SILENT, sub: SILENT, soundcpu, ...(extent(set, 'samples') ? { samples: bytes(r, extent(set, 'samples')) } : {}) },
  };
}

// The volume of a channel of an AY-3-8910 at each of its 16 levels as MAME computes it for these boards, by the description's volume for it.
const RESISTANCES = [15950, 15350, 15090, 14760, 14275, 13620, 12890, 11370, 10600, 8590, 7190, 5985, 4820, 3945, 3017, 2345];
const VOLUMES = [0, 148, 193, 252, 343, 476, 639, 1040, 1283, 2101, 2909, 3863, 5161, 6539, 8656, 10922];
const share = RESISTANCES.map((ohms, level) => { const up = 1 / ohms + (level ? 1 / 800000 : 0); return up / (up + 1 / 8000000 + 1 / 1000); });
const LEVELS = new Map(VOLUMES.map((v, level) => [v, Math.fround(((share[level] - share[0]) / (share[15] - share[0]) - 0.25) * 0.5)]));
const CHANNELS = ['audio.psg1.out_a', 'audio.psg1.out_b', 'audio.psg1.out_c', 'audio.psg2.out_a', 'audio.psg2.out_b', 'audio.psg2.out_c'];
const mixed = (parts: number[]): number => Math.trunc(Math.max(-1, Math.min(1, parts.reduce((n, v) => Math.fround(n + Math.fround(v)), 0))) * 32767);

// MAME has eight samples of an AY-3-8910 for each of these, and its recording takes the mean of each sixteen.
const heard: NonNullable<BoardCheck['sound']> = (rate, _, set) => {
  const sound = soundOf(set);
  let before: number[] | null = null;
  const loud = (v: number): number => LEVELS.get(v)! * Math.fround(0.35);
  if (rate === 31250) return { first: 1, strobe: 'audio.wave.strobe', signals: ['audio.wave.level', ...CHANNELS], mix: ([v, ...tones]) => mixed([...tones.map(loud), Math.fround(v / 32768) * Math.fround(0.3)]) };
  if (rate === 125000) return {
    first: 0, strobe: 'audio.psg1.strobe', signals: CHANNELS, mix: (now) => {
      const last = before;
      before = last ? null : now;
      return last && mixed(now.map((v, k) => Math.fround((LEVELS.get(v)! + LEVELS.get(last[k])!) / 2) * Math.fround(0.35)));
    },
  };
  const gain = boardOf(set) === 14 ? 1 : 2;
  return {
    first: 1, strobe: 'strobe', signals: [...(sound === 9 ? [] : ['audio.fm1.level']), ...(sound === 5 ? ['audio.fm2.level'] : sound >= 7 ? ['audio.fm3.level'] : [])],
    mix: (levels) => mixed(levels.map((v, k) => (v / 32768) * (k === 0 && sound === 8 ? 1 : gain))),
  };
};

const NAMES = ['marvins', 'vangrd2', 'jcross', 'sgladiat', 'hal21', 'aso', 'tnk3', 'athena', 'ikari', 'bermudat', 'psychos', 'gwar', 'gwara', 'chopper', 'tdfever'];

export const SNK_Z80: BoardCheck = {
  id: 'snk-z80-mame',
  machine: 'snk-z80',
  files: ['snk-z80/snk-z80', 'z80/z80', 'ay38910/ay38910', 'ym3812/ym3812', 'y8950/y8950', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: [
    ...['IN0', 'IN1', 'IN2', 'IN3', 'IN4', 'IN5'].map((tag) => ({ tag, bits: 8 })), { tag: 'IN6', or: ['TRACKBALLX1'], bits: 8 }, { tag: 'IN7', or: ['TRACKBALLY1'], bits: 8 }, { tag: 'IN8', or: ['TRACKBALLX2'], bits: 8 },
    { tag: 'IN9', or: ['TRACKBALLY2'], bits: 8 }, { tag: 'DSW1', bits: 8 }, { tag: 'DSW2', bits: 8 },
  ],
  frameTicks: () => 66800, // more than the longest
  memory: (set) => [
    { storage: 'ram', bytes: 1, cpu: ':maincpu', from: block(PLACES[boardOf(set)][0], '0'), to: block(PLACES[boardOf(set)][0], '0') + 0x7bf },
    { storage: 'audio.ram', bytes: 1, cpu: ':audiocpu', from: placesOf(soundOf(set)).ram, to: placesOf(soundOf(set)).ram + 0x7cf },
  ],
  sound: heard,
  runs: (all) => [...NAMES.map((name, k) => pictureRun(all, name, 201 + k)), ...[...NAMES, 'fitegolf', 'countryc', 'victroad', 'choppera', 'fsoccer'].map((name, k) => busRun(all, name, 221 + k)),
    // The seeds of hal21's and of the wave, and the constant sound with the wave, are such that no sample lies within 0.0005 of the edge between two values, where MAME's own depends on its compiler.
    soundRun(all, 'marvins', 251, 40, 'tones', 0), soundRun(all, 'jcross', 252, 40, 'tones', 2), soundRun(all, 'hal21', 275, 40, 'tones', 2), soundRun(all, 'marvins', 278, 40, 'wave', 0),
    ...['aso', 'tnk3', 'athena', 'fitegolf', 'victroad', 'choppera', 'fsoccer', 'tdfever'].map((name, k) => soundRun(all, name, 261 + k, 60, 'music', 0))],
  seen: [
    { pictures: '680b11ed248d443aa06a45830829a0099e53f0b7c6c1d1cc22c629bd3732e21f', memory: 'b6264482d34f00f23a7f5ad4d1b3b0c8328c2460adf44c096a5e3fa34999f81d' },
    { pictures: '8137c4d26840a5a0363994d8fa61831fd79180ecc86ba6bed2a5741d83166aca', memory: '948bd494ad49925c94474323d4168add73989958fa5d3066fcc4c0d71f0b9dc7' },
    { pictures: 'cb7eb2492294fb75a513bf464acd0bb27c91244aafbfa0a2921d509a6e4e3db5', memory: 'f104d75a13d7395c1de5e16762f9567eb7c804c2c8c5334f378a445e8fe77e7e' },
    { pictures: 'ca016c6f98eca98a270efa7b4a34a1ffdac94f1b6e930b9766464496ea4aba5a', memory: 'd6f6f083123f10858a784aca98e2cf58e122631094e1c35cc9112ae80ad19795' },
    { pictures: '2f52258d729d705d1a4fbe5ba5f694c97d9ef274f32ba91f1fae082e19729255', memory: '04d15c6649dcdb8a640e0c2935e76b3b846a22ef52e6b8e5eb331908e9abda2d' },
    { pictures: '0edc1879d886d5d446df12151018412a6c36c499f3c223532247d4cddc3be945', memory: '28cc9262c3c28c37786aaf3683c47a79f41c635949e8ba41790e2ec95890aae2' },
    { pictures: '5ba89729078c5f7083ec208836a28f08a386395ef7e948f15de2ef56043f7127', memory: '0cb024fac7a5d9fc06c680e86d29b71d2906bd273ac6f82bf2875f43b6a588da' },
    { pictures: 'e5464762f58b81b776f005c5c07de4d06bf99c915894388b414a9c48ff34f764', memory: '7f676b02ad14c6b9112c7f0f8ff82f8f171412e24dc233c2db710f99549db000' },
    { pictures: 'ee78ef4e6832c956282769597ae574e40e591fab52cf68b37b30143ef3328844', memory: 'aacb8655c2f01c7e9afb204419e53cd351796bb3f8de9af0c50168abad74c940' },
    { pictures: 'fe9f9b252a5ee4785e0646d78fa6c3d82784f4a4e8367aba9c58d0ae501b4c6f', memory: 'adeeb4a918f093e5201f5910739d818e92476bd708d6f10e6cdecba2514ce2d0' },
    { pictures: 'c4f21fb7b2d7d89013d65915ff37b4f71dcdc12aebb464cfac70fff82c3aff87', memory: '724711bbebb8d5f74039d23416bed87733b55963c7f6628687a6b4630e6be12d' },
    { pictures: '348a1cd621ea3f69b1dae5e42a305568a2b6ce026224184624302b906f78c067', memory: '1aa7469e698b0f410174e1ce514204a901fd07a4a57c2f2329cc9b3e5ecc83a6' },
    { pictures: '3cb49a255c82e9ab61b56b56c973bb8ace58bcaf5d99c4505d4493ca26cbf3da', memory: 'f5754eb07eda8325ab2a269848235c0732cf446be0194a6aee550e63184b1fc7' },
    { pictures: '1915135adeea8ba0fd94af560f595154a2edd35443c1a904e4e43015583eb740', memory: '611ba51826a8deb72a68ef28cc0f82b4c959c8d94ad4af7260bb160ed60bcf9a' },
    { pictures: '3ba1e1a61f6606b9920aa21d26c427c0422c54cf120dd3457f8f5f3744ca35ae', memory: '18525d3dd9d500a9e9841777864ebfa32f90d878a220a8e1afc683207dc856c9' },
    { pictures: 'ea4228b5c8c69352c85d3c8ca291537a03baed3ea8aa36c004d3ba6fd2f30d59', memory: 'f10d7d5d978f517fbc938a663a08e8e74003cc8b171fa58ef7c80f07d4ac374b' },
    { pictures: '4f4ed38e4493e706501fff0ef9b1901208f73f8d966191c156a6d58f062f11db', memory: '05b6f10caf6723433a7ff06a6d488b9355c2fb765fd8d18ab3751cb66c6c5963' },
    { pictures: '45f06edc70004629843b99a7b3f6efbc841e49ac7a32dec0026b42e1291e63ad', memory: 'ca1884ed57789ab4922532a1ce31ca5fd5c834f55660e2594c813d2250259d17' },
    { pictures: '65e8058f20b1dd52e4edc74055dbe2806737706d372a4496ba1b331e7446163f', memory: '84b02a3e6466cf53b3aac7d95ebcfdc5865e3c79219a98c25d7c5b8fe955a3dc' },
    { pictures: '45f06edc70004629843b99a7b3f6efbc841e49ac7a32dec0026b42e1291e63ad', memory: '2bf7956a58f942e77cb87b12fce161ab70381d41cf24a09eaf23351a53e09057' },
    { pictures: '5ae31174ac1ceef3d780446d8aedcc5132e69f86c9898e16dfbc55983e1045ea', memory: 'b5335edc06ba7ed568f50ba1dcdf3937d10d21bdfe87ab5e6f50d0c2379fbe9e' },
    { pictures: 'ea4228b5c8c69352c85d3c8ca291537a03baed3ea8aa36c004d3ba6fd2f30d59', memory: 'd8e7b144ee709f4dccecb7cd34629ed7908ef3513407d7096b1d40c012c4fa29' },
    { pictures: 'ea4228b5c8c69352c85d3c8ca291537a03baed3ea8aa36c004d3ba6fd2f30d59', memory: 'f3cef898aaf9ad70f25136d78e5b4560db9889c143c69d0944ab0089c76720a3' },
    { pictures: 'b471e4fc786ad0899a83d6f2ba3f08127f8dfad6eb9f5ff9a8dc8ae1de39d012', memory: '6e88d165b108ba72c1bec31eeade6e720b4f9e8bbe9165e792437a86b6a90498' },
    { pictures: '06ba477abd43f5a6533220ad36d53ba6ae8b130b5804b17854cc6dd7caa73e82', memory: '063fe01574577a6e166229a1b27c254730e244136f2cfd5c4c53105d2dbf9262' },
    { pictures: '06ba477abd43f5a6533220ad36d53ba6ae8b130b5804b17854cc6dd7caa73e82', memory: 'cc7e0b0eed98958525c600e2830e0939b79ce77b176f42b0ed3fdafcb700df60' },
    { pictures: '211d6d69c46b47af8f0065a83d79893e20cbc2178d7b871be60f5a20ba15af87', memory: 'b1d82fc24ea2483ee992de58231c4f7cd0b02cbb57ce1abb5f532e4b4ba80a59' },
    { pictures: '211d6d69c46b47af8f0065a83d79893e20cbc2178d7b871be60f5a20ba15af87', memory: 'd94b46b0d3fa869751d303ab01d69a07363e0483ea118119309456cd486aec75' },
    { pictures: '211d6d69c46b47af8f0065a83d79893e20cbc2178d7b871be60f5a20ba15af87', memory: 'a1c23fe62e3cefc470c2c11a701d6401977bab3414da2cc6f3ebf91aff7c4833' },
    { pictures: 'da36ff7a2a1302cb13b08beeb2c472fd228580c9e274784999abc2fe4e102f86', memory: '7b722a10a8dc4e337f76d001cfe83a1623790bf26db0b326f30632b78b90879e' },
    { pictures: 'ea4228b5c8c69352c85d3c8ca291537a03baed3ea8aa36c004d3ba6fd2f30d59', memory: '271fa653bc3193cad4e61707c29ccc1b7dc9935da5a5be14560e95982c0d5365' },
    { pictures: 'ea4228b5c8c69352c85d3c8ca291537a03baed3ea8aa36c004d3ba6fd2f30d59', memory: '67160fc3d2cbc6dbd3a2ced47b784c432cfd5c0b09880586838f9e7d06b4dbe2' },
    { pictures: 'b471e4fc786ad0899a83d6f2ba3f08127f8dfad6eb9f5ff9a8dc8ae1de39d012', memory: '519df61e943ca142bd549ceb1a3279eb3a3aef4e38a479c09a8352a63b412be8' },
    { pictures: '06ba477abd43f5a6533220ad36d53ba6ae8b130b5804b17854cc6dd7caa73e82', memory: '90728f7c161eb8a6ff1ab3d9138f8a119adb4f8582a3158f8eb826bd6cf99263' },
    { pictures: 'da36ff7a2a1302cb13b08beeb2c472fd228580c9e274784999abc2fe4e102f86', memory: 'b60a2363b39bda965c12350fcb1acb0a7c4f3fa1d46b16b3f78192d4a97988e3' },
    { pictures: '00be8568d001d5a1ad810ff54a40241140240cb2694b46bb60127c99b43f1d7e', memory: 'c195416a9c6fa4a9f6e10321c90c1a1a3ad347b847a366f85c2759ece36edfdc', sound: '00a25f15c7a870cbfc5b9fc6934ac566ece91bc67630477e42b9b148f878d44b' },
    { pictures: '00be8568d001d5a1ad810ff54a40241140240cb2694b46bb60127c99b43f1d7e', memory: 'c195416a9c6fa4a9f6e10321c90c1a1a3ad347b847a366f85c2759ece36edfdc', sound: '787191cdda0c022c404617a1e48d4630f13d6b7bffa3bcd6cc6158649fdb1bd4' },
    { pictures: '00be8568d001d5a1ad810ff54a40241140240cb2694b46bb60127c99b43f1d7e', memory: 'c195416a9c6fa4a9f6e10321c90c1a1a3ad347b847a366f85c2759ece36edfdc', sound: '0f585f7a348eb714a71becceabfc63731337ac698eeee41876547b15fcd4d65e' },
    { pictures: '00be8568d001d5a1ad810ff54a40241140240cb2694b46bb60127c99b43f1d7e', memory: 'c195416a9c6fa4a9f6e10321c90c1a1a3ad347b847a366f85c2759ece36edfdc', sound: 'e895cd95b848d0d1d921a86698483bc2826ed8db999bc32ad1da487ae6977d05' },
    { pictures: '68344457257f433a2a6632ba79695f35584f9ec6fb88020a9d9459d6e643861b', memory: 'c195416a9c6fa4a9f6e10321c90c1a1a3ad347b847a366f85c2759ece36edfdc', sound: '991d8f96773d0db9822f09b602ab8f568f1d964840e414c2546be09bfe72e44e' },
    { pictures: '68344457257f433a2a6632ba79695f35584f9ec6fb88020a9d9459d6e643861b', memory: 'c195416a9c6fa4a9f6e10321c90c1a1a3ad347b847a366f85c2759ece36edfdc', sound: '30e4ad8afab75db49d537b91ba84a0a07f3c9cc1a23bc5dbd31cf086b07110ee' },
    { pictures: '68344457257f433a2a6632ba79695f35584f9ec6fb88020a9d9459d6e643861b', memory: 'c195416a9c6fa4a9f6e10321c90c1a1a3ad347b847a366f85c2759ece36edfdc', sound: 'ee93cc37fe772ba10964c416c19c0383a6106a9187d47f0729c8ac623b20f79d' },
    { pictures: '68344457257f433a2a6632ba79695f35584f9ec6fb88020a9d9459d6e643861b', memory: 'c195416a9c6fa4a9f6e10321c90c1a1a3ad347b847a366f85c2759ece36edfdc', sound: '2819cb2f3d8939e768ada570af70faebb3efb1edab0691197a09fdda0825b871' },
    { pictures: '68344457257f433a2a6632ba79695f35584f9ec6fb88020a9d9459d6e643861b', memory: 'c195416a9c6fa4a9f6e10321c90c1a1a3ad347b847a366f85c2759ece36edfdc', sound: '2dae739d31c720333879d2ebeaebbcfe8b195417d04e87351bd9511585b1472a' },
    { pictures: '51ae8d379ff862bdfd0dd6f82549aff360572f0cbbc8bc69b29911348725df24', memory: 'c195416a9c6fa4a9f6e10321c90c1a1a3ad347b847a366f85c2759ece36edfdc', sound: '8697c349e36791268d16410ed7f4a35a0e79125d414c5eae6fbcdbb1606ef73b' },
    { pictures: '51ae8d379ff862bdfd0dd6f82549aff360572f0cbbc8bc69b29911348725df24', memory: 'c195416a9c6fa4a9f6e10321c90c1a1a3ad347b847a366f85c2759ece36edfdc', sound: '8ffec6123c824722aaaf1d5a4b9e81fd572fc92a53fc41db38a8efcd0b46eddf' },
    { pictures: '51ae8d379ff862bdfd0dd6f82549aff360572f0cbbc8bc69b29911348725df24', memory: 'c195416a9c6fa4a9f6e10321c90c1a1a3ad347b847a366f85c2759ece36edfdc', sound: '9a5e027b16e276a7153c1ac5951865e1b7ab6f267451580f56b28148f6e9d5e2' },
  ],
};

export const snkZ80Mame = checkOf(SNK_Z80);
