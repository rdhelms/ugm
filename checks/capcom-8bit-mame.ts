// Capcom's 8-bit boards (machines/capcom-8bit) against MAME's own drivers for them, as checks/mame-board.ts compares a board:
// programs of UGM's own for the Z80s and the MC6809, with tiles, maps and colours that UGM makes. The programs find the board's
// things where the set's own memory map has them. The YM2203 itself is checked by checks/ym2203-ymfm.ts; here are its FM
// channels as the board has them, and the MSM5205.

import { assemble6809 } from './asm6809.ts';
import { assembleZ80 } from './z80asm.ts';
import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import { random } from './m68k-blanks.ts';
import type { Sets } from '../web/sets.ts';

type Write = [address: number, value: number];

const NEW = 96; // bytes copied in each vertical blank

// Where the set's board has what, out of its storage `board` (capcom-8bit.ugm).
function mapOf(all: Sets, name: string) {
  const set = setOf(all, name);
  const board = all.data[set.data.find((i) => all.data[i][0] === 'board')!][1];
  const page = (kind: number): number => 256 * board.indexOf(kind); // below 0: it has none
  const registers = (from: number, what: (n: number) => boolean): number[] =>
    board.slice(from, from + 128).flatMap((n, i) => (n !== 0 && what(n) ? [page(8 + (i >> 4)) + (i & 15)] : []));
  const write = (what: number): number | null => registers(384, (n) => n === what)[0] ?? null;
  return {
    set, ram: page(3), bank: page(2), characters: page(4), tiles: page(5), high: page(6), low: page(7), write, reads: registers(256, () => true),
    is6809: set.root === 'capcom_6809', smoke: set.root.includes('BOARD = 0'), speech: set.root === 'capcom_speech',
  };
}
type Places = ReturnType<typeof mapOf>;
const coloursOf = (m: Places): number => (m.high < 0 ? 0 : m.is6809 ? 256 : 1024);
const black = (m: Places) => (m.high < 0 ? [] : [m.high, m.low].map((to) => ({ to, bytes: Array<number>(coloursOf(m)).fill(0) })));
const spritesOf = (m: Places): number => m.ram + (m.smoke ? 0x1000 : 0x1e00);

const z80 = (source: string, length = 0x8000): Uint8Array => assembleZ80(new Map([['p.asm', source]]), 'p.asm').memory.slice(0, length);
const SILENT = z80('        org 0\n        di\nhere    jr here\n');

// What the game's processor does: copies `first`; then in each vertical blank makes the writes of `blanks[k].now`, copies NEW
// bytes of the ROM, and makes the writes of `blanks[k].later`; then adds what it reads at each of `reads` to a byte of its
// RAM, turned by one bit. `first` holds the bytes to be copied, and so do the blanks; `rest` gives the bytes of the ROM elsewhere.
type Blank = { now: Write[]; copy?: { to: number; bytes: number[] }; later?: Write[] };
function gameProgram(m: Places, first: { to: number; bytes: number[] }[], blanks: Blank[], reads: number[] = [], rest: () => number = () => 0): Uint8Array {
  const out: number[] = [];
  const base = m.is6809 ? 0x6000 : 0x200;
  const here = (): number => base + out.length;
  const word = (n: number): number[] => (m.is6809 ? [n >> 8, n & 0xff] : [n & 0xff, n >> 8]);
  const kept = (bytes: number[]): number => { const at = here(); out.push(...bytes); return at; };
  const copies = kept0(first.map(({ to, bytes }) => [kept(bytes), to, bytes.length]).concat([[0, 0, 0]]).flat());
  function kept0(words: number[]): number { return kept(words.flatMap(word)); }
  const froms = blanks.map((b) => (b.copy ? kept(b.copy.bytes) : 0));
  const list = kept0(reads);
  const table = here();
  const writes = (all: Write[] = []): void => { for (const [a, v] of all) out.push(...word(a), v); out.push(0, 0); };
  blanks.forEach((b, k) => {
    writes(b.now);
    out.push(...word(froms[k]), ...word(b.copy?.to ?? 0));
    writes(b.later);
  });
  for (let k = 0; k < 8; k++) out.push(0); // and one more blank, in which nothing is done
  const results = m.ram + 0x100;
  if (m.is6809) {
    const code = assemble6809(`
        .org $f800
start:  ORCC #$50
        LDS #$0100
        LDU #${copies}
fill:   LDX ,U++
        LDY ,U++
        LDD ,U++
        BEQ ready
        PSHS D
byte:   LDA ,X+
        STA ,Y+
        LDD ,S
        SUBD #1
        STD ,S
        BNE byte
        PULS D
        BRA fill
ready:  LDU #${table}
        STU $0002
        ANDCC #$ef
wait:   BRA wait
blank:  LDU $0002
next:   LDX ,U++
        BEQ copy
        LDA ,U+
        STA ,X
        BRA next
copy:   LDY 2,U
        LDX ,U++
        LBEQ late
${'        LDD ,X++\n        STD ,Y++\n'.repeat(NEW / 2)}
late:   LEAU 2,U
more:   LDX ,U++
        BEQ read
        LDA ,U+
        STA ,X
        BRA more
read:   STU $0002
        LDX #${list}
        LDY #${results}
        BRA check
one:    LDA ,Y
        LSLA
        ADCA #0
        ADDA [,X++]
        STA ,Y+
check:  CMPX #${list + 2 * reads.length}
        BNE one
        RTI
        .org $fff8
        .word blank, 0, 0, start
`);
    const rom = Uint8Array.from({ length: extent(m.set, 'maincpu') }, rest);
    if (here() > 0xf800) throw new Error(`${m.set.name}: the tables end at ${here()}`);
    rom.set(out, base);
    for (const [a, b] of code) rom[a] = b;
    return rom;
  }
  const rom = Uint8Array.from({ length: extent(m.set, 'maincpu') }, rest);
  if (here() > 0x8000) throw new Error(`${m.set.name}: the tables end at ${here()}`);
  rom.set(z80(`
        org 0
        di
        ld sp, ${m.ram + 0x100}
        jp start
        org 0x10
        jp blank
        org 0x38
        jp blank
start   ld hl, ${copies}
fill    ld e, (hl)
        inc hl
        ld d, (hl)
        inc hl
        push de
        ld e, (hl)
        inc hl
        ld d, (hl)
        inc hl
        ld c, (hl)
        inc hl
        ld b, (hl)
        inc hl
        ld a, b
        or c
        jr z, ready
        ex (sp), hl
        ldir
        pop hl
        jr fill
ready   pop hl
        ld hl, ${table}
        im 0
        ei
${m.write(6)! >= 0xf800 ? `        ld a, 9\n        ld (${m.write(6)}), a\n` : ''}wait    halt
        jr wait
blank   ld e, (hl)
        inc hl
        ld d, (hl)
        inc hl
        ld a, d
        or e
        jr z, copy
        ld a, (hl)
        inc hl
        ld (de), a
        jr blank
copy    ld c, (hl)
        inc hl
        ld b, (hl)
        inc hl
        ld e, (hl)
        inc hl
        ld d, (hl)
        inc hl
        ld a, b
        or c
        jp z, late
        push hl
        ld h, b
        ld l, c
${'        ldi\n'.repeat(NEW)}        pop hl
late    ld e, (hl)
        inc hl
        ld d, (hl)
        inc hl
        ld a, d
        or e
        jr z, read
        ld a, (hl)
        inc hl
        ld (de), a
        jr late
read    push hl
        ld hl, ${list}
        ld de, ${results}
        ld b, ${reads.length + 1}
        jr check
one     ld a, (de)
        rlca
        ld c, a
        push de
        ld e, (hl)
        inc hl
        ld d, (hl)
        inc hl
        ld a, (de)
        pop de
        add a, c
        ld (de), a
        inc de
check   djnz one
        pop hl
        ei
        ret
`, 0x200));
  rom.set(out, base);
  return rom;
}

// Pixels: each group of bytes `empty`, with one byte in part, or any.
function pixels(r: (below: number) => number, bytes: number, group: number, empty: number): Uint8Array {
  const out = new Uint8Array(bytes).fill(empty);
  for (let i = 0; i < bytes; i += group) {
    const how = r(8), one = r(256);
    if (how >= 3) for (let k = 0; k < group; k++) out[i + k] = how < 5 ? (r(2) ? one : empty) : r(256);
  }
  return out;
}

// The picture: tiles, characters and sprites at random, black until the colours come, some in each vertical blank; and from then on in
// each random scrolls, layers' switches, characters, tiles, colours and sprites.
function pictureRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const m = mapOf(all, name);
  const any = (count: number): number[] => Array.from({ length: count }, () => r(256));
  const sprites = spritesOf(m);
  const colours = coloursOf(m);
  const first = [...black(m), { to: m.characters, bytes: any(2048) }, ...(m.tiles < 0 ? [] : [{ to: m.tiles, bytes: any(2048) }]), { to: sprites, bytes: any(m.smoke ? 4096 : 512) }];
  const one = (what: number, value: number): Write[] => { const at = m.write(what); return at === null ? [] : [[at, value]]; };
  let upright = 1;
  const blanks: Blank[] = [{ now: [] }]; // an interrupt may already wait
  for (let k = 0; k < frames - 8; k++) {
    if (!m.smoke && !m.is6809 && r(4) === 0) upright = r(2);
    const from = k * NEW;
    const place = from < 2 * colours ? from : r(2 * colours - NEW + 1);
    blanks.push({
      now: [
        ...[2, 3, 4, 5].flatMap((f) => one(f, r(256))), ...one(7, r(4) === 0 ? r(256) : 0x30 | r(8)), ...one(8, 1), ...one(10, r(256)), ...one(11, r(256)),
        ...one(6, m.smoke ? (r(6) === 0 ? 0 : 0x80) | (r(4) << 2) : m.is6809 ? r(8) : 8 | upright | (r(4) << 1)),
        ...Array.from({ length: 3 }, (): Write => [m.characters + r(2048), r(256)]), ...(m.tiles < 0 ? [] : Array.from({ length: 3 }, (): Write => [m.tiles + r(2048), r(256)])),
        ...(m.smoke ? Array.from({ length: 24 }, (): Write => [sprites + 32 * r(128) + r(4), r(256)]) : []),
      ],
      ...(colours === 0 ? {} : { copy: { to: place < colours ? m.high + Math.min(place, colours - NEW) : m.low + Math.min(place - colours, colours - NEW), bytes: any(NEW) } }),
      ...(m.smoke ? {} : { later: Array.from({ length: 60 }, (): Write => [sprites + r(512), r(256)]) }),
    });
  }
  const roms = ['characters', 'tiles', 'sprites', 'far_tiles', 'map'].filter((x) => extent(m.set, x) > 0)
    .map((x): [string, Uint8Array] => [x, x === 'map' ? Uint8Array.from(any(extent(m.set, x))) : pixels(r, extent(m.set, x), 16, m.smoke || x === 'tiles' ? 0 : 0xff)]);
  return {
    name: `pictures, ${name}`, set: name, frames, held: [],
    storages: {
      maincpu: gameProgram(m, first, blanks), soundcpu: SILENT, ...(m.speech ? { speechcpu: SILENT } : {}), ...Object.fromEntries(roms),
      ...(m.smoke ? { proms: Uint8Array.from({ length: extent(m.set, 'proms') }, (_, i) => (i >= 0x300 && i < 0x400 && r(3) === 0 ? 15 : r(16))) } : {}),
    },
  };
}

// The processors' side: in each vertical blank the game's processor chooses a bank, writes to the scrolls, the memories and the
// sound's latch, and reads an address of every 1 KiB, the registers and the inputs. The sound Z80 keeps every new value of the latch, and
// counts its interrupts and its starts. Ghosts'n Goblins holds it still at first and once more, and lets it go in frames in which as many
// interrupts are to come in MAME, whose first vertical blank comes 8448 ticks earlier after power-on.
function busRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const m = mapOf(all, name);
  const memories = [m.characters, m.tiles, m.high, m.low].filter((x) => x >= 0);
  const readable = m.is6809 ? [m.characters, m.tiles] : memories;
  const reads = [
    ...m.reads, ...m.reads, ...Array.from({ length: m.is6809 ? 8 : 16 }, () => m.bank + r(m.is6809 ? 0x2000 : 0x4000)), ...readable.flatMap((at) => [0, 1, 2, 3, 4, 5].map((i) => at + i)),
    ...Array.from({ length: 16 }, () => (m.is6809 ? 0x7000 : 0x1000) + r(0x7000)), ...[0x400, 0x900, 0xe00, 0x1400, 0x1c00].map((i) => m.ram + i),
  ];
  const one = (what: number, value: number): Write[] => { const at = m.write(what); return at === null ? [] : [[at, value]]; };
  const blanks = Array.from({ length: frames }, (_, k): Blank => ({
    now: [
      ...one(6, m.smoke ? r(4) << 2 : m.is6809 ? r(5) : 9 | (r(4) << 1)), ...[2, 3, 4, 5, 10, 11].flatMap((f) => one(f, r(256))), ...(k >= 21 && k <= 23 ? [] : one(1, (37 * k + seed) & 255)),
      ...one(9, k < 9 || k === 21 || k === 22 ? 0 : 1), ...one(12, r(256)),
      ...memories.flatMap((at): Write[] => [[at + r(6), r(256)], [at + r(6), r(256)]]), ...[0x400, 0x900, 0xe00, 0x1400, 0x1c00].map((i): Write => [m.ram + i, r(256)]),
    ],
  }));
  const maincpu = gameProgram(m, [...black(m), ...memories.slice(0, m.tiles < 0 ? 1 : 2).map((to) => ({ to, bytes: Array.from({ length: 2048 }, () => r(256)) }))], blanks, reads, () => r(256));
  const soundcpu = z80(`
        org 0
        di
        ld sp, 0xc7f0
        ld hl, 0xc100
        inc (hl)
        ld hl, 0xc000
        ld c, l
        im 1
        ei
look    ld a, (0xc800)
        cp c
        jr z, look
        ld c, a
        ld (hl), a
        inc l
        jr look
        org 0x38
        push af
        ld a, (0xc101)
        inc a
        ld (0xc101), a
        pop af
        ei
        ret
`);
  return { name: `the bus, ${name}`, set: name, storages: { maincpu, soundcpu, ...(m.speech ? { speechcpu: SILENT } : {}) }, frames, held: Array.from({ length: frames }, () => [0, 1].map(() => r(65536))) };
}

// The two YM2203s' FM channels, keyed at random with random tones. The sound Z80 writes a table's bytes to them: each row its port, a
// value, and how many units of time to wait before the next. A unit is 1440 cycles, 10 of the chips' samples, so that every write
// falls at the same point between two samples. MAME gives each of its samples 18 times, the first of them mixed with the one before.
function musicRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const m = mapOf(all, name);
  const rows: [port: number, value: number, wait: number][] = [];
  const write = (chip: number, register: number, value: number, wait = 1): void => { rows.push([2 * chip, register, 1], [2 * chip + 1, value, wait]); };
  for (const chip of [0, 1]) {
    for (const c of [0, 1, 2]) {
      for (let o = c; o < c + 16; o += 4) { write(chip, 0x30 + o, r(128)); write(chip, 0x40 + o, r(40)); write(chip, 0x50 + o, 0x10 + r(16) + r(4) * 64); write(chip, 0x60 + o, r(32)); write(chip, 0x70 + o, r(32)); write(chip, 0x80 + o, r(256)); }
      write(chip, 0xa4 + c, r(64)); write(chip, 0xa0 + c, r(256)); write(chip, 0xb0 + c, r(64));
      write(chip, 0x28, 0xf0 | c);
    }
  }
  while (rows.length < 1000) write(r(2), 0x28, (r(3) === 0 ? 0 : r(16) << 4) | r(3), 1 + r(8));
  const soundcpu = z80(`
        org 0
        di
        ld sp, 0xc7f0
        ld hl, 0x1000
        ld d, 0xe0
${'        nop\n'.repeat(8)}next    ld e, (hl)
        inc hl
        ld a, (hl)
        inc hl
        ld (de), a
        ld c, (hl)
        inc hl
        ld b, (hl)
        inc hl
${'        nop\n'.repeat(6)}wait    dec bc
        ld a, b
        or c
        nop
        jr nz, wait
        jr next
`);
  rows.forEach(([port, value, wait], k) => { const n = (1440 * wait - 90) / 30; soundcpu.set([port, value, n & 0xff, n >> 8], 0x1000 + 4 * k); }); // a row takes 90 + 30 n cycles
  return {
    name: `the YM2203s' FM channels, ${name}`, set: name, frames, held: [], storages: { maincpu: gameProgram(m, [], [{ now: m.is6809 ? [[m.write(9)!, 1]] : [] }]), soundcpu, ...(m.speech ? { speechcpu: SILENT } : {}) },
    sound: { rate: 375000, samples: Math.floor((375000 / 18) * frames * 0.016), every: 18, at: 9 },
  };
}

// The MSM5205, which the speech Z80 gives a random sample in each of its interrupts, and now and then a reset. That Z80 has no RAM, so it never returns.
function speechRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const speechcpu = z80(`
        org 0
        di
        ld hl, 0x1000
        im 1
        ei
        halt
        org 0x38
        ld a, (hl)
        out (1), a
        inc hl
        ei
        halt
`);
  for (let i = 0x1000; i < 0x8000; i++) speechcpu[i] = i < 0x1004 || r(60) === 0 ? 0x80 | r(16) : r(3) === 0 ? r(16) : r(8) + 4;
  return {
    name: `the MSM5205, ${name}`, set: name, frames, held: [], storages: { maincpu: gameProgram(mapOf(all, name), [], []), soundcpu: SILENT, speechcpu },
    sound: { rate: 384000, samples: Math.floor(384000 * frames * 0.016) },
  };
}

const ALL = ['gng', 'gunsmoke', 'lwings', 'sectionz', 'trojan'];

export const CAPCOM_8BIT: BoardCheck = {
  id: 'capcom-8bit-mame',
  machine: 'capcom-8bit',
  files: ['capcom-8bit/capcom-8bit', 'z80/z80', 'm6809/m6809', 'ym2203/ym2203', 'ym2612/ym2612', 'ym3812/ym3812', 'ay38910/ay38910', 'msm5205/msm5205', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: ['SYSTEM', 'P1', 'P2', 'DSW1', 'DSW2', 'SERVICE', 'DSWA', 'DSWB'].map((tag) => ({ tag, bits: 8 })),
  frameTicks: () => 110000, // more than the longest
  memory: (set, all) => {
    const m = mapOf(all, set.name);
    return [
      { storage: 'board.ram', bytes: 1, cpu: ':maincpu', from: m.ram, to: m.ram + 0x1fff },
      { storage: 'board.sound_ram', bytes: 1, cpu: m.is6809 || m.smoke ? ':audiocpu' : ':soundcpu', from: 0xc000, to: 0xc7bf },
    ];
  },
  sound: (rate, _, set) => (rate === 384000
    ? { first: 0, strobe: 'voice.clock', signals: ['voice.level'], mix: ([v]) => Math.trunc(((4 * v) / 32768) * 32767) }
    : { first: 1, strobe: 'board.voice1.strobe', signals: ['board.voice1.fm', 'board.voice2.fm'], mix: ([a, b]) => Math.trunc((((a + b) * (set.root === 'capcom_6809' ? 0.2 : set.root.includes('BOARD = 0') ? 0.14 : 0.1)) / 32768) * 32767) }),
  runs: (all) => [
    ...ALL.map((name, k) => pictureRun(all, name, 11 + k, 50)), ...ALL.map((name, k) => busRun(all, name, 21 + k, 40)), ...['gng', 'gunsmoke', 'lwings'].map((name, k) => musicRun(all, name, 31 + k, 30)),
    speechRun(all, 'trojan', 41, 10),
  ],
  seen: [
    { pictures: '474418b16a2510a8bb4b41b9cdbfda5ae27ad8f89edfc22c034a503a8a1dc9e5', memory: 'ddcd8587059a3cfc645f371a68741d7f528c0ff3e2e836d97a3efe6137f01dc0' },
    { pictures: '6f00cab6edbed9df5e2efaea02fd76d8ce2343d77be928a80753fb7f60e2391f', memory: '1faf3f7c0320b8f796e2c4aa682154b010a33fd12720692740a8611d2f504f1f' },
    { pictures: '4e05f2f4d57af7625de5745ae2389189b7ab0066296e16af70ebcb43320c3725', memory: '22444a3dba702250abaadb4e72d046eef1ef59048a40ff50ac56a02927e94c45' },
    { pictures: '07a090f1b550d93fca3c80599773798f5deae31ae3382631498fbabd87b1e52d', memory: '140cc9537460daf5702ab65a3ef8cb2aab4edd622e87e97e9958703c5ec00eee' },
    { pictures: '8c82700d87960bf502a3b3cfd2a272e550e8360f10e12a544aed5098b97b44d1', memory: '160958c3ffbcbb9fe89ca0dc381fa724253820fa132dc5d949c8502b5244073f' },
    { pictures: 'cd70213f27e94268ef20d507d89e623def8b6baf5991674f8ef6ec6b4607320f', memory: 'c2e6eac4143a2d0f3806a45347bf3635cc7c313a8a896b1a5a19a7a434699990' },
    { pictures: 'cd70213f27e94268ef20d507d89e623def8b6baf5991674f8ef6ec6b4607320f', memory: '03b21def956fa6432b4961888b22c4d8e86e4b1d4879a0bafa75d179c0ad3dca' },
    { pictures: 'e6aa3323d1ffe648b52c2fcc3a7f250aed4ff56f1e109d700a4950f658dd3f57', memory: '7fbfb43633af54b8b5c7020a23ea62a410e7956eaf0d8686a911d1b6d069e171' },
    { pictures: 'e6aa3323d1ffe648b52c2fcc3a7f250aed4ff56f1e109d700a4950f658dd3f57', memory: '9c89cb687ddf993085b99cdaad29b24aa14df452bb397f4105faa388c5561727' },
    { pictures: 'e6aa3323d1ffe648b52c2fcc3a7f250aed4ff56f1e109d700a4950f658dd3f57', memory: '849492e02a6d5f97aa123e1c6920cf51564d9a728c3ec834eb2784ea152e1180' },
    { pictures: '6171b571f4e158b5ce3dab0e9c565caea7d77906b0dfe0b782c744a741b6c596', memory: '3c1b6459219c0ec34a635a3be51fd602337f0a488f81c338732e999346fd3a29', sound: 'a68e80118c78630f68fc7be3af6b5fe38f3f86d05eff96ab1a38bb5034b52337' },
    { pictures: '6171b571f4e158b5ce3dab0e9c565caea7d77906b0dfe0b782c744a741b6c596', memory: '831e39c56fe45350b7249d106bb352c83a4415ce2cdbd978db56b17f51396845', sound: 'cdd4a8181c64efe50515cdc19058f9c2bd806cd280b33c681228cf0e7c6e2cd2' },
    { pictures: '41c76c437440973716c485e1d9d969c2cca93ba85fe3146a6d4a775b8b336782', memory: '5aedeef3ddcb8b99aa5c626ee61802f28ade7342b8052026673fe1032902b2e4', sound: '1fc36b45b04674f563d6d7af4f9edc7acad6906f5bb7f1de1e40e64aef55a51d' },
    { pictures: '8df6d450b5a7cb358b9e8373af9fd9304e5912389c644f6c4bc66068380e88a3', memory: 'bfa3e8f85044437a3638681c336f745854c12b854d0d8862de69470ebf7f3f46', sound: 'c0c0b3985f65a3b073358158c21bd71f4419ca71a81698023c049407c82dd2e1' },
  ],
};

export const capcom8bitMame = checkOf(CAPCOM_8BIT);
