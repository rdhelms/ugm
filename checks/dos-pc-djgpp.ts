// Runs a program built with DJGPP (D. J. Delorie's port of the GNU tools to 32-bit protected mode under DOS) on the
// PC (machines/dos-pc, root dos_pc): djecho.exe of DJGPP 2.05's development kit, djdev205.zip, which DJ Delorie built
// from DJGPP's own sources (djlsr205.zip, SOURCE; its licence is copying.dj in the kit: GPL with exceptions, the
// runtime under the LGPL). It is a go32-v2 program: DJGPP's real-mode stub, then the program in COFF, which the stub
// loads after it has found a DPMI host or started CWSDPMI.EXE from the program's directory. The kit and CWSDPMI r7 are
// fetched at test time, pinned by SHA-256, and never committed.
//
// FreeDOS 1.4 is booted from the hard disk as checks/dos-pc-freedos.ts boots it, with CWSDPMI.EXE (not made
// resident: the stub starts it) and DJECHO.EXE on the disk, and AUTOEXEC.BAT runs DJECHO with the words of LINE, then
// echoes a line of its own.
//
// The outcomes (the unit), read within RUN ticks of checks/dos-pc-freedos.ts:
//   the program's line     the screen shows LINE, as DJECHO writes it through DJGPP's C library (AUTOEXEC.BAT does not
//                          echo its commands, so nothing else writes it)
//   back to DOS            COMMAND.COM goes on: the line it echoes after the program, on the next line, and its
//                          prompt

import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { sha256 } from '../src/sha256.ts';
import { unzip } from './formats.ts';
import { bootFromHardDisk, freedosBootDisk, hardDisk } from './dos-pc-freedos.ts';
import { BY_INSTRUCTIONS, checkOn } from './dos-pc-rombios.ts';
import { cwsdpmi } from './dos-pc-cwsdpmi.ts';

export const DJDEV = 'https://www.delorie.com/pub/djgpp/current/v2/djdev205.zip';
export const DJDEV_SHA256 = '4557dfb6c161d326680ae5fa71f0098ac49425a1b11b90a020b83162eb705dda';
export const DJECHO_SHA256 = '21de074f9e0f47d0277a6f3b16735996e8e032cf8d939349091386313a4a9bcb';
export const SOURCE = 'https://www.delorie.com/pub/djgpp/current/v2/djlsr205.zip';
const LINE = 'UGM: a DJGPP program runs on the PC';
const AFTER = 'UGM: the DJGPP program has ended';

// The check on the PC `root`, one of those of checkOn (checks/dos-pc-rombios.ts), which ends the check's id.
export const dosPcDjgppCheck = (root: string): Check => ({
  id: checkOn('dos-pc-djgpp', root),
  machine: 'dos-pc',
  async run(env: CheckEnv): Promise<CheckResult> {
    const zip = await env.fetch(DJDEV);
    if (sha256(zip) !== DJDEV_SHA256) throw new Error('DJGPP: the file fetched is not the release this check was written for');
    const djecho = (await unzip(zip)).get('bin/djecho.exe');
    if (!djecho || sha256(djecho) !== DJECHO_SHA256) throw new Error('DJGPP: the kit holds no djecho.exe pinned');
    const disk = hardDisk(await freedosBootDisk(env), `DJECHO ${LINE}\necho ${AFTER}\n`,
      [{ path: 'CWSDPMI.EXE', bytes: await cwsdpmi(env) }, { path: 'DJECHO.EXE', bytes: djecho }]);
    const { text } = await bootFromHardDisk(env, disk, (t) => t.includes(AFTER) && /C:\\>\s*$/.test(t), root);
    const lines = text.split('\n');
    const at = lines.indexOf(LINE);
    const item = (id: string, ok: boolean): ItemResult => ({ id, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [text] });
    return {
      check: this.id, unit: 'outcome', items: [
        item('the program\'s line', at >= 0),
        item('back to DOS', at >= 0 && lines[at + 1] === AFTER && /C:\\>\s*$/.test(text)),
      ],
    };
  },
});
export const dosPcDjgpp = dosPcDjgppCheck('dos_pc');
export const dosPcDjgpp486 = dosPcDjgppCheck('dos_pc_486');
export const dosPcDjgppInstructions = dosPcDjgppCheck(BY_INSTRUCTIONS);
