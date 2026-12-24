// Capcom's first arcade boards (machines/capcom-1984) against MAME's own drivers for them, as checks/mame-board.ts compares a board:
// programs of UGM's own for the Z80s and the 6809s, with pictures, colours, maps, tones and noise from random bytes.

import { assemble6809 } from './asm6809.ts';
import { assembleZ80 } from './z80asm.ts';
import { random } from './m68k-blanks.ts';
import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import type { Sets } from '../web/sets.ts';

type Random = (below: number) => number;
const z80 = (source: string): Uint8Array => assembleZ80(new Map([['p.asm', source]]), 'p.asm').memory;
const bytes = (r: Random, count: number): Uint8Array => Uint8Array.from({ length: count }, () => r(256));
const SILENT = z80('        org 0\n        di\nhere    jr here\n').slice(0, 0x100);

// What the programs know of the board of each set: where the picture's memories are, the registers that are written in each vertical blank with
// the bits that they take, the interrupt that the vertical blank gives, and how many cycles after it 1942's picture ends.
type Place = [at: number, length: number];
type Known = { memories: Place[]; registers: [at: number, mask: number][]; rst: number; late: number; reads: number[] };
const KNOWN: Record<string, Known> = {
  1942: { memories: [[0xd000, 0x800], [0xd800, 0x400], [0xcc00, 0x80]], registers: [[0xc802, 255], [0xc803, 255], [0xc804, 0x80], [0xc805, 255]], rst: 0x10, late: 1300, reads: [] },
  vulgus: { memories: [[0xd000, 0x800], [0xd800, 0x800], [0xcc00, 0x80]], registers: [[0xc802, 255], [0xc803, 255], [0xc902, 255], [0xc903, 255], [0xc804, 0x80], [0xc805, 255]], rst: 0x10, late: 0, reads: [0xc802, 0xc803, 0xc902, 0xc903] },
  exedexes: { memories: [[0xd000, 0x800], [0xf000, 0x1000], [0xf000, 0x1000]], registers: [[0xd800, 255], [0xd801, 255], [0xd802, 255], [0xd803, 255], [0xd804, 255], [0xd805, 255], [0xd807, 0x70], [0xc804, 0x80]], rst: 0x10, late: 0, reads: [] },
  higemaru: { memories: [[0xd000, 0x800], [0xd880, 0x80], [0xd900, 0x100]], registers: [[0xc800, 0x80]], rst: 0x08, late: 0, reads: [] },
};

// `turn` in every vertical blank, with HL at the next of the random bytes. The program counts what the interrupt that the vertical blank gives
// leaves, and passes over the other.
const program = (k: Known, start: string, turn: string): Uint8Array => z80(`
        org 0
        di
        jp begin
        org ${k.rst}
        jp blank
        org ${k.rst ^ 0x18}
        ei
        ret
        org 0x20
blank   ld a, 1
        ld (0xe000), a
        ei
        ret
begin   im 0
        ld sp, 0xeffe
${start}
        ld hl, 0x400
        ei
wait    halt
        ld a, (0xe000)
        or a
        jr z, wait
        xor a
        ld (0xe000), a
        ld b, ${Math.ceil(k.late / 13)}
${k.late ? '        djnz $\n' : ''}${turn}
        jp wait
`).slice(0, 0x400);

const next = (then: string): string => `        ld a, (hl)\n        inc hl\n${then}`;
const to = (address: number, mask = 255): string => next(`        and ${mask}\n        ld (${address}), a\n`);
// 64 bytes to a random place of the `length` bytes from `at` on, both multiples of 64.
const copy = ([at, length]: Place): string => `
${next(`        and ${(length - 1) >> 8}\n        add a, ${at >> 8}\n        ld d, a\n`)}
${next(`        and ${(length - 1) & 0xc0}\n        or ${at & 0xc0}\n        ld e, a\n`)}
        ld bc, 64
        ldir
`;

// The picture ROMs, in parts of 32 bytes: some all 0, some all 1, some of one byte here and there, the others random.
function pictures(r: Random, count: number): Uint8Array {
  const out = new Uint8Array(count);
  for (let i = 0; i < count; i += 32) {
    const how = r(8), one = r(256);
    for (let k = 0; k < 32; k++) out[i + k] = how < 2 ? 0 : how < 4 ? 255 : how < 6 ? (r(2) ? one : 0) : r(256);
  }
  return out;
}

const PICTURES = ['characters', 'tiles', 'near_tiles', 'sprites'];
const has = (all: Sets, name: string, storage: string): boolean => setOf(all, name).loads.some((l) => l[1] === storage);

// The storages of a run that shows pictures. The colours' ROMs have 4 bits in each byte, but for the first 32 of Higemaru's and Son Son's.
function pictured(all: Sets, name: string, r: Random): Record<string, Uint8Array> {
  const out = Object.fromEntries(PICTURES.filter((x) => has(all, name, x)).map((x) => [x, pictures(r, extent(setOf(all, name), x))]));
  if (name === 'exedexes') out.maps = bytes(r, 0x6000);
  out.proms = Uint8Array.from({ length: extent(setOf(all, name), 'proms') }, (_, i) => (i < 32 && !KNOWN[name]?.late && ['higemaru', 'sonson'].includes(name) ? r(256) : name === 'exedexes' && i >= 0x700 ? r(4) : r(16)));
  return out;
}

// The picture. In each vertical blank the program writes the registers, of which one turns the picture around now and then, and copies 64 bytes to each of the memories.
function pictureRun(all: Sets, name: string, seed: number): BoardRun {
  const r = random(seed);
  const k = KNOWN[name];
  const maincpu = bytes(r, extent(setOf(all, name), 'maincpu'));
  maincpu.set(program(k, '', k.registers.map(([at, mask]) => to(at, mask)).join('') + k.memories.map(copy).join('')), 0);
  return { name: `pictures, ${name}`, set: name, frames: 110, held: [], storages: { maincpu, ...(has(all, name, 'soundcpu') ? { soundcpu: SILENT } : {}), ...pictured(all, name, r) } };
}

// The bus: in each vertical blank the program reads the controls, writes and reads each memory, reads what a bank of 1942's ROM has, and gives the sound Z80 a
// byte. That one keeps the byte in each of its interrupts, and an EE each time it starts, which 1942's program has it do now and then.
function busRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const k = KNOWN[name];
  const keep = '        ld (de), a\n        inc de\n';
  const maincpu = bytes(r, extent(setOf(all, name), 'maincpu'));
  maincpu.set(program(k, '        ld de, 0xe100\n', `
${[0xc000, 0xc001, 0xc002, 0xc003, 0xc004, ...k.reads].map((at) => `        ld a, (${at})\n${keep}`).join('')}
${k.memories.map(([at, length]) => at + r(length)).map((at) => `${to(at)}        ld a, (${at ^ 1})\n${keep}        ld a, (${at})\n${keep}`).join('')}
${name === '1942' ? `${to(0xc806, 3)}        ld a, (${0x8000 + r(0x4000)})\n${keep}${to(0xc804, 0x10)}` : k.reads.map((at) => to(at)).join('')}
${has(all, name, 'soundcpu') ? to(0xc800) : ''}
`), 0);
  const soundcpu = z80(`
        org 0
        di
        im 1
        ld sp, 0x47fe
        jp begin
        org 0x38
        push af
        push hl
        ld a, (0x6000)
        call keep
        pop hl
        pop af
        ei
        ret
keep    ld hl, (0x4000)
        ld (hl), a
        inc hl
        ld (0x4000), hl
        ret
begin   ld a, (0x4001)
        or a
        jr nz, again
        ld hl, 0x4100
        ld (0x4000), hl
again   ld a, 0xee
        call keep
        ei
here    jr here
`).slice(0, 0x100);
  const held = Array.from({ length: frames }, (_, i) => [0, 1].map(() => (i === 0 ? 0 : r(65536) & 0xbfff))); // MAME stretches the service button's signal
  return { name: `the bus, ${name}`, set: name, storages: { maincpu, ...(has(all, name, 'soundcpu') ? { soundcpu } : {}) }, frames, held };
}

// Son Son's programs: `turn` in every vertical blank, with U at the next of the random bytes, and of the sound's 6809, whose ROM is E000-FFFF.
function m6809(length: number, at: number, r: Random | null, source: string): Uint8Array {
  const rom = r ? bytes(r, length) : new Uint8Array(length);
  for (const [a, b] of assemble6809(source)) rom[a - at] = b;
  return rom;
}
const sonSon = (r: Random, turn: string): Uint8Array => m6809(0x10000, 0, r, `
        .org $f800
start:  LDS #$0ffe
        LDU #$4000
        STU $0002
        LDU #$0100
        STU $0004
        ANDCC #$ef
wait:   BRA wait
blank:  LDU $0002
${turn}
        STU $0002
        RTI
        .org $fff8
        .word blank, 0, 0, start
`);
const QUIET_6809 = m6809(0x10000, 0, null, '        .org $e000\nstart:  BRA start\n        .org $fffe\n        .word start\n');

// As pictureRun: the scroll register, the picture's turn, 64 bytes of the tiles and all sprites.
function sonSonPictures(all: Sets, seed: number): BoardRun {
  const r = random(seed);
  const maincpu = sonSon(r, `
        LDA ,U+
        STA $3000
        LDA ,U+
        STA $3018
        LDA ,U+
        ANDA #7
        ADDA #$10
        LDB ,U+
        ANDB #$c0
        TFR D,Y
${'        LDD ,U++\n        STD ,Y++\n'.repeat(32)}
        LDY #$2020
${'        LDD ,U++\n        STD ,Y++\n'.repeat(48)}`);
  return { name: 'pictures, sonson', set: 'sonson', frames: 110, held: [], storages: { maincpu, soundcpu: QUIET_6809, ...pictured(all, 'sonson', r) } };
}

// As busRun: the sound's 6809 keeps each byte that its FIRQ brings, and an EE for each of its other interrupts.
function sonSonBus(seed: number, frames: number): BoardRun {
  const r = random(seed);
  const maincpu = sonSon(r, `
        LDX $0004
${[0x3002, 0x3003, 0x3004, 0x3005, 0x3006].map((at) => `        LDA ${at}\n        STA ,X+\n`).join('')}
${[0x1000 + r(0x800), 0x2020 + r(0x60)].map((at) => `        LDA ,U+\n        STA ${at}\n        LDA ${at ^ 1}\n        STA ,X+\n        LDA ${at}\n        STA ,X+\n`).join('')}
        STX $0004
        LDA ,U+
        STA $3010
        STA $3019
        LDB #30
later:  DECB
        BNE later
        LDA ,U+
        STA $3010
        STA $3019`);
  const soundcpu = m6809(0x10000, 0, null, `
        .org $e000
start:  LDS #$07fe
        LDX #$0100
        STX $0000
        ANDCC #$af
wait:   BRA wait
order:  PSHS A,X
        LDA $a000
        LDX $0000
        STA ,X+
        STX $0000
        PULS A,X
        RTI
clock:  ORCC #$50
        LDA #$ee
        LDX $0000
        STA ,X+
        STX $0000
        RTI
        .org $fff6
        .word order, clock, 0, 0, start
`);
  const held = Array.from({ length: frames }, (_, i) => [0, 1].map(() => (i === 0 ? 0 : r(65536) & 0xbfff)));
  return { name: 'the bus, sonson', set: 'sonson', storages: { maincpu, soundcpu }, frames, held };
}

// The sound: tones, and noise, of random periods and volumes. The program writes a table's bytes to the sound chips: each row is an
// address, a value, and how many times 32 cycles (on Son Son 8) to wait before the next. All takes a multiple of the time of a sample of every chip, so that
// each write falls at the same point between two samples. The runs begin after 26 ms of silence: MAME's recording gives one sample twice 20 ms after power-on.
// The AY-3-8910s' envelopes are left out, because MAME scales these boards' envelopes otherwise than their fixed levels.
function soundRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const own = name === 'higemaru';
  const rows: [address: number, value: number, wait: number][] = [];
  const ay = own ? [0xc801, 0xc803] : name === 'vulgus' ? [0x8000, 0xc000] : name === 'sonson' ? [0x2000, 0x4000] : [0x8000];
  const write = (at: number, register: number, value: number, wait = 1): void => { rows.push([at, register, 1], [at + 1, value, wait]); };
  const tones = name === 'exedexes' ? [0x8002, 0x8003] : [];
  if (tones.length) {
    // The SN76489s are turned off, and then brought to one state: until their first writes MAME's have the period 0, UGM's 1024. When the program writes the
    // period 1 between the 5120th step and the 6144th, both change each output in the same steps from then on.
    const all = (values: number[], wait: number): void => { for (const at of tones) for (const v of values) rows.push([at, v, 1]); rows.at(-1)![2] = wait; };
    all([0x9f, 0xbf, 0xdf, 0xff], 130);
    all([0x81, 0xa1, 0xc1, 0xe3], 250);
    all([0x9f], 250);
    all([0xe4], 1);
  }
  for (const at of ay) for (let k = 0; k < 14; k++) write(at, k, k === 7 ? r(64) : k >= 8 && k < 11 ? r(16) : k === 13 ? 0 : k < 6 && k % 2 ? r(4) : r(256));
  while (rows.length < 0x6e0) {
    const wait = 1 + r(200);
    if (tones.length && r(2)) {
      rows.push([tones[r(2)], 0x80 | r(128), 1]);
      if (r(2)) rows.push([rows.at(-1)![0], r(64), wait]);
    } else {
      const k = r(11);
      write(ay[r(ay.length)], k, k === 7 ? r(64) : k >= 8 ? r(16) : k < 6 && k % 2 ? r(4) : r(256), wait);
    }
  }
  const sound = { rate: 187500, samples: Math.floor(187500 * frames * 0.016) };
  if (name === 'sonson') {
    const soundcpu = m6809(0x10000, 0, null, `
        .org $e000
start:  LDX #4875
quiet:  LEAX -1,X
        BNE quiet
        LDY #$e400
next:   LDX ,Y++
        LDA ,Y+
        STA ,X
        LDB ,Y+
        BRN next
        NOP
wait:   DECB
        BRN next
        BNE wait
        BRA next
        .org $fffe
        .word start
`);
    rows.forEach(([at, value, wait], i) => soundcpu.set([at >> 8, at & 0xff, value, wait], 0xe400 + 4 * i));
    return { name: 'the sound, sonson', set: name, storages: { maincpu: sonSon(r, ''), soundcpu }, frames, held: [], sound };
  }
  const rom = z80(`
        org 0
        di
        ld bc, 3250
quiet   dec bc
        ld a, b
        or c
        jp nz, quiet
        ld b, 0
        ld hl, 0x400
        ld a, 0
        nop
        nop
        nop
next    ld e, (hl)
        inc hl
        ld d, (hl)
        inc hl
        ld a, (hl)
        inc hl
        ld (de), a
        ld c, (hl)
        inc hl
        ld a, 0
        nop
        nop
        nop
        nop
        nop
wait    dec bc
        ld a, b
        or c
        nop
        nop
        jp nz, wait
        jp next
`);
  const program = new Uint8Array(0x2000);
  program.set(rom.slice(0, 0x100));
  rows.forEach(([at, value, wait], i) => program.set([at & 0xff, at >> 8, value, wait], 0x400 + 4 * i));
  return { name: `the sound, ${name}`, set: name, storages: own ? { maincpu: program } : { maincpu: SILENT, soundcpu: program }, frames, held: [], sound };
}

// The volume of a channel of an AY-3-8910 at each of its 16 levels as MAME computes it for these boards, by the description's volume for it.
const RESISTANCES = [15950, 15350, 15090, 14760, 14275, 13620, 12890, 11370, 10600, 8590, 7190, 5985, 4820, 3945, 3017, 2345];
const VOLUMES = [0, 148, 193, 252, 343, 476, 639, 1040, 1283, 2101, 2909, 3863, 5161, 6539, 8656, 10922];
const share = RESISTANCES.map((ohms, level) => { const up = 1 / ohms + (level ? 1 / 800000 : 0); return up / (up + 1 / 8000000 + 1 / 1000); });
const LEVELS = new Map(VOLUMES.map((v, level) => [v, Math.fround(((share[level] - share[0]) / (share[15] - share[0]) - 0.25) * 0.5)]));

export const CAPCOM_1984: BoardCheck = {
  id: 'capcom-1984-mame',
  machine: 'capcom-1984',
  files: ['capcom-1984/capcom-1984', 'z80/z80', 'm6809/m6809', 'ay38910/ay38910', 'sn76489/sn76489', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: [...['SYSTEM', 'P1', 'P2'].map((tag) => ({ tag, bits: 8 }))],
  frameTicks: () => 51000, // more than the longest
  memory: (set) => (set.name === 'sonson' ? [
    { storage: 'ram', bytes: 1, cpu: ':maincpu', from: 0, to: 0xfef }, { storage: 'sound_ram', bytes: 1, cpu: ':audiocpu', from: 0, to: 0x7ef },
  ] : [
    { storage: 'ram', bytes: 1, cpu: ':maincpu', from: 0xe000, to: 0xefef },
    ...(set.name === 'higemaru' ? [] : [{ storage: 'sound_ram', bytes: 1 as const, cpu: ':audiocpu', from: 0x4000, to: 0x47ef }]),
  ]),
  // Each sample of the AY-3-8910s as it is one of their clock cycles after their step, before the program writes again. MAME has eight samples of the
  // SN76489s for one of these, and gives with it the mean of the eight that end two before it. It keeps the SN76489s silent until they are written, which
  // the program does first, to turn them off.
  sound: (_, __, set) => {
    const tones = set.name === 'exedexes';
    const outs = (tones ? ['psg1'] : ['psg1', 'psg2']).flatMap((psg) => ['out_a', 'out_b', 'out_c'].map((o) => `${psg}.${o}`));
    let count = 0;
    let last = [0, 0], sums = [0, 0];
    return {
      first: 0, strobe: 'psg1.clock', signals: [...outs, ...(tones ? ['tone1', 'tone2'].flatMap((x) => [0, 1, 2, 3].map((c) => `${x}.voice${c}`)) : [])],
      mix: (all) => {
        if (count % 8 === 0) { last = sums; sums = [0, 0]; }
        if (count >= 8 * 4945) all.slice(outs.length).forEach((v, i) => { sums[i >> 2] -= v / 32768; });
        if (count++ % 8 !== 1) return null;
        const parts = [...all.slice(0, outs.length).map((v) => LEVELS.get(v)! * Math.fround(tones ? 0.1 : set.name === 'sonson' ? 0.3 : 0.25)), ...(tones ? last.map((n) => Math.fround(n / 8) * Math.fround(0.36)) : [])];
        return Math.trunc(parts.reduce((n, v) => Math.fround(n + Math.fround(v)), 0) * 32767);
      },
    };
  },
  runs: (all) => [...Object.keys(KNOWN).map((name, k) => pictureRun(all, name, 121 + k)), ...Object.keys(KNOWN).map((name, k) => busRun(all, name, 131 + k, 60)), ...['vulgus', 'exedexes', 'higemaru'].map((name, k) => soundRun(all, name, 141 + k, 40)),
    sonSonPictures(all, 151), sonSonBus(152, 60), soundRun(all, 'sonson', 153, 40)],
  seen: [
    { pictures: '1f01a5e42e45e520b01a556d15d0352b194c242b1b1440091c344da496e97bee', memory: 'c8f733bfedbe68e83cd7b1a429ab3b91aa2603d5772ed5754163903795e07a9d' },
    { pictures: '3a069f329d11aa6adf0891384da74ec190fbc7fb714fada545774dd7b4cd9f66', memory: 'c8f733bfedbe68e83cd7b1a429ab3b91aa2603d5772ed5754163903795e07a9d' },
    { pictures: 'c6844de21134d60eeec31a21f985b4a56dd6e19fa3f6a460f7a71210bfd7878f', memory: 'c8f733bfedbe68e83cd7b1a429ab3b91aa2603d5772ed5754163903795e07a9d' },
    { pictures: '1a9d0e0da7a08d1588e1fb01660761b8616f79eb472c6b3b96bed34a76d349b7', memory: '9d4e9038bfe86a9c97688e56ccd91c848bbef20d631a7cce970645162bd478ef' },
    { pictures: '9d7fff07db9003d741aa36c2c4b7095e2697ca9f3bc900f29475a38f54217bf6', memory: '60daacd210e294b15e20fa33dabac6af0ab766df90494ce02aa6cfceccfca567' },
    { pictures: '9d7fff07db9003d741aa36c2c4b7095e2697ca9f3bc900f29475a38f54217bf6', memory: '6ea6a536b0eade206a545a905af735632cb2301049f467b2b30a470ede781325' },
    { pictures: '9d7fff07db9003d741aa36c2c4b7095e2697ca9f3bc900f29475a38f54217bf6', memory: '929d9054be8a8240053e7e4a3e53a5f0c0978541a723ae138f014e56dbcbda86' },
    { pictures: '9d7fff07db9003d741aa36c2c4b7095e2697ca9f3bc900f29475a38f54217bf6', memory: '5323202271378503cf7ec8475995501f351b556e1d9d5bb6a0d29e3086cda6fd' },
    { pictures: 'cd70213f27e94268ef20d507d89e623def8b6baf5991674f8ef6ec6b4607320f', memory: 'c8f733bfedbe68e83cd7b1a429ab3b91aa2603d5772ed5754163903795e07a9d', sound: 'd76fc94294ab9301309fb474c6150ca259dc1badae9a76d11088edb93e4c5375' },
    { pictures: 'cd70213f27e94268ef20d507d89e623def8b6baf5991674f8ef6ec6b4607320f', memory: 'c8f733bfedbe68e83cd7b1a429ab3b91aa2603d5772ed5754163903795e07a9d', sound: '260a390c05a5a788780ee046e27cee412f4df59ac73798e21fbfd5732c4cf3d0' },
    { pictures: 'cd70213f27e94268ef20d507d89e623def8b6baf5991674f8ef6ec6b4607320f', memory: '9d4e9038bfe86a9c97688e56ccd91c848bbef20d631a7cce970645162bd478ef', sound: '9f29541c95083c2b6e3eae014b25f0a0ea16e54782a0798b152b616c4176b15d' },
    { pictures: '812e27d4de5e12ac673dba239d7289172406a85ec0bda94df5e847976dd12f9b', memory: '7286f6826bd32a8b1e1c6694734cdb6a4dbc118c4d3feb0bd5337b13ff6c91bc' },
    { pictures: 'f81e4315ba59573b46cb89c1a84b32f64e198190d526dd83373ece62af27ed49', memory: '93c767b9eb558085516c41ac971e0699ea7ce999be2ec1e87bc189f3ba4e584b' },
    { pictures: '742da35e2a344d9b5270ebf6ed8729d3aafe424018649b66a09694c55ec1a209', memory: '6dc798d12e102454eb43b4be84b634fbc0b9ee2370f230b31b924c7288887eae', sound: 'c4075ce0512c0553bf4288e9ca56916fe3984acdf666842c23c1d107f2c7751f' },
  ],
};

export const capcom1984Mame = checkOf(CAPCOM_1984);
