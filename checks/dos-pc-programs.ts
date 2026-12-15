// Runs a person's own DOS programs, each a DJGPP-style protected-mode program (go32-v2) that CWSDPMI serves, on the PC
// with an 80486DX (machines/dos-pc, root dos_pc_486) on the compiled tier, and records what they show. Each program's
// file is read from a person's own copy, named by its length and SHA-256, and never stored anywhere; FreeDOS and
// CWSDPMI are fetched from their publishers, pinned by SHA-256, as checks/dos-pc-freedos.ts and checks/dos-pc-cwsdpmi.ts
// fetch them.
//
// The PC boots FreeDOS 1.4 from the hard disk as checks/dos-pc-freedos.ts boots it, with CWSDPMI.EXE and the
// program on the disk, and AUTOEXEC.BAT runs the program by its name; no key is pressed, and nothing else is given to
// it. The machine runs for RUN_SECONDS seconds of its own time from power-on.
//
// The outcomes (the unit) of a program:
//   its video mode         at the end, the BIOS data area's video mode (0040:0049h) is the mode that the program is
//                          stated to set
//   its picture moves      two of the frames at MOVING seconds (every second from 20 to 30) differ
// Each outcome's checkpoints are the SHA-256 of the screen's frame (its pixels as RGBA) at each of CHECKPOINTS seconds,
// so that a run on another host is compared with this one frame by frame. These outcomes judge only that the program
// starts, takes its video mode, and goes on drawing: not that what it draws is what it draws on any other PC.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { compiled } from '../src/compile.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, Checkpoint, ItemResult, OwnFile } from '../src/evidence.ts';
import { vgaBios } from './egabios.ts';
import { cmos, ROMBIOS, ROMBIOS_SHA256 } from './dos-pc-rombios.ts';
import { freedosBootDisk, hardDisk } from './dos-pc-freedos.ts';
import { cwsdpmi } from './dos-pc-cwsdpmi.ts';
import { machineDescription } from './tiers.ts';

const CLOCK = 19090908;
export const RUN_SECONDS = 30;
// The seconds at which the picture is sampled for whether it moves: every second from 20 to 30.
export const MOVING = [20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30];
export const CHECKPOINTS = [10, ...MOVING];

// A program: its check's id, the file, and the video mode it sets (a mode of INT 10h AH = 00h).
export type DosProgram = { id: string; file: OwnFile; mode: number };

// Retrograde's demos (a FreePascal engine for DOS and Linux), built unmodified from its revision
// 5f554f3a5ad85debef0eab63576502138f6e3ac6 by FreePascal 3.2.2's compiler for go32v2, made so:
//   GNU binutils 2.42 (binutils-2.42.tar.xz, SHA-256 f6e4d41fd5fc778b06b7891457b3620da5ecea1006c6a4a41ae998109f85a800),
//     configured --target=i386-pc-msdosdjgpp --disable-nls --disable-werror --disable-gdb --disable-gprofng
//     MAKEINFO=true, built and installed with MAKEINFO=true;
//   FreePascal 3.2.2's sources (fpc-3.2.2.source.tar.gz, SHA-256
//     d542e349de246843d4f164829953d1f5b864126c5b62fd17c9b45b33e23d2f44), built by the upstream compiler of
//     fpc-3.2.2.x86_64-linux.tar (SHA-256 5adac308a5534b6a76446d8311fc340747cbb7edeaacfe6b651493ff3fe31e83; its ppcx64,
//     a52213d8...) with `make crossall CPU_TARGET=i386 OS_TARGET=go32v2 PP=<ppcx64> BINUTILSPREFIX=i386-pc-msdosdjgpp-
//     OPT=-v0`, then `make crossinstall` with the same and INSTALL_PREFIX; the ppcross386 made has SHA-256
//     e5c0907f2a1518c05b39bde9e3d47df720083ed1082451084dc04e26d9222d29 on the day it was built;
//   each demo, in the engine's checkout: `ppcross386 -Tgo32v2 -XPi386-pc-msdosdjgpp- -Fu<units>/go32v2/* src/app/bin/<demo>.pas
//     -FE./built` with compile.sh's -Fu paths (src/engine/core, platform, input, render, src/app, screens, actors).
// The run-time library holds the date of the day it was built ("FPC 3.2.2 [yyyy/mm/dd]"), so a build on another day
// gives other files. A second toolchain built the same way from scratch on the same day gave the same eight files,
// byte for byte. Those that ask for SVGA (VBE)
// fall back to the VGA's mode 13h, as the program does where no VBE answers, and the VGA BIOS of these runs has none.
// Each runs without the engine's folder of assets (pictures, sounds and music), which its build puts beside it, and
// goes on without the files it would read there, as it does wherever one is missing: with them, the demos that read
// pictures convert each picture's pixels to the palette before their first frame, which on this PC takes longer than
// RUN_SECONDS of its time (VGA2D's first frame comes at 47 seconds): its 80486's instructions take Intel's counts, but
// the x86 family description has no cache, so that each of their accesses and code fetches is a bus cycle (about 4.3
// million instructions a second in that conversion, 4.4 clocks each).
export const PROGRAMS: DosProgram[] = [
  { id: 'retrograde-vga2d', file: { name: 'VGA2D.EXE', bytes: 420988, sha256: '13e1604420cb171d252184a2636aa64a03d71dcc0a1e01e9f706f815674b362e' }, mode: 0x13 },
  { id: 'retrograde-cga2d', file: { name: 'CGA2D.EXE', bytes: 420988, sha256: 'b4a907e08f9ef030e4e41a0dd99e94d840f4897227fbaa529008bce449ab3ab7' }, mode: 0x04 },
  { id: 'retrograde-ega2d', file: { name: 'EGA2D.EXE', bytes: 420988, sha256: '758c887da0a1150d3fd7c84e85e53bebdda6a30db19ea5c84dd483bf2e5ff635' }, mode: 0x0D },
  { id: 'retrograde-wire3d', file: { name: 'WIRE3D.EXE', bytes: 433503, sha256: 'cc4938931420c9e18a351cfb4f5ca3cb39d7bb15ece879ce2510cd01cc7ee0b6' }, mode: 0x13 },
  { id: 'retrograde-solid3d', file: { name: 'SOLID3D.EXE', bytes: 447293, sha256: '7a83504a57bdc2c07518b12a62060dd131c29821c0bb21fe4859ca68a4c65607' }, mode: 0x13 },
  { id: 'retrograde-tex3d', file: { name: 'TEX3D.EXE', bytes: 453157, sha256: '77b54ca97cbcd1e39a0f470395381147bd011aa06cb1194411d56af5b484eb4e' }, mode: 0x13 },
  { id: 'retrograde-svga2d', file: { name: 'SVGA2D.EXE', bytes: 425116, sha256: '889e9937d2edccb483be6c6084acb15a368d029ee4119d87342df832eb46ba46' }, mode: 0x13 },
];

function programCheck(p: DosProgram): Check {
  return {
    id: `dos-pc-${p.id}`,
    machine: 'dos-pc',
    own: [p.file],
    async run(env: CheckEnv): Promise<CheckResult> {
      const exe = await env.own(p.file);
      if (!exe) throw new Error(`${p.file.name}: this host holds no copy`);
      const disk = hardDisk(await freedosBootDisk(env), `${p.file.name.replace(/\.EXE$/, '')}\n`,
        [{ path: 'CWSDPMI.EXE', bytes: await cwsdpmi(env) }, { path: p.file.name, bytes: exe }]);
      const rom = await env.fetch(ROMBIOS);
      if (sha256(rom) !== ROMBIOS_SHA256) throw new Error('rombios: the file fetched is not the one this check was written for');
      const { sources } = await machineDescription(env, 'dos-pc');
      const s = new Session(elaborate(sources, 'dos_pc_486'), compiled);
      const setup = cmos();
      setup[0x3D] = 0x12; // the hard disk first, then the floppy disk
      s.load('bios', rom);
      s.load('cmos', setup);
      s.load('video_bios', vgaBios());
      s.load('drive_c', disk);
      const checkpoints: Checkpoint[] = [];
      let at = 0;
      for (const t of CHECKPOINTS) {
        let frame: Uint8Array | null = null;
        while (at < t * CLOCK) {
          const n = Math.min(CLOCK / 4, t * CLOCK - at);
          const f = s.run(n).frames.at(-1);
          if (f) frame = f.rgba;
          at += n;
        }
        checkpoints.push({ at: t, hash: frame ? sha256(frame) : '' });
      }
      const mode = Number(s.machine.memValue(s.machine.memSlot('board.ram'), 0x449));
      const hex = (n: number): string => `${n.toString(16).toUpperCase().padStart(2, '0')}h`;
      const moving = checkpoints.filter((c) => MOVING.includes(c.at));
      const item = (id: string, ok: boolean, why: string): ItemResult => ({ id, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [why], checkpoints });
      return {
        check: this.id, unit: 'outcome', items: [
          item('its video mode', mode === p.mode, `the video mode is ${hex(mode)}, not ${hex(p.mode)}`),
          item('its picture moves', moving.every((c) => c.hash !== '') && new Set(moving.map((c) => c.hash)).size > 1, 'every frame from 20 to 30 seconds is the same'),
        ],
      };
    },
  };
}

export const DOS_PROGRAM_CHECKS: Check[] = PROGRAMS.map(programCheck);
