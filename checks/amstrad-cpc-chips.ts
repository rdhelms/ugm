// The Amstrad CPC 6128 (machines/amstrad-cpc, root amstrad_cpc) against the whole CPC 6128 of floooh/chips
// (https://github.com/floooh/chips, zlib), at revision CHIPS_REVISION. The corpus is UGM's own: the programs below,
// which stand in the place of the computer's ROMs, assembled by z80asm.ts. Each run powers the computer on with one
// of them, holds the keys that the run names, and takes, LEAD T-states later and then every SAMPLE T-states, the
// FNV-1a hashes of the picture and of the 128 KiB of RAM. A program's writes to the RAM, and the places in the
// picture where the colours that it changes begin, show in which microsecond each of its instructions ran. Each run
// has the SHA-256 of its lines as floooh/chips gives them, driven by test/amstrad-cpc-chips-oracle.c;
// test/amstrad-cpc-chips.test.ts compiles floooh/chips at that revision (fetched at test time, never stored here)
// and requires that it gives exactly these hashes. The check runs each run on the WebAssembly tier. The unit of the
// result is one run.
//
// The oracle differs from floooh/chips in one line, which the test takes out: there an interrupt acknowledge starts
// the gate array's count of a character's four T-states anew, so that the picture would lose T-states at each
// interrupt. Not in the runs: register 5 of the 6845, whose lines floooh/chips marks as unfinished, and its
// interlaced pictures; and what a write to one of its registers does in the very character or row that the register
// names.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import { TEST_CARD } from './amstrad-cpc-test-card.ts';
import { assembleZ80 } from './z80asm.ts';

export const CHIPS_REVISION = '7ef8776f637a6424ac615da64de6b968b06de791';
export const FILES = [
  'machines/amstrad-cpc/amstrad-cpc.ugm', 'machines/ay38910/ay38910.ugm', 'machines/i8255/i8255.ugm', 'machines/mc6845/mc6845.ugm',
  'machines/upd765/upd765a.ugm', 'machines/tape-deck/tape-deck.ugm', 'machines/z80/z80.ugm',
];

// The T-states between two samples: three quarters of a picture and a few lines.
export const SAMPLE = 60004;
// Those before the first: more than the programs take to prepare the picture's RAM, and 3 T-states, to where neither the
// processor nor the picture writes.
export const LEAD = 800003;

export type Run = {
  name: string;
  samples: number;
  keys?: [number, number][]; // [row, bit] of the keyboard, held in every second sample
  program: string; // from address 0 on; `start` begins it, and `interrupt` is called at 0x38
  upper?: string; // the bytes of upper ROM 0 from 0xC000 on
};

// What every program begins with: the 6845 as the firmware sets it, random bytes in the picture's RAM, and colours.
const BEGIN = `
        org 0
        di
        xor a
        ld bc, 0
        ld de, 0
        ld hl, 0
        ld sp, 0xbff0
        im 1
        jp start
        defs 0x38 - $
        jp interrupt
; the registers of the 6845, from 15 down to 0, as the firmware sets them
crtc    ld hl, usual + 15
        ld bc, 0xbc0f
crtc1   out (c), c
        inc b
        ld a, (hl)
        out (c), a
        dec b
        dec hl
        dec c
        jp p, crtc1
        ret
usual   defb 63, 40, 46, 0x8e, 38, 0, 25, 30, 0, 7, 0, 0, 0x30, 0, 0, 0
; A: the next random number (the seed at 0xbffe)
random  push hl
        push de
        ld hl, (0xbffe)
        ld d, h
        ld e, l
        add hl, hl
        add hl, hl
        add hl, de
        inc hl
        ld (0xbffe), hl
        ld a, h
        xor l
        pop de
        pop hl
        ret
; the usual start
begin   ld bc, 0x7f89
        out (c), c
        ld bc, 0xf782
        out (c), c
        ld hl, 0x1234
        ld (0xbffe), hl
        call crtc
        ld hl, 0xc000
fill    call random
        ld (hl), a
        inc hl
        ld a, h
        cp 0xc4
        jr nz, fill
        ld de, 0xc400
        ld hl, 0xc000
        ld bc, 0x3c00
        ldir
        ld d, 0
inks    ld b, 0x7f
        out (c), d
        call random
        and 0x1f
        or 0x40
        ld b, 0x7f
        out (c), a
        inc d
        ld a, d
        cp 17
        jr nz, inks
        ret
; waits for the start of vsync
vsync   ld b, 0xf5
vsync1  in a, (c)
        rra
        jr c, vsync1
vsync2  in a, (c)
        rra
        jr nc, vsync2
        ret
`;

// Every instruction but jumps, calls, HALT, I/O and those that change SP or the interrupts, each followed now and then by a change of
// the border's colour.
function instructions(): string {
  const out: string[] = [];
  let n = 0;
  const put = (...bytes: number[]): void => {
    // HL, DE, BC, IX and IY address RAM where nothing else is.
    out.push(' ld hl, 0x9100', ' ld de, 0x9200', ' ld bc, 0x0340', ' ld ix, 0x9300', ' ld iy, 0x9400', ` defb ${bytes.join(', ')}`);
    if (++n % 3 === 0) out.push(' ld bc, 0x7f10', ' out (c), c', ` ld c, ${0x40 + (n % 27)}`, ' out (c), c');
  };
  const skip = (op: number): boolean => op === 0x76 || (op & 0xc7) === 0xc0 || (op & 0xc7) === 0xc2 || (op & 0xc7) === 0xc4 || (op & 0xc7) === 0xc7
    || [0x10, 0x18, 0x20, 0x28, 0x30, 0x38, 0xc3, 0xc9, 0xcd, 0xcb, 0xdd, 0xed, 0xfd, 0xd3, 0xdb, 0xe9, 0xf3, 0xfb, 0x31, 0x33, 0x3b, 0xf9, 0xe3, 0xc1, 0xd1, 0xe1, 0xf1].includes(op);
  const operands = (op: number): number[] => ((op & 0xcf) === 0x01 ? [0x34, 0x92] : [0x22, 0x2a, 0x32, 0x3a].includes(op) ? [0x40, 0x93] : (op & 0xc7) === 0x06 || (op & 0xc7) === 0xc6 ? [0x5a] : []);
  for (let op = 0; op < 256; op++) if (!skip(op)) put(op, ...operands(op));
  for (let op = 0; op < 256; op += 3) put(0xcb, op);
  for (const p of [0xdd, 0xfd]) {
    for (let op = 0; op < 256; op++) {
      if (skip(op)) continue;
      const indexed = [0x34, 0x35, 0x36].includes(op) || ((op & 0xc7) === 0x46) || (op >= 0x70 && op < 0x78) || (op & 0xc7) === 0x86;
      put(p, op, ...(indexed ? [0x05] : []), ...operands(op));
    }
    for (let op = 6; op < 256; op += 24) put(p, 0xcb, 0x07, op);
  }
  for (const op of [0x42, 0x43, 0x44, 0x4a, 0x4b, 0x52, 0x53, 0x57, 0x5a, 0x5b, 0x5f, 0x62, 0x63, 0x67, 0x6a, 0x6b, 0x6f, 0xa0, 0xa1, 0xa8, 0xa9, 0xb0, 0xb1]) {
    put(0xed, op, ...([0x43, 0x4b, 0x53, 0x5b, 0x63, 0x6b].includes(op) ? [0x50, 0x93] : []));
  }
  out.push(' push af', ' push bc', ' pop de', ' pop hl', ' ex (sp), hl', ' ex (sp), hl', ' ld (0x9500), sp');
  return out.join('\n');
}

const LOG = `
; keeps A at the end of the log (0x8000 on, its end at 0xbffc)
log     push hl
        ld hl, (0xbffc)
        ld (hl), a
        inc hl
        ld (0xbffc), hl
        pop hl
        ret
newlog  ld hl, 0x8000
        ld (0xbffc), hl
        ret
`;

export const RUNS: Run[] = [
  { name: 'the four modes and the colours, changed at each interrupt', samples: 30, program: `${BEGIN}
start   call begin
        ei
forever halt
        jr forever
interrupt push af
        push bc
        push de
        ld a, (0xbff8)
        inc a
        ld (0xbff8), a
        and 3
        or 0x88
        ld b, 0x7f
        out (c), a
        call random
        and 0x1f
        ld b, 0x7f
        out (c), a
        call random
        and 0x1f
        or 0x40
        ld b, 0x7f
        out (c), a
        pop de
        pop bc
        pop af
        ei
        ret
` },
  { name: 'the border and a colour changed within each line', samples: 20, program: `${BEGIN}
start   call begin
frame   call vsync
        ld e, 0
line    ld bc, 0x7f10
        out (c), c
        ld a, e
        and 0x1f
        or 0x40
        out (c), a
        inc a
        and 0x5f
        out (c), a
        ld c, 0
        out (c), c
        out (c), a
        inc a
        and 0x5f
        out (c), a
        ld hl, colours
        ld b, 0x80
        outi
        ld b, 0x80
        outi
        inc e
        jr nz, line
        jr frame
colours defb 0x4b, 0x54
interrupt ei
        ret
` },
  { name: 'every kind of instruction in its microseconds', samples: 24, program: `${BEGIN}
start   call begin
        xor a
        ld (0xbff8), a
again   call vsync
        ld hl, 0x9000
        ld de, 0x9001
        ld bc, 0x07ff
        ld (hl), 0x3c
        ldir
        ld a, 0x5a
        or a
        exx
        ld hl, 0x9600
        ld de, 0x9680
        ld bc, 0x0011
        exx
${instructions()}
        ld (0x9600), hl
        jp again
interrupt ei
        ret
` },
  { name: 'interrupts: when each comes, in IM 1 and IM 2, their counter cleared, and held up by DI', samples: 40, program: `${BEGIN}${LOG}
start   call begin
        call newlog
        ld a, 0xbe
        ld i, a
        ld hl, 0xbe00
        ld de, 0xbe01
        ld bc, 0x100
        ld (hl), 0xbd
        ldir
        ld a, 0xc3
        ld (0xbdbd), a
        ld hl, interrupt
        ld (0xbdbe), hl
        call vsync
        ld bc, 0x7f99
        out (c), c
        ld d, 200
count   ld hl, 0
        ei
count1  inc hl
        bit 0, l
        jr z, count1
        ld a, (0xbff8)
        cp d
        jr nz, count1
        ld a, r
        call log
        ld a, l
        call log
        ld a, d
        inc d
        and 7
        jr nz, late
        ld bc, 0x7f99
        out (c), c
late    ld a, d
        and 3
        jr nz, again
        di
        ld b, 0
wait    djnz wait
        ld b, 0
wait1   djnz wait1
again   ld a, d
        and 8
        im 1
        jr z, count
        im 2
        jr count
interrupt push af
        ld a, (0xbff8)
        inc a
        ld (0xbff8), a
        ld a, r
        call log
        push bc
        ld bc, 0x7f10
        out (c), c
        ld a, (0xbff8)
        and 0x1f
        or 0x40
        out (c), a
        pop bc
        pop af
        ei
        ret
` },
  { name: 'the arrangements of the RAM, the ROMs shown and hidden, and the upper ROM chosen', samples: 12, program: `${BEGIN}${LOG}
start   call begin
        call newlog
        ld ix, 0
; writes a number of its own to each page of each arrangement
        ld d, 0
arrange ld a, d
        or 0xc0
        ld b, 0x7f
        out (c), a
        ld a, d
        ld (0x4000), a
        set 7, a
        ld (0x7fff), a
        ld a, (0xc000)
        call log2
        ld a, (0x4000)
        call log2
        ld hl, 0x4000
        call log2
        inc d
        ld a, d
        cp 8
        jr nz, arrange2
        ld d, 0
        inc e
        ld a, e
        cp 40
        jr nz, arrange
stay    jr stay
arrange2 ld b, 0x7f
        ld c, 0x81
        out (c), c
        ld b, 0xdf
        ld a, e
        and 7
        out (c), a
        ld a, (0xc001)
        call log2
        ld (0xc001), a
        ld b, 0x7f
        ld c, 0x89
        out (c), c
        ld a, (0xc001)
        call log2
        jr arrange
; keeps A at IX + 0x8000, in page 2, unless arrangement 2 hides it
log2    ld (0x8100), a
        push af
        ld a, d
        cp 2
        jr z, log3
        ld hl, (0x8000)
        ld a, l
        inc a
        ld (0x8000), a
        ld h, 0x82
        pop af
        ld (hl), a
        ret
log3    pop af
        ret
interrupt ret
`, upper: 'defb 0x01, 0x77, 0x12, 0x34' },
  { name: 'the sound generator\'s registers and the keyboard, through the 8255', samples: 24, keys: [[0, 0], [2, 5], [5, 7], [8, 6], [4, 3]], program: `${BEGIN}${LOG}
start   call begin
        call newlog
; register D of the sound generator becomes E, whose bit 6 is 0, so that its port A stays an input
round   ld d, 0
write   call random
        and 0xbf
        ld e, a
        ld bc, 0xf782
        out (c), c
        ld b, 0xf4
        out (c), d
        ld bc, 0xf6c0
        out (c), c
        ld c, 0
        out (c), c
        ld b, 0xf4
        out (c), e
        ld bc, 0xf680
        out (c), c
        ld c, 0
        out (c), c
        inc d
        ld a, d
        cp 14
        jr nz, write
; and all are read
        ld d, 0
read    ld bc, 0xf782
        out (c), c
        ld b, 0xf4
        out (c), d
        ld bc, 0xf6c0
        out (c), c
        ld c, 0
        out (c), c
        ld bc, 0xf792
        out (c), c
        ld bc, 0xf640
        out (c), c
        ld b, 0xf4
        in a, (c)
        call log
        ld bc, 0xf600
        out (c), c
        inc d
        ld a, d
        cp 14
        jr nz, read
; the rows of the keyboard
        ld bc, 0xf782
        out (c), c
        ld bc, 0xf40e
        out (c), c
        ld bc, 0xf6c0
        out (c), c
        ld c, 0
        out (c), c
        ld bc, 0xf792
        out (c), c
        ld d, 0x40
rows    ld b, 0xf6
        out (c), d
        ld b, 0xf4
        in a, (c)
        call log
        ld b, 0xf6
        in a, (c)
        call log
        inc d
        ld a, d
        cp 0x4a
        jr nz, rows
        ld hl, (0xbffc)
        ld a, h
        cp 0xb8
        jr c, round1
        call newlog
round1  jp round
interrupt ei
        ret
` },
  ...[1, 2, 3, 4].map((seed): Run => ({ name: `registers of the 6845 changed at random within the picture, ${seed}`, samples: 40, program: `${BEGIN}
start   call begin
        ld hl, 0xc000
        ld de, 0x4000
        ld bc, 0x4000
        ldir
        ld hl, ${seed * 7919}
        ld (0xbffe), hl
        ei
forever halt
        call random
        and 15
        ld e, a
        ld d, 0
        ld hl, limits
        add hl, de
        call random
        and (hl)
        ld hl, least
        add hl, de
        add a, (hl)
        ld d, a
        ld b, 0xbc
        out (c), e
        ld b, 0xbd
        out (c), d
        jr forever
; 6845 registers 0 to 15: a random number, these bits of it, and the least; 0, 4, 5, 7, 8 and 9 stay as they are. The
; register is written when 22 to 24 characters of a line have passed
limits  defb 0, 31, 15, 12, 0, 0, 31, 0, 0, 0, 31, 31, 0x2f, 0xff, 0, 0xff
least   defb 63, 26, 40, 0x82, 38, 0, 5, 30, 0, 7, 0, 0, 0x10, 0, 0x30, 0
interrupt push af
        push bc
        ld bc, 0x7f10
        out (c), c
        call random
        and 0x1f
        or 0x40
        ld b, 0x7f
        out (c), a
        pop bc
        pop af
        ei
        ret
` })),
  { name: 'the picture in two parts, each a frame of the 6845', samples: 24, program: `${BEGIN}
start   call begin
frame   call vsync
        ei
        ld bc, 0xbc07
        out (c), c
        ld bc, 0xbdff
        out (c), c
        halt
        halt
        halt
; 106 lines after vsync, in the ninth row of the upper part: it has 19 rows, and the lower one begins at another address
        ld bc, 0xbc04
        out (c), c
        ld bc, 0xbd12
        out (c), c
        ld bc, 0xbc0d
        out (c), c
        ld a, (0xbff8)
        inc a
        ld (0xbff8), a
        ld b, 0xbd
        out (c), a
        halt
        halt
        halt
; 262 lines after vsync, in the ninth row of the lower part: it has 20 rows, and vsync in its sixteenth
        ld bc, 0xbc04
        out (c), c
        ld bc, 0xbd13
        out (c), c
        ld bc, 0xbc07
        out (c), c
        ld bc, 0xbd0f
        out (c), c
        ld bc, 0xbc0d
        out (c), c
        ld bc, 0xbd00
        out (c), c
        jp frame
interrupt ei
        ret
` },
  { name: 'UGM\'s test card', samples: 8, program: TEST_CARD },
];

// The ROMs of a run: the lower one, then upper ROM 0.
export function firmware(run: Run): Uint8Array {
  const out = new Uint8Array(32768);
  const lower = assembleZ80(new Map([['run.asm', run.program]]), 'run.asm');
  if (lower.end > 0x4000) throw new Error(`${run.name}: the program is too long`);
  out.set(lower.memory.subarray(0, 0x4000));
  if (run.upper) out.set(assembleZ80(new Map([['upper.asm', `        org 0xc000\n        ${run.upper}\n`]]), 'upper.asm').memory.subarray(0xc000), 0x4000);
  return out;
}
// Upper ROM 7 of every run.
export const diskRom = (): Uint8Array => Uint8Array.from({ length: 16384 }, (_, k) => (k * 37 + (k >> 8)) & 0xff);

const fnv = (h: number, x: number): number => Math.imul(h ^ x, 0x01000193) >>> 0;

// A run's lines: for each sample the hashes of the picture (red, green and blue of each pixel) and of the RAM.
export function saw(s: Session, run: Run): string {
  const picture = s.machine.memSlot('ga.picture');
  const ram = s.machine.memSlot('ram');
  const pixels = new Uint32Array(s.design.mems[picture].size);
  const bytes = new Uint32Array(s.design.mems[ram].size);
  s.load('firmware', firmware(run));
  s.load('disk_rom', diskRom());
  s.run(LEAD - SAMPLE);
  let keys = 0n;
  for (const [row, bit] of run.keys ?? []) keys |= 1n << BigInt(8 * row + bit);
  const lines: string[] = [];
  for (let k = 0; k < run.samples; k++) {
    s.setInput('keys', k % 2 ? keys : 0n);
    s.run(SAMPLE);
    s.machine.copyMemory(picture, pixels);
    s.machine.copyMemory(ram, bytes);
    let a = 0x811c9dc5;
    for (const c of pixels) a = fnv(fnv(fnv(a, c >>> 16), (c >>> 8) & 0xff), c & 0xff);
    let b = 0x811c9dc5;
    for (const x of bytes) b = fnv(b, x);
    lines.push(`${a.toString(16).padStart(8, '0')} ${b.toString(16).padStart(8, '0')}\n`);
  }
  return lines.join('');
}

// The SHA-256 of the lines that floooh/chips gives for each run.
export const CHIPS_SAW: string[] = [
  'f3b0b2f788f7a8df7af00b231e5d56c63995e56f326ea67fe2c371873d304071',
  'be9cdae79faab64a41786f6aec2b54e874db4bf29430d397ee45e6c0eb5ed5ca',
  'a2072f0e442490e21549bd43d2d6c73a04aa8356110effebeef215efc6c8f3de',
  '2b2ab30b2e22de4bb4f8621cd843d505050c168e6093d1bc6dd81a922fae89ad',
  '2a792510b1edcbde123039a3f39175189142788821cc373f7218a280b62984df',
  'fbef9f905bfd868d23f394150407e3b05fa4823b2936b8aca87635262a0173ef',
  '3933e22211279f2a9664b773102f3da0d3129c26cb7ec2205fe598ebf52ddc9f',
  '1bd8b9be6ebc78cbbd895c53676a8793f46284c90910e08720c0038e1efcffb7',
  '4923f6f415b75fcf0426b51c75758167ad0166689ed952628489af90e06c1ec5',
  'e45713d8d1b19015a5971823e2fa98b763abfad75346e7853ab765e2bbadeaad',
  '245722e8f0778caf4dac900848d38e0e4cff964d7b4ca993256a48807b5ecd26',
  'dddc9dc4571fc50dbab634a8adb8eddc4d058e8d626489ada757ea6bb4c5161c',
];

export const amstradCpcChips: Check = {
  id: 'amstrad-cpc-chips',
  machine: 'amstrad-cpc',
  async run(env: CheckEnv): Promise<CheckResult> {
    const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'amstrad_cpc');
    const items: ItemResult[] = RUNS.map((run, k) => {
      const ok = sha256(new TextEncoder().encode(saw(new Session(design, wasm), run))) === CHIPS_SAW[k];
      return { id: run.name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['not the pictures and the RAM that floooh/chips gives'] };
    });
    return { check: 'amstrad-cpc-chips', unit: 'run', items };
  },
};
