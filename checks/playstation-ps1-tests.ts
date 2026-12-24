// Runs JaCzekanski's ps1-tests (https://github.com/JaCzekanski/ps1-tests, MIT licence), as its release build-158 holds
// them, on machines/playstation, on the WebAssembly tier (the other tiers agree with it by the machine's tier agreement
// check, checks/tiers.ts). Beside a program its publisher gives what it expects: a picture of the picture unit's memory
// (vram.png) or the program's text (psx.log). The start-up ROM is OpenBIOS (MIT licence), as the
// build 35449 of PCSX-Redux, its publisher's emulator, holds it.
//
// The console starts once, from a disc with UGM's own launcher, and every program begins from the state in which the
// launcher waits: the program is written to RAM, and the launcher clears the instruction cache and jumps to it as the
// kernel's Exec does. The launcher has put a routine of its own in the place of the kernel's putchar, which sends each character to 1F802023h; those are the program's text.
//
// Compared, by the kind of program:
//   picture   every pixel of vram.png, or of the part of it that the program draws, with the picture unit's memory
//   log       the program's text with psx.log, without what the program's library writes before "Interrupts enabled!",
//             empty lines, how many spaces stand together, and the "% " and the carriage returns that stand in some lines of the logs; of some programs
//             only some lines (`lines`), or without what `but` names; the numbers of programs that measure times may
//             differ from the log's by `near`: a number, or a part of the log's number, whichever is more
//   judged    the program says for each of its tests whether it passes: every test that psx.log lists passes, and none
//             fails (the release's programs are later than some logs, and have more tests)
//
// The console's disc is the launcher's own, as an image of whole sectors with as many as a disc of 74 minutes has. For a
// program that asks for the drive's cover to be opened and closed, the disc is taken out and put back a second later.
//
// The unit of the result is the program. Left out are the programs with neither picture nor log, those whose log depends
// on the disc that its publisher had in the drive (cdrom/getloc and cdrom/timing), other hardware (timer-dump), and timers, whose log its publisher recorded with a PAL picture unit.

import { elaborate } from '../src/elaborate.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import type { Medium } from '../src/content.ts';
import { restore, snapshot } from '../src/state.ts';
import { wasm } from '../src/wasm.ts';
import { assembleR3000 } from '../test/asmr3000.ts';
import { decodePng, unzip } from './formats.ts';
import { LENGTH_AT, PROGRAM_AT, programDisc, wholeDisc } from './playstation-disc.ts';

export const TESTS = {
  url: 'https://github.com/JaCzekanski/ps1-tests/releases/download/build-158/tests.zip',
  sha256: '5de0e82854c1a511697a7ade381c2d778ec4b2fff4a7d7ac79e8098c35eb859b',
};
// OpenBIOS as machines/playstation/setups.json serves it: a file of its publisher's build, or, when the publisher
// gives that build no longer, UGM's site's copy of the file.
export const OPENBIOS = {
  url: 'https://distrib.app/storage/assets/907/2ef/d9d/af7bf65927b449b00addf4142dd311c1721a59a6ac1dafd59b96db8/pcsx-redux-nightly-35449.20261223.19-x64.zip',
  entry: 'openbios-fastboot.bin',
  copy: 'https://ugm.daventry.io/play/served/playstation/openbios/openbios.bin',
  sha256: '3b3eac40b1a127d68b158b6ec711c0ebbdf49cb29f11a6fd98ea0c0a1452e3c7',
};
export const FILES = [
  'machines/r3000/r3000.ugm', 'machines/r3000/gte.ugm', 'machines/psx-gpu/psx-gpu.ugm', 'machines/psx-spu/psx-spu.ugm',
  'machines/playstation/playstation.ugm', 'machines/playstation/dma.ugm', 'machines/playstation/timers.ugm',
  'machines/playstation/serial.ugm', 'machines/playstation/pads.ugm', 'machines/playstation/cdrom.ugm', 'machines/playstation/mdec.ugm',
];

// Each program: what is compared, the seconds that the console runs it, and the part of the picture that it draws (x,
// y, width, height; all of the picture when absent).
type Program = { id: string; by: 'picture' | 'log' | 'judged'; seconds: number; part?: [number, number, number, number]; lines?: RegExp; but?: RegExp; near?: [number, number]; opens?: [open: string, close: string] };
export const PROGRAMS: Program[] = [
  // What the drive answers while its cover is opened and closed. The release's program says what follows in other words
  // than the log, and starts again.
  { id: 'cdrom/disc-swap', by: 'log', seconds: 6, lines: /^> (Got IRQ|Getstat)/, opens: ['Open the shell now', 'Close the shell now'] },
  // The clocks of an access, whole: OpenBIOS's printf does not write the fraction, whose format it does not read.
  { id: 'cpu/access-time', by: 'log', seconds: 0.5, but: /\.(\d+|%\0 \.d|%\0\.%2?d)/g, near: [1, 0] },
  { id: 'cpu/code-in-io', by: 'judged', seconds: 0.5 },
  { id: 'cpu/cop', by: 'judged', seconds: 0.5 },
  { id: 'cpu/io-access-bitwidth', by: 'log', seconds: 0.5 },
  { id: 'dma/chain-looping', by: 'log', seconds: 0.5 },
  // The clocks of each transfer; not whether the picture unit is still busy when the processor looks after it.
  { id: 'dma/chopping', by: 'log', seconds: 3, but: / \(GPU busy\)/g, near: [0, 0.11] },
  { id: 'dma/dpcr', by: 'log', seconds: 0.5 },
  { id: 'dma/otc-test', by: 'judged', seconds: 0.5 },
  { id: 'gpu/bandwidth', by: 'log', seconds: 15, near: [1, 0.05] },
  { id: 'gpu/clipping', by: 'picture', seconds: 0.5 },
  { id: 'gpu/clut-cache', by: 'picture', seconds: 0.5 },
  { id: 'gpu/gp0-e1', by: 'log', seconds: 0.5 },
  { id: 'gpu/lines', by: 'picture', seconds: 3 },
  { id: 'gpu/mask-bit', by: 'log', seconds: 0.5 },
  { id: 'gpu/quad', by: 'picture', seconds: 0.5 },
  { id: 'gpu/rectangles', by: 'picture', seconds: 0.5 },
  { id: 'gpu/texture-flip', by: 'picture', seconds: 1 },
  { id: 'gpu/texture-overflow', by: 'picture', seconds: 3 },
  { id: 'gpu/transparency', by: 'picture', seconds: 3, part: [0, 0, 320, 240] },
  { id: 'gpu/triangle', by: 'picture', seconds: 3 },
  { id: 'gpu/uv-interpolation', by: 'picture', seconds: 0.5 },
  { id: 'gpu/vram-to-vram-overlap', by: 'picture', seconds: 0.5 },
  { id: 'gte/test-all', by: 'judged', seconds: 1 },
  // The bytes that the decoder gives. The two pictures of these programs are not of what the programs write.
  { id: 'mdec/4bit', by: 'log', seconds: 0.5, lines: /^ +[0-9a-f]+: / },
  { id: 'mdec/8bit', by: 'log', seconds: 0.5, lines: /^ +[0-9a-f]+: / },
  // The words that the decoder gives. When it gives them (the status register) is not described as the console has it.
  { id: 'mdec/step-by-step-log', by: 'log', seconds: 5, lines: /^MDEC_DATA -> / },
  { id: 'spu/memory-transfer', by: 'judged', seconds: 0.5 },
];

const SECOND = 4233600; // ticks
const RAM = 0x80000000;
const DISC_SECTORS = 74 * 60 * 75;

// The launcher: it puts what follows `resident` at the end of the kernel's 64 KiB of RAM, where no program goes, puts
// putchar of its own in the kernel's table of A functions (at 200h) and before the kernel's B functions (called at
// B0h, with their number in t1), gives the bus controller the delays that the console's own start-up ROM gives it
// (https://psx-spx.consoledev.net/memorycontrol/) where OpenBIOS gives others, says "!", and waits for a program.
const RESIDENT = 0xff00;
const GO = 0xfff0; // the program's first instruction, its gp, and its stack; the launcher waits for the last
export const LAUNCHER = `
start:  la t0, resident
        la t1, ${RAM + RESIDENT}
        la t2, end
copy:   lw t3, 0(t0)
        addiu t0, t0, 4
        sw t3, 0(t1)
        bne t0, t2, copy
        addiu t1, t1, 4
        li t0, 0x1f801000
        li t1, 0x20843
        sw t1, 0x18(t0)
        li t1, 0x70777
        sw t1, 0x1c(t0)
        li t1, 0x31125
        sw t1, 0x20(t0)
        la s0, ${RAM + RESIDENT}
        la t0, ${RAM + 0x200}
        sw s0, 0xf0(t0)          # A(3Ch)
        la t0, ${RAM + 0xb0}     # what is at B0h goes to kept, and a jump to calls there
        lw t1, 0(t0)
        lw t2, 4(t0)
        lw t3, 8(t0)
        lw t4, 12(t0)
        sw t1, kept-resident(s0)
        sw t2, kept-resident+4(s0)
        sw t3, kept-resident+8(s0)
        sw t4, kept-resident+12(s0)
        la t1, jump
        lw t1, 0(t1)
        nop
        sw zero, 4(t0)
        sw t1, 0(t0)
        li t2, 0xa0
        jalr ra, t2
        li t1, 0x44     # FlushCache
        addiu s1, s0, wait-resident
        jr s1
        nop
jump:   j ${RAM + RESIDENT}+calls-resident
        nop
resident:
        li t0, 0x1f802023        # putchar
        sb a0, 0(t0)
        jr ra
        move v0, a0
calls:  li at, 0x3d     # putchar
        beq t1, at, resident
        nop
kept:   .fill 16
wait:   la s0, ${RAM + GO}
        li a0, 0x21
        li t0, 0x1f802023
        sb a0, 0(t0)
idle:   lw s1, 8(s0)
        nop
        beqz s1, idle
        nop
        li t2, 0xa0
        jalr ra, t2
        li t1, 0x44     # FlushCache
        lw t0, 0(s0)
        lw gp, 4(s0)
        move sp, s1
        move fp, s1
        li a0, 1
        jr t0
        move a1, zero
end:    nop
`;

// A PS-X EXE file of a program for address `at`, which is also its first instruction's.
export function psxExe(code: Uint8Array, at: number): Uint8Array {
  const size = Math.ceil(code.length / 2048) * 2048;
  const out = new Uint8Array(2048 + size);
  const v = new DataView(out.buffer);
  out.set(new TextEncoder().encode('PS-X EXE'));
  for (const [k, x] of [[16, at], [24, at], [28, size], [48, RAM + 0x1fff00]]) v.setUint32(k, x, true);
  out.set(code, 2048);
  return out;
}

// The disc of programDisc() with a program on it.
export function discOf(exe: Uint8Array): Uint8Array {
  const out = new Uint8Array(PROGRAM_AT + exe.length);
  out.set(programDisc());
  out.set(exe, PROGRAM_AT);
  new DataView(out.buffer).setUint32(LENGTH_AT, exe.length, true);
  return out;
}

const pinned = async (env: CheckEnv, f: { url: string; sha256: string }): Promise<Uint8Array> => {
  const bytes = await env.fetch(f.url);
  if (sha256(bytes) !== f.sha256) throw new Error(`${f.url} is not the file pinned`);
  return bytes;
};

export class Launcher {
  private readonly session: Session;
  private readonly waiting: Uint8Array;
  private readonly disc: Medium;
  private characters: number[] = [];

  constructor(sources: { file: string; text: string }[], rom: Uint8Array) {
    this.session = new Session(elaborate(sources, 'playstation'), wasm);
    this.session.load('bios', rom);
    this.disc = wholeDisc(discOf(psxExe(assembleR3000(LAUNCHER, RAM + 0x10000).bytes, RAM + 0x10000)), DISC_SECTORS, () => new Uint8Array(2048));
    this.session.load('disc', this.disc);
    for (let k = 0; this.characters.length === 0; k++) {
      if (k === 150) throw new Error('the start-up ROM does not start the launcher in 15 seconds');
      this.run(SECOND / 10);
    }
    this.waiting = snapshot(this.session.machine);
  }

  private run(ticks: number): void {
    const written = this.session.machine.signalSlot('board.written');
    this.session.run(ticks, { taps: { signals: ['board.console'], visit: () => { this.characters.push(this.session.machine.signalNumber(written)); } } });
  }

  // Runs a program for some seconds; returns its text, and the session as it stands then.
  start(exe: Uint8Array, seconds: number, opens?: Program['opens']): { text: string; session: Session } {
    const m = this.session.machine;
    restore(m, this.waiting);
    this.characters = [];
    const v = new DataView(exe.buffer, exe.byteOffset, exe.length);
    const words = Uint32Array.from({ length: (exe.length - 2048) >> 2 }, (_, k) => v.getUint32(2048 + 4 * k, true));
    const ram = m.memSlot('board.ram');
    const place = (address: number): number => (address & 0x1fffff) >> 2;
    m.writeMemory(ram, words, place(v.getUint32(24, true)));
    m.writeMemory(ram, Uint32Array.of(v.getUint32(16, true), v.getUint32(20, true), RAM + 0x1fff00), place(GO));
    const end = this.session.tick + seconds * SECOND;
    for (const [k, asks] of (opens ?? []).entries()) {
      while (this.session.tick < end && !String.fromCharCode(...this.characters).includes(asks)) this.run(SECOND / 10);
      if (k === 1) this.run(SECOND);
      this.session.load('disc', k === 0 ? new Uint8Array(0) : this.disc);
    }
    this.run(end - this.session.tick);
    return { text: String.fromCharCode(...this.characters), session: this.session };
  }
}

// ----- comparing -----

const linesOf = (text: string): string[] => {
  const lines = text.replaceAll('\r', '').split('\n').map((l) => l.replace(/^% /, '').trimEnd()).filter((l) => l !== '');
  const start = lines.findIndex((l) => /interrupts enabled!/i.test(l));
  return lines.slice(start + 1).filter((l) => !l.startsWith('ResetGraph:'));
};

// Whether two lines are equal but for their numbers, which are as near to each other as `near` says.
function same(is: string | undefined, expected: string | undefined, [by, part]: number[]): boolean {
  if (is === expected || is === undefined || expected === undefined) return is === expected;
  const number = /(?<![\w.])\d+(\.\d+)?(?![\w.])/g;
  const [a, b] = [is, expected].map((l) => (l.match(number) ?? []).map(Number));
  return is.replace(number, '#') === expected.replace(number, '#') && a.every((v, k) => Math.abs(v - b[k]) <= Math.max(by, part * b[k]));
}

export function compareLogs(text: string, log: string, lines = /^/, but = /$^/g, near = [0, 0]): string | null {
  const [is, expected] = [text, log].map((t) => linesOf(t).filter((l) => lines.test(l)).map((l) => l.replace(but, '').replace(/ +/g, ' ').trimEnd()));
  const k = Array.from({ length: Math.max(is.length, expected.length) }, (_, i) => i).filter((i) => !same(is[i], expected[i], near));
  if (expected.length === 0) return 'the log holds no line to compare';
  return k.length === 0 ? null : `${k.length} of ${expected.length} lines differ; line ${k[0] + 1} is "${is[k[0]] ?? ''}", expected "${expected[k[0]] ?? ''}"`;
}

export function judge(text: string, log: string): string | null {
  const is = linesOf(text);
  const failed = is.find((l) => /^fail(?!ed tests: 0$)/i.test(l));
  if (failed !== undefined) return failed;
  const missing = linesOf(log).filter((l) => /^pass/i.test(l) || /passed tests?/i.test(l)).filter((l) => !is.includes(l));
  if (missing.length > 0) return `does not say "${missing[0]}"`;
  return is.some((l) => /^pass/i.test(l)) ? null : 'says nothing of its tests';
}

export async function comparePicture(session: Session, png: Uint8Array, part?: Program['part']): Promise<string | null> {
  const m = session.machine;
  const vram = new Uint32Array(524288);
  m.copyMemory(m.memSlot('board.gpu.vram'), vram);
  const p = await decodePng(png);
  const [left, top, width, height] = part ?? [0, 0, p.width, p.height];
  let differ = 0;
  let first = '';
  for (let y = top; y < top + height; y++) {
    for (let x = left; x < left + width; x++) {
      const at = (y * p.width + x) * p.channels;
      const expected = (p.samples[at] >> 3) | ((p.samples[at + 1] >> 3) << 5) | ((p.samples[at + 2] >> 3) << 10);
      const is = vram[y * 1024 + x] & 0x7fff;
      if (is === expected) continue;
      if (differ === 0) first = `(${x}, ${y}) is ${is.toString(16)}h, expected ${expected.toString(16)}h`;
      differ++;
    }
  }
  return differ === 0 ? null : `${differ} pixels differ; ${first}`;
}

async function openBios(env: CheckEnv): Promise<Uint8Array> {
  const rom = await env.fetch(OPENBIOS.url).then((zip) => unzip(zip)).then((files) => files.get(OPENBIOS.entry), () => env.fetch(OPENBIOS.copy));
  if (!rom || sha256(rom) !== OPENBIOS.sha256) throw new Error(`OpenBIOS is not the file pinned (SHA-256 ${OPENBIOS.sha256})`);
  return rom;
}

export const playstationPs1Tests: Check = {
  id: 'playstation-ps1-tests',
  machine: 'playstation',
  async run(env, units) {
    const [tests, rom, ...sources] = await Promise.all([
      pinned(env, TESTS).then(unzip), openBios(env), ...FILES.map(async (file) => ({ file, text: await env.text(file) })),
    ]);
    const launcher = new Launcher(sources, rom);
    const items: ItemResult[] = [];
    for (const p of PROGRAMS) {
      if (units && !units.includes(p.id)) continue;
      const file = (name: string): Uint8Array => {
        const bytes = tests.get(`${p.id}/${name}`);
        if (!bytes) throw new Error(`the release holds no ${p.id}/${name}`);
        return bytes;
      };
      const { text, session } = launcher.start(file(`${p.id.split('/')[1]}.exe`), p.seconds, p.opens);
      const log = (): string => new TextDecoder().decode(file('psx.log'));
      const failure = p.by === 'picture' ? await comparePicture(session, file('vram.png'), p.part)
        : p.by === 'log' ? compareLogs(text, log(), p.lines, p.but, p.near) : judge(text, log());
      items.push({ id: p.id, passed: failure === null ? 1 : 0, total: 1, failures: failure === null ? [] : [failure] });
    }
    return { check: 'playstation-ps1-tests', unit: 'program', items };
  },
};
