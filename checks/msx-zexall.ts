// Runs ZEXALL (the Z80 instruction exerciser of Frank D. Cringle, revised by J.G. Harston; GPL-2.0), its CP/M build
// zexall.com from github.com/agn453/ZEXALL at a fixed commit, on the MSX1 (machines/msx, root msx) on the WebAssembly
// tier (src/wasm.ts), started from a cartridge by C-BIOS 0.29a (BSD-2-Clause; the main and logo ROMs of its release
// archive, fetched from SourceForge), as the machine's setup starts it. Every file fetched is named by its SHA-256.
//
// The cartridge is this check's own (HARNESS, assembled by z80asm.ts): an MSX cartridge of 32 KiB in slot 1 whose
// "AB" header C-BIOS finds and whose INIT routine C-BIOS calls. It turns interrupts off (and the VDP's, by writing 0
// to its register 1, which also blanks the picture), selects slot 3 (the RAM) for
// pages 0, 2 and 3 through the PPI's port A and secondary slot 0 for every page of slot 3 through 0xFFFF, copies
// zexall.com to 0x0100 and a CP/M BDOS of its own (function 2, print the character in E, and function 9, print the
// string at DE up to "$") to 0xF000, puts JP 0xF000 at 0x0005 and JP 0xF080 (a loop) at 0x0000, and jumps to 0x0100.
// The BDOS writes what it prints into RAM from 0xC000, with the address of its end at 0xF0FE.
//
// ZEXALL runs each test over many states of the processor and compares a CRC of the results with the CRC that, as
// its source says, was found on a real Z80. The items are its tests, named as it prints them (without the dots that
// pad the names), each run from power-on on its own: before the run, the table address in its `ld hl, tests` (found
// by the instructions that read the table: `ld a,(hl); inc hl; or (hl); jp z`) is set to the test's entry and the
// entry after it to 0. A test passes when it prints "OK" after its name, and fails when it prints "ERROR" or prints
// neither within MAX_FRAMES frames.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import type { Design } from '../src/ir.ts';
import { wasm } from '../src/wasm.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { unzip } from './formats.ts';
import { assembleZ80 } from './z80asm.ts';

export const ZEXALL_COMMIT = '8f71d418bae69a476a5a0e5c6e122c8801b8d9f4';
const ZEXALL = `https://raw.githubusercontent.com/agn453/ZEXALL/${ZEXALL_COMMIT}/zexall.com`;
const ZEXALL_SHA256 = '6e2da55147a04f28d303d5da6a1e6b771557ac244653590a0f24a2d39c8537e8';
const CBIOS = 'https://downloads.sourceforge.net/project/cbios/cbios/0.29/cbios-0.29a.zip';
const CBIOS_MAIN = { name: 'cbios-0.29a/roms/cbios_main_msx1.rom', sha256: '921d35edf143f1fde8e53570f92f85e05854610d6a5ea76cce881f2f9040cd9c' };
const CBIOS_LOGO = { name: 'cbios-0.29a/roms/cbios_logo_msx1.rom', sha256: '8ad88a4653e26bdbd4c38329fe0a115846e9aa0866b0ac1fe1dd2c260c9932b3' };
export const FILES = ['machines/msx/msx.ugm', 'machines/tms9918/tms9918.ugm', 'machines/ay38910/ay38910.ugm', 'machines/i8255/i8255.ugm', 'machines/z80/z80.ugm'];
const FRAME = 59736; // ticks in a frame
const MAX_FRAMES = 400_000;
const NAME_OFFSET = 65; // in a test's data: the flags mask (1), three cases of 20 bytes and the CRC (4), then its name
const OUTPUT = 0xc000;

const HARNESS = `
        org 0x4000
        db 0x41, 0x42
        dw init, 0, 0, 0, 0, 0, 0
init    di
        xor a
        out (0x99), a
        ld a, 0x81
        out (0x99), a
        ld a, 0xf7
        out (0xa8), a
        xor a
        ld (0xffff), a
        ld hl, program
        ld de, 0x0100
        ld bc, length
        ldir
        ld hl, bdos_image
        ld de, 0xf000
        ld bc, 0x100
        ldir
        ld a, 0xc3
        ld (0x0005), a
        ld (0x0000), a
        ld hl, 0xf000
        ld (0x0006), hl
        ld hl, 0xf080
        ld (0x0001), hl
        ld hl, ${OUTPUT}
        ld (0xf0fe), hl
        jp 0x0100
        org 0x4100
program
        org 0x7000
bdos_image
        org 0xf000
bdos    push hl
        push de
        push bc
        push af
        ld a, c
        cp 2
        jr nz, string
        ld a, e
        call put
        jr out
string  cp 9
        jr nz, out
next    ld a, (de)
        cp 0x24
        jr z, out
        call put
        inc de
        jr next
out     pop af
        pop bc
        pop de
        pop hl
        ret
put     ld hl, (0xf0fe)
        ld (hl), a
        inc hl
        ld (0xf0fe), hl
        ret
        org 0xf080
stop    jr stop
`;

type Program = { cartridge: Uint8Array; main: Uint8Array; logo: Uint8Array; operand: number; table: number; names: string[] };

async function program(env: CheckEnv): Promise<Program> {
  const zexall = await env.fetch(ZEXALL);
  if (sha256(zexall) !== ZEXALL_SHA256) throw new Error('ZEXALL: zexall.com is not the file this check names');
  const archive = await unzip(await env.fetch(CBIOS));
  const rom = (f: { name: string; sha256: string }): Uint8Array => {
    const b = archive.get(f.name);
    if (!b || sha256(b) !== f.sha256) throw new Error(`C-BIOS 0.29a: ${f.name} is missing from the archive, or is not the file this check names`);
    return b;
  };
  const asm = assembleZ80(new Map([['harness.asm', `length equ ${zexall.length}\n${HARNESS}`]]), 'harness.asm');
  const cartridge = asm.memory.slice(0x4000, 0xc000);
  cartridge.set(zexall, 0x0100);
  cartridge.set(asm.memory.subarray(0xf000, 0xf100), 0x3000);
  // The table of tests, from the code that reads it.
  const sites: number[] = [];
  for (let i = 3; i + 4 <= zexall.length; i++) {
    if (zexall[i - 3] === 0x21 && zexall[i] === 0x7e && zexall[i + 1] === 0x23 && zexall[i + 2] === 0xb6 && zexall[i + 3] === 0xca) sites.push(i - 2);
  }
  if (sites.length !== 1) throw new Error(`ZEXALL: ${sites.length} places read a table of tests, not 1`);
  const word = (a: number): number => zexall[a - 0x100] | (zexall[a - 0x100 + 1] << 8); // by CP/M address
  const operand = sites[0] + 0x100;
  const table = word(operand);
  const names: string[] = [];
  for (let t = table; word(t) !== 0; t += 2) {
    let name = '';
    for (let a = word(t) + NAME_OFFSET; zexall[a - 0x100] !== 0x24; a++) name += String.fromCharCode(zexall[a - 0x100]);
    name = name.replace(/\.+$/, '');
    if (names.includes(name)) throw new Error(`ZEXALL: two tests are named "${name}"`);
    names.push(name);
  }
  return { cartridge, main: rom(CBIOS_MAIN), logo: rom(CBIOS_LOGO), operand, table, names };
}

// Runs test k alone and returns its item.
function runTest(design: Design, p: Program, k: number): ItemResult {
  const name = p.names[k];
  const cartridge = p.cartridge.slice();
  const at = (cpm: number): number => 0x0100 + cpm - 0x100; // a CP/M address within the cartridge's copy
  const entry = p.table + 2 * k;
  cartridge[at(p.operand)] = entry & 0xff;
  cartridge[at(p.operand) + 1] = entry >> 8;
  cartridge[at(entry + 2)] = 0;
  cartridge[at(entry + 3)] = 0;
  const s = new Session(design, wasm);
  s.load('firmware', p.main);
  s.load('logo', p.logo);
  s.load('cartridge', cartridge);
  const m = s.machine;
  const ram = m.memSlot('ram');
  let read = OUTPUT;
  let line = '';
  for (let frame = 0; frame < MAX_FRAMES; frame++) {
    s.run(FRAME);
    const end = Number(m.memValue(ram, 0xf0fe) | (m.memValue(ram, 0xf0ff) << 8n));
    for (; read < end && read < 0xf000; read++) {
      const c = Number(m.memValue(ram, read));
      if (c === 10) continue;
      if (c !== 13) {
        line += String.fromCharCode(c);
        continue;
      }
      const l = line;
      line = '';
      if (!l.startsWith(name)) continue;
      if (/ OK$/.test(l)) return { id: name, passed: 1, total: 1, failures: [] };
      if (l.includes('ERROR')) return { id: name, passed: 0, total: 1, failures: [l.slice(name.length).replace(/^\.+/, '').trim()] };
    }
  }
  return { id: name, passed: 0, total: 1, failures: [`no result after ${MAX_FRAMES} frames`] };
}

export const msxZexall: Check = {
  id: 'msx-zexall',
  machine: 'msx',
  divide: { slices: 10, units: async (env) => (await program(env)).names },
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    const p = await program(env);
    const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'msx');
    const items = p.names.flatMap((name, k) => (units && !units.includes(name) ? [] : [runTest(design, p, k)]));
    return { check: this.id, unit: 'test', items };
  },
};
