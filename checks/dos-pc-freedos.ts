// Boots FreeDOS 1.4 (https://www.freedos.org, GPL-2.0) from the hard disk of the PC (machines/dos-pc, root dos_pc) on
// the compiled tier, with the Bochs project's legacy ROM BIOS and UGM's own VGA BIOS as checks/dos-pc-rombios.ts gives
// them, and its setup memory with the hard disk first in the boot order. The floppy edition of FreeDOS 1.4 is fetched
// at test time, pinned by SHA-256, and never committed; the hard disk is made from the files of its 720 KB boot disk.
//
// rombios's floppy disk driver reads a track without seeking to it first (it relies on a controller that moves its
// heads to the track a command names, as Bochs's does); the uPD765 seeks only when asked, so on this PC rombios reads
// no track of a floppy disk but the first. The hard disk is read through rombios's ATA driver, by 16-bit transfers of
// the IDE card's data register.
//
// The hard disk (hardDisk()) is the IDE card's 21 MB disk (615 cylinders, 4 heads, 17 sectors): a master boot record of
// this check's own, which loads the active partition's first sector by INT 13h and runs it with DL = 80h; one active
// partition of type 01h (FAT12) from the second track, 16,320 sectors, whose boot sector is the one of FreeDOS's boot
// disk (the FAT12 boot sector that FreeDOS's SYS writes) with this volume's BIOS parameter block; and the files
// KERNEL.SYS and COMMAND.COM from FreeDOS's boot disk, FDCONFIG.SYS, which names COMMAND.COM as the shell, and
// AUTOEXEC.BAT, which writes a line of its own.
//
// The outcomes (the unit) are what the screen shows within RUN ticks:
//   booting from the hard disk     the BIOS's "Booting from Hard Disk..."
//   FreeDOS's kernel starts        the kernel's banner, "FreeDOS kernel"
//   the kernel finds drive C       its line for the partition, "C: HD1, Pri[ 1]"
//   AUTOEXEC.BAT runs              COMMAND.COM writes the line AUTOEXEC.BAT echoes
//   the prompt                     COMMAND.COM's prompt, "C:\>"

import { Session } from '../src/host.ts';
import { compiled } from '../src/compile.ts';
import { elaborate } from '../src/elaborate.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { readFile, writeFiles } from '../web/fat.ts';
import { Asm, mem } from './asm86.ts';
import { vgaBios } from './egabios.ts';
import { unzip } from './formats.ts';
import { cmos, ROMBIOS, ROMBIOS_SHA256 } from './dos-pc-rombios.ts';
import { machineDescription } from './tiers.ts';

export const FREEDOS = 'https://www.ibiblio.org/pub/micro/pc-stuff/freedos/files/distributions/1.4/FD14-FloppyEdition.zip';
export const FREEDOS_SHA256 = '45b1fa7c52dd996c3bfa5e352ffcd410781b952a6ad629f15a4c9ec4bbaefc5a';
const CLOCK = 19090908;
const RUN = 20 * CLOCK;
export const ECHOED = 'UGM: FreeDOS runs on the PC AT with an 80386';

const BYTES = 21411840;
const HEADS = 4;
const SPT = 17;
const START = 17;
const SECTORS = 16320;
const SPC = 4;
const ROOT = 512;

// The master boot record's code: at 0:7C00h it moves itself to 0:0600h, finds the active entry of the partition
// table, reads that partition's first sector to 0:7C00h through INT 13h by the entry's CHS address, and runs it with
// DL = 80h; with no active entry, or a read that fails, INT 18h.
export function masterBootRecord(): Uint8Array {
  const a = new Asm(0x7C00);
  a.cli().xor('ax', 'ax').mov('ss', 'ax').mov('sp', 0x7C00).mov('ds', 'ax').mov('es', 'ax').sti().cld();
  a.mov('si', 0x7C00).mov('di', 0x600).mov('cx', 256).rep().movsw();
  const moved = 0x600 + a.build().length + 5; // after this far jump
  a.db(0xEA).dw(moved).dw(0);
  const first = a.build();
  const b = new Asm(moved);
  b.mov('si', 0x7BE).mov('cx', 4);
  b.label('find').cmp(mem('si', 0, null, 1), 0x80).j('je', 'found').add('si', 16).j('loop', 'find').int(0x18);
  b.label('found').mov('dx', mem('si', 0)).mov('cx', mem('si', 2)).mov('dl', 0x80).mov('bx', 0x7C00).mov('ax', 0x0201).int(0x13);
  b.j('jc', 'fail').db(0xEA).dw(0x7C00).dw(0);
  b.label('fail').int(0x18);
  const code = new Uint8Array(446);
  code.set(first);
  code.set(b.build(), first.length);
  return code;
}

// A CHS address as a partition table holds it.
function chs(lba: number): number[] {
  const c = Math.floor(lba / (HEADS * SPT));
  const h = Math.floor(lba / SPT) % HEADS;
  const s = (lba % SPT) + 1;
  return [h, s | ((c >> 8) << 6), c & 255];
}

// The hard disk (see above), from FreeDOS's 720 KB boot disk, with AUTOEXEC.BAT's commands and other files.
export function hardDisk(boot: Uint8Array, autoexec = `echo ${ECHOED}\n`, more: { path: string; bytes: Uint8Array }[] = []): Uint8Array {
  const img = new Uint8Array(BYTES);
  img.set(masterBootRecord(), 0);
  img.set([0x80, ...chs(START), 0x01, ...chs(START + SECTORS - 1)], 446);
  const dv = new DataView(img.buffer);
  dv.setUint32(446 + 8, START, true);
  dv.setUint32(446 + 12, SECTORS, true);
  img[510] = 0x55;
  img[511] = 0xAA;
  const at = START * 512;
  img.set(boot.subarray(0, 512), at);
  const v = new DataView(img.buffer, at, 512);
  const clusters = Math.floor(SECTORS / SPC);
  const spf = Math.ceil(((clusters + 2) * 3) / 2 / 512);
  v.setUint16(11, 512, true);
  img[at + 13] = SPC;
  v.setUint16(14, 1, true);
  img[at + 16] = 2;
  v.setUint16(17, ROOT, true);
  v.setUint16(19, SECTORS, true);
  img[at + 21] = 0xF8;
  v.setUint16(22, spf, true);
  v.setUint16(24, SPT, true);
  v.setUint16(26, HEADS, true);
  v.setUint32(28, START, true);
  v.setUint32(32, 0, true);
  img[at + 36] = 0x80;
  for (let k = 0; k < 2; k++) img.set([0xF8, 0xFF, 0xFF], at + (1 + k * spf) * 512);
  const file = (path: string): Uint8Array => {
    const f = readFile(boot, path);
    if (!f) throw new Error(`FreeDOS's boot disk has no ${path}`);
    return f;
  };
  const text = (t: string): Uint8Array => new TextEncoder().encode(t.replace(/\n/g, '\r\n'));
  return writeFiles(img, [
    { path: 'KERNEL.SYS', bytes: file('KERNEL.SYS') },
    { path: 'COMMAND.COM', bytes: file('FREEDOS/BIN/COMMAND.COM') },
    { path: 'FDCONFIG.SYS', bytes: text('FILES=20\nBUFFERS=20\nSHELL=C:\\COMMAND.COM C:\\ /E:1024 /P=C:\\AUTOEXEC.BAT\n') },
    { path: 'AUTOEXEC.BAT', bytes: text(`@echo off\n${autoexec}`) },
    ...more,
  ]);
}

// The text of the VGA's screen in 80-column text mode (plane 0's even bytes), one string per row.
export function vgaText(s: Session): string[] {
  const m = s.machine;
  const vram = m.memSlot('card.vram');
  return Array.from({ length: 25 }, (_, r) => Array.from({ length: 80 }, (_, c) => {
    const ch = Number(m.memValue(vram, (r * 80 + c) * 2));
    return ch >= 32 && ch < 127 ? String.fromCharCode(ch) : ' ';
  }).join('').trimEnd());
}

// FreeDOS's 720 KB boot disk, from its release.
export async function freedosBootDisk(env: CheckEnv): Promise<Uint8Array> {
  const zip = await env.fetch(FREEDOS);
  if (sha256(zip) !== FREEDOS_SHA256) throw new Error('FreeDOS: the file fetched is not the release this check was written for');
  const boot = (await unzip(zip)).get('720k/x86BOOT.img');
  if (!boot) throw new Error('FreeDOS\'s archive has no 720k/x86BOOT.img');
  return boot;
}

// The PC started with rombios, UGM's VGA BIOS and the setup memory with the hard disk first in the boot order, and
// `disk` as its hard disk, run until the screen's text satisfies `done` (looked at every quarter of a second) or for
// RUN ticks.
export async function bootFromHardDisk(env: CheckEnv, disk: Uint8Array, done: (text: string) => boolean, root = 'dos_pc'): Promise<{ s: Session; text: string }> {
  const rom = await env.fetch(ROMBIOS);
  if (sha256(rom) !== ROMBIOS_SHA256) throw new Error('rombios: the file fetched is not the one this check was written for');
  const { sources } = await machineDescription(env, 'dos-pc');
  const s = new Session(elaborate(sources, root), compiled);
  const setup = cmos();
  setup[0x3D] = 0x12; // the hard disk first, then the floppy disk
  s.load('bios', rom);
  s.load('cmos', setup);
  s.load('video_bios', vgaBios());
  s.load('drive_c', disk);
  let text = '';
  for (let ticks = 0; ticks < RUN && !done(text); ticks += CLOCK / 4) {
    s.run(CLOCK / 4);
    text = vgaText(s).join('\n');
  }
  return { s, text };
}

// The check on the PC `root` (dos_pc, or dos_pc_486 with the 80486DX, whose check's id ends in -486).
export const freedosCheck = (root: string): Check => ({
  id: root === 'dos_pc' ? 'dos-pc-freedos' : 'dos-pc-freedos-486',
  machine: 'dos-pc',
  async run(env: CheckEnv): Promise<CheckResult> {
    const boot = await freedosBootDisk(env);
    const { text } = await bootFromHardDisk(env, hardDisk(boot), (t) => /C:\\>/.test(t), root);
    const shows = (id: string, what: string): ItemResult => {
      const ok = text.includes(what);
      return { id, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [`the screen does not show "${what}":\n${text}`] };
    };
    return {
      check: this.id, unit: 'outcome', items: [
        shows('booting from the hard disk', 'Booting from Hard Disk...'),
        shows('FreeDOS\'s kernel starts', 'FreeDOS kernel'),
        shows('the kernel finds drive C', 'C: HD1, Pri[ 1]'),
        shows('AUTOEXEC.BAT runs', ECHOED),
        shows('the prompt', 'C:\\>'),
      ],
    };
  },
});
export const dosPcFreedos = freedosCheck('dos_pc');
export const dosPcFreedos486 = freedosCheck('dos_pc_486');
