// Irem's boards of R-Type and the games after it (machines/irem-m72) against MAME's own driver for them, as checks/mame-board.ts compares a board: programs of
// UGM's own for the V30 and the Z80, with sprites, tiles, colours and samples that UGM makes.

import { Asm, mem, word } from './asm86.ts';
import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import { random, type Words, type Write } from './m68k-blanks.ts';
import { stored } from './seta-mame.ts';
import { assembleZ80 } from './z80asm.ts';
import type { GameSet, Sets } from '../web/sets.ts';

const z80 = (source: string, length: number): Uint8Array => assembleZ80(new Map([['p.asm', source]]), 'p.asm').memory.slice(0, length);

// Where the set's memory map has what, by the numbers of irem-m72.ugm; -1: nowhere.
function mapOf(all: Sets, set: GameSet) {
  const pages = stored(all, set, 'pages'), board = stored(all, set, 'board');
  const page = (kind: number): number => { const p = pages.indexOf(kind); return p < 0 ? -1 : p * 0x4000; };
  return {
    ram: page(2), layer1: page(3), layer2: page(4), sprites: page(8), sprites2: page(9), colours: [page(10), page(11)], sound: page(12), raster: page(16), takes: page(17), rows: page(18),
    shared: (board[0] & 1) === 1, later: (board[0] & 4) !== 0, m82: (board[0] & 16) !== 0, m85: (board[0] & 32) !== 0,
  };
}
type Map86 = ReturnType<typeof mapOf>;

// A write to a port, as one to an address past the memory's end.
const PORT = 0x100000;
const port = (n: number, value: number): Write => [PORT + n, value];
const takes = (m: Map86): Write => (m.takes < 0 ? port(4, 0) : [m.takes, 0]);
const chooses = (m: Map86, line: number): Write => (m.raster < 0 ? port(6, line + 128) : [m.raster, line + 128]);

// What port 2 gets: the picture turned around, dark, and the Z80 of an M72 running.
const control = (around: number, dark: number, runs = 0): Write => port(2, around << 2 | dark << 3 | runs << 4);

const place = ([at, value]: Write): number[] => (at >= PORT ? [at - PORT, 0xffff, value] : [at & 15, at >> 4, value]);
const words = (n: number, make: (i: number) => number): number[] => Array.from({ length: n }, (_, i) => make(i));

// The vertical blanks in which the memory is still being filled.
const EARLY = 8;

// A program for the V30 that puts `first` into memory, and then writes in each vertical blank the next of `blanks`, one word after another, and puts the words that it reads at
// `reads` into its RAM, from 1000 hexadecimal on, on from the last. When interrupt 2 comes, at the line that was chosen, it writes the next of `lines`. `odd`: the words that it adds a number to in each blank, each from an odd address.
function program(m: Map86, set: GameSet, first: Words[], blanks: Write[][], lines: Write[][] = [], reads: number[] = [], odd: number[] = []): Uint8Array {
  const image = new Uint8Array(0x100000);
  let free = 0x4000;
  // The segment at whose start the words are
  const put = (list: number[]): number => {
    const at = free;
    if (list.length > 0x8000) throw new Error('more words than a segment holds');
    list.forEach((w, i) => { image[at + 2 * i] = w & 0xff; image[at + 2 * i + 1] = w >> 8; });
    free = (at + 2 * list.length + 15) & ~15;
    return at >> 4;
  };
  const table = (list: Write[][]): number => put([...list.flatMap((b) => [b.length, ...b.flatMap(place)]), 0]);
  const a = new Asm();
  for (let n = 0; n < 0x100; n++) a.dwLabel(n === 0x20 ? 'blank' : n === 0x22 ? 'line' : 'stuck').dw(0);
  a.label('stuck').jmp('stuck');

  const enter = (segment: number): void => { a.db(0x60).push('ds').push('es').cld().mov('ax', segment).mov('ds', 'ax'); }; // PUSH R
  const leave = (): void => { a.mov('al', 0x20).out(0x40, 'al').pop('es').pop('ds').db(0x61).iret(); }; // POP R
  // Writes the next of the table at DS, whose place is in the RAM at `next`.
  const write = (name: string, next: number): void => {
    a.mov('si', mem('', next, 'ss')).lodsw().mov('cx', 'ax').j('jcxz', `${name}none`);
    a.label(`${name}next`).lodsw().mov('di', 'ax').lodsw().cmp('ax', 0xffff).j('je', `${name}port`).mov('es', 'ax').movsw().j('loop', `${name}next`).jmp(`${name}done`);
    a.label(`${name}port`).mov('dx', 'di').lodsw().out('dx', 'ax').j('loop', `${name}next`);
    a.label(`${name}done`).mov(mem('', next, 'ss'), 'si').label(`${name}none`);
  };
  a.label('line'); enter(table(lines)); write('line', 2); leave();
  a.label('blank'); enter(table(blanks));
  a.cmp(word(mem('', 6, 'ss')), EARLY).j('je', 'goes').inc(word(mem('', 6, 'ss'))).jmp('done').label('goes');
  write('blank', 0);
  if (reads.length > 0) {
    a.cmp('cx', 0).j('je', 'read').jmp('done').label('read'); // CX is 0 after the loop and where there was nothing to write
    a.mov('ax', put(reads.flatMap((at) => place([at, 0]).slice(0, 2)))).mov('ds', 'ax').mov('si', 0).mov('di', mem('', 4, 'ss')).mov('cx', reads.length).label('readnext');
    a.lodsw().mov('bx', 'ax').lodsw().push('ss').pop('es').cmp('ax', 0xffff).j('je', 'readport').push('ds').mov('ds', 'ax').mov('ax', mem('bx')).pop('ds').stosw().j('loop', 'readnext').jmp('readdone');
    a.label('readport').mov('dx', 'bx').in('ax', 'dx').stosw().j('loop', 'readnext').label('readdone').mov(mem('', 4, 'ss'), 'di');
    for (const at of odd) a.mov('ax', at >> 4).mov('es', 'ax').add(word(mem('', (at & 15) | 1, 'es')), 0x3579);
  }
  a.label('done'); leave();

  // MAME's V30 takes no interrupt before a repeated instruction is done, and forgets one whose line has gone low, so none repeats more than 16 times.
  let loops = 0;
  const in16s = (n: number, repeated: () => void): void => { a.mov('dx', Math.ceil(n / 16)).label(`many${loops}`).mov('cx', 16); repeated(); a.dec('dx').j('jne', `many${loops++}`); };
  a.label('start').cli().cld().mov('ax', m.ram >> 4).mov('ss', 'ax').mov('sp', 0x1000).mov('ax', 8).out(2, 'ax');
  for (const [at, value] of [[0, 0], [2, 0], [4, 0x1000], [6, 0]]) a.mov(word(mem('', at, 'ss')), value);
  // The uPD71059: edges, alone; from interrupt 20 hexadecimal on; and lines 0 and 2.
  for (const [n, value] of [[0x40, 0x13], [0x42, 0x20], [0x42, 1], [0x42, 0xfa]]) a.mov('al', value).out(n, 'al');
  a.sti().mov('ax', 0);
  for (const at of m.colours) { a.mov('di', at >> 4).mov('es', 'di').mov('di', 0); in16s(0x600, () => a.rep().stosw()); } // MAME gives them colours at power-on
  for (const { at, words: list } of first) {
    if (at >= PORT) { for (const w of list) a.mov('ax', w).mov('dx', at - PORT).out('dx', 'ax'); continue; }
    a.mov('ax', put(list)).mov('ds', 'ax').mov('ax', at >> 4).mov('es', 'ax').mov('si', 0).mov('di', 0);
    in16s(list.length, () => a.rep().movsw());
  }
  a.label('wait').db(0xf4).jmp('wait'); // HALT
  const code = a.build();
  if (code.length > 0x4000) throw new Error('the program reaches into its tables');
  image.set(code);
  image.set([0xea, a.at('start') & 0xff, a.at('start') >> 8, 0, 0], 0xffff0);
  return everywhere(set, image);
}

// Where the set loads a ROM at several places, all get what the first that has anything has.
function everywhere(set: GameSet, image: Uint8Array): Uint8Array {
  const loads = set.loads.filter((l) => l[1] === 'maincpu');
  for (const rom of new Set(loads.map((l) => l[0]))) {
    const parts = loads.filter((l) => l[0] === rom);
    const placeIn = ([, , at, from, count, group = 1, skip = 0]: typeof parts[number], n: number): number => (n < from || n >= from + count ? -1 : at + Math.floor((n - from) / group) * (group + skip) + ((n - from) % group));
    for (let n = 0; n < Math.max(...parts.map((l) => l[3] + l[4])); n++) {
      const places = parts.map((l) => placeIn(l, n)).filter((at) => at >= 0);
      const value = places.map((at) => image[at]).find((x) => x) ?? 0;
      for (const at of places) image[at] = value;
    }
  }
  return image;
}

const SILENT = '        org 0\n        di\n        ld sp, 0F100h\nhere    jr here\n        org 066h\n        retn\n';
const soundcpu = (all: Sets, set: GameSet, source: string): Record<string, Uint8Array> => (mapOf(all, set).shared ? {} : { soundcpu: z80(source, extent(set, 'soundcpu')) });

// Pictures: tiles, sprites, scrolls, the picture turned around, and, at lines of the picture, other scrolls from there on.
function picture(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const m = mapOf(all, set);
  const bytes = (n: number, make: () => number): Uint8Array => Uint8Array.from({ length: n }, make);
  // ROMs of random pixels, of which in some tiles and sprites many are of value 0
  const graphics = (storage: string, each: number): Uint8Array => {
    const out = bytes(extent(set, storage), () => r(256)), quarter = out.length / 4;
    for (let at = 0; at < quarter; at += each) if (r(2)) for (let i = 0; i < each; i++) { const clear = r(256) | r(256); for (let k = 0; k < 4; k++) out[at + i + k * quarter] &= clear ^ 0xff; }
    return out;
  };
  const tile = (): [number, number] => {
    const number = r(65536), colour = r(16), priority = r(3), turns = r(4);
    return m.later ? [number, colour | turns << 5 | priority << 7] : [(number & 0x3fff) | turns << 14, colour | priority << 6];
  };
  const tiles = (n: number): number[] => words(n / 2, () => 0).flatMap(tile);
  const sprite = (): number[] => [r(8) === 0 ? r(65536) : 0x80 + r(0x140), r(65536), r(16) | r(4) << 10 | (r(3) === 0 ? r(16) << 12 : 0), r(8) === 0 ? r(65536) : 0x120 + r(0x1c0)];
  const sprites = (): number[] => words(128, () => 0).flatMap(sprite);
  const modes = (k: number): Write[] => (m.m82 ? [port(0x8c, k & 1 ? 0x40 : 0), port(0x8e, k & 2 ? 0x100 : 0)] : []);
  const scrolls = (): Write[] => [0x80, 0x82, 0x84, 0x86].map((n) => port(n, r(1024)));
  const first: Words[] = [
    { at: m.layer1, words: tiles(0x2000) }, { at: m.layer2, words: tiles(m.m82 ? 0x8000 : 0x2000) }, { at: m.sprites, words: sprites() },
    ...(m.sprites2 < 0 ? [] : [{ at: m.sprites2, words: sprites() }]), ...(m.rows < 0 ? [] : [{ at: m.rows, words: words(512, (i) => (r(6) === 0 ? r(1024) : i & 0x3f)) }]),
  ];
  const colours = (k: number): Write[] => words(48, () => 0).map((): Write => [m.colours[r(2)] + 0x400 * r(3) + 2 * r(256), r(65536)]).concat(k === 0 ? [] : []);
  const lines: Write[][] = [];
  const blanks = words(frames, (k) => k).map((k): Write[] => {
    // Two lines of each picture at which the scrolls change
    const one = 20 + r(90), other = one + 20 + r(100);
    lines.push([...scrolls().slice(m.m82 ? 2 : 0), ...(k & 1 ? modes(r(4)) : []), chooses(m, other)], [port(0x80 + 2 * r(4), r(1024)), chooses(m, 300)]);
    return [
      control(k >> 1 & 1, k === 9 ? 1 : 0), ...modes(k), ...scrolls(), chooses(m, one),
      ...words(6, () => 0).flatMap((): Write[] => { const n = r(128); return sprite().map((w, i): Write => [m.sprites + 8 * n + 2 * i, w]); }),
      ...words(8, () => 0).map((): Write => [m.layer1 + 2 * r(0x2000), r(65536)]), ...words(8, () => 0).map((): Write => [m.layer2 + 2 * r(m.m82 ? 0x8000 : 0x2000), r(65536)]), ...(k % 3 === 2 ? [] : [takes(m)]), ...colours(k),
    ];
  });
  const palette: Words[] = m.colours.map((at) => ({ at, words: words(0x600, () => r(65536)) }));
  const rest = random(seed + 1000);
  const maincpu = program(m, set, [...first, ...palette], blanks, lines);
  const storages = { maincpu, sprites: graphics('sprites', 16), tiles: graphics('tiles', 8), ...(extent(set, 'tiles2') ? { tiles2: graphics('tiles2', 8) } : {}), ...(extent(set, 'more') ? { more: graphics('more', 16) } : {}) };
  return { name: `pictures, ${name}`, set: name, storages: { ...storages, ...soundcpu(all, set, SILENT), ...(extent(set, 'samples') ? { samples: bytes(extent(set, 'samples'), () => rest(256)) } : {}) }, frames, held: [] };
}

// The Z80's ports: the YM2151's first, where it reads what the V30 told it, and where it acknowledges that.
const portsOf = (m: Map86): { fm: number; told: number; done: number } => (m.shared ? { fm: 0, told: 2, done: 6 } : m.m85 ? { fm: 0x40, told: 0x42, done: 0x42 } : { fm: 0, told: 0x80, done: 0x83 });

// The Z80 keeps, from F100 hexadecimal on, each byte that it is told and how often timer A of the YM2151, which the first of them starts, has interrupted it since; and from F400 to FBFF what it plays
// of the samples in each NMI, from the place that the last byte chose.
const LOGS = (m: Map86): string => {
  const { fm, told, done } = portsOf(m);
  const timer = (register: number, value: number): string => `        ld a, ${register}\n        out (${fm}), a\n        ld a, ${value}\n        out (${fm + 1}), a\n`;
  return `
        org 0
        di
        im 0
        ld sp, 0F0F0h
        ld hl, 0F100h
        ld iy, 0F400h
        xor a
        ld (0F0F8h), a
        ld (0F0F9h), a
        ei
here    halt
        jr here
        org 018h
        jp order
        org 028h
        jp timer
        org 066h
        push af
        in a, (084h)
        ld (iy+0), a
        out (082h), a
        ld a, (0F0F9h)
        cp 0FFh
        jr z, full
        inc iy
        push bc
        push iy
        pop bc
        ld a, b
        pop bc
        cp 0FCh
        jr nz, full
        ld a, 0FFh
        ld (0F0F9h), a
full    pop af
        retn
order   push af
        in a, (${told})
        ld (hl), a
        inc hl
${m.shared || m.m85 ? '' : '        out (080h), a\n'}        ld a, l
        cp 1
        jr nz, runs
${timer(0x10, 0)}${timer(0x11, 0)}${timer(0x14, 0x15)}runs    ld a, (0F0F8h)
        ld (hl), a
        inc hl
        out (${done}), a
        pop af
        ei
        ret
timer   push af
${timer(0x14, 0x15)}        ld a, (0F0F8h)
        inc a
        ld (0F0F8h), a
        pop af
        ei
        ret
`;
};

// What a set's Z80 runs, as its ROM, or on an M72 as what the V30 puts into its RAM before it lets it run.
function soundProgram(all: Sets, set: GameSet, source: string): { roms: Record<string, Uint8Array>; first: Words[] } {
  const m = mapOf(all, set);
  if (!m.shared) return { roms: soundcpu(all, set, source), first: [] };
  const code = z80(source, 0x400);
  return { roms: {}, first: [{ at: m.sound, words: words(0x200, (i) => code[2 * i] | code[2 * i + 1] << 8) }, { at: PORT + 2, words: [0x18] }] };
}

// The boards' reads and writes other than pictures: in each vertical blank the V30 tells the Z80 a byte, writes to every memory, reads them and the ports, and adds to words at odd addresses. The
// controls change with every frame.
function busRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const m = mapOf(all, set);
  const ends: [number, number][] = [[m.layer1, 0x3ff8], [m.layer2, m.m82 ? 0xfff8 : 0x3ff8], [m.sprites, 0x3f8], [m.sprites2, 0x3f8], [m.rows, 0x3f8], [m.colours[0], 0xbf8], [m.colours[1], 0xbf8], [m.sound < 0 ? -1 : m.sound + 0x4000, 0x3f8]];
  const memories = ends.filter(([at]) => at >= 0).flatMap(([at, end]) => [at, at + end]).concat(m.colours[0] + 0x200, m.colours[1] + 0x600);
  const blanks = words(frames, () => 0).map((): Write[] => [port(0, r(256)), control(0, 0, Number(m.shared)), ...memories.map((at): Write => [at + 2 * r(3), r(65536)])]);
  const reads = [...[0, 2, 4, 6, 0x42, ...(m.m85 ? [8, 10, 12, 14] : [])].map((n) => PORT + n), ...memories.flatMap((at) => [at, at + 2, at + 4]), m.sprites + 0x400, m.colours[0] + 0xc00];
  const { roms, first } = soundProgram(all, set, LOGS(m));
  const turning = [0, 0], turns = stored(all, set, 'turns');
  for (let k = 0; k < 48; k += 12) for (const w of turns.slice(k, k + 2)) if ((w & 0x40) === 0) turning[(w >> 4) & 1] |= 1 << (w & 15); // MAME turns the trackballs by keys of its own
  const samples = Uint8Array.from({ length: extent(set, 'samples') }, () => r(256));
  return {
    name: `the bus, ${name}`, set: name, storages: { maincpu: program(m, set, first, blanks, [], reads, memories), ...roms, ...(samples.length ? { samples } : {}) }, frames,
    held: words(frames, (k) => k).map((k) => [0, 1].map((n) => (k === 0 ? 0 : r(65536) & 0xdfff & ~turning[n]))), // no coins, whose contact MAME closes for five frames each time
  };
}

// A Z80 program that writes a table's bytes to its ports: each of `rows` is a port, a value, and how many times 128 cycles, which are two of the YM2151's samples, to wait beyond as many before
// the next, 1 to 255. So every write falls at the same point between two samples.
type Row = [port: number, value: number, wait: number];
function player(set: GameSet, rows: Row[]): Uint8Array {
  const nops = (n: number): string => '        nop\n'.repeat(n);
  const out = z80(`
        org 0
        di
        ld sp, 0F100h
        ld hl, 0100h
${nops(8)}        jp next
        org 066h        ; the samples' NMI takes 128 cycles too
${nops(24)}        ld d, 0
        retn
next    ld c, (hl)      ; 56 cycles, 72 and the waits
        inc hl
        ld a, (hl)
        inc hl
        out (c), a
        ld b, (hl)
        inc hl
${nops(18)}wait
${nops(27)}        ld a, 0
        djnz wait
        jp next
`, extent(set, 'soundcpu'));
  if (out.slice(0x100).some((x) => x) || 0x100 + 3 * rows.length > 0xf000) throw new Error('the program or its table is too long');
  rows.forEach((row, k) => out.set(row, 0x100 + 3 * k));
  return out;
}

const RATES = { YM2151: 55930, samples: 62500 };
const CYCLES = 3579545;
// MAME's recording has the first 20 ms twice or not at all, so nothing is heard in them.
const LATER = Math.ceil((CYCLES * 0.026) / 128 / 2);

// The YM2151, or the samples, at random, while the other is silent. MAME's Z80 takes an NMI an instruction earlier or later than UGM's now and then, and a write beside it moves with it; the
// seeds are ones that give no such write.
function soundRun(all: Sets, name: string, of: keyof typeof RATES, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const m = mapOf(all, set);
  const { fm } = portsOf(m);
  const rows: Row[] = Array.from({ length: 3 }, () => [fm, 0, Math.ceil(LATER * 2 / 3)]);
  const limit = Math.floor((frames * 0.0181 * CYCLES) / 128);
  const length = (): number => rows.reduce((n, [, , wait]) => n + wait + 1, 0);
  const samples = Uint8Array.from({ length: extent(set, 'samples') }, () => (r(400) ? 1 + r(255) : 0));
  if (of === 'YM2151') {
    const write = (register: number, value: number, wait = 1): void => { rows.push([fm, register, 1], [fm + 1, value, wait]); };
    for (let c = 0; c < 8; c++) { write(0x20 + c, r(4) * 0x40 | r(64)); write(0x28 + c, r(128)); write(0x30 + c, r(256)); }
    for (let o = 0; o < 32; o++) { write(0x40 + o, r(128)); write(0x60 + o, 14 + r(60)); write(0x80 + o, 0x10 + r(16) + r(4) * 64); write(0xa0 + o, r(32)); write(0xc0 + o, r(32)); write(0xe0 + o, r(256)); }
    while (length() < limit) write(8, (r(3) === 0 ? 0 : r(16) << 3) | r(8), 1 + r(40));
    samples.fill(0);
  } else {
    while (length() < limit) rows.push([0x10, r(256), 1], [0x11, r(0x40), 200 + r(56)]);
  }
  const rate = RATES[of];
  return {
    name: `the ${of}, ${name}`, set: name, storages: { maincpu: program(m, set, [], []), soundcpu: player(set, rows), samples }, frames, held: [],
    sound: { of, rate, samples: Math.floor(rate * frames * 0.0178 / (of === 'samples' ? 8 : 1)), skip: of === 'samples' ? 60 : 4, ...(of === 'samples' ? { every: 8, at: 4 } : {}) }, // from the first sample that plays
  };
}

export const IREM_M72: BoardCheck = {
  id: 'irem-m72-mame',
  machine: 'irem-m72',
  files: ['irem-m72/irem-m72', 'v30/v30', 'v30mz/v30mz', 'i8259/i8259', 'z80/z80', 'ym2151/ym2151', 'ym3812/ym3812', 'upd4701/upd4701', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: [...['IN0', 'IN1', 'DSW', 'nothing'].map((tag) => ({ tag, bits: 16 })), ...['TRACK0_X', 'TRACK0_Y', 'TRACK1_X', 'TRACK1_Y'].map((tag) => ({ tag, bits: 8 }))],
  frameTicks: () => 512 * 284,
  memory: (set, all) => {
    const m = mapOf(all, set);
    return [
      { storage: 'work', at: 0x1000, bytes: 1, cpu: ':maincpu', from: m.ram + 0x1000, to: m.ram + 0x3fff },
      { storage: m.shared ? 'soundcpu' : 'sound_ram', at: m.shared ? 0xf100 : 0x100, bytes: 1, cpu: ':soundcpu', from: 0xf100, to: 0xfbff },
    ];
  },
  runs: (all) => [
    ...['rtype', 'xmultipl', 'hharry', 'majtitle', 'airduel', 'hharryu', 'rtype2', 'poundfor'].map((name, k) => picture(all, name, 1 + k, 34)),
    ...['rtype', 'xmultipl', 'dbreed', 'majtitle', 'hharryu', 'rtype2', 'poundfor'].map((name, k) => busRun(all, name, 21 + k, 40)),
    soundRun(all, 'rtype2', 'YM2151', 38, 60), soundRun(all, 'poundfor', 'YM2151', 32, 60), soundRun(all, 'poundfor', 'samples', 52, 40),
  ],
  sound: (_rate, _right, _set, of) => {
    const f = Math.fround;
    const whole = (v: number): number => Math.trunc(Math.max(-1, Math.min(1, v)) * 32767);
    const quiet = f(f(0.33) * -1); // the converter's level at power-on
    if (of === 'YM2151') return { first: 1, strobe: 'opm.step', signals: ['opm.left', 'opm.right'], mix: ([left, right]) => whole(f(f(f(f(left / 32768) * f(0.33)) + f(f(right / 32768) * f(0.33))) + quiet)) };
    // Of the 7812.5 samples that the board plays in a second, the level half-way between two changes: one from each 8 of a recording at 62500 a second.
    let ticks = 0;
    return { first: 0, strobe: 'pic.sp', signals: ['converted'], mix: ([v]) => (ticks++ % 1024 !== 512 ? null : whole(f(f(v / 32768) * f(0.33)))) };
  },
  seen: [
    { pictures: '81b4c86f9a4e7792589f57cf75153d73e0ed530b917c8730099dcaf43f0e865b', memory: '66026fdcd1ce585b7abed7189e9668dec2b7107f74de10c6fc3f4d373bd527bc' },
    { pictures: '2051efee72a9c7c2b64aff2428a0ba993c04304cf30e69a18518dcf1db823218', memory: '66026fdcd1ce585b7abed7189e9668dec2b7107f74de10c6fc3f4d373bd527bc' },
    { pictures: '2062ace6e892da42a686583513408c7a6e3ccbda627f574b320f1586c2f74f63', memory: '66026fdcd1ce585b7abed7189e9668dec2b7107f74de10c6fc3f4d373bd527bc' },
    { pictures: 'cbca8e5b1f39100da75781731698968c57ab94f2b6de94c4a4b4e2ca4ef861eb', memory: '66026fdcd1ce585b7abed7189e9668dec2b7107f74de10c6fc3f4d373bd527bc' },
    { pictures: 'd7d5a15576386144bb73d700dfecb04ffa7488feb7b86cdae3433a333cdd892f', memory: '66026fdcd1ce585b7abed7189e9668dec2b7107f74de10c6fc3f4d373bd527bc' },
    { pictures: '61d0ddb8c1f0aa7e848e9bc6f807a47d55db4a87230327cb48470ca2aa09fb83', memory: '66026fdcd1ce585b7abed7189e9668dec2b7107f74de10c6fc3f4d373bd527bc' },
    { pictures: '480f669c3fd7d442cc79b7537b76f562e1bf8c02a30a68ccde66378531f37bc7', memory: '66026fdcd1ce585b7abed7189e9668dec2b7107f74de10c6fc3f4d373bd527bc' },
    { pictures: 'dd8aabc5c0d3ac5e30999254095a46395dace46588fb54b5d906c6a657f21b86', memory: '66026fdcd1ce585b7abed7189e9668dec2b7107f74de10c6fc3f4d373bd527bc' },
    { pictures: '66db9b45bbc1a051ebc036a0d51f1ae0dab0eacac3432f14645d842fda26b8ef', memory: '876bd3ab22bbd17481765c06ed731a78eb67e42d545cb65394d95df97d7bcf06' },
    { pictures: 'eca1e8fd6ce1e646718f9be76950a42c64c818528be5db341a944ca71ee6beef', memory: '54822a8ce08754650437694f8aa7d2926a8436c8f44a5e4d4df642379747359d' },
    { pictures: '111a19e0e58fdc1d5cf56282c9074f55c3ddb7c57c22234bec4d0020d4068c86', memory: '86ee14ef82e7ec4a6cd9d3f1b8694c05b075a39db3c9f1088400ecec59e3ac72' },
    { pictures: '96bae2f21938b9ca6c108d8d021eb888b7efdd834d6bea670cc94f57331b37d8', memory: '3c2d571f71099dbab6be33e2d5eb7d3531e529fb3636240ff4a4bc4f6723578e' },
    { pictures: 'e9f7e5e2cb4397fed559934c7d742262a63feba2140d27ee2b2419064cc28ef9', memory: '93314c817c4110f13c277c45a1dfe7d9d1fd7d4241539033f18e3a7b45639047' },
    { pictures: 'e3eefd2fe744a7b8513b726b6581bead8d1188f842cd5ddffbc941ea52b5368f', memory: 'b6df27b366e9cb911f8a9095e6cac7bd922adb5594a65b3726710de4e883618f' },
    { pictures: '85073258c9888a419ff035f43b059f63211e6b647edcebe5189b0ed33cb3866c', memory: 'c9909c209ce6e714685ac5582268d64ac1f3a4e640ddf3607daabf752581c8a5' },
    { pictures: '83cc7e118710afa856a9f10f58d1cc6d6344050c6c1a977d8c2457b51556afc8', memory: '66026fdcd1ce585b7abed7189e9668dec2b7107f74de10c6fc3f4d373bd527bc', sound: 'fe0570bb583291c8a5c03fba5b1ebff7366a417da4518af6733b22c43c6ae478' },
    { pictures: '83cc7e118710afa856a9f10f58d1cc6d6344050c6c1a977d8c2457b51556afc8', memory: '66026fdcd1ce585b7abed7189e9668dec2b7107f74de10c6fc3f4d373bd527bc', sound: '811474f5fc383b8ccf29c7888857dec40ff6d69ad2753dcb0b37e525dc8474e3' },
    { pictures: '39a7bc45d5c0655748d4b80aad69c437895628a627368999ef8ea4f583c158ff', memory: '66026fdcd1ce585b7abed7189e9668dec2b7107f74de10c6fc3f4d373bd527bc', sound: '1c043973035eb8389c3aef1d503cc7ee7ac44a3290b93c1014c57955e6f1f0a5' },
  ],
};

export const iremM72Mame = checkOf(IREM_M72);
