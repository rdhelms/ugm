// Runs the PC's setup "A DOS game" (machines/dos-pc/setups.json) as the Play page makes it (web/setup.ts,
// makeStorages), on the compiled tier: the media that the setup serves are fetched from their publishers and taken out
// of them as setups.json pins them (rombios of Bochs 2.8; FreeDOS 1.4's FAT16 boot sector, kernel and FreeCOM, and
// JemmEx 5.85, from FreeDOS 1.4's Lite USB image), and the media it makes are made by UGM's own code. Nothing of them
// is committed. The folder that a person would open is this check's own: three programs of the Jemm package of
// FreeDOS 1.4, which its Readme puts in the public domain (EMSSTAT.EXE, XMSSTAT.EXE and VCPI.EXE, each of which reports
// what its memory manager gives), and RUN.BAT, which runs each with its report written to a file, and then echoes a
// line. The command given to the setup is RUN.
//
// The outcomes (the unit), read within RUN_SECONDS of the machine's time, from the screen (looked at every quarter of
// a second, the lines it shows each time kept) and from the files on drive C at the end:
//   FreeDOS starts from drive C     the screen shows FreeDOS's kernel's banner and its line for drive C
//   JemmEx loads                    the screen shows JemmEx's "JemmEx loaded"
//   DOS in the high memory area     XMSSTAT's report says the HMA is allocated (by DOS=HIGH)
//   XMS 3.0                         XMSSTAT's report gives XMS version 3.0
//   EMS 4.0                         EMSSTAT's report gives EMS version 4.0, and a page frame
//   VCPI                            VCPI.EXE's report gives VCPI version 1.0, and that its switch to protected mode
//                                   through the VCPI host, and back, went well ("Protected Mode Switch ok")
//   the command ends                the screen shows the line RUN.BAT echoes, and then COMMAND.COM's prompt

import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { compiled } from '../src/compile.ts';
import { elaborate } from '../src/elaborate.ts';
import { readFile } from '../web/fat.ts';
import { makeStorages, optionRom, parseSetups, rootWith, type FolderFile, type Setups } from '../web/setup.ts';
import { unzip } from './formats.ts';
import { cacheStart, hardDiskFirst } from './dos-pc-media.ts';
import { svgaBios, vgaBios } from './egabios.ts';
import { cdFiles } from './dos-cd-files.ts';
import { vgaText } from './dos-pc-freedos.ts';
import { ticksPerSecond } from './dos-pc-rombios.ts';
import { machineDescription } from './tiers.ts';

const SETUP = 'A DOS game';
const RUN_SECONDS = 20;
export const ECHOED = 'UGM: RUN.BAT has ended';

// The made media of the PC's setups, by module and export (setups.json, made).
const MADE: Record<string, Record<string, () => Uint8Array>> = {
  'checks/dos-pc-media.ts': { hardDiskFirst, cacheStart },
  'checks/egabios.ts': { vgaBios, svgaBios },
  'checks/dos-cd-files.ts': { cdFiles },
};

// The bytes of an upstream file, taken out by a pinned file's steps (web/setup.ts, Step).
export async function takeFile(env: CheckEnv, setups: Setups, from: string, steps: Setups['served'][string]['file']['steps']): Promise<Uint8Array> {
  let bytes = await env.fetch(setups.upstream[from].url);
  for (const st of steps) {
    let next: Uint8Array | null | undefined;
    if ('zip' in st) next = (await unzip(bytes)).get(st.zip);
    else if ('fat' in st) next = readFile(bytes, st.fat);
    else if ('range' in st) next = bytes.length >= st.range[0] + st.range[1] ? bytes.slice(st.range[0], st.range[0] + st.range[1]) : null;
    else if ('option_rom' in st) next = optionRom(bytes, st.option_rom);
    else throw new Error('this check takes no file out of an ISO image');
    if (!next) throw new Error(`${setups.upstream[from].url}: no file for the step ${JSON.stringify(st)}`);
    bytes = next;
  }
  return bytes;
}

// The setups of machines/dos-pc/setups.json.
export async function dosPcSetups(env: CheckEnv): Promise<Setups> {
  const file = 'machines/dos-pc/setups.json';
  return parseSetups(JSON.parse(await env.text(file)), file, (module, name) => MADE[module][name]());
}

// The check's folder: the Jemm package's reporting programs, from the same release of FreeDOS as JemmEx, and RUN.BAT.
async function folder(env: CheckEnv, setups: Setups): Promise<FolderFile[]> {
  const jemm = setups.served.jemmex.parts[0].source[0];
  const zip = await unzip(await takeFile(env, setups, jemm.from, jemm.steps));
  const program = (name: string): FolderFile => {
    const bytes = zip.get(`BIN/${name}`);
    if (!bytes) throw new Error(`the Jemm package holds no BIN/${name}`);
    return { path: name, bytes };
  };
  const run = `@echo off\r\nEMSSTAT > EMS.TXT\r\nXMSSTAT > XMS.TXT\r\nVCPI > VCPI.TXT\r\necho ${ECHOED}\r\n`;
  return [program('EMSSTAT.EXE'), program('XMSSTAT.EXE'), program('VCPI.EXE'), { path: 'RUN.BAT', bytes: new TextEncoder().encode(run) }];
}

// The PC of a setup of the PC's setups, whose processor CLOCKS gives (machines/dos-pc), with its storages made from `files` and `command`, run until the screen
// shows COMMAND.COM's prompt after `last` (looked at every quarter of a second) or for `seconds` of the machine's
// time: the session, and every line the screen showed, in the order first seen.
export async function runSetup(env: CheckEnv, setups: Setups, name: string, files: FolderFile[], command: string, last: string, seconds: number, CLOCKS = 0): Promise<{ s: Session; lines: string[] }> {
  const setup = setups.setups.find((x) => x.name === name);
  if (!setup) throw new Error(`machines/dos-pc/setups.json has no setup "${name}"`);
  const { sources } = await machineDescription(env, 'dos-pc');
  const s = new Session(elaborate(sources, rootWith(setup, setup.roots[0], { CLOCKS })), compiled);
  const served = async (id: string) => takeFile(env, setups, setups.served[id].file.from, setups.served[id].file.steps);
  const made = await makeStorages(setups, setup, () => null, served, files, command, Object.fromEntries(s.info.media.map((m) => [m.name, m.bytes])));
  for (const [storage, bytes] of Object.entries(made)) s.load(storage, bytes);
  const clock = ticksPerSecond(s);
  const lines: string[] = [];
  const seen = new Set<string>();
  const ended = () => { const k = lines.indexOf(last); return k >= 0 && lines.slice(k + 1).some((l) => /^C:\\>/.test(l)); };
  for (let ticks = 0; ticks < seconds * clock && !ended(); ticks += clock / 4) {
    s.run(clock / 4);
    for (const l of vgaText(s)) if (l !== '' && !seen.has(l)) { seen.add(l); lines.push(l); }
  }
  return { s, lines };
}

// The check with the setup's choice of processor CLOCKS.
const setupMemoryCheck = (id: string, CLOCKS: number): Check => ({
  id,
  machine: 'dos-pc',
  async run(env: CheckEnv): Promise<CheckResult> {
    const setups = await dosPcSetups(env);
    const { s, lines } = await runSetup(env, setups, SETUP, await folder(env, setups), 'RUN', ECHOED, RUN_SECONDS, CLOCKS);
    const disk = s.content('drive_c');
    const report = (path: string): string => new TextDecoder('latin1').decode(readFile(disk, path) ?? new Uint8Array(0));
    const ems = report('EMS.TXT');
    const xms = report('XMS.TXT');
    const vcpi = report('VCPI.TXT');
    const item = (id: string, ok: boolean, why: string): ItemResult => ({ id, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [why] });
    const screen = lines.join('\n');
    const k = lines.indexOf(ECHOED);
    return {
      check: this.id, unit: 'outcome', items: [
        item('FreeDOS starts from drive C', screen.includes('FreeDOS kernel') && /C: HD1, Pri\[ 1\]/.test(screen), `the screen does not show FreeDOS's kernel starting from drive C:\n${screen}`),
        item('JemmEx loads', screen.includes('JemmEx loaded'), `the screen does not show "JemmEx loaded":\n${screen}`),
        item('DOS in the high memory area', /HMA is allocated/.test(xms), `XMSSTAT's report does not say the HMA is allocated:\n${xms}`),
        item('XMS 3.0', /XMS version: 3\.0/.test(xms), `XMSSTAT's report does not give XMS 3.0:\n${xms}`),
        item('EMS 4.0', /EMS version: 4\.0/.test(ems) && /EMS page frame: [0-9a-f]{4}/i.test(ems), `EMSSTAT's report does not give EMS 4.0 and a page frame:\n${ems}`),
        item('VCPI', /VCPI version: 1\.0/.test(vcpi) && vcpi.includes('Protected Mode Switch ok'), `VCPI.EXE's report does not give VCPI 1.0 and a switch to protected mode through it:\n${vcpi}`),
        item('the command ends', k >= 0 && lines.slice(k + 1).some((l) => /^C:\\>/.test(l)), `the screen does not show "${ECHOED}" and then the prompt:\n${screen}`),
      ],
    };
  },
});
export const dosPcSetupMemory = setupMemoryCheck('dos-pc-setup-memory', 0);
export const dosPcSetupMemoryInstructions = setupMemoryCheck('dos-pc-setup-memory-instructions', 12);
