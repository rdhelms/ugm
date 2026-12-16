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
//   its picture size       (for a program whose picture's size is stated) every frame at MOVING seconds is that size
// Each outcome's checkpoints are the SHA-256 of the screen's frame (its pixels as RGBA) at each of CHECKPOINTS seconds,
// so that a run on another host is compared with this one frame by frame. These outcomes judge only that the program
// starts, takes its video mode, and goes on drawing: not that what it draws is what it draws on any other PC.

import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, Checkpoint, ItemResult, OwnFile } from '../src/evidence.ts';
import { cmos, ROMBIOS, ROMBIOS_SHA256, startPc, ticksPerSecond } from './dos-pc-rombios.ts';
import { freedosBootDisk, hardDisk } from './dos-pc-freedos.ts';
import { cwsdpmi } from './dos-pc-cwsdpmi.ts';
import { machineDescription } from './tiers.ts';
import type { Session } from '../src/host.ts';

export const RUN_SECONDS = 30;
// The seconds at which the picture is sampled for whether it moves: every second from 20 to 30.
export const MOVING = [20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30];
export const CHECKPOINTS = [10, ...MOVING];

// A program: its check's id, the PC's root it runs on, the file, the video mode it sets (a mode of INT 10h AH = 00h),
// its picture's size where that is judged (width and height), and the files put on the disk beside it, each at its
// path there (none: the program alone).
export type DosProgram = { id: string; root: string; file: OwnFile; mode: number; size?: [number, number]; beside: { path: string; file: OwnFile }[]; sound?: Sound };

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
// byte for byte. Those that ask for SVGA (VBE) fall back to the VGA's mode 13h, as the program does where no VBE
// answers, and the VGA BIOS of these runs has none; they still draw into a surface of 640x480 and copy only its first
// 64,000 bytes to the screen (the engine's VGA backend), so that only the surface's top 100 rows are seen (the 3D demos'
// counters, and not their objects, at its centre).
//
// Each demo is run twice: alone (its check's id is the demo's), and with the engine's folder of assets (pictures,
// sounds and music) on the disk beside it, as its build puts it (ASSETS; the check's id ends in -assets). Alone, it goes
// on without the files it would read there, as it does wherever one is missing; with them, the demos that read pictures
// convert each picture's pixels to the palette before their first frame. Every run is on the PC with an 80486DX as
// machines/dos-pc gives it (dos_pc_486: the processor at 33 MHz, the I/O channel at 8.25 MHz), whose cache UGM's own
// option ROM starts as rombios's POST ends (checks/dos-pc-rombios.ts, cacheStartRom); FreeDOS, CWSDPMI and the
// program leave CR0's CD and NW clear.
const DEMOS: { id: string; file: OwnFile; mode: number }[] = [
  { id: 'retrograde-vga2d', file: { name: 'VGA2D.EXE', bytes: 420988, sha256: '13e1604420cb171d252184a2636aa64a03d71dcc0a1e01e9f706f815674b362e' }, mode: 0x13 },
  { id: 'retrograde-cga2d', file: { name: 'CGA2D.EXE', bytes: 420988, sha256: 'b4a907e08f9ef030e4e41a0dd99e94d840f4897227fbaa529008bce449ab3ab7' }, mode: 0x04 },
  { id: 'retrograde-ega2d', file: { name: 'EGA2D.EXE', bytes: 420988, sha256: '758c887da0a1150d3fd7c84e85e53bebdda6a30db19ea5c84dd483bf2e5ff635' }, mode: 0x0D },
  { id: 'retrograde-wire3d', file: { name: 'WIRE3D.EXE', bytes: 433503, sha256: 'cc4938931420c9e18a351cfb4f5ca3cb39d7bb15ece879ce2510cd01cc7ee0b6' }, mode: 0x13 },
  { id: 'retrograde-solid3d', file: { name: 'SOLID3D.EXE', bytes: 447293, sha256: '7a83504a57bdc2c07518b12a62060dd131c29821c0bb21fe4859ca68a4c65607' }, mode: 0x13 },
  { id: 'retrograde-tex3d', file: { name: 'TEX3D.EXE', bytes: 453157, sha256: '77b54ca97cbcd1e39a0f470395381147bd011aa06cb1194411d56af5b484eb4e' }, mode: 0x13 },
  { id: 'retrograde-svga2d', file: { name: 'SVGA2D.EXE', bytes: 425116, sha256: '889e9937d2edccb483be6c6084acb15a368d029ee4119d87342df832eb46ba46' }, mode: 0x13 },
];

// The engine's folder of assets at the same revision (its assets/), each file at its path there.
const ASSETS: { path: string; file: OwnFile }[] = [
  { path: 'ASSETS/MID/HEADS.MID', file: { name: 'heads.mid', bytes: 45958, sha256: '36818b6a9472411641dd26ee6ff183d084af04a8302aa26e5058fb4ca4c3cad2' } },
  { path: 'ASSETS/MID/LEVENT.MID', file: { name: 'levent.mid', bytes: 13642, sha256: '95788ab7deb62b7c041be1f6e3f6f545087f86bb92a57f40806ef03f4f7c7bde' } },
  { path: 'ASSETS/PCS/BEEP1.PCS', file: { name: 'beep1.pcs', bytes: 34, sha256: '4f7f7e49815d060f6a5fcc591f479703b0e9c970f80946915e8f3fd1cfe33aa2' } },
  { path: 'ASSETS/PCS/BEEP2.PCS', file: { name: 'beep2.pcs', bytes: 46, sha256: 'bd882858a5839ab8e81b01679bfc1da4b602e1bf6e3849aee36f172be8bbd0ce' } },
  { path: 'ASSETS/PCX/BALL.PCX', file: { name: 'ball.pcx', bytes: 5075, sha256: 'cfb1ca85d86ef68daf49664be77674e9a4a6ac813ba07e891f2515aa70b6b59d' } },
  { path: 'ASSETS/PCX/BALL2.PCX', file: { name: 'ball2.pcx', bytes: 5075, sha256: 'e81336d5a62b53e09dde7efdec13661c442a595f5892e8826a5c13203ad238cd' } },
  { path: 'ASSETS/PCX/BALL3.PCX', file: { name: 'ball3.pcx', bytes: 5075, sha256: '5d4dfdf0af71b6738966bacde9373f18eb4727d536b0cc61abbda8962c1d547d' } },
  { path: 'ASSETS/PCX/GRASS.PCX', file: { name: 'grass.pcx', bytes: 12387, sha256: 'a74d7811c3c3893cdf810e8ff84ae15655e2a4e9a4cbf48fd331ad01b150da3f' } },
  { path: 'ASSETS/PCX/MCRATE.PCX', file: { name: 'mcrate.pcx', bytes: 12334, sha256: '6decc49c26fa358c768dd4a2108db089e537d7f42836753df211fc71bbb3f68a' } },
  { path: 'ASSETS/WAV/BOUNCE.WAV', file: { name: 'bounce.wav', bytes: 59530, sha256: 'ec21ce3e8ade2de1b49ef0c5ec40c6b6a57e72e7e08c4f2dea37e433378d5a82' } },
  { path: 'ASSETS/WAV/BOUNCE2.WAV', file: { name: 'bounce2.wav', bytes: 128082, sha256: 'f2b9cc42730e71c2544df26abe392c76905a59af8bef2c00daae57139ab05902' } },
];

// The demos again on the PC whose video card is the CL-GD5422 (dos_pc_486_svga, machines/dos-pc), whose ROM is UGM's
// VGA BIOS with the VESA BIOS Extension (checks/egabios.ts, svgaBios): each check's id begins "dos-pc-svga-". Those
// that ask for SVGA of 640 x 480 get VBE mode 101h (the BIOS's mode 5Fh), and their picture is 640 x 480; the others
// set the same VGA modes as on the VGA. The 640 x 480 demos move their window with AX = 4F05h counting DX in blocks of
// 64 KiB, the window's size, where VBE 1.2 counts it in the window's granularity, which the BIOS gives as 4 KiB (the
// CL-GD5422's): so their surface's blocks land 4 KiB apart, and only the top of their picture shows anything (the
// claims say what).
const ON_SVGA: Record<string, { mode: number; size: [number, number] } | undefined> = {
  'retrograde-wire3d': { mode: 0x5F, size: [640, 480] },
  'retrograde-solid3d': { mode: 0x5F, size: [640, 480] },
  'retrograde-tex3d': { mode: 0x5F, size: [640, 480] },
  'retrograde-svga2d': { mode: 0x5F, size: [640, 480] },
};

// The demos that play sound, on the PCs with a Sound Blaster 16 (machines/dos-pc, dos_pc_486_sb16 and
// dos_pc_486_svga_sb16; their ids begin "sb16-" and "svga-sb16-"), with the engine's assets beside them, its sounds
// being among them: SVGA2D, which asks for the SB16 (its sound mode smSB16) and plays a WAV file as its ball bounces,
// and PCSDEMO, which plays the PC speaker and MIDI files through the MPU-401 at 330h. PCSDEMO is built as the others
// are, by the same compiler on the same day (PCSDEMO.EXE, below).
const PCSDEMO: OwnFile = { name: 'PCSDEMO.EXE', bytes: 400427, sha256: 'c4befaf8cbbb33146fb3ac16b0a8dde0959adc7f4cd5ecc2232eb8f38306f32c' };
const SOUND_DEMOS: { id: string; file: OwnFile; mode: number; sound: Sound; svga?: { mode: number; size: [number, number] } }[] = [
  { id: 'retrograde-svga2d', file: DEMOS.find((d) => d.id === 'retrograde-svga2d')!.file, mode: 0x13, sound: 'sb16', svga: ON_SVGA['retrograde-svga2d'] },
  { id: 'retrograde-pcsdemo', file: PCSDEMO, mode: 0x03, sound: 'mpu' },
];

export const PROGRAMS: DosProgram[] = [
  ...DEMOS.map((d) => ({ ...d, root: 'dos_pc_486', beside: [] })),
  ...DEMOS.map((d) => ({ ...d, root: 'dos_pc_486', id: `${d.id}-assets`, beside: ASSETS })),
  ...DEMOS.map((d) => ({ ...d, ...ON_SVGA[d.id], root: 'dos_pc_486_svga', id: `svga-${d.id}`, beside: [] })),
  ...DEMOS.map((d) => ({ ...d, ...ON_SVGA[d.id], root: 'dos_pc_486_svga', id: `svga-${d.id}-assets`, beside: ASSETS })),
  ...SOUND_DEMOS.map((d) => ({ id: `sb16-${d.id}-assets`, file: d.file, mode: d.mode, sound: d.sound, root: 'dos_pc_486_sb16', beside: ASSETS })),
  ...SOUND_DEMOS.filter((d) => d.svga).map((d) => ({ id: `svga-sb16-${d.id}-assets`, file: d.file, ...d.svga!, sound: d.sound, root: 'dos_pc_486_svga_sb16', beside: ASSETS })),
];

// The sound of a program on a PC with a Sound Blaster 16 (machines/sb16), whose BLASTER setting AUTOEXEC.BAT sets as
// the guide gives it (BLASTER, below) before it runs the program, and what is judged of it (each an outcome):
//   sb16   it finds the DSP 4.xx      the program reset the DSP and read AAh, and then read 04h and 05h, the version
//                                    that E1h gives
//          it starts 16-bit auto-init DMA   it sent a command Bxh with bit 2 set (auto-initialize) and bit 3 clear
//                                    (output), and words moved on DMA channel 5 in every second from 20 to 30
//          its sound is produced and changes   the DSP's samples (`voice`) from 20 to 30 seconds are not all one value
//   mpu    it enters UART mode        the program sent 3Fh to the MPU-401's command port (331h)
//          it sends MIDI              the MPU-401 sent MIDI bytes in every second from 20 to 30
// Each outcome's checkpoints are SHA-256s: of the bytes that the program read from the DSP (at 30), of the DSP's
// commands and their bytes (at 30), of the words or bytes moved by DMA in each second t from 20 to 30 (at t), of the
// DSP's two channels' samples in each second t (at t: left and right, each a 16-bit two's complement number,
// little-endian), and of the MIDI bytes sent (at 30). These judge what the program asks of the card and that sound comes
// out: not that it sounds as on a real card, against which none of it is checked.
export type Sound = 'sb16' | 'mpu';
export const BLASTER = 'A220 I5 D1 H5 P330';
// The commands that the DSP takes with data bytes, and how many (machines/soundblaster, sb_dsp).
const OPERANDS = (c: number): number => (c === 0x10 || c === 0x40 || c === 0xE0 ? 1 : c === 0x14 || c === 0x48 || c === 0x41 || c === 0x42 ? 2 : (c >> 4) === 0xB || (c >> 4) === 0xC ? 3 : 0);

// What a run taps of the card: its signals' rises, each with the value it carried.
type Tapped = { reads: number[]; written: number[]; dma: { at: number; word: boolean; v: number }[]; mpuCommands: number[]; midi: { at: number; v: number }[] };

function tapCard(s: Session, clock: number): { signals: string[]; visit: (tick: number) => void; got: Tapped } {
  const m = s.machine;
  const got: Tapped = { reads: [], written: [], dma: [], mpuCommands: [], midi: [] };
  const signals = ['blaster.dsp.rd', 'blaster.dsp.wr', 'blaster.dsp.dma_wr', 'blaster.mpu.wr', 'blaster.midi_sent'];
  const last = new Map<string, number>();
  const n = (p: string): number => Number(m.signal(p));
  const rose = (p: string, tick: number): boolean => {
    if (n(p) !== 1) return false;
    const r = last.get(p) !== tick - 1;
    last.set(p, tick);
    return r;
  };
  const visit = (tick: number): void => {
    if (rose('blaster.dsp.rd', tick) && n('blaster.dsp.a') === 0xA) got.reads.push(n('blaster.dsp.dout'));
    if (rose('blaster.dsp.wr', tick) && n('blaster.dsp.a') === 0xC) got.written.push(n('blaster.dsp.din'));
    if (rose('blaster.dsp.dma_wr', tick)) {
      const word = n('blaster.dsp.hdack') === 1;
      got.dma.push({ at: tick / clock, word, v: word ? n('blaster.dsp.din16') : n('blaster.dsp.din') });
    }
    if (rose('blaster.mpu.wr', tick) && n('blaster.mpu.a') === 1) got.mpuCommands.push(n('blaster.mpu.din'));
    if (rose('blaster.midi_sent', tick)) got.midi.push({ at: tick / clock, v: n('blaster.midi') });
  };
  return { signals, visit, got };
}

// The DSP's commands among the bytes written to it, each with its data bytes.
function dspCommands(bytes: number[]): number[][] {
  const out: number[][] = [];
  for (let i = 0; i < bytes.length;) {
    const k = OPERANDS(bytes[i]);
    out.push(bytes.slice(i, i + 1 + k));
    i += 1 + k;
  }
  return out;
}

const bytesOf = (xs: number[], size: 1 | 2): Uint8Array => {
  const b = new Uint8Array(xs.length * size);
  xs.forEach((x, i) => { b[i * size] = x & 0xFF; if (size === 2) b[i * size + 1] = (x >> 8) & 0xFF; });
  return b;
};

function programCheck(p: DosProgram): Check {
  return {
    id: `dos-pc-${p.id}`,
    machine: 'dos-pc',
    own: [p.file, ...p.beside.map((b) => b.file)],
    async run(env: CheckEnv): Promise<CheckResult> {
      const read = async (f: OwnFile): Promise<Uint8Array> => {
        const bytes = await env.own(f);
        if (!bytes) throw new Error(`${f.name}: this host holds no copy`);
        return bytes;
      };
      const beside = await Promise.all(p.beside.map(async (b) => ({ path: b.path, bytes: await read(b.file) })));
      const disk = hardDisk(await freedosBootDisk(env), `${p.sound ? `SET BLASTER=${BLASTER}\n` : ''}${p.file.name.replace(/\.EXE$/, '')}\n`,
        [{ path: 'CWSDPMI.EXE', bytes: await cwsdpmi(env) }, { path: p.file.name, bytes: await read(p.file) }, ...beside]);
      const rom = await env.fetch(ROMBIOS);
      if (sha256(rom) !== ROMBIOS_SHA256) throw new Error('rombios: the file fetched is not the one this check was written for');
      const { sources } = await machineDescription(env, 'dos-pc');
      const setup = cmos();
      setup[0x3D] = 0x12; // the hard disk first, then the floppy disk
      const s = startPc(sources, p.root, rom, setup);
      s.load('drive_c', disk);
      const clock = ticksPerSecond(s);
      const checkpoints: Checkpoint[] = [];
      const sizes: string[] = [];
      const tap = p.sound ? tapCard(s, clock) : null;
      // The DSP's samples (left and right) in each second t from 20 to 30, at t.
      const voice = new Map<number, number[]>();
      let at = 0;
      for (const t of CHECKPOINTS) {
        let frame: Uint8Array | null = null;
        let size = 'no frame';
        while (at < t * clock) {
          const n = Math.min(clock / 4, t * clock - at);
          const out = s.run(n, tap ? { taps: tap } : {});
          const f = out.frames.at(-1);
          if (f) { frame = f.rgba; size = `${f.width} x ${f.height}`; }
          const v = out.audio.find((a) => a.name === 'voice');
          const second = Math.ceil((at + n) / clock);
          if (v && second > MOVING[0]) {
            const into = voice.get(second) ?? [];
            for (let i = 0; i < v.channels[0].length; i++) into.push(v.channels[0][i], v.channels[1][i]);
            voice.set(second, into);
          }
          at += n;
        }
        checkpoints.push({ at: t, hash: frame ? sha256(frame) : '' });
        if (MOVING.includes(t)) sizes.push(size);
      }
      const mode = Number(s.machine.memValue(s.machine.memSlot('board.ram'), 0x449));
      const hex = (n: number): string => `${n.toString(16).toUpperCase().padStart(2, '0')}h`;
      const moving = checkpoints.filter((c) => MOVING.includes(c.at));
      const item = (id: string, ok: boolean, why: string): ItemResult => ({ id, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [why], checkpoints });
      const size = p.size ? `${p.size[0]} x ${p.size[1]}` : '';
      return {
        check: this.id, unit: 'outcome', items: [
          item('its video mode', mode === p.mode, `the video mode is ${hex(mode)}, not ${hex(p.mode)}`),
          item('its picture moves', moving.every((c) => c.hash !== '') && new Set(moving.map((c) => c.hash)).size > 1, 'every frame from 20 to 30 seconds is the same'),
          ...(p.size ? [item('its picture size', sizes.every((z) => z === size), `the frames from 20 to 30 seconds are ${[...new Set(sizes)].join(', ')}, not ${size}`)] : []),
          ...(tap ? soundItems(p.sound!, tap.got, voice) : []),
        ],
      };
    },
  };
}

// The outcomes of a program's sound (Sound, above).
function soundItems(sound: Sound, got: Tapped, voice: Map<number, number[]>): ItemResult[] {
  const seconds = MOVING.slice(1);
  const item = (id: string, ok: boolean, why: string, checkpoints: Checkpoint[]): ItemResult => ({ id, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [why], checkpoints });
  const hex = (n: number): string => `${n.toString(16).toUpperCase().padStart(2, '0')}h`;
  if (sound === 'mpu') {
    const sent = seconds.map((t) => got.midi.filter((x) => x.at > t - 1 && x.at <= t).length);
    return [
      item('it enters UART mode', got.mpuCommands.includes(0x3F), `its commands to 331h were ${got.mpuCommands.map(hex).join(', ') || 'none'}`, [{ at: 30, hash: sha256(bytesOf(got.mpuCommands, 1)) }]),
      item('it sends MIDI', sent.every((k) => k > 0), `MIDI bytes sent in the seconds to 21-30: ${sent.join(', ')}`, [{ at: 30, hash: sha256(bytesOf(got.midi.map((x) => x.v), 1)) }]),
    ];
  }
  const reads = got.reads.map(hex).join(' ');
  const reset = got.reads.indexOf(0xAA);
  const found = reset >= 0 && got.reads.slice(reset + 1).some((x, k, after) => x === 0x04 && after[k + 1] === 0x05);
  const commands = dspCommands(got.written);
  const autoOut = commands.some((c) => (c[0] >> 4) === 0xB && (c[0] & 0x0C) === 0x04);
  const words = seconds.map((t) => got.dma.filter((x) => x.word && x.at > t - 1 && x.at <= t));
  const dmaPoints = seconds.map((t, i) => ({ at: t, hash: sha256(bytesOf(words[i].map((x) => x.v), 2)) }));
  const samples = seconds.map((t) => voice.get(t) ?? []);
  const all = samples.flat();
  return [
    item('it finds the DSP 4.xx', found, `it read ${reads || 'nothing'} from the DSP`, [{ at: 30, hash: sha256(bytesOf(got.reads, 1)) }]),
    item('it starts 16-bit auto-init DMA', autoOut && words.every((w) => w.length > 0),
      `its commands: ${commands.slice(0, 12).map((c) => c.map(hex).join(' ')).join(', ')}; words on channel 5 in the seconds to 21-30: ${words.map((w) => w.length).join(', ')}`,
      [{ at: 30, hash: sha256(bytesOf(got.written, 1)) }, ...dmaPoints]),
    item('its sound is produced and changes', all.length > 0 && new Set(all).size > 1, `the DSP's ${all.length} samples from 20 to 30 seconds are ${all.length ? 'all one value' : 'none'}`,
      seconds.map((t, i) => ({ at: t, hash: sha256(bytesOf(samples[i], 2)) }))),
  ];
}

export const DOS_PROGRAM_CHECKS: Check[] = PROGRAMS.map(programCheck);
