// Pac-Man's board (machines/pacman-board, root pacman) against MAME's own driver for it, compiled: MAME's pacman.cpp
// (BSD-3-Clause, revision MAME_REVISION), set "pacman", built by test/mame.ts with only that source file's drivers.
// The corpus is UGM's own: programs that UGM assembles here (z80asm.ts) with tiles, sprites, colours and waveforms that
// UGM makes, each run from power-on for a number of frames with the board's inputs set before each frame. MAME runs
// them as the set's files, whose own contents it does not need (it says that the files differ, and runs them).
//
// Each run's result is three hashes, each of which MAME's run gives as test/pacman-mame.test.ts requires:
// - the pictures: every frame's 224 x 288 pixels as the monitor shows them (MAME's picture turned as its ROT90 turns
//   it), 3 bytes each (red, green, blue), frame after frame;
// - the memory: the 4 KiB that the Z80 reads at 4000-4FFF after the last frame (tile RAM, colour RAM, the empty
//   range, and RAM, where the programs record what they read);
// - the sound: the samples at 192 kHz from power-on to SOUND_SAMPLES(frames), each as MAME writes it to a file
//   (16-bit: the sum of the voices times 32767 / 32768, truncated; test/mame.ts leaves out the one sample that MAME
//   writes twice).
//
// The programs change the video state only in the vertical blank, so that MAME's way of drawing (each picture at once,
// at the start of the vertical blank) and the board's (each line at its start) draw the same pictures (machines/pacman-board
// says so). They never write the sound generator's register 0, whose write MAME's code takes as a write of a voice
// before the first (its register map leaves offset 0 to no voice), and write the others only away from the time of a
// sample (soundRun says why).

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import type { Tier } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { holding, parseSets } from '../web/sets.ts';
import { assembleZ80 } from './z80asm.ts';

export const MAME_REVISION = 'mame0270';
export const MAME_SOURCE = 'src/mame/pacman/pacman.cpp';
export const MAME_SET = 'pacman';
export const FILES = ['machines/pacman-board/pacman.ugm', 'machines/namco-wsg/namco-wsg.ugm', 'machines/cabinet/cabinet.ugm', 'machines/z80/z80.ugm'];
// The board's sets, of which MAME_SET says how the inputs are wired.
export const SETS = 'machines/pacman-board/sets.json';

// A frame is 264 lines of 192 ticks, from the start of line 224 (the start of the vertical blank, where the board
// starts at power-on) to the next; its picture is whole at its end. Frame k runs from tick k * FRAME_TICKS, its inputs
// set as it starts; the memory is read and the sound compared at the end of the last.
export const FRAME_TICKS = 264 * 192;
export const SOUND_SAMPLES = (frames: number): number => (frames * FRAME_TICKS) / 16;

// The set's files, by MAME's names, from the board's media storages: MAME's ROM regions maincpu, gfx1, proms and namco.
export const SET_FILES: [string, 'maincpu' | 'gfx1' | 'proms' | 'namco', number, number][] = [
  ['pacman.6e', 'maincpu', 0x0000, 0x1000], ['pacman.6f', 'maincpu', 0x1000, 0x1000], ['pacman.6h', 'maincpu', 0x2000, 0x1000],
  ['pacman.6j', 'maincpu', 0x3000, 0x1000], ['pacman.5e', 'gfx1', 0x0000, 0x1000], ['pacman.5f', 'gfx1', 0x1000, 0x1000],
  ['82s123.7f', 'proms', 0x0000, 0x20], ['82s126.4a', 'proms', 0x20, 0x100], ['82s126.1m', 'namco', 0x0000, 0x100],
  ['82s126.3m', 'namco', 0x100, 0x100],
];

export type Media = { maincpu: Uint8Array; gfx1: Uint8Array; proms: Uint8Array; namco: Uint8Array };
// inputs[k]: the switches of [IN0, IN1] that are closed before frame k, 1 for each.
export type Run = { name: string; media: Media; frames: number; inputs: [number, number][] };

// xorshift32, so that every host makes the same bytes.
function random(seed: number): () => number {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    return x;
  };
}

const bytes = (n: number, seed: number): Uint8Array => { const r = random(seed); return Uint8Array.from({ length: n }, () => r() & 0xff); };

// Every program starts the same way: interrupt mode 2 with I = 0x0F and the vector 0x00, whose entry at 0F00 names
// `handler`; the interrupt and sound enabled; then it waits in HALT for each interrupt. The handler clears the
// interrupt (enable 0, then 1) once its work is done, kicks the watchdog, and returns with RETI.
const PROLOGUE = `
        org 0
        di
        ld sp, 0x4fe0
        ld a, 0x0f
        ld i, a
        im 2
        xor a
        out (0), a
        ld a, 1
        ld (0x5000), a
        ld (0x5001), a
        ei
idle    halt
        jr idle
`;
const VECTORS = (handler = 'handler') => `
        org 0x0f00
        dw ${handler}
        dw ${handler}
`;
const EPILOGUE = `
        ld (0x50c0), a
        xor a
        ld (0x5000), a
        inc a
        ld (0x5000), a
        ei
        reti
`;

// Frame counter in RAM.
const FRAME = 0x4fe8;

function assemble(source: string): Uint8Array {
  const asm = assembleZ80(new Map([['p.asm', source]]), 'p.asm');
  return asm.memory.slice(0, 0x4000);
}

// The ROM: the program from 0, data elsewhere (`data` from 0x1000).
function rom(program: Uint8Array, data: Uint8Array): Uint8Array {
  const out = program.slice();
  out.set(data.subarray(0, 0x3000), 0x1000);
  return out;
}

const RUNS_FRAMES = 24;

// Tiles: each frame copies 256 bytes of the ROM's data into one eighth of tile and colour RAM, and turns the flip on
// in frames 8..15.
function tilesRun(seed: number): Run {
  const program = assemble(`${PROLOGUE}
handler push af
        push bc
        push de
        push hl
        ld hl, ${FRAME}
        inc (hl)
        ld a, (hl)
        and 7
        add a, 0x40
        ld d, a
        ld e, 0
        ld a, (hl)
        ld h, a
        add a, a
        add a, h
        and 0x1f
        add a, 0x10
        ld h, a
        ld l, 0
        ld bc, 256
        ldir
        ld a, (${FRAME})
        srl a
        srl a
        srl a
        and 1
        ld (0x5003), a
        pop hl
        pop de
        pop bc
        pop af
${EPILOGUE}
${VECTORS()}`);
  const r = random(seed);
  return {
    name: `tiles, seed ${seed}`,
    media: { maincpu: rom(program, bytes(0x3000, r())), gfx1: bytes(0x2000, r()), proms: bytes(0x120, r()), namco: bytes(0x200, r()) },
    frames: RUNS_FRAMES,
    inputs: Array.from({ length: RUNS_FRAMES }, () => [0, 0]),
  };
}

// Sprites: each frame copies 16 bytes of the ROM's data to the sprites' numbers and colours (4FF0) and 16 to their
// positions (5060), from a table of 32 frames whose positions include each edge of the picture and the wrap.
function spritesRun(seed: number): Run {
  const program = assemble(`${PROLOGUE}
handler push af
        push bc
        push de
        push hl
        ld hl, ${FRAME}
        inc (hl)
        ld a, (hl)
        and 31
        ld l, a
        ld h, 0
        add hl, hl
        add hl, hl
        add hl, hl
        add hl, hl
        add hl, hl
        ld de, 0x1000
        add hl, de
        ld de, 0x4ff0
        ld bc, 16
        ldir
        ld de, 0x5060
        ld bc, 16
        ldir
        pop hl
        pop de
        pop bc
        pop af
${EPILOGUE}
${VECTORS()}`);
  const r = random(seed);
  const table = new Uint8Array(0x3000);
  const edges = [0, 1, 2, 15, 16, 17, 31, 32, 33, 128, 239, 240, 241, 254, 255];
  for (let f = 0; f < 32; f++) {
    for (let s = 0; s < 8; s++) {
      table[f * 32 + 2 * s] = r() & 0xff;
      table[f * 32 + 2 * s + 1] = r() & 0xff;
      const pick = () => (r() % 3 === 0 ? edges[r() % edges.length] : r() & 0xff);
      table[f * 32 + 16 + 2 * s] = pick();
      table[f * 32 + 16 + 2 * s + 1] = pick();
    }
  }
  const proms = bytes(0x120, r());
  for (let i = 0x20; i < 0x120; i++) if (r() % 4 === 0) proms[i] &= 0xf0; // lookups of 0, which sprites do not draw
  return {
    name: `sprites, seed ${seed}`,
    media: { maincpu: rom(program, table), gfx1: bytes(0x2000, r()), proms, namco: bytes(0x200, r()) },
    frames: RUNS_FRAMES * 2,
    inputs: Array.from({ length: RUNS_FRAMES * 2 }, () => [0, 0]),
  };
}

// Sound: with interrupts off, a loop writes the sound generator's registers from a table, one write and then a delay
// each time round. Every time round the loop takes a multiple of 16 cycles (a sample), so that every write falls at
// the same point between two samples: PAD puts it in the middle, where MAME's own time of a write (which strays by a
// few cycles either way) never crosses a sample. The writes never turn the sound off: MAME's code changes its sound
// enable without first bringing its sound up to the time of the write.
const PAD = 2;
function soundRun(seed: number): Run {
  const program = assemble(`
        org 0
        di
        ld sp, 0x4fe0
        ld a, 1
        ld (0x5001), a
        ld hl, 0x1000
        ld d, 0x50
${'        nop\n'.repeat(PAD)}next    ld e, (hl)
        inc hl
        ld a, (hl)
        inc hl
        ld (de), a
        ld (0x50c0), a
        ld b, (hl)
        inc hl
delay   djnz delay
        ld c, 0
        ld c, 0
        jr next`);
  // Each row: the register's address (5041-505F), its value, and the delay (16 to 240 times round the djnz, which
  // takes 13 cycles each but the last, which takes 8).
  const r = random(seed);
  const table = new Uint8Array(0x3000);
  for (let at = 0; at + 3 <= table.length; at += 3) {
    const reg = 1 + (r() % 31);
    const v = reg >= 0x11 ? (reg - 0x11) % 5 : -1; // 0..3 frequency bits 4..19, 4 volume
    // the frequencies' bits 12..19 low, so that the pitches are heard, and volumes mostly not 0
    const value = v === 2 ? r() & 3 : v === 3 ? 0 : v === 4 ? (r() % 4 === 0 ? 0 : 1 + (r() % 15)) : r() & 0x0f;
    table[at] = 0x40 + reg;
    table[at + 1] = value;
    table[at + 2] = 16 * (1 + (r() % 15));
  }
  return {
    name: `sound, seed ${seed}`,
    media: { maincpu: rom(program, table), gfx1: new Uint8Array(0x2000), proms: new Uint8Array(0x120), namco: bytes(0x200, r()) },
    frames: RUNS_FRAMES * 2,
    inputs: Array.from({ length: RUNS_FRAMES * 2 }, () => [0, 0]),
  };
}

// The board's reads: each frame the handler reads IN0, IN1, DSW1 and DSW2 at addresses that mirror them, the empty
// range at 4800, the RAM through its mirrors, the ROM through its mirror at 8000, and port 0, and records them in RAM
// from 4C00, 32 bytes a frame; the inputs change every frame.
function boardRun(): Run {
  const program = assemble(`${PROLOGUE}
handler push af
        push bc
        push de
        push hl
        ld hl, ${FRAME}
        inc (hl)
        ld a, (hl)
        and 15
        ld l, a
        ld h, 0
        add hl, hl
        add hl, hl
        add hl, hl
        add hl, hl
        add hl, hl
        ld de, 0x4c00
        add hl, de
        ex de, hl
        ld hl, reads
        ld b, 26
copy    push hl
        ld a, (hl)
        inc hl
        ld h, (hl)
        ld l, a
        ld a, (hl)
        ld (de), a
        inc de
        pop hl
        inc hl
        inc hl
        djnz copy
        ld a, (${FRAME})
        ld (0xcfe9), a
        ld a, (0x6fe9)
        ld (de), a
        inc de
        in a, (0)
        ld (de), a
        inc de
        in a, (0x55)
        ld (de), a
        pop hl
        pop de
        pop bc
        pop af
${EPILOGUE}
reads   dw 0x5000, 0x5001, 0x503f, 0x5f00, 0x7000, 0xd03f, 0xf5c0
        dw 0x5040, 0x5060, 0x507f, 0xd57f
        dw 0x5080, 0x50bf, 0xf880
        dw 0x50c0, 0x50ff, 0xffff
        dw 0x4800, 0x4bff, 0xe9aa
        dw 0x8000, 0xbfff, 0x9234
        dw 0xc000, 0x6400, 0xefff
${VECTORS()}`);
  const inputs: [number, number][] = [];
  const r = random(11);
  // the switches that are not DIP switches: in0 bits 0..3, 5..7; in1 bits 0..3, 5, 6
  for (let k = 0; k < RUNS_FRAMES; k++) inputs.push([r() & 0xef, r() & 0x6f]);
  return {
    name: 'the board\'s reads',
    media: { maincpu: rom(program, bytes(0x3000, 5)), gfx1: bytes(0x2000, 6), proms: bytes(0x120, 7), namco: bytes(0x200, 8) },
    frames: RUNS_FRAMES,
    inputs,
  };
}

// Every run of the corpus.
export const RUNS: Run[] = [tilesRun(1), tilesRun(2), spritesRun(3), spritesRun(4), soundRun(5), soundRun(6), boardRun()];

export type Result = { pictures: string; memory: string; sound: string };

// The hashes of what MAME gives for each run, in the order of RUNS.
export const MAME_SEEN: Result[] = [
  { pictures: 'd4e072f39005cbf18e018f5d62acecb0326e52a352eee5df428bf8f51c808584', memory: 'ae2f674890629bc7a5c17e58fad543dd76d4a0da858ebbbe01bfc899834d243c', sound: 'cac8ed20a3f8388c1ba34fbd3fda51f3ab39296a9dc02d89bd831a28de5b0245' },
  { pictures: 'a1eaee1ec04c1156dcfca3ca6205fdf1d4d30ebd7465f7b3f3de45787f15b44b', memory: 'e2f98a5a18e3ae8857fe118475c6429b5ec01c376fdd17cc905fce01c32f2713', sound: 'cac8ed20a3f8388c1ba34fbd3fda51f3ab39296a9dc02d89bd831a28de5b0245' },
  { pictures: '794a76b63cdcc57b76286707423f566c3f6fb283b02559ce7b2e0c5c07de2b52', memory: 'e3d129d56c0de8fa30147a305c0a6df5d4c7cd7131031612fa28730d02490e4b', sound: 'e1e7f23492d6ac254ff14445c7760be9d8918567c03b87b940b8f452bfbb6681' },
  { pictures: '4a7323791127308c38e362f57f14f3a1bf652d17e909e2bdaaf8182dad1c9e59', memory: 'f62cc6c6cf85a718e27f3659f3bcf71b2a284b45c6f8950154336b399158064f', sound: 'e1e7f23492d6ac254ff14445c7760be9d8918567c03b87b940b8f452bfbb6681' },
  { pictures: '8c9bf16751408c9e18e84bd18d4f0e3065721083f1c1615ff98072d92a852b16', memory: 'bae4901f15f4890b3d64e6ef7b27f9067a304d5ad7ea85e550b290ab0ab8b211', sound: '491318028dc5d9c4bdd2caf476f2032fa8669473161f39974d26a7a4024c97ba' },
  { pictures: '8c9bf16751408c9e18e84bd18d4f0e3065721083f1c1615ff98072d92a852b16', memory: 'bae4901f15f4890b3d64e6ef7b27f9067a304d5ad7ea85e550b290ab0ab8b211', sound: 'de535ce689b1469ed19f58b02bf8531fa98789aa6b4af9400468f1991ff3b47a' },
  { pictures: 'ac8ada4b380208c86c3694d8ada585b625d9fddb5741e57ccabd388fcde15f0f', memory: 'bb608207ff1c9f8fc6a545ea3215f968370b1619b16adb2814425f8e3a5af107', sound: 'cac8ed20a3f8388c1ba34fbd3fda51f3ab39296a9dc02d89bd831a28de5b0245' },
];

// The bytes of the 224 x 288 picture, 3 a pixel, from the frame's RGBA.
export function rgb(rgba: Uint8Array): Uint8Array {
  const out = new Uint8Array((rgba.length / 4) * 3);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) { out[j] = rgba[i]; out[j + 1] = rgba[i + 1]; out[j + 2] = rgba[i + 2]; }
  return out;
}

// A sample as MAME writes it to a file: the sum times 32767 / 32768, truncated toward 0.
export const asWritten = (v: number): number => Math.trunc((v * 32767) / 32768);

const concat = (parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};

// What the board gives for a run: its pictures, memory and sound, as the hashes above take them.
export function played(s: Session, run: Run, wiring: number[]): { pictures: Uint8Array; memory: Uint8Array; sound: Int16Array } {
  for (const [name, bytes] of Object.entries({ ...run.media, wiring: Uint8Array.from(wiring) })) s.load(name, bytes);
  const pictures: Uint8Array[] = [];
  const sound: number[] = [];
  const inputs = (k: number) => { const p = holding(wiring, run.inputs[k][0] | (run.inputs[k][1] << 8)); s.setInput('p1', BigInt(p[0])); s.setInput('p2', BigInt(p[1])); };
  inputs(0);
  s.run(1); // the frame that ends at power-on, at the start of line 224: none drawn
  for (let k = 1; k <= run.frames; k++) {
    const out = s.run(FRAME_TICKS, { untilFrame: true });
    pictures.push(rgb(out.frames[0].rgba));
    for (const v of out.audio[0].channels[0]) sound.push(asWritten(v));
    if (k < run.frames) inputs(k);
  }
  const m = s.machine;
  const read = (name: string): Uint8Array => { const slot = m.memSlot(name); return Uint8Array.from({ length: 1024 }, (_, i) => Number(m.memValue(slot, i))); };
  const memory = concat([read('tiles'), read('colours'), new Uint8Array(1024).fill(0xbf), read('ram')]);
  return { pictures: concat(pictures), memory, sound: Int16Array.from(sound.slice(0, SOUND_SAMPLES(run.frames))) };
}

export function hashes(r: { pictures: Uint8Array; memory: Uint8Array; sound: Int16Array }): Result {
  return { pictures: sha256(r.pictures), memory: sha256(r.memory), sound: sha256(new Uint8Array(r.sound.buffer, r.sound.byteOffset, r.sound.byteLength)) };
}

async function runAll(env: CheckEnv, tier: Tier): Promise<ItemResult[]> {
  const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'pacman');
  const { wiring } = parseSets(JSON.parse(await env.text(SETS)), SETS).sets.find((x) => x.name === MAME_SET)!;
  return RUNS.map((run, k) => {
    const got = hashes(played(new Session(design, tier), run, wiring));
    const want = MAME_SEEN[k];
    const failures = (['pictures', 'memory', 'sound'] as const).filter((p) => got[p] !== want?.[p]).map((p) => `the ${p} differ from MAME's`);
    return { id: run.name, passed: failures.length === 0 ? 1 : 0, total: 1, failures };
  });
}

export const pacmanMame: Check = {
  id: 'pacman-mame',
  machine: 'pacman-board',
  async run(env: CheckEnv): Promise<CheckResult> {
    return { check: 'pacman-mame', unit: 'run', items: await runAll(env, wasm) };
  },
};
