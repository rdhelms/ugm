// Runs the power-on self-test (POST) of GLaBIOS 0.4.2 (https://github.com/640-KB/GLaBIOS, GPL-3.0), the release built
// for the PC/XT 5160 with an 8088 (GLABIOS_0.4.2_8X.ROM), on the IBM PC XT with CGA (machines/ibmpc, root ibm_pc_xt)
// on the compiled tier. The ROM is fetched at test time, pinned by SHA-256, and never committed.
//
// GLABIOS.ASM at v0.4.2 enables these tests for the 5160: the CPU's registers, the BIOS ROM's checksum, counter 1 of
// the 8253 (the DRAM refresh counter), the 8237's registers, the 8259's mask register and an interrupt through it, base
// RAM written and read with parity checking, the 8237's terminal count on channel 0, the keyboard's reset and stuck
// keys, and the floppy disk controller with a seek of each drive. A failure of the first group (its header lists them
// with their beep codes) beeps and stops the POST; the others print "POST Error" and a name (KB, Key, FDC, DMA) and wait
// for a key. Only a POST in which every test passed goes on to load the boot sector, so drive A holds a disk whose
// boot sector is this check's own (BOOT): it writes a mark to memory and halts.
//
// The outcomes (the unit) are what the check reads after RUN ticks:
//   boot sector reached      the mark is in memory: no test stopped the POST
//   no POST Error            the screen shows no "POST Error"
//   RAM 640 KB OK            the screen shows "RAM [ 640 KB OK ]": the RAM test passed over all 640 KB
//   8088 found               the screen shows "CPU [ 8088 ]"
//   2 floppy drives found    the screen shows "FDD [ 2 ]"

import { elaborate, type Source } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { sourcesFor } from '../src/sources.ts';
import { compiled } from '../src/compile.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Asm, mem, word } from './asm86.ts';

export const GLABIOS = 'https://github.com/640-KB/GLaBIOS/releases/download/v0.4.2/GLABIOS_0.4.2_8X.ROM';
export const GLABIOS_SHA256 = 'c2bc9ec1893c0ea4098433c862b97e546c4877c6a21c5bc23792ea2b6639c7d4';
// The directories that the PC's description may use, with their files (src/sources.ts takes those it needs).
const DIRS: Record<string, string[]> = {
  ibmpc: ['ibmpc.ugm'], i8088: ['i8088.ugm', 'bench.ugm'], x86: ['x86.ugm'], i8259: ['i8259.ugm'], i8253: ['i8253.ugm'],
  i8255: ['i8255.ugm'], i8237: ['i8237.ugm'], upd765: ['upd765.ugm'], cga: ['cga.ugm'], ega: ['ega.ugm'], vga: ['vga.ugm'],
  ata: ['ata.ugm'],
  ns16450: ['ns16450.ugm'], serialmouse: ['serialmouse.ugm'], ym3812: ['ym3812.ugm'], adlib: ['adlib.ugm'],
  soundblaster: ['soundblaster.ugm'], kit: ['display.ugm', 'font.ugm', 'pad.ugm', 'random.ugm', 'sound.ugm'],
};
const CLOCK = 4772727; // ticks a second
const RUN = 15 * CLOCK;
const MARK = 0x0500; // where BOOT writes its mark
const MARK_VALUE = 0x4755;

// The boot sector: writes MARK_VALUE at 0000:MARK and halts with interrupts disabled.
function bootSector(): Uint8Array {
  const a = new Asm(0x7C00);
  a.xor('ax', 'ax').mov('ds', 'ax').mov(word(mem('', MARK)), MARK_VALUE).cli().label('halt').db(0xF4).jmp('halt'); // F4: HLT
  const code = a.build();
  const sector = new Uint8Array(512);
  sector.set(code);
  sector.set([0x55, 0xAA], 510);
  return sector;
}

function screen(s: Session): string[] {
  const m = s.machine;
  const vram = m.memSlot('card.video.vram');
  return Array.from({ length: 25 }, (_, r) => Array.from({ length: 80 }, (_, c) => {
    const ch = Number(m.memValue(vram, (r * 80 + c) * 2));
    return ch >= 32 && ch < 127 ? String.fromCharCode(ch) : ' ';
  }).join('').trimEnd());
}

// The sources of the PC (machines/ibmpc and the directories it uses).
export async function ibmpcSources(env: CheckEnv): Promise<Source[]> {
  const dirs = await Promise.all(Object.entries(DIRS).map(async ([name, files]) => ({
    name, sources: await Promise.all(files.map(async (f) => ({ file: `machines/${name}/${f}`, text: await env.text(`machines/${name}/${f}`) }))),
  })));
  return sourcesFor(dirs, 'ibmpc');
}

export async function glabiosPost(env: CheckEnv): Promise<ItemResult[]> {
  const rom = await env.fetch(GLABIOS);
  if (sha256(rom) !== GLABIOS_SHA256) throw new Error('GLaBIOS: the file fetched is not the release this check was written for');
  const sources = await ibmpcSources(env);
  const s = new Session(elaborate(sources, 'ibm_pc_xt'), compiled);
  s.load('bios', rom);
  const disk = new Uint8Array(737280);
  disk.set(bootSector());
  s.load('drive_a', disk);
  s.run(RUN);
  const m = s.machine;
  const ram = m.memSlot('board.ram');
  const mark = Number(m.memValue(ram, MARK)) | (Number(m.memValue(ram, MARK + 1)) << 8);
  const text = screen(s).join('\n');
  const item = (id: string, ok: boolean, why: string): ItemResult => ({ id, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [why] });
  const shows = (re: RegExp, id: string): ItemResult => item(id, re.test(text), `the screen does not show ${re}:\n${text}`);
  return [
    item('boot sector reached', mark === MARK_VALUE, `no mark after ${RUN / CLOCK} s:\n${text}`),
    item('no POST Error', !/POST Error/.test(text), text),
    shows(/RAM {4}\[ 640 KB OK \]/, 'RAM 640 KB OK'),
    shows(/CPU {4}\[ 8088 \]/, '8088 found'),
    shows(/FDD {4}\[ 2 \]/, '2 floppy drives found'),
  ];
}

export const ibmpcGlabiosPost: Check = {
  id: 'ibmpc-glabios-post',
  machine: 'ibmpc',
  async run(env: CheckEnv): Promise<CheckResult> {
    return { check: this.id, unit: 'outcome', items: await glabiosPost(env) };
  },
};
