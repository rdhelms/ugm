// Runs CWSDPMI r7 (Charles W. Sandmann's DPMI host for DJGPP's programs, GPL-2.0, its binary redistributable
// unmodified; its source is csdpmi7s.zip beside it, SOURCE) on FreeDOS 1.4 on the PC (machines/dos-pc, root dos_pc),
// booted from the hard disk as checks/dos-pc-freedos.ts boots it, and a DPMI client of this check's own (client()).
// CWSDPMI's release, csdpmi7b.zip, is fetched at test time, pinned by SHA-256 with its CWSDPMI.EXE, and never
// committed.
//
// AUTOEXEC.BAT runs "CWSDPMI -p", which leaves the host resident, then DPMITEST.COM, the client, then echoes a line.
// The client, a .COM program in real mode: shrinks its memory to 64 KiB, asks INT 2Fh AX = 1687h for the DPMI host,
// gives the host the memory it asks for, and calls the host's mode switch as a 32-bit client (AX = 1). In protected
// mode it asks INT 31h AX = 0400h for the DPMI version, gets a selector for segment 0050h (AX = 0002h), and writes
// there (0000:0500h) the mark D3A1h and the version. It then allocates 1 MiB of memory (AX = 0501h), makes a
// selector whose base and limit are that memory's (AX = 0000h, 0007h, 0008h), writes 1234h at its offset 0 and
// 5678h at FFF0h, reads both back, and writes 600Dh after them (0000:0504h), or BAADh when the allocation fails or a
// word does not read back. It ends with INT 21h AX = 4C00h. Without a DPMI host it writes BAD0h at 0000:0500h; when
// the host refuses it, FA11h.
//
// The outcomes (the unit), read within RUN ticks:
//   CWSDPMI stays resident      the screen shows CWSDPMI's banner, "CWSDPMI V0.90+ (r7)", and no line after it but
//                               the line AUTOEXEC.BAT echoes at its end
//   the client is in protected mode   the mark D3A1h is at 0000:0500h
//   DPMI 0.90                   INT 31h AX = 0400h gave AX = 005Ah (0.90)
//   extended memory             600Dh at 0000:0504h
//   back to DOS                 COMMAND.COM goes on: the line echoed after the client, and its prompt

import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { sha256 } from '../src/sha256.ts';
import { Asm, mem } from './asm86.ts';
import { unzip } from './formats.ts';
import { bootFromHardDisk, freedosBootDisk, hardDisk } from './dos-pc-freedos.ts';
import { BY_INSTRUCTIONS, checkOn } from './dos-pc-rombios.ts';

export const CWSDPMI_ZIP = 'https://www.delorie.com/pub/djgpp/current/v2misc/csdpmi7b.zip';
export const CWSDPMI_ZIP_SHA256 = 'deacda0488e1cdd7c4a9f32fab45662b34c0ed6b2d7d4d13bc07041b62004a8c';
export const CWSDPMI_EXE_SHA256 = '2de899fecaa90632b8b9bdfc0305cb0375e59ae252c37e32d06c1ed3f98a8f44';
export const SOURCE = 'https://www.delorie.com/pub/djgpp/current/v2misc/csdpmi7s.zip';
const AFTER = 'UGM: the DPMI client has ended';

// CWSDPMI.EXE of its pinned release.
export async function cwsdpmi(env: CheckEnv): Promise<Uint8Array> {
  const zip = await env.fetch(CWSDPMI_ZIP);
  if (sha256(zip) !== CWSDPMI_ZIP_SHA256) throw new Error('CWSDPMI: the file fetched is not the release this check was written for');
  const exe = (await unzip(zip)).get('bin/CWSDPMI.EXE');
  if (!exe || sha256(exe) !== CWSDPMI_EXE_SHA256) throw new Error('CWSDPMI: the release holds no CWSDPMI.EXE pinned');
  return exe;
}

// The client (see above), a .COM program; its data at 0200h: the host's entry (0200h), the version (0204h), the
// selector of the memory allocated (0206h).
export function client(): Uint8Array {
  const t = new Asm(0x100);
  const at = (x: number) => mem('', x, null, 2);
  const mark = (at50: number, v: number): void => { t.mov(mem('', at50, 'es', 2), v); };
  t.mov('ah', 0x4A).mov('bx', 0x1000).int(0x21);
  t.mov('ax', 0x1687).int(0x2F).or('ax', 'ax').j('jz', 'have').jmp('nodpmi').label('have');
  t.mov(at(0x200), 'di').mov(at(0x202), 'es');
  t.mov('bx', 'si').mov('ah', 0x48).int(0x21).j('jnc', 'alloc').jmp('fail').label('alloc').mov('es', 'ax');
  t.mov('ax', 1).db(0xFF, 0x1E).dw(0x200); // CALL FAR [0200h]: to protected mode, a 32-bit client
  t.j('jnc', 'inpm').jmp('fail').label('inpm');
  t.mov('ax', 0x0400).int(0x31).mov(at(0x204), 'ax');
  t.mov('ax', 0x0002).mov('bx', 0x0050).int(0x31).mov('es', 'ax');
  mark(0, 0xD3A1);
  t.mov('ax', at(0x204)).mov(mem('', 2, 'es'), 'ax');
  t.push('es');
  t.mov('ax', 0x0501).mov('bx', 0x0010).mov('cx', 0).int(0x31).j('jnc', 'got').jmp('xfail').label('got');
  t.push('bx').push('cx');
  t.mov('ax', 0x0000).mov('cx', 1).int(0x31).mov('bx', 'ax').mov(at(0x206), 'ax');
  t.pop('dx').pop('cx').mov('ax', 0x0007).int(0x31);
  t.mov('bx', at(0x206)).mov('cx', 0x000F).mov('dx', 0xFFFF).mov('ax', 0x0008).int(0x31);
  t.mov('es', at(0x206));
  mark(0, 0x1234);
  mark(0xFFF0, 0x5678);
  t.mov('ax', mem('', 0, 'es', 2)).cmp('ax', 0x1234).j('jne', 'xfail');
  t.mov('ax', mem('', 0xFFF0, 'es', 2)).cmp('ax', 0x5678).j('jne', 'xfail');
  t.pop('es');
  mark(4, 0x600D);
  t.jmp('exit');
  t.label('xfail').pop('es');
  mark(4, 0xBAAD);
  t.label('exit').mov('ax', 0x4C00).int(0x21);
  t.label('nodpmi').mov('ax', 0x0050).mov('es', 'ax');
  mark(0, 0xBAD0);
  t.int(0x20);
  t.label('fail').mov('ax', 0x0050).mov('es', 'ax');
  mark(0, 0xFA11);
  t.int(0x20);
  return t.build();
}

// The check on the PC `root`, one of those of checkOn (checks/dos-pc-rombios.ts), which ends the check's id.
export const dosPcCwsdpmiCheck = (root: string): Check => ({
  id: checkOn('dos-pc-cwsdpmi', root),
  machine: 'dos-pc',
  async run(env: CheckEnv): Promise<CheckResult> {
    const exe = await cwsdpmi(env);
    const disk = hardDisk(await freedosBootDisk(env), `CWSDPMI -p\nDPMITEST\necho ${AFTER}\n`,
      [{ path: 'CWSDPMI.EXE', bytes: exe }, { path: 'DPMITEST.COM', bytes: client() }]);
    const { s, text } = await bootFromHardDisk(env, disk, (t) => /C:\\>/.test(t), root);
    const m = s.machine;
    const ram = m.memSlot('board.ram');
    const word = (a: number): number => Number(m.memValue(ram, a)) | (Number(m.memValue(ram, a + 1)) << 8);
    const lines = text.split('\n');
    const banner = lines.findIndex((l) => l.includes('CWSDPMI V0.90+ (r7)'));
    const item = (id: string, ok: boolean, why: string): ItemResult => ({ id, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [why] });
    const hex = (n: number): string => `${n.toString(16).toUpperCase()}h`;
    return {
      check: this.id, unit: 'outcome', items: [
        item('CWSDPMI stays resident', banner >= 0 && lines[banner + 1] === AFTER, text),
        item('the client is in protected mode', word(0x500) === 0xD3A1, `0000:0500h holds ${hex(word(0x500))}`),
        item('DPMI 0.90', word(0x502) === 0x005A, `the version is ${hex(word(0x502))}`),
        item('extended memory', word(0x504) === 0x600D, `0000:0504h holds ${hex(word(0x504))}`),
        item('back to DOS', text.includes(AFTER) && /C:\\>/.test(text), text),
      ],
    };
  },
});
export const dosPcCwsdpmi = dosPcCwsdpmiCheck('dos_pc');
export const dosPcCwsdpmi486 = dosPcCwsdpmiCheck('dos_pc_486');
export const dosPcCwsdpmiInstructions = dosPcCwsdpmiCheck(BY_INSTRUCTIONS);
