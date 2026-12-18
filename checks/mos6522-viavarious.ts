// VICE's VIA tests for the 1541 (testprogs/drive/viavarious of VICE's test programs,
// https://sourceforge.net/p/vice-emu/code/HEAD/tree/testprogs/, at revision REVISION), fetched at test time: the disk
// viavarious.d64 of 14 programs, VIA1 to VIA21. Their readme states "reference data comes from my 1541C and is also
// checked against my 1541-II"; it states no licence. Each program holds sub-tests A, B, ... of 32 or 64 bytes of drive
// code each, which it puts into a frame of drive code, writes to the drive's memory at $0300 with M-W commands and starts
// with M-E. The frame runs the sub-test, which reads a VIA's registers or port 256 times into 256 bytes of the drive's
// memory, and then waits for the computer to take those bytes over the serial bus. The program compares the bytes it
// takes with the 256 bytes of reference data that it holds for the sub-test.
//
// Here each sub-test runs on the Commodore 64 with its 1541 (machines/c64, root c64_1541) on the WebAssembly tier
// (src/wasm.ts), from the state of both a power-on and 3,000,000 cycles of the drive later: Open ROMs' KERNAL, BASIC
// and character set, as checks/c64-lorenz.ts fetches them, and UGM's DOS for the drive (checks/c1541-dos.ts). The
// programs' own computer side does not run: they write their commands with the KERNAL's CIOUT, and Open ROMs' CIOUT
// (at commit OPEN_ROMS) sends the wrong byte (the byte its routine last shifted out, not the byte it was given). So a
// program of UGM's own (COMPUTER below) does what the test program's computer side does up to the transfer: it writes
// the same frame of drive code, with the sub-test in it, with M-W commands and starts it with M-E, each command sent as
// the name of a file opened on the command channel. The check reads the frame's 256 bytes from the drive's memory once
// the drive waits to send them, and a sub-test passes when they are the reference data. Where each program keeps its
// frame, its sub-tests, its reference data and its count of sub-tests is read from the program's own instructions
// that use them.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import { assemble, image } from '../test/asm6502.ts';
import { C64_FILES } from './c64-test-card.ts';
import { ugmDos } from './c1541-dos.ts';
import { fileOf } from './d64.ts';
import { unitsOfRun } from './singlestep.ts';

const REVISION = 46550;
// The disk, as the check fetches it (test/fetched.ts holds it among the files that the project never holds).
export const DISK = {
  url: `https://svn.code.sf.net/p/vice-emu/code/!svn/bc/${REVISION}/testprogs/drive/viavarious/viavarious.d64`,
  sha256: 'fb4ff1029d0bc96d75654b225bc57d470f5870e7886e1d52c3e64840c21af1ae',
};
const OPEN_ROMS = 'ad178dbe4d48cd6a317737a8e0e7e662f7e33d32';
const ROMS: [string, string, string][] = [
  ['kernal', 'kernal_generic.rom', '88e86ed3d0c710edab8f90ad146faa8de1ead11f43494b176c7b54724ca721c6'],
  ['basic', 'basic_generic.rom', '54a1464b4b27c9dc61bbd62a818fdd12ec99af9089111005a5add0ad0e6bd5ec'],
  ['chargen', 'chargen_openroms.rom', '5e3451466841b93df7e01e4b635b07b8d8633351bae483b1961d96b3131186e7'],
];
const PROGRAMS = ['VIA1', 'VIA2', 'VIA3', 'VIA3A', 'VIA4', 'VIA5', 'VIA9', 'VIA10', 'VIA11', 'VIA12', 'VIA13', 'VIA14', 'VIA20', 'VIA21'];
// The longest that a sub-test may take, from the computer's SYS to the drive's bytes ready, in cycles of the drive.
const LIMIT = 3000000;

// UGM's program for the computer side (MIT OR Apache-2.0): at $C000, given at $C300 the frame of drive code with the
// sub-test in it, at $C2F0 its length in blocks of 32 bytes, at $C2F2 its address in the drive and at $C2F4 the
// address at which it starts.
const COMPUTER = `
IMAGE = $C300
BLOCKS = $C2F0
DEST = $C2F2
EXEC = $C2F4
NAMEB = $C200
CHUNK = $FB
SETLFS = $FFBA
SETNAM = $FFBD
OPEN = $FFC0
LDTND = $98
.org $C000
start: LDA #0
 STA CHUNK
mw: LDA #$4D
 STA NAMEB
 LDA #$2D
 STA NAMEB+1
 LDA #$57
 STA NAMEB+2
 LDA CHUNK
 LSR A
 LSR A
 LSR A
 CLC
 ADC DEST+1
 STA NAMEB+4
 LDA CHUNK
 ASL A
 ASL A
 ASL A
 ASL A
 ASL A
 TAX
 CLC
 ADC DEST
 STA NAMEB+3
 BCC mw_hi
 INC NAMEB+4
mw_hi: LDA #$20
 STA NAMEB+5
 LDA CHUNK
 LSR A
 LSR A
 LSR A
 CLC
 ADC #>IMAGE
 STA src+2
 LDY #0
src: LDA IMAGE,X
 STA NAMEB+6,Y
 INX
 INY
 CPY #$20
 BNE src
 LDA #38
 JSR send
 INC CHUNK
 LDA CHUNK
 CMP BLOCKS
 BNE mw
 LDA #$4D
 STA NAMEB
 LDA #$2D
 STA NAMEB+1
 LDA #$45
 STA NAMEB+2
 LDA EXEC
 STA NAMEB+3
 LDA EXEC+1
 STA NAMEB+4
 LDA #5
 JMP send
send: LDX #<NAMEB
 LDY #>NAMEB
 JSR SETNAM
 LDA #15
 LDX #8
 LDY #15
 JSR SETLFS
 JSR OPEN
 LDA #0
 STA LDTND
 RTS
`;

// Where a test program keeps what the check needs, read from its instructions (addresses in the computer's memory).
type Layout = {
  prg: Uint8Array; // the program file, its load address first
  load: number;
  tests: number; // its count of sub-tests
  frame: number; // the frame of drive code
  blocks: number; // the frame's length, in blocks of 32 bytes
  dest: number; // the frame's address in the drive
  exec: number; // the drive address at which the frame starts
  slot: number; // where the frame takes a sub-test's code
  length: number; // the length of each sub-test's code
  first: number; // the first sub-test's code; each next one follows
  data: number; // the first sub-test's reference data; each next one is 256 bytes on
  results: number; // the drive address of the frame's 256 bytes
};

// The first place in `p` from `from` on that has the bytes of `pattern` (null matches any byte), or an error.
function find(p: Uint8Array, pattern: (number | null)[], what: string, from = 0): number {
  for (let i = from; i + pattern.length <= p.length; i++) if (pattern.every((v, k) => v === null || p[i + k] === v)) return i;
  throw new Error(`the program has no ${what}`);
}

function layoutOf(prg: Uint8Array): Layout {
  const load = prg[0] | (prg[1] << 8);
  const word = (i: number): number => prg[i] | (prg[i + 1] << 8);
  const at = (address: number): number => address - load + 2;
  // The loop that runs every sub-test: PLA TAX INX CPX #tests BNE.
  const loop = find(prg, [0x68, 0xaa, 0xe8, 0xe0, null, 0xd0], 'loop over its sub-tests');
  // dotest: LDY #>(first - length) LDA #<(first - length) ... ADC #length ... LDA (addr),Y STA slot,Y ... LDA #<frame LDY #>frame LDX #blocks
  // JSR upload LDA #<exec LDY #>exec JSR start.
  const t = find(prg, [0xa0, null, 0xa9, null, 0xa6, null, 0x18, 0x69, null, 0x90, 0x01, 0xc8, 0xca, 0x10], 'choice of a sub-test');
  const length = prg[t + 8];
  const copy = find(prg, [0xb1, null, 0x99, null, null, 0xc8, 0xc0, length, 0xd0], 'copy of a sub-test into its frame', t);
  const up = find(prg, [0xa9, null, 0xa0, null, 0xa2, null, 0x20, null, null, 0xa9, null, 0xa0, null, 0x20], 'upload of its frame', copy);
  // calcaddr: ... ADC #>data STA add2+1 LDA #<data STA add2 RTS.
  const calc = find(prg, [0xa5, null, 0x18, 0x69, null, 0x85, null, 0xa9, null, 0x85, null, 0xa5, null, 0x18, 0x69, null, 0x85, null, 0xa9, null, 0x85, null, 0x60], 'reference data');
  // The frame's M-W command, "M-W" lo hi $20.
  const mw = find(prg, [0x4d, 0x2d, 0x57, null, null, 0x20], 'M-W command');
  const frame = prg[up + 1] | (prg[up + 3] << 8);
  const dest = word(mw + 3);
  const exec = prg[up + 10] | (prg[up + 12] << 8);
  // The frame's start: SEI JSR defaults JSR init LDA #0 LDY #0 STA results,Y.
  const s = at(frame) + exec - dest;
  if (prg[s] !== 0x78 || prg[s + 7] !== 0xa9 || prg[s + 11] !== 0x99) throw new Error('the frame does not start as expected');
  return {
    prg, load,
    tests: prg[loop + 4],
    frame, blocks: prg[up + 5], dest, exec,
    slot: word(copy + 3),
    length,
    first: ((prg[t + 1] << 8) | prg[t + 3]) + length,
    data: (prg[calc + 15] << 8) | prg[calc + 19],
    results: word(s + 12),
  };
}

async function pinned(env: CheckEnv, url: string, hash: string): Promise<Uint8Array> {
  const bytes = await env.fetch(url);
  if (sha256(bytes) !== hash) throw new Error(`${url} is not the file pinned (SHA-256 ${hash})`);
  return bytes;
}

async function layouts(env: CheckEnv): Promise<Map<string, Layout>> {
  const disk = await pinned(env, DISK.url, DISK.sha256);
  return new Map(PROGRAMS.map((name) => {
    const prg = fileOf(disk, name);
    if (prg === null) throw new Error(`the disk has no ${name}`);
    return [name, layoutOf(prg)];
  }));
}

const unitsOf = (all: Map<string, Layout>): string[] =>
  [...all].flatMap(([name, l]) => Array.from({ length: l.tests }, (_, k) => `${name} ${String.fromCharCode(65 + k)}`));

async function runTests(env: CheckEnv, units?: readonly string[]): Promise<ItemResult[]> {
  const all = await layouts(env);
  const names = unitsOfRun(unitsOf(all), units);
  const design = elaborate(await Promise.all(C64_FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'c64_1541(CART = 0)');
  const roms = await Promise.all(ROMS.map(([, file, hash]) => pinned(env, `https://raw.githubusercontent.com/MEGA65/open-roms/${OPEN_ROMS}/bin/${file}`, hash)));
  const s = new Session(design, wasm);
  ROMS.forEach(([storage], k) => s.load(storage, roms[k]));
  const dos = ugmDos();
  s.load('dos', dos);
  const m = s.machine;
  const ram = m.memSlot('board.ram');
  const dram = m.memSlot('drive.ram');
  const [sync, addr] = [m.signalSlot('drive.cpu.sync'), m.signalSlot('drive.cpu.addr')];
  const poke = (a: number, v: number): void => m.setMemValue(ram, a, BigInt(v));
  const peek = (a: number): number => Number(m.memValue(ram, a));
  const helper = image(assemble(COMPUTER), 0xc000, 0xc100);
  // Power-on: until BASIC waits for a key and the drive waits for ATN. Each sub-test starts from there.
  s.run(3000000);
  helper.forEach((v, k) => poke(0xc000 + k, v));
  const start = s.snapshot();
  const items: ItemResult[] = [];
  for (const unit of names) {
    s.restore(start);
    const [name, letter] = unit.split(' ');
    const l = all.get(name)!;
    const k = letter.charCodeAt(0) - 65;
    const frame = l.prg.slice(l.frame - l.load + 2, l.frame - l.load + 2 + 32 * l.blocks);
    const code = l.first + l.length * k - l.load + 2;
    frame.set(l.prg.subarray(code, code + l.length), l.slot - l.frame);
    const expected = l.prg.subarray(l.data + 256 * k - l.load + 2, l.data + 256 * k - l.load + 2 + 256);
    frame.forEach((v, i) => poke(0xc300 + i, v));
    [l.blocks, 0, l.dest & 0xff, l.dest >> 8, l.exec & 0xff, l.exec >> 8].forEach((v, i) => poke(0xc2f0 + i, v));
    // SYS 49152, typed.
    [...'SYS49152\r'].forEach((c, i) => poke(0x277 + i, c.charCodeAt(0)));
    poke(0xc6, 9);
    // The frame waits for ATN with BIT $1800, BPL: the drive's bytes are ready.
    const waiting = l.dest + 0x20;
    let ran = 0;
    let ready = false;
    while (!ready && ran < LIMIT) ran += m.run(Math.min(100000, LIMIT - ran), [sync], () => (ready = m.signalNumber(addr) === waiting));
    const got = Array.from({ length: 256 }, (_, i) => Number(m.memValue(dram, (l.results + i) & 0x7ff)));
    const failures: string[] = [];
    if (!ready) failures.push(`the drive gave no bytes in ${LIMIT} cycles`);
    else {
      const wrong = got.flatMap((v, i) => (v === expected[i] ? [] : [i]));
      if (wrong.length > 0) failures.push(`${wrong.length} of 256 bytes differ, first at ${wrong[0]}: ${wrong.slice(0, 8).map((i) => `${got[i].toString(16).padStart(2, '0')} (not ${expected[i].toString(16).padStart(2, '0')})`).join(', ')}`);
    }
    items.push({ id: unit, passed: failures.length === 0 ? 1 : 0, total: 1, failures });
  }
  return items;
}

export const mos6522Viavarious: Check = {
  id: 'mos6522-viavarious',
  machine: 'mos6522',
  divide: { slices: 4, units: async (env) => unitsOf(await layouts(env)) },
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    return { check: this.id, unit: 'sub-test', items: await runTests(env, units) };
  },
};
